import { OUTDOOR_TWIN3D_ASSET_IDS } from '@/lib/twin3d-assets'
import {
  computeCenteredObbCorners,
  getDefaultFurnitureFootprint,
  isObbClearInRoom,
  pointInPolygonWithMargin,
} from '@/lib/twin3d-furniture-fit'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dVec2Mm,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'

/** 门洞沿墙两侧必须保留的最小门套净距（mm）。 */
export const DOOR_JAMB_MARGIN_MM = 120
/** 入户门正前方必须保持通畅的开启净空深度（mm）。 */
export const ENTRY_DOOR_CLEAR_DEPTH_MM = 950
/** 室内平开门/门洞正前方开启与通行净空深度（mm）。 */
export const INTERIOR_DOOR_CLEAR_DEPTH_MM = 750
/** 推拉门前方通行净空深度（mm）。 */
export const SLIDING_DOOR_CLEAR_DEPTH_MM = 600

const INNER_WALL_GAP_MM = 22
const SIBLING_GAP_MM = 20
const SCREEN_PASSAGE_MIN_MM = 750

const DOOR_OPENING_TYPES = new Set<Twin3dOpeningSpec['type']>([
  'entry_door',
  'interior_door',
  'sliding_door',
  'archway',
])
const ENTRY_CABINET_ASSETS = new Set<string>(['entry_cabinet', 'shoe_bench'])
const WALL_BACKED_STORAGE_ASSETS = new Set<string>([
  'sideboard',
  'wardrobe',
  'tv_console',
  'bookshelf',
  'glass_display_cabinet',
  'entry_cabinet',
  'shoe_bench',
  'pantry_shelving',
  'desk_study',
  'dressing_table',
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
  'kitchen_tall_cabinet',
  'oven_tall_cabinet',
  'laundry_sink_cabinet',
  'fridge_double',
  'washer_dryer',
  'bathroom_vanity',
  'double_vanity',
])
const EXEMPT_ASSETS = new Set<string>([
  'rug_rect',
  'stepping_stones',
  'swimming_pool',
  'tv_wall',
  'artwork_frame',
  'mirror_cabinet',
  'ac_wall_indoor',
  'wall_boiler',
  'range_hood',
  'bathroom_heater_ceiling',
  'smart_drying_rack',
  'elevator_door',
  'car_sedan',
])
const BATHROOM_FIXTURE_ASSETS = new Set<string>([
  'shower_enclosure',
  'shower_set',
  'bathtub',
  'toilet_standard',
])
const OUTDOOR_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['terrace', 'porch', 'balcony', 'pool'])

type Interval = [number, number]

interface WallFrame {
  wall: Twin3dWallSpec
  len: number
  tx: number
  ty: number
  nx: number
  ny: number
  halfT: number
}

export interface DoorClearanceZone {
  opening: Twin3dOpeningSpec
  frame: WallFrame
  t0: number
  t1: number
  jamb0: number
  jamb1: number
  clearDepth: number
  roomPos: Twin3dRoomSpec | null
  roomNeg: Twin3dRoomSpec | null
  activeSides: Array<1 | -1>
}

interface WallBackingInfo {
  tStartOnEdge: number
  tEndOnEdge: number
  inwardShift: number
}

interface RoomEdgeWall {
  a: Twin3dVec2Mm
  len: number
  tx: number
  ty: number
  inx: number
  iny: number
  rotDeg: number
  backings: WallBackingInfo[]
  solidIntervals: Interval[]
}

interface ClearanceEnv {
  walls: readonly Twin3dWallSpec[]
  wallFrames: readonly WallFrame[]
  openingsByWall: ReadonlyMap<string, readonly Twin3dOpeningSpec[]>
  zones: readonly DoorClearanceZone[]
  entryZones: readonly DoorClearanceZone[]
}

interface PoseCandidate {
  cx: number
  cy: number
  width: number
  depth: number
  rotDeg: number
  score: number
}

function buildWallFrame(wall: Twin3dWallSpec): WallFrame | null {
  const dx = wall.end[0] - wall.start[0]
  const dy = wall.end[1] - wall.start[1]
  const len = Math.hypot(dx, dy)
  if (len < 1) return null
  const tx = dx / len
  const ty = dy / len
  return { wall, len, tx, ty, nx: -ty, ny: tx, halfT: (wall.thickness ?? 200) * 0.5 }
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals
    .filter(([a, b]) => b > a)
    .map(([a, b]): Interval => [a, b])
    .sort((u, v) => u[0] - v[0])
  if (sorted.length === 0) return []
  const merged: Interval[] = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1]
    const curr = sorted[i]
    if (curr[0] <= prev[1] + 1) prev[1] = Math.max(prev[1], curr[1])
    else merged.push(curr)
  }
  return merged
}

function subtractIntervals(base: readonly Interval[], blocks: readonly Interval[]): Interval[] {
  const cleanBase = mergeIntervals(base)
  const cleanBlocks = mergeIntervals(blocks)
  if (cleanBase.length === 0 || cleanBlocks.length === 0) return cleanBase
  const out: Interval[] = []
  for (const [b0, b1] of cleanBase) {
    let cur = b0
    for (const [k0, k1] of cleanBlocks) {
      if (k1 <= cur) continue
      if (k0 >= b1) break
      if (k0 > cur) out.push([cur, Math.min(k0, b1)])
      cur = Math.max(cur, k1)
      if (cur >= b1) break
    }
    if (cur < b1) out.push([cur, b1])
  }
  return out
}

function clipLineToPolygon(
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  tMin: number,
  tMax: number,
  polygon: readonly Twin3dVec2Mm[],
): Interval[] {
  if (tMax <= tMin || polygon.length < 3) return []
  const ts = [tMin, tMax]
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    const ex = bx - ax
    const ey = by - ay
    const denom = dirX * ey - dirY * ex
    if (Math.abs(denom) <= 1e-7) {
      for (const [px, py] of [
        [ax, ay],
        [bx, by],
      ]) {
        const t = (px - originX) * dirX + (py - originY) * dirY
        if (t > tMin + 1e-3 && t < tMax - 1e-3) ts.push(t)
      }
      continue
    }
    const rx = ax - originX
    const ry = ay - originY
    const t = (rx * ey - ry * ex) / denom
    const u = (rx * dirY - ry * dirX) / denom
    if (u >= -1e-4 && u <= 1 + 1e-4 && t > tMin + 1e-3 && t < tMax - 1e-3) ts.push(t)
  }
  ts.sort((a, b) => a - b)
  const inside: Interval[] = []
  for (let i = 0; i + 1 < ts.length; i++) {
    const a = ts[i]
    const b = ts[i + 1]
    if (b - a < 2) continue
    const mid = (a + b) * 0.5
    if (pointInPolygonWithMargin(originX + dirX * mid, originY + dirY * mid, polygon, 1.5)) {
      inside.push([a, b])
    }
  }
  return mergeIntervals(inside)
}

function projectCornersToFrame(
  corners: readonly Twin3dVec2Mm[],
  origin: readonly [number, number],
  tx: number,
  ty: number,
  nx: number,
  ny: number,
) {
  let tMin = Infinity
  let tMax = -Infinity
  let nMin = Infinity
  let nMax = -Infinity
  for (const [px, py] of corners) {
    const rx = px - origin[0]
    const ry = py - origin[1]
    const t = rx * tx + ry * ty
    const n = rx * nx + ry * ny
    if (t < tMin) tMin = t
    if (t > tMax) tMax = t
    if (n < nMin) nMin = n
    if (n > nMax) nMax = n
  }
  return { tMin, tMax, nMin, nMax }
}

function rotationFromInwardNormal(inx: number, iny: number): number {
  const deg = ((Math.round((Math.atan2(inx, iny) * 180) / Math.PI) % 360) + 360) % 360
  const nearest = Math.round(deg / 90) * 90
  return Math.abs(deg - nearest) <= 3 ? nearest % 360 : deg
}

function isWallBackedAsset(assetId: string): boolean {
  return (
    WALL_BACKED_STORAGE_ASSETS.has(assetId) ||
    Boolean(getDefaultFurnitureFootprint(assetId).wallBacked)
  )
}

function itemDims(item: Twin3dFurnitureSpec) {
  const spec = getDefaultFurnitureFootprint(item.assetId)
  return {
    width: item.size?.width ?? spec.width,
    depth: item.size?.depth ?? spec.depth,
    minWidth: spec.minWidth ?? 400,
    minDepth: spec.minDepth ?? 300,
  }
}

function applyWorldPose(
  item: Twin3dFurnitureSpec,
  roomId: string,
  pose: { cx: number; cy: number; width: number; depth: number; rotDeg: number },
): Twin3dFurnitureSpec {
  if (item.placement.mode !== 'world') return item
  return {
    ...item,
    roomId: item.roomId ?? roomId,
    placement: { ...item.placement, position: [pose.cx, pose.cy], rotationDeg: pose.rotDeg },
    size: { ...(item.size ?? {}), width: pose.width, depth: pose.depth },
  }
}

function edgeInwardShiftAt(edge: RoomEdgeWall, spanStart: number, spanEnd: number): number {
  let maxShift = 0
  for (const bk of edge.backings) {
    if (bk.tEndOnEdge > spanStart - 20 && bk.tStartOnEdge < spanEnd + 20) {
      if (bk.inwardShift > maxShift) maxShift = bk.inwardShift
    }
  }
  return maxShift
}

function isPoseClear(
  room: Twin3dRoomSpec,
  env: ClearanceEnv,
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotDeg: number,
): boolean {
  return isObbClearInRoom(cx, cy, width, depth, rotDeg, room.polygon, env.walls, INNER_WALL_GAP_MM)
}

function resolveItemRoom(
  item: Twin3dFurnitureSpec,
  rooms: readonly Twin3dRoomSpec[],
  roomsById: ReadonlyMap<string, Twin3dRoomSpec>,
): Twin3dRoomSpec | null {
  if (item.roomId) {
    const byId = roomsById.get(item.roomId)
    if (byId) return byId
  }
  if (item.placement.mode !== 'world') return null
  const [x, y] = item.placement.position
  return rooms.find((r) => pointInPolygonWithMargin(x, y, r.polygon, 2)) ?? null
}

/** 构建全部门洞的沿墙套边余量与门前开启净空区。 */
export function buildDoorClearanceZones(
  rooms: readonly Twin3dRoomSpec[],
  walls: readonly Twin3dWallSpec[],
  openings: readonly Twin3dOpeningSpec[],
): DoorClearanceZone[] {
  const wallFrames = new Map<string, WallFrame>()
  for (const w of walls) {
    const f = buildWallFrame(w)
    if (f) wallFrames.set(w.id, f)
  }
  const findRoomAt = (x: number, y: number) =>
    rooms.find((r) => pointInPolygonWithMargin(x, y, r.polygon, 2)) ?? null

  const zones: DoorClearanceZone[] = []
  for (const op of openings) {
    if (!DOOR_OPENING_TYPES.has(op.type)) continue
    const frame = wallFrames.get(op.wallId)
    if (!frame) continue
    const width = op.width ?? (op.type === 'entry_door' ? 1000 : 900)
    const t0 = Math.max(0, op.offsetAlongWall - width * 0.5)
    const t1 = Math.min(frame.len, op.offsetAlongWall + width * 0.5)
    const cx = frame.wall.start[0] + frame.tx * op.offsetAlongWall
    const cy = frame.wall.start[1] + frame.ty * op.offsetAlongWall
    const probe = frame.halfT + 260
    const roomPos = findRoomAt(cx + frame.nx * probe, cy + frame.ny * probe)
    const roomNeg = findRoomAt(cx - frame.nx * probe, cy - frame.ny * probe)
    const clearDepth =
      op.type === 'entry_door'
        ? ENTRY_DOOR_CLEAR_DEPTH_MM
        : op.type === 'sliding_door'
          ? SLIDING_DOOR_CLEAR_DEPTH_MM
          : INTERIOR_DOOR_CLEAR_DEPTH_MM

    let activeSides: Array<1 | -1>
    if (op.type === 'entry_door') {
      const posIndoor = roomPos !== null && !OUTDOOR_ROOM_TYPES.has(roomPos.type)
      const negIndoor = roomNeg !== null && !OUTDOOR_ROOM_TYPES.has(roomNeg.type)
      if (posIndoor && !negIndoor) activeSides = [1]
      else if (negIndoor && !posIndoor) activeSides = [-1]
      else if (roomPos?.type === 'entry' && roomNeg?.type !== 'entry') activeSides = [1]
      else if (roomNeg?.type === 'entry' && roomPos?.type !== 'entry') activeSides = [-1]
      else activeSides = [1, -1]
    } else {
      activeSides = []
      if (roomPos && !OUTDOOR_ROOM_TYPES.has(roomPos.type)) activeSides.push(1)
      if (roomNeg && !OUTDOOR_ROOM_TYPES.has(roomNeg.type)) activeSides.push(-1)
      if (activeSides.length === 0) activeSides = [1, -1]
    }

    zones.push({
      opening: op,
      frame,
      t0,
      t1,
      jamb0: t0 - DOOR_JAMB_MARGIN_MM,
      jamb1: t1 + DOOR_JAMB_MARGIN_MM,
      clearDepth,
      roomPos,
      roomNeg,
      activeSides,
    })
  }
  return zones
}

function measureDoorOverlap(corners: readonly Twin3dVec2Mm[], zone: DoorClearanceZone) {
  const { frame, t0, t1, jamb0, jamb1, clearDepth, activeSides } = zone
  const proj = projectCornersToFrame(
    corners,
    frame.wall.start,
    frame.tx,
    frame.ty,
    frame.nx,
    frame.ny,
  )
  let best = {
    side: null as 1 | -1 | null,
    d0: Infinity,
    frontOverlapT: 0,
    frontOverlapD: 0,
    jambOverlapT: 0,
    jambOverlapD: 0,
    wallDist: Infinity,
  }
  for (const s of activeSides) {
    const d0 = s === 1 ? proj.nMin - frame.halfT : -proj.nMax - frame.halfT
    const d1 = s === 1 ? proj.nMax - frame.halfT : -proj.nMin - frame.halfT
    const frontOverlapT = Math.max(0, Math.min(proj.tMax, t1) - Math.max(proj.tMin, t0))
    const frontOverlapD = Math.max(0, Math.min(d1, clearDepth) - Math.max(d0, -frame.halfT))
    const jambOverlapT = Math.max(0, Math.min(proj.tMax, jamb1) - Math.max(proj.tMin, jamb0))
    const jambOverlapD = Math.max(0, Math.min(d1, 160) - Math.max(d0, -frame.halfT))
    const wallDist = Math.max(0, d0)
    const curScore = frontOverlapT * frontOverlapD + jambOverlapT * jambOverlapD * 2
    const bestScore =
      best.frontOverlapT * best.frontOverlapD + best.jambOverlapT * best.jambOverlapD * 2
    if (best.side === null || curScore > bestScore) {
      best = { side: s, d0, frontOverlapT, frontOverlapD, jambOverlapT, jambOverlapD, wallDist }
    }
  }
  return best
}

function buildRoomEdgeWalls(room: Twin3dRoomSpec, env: ClearanceEnv): RoomEdgeWall[] {
  const edges: RoomEdgeWall[] = []
  const poly = room.polygon
  if (poly.length < 3) return edges

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 200) continue
    const tx = (b[0] - a[0]) / len
    const ty = (b[1] - a[1]) / len
    const midX = (a[0] + b[0]) * 0.5
    const midY = (a[1] + b[1]) * 0.5
    const leftIn = pointInPolygonWithMargin(midX - ty * 40, midY + tx * 40, poly, 0.5)
    const rightIn = pointInPolygonWithMargin(midX + ty * 40, midY - tx * 40, poly, 0.5)
    const inx = rightIn && !leftIn ? ty : -ty
    const iny = rightIn && !leftIn ? -tx : tx

    const backings: WallBackingInfo[] = []
    const backedIntervals: Interval[] = []
    const blockedIntervals: Interval[] = []

    for (const wf of env.wallFrames) {
      if (Math.abs(wf.tx * tx + wf.ty * ty) < 0.96) continue
      const signedIn = (wf.wall.start[0] - a[0]) * inx + (wf.wall.start[1] - a[1]) * iny
      const innerFaceShift = signedIn + wf.halfT
      if (signedIn > 80 || Math.abs(innerFaceShift) > 180) continue

      const p0 = (wf.wall.start[0] - a[0]) * tx + (wf.wall.start[1] - a[1]) * ty
      const p1 = (wf.wall.end[0] - a[0]) * tx + (wf.wall.end[1] - a[1]) * ty
      const segStart = Math.max(0, Math.min(p0, p1))
      const segEnd = Math.min(len, Math.max(p0, p1))
      if (segEnd - segStart < 150) continue

      backings.push({
        tStartOnEdge: segStart,
        tEndOnEdge: segEnd,
        inwardShift: Math.max(0, innerFaceShift),
      })
      backedIntervals.push([segStart, segEnd])

      for (const op of env.openingsByWall.get(wf.wall.id) ?? []) {
        const opWidth = op.width ?? (op.type.includes('window') ? 1500 : 900)
        const margin = DOOR_OPENING_TYPES.has(op.type) ? DOOR_JAMB_MARGIN_MM : 40
        const opCx = wf.wall.start[0] + wf.tx * op.offsetAlongWall
        const opCy = wf.wall.start[1] + wf.ty * op.offsetAlongWall
        const opCenter = (opCx - a[0]) * tx + (opCy - a[1]) * ty
        const k0 = opCenter - opWidth * 0.5 - margin
        const k1 = opCenter + opWidth * 0.5 + margin
        if (k1 > 0 && k0 < len) blockedIntervals.push([Math.max(0, k0), Math.min(len, k1)])
      }
    }

    const paddedBase = mergeIntervals(backedIntervals)
      .map(([s, e]): Interval => [
        Math.max(s, INNER_WALL_GAP_MM),
        Math.min(e, len - INNER_WALL_GAP_MM),
      ])
      .filter(([s, e]) => e > s)
    edges.push({
      a,
      len,
      tx,
      ty,
      inx,
      iny,
      rotDeg: rotationFromInwardNormal(inx, iny),
      backings,
      solidIntervals: subtractIntervals(paddedBase, blockedIntervals),
    })
  }
  return edges
}

function fitOnWallSegment(
  segStart: number,
  segEnd: number,
  origCenter: number,
  origWidth: number,
  minWidth: number,
): { center: number; width: number } | null {
  const lo = Math.ceil(segStart)
  const hi = Math.floor(segEnd)
  const avail = hi - lo
  const minAllowed = Math.min(origWidth, Math.max(450, Math.round(minWidth * 0.85)))
  if (avail < minAllowed) return null
  const rawW = Math.min(origWidth, avail)
  const keepOrig =
    rawW === origWidth && Math.ceil(lo + origWidth * 0.5) <= Math.floor(hi - origWidth * 0.5)
  const width = keepOrig ? origWidth : Math.floor(rawW / 2) * 2
  const halfW = width * 0.5
  const minC = Math.ceil(lo + halfW)
  const maxC = Math.floor(hi - halfW)
  if (minC > maxC) return null
  return { center: Math.max(minC, Math.min(maxC, Math.round(origCenter))), width }
}

/** 规则 A：将落入入户门开启净空区的玄关柜/换鞋凳旋转并吸附至同玄关内最近/最宽的无门侧实墙。 */
function fixEntryCabinetAlignment(
  item: Twin3dFurnitureSpec,
  room: Twin3dRoomSpec,
  env: ClearanceEnv,
  roomPartitions: readonly Twin3dFurnitureSpec[],
): Twin3dFurnitureSpec | null {
  if (item.placement.mode !== 'world') return null
  const [origX, origY] = item.placement.position
  const origRot = item.placement.rotationDeg ?? 0
  const { width: origW, depth: origD, minWidth, minDepth } = itemDims(item)
  const corners = computeCenteredObbCorners(origX, origY, origW, origD, origRot)

  const violatedEntry = env.entryZones.find((z) => {
    const m = measureDoorOverlap(corners, z)
    const rad = (origRot * Math.PI) / 180
    const backParallel = Math.abs(-Math.sin(rad) * z.frame.nx - Math.cos(rad) * z.frame.ny) >= 0.85
    return (
      (m.frontOverlapT >= 60 && m.frontOverlapD >= 60) ||
      (backParallel && m.jambOverlapT >= 40 && m.jambOverlapD >= 40) ||
      (backParallel && m.frontOverlapT >= 150 && m.wallDist <= 1050)
    )
  })
  if (!violatedEntry) return null

  const edges = buildRoomEdgeWalls(room, env)
  let best: PoseCandidate | null = null

  for (const edge of edges) {
    if (edge.backings.length === 0 || edge.solidIntervals.length === 0) continue

    const partitionBlocks: Interval[] = []
    for (const part of roomPartitions) {
      if (part.id === item.id || part.placement.mode !== 'world') continue
      const pDim = itemDims(part)
      const pCorners = computeCenteredObbCorners(
        part.placement.position[0],
        part.placement.position[1],
        pDim.width,
        pDim.depth,
        part.placement.rotationDeg ?? 0,
      )
      const pProj = projectCornersToFrame(pCorners, edge.a, edge.tx, edge.ty, edge.inx, edge.iny)
      if (pProj.nMin < origD + 120) {
        partitionBlocks.push([pProj.tMin - SIBLING_GAP_MM, pProj.tMax + SIBLING_GAP_MM])
      }
    }

    const freeIntervals =
      partitionBlocks.length > 0 ? subtractIntervals(edge.solidIntervals, partitionBlocks) : []
    const candidates =
      partitionBlocks.length > 0 ? [...freeIntervals, ...edge.solidIntervals] : edge.solidIntervals
    const isSideWall =
      Math.abs(edge.tx * violatedEntry.frame.tx + edge.ty * violatedEntry.frame.ty) <= 0.2
    const origT = (origX - edge.a[0]) * edge.tx + (origY - edge.a[1]) * edge.ty

    for (let idx = 0; idx < candidates.length; idx++) {
      const [s0, s1] = candidates[idx]
      const avoidsPartition = partitionBlocks.length === 0 || idx < freeIntervals.length
      const fitted = fitOnWallSegment(s0, s1, origT, origW, minWidth)
      if (!fitted) continue

      const shift = edgeInwardShiftAt(
        edge,
        fitted.center - fitted.width * 0.5,
        fitted.center + fitted.width * 0.5,
      )
      const placeAtDepth = (tryD: number): [number, number] => {
        const dist = shift + INNER_WALL_GAP_MM + tryD * 0.5
        return [
          Math.round(edge.a[0] + edge.tx * fitted.center + edge.inx * dist),
          Math.round(edge.a[1] + edge.ty * fitted.center + edge.iny * dist),
        ]
      }

      const candidateDepths = [origD]
      if (origD > minDepth) {
        const [px, py] = placeAtDepth(origD)
        const probeOverlap = measureDoorOverlap(
          computeCenteredObbCorners(px, py, fitted.width, origD, edge.rotDeg),
          violatedEntry,
        )
        if (probeOverlap.frontOverlapT > 0 && probeOverlap.frontOverlapD > 0) {
          const exactDepth = Math.floor(origD - probeOverlap.frontOverlapT - 10)
          if (exactDepth >= minDepth && exactDepth < origD) candidateDepths.push(exactDepth)
        }
        if (!candidateDepths.includes(minDepth)) candidateDepths.push(minDepth)
      }

      for (const tryD of candidateDepths) {
        const [cx, cy] = placeAtDepth(tryD)
        if (!isPoseClear(room, env, cx, cy, fitted.width, tryD, edge.rotDeg)) continue
        const candCorners = computeCenteredObbCorners(cx, cy, fitted.width, tryD, edge.rotDeg)
        const entryOverlap = measureDoorOverlap(candCorners, violatedEntry)
        if (entryOverlap.frontOverlapT > 0 && entryOverlap.frontOverlapD > 0) continue

        let otherDoorPenalty = 0
        for (const z of env.zones) {
          if (z === violatedEntry) continue
          const m = measureDoorOverlap(candCorners, z)
          if (m.jambOverlapT > 0 && m.jambOverlapD > 0) otherDoorPenalty += 20_000
          else if (m.frontOverlapT >= 150 && m.frontOverlapD >= 150) otherDoorPenalty += 8_000
        }

        const score =
          100_000 +
          (isSideWall ? 12_000 : 0) +
          (avoidsPartition ? 5_000 : 0) -
          otherDoorPenalty -
          (origW - fitted.width) * 4 -
          (origD - tryD) * 12 -
          Math.hypot(cx - origX, cy - origY) * 0.4

        if (!best || score > best.score) {
          best = { cx, cy, width: fitted.width, depth: tryD, rotDeg: edge.rotDeg, score }
        }
        break
      }
    }
  }

  return best ? applyWorldPose(item, room.id, best) : null
}

/** 规则 B：沿墙压门的贴墙柜体沿同墙无门实墙段平移并安全收窄（留 ≥120mm 净距）；同墙无段时回退同房无门实墙。 */
function fixSameWallDoorOverlap(
  item: Twin3dFurnitureSpec,
  room: Twin3dRoomSpec,
  env: ClearanceEnv,
): Twin3dFurnitureSpec | null {
  if (item.placement.mode !== 'world' || !isWallBackedAsset(item.assetId)) return null

  const [origX, origY] = item.placement.position
  const origRot = item.placement.rotationDeg ?? 0
  const rad = (origRot * Math.PI) / 180
  const backX = -Math.sin(rad)
  const backY = -Math.cos(rad)
  const { width: origW, depth: origD, minWidth } = itemDims(item)
  const corners = computeCenteredObbCorners(origX, origY, origW, origD, origRot)

  let hitZone: DoorClearanceZone | null = null
  let hitSide: 1 | -1 = 1
  let hitScore = 0
  for (const z of env.zones) {
    const { frame } = z
    const proj = projectCornersToFrame(
      corners,
      frame.wall.start,
      frame.tx,
      frame.ty,
      frame.nx,
      frame.ny,
    )
    const centerN =
      (origX - frame.wall.start[0]) * frame.nx + (origY - frame.wall.start[1]) * frame.ny
    const s: 1 | -1 = centerN >= 0 ? 1 : -1
    const d0 = s === 1 ? proj.nMin - frame.halfT : -proj.nMax - frame.halfT
    const backAlign = backX * (-s * frame.nx) + backY * (-s * frame.ny)
    if (Math.abs(backAlign) < 0.85 || d0 > 240 || (backAlign < 0.85 && d0 > 60)) continue
    const overlapJamb = Math.min(proj.tMax, z.jamb1) - Math.max(proj.tMin, z.jamb0)
    if (overlapJamb > 1) {
      const score = overlapJamb + (backAlign >= 0.85 ? 1000 : 0)
      if (score > hitScore) {
        hitScore = score
        hitZone = z
        hitSide = s
      }
    }
  }
  if (!hitZone) return null

  const { frame } = hitZone
  const inwardNx = hitSide * frame.nx
  const inwardNy = hitSide * frame.ny
  const alignedRot = rotationFromInwardNormal(inwardNx, inwardNy)

  const probeOffset = frame.halfT + INNER_WALL_GAP_MM + 40
  const roomSpans = clipLineToPolygon(
    frame.wall.start[0] + inwardNx * probeOffset,
    frame.wall.start[1] + inwardNy * probeOffset,
    frame.tx,
    frame.ty,
    0,
    frame.len,
    room.polygon,
  )
    .map(([a, b]): Interval => [a + INNER_WALL_GAP_MM, b - INNER_WALL_GAP_MM])
    .filter(([a, b]) => b > a)

  const wallDoorBlocks: Interval[] = env.zones
    .filter((z) => z.frame.wall.id === frame.wall.id)
    .map((z): Interval => [z.jamb0, z.jamb1])
  const solidSegments = subtractIntervals(roomSpans, wallDoorBlocks)

  const origT = (origX - frame.wall.start[0]) * frame.tx + (origY - frame.wall.start[1]) * frame.ty
  const origCenterDist =
    (origX - frame.wall.start[0]) * inwardNx + (origY - frame.wall.start[1]) * inwardNy
  const targetCenterDist = Math.max(frame.halfT + INNER_WALL_GAP_MM + origD * 0.5, origCenterDist)

  let best: PoseCandidate | null = null
  for (const [s0, s1] of solidSegments) {
    const fitted = fitOnWallSegment(s0, s1, origT, origW, minWidth)
    if (!fitted) continue
    const cx = Math.round(
      frame.wall.start[0] + frame.tx * fitted.center + inwardNx * targetCenterDist,
    )
    const cy = Math.round(
      frame.wall.start[1] + frame.ty * fitted.center + inwardNy * targetCenterDist,
    )
    if (!isPoseClear(room, env, cx, cy, fitted.width, origD, alignedRot)) continue
    const score = 10_000 - (origW - fitted.width) * 4 - Math.abs(fitted.center - origT)
    if (!best || score > best.score) {
      best = { cx, cy, width: fitted.width, depth: origD, rotDeg: alignedRot, score }
    }
  }

  if (!best) {
    for (const edge of buildRoomEdgeWalls(room, env)) {
      if (edge.backings.length === 0 || edge.solidIntervals.length === 0) continue
      const origTOnEdge = (origX - edge.a[0]) * edge.tx + (origY - edge.a[1]) * edge.ty
      for (const [s0, s1] of edge.solidIntervals) {
        const fitted = fitOnWallSegment(s0, s1, origTOnEdge, origW, minWidth)
        if (!fitted) continue
        const shift = edgeInwardShiftAt(
          edge,
          fitted.center - fitted.width * 0.5,
          fitted.center + fitted.width * 0.5,
        )
        const dist = shift + INNER_WALL_GAP_MM + origD * 0.5
        const cx = Math.round(edge.a[0] + edge.tx * fitted.center + edge.inx * dist)
        const cy = Math.round(edge.a[1] + edge.ty * fitted.center + edge.iny * dist)
        if (!isPoseClear(room, env, cx, cy, fitted.width, origD, edge.rotDeg)) continue
        const candCorners = computeCenteredObbCorners(cx, cy, fitted.width, origD, edge.rotDeg)
        const blocksAnyDoor = env.zones.some((z) => {
          const m = measureDoorOverlap(candCorners, z)
          return m.frontOverlapT >= 120 && m.frontOverlapD >= 120
        })
        if (blocksAnyDoor) continue
        const score = 5_000 - (origW - fitted.width) * 4 - Math.hypot(cx - origX, cy - origY) * 0.5
        if (!best || score > best.score) {
          best = { cx, cy, width: fitted.width, depth: origD, rotDeg: edge.rotDeg, score }
        }
      }
    }
  }

  return best ? applyWorldPose(item, room.id, best) : null
}

/** 规则 C：保护 screen_partition 艺术屏风不被误删，若误入入户门前净空或封死两侧通行则温和推离/收窄。 */
function protectScreenPartition(
  item: Twin3dFurnitureSpec,
  room: Twin3dRoomSpec,
  env: ClearanceEnv,
): Twin3dFurnitureSpec {
  if (item.placement.mode !== 'world') return item
  let [cx, cy] = item.placement.position
  const rot = item.placement.rotationDeg ?? 0
  const { width: origW, depth: origD, minWidth } = itemDims(item)
  let curW = origW

  for (const z of env.entryZones) {
    const m = measureDoorOverlap(computeCenteredObbCorners(cx, cy, curW, origD, rot), z)
    if (m.side && m.frontOverlapT >= 100 && m.frontOverlapD >= 60 && m.d0 < z.clearDepth) {
      const exactPush = Math.ceil(z.clearDepth - m.d0)
      for (const push of [exactPush + 20, exactPush]) {
        const tryCx = Math.round(cx + m.side * z.frame.nx * push)
        const tryCy = Math.round(cy + m.side * z.frame.ny * push)
        if (isPoseClear(room, env, tryCx, tryCy, curW, origD, rot)) {
          cx = tryCx
          cy = tryCy
          break
        }
      }
    }
  }

  const rad = (rot * Math.PI) / 180
  const wx = Math.cos(rad)
  const wy = -Math.sin(rad)
  const containing = clipLineToPolygon(cx, cy, wx, wy, -8000, 8000, room.polygon).find(
    ([a, b]) => a <= 0 && b >= 0,
  )
  if (containing) {
    const [lo, hi] = containing
    const gapNeg = -curW * 0.5 - lo
    const gapPos = hi - curW * 0.5
    if (gapNeg < SCREEN_PASSAGE_MIN_MM && gapPos < SCREEN_PASSAGE_MIN_MM) {
      const edges = buildRoomEdgeWalls(room, env)
      const hasSolidWallAt = (pt: Twin3dVec2Mm) =>
        edges.some((e) => {
          if (e.backings.length === 0) return false
          const t = (pt[0] - e.a[0]) * e.tx + (pt[1] - e.a[1]) * e.ty
          const d = Math.abs((pt[0] - e.a[0]) * e.inx + (pt[1] - e.a[1]) * e.iny)
          return d <= 120 && t >= -60 && t <= e.len + 60
        })
      if (
        hasSolidWallAt([cx + wx * lo, cy + wy * lo]) &&
        hasSolidWallAt([cx + wx * hi, cy + wy * hi])
      ) {
        const maxSafeW = Math.floor(hi - lo - SCREEN_PASSAGE_MIN_MM - INNER_WALL_GAP_MM)
        if (maxSafeW >= minWidth) {
          const nextW = Math.min(curW, Math.floor(maxSafeW / 2) * 2)
          const nextOffset =
            gapNeg <= gapPos
              ? lo + INNER_WALL_GAP_MM + nextW * 0.5
              : hi - INNER_WALL_GAP_MM - nextW * 0.5
          const nextCx = Math.round(cx + wx * nextOffset)
          const nextCy = Math.round(cy + wy * nextOffset)
          if (isPoseClear(room, env, nextCx, nextCy, nextW, origD, rot)) {
            cx = nextCx
            cy = nextCy
            curW = nextW
          }
        }
      }
    }
  }

  if (cx === item.placement.position[0] && cy === item.placement.position[1] && curW === origW) {
    return item
  }
  return applyWorldPose(item, room.id, { cx, cy, width: curW, depth: origD, rotDeg: rot })
}

/** 规则 D：若非隔断独立家具严重堵死任意门洞正前方通道（覆盖 >=35% 门宽或净通行宽 <600mm），沿开门方向温和推离。 */
function pushSevereDoorBlocker(
  item: Twin3dFurnitureSpec,
  room: Twin3dRoomSpec,
  env: ClearanceEnv,
): Twin3dFurnitureSpec | null {
  if (item.placement.mode !== 'world') return null
  if (BATHROOM_FIXTURE_ASSETS.has(item.assetId) && room.type === 'bathroom') return null

  const [origX, origY] = item.placement.position
  const rot = item.placement.rotationDeg ?? 0
  const { width, depth } = itemDims(item)
  const corners = computeCenteredObbCorners(origX, origY, width, depth, rot)

  for (const z of env.zones) {
    if (z.opening.type === 'sliding_door') continue
    const doorWidth = z.t1 - z.t0
    const m = measureDoorOverlap(corners, z)
    if (!m.side || m.frontOverlapD < 100) continue
    if (m.frontOverlapT < doorWidth * 0.35 && doorWidth - m.frontOverlapT >= 600) continue
    const exactPush = Math.ceil(Math.max(m.frontOverlapD, z.clearDepth - m.d0))
    for (const push of [exactPush + 20, exactPush]) {
      const tryCx = Math.round(origX + m.side * z.frame.nx * push)
      const tryCy = Math.round(origY + m.side * z.frame.ny * push)
      if (isPoseClear(room, env, tryCx, tryCy, width, depth, rot)) {
        return { ...item, placement: { ...item.placement, position: [tryCx, tryCy] } }
      }
    }
  }
  return null
}

/**
 * 确定性门洞净空与玄关贴墙朝向后置纠偏（纯函数，不增删家具数量）：
 * 1. 遍历全部门洞（entry_door / interior_door / sliding_door / archway），构建沿墙 >=120mm 门套余量与门前开启净空区；
 * 2. 落入入户门正前方净空区的 entry_cabinet / shoe_bench 自动旋转并吸附至同玄关内最近/最宽无门侧实墙；
 * 3. 沿墙压门的贴墙柜体（如 sideboard / wardrobe / tv_console）自动沿同墙无门实墙段平移并安全收窄，保留 >=120mm 门套净距；
 * 4. 保护 screen_partition 艺术屏风不被误删，并保障至少一侧留通行过道。
 */
export function enforceTwin3dDoorClearance(
  rooms: readonly Twin3dRoomSpec[],
  walls: readonly Twin3dWallSpec[],
  openings: readonly Twin3dOpeningSpec[],
  furniture: readonly Twin3dFurnitureSpec[],
): Twin3dFurnitureSpec[] {
  if (furniture.length === 0 || rooms.length === 0 || openings.length === 0) return [...furniture]
  const zones = buildDoorClearanceZones(rooms, walls, openings)
  if (zones.length === 0) return [...furniture]

  const roomsById = new Map(rooms.map((r) => [r.id, r]))
  const wallFrames = walls.map(buildWallFrame).filter((f): f is WallFrame => f !== null)
  const openingsByWall = new Map<string, Twin3dOpeningSpec[]>()
  for (const op of openings) {
    const list = openingsByWall.get(op.wallId)
    if (list) list.push(op)
    else openingsByWall.set(op.wallId, [op])
  }
  const env: ClearanceEnv = {
    walls,
    wallFrames,
    openingsByWall,
    zones,
    entryZones: zones.filter((z) => z.opening.type === 'entry_door'),
  }

  return furniture.map((item) => {
    if (
      item.placement.mode !== 'world' ||
      EXEMPT_ASSETS.has(item.assetId) ||
      OUTDOOR_TWIN3D_ASSET_IDS.has(item.assetId)
    ) {
      return item
    }
    const room = resolveItemRoom(item, rooms, roomsById)
    if (
      !room ||
      room.polygon.length < 3 ||
      OUTDOOR_ROOM_TYPES.has(room.type) ||
      room.type === 'garage'
    ) {
      return item
    }
    if (item.assetId === 'screen_partition') return protectScreenPartition(item, room, env)
    if (ENTRY_CABINET_ASSETS.has(item.assetId) && env.entryZones.length > 0) {
      const roomPartitions = furniture.filter(
        (other) =>
          other.assetId === 'screen_partition' &&
          resolveItemRoom(other, rooms, roomsById)?.id === room.id,
      )
      const fixedEntry = fixEntryCabinetAlignment(item, room, env, roomPartitions)
      if (fixedEntry) return fixedEntry
    }
    return fixSameWallDoorOverlap(item, room, env) ?? pushSevereDoorBlocker(item, room, env) ?? item
  })
}
