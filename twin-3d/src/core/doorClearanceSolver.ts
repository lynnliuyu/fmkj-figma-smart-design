import * as THREE from 'three';
import type {
  DimensionsMm, FloorPlanSpec, OpeningSpec, ResidentialStandards, ResolvedItem, RoomSpec, Vec2Mm, WallSpec,
} from './types';

const HANDCRAFTED_DEMO_PLAN_IDS = new Set([
  'reference_residence_110',
  'villa_garage_180',
  'compact_preset_1br',
  'compact_preset_apt',
]);
const OUTDOOR_ROOM_TYPES = new Set<RoomSpec['type']>(['terrace', 'porch', 'balcony', 'garage', 'pool']);
const DOOR_OPENING_TYPES = new Set<OpeningSpec['type']>(['entry_door', 'interior_door', 'sliding_door', 'archway']);

/** 靠墙柜体与家具（允许同墙避门平移/缩宽，或在堵门时重排至同房无门实墙） */
const WALL_BACKED_CABINET_IDS = new Set([
  'sideboard', 'entry_cabinet', 'wardrobe', 'bookshelf', 'glass_display_cabinet',
  'tv_console', 'shoe_bench', 'bathroom_vanity', 'double_vanity', 'pantry_shelving',
  'dressing_table', 'desk_study', 'kitchen_base_cabinet', 'kitchen_sink_cabinet',
  'kitchen_stove_cabinet', 'kitchen_tall_cabinet', 'oven_tall_cabinet', 'laundry_sink_cabinet',
  'fridge_double', 'washer_dryer',
]);

export const DOOR_CASING_MARGIN_MM = 120;
export const ENTRY_DOOR_FRONT_CLEARANCE_MM = 950;
export const ROOM_DOOR_FRONT_CLEARANCE_MM = 750;
export const SCREEN_ENTRY_MIN_DIST_MM = 1100;
const SCREEN_PASSAGE_MIN_MM = 750;
const ROOM_EDGE_PAD_MM = 20;
const WALL_FLUSH_MAX_DIST_MM = 140;
const SIBLING_GAP_MM = 40;

interface WallInfo {
  wall: WallSpec;
  length: number;
  tx: number;
  ty: number;
  normalRight: Vec2Mm;
  thickness: number;
}

interface DoorZone {
  opening: OpeningSpec;
  wall: WallInfo;
  width: number;
  s0: number;
  s1: number;
  sPad0: number;
  sPad1: number;
  frontClearance: number;
  isEntry: boolean;
}

interface RoomWallEdge {
  start: Vec2Mm;
  end: Vec2Mm;
  length: number;
  tx: number;
  ty: number;
  inN: Vec2Mm;
  rotDeg: number;
  /** Real backing walls collinear with this room edge, projected onto edge [0, length] */
  backingSpans: Array<{ u0: number; u1: number; innerShift: number; wallId: string }>;
  /** Door openings on backing walls, projected onto edge [0, length] */
  doorsOnEdge: Array<{ door: DoorZone; u0: number; u1: number; uPad0: number; uPad1: number }>;
}

function getWallThickness(w: WallSpec, standards: ResidentialStandards): number {
  const a = standards.architecture;
  return w.thickness ?? (w.type === 'exterior' ? a.exteriorWallThickness : w.type === 'partition' ? a.lightPartitionThickness : a.interiorWallThickness);
}

function getDoorWidth(op: OpeningSpec, standards: ResidentialStandards): number {
  if (op.width !== undefined) return op.width;
  const a = standards.architecture;
  if (op.type === 'entry_door') return a.entryDoorWidth;
  if (op.type === 'sliding_door') return 1600;
  if (op.type === 'archway') return 1200;
  return a.bedroomDoorWidth;
}

function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dist: number; t: number } {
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

function segsIntersectStrict(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): boolean {
  const cross = (o: Vec2Mm, p: Vec2Mm, q: Vec2Mm) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1));
}

function cornersCrossSegment(corners: readonly Vec2Mm[], a: Vec2Mm, b: Vec2Mm): boolean {
  for (let i = 0; i < corners.length; i++) {
    if (segsIntersectStrict(corners[i], corners[(i + 1) % corners.length], a, b)) return true;
  }
  return false;
}

function centeredObbCorners(cx: number, cy: number, width: number, depth: number, rotRad: number): Vec2Mm[] {
  const c = Math.cos(rotRad), s = Math.sin(rotRad), hw = width * 0.5, hd = depth * 0.5;
  const toW = (lx: number, lz: number): Vec2Mm => [cx + lx * c + lz * s, cy - lx * s + lz * c];
  return [toW(-hw, -hd), toW(hw, -hd), toW(hw, hd), toW(-hw, hd)];
}

function cornersAabb(corners: readonly Vec2Mm[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of corners) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

function aabbOverlapArea(a: ReturnType<typeof cornersAabb>, b: ReturnType<typeof cornersAabb>, pad = 0): number {
  const ox = Math.min(a.maxX + pad, b.maxX) - Math.max(a.minX - pad, b.minX);
  const oy = Math.min(a.maxY + pad, b.maxY) - Math.max(a.minY - pad, b.minY);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function isObbValidInRoom(
  cx: number, cy: number, width: number, depth: number, rotRad: number,
  roomPoly: readonly Vec2Mm[], walls: readonly WallInfo[]
): boolean {
  const corners = centeredObbCorners(cx, cy, width, depth, rotRad);
  if (!pointInPoly(cx, cy, roomPoly, 1.5)) return false;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
    if (!pointInPoly(ax, ay, roomPoly, 1.5) || !pointInPoly((ax + bx) * 0.5, (ay + by) * 0.5, roomPoly, 1.5)) return false;
  }
  for (let i = 0; i < roomPoly.length; i++) {
    if (cornersCrossSegment(corners, roomPoly[i], roomPoly[(i + 1) % roomPoly.length])) return false;
  }
  for (const wi of walls) {
    if (cornersCrossSegment(corners, wi.wall.start, wi.wall.end)) return false;
    const halfT = wi.thickness * 0.5;
    for (const [px, py] of corners) {
      const { dist, t } = pointToSegDist(px, py, wi.wall.start[0], wi.wall.start[1], wi.wall.end[0], wi.wall.end[1]);
      if (t > 0.001 && t < 0.999 && dist < halfT - 4) return false;
    }
  }
  return true;
}

function projectCornersToEdge(corners: readonly Vec2Mm[], edge: { start: Vec2Mm; tx: number; ty: number; inN: Vec2Mm }) {
  let minU = Infinity, maxU = -Infinity, minD = Infinity, maxD = -Infinity;
  for (const [x, y] of corners) {
    const dx = x - edge.start[0], dy = y - edge.start[1];
    const u = dx * edge.tx + dy * edge.ty;
    const d = dx * edge.inN[0] + dy * edge.inN[1];
    if (u < minU) minU = u; if (u > maxU) maxU = u;
    if (d < minD) minD = d; if (d > maxD) maxD = d;
  }
  return { minU, maxU, minD, maxD };
}

function projectCornersToDoor(corners: readonly Vec2Mm[], door: DoorZone, inwardDir?: Vec2Mm) {
  const w = door.wall;
  let minS = Infinity, maxS = -Infinity, minN = Infinity, maxN = -Infinity;
  const nx = inwardDir ? inwardDir[0] : w.normalRight[0];
  const ny = inwardDir ? inwardDir[1] : w.normalRight[1];
  for (const [x, y] of corners) {
    const dx = x - w.wall.start[0], dy = y - w.wall.start[1];
    const s = dx * w.tx + dy * w.ty;
    const n = dx * nx + dy * ny;
    if (s < minS) minS = s; if (s > maxS) maxS = s;
    if (n < minN) minN = n; if (n > maxN) maxN = n;
  }
  const halfT = w.thickness * 0.5;
  const distFromFace = inwardDir
    ? Math.max(0, minN - halfT)
    : Math.max(0, minN > halfT ? minN - halfT : maxN < -halfT ? -halfT - maxN : 0);
  const coreOverlap = Math.min(maxS, door.s1) - Math.max(minS, door.s0);
  const padOverlap = Math.min(maxS, door.sPad1) - Math.max(minS, door.sPad0);
  return { minS, maxS, minN, maxN, distFromFace, coreOverlap, padOverlap };
}

function subtractIntervals(base: Array<[number, number]>, blocked: Array<[number, number]>): Array<[number, number]> {
  let spans = base.filter(([a, b]) => b > a);
  for (const [b0, b1] of blocked) {
    if (b1 <= b0) continue;
    const next: Array<[number, number]> = [];
    for (const [a, b] of spans) {
      if (b1 <= a || b0 >= b) next.push([a, b]);
      else {
        if (b0 > a) next.push([a, b0]);
        if (b1 < b) next.push([b1, b]);
      }
    }
    spans = next;
  }
  return spans.filter(([a, b]) => b - a > 1);
}

function mergeIntervals(raw: Array<[number, number]>): Array<[number, number]> {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i][0] <= last[1] + 5) last[1] = Math.max(last[1], sorted[i][1]);
    else merged.push([sorted[i][0], sorted[i][1]]);
  }
  return merged;
}

function buildRoomWallEdges(room: RoomSpec, walls: readonly WallInfo[], doors: readonly DoorZone[]): RoomWallEdge[] {
  const poly = room.polygon;
  const edges: RoomWallEdge[] = [];
  for (let i = 0; i < poly.length; i++) {
    const start = poly[i], end = poly[(i + 1) % poly.length];
    const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
    if (length < 240) continue;
    const tx = dx / length, ty = dy / length;
    const n1: Vec2Mm = [-ty, tx], n2: Vec2Mm = [ty, -tx];
    const midX = (start[0] + end[0]) * 0.5, midY = (start[1] + end[1]) * 0.5;
    const inN = pointInPoly(midX + n1[0] * 40, midY + n1[1] * 40, poly, 0) ? n1
      : pointInPoly(midX + n2[0] * 40, midY + n2[1] * 40, poly, 0) ? n2 : n1;
    const rotDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(inN[0], inN[1])));

    const backingSpans: RoomWallEdge['backingSpans'] = [];
    const doorsOnEdge: RoomWallEdge['doorsOnEdge'] = [];

    for (const wi of walls) {
      const dot = wi.tx * tx + wi.ty * ty;
      if (Math.abs(dot) < 0.98) continue;
      // Signed perpendicular offset of wall centerline relative to edge along inN (negative = behind edge, positive = intruding into room)
      const perp = (wi.wall.start[0] - start[0]) * inN[0] + (wi.wall.start[1] - start[1]) * inN[1];
      if (Math.abs(perp) > wi.thickness * 0.5 + 140) continue;
      const p0 = (wi.wall.start[0] - start[0]) * tx + (wi.wall.start[1] - start[1]) * ty;
      const p1 = (wi.wall.end[0] - start[0]) * tx + (wi.wall.end[1] - start[1]) * ty;
      const u0 = Math.max(0, Math.min(p0, p1)), u1 = Math.min(length, Math.max(p0, p1));
      if (u1 - u0 < 120) continue;
      // How far this wall's interior face protrudes inside the room polygon edge
      const innerShift = Math.max(0, perp + wi.thickness * 0.5);
      backingSpans.push({ u0, u1, innerShift, wallId: wi.wall.id });

      for (const dz of doors) {
        if (dz.wall.wall.id !== wi.wall.id) continue;
        const d0x = wi.wall.start[0] + wi.tx * dz.s0, d0y = wi.wall.start[1] + wi.ty * dz.s0;
        const d1x = wi.wall.start[0] + wi.tx * dz.s1, d1y = wi.wall.start[1] + wi.ty * dz.s1;
        const duA = (d0x - start[0]) * tx + (d0y - start[1]) * ty;
        const duB = (d1x - start[0]) * tx + (d1y - start[1]) * ty;
        const du0 = Math.min(duA, duB), du1 = Math.max(duA, duB);
        if (du1 > -DOOR_CASING_MARGIN_MM && du0 < length + DOOR_CASING_MARGIN_MM) {
          doorsOnEdge.push({
            door: dz,
            u0: du0,
            u1: du1,
            uPad0: du0 - DOOR_CASING_MARGIN_MM,
            uPad1: du1 + DOOR_CASING_MARGIN_MM,
          });
        }
      }
    }

    edges.push({ start, end, length, tx, ty, inN, rotDeg, backingSpans, doorsOnEdge });
  }
  return edges;
}

function getEffectiveBackOffset(edge: RoomWallEdge, u0: number, u1: number): number {
  let maxInnerShift = 0;
  for (const bs of edge.backingSpans) {
    if (Math.min(u1, bs.u1) > Math.max(u0, bs.u0) + 1) {
      if (bs.innerShift > maxInnerShift) maxInnerShift = bs.innerShift;
    }
  }
  return Math.max(ROOM_EDGE_PAD_MM, maxInnerShift + 10);
}

function updateResolvedPose(
  item: ResolvedItem, cx: number, cy: number, width: number, depth: number, rotRad: number, reason: string
): ResolvedItem {
  const finalSize: DimensionsMm = { width: Math.round(width), depth: Math.round(depth), height: item.size.height };
  const xMm = item.asset.pivotZ === 'back' ? cx - Math.sin(rotRad) * (finalSize.depth * 0.5) : cx;
  const yMm = item.asset.pivotZ === 'back' ? cy - Math.cos(rotRad) * (finalSize.depth * 0.5) : cy;
  const rotDeg = ((Math.round(THREE.MathUtils.radToDeg(rotRad)) % 360) + 360) % 360;
  return {
    ...item,
    xMm: Math.round(xMm),
    yMm: Math.round(yMm),
    rotationRad: rotRad,
    size: finalSize,
    footprintCornersMm: centeredObbCorners(cx, cy, finalSize.width, finalSize.depth, rotRad),
    worldCenterMm: { x: Math.round(cx), y: item.worldCenterMm.y, z: Math.round(cy) },
    placementSummary: `${item.placementSummary} · ${reason} (${finalSize.width}×${finalSize.depth}mm, ${rotDeg}°)`,
  };
}

/**
 * 门洞净空与入户动线自动避让求解器（独立于手绘示范户型，对 AI 识图 / 存量项目零积分生效）：
 * 1. 读取全部门洞（entry_door / interior_door / sliding_door / archway），构建沿墙套边余量 (>=120mm) 与门前开启净空区 (入户>=950mm / 房门>=750mm)。
 * 2. 同墙沿线侵占门洞的靠墙柜体沿该实墙无门段平移并按净宽安全缩宽，与门洞留足 >=120mm 净距；若本墙无足够实墙段则切换至同房最佳无门实墙。
 * 3. 落入门洞正面开启净空区的靠墙柜体自动探测同房无门侧实墙，旋转贴紧实墙并避开屏风与相邻障碍，彻底打通入户门 → 屏风 → 室内动线。
 * 4. 正确保留玄关端景隔断 screen_partition（距入户门 >=1100mm 且至少一侧留足通行口）。
 */
export function enforceDoorClearanceAndEntryFlow(
  plan: FloorPlanSpec, resolvedItems: ResolvedItem[], standards: ResidentialStandards
): ResolvedItem[] {
  if (HANDCRAFTED_DEMO_PLAN_IDS.has(plan.meta.id) || plan.rooms.length === 0 || plan.openings.length === 0 || resolvedItems.length === 0) {
    return resolvedItems;
  }

  const walls: WallInfo[] = [];
  const wallById = new Map<string, WallInfo>();
  for (const w of plan.walls) {
    const dx = w.end[0] - w.start[0], dy = w.end[1] - w.start[1], length = Math.hypot(dx, dy);
    if (length < 1) continue;
    const tx = dx / length, ty = dy / length;
    const info: WallInfo = { wall: w, length, tx, ty, normalRight: [-ty, tx], thickness: getWallThickness(w, standards) };
    walls.push(info);
    wallById.set(w.id, info);
  }

  const doors: DoorZone[] = [];
  for (const op of plan.openings) {
    if (!DOOR_OPENING_TYPES.has(op.type)) continue;
    const wi = wallById.get(op.wallId);
    if (!wi) continue;
    const width = getDoorWidth(op, standards);
    const s0 = op.offsetAlongWall - width * 0.5, s1 = op.offsetAlongWall + width * 0.5;
    const isEntry = op.type === 'entry_door';
    doors.push({
      opening: op,
      wall: wi,
      width,
      s0,
      s1,
      sPad0: s0 - DOOR_CASING_MARGIN_MM,
      sPad1: s1 + DOOR_CASING_MARGIN_MM,
      frontClearance: isEntry ? ENTRY_DOOR_FRONT_CLEARANCE_MM : ROOM_DOOR_FRONT_CLEARANCE_MM,
      isEntry,
    });
  }
  if (doors.length === 0) return resolvedItems;

  const roomMap = new Map(plan.rooms.map((r) => [r.id, r]));
  const roomEdgesMap = new Map<string, RoomWallEdge[]>();
  const getRoomEdges = (room: RoomSpec) => {
    let edges = roomEdgesMap.get(room.id);
    if (!edges) {
      edges = buildRoomWallEdges(room, walls, doors);
      roomEdgesMap.set(room.id, edges);
    }
    return edges;
  };

  const output = [...resolvedItems];

  const resolveItemRoom = (item: ResolvedItem): RoomSpec | undefined => {
    const explicit = item.spec.roomId ? roomMap.get(item.spec.roomId) : undefined;
    if (explicit) return explicit;
    return plan.rooms.find((r) => pointInPoly(item.worldCenterMm.x, item.worldCenterMm.z, r.polygon, 2));
  };

  // Pass 1: 保留玄关端景 screen_partition，确保距入户门 >=1100mm 且至少一侧留足通行口
  for (let idx = 0; idx < output.length; idx++) {
    const item = output[idx];
    if (item.asset.id !== 'screen_partition' || item.spec.placement.mode !== 'world') continue;
    const room = resolveItemRoom(item);
    if (!room || OUTDOOR_ROOM_TYPES.has(room.type)) continue;
    const edges = getRoomEdges(room);
    const entryDoorEdge = edges.find((e) => e.doorsOnEdge.some((d) => d.door.isEntry));
    if (!entryDoorEdge) continue;
    const entryDoor = entryDoorEdge.doorsOnEdge.find((d) => d.door.isEntry)!.door;
    const proj = projectCornersToDoor(item.footprintCornersMm, entryDoor, entryDoorEdge.inN);
    if (proj.coreOverlap <= 0) continue;

    let cx = item.worldCenterMm.x, cy = item.worldCenterMm.z, w = item.size.width;
    let changed = false;
    if (proj.distFromFace < SCREEN_ENTRY_MIN_DIST_MM) {
      const push = SCREEN_ENTRY_MIN_DIST_MM - proj.distFromFace;
      const nextCx = cx + entryDoorEdge.inN[0] * push, nextCy = cy + entryDoorEdge.inN[1] * push;
      if (isObbValidInRoom(nextCx, nextCy, w, item.size.depth, item.rotationRad, room.polygon, walls)) {
        cx = nextCx; cy = nextCy; changed = true;
      }
    }
    // Check if both left & right sides are blocked by solid walls (< SCREEN_PASSAGE_MIN_MM)
    const ep = projectCornersToEdge(centeredObbCorners(cx, cy, w, item.size.depth, item.rotationRad), entryDoorEdge);
    const hasLeftWall = edges.some((e) => e !== entryDoorEdge && e.backingSpans.length > 0 && Math.abs((e.start[0] - entryDoorEdge.start[0]) * entryDoorEdge.tx + (e.start[1] - entryDoorEdge.start[1]) * entryDoorEdge.ty) < 120);
    const hasRightWall = edges.some((e) => e !== entryDoorEdge && e.backingSpans.length > 0 && Math.abs((e.start[0] - entryDoorEdge.end[0]) * entryDoorEdge.tx + (e.start[1] - entryDoorEdge.end[1]) * entryDoorEdge.ty) < 120);
    const leftGap = hasLeftWall ? ep.minU : Infinity;
    const rightGap = hasRightWall ? entryDoorEdge.length - ep.maxU : Infinity;
    if (Math.max(leftGap, rightGap) < SCREEN_PASSAGE_MIN_MM && entryDoorEdge.length > SCREEN_PASSAGE_MIN_MM + 600) {
      const targetW = Math.min(w, Math.floor((entryDoorEdge.length - SCREEN_PASSAGE_MIN_MM - ROOM_EDGE_PAD_MM) / 10) * 10);
      if (targetW >= 600) {
        const shiftToRight = leftGap >= rightGap;
        const targetU = shiftToRight ? entryDoorEdge.length - ROOM_EDGE_PAD_MM - targetW * 0.5 : ROOM_EDGE_PAD_MM + targetW * 0.5;
        const curU = (ep.minU + ep.maxU) * 0.5;
        const nextCx = cx + entryDoorEdge.tx * (targetU - curU), nextCy = cy + entryDoorEdge.ty * (targetU - curU);
        if (isObbValidInRoom(nextCx, nextCy, targetW, item.size.depth, item.rotationRad, room.polygon, walls)) {
          cx = nextCx; cy = nextCy; w = targetW; changed = true;
        }
      }
    }
    if (changed) {
      output[idx] = updateResolvedPose(item, cx, cy, w, item.size.depth, item.rotationRad, '玄关屏风净空校正');
    }
  }

  // Pass 2: 靠墙柜体的同墙避门 + 门前净空重排
  for (let idx = 0; idx < output.length; idx++) {
    const item = output[idx];
    if (item.asset.category === 'mep' || item.spec.placement.mode !== 'world' || !WALL_BACKED_CABINET_IDS.has(item.asset.id)) continue;
    const room = resolveItemRoom(item);
    if (!room || room.polygon.length < 3 || OUTDOOR_ROOM_TYPES.has(room.type)) continue;

    const edges = getRoomEdges(room);
    const roomDoors: Array<{ edge: RoomWallEdge; door: DoorZone; u0: number; u1: number; uPad0: number; uPad1: number }> = [];
    for (const edge of edges) {
      for (const de of edge.doorsOnEdge) roomDoors.push({ edge, ...de });
    }
    if (roomDoors.length === 0) continue;

    // Collect floor-level sibling obstacles in the same room (excluding self, mep, rugs, and high wall/ceiling-mounted fixtures like mirror cabinets)
    const siblings = output.filter((other, oIdx) =>
      oIdx !== idx &&
      other.asset.category !== 'mep' &&
      other.asset.id !== 'rug_rect' &&
      other.asset.id !== 'rug_round' &&
      other.asset.mountType !== 'wall' &&
      other.asset.mountType !== 'ceiling' &&
      other.elevationMm < 900 &&
      resolveItemRoom(other)?.id === room.id
    );
    const siblingAabbs = siblings.map((s) => ({ item: s, aabb: cornersAabb(s.footprintCornersMm) }));

    // Determine item's current facing vector and host edge (if backed on a real wall of this room)
    const facingX = Math.sin(item.rotationRad), facingY = Math.cos(item.rotationRad);
    let hostEdge: RoomWallEdge | null = null;
    let bestHostDist = WALL_FLUSH_MAX_DIST_MM;
    for (const edge of edges) {
      if (edge.backingSpans.length === 0) continue;
      if (facingX * edge.inN[0] + facingY * edge.inN[1] < 0.92) continue;
      const proj = projectCornersToEdge(item.footprintCornersMm, edge);
      if (proj.minD <= bestHostDist && proj.minD >= -40 && proj.maxU > 0 && proj.minU < edge.length) {
        bestHostDist = proj.minD;
        hostEdge = edge;
      }
    }

    // Trigger 1: Same-wall door encroachment (overlapping [u0 - 120, u1 + 120] on hostEdge)
    let sameWallEncroach = false;
    if (hostEdge && hostEdge.doorsOnEdge.length > 0) {
      const proj = projectCornersToEdge(item.footprintCornersMm, hostEdge);
      sameWallEncroach = hostEdge.doorsOnEdge.some((de) => Math.min(proj.maxU, de.uPad1) - Math.max(proj.minU, de.uPad0) > 1);
    }

    // Trigger 2: Frontal door clearance intrusion
    let frontalEntryBlock = false;
    let frontalRoomDoorBlock = false;
    for (const rd of roomDoors) {
      if (rd.edge === hostEdge) continue;
      const proj = projectCornersToDoor(item.footprintCornersMm, rd.door, rd.edge.inN);
      if (proj.distFromFace >= rd.door.frontClearance) continue;
      if (rd.door.isEntry) {
        if (proj.coreOverlap >= Math.min(220, rd.door.width * 0.25)) frontalEntryBlock = true;
      } else {
        // Avoid false triggers on cabinets flush against the far opposite wall of a narrow corridor/closet
        const isOppositeWallFlush = Boolean(hostEdge && hostEdge.inN[0] * rd.edge.inN[0] + hostEdge.inN[1] * rd.edge.inN[1] < -0.92);
        const minOv = Math.min(280, rd.door.width * 0.35);
        if (!isOppositeWallFlush && proj.coreOverlap >= minOv) frontalRoomDoorBlock = true;
      }
    }

    if (!sameWallEncroach && !frontalEntryBlock && !frontalRoomDoorBlock) continue;

    const minAcceptW = Math.min(item.size.width, Math.max(item.asset.minSize?.width ?? 450, Math.min(600, Math.round(item.size.width * 0.5))));
    const origCx = item.worldCenterMm.x, origCy = item.worldCenterMm.z;

    interface CandidatePose {
      cx: number; cy: number; width: number; depth: number; rotRad: number;
      edge: RoomWallEdge; score: number; reason: string;
    }

    const getCornerPad = (edge: RoomWallEdge, atEnd: boolean): number => {
      const pt = atEnd ? edge.end : edge.start;
      let pad = ROOM_EDGE_PAD_MM;
      for (const other of edges) {
        if (other === edge) continue;
        const dStart = Math.hypot(other.start[0] - pt[0], other.start[1] - pt[1]);
        const dEnd = Math.hypot(other.end[0] - pt[0], other.end[1] - pt[1]);
        if (dStart > 5 && dEnd > 5) continue;
        const uPt = dStart <= dEnd ? 0 : other.length;
        for (const bs of other.backingSpans) {
          if (uPt >= bs.u0 - 20 && uPt <= bs.u1 + 20) pad = Math.max(pad, bs.innerShift + 10);
        }
      }
      return pad;
    };

    const evaluateEdgeCandidates = (edge: RoomWallEdge, allowShrink: boolean, reason: string): CandidatePose[] => {
      if (edge.backingSpans.length === 0) return [];
      const startPad = getCornerPad(edge, false);
      const endPad = getCornerPad(edge, true);
      const baseSpans = mergeIntervals(edge.backingSpans.map((b): [number, number] => [b.u0, b.u1]))
        .map(([a, b]): [number, number] => [Math.max(startPad, a), Math.min(edge.length - endPad, b)])
        .filter(([a, b]) => b - a >= minAcceptW);
      if (baseSpans.length === 0) return [];

      // Subtract all doors on this edge (with >= 120mm casing margin)
      const doorBlocked: Array<[number, number]> = edge.doorsOnEdge.map((d) => [d.uPad0, d.uPad1]);
      // Also subtract sibling footprints (e.g. screen_partition) within the cabinet's depth band from this edge
      const depthBand = item.size.depth + SIBLING_GAP_MM + 60;
      const sibBlocked: Array<[number, number]> = [];
      for (const s of siblings) {
        const sp = projectCornersToEdge(s.footprintCornersMm, edge);
        if (sp.minD < depthBand) sibBlocked.push([sp.minU - SIBLING_GAP_MM, sp.maxU + SIBLING_GAP_MM]);
      }

      // Also subtract perpendicular entry-door front clearance zones if they reach this edge's depth band
      const perpDoorBlocked: Array<[number, number]> = [];
      for (const rd of roomDoors) {
        if (rd.edge === edge) continue;
        // Project the door's front clearance box onto `edge`
        const dCorners: Vec2Mm[] = [
          [rd.edge.start[0] + rd.edge.tx * rd.u0, rd.edge.start[1] + rd.edge.ty * rd.u0],
          [rd.edge.start[0] + rd.edge.tx * rd.u1, rd.edge.start[1] + rd.edge.ty * rd.u1],
          [rd.edge.start[0] + rd.edge.tx * rd.u1 + rd.edge.inN[0] * rd.door.frontClearance, rd.edge.start[1] + rd.edge.ty * rd.u1 + rd.edge.inN[1] * rd.door.frontClearance],
          [rd.edge.start[0] + rd.edge.tx * rd.u0 + rd.edge.inN[0] * rd.door.frontClearance, rd.edge.start[1] + rd.edge.ty * rd.u0 + rd.edge.inN[1] * rd.door.frontClearance],
        ];
        const dp = projectCornersToEdge(dCorners, edge);
        // Only subtract if the door front zone actually overlaps our depth band (e.g. cabinet sticks into entry door core width)
        if (rd.door.isEntry && dp.minD < item.size.depth + 20) {
          perpDoorBlocked.push([dp.minU, dp.maxU]);
        }
      }

      // Try strict (avoiding doors + siblings + entry door front) first, then relaxed without perpDoorBlocked
      const spanSets: Array<[number, number][]> = [
        subtractIntervals(baseSpans, [...doorBlocked, ...sibBlocked, ...perpDoorBlocked]),
        subtractIntervals(baseSpans, [...doorBlocked, ...sibBlocked]),
      ];

      const origU = (origCx - edge.start[0]) * edge.tx + (origCy - edge.start[1]) * edge.ty;
      const rotRad = Math.atan2(edge.inN[0], edge.inN[1]);
      const depth = item.size.depth;
      const out: CandidatePose[] = [];

      for (const freeSpans of spanSets) {
        for (const [u0, u1] of freeSpans) {
          const spanLen = u1 - u0;
          if (spanLen < minAcceptW) continue;
          const useW = spanLen >= item.size.width
            ? item.size.width
            : allowShrink
              ? Math.floor(spanLen / 10) * 10
              : 0;
          if (useW < minAcceptW) continue;

          const uCenter = Math.max(u0 + useW * 0.5, Math.min(u1 - useW * 0.5, origU));
          const backOff = getEffectiveBackOffset(edge, uCenter - useW * 0.5, uCenter + useW * 0.5);
          const cx = edge.start[0] + edge.tx * uCenter + edge.inN[0] * (backOff + depth * 0.5);
          const cy = edge.start[1] + edge.ty * uCenter + edge.inN[1] * (backOff + depth * 0.5);
          if (!isObbValidInRoom(cx, cy, useW, depth, rotRad, room.polygon, walls)) continue;

          const candCorners = centeredObbCorners(cx, cy, useW, depth, rotRad);
          const candAabb = cornersAabb(candCorners);
          let sibOverlap = 0;
          for (const sib of siblingAabbs) sibOverlap += aabbOverlapArea(candAabb, sib.aabb, 0);
          if (sibOverlap > 2000) continue;

          // Score door clearance across all doors in this room
          let doorPenalty = 0;
          let entryClear = true;
          let sameWallClear = true;
          for (const rd of roomDoors) {
            const p = projectCornersToDoor(candCorners, rd.door, rd.edge.inN);
            if (rd.edge === edge) {
              if (p.padOverlap > 1) { sameWallClear = false; doorPenalty += 10_000; }
            } else if (p.distFromFace < rd.door.frontClearance && p.coreOverlap > 1) {
              if (rd.door.isEntry) {
                entryClear = false;
                doorPenalty += 6000 + p.coreOverlap * 5;
              } else if (p.coreOverlap >= Math.min(240, rd.door.width * 0.3)) {
                doorPenalty += 2500 + p.coreOverlap * 3;
              } else {
                doorPenalty += p.coreOverlap * 0.5;
              }
            }
          }
          if (!sameWallClear) continue;
          if (frontalEntryBlock && !entryClear) continue;

          const shrinkRatio = (item.size.width - useW) / Math.max(1, item.size.width);
          const moveDist = Math.hypot(cx - origCx, cy - origCy);
          const score = 10_000
            - doorPenalty
            - shrinkRatio * 1400
            - moveDist * 0.25
            + Math.min(spanLen, 2400) * 0.2
            + (edge === hostEdge ? 350 : 0);
          out.push({ cx, cy, width: useW, depth, rotRad, edge, score, reason });
        }
        if (out.length > 0) break;
      }
      return out;
    };

    let chosen: CandidatePose | null = null;

    // 优先 1：若是同墙侵占门洞（且非入户门正面堵门），先在本墙无门实墙段内平移/安全缩宽
    if (sameWallEncroach && hostEdge && !frontalEntryBlock) {
      const sameWallCands = evaluateEdgeCandidates(hostEdge, true, '门洞净空沿墙避让');
      sameWallCands.sort((a, b) => b.score - a.score);
      if (sameWallCands[0]) chosen = sameWallCands[0];
    }

    // 优先 2：若落入门前净空区，或本墙无足够无门实墙段，探测同房全部无门实墙（含 90° 侧墙旋转贴墙）
    if (!chosen) {
      const allCands: CandidatePose[] = [];
      for (const edge of edges) {
        const label = frontalEntryBlock ? '玄关防堵门自动转墙' : '门洞净空重排贴墙';
        allCands.push(...evaluateEdgeCandidates(edge, true, label));
      }
      allCands.sort((a, b) => b.score - a.score);
      if (allCands[0]) chosen = allCands[0];
    }

    if (chosen) {
      output[idx] = updateResolvedPose(item, chosen.cx, chosen.cy, chosen.width, chosen.depth, chosen.rotRad, chosen.reason);
    }
  }

  return output;
}
