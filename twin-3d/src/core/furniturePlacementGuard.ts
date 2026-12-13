import * as THREE from 'three';
import type {
  DimensionsMm,
  FloorPlanSpec,
  OpeningSpec,
  ResidentialStandards,
  ResolvedItem,
  RoomSpec,
  Vec2Mm,
  WallSpec,
} from './types';

/** 官网手工精调样板白名单：严格零修改，确保 110㎡ / 180㎡ 首页标杆 100% 像素级零回归 */
const HANDCRAFTED_DEMO_PLAN_IDS = new Set<string>([
  'reference_residence_110',
  'villa_garage_180',
  'compact_preset_apt',
]);

const OUTDOOR_ROOM_TYPES = new Set<RoomSpec['type']>(['terrace', 'porch', 'balcony', 'garage', 'pool']);
const SKIP_ASSET_IDS = new Set<string>([
  'car_sedan',
  'courtyard_tree',
  'pergola_slatted',
  'outdoor_dining_table',
  'outdoor_armchair',
  'outdoor_table_round',
  'patio_lounge_chair',
  'swimming_pool',
  'patio_umbrella',
  'arch_column',
  'outdoor_garden_light',
  'raised_garden_bed',
  'stepping_stones',
  'entry_steps',
  'garage_door',
  'garage_door_double',
  'rug_rect',
  'rug_round',
]);
const WALL_SURFACE_ASSET_IDS = new Set<string>([
  'tv_wall',
  'artwork_frame',
  'mirror_cabinet',
  'ac_wall_indoor',
  'wall_boiler',
]);
const BED_ASSET_IDS = new Set<string>([
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
]);
const WALL_BACKED_ASSET_IDS = new Set<string>([
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
  'wardrobe',
  'wardrobe_l_corner',
  'sofa_3seat',
  'sofa_curved',
  'sofa_l_shape',
  'bathroom_vanity',
  'double_vanity',
  'toilet_standard',
  'bathtub',
  'desk_study',
  'dressing_table',
  'bookshelf',
  'sideboard',
  'tv_console',
  'entry_cabinet',
  'shoe_bench',
  'nightstand',
  'washer_dryer',
  'fridge_double',
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
  'kitchen_tall_cabinet',
]);

const SMALL_BEDROOM_AREA_MM2 = 10_000_000;
const NARROW_BEDROOM_SPAN_MM = 2600;
const MASTER_KING_MIN_SPAN_MM = 2800;
const ROOM_EDGE_PAD_MM = 20;
const CARDINAL_ANGLES = [0, 90, 180, 270] as const;

interface OpeningSegment2D {
  isDoor: boolean;
  start: Vec2Mm;
  end: Vec2Mm;
}

interface PlacedRect2D {
  id: string;
  assetId: string;
  cx: number;
  cy: number;
  halfX: number;
  halfY: number;
}

function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  return { dist: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

function pointInPoly(x: number, y: number, poly: readonly Vec2Mm[], eps = 1.5): boolean {
  if (poly.length < 3) return false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if (pointToSegDist(x, y, ax, ay, bx, by).dist <= eps) return true;
  }
  let inside = false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function polyAreaMm2(poly: readonly Vec2Mm[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    sum += ax * by - ay * bx;
  }
  return Math.abs(sum) * 0.5;
}

function polyBounds(poly: readonly Vec2Mm[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY };
}

function segsIntersectStrict(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): boolean {
  const cross = (o: Vec2Mm, p: Vec2Mm, q: Vec2Mm) =>
    (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1));
}

function cornersCrossSegment(corners: readonly Vec2Mm[], a: Vec2Mm, b: Vec2Mm): boolean {
  for (let i = 0; i < corners.length; i++) {
    if (segsIntersectStrict(corners[i], corners[(i + 1) % corners.length], a, b)) return true;
  }
  return false;
}

function centeredObbCorners(cx: number, cy: number, width: number, depth: number, rotRad: number): Vec2Mm[] {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const toW = (lx: number, lz: number): Vec2Mm => [cx + lx * c + lz * s, cy - lx * s + lz * c];
  return [toW(-hw, -hd), toW(hw, -hd), toW(hw, hd), toW(-hw, hd)];
}

function axisExtents(width: number, depth: number, rotDeg: number): { halfX: number; halfY: number } {
  const rad = THREE.MathUtils.degToRad(rotDeg);
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return { halfX: (width * c + depth * s) * 0.5, halfY: (width * s + depth * c) * 0.5 };
}

function normalizeCardinal(deg: number): 0 | 90 | 180 | 270 {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return n === 90 ? 90 : n === 180 ? 180 : n === 270 ? 270 : 0;
}

function horizontalChordAtY(poly: readonly Vec2Mm[], y: number, targetX: number): [number, number] | null {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if ((ay <= y && by > y) || (by <= y && ay > y)) {
      xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
  }
  xs.sort((a, b) => a - b);
  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const lo = xs[i], hi = xs[i + 1];
    const d = targetX < lo ? lo - targetX : targetX > hi ? targetX - hi : 0;
    if (d < bestDist) { bestDist = d; best = [lo, hi]; }
  }
  return best;
}

function verticalChordAtX(poly: readonly Vec2Mm[], x: number, targetY: number): [number, number] | null {
  const ys: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if ((ax <= x && bx > x) || (bx <= x && ax > x)) {
      ys.push(ay + ((x - ax) * (by - ay)) / (bx - ax));
    }
  }
  ys.sort((a, b) => a - b);
  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (let i = 0; i + 1 < ys.length; i += 2) {
    const lo = ys[i], hi = ys[i + 1];
    const d = targetY < lo ? lo - targetY : targetY > hi ? targetY - hi : 0;
    if (d < bestDist) { bestDist = d; best = [lo, hi]; }
  }
  return best;
}

function isObbStrictlyInsideRoomAndWalls(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotDeg: number,
  roomPoly: readonly Vec2Mm[],
  walls: readonly WallSpec[],
  standards: ResidentialStandards
): boolean {
  const corners = centeredObbCorners(cx, cy, width, depth, THREE.MathUtils.degToRad(rotDeg));
  if (!pointInPoly(cx, cy, roomPoly, 1.5)) return false;
  for (const [px, py] of corners) {
    if (!pointInPoly(px, py, roomPoly, 1.5)) return false;
  }
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[(i + 1) % 4];
    if (!pointInPoly((ax + bx) * 0.5, (ay + by) * 0.5, roomPoly, 1.5)) return false;
  }
  for (let i = 0; i < roomPoly.length; i++) {
    if (cornersCrossSegment(corners, roomPoly[i], roomPoly[(i + 1) % roomPoly.length])) return false;
  }
  for (const w of walls) {
    if (cornersCrossSegment(corners, w.start, w.end)) return false;
    const thick =
      w.thickness ??
      (w.type === 'exterior'
        ? standards.architecture.exteriorWallThickness
        : w.type === 'partition'
          ? standards.architecture.lightPartitionThickness
          : standards.architecture.interiorWallThickness);
    const halfT = thick * 0.5;
    for (const [px, py] of corners) {
      const { dist, t } = pointToSegDist(px, py, w.start[0], w.start[1], w.end[0], w.end[1]);
      if (t > 0.001 && t < 0.999 && dist < halfT - 4) return false;
    }
  }
  return true;
}

function buildOpeningSegments(
  walls: readonly WallSpec[],
  openings: readonly OpeningSpec[],
  standards: ResidentialStandards
): OpeningSegment2D[] {
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const out: OpeningSegment2D[] = [];
  for (const op of openings) {
    const w = wallById.get(op.wallId);
    if (!w) continue;
    const dx = w.end[0] - w.start[0];
    const dy = w.end[1] - w.start[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const width = op.width ?? (op.type.includes('window') ? 1500 : standards.architecture.bedroomDoorWidth);
    const t0 = Math.max(0, op.offsetAlongWall - width * 0.5) / len;
    const t1 = Math.min(len, op.offsetAlongWall + width * 0.5) / len;
    out.push({
      isDoor: !op.type.includes('window'),
      start: [w.start[0] + dx * t0, w.start[1] + dy * t0],
      end: [w.start[0] + dx * t1, w.start[1] + dy * t1],
    });
  }
  return out;
}

function clampRectToRoom(
  origCx: number,
  origCy: number,
  width: number,
  depth: number,
  rotDeg: 0 | 90 | 180 | 270,
  roomPoly: readonly Vec2Mm[],
  walls: readonly WallSpec[],
  standards: ResidentialStandards,
  minW: number,
  minD: number
): { cx: number; cy: number; width: number; depth: number; valid: boolean } {
  const bounds = polyBounds(roomPoly);
  const pad = ROOM_EDGE_PAD_MM;
  const isRot = rotDeg === 90 || rotDeg === 270;

  const solveAt = (startX: number, startY: number, startW: number, startD: number) => {
    let x = Math.max(bounds.minX + pad, Math.min(bounds.maxX - pad, startX));
    let y = Math.max(bounds.minY + pad, Math.min(bounds.maxY - pad, startY));
    let w = startW;
    let d = startD;

    for (let iter = 0; iter < 5; iter++) {
      const vInit = verticalChordAtX(roomPoly, x, y);
      if (vInit) {
        const ey = axisExtents(w, d, rotDeg).halfY;
        const lo = vInit[0] + pad + ey;
        const hi = vInit[1] - pad - ey;
        if (y < lo || y > hi) y = lo <= hi ? Math.max(lo, Math.min(hi, y)) : (vInit[0] + vInit[1]) * 0.5;
      }

      const hChord = horizontalChordAtY(roomPoly, y, x) ?? [bounds.minX, bounds.maxX];
      const availX = Math.max(120, hChord[1] - hChord[0] - pad * 2);
      if (axisExtents(w, d, rotDeg).halfX * 2 > availX) {
        if (isRot) d = Math.max(Math.min(minD, availX), Math.min(d, availX));
        else w = Math.max(Math.min(minW, availX), Math.min(w, availX));
      }
      const ex = axisExtents(w, d, rotDeg).halfX;
      const xLo = hChord[0] + pad + ex;
      const xHi = hChord[1] - pad - ex;
      x = xLo <= xHi ? Math.max(xLo, Math.min(xHi, x)) : (hChord[0] + hChord[1]) * 0.5;

      const vChord = verticalChordAtX(roomPoly, x, y) ?? [bounds.minY, bounds.maxY];
      const availY = Math.max(120, vChord[1] - vChord[0] - pad * 2);
      if (axisExtents(w, d, rotDeg).halfY * 2 > availY) {
        if (isRot) w = Math.max(Math.min(minW, availY), Math.min(w, availY));
        else d = Math.max(Math.min(minD, availY), Math.min(d, availY));
      }
      const ey = axisExtents(w, d, rotDeg).halfY;
      const yLo = vChord[0] + pad + ey;
      const yHi = vChord[1] - pad - ey;
      y = yLo <= yHi ? Math.max(yLo, Math.min(yHi, y)) : (vChord[0] + vChord[1]) * 0.5;
    }

    const valid = isObbStrictlyInsideRoomAndWalls(x, y, w, d, rotDeg, roomPoly, walls, standards);
    return { cx: Math.round(x), cy: Math.round(y), width: Math.round(w), depth: Math.round(d), valid };
  };

  let best = solveAt(origCx, origCy, width, depth);
  if (best.valid) return best;

  const probes: Vec2Mm[] = [
    [(bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5],
    [bounds.minX + bounds.spanX * 0.28, bounds.minY + bounds.spanY * 0.72],
    [bounds.minX + bounds.spanX * 0.72, bounds.minY + bounds.spanY * 0.72],
    [bounds.minX + bounds.spanX * 0.28, bounds.minY + bounds.spanY * 0.28],
    [bounds.minX + bounds.spanX * 0.72, bounds.minY + bounds.spanY * 0.28],
  ];
  for (const [px, py] of probes) {
    if (!pointInPoly(px, py, roomPoly, 0)) continue;
    const cand = solveAt(px, py, width, depth);
    if (cand.valid) return cand;
    best = cand;
  }

  for (const scale of [0.88, 0.76, 0.64, 0.52]) {
    const cand = solveAt(best.cx, best.cy, Math.max(220, width * scale), Math.max(220, depth * scale));
    if (cand.valid) return cand;
  }
  return best;
}

function rectOverlapArea(
  cx: number,
  cy: number,
  halfX: number,
  halfY: number,
  other: PlacedRect2D
): number {
  const ox = Math.min(cx + halfX, other.cx + other.halfX) - Math.max(cx - halfX, other.cx - other.halfX);
  const oy = Math.min(cy + halfY, other.cy + other.halfY) - Math.max(cy - halfY, other.cy - other.halfY);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function itemGuardPriority(assetId: string): number {
  if (assetId.startsWith('staircase_') || assetId === 'bathtub' || assetId === 'shower_enclosure') return 0;
  if (BED_ASSET_IDS.has(assetId) || assetId.startsWith('sofa_')) return 1;
  if (assetId === 'wardrobe' || assetId === 'wardrobe_l_corner' || assetId === 'bookshelf' || assetId === 'sideboard' || assetId === 'desk_study') return 2;
  return 3;
}

function scoreCandidatePose(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotDeg: 0 | 90 | 180 | 270,
  roomPoly: readonly Vec2Mm[],
  roomOpenings: readonly OpeningSegment2D[],
  siblingRects: readonly PlacedRect2D[],
  wallBacked: boolean
): number {
  const rad = THREE.MathUtils.degToRad(rotDeg);
  const backX = cx - Math.sin(rad) * (depth * 0.5);
  const backY = cy - Math.cos(rad) * (depth * 0.5);
  const frontX = cx + Math.sin(rad) * (depth * 0.5);
  const frontY = cy + Math.cos(rad) * (depth * 0.5);
  const ext = axisExtents(width, depth, rotDeg);

  let score = 0;
  if (wallBacked) {
    let minBackDist = Infinity;
    let minFrontDist = Infinity;
    for (let i = 0; i < roomPoly.length; i++) {
      const [ax, ay] = roomPoly[i];
      const [bx, by] = roomPoly[(i + 1) % roomPoly.length];
      minBackDist = Math.min(minBackDist, pointToSegDist(backX, backY, ax, ay, bx, by).dist);
      minFrontDist = Math.min(minFrontDist, pointToSegDist(frontX, frontY, ax, ay, bx, by).dist);
    }
    if (minBackDist <= 140) score += 280;
    else if (minBackDist <= 380) score += 110;
    if (minFrontDist < 240) score -= 240;
    else if (minFrontDist >= 500) score += 90;
  }

  const corners = centeredObbCorners(cx, cy, width, depth, rad);
  for (const op of roomOpenings) {
    const midX = (op.start[0] + op.end[0]) * 0.5;
    const midY = (op.start[1] + op.end[1]) * 0.5;
    const backDist = pointToSegDist(backX, backY, op.start[0], op.start[1], op.end[0], op.end[1]).dist;
    const minCornerDist = Math.min(
      ...corners.map(([px, py]) => pointToSegDist(px, py, op.start[0], op.start[1], op.end[0], op.end[1]).dist)
    );
    if (op.isDoor) {
      if (minCornerDist < 300) score -= 560;
    } else if (wallBacked && backDist < 200 && Math.hypot(backX - midX, backY - midY) < width * 0.55) {
      score -= 130;
    }
  }

  for (const sib of siblingRects) {
    const overlap = rectOverlapArea(cx, cy, ext.halfX, ext.halfY, sib);
    if (overlap > 1000) {
      score -= 480 + Math.min(1200, overlap / 600);
    }
  }
  return score;
}

/**
 * Layer 3 渲染编译层最终防穿墙安全网（覆盖包括波兰二层在内的全部存量与新建项目 JSON）：
 * 1. 严格跳过官网手工精调样板（110㎡ / 180㎡ / compact），100% 保证首页标杆零回归；
 * 2. Eevee 项目的 `world` 坐标按几何中心还原至 `pivotZ: 'back'` 后背锚点，根治墙边家具偏出半深；
 * 3. 对未显式标尺寸的偏大默认床/衣柜/楼梯按房间净尺度温和收敛体量；
 * 4. 在 0°/90°/180°/270° 四向中优先择优无穿墙、背靠实墙、避门窗与避邻件碰撞的 OBB 安全位姿，保证室内家具 0 穿墙。
 */
export function enforceIndoorFurnitureSafetyNet(
  plan: FloorPlanSpec,
  resolvedItems: ResolvedItem[],
  standards: ResidentialStandards
): ResolvedItem[] {
  if (HANDCRAFTED_DEMO_PLAN_IDS.has(plan.meta.id) || plan.rooms.length === 0 || resolvedItems.length === 0) {
    return resolvedItems;
  }

  const isEeveeProject = plan.meta.id.startsWith('eevee_');
  const roomMap = new Map<string, RoomSpec>(plan.rooms.map((r) => [r.id, r]));
  const openingSegs = buildOpeningSegments(plan.walls, plan.openings, standards);
  const placedByRoom = new Map<string, PlacedRect2D[]>();

  // 按房间内体量优先级排序求解（楼梯/浴缸 → 大床/沙发 → 衣柜/书桌 → 床头柜/小椅），避免衣柜反压大床
  const indices = resolvedItems.map((_, idx) => idx);
  indices.sort((a, b) => itemGuardPriority(resolvedItems[a].asset.id) - itemGuardPriority(resolvedItems[b].asset.id));

  const output = [...resolvedItems];

  for (const idx of indices) {
    const item = output[idx];
    if (item.asset.category === 'mep') continue;
    if (item.spec.placement.mode !== 'world') continue;
    if (SKIP_ASSET_IDS.has(item.asset.id)) continue;

    const rawPos = item.spec.placement.position;
    const useRawAsCenter = isEeveeProject && item.spec.params?.pivotIsBack !== true;
    const initialCx = useRawAsCenter ? rawPos[0] : item.worldCenterMm.x;
    const initialCy = useRawAsCenter ? rawPos[1] : item.worldCenterMm.z;

    const room =
      (item.spec.roomId ? roomMap.get(item.spec.roomId) : undefined) ??
      plan.rooms.find((r) => pointInPoly(initialCx, initialCy, r.polygon, 2));
    if (!room || room.polygon.length < 3 || OUTDOOR_ROOM_TYPES.has(room.type)) continue;

    // 墙面挂件（电视墙/挂画/壁挂炉等）若原本已在建筑内且不越界则保留原位
    if (WALL_SURFACE_ASSET_IDS.has(item.asset.id)) {
      const b = polyBounds(plan.rooms.flatMap((r) => r.polygon));
      const ext = axisExtents(item.size.width, item.size.depth, item.spec.placement.rotationDeg ?? 0);
      if (
        initialCx - ext.halfX >= b.minX - 60 &&
        initialCx + ext.halfX <= b.maxX + 60 &&
        initialCy - ext.halfY >= b.minY - 60 &&
        initialCy + ext.halfY <= b.maxY + 60
      ) {
        continue;
      }
    }

    const rBounds = polyBounds(room.polygon);
    const rArea = polyAreaMm2(room.polygon);
    const rMinSpan = Math.min(rBounds.spanX, rBounds.spanY);
    const rMaxSpan = Math.max(rBounds.spanX, rBounds.spanY);
    const hasExplicitW = item.spec.size?.width !== undefined;
    const hasExplicitD = item.spec.size?.depth !== undefined;
    const hasExplicitH = item.spec.size?.height !== undefined;

    const nextSize: DimensionsMm = { ...item.size };
    let adapted = false;

    // 1. 存量项目无显式 size 时的体量比例收敛（告别小次卧 1850mm 超宽床与 2000×600×2400 巨型深棕衣柜）
    if (item.asset.id === 'wardrobe') {
      if (!hasExplicitD && nextSize.depth > 520) {
        nextSize.depth = 520;
        adapted = true;
      }
      if (!hasExplicitH && nextSize.height > 2180) {
        nextSize.height = 2180;
        adapted = true;
      }
      if (!hasExplicitW) {
        const capW = rArea < 12_000_000 || rMinSpan < 2800
          ? Math.max(900, Math.min(1600, Math.round(rMaxSpan * 0.56)))
          : Math.max(1200, Math.min(1800, Math.round(rMaxSpan * 0.6)));
        if (nextSize.width > capW) {
          nextSize.width = capW;
          adapted = true;
        }
      }
    } else if (BED_ASSET_IDS.has(item.asset.id)) {
      const isCompactRoom = rArea < SMALL_BEDROOM_AREA_MM2 || rMinSpan < NARROW_BEDROOM_SPAN_MM;
      if (!hasExplicitW && !hasExplicitD) {
        if (item.asset.id === 'bed_single') {
          if (rArea < 12_000_000 || rMinSpan < 2900) {
            nextSize.width = Math.min(nextSize.width, 1080);
            nextSize.depth = Math.min(nextSize.depth, 1980);
            adapted = true;
          }
        } else if (room.type === 'bedroom' && isCompactRoom) {
          const distSideX = Math.min(Math.abs(initialCx - rBounds.minX), Math.abs(rBounds.maxX - initialCx));
          const distSideY = Math.min(Math.abs(initialCy - rBounds.minY), Math.abs(rBounds.maxY - initialCy));
          const tuckedNearCorner = Math.min(distSideX, distSideY) < 680;
          nextSize.width = tuckedNearCorner ? 1080 : 1420;
          nextSize.depth = 1980;
          adapted = true;
        } else if (item.asset.id === 'bed_master_king' && rMinSpan < MASTER_KING_MIN_SPAN_MM) {
          nextSize.width = Math.min(nextSize.width, 1680);
          nextSize.depth = Math.min(nextSize.depth, 2000);
          adapted = true;
        }
      }
    } else if (item.asset.id === 'staircase_u_shape' || item.asset.id === 'staircase_straight') {
      if (!hasExplicitW && nextSize.width > rBounds.spanX - ROOM_EDGE_PAD_MM * 2) {
        nextSize.width = Math.max(800, Math.round(rBounds.spanX - ROOM_EDGE_PAD_MM * 2));
        adapted = true;
      }
      if (!hasExplicitD && nextSize.depth > rBounds.spanY - ROOM_EDGE_PAD_MM * 2) {
        nextSize.depth = Math.max(800, Math.round(rBounds.spanY - ROOM_EDGE_PAD_MM * 2));
        adapted = true;
      }
    }

    const origRotDeg = item.spec.placement.rotationDeg ?? 0;
    const origCardinal = normalizeCardinal(origRotDeg);
    const siblings = placedByRoom.get(room.id) ?? [];
    const curExt = axisExtents(nextSize.width, nextSize.depth, origRotDeg);
    const hasSiblingCollision = siblings.some(
      (s) => rectOverlapArea(initialCx, initialCy, curExt.halfX, curExt.halfY, s) > 25_000
    );

    const alreadyValid =
      !hasSiblingCollision &&
      isObbStrictlyInsideRoomAndWalls(
        initialCx,
        initialCy,
        nextSize.width,
        nextSize.depth,
        origRotDeg,
        room.polygon,
        plan.walls,
        standards
      );

    let finalCx = initialCx;
    let finalCy = initialCy;
    let finalRotDeg = origRotDeg;
    let finalW = nextSize.width;
    let finalD = nextSize.depth;

    if (!alreadyValid) {
      const roomOpenings = openingSegs.filter((op) => {
        const mx = (op.start[0] + op.end[0]) * 0.5;
        const my = (op.start[1] + op.end[1]) * 0.5;
        return (
          mx >= rBounds.minX - 400 &&
          mx <= rBounds.maxX + 400 &&
          my >= rBounds.minY - 400 &&
          my <= rBounds.maxY + 400
        );
      });

      const minW = Math.min(nextSize.width, item.asset.minSize?.width ?? 320);
      const minD = Math.min(nextSize.depth, item.asset.minSize?.depth ?? 320);
      const wallBacked = WALL_BACKED_ASSET_IDS.has(item.asset.id);

      const candidateAngles: Array<0 | 90 | 180 | 270> = [
        origCardinal,
        ...CARDINAL_ANGLES.filter((a) => a !== origCardinal),
      ];

      // 若与同房间已落位大件重叠，除原中心外额外探测沿相邻边侧移的候选起点，避免床头柜/边几切入床角
      const seedCenters: Vec2Mm[] = [[initialCx, initialCy]];
      if (hasSiblingCollision) {
        const probeExt = axisExtents(nextSize.width, nextSize.depth, origCardinal);
        for (const sib of siblings) {
          if (rectOverlapArea(initialCx, initialCy, probeExt.halfX, probeExt.halfY, sib) <= 25_000) continue;
          const gap = 30;
          seedCenters.push(
            [sib.cx - sib.halfX - probeExt.halfX - gap, initialCy],
            [sib.cx + sib.halfX + probeExt.halfX + gap, initialCy],
            [initialCx, sib.cy - sib.halfY - probeExt.halfY - gap],
            [initialCx, sib.cy + sib.halfY + probeExt.halfY + gap]
          );
        }
      }

      let best: { cx: number; cy: number; width: number; depth: number; rotDeg: 0 | 90 | 180 | 270; score: number } | null = null;
      for (const [seedX, seedY] of seedCenters) {
        for (const rotDeg of candidateAngles) {
          const clamped = clampRectToRoom(
            seedX,
            seedY,
            nextSize.width,
            nextSize.depth,
            rotDeg,
            room.polygon,
            plan.walls,
            standards,
            minW,
            minD
          );
          const shrinkPenalty =
            ((nextSize.width - clamped.width) / Math.max(1, nextSize.width) +
              (nextSize.depth - clamped.depth) / Math.max(1, nextSize.depth)) *
            950;
          const moveDist = Math.hypot(clamped.cx - initialCx, clamped.cy - initialCy);
          const rotPenalty = rotDeg === origCardinal ? 0 : 90;
          const poseScore = scoreCandidatePose(
            clamped.cx,
            clamped.cy,
            clamped.width,
            clamped.depth,
            rotDeg,
            room.polygon,
            roomOpenings,
            siblings,
            wallBacked
          );
          const total = (clamped.valid ? 10_000 : 0) + poseScore - shrinkPenalty - moveDist * 0.32 - rotPenalty;
          if (!best || total > best.score) {
            best = { ...clamped, rotDeg, score: total };
          }
        }
      }

      if (best) {
        finalCx = best.cx;
        finalCy = best.cy;
        finalW = best.width;
        finalD = best.depth;
        finalRotDeg = best.rotDeg;
        adapted = true;
      }
    }

    const finalRotRad = THREE.MathUtils.degToRad(finalRotDeg);
    const finalSize: DimensionsMm = { width: finalW, depth: finalD, height: nextSize.height };
    const finalXMm =
      item.asset.pivotZ === 'back' ? finalCx - Math.sin(finalRotRad) * (finalD * 0.5) : finalCx;
    const finalYMm =
      item.asset.pivotZ === 'back' ? finalCy - Math.cos(finalRotRad) * (finalD * 0.5) : finalCy;
    const finalCorners = centeredObbCorners(finalCx, finalCy, finalW, finalD, finalRotRad);

    const finalExt = axisExtents(finalW, finalD, finalRotDeg);
    siblings.push({
      id: item.spec.id,
      assetId: item.asset.id,
      cx: finalCx,
      cy: finalCy,
      halfX: finalExt.halfX,
      halfY: finalExt.halfY,
    });
    placedByRoom.set(room.id, siblings);

    const movedOrConverted =
      adapted ||
      Math.hypot(finalXMm - item.xMm, finalYMm - item.yMm) > 1 ||
      Math.abs(finalRotRad - item.rotationRad) > 1e-4;

    if (movedOrConverted) {
      output[idx] = {
        ...item,
        xMm: finalXMm,
        yMm: finalYMm,
        rotationRad: finalRotRad,
        size: finalSize,
        footprintCornersMm: finalCorners,
        worldCenterMm: {
          x: finalCx,
          y: item.worldCenterMm.y + (finalSize.height - item.size.height) * (item.asset.pivotY === 'bottom' ? 0.5 : 0),
          z: finalCy,
        },
        placementSummary: `${item.placementSummary} · 已防穿墙贴合 (${Math.round(finalW)}×${Math.round(finalD)}mm, ${Math.round(finalRotDeg)}°)`,
      };
    }
  }

  return output;
}
