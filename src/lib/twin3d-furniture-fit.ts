import { OUTDOOR_TWIN3D_ASSET_IDS, type SupportedTwin3dFurnitureAssetId } from '@/lib/twin3d-assets'
import {
  buildOpeningSpans,
  polygonAreaMm2,
  polygonBounds,
  type OpeningSpan2D,
} from '@/lib/twin3d-geometry'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dVec2Mm,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'

export interface FurnitureFootprintDim {
  width: number
  depth: number
  minWidth?: number
  minDepth?: number
  maxWidth?: number
  maxDepth?: number
  wallBacked?: boolean
}

type FootprintTuple = readonly [
  width: number,
  depth: number,
  minWidth: number,
  minDepth: number,
  maxWidth: number,
  maxDepth: number,
  wallBacked?: 1,
]

const FOOTPRINT_TABLE: Partial<Record<SupportedTwin3dFurnitureAssetId, FootprintTuple>> = {
  bed_master_king: [2000, 2200, 1500, 1900, 2400, 2500, 1],
  bed_double: [1900, 2150, 1400, 1900, 2400, 2400, 1],
  bed_guest_minimal: [1850, 2150, 1200, 1850, 2200, 2400, 1],
  bed_single: [1050, 2000, 850, 1800, 1500, 2200, 1],
  nightstand: [480, 420, 320, 300, 800, 550, 1],
  wardrobe: [1800, 540, 700, 420, 4200, 750, 1],
  wardrobe_l_corner: [1400, 1400, 900, 900, 2800, 2800, 1],
  bed_bench: [1200, 420, 750, 320, 1800, 550],
  desk_study: [1350, 620, 800, 450, 3000, 900, 1],
  office_chair: [580, 580, 450, 450, 750, 750],
  bookshelf: [1100, 350, 500, 240, 2400, 520, 1],
  dressing_table: [1000, 450, 650, 360, 1600, 600, 1],
  sofa_3seat: [2100, 880, 1400, 720, 3200, 1150, 1],
  sofa_curved: [2400, 1050, 1600, 850, 4000, 1600, 1],
  sofa_l_shape: [2600, 1550, 1800, 1200, 3800, 2200, 1],
  armchair: [780, 780, 600, 600, 1050, 1050],
  coffee_table_rect: [1150, 620, 650, 420, 1800, 1000],
  coffee_table_round_set: [950, 750, 600, 500, 1400, 1200],
  side_table_round: [450, 450, 320, 320, 750, 750],
  tv_console: [1800, 420, 1000, 320, 3200, 580, 1],
  sideboard: [1400, 420, 700, 320, 2600, 580, 1],
  entry_cabinet: [1200, 380, 650, 300, 2600, 500, 1],
  shoe_bench: [900, 380, 550, 300, 1600, 480, 1],
  dining_table: [1600, 880, 1000, 700, 2800, 1200],
  dining_table_round: [1250, 1250, 850, 850, 1800, 1800],
  dining_chair: [460, 480, 380, 400, 620, 620],
  bathtub: [1650, 760, 1250, 660, 2000, 1050, 1],
  bathroom_vanity: [850, 480, 480, 380, 1800, 620, 1],
  double_vanity: [1450, 500, 1100, 420, 2400, 650, 1],
  toilet_standard: [400, 660, 340, 560, 500, 760, 1],
  shower_set: [850, 850, 650, 650, 1400, 1400],
  shower_enclosure: [950, 950, 750, 750, 1600, 1400, 1],
  washer_dryer: [600, 600, 500, 480, 750, 750, 1],
  wall_boiler: [480, 320, 350, 220, 700, 450, 1],
  fridge_double: [900, 700, 580, 580, 1200, 850, 1],
  kitchen_base_cabinet: [1100, 600, 400, 450, 3600, 800, 1],
  kitchen_sink_cabinet: [900, 600, 550, 480, 1800, 750, 1],
  kitchen_stove_cabinet: [900, 600, 550, 480, 1600, 750, 1],
  kitchen_tall_cabinet: [650, 600, 450, 480, 1200, 750, 1],
  kitchen_island: [1800, 880, 1000, 650, 3200, 1300],
  staircase_u_shape: [2200, 3000, 1100, 1100, 4000, 4800],
  staircase_straight: [1050, 3200, 750, 1600, 1800, 5200],
  car_sedan: [1850, 4600, 1650, 4000, 2250, 5400],
  pantry_shelving: [1200, 450, 600, 320, 2800, 650, 1],
  entry_steps: [1800, 1100, 900, 600, 4200, 2200, 1],
  swimming_pool: [6000, 3500, 2400, 1800, 14000, 9000],
  garage_door_double: [5000, 260, 4200, 120, 6400, 500, 1],
  patio_umbrella: [2400, 2400, 1400, 1400, 3800, 3800],
  arch_column: [420, 420, 240, 240, 900, 900],
  outdoor_garden_light: [260, 260, 150, 150, 600, 600],
  raised_garden_bed: [2200, 900, 800, 450, 6000, 2600],
  stepping_stones: [1800, 800, 600, 400, 6500, 3000],
  island_dining_combo: [2800, 900, 1800, 720, 4200, 1250],
  mirror_cabinet: [900, 160, 500, 120, 1800, 220, 1],
  elevator_door: [1360, 180, 950, 110, 2200, 320, 1],
  closet_island: [1650, 820, 950, 580, 2800, 1250],
  activity_table: [2200, 960, 1500, 720, 3600, 1300],
  // Issue #685: 5 款 160㎡ 大平层 Blender 高定精模家具真实平面尺度与区间护栏
  screen_partition: [1200, 140, 800, 80, 2400, 280],
  bay_window_seat: [2200, 900, 1200, 520, 3600, 1250, 1],
  shared_long_desk: [2600, 720, 1800, 580, 3800, 1000],
  glass_display_cabinet: [1200, 420, 750, 320, 2400, 620, 1],
  balcony_planter_strip: [3200, 450, 1200, 320, 6000, 750, 1],
  // Issue #700: 5 款按需外置高频房间实体精模平面尺度与区间护栏
  water_bar_island: [1600, 900, 1100, 650, 2600, 1200],
  laundry_sink_cabinet: [1000, 600, 700, 480, 1600, 720, 1],
  oven_tall_cabinet: [650, 600, 580, 560, 900, 680, 1],
  bathroom_heater_ceiling: [600, 300, 450, 260, 800, 400],
  smart_drying_rack: [1300, 320, 1000, 260, 2200, 460],
}

/**
 * 与 `twin-3d/src/assets/*` 对齐的标准家具平面默认尺寸与物理护栏范围（mm）。
 * 当 AI 识图未提供 `size` 时用于准确计算旋转 OBB，杜绝拿 900×900 假定尺寸掩盖 2000mm 穿墙。
 */
export const FURNITURE_FOOTPRINT_SPECS: Partial<
  Record<SupportedTwin3dFurnitureAssetId, FurnitureFootprintDim>
> = Object.fromEntries(
  Object.entries(FOOTPRINT_TABLE).map(([id, row]) => {
    const [width, depth, minWidth, minDepth, maxWidth, maxDepth, wallBacked] = row as FootprintTuple
    return [
      id,
      {
        width,
        depth,
        minWidth,
        minDepth,
        maxWidth,
        maxDepth,
        ...(wallBacked ? { wallBacked: true } : {}),
      },
    ]
  }),
)

const OUTDOOR_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['terrace', 'porch', 'balcony', 'pool'])
const WALL_MOUNTED_ASSET_IDS = new Set<string>([
  'tv_wall',
  'artwork_frame',
  'mirror_cabinet',
  'ac_wall_indoor',
  'wall_boiler',
])
const BED_ASSET_SET = new Set<string>([
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
])
const SMALL_BEDROOM_AREA_MM2 = 10_000_000
const NARROW_BEDROOM_SPAN_MM = 2600
const MASTER_KING_MIN_SPAN_MM = 2800
const INNER_WALL_GAP_MM = 22
const CARDINAL_ANGLES = [0, 90, 180, 270] as const

export function getDefaultFurnitureFootprint(assetId: string): FurnitureFootprintDim {
  return (
    FURNITURE_FOOTPRINT_SPECS[assetId as SupportedTwin3dFurnitureAssetId] ?? {
      width: 800,
      depth: 800,
      minWidth: 300,
      minDepth: 300,
      maxWidth: 4000,
      maxDepth: 4000,
    }
  )
}

/** 对 AI 解析出的家具 size 施加品类级合理物理区间护栏，防止畸形尺寸或丢弃合法测量值 */
export function clampParsedFurnitureSize(
  assetId: string,
  size: { width?: number; depth?: number; height?: number } | undefined,
): { width?: number; depth?: number; height?: number } | undefined {
  if (!size) return undefined
  const spec = getDefaultFurnitureFootprint(assetId)
  const minW = spec.minWidth ?? 200
  const maxW = spec.maxWidth ?? 5000
  const minD = spec.minDepth ?? 200
  const maxD = spec.maxDepth ?? 5000
  const width =
    size.width !== undefined ? Math.round(Math.max(minW, Math.min(maxW, size.width))) : undefined
  const depth =
    size.depth !== undefined ? Math.round(Math.max(minD, Math.min(maxD, size.depth))) : undefined
  const height =
    size.height !== undefined ? Math.round(Math.max(50, Math.min(3600, size.height))) : undefined
  const out = {
    ...(width !== undefined ? { width } : {}),
    ...(depth !== undefined ? { depth } : {}),
    ...(height !== undefined ? { height } : {}),
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function pointInPolygonWithMargin(
  x: number,
  y: number,
  polygon: readonly Twin3dVec2Mm[],
  eps = 1.5,
): boolean {
  if (polygon.length < 3) return false
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    const dx = bx - ax
    const dy = by - ay
    const lenSq = dx * dx + dy * dy
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq)) : 0
    if (Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) <= eps) return true
  }
  let inside = false
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      inside = !inside
    }
  }
  return inside
}

/** 计算给定中心点、朝向与尺寸下的 4 角 OBB（与 Three.js rotationY 严格一致） */
export function computeCenteredObbCorners(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotationDeg: number,
  padding = 0,
): [Twin3dVec2Mm, Twin3dVec2Mm, Twin3dVec2Mm, Twin3dVec2Mm] {
  const rad = (rotationDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const hw = width / 2 + padding
  const hd = depth / 2 + padding
  const toWorld = (lx: number, lz: number): Twin3dVec2Mm => [
    cx + lx * c + lz * s,
    cy - lx * s + lz * c,
  ]
  return [toWorld(-hw, -hd), toWorld(hw, -hd), toWorld(hw, hd), toWorld(-hw, hd)]
}

function normalizeCardinalDeg(deg: number): 0 | 90 | 180 | 270 {
  const n = (((Math.round(deg / 90) * 90) % 360) + 360) % 360
  if (n === 90) return 90
  if (n === 180) return 180
  if (n === 270) return 270
  return 0
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0
  const projX = ax + dx * t
  const projY = ay + dy * t
  return { dist: Math.hypot(px - projX, py - projY), projX, projY, t }
}

function segsIntersectStrict(
  a: Twin3dVec2Mm,
  b: Twin3dVec2Mm,
  c: Twin3dVec2Mm,
  d: Twin3dVec2Mm,
): boolean {
  const cross = (o: Twin3dVec2Mm, p: Twin3dVec2Mm, q: Twin3dVec2Mm) =>
    (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  return (
    ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1))
  )
}

function obbCrossesSegment(
  corners: readonly Twin3dVec2Mm[],
  a: Twin3dVec2Mm,
  b: Twin3dVec2Mm,
): boolean {
  for (let i = 0; i < corners.length; i++) {
    if (segsIntersectStrict(corners[i], corners[(i + 1) % corners.length], a, b)) return true
  }
  return false
}

function obbAxisExtents(
  width: number,
  depth: number,
  rotDeg: number,
): { halfX: number; halfY: number } {
  const rad = (rotDeg * Math.PI) / 180
  const c = Math.abs(Math.cos(rad))
  const s = Math.abs(Math.sin(rad))
  return {
    halfX: (width * c + depth * s) * 0.5,
    halfY: (width * s + depth * c) * 0.5,
  }
}

/** 计算多边形在给定轴坐标处包含 target 的连续弦区间（axis=0 水平弦，axis=1 竖直弦；兼容 L 型房间） */
function axisChordAt(
  polygon: readonly Twin3dVec2Mm[],
  axis: 0 | 1,
  fixedVal: number,
  target: number,
): [number, number] | null {
  const fixedAxis = axis === 0 ? 1 : 0
  const vals: number[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const fa = a[fixedAxis]
    const fb = b[fixedAxis]
    if ((fa <= fixedVal && fb > fixedVal) || (fb <= fixedVal && fa > fixedVal)) {
      vals.push(a[axis] + ((fixedVal - fa) * (b[axis] - a[axis])) / (fb - fa))
    }
  }
  vals.sort((a, b) => a - b)
  let best: [number, number] | null = null
  let bestDist = Infinity
  for (let i = 0; i + 1 < vals.length; i += 2) {
    const lo = vals[i]
    const hi = vals[i + 1]
    const dist = target < lo ? lo - target : target > hi ? target - hi : 0
    if (dist < bestDist) {
      bestDist = dist
      best = [lo, hi]
    }
  }
  return best
}

/** 判断 OBB 是否完全落在房间多边形与所有建筑内墙安全净距内 */
export function isObbClearInRoom(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotDeg: number,
  roomPolygon: readonly Twin3dVec2Mm[],
  walls: readonly Twin3dWallSpec[],
  marginMm = INNER_WALL_GAP_MM,
): boolean {
  const corners = computeCenteredObbCorners(cx, cy, width, depth, rotDeg, 0)
  for (const [px, py] of corners) {
    if (!pointInPolygonWithMargin(px, py, roomPolygon, 1.5)) return false
  }
  // 边中点与中心点也必须在多边形内，防止 L 型房间凹角切入矩形边
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i]
    const [bx, by] = corners[(i + 1) % 4]
    if (!pointInPolygonWithMargin((ax + bx) * 0.5, (ay + by) * 0.5, roomPolygon, 1.5)) {
      return false
    }
  }
  if (!pointInPolygonWithMargin(cx, cy, roomPolygon, 1.5)) return false

  // 多边形边不得切入矩形内部
  for (let i = 0; i < roomPolygon.length; i++) {
    const a = roomPolygon[i]
    const b = roomPolygon[(i + 1) % roomPolygon.length]
    if (obbCrossesSegment(corners, a, b)) return false
  }

  // 所有建筑墙体不得与 OBB 相交，且墙中心线至少保持 wallThickness/2 + margin 的最小净距（略宽松 8mm 允许贴墙）
  const wallPad = Math.max(4, marginMm - 10)
  for (const wall of walls) {
    if (obbCrossesSegment(corners, wall.start, wall.end)) return false
    const minDist = (wall.thickness ?? 240) * 0.5 + wallPad
    for (const [px, py] of corners) {
      const { dist, t } = pointToSegmentDist(
        px,
        py,
        wall.start[0],
        wall.start[1],
        wall.end[0],
        wall.end[1],
      )
      if (t > 0.001 && t < 0.999 && dist < minDist - 12) {
        return false
      }
    }
  }
  return true
}

function minDistToPolygonEdge(px: number, py: number, polygon: readonly Twin3dVec2Mm[]): number {
  let minDist = Infinity
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    const { dist } = pointToSegmentDist(px, py, ax, ay, bx, by)
    if (dist < minDist) minDist = dist
  }
  return minDist
}

/** 评估家具在指定位姿下背靠实墙、避开门窗的合理度得分（越高越好） */
export function scoreWallBackedPose(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotDeg: 0 | 90 | 180 | 270,
  roomPolygon: readonly Twin3dVec2Mm[],
  openings: readonly OpeningSpan2D[],
  wallBacked: boolean,
): number {
  const rad = (rotDeg * Math.PI) / 180
  // 局部 -Z（家具背部）朝向世界方向 (-sin(rot), -cos(rot))
  const backX = cx - Math.sin(rad) * (depth * 0.5)
  const backY = cy - Math.cos(rad) * (depth * 0.5)
  const frontX = cx + Math.sin(rad) * (depth * 0.5)
  const frontY = cy + Math.cos(rad) * (depth * 0.5)

  let score = 0
  if (wallBacked) {
    const minBackDist = minDistToPolygonEdge(backX, backY, roomPolygon)
    if (minBackDist <= 180) score += 260
    else if (minBackDist <= 420) score += 110

    const minFrontDist = minDistToPolygonEdge(frontX, frontY, roomPolygon)
    if (minFrontDist < 260) score -= 220
    else if (minFrontDist >= 550) score += 80
  }

  // 严惩遮挡门洞，轻惩背挡窗洞
  const corners = computeCenteredObbCorners(cx, cy, width, depth, rotDeg, 0)
  for (const op of openings) {
    const midX = (op.start[0] + op.end[0]) * 0.5
    const midY = (op.start[1] + op.end[1]) * 0.5
    const { dist: backToOp } = pointToSegmentDist(
      backX,
      backY,
      op.start[0],
      op.start[1],
      op.end[0],
      op.end[1],
    )
    const { dist: centerToOp } = pointToSegmentDist(
      cx,
      cy,
      op.start[0],
      op.start[1],
      op.end[0],
      op.end[1],
    )
    const minCornerToOp = Math.min(
      ...corners.map(
        ([px, py]) =>
          pointToSegmentDist(px, py, op.start[0], op.start[1], op.end[0], op.end[1]).dist,
      ),
    )
    if (op.isDoor) {
      if (minCornerToOp < 350 || centerToOp < 550) score -= 500
    } else if (
      wallBacked &&
      backToOp < 220 &&
      Math.hypot(backX - midX, backY - midY) < width * 0.55
    ) {
      score -= 140
    }
  }
  return score
}

/** 将中心点沿房间局部水平/竖直弦夹紧，使 (halfX, halfY) 严格落入房间净空内 */
function clampCenterAndSizeToRoom(
  origCx: number,
  origCy: number,
  width: number,
  depth: number,
  rotDeg: 0 | 90 | 180 | 270,
  roomPolygon: readonly Twin3dVec2Mm[],
  walls: readonly Twin3dWallSpec[],
  minW: number,
  minD: number,
): { cx: number; cy: number; width: number; depth: number; valid: boolean } {
  const bounds = polygonBounds(roomPolygon)
  const pad = INNER_WALL_GAP_MM
  let w = width
  let d = depth
  let cx = Math.max(bounds.minX + pad, Math.min(bounds.maxX - pad, origCx))
  let cy = Math.max(bounds.minY + pad, Math.min(bounds.maxY - pad, origCy))

  const clampOnce = (tryCx: number, tryCy: number, tryW: number, tryD: number) => {
    let x = tryCx
    let y = tryCy
    let curW = tryW
    let curD = tryD
    const isRotated = rotDeg === 90 || rotDeg === 270

    for (let iter = 0; iter < 4; iter++) {
      // 先在当前 x 处修正 y（避免 L 型房间某侧突缘导致误判水平弦），再在当前 y 处修正 x
      const vChordInit = axisChordAt(roomPolygon, 1, x, y)
      if (vChordInit) {
        const extYInit = obbAxisExtents(curW, curD, rotDeg).halfY
        const minYInit = vChordInit[0] + pad + extYInit
        const maxYInit = vChordInit[1] - pad - extYInit
        if (y < minYInit || y > maxYInit) {
          y =
            minYInit <= maxYInit
              ? Math.max(minYInit, Math.min(maxYInit, y))
              : (vChordInit[0] + vChordInit[1]) * 0.5
        }
      }

      const hChord = axisChordAt(roomPolygon, 0, y, x) ?? [bounds.minX, bounds.maxX]
      const availX = Math.max(120, hChord[1] - hChord[0] - pad * 2)
      const extX0 = obbAxisExtents(curW, curD, rotDeg).halfX
      if (extX0 * 2 > availX) {
        if (isRotated) curD = Math.max(Math.min(minD, availX), Math.min(curD, availX))
        else curW = Math.max(Math.min(minW, availX), Math.min(curW, availX))
      }
      const extX = obbAxisExtents(curW, curD, rotDeg).halfX
      const minAllowedX = hChord[0] + pad + extX
      const maxAllowedX = hChord[1] - pad - extX
      x =
        minAllowedX <= maxAllowedX
          ? Math.max(minAllowedX, Math.min(maxAllowedX, x))
          : (hChord[0] + hChord[1]) * 0.5

      const vChord = axisChordAt(roomPolygon, 1, x, y) ?? [bounds.minY, bounds.maxY]
      const availY = Math.max(120, vChord[1] - vChord[0] - pad * 2)
      const extY0 = obbAxisExtents(curW, curD, rotDeg).halfY
      if (extY0 * 2 > availY) {
        if (isRotated) curW = Math.max(Math.min(minW, availY), Math.min(curW, availY))
        else curD = Math.max(Math.min(minD, availY), Math.min(curD, availY))
      }
      const extY = obbAxisExtents(curW, curD, rotDeg).halfY
      const minAllowedY = vChord[0] + pad + extY
      const maxAllowedY = vChord[1] - pad - extY
      y =
        minAllowedY <= maxAllowedY
          ? Math.max(minAllowedY, Math.min(maxAllowedY, y))
          : (vChord[0] + vChord[1]) * 0.5
    }

    // 针对穿过矩形内部的房墙做小步内推
    const valid = isObbClearInRoom(x, y, curW, curD, rotDeg, roomPolygon, walls, pad)
    return {
      cx: Math.round(x),
      cy: Math.round(y),
      width: Math.round(curW),
      depth: Math.round(curD),
      valid,
    }
  }

  let res = clampOnce(cx, cy, w, d)
  if (res.valid) return res

  // 若 L 型凹角导致某角越界，在房间包围盒内以 3×3 候选格点回退求解最近有效解
  const fallbackCenters: Twin3dVec2Mm[] = [
    [(bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5],
    [bounds.minX + bounds.spanX * 0.3, bounds.minY + bounds.spanY * 0.7],
    [bounds.minX + bounds.spanX * 0.7, bounds.minY + bounds.spanY * 0.7],
    [bounds.minX + bounds.spanX * 0.3, bounds.minY + bounds.spanY * 0.3],
    [bounds.minX + bounds.spanX * 0.7, bounds.minY + bounds.spanY * 0.3],
  ]
  for (const [fx, fy] of fallbackCenters) {
    if (!pointInPolygonWithMargin(fx, fy, roomPolygon, 0)) continue
    const cand = clampOnce(fx, fy, w, d)
    if (cand.valid) return cand
    res = cand
  }

  // 最后防线：若仍越界则温和等比收缩至严密落入房内
  for (const scale of [0.88, 0.76, 0.65]) {
    const sw = Math.max(240, Math.round(w * scale))
    const sd = Math.max(240, Math.round(d * scale))
    const cand = clampOnce(res.cx, res.cy, sw, sd)
    if (cand.valid) return cand
  }

  return res
}

/**
 * Layer 2 确定性家具尺寸适配 + 靠墙朝向纠偏 + 房间/建筑内墙 OBB 钳制。
 * - 不增删 AI 识别的家具数量（100% 兼容既有单测数量断言）；
 * - 仅在尺寸过宽/超房间净空或 OBB 越界穿墙时触发自适应降级、旋转纠偏与回推；
 * - 户外家具与车库汽车跳过室内小房间收缩，避免影响露台与双车库。
 */
export function fitAndClampVisionFurniture(
  rooms: readonly Twin3dRoomSpec[],
  walls: readonly Twin3dWallSpec[],
  openings: readonly Twin3dOpeningSpec[],
  furniture: readonly Twin3dFurnitureSpec[],
): Twin3dFurnitureSpec[] {
  if (furniture.length === 0 || rooms.length === 0) return [...furniture]

  const roomsById = new Map(rooms.map((r) => [r.id, r]))
  const openingSpans = buildOpeningSpans(walls, openings)
  const buildingBounds = polygonBounds(walls.flatMap((w) => [w.start, w.end]))

  const fitted: Twin3dFurnitureSpec[] = furniture.map((item): Twin3dFurnitureSpec => {
    if (item.placement.mode !== 'world') return item
    if (OUTDOOR_TWIN3D_ASSET_IDS.has(item.assetId) || item.assetId === 'car_sedan') return item

    const [origX, origY] = item.placement.position
    // 贴墙/嵌墙装饰件（如独立电视背景墙组合柜、壁挂炉、挂画）自带精确贴墙坐标且未越出建筑外墙时保持原位；
    // 若同墙同时存在 tv_console + tv_wall，则由后置 alignTvWallAndConsolePairs 统一收敛防重叠与防穿墙
    if (WALL_MOUNTED_ASSET_IDS.has(item.assetId) && item.size?.width && item.size?.depth) {
      const ext = obbAxisExtents(item.size.width, item.size.depth, item.placement.rotationDeg ?? 0)
      const insideBuilding =
        Number.isFinite(buildingBounds.minX) &&
        origX - ext.halfX >= buildingBounds.minX + 80 &&
        origX + ext.halfX <= buildingBounds.maxX - 80 &&
        origY - ext.halfY >= buildingBounds.minY + 80 &&
        origY + ext.halfY <= buildingBounds.maxY - 80
      if (insideBuilding) return item
    }
    const room =
      (item.roomId ? roomsById.get(item.roomId) : undefined) ??
      rooms.find((r) => pointInPolygonWithMargin(origX, origY, r.polygon, 2))
    if (
      !room ||
      room.polygon.length < 3 ||
      OUTDOOR_ROOM_TYPES.has(room.type) ||
      room.type === 'garage'
    ) {
      return item
    }

    const rBounds = polygonBounds(room.polygon)
    const rArea = polygonAreaMm2(room.polygon)
    const rMinSpan = Math.min(rBounds.spanX, rBounds.spanY)
    const hasExplicitSize = Boolean(item.size?.width || item.size?.depth)

    let assetId = item.assetId
    const baseSpec = getDefaultFurnitureFootprint(assetId)
    let width = item.size?.width ?? baseSpec.width
    let depth = item.size?.depth ?? baseSpec.depth

    // 1. 小次卧 / 窄间床型与衣柜体量自适应（仅在未显式给小尺寸或超限时触发）
    if (BED_ASSET_SET.has(assetId) && !hasExplicitSize) {
      const isCompactRoom = rArea < SMALL_BEDROOM_AREA_MM2 || rMinSpan < NARROW_BEDROOM_SPAN_MM
      if (room.type === 'bedroom' && isCompactRoom && assetId !== 'bed_single') {
        assetId = 'bed_single'
        width = 1050
        depth = 1980
      } else if (assetId === 'bed_master_king' && rMinSpan < MASTER_KING_MIN_SPAN_MM) {
        width = Math.min(width, 1680)
        depth = Math.min(depth, 2020)
      }
    } else if (assetId === 'wardrobe' && !hasExplicitSize) {
      const maxWardrobeW = Math.max(
        850,
        Math.min(2000, Math.round(Math.max(rBounds.spanX, rBounds.spanY) * 0.62)),
      )
      width = Math.min(width, maxWardrobeW)
      depth = Math.min(depth, 540)
    }

    const spec = getDefaultFurnitureFootprint(assetId)
    const origRot = item.placement.rotationDeg ?? 0
    const origCardinal = normalizeCardinalDeg(origRot)

    // 若当前位姿已完全在房内且不穿墙、未触发降级，保持原样零扰动
    const alreadyClear =
      assetId === item.assetId &&
      width === (item.size?.width ?? baseSpec.width) &&
      depth === (item.size?.depth ?? baseSpec.depth) &&
      isObbClearInRoom(origX, origY, width, depth, origRot, room.polygon, walls, INNER_WALL_GAP_MM)

    if (alreadyClear) {
      return item
    }

    const roomOpenings = openingSpans.filter((op) => {
      const midX = (op.start[0] + op.end[0]) * 0.5
      const midY = (op.start[1] + op.end[1]) * 0.5
      return (
        midX >= rBounds.minX - 400 &&
        midX <= rBounds.maxX + 400 &&
        midY >= rBounds.minY - 400 &&
        midY <= rBounds.maxY + 400
      )
    })

    // 2. 在 0°/90°/180°/270° 四个正交朝向中择优：零穿墙 + 最小收缩 + 背靠实墙避门窗 + 最小位移
    const candidateAngles: Array<0 | 90 | 180 | 270> = [
      origCardinal,
      ...CARDINAL_ANGLES.filter((a) => a !== origCardinal),
    ]

    let best: {
      cx: number
      cy: number
      width: number
      depth: number
      rotDeg: 0 | 90 | 180 | 270
      score: number
    } | null = null

    for (const rotDeg of candidateAngles) {
      const clamped = clampCenterAndSizeToRoom(
        origX,
        origY,
        width,
        depth,
        rotDeg,
        room.polygon,
        walls,
        spec.minWidth ?? 350,
        spec.minDepth ?? 350,
      )
      const shrinkPenalty =
        ((width - clamped.width) / Math.max(1, width) +
          (depth - clamped.depth) / Math.max(1, depth)) *
        900
      const moveDist = Math.hypot(clamped.cx - origX, clamped.cy - origY)
      const rotPenalty = rotDeg === origCardinal ? 0 : 95
      const wallScore = scoreWallBackedPose(
        clamped.cx,
        clamped.cy,
        clamped.width,
        clamped.depth,
        rotDeg,
        room.polygon,
        roomOpenings,
        Boolean(spec.wallBacked),
      )
      const totalScore =
        (clamped.valid ? 10_000 : 0) + wallScore - shrinkPenalty - moveDist * 0.35 - rotPenalty

      if (!best || totalScore > best.score) {
        best = { ...clamped, rotDeg, score: totalScore }
      }
    }

    if (!best) return item

    return {
      ...item,
      assetId,
      roomId: item.roomId ?? room.id,
      placement: {
        ...item.placement,
        position: [best.cx, best.cy] as Twin3dVec2Mm,
        rotationDeg: best.rotDeg,
      },
      size: {
        ...(item.size ?? {}),
        width: best.width,
        depth: best.depth,
      },
    }
  })

  return alignTvWallAndConsolePairs(roomsById, rooms, walls, fitted)
}

/**
 * 同墙 `tv_wall` + `tv_console` 协同防重叠与防穿墙对齐（Issue #877）：
 * - 壁挂电视 `tv_wall` 收敛为超薄挂墙深度（<= 120mm）且挂装标高 >= 1050mm（位于 440mm 电视柜正上方）；
 * - 背面与同墙电视柜背墙面平齐（距墙内表面 >= 22mm 零穿墙），避免背景厚块穿透外墙或与电视柜互穿叠压。
 */
function alignTvWallAndConsolePairs(
  roomsById: Map<string, Twin3dRoomSpec>,
  rooms: readonly Twin3dRoomSpec[],
  walls: readonly Twin3dWallSpec[],
  items: readonly Twin3dFurnitureSpec[],
): Twin3dFurnitureSpec[] {
  const consoles = items.filter(
    (it) => it.assetId === 'tv_console' && it.placement.mode === 'world',
  )
  if (!consoles.length) return [...items]

  return items.map((item) => {
    if (item.assetId !== 'tv_wall' || item.placement.mode !== 'world') return item
    const [tx, ty] = item.placement.position
    const tvRot = normalizeCardinalDeg(item.placement.rotationDeg ?? 0)
    let tvDepth = Math.min(120, Math.max(45, item.size?.depth ?? 65))
    let tvWidth = Math.min(2200, Math.max(950, item.size?.width ?? 1450))

    const paired = consoles.find((c) => {
      if (c.placement.mode !== 'world') return false
      if (item.roomId && c.roomId && item.roomId !== c.roomId) return false
      if (normalizeCardinalDeg(c.placement.rotationDeg ?? 0) !== tvRot) return false
      const [cx, cy] = c.placement.position
      const cSpec = getDefaultFurnitureFootprint('tv_console')
      const cWidth = c.size?.width ?? cSpec.width
      const lateralDist = tvRot === 0 || tvRot === 180 ? Math.abs(tx - cx) : Math.abs(ty - cy)
      const normalDist = tvRot === 0 || tvRot === 180 ? Math.abs(ty - cy) : Math.abs(tx - cx)
      return lateralDist <= Math.max(900, cWidth * 0.6) && normalDist <= 900
    })

    if (!paired || paired.placement.mode !== 'world') {
      return item
    }

    const [cx, cy] = paired.placement.position
    const cSpec = getDefaultFurnitureFootprint('tv_console')
    const cWidth = paired.size?.width ?? cSpec.width
    const cDepth = paired.size?.depth ?? cSpec.depth
    tvWidth = Math.min(tvWidth, Math.max(1200, Math.round(cWidth * 0.9)))

    // 与同墙电视柜背墙面平齐（挂在柜体正上方贴墙处，不穿出外墙也不与柜体水平互穿）
    let nextX = tx
    let nextY = ty
    if (tvRot === 0) {
      nextX = cx
      nextY = Math.round(cy - cDepth / 2 + tvDepth / 2)
    } else if (tvRot === 180) {
      nextX = cx
      nextY = Math.round(cy + cDepth / 2 - tvDepth / 2)
    } else if (tvRot === 90) {
      nextX = Math.round(cx - cDepth / 2 + tvDepth / 2)
      nextY = cy
    } else {
      nextX = Math.round(cx + cDepth / 2 - tvDepth / 2)
      nextY = cy
    }

    const room =
      (item.roomId ? roomsById.get(item.roomId) : undefined) ??
      (paired.roomId ? roomsById.get(paired.roomId) : undefined) ??
      rooms.find((r) => pointInPolygonWithMargin(nextX, nextY, r.polygon, 2))
    if (room && room.polygon.length >= 3) {
      if (!isObbClearInRoom(nextX, nextY, tvWidth, tvDepth, tvRot, room.polygon, walls, 8)) {
        const clamped = clampCenterAndSizeToRoom(
          nextX,
          nextY,
          tvWidth,
          tvDepth,
          tvRot,
          room.polygon,
          walls,
          950,
          45,
        )
        nextX = clamped.cx
        nextY = clamped.cy
        tvWidth = clamped.width
        tvDepth = Math.min(120, clamped.depth)
      }
    }

    return {
      ...item,
      placement: {
        ...item.placement,
        position: [nextX, nextY],
        rotationDeg: tvRot,
        elevation: Math.max(1050, item.placement.elevation ?? 1050),
      },
      size: {
        ...(item.size ?? {}),
        width: tvWidth,
        depth: tvDepth,
      },
    }
  })
}
