import { facingToRotationY, getPolygonCentroid, getWallGeometry, type WallGeometryInfo } from '../core/placementSolver';
import type { ResidentialStandards, RoomSpec, Vec2Mm, WallSpec } from '../core/types';

export interface PolygonBounds2D { minX: number; maxX: number; minY: number; maxY: number; }
export interface RoomPolygonIndex { room: RoomSpec; bounds: PolygonBounds2D; }
export interface BlockingWallSegment { wallId: string; ax: number; ay: number; bx: number; by: number; halfThicknessMm: number; isExterior: boolean; }
export interface WallSpanClipOptions {
  endClearanceMm: number; minLengthMm: number; deepProbeExtraMm?: number;
  blockingWalls?: readonly BlockingWallSegment[]; excludeWallId?: string; wallCrossingPadMm?: number;
}
export interface ClampedLinearFixtureResult { inside: boolean; cxMm: number; cyMm: number; lengthMm: number; wasClamped: boolean; }
export interface WallSideRoomClip { room: RoomSpec; normal: Vec2Mm; side: 'right' | 'left'; spans: Array<[number, number]>; }
export interface NearestWallMountPose {
  wallId: string; projPoint: Vec2Mm; normal: Vec2Mm; halfThicknessMm: number;
  distMm: number; surfacePoint: Vec2Mm; rotationRad: number;
}

const EPS = 1e-6;

export function isPointInPolygon2D(x: number, y: number, polygon: readonly Vec2Mm[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

export function computePolygonBounds2D(polygon: readonly Vec2Mm[]): PolygonBounds2D {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [px, py] of polygon) {
    if (px < minX) minX = px; if (px > maxX) maxX = px;
    if (py < minY) minY = py; if (py > maxY) maxY = py;
  }
  return { minX, maxX, minY, maxY };
}

export function buildRoomPolygonIndex(rooms: readonly RoomSpec[]): RoomPolygonIndex[] {
  return rooms.filter((r) => r.polygon.length >= 3).map((room) => ({ room, bounds: computePolygonBounds2D(room.polygon) }));
}

export function buildBlockingWallSegments(wallGeos: Iterable<WallGeometryInfo>): BlockingWallSegment[] {
  const out: BlockingWallSegment[] = [];
  for (const g of wallGeos) {
    if (g.length < 1) continue;
    out.push({
      wallId: g.wall.id, ax: g.wall.start[0], ay: g.wall.start[1], bx: g.wall.end[0], by: g.wall.end[1],
      halfThicknessMm: Math.max(20, g.thickness * 0.5), isExterior: g.wall.type === 'exterior',
    });
  }
  return out;
}

export function distancePointToPolygonBoundaryMm(x: number, y: number, polygon: readonly Vec2Mm[]): number {
  if (polygon.length < 3) return 0;
  let minDist = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i], [bx, by] = polygon[(i + 1) % polygon.length];
    const abx = bx - ax, aby = by - ay, abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / abLenSq)) : 0;
    const d = Math.hypot(x - (ax + abx * t), y - (ay + aby * t));
    if (d < minDist) minDist = d;
  }
  return Number.isFinite(minDist) ? minDist : 0;
}

export function clipSegmentToPolygon2D(ax: number, ay: number, bx: number, by: number, polygon: readonly Vec2Mm[]): Array<[number, number]> {
  if (polygon.length < 3) return [];
  const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return isPointInPolygon2D(ax, ay, polygon) ? [[0, 1]] : [];
  const len = Math.sqrt(lenSq);
  const splits: number[] = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const [px, py] = polygon[i], [qx, qy] = polygon[(i + 1) % polygon.length];
    const sx = qx - px, sy = qy - py, denom = dx * sy - dy * sx;
    if (Math.abs(denom) > 1e-7) {
      const rx = px - ax, ry = py - ay;
      const t = (rx * sy - ry * sx) / denom, u = (rx * dy - ry * dx) / denom;
      if (t >= -1e-5 && t <= 1 + 1e-5 && u >= -1e-5 && u <= 1 + 1e-5) splits.push(Math.max(0, Math.min(1, t)));
    } else if (Math.abs((px - ax) * dy - (py - ay) * dx) / len <= 1.0) {
      const tp = ((px - ax) * dx + (py - ay) * dy) / lenSq, tq = ((qx - ax) * dx + (qy - ay) * dy) / lenSq;
      if (tp > 0 && tp < 1) splits.push(tp);
      if (tq > 0 && tq < 1) splits.push(tq);
    }
  }
  splits.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const s of splits) if (unique.length === 0 || s - unique[unique.length - 1] > EPS) unique.push(s);

  const inside: Array<[number, number]> = [];
  for (let i = 0; i < unique.length - 1; i++) {
    const t0 = unique[i], t1 = unique[i + 1];
    if (t1 - t0 <= EPS) continue;
    const tm = (t0 + t1) * 0.5;
    if (isPointInPolygon2D(ax + dx * tm, ay + dy * tm, polygon)) {
      const prev = inside[inside.length - 1];
      if (prev && t0 - prev[1] <= 1e-4) prev[1] = t1;
      else inside.push([t0, t1]);
    }
  }
  return inside;
}

function intersect1DIntervals(a: ReadonlyArray<[number, number]>, b: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const lo = Math.max(a[i][0], b[j][0]), hi = Math.min(a[i][1], b[j][1]);
    if (hi - lo > EPS) out.push([lo, hi]);
    if (a[i][1] < b[j][1]) i++; else j++;
  }
  return out;
}

function subtract1DCut(intervals: ReadonlyArray<[number, number]>, cutLo: number, cutHi: number): Array<[number, number]> {
  if (cutHi <= cutLo) return [...intervals];
  const out: Array<[number, number]> = [];
  for (const [lo, hi] of intervals) {
    if (cutHi <= lo || cutLo >= hi) out.push([lo, hi]);
    else {
      if (cutLo > lo + EPS) out.push([lo, cutLo]);
      if (cutHi < hi - EPS) out.push([cutHi, hi]);
    }
  }
  return out;
}

function clipOffsetLineToPolygon(
  wallStart: Vec2Mm, tangent: Vec2Mm, normal: Vec2Mm, insetOutMm: number,
  extS0: number, extS1: number, polygon: readonly Vec2Mm[],
): Array<[number, number]> {
  const span = extS1 - extS0;
  if (span <= EPS) return [];
  const ox = wallStart[0] + normal[0] * insetOutMm, oy = wallStart[1] + normal[1] * insetOutMm;
  return clipSegmentToPolygon2D(
    ox + tangent[0] * extS0, oy + tangent[1] * extS0, ox + tangent[0] * extS1, oy + tangent[1] * extS1, polygon,
  ).map(([t0, t1]) => [extS0 + t0 * span, extS0 + t1 * span]);
}

export function clipWallSpanToRoomContour(
  wallStart: Vec2Mm, tangent: Vec2Mm, normal: Vec2Mm, s0: number, s1: number,
  insetOutMm: number, roomPolygon: readonly Vec2Mm[], options: WallSpanClipOptions,
): Array<[number, number]> {
  if (roomPolygon.length < 3 || s1 - s0 < options.minLengthMm) return [];
  const pad = Math.max(0, options.endClearanceMm), extS0 = s0 - pad, extS1 = s1 + pad;
  let inside = clipOffsetLineToPolygon(wallStart, tangent, normal, insetOutMm, extS0, extS1, roomPolygon);
  if (inside.length === 0) return [];
  const deepExtra = options.deepProbeExtraMm ?? 0;
  if (deepExtra > 0) {
    inside = intersect1DIntervals(inside, clipOffsetLineToPolygon(wallStart, tangent, normal, insetOutMm + deepExtra, extS0, extS1, roomPolygon));
    if (inside.length === 0) return [];
  }
  let trimmed: Array<[number, number]> = [];
  for (const [r0, r1] of inside) {
    const lo = Math.max(s0, r0 + pad), hi = Math.min(s1, r1 - pad);
    if (hi - lo >= options.minLengthMm) trimmed.push([lo, hi]);
  }
  if (trimmed.length === 0) return [];

  if (options.blockingWalls && options.blockingWalls.length > 0) {
    const ox = wallStart[0] + normal[0] * insetOutMm, oy = wallStart[1] + normal[1] * insetOutMm;
    const crossingPad = options.wallCrossingPadMm ?? 28;
    for (const bw of options.blockingWalls) {
      if (bw.wallId === options.excludeWallId) continue;
      const sx = bw.bx - bw.ax, sy = bw.by - bw.ay, denom = tangent[0] * sy - tangent[1] * sx;
      if (Math.abs(denom) < 1e-4) continue;
      const rx = bw.ax - ox, ry = bw.ay - oy, sCross = (rx * sy - ry * sx) / denom;
      if (sCross < s0 - bw.halfThicknessMm - crossingPad || sCross > s1 + bw.halfThicknessMm + crossingPad) continue;
      const u = (rx * tangent[1] - ry * tangent[0]) / denom, wallLen = Math.hypot(sx, sy);
      const endMarginU = wallLen > 1 ? (bw.halfThicknessMm + 20) / wallLen : 0.05;
      if (u < -endMarginU || u > 1 + endMarginU) continue;
      const cutHalf = bw.halfThicknessMm / Math.max(0.25, Math.abs(denom) / Math.max(1, wallLen)) + crossingPad;
      trimmed = subtract1DCut(trimmed, sCross - cutHalf, sCross + cutHalf);
      if (trimmed.length === 0) return [];
    }
  }
  return trimmed.filter(([lo, hi]) =>
    hi - lo >= options.minLengthMm &&
    [lo, (lo + hi) * 0.5, hi].every((s) => isPointInPolygon2D(wallStart[0] + tangent[0] * s + normal[0] * insetOutMm, wallStart[1] + tangent[1] * s + normal[1] * insetOutMm, roomPolygon)));
}

export function fitCoveInset(
  geo: WallGeometryInfo, clip: WallSideRoomClip, preferred: number, fallback: number, blockingWalls: BlockingWallSegment[],
): number {
  if (preferred <= 0 || preferred >= fallback) return fallback;
  for (const [start, end] of clip.spans) {
    const spans = clipWallSpanToRoomContour(
      geo.wall.start, [geo.tx, geo.ty], clip.normal, start, end, preferred, clip.room.polygon,
      { endClearanceMm: 140, minLengthMm: 480, deepProbeExtraMm: 85, blockingWalls, excludeWallId: geo.wall.id },
    );
    if (!spans.some(([low, high]) => low <= start && high >= end)) return fallback;
  }
  return preferred;
}

export function resolveWallSideRoomClips(
  wallGeo: WallGeometryInfo, s0: number, s1: number, insetOutMm: number,
  roomIndex: readonly RoomPolygonIndex[], boundsCenter: Vec2Mm,
  roomPredicate: (room: RoomSpec) => boolean, options: WallSpanClipOptions,
): WallSideRoomClip[] {
  const ax = wallGeo.wall.start[0] + wallGeo.tx * s0, ay = wallGeo.wall.start[1] + wallGeo.ty * s0;
  const bx = wallGeo.wall.start[0] + wallGeo.tx * s1, by = wallGeo.wall.start[1] + wallGeo.ty * s1;
  const pad = insetOutMm + (options.deepProbeExtraMm ?? 0) + options.endClearanceMm + 60;
  const minX = Math.min(ax, bx) - pad, maxX = Math.max(ax, bx) + pad, minY = Math.min(ay, by) - pad, maxY = Math.max(ay, by) + pad;
  const rightClips: WallSideRoomClip[] = [], leftClips: WallSideRoomClip[] = [];
  const optsWithWall: WallSpanClipOptions = { ...options, excludeWallId: options.excludeWallId ?? wallGeo.wall.id };
  const tangent: Vec2Mm = [wallGeo.tx, wallGeo.ty];

  for (const { room, bounds } of roomIndex) {
    if (!roomPredicate(room) || bounds.maxX < minX || bounds.minX > maxX || bounds.maxY < minY || bounds.minY > maxY) continue;
    const rSpans = clipWallSpanToRoomContour(wallGeo.wall.start, tangent, wallGeo.normalRight, s0, s1, insetOutMm, room.polygon, optsWithWall);
    if (rSpans.length > 0) rightClips.push({ room, normal: wallGeo.normalRight, side: 'right', spans: rSpans });
    const lSpans = clipWallSpanToRoomContour(wallGeo.wall.start, tangent, wallGeo.normalLeft, s0, s1, insetOutMm, room.polygon, optsWithWall);
    if (lSpans.length > 0) leftClips.push({ room, normal: wallGeo.normalLeft, side: 'left', spans: lSpans });
  }

  if (wallGeo.wall.type === 'exterior' && rightClips.length > 0 && leftClips.length > 0) {
    const sumLen = (list: WallSideRoomClip[]) => list.reduce((acc, it) => acc + it.spans.reduce((s, [a, b]) => s + (b - a), 0), 0);
    const rLen = sumLen(rightClips), lLen = sumLen(leftClips);
    if (Math.abs(rLen - lLen) > 10) return rLen >= lLen ? rightClips : leftClips;
    const dotR = (boundsCenter[0] - (ax + bx) * 0.5) * wallGeo.normalRight[0] + (boundsCenter[1] - (ay + by) * 0.5) * wallGeo.normalRight[1];
    return dotR >= 0 ? rightClips : leftClips;
  }
  return [...rightClips, ...leftClips];
}

export function clampLinearFixtureToRoomContour(
  cxMm: number, cyMm: number, lengthMm: number, rotationRad: number,
  roomPolygon: readonly Vec2Mm[], options: { endClearanceMm: number; minLengthMm: number },
): ClampedLinearFixtureResult {
  if (roomPolygon.length < 3 || lengthMm < options.minLengthMm) return { inside: true, cxMm, cyMm, lengthMm, wasClamped: false };
  const ux = Math.cos(rotationRad), uy = -Math.sin(rotationRad);
  const halfLen = lengthMm * 0.5, pad = Math.max(0, options.endClearanceMm), extHalf = halfLen + pad, extSpan = extHalf * 2;
  const raw = clipSegmentToPolygon2D(cxMm - ux * extHalf, cyMm - uy * extHalf, cxMm + ux * extHalf, cyMm + uy * extHalf, roomPolygon);
  let best: [number, number] | null = null, bestScore = -Infinity;
  for (const [t0, t1] of raw) {
    const lo = Math.max(-halfLen, -extHalf + t0 * extSpan + pad);
    const hi = Math.min(halfLen, -extHalf + t1 * extSpan - pad);
    const len = hi - lo;
    if (len < options.minLengthMm) continue;
    const score = (lo <= 0 && hi >= 0 ? 10_000 : 0) + len;
    if (score > bestScore) { bestScore = score; best = [lo, hi]; }
  }
  if (!best) return { inside: false, cxMm, cyMm, lengthMm: 0, wasClamped: true };
  const nextLen = best[1] - best[0], shift = (best[0] + best[1]) * 0.5;
  return { inside: true, cxMm: cxMm + ux * shift, cyMm: cyMm + uy * shift, lengthMm: nextLen, wasClamped: Math.abs(nextLen - lengthMm) > 1 || Math.abs(shift) > 1 };
}

function probeSideInRoom(projX: number, projY: number, normal: Vec2Mm, halfThick: number, room: RoomSpec | undefined): boolean {
  if (!room || room.polygon.length < 3) return false;
  return [120, 260, 420].some((extra) => isPointInPolygon2D(projX + normal[0] * (halfThick + extra), projY + normal[1] * (halfThick + extra), room.polygon));
}

function resolveInwardNormalForWall(
  geo: WallGeometryInfo, projX: number, projY: number, deviceX: number, deviceY: number,
  room: RoomSpec | undefined, roomCentroid: Vec2Mm | undefined, boundsCenter?: Vec2Mm, fallbackNormal?: Vec2Mm,
): Vec2Mm {
  const rIn = probeSideInRoom(projX, projY, geo.normalRight, geo.thickness * 0.5, room);
  const lIn = probeSideInRoom(projX, projY, geo.normalLeft, geo.thickness * 0.5, room);
  if (rIn !== lIn) return rIn ? geo.normalRight : geo.normalLeft;
  const pickByDot = (vx: number, vy: number, minAbs: number): Vec2Mm | null => {
    const d = vx * geo.normalRight[0] + vy * geo.normalRight[1];
    return Math.abs(d) > minAbs ? (d >= 0 ? geo.normalRight : geo.normalLeft) : null;
  };
  return (roomCentroid && pickByDot(roomCentroid[0] - projX, roomCentroid[1] - projY, 10))
    ?? pickByDot(deviceX - projX, deviceY - projY, 12)
    ?? (boundsCenter && pickByDot(boundsCenter[0] - projX, boundsCenter[1] - projY, 10))
    ?? (fallbackNormal ? pickByDot(fallbackNormal[0], fallbackNormal[1], -1) : null)
    ?? geo.normalRight;
}

export function findNearestWallMountPose(params: {
  xMm: number; yMm: number; room?: RoomSpec; walls: readonly WallSpec[]; standards: ResidentialStandards;
  preferredWallId?: string; boundsCenter?: Vec2Mm; fallbackNormal?: Vec2Mm; maxDistMm?: number;
}): NearestWallMountPose | null {
  const { xMm, yMm, room, walls, standards, preferredWallId, boundsCenter, fallbackNormal, maxDistMm = 680 } = params;
  const roomCentroid = room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;

  const evaluateWall = (wall: WallSpec): (NearestWallMountPose & { score: number }) | null => {
    const geo = getWallGeometry(wall, standards);
    if (geo.length < 100) return null;
    const rawS = (xMm - wall.start[0]) * geo.tx + (yMm - wall.start[1]) * geo.ty;
    const clampedS = Math.max(0, Math.min(geo.length, rawS));
    const projX = wall.start[0] + geo.tx * clampedS, projY = wall.start[1] + geo.ty * clampedS;
    const distMm = Math.hypot(xMm - projX, yMm - projY);
    if (wall.id !== preferredWallId && distMm > maxDistMm) return null;
    const halfT = geo.thickness * 0.5;
    const normal = resolveInwardNormalForWall(geo, projX, projY, xMm, yMm, room, roomCentroid, boundsCenter, fallbackNormal);
    const roomPenalty = room && !probeSideInRoom(projX, projY, normal, halfT, room) ? 260 : 0;
    const endOverhang = rawS < 0 ? -rawS : rawS > geo.length ? rawS - geo.length : 0;
    return {
      wallId: wall.id, projPoint: [projX, projY], normal, halfThicknessMm: halfT, distMm,
      surfacePoint: [projX + normal[0] * (halfT + 2), projY + normal[1] * (halfT + 2)],
      rotationRad: facingToRotationY(normal[0], normal[1]), score: distMm + roomPenalty + endOverhang * 1.5,
    };
  };

  if (preferredWallId) {
    const pref = walls.find((w) => w.id === preferredWallId);
    const ev = pref ? evaluateWall(pref) : null;
    if (ev) { const { score: _s, ...res } = ev; void _s; return res; }
  }
  let best: (NearestWallMountPose & { score: number }) | null = null;
  for (const wall of walls) {
    const cand = evaluateWall(wall);
    if (cand && (!best || cand.score < best.score)) best = cand;
  }
  if (!best) return null;
  const { score: _s, ...res } = best; void _s;
  return res;
}
