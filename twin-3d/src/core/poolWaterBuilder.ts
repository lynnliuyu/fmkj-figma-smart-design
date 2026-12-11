import * as THREE from 'three';
import { clamp, mm } from './geometryUtils';
import type { RoomSpec, StudioTheme, Vec2Mm } from './types';

const SLAB_THICKNESS_MM = 55;

function normalizeRoomTokens(raw?: string): string {
  return (raw ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ');
}

const POOL_TOKEN_RE = /\bpool\b|游泳池|泳池|piscina/i;
const GARAGE_TOKEN_RE = /\bgarage\b|车库|parqueo|garaje|carport|гараж/i;

/** 识别泳池房间（支持 type==='pool' 及中/英/西关键词：pool / 游泳池 / 泳池 / piscina） */
export function isSwimmingPoolRoom(room: { id?: string; name?: string; type?: string }): boolean {
  if (room.type === 'pool') return true;
  return (
    POOL_TOKEN_RE.test(normalizeRoomTokens(room.name)) ||
    POOL_TOKEN_RE.test(normalizeRoomTokens(room.id))
  );
}

/** 识别车库房间（支持 type==='garage' 及中/英/西/俄关键词：garage / 车库 / parqueo / garaje） */
export function isGarageRoom(room: { id?: string; name?: string; type?: string }): boolean {
  if (room.type === 'garage') return true;
  return (
    GARAGE_TOKEN_RE.test(normalizeRoomTokens(room.name)) ||
    GARAGE_TOKEN_RE.test(normalizeRoomTokens(room.id))
  );
}

export interface PoolWaterRig {
  roomId: string;
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  waterMat: THREE.MeshPhysicalMaterial;
  basinFloorMat: THREE.MeshStandardMaterial;
  basinWallMat: THREE.MeshStandardMaterial;
  copingMat: THREE.MeshStandardMaterial;
  stepMat: THREE.MeshStandardMaterial;
  rippleTex: THREE.CanvasTexture | null;
  causticTex: THREE.CanvasTexture | null;
  ownedMaterials: THREE.Material[];
  ownedTextures: THREE.Texture[];
}

function signedArea2D(poly: readonly Vec2Mm[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function pointInPoly2D(x: number, y: number, poly: readonly Vec2Mm[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function getPolyBounds(poly: readonly Vec2Mm[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY };
}

/** 将任意简单多边形沿内法向安全内缩 insetMm，自动兜底退化/自交情况 */
function insetPolygonMm(rawPoly: readonly Vec2Mm[], insetMm: number): Vec2Mm[] {
  // 统一为逆时针方向（2D 平面 x 右 y 下，signedArea > 0 时右手法线 (-dy, dx) 指向多边形内部）
  const ccw: Vec2Mm[] = signedArea2D(rawPoly) >= 0 ? [...rawPoly] : [...rawPoly].reverse();
  const n = ccw.length;
  const insetPts: Vec2Mm[] = [];
  const maxMiter = insetMm * 2.2;

  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n];
    const curr = ccw[i];
    const next = ccw[(i + 1) % n];

    const e1x = curr[0] - prev[0];
    const e1y = curr[1] - prev[1];
    const l1 = Math.hypot(e1x, e1y) || 1;
    const t1x = e1x / l1;
    const t1y = e1y / l1;
    const n1x = -t1y;
    const n1y = t1x;

    const e2x = next[0] - curr[0];
    const e2y = next[1] - curr[1];
    const l2 = Math.hypot(e2x, e2y) || 1;
    const t2x = e2x / l2;
    const t2y = e2y / l2;
    const n2x = -t2y;
    const n2y = t2x;

    // 求两条内移直线的交点
    const p1x = curr[0] + n1x * insetMm;
    const p1y = curr[1] + n1y * insetMm;
    const p2x = curr[0] + n2x * insetMm;
    const p2y = curr[1] + n2y * insetMm;
    const det = t1x * t2y - t1y * t2x;

    if (Math.abs(det) > 1e-4) {
      const s = ((p2x - p1x) * t2y - (p2y - p1y) * t2x) / det;
      const ix = p1x + t1x * s;
      const iy = p1y + t1y * s;
      const dist = Math.hypot(ix - curr[0], iy - curr[1]);
      if (dist <= maxMiter) {
        insetPts.push([ix, iy]);
        continue;
      }
    }
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bl = Math.hypot(bx, by) || 1;
    insetPts.push([curr[0] + (bx / bl) * insetMm, curr[1] + (by / bl) * insetMm]);
  }

  const outerArea = Math.abs(signedArea2D(ccw));
  const innerArea = Math.abs(signedArea2D(insetPts));
  const allInside = insetPts.every(([x, y]) => pointInPoly2D(x, y, ccw));
  if (innerArea > outerArea * 0.22 && allInside) {
    return insetPts;
  }

  // 退化兜底：向包围盒中心均匀缩放
  const b = getPolyBounds(ccw);
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;
  const sx = clamp(1 - (insetMm * 2) / Math.max(b.spanX, 400), 0.55, 0.92);
  const sy = clamp(1 - (insetMm * 2) / Math.max(b.spanY, 400), 0.55, 0.92);
  return ccw.map(([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy]);
}

function makeShapeFromPoly(poly: readonly Vec2Mm[]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach(([x, y], idx) =>
    idx === 0 ? shape.moveTo(mm(x), -mm(y)) : shape.lineTo(mm(x), -mm(y))
  );
  shape.closePath();
  return shape;
}

/** 轻量程序化水面波纹贴图（无缝平铺，用于水面柔和波纹凹凸与丝滑高光） */
function createPoolRippleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * tau;
      const w1 = Math.sin(u * 2 + v * 1) * 0.34;
      const w2 = Math.cos(u * 1 - v * 3) * 0.26;
      const w3 = Math.sin(u * 4 + v * 3) * 0.18;
      const w4 = Math.cos(u * 3 + v * 2) * 0.22;
      const h = clamp(0.5 + (w1 + w2 + w3 + w4) * 0.45, 0, 1);
      const val = Math.round(h * 255);
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.4, 1.4);
  tex.needsUpdate = true;
  return tex;
}

/** 轻量程序化池底湛蓝微光焦散 + 马赛克瓷砖贴图（无缝平铺） */
function createPoolCausticTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 底层清透湛蓝马赛克格栅
  ctx.fillStyle = '#0f7eb0';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(186, 238, 255, 0.16)';
  ctx.lineWidth = 1;
  const tileStep = 16;
  for (let i = 0; i <= size; i += tileStep) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // 柔和池底波纹焦散光网
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * tau;
      const c1 = Math.abs(Math.sin(u * 2 + Math.cos(v * 2) * 0.7));
      const c2 = Math.abs(Math.cos(v * 2 + Math.sin(u * 2) * 0.7));
      const ridge = Math.pow(clamp(1 - Math.min(c1, c2), 0, 1), 3.2);
      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, data[idx] + Math.round(ridge * 62));
      data[idx + 1] = Math.min(255, data[idx + 1] + Math.round(ridge * 128));
      data[idx + 2] = Math.min(255, data[idx + 2] + Math.round(ridge * 140));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.6, 0.6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 构造内嵌泳池垂直四壁单次合批网格 */
function buildInnerBasinWallsGeometry(
  innerPoly: readonly Vec2Mm[],
  yBottomM: number,
  yTopM: number
): THREE.BufferGeometry {
  const n = innerPoly.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  for (let i = 0; i < n; i++) {
    const [ax, ay] = innerPoly[i];
    const [bx, by] = innerPoly[(i + 1) % n];
    const axM = mm(ax);
    const azM = mm(ay);
    const bxM = mm(bx);
    const bzM = mm(by);
    const segLen = Math.hypot(bxM - axM, bzM - azM);
    if (segLen < 1e-4) continue;
    // CCW 内法线指向池内
    const nx = -(bzM - azM) / segLen;
    const nz = (bxM - axM) / segLen;

    positions.push(
      axM, yBottomM, azM,
      bxM, yBottomM, bzM,
      bxM, yTopM, bzM,
      axM, yTopM, azM
    );
    for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);
    uvs.push(0, 0, segLen, 0, segLen, yTopM - yBottomM, 0, yTopM - yBottomM);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/** 构建浅色石材入水三级台阶（自动检测并内切于泳池端角，严防穿出多边形） */
function buildPoolEntryStepsGeometry(
  innerPoly: readonly Vec2Mm[],
  baseElevM: number
): THREE.BufferGeometry | null {
  const b = getPolyBounds(innerPoly);
  const alongX = b.spanX >= b.spanY;
  const longSpan = alongX ? b.spanX : b.spanY;
  const shortSpan = alongX ? b.spanY : b.spanX;
  if (longSpan < 1400 || shortSpan < 900) return null;

  const stepDepthMm = clamp(Math.round(longSpan * 0.085), 220, 320);
  const stepWidthMm = clamp(Math.round(shortSpan * 0.46), 680, 1500);
  const marginMm = 40;

  // 在泳池两端四个角候选中挑选全部三级台阶顶点均严格位于内池多边形内的最佳入水位置
  const candidates: Array<{ originX: number; originY: number; dirLong: 1 | -1; dirShort: 1 | -1 }> =
    alongX
      ? [
          { originX: b.minX + marginMm, originY: b.minY + marginMm, dirLong: 1, dirShort: 1 },
          { originX: b.minX + marginMm, originY: b.maxY - marginMm, dirLong: 1, dirShort: -1 },
          { originX: b.maxX - marginMm, originY: b.minY + marginMm, dirLong: -1, dirShort: 1 },
          { originX: b.maxX - marginMm, originY: b.maxY - marginMm, dirLong: -1, dirShort: -1 },
        ]
      : [
          { originX: b.minX + marginMm, originY: b.minY + marginMm, dirLong: 1, dirShort: 1 },
          { originX: b.maxX - marginMm, originY: b.minY + marginMm, dirLong: 1, dirShort: -1 },
          { originX: b.minX + marginMm, originY: b.maxY - marginMm, dirLong: -1, dirShort: 1 },
          { originX: b.maxX - marginMm, originY: b.maxY - marginMm, dirLong: -1, dirShort: -1 },
        ];

  const totalRunMm = stepDepthMm * 3;
  const chosen = candidates.find((c) => {
    const x1 = c.originX + (alongX ? c.dirLong * totalRunMm : c.dirShort * stepWidthMm);
    const y1 = c.originY + (alongX ? c.dirShort * stepWidthMm : c.dirLong * totalRunMm);
    const pts: Vec2Mm[] = [
      [c.originX, c.originY],
      [x1, c.originY],
      [x1, y1],
      [c.originX, y1],
      [(c.originX + x1) * 0.5, (c.originY + y1) * 0.5],
    ];
    return pts.every(([px, py]) => pointInPoly2D(px, py, innerPoly));
  });
  if (!chosen) return null;

  const yFloorM = baseElevM - 0.032;
  const stepTopsM = [baseElevM + 0.025, baseElevM + 0.005, baseElevM - 0.014];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < stepTopsM.length; i++) {
    const runMm = stepDepthMm * (i + 1);
    const x0 = chosen.originX;
    const y0 = chosen.originY;
    const x1 = x0 + (alongX ? chosen.dirLong * runMm : chosen.dirShort * stepWidthMm);
    const y1 = y0 + (alongX ? chosen.dirShort * stepWidthMm : chosen.dirLong * runMm);
    const cxM = mm((x0 + x1) * 0.5);
    const czM = mm((y0 + y1) * 0.5);
    const wM = Math.max(0.05, mm(Math.abs(x1 - x0)));
    const dM = Math.max(0.05, mm(Math.abs(y1 - y0)));
    const hM = Math.max(0.012, stepTopsM[i] - yFloorM);

    const box = new THREE.BoxGeometry(wM, hM, dM);
    box.translate(cxM, yFloorM + hM * 0.5, czM);
    const nonIdx = box.toNonIndexed();
    positions.push(...(nonIdx.getAttribute('position').array as Float32Array));
    normals.push(...(nonIdx.getAttribute('normal').array as Float32Array));
    uvs.push(...(nonIdx.getAttribute('uv').array as Float32Array));
    box.dispose();
    nonIdx.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 为识别为泳池的房间构建完整 3D 水体建筑组合：
 * 1. 浅色石材池沿压顶（带开孔围合）
 * 2. 湛蓝池底微光马赛克池床 + 池内衬壁（暗夜仍呈度假别墅级水下微蓝光，绝不漆黑）
 * 3. 浅色石材三级入水台阶（半淹于水下呈现清透水深层次）
 * 4. 半透湛蓝水体表面（MeshPhysicalMaterial clearcoat 优雅反光 + 柔和流动波纹）
 */
export function buildSwimmingPoolAssembly(room: RoomSpec): PoolWaterRig | null {
  if (room.polygon.length < 3) return null;

  const baseElevM = mm(room.floorElevationMm ?? 0);
  const b = getPolyBounds(room.polygon);
  const minSpan = Math.min(b.spanX, b.spanY);
  const copingMm = clamp(Math.round(minSpan * 0.1), 110, 240);
  const innerPoly = insetPolygonMm(room.polygon, copingMm);

  const outerShape = makeShapeFromPoly(room.polygon);
  const innerHole = new THREE.Path();
  innerPoly.forEach(([x, y], idx) =>
    idx === 0 ? innerHole.moveTo(mm(x), -mm(y)) : innerHole.lineTo(mm(x), -mm(y))
  );
  innerHole.closePath();
  outerShape.holes.push(innerHole);

  const innerShape = makeShapeFromPoly(innerPoly);

  const rippleTex = createPoolRippleTexture();
  const causticTex = createPoolCausticTexture();
  const ownedTextures: THREE.Texture[] = [];
  if (rippleTex) ownedTextures.push(rippleTex);
  if (causticTex) ownedTextures.push(causticTex);

  const copingMat = new THREE.MeshStandardMaterial({
    color: 0xb7b3aa,
    roughness: 0.72,
    metalness: 0.02,
  });

  const basinFloorMat = new THREE.MeshStandardMaterial({
    color: 0x1595c8,
    ...(causticTex ? { map: causticTex, emissiveMap: causticTex } : {}),
    emissive: new THREE.Color(0x169cd4),
    emissiveIntensity: 0.64,
    roughness: 0.36,
    metalness: 0.04,
  });

  const basinWallMat = new THREE.MeshStandardMaterial({
    color: 0x1aa4d6,
    emissive: new THREE.Color(0x148dc2),
    emissiveIntensity: 0.42,
    roughness: 0.32,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const stepMat = new THREE.MeshStandardMaterial({
    color: 0xcfd7dc,
    emissive: new THREE.Color(0x286e8f),
    emissiveIntensity: 0.22,
    roughness: 0.52,
    metalness: 0.03,
  });

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x24b9ea,
    emissive: new THREE.Color(0x0d78ad),
    emissiveIntensity: 0.32,
    roughness: 0.1,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.45,
    ...(rippleTex ? { bumpMap: rippleTex } : {}),
    bumpScale: 0.018,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const group = new THREE.Group();
  group.name = `pool_assembly_${room.id}`;
  group.userData = { roomId: room.id, isSwimmingPool: true, keepUnmerged: true };

  // 1. 浅色石材池沿压顶（从 -55mm 托底至 +40mm 压顶）
  const copingGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: mm(SLAB_THICKNESS_MM) + baseElevM + 0.04,
    bevelEnabled: false,
  });
  const copingMesh = new THREE.Mesh(copingGeo, copingMat);
  copingMesh.rotation.x = -Math.PI / 2;
  copingMesh.position.y = -mm(SLAB_THICKNESS_MM);
  copingMesh.receiveShadow = true;
  copingMesh.castShadow = true;
  copingMesh.name = `pool_coping_${room.id}`;
  copingMesh.userData = { roomId: room.id, poolPart: 'coping', keepUnmerged: true };
  group.add(copingMesh);

  // 2. 下沉式湛蓝微光池底（顶面位于 baseElevM - 32mm，高于底座顶面 -52mm 杜绝穿模）
  const basinDepthM = Math.max(0.012, mm(SLAB_THICKNESS_MM) + baseElevM - 0.032);
  const basinGeo = new THREE.ExtrudeGeometry(innerShape, {
    depth: basinDepthM,
    bevelEnabled: false,
  });
  const basinMesh = new THREE.Mesh(basinGeo, basinFloorMat);
  basinMesh.rotation.x = -Math.PI / 2;
  basinMesh.position.y = -mm(SLAB_THICKNESS_MM);
  basinMesh.receiveShadow = true;
  basinMesh.name = `pool_basin_floor_${room.id}`;
  basinMesh.userData = { roomId: room.id, poolPart: 'basin_floor', keepUnmerged: true };
  group.add(basinMesh);

  // 3. 池内蓝瓷围壁
  const wallsGeo = buildInnerBasinWallsGeometry(innerPoly, baseElevM - 0.032, baseElevM + 0.038);
  const wallsMesh = new THREE.Mesh(wallsGeo, basinWallMat);
  wallsMesh.receiveShadow = true;
  wallsMesh.name = `pool_basin_walls_${room.id}`;
  wallsMesh.userData = { roomId: room.id, poolPart: 'basin_walls', keepUnmerged: true };
  group.add(wallsMesh);

  // 4. 浅色入水三级台阶
  const stepsGeo = buildPoolEntryStepsGeometry(innerPoly, baseElevM);
  if (stepsGeo) {
    const stepsMesh = new THREE.Mesh(stepsGeo, stepMat);
    stepsMesh.receiveShadow = true;
    stepsMesh.castShadow = true;
    stepsMesh.name = `pool_entry_steps_${room.id}`;
    stepsMesh.userData = { roomId: room.id, poolPart: 'entry_steps', keepUnmerged: true };
    group.add(stepsMesh);
  }

  // 5. 半透湛蓝水面（带平滑世界比例 UV，实时驱动波纹与焦散反光）
  const waterGeo = new THREE.ShapeGeometry(innerShape);
  const posAttr = waterGeo.getAttribute('position');
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    uvArr[i * 2] = posAttr.getX(i) * 0.55;
    uvArr[i * 2 + 1] = posAttr.getY(i) * 0.55;
  }
  waterGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = baseElevM + 0.022;
  waterMesh.renderOrder = 3;
  waterMesh.receiveShadow = true;
  waterMesh.name = `pool_water_surface_${room.id}`;
  waterMesh.userData = { roomId: room.id, poolPart: 'water_surface', keepUnmerged: true };
  group.add(waterMesh);

  return {
    roomId: room.id,
    group,
    waterMesh,
    waterMat,
    basinFloorMat,
    basinWallMat,
    copingMat,
    stepMat,
    rippleTex,
    causticTex,
    ownedMaterials: [copingMat, basinFloorMat, basinWallMat, stepMat, waterMat],
    ownedTextures,
  };
}

/** 每帧平滑更新泳池水体波纹、水下蓝光与昼夜反射质感（零每帧分配） */
export function updatePoolWaterRigs(
  rigs: readonly PoolWaterRig[],
  elapsedSec: number,
  theme: StudioTheme,
  poolLightLevels?: ReadonlyMap<string, number>
): void {
  if (rigs.length === 0) return;
  const isNight = theme === 'night';
  const isSunset = theme === 'sunset';
  const shimmer = 0.04 * Math.sin(elapsedSec * 1.55);

  for (let i = 0; i < rigs.length; i++) {
    const rig = rigs[i];
    const lightBoost = poolLightLevels?.get(rig.roomId) ?? (isNight ? 0.65 : 0.25);

    if (rig.rippleTex) {
      rig.rippleTex.offset.set(
        (elapsedSec * 0.024 + i * 0.17) % 1,
        (elapsedSec * 0.017 + i * 0.23) % 1
      );
    }
    if (rig.causticTex) {
      rig.causticTex.offset.set(
        (-elapsedSec * 0.014 + i * 0.11) % 1,
        (elapsedSec * 0.011 + i * 0.19) % 1
      );
    }

    if (isNight) {
      rig.copingMat.color.setHex(0x9b978f);
      rig.waterMat.color.setHex(0x1eb4e6);
      rig.waterMat.emissive.setHex(0x0c7ab3);
      rig.waterMat.emissiveIntensity = 0.24 + lightBoost * 0.24 + shimmer;
      rig.waterMat.opacity = 0.64;
      rig.basinFloorMat.emissiveIntensity = 0.44 + lightBoost * 0.46 + shimmer * 0.8;
      rig.basinWallMat.emissiveIntensity = 0.28 + lightBoost * 0.34;
      rig.stepMat.color.setHex(0xc8d4db);
      rig.stepMat.emissiveIntensity = 0.18 + lightBoost * 0.14;
    } else if (isSunset) {
      rig.copingMat.color.setHex(0xd2c7b8);
      rig.waterMat.color.setHex(0x28bae8);
      rig.waterMat.emissive.setHex(0x117ca8);
      rig.waterMat.emissiveIntensity = 0.18 + lightBoost * 0.12 + shimmer * 0.6;
      rig.waterMat.opacity = 0.68;
      rig.basinFloorMat.emissiveIntensity = 0.28 + lightBoost * 0.2;
      rig.basinWallMat.emissiveIntensity = 0.22;
      rig.stepMat.color.setHex(0xe5dfd4);
      rig.stepMat.emissiveIntensity = 0.1;
    } else {
      rig.copingMat.color.setHex(0xe2ddd4);
      rig.waterMat.color.setHex(0x2ec4f0);
      rig.waterMat.emissive.setHex(0x148cc4);
      rig.waterMat.emissiveIntensity = 0.12 + shimmer * 0.5;
      rig.waterMat.opacity = 0.64;
      rig.basinFloorMat.emissiveIntensity = 0.22;
      rig.basinWallMat.emissiveIntensity = 0.16;
      rig.stepMat.color.setHex(0xedf0f2);
      rig.stepMat.emissiveIntensity = 0.08;
    }
  }
}

export function disposePoolWaterRigs(rigs: PoolWaterRig[]): void {
  for (const rig of rigs) {
    for (const m of rig.ownedMaterials) m.dispose();
    for (const t of rig.ownedTextures) t.dispose();
  }
  rigs.length = 0;
}
