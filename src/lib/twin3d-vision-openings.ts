import { pointInTwin3dPolygon } from '@/lib/twin3d-furnishing-fallback'
import type {
  Twin3dBackdrop2d,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dVec2Mm,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'

const DEFAULT_OPENING_WIDTH_MM: Readonly<Record<Twin3dOpeningSpec['type'], number>> = {
  entry_door: 980,
  interior_door: 860,
  sliding_door: 1800,
  garage_door: 2800,
  archway: 1000,
  standard_window: 1400,
  bay_window: 1800,
  floor_window: 2200,
}

const VISION_OPENING_PRIORITY: Readonly<Record<Twin3dOpeningSpec['type'], number>> = {
  garage_door: 80,
  entry_door: 70,
  sliding_door: 60,
  interior_door: 50,
  bay_window: 40,
  floor_window: 35,
  standard_window: 30,
  archway: 20,
}

const WALL_CORNER_MARGIN_MM = 20
const PIER_GAP_MM = 12
const MIN_OPENING_WIDTH_MM = 240

/**
 * 将 AI 识别出的单洞口中心偏移安全收敛在墙体有效区间内，避免门框/门洞戳出墙端转角。
 */
export function clampOpeningOffsetToWall(
  rawOffset: number,
  wallLengthMm: number,
  type: Twin3dOpeningSpec['type'],
  explicitWidthMm?: number | null,
): number {
  const wallLen = Math.max(0, Math.round(wallLengthMm))
  const effWidth = Math.min(
    explicitWidthMm && explicitWidthMm > 100 ? explicitWidthMm : DEFAULT_OPENING_WIDTH_MM[type],
    Math.max(MIN_OPENING_WIDTH_MM, wallLen - WALL_CORNER_MARGIN_MM * 2),
  )
  const halfW = effWidth * 0.5
  if (wallLen <= effWidth + WALL_CORNER_MARGIN_MM * 2) {
    return Math.round(wallLen * 0.5)
  }
  const minCenter = Math.ceil(halfW + WALL_CORNER_MARGIN_MM)
  const maxCenter = Math.floor(wallLen - halfW - WALL_CORNER_MARGIN_MM)
  return Math.max(minCenter, Math.min(maxCenter, Math.round(rawOffset)))
}

/**
 * 同墙重复/重叠门窗洞口去重（高优先级门体优先保留），防止视觉模型在同一门位输出双门或门+拱洞叠加。
 */
export function deduplicateWallOpenings(
  openings: ReadonlyArray<Twin3dOpeningSpec>,
  wallLengthById: ReadonlyMap<string, number>,
): Twin3dOpeningSpec[] {
  if (openings.length <= 1) return [...openings]

  const byWall = new Map<string, Twin3dOpeningSpec[]>()
  for (const op of openings) {
    const list = byWall.get(op.wallId)
    if (list) list.push(op)
    else byWall.set(op.wallId, [op])
  }

  const result: Twin3dOpeningSpec[] = []
  for (const [wallId, list] of byWall.entries()) {
    if (list.length === 1) {
      result.push(list[0])
      continue
    }
    const wallLen = wallLengthById.get(wallId) ?? 0
    const ranked = list
      .map((op, idx) => {
        const effW = op.width ?? DEFAULT_OPENING_WIDTH_MM[op.type]
        return {
          op,
          idx,
          effW,
          prio: VISION_OPENING_PRIORITY[op.type] ?? 10,
        }
      })
      .sort((a, b) => {
        if (b.prio !== a.prio) return b.prio - a.prio
        if (b.effW !== a.effW) return b.effW - a.effW
        return a.idx - b.idx
      })

    const kept: Array<{ op: Twin3dOpeningSpec; s0: number; s1: number }> = []
    for (const { op, effW } of ranked) {
      let s0 = op.offsetAlongWall - effW * 0.5
      let s1 = op.offsetAlongWall + effW * 0.5
      let drop = false
      for (const existing of kept) {
        const overlap = Math.min(s1, existing.s1) - Math.max(s0, existing.s0)
        if (overlap <= 0) continue
        const minW = Math.min(s1 - s0, existing.s1 - existing.s0)
        const contained = s0 >= existing.s0 - 10 && s1 <= existing.s1 + 10
        if (contained || overlap > 120 || overlap > minW * 0.3) {
          drop = true
          break
        }
        if (s0 < existing.s0 && s1 <= existing.s1) {
          s1 = existing.s0 - PIER_GAP_MM
        } else if (s0 >= existing.s0 && s1 > existing.s1) {
          s0 = existing.s1 + PIER_GAP_MM
        } else {
          drop = true
          break
        }
      }
      if (drop) continue
      const newW = Math.round(s1 - s0)
      if (newW < MIN_OPENING_WIDTH_MM) continue
      const adjustedCenter = Math.round((s0 + s1) * 0.5)
      const safeOffset =
        wallLen > 0
          ? clampOpeningOffsetToWall(adjustedCenter, wallLen, op.type, newW)
          : adjustedCenter
      const trimmed = newW < effW - 4
      kept.push({
        op: {
          ...op,
          offsetAlongWall: safeOffset,
          ...(trimmed ? { width: newW } : {}),
        },
        s0,
        s1,
      })
    }
    kept.sort((a, b) => a.op.offsetAlongWall - b.op.offsetAlongWall)
    for (const item of kept) result.push(item.op)
  }

  return result
}

const MAX_BAY_PROTRUSION_DEPTH_MM = 950
const BAY_LINE_TOL_MM = 140
const BAY_FLANK_AC_MAX_WIDTH_MM = 1200
const BAY_FLANK_REACH_MM = 950
const OUTDOOR_PARAPET_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['terrace', 'balcony', 'porch'])

type WallGeom = {
  wall: Twin3dWallSpec
  len: number
  tx: number
  ty: number
  nRx: number
  nRy: number
  nLx: number
  nLy: number
}

function buildWallGeom(wall: Twin3dWallSpec): WallGeom | null {
  const dx = wall.end[0] - wall.start[0]
  const dy = wall.end[1] - wall.start[1]
  const len = Math.hypot(dx, dy)
  if (len < 1) return null
  const tx = dx / len
  const ty = dy / len
  return { wall, len, tx, ty, nRx: -ty, nRy: tx, nLx: ty, nLy: -tx }
}

function openingSpanAlong(
  op: Twin3dOpeningSpec,
  wg: WallGeom,
  origin: Twin3dVec2Mm,
  axisT: readonly [number, number],
): [number, number] {
  const halfW = (op.width ?? DEFAULT_OPENING_WIDTH_MM[op.type]) * 0.5
  const cx = wg.wall.start[0] + wg.tx * op.offsetAlongWall
  const cy = wg.wall.start[1] + wg.ty * op.offsetAlongWall
  const p0x = cx - wg.tx * halfW
  const p0y = cy - wg.ty * halfW
  const p1x = cx + wg.tx * halfW
  const p1y = cy + wg.ty * halfW
  const t0 = (p0x - origin[0]) * axisT[0] + (p0y - origin[1]) * axisT[1]
  const t1 = (p1x - origin[0]) * axisT[0] + (p1y - origin[1]) * axisT[1]
  return t0 <= t1 ? [t0, t1] : [t1, t0]
}

function distPtToSeg(px: number, py: number, a: Twin3dVec2Mm, b: Twin3dVec2Mm): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-6) return Math.hypot(px - a[0], py - a[1])
  const u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / lenSq))
  return Math.hypot(px - (a[0] + u * dx), py - (a[1] + u * dy))
}

function wallEndpointsNearAny(w: Twin3dWallSpec, targets: ReadonlyArray<Twin3dWallSpec>): boolean {
  for (const t of targets) {
    if (
      distPtToSeg(w.start[0], w.start[1], t.start, t.end) <= 130 ||
      distPtToSeg(w.end[0], w.end[1], t.start, t.end) <= 130
    ) {
      return true
    }
  }
  return false
}

export interface PruneBayWindowResult {
  walls: Twin3dWallSpec[]
  openings: Twin3dOpeningSpec[]
  prunedWallIds: string[]
  downgradedWallIds: string[]
  prunedOpeningIds: string[]
}

/**
 * 确定性飘窗双层套娃与空调设备板外墙盒去重护栏（Issue #840）：
 * 1. 若某段外墙已有 `bay_window`（或反过来外凸平行墙带 `bay_window` 而内墙有对应窗/洞），
 *    自动识别并清理其室外侧 `<= 950mm` 浅带内的冗余 U 形 2800mm 外墙与重叠 `standard_window`；
 * 2. 同时清理飘窗两侧无房间轮廓的空调机位/设备平台小方框（宽 `<= 1200mm`、深 `<= 950mm`），
 *    避免被拉伸为 2800mm 实心墙盒；若某侧回折短墙恰好贴靠露台/阳台等室外空间，则安全降级为 `1100mm` `half` 栏板以保持露台闭合。
 */
export function pruneBayWindowOuterDuplicates(opts: {
  walls: ReadonlyArray<Twin3dWallSpec>
  openings: ReadonlyArray<Twin3dOpeningSpec>
  rooms: ReadonlyArray<Twin3dRoomSpec>
}): PruneBayWindowResult {
  const walls: Twin3dWallSpec[] = opts.walls.map((w) => ({
    ...w,
    start: [w.start[0], w.start[1]],
    end: [w.end[0], w.end[1]],
  }))
  const openings: Twin3dOpeningSpec[] = opts.openings.map((o) => ({ ...o }))
  const rooms = opts.rooms

  if (!walls.length || !rooms.length || !openings.some((o) => o.type === 'bay_window')) {
    return {
      walls,
      openings,
      prunedWallIds: [],
      downgradedWallIds: [],
      prunedOpeningIds: [],
    }
  }

  const geomById = new Map<string, WallGeom>()
  for (const w of walls) {
    const g = buildWallGeom(w)
    if (g) geomById.set(w.id, g)
  }

  const findRoomAt = (px: number, py: number): Twin3dRoomSpec | null =>
    rooms.find((r) => r.polygon.length >= 3 && pointInTwin3dPolygon(px, py, r.polygon)) ?? null

  const roomCentroid = (() => {
    let sx = 0
    let sy = 0
    let cnt = 0
    for (const r of rooms) {
      for (const [x, y] of r.polygon) {
        sx += x
        sy += y
        cnt += 1
      }
    }
    return cnt > 0 ? ([sx / cnt, sy / cnt] as Twin3dVec2Mm) : ([0, 0] as Twin3dVec2Mm)
  })()

  // 预归一化：若视觉模型把 bay_window 画在无房间的室外凸出平行墙上、内墙放了 standard_window/archway，
  // 先将内墙对应洞口提升为 bay_window（或投影补建），确保后续按统一规则清理外层套娃。
  const nextOpeningIds = new Set(openings.map((o) => o.id))
  for (const op of [...openings]) {
    if (op.type !== 'bay_window') continue
    const wg = geomById.get(op.wallId)
    if (!wg) continue
    const ox = wg.wall.start[0] + wg.tx * op.offsetAlongWall
    const oy = wg.wall.start[1] + wg.ty * op.offsetAlongWall
    const probe = Math.max(240, (wg.wall.thickness ?? 200) * 0.5 + 160)
    const rA = findRoomAt(ox + wg.nRx * probe, oy + wg.nRy * probe)
    const rB = findRoomAt(ox + wg.nLx * probe, oy + wg.nLy * probe)
    if (rA || rB) continue

    const toCenterX = roomCentroid[0] - ox
    const toCenterY = roomCentroid[1] - oy
    const inDotR = toCenterX * wg.nRx + toCenterY * wg.nRy
    const inNx = inDotR >= 0 ? wg.nRx : wg.nLx
    const inNy = inDotR >= 0 ? wg.nRy : wg.nLy
    const opW = op.width ?? DEFAULT_OPENING_WIDTH_MM.bay_window

    let bestInner: { wg: WallGeom; dist: number; projOffset: number } | null = null
    for (const cand of geomById.values()) {
      if (cand.wall.id === wg.wall.id) continue
      const par = Math.abs(cand.tx * wg.tx + cand.ty * wg.ty)
      if (par < 0.92) continue
      const dStart = (cand.wall.start[0] - ox) * inNx + (cand.wall.start[1] - oy) * inNy
      const dEnd = (cand.wall.end[0] - ox) * inNx + (cand.wall.end[1] - oy) * inNy
      const perp = (dStart + dEnd) * 0.5
      if (perp < 180 || perp > MAX_BAY_PROTRUSION_DEPTH_MM) continue
      const proj = (ox - cand.wall.start[0]) * cand.tx + (oy - cand.wall.start[1]) * cand.ty
      if (proj < 120 || proj > cand.len - 120) continue
      const inProbeX = cand.wall.start[0] + cand.tx * proj + inNx * 280
      const inProbeY = cand.wall.start[1] + cand.ty * proj + inNy * 280
      if (!findRoomAt(inProbeX, inProbeY)) continue
      if (!bestInner || perp < bestInner.dist) {
        bestInner = { wg: cand, dist: perp, projOffset: proj }
      }
    }

    if (bestInner) {
      const innerIdx = openings.findIndex(
        (io) =>
          io.wallId === bestInner!.wg.wall.id &&
          Math.abs(io.offsetAlongWall - bestInner!.projOffset) <=
            Math.max(opW, io.width ?? DEFAULT_OPENING_WIDTH_MM[io.type]) * 0.6,
      )
      if (innerIdx >= 0) {
        const existing = openings[innerIdx]
        if (
          existing.type === 'standard_window' ||
          existing.type === 'floor_window' ||
          existing.type === 'archway'
        ) {
          openings[innerIdx] = { ...existing, type: 'bay_window' }
        }
      } else {
        let synthId = `OP_BAY_${bestInner.wg.wall.id}`
        let seq = 1
        while (nextOpeningIds.has(synthId)) {
          seq += 1
          synthId = `OP_BAY_${bestInner.wg.wall.id}_${seq}`
        }
        nextOpeningIds.add(synthId)
        openings.push({
          id: synthId,
          wallId: bestInner.wg.wall.id,
          type: 'bay_window',
          offsetAlongWall: clampOpeningOffsetToWall(
            bestInner.projOffset,
            bestInner.wg.len,
            'bay_window',
            opW,
          ),
          width: Math.min(opW, Math.max(400, Math.round(bestInner.wg.len) - 60)),
        })
      }
    }
  }

  // 收集共线飘窗主外墙立面组（支持任意朝向：南/北/东/西）
  type BayFacadeGroup = {
    origin: Twin3dVec2Mm
    axisT: [number, number]
    outN: [number, number]
    hostWallIds: Set<string>
    baySpans: Array<[number, number]>
    chainMinT: number
    chainMaxT: number
  }
  const facades: BayFacadeGroup[] = []

  for (const op of openings) {
    if (op.type !== 'bay_window') continue
    const wg = geomById.get(op.wallId)
    if (!wg) continue
    const ox = wg.wall.start[0] + wg.tx * op.offsetAlongWall
    const oy = wg.wall.start[1] + wg.ty * op.offsetAlongWall
    const probe = Math.max(240, (wg.wall.thickness ?? 200) * 0.5 + 160)
    const rRight = findRoomAt(ox + wg.nRx * probe, oy + wg.nRy * probe)
    const rLeft = findRoomAt(ox + wg.nLx * probe, oy + wg.nLy * probe)
    // 仅识别一侧在室内、另一侧在室外的真正外墙飘窗
    if (Boolean(rRight) === Boolean(rLeft)) continue
    const outN: [number, number] = rRight ? [wg.nLx, wg.nLy] : [wg.nRx, wg.nRy]
    const axisT: [number, number] = [wg.tx, wg.ty]

    let group = facades.find((f) => {
      const sameOut = f.outN[0] * outN[0] + f.outN[1] * outN[1] >= 0.96
      if (!sameOut) return false
      const lineDist = Math.abs(
        (wg.wall.start[0] - f.origin[0]) * f.outN[0] + (wg.wall.start[1] - f.origin[1]) * f.outN[1],
      )
      return lineDist <= BAY_LINE_TOL_MM
    })
    if (!group) {
      group = {
        origin: [wg.wall.start[0], wg.wall.start[1]],
        axisT,
        outN,
        hostWallIds: new Set<string>(),
        baySpans: [],
        chainMinT: Infinity,
        chainMaxT: -Infinity,
      }
      facades.push(group)
    }

    group.hostWallIds.add(wg.wall.id)
    const span = openingSpanAlong(op, wg, group.origin, group.axisT)
    group.baySpans.push(span)
    for (const pt of [wg.wall.start, wg.wall.end]) {
      const tVal =
        (pt[0] - group.origin[0]) * group.axisT[0] + (pt[1] - group.origin[1]) * group.axisT[1]
      if (tVal < group.chainMinT) group.chainMinT = tVal
      if (tVal > group.chainMaxT) group.chainMaxT = tVal
    }
  }

  if (facades.length === 0) {
    return {
      walls,
      openings,
      prunedWallIds: [],
      downgradedWallIds: [],
      prunedOpeningIds: [],
    }
  }

  // 把同一立面线上的其它共线外墙也纳入 hostWallIds，防止误伤主立面墙段
  for (const f of facades) {
    for (const wg of geomById.values()) {
      const dA =
        (wg.wall.start[0] - f.origin[0]) * f.outN[0] + (wg.wall.start[1] - f.origin[1]) * f.outN[1]
      const dB =
        (wg.wall.end[0] - f.origin[0]) * f.outN[0] + (wg.wall.end[1] - f.origin[1]) * f.outN[1]
      if (Math.abs(dA) <= 100 && Math.abs(dB) <= 100) f.hostWallIds.add(wg.wall.id)
    }
  }

  const prunedWallIdSet = new Set<string>()
  const downgradedWallIdSet = new Set<string>()

  const intervalDist = (a0: number, a1: number, b0: number, b1: number) => {
    if (a1 < b0) return b0 - a1
    if (b1 < a0) return a0 - b1
    return 0
  }
  const intervalOverlap = (a0: number, a1: number, b0: number, b1: number) =>
    Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

  for (const f of facades) {
    const project = (pt: Twin3dVec2Mm): [number, number] => [
      (pt[0] - f.origin[0]) * f.axisT[0] + (pt[1] - f.origin[1]) * f.axisT[1],
      (pt[0] - f.origin[0]) * f.outN[0] + (pt[1] - f.origin[1]) * f.outN[1],
    ]
    const unproject = (t: number, d: number): Twin3dVec2Mm => [
      f.origin[0] + f.axisT[0] * t + f.outN[0] * d,
      f.origin[1] + f.axisT[1] * t + f.outN[1] * d,
    ]

    const prunedParallelWalls: Twin3dWallSpec[] = []
    const perpCandidates: Array<{
      wg: WallGeom
      tMid: number
      dMin: number
      dMax: number
    }> = []

    // 第一轮：识别外凸平行冗余墙（飘窗外层平行墙 + 两侧空调板小方框外盖墙）
    for (const wg of geomById.values()) {
      const w = wg.wall
      if (f.hostWallIds.has(w.id) || prunedWallIdSet.has(w.id)) continue
      if (w.type === 'half' || (w.height !== undefined && w.height < 1600)) continue

      const [tA, dA] = project(w.start)
      const [tB, dB] = project(w.end)
      const minD = Math.min(dA, dB)
      const maxD = Math.max(dA, dB)
      if (minD < -80 || maxD < 180 || maxD > MAX_BAY_PROTRUSION_DEPTH_MM) continue
      const t0 = Math.min(tA, tB)
      const t1 = Math.max(tA, tB)
      if (t1 < f.chainMinT - BAY_FLANK_REACH_MM || t0 > f.chainMaxT + BAY_FLANK_REACH_MM) continue

      // 平行于主外墙的外凸墙段
      if (Math.abs(dA - dB) <= 120 && t1 - t0 >= 180) {
        const depth = (dA + dB) * 0.5
        if (depth < 180 || depth > MAX_BAY_PROTRUSION_DEPTH_MM) continue
        // 空腔内若存在任意房间，绝不误删
        let cavityHasRoom = false
        for (const frac of [0.25, 0.5, 0.75]) {
          const [px, py] = unproject(t0 + (t1 - t0) * frac, depth * 0.5)
          if (findRoomAt(px, py)) {
            cavityHasRoom = true
            break
          }
        }
        if (cavityHasRoom) continue

        const overlapsBay = f.baySpans.some(([b0, b1]) => intervalOverlap(t0, t1, b0, b1) >= 200)
        const nearBayFlank =
          t1 - t0 <= BAY_FLANK_AC_MAX_WIDTH_MM &&
          f.baySpans.some(([b0, b1]) => intervalDist(t0, t1, b0, b1) <= BAY_FLANK_REACH_MM)
        if (overlapsBay || nearBayFlank) {
          prunedWallIdSet.add(w.id)
          prunedParallelWalls.push(w)
        }
        continue
      }

      // 垂直于主外墙的外凸回折短墙（飘窗侧壁 / 空调板隔壁）
      if (
        Math.abs(tA - tB) <= 120 &&
        maxD - minD >= 180 &&
        wg.len <= MAX_BAY_PROTRUSION_DEPTH_MM + 80
      ) {
        perpCandidates.push({ wg, tMid: (tA + tB) * 0.5, dMin: minD, dMax: maxD })
      }
    }

    // 第二轮：清理与飘窗/已删除外凸平行墙相连的垂直回折短墙；若单侧紧贴露台/阳台，则降级为 1100mm half 栏板
    for (const cand of perpCandidates) {
      const w = cand.wg.wall
      if (prunedWallIdSet.has(w.id)) continue
      if (cand.dMin > 140) continue
      const nearBay = f.baySpans.some(
        ([b0, b1]) => intervalDist(cand.tMid, cand.tMid, b0, b1) <= BAY_FLANK_REACH_MM,
      )
      const touchesPruned = wallEndpointsNearAny(w, prunedParallelWalls)
      if (!nearBay && !touchesPruned) continue

      const dMid = (cand.dMin + cand.dMax) * 0.5
      const [pMinusX, pMinusY] = unproject(cand.tMid - 220, dMid)
      const [pPlusX, pPlusY] = unproject(cand.tMid + 220, dMid)
      const rMinus = findRoomAt(pMinusX, pMinusY)
      const rPlus = findRoomAt(pPlusX, pPlusY)

      if (!rMinus && !rPlus) {
        prunedWallIdSet.add(w.id)
      } else if (
        touchesPruned &&
        Boolean(rMinus) !== Boolean(rPlus) &&
        OUTDOOR_PARAPET_ROOM_TYPES.has((rMinus ?? rPlus)!.type)
      ) {
        downgradedWallIdSet.add(w.id)
      }
    }
  }

  const prunedOpeningIds: string[] = []
  const keptOpenings = openings.filter((op) => {
    if (prunedWallIdSet.has(op.wallId)) {
      prunedOpeningIds.push(op.id)
      return false
    }
    return true
  })

  const keptWalls: Twin3dWallSpec[] = []
  for (const w of walls) {
    if (prunedWallIdSet.has(w.id)) continue
    if (downgradedWallIdSet.has(w.id)) {
      keptWalls.push({
        ...w,
        type: 'half',
        height: 1100,
        thickness: Math.min(w.thickness ?? 120, 120),
      })
    } else {
      keptWalls.push(w)
    }
  }

  return {
    walls: keptWalls,
    openings: keptOpenings,
    prunedWallIds: Array.from(prunedWallIdSet),
    downgradedWallIds: Array.from(downgradedWallIdSet),
    prunedOpeningIds,
  }
}

/**
 * 裁剪掉外凸飘窗/空调板冗余墙段后，按原始仿射比例同步收敛 backdrop2d 的毫米框与像素框，
 * 保证所有保留墙体在 2D 底图上的 1:1 像素配准零漂移。
 */
export function syncBackdropBoundsAfterWallPrune(
  backdrop2d: Twin3dBackdrop2d,
  walls: ReadonlyArray<Twin3dWallSpec>,
): Twin3dBackdrop2d {
  const wbMm = backdrop2d.wallBoundsMm
  const wbPx = backdrop2d.wallBoundsPx
  if (!wbMm || !wbPx || !walls.length) return backdrop2d
  const origSpanX = wbMm.maxX - wbMm.minX
  const origSpanY = wbMm.maxY - wbMm.minY
  if (origSpanX <= 0 || origSpanY <= 0) return backdrop2d
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const w of walls) {
    for (const [x, y] of [w.start, w.end]) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return backdrop2d
  const pxSpanX = wbPx.east - wbPx.west
  const pxSpanY = wbPx.south - wbPx.north
  const mapX = (x: number) => Math.round(wbPx.west + ((x - wbMm.minX) / origSpanX) * pxSpanX)
  const mapY = (y: number) => Math.round(wbPx.north + ((y - wbMm.minY) / origSpanY) * pxSpanY)
  return {
    ...backdrop2d,
    wallBoundsMm: {
      minX: Math.round(minX),
      maxX: Math.round(maxX),
      minY: Math.round(minY),
      maxY: Math.round(maxY),
    },
    wallBoundsPx: {
      west: mapX(minX),
      east: mapX(maxX),
      north: mapY(minY),
      south: mapY(maxY),
    },
  }
}
