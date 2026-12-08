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
    for (const mesh of bucket.meshes) {
      const src = mesh.geometry;
      const cloned = src.index ? src.toNonIndexed() : src.clone();

      relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
      cloned.applyMatrix4(relMatrix);

      if (!cloned.getAttribute('normal')) {
        cloned.computeVertexNormals();
      }

      // 统一属性集合，保证 mergeGeometries 100% 成功（仅保留 position / normal / 可选 uv）
      for (const attrName of Object.keys(cloned.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && bucket.hasUv) continue;
        cloned.deleteAttribute(attrName);
      }
      cloned.clearGroups();
      prepared.push(cloned);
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

    for (const oldMesh of bucket.meshes) {
      oldMesh.parent?.remove(oldMesh);
      if (disposeOriginals && oldMesh.geometry) {
        const remaining = (geoRefCount.get(oldMesh.geometry) ?? 1) - 1;
        geoRefCount.set(oldMesh.geometry, remaining);
        if (remaining <= 0) {
          toDispose.add(oldMesh.geometry);
        }
      }
    }
    mergedCount += bucket.meshes.length - 1;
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
    for (const mesh of bucket.meshes) {
      const src = mesh.geometry;
      const cloned = src.index ? src.toNonIndexed() : src.clone();
      relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
      cloned.applyMatrix4(relMatrix);
      if (!cloned.getAttribute('normal')) {
        cloned.computeVertexNormals();
      }
      for (const attrName of Object.keys(cloned.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && bucket.hasUv) continue;
        cloned.deleteAttribute(attrName);
      }
      cloned.clearGroups();
      prepared.push(cloned);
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
    for (const m of bucket.meshes) {
      batchedSources.push(m);
    }
  }

  return { group, batchedSources, createdGeometries };
}
