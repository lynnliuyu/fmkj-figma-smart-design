import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WhiteMaterialRole, WhiteModelMaterials } from './types';

export const MM_TO_M = 0.001;

/** 毫米转米 */
export function mm(value: number): number {
  return value * MM_TO_M;
}

/**
 * 将数值限制在 [min, max] 闭区间内。
 * 显式边界契约：
 * - 任意参数为 NaN 时按 IEEE 754 语义返回 NaN（不静默吞掉）；
 * - 常规区间 min <= max：返回落在 [min, max] 内的值（含 ±Infinity）；
 * - 反向区间 min > max：上界优先（Math.min(max, Math.max(min, value))），恒返回 max。
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 标准三次 Hermite 平滑插值（3t² - 2t³），供全引擎各模块统一复用。
 * 显式边界契约：
 * - 任意参数（edge0 / edge1 / x）为 NaN 时严格传播返回 NaN；
 * - 退化区间 edge0 === edge1（且三者非 NaN）：按 Heaviside 阶跃极限返回 x < edge0 ? 0 : 1；
 * - 非退化区间（含极窄区间如 1e-6 与反向区间 edge0 > edge1）：按线性归一化 t = clamp((x - edge0) / (edge1 - edge0), 0, 1) 精确计算，不引入 1e-5 分母截断畸变。
 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Number.isNaN(edge0) || Number.isNaN(edge1) || Number.isNaN(x)) {
    return Number.NaN;
  }
  if (edge1 === edge0) {
    return x < edge0 ? 0 : 1;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface BoxPartOptions {
  /** 宽 X、高 Y、深 Z（单位：mm） */
  w: number;
  h: number;
  d: number;
  /** 部件中心位置（单位：mm） */
  x?: number;
  y?: number;
  z?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges?: boolean;
  subtleEdges?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  edgeThresholdDeg?: number;
  /** 可选自定义圆角半径（mm）；未填时对软体/家具自动应用柔润微倒角 */
  radiusMm?: number;
}

const SOFT_ROUNDED_ROLES = new Set<WhiteMaterialRole>(['furnitureSoft']);

/** 创建白模构件（软体保留柔润圆角，建筑定制柜体/硬质盒体走 12 面 Box 控面提速） */
export function makeBoxPart(opts: BoxPartOptions): THREE.Mesh {
  const role = opts.role ?? 'furniture';
  const minDim = Math.min(opts.w, opts.h, opts.d);

  let radiusMm = opts.radiusMm ?? 0;
  if (opts.radiusMm === undefined && SOFT_ROUNDED_ROLES.has(role) && minDim >= 28) {
    // 沙发、床垫、枕头、软包：保留饱满圆润软包倒角
    radiusMm = Math.min(72, Math.max(8, minDim * 0.34));
  }

  // 安全上限避免圆角超过最小边造成退化面
  const safeRadiusMm = Math.min(radiusMm, minDim * 0.45);
  // 控面铁律：仅在显式大倒角或软体构件启用 1 段微倒角，其余平整柜体/门框/小件走 12 面 BoxGeometry
  const geo: THREE.BufferGeometry =
    safeRadiusMm >= 3
      ? new RoundedBoxGeometry(mm(opts.w), mm(opts.h), mm(opts.d), 1, mm(safeRadiusMm))
      : new THREE.BoxGeometry(mm(opts.w), mm(opts.h), mm(opts.d));

  const mesh = new THREE.Mesh(geo, opts.materials.get(role));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;

  if (opts.edges !== false) {
    addEdgeLines(
      mesh,
      opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine,
      opts.edgeThresholdDeg ?? 28
    );
  }
  return mesh;
}

export interface CylinderPartOptions {
  radiusTop: number;
  radiusBottom?: number;
  height: number;
  radialSegments?: number;
  x?: number;
  y?: number;
  z?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges?: boolean;
  subtleEdges?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** 创建圆润低多边形圆柱/圆台构件（合理控面分段，兼顾顺滑造型与 GPU 性能） */
export function makeCylinderPart(opts: CylinderPartOptions): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(
    mm(opts.radiusTop),
    mm(opts.radiusBottom ?? opts.radiusTop),
    mm(opts.height),
    Math.max(6, Math.min(14, opts.radialSegments ?? 10))
  );
  const mesh = new THREE.Mesh(geo, opts.materials.get(opts.role ?? 'furniture'));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;

  if (opts.edges !== false) {
    addEdgeLines(
      mesh,
      opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine,
      32
    );
  }
  return mesh;
}

/** 为任意 Mesh 附加折边细线（带 userData.isEdgeLine 标记方便全局开关） */
export function addEdgeLines(
  mesh: THREE.Mesh,
  material: THREE.LineBasicMaterial,
  thresholdAngle = 28
): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const line = new THREE.LineSegments(edges, material);
  line.userData.isEdgeLine = true;
  line.renderOrder = 2;
  mesh.add(line);
  return line;
}

/** 快捷辅助：创建 4 条腿 */
export function addFourLegs(
  group: THREE.Group,
  widthMm: number,
  depthMm: number,
  legHeightMm: number,
  legSizeMm: number,
  insetMm: number,
  materials: WhiteModelMaterials,
  opts?: { zOrigin?: 'back' | 'center'; role?: WhiteMaterialRole; round?: boolean }
): void {
  const zOrigin = opts?.zOrigin ?? 'back';
  const xOff = Math.max(0, widthMm / 2 - insetMm - legSizeMm / 2);
  const zFront =
    zOrigin === 'back'
      ? depthMm - insetMm - legSizeMm / 2
      : depthMm / 2 - insetMm - legSizeMm / 2;
  const zBack =
    zOrigin === 'back' ? insetMm + legSizeMm / 2 : -depthMm / 2 + insetMm + legSizeMm / 2;
  const coords: Array<[number, number]> = [
    [-xOff, zBack],
    [xOff, zBack],
    [-xOff, zFront],
    [xOff, zFront],
  ];

  for (const [lx, lz] of coords) {
    if (opts?.round) {
      group.add(
        makeCylinderPart({
          radiusTop: legSizeMm / 2,
          radiusBottom: legSizeMm * 0.42,
          height: legHeightMm,
          radialSegments: 10,
          x: lx,
          y: legHeightMm / 2,
          z: lz,
          role: opts.role ?? 'metal',
          materials,
          subtleEdges: true,
        })
      );
    } else {
      group.add(
        makeBoxPart({
          w: legSizeMm,
          h: legHeightMm,
          d: legSizeMm,
          x: lx,
          y: legHeightMm / 2,
          z: lz,
          role: opts?.role ?? 'woodLight',
          materials,
          subtleEdges: true,
        })
      );
    }
  }
}

/** 释放某个 Three.js Object3D 树下全部几何体 */
export function disposeObjectGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (
      'geometry' in obj &&
      obj.geometry &&
      typeof (obj.geometry as THREE.BufferGeometry).dispose === 'function'
    ) {
      (obj.geometry as THREE.BufferGeometry).dispose();
    }
  });
}

/** 家具模型原生嵌入式灯槽对应的智能灯带分区 */
export type EmbeddedStripZone = 'bed_headboard' | 'cabinet_under' | 'tv_backdrop';

export interface EmbeddedLedChannelOptions {
  /** 灯槽长度（沿局部 X 轴；当 vertical=true 时沿局部 Y 轴，单位 mm） */
  length: number;
  /** 槽体安装中心坐标（mm） */
  x?: number;
  y?: number;
  z?: number;
  /** 是否为竖向内嵌灯槽（如玻璃展柜侧板竖槽、床头背板左右竖槽） */
  vertical?: boolean;
  /** 绕 Y 轴旋转角度（弧度），适用于床架两侧或转角柜侧翼 */
  rotY?: number;
  /** 出光面朝向，使硅胶导光条微露于内嵌铝槽口而无穿模 */
  facing?: 'down' | 'up' | 'front' | 'back';
  /** 铝槽截宽（垂直于长度与出光方向，默认 16mm） */
  channelWidthMm?: number;
  /** 铝槽截厚（沿出光方向，默认 10mm） */
  channelDepthMm?: number;
  /** 绑定的智能灯带分区，供 sceneCompiler 实时同步开关/亮度/色温 */
  zone: EmbeddedStripZone;
  materials: WhiteModelMaterials;
}

/**
 * 为床体、玻璃展柜、玄关柜、餐边柜、端景台、吊柜、镜柜等模型直接内嵌「深灰阳极铝槽 + 乳白硅胶导光灯芯」。
 * 该灯槽属于家具 3D 模型本体的一部分，随家具位置、旋转及 2D⇄3D 形态转换同步运动，并由 sceneCompiler 独立驱动自发光。
 */
export function addEmbeddedLedChannel(
  group: THREE.Group,
  opts: EmbeddedLedChannelOptions
): THREE.Group | null {
  const len = opts.length;
  if (len < 80) return null;

  const isVert = Boolean(opts.vertical);
  const facing = opts.facing ?? (isVert ? 'front' : 'down');
  const chW = opts.channelWidthMm ?? 16;
  const chD = opts.channelDepthMm ?? 10;
  const diffLen = Math.max(40, len - 8);
  const diffW = Math.max(6, chW - 4);
  const diffD = Math.max(5, chD - 2.5);
  const protrude = 2.4;

  const holder = new THREE.Group();
  holder.name = `embedded_led_${opts.zone}`;
  holder.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  if (opts.rotY) holder.rotation.y = opts.rotY;

  let hW: number;
  let hH: number;
  let hD: number;
  let dW: number;
  let dH: number;
  let dD: number;
  let dOffX = 0;
  let dOffY = 0;
  let dOffZ = 0;

  if (isVert) {
    hW = chD;
    hH = len;
    hD = chW;
    dW = diffD;
    dH = diffLen;
    dD = diffW;
    if (facing === 'front') {
      hW = chW;
      hD = chD;
      dW = diffW;
      dD = diffD;
      dOffZ = protrude;
    } else if (facing === 'back') {
      hW = chW;
      hD = chD;
      dW = diffW;
      dD = diffD;
      dOffZ = -protrude;
    } else if (facing === 'up') {
      dOffX = protrude;
    } else {
      dOffX = -protrude;
    }
  } else if (facing === 'front' || facing === 'back') {
    hW = len;
    hH = chW;
    hD = chD;
    dW = diffLen;
    dH = diffW;
    dD = diffD;
    dOffZ = facing === 'front' ? protrude : -protrude;
  } else {
    // 'down' or 'up'
    hW = len;
    hH = chD;
    hD = chW;
    dW = diffLen;
    dH = diffD;
    dD = diffW;
    dOffY = facing === 'up' ? protrude : -protrude;
  }

  const housingGeo = new THREE.BoxGeometry(mm(hW), mm(hH), mm(hD));
  const housingMesh = new THREE.Mesh(housingGeo, opts.materials.get('metal'));
  housingMesh.castShadow = false;
  housingMesh.receiveShadow = false;
  housingMesh.renderOrder = 3;
  housingMesh.userData.isEmbeddedLightHousing = true;
  housingMesh.userData.embeddedStripZone = opts.zone;
  holder.add(housingMesh);

  const diffuserGeo = new THREE.BoxGeometry(mm(dW), mm(dH), mm(dD));
  const diffuserMesh = new THREE.Mesh(diffuserGeo, opts.materials.get('mep'));
  diffuserMesh.position.set(mm(dOffX), mm(dOffY), mm(dOffZ));
  diffuserMesh.castShadow = false;
  diffuserMesh.receiveShadow = false;
  diffuserMesh.renderOrder = 3;
  diffuserMesh.userData.isEmbeddedLightStrip = true;
  diffuserMesh.userData.embeddedStripZone = opts.zone;
  holder.add(diffuserMesh);

  group.add(holder);
  return holder;
}
