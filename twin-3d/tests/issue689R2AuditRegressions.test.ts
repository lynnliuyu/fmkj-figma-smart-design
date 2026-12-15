import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { releaseLabModelGroup } from '../src/assets/assetLabModel';
import { createSceneInteractionFxOverlay } from '../src/assets/poweredEffectsLifecycle';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { createSmartFxUnifiedBatcher } from '../src/smart/smartFxShared';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { disposeShowcaseObjectTree } from '../src/viewer/deviceShowcaseController';

function loadPlanSpec(id: string) {
  const entry = DEMO_FLOOR_PLANS.find((p) => p.meta.id === id);
  if (!entry) throw new Error(`Missing demo floor plan: ${id}`);
  return entry;
}

describe('PR #694 r2 audit regressions (🔴-1 matrix sync, 🔴-2 smart FX batcher, 🔴-3 sharedCachedMaterial, 🟡-1/2)', () => {
  it('🔴-1: 2D↔3D morph, Hero progress, and click bounce update matrixWorld on frozen subtrees without force=true', () => {
    const compiled = compileFloorPlan(loadPlanSpec('reference_residence_110'), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled, materials);
    const scene = new THREE.Scene();
    scene.add(built.root);

    const floorGroup = built.architecture.group.getObjectByName('room_floors')!;
    const firstWall = built.architecture.wallHandles[0];
    const sampleItem = [...built.itemGroups.values()].find((r) => r.resolved.asset.id !== 'car_sedan')!;
    const sampleChildMesh = sampleItem.group.children.find((c) => c instanceof THREE.Object3D)!;

    // Static subtrees stay frozen (matrixAutoUpdate === false) for zero steady-state matrix churn
    expect(floorGroup.matrixAutoUpdate).toBe(false);
    expect(firstWall.fullGroup.matrixAutoUpdate).toBe(false);
    expect(sampleItem.group.matrixAutoUpdate).toBe(false);

    const morph = createBlueprintMorphController(compiled);
    scene.add(morph.root);

    // Flat 2D pose must propagate collapsed scale to matrixWorld during normal scene.updateMatrixWorld()
    morph.skip(built, '2d');
    scene.updateMatrixWorld();
    expect(floorGroup.matrixWorld.elements[5]).toBeCloseTo(0.001, 4);
    expect(firstWall.fullGroup.matrixWorld.elements[5]).toBeCloseTo(0.001, 4);
    expect(firstWall.cutGroup.matrixWorld.elements[5]).toBeCloseTo(0.001, 4);
    const flatItemScale = new THREE.Vector3();
    sampleItem.group.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), flatItemScale);
    expect(flatItemScale.y).toBeCloseTo(0.0001, 5);
    const flatChildScale = new THREE.Vector3();
    sampleChildMesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), flatChildScale);
    expect(flatChildScale.y).toBeLessThan(0.01);

    // Mid-hero progress updates walls & floors dynamically
    morph.applyHeroProgress(0.45, 'night', built, null, null, new THREE.Vector3(0, 10, 10), new THREE.Vector3(), 32);
    scene.updateMatrixWorld();
    expect(floorGroup.matrixWorld.elements[5]).toBeGreaterThan(0.9);
    const raisedWallY = built.architecture.wallHandles.some((wh) => wh.fullGroup.matrixWorld.elements[5] > 0.2);
    expect(raisedWallY).toBe(true);

    // Full 3D pose restores unity scale cleanly
    morph.skip(built, '3d');
    scene.updateMatrixWorld();
    expect(floorGroup.matrixWorld.elements[5]).toBeCloseTo(1, 4);
    expect(firstWall.fullGroup.matrixWorld.elements[5]).toBeCloseTo(1, 4);
    const restoredItemScale = new THREE.Vector3();
    sampleItem.group.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), restoredItemScale);
    expect(restoredItemScale.y).toBeCloseTo(1, 4);

    // Click pulse bounce on a frozen item holder updates matrixWorld and restores cleanly on finish
    const interactionFx = createSceneInteractionFxOverlay(scene);
    sampleItem.group.userData.selectableType = 'item';
    interactionFx.triggerClickPulse(sampleItem.group, 0x38d9ff);
    interactionFx.update(0.08, 0.08);
    scene.updateMatrixWorld();
    const bouncedScale = new THREE.Vector3();
    sampleItem.group.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), bouncedScale);
    expect(Math.abs(bouncedScale.y - 1)).toBeGreaterThan(0.001);

    interactionFx.update(0.6, 0.7);
    interactionFx.update(0.6, 1.3);
    scene.updateMatrixWorld();
    const afterBounceScale = new THREE.Vector3();
    sampleItem.group.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), afterBounceScale);
    expect(afterBounceScale.y).toBeCloseTo(1, 4);

    interactionFx.dispose();
    morph.dispose();
    built.disposeDynamicMaterials();
    materials.dispose();
  });

  it('🔴-2: createSmartFxUnifiedBatcher skips InstancedMesh & dynamicTransform and preserves AdditiveBlending', () => {
    const root = new THREE.Group();
    const atlasTex = new THREE.Texture();
    atlasTex.userData.solidWhiteUv = [0.01, 0.01];
    const srcMap = new THREE.Texture();
    srcMap.userData.fxAtlasUv = [0, 0, 0.5, 0.5];

    const inst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: srcMap, transparent: true, blending: THREE.AdditiveBlending }),
      2,
    );
    inst.name = 'test_dynamic_instanced';
    root.add(inst);

    const dynRing = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.12, 16),
      new THREE.MeshBasicMaterial({ color: 0x059669, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending }),
    );
    dynRing.name = 'test_dynamic_ring';
    dynRing.userData.dynamicTransform = true;
    root.add(dynRing);

    const addA = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }),
    );
    const addB = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x00ffaa, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }),
    );
    const normA = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, blending: THREE.NormalBlending }),
    );
    const normB = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.6, blending: THREE.NormalBlending }),
    );
    root.add(addA, addB, normA, normB);

    const batcher = createSmartFxUnifiedBatcher(root, atlasTex);
    batcher.sync(true);

    // Dynamic InstancedMesh & dynamicTransform meshes MUST stay on Layer 0
    expect((inst.layers.mask & 1) !== 0).toBe(true);
    expect((dynRing.layers.mask & 1) !== 0).toBe(true);

    // Additive untextured meshes route to additive atlas bucket (never forced into NormalBlending)
    const atlasMesh = batcher.root.getObjectByName('fx_unified_atlas_additive') as THREE.Mesh | undefined;
    const normMesh = batcher.root.getObjectByName('fx_unified_basic_normal') as THREE.Mesh | undefined;
    expect(atlasMesh).toBeDefined();
    expect((atlasMesh!.material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);
    expect(normMesh).toBeDefined();
    expect((normMesh!.material as THREE.MeshBasicMaterial).blending).toBe(THREE.NormalBlending);
    expect((addA.layers.mask & 1) === 0).toBe(true);
    expect((normA.layers.mask & 1) === 0).toBe(true);

    batcher.dispose();
    for (const o of [inst, dynRing, addA, addB, normA, normB]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    atlasTex.dispose();
    srcMap.dispose();
  });

  it('🔴-2 & 🟡-1: smartEffects3D keeps security rings/warn InstancedMesh dynamic and signals Slot-0 shadow dirty on room switch', () => {
    const compiled = compileFloorPlan(loadPlanSpec('reference_residence_110'), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const state = deriveSmartHomeState(compiled);
    state.security.armMode = 'away_armed';
    if (state.security.contacts[0]) state.security.contacts[0].open = true;
    const fx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });

    fx.update(state, 0.016, 1.0, 'night', new Set(), undefined, false);
    fx.update(state, 0.016, 1.05, 'night', new Set(), undefined, false);

    // Dynamic security radar & warn rings stay on Layer 0 with dynamicTransform=true
    const radar = fx.root.getObjectByName('fx_security_radar');
    expect(radar?.userData?.dynamicTransform).toBe(true);
    radar?.traverse((o) => {
      if (o instanceof THREE.Mesh) expect((o.layers.mask & 1) !== 0).toBe(true);
    });
    const warnRings = fx.root.getObjectByName('fx_security_contact_warn_rings') as THREE.InstancedMesh | undefined;
    expect(warnRings).toBeInstanceOf(THREE.InstancedMesh);
    expect(warnRings?.userData?.dynamicTransform).toBe(true);
    expect(((warnRings?.layers.mask ?? 0) & 1) !== 0).toBe(true);

    // First frame consumes initial Slot-0 shadow dirty, steady frame stays clean
    expect(fx.consumeShadowDirty?.()).toBe(true);
    fx.update(state, 0.016, 1.1, 'night', new Set(), undefined, false);
    expect(fx.consumeShadowDirty?.()).toBe(false);

    // Switch lighting (including no-main light strips & architectural lighting) exclusively to a different room -> Slot-0 migrates -> signals shadow dirty
    const currentSlot0RoomId = (fx.root.getObjectByName('room_light_pool_0')?.userData?.roomId as string | undefined) ?? '';
    const otherRoom = state.lights.find((l) => l.roomId !== currentSlot0RoomId);
    expect(otherRoom).toBeDefined();
    state.lightingDesignMode = 'main_light';
    for (const l of state.lights) {
      l.on = l.roomId === otherRoom!.roomId;
      l.brightness = l.on ? 95 : 0;
    }
    for (const strip of state.lightStrips) {
      strip.on = false;
      strip.brightness = 0;
    }
    for (let step = 0; step < 30; step++) {
      fx.update(state, 0.1, 1.2 + step * 0.1, 'night', new Set(), undefined, false);
    }
    expect(fx.root.getObjectByName('room_light_pool_0')?.userData?.roomId).toBe(otherRoom!.roomId);
    expect(fx.consumeShadowDirty?.()).toBe(true);

    fx.dispose();
  });

  it('🔴-3 & 🟡-2: deviceShowcaseController & assetLabModel preserve sharedCachedMaterial while disposing ownedGeometries', () => {
    const buildFakeGlb = () => {
      const group = new THREE.Group();
      const sharedMat = new THREE.MeshStandardMaterial();
      sharedMat.userData.sharedCachedMaterial = true;
      const privateMat = new THREE.MeshStandardMaterial();
      const ownedGeo = new THREE.BoxGeometry(1, 1, 1);
      const proxyGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
      const proxyMesh = new THREE.Mesh(proxyGeo, sharedMat);

      const sharedSpy = vi.spyOn(sharedMat, 'dispose');
      const privateSpy = vi.spyOn(privateMat, 'dispose');
      const ownedGeoSpy = vi.spyOn(ownedGeo, 'dispose');
      const proxyGeoSpy = vi.spyOn(proxyGeo, 'dispose');

      group.userData = {
        isGlbAsset: true,
        ownedMaterials: [sharedMat, privateMat],
        ownedGeometries: [ownedGeo, proxyGeo],
        shadowProxyMesh: proxyMesh,
      };
      return { group, sharedMat, sharedSpy, privateSpy, ownedGeoSpy, proxyGeoSpy };
    };

    const s1 = buildFakeGlb();
    disposeShowcaseObjectTree(s1.group, new Set());
    expect(s1.sharedSpy).not.toHaveBeenCalled();
    expect(s1.privateSpy).toHaveBeenCalledTimes(1);
    expect(s1.ownedGeoSpy).toHaveBeenCalledTimes(1);
    expect(s1.proxyGeoSpy).toHaveBeenCalledTimes(1);
    s1.sharedMat.dispose();

    const s2 = buildFakeGlb();
    releaseLabModelGroup(s2.group);
    expect(s2.sharedSpy).not.toHaveBeenCalled();
    expect(s2.privateSpy).toHaveBeenCalledTimes(1);
    expect(s2.ownedGeoSpy).toHaveBeenCalledTimes(1);
    expect(s2.proxyGeoSpy).toHaveBeenCalledTimes(1);
    s2.sharedMat.dispose();
  });
});
