import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createAtmosphereBackdrop } from '../src/smart/atmosphereBackdrop3D';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { createSandboxPedestal } from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import { isAnyTransitionMorphActive, prewarmMorphScene } from '../src/viewer/morphPrewarm';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function compileDemo(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan: ${planId}`);
  return compileFloorPlan(plan, registry);
}

function collectPointLights(root: THREE.Object3D): THREE.PointLight[] {
  const lights: THREE.PointLight[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.PointLight) lights.push(obj);
  });
  return lights;
}

describe('Issue #665: 2D->3D Transition 60fps Prewarm & PointLight Pool Invariance', () => {
  it('keeps PointLight visible & castShadow invariant across holdDark and freezePointLightShadows transitions', () => {
    for (const heroMode of [true, false]) {
      const compiled = compileDemo('reference_residence_110');
      const state = deriveSmartHomeState(compiled, 'home');
      const fx = createSmartEffectsController(compiled, { heroMode, qualityTier: 'balanced' });

      try {
        // Initial lit 3D update establishes steady PointLight pool
        fx.update(state, 0, 0, 'night', new Set(), undefined, true, 'balanced', { holdDark: false });
        const lights = collectPointLights(fx.root);
        expect(lights.length).toBeGreaterThan(0);

        const visBefore = lights.map((l) => l.visible);
        const shadowBefore = lights.map((l) => l.castShadow);
        const litActiveCount = lights.filter((l) => l.visible && l.intensity > 0).length;
        expect(litActiveCount).toBeGreaterThan(0);

        // Enter holdDark + freezePointLightShadows (2D / morph dark phase)
        fx.update(state, 0.016, 0.1, 'night', new Set(), undefined, true, 'balanced', {
          holdDark: true,
          freezePointLightShadows: true,
        });

        // Root remains visible so Three.js scene light count never drops to 0
        expect(fx.root.visible).toBe(true);
        // Every PointLight keeps identical .visible and .castShadow flags, with intensity zeroed
        expect(lights.map((l) => l.visible)).toEqual(visBefore);
        expect(lights.map((l) => l.castShadow)).toEqual(shadowBefore);
        for (const l of lights) {
          expect(l.intensity).toBe(0);
          if (l.castShadow) {
            expect(l.shadow.autoUpdate).toBe(false);
          }
        }

        // Exit holdDark while still morphing (freezePointLightShadows still true)
        fx.update(state, 0.016, 0.2, 'night', new Set(), undefined, true, 'balanced', {
          holdDark: false,
          freezePointLightShadows: true,
        });
        expect(lights.map((l) => l.castShadow)).toEqual(shadowBefore);

        // Morph finishes: PointLight shadow autoUpdate resumes cleanly
        fx.update(state, 0.016, 0.3, 'night', new Set(), undefined, true, 'balanced', {
          holdDark: false,
          freezePointLightShadows: false,
        });
        for (const l of lights) {
          if (l.castShadow) {
            expect(l.shadow.autoUpdate).toBe(true);
          }
        }
      } finally {
        fx.dispose();
      }
    }
  });

  it('prewarms settledBatchGroup off the critical path without inflating toggleCount or mutating visibility', () => {
    const compiled = compileDemo('reference_residence_110');
    const materials = createWhiteModelMaterials('night', { slimMaterials: true });
    const built = buildThreeFloorPlan(compiled, materials, { skipEdges: true, skipCutGroup: true });

    try {
      expect(built.getSettledBatchGroup?.()).toBeNull();
      expect(built.getSettledBatchStats?.()).toEqual({ active: false, toggleCount: 0 });

      built.prewarmSettledBatch?.();
      const prewarmedGrp = built.getSettledBatchGroup?.();
      expect(prewarmedGrp).toBeInstanceOf(THREE.Group);
      expect(prewarmedGrp?.visible).toBe(false);
      expect(built.getSettledBatchStats?.()).toEqual({ active: false, toggleCount: 0 });

      // Activating settled batch at p=1.0 reuses the exact prewarmed group with zero rebuild
      built.setSettledBatchEnabled?.(true);
      expect(built.getSettledBatchGroup?.()).toBe(prewarmedGrp);
      expect(prewarmedGrp?.visible).toBe(true);
      expect(built.getSettledBatchStats?.()).toEqual({ active: true, toggleCount: 1 });
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('prewarmMorphScene warms shaders, translucent variant, settled batch, and restores clean Hero 2D pose', () => {
    const compiled = compileDemo('reference_residence_110');
    const materials = createWhiteModelMaterials('night', { slimMaterials: true });
    materials.setTranslucentBlend?.(0);
    const built = buildThreeFloorPlan(compiled, materials, { skipEdges: true, skipCutGroup: true });
    const pedestal = createSandboxPedestal(compiled);
    const backdrop = createAtmosphereBackdrop();
    const morph = createBlueprintMorphController(compiled, { paperStyle: 'apple' });
    const smartFx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const litState = deriveSmartHomeState(compiled, 'home');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.4, 160);

    // Put built + pedestal in Hero 2D hidden/shrunk pose
    const floorGroup = built.architecture.group.getObjectByName('room_floors');
    const wallsGroup = built.architecture.group.getObjectByName('walls_group');
    if (floorGroup) floorGroup.visible = false;
    if (wallsGroup) wallsGroup.visible = false;
    for (const { group } of built.itemGroups.values()) group.scale.set(0.0001, 0.0001, 0.0001);
    pedestal.root.visible = false;
    scene.add(built.root, pedestal.root, backdrop.root, morph.root, smartFx.root);

    const compileMock = vi.fn();
    const renderMock = vi.fn();
    const initTextureMock = vi.fn();
    const fakeRenderer = {
      compile: compileMock,
      render: renderMock,
      initTexture: initTextureMock,
      shadowMap: { needsUpdate: false },
    } as unknown as THREE.WebGLRenderer;

    const solar = computePhysicalSolarLighting(21.3, 'clear');

    try {
      const res = prewarmMorphScene({
        renderer: fakeRenderer,
        scene,
        camera,
        compiled,
        built,
        blueprintMorph: morph,
        materials,
        pedestal,
        studioBackdrop: backdrop,
        smartFx,
        poweredResidenceFx: null,
        carHomeFx: null,
        weatherFx: null,
        litSmartState: litState,
        darkSmartState: null,
        theme: 'night',
        cutWallIds: new Set(),
        solarBeamCtx: {
          sunDir: solar.sunDir.clone(),
          elevationDeg: solar.elevationDeg,
          colorHex: solar.beamColorHex,
          intensity: solar.beamIntensity,
          weatherFactor: solar.weatherFactor,
        },
        showWifiCoverage: true,
        holdDarkNow: true,
        restoreHero2dPose: true,
        targetTranslucentMode: true,
        curTranslucentFactor: 0,
        isHeroBlend: true,
      });

      expect(res.prewarmedSettledBatch).toBe(true);
      expect(compileMock.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(renderMock.mock.calls.length).toBeGreaterThanOrEqual(4);

      // Clean Hero 2D state must be fully restored after prewarm
      expect(floorGroup?.visible).toBe(false);
      expect(wallsGroup?.visible).toBe(false);
      expect(pedestal.root.visible).toBe(false);
      expect(built.getSettledBatchGroup?.()?.visible).toBe(false);
      expect(smartFx.root.visible).toBe(true);
      const firstItem = [...built.itemGroups.values()][0];
      expect(firstItem.group.scale.x).toBeCloseTo(0.0001, 5);
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
      pedestal.dispose();
      backdrop.dispose();
      morph.dispose();
      smartFx.dispose();
    }
  });

  it('activates morph shadow throttling for both standalone morph and Hero continuous scrub', () => {
    expect(isAnyTransitionMorphActive(false, false)).toBe(false);
    expect(isAnyTransitionMorphActive(true, false)).toBe(true);
    expect(isAnyTransitionMorphActive(false, true)).toBe(true);
    expect(isAnyTransitionMorphActive(true, true)).toBe(true);
  });
});
