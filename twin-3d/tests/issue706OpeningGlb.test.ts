import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  clearOpeningGlbCacheForTests,
  flushPendingOpeningGlbMounts,
  OPENING_GLB_URLS,
  setOpeningGlbRawLoader,
} from '../src/core/openingGlbAssembler';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { buildArchitecture } from '../src/core/wallBuilder';
import { getZonePreset } from '../src/presets';

function makeBoxMesh(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  mat: THREE.Material,
  name: string,
  vertexColorRgb?: [number, number, number]
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  const posCount = geo.getAttribute('position').count;
  const uv = geo.getAttribute('uv');
  if (uv) geo.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(uv.array as ArrayLike<number>), 2));
  if (vertexColorRgb) {
    const colors = new Float32Array(posCount * 3);
    for (let i = 0; i < posCount; i++) {
      colors[i * 3] = vertexColorRgb[0];
      colors[i * 3 + 1] = vertexColorRgb[1];
      colors[i * 3 + 2] = vertexColorRgb[2];
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

/** Synthesize minimal GLB prototypes mirroring the exact node/material/bounds anatomy of /models/blender-pack/*.glb. */
function buildMockOpeningGlb(url: string): THREE.Group {
  const root = new THREE.Group();
  if (url === OPENING_GLB_URLS.entry_door) {
    const entryMetal = new THREE.MeshStandardMaterial({ name: 'Entry_Metal', color: 0xffffff, metalness: 0.85, roughness: 0.25, vertexColors: true });
    const entryArmor = new THREE.MeshStandardMaterial({ name: 'Entry_Armor', color: 0xffffff, metalness: 0.2, roughness: 0.55, vertexColors: true });
    const entryEmissive = new THREE.MeshStandardMaterial({ name: 'Entry_Emissive', color: 0xb8d8ff, emissive: 0x7dd3fc, emissiveIntensity: 1.4 });

    // Outer jamb frame (left, right, top, threshold sill) -> static
    root.add(makeBoxMesh(0.028, 2.2, 0.12, -0.486, 1.1, 0, entryMetal, 'jamb_l', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(0.028, 2.2, 0.12, 0.486, 1.1, 0, entryMetal, 'jamb_r', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(1.0, 0.03, 0.12, 0, 2.185, 0, entryMetal, 'jamb_top', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(1.0, 0.01, 0.12, 0, 0.005, 0, entryMetal, 'sill', [0.06, 0.07, 0.09]));

    // Moving leaf armor slab + smart lock body + champagne-gold inlays + glowing bell ring (native front +Z)
    root.add(makeBoxMesh(0.944, 2.158, 0.065, 0, 1.091, 0, entryArmor, 'armor_leaf', [0.07, 0.08, 0.11]));
    root.add(makeBoxMesh(0.075, 0.42, 0.02, 0.30, 1.16, 0.0425, entryArmor, 'lock_body', [0.01, 0.01, 0.02]));
    root.add(makeBoxMesh(0.008, 1.88, 0.003, 0.40, 1.1, 0.034, entryMetal, 'inlay_r', [0.79, 0.55, 0.26]));
    root.add(makeBoxMesh(0.008, 1.88, 0.003, -0.40, 1.1, 0.034, entryMetal, 'inlay_l', [0.79, 0.55, 0.26]));
    root.add(makeBoxMesh(0.03, 0.03, 0.002, 0.30, 1.01, 0.0535, entryEmissive, 'bell_ring'));
    return root;
  }

  if (url === OPENING_GLB_URLS.interior_door) {
    const doorMetal = new THREE.MeshStandardMaterial({ name: 'Door_Metal', color: 0xffffff, metalness: 0.78, roughness: 0.32, vertexColors: true });
    const doorWood = new THREE.MeshStandardMaterial({ name: 'Door_Wood', color: 0xffffff, metalness: 0.02, roughness: 0.52, vertexColors: true });

    // Static outer flush metal frame
    root.add(makeBoxMesh(0.022, 2.35, 0.08, -0.439, 1.175, 0, doorMetal, 'frame_l', [0.03, 0.04, 0.05]));
    root.add(makeBoxMesh(0.022, 2.35, 0.08, 0.439, 1.175, 0, doorMetal, 'frame_r', [0.03, 0.04, 0.05]));
    root.add(makeBoxMesh(0.90, 0.022, 0.08, 0, 2.339, 0, doorMetal, 'frame_top', [0.03, 0.04, 0.05]));

    // Moving wood leaf + front lever handle (+Z)
    root.add(makeBoxMesh(0.854, 2.321, 0.045, 0, 1.1665, 0, doorWood, 'wood_leaf', [1, 1, 1]));
    root.add(makeBoxMesh(0.13, 0.016, 0.012, 0.28, 1.02, 0.032, doorMetal, 'lever_handle', [0.01, 0.01, 0.02]));
    return root;
  }

  if (url === OPENING_GLB_URLS.sliding_door) {
    const windowFrame = new THREE.MeshStandardMaterial({ name: 'Window_Frame', color: 0xffffff, metalness: 0.7, roughness: 0.35, vertexColors: true });
    const windowGlass = new THREE.MeshPhysicalMaterial({
      name: 'Window_Glass', color: 0xdff2f8, roughness: 0.02, metalness: 0,
      transmission: 1, ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.025,
    });

    const frameGeo = new THREE.BoxGeometry(2.8, 2.4, 0.14);
    frameGeo.translate(0, 1.2, 0);
    const fCount = frameGeo.getAttribute('position').count;
    const fColors = new Float32Array(fCount * 3);
    for (let i = 0; i < fCount; i++) {
      // Multi-color frame: dark gunmetal outer + silver track vertices
      const isSilver = i % 3 === 0;
      fColors[i * 3] = isSilver ? 0.65 : 0.03;
      fColors[i * 3 + 1] = isSilver ? 0.70 : 0.04;
      fColors[i * 3 + 2] = isSilver ? 0.76 : 0.06;
    }
    frameGeo.setAttribute('color', new THREE.Float32BufferAttribute(fColors, 3));
    const fUv = frameGeo.getAttribute('uv');
    if (fUv) frameGeo.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(fUv.array as ArrayLike<number>), 2));
    const frameMesh = new THREE.Mesh(frameGeo, windowFrame);
    frameMesh.name = 'top_rail';
    root.add(frameMesh);
    root.add(makeBoxMesh(2.6, 2.25, 0.008, 0, 1.19, 0.045, windowGlass, 'pane'));
    return root;
  }

  throw new Error(`Unexpected opening GLB url: ${url}`);
}

function buildTestPlan(): FloorPlanSpec {
  return {
    meta: { id: 'issue_706_opening_glb_test', name: 'Issue 706 Opening GLB Test', unit: 'mm' },
    walls: [
      { id: 'W_EXT', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 200 },
      { id: 'W_INT_A', start: [0, 3000], end: [6000, 3000], type: 'interior', thickness: 120 },
      { id: 'W_BAL', start: [0, 6000], end: [8000, 6000], type: 'interior', thickness: 200 },
    ],
    openings: [
      { id: 'OP_ENTRY', wallId: 'W_EXT', type: 'entry_door', offsetAlongWall: 1800, width: 1000, hingeAt: 'end', swingSide: 'right', openAngleDeg: 0 },
      { id: 'OP_INT_1', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 1400, width: 900, hingeAt: 'start', swingSide: 'right', openAngleDeg: 0 },
      { id: 'OP_INT_2', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 4200, width: 800, hingeAt: 'end', swingSide: 'left', openAngleDeg: 0 },
      { id: 'OP_SLIDE_1', wallId: 'W_BAL', type: 'sliding_door', offsetAlongWall: 3600, width: 5600 },
    ],
    rooms: [],
    items: [],
  };
}

describe('Issue #706: real-project architectural doors & panoramic sliding window GLB mounting', () => {
  afterEach(() => {
    setOpeningGlbRawLoader(null);
    clearOpeningGlbCacheForTests();
  });

  it('caches each of the 3 /models/blender-pack GLBs once, splits jamb vs moving leaf, preserves smart lock & pivot, and strips glass transmission', async () => {
    const loadCounts = new Map<string, number>();
    setOpeningGlbRawLoader(async (url) => {
      loadCounts.set(url, (loadCounts.get(url) ?? 0) + 1);
      return buildMockOpeningGlb(url);
    });

    const compiled = compileFloorPlan(buildTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
      await flushPendingOpeningGlbMounts();
      arch.group.updateMatrixWorld(true);

      // 1. Prototype cache: each of the 3 URLs loaded AT MOST ONCE even with 2 interior doors
      expect(loadCounts.get(OPENING_GLB_URLS.entry_door)).toBe(1);
      expect(loadCounts.get(OPENING_GLB_URLS.interior_door)).toBe(1);
      expect(loadCounts.get(OPENING_GLB_URLS.sliding_door)).toBe(1);
      expect(loadCounts.size).toBe(3);

      // 2. Entry door: static frame outside pivot, armored leaf + double-sided lock inside pivot, smart_lock_body preserved
      const entryFixture = arch.group.getObjectByName('opening_OP_ENTRY') as THREE.Group;
      const entryAssembly = entryFixture.getObjectByName('entry_door_smart_lock_assembly') as THREE.Group;
      const entryPivot = entryFixture.getObjectByName('opening_pivot_OP_ENTRY') as THREE.Group;
      const smartLockBody = entryPivot.getObjectByName('smart_lock_body') as THREE.Group;

      expect(entryFixture.userData.openingGlbMounted).toBe(true);
      expect(entryAssembly).toBeDefined();
      expect(entryPivot.userData.openingPivot).toBe(true);
      expect(entryPivot.userData.deviceKind).toBe('lock');
      expect(entryPivot.userData.entityId).toBe('lock_OP_ENTRY');
      expect(smartLockBody).toBeDefined();
      expect(smartLockBody.userData.smartLockNode).toBe(true);
      expect(smartLockBody.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);
      expect(entryAssembly.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);

      const entryFrame = entryFixture.getObjectByName('glb_entry_door_frame_OP_ENTRY') as THREE.Group;
      const entryLeaf = entryPivot.getObjectByName('glb_entry_door_leaf_OP_ENTRY') as THREE.Group;
      expect(entryFrame).toBeDefined();
      expect(entryLeaf).toBeDefined();

      // Verify swinging pivot moves ONLY leaf and NEVER moves static outer frame
      const frameBoxClosed = new THREE.Box3().setFromObject(entryFrame);
      const leafBoxClosed = new THREE.Box3().setFromObject(entryLeaf);
      entryPivot.rotation.y = entryPivot.userData.openRad as number;
      arch.group.updateMatrixWorld(true);
      const frameBoxOpen = new THREE.Box3().setFromObject(entryFrame);
      const leafBoxOpen = new THREE.Box3().setFromObject(entryLeaf);
      expect(frameBoxOpen.min.distanceTo(frameBoxClosed.min)).toBeLessThan(1e-5);
      expect(frameBoxOpen.max.distanceTo(frameBoxClosed.max)).toBeLessThan(1e-5);
      expect(leafBoxOpen.max.distanceTo(leafBoxClosed.max)).toBeGreaterThan(0.25);

      // Verify smart lock bell ring was mirrored onto BOTH +Z and -Z faces of the leaf
      let emissiveMesh: THREE.Mesh | null = null;
      entryLeaf.traverse((o) => {
        if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'Entry_Emissive') emissiveMesh = o;
      });
      expect(emissiveMesh).not.toBeNull();
      const emPos = emissiveMesh!.geometry.getAttribute('position');
      let hasPosZ = false, hasNegZ = false;
      for (let i = 0; i < emPos.count; i++) {
        if (emPos.getZ(i) > 0.04) hasPosZ = true;
        if (emPos.getZ(i) < -0.04) hasNegZ = true;
      }
      expect(hasPosZ && hasNegZ).toBe(true);

      // 3. Interior doors: share exact same cached geometry & material, preserve contact pivot & double-sided lever
      const int1Fixture = arch.group.getObjectByName('opening_OP_INT_1') as THREE.Group;
      const int2Fixture = arch.group.getObjectByName('opening_OP_INT_2') as THREE.Group;
      const int1Leaf = int1Fixture.getObjectByName('glb_interior_door_leaf_OP_INT_1') as THREE.Group;
      const int2Leaf = int2Fixture.getObjectByName('glb_interior_door_leaf_OP_INT_2') as THREE.Group;
      expect(int1Fixture.userData.openingGlbMounted).toBe(true);
      expect(int2Fixture.userData.openingGlbMounted).toBe(true);
      expect(int1Fixture.getObjectByName('smart_lock_body')).toBeUndefined();

      const int1Meshes: THREE.Mesh[] = [];
      const int2Meshes: THREE.Mesh[] = [];
      int1Leaf.traverse((o) => { if (o instanceof THREE.Mesh) int1Meshes.push(o); });
      int2Leaf.traverse((o) => { if (o instanceof THREE.Mesh) int2Meshes.push(o); });
      expect(int1Meshes.length).toBe(2);
      expect(int1Meshes[0].geometry).toBe(int2Meshes[0].geometry);
      expect(int1Meshes[0].material).toBe(int2Meshes[0].material);
      for (const m of int1Meshes) {
        expect(m.castShadow).toBe(false);
        expect(m.userData.deviceKind).toBe('contact');
        expect(m.userData.entityId).toBe('contact_OP_INT_1');
      }

      // 4. Sliding door (5.6m panoramic balcony opening): exact scale, transmission stripped (#689), zero castShadow
      const slideFixture = arch.group.getObjectByName('opening_OP_SLIDE_1') as THREE.Group;
      const slideGlb = slideFixture.getObjectByName('glb_sliding_window_OP_SLIDE_1') as THREE.Group;
      expect(slideFixture.userData.openingGlbMounted).toBe(true);
      expect(slideGlb).toBeDefined();

      const slideBox = new THREE.Box3().setFromObject(slideGlb);
      const slideSize = slideBox.getSize(new THREE.Vector3());
      expect(slideSize.x).toBeCloseTo(5.6, 2);
      expect(slideSize.y).toBeGreaterThan(2.0);
      expect(slideSize.z).toBeLessThanOrEqual(0.145);

      let glassMesh: THREE.Mesh | null = null;
      let frameMesh: THREE.Mesh | null = null;
      slideGlb.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          expect(o.castShadow).toBe(false);
          if ((o.material as THREE.Material).name === 'Window_Glass') glassMesh = o;
          if ((o.material as THREE.Material).name === 'Window_Frame') frameMesh = o;
        }
      });
      expect(glassMesh).not.toBeNull();
      expect(frameMesh).not.toBeNull();
      // Multi-color Window_Frame preserves COLOR_0 & uv1 and opts out of settledBatch vertex-color stripping
      expect(frameMesh!.geometry.getAttribute('color')).toBeDefined();
      expect(frameMesh!.geometry.getAttribute('uv1')).toBeDefined();
      expect((frameMesh!.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
      expect((frameMesh!.material as THREE.MeshStandardMaterial).emissive.getHex()).toBe(0x000000);
      expect(frameMesh!.userData.keepUnmerged).toBe(true);

      const glassMat = glassMesh!.material as THREE.MeshPhysicalMaterial;
      expect(glassMat.transmission).toBe(0);
      expect(glassMat.transparent).toBe(true);
      expect(glassMat.depthWrite).toBe(false);
      expect(glassMat.opacity).toBeGreaterThan(0.1);
      expect(glassMat.opacity).toBeLessThan(0.35);

      // Uniform interior door leaf folds COLOR_0 into material.color (vertexColors=false) for zero-loss batch merging
      for (const m of int1Meshes) {
        expect((m.material as THREE.MeshStandardMaterial).vertexColors).toBe(false);
        expect((m.material as THREE.MeshStandardMaterial).emissive.getHex()).toBe(0x000000);
      }
    } finally {
      materials.dispose();
    }
  });

  it('falls back cleanly to procedural doors & windows without throwing when GLB assets are unavailable', async () => {
    setOpeningGlbRawLoader(async () => {
      throw new Error('404 Offline');
    });

    const compiled = compileFloorPlan(buildTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
      await flushPendingOpeningGlbMounts();

      for (const id of ['OP_ENTRY', 'OP_INT_1', 'OP_SLIDE_1']) {
        const fixture = arch.group.getObjectByName(`opening_${id}`) as THREE.Group;
        expect(fixture.userData.openingGlbMounted).toBeUndefined();
        let visibleMeshCount = 0;
        fixture.traverse((o) => { if (o instanceof THREE.Mesh && o.visible) visibleMeshCount += 1; });
        expect(visibleMeshCount, `${id} procedural fallback remains visible`).toBeGreaterThan(0);
      }
      const lockBody = arch.group.getObjectByName('smart_lock_body');
      expect(lockBody).toBeDefined();
      expect(lockBody!.children.length).toBeGreaterThan(0);
    } finally {
      materials.dispose();
    }
  });

  it('invalidates a stale stationary_openings_batch if procedural door leaves were batched before async GLB resolution', async () => {
    let resolveEntry!: (g: THREE.Group) => void;
    setOpeningGlbRawLoader((url) => {
      if (url === OPENING_GLB_URLS.entry_door) {
        return new Promise<THREE.Group>((res) => { resolveEntry = res; });
      }
      return Promise.resolve(buildMockOpeningGlb(url));
    });

    const compiled = compileFloorPlan(buildTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      const sceneRoot = new THREE.Group();
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
      sceneRoot.add(arch.group);

      // Simulate stationary_openings_batch having already moved procedural pivot meshes onto Layer 2
      const fakeStaleBatch = new THREE.Group();
      fakeStaleBatch.name = 'stationary_openings_batch';
      sceneRoot.add(fakeStaleBatch);
      const entryPivot = arch.group.getObjectByName('opening_pivot_OP_ENTRY') as THREE.Group;
      const int1Pivot = arch.group.getObjectByName('opening_pivot_OP_INT_1') as THREE.Group;
      entryPivot.traverse((o) => { if (o instanceof THREE.Mesh) o.layers.set(2); });
      int1Pivot.traverse((o) => { if (o instanceof THREE.Mesh) o.layers.set(2); });

      resolveEntry(buildMockOpeningGlb(OPENING_GLB_URLS.entry_door));
      await flushPendingOpeningGlbMounts();

      expect(fakeStaleBatch.visible).toBe(false);
      let anyStillHiddenOnLayer2 = false;
      int1Pivot.traverse((o) => { if (o instanceof THREE.Mesh && !o.layers.isEnabled(0)) anyStillHiddenOnLayer2 = true; });
      expect(anyStillHiddenOnLayer2).toBe(false);
    } finally {
      materials.dispose();
    }
  });
});
