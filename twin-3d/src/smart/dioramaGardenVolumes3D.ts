import * as THREE from 'three';
import { clamp } from '../core/geometryUtils';
import {
  createCourtyardBollardGeometry,
  createModelTreeCanopyGeometry,
  createModelTreeTrunkGeometry,
} from './dioramaGardenModels';
import {
  BOLLARD_FRAG,
  BOLLARD_HALO_FRAG,
  BOLLARD_HALO_VERT,
  BOLLARD_VERT,
  GARDEN_TERRACE_FRAG,
  GARDEN_TERRACE_VERT,
  GARDEN_WATER_FRAG,
  GARDEN_WATER_VERT,
  MODEL_TREE_CANOPY_FRAG,
  MODEL_TREE_CANOPY_VERT,
  MODEL_TREE_TRUNK_FRAG,
  MODEL_TREE_TRUNK_VERT,
} from './dioramaGardenShaders';
import type { PhysicalSolarLighting } from './solarLighting';

export interface GardenDioramaBoundsInput {
  centerX: number;
  centerZ: number;
  pedestalHalfW: number;
  pedestalHalfD: number;
  pedestalSpanM: number;
  courtyardWidthM: number;
  scaleRadiusM: number;
  groundY: number;
}

export interface GardenObstacleSummary {
  kind: 'tree' | 'hedge' | 'wall' | 'bollard';
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  height: number;
}

export interface GardenVolumesUpdateParams {
  solar: PhysicalSolarLighting;
  dayWeight: number;
  sunsetWeight: number;
  nightWeight: number;
  nightFactor: number;
  reveal: number;
  weatherDim: number;
  elapsedSec: number;
  centerX: number;
  centerZ: number;
  visible: boolean;
}

export interface GardenDioramaVolumesController {
  root: THREE.Group;
  terraceLayerCount: number;
  treeCount: number;
  bollardCount: number;
  hasMirrorPool: boolean;
  gardenObstaclesM: ReadonlyArray<GardenObstacleSummary>;
  update: (params: GardenVolumesUpdateParams) => void;
  dispose: () => void;
}

interface PoolRect {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  copingW: number;
}

interface TreePlacement {
  localX: number;
  localZ: number;
  baseY: number;
  scaleH: number;
  scaleR: number;
  rotY: number;
  toneSeed: number;
  rNorm: number;
}

interface BollardPlacement {
  localX: number;
  localZ: number;
  baseY: number;
  rNorm: number;
}

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** 计算与任意户型自适应匹配的微下沉镜面水池矩形（位于西侧 -X 景观带，绝不侵入底座与主屋入口） */
export function computeGardenMirrorPoolRect(bounds: GardenDioramaBoundsInput): PoolRect {
  const courtyardHalfW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const courtyardHalfD = bounds.pedestalHalfD + bounds.courtyardWidthM;
  const halfW = clamp(bounds.pedestalSpanM * 0.145, 1.8, 3.1);
  const halfD = clamp(courtyardHalfD * 0.56, 3.4, 7.6);
  const gapFromCourtyard = 1.05;
  return {
    cx: -(courtyardHalfW + gapFromCourtyard + halfW),
    cz: -bounds.pedestalHalfD * 0.08,
    halfW,
    halfD,
    copingW: 0.28,
  };
}

/** 构造圆角矩形 2D Shape/Path（用于在 ExtrudeGeometry 中精确挖出中庭与镜面水池） */
function buildRoundedRectPoints(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  radius: number,
  segmentsPerCorner = 4
): THREE.Vector2[] {
  const r = Math.min(radius, halfW * 0.45, halfD * 0.45);
  const pts: THREE.Vector2[] = [];
  const corners: Array<[number, number, number]> = [
    [cx + halfW - r, cz + halfD - r, 0],
    [cx - halfW + r, cz + halfD - r, Math.PI * 0.5],
    [cx - halfW + r, cz - halfD + r, Math.PI],
    [cx + halfW - r, cz - halfD + r, Math.PI * 1.5],
  ];
  for (const [kx, kz, startA] of corners) {
    for (let i = 0; i <= segmentsPerCorner; i++) {
      const a = startA + (i / segmentsPerCorner) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(kx + Math.cos(a) * r, kz + Math.sin(a) * r));
    }
  }
  return pts;
}

/**
 * 构造有机流线型建筑等高线台地轮廓点（极坐标平滑谐波曲线，模拟手工裁切千层石灰华/原木建筑沙盘等高线）：
 * 在 (-Z 北侧、-X 西侧、+X/-Z 东北侧) 饱满延展，在镜头正前东南侧 (+X, +Z) 自然收敛低缓，永不挡前景视线。
 */
function buildContourBlobShape(
  centerX: number,
  centerZ: number,
  radiusX: number,
  radiusZ: number,
  phaseSeed: number,
  segments = 56
): THREE.Shape {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const mod =
      1.0 +
      0.095 * Math.sin(theta * 2.0 + phaseSeed) +
      0.065 * Math.cos(theta * 3.0 - phaseSeed * 1.4) +
      0.03 * Math.sin(theta * 5.0 + phaseSeed * 0.7);
    const x = centerX + Math.cos(theta) * radiusX * mod;
    const z = centerZ + Math.sin(theta) * radiusZ * mod;
    pts.push(new THREE.Vector2(x, -z));
  }
  // Ensure outer contour is strictly counter-clockwise for Three.js ExtrudeGeometry
  if (THREE.ShapeUtils.isClockWise(pts)) {
    pts.reverse();
  }
  return new THREE.Shape(pts);
}

function makeHolePath(pts: THREE.Vector2[]): THREE.Path {
  const copy = pts.map((pt) => new THREE.Vector2(pt.x, -pt.y));
  // Holes must be strictly clockwise in Three.js Shape2D
  if (!THREE.ShapeUtils.isClockWise(copy)) {
    copy.reverse();
  }
  return new THREE.Path(copy);
}

/**
 * 合并多段带自定义 aTierMeta（x=层号 0..1 或 -1=水池压顶，y=rNorm）的 BufferGeometry 为单 Draw Call！
 */
function mergeTerraceGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; tierCode: number }>,
  scaleRadiusM: number
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  const nonIndexedParts: Array<{ pos: Float32Array; norm: Float32Array; tierCode: number; count: number }> = [];

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    g.computeVertexNormals();
    const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    nonIndexedParts.push({
      pos: new Float32Array(posAttr.array as Float32Array),
      norm: new Float32Array(normAttr.array as Float32Array),
      tierCode: part.tierCode,
      count: posAttr.count,
    });
    totalVerts += posAttr.count;
    totalIndices += posAttr.count;
    if (g !== part.geo) g.dispose();
    part.geo.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const tierMeta = new Float32Array(totalVerts * 2);

  let offset = 0;
  const safeR = Math.max(scaleRadiusM, 14);
  for (const p of nonIndexedParts) {
    positions.set(p.pos, offset * 3);
    normals.set(p.norm, offset * 3);
    for (let i = 0; i < p.count; i++) {
      const vx = p.pos[i * 3];
      const vz = p.pos[i * 3 + 2];
      const rNorm = clamp(Math.hypot(vx, vz) / safeR, 0, 1);
      tierMeta[(offset + i) * 2] = p.tierCode;
      tierMeta[(offset + i) * 2 + 1] = rNorm;
    }
    offset += p.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('aTierMeta', new THREE.BufferAttribute(tierMeta, 2));
  merged.setDrawRange(0, totalIndices);
  return merged;
}

interface TerraceContourSpec {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  phase: number;
  baseY: number;
  height: number;
  tierCode: number;
  cutCourtyard?: boolean;
  cutPool?: boolean;
}

/** 构造 4 层真 3D 阶梯等高线地形台地规格（完全基于任意项目 bounds 自适应，零洞口跨界自交） */
function computeTerraceContourSpecs(bounds: GardenDioramaBoundsInput): TerraceContourSpec[] {
  const chW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const chD = bounds.pedestalHalfD + bounds.courtyardWidthM;
  const span = bounds.pedestalSpanM;
  const pool = computeGardenMirrorPoolRect(bounds);
  const poolWestEdge = pool.cx - pool.halfW - pool.copingW;

  // 严格保证仅 Layer 0 挖空中庭与水池（中庭与水池 100% 严格落于 Layer 0 内部），
  // Layer 1~3 紧贴中庭与水池外围安全退距优雅拾级而上，呈现清晰可辨的千层雕塑石灰华等高线山脊！
  const nRz1 = span * 0.56;
  const nRz2 = span * 0.46;
  const nRz3 = span * 0.34;
  const wRx1 = span * 0.54;
  const wRx2 = span * 0.4;
  const neRx1 = span * 0.48;
  const neRz1 = span * 0.52;

  return [
    // Layer 0：围绕中庭与水池外延展开的宽大首层地形基座，厚 0.16m
    {
      cx: -span * 0.24,
      cz: -span * 0.24,
      rx: Math.abs(poolWestEdge) + span * 0.96,
      rz: chD + span * 1.08,
      phase: 0.45,
      baseY: 0,
      height: 0.16,
      tierCode: 0.0,
      cutCourtyard: true,
      cutPool: true,
    },
    // Layer 1-North：北侧景墙后第一级阶梯等高线台地（y: 0.16 -> 0.40m）
    {
      cx: -span * 0.14,
      cz: -(chD + 0.52 + nRz1 * 1.15),
      rx: chW + span * 0.84,
      rz: nRz1,
      phase: 1.35,
      baseY: 0.16,
      height: 0.24,
      tierCode: 0.33,
    },
    // Layer 1-West：镜面水池西岸环抱台地（将水池衬托为微下沉镜面水院，y: 0.16 -> 0.40m）
    {
      cx: poolWestEdge - 0.48 - wRx1 * 1.15,
      cz: pool.cz - span * 0.1,
      rx: wRx1,
      rz: chD + span * 0.64,
      phase: 2.15,
      baseY: 0.16,
      height: 0.24,
      tierCode: 0.33,
    },
    // Layer 1-NE：东北肩部台地（平衡右侧建筑天际线，严守客厅南侧留白，y: 0.16 -> 0.40m）
    {
      cx: chW + 0.65 + neRx1 * 1.15,
      cz: -(chD * 0.3 + neRz1 * 0.64),
      rx: neRx1,
      rz: neRz1,
      phase: 0.92,
      baseY: 0.16,
      height: 0.24,
      tierCode: 0.33,
    },
    // Layer 2-NW：西北与正北第二级高定等高线台地（y: 0.40 -> 0.68m）
    {
      cx: -span * 0.42,
      cz: -(chD + 1.85 + nRz2 * 1.16),
      rx: chW + span * 0.6,
      rz: nRz2,
      phase: 2.85,
      baseY: 0.4,
      height: 0.28,
      tierCode: 0.66,
    },
    // Layer 2-West：水池西岸二级台地（y: 0.40 -> 0.66m）
    {
      cx: poolWestEdge - 1.75 - wRx2 * 1.16,
      cz: pool.cz - span * 0.22,
      rx: wRx2,
      rz: chD + span * 0.42,
      phase: 1.82,
      baseY: 0.4,
      height: 0.26,
      tierCode: 0.66,
    },
    // Layer 3-Crest：最外圈西北雕塑微岭顶层（y: 0.68 -> 0.98m，依然远低于主屋 2.8m 墙高与视线）
    {
      cx: -span * 0.64,
      cz: -(chD + 3.25 + nRz3 * 1.18),
      rx: span * 0.8,
      rz: nRz3,
      phase: 3.6,
      baseY: 0.68,
      height: 0.3,
      tierCode: 1.0,
    },
  ];
}

/** 精确查询点 (localX, localZ) 在 3D 阶梯台地上的表面标高（确保每棵建筑模型树 100% 稳稳落地、绝不悬空穿插） */
function sampleTerraceHeightAt(
  localX: number,
  localZ: number,
  specs: readonly TerraceContourSpec[],
  bounds: GardenDioramaBoundsInput,
  pool: PoolRect
): number {
  const chW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const chD = bounds.pedestalHalfD + bounds.courtyardWidthM;
  if (Math.abs(localX) < chW + 0.15 && Math.abs(localZ) < chD + 0.15) return 0;
  if (
    Math.abs(localX - pool.cx) < pool.halfW + pool.copingW + 0.15 &&
    Math.abs(localZ - pool.cz) < pool.halfD + pool.copingW + 0.15
  ) {
    return 0;
  }
  let maxTop = 0;
  for (const s of specs) {
    const dx = localX - s.cx;
    const dz = localZ - s.cz;
    const theta = Math.atan2(dz, dx);
    const mod =
      1.0 +
      0.095 * Math.sin(theta * 2.0 + s.phase) +
      0.065 * Math.cos(theta * 3.0 - s.phase * 1.4) +
      0.03 * Math.sin(theta * 5.0 + s.phase * 0.7);
    const norm = Math.hypot(dx / (s.rx * mod), dz / (s.rz * mod));
    if (norm <= 0.96) {
      maxTop = Math.max(maxTop, s.baseY + s.height);
    }
  }
  return maxTop;
}

/** 构造 1 Draw Call 合并的 4 层 3D 阶梯等高线台地 + 镜面水池立体石材压顶沿 */
function createSteppedTerracesGeometry(bounds: GardenDioramaBoundsInput): {
  geometry: THREE.BufferGeometry;
  specs: TerraceContourSpec[];
  pool: PoolRect;
} {
  const specs = computeTerraceContourSpecs(bounds);
  const pool = computeGardenMirrorPoolRect(bounds);
  const chW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const chD = bounds.pedestalHalfD + bounds.courtyardWidthM;

  const parts: Array<{ geo: THREE.BufferGeometry; tierCode: number }> = [];

  for (const spec of specs) {
    const shape = buildContourBlobShape(spec.cx, spec.cz, spec.rx, spec.rz, spec.phase, 52);

    if (spec.cutCourtyard) {
      const holePts = buildRoundedRectPoints(0, 0, chW + 0.04, chD + 0.04, 0.3, 4);
      shape.holes.push(makeHolePath(holePts));
    }
    if (spec.cutPool) {
      const poolHolePts = buildRoundedRectPoints(
        pool.cx,
        pool.cz,
        pool.halfW + pool.copingW * 0.85,
        pool.halfD + pool.copingW * 0.85,
        0.22,
        3
      );
      shape.holes.push(makeHolePath(poolHolePts));
    }

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: spec.height,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.024,
      bevelSegments: 1,
      curveSegments: 12,
    });
    // ExtrudeGeometry 默认沿 +Z 拉伸，绕 X 轴旋转 -90° 后严格沿 +Y 向上抬起，底面齐平 spec.baseY
    extrude.rotateX(-Math.PI / 2);
    extrude.translate(0, spec.baseY, 0);
    parts.push({ geo: extrude, tierCode: spec.tierCode });
  }

  // 镜面景观水池立体石材压顶围边（宽 28cm，高 0.16m，带微倒角，与台地合并为同一 Draw Call）
  const copingOuterRaw = buildRoundedRectPoints(
    pool.cx,
    pool.cz,
    pool.halfW + pool.copingW,
    pool.halfD + pool.copingW,
    0.26,
    4
  ).map((pt) => new THREE.Vector2(pt.x, -pt.y));
  if (THREE.ShapeUtils.isClockWise(copingOuterRaw)) copingOuterRaw.reverse();
  const copingShape = new THREE.Shape(copingOuterRaw);
  const copingInnerPts = buildRoundedRectPoints(pool.cx, pool.cz, pool.halfW, pool.halfD, 0.16, 4);
  copingShape.holes.push(makeHolePath(copingInnerPts));

  const copingGeo = new THREE.ExtrudeGeometry(copingShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.016,
    bevelSegments: 1,
  });
  copingGeo.rotateX(-Math.PI / 2);
  copingGeo.translate(0, 0, 0);
  parts.push({ geo: copingGeo, tierCode: -1.0 });

  const geometry = mergeTerraceGeometries(parts, bounds.scaleRadiusM);
  return { geometry, specs, pool };
}

/** 生成 32–42 棵建筑模型风树阵与 14–18 盏庭院暖金地灯（严格避开中庭、水池与前向主镜头走廊） */
function generateGardenLandscapeLayout(
  bounds: GardenDioramaBoundsInput,
  specs: readonly TerraceContourSpec[],
  pool: PoolRect
): {
  trees: TreePlacement[];
  bollards: BollardPlacement[];
} {
  const chW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const chD = bounds.pedestalHalfD + bounds.courtyardWidthM;
  const span = bounds.pedestalSpanM;
  const safeR = Math.max(bounds.scaleRadiusM, 14);

  // 5 组有机景观树群锚点（环抱水池西岸、西北等高线台地、正北后花园、东北侧台地、西南微景角）
  const groves: Array<{ cx: number; cz: number; count: number; spreadX: number; spreadZ: number; hMin: number; hMax: number }> = [
    // 1. 镜面水池西岸与西北岸背景林带（从 3/4 主视角一眼可见的黄金构图区）
    { cx: pool.cx - pool.halfW - 2.3, cz: pool.cz - 0.6, count: 9, spreadX: 2.2, spreadZ: pool.halfD * 1.1, hMin: 1.65, hMax: 2.65 },
    // 2. 西北高地主树群（落在 2~3 层阶梯台地上，形成建筑沙盘后景层次）
    { cx: -(chW * 0.58 + span * 0.22), cz: -(chD + span * 0.34), count: 9, spreadX: span * 0.38, spreadZ: span * 0.28, hMin: 1.85, hMax: 2.85 },
    // 3. 正北后庭园树群
    { cx: span * 0.14, cz: -(chD + span * 0.36), count: 8, spreadX: span * 0.42, spreadZ: span * 0.24, hMin: 1.55, hMax: 2.55 },
    // 4. 东北侧翼点景林带（平衡右侧构图，绝不遮挡南侧客厅落地窗）
    { cx: chW + span * 0.3, cz: -(chD * 0.42 + span * 0.18), count: 7, spreadX: span * 0.24, spreadZ: span * 0.36, hMin: 1.45, hMax: 2.35 },
    // 5. 水池南端微景低矮雕塑树组（点缀左下角，严格低矮不挡车库）
    { cx: pool.cx - 0.6, cz: pool.cz + pool.halfD + 2.2, count: 4, spreadX: 2.2, spreadZ: 1.6, hMin: 1.25, hMax: 1.85 },
  ];

  const trees: TreePlacement[] = [];
  const minTreeSpacing = clamp(span * 0.085, 0.95, 1.45);
  let seedIdx = 1;

  for (const grove of groves) {
    let placedInGrove = 0;
    const maxAttempts = grove.count * 3;
    for (let i = 0; i < maxAttempts && placedInGrove < grove.count; i++) {
      const a = hash2(seedIdx * 3.1, i * 7.3 + grove.cx);
      const b = hash2(seedIdx * 5.7, i * 11.1 + grove.cz);
      const c = hash2(seedIdx * 9.3, i * 4.7);
      seedIdx++;

      const angle = a * Math.PI * 2;
      const rad = 0.22 + Math.sqrt(b) * 0.88;
      const lx = grove.cx + Math.cos(angle) * grove.spreadX * rad;
      const lz = grove.cz + Math.sin(angle) * grove.spreadZ * rad;

      // 严禁侵入中庭安全圈与镜面水池
      if (Math.abs(lx) < chW + 0.95 && Math.abs(lz) < chD + 0.95) continue;
      if (
        Math.abs(lx - pool.cx) < pool.halfW + pool.copingW + 0.75 &&
        Math.abs(lz - pool.cz) < pool.halfD + pool.copingW + 0.75
      ) {
        continue;
      }
      // 严禁侵入默认东南主镜头前向视野走廊
      if (lx > -chW * 0.1 && lz > chD * 0.82) continue;

      // 与已有树保持最小间距防重叠
      let tooClose = false;
      for (const prev of trees) {
        if (Math.hypot(lx - prev.localX, lz - prev.localZ) < minTreeSpacing) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const baseY = sampleTerraceHeightAt(lx, lz, specs, bounds, pool);
      const scaleH = grove.hMin + c * (grove.hMax - grove.hMin);
      const scaleR = scaleH * (0.88 + a * 0.26);
      trees.push({
        localX: lx,
        localZ: lz,
        baseY,
        scaleH,
        scaleR,
        rotY: b * Math.PI * 2,
        toneSeed: a,
        rNorm: clamp(Math.hypot(lx, lz) / safeR, 0, 1),
      });
      placedInGrove++;
    }
  }

  // 沿莱姆石庭院边缘 + 镜面水池漫步道布置 16 盏 3000K 暖金庭院柱状地灯
  const bollards: BollardPlacement[] = [];
  const pushBollard = (bx: number, bz: number, y = 0) => {
    bollards.push({
      localX: bx,
      localZ: bz,
      baseY: y,
      rNorm: clamp(Math.hypot(bx, bz) / safeR, 0, 1),
    });
  };

  // 四角 + 南北/东西庭院石材收边（12 盏）
  const bxEdge = chW - 0.14;
  const bzEdge = chD - 0.14;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushBollard(sx * bxEdge, sz * bzEdge, 0);
    }
  }
  pushBollard(0, bzEdge, 0);
  pushBollard(0, -bzEdge, 0);
  pushBollard(-bxEdge, 0, 0);
  pushBollard(bxEdge, 0, 0);
  pushBollard(-bxEdge * 0.52, bzEdge, 0);
  pushBollard(bxEdge * 0.52, bzEdge, 0);
  pushBollard(-bxEdge * 0.52, -bzEdge, 0);
  pushBollard(bxEdge * 0.52, -bzEdge, 0);

  // 镜面水池东岸漫步道（4 盏，夜里在水面映出点点金色倒影！）
  const poolWalkX = pool.cx + pool.halfW + pool.copingW + 0.18;
  for (let i = 0; i < 4; i++) {
    const t = (i / 3) * 2 - 1;
    pushBollard(poolWalkX, pool.cz + t * (pool.halfD - 0.55), 0);
  }

  return { trees, bollards };
}

/**
 * 创建园林沙盘真 3D 物理立体雕塑群（5 DC 白天 / 6 DC 夜晚）：
 * - 1 DC：4 层真实厚度的 3D 莫兰迪石灰华阶梯等高线台地 + 水池石材压顶沿（合并几何）；
 * - 1 DC：微下沉镜面景观水池（Fresnel 天光/太阳/夜晚 3000K 暖光倒影波纹）；
 * - 2 DC：建筑设计院模型风白模树阵（InstancedMesh 纤细青铜树干 + 多球聚合哑光磨砂树冠）；
 * - 1–2 DC：16 盏 3000K 暖金庭院柱状地灯 + 夜晚/黄昏柔和地面暖光晕。
 */
export function createGardenDioramaVolumes(bounds: GardenDioramaBoundsInput): GardenDioramaVolumesController {
  const root = new THREE.Group();
  root.name = 'diorama_garden_volumes';
  root.position.set(bounds.centerX, bounds.groundY, bounds.centerZ);
  root.visible = false;

  // 1. True 3D Stepped Topographic Contour Terraces + Pool Coping (1 Merged Mesh = 1 DC)
  const { geometry: terraceGeo, specs, pool } = createSteppedTerracesGeometry(bounds);
  const terraceMat = new THREE.ShaderMaterial({
    vertexShader: GARDEN_TERRACE_VERT,
    fragmentShader: GARDEN_TERRACE_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uFogColor: { value: new THREE.Color(0x0b1218) },
      uPedestalHalfXZ: { value: new THREE.Vector2(bounds.pedestalHalfW, bounds.pedestalHalfD) },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uNightFactor: { value: 1 },
      uReveal: { value: 0 },
      uWeatherDim: { value: 1 },
    },
  });
  const terraceMesh = new THREE.Mesh(terraceGeo, terraceMat);
  terraceMesh.name = 'diorama_garden_stepped_terraces';
  terraceMesh.frustumCulled = false;
  terraceMesh.raycast = () => {};
  root.add(terraceMesh);

  // 2. Recessed Mirror Reflecting Water Pool (1 Mesh = 1 DC)
  const waterGeo = new THREE.PlaneGeometry(pool.halfW * 2, pool.halfD * 2);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: GARDEN_WATER_VERT,
    fragmentShader: GARDEN_WATER_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x05070d) },
      uHorizonColor: { value: new THREE.Color(0x15233b) },
      uHaloColor: { value: new THREE.Color(0x263b5c) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uReveal: { value: 0 },
      uTime: { value: 0 },
    },
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'diorama_garden_mirror_pool';
  waterMesh.position.set(pool.cx, 0.085, pool.cz);
  waterMesh.frustumCulled = false;
  waterMesh.raycast = () => {};
  root.add(waterMesh);

  // 3. Handcrafted Architectural Model Trees (2 InstancedMeshes = 2 DC)
  const { trees, bollards } = generateGardenLandscapeLayout(bounds, specs, pool);
  const treeCount = trees.length;
  const treeMetaArr = new Float32Array(Math.max(treeCount, 1) * 2);
  for (let i = 0; i < treeCount; i++) {
    treeMetaArr[i * 2] = trees[i].toneSeed;
    treeMetaArr[i * 2 + 1] = trees[i].rNorm;
  }

  const trunkGeo = createModelTreeTrunkGeometry();
  trunkGeo.setAttribute('aTreeMeta', new THREE.InstancedBufferAttribute(treeMetaArr, 2));
  const trunkMat = new THREE.ShaderMaterial({
    vertexShader: MODEL_TREE_TRUNK_VERT,
    fragmentShader: MODEL_TREE_TRUNK_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uFogColor: { value: new THREE.Color(0x0b1218) },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uReveal: { value: 0 },
    },
  });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(treeCount, 1));
  trunkMesh.name = 'diorama_garden_tree_trunks';
  trunkMesh.count = treeCount;
  trunkMesh.frustumCulled = false;
  trunkMesh.raycast = () => {};

  const canopyGeo = createModelTreeCanopyGeometry();
  canopyGeo.setAttribute('aTreeMeta', new THREE.InstancedBufferAttribute(new Float32Array(treeMetaArr), 2));
  const canopyMat = new THREE.ShaderMaterial({
    vertexShader: MODEL_TREE_CANOPY_VERT,
    fragmentShader: MODEL_TREE_CANOPY_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uFogColor: { value: new THREE.Color(0x0b1218) },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uReveal: { value: 0 },
      uWeatherDim: { value: 1 },
    },
  });
  const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, Math.max(treeCount, 1));
  canopyMesh.name = 'diorama_garden_tree_canopies';
  canopyMesh.count = treeCount;
  canopyMesh.frustumCulled = false;
  canopyMesh.raycast = () => {};

  const dummy = new THREE.Object3D();
  const obstacles: GardenObstacleSummary[] = [];

  for (let i = 0; i < treeCount; i++) {
    const tr = trees[i];
    dummy.position.set(tr.localX, tr.baseY, tr.localZ);
    dummy.rotation.set(0, tr.rotY, 0);
    dummy.scale.set(tr.scaleR, tr.scaleH, tr.scaleR);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    canopyMesh.setMatrixAt(i, dummy.matrix);
    obstacles.push({
      kind: 'tree',
      x: bounds.centerX + tr.localX,
      z: bounds.centerZ + tr.localZ,
      halfW: tr.scaleR * 0.42,
      halfD: tr.scaleR * 0.42,
      height: tr.scaleH * 1.15,
    });
  }
  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  root.add(trunkMesh, canopyMesh);

  // 4. 3000K Courtyard Bollard Lights (1 DC) + Dusk/Night Warm Ground Halos (1 DC when lit, 0 DC day)
  const bollardCount = bollards.length;
  const bollardRNormArr = new Float32Array(Math.max(bollardCount, 1));
  for (let i = 0; i < bollardCount; i++) {
    bollardRNormArr[i] = bollards[i].rNorm;
  }

  const bollardGeo = createCourtyardBollardGeometry();
  bollardGeo.setAttribute('aRNorm', new THREE.InstancedBufferAttribute(bollardRNormArr, 1));
  const bollardMat = new THREE.ShaderMaterial({
    vertexShader: BOLLARD_VERT,
    fragmentShader: BOLLARD_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uDuskOrNight: { value: 1 },
      uReveal: { value: 0 },
    },
  });
  const bollardMesh = new THREE.InstancedMesh(bollardGeo, bollardMat, Math.max(bollardCount, 1));
  bollardMesh.name = 'diorama_garden_bollards';
  bollardMesh.count = bollardCount;
  bollardMesh.frustumCulled = false;
  bollardMesh.raycast = () => {};

  const haloGeo = new THREE.PlaneGeometry(2.0, 2.0);
  haloGeo.rotateX(-Math.PI / 2);
  haloGeo.setAttribute('aRNorm', new THREE.InstancedBufferAttribute(new Float32Array(bollardRNormArr), 1));
  const haloMat = new THREE.ShaderMaterial({
    vertexShader: BOLLARD_HALO_VERT,
    fragmentShader: BOLLARD_HALO_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uGlowStrength: { value: 0.32 },
      uReveal: { value: 0 },
      uGlowColor: { value: new THREE.Color(0xffcc78) },
    },
  });
  const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, Math.max(bollardCount, 1));
  haloMesh.name = 'diorama_garden_bollard_halos';
  haloMesh.count = bollardCount;
  haloMesh.frustumCulled = false;
  haloMesh.raycast = () => {};
  haloMesh.renderOrder = -10;

  for (let i = 0; i < bollardCount; i++) {
    const b = bollards[i];
    dummy.position.set(b.localX, b.baseY, b.localZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.localX, b.baseY + 0.018, b.localZ);
    dummy.updateMatrix();
    haloMesh.setMatrixAt(i, dummy.matrix);

    obstacles.push({
      kind: 'bollard',
      x: bounds.centerX + b.localX,
      z: bounds.centerZ + b.localZ,
      halfW: 0.06,
      halfD: 0.06,
      height: 0.52,
    });
  }
  bollardMesh.instanceMatrix.needsUpdate = true;
  haloMesh.instanceMatrix.needsUpdate = true;
  root.add(bollardMesh, haloMesh);

  const scratchFog = new THREE.Color();
  let disposed = false;

  const update: GardenDioramaVolumesController['update'] = (params) => {
    if (disposed) return;
    const active = params.visible && params.reveal > 0.01;
    root.visible = active;
    if (!active) return;

    root.position.set(params.centerX, bounds.groundY, params.centerZ);

    // 2D->3D 入场平滑浮现升起
    const lift = 0.08 + 0.92 * params.reveal;
    terraceMesh.scale.set(1, lift, 1);
    trunkMesh.scale.set(1, lift, 1);
    canopyMesh.scale.set(1, lift, 1);
    bollardMesh.scale.set(1, lift, 1);

    scratchFog.copy(params.solar.backdropFloorColor).lerp(params.solar.backdropHorizonColor, 0.36);

    terraceMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
    terraceMat.uniforms.uFogColor.value.copy(scratchFog);
    terraceMat.uniforms.uDayWeight.value = params.dayWeight;
    terraceMat.uniforms.uSunsetWeight.value = params.sunsetWeight;
    terraceMat.uniforms.uNightWeight.value = params.nightWeight;
    terraceMat.uniforms.uNightFactor.value = params.nightFactor;
    terraceMat.uniforms.uReveal.value = params.reveal;
    terraceMat.uniforms.uWeatherDim.value = params.weatherDim;

    waterMat.uniforms.uZenithColor.value.copy(params.solar.backdropZenithColor);
    waterMat.uniforms.uHorizonColor.value.copy(params.solar.backdropHorizonColor);
    waterMat.uniforms.uHaloColor.value.copy(params.solar.backdropHaloColor);
    waterMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
    waterMat.uniforms.uDayWeight.value = params.dayWeight;
    waterMat.uniforms.uSunsetWeight.value = params.sunsetWeight;
    waterMat.uniforms.uNightWeight.value = params.nightWeight;
    waterMat.uniforms.uReveal.value = params.reveal;
    waterMat.uniforms.uTime.value = Number.isFinite(params.elapsedSec) ? params.elapsedSec : 0;

    trunkMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
    trunkMat.uniforms.uFogColor.value.copy(scratchFog);
    trunkMat.uniforms.uDayWeight.value = params.dayWeight;
    trunkMat.uniforms.uSunsetWeight.value = params.sunsetWeight;
    trunkMat.uniforms.uNightWeight.value = params.nightWeight;
    trunkMat.uniforms.uReveal.value = params.reveal;

    canopyMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
    canopyMat.uniforms.uFogColor.value.copy(scratchFog);
    canopyMat.uniforms.uDayWeight.value = params.dayWeight;
    canopyMat.uniforms.uSunsetWeight.value = params.sunsetWeight;
    canopyMat.uniforms.uNightWeight.value = params.nightWeight;
    canopyMat.uniforms.uReveal.value = params.reveal;
    canopyMat.uniforms.uWeatherDim.value = params.weatherDim;

    const duskOrNight = clamp(params.nightWeight + params.sunsetWeight * 0.65, 0, 1);
    bollardMat.uniforms.uDuskOrNight.value = duskOrNight;
    bollardMat.uniforms.uReveal.value = params.reveal;

    const showHalos = duskOrNight > 0.08;
    haloMesh.visible = showHalos;
    if (showHalos) {
      const breathe = 0.94 + 0.06 * Math.sin(params.elapsedSec * 1.25);
      haloMat.uniforms.uGlowStrength.value = 0.32 * duskOrNight * breathe;
      haloMat.uniforms.uReveal.value = params.reveal;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    terraceGeo.dispose();
    terraceMat.dispose();
    waterGeo.dispose();
    waterMat.dispose();
    trunkGeo.dispose();
    trunkMat.dispose();
    canopyGeo.dispose();
    canopyMat.dispose();
    bollardGeo.dispose();
    bollardMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    root.clear();
  };

  return {
    root,
    terraceLayerCount: 4,
    treeCount,
    bollardCount,
    hasMirrorPool: true,
    gardenObstaclesM: obstacles,
    update,
    dispose,
  };
}
