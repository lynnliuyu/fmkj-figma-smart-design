import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MergeGroupOptions {
  keepPredicate?: (mesh: THREE.Mesh) => boolean;
  disposeOriginals?: boolean;
  onCreatedGeometry?: (geo: THREE.BufferGeometry) => void;
}

interface BucketEntry {
  mesh: THREE.Mesh;
  groupRange?: { start: number; count: number };
}

interface MergeBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  raycastDisabled: boolean;
  hasUv: boolean;
  hasUv1: boolean;
  isUber?: boolean;
  entries: BucketEntry[];
}

type AnyBufferAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

const NOOP_RAYCAST = () => {};
const UV_MAP_KEYS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap',
  'bumpMap', 'displacementMap', 'lightMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap',
  'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap',
  'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap',
] as const;

function materialRequiresUv(mat: THREE.Material): boolean {
  if (mat instanceof THREE.ShaderMaterial) return true;
  const m = mat as unknown as Record<string, unknown>;
  for (let i = 0; i < UV_MAP_KEYS.length; i++) if (m[UV_MAP_KEYS[i]]) return true;
  return false;
}

function materialRequiresUv1(mat: THREE.Material): boolean {
  if (mat instanceof THREE.ShaderMaterial) return true;
  if (mat.userData?.requiresUv1 === true) return true;
  const m = mat as unknown as Record<string, unknown>;
  if (m.aoMap || m.lightMap) return true;
  for (let i = 0; i < UV_MAP_KEYS.length; i++) {
    const tex = m[UV_MAP_KEYS[i]] as { channel?: number } | undefined;
    if (tex && typeof tex.channel === 'number' && tex.channel === 1) return true;
  }
  return false;
}

function mergePreparedGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  if (geos.length === 1) return geos[0];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

/** Dequantize & expand geometry (or a multi-material group slice) into non-indexed Float32 and transform by relMatrix. */
function prepareGeometryForBatchMerge(
  src: THREE.BufferGeometry,
  relMatrix: THREE.Matrix4,
  includeUv: boolean,
  groupRange?: { start: number; count: number },
  includeUv1 = false
): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position') as AnyBufferAttribute | undefined;
  if (!posAttr || posAttr.itemSize !== 3 || posAttr.count <= 0) return null;

  const indexAttr = src.index;
  const totalCount = indexAttr ? indexAttr.count : posAttr.count;
  const rangeStart = groupRange ? Math.max(0, groupRange.start) : 0;
  const rangeEnd = groupRange ? Math.min(totalCount, groupRange.start + groupRange.count) : totalCount;
  const outCount = rangeEnd - rangeStart;
  if (outCount <= 0 || outCount % 3 !== 0) return null;

  const normAttr = src.getAttribute('normal') as AnyBufferAttribute | undefined;
  const hasValidNormal = Boolean(normAttr && normAttr.itemSize === 3 && normAttr.count >= posAttr.count);
  const uvAttr = includeUv ? (src.getAttribute('uv') as AnyBufferAttribute | undefined) : undefined;
  const hasValidUv = Boolean(uvAttr && uvAttr.itemSize >= 2 && uvAttr.count >= posAttr.count);
  if (includeUv && !hasValidUv) return null;
  const uv1Attr = includeUv1 ? (src.getAttribute('uv1') as AnyBufferAttribute | undefined) : undefined;
  const hasValidUv1 = Boolean(uv1Attr && uv1Attr.itemSize >= 2 && uv1Attr.count >= posAttr.count);
  if (includeUv1 && !hasValidUv1) return null;

  for (let i = 0; i < 16; i++) if (!Number.isFinite(relMatrix.elements[i])) return null;
  const flipWinding = relMatrix.determinant() < 0;

  const positions = new Float32Array(outCount * 3);
  const normals = hasValidNormal ? new Float32Array(outCount * 3) : null;
  const uvs = hasValidUv ? new Float32Array(outCount * 2) : null;
  const uv1s = hasValidUv1 ? new Float32Array(outCount * 2) : null;

  for (let i = 0; i < outCount; i++) {
    const tri = i % 3;
    const rawIdx = rangeStart + (flipWinding && tri === 1 ? i + 1 : flipWinding && tri === 2 ? i - 1 : i);
    const vi = indexAttr ? indexAttr.getX(rawIdx) : rawIdx;
    if (vi < 0 || vi >= posAttr.count) return null;

    const px = posAttr.getX(vi), py = posAttr.getY(vi), pz = posAttr.getZ(vi);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return null;
    const i3 = i * 3;
    positions[i3] = px;
    positions[i3 + 1] = py;
    positions[i3 + 2] = pz;

    if (normals && normAttr) {
      const nx = normAttr.getX(vi), ny = normAttr.getY(vi), nz = normAttr.getZ(vi);
      normals[i3] = Number.isFinite(nx) ? nx : 0;
      normals[i3 + 1] = Number.isFinite(ny) ? ny : 1;
      normals[i3 + 2] = Number.isFinite(nz) ? nz : 0;
    }
    if (uvs && uvAttr) {
      const u = uvAttr.getX(vi), v = uvAttr.getY(vi), i2 = i * 2;
      uvs[i2] = Number.isFinite(u) ? u : 0;
      uvs[i2 + 1] = Number.isFinite(v) ? v : 0;
    }
    if (uv1s && uv1Attr) {
      const u = uv1Attr.getX(vi), v = uv1Attr.getY(vi), i2 = i * 2;
      uv1s[i2] = Number.isFinite(u) ? u : 0;
      uv1s[i2 + 1] = Number.isFinite(v) ? v : 0;
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3, false));
  if (normals) out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3, false));
  if (uvs) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2, false));
  if (uv1s) out.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1s, 2, false));
  out.applyMatrix4(relMatrix);

  if (flipWinding && normals) {
    const outNorm = out.getAttribute('normal') as THREE.BufferAttribute;
    const arr = outNorm.array as Float32Array;
    for (let i = 0; i < arr.length; i++) arr[i] = -arr[i];
    outNorm.needsUpdate = true;
  }
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

/** Merge static single-material meshes under `root` by (material, shadow, renderOrder, raycast, uv). */
export function mergeGroupMeshesByMaterial(root: THREE.Object3D, options?: MergeGroupOptions): number {
  const keepPredicate = options?.keepPredicate;
  const disposeOriginals = options?.disposeOriginals ?? true;

  root.updateWorldMatrix(true, true);
  const rootInv = root.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();
  const buckets = new Map<string, MergeBucket>();
  const geoRefCount = new Map<THREE.BufferGeometry, number>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geo = obj.geometry;
    if (geo) geoRefCount.set(geo, (geoRefCount.get(geo) ?? 0) + 1);
    if (!obj.visible || !geo?.getAttribute('position') || Array.isArray(obj.material)) return;
    if (!obj.material || obj.material.colorWrite === false || keepPredicate?.(obj)) return;

    const raycastDisabled = obj.raycast !== THREE.Mesh.prototype.raycast;
    const hasUv = materialRequiresUv(obj.material) && Boolean(geo.getAttribute('uv'));
    const hasUv1 = materialRequiresUv1(obj.material) && Boolean(geo.getAttribute('uv1'));
    const key = `${obj.material.uuid}|${+obj.castShadow}|${+obj.receiveShadow}|${obj.renderOrder}|${+raycastDisabled}|${+hasUv}|${+hasUv1}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        renderOrder: obj.renderOrder,
        raycastDisabled,
        hasUv,
        hasUv1,
        entries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.entries.push({ mesh: obj });
  });

  let mergedCount = 0;
  const toDispose = new Set<THREE.BufferGeometry>();

  for (const bucket of buckets.values()) {
    if (bucket.entries.length < 2) continue;
    const prepared: THREE.BufferGeometry[] = [];
    const validMeshes: THREE.Mesh[] = [];
    for (const entry of bucket.entries) {
      entry.mesh.updateWorldMatrix(true, false);
      relMatrix.multiplyMatrices(rootInv, entry.mesh.matrixWorld);
      const geo = prepareGeometryForBatchMerge(entry.mesh.geometry, relMatrix, bucket.hasUv, undefined, bucket.hasUv1);
      if (!geo) continue;
      prepared.push(geo);
      validMeshes.push(entry.mesh);
    }
    if (prepared.length < 2) {
      for (const g of prepared) g.dispose();
      continue;
    }

    const merged = mergePreparedGeometries(prepared);
    if (!merged) continue;
    options?.onCreatedGeometry?.(merged);

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    if (bucket.raycastDisabled) mergedMesh.raycast = NOOP_RAYCAST;
    root.add(mergedMesh);

    for (const oldMesh of validMeshes) {
      oldMesh.parent?.remove(oldMesh);
      if (disposeOriginals && oldMesh.geometry) {
        const remaining = (geoRefCount.get(oldMesh.geometry) ?? 1) - 1;
        geoRefCount.set(oldMesh.geometry, remaining);
        if (remaining <= 0) toDispose.add(oldMesh.geometry);
      }
    }
    mergedCount += validMeshes.length - 1;
  }

  for (const g of toDispose) g.dispose();
  return mergedCount;
}

export interface NonDestructiveBatchOptions {
  enableOpaquePbrUberBatch?: boolean;
  unifyOpaqueReceiveShadow?: boolean;
}

const pbrUberMaterialCache = new Map<THREE.Side, THREE.MeshStandardMaterial>();
const physColorBatchCache = new Map<string, THREE.MeshPhysicalMaterial>();

function getPbrUberMaterial(side: THREE.Side): THREE.MeshStandardMaterial {
  const cached = pbrUberMaterialCache.get(side);
  if (cached) return cached;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.0,
    side,
    shadowSide: THREE.FrontSide,
  });
  mat.customProgramCacheKey = () => `eevee_pbr_uber_batch_v2_${side}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPbrParams;\nattribute vec3 aEmissive;\nvarying vec3 vPbrParams;\nvarying vec3 vEmissive;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbrParams = aPbrParams;\nvEmissive = aEmissive;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPbrParams;\nvarying vec3 vEmissive;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vEmissive;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vPbrParams.x, 0.04, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp( vPbrParams.y, 0.0, 1.0 );')
      .replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP )\n  iblIrradiance *= vPbrParams.z;\n  radiance *= vPbrParams.z;\n#endif'
      );
  };
  mat.needsUpdate = true;
  pbrUberMaterialCache.set(side, mat);
  return mat;
}

function isOpaqueUntexturedStandardMaterial(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (mat.type !== 'MeshStandardMaterial') return false;
  const std = mat as THREE.MeshStandardMaterial;
  if (std.userData?.dynamicEmissive) return false;
  if (std.transparent || std.opacity < 0.999 || std.depthWrite === false) return false;
  if (std.wireframe || std.flatShading || std.polygonOffset) return false;
  if (std.side !== THREE.FrontSide && std.side !== THREE.DoubleSide) return false;
  const isAlreadyUber = pbrUberMaterialCache.get(std.side) === std;
  if (isAlreadyUber) return true;
  if (std.shadowSide !== null && std.shadowSide !== std.side) return false;
  if (std.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  return !materialRequiresUv(std);
}

function isOpaqueUntexturedPhysicalBatchable(mat: THREE.Material): mat is THREE.MeshPhysicalMaterial {
  if (mat.type !== 'MeshPhysicalMaterial') return false;
  const p = mat as THREE.MeshPhysicalMaterial;
  if (p.userData?.dynamicEmissive || p.transparent || p.opacity < 0.999 || p.depthWrite === false) return false;
  if (p.clearcoat < 0.9 || p.wireframe || p.flatShading || p.polygonOffset || p.transmission > 0 || p.sheen > 0 || p.iridescence > 0) return false;
  if (p.emissiveIntensity > 0 && (p.emissive.r > 0 || p.emissive.g > 0 || p.emissive.b > 0)) return false;
  if (p.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  return !materialRequiresUv(p);
}

function getPhysicalColorBatchMat(src: THREE.MeshPhysicalMaterial): { key: string; mat: THREE.MeshPhysicalMaterial } {
  const key = `physuber|${src.side}`;
  let mat = physColorBatchCache.get(key);
  if (!mat) {
    mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, vertexColors: true, roughness: 1.0, metalness: 1.0,
      clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.0,
      side: src.side, shadowSide: THREE.FrontSide,
    });
    mat.customProgramCacheKey = () => `eevee_phys_clearcoat_uber_v1_${src.side}`;
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aPbrParams;\nvarying vec3 vPbrParams;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbrParams = aPbrParams;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPbrParams;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vPbrParams.x, 0.04, 1.0 );')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp( vPbrParams.y, 0.0, 1.0 );')
        .replace(
          '#include <lights_fragment_maps>',
          '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP )\n  iblIrradiance *= vPbrParams.z;\n  radiance *= vPbrParams.z;\n#endif'
        );
    };
    mat.needsUpdate = true;
    physColorBatchCache.set(key, mat);
  }
  return { key, mat };
}

function attachPbrVertexAttributes(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, srcGeo?: THREE.BufferGeometry): void {
  const count = geo.getAttribute('position').count;
  if (srcGeo && pbrUberMaterialCache.get(mat.side) === mat) {
    const srcColor = srcGeo.getAttribute('color');
    const srcPbr = srcGeo.getAttribute('aPbrParams');
    const srcEm = srcGeo.getAttribute('aEmissive');
    if (srcColor && srcPbr && srcColor.count === count && srcPbr.count === count) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(srcColor.array as ArrayLike<number>), 3, false));
      geo.setAttribute('aPbrParams', new THREE.Float32BufferAttribute(new Float32Array(srcPbr.array as ArrayLike<number>), 3, false));
      geo.setAttribute(
        'aEmissive',
        new THREE.Float32BufferAttribute(
          srcEm && srcEm.count === count ? new Float32Array(srcEm.array as ArrayLike<number>) : new Float32Array(count * 3),
          3,
          false
        )
      );
      return;
    }
  }
  const colors = new Float32Array(count * 3);
  const pbr = new Float32Array(count * 3);
  const emissives = new Float32Array(count * 3);
  const { r, g, b } = mat.color;
  const rough = Number.isFinite(mat.roughness) ? mat.roughness : 0.5;
  const metal = Number.isFinite(mat.metalness) ? mat.metalness : 0.0;
  const env = Number.isFinite(mat.envMapIntensity) ? mat.envMapIntensity : 1.0;
  const ei = Number.isFinite(mat.emissiveIntensity) ? mat.emissiveIntensity : 1.0;
  const er = mat.emissive.r * ei, eg = mat.emissive.g * ei, eb = mat.emissive.b * ei;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    colors[i3] = r; colors[i3 + 1] = g; colors[i3 + 2] = b;
    pbr[i3] = rough; pbr[i3 + 1] = metal; pbr[i3 + 2] = env;
    emissives[i3] = er; emissives[i3 + 1] = eg; emissives[i3 + 2] = eb;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3, false));
  geo.setAttribute('aPbrParams', new THREE.Float32BufferAttribute(pbr, 3, false));
  geo.setAttribute('aEmissive', new THREE.Float32BufferAttribute(emissives, 3, false));
}

/** Non-destructive static batching (supports single/multi-material meshes and optional Uber PBR v2). */
export function buildNonDestructiveMergedBatch(
  sourceMeshes: THREE.Mesh[],
  referenceRoot: THREE.Object3D,
  options?: NonDestructiveBatchOptions
): {
  group: THREE.Group;
  batchedSources: THREE.Mesh[];
  createdGeometries: THREE.BufferGeometry[];
} {
  const enableUber = Boolean(options?.enableOpaquePbrUberBatch);
  const unifyReceiveShadow = Boolean(options?.unifyOpaqueReceiveShadow);
  referenceRoot.updateWorldMatrix(true, true);
  const rootInv = referenceRoot.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();

  const buckets = new Map<string, MergeBucket>();
  const meshPlannedParts = new Map<THREE.Mesh, Array<{ bucketKey: string; entry: BucketEntry; sourceMat: THREE.Material }>>();

  const addEntryToBucket = (mesh: THREE.Mesh, mat: THREE.Material, groupRange?: { start: number; count: number }): string | null => {
    if (!mat || mat.colorWrite === false) return null;
    const useUber = enableUber && isOpaqueUntexturedStandardMaterial(mat);
    const physBatch = !useUber && enableUber && isOpaqueUntexturedPhysicalBatchable(mat) ? getPhysicalColorBatchMat(mat) : null;
    const effectiveRenderOrder = !mat.transparent && mat.depthWrite !== false ? 0 : mesh.renderOrder;
    const effectiveReceiveShadow = (useUber || physBatch) && unifyReceiveShadow ? true : mesh.receiveShadow;
    const effectiveSide = useUber && unifyReceiveShadow ? THREE.DoubleSide : mat.side;
    const hasUv = !useUber && !physBatch && materialRequiresUv(mat) && Boolean(mesh.geometry.getAttribute('uv'));
    const hasUv1 = !useUber && !physBatch && materialRequiresUv1(mat) && Boolean(mesh.geometry.getAttribute('uv1'));
    const key = useUber
      ? `uber|${effectiveSide}|${+mesh.castShadow}|${+effectiveReceiveShadow}`
      : physBatch
        ? `${physBatch.key}|${+mesh.castShadow}|${+effectiveReceiveShadow}`
        : `${mat.uuid}|${+mesh.castShadow}|${+mesh.receiveShadow}|${effectiveRenderOrder}|${+hasUv}|${+hasUv1}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: useUber ? getPbrUberMaterial(effectiveSide) : physBatch ? physBatch.mat : mat,
        castShadow: mesh.castShadow,
        receiveShadow: effectiveReceiveShadow,
        renderOrder: effectiveRenderOrder,
        raycastDisabled: true,
        hasUv,
        hasUv1,
        isUber: useUber,
        entries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.entries.push(groupRange ? { mesh, groupRange } : { mesh });
    return key;
  };

  for (const obj of sourceMeshes) {
    const geo = obj.geometry;
    if (!geo?.getAttribute('position')) continue;

    if (Array.isArray(obj.material)) {
      const groups = geo.groups;
      if (!groups?.length) continue;
      let allDrawable = true;
      const validGroups: Array<{ mat: THREE.Material; start: number; count: number }> = [];
      for (const grp of groups) {
        if (grp.count <= 0) continue;
        const mat = obj.material[grp.materialIndex ?? 0];
        if (!mat || mat.colorWrite === false) { allDrawable = false; break; }
        validGroups.push({ mat, start: grp.start, count: grp.count });
      }
      if (!allDrawable || validGroups.length === 0) continue;
      const planned: Array<{ bucketKey: string; entry: BucketEntry; sourceMat: THREE.Material }> = [];
      for (const vg of validGroups) {
        const key = addEntryToBucket(obj, vg.mat, { start: vg.start, count: vg.count });
        if (key) {
          const entries = buckets.get(key)!.entries;
          planned.push({ bucketKey: key, entry: entries[entries.length - 1], sourceMat: vg.mat });
        }
      }
      if (planned.length === validGroups.length) meshPlannedParts.set(obj, planned);
      continue;
    }

    if (!obj.material || obj.material.colorWrite === false) continue;
    const key = addEntryToBucket(obj, obj.material);
    if (key) {
      const entries = buckets.get(key)!.entries;
      meshPlannedParts.set(obj, [{ bucketKey: key, entry: entries[entries.length - 1], sourceMat: obj.material }]);
    }
  }

  const preparedByEntry = new Map<BucketEntry, THREE.BufferGeometry>();
  const eligibleMeshes = new Set<THREE.Mesh>();

  for (const [mesh, parts] of meshPlannedParts.entries()) {
    if (!parts.some((p) => (buckets.get(p.bucketKey)?.entries.length ?? 0) >= 2)) continue;
    mesh.updateWorldMatrix(true, false);
    relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
    const builtParts: Array<{ entry: BucketEntry; geo: THREE.BufferGeometry }> = [];
    let allOk = true;
    for (const part of parts) {
      const bucket = buckets.get(part.bucketKey)!;
      const g = prepareGeometryForBatchMerge(mesh.geometry, relMatrix, bucket.hasUv, part.entry.groupRange, bucket.hasUv1);
      if (!g) { allOk = false; break; }
      if (bucket.isUber && part.sourceMat instanceof THREE.MeshStandardMaterial) {
        attachPbrVertexAttributes(g, part.sourceMat, mesh.geometry);
      } else if (bucket.material !== part.sourceMat && part.sourceMat instanceof THREE.MeshPhysicalMaterial) {
        attachPbrVertexAttributes(g, part.sourceMat, mesh.geometry);
      }
      builtParts.push({ entry: part.entry, geo: g });
    }
    if (!allOk) {
      for (const bp of builtParts) bp.geo.dispose();
      continue;
    }
    eligibleMeshes.add(mesh);
    for (const bp of builtParts) preparedByEntry.set(bp.entry, bp.geo);
  }

  const group = new THREE.Group();
  group.name = 'settled_static_batch';
  const batchedSources = Array.from(eligibleMeshes);
  const createdGeometries: THREE.BufferGeometry[] = [];

  for (const bucket of buckets.values()) {
    const prepared: THREE.BufferGeometry[] = [];
    for (const entry of bucket.entries) {
      if (!eligibleMeshes.has(entry.mesh)) continue;
      const g = preparedByEntry.get(entry);
      if (g) prepared.push(g);
    }
    const merged = mergePreparedGeometries(prepared);
    if (!merged) continue;

    createdGeometries.push(merged);
    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    mergedMesh.raycast = NOOP_RAYCAST;
    group.add(mergedMesh);
  }

  return { group, batchedSources, createdGeometries };
}

export interface VertexColorBatchEntry {
  key: string;
  meshes: THREE.Mesh[];
}

interface VertexColorSlice {
  startVert: number;
  vertCount: number;
  r: number;
  g: number;
  b: number;
  a: number;
  initialized: boolean;
}

export interface VertexColorDynamicBatch {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  batchedSources: THREE.Mesh[];
  setSliceColor: (key: string, r: number, g: number, b: number, a?: number) => void;
  commitColors: () => boolean;
  restoreSources: () => void;
  dispose: () => void;
}

/** Non-destructive dynamic vertex-color batch (moves source meshes to Layer 2 while keeping raycast/traversal intact). */
export function buildVertexColorDynamicBatch(
  entries: VertexColorBatchEntry[],
  referenceRoot: THREE.Object3D,
  material: THREE.Material,
  options?: { name?: string; renderOrder?: number; colorStride?: 3 | 4; includeUv?: boolean }
): VertexColorDynamicBatch | null {
  const stride = options?.colorStride ?? 3;
  const includeUv = options?.includeUv ?? materialRequiresUv(material);
  referenceRoot.updateWorldMatrix(true, true);
  const rootInv = referenceRoot.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();

  const preparedGeos: THREE.BufferGeometry[] = [];
  const batchedSources: THREE.Mesh[] = [];
  const slices = new Map<string, VertexColorSlice>();
  let totalVerts = 0;

  for (const entry of entries) {
    const startVert = totalVerts;
    let sliceVerts = 0;
    for (const srcMesh of entry.meshes) {
      if (!srcMesh.geometry?.getAttribute('position')) continue;
      srcMesh.updateWorldMatrix(true, false);
      relMatrix.multiplyMatrices(rootInv, srcMesh.matrixWorld);
      const geo = prepareGeometryForBatchMerge(srcMesh.geometry, relMatrix, includeUv);
      if (!geo) continue;
      preparedGeos.push(geo);
      batchedSources.push(srcMesh);
      sliceVerts += geo.getAttribute('position').count;
    }
    if (sliceVerts > 0) {
      slices.set(entry.key, { startVert, vertCount: sliceVerts, r: -1, g: -1, b: -1, a: -1, initialized: false });
      totalVerts += sliceVerts;
    }
  }

  if (preparedGeos.length === 0 || totalVerts === 0) return null;
  const merged = mergePreparedGeometries(preparedGeos);
  if (!merged) return null;

  const colorArray = new Float32Array(totalVerts * stride);
  const colorAttr = new THREE.BufferAttribute(colorArray, stride);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  merged.setAttribute('color', colorAttr);

  const mesh = new THREE.Mesh(merged, material);
  mesh.name = options?.name ?? 'vertex_color_dynamic_batch';
  mesh.renderOrder = options?.renderOrder ?? 0;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = NOOP_RAYCAST;

  for (const src of batchedSources) src.layers.set(2);
  let dirty = true;

  const setSliceColor = (key: string, r: number, g: number, b: number, a = 1): void => {
    const slice = slices.get(key);
    if (!slice) return;
    if (
      slice.initialized &&
      Math.abs(slice.r - r) < 0.0012 &&
      Math.abs(slice.g - g) < 0.0012 &&
      Math.abs(slice.b - b) < 0.0012 &&
      (stride === 3 || Math.abs(slice.a - a) < 0.0012)
    ) return;
    slice.r = r; slice.g = g; slice.b = b; slice.a = a; slice.initialized = true;

    const end = slice.startVert + slice.vertCount;
    for (let v = slice.startVert; v < end; v++) {
      const i = v * stride;
      colorArray[i] = r;
      colorArray[i + 1] = g;
      colorArray[i + 2] = b;
      if (stride === 4) colorArray[i + 3] = a;
    }
    dirty = true;
  };

  const commitColors = (): boolean => {
    if (!dirty) return false;
    colorAttr.needsUpdate = true;
    dirty = false;
    return true;
  };

  const restoreSources = (): void => {
    for (const src of batchedSources) src.layers.set(0);
  };

  const dispose = (): void => {
    restoreSources();
    merged.dispose();
    slices.clear();
  };

  return { mesh, geometry: merged, batchedSources, setSliceColor, commitColors, restoreSources, dispose };
}
