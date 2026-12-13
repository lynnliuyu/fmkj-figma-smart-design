import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';

const ids = ['wardrobe', 'wardrobe_l_corner'];

function binary(url: string) {
  return readFileSync(new URL(`../public/${url}`, import.meta.url));
}

async function load(url: string) {
  const bytes = binary(url);
  const document = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(document.buffers).toEqual([{ byteLength: expect.any(Number) }]);
  expect(document.images ?? []).toHaveLength(0);
  return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene;
}

function surface(model: THREE.Object3D, name: string) {
  const mesh = model.getObjectByName(`Wardrobe_${name}`);
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error(`Missing wardrobe surface ${name}`);
  }
  return mesh;
}

describe('#541 wardrobe finishes, footprint and batching', () => {
  beforeEach(() => setGlbLoadHandlerForTest(load));
  afterEach(resetGlbAdapterForTest);

  it('ships two self-contained GLBs below 200 KB', () => {
    expect(ids.reduce((total, id) => total + binary(GLB_ASSET_OVERRIDES[id].url).length, 0)).toBeLessThan(200000);
  });

  it.each(ids)('%s aligns the source, fallback and wall pivot at the floor', async (assetId) => {
    const asset = getAssetDefinition(assetId)!;
    const mapping = GLB_ASSET_OVERRIDES[assetId];
    const materials = createWhiteModelMaterials('night');
    const size = asset.defaultSize;
    const fallback = asset.build({ size, materials, showEdges: false, params: {} });
    try {
      const raw = await load(mapping.url);
      const bounds = new THREE.Box3().setFromObject(raw);
      expect(bounds.min.y).toBe(0);
      expect(bounds.getCenter(new THREE.Vector3()).z).toBeCloseTo(0, 6);
      expect(bounds.max.x).toBeCloseTo(size.width / 2000, 6);
      expect(bounds.max.z).toBeCloseTo(size.depth / 2000, 6);
      expect(bounds.max.y).toBeCloseTo(size.height / 1000, 6);
      const model = await loadNormalizedGlbAsset(mapping, size, asset.pivotY, asset.pivotZ, materials,
        { assetId, materialMode: 'luxury_dark' });
      for (const item of [fallback, model]) {
        const box = new THREE.Box3().setFromObject(item);
        expect(box.min.y).toBeCloseTo(0, 6);
        expect(box.min.z).toBeCloseTo(0, 6);
        expect(box.max.z).toBeCloseTo(size.depth / 1000, 6);
        expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 6);
      }
      expect(model.userData.glbMaterialMode).toBe('preserve');
      expect(model.userData.glbSlotAssignedMeshCount).toBe(0);
      expect(surface(model, 'Cashmere').material.roughness).toBeCloseTo(0.63);
      expect(surface(model, 'Champagne').material).toMatchObject({ roughness: 0.28, metalness: 0.78 });
      const window = surface(model, 'SmokeGlass');
      expect(window.material).toMatchObject({ transparent: true, depthWrite: false });
      expect(window.castShadow).toBe(false);
      expect(window.geometry.attributes.normal.getZ(0)).toBe(1);
      if (assetId === 'wardrobe_l_corner') {
        const mirrored = await loadNormalizedGlbAsset(mapping, size, asset.pivotY, asset.pivotZ,
          materials, { assetId, itemParams: { wingSide: 'left' } });
        expect(new THREE.Box3().setFromObject(window).max.x).toBeLessThan(0);
        expect(new THREE.Box3().setFromObject(surface(mirrored, 'SmokeGlass')).min.x).toBeGreaterThan(0);
      }
    } finally {
      fallback.traverse((child) => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
      materials.dispose();
    }
  });

  it.each(DEMO_FLOOR_PLANS)('keeps authored dimensions and one shared set of finishes in $meta.id', async (plan) => {
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(compiled, materials, {
      glbOverrides: Object.fromEntries(ids.map(id => [id, GLB_ASSET_OVERRIDES[id]])),
    });
    try {
      await built.glbReadyPromise;
      const finishes = new Set<THREE.Material>();
      for (const { spec, size, asset } of compiled.resolvedItems.filter(item => ids.includes(item.asset.id))) {
        const holder = built.itemGroups.get(spec.id)!.group;
        expect(holder.userData.glbSwapped).toBe(true);
        const local = holder.children[0].clone();
        const box = new THREE.Box3().setFromObject(local);
        expect(box.min.y).toBeCloseTo(0, 6);
        expect(box.min.z).toBeCloseTo(0, 6);
        expect(box.max.x).toBeCloseTo(size.width / 2000, 6);
        expect(box.max.y).toBeCloseTo(size.height / 1000, 6);
        expect(box.max.z).toBeCloseTo(size.depth / 1000, 6);
        expect(asset.pivotZ).toBe('back');
        local.traverse(child => { if (child instanceof THREE.Mesh) finishes.add(child.material); });
      }
      expect(finishes.size).toBe(6);
      expect(new Set([...finishes].map(material => material.name))).toEqual(new Set([
        'Cashmere', 'Champagne', 'SmokedOak', 'ShadowBronze', 'SmokeGlass', 'ShelfLight',
      ]));
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
