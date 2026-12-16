import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  clearOpeningGlbCacheForTests,
  flushPendingOpeningGlbMounts,
  OPENING_GLB_URLS,
  setOpeningGlbRawLoader,
} from '../src/core/openingGlbAssembler';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { buildArchitecture } from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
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

/** Synthesize minimal GLB prototypes mirroring the exact node/material/bounds/Z-depth anatomy of /models/blender-pack/*.glb. */
function buildMockOpeningGlb(url: string, opts?: { withAoMap?: boolean }): THREE.Group {
  const root = new THREE.Group();
  const fakeAoTex = opts?.withAoMap ? new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) : null;

  if (url === OPENING_GLB_URLS.entry_door) {
    const entryMetal = new THREE.MeshStandardMaterial({ name: 'Entry_Metal', color: 0xffffff, metalness: 0.85, roughness: 0.25, vertexColors: true, aoMap: fakeAoTex });
    const entryArmor = new THREE.MeshStandardMaterial({ name: 'Entry_Armor', color: 0xffffff, metalness: 0.2, roughness: 0.55, vertexColors: true, aoMap: fakeAoTex });
    const entryEmissive = new THREE.MeshStandardMaterial({ name: 'Entry_Emissive', color: 0xb8d8ff, emissive: 0x7dd3fc, emissiveIntensity: 1.4 });

    // Static outer jamb & threshold sill
    root.add(makeBoxMesh(0.028, 2.2, 0.12, -0.486, 1.1, 0, entryMetal, 'jamb_l', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(0.028, 2.2, 0.12, 0.486, 1.1, 0, entryMetal, 'jamb_r', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(1.0, 0.03, 0.12, 0, 2.185, 0, entryMetal, 'jamb_top', [0.02, 0.03, 0.04]));
    root.add(makeBoxMesh(1.0, 0.01, 0.12, 0, 0.005, 0, entryMetal, 'sill', [0.06, 0.07, 0.09]));

    // Double-sided armored slab (Z in [-0.0325, +0.0325]) + protruding lock body (Z in [0.0325, 0.0525]) + inlays + bell ring
    root.add(makeBoxMesh(0.944, 2.158, 0.065, 0, 1.091, 0, entryArmor, 'armor_leaf', [0.07, 0.08, 0.11]));
    root.add(makeBoxMesh(0.075, 0.42, 0.02, 0.30, 1.16, 0.0425, entryArmor, 'lock_body', [0.01, 0.01, 0.02]));
    root.add(makeBoxMesh(0.008, 1.88, 0.003, 0.40, 1.1, 0.034, entryMetal, 'inlay_r', [0.79, 0.55, 0.26]));
    root.add(makeBoxMesh(0.008, 1.88, 0.003, -0.40, 1.1, 0.034, entryMetal, 'inlay_l', [0.79, 0.55, 0.26]));
    root.add(makeBoxMesh(0.03, 0.03, 0.002, 0.30, 1.01, 0.0535, entryEmissive, 'bell_ring'));
    return root;
  }

  if (url === OPENING_GLB_URLS.interior_door) {
    const fakeMrTex = new THREE.DataTexture(new Uint8Array([0, 128, 200, 255]), 1, 1);
    const doorMetal = new THREE.MeshStandardMaterial({ name: 'Door_Metal', color: 0xffffff, metalness: 0.78, roughness: 0.32, roughnessMap: fakeMrTex, vertexColors: true, aoMap: fakeAoTex });
    const doorWood = new THREE.MeshStandardMaterial({ name: 'Door_Wood', color: 0xffffff, metalness: 0.02, roughness: 0.52, roughnessMap: fakeMrTex, vertexColors: true, aoMap: fakeAoTex });

    // Static outer flush metal frame
    root.add(makeBoxMesh(0.022, 2.35, 0.08, -0.439, 1.175, 0, doorMetal, 'frame_l', [0.03, 0.04, 0.05]));
    root.add(makeBoxMesh(0.022, 2.35, 0.08, 0.439, 1.175, 0, doorMetal, 'frame_r', [0.03, 0.04, 0.05]));
    root.add(makeBoxMesh(0.90, 0.022, 0.08, 0, 2.339, 0, doorMetal, 'frame_top', [0.03, 0.04, 0.05]));

    // Double-sided wood leaf (Z in [-0.0225, +0.0225]) + protruding lever handle (Z in [0.023, 0.038])
    root.add(makeBoxMesh(0.854, 2.321, 0.045, 0, 1.1665, 0, doorWood, 'wood_leaf', [1, 1, 1]));
    root.add(makeBoxMesh(0.13, 0.016, 0.015, 0.28, 1.02, 0.0305, doorMetal, 'lever_handle', [0.01, 0.01, 0.02]));
    return root;
  }

  if (url === OPENING_GLB_URLS.sliding_door) {
    const windowFrame = new THREE.MeshStandardMaterial({ name: 'Window_Frame', color: 0xffffff, metalness: 0.7, roughness: 0.35, vertexColors: true, aoMap: fakeAoTex });
    const windowGlass = new THREE.MeshPhysicalMaterial({
      name: 'Window_Glass', color: 0xdff2f8, roughness: 0.02, metalness: 0,
      transmission: 1, ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.025,
    });

    const frameGeo = new THREE.BoxGeometry(2.8, 2.4, 0.14);
    frameGeo.translate(0, 1.2, 0);
    const fCount = frameGeo.getAttribute('position').count;
    const fColors = new Float32Array(fCount * 3);
    for (let i = 0; i < fCount; i++) {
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
      { id: 'W_INT_A', start: [0, 3000], end: [8000, 3000], type: 'interior', thickness: 120 },
      { id: 'W_BAL', start: [0, 6000], end: [8000, 6000], type: 'interior', thickness: 200 },
    ],
    openings: [
      { id: 'OP_ENTRY', wallId: 'W_EXT', type: 'entry_door', offsetAlongWall: 1800, width: 1000, hingeAt: 'end', swingSide: 'right', openAngleDeg: 0 },
      { id: 'OP_INT_SR', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 1200, width: 900, hingeAt: 'start', swingSide: 'right', openAngleDeg: 0 },
      { id: 'OP_INT_SL', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 3000, width: 850, hingeAt: 'start', swingSide: 'left', openAngleDeg: 0 },
      { id: 'OP_INT_ER', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 4800, width: 850, hingeAt: 'end', swingSide: 'right', openAngleDeg: 0 },
      { id: 'OP_INT_EL', wallId: 'W_INT_A', type: 'interior_door', offsetAlongWall: 6600, width: 800, hingeAt: 'end', swingSide: 'left', openAngleDeg: 0 },
      { id: 'OP_SLIDE_1', wallId: 'W_BAL', type: 'sliding_door', offsetAlongWall: 3600, width: 5600 },
    ],
    rooms: [],
    items: [],
  };
}

function countLayer0VisibleMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible || !o.layers.isEnabled(0)) return;
    for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
    count += 1;
  });
  return count;
}

function countFlippedNormalTriangles(obj: THREE.Object3D): { total: number; flipped: number } {
  let total = 0;
  let flipped = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), faceN = new THREE.Vector3();
  const na = new THREE.Vector3(), nb = new THREE.Vector3(), nc = new THREE.Vector3(), avgN = new THREE.Vector3();
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const pos = o.geometry.getAttribute('position');
    const norm = o.geometry.getAttribute('normal');
    if (!pos || !norm) return;
    const idx = o.geometry.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      faceN.crossVectors(ab, ac);
      if (faceN.lengthSq() < 1e-12) continue;
      na.fromBufferAttribute(norm, i0);
      nb.fromBufferAttribute(norm, i1);
      nc.fromBufferAttribute(norm, i2);
      avgN.addVectors(na, nb).add(nc);
      if (avgN.lengthSq() < 1e-12) continue;
      total += 1;
      if (faceN.dot(avgN) < 0) flipped += 1;
    }
  });
  return { total, flipped };
}

describe('Issue #706: real-project architectural doors & panoramic sliding window GLB mounting', () => {
  afterEach(() => {
    setOpeningGlbRawLoader(null);
    clearOpeningGlbCacheForTests();
  });

  it('caches each of the 3 /models/blender-pack GLBs once, splits jamb vs moving leaf, preserves smart lock & pivot, avoids coplanar slab mirroring, and strips glass transmission + interior aoMap', async () => {
    const loadCounts = new Map<string, number>();
    const rawDisposes: Array<ReturnType<typeof vi.spyOn>> = [];
    setOpeningGlbRawLoader(async (url) => {
      loadCounts.set(url, (loadCounts.get(url) ?? 0) + 1);
      const raw = buildMockOpeningGlb(url, { withAoMap: true });
      raw.traverse((o) => {
        if (o instanceof THREE.Mesh) rawDisposes.push(vi.spyOn(o.geometry, 'dispose'));
      });
      return raw;
    });

    const compiled = compileFloorPlan(buildTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
      await flushPendingOpeningGlbMounts();
      arch.group.updateMatrixWorld(true);

      // 1. Prototype cache: each of the 3 URLs loaded AT MOST ONCE + rawRoot temp geometries disposed (🟡-2)
      expect(loadCounts.get(OPENING_GLB_URLS.entry_door)).toBe(1);
      expect(loadCounts.get(OPENING_GLB_URLS.interior_door)).toBe(1);
      expect(loadCounts.get(OPENING_GLB_URLS.sliding_door)).toBe(1);
      expect(loadCounts.size).toBe(3);
      expect(rawDisposes.length).toBeGreaterThan(0);
      for (const spy of rawDisposes) expect(spy).toHaveBeenCalledTimes(1);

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
      expect(entryFrame.userData.isGlbAsset).toBe(true);
      expect(entryLeaf.userData.isGlbAsset).toBe(true);
      expect(entryLeaf.matrixWorld.determinant()).toBeGreaterThan(0);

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

      // 🔴-2 Verify Entry_Armor main slab (Z=-0.0325) has ZERO coplanar duplicate triangles, while lock body IS mirrored to -Z
      const armorMeshes: THREE.Mesh[] = [];
      let emissiveMesh: THREE.Mesh | null = null;
      entryLeaf.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const name = (o.material as THREE.Material).name;
        if (name === 'Entry_Armor') armorMeshes.push(o);
        if (name === 'Entry_Emissive') emissiveMesh = o;
      });
      expect(armorMeshes.length).toBe(2);
      // Main slab BoxGeometry has 12 tris (36 verts); 0 triangles mirrored onto existing back face.
      expect(armorMeshes[0].geometry.getAttribute('position').count).toBe(36);
      // Protruding smart lock housing mirrors its protruding front & 4 side faces (10 tris mirrored -> 22 tris = 66 verts, omitting coplanar back cap!).
      const lockPos = armorMeshes[1].geometry.getAttribute('position');
      expect(lockPos.count).toBe(66);
      let lockHasNegZ = false;
      for (let i = 0; i < lockPos.count; i++) if (lockPos.getZ(i) < -0.04) lockHasNegZ = true;
      expect(lockHasNegZ).toBe(true);
      expect(emissiveMesh).not.toBeNull();
      const emPos = emissiveMesh!.geometry.getAttribute('position');
      let hasPosZ = false, hasNegZ = false;
      for (let i = 0; i < emPos.count; i++) {
        if (emPos.getZ(i) > 0.04) hasPosZ = true;
        if (emPos.getZ(i) < -0.04) hasNegZ = true;
      }
      expect(hasPosZ && hasNegZ).toBe(true);

      // 3. All 4 (hingeAt × swingSide) interior doors: positive det, zero coplanar Door_Wood mirror, aoMap stripped on static frame & leaf (🟡-1)
      for (const id of ['OP_INT_SR', 'OP_INT_SL', 'OP_INT_ER', 'OP_INT_EL']) {
        const fix = arch.group.getObjectByName(`opening_${id}`) as THREE.Group;
        const leaf = fix.getObjectByName(`glb_interior_door_leaf_${id}`) as THREE.Group;
        const frame = fix.getObjectByName(`glb_interior_door_frame_${id}`) as THREE.Group;
        expect(leaf.matrixWorld.determinant(), `${id} positive det`).toBeGreaterThan(0);
        expect(leaf.userData.isGlbAsset).toBe(true);
        expect(frame.userData.isGlbAsset).toBe(true);

        frame.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            expect((o.material as THREE.MeshStandardMaterial).aoMap, `${id} static frame aoMap cleared`).toBeNull();
          }
        });
        leaf.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const std = o.material as THREE.MeshStandardMaterial;
          expect(std.aoMap, `${id} leaf aoMap cleared`).toBeNull();
          expect(std.vertexColors).toBe(false);
          expect(o.castShadow).toBe(false);
          if (std.name === 'Door_Wood') {
            // 🔴-2 Wood slab BoxGeometry has 12 tris (36 verts); 0 triangles mirrored onto existing back face!
            expect(o.geometry.getAttribute('position').count).toBe(36);
          }
          if (std.name === 'Door_Metal') {
            // Lever handle IS mirrored to both +Z and -Z (24 tris = 72 verts)
            expect(o.geometry.getAttribute('position').count).toBe(72);
          }
        });
      }

      // 4. Sliding door (5.6m panoramic balcony opening): exact scale, transmission stripped (#689), COLOR_0 + uv1 kept
      const slideFixture = arch.group.getObjectByName('opening_OP_SLIDE_1') as THREE.Group;
      const slideGlb = slideFixture.getObjectByName('glb_sliding_window_OP_SLIDE_1') as THREE.Group;
      expect(slideGlb.userData.isGlbAsset).toBe(true);
      const slideSize = new THREE.Box3().setFromObject(slideGlb).getSize(new THREE.Vector3());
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
      expect(frameMesh!.geometry.getAttribute('color')).toBeDefined();
      expect(frameMesh!.geometry.getAttribute('uv1')).toBeDefined();
      expect((frameMesh!.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
      expect(frameMesh!.userData.keepUnmerged).toBe(true);

      const glassMat = glassMesh!.material as THREE.MeshPhysicalMaterial;
      expect(glassMat.transmission).toBe(0);
      expect(glassMat.transparent).toBe(true);
      expect(glassMat.depthWrite).toBe(false);
    } finally {
      materials.dispose();
    }
  });

  it('keeps 0 flipped normals in stationary_openings_batch across all 4 (hingeAt, swingSide) doors and preserves swing direction (🔴-1)', async () => {
    setOpeningGlbRawLoader(async (url) => buildMockOpeningGlb(url));
    const compiled = compileFloorPlan(buildTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {}, skipCutGroup: true });
      await flushPendingOpeningGlbMounts();
      built.setSettledBatchEnabled?.(true);

      const stationaryBatch = built.root.getObjectByName('stationary_openings_batch');
      expect(stationaryBatch).toBeDefined();
      const { total, flipped } = countFlippedNormalTriangles(stationaryBatch!);
      expect(total).toBeGreaterThan(0);
      expect(flipped, 'stationary_openings_batch must have 0 inverted triangles').toBe(0);

      // Verify all 4 interior doors swing strictly toward their declared swingSign
      built.setSettledBatchEnabled?.(false);
      for (const [id, swingSign] of [
        ['OP_INT_SR', 1],
        ['OP_INT_SL', -1],
        ['OP_INT_ER', 1],
        ['OP_INT_EL', -1],
      ] as const) {
        const pivot = built.architecture.group.getObjectByName(`opening_pivot_${id}`) as THREE.Group;
        const leaf = pivot.getObjectByName(`glb_interior_door_leaf_${id}`) as THREE.Group;
        pivot.rotation.y = 0;
        built.root.updateMatrixWorld(true);
        const closedCenterZ = new THREE.Box3().setFromObject(leaf).getCenter(new THREE.Vector3()).z;
        pivot.rotation.y = pivot.userData.openRad as number;
        built.root.updateMatrixWorld(true);
        const openCenterZ = new THREE.Box3().setFromObject(leaf).getCenter(new THREE.Vector3()).z;
        expect((openCenterZ - closedCenterZ) * swingSign, `${id} swings toward swingSign=${swingSign}`).toBeGreaterThan(0.25);
      }
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('protects shared prototype geometries from disposeObjectGeometries, disposes replaced fallbacks, and skips detached/unmounted trees (🔴-3)', async () => {
    let resolveDelayed!: (g: THREE.Group) => void;
    let delayFirst = false;
    setOpeningGlbRawLoader((url) => {
      if (delayFirst && url === OPENING_GLB_URLS.entry_door) {
        return new Promise<THREE.Group>((res) => { resolveDelayed = res; });
      }
      return Promise.resolve(buildMockOpeningGlb(url));
    });

    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');

    try {
      // 1. Track procedural fallback geometries before async swap
      const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {}, skipCutGroup: true });
      const fallbackDisposeSpies: Array<ReturnType<typeof vi.spyOn>> = [];
      for (const id of ['D_ENTRY', 'D_BED2', 'D_MASTER']) {
        const fix = built.architecture.group.getObjectByName(`opening_${id}`) as THREE.Group;
        fix.traverse((o) => {
          if (o instanceof THREE.Mesh) fallbackDisposeSpies.push(vi.spyOn(o.geometry, 'dispose'));
        });
      }

      await flushPendingOpeningGlbMounts();
      expect(fallbackDisposeSpies.length).toBeGreaterThan(0);
      for (const spy of fallbackDisposeSpies) {
        expect(spy, 'replaced procedural fallback geometry must be disposed').toHaveBeenCalledTimes(1);
      }

      // 2. Spy on all mounted shared prototype BufferGeometries, then simulate plan switch unmount (disposeDynamicMaterials + disposeObjectGeometries)
      const sharedProtoSpies: Array<ReturnType<typeof vi.spyOn>> = [];
      const seenGeos = new Set<THREE.BufferGeometry>();
      built.architecture.group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData.isGlbAsset === true && !seenGeos.has(o.geometry)) {
          seenGeos.add(o.geometry);
          sharedProtoSpies.push(vi.spyOn(o.geometry, 'dispose'));
        }
      });
      expect(sharedProtoSpies.length).toBeGreaterThan(0);

      built.disposeDynamicMaterials();
      disposeObjectGeometries(built.root);
      for (const spy of sharedProtoSpies) {
        expect(spy, 'shared cached prototype geometry must NEVER be disposed on scene unmount').not.toHaveBeenCalled();
      }

      // 3. Verify detached/unmounted scene guard skips mounting when fixture was detached before async GLB resolves
      clearOpeningGlbCacheForTests();
      delayFirst = true;
      const built2 = buildThreeFloorPlan(compiled, materials, { glbOverrides: {}, skipCutGroup: true });
      const entryFixture2 = built2.architecture.group.getObjectByName('opening_D_ENTRY') as THREE.Group;
      // Detach fixture simulating teardown before async GLB returns
      entryFixture2.parent?.remove(entryFixture2);
      resolveDelayed(buildMockOpeningGlb(OPENING_GLB_URLS.entry_door));
      await flushPendingOpeningGlbMounts();
      expect(entryFixture2.userData.openingGlbMounted).toBeUndefined();
      built2.disposeDynamicMaterials();
      disposeObjectGeometries(built2.root);
    } finally {
      materials.dispose();
    }
  });

  it('maintains identical Layer-0 DC parity under glb_after_batch race on 110㎡ & 180㎡ and cleanly toggles/rebuilds on open & dispose (🔴-4)', async () => {
    for (const [label, plan] of [
      ['110㎡', REFERENCE_RESIDENCE_PLAN],
      ['180㎡', VILLA_GARAGE_180_PLAN],
    ] as const) {
      clearOpeningGlbCacheForTests();
      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const materials = createWhiteModelMaterials('night');

      try {
        // Case A: glb_before_batch (ideal order)
        setOpeningGlbRawLoader(async (url) => buildMockOpeningGlb(url));
        const builtBefore = buildThreeFloorPlan(compiled, materials, { glbOverrides: {}, skipCutGroup: true });
        await flushPendingOpeningGlbMounts();
        builtBefore.setSettledBatchEnabled?.(true);
        const dcBeforeBatch = countLayer0VisibleMeshes(builtBefore.root);
        const normalsBefore = countFlippedNormalTriangles(builtBefore.root.getObjectByName('stationary_openings_batch')!);
        expect(normalsBefore.flipped, `${label} glb_before_batch 0 flipped normals`).toBe(0);
        builtBefore.disposeDynamicMaterials();
        disposeObjectGeometries(builtBefore.root);

        // Case B: glb_after_batch (worst-case race: settledBatch activates BEFORE async opening GLBs resolve!)
        clearOpeningGlbCacheForTests();
        const resolvers: Array<() => void> = [];
        setOpeningGlbRawLoader((url) => new Promise<THREE.Group>((resolve) => {
          resolvers.push(() => resolve(buildMockOpeningGlb(url)));
        }));
        const builtAfter = buildThreeFloorPlan(compiled, materials, { glbOverrides: {}, skipCutGroup: true });
        // Activate settledBatch FIRST (before any opening GLB returns!)
        builtAfter.setSettledBatchEnabled?.(true);
        // Now resolve all opening GLBs asynchronously
        for (const fire of resolvers) fire();
        await flushPendingOpeningGlbMounts();

        const dcAfterBatch = countLayer0VisibleMeshes(builtAfter.root);
        expect(
          dcAfterBatch,
          `${label} glb_after_batch Layer-0 DC (${dcAfterBatch}) must match glb_before_batch (${dcBeforeBatch}) without +27/+54 spike`
        ).toBeLessThanOrEqual(dcBeforeBatch);

        // Normals in rebuilt stationary_openings_batch must still be 100% outward
        const normalsAfter = countFlippedNormalTriangles(builtAfter.root.getObjectByName('stationary_openings_batch')!);
        expect(normalsAfter.flipped, `${label} glb_after_batch 0 flipped normals`).toBe(0);

        // Toggling settledBatch OFF must restore all GLB door leaves back to Layer 0
        builtAfter.setSettledBatchEnabled?.(false);
        const entryLeaf = builtAfter.architecture.group.getObjectByName('glb_entry_door_leaf_D_ENTRY') as THREE.Group;
        expect(entryLeaf).toBeDefined();
        let entryLeafVisibleOnLayer0 = 0;
        entryLeaf.traverse((o) => { if (o instanceof THREE.Mesh && o.layers.isEnabled(0)) entryLeafVisibleOnLayer0 += 1; });
        expect(entryLeafVisibleOnLayer0).toBeGreaterThan(0);

        // Toggling settledBatch ON again must re-batch back down to the same DC budget
        builtAfter.setSettledBatchEnabled?.(true);
        expect(countLayer0VisibleMeshes(builtAfter.root)).toBe(dcAfterBatch);

        // Opening a door via syncOpeningStates must seamlessly hand back to sceneCompiler without errors
        const moved = builtAfter.syncOpeningStates(new Map([['D_ENTRY', 1]]), 1);
        expect(moved).toBe(true);
        expect(countLayer0VisibleMeshes(builtAfter.root)).toBeLessThanOrEqual(dcBeforeBatch + 6);

        builtAfter.disposeDynamicMaterials();
        disposeObjectGeometries(builtAfter.root);
      } finally {
        materials.dispose();
      }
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

      for (const id of ['OP_ENTRY', 'OP_INT_SR', 'OP_SLIDE_1']) {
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
});
