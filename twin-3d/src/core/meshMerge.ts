import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MergeGroupOptions {
  /** 返回 true 表示保留该 Mesh 不参与合并（例如动态变色/独立动画/保护灯带节点） */
  keepPredicate?: (mesh: THREE.Mesh) => boolean;
  /** 是否释放被合并替代的原始几何体（仅当几何体由当前组独占时设 true，默认 true） */
  disposeOriginals?: boolean;
  /** 注册新生成的合并几何体，便于外部统一 dispose */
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
  entries: BucketEntry[];
}

type AnyBufferAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/**
 * 判断材质是否实际采样 UV 纹理贴图：
 * 纯色无贴图材质（MeshStandardMaterial/MeshBasicMaterial 等）着色器完全不读取 UV，
 * 合批分桶时无需因部分几何体缺省 UV 而拆分成两次 Draw Call。
 */
function materialRequiresUv(mat: THREE.Material): boolean {
  if (mat instanceof THREE.ShaderMaterial) return true;
  const m = mat as unknown as Record<string, unknown>;
  return Boolean(
    m.map ||
      m.normalMap ||
      m.roughnessMap ||
      m.metalnessMap ||
      m.emissiveMap ||
      m.alphaMap ||
      m.aoMap ||
      m.bumpMap ||
      m.displacementMap ||
      m.lightMap ||
      m.specularMap ||
      m.clearcoatMap ||
      m.clearcoatNormalMap ||
      m.clearcoatRoughnessMap ||
      m.sheenColorMap ||
      m.sheenRoughnessMap ||
      m.transmissionMap ||
      m.thicknessMap ||
      m.iridescenceMap ||
      m.iridescenceThicknessMap ||
      m.anisotropyMap
  );
}

/**
 * 将任意源几何体（或其中单个多材质 geometry.group 区间）安全解量化、展开为非索引标准 Float32 BufferGeometry 并应用相对矩阵变换：
 * - 自动兼容 KHR_mesh_quantization / EXT_meshopt_compression 产生的 InterleavedBufferAttribute 与整数量化缓冲；
 * - 支持负行列式镜像矩阵（如左翼 L 型衣柜），自动翻转三角形绕序并保持正确朝外法线，零翻面破洞；
 * - 若源几何体属性缺失、维度异常或含 NaN/Infinity，则返回 null（调用方跳过合批且绝不隐藏原网格）。
 */
function prepareGeometryForBatchMerge(
  src: THREE.BufferGeometry,
  relMatrix: THREE.Matrix4,
  includeUv: boolean,
  groupRange?: { start: number; count: number }
): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position') as AnyBufferAttribute | undefined;
  if (!posAttr || posAttr.itemSize !== 3 || posAttr.count <= 0) {
    return null;
  }

  const indexAttr = src.index;
  const totalCount = indexAttr ? indexAttr.count : posAttr.count;
  const rangeStart = groupRange ? Math.max(0, groupRange.start) : 0;
  const rangeEnd = groupRange
    ? Math.min(totalCount, groupRange.start + groupRange.count)
    : totalCount;
  const outCount = rangeEnd - rangeStart;
  if (outCount <= 0 || outCount % 3 !== 0) {
    return null;
  }

  const normAttr = src.getAttribute('normal') as AnyBufferAttribute | undefined;
  const hasValidNormal = Boolean(normAttr && normAttr.itemSize === 3 && normAttr.count >= posAttr.count);
  const uvAttr = includeUv ? (src.getAttribute('uv') as AnyBufferAttribute | undefined) : undefined;
  const hasValidUv = Boolean(uvAttr && uvAttr.itemSize >= 2 && uvAttr.count >= posAttr.count);
  if (includeUv && !hasValidUv) {
    return null;
  }

  const mElems = relMatrix.elements;
  for (let i = 0; i < 16; i++) {
    if (!Number.isFinite(mElems[i])) {
      return null;
    }
  }
  const flipWinding = relMatrix.determinant() < 0;

  const positions = new Float32Array(outCount * 3);
  const normals = hasValidNormal ? new Float32Array(outCount * 3) : null;
  const uvs = hasValidUv ? new Float32Array(outCount * 2) : null;

  for (let i = 0; i < outCount; i++) {
    // 镜像矩阵翻转每组三角形的 (v1, v2) 绕序以维持 FrontSide 正确渲染
    const localTriOffset = i % 3;
    const srcOffset =
      flipWinding && localTriOffset === 1
        ? i + 1
        : flipWinding && localTriOffset === 2
          ? i - 1
          : i;
    const rawIdx = rangeStart + srcOffset;
    const vi = indexAttr ? indexAttr.getX(rawIdx) : rawIdx;
    if (vi < 0 || vi >= posAttr.count) {
      return null;
    }

    const px = posAttr.getX(vi);
    const py = posAttr.getY(vi);
    const pz = posAttr.getZ(vi);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      return null;
    }
    const i3 = i * 3;
    positions[i3] = px;
    positions[i3 + 1] = py;
    positions[i3 + 2] = pz;

    if (normals && normAttr) {
      const nx = normAttr.getX(vi);
      const ny = normAttr.getY(vi);
      const nz = normAttr.getZ(vi);
      normals[i3] = Number.isFinite(nx) ? nx : 0;
      normals[i3 + 1] = Number.isFinite(ny) ? ny : 1;
      normals[i3 + 2] = Number.isFinite(nz) ? nz : 0;
    }

    if (uvs && uvAttr) {
      const u = uvAttr.getX(vi);
      const v = uvAttr.getY(vi);
      const i2 = i * 2;
      uvs[i2] = Number.isFinite(u) ? u : 0;
      uvs[i2 + 1] = Number.isFinite(v) ? v : 0;
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3, false));
  if (normals) {
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3, false));
  }
  if (uvs) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2, false));
  }

  out.applyMatrix4(relMatrix);

  // applyMatrix4 对负行列式矩阵使用 normalMatrix=inv(transpose(M)) 会将法线反向，镜像绕序后需还原指向外侧
  if (flipWinding && normals) {
    const outNorm = out.getAttribute('normal') as THREE.BufferAttribute;
    const arr = outNorm.array as Float32Array;
    for (let i = 0; i < arr.length; i++) arr[i] = -arr[i];
    outNorm.needsUpdate = true;
  }

  if (!out.getAttribute('normal')) {
    out.computeVertexNormals();
  }

  return out;
}

/**
 * 将容器内静态同材质单材质 Mesh 按 (material, shadow, renderOrder, raycast, uv) 分桶合并为单个 BufferGeometry，
 * 大幅压低 WebGL Draw Calls，同时 100% 保留原有外观、层级可见性与父级动画变换。
 */
export function mergeGroupMeshesByMaterial(
  root: THREE.Object3D,
  options?: MergeGroupOptions
): number {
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
    if (geo) {
      geoRefCount.set(geo, (geoRefCount.get(geo) ?? 0) + 1);
    }
    if (!obj.visible) return;
    if (!geo || !geo.getAttribute('position')) return;
    if (Array.isArray(obj.material)) return;
    if (!obj.material || obj.material.colorWrite === false) return;
    if (keepPredicate?.(obj)) return;

    const raycastDisabled = obj.raycast !== THREE.Mesh.prototype.raycast;
    const hasUv = materialRequiresUv(obj.material) && Boolean(geo.getAttribute('uv'));
    const key = `${obj.material.uuid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}|${raycastDisabled ? 1 : 0}|${hasUv ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        renderOrder: obj.renderOrder,
        raycastDisabled,
        hasUv,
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
      const geo = prepareGeometryForBatchMerge(entry.mesh.geometry, relMatrix, bucket.hasUv);
      if (!geo) continue;
      prepared.push(geo);
      validMeshes.push(entry.mesh);
    }

    if (prepared.length < 2) {
      for (const g of prepared) g.dispose();
      continue;
    }

    const merged = mergeGeometries(prepared, false);
    for (const g of prepared) g.dispose();
    if (!merged) continue;
    options?.onCreatedGeometry?.(merged);

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    if (bucket.raycastDisabled) {
      mergedMesh.raycast = () => {};
    }
    root.add(mergedMesh);

    for (const oldMesh of validMeshes) {
      oldMesh.parent?.remove(oldMesh);
      if (disposeOriginals && oldMesh.geometry) {
        const remaining = (geoRefCount.get(oldMesh.geometry) ?? 1) - 1;
        geoRefCount.set(oldMesh.geometry, remaining);
        if (remaining <= 0) {
          toDispose.add(oldMesh.geometry);
        }
      }
    }
    mergedCount += validMeshes.length - 1;
  }

  for (const g of toDispose) {
    g.dispose();
  }

  return mergedCount;
}

export interface NonDestructiveBatchOptions {
  /**
   * 启用精确 PBR Uber-Batch：将全部不透明、无贴图、无自发光、无自定义着色器的 MeshStandardMaterial
   * 合并进按 (castShadow, receiveShadow, side) 分组的单一顶点属性 PBR 网格，100% 保留逐顶点精确 color/roughness/metalness/envMapIntensity。
   */
  enableOpaquePbrUberBatch?: boolean;
}

const pbrUberMaterialCache = new Map<THREE.Side, THREE.MeshStandardMaterial>();

function getPbrUberMaterial(side: THREE.Side): THREE.MeshStandardMaterial {
  let mat = pbrUberMaterialCache.get(side);
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.0,
    side,
  });
  mat.customProgramCacheKey = () => `eevee_pbr_uber_batch_v1_${side}`;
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
        `#include <lights_fragment_maps>
#if defined( USE_ENVMAP )
  iblIrradiance *= vPbrParams.z;
  radiance *= vPbrParams.z;
#endif`
      );
  };
  mat.needsUpdate = true;
  pbrUberMaterialCache.set(side, mat);
  return mat;
}

function isOpaqueUntexturedStandardMaterial(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (mat.type !== 'MeshStandardMaterial') return false;
  const std = mat as THREE.MeshStandardMaterial;
  if (std.transparent || std.opacity < 0.999 || std.depthWrite === false) return false;
  if (std.wireframe || std.flatShading || std.polygonOffset) return false;
  if (std.shadowSide !== null) return false;
  if (std.side !== THREE.FrontSide && std.side !== THREE.DoubleSide) return false;
  if (std.emissive.r > 1e-4 || std.emissive.g > 1e-4 || std.emissive.b > 1e-4) return false;
  if (std.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  if (materialRequiresUv(std)) return false;
  return true;
}

function attachPbrVertexAttributes(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial): void {
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const pbr = new Float32Array(count * 3);
  const r = mat.color.r;
  const g = mat.color.g;
  const b = mat.color.b;
  const rough = Number.isFinite(mat.roughness) ? mat.roughness : 0.5;
  const metal = Number.isFinite(mat.metalness) ? mat.metalness : 0.0;
  const env = Number.isFinite(mat.envMapIntensity) ? mat.envMapIntensity : 1.0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    colors[i3] = r;
    colors[i3 + 1] = g;
    colors[i3 + 2] = b;
    pbr[i3] = rough;
    pbr[i3 + 1] = metal;
    pbr[i3 + 2] = env;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3, false));
  geo.setAttribute('aPbrParams', new THREE.Float32BufferAttribute(pbr, 3, false));
}

/**
 * 非破坏性静态合批：从指定源网格集合生成独立合批 Group（不移除原网格，供落定态即时切换），
 * 支持单材质 Mesh 与多材质 Array<Material> Mesh（按 geometry.groups 拆组并入共享材质桶），
 * 可选启用精确 PBR Uber-Batch 跨不透明无贴图 MeshStandardMaterial 合批。
 */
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
  referenceRoot.updateWorldMatrix(true, true);
  const rootInv = referenceRoot.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();

  const buckets = new Map<string, MergeBucket & { isUber?: boolean }>();
  const meshPlannedParts = new Map<
    THREE.Mesh,
    Array<{ bucketKey: string; entry: BucketEntry; sourceMat: THREE.Material }>
  >();

  const addEntryToBucket = (
    mesh: THREE.Mesh,
    mat: THREE.Material,
    groupRange?: { start: number; count: number }
  ): string | null => {
    if (!mat || mat.colorWrite === false) return null;
    const geo = mesh.geometry;
    const useUber = enableUber && isOpaqueUntexturedStandardMaterial(mat);
    const isOpaqueDepth = !mat.transparent && mat.depthWrite !== false;
    const effectiveRenderOrder = isOpaqueDepth ? 0 : mesh.renderOrder;
    const hasUv = !useUber && materialRequiresUv(mat) && Boolean(geo.getAttribute('uv'));
    // 非破坏性合批输出网格一律禁用 raycast（射线拾取走 Layer 2 源网格），无需按 raycastDisabled 拆桶
    const key = useUber
      ? `uber|${mat.side}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`
      : `${mat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${effectiveRenderOrder}|${hasUv ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: useUber ? getPbrUberMaterial(mat.side) : mat,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: effectiveRenderOrder,
        raycastDisabled: true,
        hasUv,
        isUber: useUber,
        entries: [],
      };
      buckets.set(key, bucket);
    }
    const entry: BucketEntry = groupRange ? { mesh, groupRange } : { mesh };
    bucket.entries.push(entry);
    return key;
  };

  for (const obj of sourceMeshes) {
    const geo = obj.geometry;
    if (!geo || !geo.getAttribute('position')) continue;

    if (Array.isArray(obj.material)) {
      const groups = geo.groups;
      if (!groups || groups.length === 0) continue;
      const mats = obj.material;
      let allDrawable = true;
      const validGroups: Array<{ mat: THREE.Material; start: number; count: number }> = [];
      for (const grp of groups) {
        if (grp.count <= 0) continue;
        const mat = mats[grp.materialIndex ?? 0];
        if (!mat || mat.colorWrite === false) {
          allDrawable = false;
          break;
        }
        validGroups.push({ mat, start: grp.start, count: grp.count });
      }
      if (!allDrawable || validGroups.length === 0) continue;

      const planned: Array<{ bucketKey: string; entry: BucketEntry; sourceMat: THREE.Material }> = [];
      for (const vg of validGroups) {
        const key = addEntryToBucket(obj, vg.mat, { start: vg.start, count: vg.count });
        if (key) {
          const b = buckets.get(key)!;
          planned.push({ bucketKey: key, entry: b.entries[b.entries.length - 1], sourceMat: vg.mat });
        }
      }
      if (planned.length === validGroups.length) {
        meshPlannedParts.set(obj, planned);
      }
      continue;
    }

    if (!obj.material || obj.material.colorWrite === false) continue;
    const key = addEntryToBucket(obj, obj.material);
    if (key) {
      const b = buckets.get(key)!;
      meshPlannedParts.set(obj, [{ bucketKey: key, entry: b.entries[b.entries.length - 1], sourceMat: obj.material }]);
    }
  }

  // 确认每个候选 Mesh 是否满足净收益条件：
  // - 单材质 Mesh：所属桶至少 2 条目；
  // - 多材质 Mesh：所有分片均可安全转换且至少有 1 个分片并入 ≥2 条目大桶（此时隐藏原多材质 Mesh 必然净减 drawCalls）。
  const preparedByEntry = new Map<BucketEntry, THREE.BufferGeometry>();
  const eligibleMeshes = new Set<THREE.Mesh>();

  for (const [mesh, parts] of meshPlannedParts.entries()) {
    const hasSharedBucket = parts.some((p) => (buckets.get(p.bucketKey)?.entries.length ?? 0) >= 2);
    if (!hasSharedBucket) continue;

    mesh.updateWorldMatrix(true, false);
    relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
    const builtParts: Array<{ entry: BucketEntry; geo: THREE.BufferGeometry }> = [];
    let allOk = true;
    for (const part of parts) {
      const bucket = buckets.get(part.bucketKey)!;
      const g = prepareGeometryForBatchMerge(mesh.geometry, relMatrix, bucket.hasUv, part.entry.groupRange);
      if (!g) {
        allOk = false;
        break;
      }
      if (bucket.isUber && part.sourceMat instanceof THREE.MeshStandardMaterial) {
        attachPbrVertexAttributes(g, part.sourceMat);
      }
      builtParts.push({ entry: part.entry, geo: g });
    }
    if (!allOk) {
      for (const bp of builtParts) bp.geo.dispose();
      continue;
    }
    eligibleMeshes.add(mesh);
    for (const bp of builtParts) {
      preparedByEntry.set(bp.entry, bp.geo);
    }
  }

  const group = new THREE.Group();
  group.name = 'settled_static_batch';
  const batchedSources: THREE.Mesh[] = Array.from(eligibleMeshes);
  const createdGeometries: THREE.BufferGeometry[] = [];

  for (const bucket of buckets.values()) {
    const prepared: THREE.BufferGeometry[] = [];
    for (const entry of bucket.entries) {
      if (!eligibleMeshes.has(entry.mesh)) continue;
      const g = preparedByEntry.get(entry);
      if (g) prepared.push(g);
    }
    if (prepared.length === 0) continue;

    const merged = prepared.length === 1 ? prepared[0] : mergeGeometries(prepared, false);
    if (prepared.length > 1) {
      for (const g of prepared) g.dispose();
    }
    if (!merged) continue;

    createdGeometries.push(merged);
    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    mergedMesh.raycast = () => {};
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

/**
 * 非破坏性顶点色动态合批：
 * 将多个独立变色/独立开关的同类轻量光效网格（如分房间无主灯筒射光柱/光斑、多分区暗藏灯带柔光）
 * 合并为单一 WebGL Draw Call，同时保留原源网格于 Layer 2（不破坏任何 traverse / getObjectByName / Raycaster 拾取）。
 * - `colorStride = 3`：适用于 AdditiveBlending 材质（将 RGB 预乘 opacity 写入顶点色，opacity=0 即完全透明零绘制开销）；
 * - `colorStride = 4`：适用于常规透明材质（启用 Three.js USE_COLOR_ALPHA，单次 Draw Call 支持各分区独立颜色与透明度）。
 */
export function buildVertexColorDynamicBatch(
  entries: VertexColorBatchEntry[],
  referenceRoot: THREE.Object3D,
  material: THREE.Material,
  options?: {
    name?: string;
    renderOrder?: number;
    colorStride?: 3 | 4;
    includeUv?: boolean;
  }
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
    const entryGeos: THREE.BufferGeometry[] = [];
    const entryMeshes: THREE.Mesh[] = [];

    for (const srcMesh of entry.meshes) {
      if (!srcMesh.geometry || !srcMesh.geometry.getAttribute('position')) continue;
      srcMesh.updateWorldMatrix(true, false);
      relMatrix.multiplyMatrices(rootInv, srcMesh.matrixWorld);
      const geo = prepareGeometryForBatchMerge(srcMesh.geometry, relMatrix, includeUv);
      if (!geo) continue;
      const vCount = geo.getAttribute('position').count;
      entryGeos.push(geo);
      entryMeshes.push(srcMesh);
      sliceVerts += vCount;
    }

    if (sliceVerts > 0) {
      for (const g of entryGeos) preparedGeos.push(g);
      for (const m of entryMeshes) batchedSources.push(m);
      slices.set(entry.key, {
        startVert,
        vertCount: sliceVerts,
        r: -1,
        g: -1,
        b: -1,
        a: -1,
        initialized: false,
      });
      totalVerts += sliceVerts;
    }
  }

  if (preparedGeos.length === 0 || totalVerts === 0) {
    return null;
  }

  const merged = preparedGeos.length === 1 ? preparedGeos[0] : mergeGeometries(preparedGeos, false);
  if (preparedGeos.length > 1) {
    for (const g of preparedGeos) g.dispose();
  }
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
  mesh.raycast = () => {};

  for (const src of batchedSources) {
    src.layers.set(2);
  }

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
    ) {
      return;
    }
    slice.r = r;
    slice.g = g;
    slice.b = b;
    slice.a = a;
    slice.initialized = true;

    const end = slice.startVert + slice.vertCount;
    if (stride === 4) {
      for (let v = slice.startVert; v < end; v++) {
        const i = v * 4;
        colorArray[i] = r;
        colorArray[i + 1] = g;
        colorArray[i + 2] = b;
        colorArray[i + 3] = a;
      }
    } else {
      for (let v = slice.startVert; v < end; v++) {
        const i = v * 3;
        colorArray[i] = r;
        colorArray[i + 1] = g;
        colorArray[i + 2] = b;
      }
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
    for (const src of batchedSources) {
      src.layers.set(0);
    }
  };

  const dispose = (): void => {
    restoreSources();
    merged.dispose();
    slices.clear();
  };

  return {
    mesh,
    geometry: merged,
    batchedSources,
    setSliceColor,
    commitColors,
    restoreSources,
    dispose,
  };
}
