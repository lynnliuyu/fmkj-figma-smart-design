import {
  facingToRotationY,
  getPolygonCentroid,
  getWallGeometry,
  type WallGeometryInfo,
} from '../core/placementSolver';
import type { ResidentialStandards, RoomSpec, Vec2Mm, WallSpec } from '../core/types';

export interface PolygonBounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RoomPolygonIndex {
  room: RoomSpec;
  bounds: PolygonBounds2D;
}

export interface BlockingWallSegment {
  wallId: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  halfThicknessMm: number;
  isExterior: boolean;
}

export interface WallSpanClipOptions {
  /** 从房间轮廓交界处向内回缩的安全余量 (mm)，防止灯槽铝槽、漫射光晕或洗墙光幕越界外溢 */
  endClearanceMm: number;
  /** 裁剪后允许保留的最短灯带段长 (mm) */
  minLengthMm: number;
  /** 沿法线向房间更深处额外探针偏移 (mm)，过滤极窄缝隙与外墙误命中 */
  deepProbeExtraMm?: number;
  /** 可选实墙阻塞列表：灯带不得穿越非宿主实墙（尤其是外墙或垂直隔墙） */
  blockingWalls?: readonly BlockingWallSegment[];
  excludeWallId?: string;
  /** 垂直穿越实墙表面时的额外收口余量 (mm) */
  wallCrossingPadMm?: number;
}

export interface ClampedLinearFixtureResult {
  inside: boolean;
  cxMm: number;
  cyMm: number;
  lengthMm: number;
  wasClamped: boolean;
}

const EPS = 1e-6;

export function isPointInPolygon2D(
  x: number,
  y: number,
  polygon: readonly Vec2Mm[]
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computePolygonBounds2D(polygon: readonly Vec2Mm[]): PolygonBounds2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, py] of polygon) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return { minX, maxX, minY, maxY };
}

export function buildRoomPolygonIndex(rooms: readonly RoomSpec[]): RoomPolygonIndex[] {
  const out: RoomPolygonIndex[] = [];
  for (const room of rooms) {
    if (room.polygon.length < 3) continue;
    out.push({ room, bounds: computePolygonBounds2D(room.polygon) });
  }
  return out;
}

export function buildBlockingWallSegments(
  wallGeos: Iterable<WallGeometryInfo>
): BlockingWallSegment[] {
  const out: BlockingWallSegment[] = [];
  for (const geo of wallGeos) {
    if (geo.length < 1) continue;
    out.push({
      wallId: geo.wall.id,
      ax: geo.wall.start[0],
      ay: geo.wall.start[1],
      bx: geo.wall.end[0],
      by: geo.wall.end[1],
      halfThicknessMm: Math.max(20, geo.thickness * 0.5),
      isExterior: geo.wall.type === 'exterior',
    });
  }
  return out;
}

export function distancePointToPolygonBoundaryMm(
  x: number,
  y: number,
  polygon: readonly Vec2Mm[]
): number {
  if (polygon.length < 3) return 0;
  let minDist = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t =
      abLenSq > 1e-6
        ? Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / abLenSq))
        : 0;
    const d = Math.hypot(x - (ax + abx * t), y - (ay + aby * t));
    if (d < minDist) minDist = d;
  }
  return Number.isFinite(minDist) ? minDist : 0;
}

/**
 * 将 2D 线段 A -> B 精确裁剪到任意简单多边形（支持凹多边形、L 形与管井退界）内部，
 * 返回位于多边形内部的参数子区间列表 `[t0, t1] ⊆ [0, 1]`。
 */
export function clipSegmentToPolygon2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  polygon: readonly Vec2Mm[]
): Array<[number, number]> {
  if (polygon.length < 3) return [];
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return isPointInPolygon2D(ax, ay, polygon) ? [[0, 1]] : [];
  }
  const len = Math.sqrt(lenSq);
  const splits: number[] = [0, 1];

  for (let i = 0; i < polygon.length; i++) {
    const [px, py] = polygon[i];
    const [qx, qy] = polygon[(i + 1) % polygon.length];
    const sx = qx - px;
    const sy = qy - py;
    const denom = dx * sy - dy * sx;

    if (Math.abs(denom) > 1e-7) {
      const rx = px - ax;
      const ry = py - ay;
      const t = (rx * sy - ry * sx) / denom;
      const u = (rx * dy - ry * dx) / denom;
      if (t >= -1e-5 && t <= 1 + 1e-5 && u >= -1e-5 && u <= 1 + 1e-5) {
        splits.push(Math.max(0, Math.min(1, t)));
      }
    } else {
      // 共线或近似平行边：若顶点贴近线段直线，补充投影点作为分割点
      const perpDist = Math.abs((px - ax) * dy - (py - ay) * dx) / len;
      if (perpDist <= 1.0) {
        const tp = ((px - ax) * dx + (py - ay) * dy) / lenSq;
        const tq = ((qx - ax) * dx + (qy - ay) * dy) / lenSq;
        if (tp > 0 && tp < 1) splits.push(tp);
        if (tq > 0 && tq < 1) splits.push(tq);
      }
    }
  }

  splits.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const s of splits) {
    if (unique.length === 0 || s - unique[unique.length - 1] > EPS) {
      unique.push(s);
    }
  }

  const insideIntervals: Array<[number, number]> = [];
  for (let i = 0; i < unique.length - 1; i++) {
    const t0 = unique[i];
    const t1 = unique[i + 1];
    if (t1 - t0 <= EPS) continue;
    const tm = (t0 + t1) * 0.5;
    if (isPointInPolygon2D(ax + dx * tm, ay + dy * tm, polygon)) {
      const prev = insideIntervals[insideIntervals.length - 1];
      if (prev && t0 - prev[1] <= 1e-4) {
        prev[1] = t1;
      } else {
        insideIntervals.push([t0, t1]);
      }
    }
  }

  return insideIntervals;
}

function intersect1DIntervals(
  a: ReadonlyArray<[number, number]>,
  b: ReadonlyArray<[number, number]>
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const lo = Math.max(a[i][0], b[j][0]);
    const hi = Math.min(a[i][1], b[j][1]);
    if (hi - lo > EPS) {
      out.push([lo, hi]);
    }
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return out;
}

function subtract1DCut(
  intervals: ReadonlyArray<[number, number]>,
  cutLo: number,
  cutHi: number
): Array<[number, number]> {
  if (cutHi <= cutLo) return [...intervals];
  const out: Array<[number, number]> = [];
  for (const [lo, hi] of intervals) {
    if (cutHi <= lo || cutLo >= hi) {
      out.push([lo, hi]);
    } else {
      if (cutLo > lo + EPS) out.push([lo, cutLo]);
      if (cutHi < hi - EPS) out.push([cutHi, hi]);
    }
  }
  return out;
}

function clipOffsetLineToPolygon(
  wallStart: Vec2Mm,
  tangent: Vec2Mm,
  normal: Vec2Mm,
  insetOutMm: number,
  extS0: number,
  extS1: number,
  polygon: readonly Vec2Mm[]
): Array<[number, number]> {
  const ox = wallStart[0] + normal[0] * insetOutMm;
  const oy = wallStart[1] + normal[1] * insetOutMm;
  const ax = ox + tangent[0] * extS0;
  const ay = oy + tangent[1] * extS0;
  const bx = ox + tangent[0] * extS1;
  const by = oy + tangent[1] * extS1;
  const span = extS1 - extS0;
  if (span <= EPS) return [];
  return clipSegmentToPolygon2D(ax, ay, bx, by, polygon).map(([t0, t1]) => [
    extS0 + t0 * span,
    extS0 + t1 * span,
  ]);
}

/**
 * 将沿墙自由区间 `[s0, s1]` 严格钳制在指定房间多边形轮廓内部（含端头安全内缩、纵深室内校验与实墙穿越裁断），
 * 彻底杜绝超大异形户型、管井缺口与外墙顶缘的灯带/灯槽外溢白条伪影。
 */
export function clipWallSpanToRoomContour(
  wallStart: Vec2Mm,
  tangent: Vec2Mm,
  normal: Vec2Mm,
  s0: number,
  s1: number,
  insetOutMm: number,
  roomPolygon: readonly Vec2Mm[],
  options: WallSpanClipOptions
): Array<[number, number]> {
  if (roomPolygon.length < 3 || s1 - s0 < options.minLengthMm) return [];

  const pad = Math.max(0, options.endClearanceMm);
  const extS0 = s0 - pad;
  const extS1 = s1 + pad;

  let inside = clipOffsetLineToPolygon(
    wallStart,
    tangent,
    normal,
    insetOutMm,
    extS0,
    extS1,
    roomPolygon
  );
  if (inside.length === 0) return [];

  const deepExtra = options.deepProbeExtraMm ?? 0;
  if (deepExtra > 0) {
    const deepInside = clipOffsetLineToPolygon(
      wallStart,
      tangent,
      normal,
      insetOutMm + deepExtra,
      extS0,
      extS1,
      roomPolygon
    );
    inside = intersect1DIntervals(inside, deepInside);
    if (inside.length === 0) return [];
  }

  // 从每个房间边界交点向内安全回缩 `pad`，但对已满足净距的自由端不做重复扣减
  let trimmed: Array<[number, number]> = [];
  for (const [r0, r1] of inside) {
    const lo = Math.max(s0, r0 + pad);
    const hi = Math.min(s1, r1 - pad);
    if (hi - lo >= options.minLengthMm) {
      trimmed.push([lo, hi]);
    }
  }
  if (trimmed.length === 0) return [];

  // 若提供了阻塞实墙列表，裁断任何穿越非宿主实墙（如外墙拐角或垂直 T 型隔墙）的灯槽区段
  if (options.blockingWalls && options.blockingWalls.length > 0) {
    const ox = wallStart[0] + normal[0] * insetOutMm;
    const oy = wallStart[1] + normal[1] * insetOutMm;
    const crossingPad = options.wallCrossingPadMm ?? 28;
    for (const bw of options.blockingWalls) {
      if (bw.wallId === options.excludeWallId) continue;
      const sx = bw.bx - bw.ax;
      const sy = bw.by - bw.ay;
      const denom = tangent[0] * sy - tangent[1] * sx;
      if (Math.abs(denom) < 1e-4) continue;
      const rx = bw.ax - ox;
      const ry = bw.ay - oy;
      const sCross = (rx * sy - ry * sx) / denom;
      if (sCross < s0 - bw.halfThicknessMm - crossingPad || sCross > s1 + bw.halfThicknessMm + crossingPad) {
        continue;
      }
      const u = (rx * tangent[1] - ry * tangent[0]) / denom;
      const wallLen = Math.hypot(sx, sy);
      const endMarginU = wallLen > 1 ? (bw.halfThicknessMm + 20) / wallLen : 0.05;
      if (u < -endMarginU || u > 1 + endMarginU) continue;
      // 计算灯带方向穿过该墙斜交半宽
      const sinAngle = Math.max(0.25, Math.abs(denom) / Math.max(1, wallLen));
      const cutHalf = bw.halfThicknessMm / sinAngle + crossingPad;
      trimmed = subtract1DCut(trimmed, sCross - cutHalf, sCross + cutHalf);
      if (trimmed.length === 0) return [];
    }
  }

  return trimmed.filter(([lo, hi]) => {
    if (hi - lo < options.minLengthMm) return false;
    const midS = (lo + hi) * 0.5;
    for (const probeS of [lo, midS, hi]) {
      const px = wallStart[0] + tangent[0] * probeS + normal[0] * insetOutMm;
      const py = wallStart[1] + tangent[1] * probeS + normal[1] * insetOutMm;
      if (!isPointInPolygon2D(px, py, roomPolygon)) return false;
    }
    return true;
  });
}

export interface WallSideRoomClip {
  room: RoomSpec;
  normal: Vec2Mm;
  side: 'right' | 'left';
  spans: Array<[number, number]>;
}

export function fitCoveInset(
  geo: WallGeometryInfo, clip: WallSideRoomClip, preferred: number, fallback: number,
  blockingWalls: BlockingWallSegment[]
): number {
  if (preferred <= 0 || preferred >= fallback) return fallback;
  for (const [start, end] of clip.spans) {
    const spans = clipWallSpanToRoomContour(
      geo.wall.start, [geo.tx, geo.ty], clip.normal, start, end, preferred, clip.room.polygon,
      { endClearanceMm: 140, minLengthMm: 480, deepProbeExtraMm: 85, blockingWalls, excludeWallId: geo.wall.id }
    );
    if (!spans.some(([low, high]) => low <= start && high >= end)) return fallback;
  }
  return preferred;
}

/**
 * 针对单条墙体的单段自由区间，在左右两侧筛选全部符合条件的房间，并将每段灯带精确裁剪到对应房间多边形内。
 * 对外墙（`wall.type === 'exterior'`）严格保证仅取朝向室内的一侧，杜绝外墙外侧出现溢出光条。
 */
export function resolveWallSideRoomClips(
  wallGeo: WallGeometryInfo,
  s0: number,
  s1: number,
  insetOutMm: number,
  roomIndex: readonly RoomPolygonIndex[],
  boundsCenter: Vec2Mm,
  roomPredicate: (room: RoomSpec) => boolean,
  options: WallSpanClipOptions
): WallSideRoomClip[] {
  const ax = wallGeo.wall.start[0] + wallGeo.tx * s0;
  const ay = wallGeo.wall.start[1] + wallGeo.ty * s0;
  const bx = wallGeo.wall.start[0] + wallGeo.tx * s1;
  const by = wallGeo.wall.start[1] + wallGeo.ty * s1;
  const aabbPad = insetOutMm + (options.deepProbeExtraMm ?? 0) + options.endClearanceMm + 60;
  const spanMinX = Math.min(ax, bx) - aabbPad;
  const spanMaxX = Math.max(ax, bx) + aabbPad;
  const spanMinY = Math.min(ay, by) - aabbPad;
  const spanMaxY = Math.max(ay, by) + aabbPad;

  const rightClips: WallSideRoomClip[] = [];
  const leftClips: WallSideRoomClip[] = [];
  const optsWithWall: WallSpanClipOptions = {
    ...options,
    excludeWallId: options.excludeWallId ?? wallGeo.wall.id,
  };

  for (const entry of roomIndex) {
    const { room, bounds } = entry;
    if (!roomPredicate(room)) continue;
    if (
      bounds.maxX < spanMinX ||
      bounds.minX > spanMaxX ||
      bounds.maxY < spanMinY ||
      bounds.minY > spanMaxY
    ) {
      continue;
    }

    const rSpans = clipWallSpanToRoomContour(
      wallGeo.wall.start,
      [wallGeo.tx, wallGeo.ty],
      wallGeo.normalRight,
      s0,
      s1,
      insetOutMm,
      room.polygon,
      optsWithWall
    );
    if (rSpans.length > 0) {
      rightClips.push({ room, normal: wallGeo.normalRight, side: 'right', spans: rSpans });
    }

    const lSpans = clipWallSpanToRoomContour(
      wallGeo.wall.start,
      [wallGeo.tx, wallGeo.ty],
      wallGeo.normalLeft,
      s0,
      s1,
      insetOutMm,
      room.polygon,
      optsWithWall
    );
    if (lSpans.length > 0) {
      leftClips.push({ room, normal: wallGeo.normalLeft, side: 'left', spans: lSpans });
    }
  }

  if (wallGeo.wall.type === 'exterior' && rightClips.length > 0 && leftClips.length > 0) {
    const sumLen = (list: WallSideRoomClip[]) =>
      list.reduce((acc, item) => acc + item.spans.reduce((s, [a, b]) => s + (b - a), 0), 0);
    const rightLen = sumLen(rightClips);
    const leftLen = sumLen(leftClips);
    if (Math.abs(rightLen - leftLen) > 10) {
      return rightLen >= leftLen ? rightClips : leftClips;
    }
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;
    const dotR =
      (boundsCenter[0] - midX) * wallGeo.normalRight[0] +
      (boundsCenter[1] - midY) * wallGeo.normalRight[1];
    return dotR >= 0 ? rightClips : leftClips;
  }

  return [...rightClips, ...leftClips];
}

/**
 * 将自由布置的线性灯具（如无主灯磁吸轨道或 Eevee 点位线性灯带 `light_strip_bar`）严格钳制在所属房间多边形轮廓内。
 * 当线性灯端头逼近或越出外墙/房间边界时，自动居中回缩至最长室内有效区段，确保零越界白条。
 */
export function clampLinearFixtureToRoomContour(
  cxMm: number,
  cyMm: number,
  lengthMm: number,
  rotationRad: number,
  roomPolygon: readonly Vec2Mm[],
  options: { endClearanceMm: number; minLengthMm: number }
): ClampedLinearFixtureResult {
  if (roomPolygon.length < 3 || lengthMm < options.minLengthMm) {
    return { inside: true, cxMm, cyMm, lengthMm, wasClamped: false };
  }

  // Three.js rotation.y = rotationRad 下，物体局部 +X 轴映射到世界 2D 方向 (cos, -sin)
  const ux = Math.cos(rotationRad);
  const uy = -Math.sin(rotationRad);
  const halfLen = lengthMm * 0.5;
  const pad = Math.max(0, options.endClearanceMm);
  const extHalf = halfLen + pad;

  const ax = cxMm - ux * extHalf;
  const ay = cyMm - uy * extHalf;
  const bx = cxMm + ux * extHalf;
  const by = cyMm + uy * extHalf;
  const extSpan = extHalf * 2;

  const raw = clipSegmentToPolygon2D(ax, ay, bx, by, roomPolygon);
  if (raw.length === 0) {
    return { inside: false, cxMm, cyMm, lengthMm: 0, wasClamped: true };
  }

  let best: [number, number] | null = null;
  let bestScore = -Infinity;
  for (const [t0, t1] of raw) {
    const r0 = -extHalf + t0 * extSpan;
    const r1 = -extHalf + t1 * extSpan;
    const lo = Math.max(-halfLen, r0 + pad);
    const hi = Math.min(halfLen, r1 - pad);
    const len = hi - lo;
    if (len < options.minLengthMm) continue;
    const containsOrigin = lo <= 0 && hi >= 0 ? 10_000 : 0;
    const score = containsOrigin + len;
    if (score > bestScore) {
      bestScore = score;
      best = [lo, hi];
    }
  }

  if (!best) {
    return { inside: false, cxMm, cyMm, lengthMm: 0, wasClamped: true };
  }

  const [lo, hi] = best;
  const nextLen = hi - lo;
  const shift = (lo + hi) * 0.5;
  const wasClamped = Math.abs(nextLen - lengthMm) > 1 || Math.abs(shift) > 1;
  return {
    inside: true,
    cxMm: cxMm + ux * shift,
    cyMm: cyMm + uy * shift,
    lengthMm: nextLen,
    wasClamped,
  };
}

export interface NearestWallMountPose {
  wallId: string;
  projPoint: Vec2Mm;
  /** 指向室内 / 设备正面的单位法线 */
  normal: Vec2Mm;
  halfThicknessMm: number;
  distMm: number;
  /** 贴紧室内墙面的安全安装锚点 (mm) */
  surfacePoint: Vec2Mm;
  rotationRad: number;
}

function probeSideInRoom(
  projX: number,
  projY: number,
  normal: Vec2Mm,
  halfThick: number,
  room: RoomSpec | undefined
): boolean {
  if (!room || room.polygon.length < 3) return false;
  for (const extra of [120, 260, 420]) {
    const px = projX + normal[0] * (halfThick + extra);
    const py = projY + normal[1] * (halfThick + extra);
    if (isPointInPolygon2D(px, py, room.polygon)) return true;
  }
  return false;
}

function resolveInwardNormalForWall(
  geo: WallGeometryInfo,
  projX: number,
  projY: number,
  deviceX: number,
  deviceY: number,
  room: RoomSpec | undefined,
  roomCentroid: Vec2Mm | undefined,
  boundsCenter?: Vec2Mm,
  fallbackNormal?: Vec2Mm
): Vec2Mm {
  const rightInRoom = probeSideInRoom(projX, projY, geo.normalRight, geo.thickness * 0.5, room);
  const leftInRoom = probeSideInRoom(projX, projY, geo.normalLeft, geo.thickness * 0.5, room);

  if (rightInRoom && !leftInRoom) return geo.normalRight;
  if (leftInRoom && !rightInRoom) return geo.normalLeft;

  if (roomCentroid) {
    const vx = roomCentroid[0] - projX;
    const vy = roomCentroid[1] - projY;
    const dotR = vx * geo.normalRight[0] + vy * geo.normalRight[1];
    if (Math.abs(dotR) > 10) {
      return dotR >= 0 ? geo.normalRight : geo.normalLeft;
    }
  }

  const signedPerp =
    (deviceX - projX) * geo.normalRight[0] + (deviceY - projY) * geo.normalRight[1];
  if (Math.abs(signedPerp) > 12) {
    return signedPerp >= 0 ? geo.normalRight : geo.normalLeft;
  }

  if (boundsCenter) {
    const dotCenter =
      (boundsCenter[0] - projX) * geo.normalRight[0] +
      (boundsCenter[1] - projY) * geo.normalRight[1];
    if (Math.abs(dotCenter) > 10) {
      return dotCenter >= 0 ? geo.normalRight : geo.normalLeft;
    }
  }

  if (fallbackNormal) {
    const dotFallback =
      fallbackNormal[0] * geo.normalRight[0] + fallbackNormal[1] * geo.normalRight[1];
    return dotFallback >= 0 ? geo.normalRight : geo.normalLeft;
  }

  return geo.normalRight;
}

/**
 * 为贴墙设备寻找最近安装墙面及指向室内的法线方向（兼容 `wall_attach` 与 Eevee `world` 投影点位）。
 */
export function findNearestWallMountPose(params: {
  xMm: number;
  yMm: number;
  room?: RoomSpec;
  walls: readonly WallSpec[];
  standards: ResidentialStandards;
  preferredWallId?: string;
  boundsCenter?: Vec2Mm;
  fallbackNormal?: Vec2Mm;
  maxDistMm?: number;
}): NearestWallMountPose | null {
  const {
    xMm,
    yMm,
    room,
    walls,
    standards,
    preferredWallId,
    boundsCenter,
    fallbackNormal,
    maxDistMm = 680,
  } = params;

  const roomCentroid =
    room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;

  const evaluateWall = (wall: WallSpec): (NearestWallMountPose & { score: number }) | null => {
    const geo = getWallGeometry(wall, standards);
    if (geo.length < 100) return null;
    const rawS = (xMm - wall.start[0]) * geo.tx + (yMm - wall.start[1]) * geo.ty;
    const clampedS = Math.max(0, Math.min(geo.length, rawS));
    const projX = wall.start[0] + geo.tx * clampedS;
    const projY = wall.start[1] + geo.ty * clampedS;
    const distMm = Math.hypot(xMm - projX, yMm - projY);
    if (wall.id !== preferredWallId && distMm > maxDistMm) return null;

    const halfT = geo.thickness * 0.5;
    const normal = resolveInwardNormalForWall(
      geo,
      projX,
      projY,
      xMm,
      yMm,
      room,
      roomCentroid,
      boundsCenter,
      fallbackNormal
    );

    const sideMatchesRoom = probeSideInRoom(projX, projY, normal, halfT, room);
    // 优先选择真正与该设备所属房间相邻的实墙，避免隔墙背面误吸附
    const roomPenalty = room && !sideMatchesRoom ? 260 : 0;
    const endOverhang = rawS < 0 ? -rawS : rawS > geo.length ? rawS - geo.length : 0;
    const score = distMm + roomPenalty + endOverhang * 1.5;

    return {
      wallId: wall.id,
      projPoint: [projX, projY],
      normal,
      halfThicknessMm: halfT,
      distMm,
      surfacePoint: [projX + normal[0] * (halfT + 2), projY + normal[1] * (halfT + 2)],
      rotationRad: facingToRotationY(normal[0], normal[1]),
      score,
    };
  };

  if (preferredWallId) {
    const preferred = walls.find((w) => w.id === preferredWallId);
    if (preferred) {
      const evaluated = evaluateWall(preferred);
      if (evaluated) {
        const { score: _ignored, ...result } = evaluated;
        void _ignored;
        return result;
      }
    }
  }

  let best: (NearestWallMountPose & { score: number }) | null = null;
  for (const wall of walls) {
    const cand = evaluateWall(wall);
    if (cand && (!best || cand.score < best.score)) {
      best = cand;
    }
  }
  if (!best) return null;
  const { score: _ignored, ...result } = best;
  void _ignored;
  return result;
}
