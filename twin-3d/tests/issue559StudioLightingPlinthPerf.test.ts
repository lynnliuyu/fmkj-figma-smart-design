import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildNonDestructiveMergedBatch,
  buildVertexColorDynamicBatch,
} from '../src/core/meshMerge';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { WeatherType } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  createPedestalShadow,
  createSandboxPedestal,
  createStudioBackdrop,
  fitPedestalShadow,
  PEDESTAL_BOTTOM_Y,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  computePhysicalSolarLighting,
  createPhysicalSolarLightingScratch,
} from '../src/smart/solarLighting';
import { resolveRenderQuality } from '../src/viewer/viewportPerfPolicy';

function compilePlan(id: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === id) ?? DEMO_FLOOR_PLANS[0];
  return compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
}

describe('Issue #559: 24h Physical Solar Drama, Sculpted Stone Plinth, Cyclorama Backdrop & DrawCall Optimization', () => {
  it('1. 24h continuous solar lighting: smooth 06:00->23:30 scrubbing with distinct dawn/noon/sunset/night moods & backdrop palettes', () => {
    const scratch = createPhysicalSolarLightingScratch();
    const dawn = computePhysicalSolarLighting(7.5, 'clear');
    const noon = computePhysicalSolarLighting(13.0, 'clear');
    const sunset = computePhysicalSolarLighting(17.75, 'clear');
    const night = computePhysicalSolarLighting(22.0, 'clear');

    // Elevation trajectory: low eastern dawn & golden sunset, high noon
    expect(dawn.elevationDeg).toBeGreaterThan(14);
    expect(dawn.elevationDeg).toBeLessThan(34);
    expect(noon.elevationDeg).toBeGreaterThan(55);
    expect(sunset.elevationDeg).toBeGreaterThan(12);
    expect(sunset.elevationDeg).toBeLessThan(30);
    expect(night.isNightLunar).toBe(true);

    // Golden sunset warm amber key vs cool blue sky fill contrast
    expect(sunset.keyColor.r).toBeGreaterThan(sunset.keyColor.b * 1.4);
    expect(sunset.hemiSkyColor.b).toBeGreaterThan(sunset.hemiSkyColor.r);

    // Indoor artificial light balance: restrained at noon, full drama at night
    expect(noon.indoorWarmBalance).toBeLessThan(0.2);
    expect(sunset.indoorWarmBalance).toBeGreaterThan(0.6);
    expect(night.indoorWarmBalance).toBeCloseTo(1.0, 2);

    // Studio cyclorama backdrop smoothly shifts across all 4 periods without muddy black collapse
    const luma = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    expect(luma(noon.backdropHorizonColor)).toBeGreaterThan(luma(dawn.backdropHorizonColor));
    expect(luma(dawn.backdropHorizonColor)).toBeGreaterThan(luma(sunset.backdropHorizonColor));
    expect(luma(night.backdropHorizonColor)).toBeGreaterThan(0.01);
    expect(night.backdropHorizonColor.b).toBeGreaterThan(night.backdropHorizonColor.r);

    // Continuous 06:00 -> 23:30 scrub at 0.25h increments produces strictly finite values and zero step jumps
    let prev = computePhysicalSolarLighting(6.0, 'clear');
    for (let h = 6.25; h <= 23.5; h += 0.25) {
      const cur = computePhysicalSolarLighting(h, 'clear', scratch);
      expect(Number.isFinite(cur.keyIntensity)).toBe(true);
      expect(Number.isFinite(cur.exposure)).toBe(true);
      expect(Number.isFinite(cur.backdropHaloStrength)).toBe(true);
      expect(Math.abs(cur.exposure - prev.exposure)).toBeLessThan(0.08);
      prev = computePhysicalSolarLighting(h, 'clear');
    }

    // Weather modulation preserves finite backdrop & attenuates direct sun
    for (const weather of ['cloudy', 'rain', 'snow'] as WeatherType[]) {
      const wNoon = computePhysicalSolarLighting(13.0, weather);
      expect(wNoon.keyIntensity).toBeLessThan(noon.keyIntensity * 0.6);
      expect(Number.isFinite(wNoon.backdropHorizonColor.r)).toBe(true);
    }
  });

  it('2. Sculpted museum stone plinth (>= 32cm) + seamless cyclorama backdrop hides cleanly in 2D blueprint mode', () => {
    const compiled = compilePlan('villa_garage_180');
    const pedestal = createSandboxPedestal(compiled);
    const shadow = createPedestalShadow();
    const backdrop = createStudioBackdrop();

    try {
      expect(pedestal.pedestalTopY).toBeCloseTo(-0.052, 4);
      expect(pedestal.pedestalBottomY).toBeCloseTo(PEDESTAL_BOTTOM_Y, 4);
      expect(pedestal.pedestalTopY - pedestal.pedestalBottomY).toBeGreaterThanOrEqual(0.32);

      fitPedestalShadow(shadow, compiled);
      expect(shadow.position.y).toBeLessThan(pedestal.pedestalBottomY);

      const solarNight = computePhysicalSolarLighting(22.0, 'clear');
      // 2D blueprint mode: opacity=0 strictly hides dome (zero interference with 4K 2D blueprint)
      backdrop.update(solarNight, 5, 4, 0, 1);
      expect(backdrop.root.visible).toBe(false);

      // 3D mode: dome activates at room center with BackSide & depthWrite=false & no raycast interference
      backdrop.update(solarNight, 5, 4, 1, 1);
      expect(backdrop.root.visible).toBe(true);
      expect(backdrop.root.position.x).toBe(5);
      expect(backdrop.root.position.z).toBe(4);
      const mat = backdrop.root.material as THREE.ShaderMaterial;
      expect(mat.side).toBe(THREE.BackSide);
      expect(mat.depthWrite).toBe(false);
      expect(mat.uniforms.uHorizonColor.value.getHex()).toBe(solarNight.backdropHorizonColor.getHex());
    } finally {
      pedestal.dispose();
      backdrop.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
    }
  });

  it('3. Exact PBR Uber-Batch & mirrored winding & vertex-color dynamic batching slash drawCalls while preserving #464', () => {
    // (a) Unit test PBR Uber-Batch merges multiple opaque untextured MeshStandardMaterials + mirrored matrix
    const root = new THREE.Group();
    const matA = new THREE.MeshStandardMaterial({ color: 0x334455, roughness: 0.3, metalness: 0.8 });
    const matB = new THREE.MeshStandardMaterial({ color: 0xaa9988, roughness: 0.82, metalness: 0.05 });
    const mA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA);
    const mB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matB);
    mB.scale.x = -1; // negative determinant mirrored mesh
    mA.castShadow = mB.castShadow = true;
    mA.receiveShadow = mB.receiveShadow = true;
    root.add(mA, mB);

    const batch = buildNonDestructiveMergedBatch([mA, mB], root, { enableOpaquePbrUberBatch: true });
    expect(batch.batchedSources).toHaveLength(2);
    expect(batch.group.children).toHaveLength(1);
    const mergedMesh = batch.group.children[0] as THREE.Mesh;
    expect(mergedMesh.geometry.getAttribute('color')).toBeDefined();
    expect(mergedMesh.geometry.getAttribute('aPbrParams')).toBeDefined();
    for (const g of batch.createdGeometries) g.dispose();
    mA.geometry.dispose();
    mB.geometry.dispose();
    matA.dispose();
    matB.dispose();

    // (b) Unit test vertex-color dynamic batching updates per-slice color in-place
    const vcRoot = new THREE.Group();
    const sMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
    const sm1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sMat);
    const sm2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sMat);
    vcRoot.add(sm1, sm2);
    const vcBatch = buildVertexColorDynamicBatch(
      [
        { key: 'r1', meshes: [sm1] },
        { key: 'r2', meshes: [sm2] },
      ],
      vcRoot,
      sMat,
      { colorStride: 4 }
    )!;
    expect(vcBatch).not.toBeNull();
    expect(sm1.layers.isEnabled(2)).toBe(true);
    expect(sm2.layers.isEnabled(2)).toBe(true);
    vcBatch.setSliceColor('r1', 1, 0.8, 0.5, 0.6);
    expect(vcBatch.commitColors()).toBe(true);
    expect(vcBatch.commitColors()).toBe(false);
    vcBatch.dispose();
    expect(sm1.layers.isEnabled(0)).toBe(true);
    sm1.geometry.dispose();
    sm2.geometry.dispose();
    sMat.dispose();

    // (c) Full 180㎡ villa integration: settledBatch + stationaryOpeningsBatch + archLighting vertex-color batch
    const compiled180 = compilePlan('villa_garage_180');
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled180, materials, { glbOverrides: {} });
    const fx = createSmartEffectsController(compiled180, { heroMode: true, qualityTier: 'high' });
    try {
      const countLayer0Meshes = (obj: THREE.Object3D) => {
        let n = 0;
        obj.traverse((c) => {
          if (!(c instanceof THREE.Mesh) || !c.visible || !c.layers.isEnabled(0)) return;
          for (let p = c.parent; p; p = p.parent) if (!p.visible) return;
          n += 1;
        });
        return n;
      };

      const rawBuiltCount = countLayer0Meshes(built.root);
      built.setSettledBatchEnabled?.(true);
      const batchedBuiltCount = countLayer0Meshes(built.root);
      expect(batchedBuiltCount).toBeLessThan(rawBuiltCount * 0.25);

      const state = deriveSmartHomeState(compiled180, 'home');
      fx.update(state, 0.016, 0.5, 'night', new Set());
      const noMainGrp = fx.root.getObjectByName('fx_no_main_lighting')!;
      expect(noMainGrp.getObjectByName('no_main_batch_lenses')).toBeInstanceOf(THREE.Mesh);
      expect(noMainGrp.getObjectByName('no_main_batch_slots')).toBeInstanceOf(THREE.Mesh);
      expect(built.root.getObjectByName('stationary_openings_batch')).toBeInstanceOf(THREE.Group);

      // Opening garage door + interior doors keeps #464 settledBatchToggleDelta === 0
      const togglesBefore = built.getSettledBatchStats?.().toggleCount ?? 0;
      const openMap = new Map<string, number | boolean>();
      for (const op of compiled180.spec.openings) {
        if (op.type === 'garage_door' || op.type === 'interior_door') openMap.set(op.id, 1);
      }
      for (let i = 0; i < 10; i++) built.syncOpeningStates(openMap, 0.2);
      expect((built.getSettledBatchStats?.().toggleCount ?? 0) - togglesBefore).toBe(0);
      expect(built.getSettledBatchStats?.().active).toBe(true);
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }

    // (d) Desktop embedHero shadow resolution upgraded to 2048 while mobile stays 1024
    const desktopQ = resolveRenderQuality('auto', true, {
      innerWidth: 1440,
      hardwareConcurrency: 8,
      coarsePointer: false,
    });
    const mobileQ = resolveRenderQuality('auto', true, {
      innerWidth: 390,
      hardwareConcurrency: 4,
      coarsePointer: true,
    });
    expect(desktopQ.shadowMapSize).toBe(2048);
    expect(mobileQ.shadowMapSize).toBe(1024);
    expect(desktopQ.idleFps).toBe(0);
  });
});
