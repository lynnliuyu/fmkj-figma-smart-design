import type { OpeningSpec, ResidentialStandards, Vec2Mm, WallSpec } from '../core/types';

const DEFAULT_EXTERIOR_THICK = 240;
const DEFAULT_INTERIOR_THICK = 120;
const DEFAULT_PARTITION_THICK = 100;

function wallThicknessMm(wall: WallSpec, standards?: ResidentialStandards): number {
  if (typeof wall.thickness === 'number' && wall.thickness > 0) return wall.thickness;
  if (wall.type === 'exterior') return standards?.architecture.exteriorWallThickness ?? DEFAULT_EXTERIOR_THICK;
  if (wall.type === 'partition') return standards?.architecture.lightPartitionThickness ?? DEFAULT_PARTITION_THICK;
  return standards?.architecture.interiorWallThickness ?? DEFAULT_INTERIOR_THICK;
}

/** 2D 射线 O + t * D 与线段 P -> Q 求交（返回最小正交参数 t >= minT，未相交返回 Infinity） */
export function intersectRaySegment2D(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  px: number,
  py: number,
  qx: number,
  qy: number,
  minT = 1
): number {
  const sx = qx - px;
  const sy = qy - py;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return Infinity;
  const rx = px - ox;
  const ry = py - oy;
  const t = (rx * sy - ry * sx) / denom;
  if (t < minT) return Infinity;
  const u = (rx * dy - ry * dx) / denom;
  if (u < -1e-5 || u > 1 + 1e-5) return Infinity;
  return t;
}

interface PreparedWallBox {
  wall: WallSpec;
  isExterior: boolean;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  len: number;
  halfT: number;
  edges: Array<[number, number, number, number]>;
}

export function prepareWallBoxes(
  walls: readonly WallSpec[],
  standards?: ResidentialStandards
): PreparedWallBox[] {
  const boxes: PreparedWallBox[] = [];
  for (const wall of walls) {
    const dx = wall.end[0] - wall.start[0];
    const dy = wall.end[1] - wall.start[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;
    const halfT = Math.max(20, wallThicknessMm(wall, standards) * 0.5);

    const fAx = wall.start[0] + nx * halfT;
    const fAy = wall.start[1] + ny * halfT;
    const fBx = wall.end[0] + nx * halfT;
    const fBy = wall.end[1] + ny * halfT;
    const bAx = wall.start[0] - nx * halfT;
    const bAy = wall.start[1] - ny * halfT;
    const bBx = wall.end[0] - nx * halfT;
    const bBy = wall.end[1] - ny * halfT;

    boxes.push({
      wall,
      isExterior: wall.type === 'exterior',
      ax: wall.start[0],
      ay: wall.start[1],
      bx: wall.end[0],
      by: wall.end[1],
      tx,
      ty,
      nx,
      ny,
      len,
      halfT,
      edges: [
        [fAx, fAy, fBx, fBy],
        [bAx, bAy, bBx, bBy],
        [fAx, fAy, bAx, bAy],
        [fBx, fBy, bBx, bBy],
      ],
    });
  }
  return boxes;
}

/**
 * 计算从 originMm 沿世界 2D 单位方向 (dx, dy) 发射的射线被实墙裁切后的最远可视距离 (mm)。
 * - 遇到实墙外表面（含墙体厚度包络）与中轴线均立刻截止，确保视锥绝不穿墙也不泄漏到外墙外侧。
 * - 若摄像机紧贴自身安装墙面朝向室内，自动放行出墙表面以免误自遮挡；若反向朝向墙体背侧，则仍被中轴线截断。
 */
export function clipRayToWallsMm(
  originMm: Vec2Mm,
  dx: number,
  dy: number,
  maxRangeMm: number,
  walls: readonly WallSpec[],
  standards?: ResidentialStandards,
  preparedBoxes?: readonly PreparedWallBox[]
): number {
  const boxes = preparedBoxes ?? prepareWallBoxes(walls, standards);
  const [ox, oy] = originMm;
  let bestT = maxRangeMm;

  for (const w of boxes) {
    // 判定原点是否落在该墙体自身厚度范围内
    const relX = ox - w.ax;
    const relY = oy - w.ay;
    const along = relX * w.tx + relY * w.ty;
    const perp = relX * w.nx + relY * w.ny;
    const insideThickness =
      along >= -6 && along <= w.len + 6 && Math.abs(perp) <= w.halfT + 6;

    if (insideThickness) {
      // 紧贴墙面 安装：若方向背离中轴线朝室内，放行离开当前墙体；若朝向墙内/穿墙方向，截断在中轴线或远端表面
      const movingAwayFromCenter = (dx * w.nx + dy * w.ny) * perp > 0.05;
      if (movingAwayFromCenter) continue;
      const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 1);
      if (tCenter < bestT) bestT = tCenter;
      continue;
    }

    for (const [e0x, e0y, e1x, e1y] of w.edges) {
      const tEdge = intersectRaySegment2D(ox, oy, dx, dy, e0x, e0y, e1x, e1y, 1);
      if (tEdge < bestT) bestT = tEdge;
    }
    const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 1);
    if (tCenter < bestT) bestT = tCenter;
  }

  return Math.max(0, bestT);
}

/**
 * 对 Wi-Fi 信号做墙体衰减（内墙穿透折减、外墙硬截断避免泄漏到建筑室外）
 */
export function clipWifiRayToWallsMm(
  originMm: Vec2Mm,
  dx: number,
  dy: number,
  maxRangeMm: number,
  walls: readonly WallSpec[],
  standards?: ResidentialStandards,
  preparedBoxes?: readonly PreparedWallBox[]
): number {
  const boxes = preparedBoxes ?? prepareWallBoxes(walls, standards);
  const [ox, oy] = originMm;
  let exteriorLimit = maxRangeMm;
  const interiorCrossings: number[] = [];

  for (const w of boxes) {
    const relX = ox - w.ax;
    const relY = oy - w.ay;
    const along = relX * w.tx + relY * w.ty;
    const perp = relX * w.nx + relY * w.ny;
    const insideThickness =
      along >= -12 && along <= w.len + 12 && Math.abs(perp) <= w.halfT + 12;

    if (w.isExterior) {
      if (insideThickness) {
        const movingAway = (dx * w.nx + dy * w.ny) * perp > 0.05;
        if (movingAway) continue;
      }
      for (const [e0x, e0y, e1x, e1y] of w.edges) {
        const tEdge = intersectRaySegment2D(ox, oy, dx, dy, e0x, e0y, e1x, e1y, 1);
        if (tEdge < exteriorLimit) exteriorLimit = tEdge;
      }
      const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 1);
      if (tCenter < exteriorLimit) exteriorLimit = tCenter;
    } else if (!insideThickness) {
      const tCenter = intersectRaySegment2D(ox, oy, dx, dy, w.ax, w.ay, w.bx, w.by, 20);
      if (tCenter < exteriorLimit) interiorCrossings.push(tCenter);
    }
  }

  interiorCrossings.sort((a, b) => a - b);
  let effectiveLimit = exteriorLimit;
  // 每穿过一面实体内墙，剩余信号半径衰减 42%，最多 2 面墙后急剧消散
  for (let i = 0; i < interiorCrossings.length; i++) {
    const hitT = interiorCrossings[i];
    if (hitT >= effectiveLimit) break;
    const factor = i === 0 ? 0.56 : 0.32;
    effectiveLimit = Math.min(effectiveLimit, hitT + (effectiveLimit - hitT) * factor);
  }
  return Math.max(0, Math.min(exteriorLimit, effectiveLimit));
}

/**
 * 构建经过实墙 2D 射线-墙段求交裁切的摄像头扇形视锥多边形顶点（世界 2D 坐标 mm，[origin, ...arcPts]）
 */
export function clipCameraFovPolygonToWalls(opts: {
  originMm: Vec2Mm;
  facingDeg: number;
  fovDeg: number;
  rangeMm: number;
  walls: readonly WallSpec[];
  openings?: readonly OpeningSpec[];
  standards?: ResidentialStandards;
  raySamples?: number;
}): Vec2Mm[] {
  const { originMm, facingDeg, fovDeg, rangeMm, walls, standards } = opts;
  const clampedFov = Math.max(10, Math.min(170, fovDeg));
  const halfFov = (clampedFov * Math.PI) / 360;
  const centerRad = (facingDeg * Math.PI) / 180;
  const sampleCount = Math.max(16, opts.raySamples ?? 28);
  const maxRange = Math.max(300, rangeMm);

  const boxes = prepareWallBoxes(walls, standards);
  const localAngles: number[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    localAngles.push(-halfFov + (2 * halfFov * i) / sampleCount);
  }

  // 把射程内墙体端点及角点精准加入射线角度表，消除墙角锯齿
  const [ox, oy] = originMm;
  const cornerRangeSq = (maxRange * 1.15) ** 2;
  const pushCornerAngle = (px: number, py: number) => {
    const vx = px - ox;
    const vy = py - oy;
    if (vx * vx + vy * vy > cornerRangeSq || vx * vx + vy * vy < 4) return;
    const worldAngle = Math.atan2(vx, vy);
    let delta = worldAngle - centerRad;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    if (delta >= -halfFov + 0.002 && delta <= halfFov - 0.002) {
      localAngles.push(delta - 0.0012, delta, delta + 0.0012);
    }
  };

  for (const w of boxes) {
    pushCornerAngle(w.ax, w.ay);
    pushCornerAngle(w.bx, w.by);
    for (const [e0x, e0y, e1x, e1y] of w.edges) {
      pushCornerAngle(e0x, e0y);
      pushCornerAngle(e1x, e1y);
    }
  }

  localAngles.sort((a, b) => a - b);
  const dedupedAngles: number[] = [];
  for (const a of localAngles) {
    const clamped = Math.max(-halfFov, Math.min(halfFov, a));
    if (
      dedupedAngles.length === 0 ||
      clamped - dedupedAngles[dedupedAngles.length - 1] > 0.0005
    ) {
      dedupedAngles.push(clamped);
    }
  }

  const polygon: Vec2Mm[] = [[ox, oy]];
  for (const localA of dedupedAngles) {
    const worldA = centerRad + localA;
    const dx = Math.sin(worldA);
    const dy = Math.cos(worldA);
    const dist = clipRayToWallsMm(originMm, dx, dy, maxRange, walls, standards, boxes);
    polygon.push([ox + dx * dist, oy + dy * dist]);
  }
  return polygon;
}

/**
 * 构建 360° 经过外墙硬裁切 + 内墙衰减的 Wi-Fi 覆盖轮廓多边形（世界 2D 坐标 mm）
 */
export function buildWifiCoveragePolygonToWalls(opts: {
  originMm: Vec2Mm;
  rangeMm: number;
  walls: readonly WallSpec[];
  standards?: ResidentialStandards;
  raySamples?: number;
}): Vec2Mm[] {
  const { originMm, rangeMm, walls, standards } = opts;
  const samples = Math.max(36, opts.raySamples ?? 72);
  const boxes = prepareWallBoxes(walls, standards);
  const maxRange = Math.max(800, rangeMm);
  const out: Vec2Mm[] = [];
  for (let i = 0; i < samples; i++) {
    const angle = (Math.PI * 2 * i) / samples;
    const dx = Math.sin(angle);
    const dy = Math.cos(angle);
    const dist = clipWifiRayToWallsMm(originMm, dx, dy, maxRange, walls, standards, boxes);
    out.push([originMm[0] + dx * dist, originMm[1] + dy * dist]);
  }
  return out;
}

/** 标准 2D 点在多边形内判定（射线法，供测试与室内边界校验共用） */
export function isPointInPolygon2D(pt: Vec2Mm, polygon: readonly Vec2Mm[]): boolean {
  if (polygon.length < 3) return false;
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
