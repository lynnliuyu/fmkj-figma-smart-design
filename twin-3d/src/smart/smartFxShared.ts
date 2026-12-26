import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import { getOpeningDimensions, type WallGeometryInfo } from '../core/placementSolver';
import type { CompiledFloorPlan, OpeningSpec, RoomSpec, StudioTheme, Vec2Mm } from '../core/types';
import { distancePointToPolygonBoundaryMm, isPointInPolygon2D } from './roomContourClamp';
import type { SmartHomeState } from './smartHomeTypes';

export interface SolarBeamContext {
  sunDir: THREE.Vector3; elevationDeg: number; colorHex: number; intensity: number; weatherFactor: number;
}
export type SmartInteractiveKind =
  | 'curtain' | 'camera' | 'lock' | 'contact' | 'hazard' | 'light_strip'
  | 'no_main_light' | 'ac_unit' | 'floor_heating' | 'garage_door' | 'ev_charger' | 'vehicle';
export interface SelectedSmartDevice { kind: SmartInteractiveKind; entityId: string; segmentName?: string; itemId?: string; }
export type RoomShadowQualityTier = 'auto' | 'high' | 'balanced' | 'lite';
export interface RoomShadowBudget { tier: 'high' | 'balanced' | 'lite'; maxShadowLights: number; shadowMapSize: number; }
export interface SmartEffectsControllerOptions { qualityTier?: RoomShadowQualityTier; heroMode?: boolean; }
export interface SmartEffectsMorphOptions {
  holdDark?: boolean;
  freezePointLightShadows?: boolean;
  /** Live [0..1] Cycles OptiX pre-baked lightmap blend (suppresses redundant additive floor pools & flat wash when active). */
  cyclesLightmapBlend?: number;
  mepHighlight?: boolean;
  selectedItemId?: string | null;
  mepLayerVisible?: boolean;
}
export interface ScalarEaseTrack { from: number; to: number; current: number; elapsed: number; duration: number; }

export const DOWNLIGHT_BEAM_SPEC = { tiltRad: 0, halfAngleRad: THREE.MathUtils.degToRad(18), penumbra: 0.72, apertureTopRadiusM: 0.02, poolRadiusFactor: 1.22 } as const;
export const SPOTLIGHT_BEAM_SPEC = { tiltRad: 0, halfAngleRad: THREE.MathUtils.degToRad(14), penumbra: 0.68, apertureTopRadiusM: 0.015, poolRadiusFactor: 1.26 } as const;
export const LIGHT_TRANSITION_DURATION_SEC = 1.35;
export const CURTAIN_TRANSITION_DURATION_SEC = 3.2;

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export const createScalarEaseTrack = (initial = 0, duration = LIGHT_TRANSITION_DURATION_SEC): ScalarEaseTrack =>
  ({ from: initial, to: initial, current: initial, elapsed: duration, duration });

export function stepScalarEaseTrack(track: ScalarEaseTrack, target: number, dtSec: number, durationSec: number, snapImmediate: boolean): number {
  if (snapImmediate) {
    track.from = track.to = track.current = target;
    track.elapsed = track.duration = durationSec;
    return target;
  }
  if (Math.abs(target - track.to) > 1e-4) {
    track.from = track.current; track.to = target; track.elapsed = 0; track.duration = Math.max(0.05, durationSec);
  }
  if (track.elapsed < track.duration) {
    track.elapsed = Math.min(track.duration, track.elapsed + Math.max(0, dtSec));
    track.current = track.from + (track.to - track.from) * easeInOutCubic(track.elapsed / track.duration);
  } else track.current = track.to;
  return track.current;
}

export function resolveRoomShadowBudget(qualityTier: RoomShadowQualityTier = 'auto'): RoomShadowBudget {
  const tier: 'high' | 'balanced' | 'lite' = qualityTier !== 'auto'
    ? qualityTier
    : typeof window === 'undefined' ? 'balanced'
    : (window.innerWidth <= 900 || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) || ((typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8) ?? 8) <= 4)
      ? 'lite' : 'balanced';
  return { tier, maxShadowLights: 1, shadowMapSize: tier === 'high' ? 512 : 256 };
}

export function freezeStaticSubtree(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((obj) => { obj.matrixAutoUpdate = false; });
}

export interface SmartEffectsController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number, theme: StudioTheme, cutWallIds: Set<string>, solar?: SolarBeamContext, wifiCoverageVisible?: boolean, qualityTier?: RoomShadowQualityTier, morphOpts?: SmartEffectsMorphOptions) => void;
  getInteractivePickables: () => THREE.Object3D[];
  getDeviceObject: (kind: SmartInteractiveKind, entityId: string, segmentName?: string) => THREE.Object3D | null;
  setFirstPersonCeilingMode?: (active: boolean) => void;
  consumeShadowDirty?: () => boolean;
  getCameraGeoRebuildCount?: () => number;
  dispose: () => void;
}

export const expLerpFactor = (speed: number, dtSec: number): number =>
  1 - Math.exp(-speed * (Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 1) : 0));

export const isWallCutHidden = (hostWallId: string | undefined, bottomMm: number, cutWallIds: Set<string>, cutHeightMm: number): boolean =>
  Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

export function makeRoomShape(polygon: readonly Vec2Mm[], ox = 0, oy = 0): THREE.Shape {
  const shape = new THREE.Shape();
  polygon.forEach(([px, py], i) => (i === 0 ? shape.moveTo(mm(px - ox), -mm(py - oy)) : shape.lineTo(mm(px - ox), -mm(py - oy))));
  shape.closePath();
  return shape;
}

export function findRoomAtProbe(px: number, py: number, normal: Vec2Mm, wallThickness: number, rooms: RoomSpec[]): RoomSpec | undefined {
  for (const offset of [wallThickness / 2 + 170, wallThickness / 2 + 85]) {
    const tx = px + normal[0] * offset, ty = py + normal[1] * offset;
    for (const room of rooms) if (isPointInPolygon2D(tx, ty, room.polygon)) return room;
  }
  return undefined;
}

export function resolveWallInteriorSide(geo: WallGeometryInfo, px: number, py: number, rooms: RoomSpec[], boundsCenter: Vec2Mm) {
  const rightRoom = findRoomAtProbe(px, py, geo.normalRight, geo.thickness, rooms);
  const leftRoom = findRoomAtProbe(px, py, geo.normalLeft, geo.thickness, rooms);
  const inwardIsRight = rightRoom && !leftRoom ? true : leftRoom && !rightRoom ? false : (boundsCenter[0] - px) * geo.normalRight[0] + (boundsCenter[1] - py) * geo.normalRight[1] >= 0;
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
    ? compiled.standards.architecture.wetAreaCeilingHeight : compiled.standards.architecture.ceilingHeight;
}

export const computeRoomInscribedRadiusM = (centroidMm: Vec2Mm, polygon: readonly Vec2Mm[]): number =>
  polygon.length < 3 ? 0.72 : clamp(mm(distancePointToPolygonBoundaryMm(centroidMm[0], centroidMm[1], polygon)) - 0.24, 0.5, 1.32);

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
  p2x: number, p2y: number, p2z: number, p3x: number, p3y: number, p3z: number,
): void {
  const attr = geo.getAttribute('position') as THREE.BufferAttribute;
  attr.setXYZ(0, p0x, p0y, p0z); attr.setXYZ(1, p1x, p1y, p1z); attr.setXYZ(2, p2x, p2y, p2z); attr.setXYZ(3, p3x, p3y, p3z);
  attr.needsUpdate = true;
}

export function buildRoomClippedFloorPoolGeometry(polygon: Vec2Mm[] | undefined, centroidMm: Vec2Mm, poolRadiusM: number): THREE.BufferGeometry {
  if (!polygon || polygon.length < 3) return new THREE.PlaneGeometry(poolRadiusM * 2, poolRadiusM * 2);
  const geo = new THREE.ShapeGeometry(makeRoomShape(polygon, centroidMm[0], centroidMm[1]));
  const pos = geo.getAttribute('position'), uvs = new Float32Array(pos.count * 2), invSpan = 1 / Math.max(0.2, poolRadiusM * 2);
  for (let i = 0; i < pos.count; i++) { uvs[i * 2] = 0.5 + pos.getX(i) * invSpan; uvs[i * 2 + 1] = 0.5 + pos.getY(i) * invSpan; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

export interface DynamicStaticBatch {
  signature: string | number; active: boolean; group: THREE.Group | null;
  sources: THREE.Mesh[]; geos: THREE.BufferGeometry[];
}
export const createDynamicStaticBatch = (): DynamicStaticBatch => ({ signature: '', active: false, group: null, sources: [], geos: [] });

export function clearDynamicStaticBatch(batch: DynamicStaticBatch, parent: THREE.Object3D): void {
  if (batch.active) { for (const m of batch.sources) m.layers.set(0); batch.active = false; }
  if (batch.group) { parent.remove(batch.group); batch.group = null; }
  for (const g of batch.geos) g.dispose();
  batch.geos = []; batch.sources = []; batch.signature = '';
}

export function syncDynamicStaticBatch(
  batch: DynamicStaticBatch, parent: THREE.Object3D, shouldEnable: boolean,
  signature: string | number, collectSources: () => THREE.Mesh[],
): void {
  if (!shouldEnable) {
    if (batch.active) { for (const m of batch.sources) m.layers.set(0); if (batch.group) batch.group.visible = false; batch.active = false; }
    return;
  }
  if (batch.group && batch.signature === signature) {
    if (!batch.active) { for (const m of batch.sources) m.layers.set(2); batch.group.visible = true; batch.active = true; }
    return;
  }
  clearDynamicStaticBatch(batch, parent);
  const candidates = collectSources();
  if (candidates.length < 2) return;
  const built = buildNonDestructiveMergedBatch(candidates, parent, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
  if (built.batchedSources.length < 2) { for (const g of built.createdGeometries) g.dispose(); return; }
  batch.group = built.group; batch.sources = built.batchedSources; batch.geos = built.createdGeometries; batch.signature = signature;
  for (const m of batch.sources) m.layers.set(2);
  parent.add(batch.group); freezeStaticSubtree(batch.group); batch.active = true;
}

export interface SmartFxUnifiedBatcher { root: THREE.Group; sync: (enabled: boolean, topologyKey?: string) => void; dispose: () => void; }

/** 顶层跨子系统非破坏性三通合批器：不透明 PBR 硬件 -> 1 DC，2×3 加色图集(含无贴图加色) -> 1 DC，无贴图普通透明 -> 1 RGBA DC（严格跳过所有 InstancedMesh 与 dynamicTransform） */
export function createSmartFxUnifiedBatcher(root: THREE.Group, atlasTex: THREE.Texture | null): SmartFxUnifiedBatcher {
  const batchRoot = new THREE.Group();
  batchRoot.name = 'fx_unified_render_batch';
  batchRoot.matrixAutoUpdate = false;
  root.add(batchRoot);
  const pbrBatch = createDynamicStaticBatch();

  interface BasicSlice {
    source: THREE.Mesh; baseVertCount: number; startVert: number; totalVerts: number;
    hasSrcVertexColor: boolean; srcColorStride: number;
    lastR: number; lastG: number; lastB: number; lastA: number; lastVis: boolean; lastSrcVer: number;
  }
  interface BasicBucketState {
    sig: string; mesh: THREE.Mesh | null; geo: THREE.BufferGeometry | null; mat: THREE.MeshBasicMaterial | null;
    colorAttr: THREE.BufferAttribute | null; stride: 3 | 4; premultiplyAlpha: boolean; slices: BasicSlice[];
  }
  const makeBucket = (stride: 3 | 4, premultiplyAlpha: boolean): BasicBucketState =>
    ({ sig: '', mesh: null, geo: null, mat: null, colorAttr: null, stride, premultiplyAlpha, slices: [] });

  const atlasAddBucket = makeBucket(3, true), untexAddBucket = makeBucket(3, true), untexNormBucket = makeBucket(4, false);
  const allBasicBuckets = [atlasAddBucket, untexAddBucket, untexNormBucket];
  const solidWhiteUv = atlasTex?.userData?.solidWhiteUv as [number, number] | undefined;
  const tmpVec = new THREE.Vector3(), tmpMat = new THREE.Matrix4();

  const clearBucket = (b: BasicBucketState) => {
    for (const s of b.slices) s.source.layers.set(0);
    b.slices.length = 0;
    if (b.mesh) { batchRoot.remove(b.mesh); b.mesh = null; }
    if (b.geo) { b.geo.dispose(); b.geo = null; }
    if (b.mat) { b.mat.dispose(); b.mat = null; }
    b.colorAttr = null; b.sig = '';
  };

  const hasAncestor = (obj: THREE.Object3D, pred: (p: THREE.Object3D) => boolean) => {
    for (let p: THREE.Object3D | null = obj; p && p !== root; p = p.parent) if (pred(p)) return true;
    return false;
  };
  const isPathVisible = (obj: THREE.Object3D) => !hasAncestor(obj, (p) => !p.visible);
  const hasDynamicTransformAncestor = (obj: THREE.Object3D) => hasAncestor(obj, (p) => p.userData?.dynamicTransform === true);
  const isInsideNoMain = (obj: THREE.Object3D) => hasAncestor(obj, (p) => p.name === 'fx_no_main_lighting');

  const rebuildBasicBucket = (
    b: BasicBucketState, sources: THREE.Mesh[], name: string,
    matParams: THREE.MeshBasicMaterialParameters, renderOrder: number, remapAtlasUv: boolean,
  ) => {
    clearBucket(b);
    if (sources.length < 2) return;
    root.updateMatrixWorld(true);
    const rootInv = root.matrixWorld.clone().invert();
    const positions: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
    let vertCursor = 0;

    for (const src of sources) {
      const srcGeo = src.geometry, posAttr = srcGeo?.getAttribute('position');
      if (!posAttr || posAttr.count <= 0) continue;
      const uvAttr = remapAtlasUv ? srcGeo.getAttribute('uv') : null, idxAttr = srcGeo.getIndex();
      const mat = src.material as THREE.MeshBasicMaterial;
      const atlasQuad = remapAtlasUv ? (mat.map?.userData?.fxAtlasUv as [number, number, number, number] | undefined) : undefined;
      const useSolidUv = remapAtlasUv && !mat.map && Boolean(solidWhiteUv);
      if (remapAtlasUv && !useSolidUv && (!uvAttr || !atlasQuad)) continue;

      src.updateWorldMatrix(true, false);
      const srcColorAttr = srcGeo.getAttribute('color'), startVert = vertCursor;
      tmpMat.multiplyMatrices(rootInv, src.matrixWorld);
      const baseOff = vertCursor;
      for (let vi = 0; vi < posAttr.count; vi++) {
        tmpVec.fromBufferAttribute(posAttr, vi).applyMatrix4(tmpMat);
        positions.push(tmpVec.x, tmpVec.y, tmpVec.z);
        if (remapAtlasUv) {
          if (useSolidUv && solidWhiteUv) uvs.push(solidWhiteUv[0], solidWhiteUv[1]);
          else if (uvAttr && atlasQuad) uvs.push(atlasQuad[0] + clamp(uvAttr.getX(vi), 0, 1) * atlasQuad[2], atlasQuad[1] + clamp(uvAttr.getY(vi), 0, 1) * atlasQuad[3]);
        }
        if (b.stride === 4) colors.push(1, 1, 1, 0); else colors.push(0, 0, 0);
      }
      if (idxAttr) for (let k = 0; k < idxAttr.count; k++) indices.push(baseOff + idxAttr.getX(k));
      else for (let k = 0; k < posAttr.count; k++) indices.push(baseOff + k);
      vertCursor += posAttr.count;
      b.slices.push({
        source: src, baseVertCount: posAttr.count, startVert, totalVerts: vertCursor - startVert,
        hasSrcVertexColor: Boolean(mat.vertexColors && srcColorAttr), srcColorStride: srcColorAttr ? srcColorAttr.itemSize : 3,
        lastR: -1, lastG: -1, lastB: -1, lastA: -1, lastVis: false, lastSrcVer: -1,
      });
    }
    if (b.slices.length < 2 || vertCursor === 0) { b.slices.length = 0; return; }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (remapAtlasUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    const colorAttr = new THREE.Float32BufferAttribute(colors, b.stride);
    geo.setAttribute('color', colorAttr); geo.setIndex(indices);

    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...matParams,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name; mesh.renderOrder = renderOrder; mesh.frustumCulled = false; mesh.raycast = noRaycast; mesh.matrixAutoUpdate = false;
    batchRoot.add(mesh);
    for (const s of b.slices) s.source.layers.set(2);
    b.mesh = mesh; b.geo = geo; b.mat = mat; b.colorAttr = colorAttr;
  };

  const fillColorSpan = (arr: Float32Array, start: number, end: number, stride: 3 | 4, r: number, g: number, b: number, a: number) => {
    if (stride === 4) { for (let o = start; o < end; o += 4) { arr[o] = r; arr[o + 1] = g; arr[o + 2] = b; arr[o + 3] = a; } }
    else { for (let o = start; o < end; o += 3) { arr[o] = r; arr[o + 1] = g; arr[o + 2] = b; } }
  };

  const syncBucketColors = (b: BasicBucketState) => {
    if (!b.colorAttr || b.slices.length === 0) return;
    const arr = b.colorAttr.array as Float32Array, stride = b.stride;
    let dirty = false;
    for (const s of b.slices) {
      const vis = isPathVisible(s.source), mat = s.source.material as THREE.MeshBasicMaterial;
      const op = vis ? mat.opacity : 0, mr = mat.color.r, mg = mat.color.g, mb = mat.color.b;
      const srcVC = s.hasSrcVertexColor ? (s.source.geometry.getAttribute('color') as THREE.BufferAttribute) : null;
      const srcVer = srcVC ? srcVC.version : 0;
      if (vis === s.lastVis && Math.abs(op - s.lastA) < 1e-4 && Math.abs(mr - s.lastR) < 1e-4 && Math.abs(mg - s.lastG) < 1e-4 && Math.abs(mb - s.lastB) < 1e-4 && srcVer === s.lastSrcVer) continue;
      s.lastVis = vis; s.lastA = op; s.lastR = mr; s.lastG = mg; s.lastB = mb; s.lastSrcVer = srcVer; dirty = true;

      const scale = b.premultiplyAlpha ? op : 1;
      if (srcVC) {
        const sArr = srcVC.array as Float32Array, sStride = s.srcColorStride;
        for (let vi = 0; vi < s.baseVertCount; vi++) {
          const so = vi * sStride, doff = (s.startVert + vi) * stride;
          const sr = sArr[so] * mr, sg = sArr[so + 1] * mg, sb = sArr[so + 2] * mb;
          if (stride === 4) { arr[doff] = sr; arr[doff + 1] = sg; arr[doff + 2] = sb; arr[doff + 3] = sStride === 4 ? sArr[so + 3] * op : op; }
          else { arr[doff] = sr * scale; arr[doff + 1] = sg * scale; arr[doff + 2] = sb * scale; }
        }
      } else {
        fillColorSpan(arr, s.startVert * stride, (s.startVert + s.totalVerts) * stride, stride, mr * scale, mg * scale, mb * scale, op);
      }
    }
    if (dirty) b.colorAttr.needsUpdate = true;
  };

  let lastEnabled = false;
  let lastTopologyKey = '';
  const sync = (enabled: boolean, topologyKey?: string) => {
    if (!enabled) {
      if (lastEnabled) { clearDynamicStaticBatch(pbrBatch, batchRoot); for (const b of allBasicBuckets) clearBucket(b); lastEnabled = false; lastTopologyKey = ''; }
      return;
    }
    if (lastEnabled && topologyKey !== undefined && topologyKey === lastTopologyKey) {
      syncBucketColors(atlasAddBucket);
      syncBucketColors(untexAddBucket);
      syncBucketColors(untexNormBucket);
      return;
    }
    lastEnabled = true;
    lastTopologyKey = topologyKey ?? '';
    const pbrSources: THREE.Mesh[] = [], atlasSources: THREE.Mesh[] = [], untexAddSources: THREE.Mesh[] = [], untexNormSources: THREE.Mesh[] = [];
    const existingBasicSet = new Set<THREE.Mesh>();
    for (const b of allBasicBuckets) for (const s of b.slices) existingBasicSet.add(s.source);
    const existingPbrSet = new Set<THREE.Mesh>(pbrBatch.sources);

    const visit = (obj: THREE.Object3D, ancestorHidden = false) => {
      if (obj === batchRoot) return;
      const hidden = ancestorHidden || !obj.visible;
      // Preserve fx_no_main_lighting & already-batched basic subtrees when hidden so FP/toggle visibility changes don't trigger batch rebuilds
      if (hidden && obj.name !== 'fx_no_main_lighting') {
        let hasExisting = false;
        for (const m of existingBasicSet) if (hasAncestor(m, (p) => p === obj)) { hasExisting = true; break; }
        if (!hasExisting) return;
      }
      if (obj instanceof THREE.Mesh && !(obj instanceof THREE.InstancedMesh)) {
        const onLayer0 = !hidden && (obj.layers.mask & 1) !== 0, inOwnBatch = existingBasicSet.has(obj) || existingPbrSet.has(obj);
        if ((onLayer0 || inOwnBatch) && !Array.isArray(obj.material) && !hasDynamicTransformAncestor(obj) && obj.material.colorWrite !== false) {
          const mat = obj.material;
          if (mat.type === 'MeshStandardMaterial' && !mat.transparent && mat.depthWrite !== false && isPathVisible(obj)) {
            pbrSources.push(obj);
          } else if (mat.type === 'MeshStandardMaterial' && mat.transparent && !(mat as THREE.MeshStandardMaterial).map && isInsideNoMain(obj)) {
            untexNormSources.push(obj);
          } else if (mat instanceof THREE.MeshBasicMaterial && mat.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) {
            if (mat.map) {
              if (atlasTex && mat.blending === THREE.AdditiveBlending && mat.map.userData?.fxAtlasUv) atlasSources.push(obj);
            } else if (mat.blending === THREE.AdditiveBlending) {
              if (atlasTex && solidWhiteUv) atlasSources.push(obj);
              else untexAddSources.push(obj);
            } else if (mat.blending === THREE.NormalBlending) {
              untexNormSources.push(obj);
            }
          }
        }
      }
      for (let i = 0; i < obj.children.length; i++) visit(obj.children[i], hidden);
    };
    for (let i = 0; i < root.children.length; i++) visit(root.children[i], false);

    const topoPrefix = topologyKey ? `${topologyKey}|` : '';
    const makeSig = (list: THREE.Mesh[]) => {
      let s = topoPrefix;
      for (let i = 0; i < list.length; i++) s += `${list[i].id},`;
      return s;
    };

    syncDynamicStaticBatch(pbrBatch, batchRoot, pbrSources.length >= 2, makeSig(pbrSources), () => pbrSources);
    const atlasSig = makeSig(atlasSources);
    if (atlasSig !== atlasAddBucket.sig) {
      rebuildBasicBucket(atlasAddBucket, atlasSources, 'fx_unified_atlas_additive', { map: atlasTex, blending: THREE.AdditiveBlending }, 4, true);
      atlasAddBucket.sig = atlasSig;
    }
    syncBucketColors(atlasAddBucket);

    const addSig = makeSig(untexAddSources);
    if (addSig !== untexAddBucket.sig) {
      rebuildBasicBucket(untexAddBucket, untexAddSources, 'fx_unified_basic_additive', { blending: THREE.AdditiveBlending }, 8, false);
      untexAddBucket.sig = addSig;
    }
    syncBucketColors(untexAddBucket);

    const normSig = makeSig(untexNormSources);
    if (normSig !== untexNormBucket.sig) {
      rebuildBasicBucket(untexNormBucket, untexNormSources, 'fx_unified_basic_normal', { blending: THREE.NormalBlending }, 7, false);
      untexNormBucket.sig = normSig;
    }
    syncBucketColors(untexNormBucket);
  };

  return {
    root: batchRoot, sync,
    dispose() { lastEnabled = false; lastTopologyKey = ''; clearDynamicStaticBatch(pbrBatch, batchRoot); for (const b of allBasicBuckets) clearBucket(b); root.remove(batchRoot); },
  };
}

export function collectMeshesFromRoots(roots: Iterable<THREE.Object3D>, predicate: (mesh: THREE.Mesh, rootObj: THREE.Object3D) => boolean): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const r of roots) if (r.visible) r.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.visible && predicate(obj, r)) out.push(obj); });
  return out;
}

export const noRaycast = () => {};

export interface SmartFxBuilders {
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture | null>(t: T) => T;
  fxBasicMat: (color: number, opacity: number, opts?: { map?: THREE.Texture | null; blending?: THREE.Blending; side?: THREE.Side; poly?: number; toneMapped?: boolean; depthTest?: boolean }) => THREE.MeshBasicMaterial;
  fxStdMat: (color: number, roughness: number, metalness: number, extra?: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial;
  invisibleHitMat: THREE.MeshBasicMaterial;
  makeSmartGroup: (name: string, deviceKind: SmartInteractiveKind, entityId: string, pos?: [number, number, number], rotY?: number, extraData?: Record<string, unknown>) => THREE.Group;
  fxMesh: (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, renderOrder: number, pos?: [number, number, number], opts?: { rotX?: number; rotY?: number; rotZ?: number; name?: string; skipRaycast?: boolean; untrackGeo?: boolean; visible?: boolean; layer?: number; castShadow?: boolean; receiveShadow?: boolean; frustumCulled?: boolean; userData?: Record<string, unknown> }) => THREE.Mesh;
  computeWallFreeSpans: (wallId: string, wallLen: number, margin: number, pad: number, filter?: (o: OpeningSpec, dim: ReturnType<typeof getOpeningDimensions>) => boolean) => Array<[number, number]>;
  replaceWithMergedMeshes: (meshes: THREE.Mesh[], host: THREE.Object3D, opts?: { singleOnly?: boolean; hideMerged?: boolean }) => THREE.Mesh[] | null;
  disposeTracked: () => void;
}

export function createSmartFxBuilders(openingsByWall: Map<string, OpeningSpec[]>, standards: CompiledFloorPlan['standards']): SmartFxBuilders {
  const trackedGeos: THREE.BufferGeometry[] = [], trackedMats: THREE.Material[] = [], trackedTexs: THREE.Texture[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T) => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T) => (trackedMats.push(m), m);
  const trackTex = <T extends THREE.Texture | null>(t: T) => (t && trackedTexs.push(t), t);

  const fxBasicMat: SmartFxBuilders['fxBasicMat'] = (color, opacity, opts) => trackMat(new THREE.MeshBasicMaterial({
    ...(opts?.map ? { map: opts.map } : {}), color, transparent: true, opacity, depthWrite: false,
    ...(opts?.blending !== undefined ? { blending: opts.blending } : {}), ...(opts?.side !== undefined ? { side: opts.side } : {}),
    ...(opts?.toneMapped !== undefined ? { toneMapped: opts.toneMapped } : {}), ...(opts?.depthTest !== undefined ? { depthTest: opts.depthTest } : {}),
    ...(opts?.poly !== undefined ? { polygonOffset: true, polygonOffsetFactor: opts.poly, polygonOffsetUnits: opts.poly } : {}),
  }));
  const fxStdMat: SmartFxBuilders['fxStdMat'] = (color, roughness, metalness, extra) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const invisibleHitMat = trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false, side: THREE.DoubleSide }));

  const makeSmartGroup: SmartFxBuilders['makeSmartGroup'] = (name, deviceKind, entityId, pos, rotY, extraData) => {
    const g = new THREE.Group(); g.name = name;
    if (pos) g.position.set(pos[0], pos[1], pos[2]);
    if (rotY !== undefined) g.rotation.y = rotY;
    g.userData = { selectableType: 'smart_device', deviceKind, entityId, ...extraData };
    return g;
  };
  const fxMesh: SmartFxBuilders['fxMesh'] = (parent, geo, mat, renderOrder, pos, opts) => {
    const mesh = new THREE.Mesh(opts?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotX) mesh.rotation.x = opts.rotX; if (opts?.rotY) mesh.rotation.y = opts.rotY; if (opts?.rotZ) mesh.rotation.z = opts.rotZ;
    if (opts?.name) mesh.name = opts.name; if (opts?.skipRaycast) mesh.raycast = noRaycast;
    if (opts?.visible === false) mesh.visible = false; if (opts?.layer !== undefined) mesh.layers.set(opts.layer);
    if (opts?.castShadow !== undefined) mesh.castShadow = opts.castShadow; if (opts?.receiveShadow !== undefined) mesh.receiveShadow = opts.receiveShadow;
    if (opts?.frustumCulled !== undefined) mesh.frustumCulled = opts.frustumCulled; if (opts?.userData) mesh.userData = opts.userData;
    mesh.renderOrder = renderOrder; parent.add(mesh); return mesh;
  };
  const computeWallFreeSpans: SmartFxBuilders['computeWallFreeSpans'] = (wallId, wallLen, margin, pad, filter) => {
    const blocked = (openingsByWall.get(wallId) ?? []).map((o) => ({ o, dim: getOpeningDimensions(o, standards) }))
      .filter((x) => !filter || filter(x.o, x.dim))
      .map((x): [number, number] => [Math.max(0, x.o.offsetAlongWall - x.dim.width / 2 - pad), Math.min(wallLen, x.o.offsetAlongWall + x.dim.width / 2 + pad)])
      .sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [b0, b1] of blocked) {
      const last = merged[merged.length - 1];
      if (last && b0 <= last[1]) last[1] = Math.max(last[1], b1); else merged.push([b0, b1]);
    }
    const spans: Array<[number, number]> = [];
    let cur = margin; const endLim = Math.max(margin, wallLen - margin);
    for (const [b0, b1] of merged) { if (b0 > cur) spans.push([cur, Math.min(b0, endLim)]); cur = Math.max(cur, b1); }
    if (cur < endLim) spans.push([cur, endLim]);
    return spans;
  };
  const replaceWithMergedMeshes: SmartFxBuilders['replaceWithMergedMeshes'] = (meshes, host, opts) => {
    if (meshes.length < 2) return null;
    const batch = buildNonDestructiveMergedBatch(meshes, host);
    const created = [...batch.group.children].filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    if (created.length === 0 || (opts?.singleOnly && created.length !== 1)) { for (const g of batch.createdGeometries) g.dispose(); return null; }
    for (const g of batch.createdGeometries) trackGeo(g);
    for (const m of batch.batchedSources) m.parent?.remove(m);
    for (const ch of created) { if (opts?.hideMerged) ch.visible = false; host.add(ch); }
    return created;
  };
  const disposeTracked = () => {
    trackedGeos.forEach((g) => g.dispose()); trackedMats.forEach((m) => m.dispose()); trackedTexs.forEach((t) => t.dispose());
    trackedGeos.length = trackedMats.length = trackedTexs.length = 0;
  };

  return { trackGeo, trackMat, trackTex, fxBasicMat, fxStdMat, invisibleHitMat, makeSmartGroup, fxMesh, computeWallFreeSpans, replaceWithMergedMeshes, disposeTracked };
}
