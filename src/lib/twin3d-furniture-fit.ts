import type { SupportedTwin3dFurnitureAssetId } from '@/lib/twin3d-assets'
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

/**
 * 与 `twin-3d/src/assets/*` 对齐的标准家具平面默认尺寸与物理护栏范围（mm）。
 * 当 AI 识图未提供 `size` 时用于准确计算旋转 OBB，杜绝拿 900×900 假定尺寸掩盖 2000mm 穿墙。
 */
export const FURNITURE_FOOTPRINT_SPECS: Partial<
  Record<SupportedTwin3dFurnitureAssetId, FurnitureFootprintDim>
> = {
  bed_master_king: {
    width: 2000,
    depth: 2200,
    minWidth: 1500,
    minDepth: 1900,
    maxWidth: 2400,
    maxDepth: 2500,
    wallBacked: true,
  },
  bed_double: {
    width: 1900,
    depth: 2150,
    minWidth: 1400,
    minDepth: 1900,
    maxWidth: 2400,
    maxDepth: 2400,
    wallBacked: true,
  },
  bed_guest_minimal: {
    width: 1850,
    depth: 2150,
    minWidth: 1200,
    minDepth: 1850,
    maxWidth: 2200,
    maxDepth: 2400,
    wallBacked: true,
  },
  bed_single: {
    width: 1050,
    depth: 2000,
    minWidth: 850,
    minDepth: 1800,
    maxWidth: 1500,
    maxDepth: 2200,
    wallBacked: true,
  },
  nightstand: {
    width: 480,
    depth: 420,
    minWidth: 320,
    minDepth: 300,
    maxWidth: 800,
    maxDepth: 550,
    wallBacked: true,
  },
  wardrobe: {
    width: 1800,
    depth: 540,
    minWidth: 700,
    minDepth: 420,
    maxWidth: 4200,
    maxDepth: 750,
    wallBacked: true,
  },
  wardrobe_l_corner: {
    width: 1400,
    depth: 1400,
    minWidth: 900,
    minDepth: 900,
    maxWidth: 2800,
    maxDepth: 2800,
    wallBacked: true,
  },
  bed_bench: {
    width: 1200,
    depth: 420,
    minWidth: 750,
    minDepth: 320,
    maxWidth: 1800,
    maxDepth: 550,
  },
  desk_study: {
    width: 1350,
    depth: 620,
    minWidth: 800,
    minDepth: 450,
    maxWidth: 3000,
    maxDepth: 900,
    wallBacked: true,
  },
  office_chair: {
    width: 580,
    depth: 580,
    minWidth: 450,
    minDepth: 450,
    maxWidth: 750,
    maxDepth: 750,
  },
  bookshelf: {
    width: 1100,
    depth: 350,
    minWidth: 500,
    minDepth: 240,
    maxWidth: 2400,
    maxDepth: 520,
    wallBacked: true,
  },
  dressing_table: {
    width: 1000,
    depth: 450,
    minWidth: 650,
    minDepth: 360,
    maxWidth: 1600,
    maxDepth: 600,
    wallBacked: true,
  },
  sofa_3seat: {
    width: 2100,
    depth: 880,
    minWidth: 1400,
    minDepth: 720,
    maxWidth: 3200,
    maxDepth: 1150,
    wallBacked: true,
  },
  sofa_curved: {
    width: 2400,
    depth: 1050,
    minWidth: 1600,
    minDepth: 850,
    maxWidth: 4000,
    maxDepth: 1600,
    wallBacked: true,
  },
  sofa_l_shape: {
    width: 2600,
    depth: 1550,
    minWidth: 1800,
    minDepth: 1200,
    maxWidth: 3800,
    maxDepth: 2200,
    wallBacked: true,
  },
  armchair: {
    width: 780,
    depth: 780,
    minWidth: 600,
    minDepth: 600,
    maxWidth: 1050,
    maxDepth: 1050,
  },
  coffee_table_rect: {
    width: 1150,
    depth: 620,
    minWidth: 650,
    minDepth: 420,
    maxWidth: 1800,
    maxDepth: 1000,
  },
  coffee_table_round_set: {
    width: 950,
    depth: 750,
    minWidth: 600,
    minDepth: 500,
    maxWidth: 1400,
    maxDepth: 1200,
  },
  side_table_round: {
    width: 450,
    depth: 450,
    minWidth: 320,
    minDepth: 320,
    maxWidth: 750,
    maxDepth: 750,
  },
  tv_console: {
    width: 1800,
    depth: 420,
    minWidth: 1000,
    minDepth: 320,
    maxWidth: 3200,
    maxDepth: 580,
    wallBacked: true,
  },
  sideboard: {
    width: 1400,
    depth: 420,
    minWidth: 700,
    minDepth: 320,
    maxWidth: 2600,
    maxDepth: 580,
    wallBacked: true,
  },
  entry_cabinet: {
    width: 1200,
    depth: 380,
    minWidth: 650,
    minDepth: 300,
    maxWidth: 2600,
    maxDepth: 500,
    wallBacked: true,
  },
  shoe_bench: {
    width: 900,
    depth: 380,
    minWidth: 550,
    minDepth: 300,
    maxWidth: 1600,
    maxDepth: 480,
    wallBacked: true,
  },
  dining_table: {
    width: 1600,
    depth: 880,
    minWidth: 1000,
    minDepth: 700,
    maxWidth: 2800,
    maxDepth: 1200,
  },
  dining_table_round: {
    width: 1250,
    depth: 1250,
    minWidth: 850,
    minDepth: 850,
    maxWidth: 1800,
    maxDepth: 1800,
  },
  dining_chair: {
    width: 460,
    depth: 480,
    minWidth: 380,
    minDepth: 400,
    maxWidth: 620,
    maxDepth: 620,
  },
  bathtub: {
    width: 1650,
    depth: 760,
    minWidth: 1250,
    minDepth: 660,
    maxWidth: 2000,
    maxDepth: 1050,
    wallBacked: true,
  },
  bathroom_vanity: {
    width: 850,
    depth: 480,
    minWidth: 480,
    minDepth: 380,
    maxWidth: 1800,
    maxDepth: 620,
    wallBacked: true,
  },
  double_vanity: {
    width: 1450,
    depth: 500,
    minWidth: 1100,
    minDepth: 420,
    maxWidth: 2400,
    maxDepth: 650,
    wallBacked: true,
  },
  toilet_standard: {
    width: 400,
    depth: 660,
    minWidth: 340,
    minDepth: 560,
    maxWidth: 500,
    maxDepth: 760,
    wallBacked: true,
  },
  shower_set: {
    width: 850,
    depth: 850,
    minWidth: 650,
    minDepth: 650,
    maxWidth: 1400,
    maxDepth: 1400,
  },
  shower_enclosure: {
    width: 950,
    depth: 950,
    minWidth: 750,
    minDepth: 750,
    maxWidth: 1600,
    maxDepth: 1400,
    wallBacked: true,
  },
  washer_dryer: {
    width: 600,
    depth: 600,
    minWidth: 500,
    minDepth: 480,
    maxWidth: 750,
    maxDepth: 750,
    wallBacked: true,
  },
  wall_boiler: {
    width: 480,
    depth: 320,
    minWidth: 350,
    minDepth: 220,
    maxWidth: 700,
    maxDepth: 450,
    wallBacked: true,
  },
  fridge_double: {
    width: 900,
    depth: 700,
    minWidth: 580,
    minDepth: 580,
    maxWidth: 1200,
    maxDepth: 850,
    wallBacked: true,
  },
  kitchen_base_cabinet: {
    width: 1100,
    depth: 600,
    minWidth: 400,
    minDepth: 450,
    maxWidth: 3600,
    maxDepth: 800,
    wallBacked: true,
  },
  kitchen_sink_cabinet: {
    width: 900,
    depth: 600,
    minWidth: 550,
    minDepth: 480,
    maxWidth: 1800,
    maxDepth: 750,
    wallBacked: true,
  },
  kitchen_stove_cabinet: {
    width: 900,
    depth: 600,
    minWidth: 550,
    minDepth: 480,
    maxWidth: 1600,
    maxDepth: 750,
    wallBacked: true,
  },
  kitchen_tall_cabinet: {
    width: 650,
    depth: 600,
    minWidth: 450,
    minDepth: 480,
    maxWidth: 1200,
    maxDepth: 750,
    wallBacked: true,
  },
  kitchen_island: {
    width: 1800,
    depth: 880,
    minWidth: 1000,
    minDepth: 650,
    maxWidth: 3200,
    maxDepth: 1300,
  },
  staircase_u_shape: {
    width: 2200,
    depth: 3000,
    minWidth: 1100,
    minDepth: 1100,
    maxWidth: 4000,
    maxDepth: 4800,
  },
  staircase_straight: {
    width: 1050,
    depth: 3200,
    minWidth: 750,
    minDepth: 1600,
    maxWidth: 1800,
    maxDepth: 5200,
  },
  car_sedan: {
    width: 1850,
    depth: 4600,
    minWidth: 1650,
    minDepth: 4000,
    maxWidth: 2250,
    maxDepth: 5400,
  },
  pantry_shelving: {
    width: 1200,
    depth: 450,
    minWidth: 600,
    minDepth: 320,
    maxWidth: 2800,
    maxDepth: 650,
    wallBacked: true,
  },
  entry_steps: {
    width: 1800,
    depth: 1100,
    minWidth: 900,
    minDepth: 600,
    maxWidth: 4200,
    maxDepth: 2200,
    wallBacked: true,
  },
  swimming_pool: {
    width: 6000,
    depth: 3500,
    minWidth: 2400,
    minDepth: 1800,
    maxWidth: 14000,
    maxDepth: 9000,
  },
  garage_door_double: {
    width: 5000,
    depth: 260,
    minWidth: 4200,
    minDepth: 120,
    maxWidth: 6400,
    maxDepth: 500,
    wallBacked: true,
  },
  patio_umbrella: {
    width: 2400,
    depth: 2400,
    minWidth: 1400,
    minDepth: 1400,
    maxWidth: 3800,
    maxDepth: 3800,
  },
  arch_column: {
    width: 420,
    depth: 420,
    minWidth: 240,
    minDepth: 240,
    maxWidth: 900,
    maxDepth: 900,
  },
  outdoor_garden_light: {
    width: 260,
    depth: 260,
    minWidth: 150,
    minDepth: 150,
    maxWidth: 600,
    maxDepth: 600,
  },
  raised_garden_bed: {
    width: 2200,
    depth: 900,
    minWidth: 800,
    minDepth: 450,
    maxWidth: 6000,
    maxDepth: 2600,
  },
  stepping_stones: {
    width: 1800,
    depth: 800,
    minWidth: 600,
    minDepth: 400,
    maxWidth: 6500,
    maxDepth: 3000,
  },
  island_dining_combo: {
    width: 2800,
    depth: 900,
    minWidth: 1800,
    minDepth: 720,
    maxWidth: 4200,
    maxDepth: 1250,
  },
  mirror_cabinet: {
    width: 900,
    depth: 160,
    minWidth: 500,
    minDepth: 120,
    maxWidth: 1800,
    maxDepth: 220,
    wallBacked: true,
  },
  elevator_door: {
    width: 1360,
    depth: 180,
    minWidth: 950,
    minDepth: 110,
    maxWidth: 2200,
    maxDepth: 320,
    wallBacked: true,
  },
  closet_island: {
    width: 1650,
    depth: 820,
    minWidth: 950,
    minDepth: 580,
    maxWidth: 2800,
    maxDepth: 1250,
  },
  activity_table: {
    width: 2200,
    depth: 960,
    minWidth: 1500,
    minDepth: 720,
    maxWidth: 3600,
    maxDepth: 1300,
  },
  // Issue #685: 5 款 160㎡ 大平层 Blender 高定精模家具真实平面尺度与区间护栏
  screen_partition: {
    width: 1200,
    depth: 140,
    minWidth: 800,
    minDepth: 80,
    maxWidth: 2400,
    maxDepth: 280,
  },
  bay_window_seat: {
    width: 2200,
    depth: 900,
    minWidth: 1200,
    minDepth: 520,
    maxWidth: 3600,
    maxDepth: 1250,
    wallBacked: true,
  },
  shared_long_desk: {
    width: 2600,
    depth: 720,
    minWidth: 1800,
    minDepth: 580,
    maxWidth: 3800,
    maxDepth: 1000,
  },
  glass_display_cabinet: {
    width: 1200,
    depth: 420,
    minWidth: 750,
    minDepth: 320,
    maxWidth: 2400,
    maxDepth: 620,
    wallBacked: true,
  },
  balcony_planter_strip: {
    width: 3200,
    depth: 450,
    minWidth: 1200,
    minDepth: 320,
    maxWidth: 6000,
    maxDepth: 750,
    wallBacked: true,
  },
}

const OUTDOOR_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['terrace', 'porch', 'balcony', 'pool'])
const OUTDOOR_ASSET_IDS = new Set<string>([
  'courtyard_tree',
  'pergola_slatted',
  'outdoor_dining_table',
  'outdoor_armchair',
  'outdoor_table_round',
  'patio_lounge_chair',
  'entry_steps',
  'swimming_pool',
  'garage_door_double',
  'patio_umbrella',
  'arch_column',
  'outdoor_garden_light',
  'raised_garden_bed',
  'stepping_stones',
  'balcony_planter_strip',
])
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

function polygonAreaMm2(polygon: readonly Twin3dVec2Mm[]): number {
  let sum = 0
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    sum += ax * by - ay * bx
  }
  return Math.abs(sum) * 0.5
}

function polygonBounds(polygon: readonly Twin3dVec2Mm[]) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of polygon) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY }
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

/** 计算多边形在给定 y 处包含 targetX 的连续水平弦区间 [xMin, xMax]（兼容 L 型异形房间） */
function horizontalChordAtY(
  polygon: readonly Twin3dVec2Mm[],
  y: number,
  targetX: number,
): [number, number] | null {
  const xs: number[] = []
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    if ((ay <= y && by > y) || (by <= y && ay > y)) {
      xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
    }
  }
  xs.sort((a, b) => a - b)
  let best: [number, number] | null = null
  let bestDist = Infinity
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const lo = xs[i]
    const hi = xs[i + 1]
    const dist = targetX < lo ? lo - targetX : targetX > hi ? targetX - hi : 0
    if (dist < bestDist) {
      bestDist = dist
      best = [lo, hi]
    }
  }
  return best
}

/** 计算多边形在给定 x 处包含 targetY 的连续竖直弦区间 [yMin, yMax] */
function verticalChordAtX(
  polygon: readonly Twin3dVec2Mm[],
  x: number,
  targetY: number,
): [number, number] | null {
  const ys: number[] = []
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i]
    const [bx, by] = polygon[(i + 1) % polygon.length]
    if ((ax <= x && bx > x) || (bx <= x && ax > x)) {
      ys.push(ay + ((x - ax) * (by - ay)) / (bx - ax))
    }
  }
  ys.sort((a, b) => a - b)
  let best: [number, number] | null = null
  let bestDist = Infinity
  for (let i = 0; i + 1 < ys.length; i += 2) {
    const lo = ys[i]
    const hi = ys[i + 1]
    const dist = targetY < lo ? lo - targetY : targetY > hi ? targetY - hi : 0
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

/** 计算门洞与窗洞的 2D 线段（供靠实墙、避门窗评分使用） */
interface OpeningSpan2D {
  type: Twin3dOpeningSpec['type']
  isDoor: boolean
  wallId: string
  start: Twin3dVec2Mm
  end: Twin3dVec2Mm
}

function buildOpeningSpans(
  walls: readonly Twin3dWallSpec[],
  openings: readonly Twin3dOpeningSpec[],
): OpeningSpan2D[] {
  const byId = new Map(walls.map((w) => [w.id, w]))
  const spans: OpeningSpan2D[] = []
  for (const op of openings) {
    const w = byId.get(op.wallId)
    if (!w) continue
    const dx = w.end[0] - w.start[0]
    const dy = w.end[1] - w.start[1]
    const len = Math.hypot(dx, dy)
    if (len < 1) continue
    const width = op.width ?? (op.type.includes('window') ? 1500 : 900)
    const t0 = Math.max(0, op.offsetAlongWall - width * 0.5) / len
    const t1 = Math.min(len, op.offsetAlongWall + width * 0.5) / len
    spans.push({
      type: op.type,
      isDoor: !op.type.includes('window'),
      wallId: op.wallId,
      start: [w.start[0] + dx * t0, w.start[1] + dy * t0],
      end: [w.start[0] + dx * t1, w.start[1] + dy * t1],
    })
  }
  return spans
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
    // 离最近房间边界越近（尤其是背靠实墙 <= 180mm）加分
    let minBackDist = Infinity
    for (let i = 0; i < roomPolygon.length; i++) {
      const [ax, ay] = roomPolygon[i]
      const [bx, by] = roomPolygon[(i + 1) % roomPolygon.length]
      const { dist } = pointToSegmentDist(backX, backY, ax, ay, bx, by)
      if (dist < minBackDist) minBackDist = dist
    }
    if (minBackDist <= 180) score += 260
    else if (minBackDist <= 420) score += 110

    // 正前方需要有留白（不要面朝墙贴死）
    let minFrontDist = Infinity
    for (let i = 0; i < roomPolygon.length; i++) {
      const [ax, ay] = roomPolygon[i]
      const [bx, by] = roomPolygon[(i + 1) % roomPolygon.length]
      const { dist } = pointToSegmentDist(frontX, frontY, ax, ay, bx, by)
      if (dist < minFrontDist) minFrontDist = dist
    }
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
      const vChordInit = verticalChordAtX(roomPolygon, x, y)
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

      const hChord = horizontalChordAtY(roomPolygon, y, x) ?? [bounds.minX, bounds.maxX]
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

      const vChord = verticalChordAtX(roomPolygon, x, y) ?? [bounds.minY, bounds.maxY]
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

  return furniture.map((item) => {
    if (item.placement.mode !== 'world') return item
    if (OUTDOOR_ASSET_IDS.has(item.assetId) || item.assetId === 'car_sedan') return item

    const [origX, origY] = item.placement.position
    // 贴墙/嵌墙装饰件（如电视背景墙、壁挂炉、挂画）自带精确贴墙坐标且未越出建筑外墙时保持原位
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
        position: [best.cx, best.cy],
        rotationDeg: best.rotDeg,
      },
      size: {
        ...(item.size ?? {}),
        width: best.width,
        depth: best.depth,
      },
    }
  })
}
