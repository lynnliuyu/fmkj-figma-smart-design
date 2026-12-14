import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { mm } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createAtmosphereBackdrop } from '../src/smart/atmosphereBackdrop3D';
import {
  createPedestalShadow,
  createSandboxPedestal,
  fitPedestalShadow,
  PEDESTAL_DECK_MARGIN_M,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController, type SolarBeamContext } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import {
  computeSurroundingsReveal,
  createSceneSurroundings,
  resolveSurroundingsKind,
} from '../src/smart/surroundings3D';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function compileDemo(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan ${planId}`);
  return compileFloorPlan(plan, registry);
}

function countVisibleDrawCalls(roots: readonly THREE.Object3D[]): number {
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

describe('Issue #624: High-Altitude Urban Skyline (110㎡) & Minimalist Maquette Villa Garden (180㎡)', () => {
  it('routes surroundings kind cleanly by plan ID and keeps custom/other plans at 0 draw calls', () => {
    const plan110 = compileDemo('reference_residence_110');
    const plan180 = compileDemo('villa_garage_180');
    const compactPlan = DEMO_FLOOR_PLANS.find(
      (p) => p.meta.id !== 'reference_residence_110' && p.meta.id !== 'villa_garage_180'
    );
    expect(compactPlan).toBeDefined();
    const compiledOther = compileFloorPlan(compactPlan!, registry);

    expect(resolveSurroundingsKind(plan110)).toBe('city_skyline');
    expect(resolveSurroundingsKind(plan180)).toBe('villa_garden');
    expect(resolveSurroundingsKind(compiledOther)).toBe('none');

    const otherCtrl = createSceneSurroundings(compiledOther);
    try {
      otherCtrl.update({
        solar: computePhysicalSolarLighting(21.3, 'clear'),
        theme: 'night',
        weather: 'clear',
        reveal: 1,
        alpha: 1,
        elapsedSec: 1,
      });
      expect(otherCtrl.root.visible).toBe(false);
      expect(countVisibleDrawCalls([otherCtrl.root])).toBe(0);
    } finally {
      otherCtrl.dispose();
      otherCtrl.dispose();
    }
  });

  it('builds 110㎡ urban skyline with <= 3 draw calls, generous pedestal clearance, and 4-time-of-day response', () => {
    const compiled = compileDemo('reference_residence_110');
    const surroundings = createSceneSurroundings(compiled);
    const backdrop = createAtmosphereBackdrop();

    try {
      expect(surroundings.kind).toBe('city_skyline');
      expect(surroundings.metadata.drawCallBudget).toBe(3);
      expect(surroundings.metadata.towerCount).toBeGreaterThanOrEqual(120);

      // Strict breathing clearance around the 110㎡ pedestal (zero towers intruding into or hugging the residence)
      const cx = mm(compiled.boundsMm.centerX);
      const cz = mm(compiled.boundsMm.centerY);
      const pedHalfW = (mm(compiled.boundsMm.width) + PEDESTAL_DECK_MARGIN_M) * 0.5;
      const pedHalfD = (mm(compiled.boundsMm.depth) + PEDESTAL_DECK_MARGIN_M) * 0.5;
      for (const tower of surroundings.metadata.towerFootprintsM) {
        const outsideX = Math.abs(tower.x - cx) - tower.halfW > pedHalfW + 1.4;
        const outsideZ = Math.abs(tower.z - cz) - tower.halfD > pedHalfD + 1.4;
        expect(
          outsideX || outsideZ,
          `tower at (${tower.x.toFixed(1)}, ${tower.z.toFixed(1)}) must clear 110㎡ pedestal`
        ).toBe(true);
      }

      const towersMesh = surroundings.root.getObjectByName('city_skyline_towers') as THREE.InstancedMesh;
      expect(towersMesh).toBeInstanceOf(THREE.InstancedMesh);
      const towerMat = towersMesh.material as THREE.ShaderMaterial;
      const backdropMat = backdrop.root.material as THREE.ShaderMaterial;

      // 21:18 Night
      const nightSolar = computePhysicalSolarLighting(21.3, 'clear');
      surroundings.update({ solar: nightSolar, theme: 'night', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 2 });
      backdrop.update(nightSolar, cx, cz, 1, 1, 2, surroundings.kind);
      expect(surroundings.root.visible).toBe(true);
      expect(countVisibleDrawCalls([surroundings.root])).toBe(3);
      expect(towerMat.uniforms.uWindowGlow.value).toBeGreaterThan(0.85);
      expect(backdropMat.uniforms.uCityMood.value).toBeCloseTo(1, 3);
      expect(backdropMat.uniforms.uGardenMood.value).toBeCloseTo(0, 3);

      // 17:36 Sunset
      const sunsetSolar = computePhysicalSolarLighting(17.6, 'clear');
      surroundings.update({ solar: sunsetSolar, theme: 'sunset', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 3 });
      const sunsetGlow = towerMat.uniforms.uWindowGlow.value as number;
      const sunsetRim = towerMat.uniforms.uRimStrength.value as number;
      expect(sunsetGlow).toBeGreaterThan(0.15);
      expect(sunsetGlow).toBeLessThan(0.6);
      expect(sunsetRim).toBeGreaterThan(0.4);

      // 11:12 Day (pure pale mist-blue-grey silhouettes, zero lit night windows)
      const daySolar = computePhysicalSolarLighting(11.2, 'clear');
      surroundings.update({ solar: daySolar, theme: 'sunny', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 4 });
      expect(towerMat.uniforms.uWindowGlow.value).toBe(0);
      expect((towerMat.uniforms.uBodyLitColor.value as THREE.Color).b).toBeGreaterThan(0.65);

      // 06:24 Dawn
      const dawnSolar = computePhysicalSolarLighting(6.4, 'clear');
      surroundings.update({ solar: dawnSolar, theme: 'mist', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 5 });
      expect(towerMat.uniforms.uWindowGlow.value).toBeLessThan(0.12);
    } finally {
      surroundings.dispose();
      surroundings.dispose();
      backdrop.dispose();
    }
  });

  it('builds 180㎡ minimalist maquette villa garden with <= 8 draw calls, clear garage driveway, clear 45° hero view, and snow/night lighting', () => {
    const compiled = compileDemo('villa_garage_180');
    const surroundings = createSceneSurroundings(compiled);

    try {
      expect(surroundings.kind).toBe('villa_garden');
      expect(surroundings.metadata.drawCallBudget).toBeLessThanOrEqual(8);
      expect(surroundings.metadata.bollardCount).toBeGreaterThanOrEqual(6);
      expect(surroundings.metadata.bollardCount).toBeLessThanOrEqual(8);
      expect(surroundings.metadata.treeCount).toBeGreaterThanOrEqual(8);

      const houseW = mm(compiled.boundsMm.width);
      const houseD = mm(compiled.boundsMm.depth);
      const pedMinX = -PEDESTAL_DECK_MARGIN_M * 0.5;
      const pedMaxX = houseW + PEDESTAL_DECK_MARGIN_M * 0.5;
      const pedMinZ = -PEDESTAL_DECK_MARGIN_M * 0.5;
      const pedMaxZ = houseD + PEDESTAL_DECK_MARGIN_M * 0.5;

      for (const obs of surroundings.metadata.gardenObstaclesM) {
        // 1. Zero clipping with villa footprint or sandbox pedestal
        const outsidePedestal =
          obs.x + obs.halfW <= pedMinX - 0.1 ||
          obs.x - obs.halfW >= pedMaxX + 0.1 ||
          obs.z + obs.halfD <= pedMinZ - 0.1 ||
          obs.z - obs.halfD >= pedMaxZ + 0.1;
        expect(
          outsidePedestal,
          `${obs.kind} at (${obs.x.toFixed(2)}, ${obs.z.toFixed(2)}) must stay outside villa pedestal`
        ).toBe(true);

        // 2. Strict garage driveway exclusion zone (OP_GARAGE x=0.66..6.56, cars drive out +Z from z=19.7..30+)
        const inDrivewayCorridor =
          obs.x + obs.halfW > -0.35 &&
          obs.x - obs.halfW < 7.35 &&
          obs.z + obs.halfD > 19.4;
        expect(
          inDrivewayCorridor,
          `${obs.kind} at (${obs.x.toFixed(2)}, ${obs.z.toFixed(2)}) must not block garage driveway`
        ).toBe(false);

        // 3. Strict 45° golden hero view frontal sightline guard (no tall obstructions in SE foreground or East glass front)
        if (obs.x > 7.5 && obs.z > 17.5) {
          expect(obs.height, `SE foreground ${obs.kind} must stay low`).toBeLessThanOrEqual(0.52);
        }
        if (obs.x > houseW && obs.x < houseW + 3.6 && obs.z > 5.0 && obs.z < 17.0) {
          expect(obs.height, `East living-window front ${obs.kind} must stay low`).toBeLessThanOrEqual(0.55);
        }
      }

      // 4. Verify draw calls, Morandi low-saturation palette, night bollards, and snow frost response
      const nightSolar = computePhysicalSolarLighting(21.3, 'clear');
      surroundings.update({ solar: nightSolar, theme: 'night', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 1.5 });
      expect(surroundings.root.visible).toBe(true);
      expect(countVisibleDrawCalls([surroundings.root])).toBeLessThanOrEqual(8);

      const canopyMesh = surroundings.root.getObjectByName('villa_garden_tree_canopies') as THREE.InstancedMesh;
      const bollardEmitMesh = surroundings.root.getObjectByName('villa_garden_bollards_emit') as THREE.InstancedMesh;
      expect(canopyMesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(bollardEmitMesh).toBeInstanceOf(THREE.InstancedMesh);
      const canopyMat = canopyMesh.material as THREE.MeshStandardMaterial;
      const bollardEmitMat = bollardEmitMesh.material as THREE.MeshBasicMaterial;
      const nightEmitOpacity = bollardEmitMat.opacity;
      expect(nightEmitOpacity).toBeGreaterThan(0.85);

      // Day 11:12 clear: low-saturation Morandi architectural foliage (never bright neon green)
      const daySolar = computePhysicalSolarLighting(11.2, 'clear');
      surroundings.update({ solar: daySolar, theme: 'sunny', weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 2.0 });
      const dayClearCanopy = canopyMat.color.clone();
      const hsl = { h: 0, s: 0, l: 0 };
      dayClearCanopy.getHSL(hsl);
      expect(hsl.s, 'canopy saturation must remain low-saturation architectural Morandi').toBeLessThan(0.28);
      expect(bollardEmitMat.opacity).toBeLessThan(0.3);

      // Day snow: soft cool frost shift on tree canopies
      const snowSolar = computePhysicalSolarLighting(11.2, 'snow');
      surroundings.update({ solar: snowSolar, theme: 'sunny', weather: 'snow', reveal: 1, alpha: 1, elapsedSec: 3.0 });
      expect(canopyMat.color.b).toBeGreaterThan(dayClearCanopy.b + 0.08);
    } finally {
      surroundings.dispose();
      surroundings.dispose();
    }
  });

  it('completely hides surroundings in 2D mode or heroProgress < 0.16 and smoothly reveals during 2D→3D morph', () => {
    expect(
      computeSurroundingsReveal({
        isHeroScrub: true,
        heroProgress: 0,
        activeViewMode: '2d',
        isMorphRunning: false,
        morphDirection: 'to_3d',
        morphProgress: 0,
      })
    ).toBe(0);
    expect(
      computeSurroundingsReveal({
        isHeroScrub: true,
        heroProgress: 0.15,
        activeViewMode: '2d',
        isMorphRunning: false,
        morphDirection: 'to_3d',
        morphProgress: 0.15,
      })
    ).toBe(0);
    const midHero = computeSurroundingsReveal({
      isHeroScrub: true,
      heroProgress: 0.36,
      activeViewMode: '3d',
      isMorphRunning: false,
      morphDirection: 'to_3d',
      morphProgress: 0.36,
    });
    expect(midHero).toBeGreaterThan(0.2);
    expect(midHero).toBeLessThan(0.8);
    expect(
      computeSurroundingsReveal({
        isHeroScrub: true,
        heroProgress: 1.0,
        activeViewMode: '3d',
        isMorphRunning: false,
        morphDirection: 'to_3d',
        morphProgress: 1,
      })
    ).toBe(1);
    expect(
      computeSurroundingsReveal({
        isHeroScrub: false,
        heroProgress: 1,
        activeViewMode: '2d',
        isMorphRunning: false,
        morphDirection: 'to_2d',
        morphProgress: 1,
      })
    ).toBe(0);

    for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
      const compiled = compileDemo(planId);
      const ctrl = createSceneSurroundings(compiled);
      try {
        ctrl.update({
          solar: computePhysicalSolarLighting(21.3, 'clear'),
          theme: 'night',
          weather: 'clear',
          reveal: 0,
          alpha: 1,
          elapsedSec: 1,
        });
        expect(ctrl.root.visible).toBe(false);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(0);
      } finally {
        ctrl.dispose();
      }
    }
  });

  it('keeps full 180㎡ villa Layer-0 drawCalls <= 248 (hard redline <= 260) across night, day, and sunset with garden active', () => {
    const compiled = compileDemo('villa_garage_180');
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const residenceFx = createPoweredResidenceFxController(compiled, built, fx.root);
    const pedestal = createSandboxPedestal(compiled);
    const backdrop = createAtmosphereBackdrop();
    const shadow = createPedestalShadow();
    const surroundings = createSceneSurroundings(compiled);

    try {
      fitPedestalShadow(shadow, compiled);
      built.setSettledBatchEnabled?.(true);
      const state = deriveSmartHomeState(compiled, 'home');
      const emptyCut = new Set<string>();
      const roots = [
        built.root,
        fx.root,
        residenceFx.root,
        pedestal.root,
        backdrop.root,
        shadow,
        surroundings.root,
      ];

      for (const [hour, theme] of [
        [21.3, 'night'],
        [11.2, 'sunny'],
        [17.6, 'sunset'],
      ] as const) {
        const solar = computePhysicalSolarLighting(hour, 'clear');
        backdrop.update(solar, 7.6, 9.85, 1, 1, 1.0, surroundings.kind);
        surroundings.update({ solar, theme, weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 1.0 });
        fx.update(state, 0.016, 1.0, theme, emptyCut, toBeamContext(hour, 'clear'), true, 'high');
        residenceFx.update(state, 0.016, 1.0);
        const dc = countVisibleDrawCalls(roots);
        expect(dc, `180㎡ ${theme} total Layer-0 drawCalls`).toBeLessThanOrEqual(248);
      }
    } finally {
      surroundings.dispose();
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
