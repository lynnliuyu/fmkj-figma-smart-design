/**
 * 智能家居点位避坑体检纯 TS 核心引擎（Issue #768）。
 *
 * 设计红线：
 * - 零 DOM / React / Three.js 依赖，可在 2D 点位图、3D 点位抽屉、水电交底单与交付包中同源复用；
 * - 复用 `extractValidPointMapPoints` 清洗脏图元（剔除已删除、非设备辅助图元与重复 ID）；
 * - 双模式平滑降级：
 *   1) `3d_geometry`：存在 3D 白模壳体（墙体/平开门弧线/房间/家具/空调）时，执行精确几何碰撞 + 工程规范双校验；
 *   2) `2d_fallback`：仅有 2D 底图与点位/房间分区时，自动平滑降级为 2D 间距/墙距/规范/回路完整性体检，零报错。
 */
import { extractValidPointMapPoints } from '@/app/(frontend)/(workspace)/projects/[id]/quotes/quote-drift'
import { categoryOfType, deviceTypeOf, isDeviceType, isWifiApAlias } from '@/lib/device-types'
import {
  buildWallFrame,
  createShellProjector,
  dist2D,
  pointToPolygonEdgeDist,
  pointToSegmentDist,
  polygonCentroid,
  resolveShellFurniture,
  synthesizeSceneFromTwinPayload,
  type WallFrame,
} from '@/lib/point-map-audit-geometry'
import { runSpatialConflictRules, type SpatialAuditPoint } from '@/lib/point-map-audit-spatial'
import { isPointData, type PointCustomData } from '@/lib/point-map-items'
import {
  analyzeScene,
  areaOutline,
  type AreaInfo,
  type PointInfo,
  type SceneEl,
  type SheetInfo,
  type StoredScene,
} from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import { pointInPolygonWithMargin } from '@/lib/twin3d-furniture-fit'
import { polygonAreaMm2 } from '@/lib/twin3d-geometry'
import { resolveTwin3dShellForSheet } from '@/lib/twin3d-store'
import type { EeveeProjectTwinPayload, Twin3dShell, Twin3dVec2Mm } from '@/lib/twin3d-types'

const ESTIMATED_MM_PER_UNIT = 14_000 / (SHEET.width * (1 - 2 * SHEET.padding))
const NON_POINT_KINDS = new Set(['sheet', 'sheet-title', 'area', 'area-label', 'label'])
const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const SOCKET_TYPES = new Set(['socket', 'socket-double', 'socket-usb'])
const AP_TYPES = new Set(['ap-node', 'ceiling-ap', 'ac-router'])
const INFRA_BOX_TYPES = new Set(['ac-router', 'gateway'])
const SPOT_DOWNLIGHT_TYPES = new Set(['spotlight', 'downlight'])
const HABITABLE_ROOM_TYPES = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kids',
  'theater',
  'leisure',
])

export type PointMapAuditSeverity = 'error' | 'warning'
export type PointMapAuditMode = '3d_geometry' | '2d_fallback'
export type PointMapAuditCategory =
  | 'door_swing_conflict'
  | 'furniture_occlusion'
  | 'curtain_hvac_clearance'
  | 'power_infrastructure'
  | 'lighting_circuit'
  | 'spacing_coverage'

export type PointMapAuditFinding = {
  /** 稳定确定性 ID（2D/3D 共用持久化忽略键） */
  id: string
  ruleId: string
  category: PointMapAuditCategory
  severity: PointMapAuditSeverity
  /** 中文短标题 */
  title: string
  /** 人话原因说明 */
  reason: string
  /** 1 句可直接执行的整改建议 */
  suggestion: string
  /** 关联主点位 ID */
  pointId: string | null
  pointCode?: string | null
  relatedPointIds?: string[]
  sheetId?: string | null
  roomName?: string | null
  /** 2D 画布场景坐标 [x, y] */
  coords: [number, number]
  /** 3D 世界毫米坐标 [xMm, yMm] */
  coordsMm?: [number, number] | null
}

export type PointMapAuditReport = {
  mode: PointMapAuditMode
  validPointCount: number
  findings: PointMapAuditFinding[]
  errorCount: number
  warningCount: number
  summaryText: string
}

export type PointMapAuditInput = {
  scene?: Partial<StoredScene> | null
  twinPayload?: EeveeProjectTwinPayload | null
  twin3d?: unknown
  sheetId?: string | null
}

export type FilteredAuditResult = {
  active: PointMapAuditFinding[]
  ignored: PointMapAuditFinding[]
  errorCount: number
  warningCount: number
  summaryText: string
}

type AuditPoint = {
  id: string
  code: string
  deviceType: string
  label: string
  categorySlug: string | null
  sheetId: string | null
  areaId: string | null
  roomName: string | null
  roomType: string | null
  cx: number
  cy: number
  rx: number | null
  ry: number | null
  angle: number
  xMm: number
  yMm: number
  hasCoords: boolean
  customData: Record<string, unknown>
}

const CATEGORY_ORDER: Record<PointMapAuditCategory, number> = {
  door_swing_conflict: 10,
  furniture_occlusion: 20,
  curtain_hvac_clearance: 30,
  lighting_circuit: 40,
  spacing_coverage: 50,
  power_infrastructure: 60,
}

export function auditIgnoreStorageKey(projectId: string): string {
  return `fmkj:point-map:audit-ignored:${projectId}`
}

export function formatAuditSummaryText(
  validPointCount: number,
  errorCount: number,
  warningCount: number,
): string {
  if (validPointCount === 0) return ''
  if (errorCount === 0 && warningCount === 0) return '体检 ✓'
  const parts: string[] = []
  if (errorCount > 0) parts.push(`${errorCount} 阻塞`)
  if (warningCount > 0) parts.push(`${warningCount} 建议`)
  return parts.join(' · ')
}

export function filterAuditFindings(
  report: PointMapAuditReport,
  ignoredIds: ReadonlySet<string> | readonly string[],
): FilteredAuditResult {
  const ignoredSet = ignoredIds instanceof Set ? ignoredIds : new Set(ignoredIds)
  const active: PointMapAuditFinding[] = []
  const ignored: PointMapAuditFinding[] = []
  let errorCount = 0
  let warningCount = 0
  for (const item of report.findings) {
    if (ignoredSet.has(item.id)) {
      ignored.push(item)
      continue
    }
    active.push(item)
    if (item.severity === 'error') errorCount++
    else warningCount++
  }
  return {
    active,
    ignored,
    errorCount,
    warningCount,
    summaryText: formatAuditSummaryText(report.validPointCount, errorCount, warningCount),
  }
}

function normalizedDeviceType(cd: PointCustomData): string {
  if (isDeviceType(cd.deviceType)) return cd.deviceType
  if (isWifiApAlias(cd.deviceType)) return 'ap-node'
  return 'other'
}

function resolveSheetPoints(
  scene: Partial<StoredScene>,
  analyzed: ReturnType<typeof analyzeScene>,
  validCustomData: PointCustomData[],
  targetSheetId: string | null,
) {
  const rawElements = (scene.elements ?? []) as Array<
    SceneEl & { customData?: PointCustomData & { kind?: unknown } }
  >
  const validIds = new Set<string>()
  const customDataById = new Map<string, Record<string, unknown>>()
  let matched = 0
  for (const el of rawElements) {
    if (!el || typeof el !== 'object' || el.isDeleted) continue
    if (typeof el.type === 'string' && el.type && el.type !== 'image') continue
    if (typeof el.customData?.kind === 'string' && NON_POINT_KINDS.has(el.customData.kind)) continue
    if (!isPointData(el.customData)) continue
    if (typeof el.id === 'string' && el.id) {
      if (validIds.has(el.id)) continue
      validIds.add(el.id)
      customDataById.set(el.id, (el.customData ?? {}) as Record<string, unknown>)
    }
    matched++
  }

  const seenAnalyzedIds = new Set<string>()
  const allValidPoints: PointInfo[] = []
  for (const pt of analyzed.points) {
    if (!validIds.has(pt.id) || seenAnalyzedIds.has(pt.id)) continue
    seenAnalyzedIds.add(pt.id)
    allValidPoints.push(pt)
  }
  const primarySheet = analyzed.sheets[0] ?? null
  const scopedSheet = targetSheetId
    ? (analyzed.sheets.find((s) => s.id === targetSheetId) ?? null)
    : null
  const isPrimaryTarget = !scopedSheet || !primarySheet || scopedSheet.id === primarySheet.id

  const sheets = scopedSheet ? [scopedSheet] : analyzed.sheets
  const areas = scopedSheet
    ? analyzed.areas.filter((a) => a.sheetId === scopedSheet.id || (isPrimaryTarget && !a.sheetId))
    : analyzed.areas
  const points = scopedSheet
    ? allValidPoints.filter((p) => p.sheetId === scopedSheet.id || (isPrimaryTarget && !p.sheetId))
    : allValidPoints
  const validCount = scopedSheet ? points.length : Math.min(validCustomData.length, matched)
  return { sheets, areas, points, customDataById, validCount }
}

function runSheetAudit(opts: {
  sheet: SheetInfo | null
  sheetKey: string
  areas: AreaInfo[]
  points: PointInfo[]
  customDataById: Map<string, Record<string, unknown>>
  shell: Twin3dShell | null
}): { findings: PointMapAuditFinding[]; used3d: boolean } {
  const { sheet, sheetKey, areas, points, customDataById, shell } = opts
  if (points.length === 0) return { findings: [], used3d: false }

  const has3dShell = Boolean(shell && Array.isArray(shell.walls) && shell.walls.length > 0)
  const mmPerUnit =
    sheet?.mmPerUnit && sheet.mmPerUnit > 0 ? sheet.mmPerUnit : ESTIMATED_MM_PER_UNIT
  const projector = has3dShell && shell ? createShellProjector(sheet, shell) : null

  const areaById = new Map(areas.map((a) => [a.id, a]))
  const rooms3d = has3dShell && shell?.rooms ? shell.rooms : []
  const roomCentroids3d = new Map<string, Twin3dVec2Mm>(
    rooms3d.filter((r) => r.polygon.length >= 3).map((r) => [r.id, polygonCentroid(r.polygon)]),
  )

  const auditPoints: AuditPoint[] = points.map((pt) => {
    const cd = customDataById.get(pt.id) ?? {}
    const dt = normalizedDeviceType({ ...cd, deviceType: pt.deviceType })
    const label = deviceTypeOf(dt)?.name ?? '智能设备'
    const [xMm, yMm] = projector
      ? pt.rx !== null && pt.ry !== null
        ? projector.projectRelativeXY(pt.rx, pt.ry)
        : projector.projectSceneXY(pt.cx, pt.cy)
      : [
          Math.round((pt.cx - (sheet?.x ?? 0)) * mmPerUnit),
          Math.round((pt.cy - (sheet?.y ?? 0)) * mmPerUnit),
        ]
    const areaId =
      pt.areaId ??
      (typeof cd._payloadAreaId === 'string' && cd._payloadAreaId ? cd._payloadAreaId : null)
    const area = areaId ? areaById.get(areaId) : undefined
    const hasCoords = cd._syntheticNoCoords !== true
    const room3d =
      has3dShell && hasCoords
        ? rooms3d.find(
            (r) => r.polygon.length >= 3 && pointInPolygonWithMargin(xMm, yMm, r.polygon),
          )
        : undefined
    return {
      id: pt.id,
      code: pt.code || label,
      deviceType: dt,
      label,
      categorySlug: categoryOfType(dt)?.slug ?? null,
      sheetId: pt.sheetId ?? sheet?.id ?? null,
      areaId,
      roomName: area?.name ?? room3d?.name ?? null,
      roomType: area?.areaType ?? room3d?.type ?? null,
      cx: Math.round(pt.cx),
      cy: Math.round(pt.cy),
      rx: pt.rx,
      ry: pt.ry,
      angle: pt.angle ?? 0,
      xMm,
      yMm,
      hasCoords,
      customData: cd,
    }
  })

  const findings: PointMapAuditFinding[] = []
  const seenIds = new Set<string>()
  const push = (finding: PointMapAuditFinding) => {
    if (seenIds.has(finding.id)) return
    seenIds.add(finding.id)
    findings.push(finding)
  }
  const pushForPoint = (
    pt: SpatialAuditPoint,
    spec: Pick<
      PointMapAuditFinding,
      'id' | 'ruleId' | 'category' | 'severity' | 'title' | 'reason' | 'suggestion'
    > & { relatedPointIds?: string[]; roomName?: string | null },
  ) =>
    push({
      ...spec,
      pointId: pt.id,
      pointCode: pt.code,
      sheetId: pt.sheetId,
      roomName: spec.roomName ?? pt.roomName,
      coords: [pt.cx, pt.cy],
      coordsMm: [pt.xMm, pt.yMm],
    })

  const wallFrames: WallFrame[] =
    has3dShell && shell
      ? shell.walls.map(buildWallFrame).filter((w): w is WallFrame => w !== null)
      : []
  const wallFrameById = new Map(wallFrames.map((w) => [w.wall.id, w]))
  const furnitureList = has3dShell && shell ? resolveShellFurniture(shell) : []

  /* ---- 规则 1–3：平开门弧线/门后盲区、高柜重叠遮挡、电动窗帘与风管机包梁净空 ---- */
  runSpatialConflictRules({
    auditPoints,
    has3dShell,
    shell,
    mmPerUnit,
    areaById,
    rooms3d,
    roomCentroids3d,
    wallFrameById,
    furnitureList,
    pushForPoint,
  })

  /* ---- 规则 4：零火智能开关/中控屏/电动窗帘供电底盒规范提醒、缺强弱电箱基准点 ---- */
  const positionedCurtains = auditPoints.filter(
    (p) => p.hasCoords && p.deviceType === 'curtain-track',
  )
  const switches = auditPoints.filter((p) => SWITCH_TYPES.has(p.deviceType))
  const panels = auditPoints.filter((p) => p.deviceType === 'touch-panel')
  const needsZeroFire = [...panels, ...switches].filter(
    (p) => p.customData.neutralConfirmed !== true,
  )
  if (needsZeroFire.length > 0) {
    const primary = needsZeroFire[0]!
    const parts = [
      switches.length > 0 ? `${switches.length} 个智能开关` : null,
      panels.length > 0 ? `${panels.length} 个中控屏` : null,
    ].filter(Boolean)
    pushForPoint(primary, {
      id: `power-zero-fire-box:${sheetKey}`,
      ruleId: 'power-zero-fire-box',
      category: 'power_infrastructure',
      severity: 'warning',
      title: '零火供电与 86 深底盒规范提醒',
      reason: `本图含 ${parts.join('、')}，水电阶段须统一预留零火线（L+N）及 ≥50mm 深度 86 底盒，避免单火闪灯或中控屏塞不下模块。`,
      suggestion: '水电交底注明全屋开关/中控屏底盒拉蓝色零线并选用 50–60mm 深 86 底盒。',
      relatedPointIds: needsZeroFire.map((p) => p.id),
    })
  }

  const sockets = auditPoints.filter((p) => p.hasCoords && SOCKET_TYPES.has(p.deviceType))
  for (const cur of positionedCurtains) {
    if (!sockets.some((s) => dist2D(cur.xMm, cur.yMm, s.xMm, s.yMm) <= 1200)) {
      pushForPoint(cur, {
        id: `power-curtain-outlet:${cur.id}`,
        ruleId: 'power-curtain-outlet',
        category: 'power_infrastructure',
        severity: 'warning',
        title: `${cur.code} 电动窗帘缺配套供电插座`,
        reason: `电动窗帘(${cur.code})周边 1.2m 内未布置供电插座，电机需在窗帘盒端头预留 220V 电源。`,
        suggestion: `在 ${cur.code} 窗帘盒电机侧（距顶 200mm 或窗侧墙）补留 1 个 220V 五孔/三孔插座。`,
      })
    }
  }

  const hasInfraBox = auditPoints.some(
    (p) =>
      INFRA_BOX_TYPES.has(p.deviceType) ||
      /弱电箱|强电箱|配电箱|电箱/.test(`${p.code} ${String(p.customData.name ?? '')}`),
  )
  if (auditPoints.length >= 3 && !hasInfraBox) {
    pushForPoint(auditPoints[0]!, {
      id: `infra-missing-box:${sheetKey}`,
      ruleId: 'missing-distribution-box',
      category: 'power_infrastructure',
      severity: 'warning',
      title: '缺强弱电箱/弱电汇集基准点',
      reason: `当前图纸已布 ${auditPoints.length} 个点位，但未见强弱电箱、AC 路由或中枢网关基准点，后续布线与水电交底缺少汇集起点。`,
      suggestion: '在玄关/储物间补标强弱电箱位，并就近放置 AC 路由或中枢网关作为走线起点。',
    })
  }

  /* ---- 规则 5：筒射灯贴墙过近 (<150mm) 或过远 (>600mm)、开关回路孤立未绑灯具 ---- */
  const spotDownlights = auditPoints.filter(
    (p) => p.hasCoords && SPOT_DOWNLIGHT_TYPES.has(p.deviceType),
  )
  for (const light of spotDownlights) {
    let wallDistMm: number | null = null
    let roomAreaSqm: number | null = null
    if (has3dShell && wallFrames.length > 0) {
      let best = Infinity
      for (const wf of wallFrames) {
        const d =
          pointToSegmentDist(
            light.xMm,
            light.yMm,
            wf.wall.start[0],
            wf.wall.start[1],
            wf.wall.end[0],
            wf.wall.end[1],
          ).dist - wf.halfT
        if (d < best) best = d
      }
      wallDistMm = Math.max(0, best)
      const room = rooms3d.find((r) => pointInPolygonWithMargin(light.xMm, light.yMm, r.polygon))
      if (room && room.polygon.length >= 3) roomAreaSqm = polygonAreaMm2(room.polygon) / 1_000_000
    } else if (light.areaId) {
      const area = areaById.get(light.areaId)
      if (area) {
        const outline = areaOutline(area)
        wallDistMm = pointToPolygonEdgeDist(light.cx, light.cy, outline) * mmPerUnit
        roomAreaSqm = (polygonAreaMm2(outline) * mmPerUnit * mmPerUnit) / 1_000_000
      }
    }

    if (wallDistMm !== null && Number.isFinite(wallDistMm)) {
      if (wallDistMm < 150) {
        pushForPoint(light, {
          id: `light-wall-close:${light.id}`,
          ruleId: 'downlight-wall-too-close',
          category: 'lighting_circuit',
          severity: 'error',
          title: `${light.code} 贴墙过近（约 ${Math.round(wallDistMm)}mm）`,
          reason: `${light.label}(${light.code})距最近墙面仅约 ${Math.round(wallDistMm)}mm（规范下限 150mm），开孔易撞吊顶边龙骨并产生刺眼切墙光斑。`,
          suggestion: `将 ${light.code} 向室内侧挪至距墙 250–350mm 处，避开边龙骨并呈现柔和光弧。`,
        })
      } else if (
        wallDistMm > 600 &&
        (light.deviceType === 'spotlight' || roomAreaSqm === null || roomAreaSqm >= 6)
      ) {
        pushForPoint(light, {
          id: `light-wall-far:${light.id}`,
          ruleId: 'downlight-wall-too-far',
          category: 'lighting_circuit',
          severity: 'warning',
          title: `${light.code} 离墙偏远（约 ${Math.round(wallDistMm)}mm）`,
          reason: `${light.label}(${light.code})距最近墙面约 ${Math.round(wallDistMm)}mm（洗墙建议 250–600mm），离墙过远会丢失洗墙层次感或直射沙发/床头眩光。`,
          suggestion: `如为洗墙照明请移至距墙 300–450mm；若有意居中做基础照明可忽略此条。`,
        })
      }
    }
  }

  const allLights = auditPoints.filter((p) => p.categorySlug === 'lighting')
  for (const sw of switches) {
    const explicitBound =
      (Array.isArray(sw.customData.controls) && sw.customData.controls.length > 0) ||
      (Array.isArray(sw.customData.boundLights) && sw.customData.boundLights.length > 0)
    if (explicitBound) continue
    const sameRoom = allLights.some(
      (l) =>
        (sw.areaId && l.areaId && sw.areaId === l.areaId) ||
        (sw.roomName && l.roomName && sw.roomName === l.roomName),
    )
    if (sameRoom) continue
    const nearby =
      sw.hasCoords &&
      allLights.some((l) => l.hasCoords && dist2D(sw.xMm, sw.yMm, l.xMm, l.yMm) <= 3500)
    if (nearby) continue

    pushForPoint(sw, {
      id: `orphan-switch:${sw.id}`,
      ruleId: 'orphan-switch-circuit',
      category: 'lighting_circuit',
      severity: allLights.length > 0 ? 'error' : 'warning',
      title: `${sw.code} 开关回路孤立未绑灯具`,
      reason: `${sw.label}(${sw.code})${sw.roomName ? `（${sw.roomName}）` : ''}所在区域及周边 3.5m 内未见受控灯具，存在空开回路或漏布照明风险。`,
      suggestion: `在${sw.roomName || '周边区域'}补齐对应灯具点位，或确认其仅作无线场景开关使用。`,
    })
  }

  /* ---- 规则 6：设备误重叠（间距 <300mm）与大房间缺雷达/AP 覆盖提示 ---- */
  const positionedPoints = auditPoints.filter((p) => p.hasCoords)
  for (let i = 0; i < positionedPoints.length; i++) {
    for (let j = i + 1; j < positionedPoints.length; j++) {
      const a = positionedPoints[i]!
      const b = positionedPoints[j]!
      const dMm = dist2D(a.xMm, a.yMm, b.xMm, b.yMm)
      if (dMm >= 300) continue
      const [first, second] = a.id < b.id ? [a, b] : [b, a]
      const severe = dMm < 120
      pushForPoint(first, {
        id: `overlap:${first.id}:${second.id}`,
        ruleId: 'device-overlap',
        category: 'spacing_coverage',
        severity: severe ? 'error' : 'warning',
        title: `${first.code} 与 ${second.code} 间距过近（${Math.round(dMm)}mm）`,
        reason: `${first.label}(${first.code})与${second.label}(${second.code})中心间距仅约 ${Math.round(dMm)}mm（小于 300mm 最小间距），疑似重复误贴或底盒/灯孔打架。`,
        suggestion: severe
          ? `核对是否重复放置并删除多余点位，或至少拉开至 300mm 以上。`
          : `建议拉开间距至 ≥300mm，如系联排 86 底盒安装可忽略此条。`,
        relatedPointIds: [first.id, second.id],
        roomName: first.roomName ?? second.roomName,
      })
    }
  }

  const radars = auditPoints.filter((p) => p.deviceType === 'motion-sensor')
  const aps = auditPoints.filter((p) => AP_TYPES.has(p.deviceType))
  const coverageRooms: Array<{
    key: string
    name: string
    areaSqm: number
    centroidMm: Twin3dVec2Mm
    centroidScene: [number, number]
    inRoomPoints: AuditPoint[]
  }> = []

  if (has3dShell && rooms3d.length > 0 && projector) {
    for (const r of rooms3d) {
      if (r.polygon.length < 3 || !HABITABLE_ROOM_TYPES.has(r.type)) continue
      const areaSqm = polygonAreaMm2(r.polygon) / 1_000_000
      if (areaSqm < 16) continue
      const cMm = polygonCentroid(r.polygon)
      const inRoom = auditPoints.filter(
        (p) => p.hasCoords && pointInPolygonWithMargin(p.xMm, p.yMm, r.polygon),
      )
      coverageRooms.push({
        key: r.id,
        name: r.name,
        areaSqm,
        centroidMm: cMm,
        centroidScene:
          inRoom.length > 0
            ? [inRoom[0]!.cx, inRoom[0]!.cy]
            : projector.unprojectMmToScene(cMm[0], cMm[1]),
        inRoomPoints: inRoom,
      })
    }
  } else {
    for (const a of areas) {
      if (!HABITABLE_ROOM_TYPES.has(a.areaType)) continue
      const outline = areaOutline(a)
      const areaSqm = (polygonAreaMm2(outline) * mmPerUnit * mmPerUnit) / 1_000_000
      if (areaSqm < 16) continue
      const cScene = polygonCentroid(outline)
      coverageRooms.push({
        key: a.id,
        name: a.name,
        areaSqm,
        centroidMm: [
          Math.round((cScene[0] - (sheet?.x ?? 0)) * mmPerUnit),
          Math.round((cScene[1] - (sheet?.y ?? 0)) * mmPerUnit),
        ],
        centroidScene: [Math.round(cScene[0]), Math.round(cScene[1])],
        inRoomPoints: auditPoints.filter((p) => p.areaId === a.id),
      })
    }
  }

  for (const room of coverageRooms) {
    const rep = room.inRoomPoints[0] ?? null
    const base = {
      pointId: rep?.id ?? null,
      pointCode: rep?.code ?? null,
      sheetId: sheet?.id ?? null,
      roomName: room.name,
      coords: rep ? ([rep.cx, rep.cy] as [number, number]) : room.centroidScene,
      coordsMm: rep ? ([rep.xMm, rep.yMm] as [number, number]) : room.centroidMm,
    }
    const hasRadar =
      room.inRoomPoints.some((p) => p.deviceType === 'motion-sensor') ||
      radars.some(
        (r) => r.hasCoords && dist2D(r.xMm, r.yMm, room.centroidMm[0], room.centroidMm[1]) <= 2500,
      )
    if (!hasRadar) {
      push({
        ...base,
        id: `coverage-radar:${room.key}`,
        ruleId: 'large-room-missing-radar',
        category: 'spacing_coverage',
        severity: 'warning',
        title: `${room.name}（约 ${Math.round(room.areaSqm)}㎡）缺人体雷达`,
        reason: `${room.name}面积约 ${room.areaSqm.toFixed(1)}㎡ 且周边未布置人体/存在传感器，难以实现人来灯亮、久坐不误关等无感联动。`,
        suggestion: `建议在${room.name}吊顶或斜对活动区补配 1 个毫米波人体存在雷达。`,
      })
    }
    if (room.areaSqm >= 22) {
      const hasAp =
        room.inRoomPoints.some((p) => AP_TYPES.has(p.deviceType)) ||
        aps.some(
          (ap) =>
            ap.hasCoords && dist2D(ap.xMm, ap.yMm, room.centroidMm[0], room.centroidMm[1]) <= 6000,
        )
      if (!hasAp) {
        push({
          ...base,
          id: `coverage-ap:${room.key}`,
          ruleId: 'large-room-missing-ap',
          category: 'spacing_coverage',
          severity: 'warning',
          title: `${room.name}（约 ${Math.round(room.areaSqm)}㎡）缺 WiFi AP`,
          reason: `${room.name}面积约 ${room.areaSqm.toFixed(1)}㎡ 且 6m 范围内无 AP/路由节点，穿墙后 5GHz 信号易掉速或漫游断流。`,
          suggestion: `建议在${room.name}中心吊顶补配 1 个吸顶 AP 或靠墙增设面板 AP。`,
        })
      }
    }
  }

  return { findings, used3d: has3dShell }
}

/** 统一入口：对项目 2D 点位图（及可选 3D 白模壳体）运行毫秒级避坑体检，空/脏数据静默返回空结论。 */
export function auditPointMap(input: PointMapAuditInput | null | undefined): PointMapAuditReport {
  const empty: PointMapAuditReport = {
    mode: '2d_fallback',
    validPointCount: 0,
    findings: [],
    errorCount: 0,
    warningCount: 0,
    summaryText: '',
  }
  if (!input) return empty

  const effectiveScene: Partial<StoredScene> | null = input.scene
    ? input.scene
    : input.twinPayload
      ? synthesizeSceneFromTwinPayload(input.twinPayload)
      : null
  if (!effectiveScene) return empty

  const validCustomData = extractValidPointMapPoints(effectiveScene)
  if (validCustomData.length === 0) return empty

  const analyzed = analyzeScene(effectiveScene)
  const targetSheetId =
    typeof input.sheetId === 'string' && input.sheetId.trim()
      ? input.sheetId.trim()
      : (input.twinPayload?.sheet?.id ?? null)

  const { sheets, areas, points, customDataById, validCount } = resolveSheetPoints(
    effectiveScene,
    analyzed,
    validCustomData,
    targetSheetId,
  )
  if (validCount === 0 || points.length === 0) return empty

  const availableSheetIds = sheets.map((s) => s.id)
  const primarySheetId = sheets[0]?.id ?? null
  const allFindings: PointMapAuditFinding[] = []
  let any3d = false

  if (sheets.length > 0) {
    for (const sheet of sheets) {
      const isPrimary = sheet.id === primarySheetId
      const sheetAreas = areas.filter((a) => a.sheetId === sheet.id || (isPrimary && !a.sheetId))
      const sheetPoints = points.filter((p) => p.sheetId === sheet.id || (isPrimary && !p.sheetId))
      if (sheetPoints.length === 0) continue
      const shell =
        input.twinPayload?.shell &&
        (!input.twinPayload.sheet?.id || input.twinPayload.sheet.id === sheet.id)
          ? input.twinPayload.shell
          : resolveTwin3dShellForSheet(input.twin3d, {
              requestedSheetId: sheet.id,
              availableSheetIds,
              primarySheetId,
            }).shell
      const res = runSheetAudit({
        sheet,
        sheetKey: sheet.id,
        areas: sheetAreas,
        points: sheetPoints,
        customDataById,
        shell,
      })
      if (res.used3d) any3d = true
      allFindings.push(...res.findings)
    }
  } else {
    const shell =
      input.twinPayload?.shell ??
      resolveTwin3dShellForSheet(input.twin3d, {
        requestedSheetId: targetSheetId,
        availableSheetIds,
        primarySheetId,
      }).shell
    const res = runSheetAudit({
      sheet: null,
      sheetKey: targetSheetId ?? 'default',
      areas,
      points,
      customDataById,
      shell,
    })
    if (res.used3d) any3d = true
    allFindings.push(...res.findings)
  }

  allFindings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1
    const ca = CATEGORY_ORDER[a.category] ?? 99
    const cb = CATEGORY_ORDER[b.category] ?? 99
    if (ca !== cb) return ca - cb
    return a.id.localeCompare(b.id)
  })

  let errorCount = 0
  let warningCount = 0
  for (const f of allFindings) {
    if (f.severity === 'error') errorCount++
    else warningCount++
  }

  return {
    mode: any3d ? '3d_geometry' : '2d_fallback',
    validPointCount: validCount,
    findings: allFindings,
    errorCount,
    warningCount,
    summaryText: formatAuditSummaryText(validCount, errorCount, warningCount),
  }
}
