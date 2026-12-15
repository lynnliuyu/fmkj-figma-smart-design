import type { OpeningSpec, ResidentialStandards, Vec2Mm, WallSpec } from '../core/types';

function wallThicknessMm(wall: WallSpec, std?: ResidentialStandards): number {
  if (typeof wall.thickness === 'number' && wall.thickness > 0) return wall.thickness;
  if (wall.type === 'exterior') return std?.architecture.exteriorWallThickness ?? 240;
  if (wall.type === 'partition') return std?.architecture.lightPartitionThickness ?? 100;
  return std?.architecture.interiorWallThickness ?? 120;
}

/** 2D 射线 O + t * D 与线段 P -> Q 求交（返回最小正交参数 t >= minT，未相交返回 Infinity） */
export function intersectRaySegment2D(
  ox: number, oy: number, dx: number, dy: number,
  px: number, py: number, qx: number, qy: number, minT = 1,
): number {
  const sx = qx - px, sy = qy - py;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return Infinity;
  const rx = px - ox, ry = py - oy;
  const t = (rx * sy - ry * sx) / denom;
  if (t < minT) return Infinity;
  const u = (rx * dy - ry * dx) / denom;
  return u < -1e-5 || u > 1 + 1e-5 ? Infinity : t;
}

interface PreparedWallBox {
  wall: WallSpec; isExterior: boolean;
  ax: number; ay: number; bx: number; by: number;
  tx: number; ty: number; nx: number; ny: number;
  len: number; halfT: number;
  edges: Array<[number, number, number, number]>;
}

export function prepareWallBoxes(walls: readonly WallSpec[], standards?: ResidentialStandards): PreparedWallBox[] {
  const boxes: PreparedWallBox[] = [];
  for (const wall of walls) {
    const [ax, ay] = wall.start, [bx, by] = wall.end;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const tx = dx / len, ty = dy / len, nx = -ty, ny = tx;
    const halfT = Math.max(20, wallThicknessMm(wall, standards) * 0.5);
    const fAx = ax + nx * halfT, fAy = ay + ny * halfT, fBx = bx + nx * halfT, fBy = by + ny * halfT;
    const bAx = ax - nx * halfT, bAy = ay - ny * halfT, bBx = bx - nx * halfT, bBy = by - ny * halfT;
    boxes.push({
      wall, isExterior: wall.type === 'exterior', ax, ay, bx, by, tx, ty, nx, ny, len, halfT,
      edges: [[fAx, fAy, fBx, fBy], [bAx, bAy, bBx, bBy], [fAx, fAy, bAx, bAy], [fBx, fBy, bBx, bBy]],
    });
  }
  return boxes;
}

function minWallBoxHitT(ox: number, oy: number, dx: number, dy: number, w: PreparedWallBox, bestT: number): number {
  for (const [e0x, e0y, e1x, e1y] of w.edges) {
    const tEdge = intersectRaySegment2D(ox, oy, dx, dy, e0x, e0y, e1x, e1y, 1);
    if (tEdge < bestT) bestT = tEdge;
  }
  const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 1);
  return tCenter < bestT ? tCenter : bestT;
}

export function clipRayToWallsMm(
  originMm: Vec2Mm, dx: number, dy: number, maxRangeMm: number,
  walls: readonly WallSpec[], standards?: ResidentialStandards, preparedBoxes?: readonly PreparedWallBox[],
): number {
  const boxes = preparedBoxes ?? prepareWallBoxes(walls, standards);
  const [ox, oy] = originMm;
  let bestT = maxRangeMm;
  for (const w of boxes) {
    const rx = ox - w.ax, ry = oy - w.ay;
    const along = rx * w.tx + ry * w.ty, perp = rx * w.nx + ry * w.ny;
    if (along >= -6 && along <= w.len + 6 && Math.abs(perp) <= w.halfT + 6) {
      if ((dx * w.nx + dy * w.ny) * perp > 0.05) continue;
      const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 1);
      if (tCenter < bestT) bestT = tCenter;
      continue;
    }
    bestT = minWallBoxHitT(ox, oy, dx, dy, w, bestT);
  }
  return Math.max(0, bestT);
}

/** Wi-Fi 射线裁切：外墙硬截断，内墙按穿透次数折减 */
export function clipWifiRayToWallsMm(
  originMm: Vec2Mm, dx: number, dy: number, maxRangeMm: number,
  walls: readonly WallSpec[], standards?: ResidentialStandards, preparedBoxes?: readonly PreparedWallBox[],
): number {
  const boxes = preparedBoxes ?? prepareWallBoxes(walls, standards);
  const [ox, oy] = originMm;
  let exteriorLimit = maxRangeMm;
  const interiorCrossings: number[] = [];
  for (const w of boxes) {
    const rx = ox - w.ax, ry = oy - w.ay;
    const along = rx * w.tx + ry * w.ty, perp = rx * w.nx + ry * w.ny;
    const inside = along >= -12 && along <= w.len + 12 && Math.abs(perp) <= w.halfT + 12;
    if (w.isExterior) {
      if (inside && (dx * w.nx + dy * w.ny) * perp > 0.05) continue;
      exteriorLimit = minWallBoxHitT(ox, oy, dx, dy, w, exteriorLimit);
    } else if (!inside) {
      const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 20);
      if (tCenter < exteriorLimit) interiorCrossings.push(tCenter);
    }
  }
  interiorCrossings.sort((a, b) => a - b);
  let effectiveLimit = exteriorLimit;
  for (let i = 0; i < interiorCrossings.length; i++) {
    const hitT = interiorCrossings[i];
    if (hitT >= effectiveLimit) break;
    effectiveLimit = Math.min(effectiveLimit, hitT + (effectiveLimit - hitT) * (i === 0 ? 0.56 : 0.32));
  }
  return Math.max(0, Math.min(exteriorLimit, effectiveLimit));
}

export function clipCameraFovPolygonToWalls(opts: {
  originMm: Vec2Mm; facingDeg: number; fovDeg: number; rangeMm: number;
  walls: readonly WallSpec[]; openings?: readonly OpeningSpec[];
  standards?: ResidentialStandards; raySamples?: number;
}): Vec2Mm[] {
  const { originMm, facingDeg, fovDeg, rangeMm, walls, standards } = opts;
  const halfFov = (Math.max(10, Math.min(170, fovDeg)) * Math.PI) / 360;
  const centerRad = (facingDeg * Math.PI) / 180;
  const sampleCount = Math.max(16, opts.raySamples ?? 28);
  const maxRange = Math.max(300, rangeMm);
  const boxes = prepareWallBoxes(walls, standards);
  const localAngles: number[] = [];
  for (let i = 0; i <= sampleCount; i++) localAngles.push(-halfFov + (2 * halfFov * i) / sampleCount);

  const [ox, oy] = originMm;
  const cornerRangeSq = (maxRange * 1.15) ** 2;
  const pushCorner = (px: number, py: number) => {
    const vx = px - ox, vy = py - oy, d2 = vx * vx + vy * vy;
    if (d2 > cornerRangeSq || d2 < 4) return;
    let delta = Math.atan2(vx, vy) - centerRad;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    if (delta >= -halfFov + 0.002 && delta <= halfFov - 0.002) localAngles.push(delta - 0.0012, delta, delta + 0.0012);
  };
  for (const w of boxes) {
    pushCorner(w.ax, w.ay);
    pushCorner(w.bx, w.by);
    for (const [e0x, e0y, e1x, e1y] of w.edges) {
      pushCorner(e0x, e0y);
      pushCorner(e1x, e1y);
    }
  }
  localAngles.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const a of localAngles) {
    const c = Math.max(-halfFov, Math.min(halfFov, a));
    if (deduped.length === 0 || c - deduped[deduped.length - 1] > 0.0005) deduped.push(c);
  }
  const polygon: Vec2Mm[] = [[ox, oy]];
  for (const localA of deduped) {
    const a = centerRad + localA, dx = Math.sin(a), dy = Math.cos(a);
    const dist = clipRayToWallsMm(originMm, dx, dy, maxRange, walls, standards, boxes);
    polygon.push([ox + dx * dist, oy + dy * dist]);
  }
  return polygon;
}

export function buildWifiCoveragePolygonToWalls(opts: {
  originMm: Vec2Mm; rangeMm: number; walls: readonly WallSpec[];
  standards?: ResidentialStandards; raySamples?: number;
}): Vec2Mm[] {
  const { originMm, rangeMm, walls, standards } = opts;
  const samples = Math.max(36, opts.raySamples ?? 72);
  const boxes = prepareWallBoxes(walls, standards);
  const maxRange = Math.max(800, rangeMm);
  const out: Vec2Mm[] = [];
  for (let i = 0; i < samples; i++) {
    const a = (Math.PI * 2 * i) / samples, dx = Math.sin(a), dy = Math.cos(a);
    const dist = clipWifiRayToWallsMm(originMm, dx, dy, maxRange, walls, standards, boxes);
    out.push([originMm[0] + dx * dist, originMm[1] + dy * dist]);
  }
  return out;
}

export function isPointInPolygon2D(pt: Vec2Mm, polygon: readonly Vec2Mm[]): boolean {
  if (polygon.length < 3) return false;
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}
