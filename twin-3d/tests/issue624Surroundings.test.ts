import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { FloorPlanStudioEngine, parseEeveeInboundMessage } from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { createAtmosphereBackdrop } from '../src/smart/atmosphereBackdrop3D';
import { createPedestalShadow, createSandboxPedestal, fitPedestalShadow } from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController, type SolarBeamContext } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import {
  BACKDROP_STYLES,
  computeBackdropTimeWeights,
  computeSurroundingsReveal,
  createSceneSurroundings,
  defaultBackdropStyleForPlan,
  parseBackdropStyle,
  resolveBackdropAssetUrl,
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

describe('Issue #636 (superseding #624): Photographic Grounded Backdrops (0 3D Towers / 0 3D Trees) & Switchable Styles', () => {
  it('replaces floating 3D towers and 3D trees with 0-draw-call controller while preserving default backdrop routing', () => {
    const plan110 = compileDemo('reference_residence_110');
    const plan180 = compileDemo('villa_garage_180');
    const compactPlan = DEMO_FLOOR_PLANS.find(
      (p) => p.meta.id !== 'reference_residence_110' && p.meta.id !== 'villa_garage_180'
    );
    expect(compactPlan).toBeDefined();
    const compiledOther = compileFloorPlan(compactPlan!, registry);

    expect(BACKDROP_STYLES).toEqual(['pure', 'city', 'garden']);
    expect(defaultBackdropStyleForPlan('reference_residence_110')).toBe('city');
    expect(defaultBackdropStyleForPlan('villa_garage_180')).toBe('garden');
    expect(defaultBackdropStyleForPlan(compactPlan!.meta.id)).toBe('pure');

    expect(resolveSurroundingsKind(plan110)).toBe('city_skyline');
    expect(resolveSurroundingsKind(plan180)).toBe('villa_garden');
    expect(resolveSurroundingsKind(compiledOther)).toBe('none');

    // Zero floating 3D towers & zero 3D trees/bushes/bollards on ALL plans
    for (const compiled of [plan110, plan180, compiledOther]) {
      const ctrl = createSceneSurroundings(compiled);
      try {
        expect(ctrl.metadata.drawCallBudget).toBe(0);
        expect(ctrl.metadata.towerCount).toBe(0);
        expect(ctrl.metadata.treeCount).toBe(0);
        expect(ctrl.metadata.bollardCount).toBe(0);
        expect(ctrl.metadata.towerFootprintsM).toHaveLength(0);
        expect(ctrl.metadata.gardenObstaclesM).toHaveLength(0);
        ctrl.update({
          solar: computePhysicalSolarLighting(21.3, 'clear'),
          theme: 'night',
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 1,
        });
        expect(ctrl.root.visible).toBe(false);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(0);
      } finally {
        ctrl.dispose();
        ctrl.dispose();
      }
    }
  });

  it('parses backdrop styles, resolves WebP asset URLs cleanly, and computes smooth day/sunset/night crossfade weights', () => {
    expect(parseBackdropStyle('pure')).toBe('pure');
    expect(parseBackdropStyle('CITY')).toBe('city');
    expect(parseBackdropStyle(' garden ')).toBe('garden');
    expect(parseBackdropStyle('invalid', 'city')).toBe('city');
    expect(parseBackdropStyle(null, 'garden')).toBe('garden');

    expect(resolveBackdropAssetUrl('city', 'day')).toBe('./backdrops/city-day.webp');
    expect(resolveBackdropAssetUrl('city', 'sunset')).toBe('./backdrops/city-sunset.webp');
    expect(resolveBackdropAssetUrl('garden', 'night')).toBe('./backdrops/garden-night.webp');

    // Night (21:18) -> dominant night weight
    const nightW = computeBackdropTimeWeights(21.3, 'night');
    expect(nightW.night).toBeGreaterThan(0.9);
    expect(nightW.day).toBeLessThan(0.05);
    expect(nightW.day + nightW.sunset + nightW.night).toBeCloseTo(1, 3);

    // Midday (11:12) -> dominant day weight
    const dayW = computeBackdropTimeWeights(11.2, 'sunny');
    expect(dayW.day).toBeGreaterThan(0.9);
    expect(dayW.night).toBeLessThan(0.05);
    expect(dayW.day + dayW.sunset + dayW.night).toBeCloseTo(1, 3);

    // Sunset (17:36) -> strong warm sunset blend
    const sunsetW = computeBackdropTimeWeights(17.6, 'sunset');
    expect(sunsetW.sunset).toBeGreaterThan(0.85);
    expect(sunsetW.day + sunsetW.sunset + sunsetW.night).toBeCloseTo(1, 3);
  });

  it('handles eevee:set_backdrop_style protocol and switches backdrops live across 110㎡ and 180㎡ without reload', () => {
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_backdrop_style', style: 'pure' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_backdrop_style', style: 'city' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_backdrop_style', style: 'garden' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_backdrop_style', style: 'forest' }).ok).toBe(false);

    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
    });
    expect(engine.getSnapshot().backdropStyle).toBe('city');

    // Switching demo before user overrides automatically follows plan default
    engine.loadFloorPlan(VILLA_GARAGE_180_PLAN);
    expect(engine.getSnapshot().backdropStyle).toBe('garden');

    // Explicit user backdrop switch locks choice and works for both 110㎡ and 180㎡
    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'pure' });
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.loadFloorPlan(REFERENCE_RESIDENCE_PLAN);
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'garden' });
    expect(engine.getSnapshot().backdropStyle).toBe('garden');

    engine.dispose();
  });

  it('completely hides photographic backdrops in 2D blueprint mode or heroProgress < 0.16 and reveals smoothly in 3D', () => {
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
  });

  it('keeps full 180㎡ villa Layer-0 drawCalls strictly <= 240 (0 surroundings overhead) across night, day, and sunset', () => {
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
        backdrop.update(solar, 7.6, 9.85, 1, 1, 1.0, 'none');
        surroundings.update({ solar, theme, weather: 'clear', reveal: 1, alpha: 1, elapsedSec: 1.0 });
        fx.update(state, 0.016, 1.0, theme, emptyCut, toBeamContext(hour, 'clear'), true, 'high');
        residenceFx.update(state, 0.016, 1.0);
        const dc = countVisibleDrawCalls(roots);
        expect(countVisibleDrawCalls([surroundings.root])).toBe(0);
        expect(dc, `180㎡ ${theme} total Layer-0 drawCalls`).toBeLessThanOrEqual(240);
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
