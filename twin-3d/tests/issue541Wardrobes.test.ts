import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const ids = ['wardrobe', 'wardrobe_l_corner'] as const;

function binary(url: string) {
  return readFileSync(path.join(REPO_PUBLIC_DIR, url.replace(/^\/+/, '')));
}

function createMockWardrobeGroup(assetId: (typeof ids)[number]): THREE.Group {
  const root = new THREE.Group();
  const atlasMat = new THREE.MeshStandardMaterial({ name: 'Atelier', roughness: 0.55, metalness: 0.08 });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    name: 'Warm_Glow',
    color: 0xffe4be,
    emissive: 0xffa84c,
    emissiveIntensity: 2.0,
    roughness: 0.3,
    metalness: 0,
  });
  const isCorner = assetId === 'wardrobe_l_corner';
  const bodyGeo = new THREE.BoxGeometry(isCorner ? 1.4 : 2.0, 2.4, isCorner ? 1.4 : 0.6);
  bodyGeo.translate(0, 1.2, 0);
  const body = new THREE.Mesh(bodyGeo, atlasMat);
  body.name = assetId;
  const glowGeo = new THREE.BoxGeometry(isCorner ? 0.346 : 0.618, 1.943, 0.025);
  // Matches Wave 1 real GLB Warm_Glow positions: wardrobe at +X (+0.654), wardrobe_l_corner at -X (-0.494)
  glowGeo.translate(isCorner ? -0.494 : 0.654, 1.382, isCorner ? -0.19 : 0.252);
  const glow = new THREE.Mesh(glowGeo, warmGlowMat);
  glow.name = 'Warm_Glow';
  root.add(body, glow);
  return root;
}

describe('#541 + #766 wardrobe finishes, footprint, positive-det L-corner mirror and Warm_Glow isolation', () => {
  beforeEach(() => {
    setGlbLoadHandlerForTest(async (url) =>
      createMockWardrobeGroup(url.includes('wardrobe_l_corner') ? 'wardrobe_l_corner' : 'wardrobe')
    );
  });
  afterEach(resetGlbAdapterForTest);

  it('ships two external Draco PBR showroom GLBs in public/models/blender-pack/ below 1.0 MiB', () => {
    let totalBytes = 0;
    for (const id of ids) {
      const mapping = GLB_ASSET_OVERRIDES[id];
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      const bytes = binary(mapping.url);
      totalBytes += bytes.length;
      const doc = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
      expect(doc.extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');
      expect((doc.images ?? []).length).toBe(3);
      expect((doc.materials ?? []).map((m: { name?: string }) => m.name)).toEqual(['Atelier', 'Warm_Glow']);
    }
    expect(totalBytes).toBeLessThan(1024 * 1024);
  });

  it.each(ids)('%s aligns the source, fallback, wall pivot at floor and mirrors wingSide=left with positive scale', async (assetId) => {
    const asset = getAssetDefinition(assetId)!;
    const mapping = GLB_ASSET_OVERRIDES[assetId];
    const materials = createWhiteModelMaterials('night');
    const size = asset.defaultSize;
    const fallback = asset.build({ size, materials, showEdges: false, params: {} });
    try {
      const model = await loadNormalizedGlbAsset(mapping, size, asset.pivotY, asset.pivotZ, materials, {
        assetId,
        materialMode: 'luxury_dark',
      });
      for (const item of [fallback, model]) {
        const box = new THREE.Box3().setFromObject(item);
        expect(box.min.y).toBeCloseTo(0, 5);
        expect(box.min.z).toBeCloseTo(0, 5);
        expect(box.max.z).toBeCloseTo(size.depth / 1000, 5);
        expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 5);
      }
      expect(model.userData.glbMaterialMode).toBe('preserve');
      expect(model.userData.glbSlotAssignedMeshCount).toBe(0);

      const glowMesh = model.getObjectByName('Warm_Glow') as THREE.Mesh;
      expect(glowMesh).toBeInstanceOf(THREE.Mesh);
      expect(glowMesh.castShadow).toBe(false);
      expect(glowMesh.userData.keepUnmerged).toBe(true);
      expect((glowMesh.material as THREE.MeshStandardMaterial).userData.isWarmGlowDiffuser).toBe(true);

      if (assetId === 'wardrobe_l_corner') {
        const mirrored = await loadNormalizedGlbAsset(mapping, size, asset.pivotY, asset.pivotZ, materials, {
          assetId,
          itemParams: { wingSide: 'left' },
        });
        // Positive-determinant mirror keeps all world scales > 0 while flipping Warm_Glow from -X to +X
        mirrored.traverse((obj) => {
          expect(obj.scale.x).toBeGreaterThan(0);
        });
        expect(new THREE.Box3().setFromObject(glowMesh).max.x).toBeLessThan(0);
        const mirroredGlow = mirrored.getObjectByName('Warm_Glow') as THREE.Mesh;
        expect(new THREE.Box3().setFromObject(mirroredGlow).min.x).toBeGreaterThan(0);
      }
    } finally {
      fallback.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
      materials.dispose();
    }
  });

  it.each(DEMO_FLOOR_PLANS)('keeps authored dimensions, shared Atelier cache and per-instance Warm_Glow in $meta.id', async (plan) => {
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(compiled, materials, {
      glbOverrides: Object.fromEntries(ids.map((id) => [id, GLB_ASSET_OVERRIDES[id]])),
    });
    try {
      await built.glbReadyPromise;
      const bodyMatsByAsset = new Map<string, Set<THREE.Material>>();
      const glowMats: THREE.Material[] = [];
      const matchingItems = compiled.resolvedItems.filter((item) =>
        (ids as readonly string[]).includes(item.asset.id)
      );
      for (const { spec, size, asset } of matchingItems) {
        const holder = built.itemGroups.get(spec.id)!.group;
        expect(holder.userData.glbSwapped).toBe(true);
        const local = holder.children[0].clone();
        const box = new THREE.Box3().setFromObject(local);
        expect(box.min.y).toBeCloseTo(0, 5);
        expect(box.min.z).toBeCloseTo(0, 5);
        expect(box.max.x).toBeCloseTo(size.width / 2000, 5);
        expect(box.max.y).toBeCloseTo(size.height / 1000, 5);
        expect(box.max.z).toBeCloseTo(size.depth / 1000, 5);
        expect(asset.pivotZ).toBe('back');
        holder.traverse((child) => {
          if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) return;
          if (child.material.userData?.isWarmGlowDiffuser) {
            glowMats.push(child.material);
          } else {
            const set = bodyMatsByAsset.get(asset.id) ?? new Set<THREE.Material>();
            set.add(child.material);
            bodyMatsByAsset.set(asset.id, set);
          }
        });
      }
      // Every wardrobe asset shares 1 cached Atelier body material, while Warm_Glow is cloned per instance
      for (const mats of bodyMatsByAsset.values()) expect(mats.size).toBe(1);
      expect(glowMats).toHaveLength(matchingItems.length);
      expect(new Set(glowMats).size).toBe(matchingItems.length);
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
