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

interface MergeBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  raycastDisabled: boolean;
  hasUv: boolean;
  meshes: THREE.Mesh[];
}

type AnyBufferAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/**
 * 将任意源几何体安全解量化、展开为非索引标准 Float32 BufferGeometry 并应用相对矩阵变换：
 * - 自动兼容 KHR_mesh_quantization / EXT_meshopt_compression 产生的 InterleavedBufferAttribute
 *   以及 Int16Array / Uint16Array / Int8Array / Uint8Array（无论 normalized=true 或 false）；
 * - 彻底杜绝 applyMatrix4 写回整数/归一化缓冲时坐标溢出坍缩导致网格消失；
 * - 若源几何体属性缺失、维度异常或含 NaN/Infinity，则返回 null（调用方跳过合批且绝不隐藏原网格）。
 */
function prepareGeometryForBatchMerge(
  src: THREE.BufferGeometry,
  relMatrix: THREE.Matrix4,
  includeUv: boolean
): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position') as AnyBufferAttribute | undefined;
  if (!posAttr || posAttr.itemSize !== 3 || posAttr.count <= 0) {
    return null;
  }

  const indexAttr = src.index;
  const outCount = indexAttr ? indexAttr.count : posAttr.count;
  if (outCount <= 0) {
    return null;
  }

  const normAttr = src.getAttribute('normal') as AnyBufferAttribute | undefined;
  const hasValidNormal = Boolean(normAttr && normAttr.itemSize === 3 && normAttr.count >= posAttr.count);
  const uvAttr = includeUv ? (src.getAttribute('uv') as AnyBufferAttribute | undefined) : undefined;
  const hasValidUv = Boolean(uvAttr && uvAttr.itemSize >= 2 && uvAttr.count >= posAttr.count);
  if (includeUv && !hasValidUv) {
    return null;
  }

  const positions = new Float32Array(outCount * 3);
  const normals = hasValidNormal ? new Float32Array(outCount * 3) : null;
  const uvs = hasValidUv ? new Float32Array(outCount * 2) : null;

  for (let i = 0; i < outCount; i++) {
    const vi = indexAttr ? indexAttr.getX(i) : i;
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

  const transformedPos = out.getAttribute('position');
  for (let i = 0; i < transformedPos.count; i++) {
    if (
      !Number.isFinite(transformedPos.getX(i)) ||
      !Number.isFinite(transformedPos.getY(i)) ||
      !Number.isFinite(transformedPos.getZ(i))
    ) {
      out.dispose();
      return null;
    }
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
    const hasUv = Boolean(geo.getAttribute('uv'));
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
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(obj);
  });

  let mergedCount = 0;
  const toDispose = new Set<THREE.BufferGeometry>();

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const prepared: THREE.BufferGeometry[] = [];
    const validMeshes: THREE.Mesh[] = [];
    for (const mesh of bucket.meshes) {
      relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
      const geo = prepareGeometryForBatchMerge(mesh.geometry, relMatrix, bucket.hasUv);
      if (!geo) continue;
      prepared.push(geo);
      validMeshes.push(mesh);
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

/**
 * 非破坏性静态合批：从指定源网格集合生成独立合批 Group（不移除原网格，供落定态即时切换），
 * 返回新建 Group、实际纳入合批的源网格列表与需统一 dispose 的合并几何体列表。
 */
export function buildNonDestructiveMergedBatch(
  sourceMeshes: THREE.Mesh[],
  referenceRoot: THREE.Object3D
): {
  group: THREE.Group;
  batchedSources: THREE.Mesh[];
  createdGeometries: THREE.BufferGeometry[];
} {
  referenceRoot.updateWorldMatrix(true, true);
  const rootInv = referenceRoot.matrixWorld.clone().invert();
  const relMatrix = new THREE.Matrix4();

  const buckets = new Map<string, MergeBucket>();
  for (const obj of sourceMeshes) {
    const geo = obj.geometry;
    if (!geo || !geo.getAttribute('position')) continue;
    if (Array.isArray(obj.material)) continue;
    if (!obj.material || obj.material.colorWrite === false) continue;

    const raycastDisabled = obj.raycast !== THREE.Mesh.prototype.raycast;
    const hasUv = Boolean(geo.getAttribute('uv'));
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
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(obj);
  }

  const group = new THREE.Group();
  group.name = 'settled_static_batch';
  const batchedSources: THREE.Mesh[] = [];
  const createdGeometries: THREE.BufferGeometry[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const prepared: THREE.BufferGeometry[] = [];
    const validMeshes: THREE.Mesh[] = [];
    for (const mesh of bucket.meshes) {
      relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
      const geo = prepareGeometryForBatchMerge(mesh.geometry, relMatrix, bucket.hasUv);
      if (!geo) continue;
      prepared.push(geo);
      validMeshes.push(mesh);
    }
    if (prepared.length < 2) {
      for (const g of prepared) g.dispose();
      continue;
    }

    const merged = mergeGeometries(prepared, false);
    for (const g of prepared) g.dispose();
    if (!merged) continue;

    createdGeometries.push(merged);
    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    mergedMesh.raycast = () => {};
    group.add(mergedMesh);
    for (const m of validMeshes) {
      batchedSources.push(m);
    }
  }

  return { group, batchedSources, createdGeometries };
}
