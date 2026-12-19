import * as THREE from 'three';
import { EXTERNAL_BLENDER_PACK_URL_PREFIX } from './assetCatalogConfig';
import { mm } from './geometryUtils';
import type { DimensionsMm, PivotY, PivotZ, ResolvedItem } from './types';

export interface MepGlbAssetMapping {
  url: string;
  sourceForwardRotationDeg?: number;
  /** Pitch around X when ceiling-mounted (e.g. +90° turns a +Z wall-facing GLB into -Y downward). */
  ceilingPitchXDeg?: number;
  preserveAspect?: boolean;
  /** Optional physical millimeter override so 2:1 panels / sensors keep authentic proportions. */
  fixedSizeMm?: Partial<DimensionsMm>;
  /** Minimum depth along local Z (mm) so real hardware thickness matches spec and occludes legacy 2D decals. */
  minDepthMm?: number;
  /** Clamp height (mm) for ceiling fixtures (e.g. recessed spotlight deep cup). */
  clampHeightMm?: [number, number];
  /** Clamp depth (mm) for slim tracks/fixtures. */
  clampDepthMm?: [number, number];
  /** For recessed ceiling fixtures (e.g. deep-cup spotlight / BGM speaker / bath heater), mm of decorative trim exposed below ceilingY while the heatsink/back-can embeds upward into the ceiling slab. */
  recessTrimExposeMm?: number;
  doubleSided?: boolean;
}

const HW_PREFIX = './models/hardware/';
const ext = (id: string) => `${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`;
const hw = (id: string) => `${HW_PREFIX}${id}.glb`;

/**
 * Issue #705: 真实项目 MEP 智能硬件 DeepSeek / Blender 精模映射表（GPU Instancing 专用）。
 * 保持与家具 `GLB_ASSET_OVERRIDES` (71 款) 独立，不破坏既有总库断言，全部指向离线本地路径（0 外链）。
 */
export const MEP_GLB_ASSET_OVERRIDES: Readonly<Record<string, MepGlbAssetMapping>> = {
  // 墙面智能开关：单/双开 → Aqara D1 哑光雪岩白；三/四开 → Aqara H1 Pro 星空灰 AG 磨砂玻璃
  switch_single: { url: hw('aqara_switch_d1_2g'), minDepthMm: 11.2 },
  switch_double: { url: hw('aqara_switch_d1_2g'), minDepthMm: 11.2 },
  switch_triple: { url: hw('aqara_switch_h1_pro'), minDepthMm: 11.2 },
  switch_quad: { url: hw('aqara_switch_h1_pro'), minDepthMm: 11.2 },

  // 智能中控智慧屏：10" 与通用中控屏 → Aqara S1 Plus；4" 86 智慧屏 → Aqara S1E
  smart_panel_10: { url: hw('aqara_panel_s1_plus'), minDepthMm: 16.0 },
  smart_control_panel: {
    url: hw('aqara_panel_s1_plus'),
    // 保持 2:1 S1 Plus 真实宽屏比例 (220×110×14.5mm)，宽/高与默认程序化拾取壳 (220×12×110mm) 对齐，厚 14.5mm 完整遮蔽程序化屏幕贴片 (z=12.65mm)
    fixedSizeMm: { width: 220, height: 110, depth: 14.5 },
  },
  smart_panel_4: { url: hw('aqara_switch_s1e'), minDepthMm: 13.2 },

  // 暖通三合一智控彩屏面板
  vrf_thermostat: { url: ext('vrf_thermostat_s3'), minDepthMm: 13.0 },

  // 毫米波人体存在传感器：吸顶时 +90° 俯仰使雷达面与微光 LED 垂直朝下 (-Y)；壁装时平贴墙面 (+Z)
  sensor_motion: {
    url: ext('aqara_fp2_sensor'),
    ceilingPitchXDeg: 90,
    fixedSizeMm: { width: 65, depth: 65, height: 42 },
  },
  sensor_presence: {
    url: ext('aqara_fp2_sensor'),
    ceilingPitchXDeg: 90,
    fixedSizeMm: { width: 65, depth: 65, height: 42 },
  },

  // 无主灯防眩深杯嵌入式筒/射灯（仅露出 5.5–6.5mm 装饰面环与防眩收口，上方散热铝杯嵌入吊顶内部，绝不悬空垂挂）
  downlight_fixture: { url: ext('recessed_anti_glare_spotlight'), clampHeightMm: [46, 56], recessTrimExposeMm: 5.5 },
  spotlight_fixture: { url: ext('recessed_anti_glare_spotlight'), clampHeightMm: [54, 68], recessTrimExposeMm: 6.5 },

  // 预埋式磁吸轨道灯套装（顶面严丝合缝贴 ceilingY）
  track_light_bar: { url: ext('magnetic_track_light_kit'), clampHeightMm: [60, 72], clampDepthMm: [44, 52] },

  // 静音电动窗帘电机（锁定真实圆柱比例，避免被拉伸为方盒）
  curtain_motor: { url: hw('smart_curtain_motor'), preserveAspect: true },

  // 轨道插座 / 蜂窝吊顶风暖浴霸 / 吸顶 BGM 喇叭（按需外置；后壳嵌入吊顶，仅露出面板/磁吸网罩）
  smart_rail_socket: { url: ext('smart_rail_socket'), minDepthMm: 22.0 },
  bathroom_heater_ceiling: { url: ext('bathroom_heater_ceiling'), recessTrimExposeMm: 12 },
  ceiling_bgm_speaker: { url: ext('ceiling_bgm_speaker'), recessTrimExposeMm: 10 },
};

export interface PendingMepGlbInstance {
  resolved: ResolvedItem;
  holder: THREE.Group;
  proceduralModel: THREE.Group;
  mapping: MepGlbAssetMapping;
}

export interface MepGlbInstancingStats {
  pendingInstances: number;
  mountedInstances: number;
  uniqueUrlsRequested: number;
  uniqueUrlsLoaded: number;
  failedUrls: number;
  instancedMeshCount: number;
  activeVisibleInstances: number;
}

export interface MepGlbInstancerController {
  root: THREE.Group;
  readyPromise: Promise<void>;
  setMorphVisible: (visible: boolean) => void;
  syncVisibility: () => void;
  getStats: () => MepGlbInstancingStats;
  dispose: () => void;
}

const NO_RAYCAST = () => {};

interface PrototypeSubPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  ownsGeometry: boolean;
  isEmissiveOrGlass: boolean;
}

interface UrlInstanceEntry {
  holder: THREE.Group;
  proceduralModel: THREE.Group;
  resolved: ResolvedItem;
  localMatrix: THREE.Matrix4;
  localAlignedBox: THREE.Box3;
}

interface UrlInstancedBatch {
  url: string;
  entries: UrlInstanceEntry[];
  meshes: THREE.InstancedMesh[];
  lastVisibilitySignature: string;
  activeCount: number;
}

function isNearIdentityMatrix(m: THREE.Matrix4): boolean {
  const e = m.elements;
  return (
    Math.abs(e[0] - 1) < 1e-5 && Math.abs(e[5] - 1) < 1e-5 && Math.abs(e[10] - 1) < 1e-5 && Math.abs(e[15] - 1) < 1e-5 &&
    Math.abs(e[1]) < 1e-5 && Math.abs(e[2]) < 1e-5 && Math.abs(e[3]) < 1e-5 &&
    Math.abs(e[4]) < 1e-5 && Math.abs(e[6]) < 1e-5 && Math.abs(e[7]) < 1e-5 &&
    Math.abs(e[8]) < 1e-5 && Math.abs(e[9]) < 1e-5 && Math.abs(e[11]) < 1e-5 &&
    Math.abs(e[12]) < 1e-5 && Math.abs(e[13]) < 1e-5 && Math.abs(e[14]) < 1e-5
  );
}

/**
 * 调校 MEP 精模原生 PBR 材质：
 * 1) 将 `KHR_materials_transmission` 盖板玻璃转为轻量透明 Clearcoat 玻璃（避免 Three.js 每帧触发整场二次 transmission render pass 导致 DC 翻倍）；
 * 2) 完整保留屏幕自发光贴图、LED 指示灯、Cycles AO 通道与金属/磨砂玻璃质地；
 * 3) 提升微弱环境反射权重，确保暗夜与日光场景下金属倒角与玻璃面板均有清晰高光层次。
 */
export function tuneMepHardwareMaterial(
  rawMat: THREE.Material,
  doubleSided?: boolean
): { material: THREE.Material; isEmissiveOrGlass: boolean } {
  const cloned = rawMat.clone();
  let isEmissiveOrGlass = false;

  if (cloned instanceof THREE.MeshPhysicalMaterial && cloned.transmission > 0.01) {
    cloned.transmission = 0;
    cloned.thickness = 0;
    cloned.transparent = true;
    cloned.opacity = 0.14;
    cloned.depthWrite = false;
    cloned.roughness = 0.04;
    cloned.metalness = 0.08;
    cloned.clearcoat = 1.0;
    cloned.clearcoatRoughness = 0.03;
    cloned.envMapIntensity = 1.45;
    cloned.side = doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    cloned.userData.mepHardwarePreservedPbr = true;
    cloned.userData.mepTransmissionFlattened = true;
    cloned.needsUpdate = true;
    return { material: cloned, isEmissiveOrGlass: true };
  }

  if (cloned instanceof THREE.MeshStandardMaterial) {
    if (cloned.map) cloned.map.colorSpace = THREE.SRGBColorSpace;
    if (cloned.emissiveMap) cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    const emissiveLum = cloned.emissive.r * 0.2126 + cloned.emissive.g * 0.7152 + cloned.emissive.b * 0.0722;
    const isEmissive = Boolean(cloned.emissiveMap) || (emissiveLum > 0.05 && (cloned.emissiveIntensity ?? 1) > 0.15);
    if (isEmissive) {
      isEmissiveOrGlass = true;
      cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity ?? 1.0, 1.0);
    } else if (cloned.transparent) {
      isEmissiveOrGlass = true;
    }
    cloned.envMapIntensity = Math.max(cloned.envMapIntensity ?? 0.9, isEmissive ? 0.65 : 0.95);
    if (doubleSided !== undefined) cloned.side = doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    cloned.userData.mepHardwarePreservedPbr = true;
    cloned.needsUpdate = true;
  }

  return { material: cloned, isEmissiveOrGlass };
}

function extractPrototypeSubParts(
  rawScene: THREE.Group,
  doubleSided?: boolean
): { parts: PrototypeSubPart[]; rawBox: THREE.Box3; ownedGeos: THREE.BufferGeometry[]; ownedMats: THREE.Material[] } {
  rawScene.updateMatrixWorld(true);
  const invRoot = rawScene.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();
  const rawBox = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const parts: PrototypeSubPart[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  rawScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    relMatrix.multiplyMatrices(invRoot, obj.matrixWorld);
    let geo = obj.geometry;
    let ownsGeometry = false;
    if (!isNearIdentityMatrix(relMatrix)) {
      geo = obj.geometry.clone();
      geo.applyMatrix4(relMatrix);
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      ownedGeos.push(geo);
      ownsGeometry = true;
    } else if (!geo.boundingBox) {
      geo.computeBoundingBox();
    }
    if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
      tmpBox.copy(geo.boundingBox);
      rawBox.union(tmpBox);
    }

    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!rawMat) return;
    const tuned = tuneMepHardwareMaterial(rawMat, doubleSided);
    ownedMats.push(tuned.material);
    parts.push({
      geometry: geo,
      material: tuned.material,
      ownsGeometry,
      isEmissiveOrGlass: tuned.isEmissiveOrGlass,
    });
  });

  return { parts, rawBox, ownedGeos, ownedMats };
}

function computeOrientedBox(rawBox: THREE.Box3, orientMatrix: THREE.Matrix4): THREE.Box3 {
  const out = new THREE.Box3();
  const corner = new THREE.Vector3();
  const xs = [rawBox.min.x, rawBox.max.x];
  const ys = [rawBox.min.y, rawBox.max.y];
  const zs = [rawBox.min.z, rawBox.max.z];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        corner.set(x, y, z).applyMatrix4(orientMatrix);
        out.expandByPoint(corner);
      }
    }
  }
  return out;
}

export function resolveMepTargetDimensionsMm(
  resolved: ResolvedItem,
  mapping: MepGlbAssetMapping
): DimensionsMm {
  const isCeiling = resolved.asset.mountType === 'ceiling';
  let width = mapping.fixedSizeMm?.width ?? resolved.size.width;
  let height = mapping.fixedSizeMm?.height ?? resolved.size.height;
  let depth = mapping.fixedSizeMm?.depth ?? resolved.size.depth;

  // 若壁装且 fixedSizeMm 是按吸顶口径提供（例如 FP2 65×65×42），保持壁装宽度×高度=65×65、厚度=42
  if (!isCeiling && mapping.ceilingPitchXDeg && mapping.fixedSizeMm?.width && mapping.fixedSizeMm?.height) {
    const wallFaceH = mapping.fixedSizeMm.depth ?? mapping.fixedSizeMm.width;
    const wallDepth = mapping.fixedSizeMm.height;
    height = wallFaceH;
    depth = wallDepth;
  }

  if (mapping.minDepthMm !== undefined) depth = Math.max(depth, mapping.minDepthMm);
  if (mapping.clampHeightMm) height = Math.max(mapping.clampHeightMm[0], Math.min(mapping.clampHeightMm[1], height));
  if (mapping.clampDepthMm) depth = Math.max(mapping.clampDepthMm[0], Math.min(mapping.clampDepthMm[1], depth));
  return { width, height, depth };
}

export function computeMepAlignedLocalTransform(
  rawProtoBox: THREE.Box3,
  targetSizeMm: DimensionsMm,
  pivotY: PivotY,
  pivotZ: PivotZ,
  opts: { pitchXDeg?: number; forwardRotYDeg?: number; preserveAspect?: boolean; recessTrimExposeMm?: number }
): { localMatrix: THREE.Matrix4; localAlignedBox: THREE.Box3 } {
  const orientMatrix = new THREE.Matrix4();
  if (opts.forwardRotYDeg) orientMatrix.multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(opts.forwardRotYDeg)));
  if (opts.pitchXDeg) orientMatrix.multiply(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(opts.pitchXDeg)));

  const orientedBox = computeOrientedBox(rawProtoBox, orientMatrix);
  const orientedSize = orientedBox.getSize(new THREE.Vector3());
  const orientedCenter = orientedBox.getCenter(new THREE.Vector3());

  const tw = mm(targetSizeMm.width);
  const th = mm(targetSizeMm.height);
  const td = mm(targetSizeMm.depth);

  let sx = orientedSize.x > 1e-5 ? tw / orientedSize.x : 1;
  let sy = orientedSize.y > 1e-5 ? th / orientedSize.y : 1;
  let sz = orientedSize.z > 1e-5 ? td / orientedSize.z : 1;
  if (opts.preserveAspect) {
    const u = Math.min(sx, sy, sz);
    sx = u;
    sy = u;
    sz = u;
  }

  const sMinX = orientedBox.min.x * sx;
  const sMaxX = orientedBox.max.x * sx;
  const sCenterX = orientedCenter.x * sx;
  const sMinY = orientedBox.min.y * sy;
  const sMaxY = orientedBox.max.y * sy;
  const sCenterY = orientedCenter.y * sy;
  const sMinZ = orientedBox.min.z * sz;
  const sMaxZ = orientedBox.max.z * sz;
  const sCenterZ = orientedCenter.z * sz;

  const tx = -sCenterX;
  const ty = pivotY === 'center'
    ? -sCenterY
    : pivotY === 'top'
      ? (opts.recessTrimExposeMm !== undefined ? -sMinY - mm(opts.recessTrimExposeMm) : -sMaxY)
      : -sMinY;
  const tz = pivotZ === 'back' ? -sMinZ : -sCenterZ;

  const localMatrix = new THREE.Matrix4()
    .makeTranslation(tx, ty, tz)
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz))
    .multiply(orientMatrix);

  const localAlignedBox = new THREE.Box3(
    new THREE.Vector3(sMinX + tx, sMinY + ty, sMinZ + tz),
    new THREE.Vector3(sMaxX + tx, sMaxY + ty, sMaxZ + tz)
  );
  return { localMatrix, localAlignedBox };
}

function alignPickProxyToBox(proceduralModel: THREE.Group, targetBox: THREE.Box3): void {
  if (targetBox.isEmpty()) return;
  const parent = proceduralModel.parent;
  if (parent) parent.updateMatrixWorld(true);
  else proceduralModel.updateMatrixWorld(true);
  const invParent = parent ? parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const procLocalBox = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const relMat = new THREE.Matrix4();
  proceduralModel.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    if (!obj.geometry.boundingBox || obj.geometry.boundingBox.isEmpty()) return;
    relMat.multiplyMatrices(invParent, obj.matrixWorld);
    tmpBox.copy(obj.geometry.boundingBox).applyMatrix4(relMat);
    procLocalBox.union(tmpBox);
  });
  if (procLocalBox.isEmpty()) return;
  const procSize = procLocalBox.getSize(new THREE.Vector3());
  const targetSize = targetBox.getSize(new THREE.Vector3());
  if (procSize.x < 1e-4 || procSize.y < 1e-4 || procSize.z < 1e-4) return;
  if (
    Math.abs(targetSize.x - procSize.x) <= 0.004 &&
    Math.abs(targetSize.y - procSize.y) <= 0.004 &&
    Math.abs(targetSize.z - procSize.z) <= 0.004
  ) {
    return;
  }
  const sx = targetSize.x / procSize.x;
  const sy = targetSize.y / procSize.y;
  const sz = targetSize.z / procSize.z;
  const procCenter = procLocalBox.getCenter(new THREE.Vector3());
  const targetCenter = targetBox.getCenter(new THREE.Vector3());
  proceduralModel.scale.set(
    proceduralModel.scale.x * sx,
    proceduralModel.scale.y * sy,
    proceduralModel.scale.z * sz
  );
  proceduralModel.position.set(
    targetCenter.x - (procCenter.x - proceduralModel.position.x) * sx,
    targetCenter.y - (procCenter.y - proceduralModel.position.y) * sy,
    targetCenter.z - (procCenter.z - proceduralModel.position.z) * sz
  );
  proceduralModel.updateMatrix();
  proceduralModel.updateMatrixWorld(true);
}

function demoteProceduralToPickProxyLayer(proceduralModel: THREE.Group, alignToBox?: THREE.Box3): void {
  if (alignToBox) alignPickProxyToBox(proceduralModel, alignToBox);
  proceduralModel.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.layers.set(2);
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.userData.keepUnmerged = true;
      obj.userData.mepInstancedPickProxy = true;
    } else if (obj.userData?.isEdgeLine) {
      obj.layers.set(2);
      obj.visible = false;
      obj.userData.mepInstancedPickProxy = true;
    }
  });
}

export function createMepGlbInstancer(
  pendingInstances: readonly PendingMepGlbInstance[],
  loadPrototype: (url: string, onProgress?: (loadedBytes: number, totalBytes: number) => void) => Promise<THREE.Group>,
  callbacks?: {
    initialMorphVisible?: boolean;
    onUrlProgress?: (urlIndex: number, loadedBytes: number, totalBytes: number) => void;
    onBatchMounted?: (info: {
      url: string;
      mountedCount: number;
      instancedMeshCount: number;
      fromCache: boolean;
      firstEntry: { itemId: string; assetId: string; holder: THREE.Group };
    }) => void;
    onUrlFailed?: (url: string, instanceCount: number) => void;
    isUrlCached?: (url: string) => boolean;
  }
): MepGlbInstancerController {
  const root = new THREE.Group();
  root.name = 'mep_glb_instanced_root';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const batches: UrlInstancedBatch[] = [];
  let disposed = false;
  let morphVisible = callbacks?.initialMorphVisible ?? true;
  let uniqueUrlsLoaded = 0;
  let failedUrls = 0;
  let mountedInstances = 0;

  // Group all MEP instances strictly by GLB URL so e.g. downlight_fixture + spotlight_fixture share 1 prototype & 2 InstancedMeshes.
  const byUrl = new Map<string, PendingMepGlbInstance[]>();
  for (const inst of pendingInstances) {
    let list = byUrl.get(inst.mapping.url);
    if (!list) {
      list = [];
      byUrl.set(inst.mapping.url, list);
    }
    list.push(inst);
  }

  const tmpHolderQuat = new THREE.Quaternion();
  const tmpHolderMatrix = new THREE.Matrix4();
  const tmpInstanceMatrix = new THREE.Matrix4();
  const MORPH_SCALE_VISIBLE_EPS = 0.05;

  const isHolderShown = (holder: THREE.Group): boolean =>
    morphVisible &&
    holder.visible &&
    holder.userData?.hideRecessedCanInOverview !== true &&
    holder.scale.x > MORPH_SCALE_VISIBLE_EPS &&
    holder.scale.y > MORPH_SCALE_VISIBLE_EPS &&
    holder.scale.z > MORPH_SCALE_VISIBLE_EPS;

  const syncBatchVisibility = (batch: UrlInstancedBatch) => {
    if (!morphVisible) {
      if (batch.lastVisibilitySignature === '__morph_hidden__') return;
      batch.lastVisibilitySignature = '__morph_hidden__';
      batch.activeCount = 0;
      for (const mesh of batch.meshes) {
        mesh.count = 0;
        mesh.visible = false;
      }
      return;
    }

    let sig = '';
    for (let i = 0; i < batch.entries.length; i++) {
      const h = batch.entries[i].holder;
      if (!isHolderShown(h)) {
        sig += '0;';
      } else {
        // Quantize scale & Y offset so steady-state 3D calls hit signature cache with 0 matrix work,
        // while 2D/Hero morph pop-in frames smoothly update every instance transform.
        const isUnitScale =
          Math.abs(h.scale.x - 1) < 1e-3 && Math.abs(h.scale.y - 1) < 1e-3 && Math.abs(h.scale.z - 1) < 1e-3;
        sig += isUnitScale
          ? `1,${Math.round(h.position.y * 1000)};`
          : `s,${Math.round(h.scale.x * 1000)},${Math.round(h.scale.y * 1000)},${Math.round(h.scale.z * 1000)},${Math.round(h.position.y * 1000)};`;
      }
    }
    if (sig === batch.lastVisibilitySignature) return;
    batch.lastVisibilitySignature = sig;

    let activeCount = 0;
    for (let i = 0; i < batch.entries.length; i++) {
      const entry = batch.entries[i];
      const h = entry.holder;
      if (!isHolderShown(h)) continue;
      tmpHolderQuat.setFromEuler(h.rotation);
      tmpHolderMatrix.compose(h.position, tmpHolderQuat, h.scale);
      tmpInstanceMatrix.multiplyMatrices(tmpHolderMatrix, entry.localMatrix);
      for (const mesh of batch.meshes) {
        mesh.setMatrixAt(activeCount, tmpInstanceMatrix);
      }
      activeCount += 1;
    }
    batch.activeCount = activeCount;
    for (const mesh of batch.meshes) {
      mesh.count = activeCount;
      mesh.visible = activeCount > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const syncVisibility = () => {
    if (disposed) return;
    root.visible = morphVisible;
    for (const batch of batches) syncBatchVisibility(batch);
  };

  const setMorphVisible = (visible: boolean) => {
    if (disposed) return;
    morphVisible = visible;
    syncVisibility();
  };

  const urlEntries = Array.from(byUrl.entries());
  const readyPromise = Promise.all(
    urlEntries.map(([url, list], urlIdx) => {
      const fromCache = callbacks?.isUrlCached?.(url) ?? false;
      return loadPrototype(url, (loaded, total) => callbacks?.onUrlProgress?.(urlIdx, loaded, total))
        .then((rawScene) => {
          if (disposed) return;
          const doubleSided = list.some((i) => i.mapping.doubleSided === true) ? true : undefined;
          const extracted = extractPrototypeSubParts(rawScene, doubleSided);
          if (extracted.parts.length === 0 || extracted.rawBox.isEmpty()) {
            for (const g of extracted.ownedGeos) g.dispose();
            for (const m of extracted.ownedMats) m.dispose();
            failedUrls += 1;
            callbacks?.onUrlFailed?.(url, list.length);
            return;
          }

          ownedGeos.push(...extracted.ownedGeos);
          ownedMats.push(...extracted.ownedMats);

          const batchEntries: UrlInstanceEntry[] = [];

          for (const inst of list) {
            const { resolved, holder, proceduralModel, mapping } = inst;
            const targetDimsMm = resolveMepTargetDimensionsMm(resolved, mapping);
            const pitchXDeg = resolved.asset.mountType === 'ceiling' ? mapping.ceilingPitchXDeg ?? 0 : 0;
            const { localMatrix, localAlignedBox } = computeMepAlignedLocalTransform(
              extracted.rawBox,
              targetDimsMm,
              resolved.asset.pivotY,
              resolved.asset.pivotZ,
              {
                pitchXDeg,
                forwardRotYDeg: mapping.sourceForwardRotationDeg ?? 0,
                preserveAspect: mapping.preserveAspect,
                recessTrimExposeMm: resolved.asset.mountType === 'ceiling' ? mapping.recessTrimExposeMm : undefined,
              }
            );

            demoteProceduralToPickProxyLayer(proceduralModel, mapping.fixedSizeMm ? localAlignedBox : undefined);
            holder.userData.glbSwapped = true;
            holder.userData.mepGlbInstanced = true;
            holder.userData.mepGlbUrl = url;
            holder.userData.mepGlbLocalBox = localAlignedBox;

            batchEntries.push({ holder, proceduralModel, resolved, localMatrix, localAlignedBox });
          }

          const count = batchEntries.length;
          const meshes: THREE.InstancedMesh[] = [];
          for (let pi = 0; pi < extracted.parts.length; pi++) {
            const part = extracted.parts[pi];
            const im = new THREE.InstancedMesh(part.geometry, part.material, count);
            im.name = `mep_inst_${url.split('/').pop() ?? 'hw'}_${pi}`;
            im.castShadow = false;
            im.receiveShadow = !part.isEmissiveOrGlass;
            im.frustumCulled = false;
            im.raycast = NO_RAYCAST;
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            im.userData.isMepInstancedMesh = true;
            im.userData.mepGlbUrl = url;
            im.userData.keepUnmerged = true;
            root.add(im);
            meshes.push(im);
          }

          const batch: UrlInstancedBatch = {
            url,
            entries: batchEntries,
            meshes,
            lastVisibilitySignature: '',
            activeCount: 0,
          };
          batches.push(batch);
          root.visible = morphVisible;
          syncBatchVisibility(batch);

          uniqueUrlsLoaded += 1;
          mountedInstances += count;
          const first = batchEntries[0];
          callbacks?.onBatchMounted?.({
            url,
            mountedCount: count,
            instancedMeshCount: meshes.length,
            fromCache,
            firstEntry: {
              itemId: first.resolved.spec.id,
              assetId: first.resolved.asset.id,
              holder: first.holder,
            },
          });
        })
        .catch(() => {
          failedUrls += 1;
          callbacks?.onUrlFailed?.(url, list.length);
        });
    })
  ).then(() => undefined);

  return {
    root,
    readyPromise,
    setMorphVisible,
    syncVisibility,
    getStats: (): MepGlbInstancingStats => ({
      pendingInstances: pendingInstances.length,
      mountedInstances,
      uniqueUrlsRequested: urlEntries.length,
      uniqueUrlsLoaded,
      failedUrls,
      instancedMeshCount: batches.reduce((acc, b) => acc + b.meshes.length, 0),
      activeVisibleInstances: batches.reduce((acc, b) => acc + b.activeCount, 0),
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const b of batches) {
        for (const im of b.meshes) {
          im.dispose();
          root.remove(im);
        }
      }
      batches.length = 0;
      for (const g of ownedGeos) g.dispose();
      ownedGeos.length = 0;
      for (const m of ownedMats) m.dispose();
      ownedMats.length = 0;
      root.removeFromParent();
    },
  };
}
