import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import { getOpeningDimensions, type WallGeometryInfo } from '../core/placementSolver';
import type {
  CompiledFloorPlan,
  OpeningSpec,
  RoomSpec,
  StudioTheme,
  Vec2Mm,
} from '../core/types';
import { distancePointToPolygonBoundaryMm, isPointInPolygon2D } from './roomContourClamp';
import type { SmartHomeState } from './smartHomeTypes';

export interface SolarBeamContext {
  /** Unit vector pointing FROM scene center TOWARD the sun/moon (world Y >= 0 when above horizon) */
  sunDir: THREE.Vector3;
  /** Elevation angle in degrees (-10..85) */
  elevationDeg: number;
  /** Direct sun/moon beam color hex */
  colorHex: number;
  /** Beam visibility intensity (0..1) */
  intensity: number;
  /** Weather attenuation (1 = clear, ~0.35 = cloudy, ~0.12 = rain/snow) */
  weatherFactor: number;
}

export type SmartInteractiveKind =
  | 'curtain'
  | 'camera'
  | 'lock'
  | 'contact'
  | 'hazard'
  | 'light_strip'
  | 'no_main_light'
  | 'ac_unit'
  | 'floor_heating'
  | 'garage_door'
  | 'ev_charger'
  | 'vehicle';

export interface SelectedSmartDevice {
  kind: SmartInteractiveKind;
  entityId: string;
  segmentName?: string;
  itemId?: string;
}

export type RoomShadowQualityTier = 'auto' | 'high' | 'balanced' | 'lite';

export interface RoomShadowBudget {
  tier: 'high' | 'balanced' | 'lite';
  maxShadowLights: number;
  shadowMapSize: number;
}

export interface SmartEffectsControllerOptions {
  qualityTier?: RoomShadowQualityTier;
  /** 官网展厅极致性能模式：禁用 PointLight 立方体阴影遍、核心大房间池化点光源、跳过永久隐藏的旧版底网/贴花 */
  heroMode?: boolean;
}

/**
 * 全屋无主灯光学统一单一常量配置（Issue #397 项 9）：
 * - 全屋防眩筒灯严格垂直向下（tiltRad = 0），统一 18° 半光束角（36° 全角）与 0.72 柔边羽化；
 * - 磁吸轨道射灯严格垂直向下（tiltRad = 0，彻底消除左右歪斜三角），统一 14° 半光束角（28° 全角）与 0.68 柔边羽化。
 */
export const DOWNLIGHT_BEAM_SPEC = {
  tiltRad: 0,
  halfAngleRad: THREE.MathUtils.degToRad(18),
  penumbra: 0.72,
  apertureTopRadiusM: 0.02,
  poolRadiusFactor: 1.22,
} as const;

export const SPOTLIGHT_BEAM_SPEC = {
  tiltRad: 0,
  halfAngleRad: THREE.MathUtils.degToRad(14),
  penumbra: 0.68,
  apertureTopRadiusM: 0.015,
  poolRadiusFactor: 1.26,
} as const;

/**
 * 3D 动效柔化时长单一常量配置（Issue #397 项 4）：
 * - 灯光与模式渐变 ≥ 1.2s（1.35s easeInOutCubic）
 * - 电动窗帘静音开合 ≥ 3.0s（3.2s easeInOutCubic）
 * - 特效淡入淡出 ≥ 1.2s（1.25s 平滑过渡）
 */
export const LIGHT_TRANSITION_DURATION_SEC = 1.35;
export const CURTAIN_TRANSITION_DURATION_SEC = 3.2;

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface ScalarEaseTrack {
  from: number;
  to: number;
  current: number;
  elapsed: number;
  duration: number;
}

export function createScalarEaseTrack(
  initial = 0,
  duration = LIGHT_TRANSITION_DURATION_SEC
): ScalarEaseTrack {
  return { from: initial, to: initial, current: initial, elapsed: duration, duration };
}

export function stepScalarEaseTrack(
  track: ScalarEaseTrack,
  target: number,
  dtSec: number,
  durationSec: number,
  snapImmediate: boolean
): number {
  if (snapImmediate) {
    track.from = target;
    track.to = target;
    track.current = target;
    track.elapsed = durationSec;
    track.duration = durationSec;
    return target;
  }
  if (Math.abs(target - track.to) > 1e-4) {
    track.from = track.current;
    track.to = target;
    track.elapsed = 0;
    track.duration = Math.max(0.05, durationSec);
  }
  if (track.elapsed < track.duration) {
    track.elapsed = Math.min(track.duration, track.elapsed + Math.max(0, dtSec));
    track.current = track.from + (track.to - track.from) * easeInOutCubic(track.elapsed / track.duration);
  } else {
    track.current = track.to;
  }
  return track.current;
}

/**
 * 解析房间主光源受控阴影池预算：
 * - high：最多 4 盏亮灯主房间同步投射 512² 阴影贴图；
 * - balanced（默认桌面端）：最多 2 盏 × 256²，兼顾单/双房亮灯零跨墙泛光与高帧率；
 * - lite（移动/低核/窄屏）：最多 1 盏 × 256²，防止低端 WebGL GPU 爆显存或掉帧。
 */
export function resolveRoomShadowBudget(
  qualityTier: RoomShadowQualityTier = 'auto'
): RoomShadowBudget {
  const effective: 'high' | 'balanced' | 'lite' = (() => {
    if (qualityTier !== 'auto') return qualityTier;
    if (typeof window === 'undefined') return 'balanced';
    const narrow = window.innerWidth <= 900;
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8;
    const touch =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (narrow || touch || cores <= 4) return 'lite';
    return 'balanced';
  })();

  if (effective === 'high') return { tier: 'high', maxShadowLights: 4, shadowMapSize: 512 };
  if (effective === 'lite') return { tier: 'lite', maxShadowLights: 1, shadowMapSize: 256 };
  return { tier: 'balanced', maxShadowLights: 2, shadowMapSize: 256 };
}

export interface SmartEffectsMorphOptions {
  /**
   * 2D 平面图或 2D→3D 早段暗态：隐藏全部视觉光晕/特效网格并将点光源强度归零，
   * 但保持所有 PointLight 的 .visible 与 .castShadow 不变，杜绝 NUM_POINT_LIGHTS 变动触发 130ms 全场景着色器重编译（#665）
   */
  holdDark?: boolean;
  /**
   * 2D⇄3D 连续升维/降维动画期冻结 PointLight 立方体阴影贴图更新（保持 castShadow 不变），
   * 防止中段每帧执行 6 面立方体阴影重绘引发 33ms 掉帧，动画落稳后自动恢复重烘（#665）
   */
  freezePointLightShadows?: boolean;
}

export interface SmartEffectsController {
  root: THREE.Group;
  update: (
    state: SmartHomeState,
    dtSec: number,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    solar?: SolarBeamContext,
    wifiCoverageVisible?: boolean,
    qualityTier?: RoomShadowQualityTier,
    morphOpts?: SmartEffectsMorphOptions
  ) => void;
  /** 返回所有可在 3D 视口直接点击交互的智能设备实体（窗帘 / 摄像头 / 智能门锁 / 门窗磁 / 烟感水浸 / 暗藏灯带 / 无主灯具） */
  getInteractivePickables: () => THREE.Object3D[];
  /** 根据类型与实体 ID 查找对应的 3D 硬件分组（用于渲染选中框） */
  getDeviceObject: (
    kind: SmartInteractiveKind,
    entityId: string,
    segmentName?: string
  ) => THREE.Object3D | null;
  /** 第一人称室内吊顶模式：微调无主灯磁吸轨道与筒灯垂向高度紧贴 2.678m 吊顶底面，退出时 100% 归零（#667） */
  setFirstPersonCeilingMode?: (active: boolean) => void;
  /** 摄像头巡航期间视锥几何体重建次数（预分配原地更新后严格为 0） */
  getCameraGeoRebuildCount?: () => number;
  dispose: () => void;
}

export const expLerpFactor = (speed: number, dtSec: number): number =>
  1 - Math.exp(-speed * (Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 1) : 0));

export const isWallCutHidden = (
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean => Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

export function makeRoomShape(polygon: readonly Vec2Mm[], ox = 0, oy = 0): THREE.Shape {
  const shape = new THREE.Shape();
  polygon.forEach(([px, py], i) => {
    const lx = mm(px - ox);
    const ly = -mm(py - oy);
    if (i === 0) shape.moveTo(lx, ly);
    else shape.lineTo(lx, ly);
  });
  shape.closePath();
  return shape;
}

export function findRoomAtProbe(
  px: number,
  py: number,
  normal: Vec2Mm,
  wallThickness: number,
  rooms: RoomSpec[]
): RoomSpec | undefined {
  for (const offset of [wallThickness / 2 + 170, wallThickness / 2 + 85]) {
    const tx = px + normal[0] * offset;
    const ty = py + normal[1] * offset;
    for (const room of rooms) {
      if (isPointInPolygon2D(tx, ty, room.polygon)) return room;
    }
  }
  return undefined;
}

export function resolveWallInteriorSide(
  geo: WallGeometryInfo,
  px: number,
  py: number,
  rooms: RoomSpec[],
  boundsCenter: Vec2Mm
): { inwardNormal: Vec2Mm; outwardNormal: Vec2Mm; interiorRoom: RoomSpec | undefined } {
  const rightRoom = findRoomAtProbe(px, py, geo.normalRight, geo.thickness, rooms);
  const leftRoom = findRoomAtProbe(px, py, geo.normalLeft, geo.thickness, rooms);
  const inwardIsRight =
    rightRoom && !leftRoom
      ? true
      : leftRoom && !rightRoom
        ? false
        : (boundsCenter[0] - px) * geo.normalRight[0] + (boundsCenter[1] - py) * geo.normalRight[1] >= 0;
  return {
    inwardNormal: inwardIsRight ? geo.normalRight : geo.normalLeft,
    outwardNormal: inwardIsRight ? geo.normalLeft : geo.normalRight,
    interiorRoom: inwardIsRight ? rightRoom : leftRoom,
  };
}

export function getRoomCeilingHeightMm(room: RoomSpec | undefined, compiled: CompiledFloorPlan): number {
  if (!room) return compiled.standards.architecture.ceilingHeight;
  if (room.ceilingHeight !== undefined) return room.ceilingHeight;
  return room.isWetArea || room.type === 'kitchen' || room.type === 'bathroom'
    ? compiled.standards.architecture.wetAreaCeilingHeight
    : compiled.standards.architecture.ceilingHeight;
}

/** 计算房间质心到多边形最近墙边的内切安全半径（米），严格约束安防雷达波纹不越界溢出屋外 */
export const computeRoomInscribedRadiusM = (centroidMm: Vec2Mm, polygon: readonly Vec2Mm[]): number =>
  polygon.length < 3
    ? 0.72
    : clamp(mm(distancePointToPolygonBoundaryMm(centroidMm[0], centroidMm[1], polygon)) - 0.24, 0.5, 1.32);

export function buildDynamicQuadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return geo;
}

export function setQuadPositions(
  geo: THREE.BufferGeometry,
  p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number,
  p2x: number, p2y: number, p2z: number, p3x: number, p3y: number, p3z: number
): void {
  const attr = geo.getAttribute('position') as THREE.BufferAttribute;
  attr.setXYZ(0, p0x, p0y, p0z);
  attr.setXYZ(1, p1x, p1y, p1z);
  attr.setXYZ(2, p2x, p2y, p2z);
  attr.setXYZ(3, p3x, p3y, p3z);
  attr.needsUpdate = true;
}

/** 按房间真实多边形裁剪地面柔光光池（防止光池越过隔墙溢散到相邻未开灯的暗房） */
export function buildRoomClippedFloorPoolGeometry(
  polygon: Vec2Mm[] | undefined,
  centroidMm: Vec2Mm,
  poolRadiusM: number
): THREE.BufferGeometry {
  if (!polygon || polygon.length < 3) return new THREE.PlaneGeometry(poolRadiusM * 2, poolRadiusM * 2);
  const geo = new THREE.ShapeGeometry(makeRoomShape(polygon, centroidMm[0], centroidMm[1]));
  const pos = geo.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  const invSpan = 1 / Math.max(0.2, poolRadiusM * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = 0.5 + pos.getX(i) * invSpan;
    uvs[i * 2 + 1] = 0.5 + pos.getY(i) * invSpan;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

export interface DynamicStaticBatch {
  signature: string | number;
  active: boolean;
  group: THREE.Group | null;
  sources: THREE.Mesh[];
  geos: THREE.BufferGeometry[];
}

export const createDynamicStaticBatch = (): DynamicStaticBatch => ({
  signature: '',
  active: false,
  group: null,
  sources: [],
  geos: [],
});

export function clearDynamicStaticBatch(batch: DynamicStaticBatch, parent: THREE.Object3D): void {
  if (batch.active) {
    for (const m of batch.sources) m.layers.set(0);
    batch.active = false;
  }
  if (batch.group) {
    parent.remove(batch.group);
    batch.group = null;
  }
  for (const g of batch.geos) g.dispose();
  batch.geos = [];
  batch.sources = [];
  batch.signature = '';
}

export function syncDynamicStaticBatch(
  batch: DynamicStaticBatch,
  parent: THREE.Object3D,
  shouldEnable: boolean,
  signature: string | number,
  collectSources: () => THREE.Mesh[]
): void {
  if (!shouldEnable) {
    if (batch.active) {
      for (const m of batch.sources) m.layers.set(0);
      if (batch.group) batch.group.visible = false;
      batch.active = false;
    }
    return;
  }
  if (batch.group && batch.signature === signature) {
    if (!batch.active) {
      for (const m of batch.sources) m.layers.set(2);
      batch.group.visible = true;
      batch.active = true;
    }
    return;
  }
  clearDynamicStaticBatch(batch, parent);
  const candidates = collectSources();
  if (candidates.length < 2) return;
  const builtBatch = buildNonDestructiveMergedBatch(candidates, parent);
  if (builtBatch.batchedSources.length < 2) {
    for (const g of builtBatch.createdGeometries) g.dispose();
    return;
  }
  batch.group = builtBatch.group;
  batch.sources = builtBatch.batchedSources;
  batch.geos = builtBatch.createdGeometries;
  batch.signature = signature;
  for (const m of batch.sources) m.layers.set(2);
  parent.add(batch.group);
  batch.active = true;
}

export function collectMeshesFromRoots(
  roots: Iterable<THREE.Object3D>,
  predicate: (mesh: THREE.Mesh, rootObj: THREE.Object3D) => boolean
): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const r of roots) {
    if (!r.visible) continue;
    r.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.visible && predicate(obj, r)) out.push(obj);
    });
  }
  return out;
}

export const noRaycast = () => {};

export interface SmartFxBuilders {
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture | null>(t: T) => T;
  fxBasicMat: (
    color: number,
    opacity: number,
    opts?: {
      map?: THREE.Texture | null;
      blending?: THREE.Blending;
      side?: THREE.Side;
      poly?: number;
      toneMapped?: boolean;
      depthTest?: boolean;
    }
  ) => THREE.MeshBasicMaterial;
  fxStdMat: (
    color: number,
    roughness: number,
    metalness: number,
    extra?: THREE.MeshStandardMaterialParameters
  ) => THREE.MeshStandardMaterial;
  invisibleHitMat: THREE.MeshBasicMaterial;
  makeSmartGroup: (
    name: string,
    deviceKind: SmartInteractiveKind,
    entityId: string,
    pos?: [number, number, number],
    rotY?: number,
    extraData?: Record<string, unknown>
  ) => THREE.Group;
  fxMesh: (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number],
    opts?: {
      rotX?: number; rotY?: number; rotZ?: number; name?: string;
      skipRaycast?: boolean; untrackGeo?: boolean; visible?: boolean;
      layer?: number; castShadow?: boolean; receiveShadow?: boolean;
      frustumCulled?: boolean; userData?: Record<string, unknown>;
    }
  ) => THREE.Mesh;
  computeWallFreeSpans: (
    wallId: string,
    wallLen: number,
    margin: number,
    pad: number,
    filter?: (o: OpeningSpec, dim: ReturnType<typeof getOpeningDimensions>) => boolean
  ) => Array<[number, number]>;
  replaceWithMergedMeshes: (
    meshes: THREE.Mesh[],
    host: THREE.Object3D,
    opts?: { singleOnly?: boolean; hideMerged?: boolean }
  ) => THREE.Mesh[] | null;
  disposeTracked: () => void;
}

export function createSmartFxBuilders(
  openingsByWall: Map<string, OpeningSpec[]>,
  standards: CompiledFloorPlan['standards']
): SmartFxBuilders {
  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) trackedTexs.push(t);
    return t;
  };
  const fxBasicMat: SmartFxBuilders['fxBasicMat'] = (color, opacity, opts) =>
    trackMat(
      new THREE.MeshBasicMaterial({
        ...(opts?.map ? { map: opts.map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(opts?.blending !== undefined ? { blending: opts.blending } : {}),
        ...(opts?.side !== undefined ? { side: opts.side } : {}),
        ...(opts?.toneMapped !== undefined ? { toneMapped: opts.toneMapped } : {}),
        ...(opts?.depthTest !== undefined ? { depthTest: opts.depthTest } : {}),
        ...(opts?.poly !== undefined
          ? { polygonOffset: true, polygonOffsetFactor: opts.poly, polygonOffsetUnits: opts.poly }
          : {}),
      })
    );
  const fxStdMat: SmartFxBuilders['fxStdMat'] = (color, roughness, metalness, extra) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const invisibleHitMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const makeSmartGroup: SmartFxBuilders['makeSmartGroup'] = (
    name,
    deviceKind,
    entityId,
    pos,
    rotY,
    extraData
  ) => {
    const g = new THREE.Group();
    g.name = name;
    if (pos) g.position.set(pos[0], pos[1], pos[2]);
    if (rotY !== undefined) g.rotation.y = rotY;
    g.userData = { selectableType: 'smart_device', deviceKind, entityId, ...extraData };
    return g;
  };
  const fxMesh: SmartFxBuilders['fxMesh'] = (parent, geo, mat, renderOrder, pos, opts) => {
    const mesh = new THREE.Mesh(opts?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotX) mesh.rotation.x = opts.rotX;
    if (opts?.rotY) mesh.rotation.y = opts.rotY;
    if (opts?.rotZ) mesh.rotation.z = opts.rotZ;
    if (opts?.name) mesh.name = opts.name;
    if (opts?.skipRaycast) mesh.raycast = noRaycast;
    if (opts?.visible === false) mesh.visible = false;
    if (opts?.layer !== undefined) mesh.layers.set(opts.layer);
    if (opts?.castShadow !== undefined) mesh.castShadow = opts.castShadow;
    if (opts?.receiveShadow !== undefined) mesh.receiveShadow = opts.receiveShadow;
    if (opts?.frustumCulled !== undefined) mesh.frustumCulled = opts.frustumCulled;
    if (opts?.userData) mesh.userData = opts.userData;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };
  const computeWallFreeSpans: SmartFxBuilders['computeWallFreeSpans'] = (
    wallId,
    wallLen,
    margin,
    pad,
    filter
  ) => {
    const blocked = (openingsByWall.get(wallId) ?? [])
      .map((o) => ({ o, dim: getOpeningDimensions(o, standards) }))
      .filter((x) => !filter || filter(x.o, x.dim))
      .map((x): [number, number] => [
        Math.max(0, x.o.offsetAlongWall - x.dim.width / 2 - pad),
        Math.min(wallLen, x.o.offsetAlongWall + x.dim.width / 2 + pad),
      ])
      .sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [b0, b1] of blocked) {
      const last = merged[merged.length - 1];
      if (last && b0 <= last[1]) last[1] = Math.max(last[1], b1);
      else merged.push([b0, b1]);
    }
    const spans: Array<[number, number]> = [];
    let cur = margin;
    const endLim = Math.max(margin, wallLen - margin);
    for (const [b0, b1] of merged) {
      if (b0 > cur) spans.push([cur, Math.min(b0, endLim)]);
      cur = Math.max(cur, b1);
    }
    if (cur < endLim) spans.push([cur, endLim]);
    return spans;
  };
  const replaceWithMergedMeshes: SmartFxBuilders['replaceWithMergedMeshes'] = (meshes, host, opts) => {
    if (meshes.length < 2) return null;
    const batch = buildNonDestructiveMergedBatch(meshes, host);
    const created = [...batch.group.children].filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    if (created.length === 0 || (opts?.singleOnly && created.length !== 1)) {
      for (const g of batch.createdGeometries) g.dispose();
      return null;
    }
    for (const g of batch.createdGeometries) trackGeo(g);
    for (const m of batch.batchedSources) m.parent?.remove(m);
    for (const ch of created) {
      if (opts?.hideMerged) ch.visible = false;
      host.add(ch);
    }
    return created;
  };
  const disposeTracked = () => {
    trackedGeos.forEach((g) => g.dispose());
    trackedMats.forEach((m) => m.dispose());
    trackedTexs.forEach((t) => t.dispose());
    trackedGeos.length = trackedMats.length = trackedTexs.length = 0;
  };

  return {
    trackGeo,
    trackMat,
    trackTex,
    fxBasicMat,
    fxStdMat,
    invisibleHitMat,
    makeSmartGroup,
    fxMesh,
    computeWallFreeSpans,
    replaceWithMergedMeshes,
    disposeTracked,
  };
}
