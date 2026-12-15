import * as THREE from 'three';
import type { AssetDefinition, WhiteModelMaterials } from '../core/types';
import { disposeObjectGeometries } from '../core/geometryUtils';
import { GLB_ASSET_OVERRIDES, loadNormalizedGlbAsset } from '../core/glbAdapter';

export type ModelSource = 'glb' | 'procedural' | 'fallback' | 'loading';

export function releaseLabModelGroup(group: THREE.Group) {
  if (!group.userData.isGlbAsset) disposeObjectGeometries(group);
  const geos = new Set<THREE.BufferGeometry>(group.userData.ownedGeometries as THREE.BufferGeometry[] | undefined);
  const spGeo = (group.userData.shadowProxyMesh as THREE.Mesh | undefined)?.geometry;
  if (spGeo) geos.add(spGeo);
  const srGeo = (group.userData.statusRingMesh as THREE.Mesh | undefined)?.geometry;
  if (srGeo) geos.add(srGeo);
  for (const g of geos) g.dispose();
  for (const material of (group.userData.ownedMaterials as THREE.Material[] | undefined) ?? []) {
    if (material && !material.userData?.sharedCachedMaterial) material.dispose();
  }
  for (const texture of (group.userData.ownedTextures as THREE.Texture[] | undefined) ?? []) texture.dispose();
}
const release = releaseLabModelGroup;

export function mountLabModel(
  host: THREE.Group,
  asset: AssetDefinition,
  materials: WhiteModelMaterials,
  onReady?: (source: ModelSource) => void
) {
  let current = asset.build({ size: asset.defaultSize, materials, showEdges: false, params: { assetLabDetail: true } });
  let disposed = false;
  host.add(current);
  const mapping = GLB_ASSET_OVERRIDES[asset.id];
  if (mapping) {
    onReady?.('loading');
    loadNormalizedGlbAsset(mapping, asset.defaultSize, asset.pivotY, asset.pivotZ, materials, {
      assetId: asset.id,
      itemParams: asset.id === 'car_sedan' ? { bodyColor: '#e4e0d8', chargePortSide: 'left' } : undefined,
    }).then(
      (model) => {
        if (disposed) { release(model); return; }
        host.remove(current);
        release(current);
        current = model;
        host.add(model);
        onReady?.('glb');
      },
      () => { if (!disposed) onReady?.('fallback'); }
    );
  } else {
    onReady?.('procedural');
  }
  return () => { disposed = true; host.remove(current); release(current); };
}

export function createCooktop() {
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.032, 0.57),
    new THREE.MeshStandardMaterial({ color: 0x26272a, metalness: 0.17, roughness: 0.44 })
  );
  slab.position.set(0, 0.392, -0.026);
  slab.receiveShadow = true;
  return slab;
}
