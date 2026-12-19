/**
 * 智能家居强弱电线材 / 底盒 / 穿线管施工工程量（BOM）纯 TS 计算引擎（Issue #770 / #773）。
 *
 * 设计红线：
 * - 零 DOM / React / Three / Next 依赖，可在服务端、浏览器、打印交底单、DXF 导出与单测中同源复用；
 * - 严格复用 `iterateValidPointElements` / `scopeSceneToSheet` 与 `wiringSpecOf`；
 * - 严格约束 `mmPerUnit` 至合理区间 `[0.5, 200]`，并对所有坐标/比例做有限性防护，杜绝 NaN/DoS。
 */
import { wiringSpecOf, type WiringSpec } from '@/app/(frontend)/print/_components/wiring-spec'
import {
  ESTIMATED_MM_PER_UNIT,
  normalizeDeviceType,
  STANDARD_BOX_86_TYPES,
  SWITCH_TYPES,
  WALL_BOX_86_TYPES,
  WEAK_HUB_TYPES,
} from '@/lib/device-groups'
import { iterateValidPointElements, scopeSceneToSheet } from '@/lib/point-filter'
import {
  analyzeScene,
  type AreaInfo,
  type PointInfo,
  type SheetInfo,
  type StoredScene,
} from '@/lib/point-scene'

/** 未标定图纸时的默认估算比例（与点位体检引擎同源复用）。 */
export const CAD_ESTIMATED_MM_PER_UNIT = ESTIMATED_MM_PER_UNIT

/** 合理户型图纸比例边界（mm/场景单位）：防异常/恶意数据放大坐标打爆服务端（R3）。 */
export const DXF_MM_PER_UNIT_MIN = 0.5
export const DXF_MM_PER_UNIT_MAX = 200

export type CalibrationStatus = 'all' | 'partial' | 'none'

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
  /** 全部参与统计的楼层图纸均已标定比例时为 true（Y10：混合标定不再误报已标定） */
  calibrated: boolean
  /** 标定完整度：all = 全部楼层已标定；partial = 部分楼层未标定；none = 未标定 */
  calibrationStatus: CalibrationStatus
  /** 86 型零火深底盒（≥50mm）数量（智能开关 + 中控屏） */
  deepBox86Count: number
  /** 建议连体底盒参考组数（同图纸间距 ≤450mm 的并排墙面 86 底盒聚类） */
  multiGangBoxGroupCount: number
  /** 86 型标准底盒参考数量（插座 / 面板 AP / 网络面板 / 窗帘盒插座 / 车库门控） */
  standardBox86Count: number
  /** 超六类 Cat6A 弱电网线点位数（弱电箱直通） */
  cat6aDropCount: number
  /** 超六类 Cat6A 弱电网线估算总米数（含竖向引下与 15% 损耗） */
  cat6aEstimatedMeters: number
  /** BV2.5 强电估算单程路径总米数（零火主干 + 220V 插座/窗帘/空调/常电传感供电） */
  bv25EstimatedMeters: number
  /** BV1.5 照明控制回路估算单程路径总米数（按房间开关→首灯→灯间串联 MST 估算） */
  bv15EstimatedMeters: number
  /** 新能源充电桩 6mm² 专线回路数（独立入户专线，需单独配线） */
  evDedicatedCircuitCount: number
  /** Φ20 PVC 穿线管参考根数（按国标 4m/根计） */
  pvcConduitPipes: number
  /** 免布线无线点位数量（显式电池传感 / 智能门锁等） */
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
  /** 可选：复用调用方已解析的场景数据，避免重复 analyzeScene（G4） */
  preResolved?: ResolvedValidSceneData
}

export type ResolvedValidSceneData = {
  sheets: SheetInfo[]
  areas: AreaInfo[]
  points: PointInfo[]
  validCount: number
  primarySheetId: string | null
  availableSheetIds: string[]
}

/** 复用 `iterateValidPointElements` + `scopeSceneToSheet` 单次解析并返回去重有效点位（G2/G3/G4）。 */
export function extractValidSceneData(
  scene: Partial<StoredScene> | null | undefined,
  sheetId?: string | null,
): ResolvedValidSceneData {
  if (!scene) {
    return {
      sheets: [],
      areas: [],
      points: [],
      validCount: 0,
      primarySheetId: null,
      availableSheetIds: [],
    }
  }
  const validEntries = iterateValidPointElements(scene)
  const analyzed = analyzeScene(scene)

  if (validEntries.length === 0) {
    const scopedEmpty = scopeSceneToSheet(analyzed, [], sheetId)
    return {
      sheets: scopedEmpty.sheets,
      areas: scopedEmpty.areas,
      points: [],
      validCount: 0,
      primarySheetId: scopedEmpty.primarySheetId,
      availableSheetIds: scopedEmpty.availableSheetIds,
    }
  }

  const validIds = new Set<string>()
  for (const { id } of validEntries) {
    if (id) validIds.add(id)
  }

  const seenPointIds = new Set<string>()
  const dedupedPoints: PointInfo[] = []
  for (const pt of analyzed.points) {
    if (!validIds.has(pt.id) || seenPointIds.has(pt.id)) continue
    seenPointIds.add(pt.id)
    dedupedPoints.push(pt)
  }

  const scoped = scopeSceneToSheet(analyzed, dedupedPoints, sheetId)
  return {
    sheets: scoped.sheets,
    areas: scoped.areas,
    points: scoped.points,
    validCount: scoped.scopedSheet
      ? scoped.points.length
      : Math.min(validEntries.length, scoped.points.length),
    primarySheetId: scoped.primarySheetId,
    availableSheetIds: scoped.availableSheetIds,
  }
}

export function clampMmPerUnit(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return CAD_ESTIMATED_MM_PER_UNIT
  return Math.min(DXF_MM_PER_UNIT_MAX, Math.max(DXF_MM_PER_UNIT_MIN, raw))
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
    return { mmPerUnit: clampMmPerUnit(1000 / scalePxPerMeter), calibrated: true }
  }
  if (sheet?.mmPerUnit && Number.isFinite(sheet.mmPerUnit) && sheet.mmPerUnit > 0) {
    return { mmPerUnit: clampMmPerUnit(sheet.mmPerUnit), calibrated: true }
  }
  return { mmPerUnit: CAD_ESTIMATED_MM_PER_UNIT, calibrated: false }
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
 * Y11：计算同房间受控灯具的「开关 → 首灯 → 灯间 Prim MST 串联」单程敷设路径（米）。
 * 替代星型重复从开关分别拉到每盏灯，避免客厅多筒射灯高估 2–4 倍。
 */
function estimateRoomLightingChainMeters(
  lights: readonly PointInfo[],
  roomSwitches: readonly PointInfo[],
  sheetSwitches: readonly PointInfo[],
  mmPerUnit: number,
): number {
  if (lights.length === 0) return 0
  const finiteLights = lights.filter((l) => isFiniteXY(l.cx, l.cy))
  const nonFiniteCount = lights.length - finiteLights.length
  const candidateSwitches = (roomSwitches.length > 0 ? roomSwitches : sheetSwitches).filter((s) =>
    isFiniteXY(s.cx, s.cy),
  )

  let pathMeters = 0
  if (finiteLights.length > 0) {
    // 1. 选距离开关最近的首灯（无开关时按默认 3.2m 进线）
    let rootIdx = 0
    let entryRunM = 3.2
    if (candidateSwitches.length > 0) {
      let bestD = Infinity
      for (let i = 0; i < finiteLights.length; i++) {
        const l = finiteLights[i]!
        for (const sw of candidateSwitches) {
          const d = manhattanMeters(l.cx, l.cy, sw.cx, sw.cy, mmPerUnit)
          if (d < bestD) {
            bestD = d
            rootIdx = i
          }
        }
      }
      entryRunM = Math.max(2.2, Math.min(12, bestD))
    }
    // 开关竖向引上 1.8m + 水平至首灯
    pathMeters += entryRunM + 1.8

    // 2. Prim 最小生成树（标准 distToTree[] O(n²)）串联房间内其余灯具（每灯另加 0.6m 吊顶穿线/接线余量）
    const n = finiteLights.length
    const visited = new Uint8Array(n)
    const distToTree = new Float64Array(n).fill(Infinity)
    visited[rootIdx] = 1
    const rootPt = finiteLights[rootIdx]!
    for (let v = 0; v < n; v++) {
      if (v === rootIdx) continue
      const pv = finiteLights[v]!
      distToTree[v] = manhattanMeters(rootPt.cx, rootPt.cy, pv.cx, pv.cy, mmPerUnit)
    }
    for (let step = 1; step < n; step++) {
      let bestNext = -1
      let bestEdge = Infinity
      for (let v = 0; v < n; v++) {
        if (!visited[v] && distToTree[v]! < bestEdge) {
          bestEdge = distToTree[v]!
          bestNext = v
        }
      }
      if (bestNext < 0 || !Number.isFinite(bestEdge)) break
      visited[bestNext] = 1
      pathMeters += Math.max(0.8, bestEdge) + 0.6
      const pNew = finiteLights[bestNext]!
      for (let v = 0; v < n; v++) {
        if (visited[v]) continue
        const pv = finiteLights[v]!
        const d = manhattanMeters(pNew.cx, pNew.cy, pv.cx, pv.cy, mmPerUnit)
        if (d < distToTree[v]!) distToTree[v] = d
      }
    }
  }
  if (nonFiniteCount > 0) {
    pathMeters += nonFiniteCount * 2.5
  }
  return pathMeters * 1.15
}

/**
 * 计算项目及分房间的强弱电底盒 / 线材 / PVC 穿线管施工工程量（BOM）。
 * 空项目、无点位或脏输入均安全返回全 0 结果，永不抛错或输出 NaN。
 */
export function computeWiringBom(input: WiringBomInput | null | undefined): WiringBomSummary {
  const emptyNote =
    '工程估算口径：按单程曼哈顿敷设路径 + 竖向引下余量 + 15% 工艺损耗估算（BV2.5 强电采购请按三线、BV1.5 照明按双线增配；Φ20 PVC 管按 4m/根计），实际采购以现场水电实测放线为准。'
  if (!input?.scene && !input?.preResolved) {
    return {
      validPointCount: 0,
      calibrated: false,
      calibrationStatus: 'none',
      deepBox86Count: 0,
      multiGangBoxGroupCount: 0,
      standardBox86Count: 0,
      cat6aDropCount: 0,
      cat6aEstimatedMeters: 0,
      bv25EstimatedMeters: 0,
      bv15EstimatedMeters: 0,
      evDedicatedCircuitCount: 0,
      pvcConduitPipes: 0,
      wirelessPointCount: 0,
      rooms: [],
      estimationNote: emptyNote,
    }
  }

  const { sheets, areas, points, validCount } =
    input.preResolved ?? extractValidSceneData(input.scene, input.sheetId)
  const primarySheet = sheets[0] ?? null
  const sheetScales = sheets.map((s) => resolveSheetMmPerUnit(s, input.scalePxPerMeter))
  const calibratedSheetCount = sheetScales.filter((s) => s.calibrated).length
  const primaryScale = sheetScales[0] ?? resolveSheetMmPerUnit(null, input.scalePxPerMeter)
  const calibrationStatus: CalibrationStatus =
    sheets.length === 0
      ? primaryScale.calibrated
        ? 'all'
        : 'none'
      : calibratedSheetCount === sheets.length
        ? 'all'
        : calibratedSheetCount > 0
          ? 'partial'
          : 'none'
  const allCalibrated = calibrationStatus === 'all'

  if (validCount === 0 || points.length === 0) {
    return {
      validPointCount: 0,
      calibrated: allCalibrated,
      calibrationStatus,
      deepBox86Count: 0,
      multiGangBoxGroupCount: 0,
      standardBox86Count: 0,
      cat6aDropCount: 0,
      cat6aEstimatedMeters: 0,
      bv25EstimatedMeters: 0,
      bv15EstimatedMeters: 0,
      evDedicatedCircuitCount: 0,
      pvcConduitPipes: 0,
      wirelessPointCount: 0,
      rooms: [],
      estimationNote: emptyNote,
    }
  }

  const sheetById = new Map(sheets.map((s) => [s.id, s]))
  const areaById = new Map(areas.map((a) => [a.id, a]))
  const scaleOf = (pt: PointInfo) =>
    resolveSheetMmPerUnit(
      pt.sheetId ? sheetById.get(pt.sheetId) : primarySheet,
      input.scalePxPerMeter,
    ).mmPerUnit

  let deepBox86Count = 0
  let standardBox86Count = 0
  let cat6aDropCount = 0
  let evDedicatedCircuitCount = 0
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

  // 按图纸查找弱电汇聚基准点、开关集合与点位重心（无弱电箱时以重心替代硬编码图纸角，Y11）
  const hubsBySheet = new Map<string, PointInfo>()
  const switchesBySheet = new Map<string, PointInfo[]>()
  const switchesBySheetRoom = new Map<string, PointInfo[]>()
  const lightsBySheetRoom = new Map<
    string,
    { lights: PointInfo[]; sk: string; mmPerUnit: number }
  >()
  const centroidAccum = new Map<string, { sx: number; sy: number; n: number }>()

  for (const pt of points) {
    const sk = pt.sheetId ?? '__default__'
    if (isFiniteXY(pt.cx, pt.cy)) {
      const acc = centroidAccum.get(sk) ?? { sx: 0, sy: 0, n: 0 }
      acc.sx += pt.cx
      acc.sy += pt.cy
      acc.n += 1
      centroidAccum.set(sk, acc)
    }
    const dt = normalizeDeviceType(pt.deviceType)
    if (isFiniteXY(pt.cx, pt.cy) && WEAK_HUB_TYPES.has(dt) && !hubsBySheet.has(sk)) {
      hubsBySheet.set(sk, pt)
    }
    if (isFiniteXY(pt.cx, pt.cy) && SWITCH_TYPES.has(dt)) {
      ;(switchesBySheet.get(sk) ?? (switchesBySheet.set(sk, []), switchesBySheet.get(sk)!)).push(pt)
      const rk = `${sk}::${pt.areaId ?? '__public__'}`
      ;(
        switchesBySheetRoom.get(rk) ??
        (switchesBySheetRoom.set(rk, []), switchesBySheetRoom.get(rk)!)
      ).push(pt)
    }
  }

  const wallBoxPointsBySheet = new Map<string, Array<{ pt: PointInfo; mmPerUnit: number }>>()
  let missingHubFallback = false

  for (const pt of points) {
    const dt = normalizeDeviceType(pt.deviceType)
    const spec: WiringSpec = wiringSpecOf(dt)
    const mmPerUnit = scaleOf(pt)
    const sk = pt.sheetId ?? '__default__'
    const hub = hubsBySheet.get(sk) ?? null
    const cent = centroidAccum.get(sk)
    if (!hub) missingHubFallback = true
    const originX = hub
      ? hub.cx
      : cent && cent.n > 0
        ? cent.sx / cent.n
        : Number.isFinite(pt.cx)
          ? pt.cx
          : 0
    const originY = hub
      ? hub.cy
      : cent && cent.n > 0
        ? cent.sy / cent.n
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
        bv25MetersRaw += 3.5
      }
    } else if (spec.category === 'power-220v') {
      room.power220vCount++
      if (dt === 'ev-charger') {
        evDedicatedCircuitCount++
      }
      const runM = Math.max(5.5, manhattanMeters(pt.cx, pt.cy, originX, originY, mmPerUnit))
      bv25MetersRaw += (runM + 3.5) * 1.15
    } else if (spec.category === 'lighting') {
      room.lightingCount++
      const rk = `${sk}::${pt.areaId ?? '__public__'}`
      const bucket = lightsBySheetRoom.get(rk) ?? { lights: [], sk, mmPerUnit }
      bucket.lights.push(pt)
      lightsBySheetRoom.set(rk, bucket)
    } else {
      wirelessPointCount++
      room.wirelessPointCount++
    }
  }

  // Y11：按房间开关→首灯→灯间 MST 串联汇总照明控制回路米数
  for (const [rk, bucket] of lightsBySheetRoom) {
    const roomSw = switchesBySheetRoom.get(rk) ?? []
    const sheetSw = switchesBySheet.get(bucket.sk) ?? []
    bv15MetersRaw += estimateRoomLightingChainMeters(
      bucket.lights,
      roomSw,
      sheetSw,
      bucket.mmPerUnit,
    )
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

  const scalePhrase =
    calibrationStatus === 'all'
      ? '基于已标定比例'
      : calibrationStatus === 'partial'
        ? '部分楼层未标定（未标定楼层暂按标准户型尺寸估算）'
        : '当前图纸未标定比例，暂按标准户型尺寸估算'
  const hubHint = missingHubFallback ? '；未标弱电箱位时暂以点位重心作为估线起点' : ''
  const evHint =
    evDedicatedCircuitCount > 0
      ? `；含 ${evDedicatedCircuitCount} 路新能源充电桩 6mm² 独立专线需单独配线`
      : ''
  const estimationNote = `工程估算口径：${scalePhrase}按单程曼哈顿路径（照明按房间开关→灯串联）+ 竖向余量 + 15% 工艺损耗估算（BV2.5 强电采购请按三线、BV1.5 照明按双线增配；Φ20 PVC 管按 4m/根计${hubHint}${evHint}），实际采购以现场实测放线为准。`

  return {
    validPointCount: validCount,
    calibrated: allCalibrated,
    calibrationStatus,
    deepBox86Count,
    multiGangBoxGroupCount,
    standardBox86Count,
    cat6aDropCount,
    cat6aEstimatedMeters,
    bv25EstimatedMeters,
    bv15EstimatedMeters,
    evDedicatedCircuitCount,
    pvcConduitPipes,
    wirelessPointCount,
    rooms,
    estimationNote,
  }
}
