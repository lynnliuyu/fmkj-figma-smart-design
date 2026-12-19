/**
 * 智能家居强弱电线材 / 底盒 / 穿线管施工工程量（BOM）纯 TS 计算引擎（Issue #770）。
 *
 * 设计红线：
 * - 零 DOM / React / Three / Next 依赖，可在服务端、浏览器、打印交底单、DXF 导出与单测中同源复用；
 * - 严格复用 `extractValidPointMapPoints` 剔除脏图元，严格复用 `wiringSpecOf` 分类布线属性。
 */
import { extractValidPointMapPoints } from '@/app/(frontend)/(workspace)/projects/[id]/quotes/quote-drift'
import { wiringSpecOf, type WiringSpec } from '@/app/(frontend)/print/_components/wiring-spec'
import { isDeviceType, isWifiApAlias } from '@/lib/device-types'
import { isPointData, type PointCustomData } from '@/lib/point-map-items'
import {
  analyzeScene,
  type AreaInfo,
  type PointInfo,
  type SceneEl,
  type SheetInfo,
  type StoredScene,
} from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'

/** 未标定图纸时的默认估算比例（标准户型宽约 14m）。 */
export const CAD_ESTIMATED_MM_PER_UNIT = 14_000 / (SHEET.width * (1 - 2 * SHEET.padding))

const NON_POINT_KINDS = new Set(['sheet', 'sheet-title', 'area', 'area-label', 'label'])
const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const WALL_BOX_86_TYPES = new Set([
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'touch-panel',
  'socket',
  'socket-double',
  'socket-usb',
  'ap-node',
  'network-panel',
])
const STANDARD_BOX_86_TYPES = new Set([
  'socket',
  'socket-double',
  'socket-usb',
  'curtain-track',
  'ap-node',
  'network-panel',
])
const WEAK_HUB_TYPES = new Set(['ac-router', 'gateway'])

export type RoomWiringBom = {
  roomId: string
  roomName: string
  totalPoints: number
  deepBox86Count: number
  standardBox86Count: number
  cat6aDropCount: number
  power220vCount: number
  lightingCount: number
  wirelessPointCount: number
}

export type WiringBomSummary = {
  validPointCount: number
  calibrated: boolean
  /** 86 型零火深底盒（≥50mm）数量（智能开关 + 中控屏） */
  deepBox86Count: number
  /** 建议连体底盒参考组数（同图纸间距 ≤450mm 的并排墙面 86 底盒聚类） */
  multiGangBoxGroupCount: number
  /** 86 型标准底盒参考数量（插座 / 面板 AP / 网络面板 / 窗帘盒插座） */
  standardBox86Count: number
  /** 超六类 Cat6A 弱电网线点位数（弱电箱直通） */
  cat6aDropCount: number
  /** 超六类 Cat6A 弱电网线估算总米数（含竖向引下与 15% 损耗） */
  cat6aEstimatedMeters: number
  /** BV2.5 强电估算总米数（零火主干 + 220V 插座/窗帘/空调供电） */
  bv25EstimatedMeters: number
  /** BV1.5 照明控制回路估算总米数（开关至受控灯具） */
  bv15EstimatedMeters: number
  /** Φ20 PVC 穿线管参考根数（按国标 4m/根计） */
  pvcConduitPipes: number
  /** 免布线无线点位数量（电池传感 / 智能门锁等） */
  wirelessPointCount: number
  /** 分房间工程量汇总 */
  rooms: RoomWiringBom[]
  /** 工程估算口径说明 */
  estimationNote: string
}

export type WiringBomInput = {
  scene: Partial<StoredScene> | null | undefined
  /** 可选：显式指定像素比例（px / 米），优先级高于图纸自带 mmPerUnit */
  scalePxPerMeter?: number | null
  /** 可选：限定仅统计某一楼层图纸 */
  sheetId?: string | null
}

export type ResolvedValidSceneData = {
  sheets: SheetInfo[]
  areas: AreaInfo[]
  points: PointInfo[]
  validCount: number
}

/** 100% 复用 extractValidPointMapPoints 清洗脏图元并返回带坐标的去重有效点位集合。 */
export function extractValidSceneData(
  scene: Partial<StoredScene> | null | undefined,
  sheetId?: string | null,
): ResolvedValidSceneData {
  if (!scene) return { sheets: [], areas: [], points: [], validCount: 0 }
  const validCustomData = extractValidPointMapPoints(scene)
  const analyzed = analyzeScene(scene)
  const scopedId = typeof sheetId === 'string' && sheetId.trim() ? sheetId.trim() : null
  const primarySheet = analyzed.sheets[0] ?? null
  const scopedSheet = scopedId ? (analyzed.sheets.find((s) => s.id === scopedId) ?? null) : null
  const isPrimaryTarget = !scopedSheet || !primarySheet || scopedSheet.id === primarySheet.id

  const sheets = scopedSheet ? [scopedSheet] : analyzed.sheets
  const areas = scopedSheet
    ? analyzed.areas.filter((a) => a.sheetId === scopedSheet.id || (isPrimaryTarget && !a.sheetId))
    : analyzed.areas

  if (validCustomData.length === 0) {
    return { sheets, areas, points: [], validCount: 0 }
  }

  const rawElements = (scene.elements ?? []) as Array<
    SceneEl & { customData?: PointCustomData & { kind?: unknown } }
  >
  const validIds = new Set<string>()
  for (const el of rawElements) {
    if (!el || typeof el !== 'object' || el.isDeleted) continue
    if (typeof el.type === 'string' && el.type && el.type !== 'image') continue
    if (typeof el.customData?.kind === 'string' && NON_POINT_KINDS.has(el.customData.kind)) continue
    if (!isPointData(el.customData)) continue
    if (typeof el.id === 'string' && el.id) validIds.add(el.id)
  }

  const seenPointIds = new Set<string>()
  const dedupedPoints: PointInfo[] = []
  for (const pt of analyzed.points) {
    if (!validIds.has(pt.id) || seenPointIds.has(pt.id)) continue
    seenPointIds.add(pt.id)
    dedupedPoints.push(pt)
  }

  const points = scopedSheet
    ? dedupedPoints.filter((p) => p.sheetId === scopedSheet.id || (isPrimaryTarget && !p.sheetId))
    : dedupedPoints

  return {
    sheets,
    areas,
    points,
    validCount: scopedSheet ? points.length : Math.min(validCustomData.length, points.length),
  }
}

export function resolveSheetMmPerUnit(
  sheet: SheetInfo | null | undefined,
  scalePxPerMeter?: number | null,
): { mmPerUnit: number; calibrated: boolean } {
  if (
    typeof scalePxPerMeter === 'number' &&
    Number.isFinite(scalePxPerMeter) &&
    scalePxPerMeter > 0
  ) {
    return { mmPerUnit: 1000 / scalePxPerMeter, calibrated: true }
  }
  if (sheet?.mmPerUnit && Number.isFinite(sheet.mmPerUnit) && sheet.mmPerUnit > 0) {
    return { mmPerUnit: sheet.mmPerUnit, calibrated: true }
  }
  return { mmPerUnit: CAD_ESTIMATED_MM_PER_UNIT, calibrated: false }
}

function normalizedType(dt: string): string {
  if (isDeviceType(dt)) return dt
  if (isWifiApAlias(dt)) return 'ap-node'
  return 'other'
}

function isFiniteXY(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y)
}

function manhattanMeters(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  mmPerUnit: number,
): number {
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(ay) ||
    !Number.isFinite(bx) ||
    !Number.isFinite(by) ||
    !Number.isFinite(mmPerUnit) ||
    mmPerUnit <= 0
  ) {
    return 0
  }
  const meters = ((Math.abs(ax - bx) + Math.abs(ay - by)) * mmPerUnit) / 1000
  return Number.isFinite(meters) && meters >= 0 ? meters : 0
}

function safeCeilNonNeg(v: number): number {
  return Number.isFinite(v) && v > 0 ? Math.ceil(v) : 0
}

/**
 * 计算项目及分房间的强弱电底盒 / 线材 / PVC 穿线管施工工程量（BOM）。
 * 空项目、无点位或脏输入均安全返回全 0 结果，永不抛错。
 */
export function computeWiringBom(input: WiringBomInput | null | undefined): WiringBomSummary {
  const emptyNote =
    '工程估算口径：按单程曼哈顿敷设路径 + 3.5m 竖向引下余量 + 15% 工艺损耗估算（BV2.5 强电采购请按三线、BV1.5 照明按双线增配；Φ20 PVC 管按 4m/根计），实际采购以现场水电实测放线为准。'
  if (!input?.scene) {
    return {
      validPointCount: 0,
      calibrated: false,
      deepBox86Count: 0,
      multiGangBoxGroupCount: 0,
      standardBox86Count: 0,
      cat6aDropCount: 0,
      cat6aEstimatedMeters: 0,
      bv25EstimatedMeters: 0,
      bv15EstimatedMeters: 0,
      pvcConduitPipes: 0,
      wirelessPointCount: 0,
      rooms: [],
      estimationNote: emptyNote,
    }
  }

  const { sheets, areas, points, validCount } = extractValidSceneData(input.scene, input.sheetId)
  const primarySheet = sheets[0] ?? null
  const primaryScale = resolveSheetMmPerUnit(primarySheet, input.scalePxPerMeter)

  if (validCount === 0 || points.length === 0) {
    return {
      validPointCount: 0,
      calibrated: primaryScale.calibrated,
      deepBox86Count: 0,
      multiGangBoxGroupCount: 0,
      standardBox86Count: 0,
      cat6aDropCount: 0,
      cat6aEstimatedMeters: 0,
      bv25EstimatedMeters: 0,
      bv15EstimatedMeters: 0,
      pvcConduitPipes: 0,
      wirelessPointCount: 0,
      rooms: [],
      estimationNote: emptyNote,
    }
  }

  const sheetById = new Map(sheets.map((s) => [s.id, s]))
  const areaById = new Map(areas.map((a) => [a.id, a]))

  let anyCalibrated = primaryScale.calibrated
  const scaleOf = (pt: PointInfo) => {
    const s = resolveSheetMmPerUnit(
      pt.sheetId ? sheetById.get(pt.sheetId) : primarySheet,
      input.scalePxPerMeter,
    )
    if (s.calibrated) anyCalibrated = true
    return s.mmPerUnit
  }

  let deepBox86Count = 0
  let standardBox86Count = 0
  let cat6aDropCount = 0
  let wirelessPointCount = 0
  let cat6aMetersRaw = 0
  let bv25MetersRaw = 0
  let bv15MetersRaw = 0

  const roomMap = new Map<string, RoomWiringBom>()
  const ensureRoom = (pt: PointInfo): RoomWiringBom => {
    const area = pt.areaId ? areaById.get(pt.areaId) : undefined
    const key = area?.id ?? '__public__'
    let row = roomMap.get(key)
    if (!row) {
      row = {
        roomId: key,
        roomName: area?.name ?? '公共区域',
        totalPoints: 0,
        deepBox86Count: 0,
        standardBox86Count: 0,
        cat6aDropCount: 0,
        power220vCount: 0,
        lightingCount: 0,
        wirelessPointCount: 0,
      }
      roomMap.set(key, row)
    }
    return row
  }

  // 按图纸查找弱电汇聚基准点（AC 路由 / 网关）与强电汇聚起点（仅接受有限坐标点位）
  const hubsBySheet = new Map<string, PointInfo>()
  const switchesBySheet = new Map<string, PointInfo[]>()
  for (const pt of points) {
    if (!isFiniteXY(pt.cx, pt.cy)) continue
    const dt = normalizedType(pt.deviceType)
    const sk = pt.sheetId ?? '__default__'
    if (WEAK_HUB_TYPES.has(dt) && !hubsBySheet.has(sk)) {
      hubsBySheet.set(sk, pt)
    }
    if (SWITCH_TYPES.has(dt)) {
      const list = switchesBySheet.get(sk) ?? []
      list.push(pt)
      switchesBySheet.set(sk, list)
    }
  }

  const wallBoxPointsBySheet = new Map<string, Array<{ pt: PointInfo; mmPerUnit: number }>>()

  for (const pt of points) {
    const dt = normalizedType(pt.deviceType)
    const spec: WiringSpec = wiringSpecOf(dt)
    const mmPerUnit = scaleOf(pt)
    const sk = pt.sheetId ?? '__default__'
    const sheet = pt.sheetId ? sheetById.get(pt.sheetId) : primarySheet
    const hub = hubsBySheet.get(sk) ?? null
    const sheetOriginValid =
      sheet &&
      Number.isFinite(sheet.x) &&
      Number.isFinite(sheet.y) &&
      Number.isFinite(sheet.width) &&
      Number.isFinite(sheet.height)
    const originX = hub
      ? hub.cx
      : sheetOriginValid
        ? sheet.x + sheet.width * 0.12
        : Number.isFinite(pt.cx)
          ? pt.cx
          : 0
    const originY = hub
      ? hub.cy
      : sheetOriginValid
        ? sheet.y + sheet.height * 0.12
        : Number.isFinite(pt.cy)
          ? pt.cy
          : 0

    const room = ensureRoom(pt)
    room.totalPoints++

    if (WALL_BOX_86_TYPES.has(dt) && isFiniteXY(pt.cx, pt.cy)) {
      const list = wallBoxPointsBySheet.get(sk) ?? []
      list.push({ pt, mmPerUnit })
      wallBoxPointsBySheet.set(sk, list)
    }

    if (STANDARD_BOX_86_TYPES.has(dt)) {
      standardBox86Count++
      room.standardBox86Count++
    }

    if (spec.category === 'zero-live') {
      deepBox86Count++
      room.deepBox86Count++
      const runM = Math.max(4.5, manhattanMeters(pt.cx, pt.cy, originX, originY, mmPerUnit))
      bv25MetersRaw += (runM + 3.2) * 1.15
    } else if (spec.category === 'network') {
      if (dt !== 'ac-router') {
        cat6aDropCount++
        room.cat6aDropCount++
        const runM = Math.max(6, manhattanMeters(pt.cx, pt.cy, originX, originY, mmPerUnit))
        cat6aMetersRaw += (runM + 3.5) * 1.15
      } else {
        // AC 路由本体一般位于弱电箱内，计入强电供电短引线
        bv25MetersRaw += 3.5
      }
    } else if (spec.category === 'power-220v') {
      room.power220vCount++
      const runM = Math.max(5.5, manhattanMeters(pt.cx, pt.cy, originX, originY, mmPerUnit))
      bv25MetersRaw += (runM + 3.5) * 1.15
    } else if (spec.category === 'lighting') {
      room.lightingCount++
      const sheetSwitches = switchesBySheet.get(sk) ?? []
      let bestSwitchDistM = 4.5
      let found = false
      for (const sw of sheetSwitches) {
        if (pt.areaId && sw.areaId && pt.areaId !== sw.areaId) continue
        const d = manhattanMeters(pt.cx, pt.cy, sw.cx, sw.cy, mmPerUnit)
        if (!found || d < bestSwitchDistM) {
          bestSwitchDistM = d
          found = true
        }
      }
      if (!found && sheetSwitches.length > 0) {
        bestSwitchDistM = Math.min(
          10,
          ...sheetSwitches.map((sw) => manhattanMeters(pt.cx, pt.cy, sw.cx, sw.cy, mmPerUnit)),
        )
      }
      bv15MetersRaw += (Math.max(2.5, bestSwitchDistM) + 2.2) * 1.15
    } else {
      wirelessPointCount++
      room.wirelessPointCount++
    }
  }

  // 连通分量聚类统计并排墙面 86 底盒（间距 ≤450mm => 建议采用连体底盒）
  let multiGangBoxGroupCount = 0
  for (const entries of wallBoxPointsBySheet.values()) {
    const visited = new Set<number>()
    for (let i = 0; i < entries.length; i++) {
      if (visited.has(i)) continue
      const queue = [i]
      visited.add(i)
      let clusterSize = 0
      while (queue.length > 0) {
        const cur = queue.pop()!
        clusterSize++
        const a = entries[cur]!
        for (let j = 0; j < entries.length; j++) {
          if (visited.has(j)) continue
          const b = entries[j]!
          const distMm = Math.hypot(a.pt.cx - b.pt.cx, a.pt.cy - b.pt.cy) * a.mmPerUnit
          if (Number.isFinite(distMm) && distMm <= 450) {
            visited.add(j)
            queue.push(j)
          }
        }
      }
      if (clusterSize >= 2) multiGangBoxGroupCount++
    }
  }

  const cat6aEstimatedMeters = safeCeilNonNeg(cat6aMetersRaw)
  const bv25EstimatedMeters = safeCeilNonNeg(bv25MetersRaw)
  const bv15EstimatedMeters = safeCeilNonNeg(bv15MetersRaw)
  const totalConduitMeters =
    cat6aEstimatedMeters * 0.85 + bv25EstimatedMeters * 0.75 + bv15EstimatedMeters * 0.75
  const pvcConduitPipes = safeCeilNonNeg(totalConduitMeters / 4)

  const rooms = [...roomMap.values()].sort(
    (a, b) =>
      (a.roomId === '__public__' ? 1 : 0) - (b.roomId === '__public__' ? 1 : 0) ||
      b.totalPoints - a.totalPoints ||
      a.roomName.localeCompare(b.roomName, 'zh-CN'),
  )

  const estimationNote = anyCalibrated
    ? '工程估算口径：基于已标定比例按单程曼哈顿路径 + 3.5m 竖向引下余量 + 15% 工艺损耗估算（BV2.5 强电采购请按三线、BV1.5 照明按双线增配；Φ20 PVC 管按 4m/根计），实际采购以现场实测放线为准。'
    : '工程估算口径：当前图纸未标定比例，暂按标准户型尺寸估算单程曼哈顿路径 + 3.5m 竖向余量 + 15% 损耗（BV2.5 强电采购请按三线、BV1.5 照明按双线增配；Φ20 PVC 管按 4m/根计），标定比例后可获更精准米数。'

  return {
    validPointCount: validCount,
    calibrated: anyCalibrated,
    deepBox86Count,
    multiGangBoxGroupCount,
    standardBox86Count,
    cat6aDropCount,
    cat6aEstimatedMeters,
    bv25EstimatedMeters,
    bv15EstimatedMeters,
    pvcConduitPipes,
    wirelessPointCount,
    rooms,
    estimationNote,
  }
}
