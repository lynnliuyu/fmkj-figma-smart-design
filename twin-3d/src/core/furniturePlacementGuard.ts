import * as THREE from 'three';
import type { DimensionsMm, FloorPlanSpec, OpeningSpec, ResidentialStandards, ResolvedItem, RoomSpec, Vec2Mm, WallSpec } from './types';

export const HANDCRAFTED_DEMO_PLAN_IDS = new Set([
  'reference_residence_110',
  'villa_garage_180',
  'compact_preset_1br',
  'compact_preset_apt',
]);
const OUTDOOR_ROOM_TYPES = new Set<RoomSpec['type']>(['terrace', 'porch', 'balcony', 'garage', 'pool']);
const SKIP_ASSET_IDS = new Set([
  'car_sedan', 'courtyard_tree', 'pergola_slatted', 'outdoor_dining_table', 'outdoor_armchair',
  'outdoor_table_round', 'patio_lounge_chair', 'swimming_pool', 'patio_umbrella', 'arch_column',
  'outdoor_garden_light', 'raised_garden_bed', 'stepping_stones', 'entry_steps', 'garage_door',
  'garage_door_double', 'rug_rect', 'rug_round',
]);
const WALL_SURFACE_ASSET_IDS = new Set(['tv_wall', 'artwork_frame', 'mirror_cabinet', 'ac_wall_indoor', 'wall_boiler']);
const BED_ASSET_IDS = new Set(['bed_master_king', 'bed_double', 'bed_guest_minimal', 'bed_single']);
const WALL_BACKED_ASSET_IDS = new Set([
  'bed_master_king', 'bed_double', 'bed_guest_minimal', 'bed_single', 'wardrobe', 'wardrobe_l_corner',
  'sofa_3seat', 'sofa_curved', 'sofa_l_shape', 'bathroom_vanity', 'double_vanity', 'toilet_standard',
  'bathtub', 'desk_study', 'dressing_table', 'bookshelf', 'sideboard', 'tv_console', 'entry_cabinet',
  'shoe_bench', 'nightstand', 'washer_dryer', 'fridge_double', 'kitchen_base_cabinet',
  'kitchen_sink_cabinet', 'kitchen_stove_cabinet', 'kitchen_tall_cabinet',
  'oven_tall_cabinet', 'laundry_sink_cabinet',
]);

const SMALL_BEDROOM_AREA_MM2 = 10_000_000;
const NARROW_BEDROOM_SPAN_MM = 2600;
const MASTER_KING_MIN_SPAN_MM = 2800;
const ROOM_EDGE_PAD_MM = 20;
const BATH_FIXTURE_CLEARANCE_MM = 160;
const CARDINAL_ANGLES = [0, 90, 180, 270] as const;

const BATH_VANITY_IDS = new Set(['double_vanity', 'bathroom_vanity']);
const COMPACT_BATH_FIXTURE_IDS = new Set(['double_vanity', 'bathroom_vanity', 'toilet_standard', 'shower_enclosure', 'bathtub']);

/**
 * Fixtures designed to nest physically inside one another (e.g. a wall-mounted
 * shower_set inside its glass shower_enclosure) must never evict each other.
 */
function isAllowedNestedPair(a: string, b: string): boolean {
  return (a === 'shower_enclosure' && b === 'shower_set') || (a === 'shower_set' && b === 'shower_enclosure');
}

function requiredClearancePadMm(assetA: string, assetB: string): number {
  if (
    (assetA === 'shower_enclosure' && BATH_VANITY_IDS.has(assetB)) ||
    (assetB === 'shower_enclosure' && BATH_VANITY_IDS.has(assetA))
  ) {
    return BATH_FIXTURE_CLEARANCE_MM;
  }
  return 0;
}

/**
 * double_vanity.glb (H=1850mm) already includes dual backlit oval mirrors.
 * Suppress any redundant wall mirror_cabinet stacked directly behind/overlapping
 * a double_vanity in the same room so the oval mirrors are never occluded.
 */
function isRedundantMirrorCabinetBehindDoubleVanity(item: ResolvedItem, allItems: readonly ResolvedItem[]): boolean {
  if (item.asset.id !== 'mirror_cabinet') return false;
  const itemRot = item.rotationRad;
  return allItems.some((other) => {
    if (other.asset.id !== 'double_vanity' || other.spec.id === item.spec.id) return false;
    if (item.spec.roomId && other.spec.roomId && item.spec.roomId !== other.spec.roomId) return false;
    const facingDot = Math.cos(itemRot - other.rotationRad);
    if (facingDot < 0.7) return false;
    const dx = item.worldCenterMm.x - other.worldCenterMm.x;
    const dz = item.worldCenterMm.z - other.worldCenterMm.z;
    return Math.hypot(dx, dz) <= Math.max(650, other.size.width * 0.45);
  });
}

interface OpeningSegment2D { isDoor: boolean; start: Vec2Mm; end: Vec2Mm; }
interface PlacedRect2D { id: string; assetId: string; cx: number; cy: number; halfX: number; halfY: number; }

function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  return { dist: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

function pointInPoly(x: number, y: number, poly: readonly Vec2Mm[], eps = 1.5): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    if (pointToSegDist(x, y, ax, ay, bx, by).dist <= eps) return true;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function polyAreaMm2(poly: readonly Vec2Mm[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    sum += ax * by - ay * bx;
  }
  return Math.abs(sum) * 0.5;
}

function polyBounds(poly: readonly Vec2Mm[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY };
}

function segsIntersectStrict(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): boolean {
  const cross = (o: Vec2Mm, p: Vec2Mm, q: Vec2Mm) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1));
}

function cornersCrossSegment(corners: readonly Vec2Mm[], a: Vec2Mm, b: Vec2Mm): boolean {
  for (let i = 0; i < corners.length; i++) if (segsIntersectStrict(corners[i], corners[(i + 1) % corners.length], a, b)) return true;
  return false;
}

function centeredObbCorners(cx: number, cy: number, width: number, depth: number, rotRad: number): Vec2Mm[] {
  const c = Math.cos(rotRad), s = Math.sin(rotRad), hw = width * 0.5, hd = depth * 0.5;
  const toW = (lx: number, lz: number): Vec2Mm => [cx + lx * c + lz * s, cy - lx * s + lz * c];
  return [toW(-hw, -hd), toW(hw, -hd), toW(hw, hd), toW(-hw, hd)];
}

function axisExtents(width: number, depth: number, rotDeg: number): { halfX: number; halfY: number } {
  const rad = THREE.MathUtils.degToRad(rotDeg), c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
  return { halfX: (width * c + depth * s) * 0.5, halfY: (width * s + depth * c) * 0.5 };
}

function normalizeCardinal(deg: number): 0 | 90 | 180 | 270 {
  const n = (((Math.round(deg / 90) * 90) % 360) + 360) % 360;
  return n === 90 ? 90 : n === 180 ? 180 : n === 270 ? 270 : 0;
}

function chordAlongAxis(poly: readonly Vec2Mm[], axis: 'x' | 'y', sliceCoord: number, targetCoord: number): [number, number] | null {
  const hits: number[] = [];
  const ci = axis === 'x' ? 0 : 1, si = axis === 'x' ? 1 : 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a[si] <= sliceCoord && b[si] > sliceCoord) || (b[si] <= sliceCoord && a[si] > sliceCoord)) {
      hits.push(a[ci] + ((sliceCoord - a[si]) * (b[ci] - a[ci])) / (b[si] - a[si]));
    }
  }
  hits.sort((a, b) => a - b);
  let best: [number, number] | null = null, bestDist = Infinity;
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const lo = hits[i], hi = hits[i + 1];
    const d = targetCoord < lo ? lo - targetCoord : targetCoord > hi ? targetCoord - hi : 0;
    if (d < bestDist) { bestDist = d; best = [lo, hi]; }
  }
  return best;
}

function isObbStrictlyInsideRoomAndWalls(
  cx: number, cy: number, width: number, depth: number, rotDeg: number,
  roomPoly: readonly Vec2Mm[], walls: readonly WallSpec[], standards: ResidentialStandards
): boolean {
  const corners = centeredObbCorners(cx, cy, width, depth, THREE.MathUtils.degToRad(rotDeg));
  if (!pointInPoly(cx, cy, roomPoly, 1.5)) return false;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
    if (!pointInPoly(ax, ay, roomPoly, 1.5) || !pointInPoly((ax + bx) * 0.5, (ay + by) * 0.5, roomPoly, 1.5)) return false;
  }
  for (let i = 0; i < roomPoly.length; i++) if (cornersCrossSegment(corners, roomPoly[i], roomPoly[(i + 1) % roomPoly.length])) return false;
  const a = standards.architecture;
  for (const w of walls) {
    if (cornersCrossSegment(corners, w.start, w.end)) return false;
    const halfT = (w.thickness ?? (w.type === 'exterior' ? a.exteriorWallThickness : w.type === 'partition' ? a.lightPartitionThickness : a.interiorWallThickness)) * 0.5;
    for (const [px, py] of corners) {
      const { dist, t } = pointToSegDist(px, py, w.start[0], w.start[1], w.end[0], w.end[1]);
      if (t > 0.001 && t < 0.999 && dist < halfT - 4) return false;
    }
  }
  return true;
}

function buildOpeningSegments(walls: readonly WallSpec[], openings: readonly OpeningSpec[], standards: ResidentialStandards): OpeningSegment2D[] {
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const out: OpeningSegment2D[] = [];
  for (const op of openings) {
    const w = wallById.get(op.wallId);
    if (!w) continue;
    const dx = w.end[0] - w.start[0], dy = w.end[1] - w.start[1], len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const width = op.width ?? (op.type.includes('window') ? 1500 : standards.architecture.bedroomDoorWidth);
    const t0 = Math.max(0, op.offsetAlongWall - width * 0.5) / len;
    const t1 = Math.min(len, op.offsetAlongWall + width * 0.5) / len;
    out.push({ isDoor: !op.type.includes('window'), start: [w.start[0] + dx * t0, w.start[1] + dy * t0], end: [w.start[0] + dx * t1, w.start[1] + dy * t1] });
  }
  return out;
}

function clampRectToRoom(
  origCx: number, origCy: number, width: number, depth: number, rotDeg: 0 | 90 | 180 | 270,
  roomPoly: readonly Vec2Mm[], walls: readonly WallSpec[], standards: ResidentialStandards, minW: number, minD: number
) {
  const bounds = polyBounds(roomPoly), pad = ROOM_EDGE_PAD_MM, isRot = rotDeg === 90 || rotDeg === 270;
  const solveAt = (startX: number, startY: number, startW: number, startD: number) => {
    let x = Math.max(bounds.minX + pad, Math.min(bounds.maxX - pad, startX));
    let y = Math.max(bounds.minY + pad, Math.min(bounds.maxY - pad, startY));
    let w = startW, d = startD;

    for (let iter = 0; iter < 5; iter++) {
      const vInit = chordAlongAxis(roomPoly, 'y', x, y);
      if (vInit) {
        const ey = axisExtents(w, d, rotDeg).halfY, lo = vInit[0] + pad + ey, hi = vInit[1] - pad - ey;
        if (y < lo || y > hi) y = lo <= hi ? Math.max(lo, Math.min(hi, y)) : (vInit[0] + vInit[1]) * 0.5;
      }
      const hChord = chordAlongAxis(roomPoly, 'x', y, x) ?? [bounds.minX, bounds.maxX];
      const availX = Math.max(120, hChord[1] - hChord[0] - pad * 2);
      if (axisExtents(w, d, rotDeg).halfX * 2 > availX) {
        if (isRot) d = Math.max(Math.min(minD, availX), Math.min(d, availX));
        else w = Math.max(Math.min(minW, availX), Math.min(w, availX));
      }
      const ex = axisExtents(w, d, rotDeg).halfX, xLo = hChord[0] + pad + ex, xHi = hChord[1] - pad - ex;
      x = xLo <= xHi ? Math.max(xLo, Math.min(xHi, x)) : (hChord[0] + hChord[1]) * 0.5;

      const vChord = chordAlongAxis(roomPoly, 'y', x, y) ?? [bounds.minY, bounds.maxY];
      const availY = Math.max(120, vChord[1] - vChord[0] - pad * 2);
      if (axisExtents(w, d, rotDeg).halfY * 2 > availY) {
        if (isRot) w = Math.max(Math.min(minW, availY), Math.min(w, availY));
        else d = Math.max(Math.min(minD, availY), Math.min(d, availY));
      }
      const ey = axisExtents(w, d, rotDeg).halfY, yLo = vChord[0] + pad + ey, yHi = vChord[1] - pad - ey;
      y = yLo <= yHi ? Math.max(yLo, Math.min(yHi, y)) : (vChord[0] + vChord[1]) * 0.5;
    }
    return {
      cx: Math.round(x), cy: Math.round(y), width: Math.round(w), depth: Math.round(d),
      valid: isObbStrictlyInsideRoomAndWalls(x, y, w, d, rotDeg, roomPoly, walls, standards),
    };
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

function rectOverlapArea(cx: number, cy: number, halfX: number, halfY: number, other: PlacedRect2D, padMm = 0): number {
  const ox = Math.min(cx + halfX + padMm, other.cx + other.halfX) - Math.max(cx - halfX - padMm, other.cx - other.halfX);
  const oy = Math.min(cy + halfY + padMm, other.cy + other.halfY) - Math.max(cy - halfY - padMm, other.cy - other.halfY);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function itemGuardPriority(assetId: string): number {
  if (assetId.startsWith('staircase_') || assetId === 'bathtub' || assetId === 'shower_enclosure') return 0;
  if (BED_ASSET_IDS.has(assetId) || assetId.startsWith('sofa_')) return 1;
  if (assetId === 'wardrobe' || assetId === 'wardrobe_l_corner' || assetId === 'bookshelf' || assetId === 'sideboard' || assetId === 'desk_study') return 2;
  return 3;
}

function scoreCandidatePose(
  cx: number, cy: number, width: number, depth: number, rotDeg: 0 | 90 | 180 | 270,
  roomPoly: readonly Vec2Mm[], roomOpenings: readonly OpeningSegment2D[], siblingRects: readonly PlacedRect2D[], wallBacked: boolean, assetId: string
): number {
  const rad = THREE.MathUtils.degToRad(rotDeg);
  const sinR = Math.sin(rad), cosR = Math.cos(rad);
  const backX = cx - sinR * depth * 0.5, backY = cy - cosR * depth * 0.5;
  const frontX = cx + sinR * depth * 0.5, frontY = cy + cosR * depth * 0.5;
  const ext = axisExtents(width, depth, rotDeg);

  let score = 0;
  if (wallBacked) {
    let minBackDist = Infinity, minFrontDist = Infinity;
    for (let i = 0; i < roomPoly.length; i++) {
      const [ax, ay] = roomPoly[i], [bx, by] = roomPoly[(i + 1) % roomPoly.length];
      minBackDist = Math.min(minBackDist, pointToSegDist(backX, backY, ax, ay, bx, by).dist);
      minFrontDist = Math.min(minFrontDist, pointToSegDist(frontX, frontY, ax, ay, bx, by).dist);
    }
    if (minBackDist <= 140) score += 280; else if (minBackDist <= 380) score += 110;
    if (minFrontDist < 240) score -= 240; else if (minFrontDist >= 500) score += 90;
  }

  const corners = centeredObbCorners(cx, cy, width, depth, rad);
  for (const op of roomOpenings) {
    const midX = (op.start[0] + op.end[0]) * 0.5, midY = (op.start[1] + op.end[1]) * 0.5;
    const backDist = pointToSegDist(backX, backY, op.start[0], op.start[1], op.end[0], op.end[1]).dist;
    const minCornerDist = Math.min(...corners.map(([px, py]) => pointToSegDist(px, py, op.start[0], op.start[1], op.end[0], op.end[1]).dist));
    if (op.isDoor) { if (minCornerDist < 300) score -= 560; }
    else if (wallBacked && backDist < 200 && Math.hypot(backX - midX, backY - midY) < width * 0.55) score -= 130;
  }

  for (const sib of siblingRects) {
    if (isAllowedNestedPair(assetId, sib.assetId)) continue;
    const rawOverlap = rectOverlapArea(cx, cy, ext.halfX, ext.halfY, sib);
    if (rawOverlap > 1000) score -= 480 + Math.min(1200, rawOverlap / 600);
    const pad = requiredClearancePadMm(assetId, sib.assetId);
    if (pad > 0) {
      const paddedOverlap = rectOverlapArea(cx, cy, ext.halfX, ext.halfY, sib, pad * 0.5);
      if (paddedOverlap > 1000) score -= 340 + Math.min(800, paddedOverlap / 800);
    }
  }
  return score;
}

export function enforceIndoorFurnitureSafetyNet(
  plan: FloorPlanSpec, resolvedItems: ResolvedItem[], standards: ResidentialStandards
): ResolvedItem[] {
  if (HANDCRAFTED_DEMO_PLAN_IDS.has(plan.meta.id) || plan.rooms.length === 0 || resolvedItems.length === 0) return resolvedItems;

  const filteredItems = resolvedItems.filter((item) => !isRedundantMirrorCabinetBehindDoubleVanity(item, resolvedItems));
  const isEeveeProject = plan.meta.id.startsWith('eevee_');
  const roomMap = new Map(plan.rooms.map((r) => [r.id, r]));
  const openingSegs = buildOpeningSegments(plan.walls, plan.openings, standards);
  const placedByRoom = new Map<string, PlacedRect2D[]>();
  const allRoomBounds = polyBounds(plan.rooms.flatMap((r) => r.polygon));

  const indices = filteredItems.map((_, idx) => idx).sort((a, b) => itemGuardPriority(filteredItems[a].asset.id) - itemGuardPriority(filteredItems[b].asset.id));
  const output = [...filteredItems];

  for (const idx of indices) {
    const item = output[idx];
    if (item.asset.category === 'mep' || item.spec.placement.mode !== 'world' || SKIP_ASSET_IDS.has(item.asset.id)) continue;

    const rawPos = item.spec.placement.position;
    const useRawAsCenter = isEeveeProject && item.spec.params?.pivotIsBack !== true;
    const initialCx = useRawAsCenter ? rawPos[0] : item.worldCenterMm.x;
    const initialCy = useRawAsCenter ? rawPos[1] : item.worldCenterMm.z;
    const room = (item.spec.roomId ? roomMap.get(item.spec.roomId) : undefined) ?? plan.rooms.find((r) => pointInPoly(initialCx, initialCy, r.polygon, 2));
    if (!room || room.polygon.length < 3 || OUTDOOR_ROOM_TYPES.has(room.type)) continue;

    if (WALL_SURFACE_ASSET_IDS.has(item.asset.id)) {
      const ext = axisExtents(item.size.width, item.size.depth, item.spec.placement.rotationDeg ?? 0);
      if (initialCx - ext.halfX >= allRoomBounds.minX - 60 && initialCx + ext.halfX <= allRoomBounds.maxX + 60 &&
          initialCy - ext.halfY >= allRoomBounds.minY - 60 && initialCy + ext.halfY <= allRoomBounds.maxY + 60) continue;
    }

    const rBounds = polyBounds(room.polygon), rArea = polyAreaMm2(room.polygon);
    const rMinSpan = Math.min(rBounds.spanX, rBounds.spanY), rMaxSpan = Math.max(rBounds.spanX, rBounds.spanY);
    const hasW = item.spec.size?.width !== undefined, hasD = item.spec.size?.depth !== undefined, hasH = item.spec.size?.height !== undefined;
    const nextSize: DimensionsMm = { ...item.size };
    let adapted = false;

    if (item.asset.id === 'wardrobe') {
      if (!hasD && nextSize.depth > 520) { nextSize.depth = 520; adapted = true; }
      if (!hasH && nextSize.height > 2180) { nextSize.height = 2180; adapted = true; }
      if (!hasW) {
        const capW = rArea < 12_000_000 || rMinSpan < 2800
          ? Math.max(900, Math.min(1600, Math.round(rMaxSpan * 0.56)))
          : Math.max(1200, Math.min(1800, Math.round(rMaxSpan * 0.6)));
        if (nextSize.width > capW) { nextSize.width = capW; adapted = true; }
      }
    } else if (BED_ASSET_IDS.has(item.asset.id) && !hasW && !hasD) {
      if (item.asset.id === 'bed_single') {
        if (rArea < 12_000_000 || rMinSpan < 2900) {
          nextSize.width = Math.min(nextSize.width, 1080); nextSize.depth = Math.min(nextSize.depth, 1980); adapted = true;
        }
      } else if (room.type === 'bedroom' && (rArea < SMALL_BEDROOM_AREA_MM2 || rMinSpan < NARROW_BEDROOM_SPAN_MM)) {
        const distSide = Math.min(
          Math.abs(initialCx - rBounds.minX), Math.abs(rBounds.maxX - initialCx),
          Math.abs(initialCy - rBounds.minY), Math.abs(rBounds.maxY - initialCy)
        );
        nextSize.width = distSide < 680 ? 1080 : 1420; nextSize.depth = 1980; adapted = true;
      } else if (item.asset.id === 'bed_master_king' && rMinSpan < MASTER_KING_MIN_SPAN_MM) {
        nextSize.width = Math.min(nextSize.width, 1680); nextSize.depth = Math.min(nextSize.depth, 2000); adapted = true;
      }
    } else if (item.asset.id === 'staircase_u_shape' || item.asset.id === 'staircase_straight') {
      if (!hasW && nextSize.width > rBounds.spanX - ROOM_EDGE_PAD_MM * 2) { nextSize.width = Math.max(800, Math.round(rBounds.spanX - ROOM_EDGE_PAD_MM * 2)); adapted = true; }
      if (!hasD && nextSize.depth > rBounds.spanY - ROOM_EDGE_PAD_MM * 2) { nextSize.depth = Math.max(800, Math.round(rBounds.spanY - ROOM_EDGE_PAD_MM * 2)); adapted = true; }
    }

    const origRotDeg = item.spec.placement.rotationDeg ?? 0, origCardinal = normalizeCardinal(origRotDeg);
    const isCeilingMounted = item.asset.mountType === 'ceiling';
    const siblings = isCeilingMounted ? [] : (placedByRoom.get(room.id) ?? []);
    const curExt = axisExtents(nextSize.width, nextSize.depth, origRotDeg);
    const hasSiblingCollision = !isCeilingMounted && siblings.some((s) => {
      if (isAllowedNestedPair(item.asset.id, s.assetId)) return false;
      const pad = requiredClearancePadMm(item.asset.id, s.assetId);
      const minOverlapArea = pad > 0 ? 4_000 : COMPACT_BATH_FIXTURE_IDS.has(item.asset.id) && COMPACT_BATH_FIXTURE_IDS.has(s.assetId) ? 2_000 : 25_000;
      return rectOverlapArea(initialCx, initialCy, curExt.halfX, curExt.halfY, s, pad * 0.5) > minOverlapArea;
    });
    const alreadyValid = !hasSiblingCollision && isObbStrictlyInsideRoomAndWalls(initialCx, initialCy, nextSize.width, nextSize.depth, origRotDeg, room.polygon, plan.walls, standards);

    let finalCx = initialCx, finalCy = initialCy, finalRotDeg = origRotDeg, finalW = nextSize.width, finalD = nextSize.depth;
    if (!alreadyValid) {
      const roomOpenings = openingSegs.filter((op) => {
        const mx = (op.start[0] + op.end[0]) * 0.5, my = (op.start[1] + op.end[1]) * 0.5;
        return mx >= rBounds.minX - 400 && mx <= rBounds.maxX + 400 && my >= rBounds.minY - 400 && my <= rBounds.maxY + 400;
      });
      const minW = Math.min(nextSize.width, item.asset.minSize?.width ?? 320);
      const minD = Math.min(nextSize.depth, item.asset.minSize?.depth ?? 320);
      const wallBacked = WALL_BACKED_ASSET_IDS.has(item.asset.id);
      const candidateAngles: Array<0 | 90 | 180 | 270> = [origCardinal, ...CARDINAL_ANGLES.filter((a) => a !== origCardinal)];
      const seedCenters: Vec2Mm[] = [[initialCx, initialCy]];
      if (hasSiblingCollision) {
        const probeExt = axisExtents(nextSize.width, nextSize.depth, origCardinal);
        for (const sib of siblings) {
          if (isAllowedNestedPair(item.asset.id, sib.assetId)) continue;
          const pad = requiredClearancePadMm(item.asset.id, sib.assetId);
          const minOverlapArea = pad > 0 ? 4_000 : COMPACT_BATH_FIXTURE_IDS.has(item.asset.id) && COMPACT_BATH_FIXTURE_IDS.has(sib.assetId) ? 2_000 : 25_000;
          if (rectOverlapArea(initialCx, initialCy, probeExt.halfX, probeExt.halfY, sib, pad * 0.5) <= minOverlapArea) continue;
          const sep = Math.max(30, pad);
          seedCenters.push(
            [sib.cx - sib.halfX - probeExt.halfX - sep, initialCy],
            [sib.cx + sib.halfX + probeExt.halfX + sep, initialCy],
            [initialCx, sib.cy - sib.halfY - probeExt.halfY - sep],
            [initialCx, sib.cy + sib.halfY + probeExt.halfY + sep]
          );
        }
      }

      let best: { cx: number; cy: number; width: number; depth: number; rotDeg: 0 | 90 | 180 | 270; score: number } | null = null;
      for (const [seedX, seedY] of seedCenters) {
        for (const rotDeg of candidateAngles) {
          const clamped = clampRectToRoom(seedX, seedY, nextSize.width, nextSize.depth, rotDeg, room.polygon, plan.walls, standards, minW, minD);
          const shrinkPenalty = ((nextSize.width - clamped.width) / Math.max(1, nextSize.width) + (nextSize.depth - clamped.depth) / Math.max(1, nextSize.depth)) * 950;
          const total = (clamped.valid ? 10_000 : 0)
            + scoreCandidatePose(clamped.cx, clamped.cy, clamped.width, clamped.depth, rotDeg, room.polygon, roomOpenings, siblings, wallBacked, item.asset.id)
            - shrinkPenalty - Math.hypot(clamped.cx - initialCx, clamped.cy - initialCy) * 0.32 - (rotDeg === origCardinal ? 0 : 90);
          if (!best || total > best.score) best = { ...clamped, rotDeg, score: total };
        }
      }
      if (best) { finalCx = best.cx; finalCy = best.cy; finalW = best.width; finalD = best.depth; finalRotDeg = best.rotDeg; adapted = true; }
    }

    const finalRotRad = THREE.MathUtils.degToRad(finalRotDeg);
    const finalSize: DimensionsMm = { width: finalW, depth: finalD, height: nextSize.height };
    const finalXMm = item.asset.pivotZ === 'back' ? finalCx - Math.sin(finalRotRad) * (finalD * 0.5) : finalCx;
    const finalYMm = item.asset.pivotZ === 'back' ? finalCy - Math.cos(finalRotRad) * (finalD * 0.5) : finalCy;
    const finalExt = axisExtents(finalW, finalD, finalRotDeg);
    if (!isCeilingMounted) {
      siblings.push({ id: item.spec.id, assetId: item.asset.id, cx: finalCx, cy: finalCy, halfX: finalExt.halfX, halfY: finalExt.halfY });
      placedByRoom.set(room.id, siblings);
    }

    if (adapted || Math.hypot(finalXMm - item.xMm, finalYMm - item.yMm) > 1 || Math.abs(finalRotRad - item.rotationRad) > 1e-4) {
      output[idx] = {
        ...item, xMm: finalXMm, yMm: finalYMm, rotationRad: finalRotRad, size: finalSize,
        footprintCornersMm: centeredObbCorners(finalCx, finalCy, finalW, finalD, finalRotRad),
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
