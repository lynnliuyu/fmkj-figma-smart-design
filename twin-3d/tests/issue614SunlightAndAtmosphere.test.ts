import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createAtmosphereBackdrop } from '../src/smart/atmosphereBackdrop3D';
import {
  createPedestalShadow,
  createSandboxPedestal,
  fitPedestalShadow,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController, type SolarBeamContext } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function compilePlan(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan ${planId}`);
  return compileFloorPlan(plan, registry);
}

function toBeamContext(hour: number, weather: 'clear' | 'cloudy' | 'rain' | 'snow' = 'clear'): SolarBeamContext {
  const solar = computePhysicalSolarLighting(hour, weather);
  return {
    sunDir: solar.sunDir.clone(),
    elevationDeg: solar.elevationDeg,
    colorHex: solar.beamColorHex,
    intensity: solar.beamIntensity,
    weatherFactor: solar.weatherFactor,
  };
}

function countVisibleSolarRigs(fxRoot: THREE.Object3D): Array<{
  name: string;
  poolOpacity: number;
  shaftOpacity: number;
  shaftColorHex: number;
}> {
  const beamsGroup = fxRoot.getObjectByName('fx_solar_beams');
  if (!beamsGroup || !beamsGroup.visible) return [];
  const visible: Array<{ name: string; poolOpacity: number; shaftOpacity: number; shaftColorHex: number }> = [];
  for (const child of beamsGroup.children) {
    if (!child.visible) continue;
    const pool = child.getObjectByName('solar_floor_pool') as THREE.Mesh | undefined;
    const shaft = child.getObjectByName('solar_volumetric_shaft') as THREE.Mesh | undefined;
    const poolMat = pool?.material as THREE.ShaderMaterial | undefined;
    const shaftMat = shaft?.material as THREE.ShaderMaterial | undefined;
    visible.push({
      name: child.name,
      poolOpacity: Number(poolMat?.uniforms?.uOpacity?.value ?? 0),
      shaftOpacity: Number(shaftMat?.uniforms?.uOpacity?.value ?? 0),
      shaftColorHex: (shaftMat?.uniforms?.uColor?.value as THREE.Color | undefined)?.getHex() ?? 0,
    });
  }
  return visible;
}

function estimateLayer0DrawCalls(roots: readonly THREE.Object3D[]): number {
  let calls = 0;
  for (const root of roots) {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) && !(obj instanceof THREE.Line) && !(obj instanceof THREE.Points)) return;
      if (!obj.visible || !obj.layers.isEnabled(0)) return;
      for (let p = obj.parent; p; p = p.parent) if (!p.visible) return;
      const mat = obj.material;
      if (Array.isArray(mat)) {
        const groups = obj.geometry.groups;
        calls += groups.length > 0 ? groups.length : mat.length;
      } else {
        calls += 1;
      }
    });
  }
  return calls;
}

describe('Issue #614: Volumetric Sunlight Shafts, Sunlit Floor Pools & Obsidian Night Sky', () => {
  for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
    it(`produces distinct visible volumetric shafts & floor pools across 11:12 day, 06:24 dawn, and 17:36 sunset on ${planId}, with 0 beams at night`, () => {
      const compiled = compilePlan(planId);
      const state = deriveSmartHomeState(compiled, 'home');
      const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
      const emptyCut = new Set<string>();

      try {
        // 1. Daytime 11:12 (SE high-angle crisp daylight through East / South openings)
        const dayCtx = toBeamContext(11.2, 'clear');
        fx.update(state, 0.016, 1.0, 'sunny', emptyCut, dayCtx, false, 'high');
        const dayRigs = countVisibleSolarRigs(fx.root);
        expect(dayRigs.length).toBeGreaterThanOrEqual(2);
        for (const r of dayRigs) {
          expect(r.poolOpacity, `${planId} day ${r.name} pool`).toBeGreaterThan(0.18);
          expect(r.shaftOpacity, `${planId} day ${r.name} shaft`).toBeGreaterThan(0.08);
        }

        // 2. Dawn 06:24 (low eastern morning light)
        const dawnCtx = toBeamContext(6.4, 'clear');
        for (let i = 0; i < 6; i++) {
          fx.update(state, 0.25, 2.0 + i * 0.25, 'mist', emptyCut, dawnCtx, false, 'high');
        }
        const dawnRigs = countVisibleSolarRigs(fx.root);
        expect(dawnRigs.length).toBeGreaterThanOrEqual(2);
        expect(dawnCtx.elevationDeg).toBeLessThan(20);

        // 3. Sunset 17:36 (low western amber golden hour through West openings)
        const sunsetCtx = toBeamContext(17.6, 'clear');
        for (let i = 0; i < 10; i++) {
          fx.update(state, 0.3, 4.0 + i * 0.3, 'sunset', emptyCut, sunsetCtx, false, 'high');
        }
        const sunsetRigs = countVisibleSolarRigs(fx.root);
        expect(sunsetRigs.length).toBeGreaterThanOrEqual(2);
        expect(sunsetCtx.elevationDeg).toBeLessThan(26);
        const maxSunsetPool = Math.max(...sunsetRigs.map((r) => r.poolOpacity));
        const maxSunsetShaft = Math.max(...sunsetRigs.map((r) => r.shaftOpacity));
        expect(maxSunsetPool).toBeGreaterThan(0.32);
        expect(maxSunsetShaft).toBeGreaterThan(0.18);
        // Distinct set of lit facades between eastern morning/day and western sunset
        const dayNames = new Set(dayRigs.map((r) => r.name));
        expect(sunsetRigs.some((r) => !dayNames.has(r.name))).toBe(true);

        // 4. Night 21:18: 0 active solar beam rigs (zero wasted draw calls, clean warm interior)
        const nightCtx = toBeamContext(21.3, 'clear');
        fx.update(state, 0.016, 10.0, 'night', emptyCut, nightCtx, false, 'high');
        expect(countVisibleSolarRigs(fx.root)).toHaveLength(0);
      } finally {
        fx.dispose();
      }
    });
  }

  it('renders deep obsidian night sky (#05070d zenith) with starfield & crisp day/sunset/dawn palettes in 1 draw call', () => {
    const backdrop = createAtmosphereBackdrop();
    const mat = backdrop.root.material as THREE.ShaderMaterial;

    try {
      const night = computePhysicalSolarLighting(21.3, 'clear');
      const rainNight = computePhysicalSolarLighting(21.3, 'rain');
      const day = computePhysicalSolarLighting(11.2, 'clear');
      const sunset = computePhysicalSolarLighting(17.6, 'clear');
      const dawn = computePhysicalSolarLighting(6.4, 'clear');

      expect(night.backdropZenithColor.getHex()).toBe(0x05070d);
      expect(night.backdropHorizonColor.b).toBeGreaterThan(night.backdropHorizonColor.r);

      backdrop.update(night, 5, 5, 1, 1, 2.5);
      expect(backdrop.root.visible).toBe(true);
      expect(mat.uniforms.uNightFactor.value).toBeCloseTo(1, 3);
      expect(mat.uniforms.uStarStrength.value).toBeGreaterThan(0.9);
      expect(mat.uniforms.uTime.value).toBeCloseTo(2.5, 4);

      // Rain suppresses clear-sky starfield cleanly
      backdrop.update(rainNight, 5, 5, 1, 1, 3.0);
      expect(mat.uniforms.uStarStrength.value).toBeLessThan(0.05);

      // Daytime & dawn have bright sky zeniths (dark HUD legible) and zero stars
      backdrop.update(day, 5, 5, 1, 1, 4.0);
      expect(mat.uniforms.uStarStrength.value).toBe(0);
      expect(day.backdropZenithColor.b).toBeGreaterThan(0.5);
      expect(dawn.backdropZenithColor.b).toBeGreaterThan(0.35);

      // Sunset has deep indigo zenith (white HUD legible) + warm amber-rose horizon
      backdrop.update(sunset, 5, 5, 1, 1, 5.0);
      expect(sunset.backdropHorizonColor.r).toBeGreaterThan(sunset.backdropHorizonColor.b * 2);
      expect(sunset.backdropZenithColor.r).toBeLessThan(0.08);
    } finally {
      backdrop.dispose();
    }
  });

  it('keeps 180㎡ villa Layer-0 drawCalls <= 260 across night, daytime sunbeams, and sunset sunbeams', () => {
    const compiled = compilePlan('villa_garage_180');
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const residenceFx = createPoweredResidenceFxController(compiled, built, fx.root);
    const pedestal = createSandboxPedestal(compiled);
    const backdrop = createAtmosphereBackdrop();
    const shadow = createPedestalShadow();

    try {
      fitPedestalShadow(shadow, compiled);
      built.setSettledBatchEnabled?.(true);
      const state = deriveSmartHomeState(compiled, 'home');
      const emptyCut = new Set<string>();
      const roots = [built.root, fx.root, residenceFx.root, pedestal.root, backdrop.root, shadow];

      for (const [hour, theme] of [
        [21.3, 'night'],
        [11.2, 'sunny'],
        [17.6, 'sunset'],
      ] as const) {
        const solar = computePhysicalSolarLighting(hour, 'clear');
        backdrop.update(solar, 7.5, 5.5, 1, 1, 1.0);
        fx.update(state, 0.016, 1.0, theme, emptyCut, toBeamContext(hour, 'clear'), true, 'high');
        residenceFx.update(state, 0.016, 1.0);
        const dc = estimateLayer0DrawCalls(roots);
        expect(dc, `180㎡ ${theme} drawCalls`).toBeLessThanOrEqual(260);
      }
    } finally {
      fx.dispose();
      residenceFx.dispose();
      pedestal.dispose();
      backdrop.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
