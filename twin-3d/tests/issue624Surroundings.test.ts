import * as fs from 'node:fs';
import * as path from 'node:path';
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
import {
  createPedestalShadow,
  createSandboxPedestal,
  fitPedestalShadow,
  PEDESTAL_BOTTOM_Y,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController, type SolarBeamContext } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import {
  BACKDROP_STYLES,
  computeBackdropTimeWeights,
  computeGroundedProjectionParams,
  computeSurroundHorizonElevRad,
  computeSurroundingsReveal,
  createSceneSurroundings,
  defaultBackdropStyleForPlan,
  GROUNDED_EYE_LEVEL_RADIUS_M,
  GROUNDED_PANORAMA_CALIBRATION,
  PANORAMA_DOME_RADIUS_M,
  PANORAMA_GROUND_Y,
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

describe('Issue #642 (superseding #636 / #624): 3D 360° Surround Panorama Dome + Grounded Fog Disk (0 3D Trees / 0 Floating Towers)', () => {
  it('builds a 2-draw-call 360° surround dome + grounded disk flush with PEDESTAL_BOTTOM_Y, with 0 towers and 0 trees', () => {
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

    // Ground disk flush below PEDESTAL_BOTTOM_Y with zero Z-fighting gap (8mm below pedestal bottom)
    expect(PANORAMA_DOME_RADIUS_M).toBeGreaterThanOrEqual(110);
    expect(PANORAMA_GROUND_Y).toBeCloseTo(PEDESTAL_BOTTOM_Y - 0.008, 4);

    // Zero floating 3D towers & zero 3D trees/hedges/walls/bollards on ALL plans
    for (const compiled of [plan110, plan180, compiledOther]) {
      const ctrl = createSceneSurroundings(compiled);
      try {
        expect(ctrl.metadata.drawCallBudget).toBe(1);
        expect(ctrl.metadata.towerCount).toBe(0);
        expect(ctrl.metadata.treeCount).toBe(0);
        expect(ctrl.metadata.bollardCount).toBe(0);
        expect(ctrl.metadata.towerFootprintsM).toHaveLength(0);
        expect(ctrl.metadata.gardenObstaclesM).toHaveLength(0);

        const solar = computePhysicalSolarLighting(21.3, 'clear');

        // Pure mode -> completely hidden, 0 draw calls
        ctrl.update({
          solar,
          solarHour: 21.3,
          backdropStyle: 'pure',
          theme: 'night',
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 1,
        });
        expect(ctrl.root.visible).toBe(false);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(0);

        // City / Garden in 3D -> visible with exactly 1 unified draw call (360° dome + analytic fog ground)
        ctrl.update({
          solar,
          solarHour: 21.3,
          backdropStyle: 'city',
          theme: 'night',
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 1,
          cameraPitchRad: -0.64,
        });
        expect(ctrl.root.visible).toBe(true);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(1);

        const dome = ctrl.root.getObjectByName('surround_panorama_dome_360') as THREE.Mesh;
        expect(dome).toBeInstanceOf(THREE.Mesh);
        expect(dome.position.y).toBeCloseTo(PANORAMA_GROUND_Y, 4);

        // 2D mode (reveal = 0) -> completely hidden, 0 draw calls
        ctrl.update({
          solar,
          solarHour: 21.3,
          backdropStyle: 'garden',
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
        ctrl.dispose();
      }
    }
  });

  it('parses backdrop styles, resolves WebP asset URLs, computes day/sunset/night weights and adaptive horizon elevation', () => {
    expect(parseBackdropStyle('pure')).toBe('pure');
    expect(parseBackdropStyle('CITY')).toBe('city');
    expect(parseBackdropStyle(' garden ')).toBe('garden');
    expect(parseBackdropStyle('invalid', 'city')).toBe('city');
    expect(parseBackdropStyle(null, 'garden')).toBe('garden');

    expect(resolveBackdropAssetUrl('city', 'day')).toBe('./backdrops/city-day.webp');
    expect(resolveBackdropAssetUrl('city', 'sunset')).toBe('./backdrops/city-sunset.webp');
    expect(resolveBackdropAssetUrl('garden', 'night')).toBe('./backdrops/garden-night.webp');

    const nightW = computeBackdropTimeWeights(21.3, 'night');
    expect(nightW.night).toBeGreaterThan(0.9);
    expect(nightW.day).toBeLessThan(0.05);
    expect(nightW.day + nightW.sunset + nightW.night).toBeCloseTo(1, 3);

    const dayW = computeBackdropTimeWeights(11.2, 'sunny');
    expect(dayW.day).toBeGreaterThan(0.9);
    expect(dayW.night).toBeLessThan(0.05);
    expect(dayW.day + dayW.sunset + dayW.night).toBeCloseTo(1, 3);

    const sunsetW = computeBackdropTimeWeights(17.6, 'sunset');
    expect(sunsetW.sunset).toBeGreaterThan(0.85);
    expect(sunsetW.day + sunsetW.sunset + sunsetW.night).toBeCloseTo(1, 3);

    // Eye-level orbit keeps horizon flush at 0 rad; hero isometric angle gently anchors horizon behind walls
    expect(computeSurroundHorizonElevRad(0)).toBeCloseTo(0, 4);
    const heroElev = computeSurroundHorizonElevRad(-0.64);
    expect(heroElev).toBeLessThan(-0.45);
    expect(heroElev).toBeGreaterThan(-0.60);

    // Issue #657: GroundedSkybox projection keeps flat Euclidean floor at all pitches,
    // converges to eye-level horizon (0 rad, skyVerticalScale = 1) at low pitch,
    // and frames a straight horizontal skyline behind the house at 3/4 isometric pitch (-0.64 rad)
    const eyeProj = computeGroundedProjectionParams({
      cameraPitchRad: -0.04,
      houseScale: 1,
      baseVirtualHeightM: 4.8,
      baseSkyVerticalScale: 1.65,
      baseSkyBaseElevRad: 0.025,
    });
    expect(eyeProj.heroBlend).toBeCloseTo(0, 4);
    expect(eyeProj.horizonShiftRad).toBeCloseTo(0, 4);
    expect(eyeProj.skyVerticalScale).toBeCloseTo(1, 4);
    expect(eyeProj.horizonRadiusM).toBeGreaterThanOrEqual(GROUNDED_EYE_LEVEL_RADIUS_M);

    const heroProj = computeGroundedProjectionParams({
      cameraPitchRad: -0.64,
      houseScale: 1,
      baseVirtualHeightM: 4.8,
      baseSkyVerticalScale: 1.65,
      baseSkyBaseElevRad: 0.025,
    });
    expect(heroProj.heroBlend).toBeCloseTo(1, 4);
    expect(heroProj.horizonShiftRad).toBeLessThan(-0.45);
    expect(heroProj.virtualHeightM).toBeCloseTo(4.8, 2);
    expect(heroProj.skyVerticalScale).toBeCloseTo(1.65, 2);
  });

  it('ships all 6 Poly Haven CC0 2:1 equirectangular WebP panoramas + CREDITS.md within size budget and uses true 360° seamless shader (#657)', () => {
    const backdropsDir = path.resolve(process.cwd(), 'public/backdrops');
    const expectedFiles = [
      'city-day.webp',
      'city-sunset.webp',
      'city-night.webp',
      'garden-day.webp',
      'garden-sunset.webp',
      'garden-night.webp',
    ] as const;

    let totalBytes = 0;
    for (const file of expectedFiles) {
      const fullPath = path.join(backdropsDir, file);
      expect(fs.existsSync(fullPath), `${file} must exist`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size, `${file} should be HD 2.5K WebP (> 120 KB)`).toBeGreaterThan(120 * 1024);
      expect(stat.size, `${file} should stay compact (< 500 KB)`).toBeLessThan(500 * 1024);
      totalBytes += stat.size;
    }
    expect(totalBytes, 'All 6 CC0 panoramas combined must be <= 1.85 MiB').toBeLessThanOrEqual(1.85 * 1024 * 1024);

    const creditsPath = path.join(backdropsDir, 'CREDITS.md');
    expect(fs.existsSync(creditsPath)).toBe(true);
    const credits = fs.readFileSync(creditsPath, 'utf8');
    expect(credits).toContain('Poly Haven');
    expect(credits).toContain('CC0');
    for (const assetId of [
      'canary_wharf',
      'shanghai_riverside',
      'shanghai_bund',
      'limpopo_golf_course',
      'sunset_fairway',
      'moonlit_golf',
    ]) {
      expect(credits).toContain(assetId);
    }

    // Verify true 360° GroundedSkybox shader uniforms (no legacy mirror-repeat uMirror)
    const plan110 = compileDemo('reference_residence_110');
    const ctrl = createSceneSurroundings(plan110);
    try {
      const dome = ctrl.root.getObjectByName('surround_panorama_dome_360') as THREE.Mesh;
      const mat = dome.material as THREE.ShaderMaterial;
      expect(mat.fragmentShader).toContain('sampleEquirectSeamless');
      expect(mat.fragmentShader).not.toContain('uMirror');
      expect(mat.uniforms.uYawDay.value).toBeCloseTo(GROUNDED_PANORAMA_CALIBRATION.city.day.yawOffsetRad, 4);
      expect(mat.uniforms.uYawNight.value).toBeCloseTo(GROUNDED_PANORAMA_CALIBRATION.city.night.yawOffsetRad, 4);
      expect((mat.uniforms.uPanoNight.value as THREE.Texture).wrapS).toBe(THREE.RepeatWrapping);
      expect((mat.uniforms.uPanoNight.value as THREE.Texture).wrapT).toBe(THREE.ClampToEdgeWrapping);
    } finally {
      ctrl.dispose();
    }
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

    engine.loadFloorPlan(VILLA_GARAGE_180_PLAN);
    expect(engine.getSnapshot().backdropStyle).toBe('garden');

    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'pure' });
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.loadFloorPlan(REFERENCE_RESIDENCE_PLAN);
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'garden' });
    expect(engine.getSnapshot().backdropStyle).toBe('garden');

    engine.dispose();
  });

  it('completely hides 3D surround panorama in 2D blueprint mode or heroProgress < 0.16 and reveals smoothly in 3D', () => {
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

  it('keeps full 180㎡ villa Layer-0 drawCalls <= 242 with 3D 360° surround active (net +1 vs pure sky dome)', () => {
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
        // When 3D surround panorama is fully revealed, pure sky dome fades out (opacity = 0 -> hidden)
        backdrop.update(solar, 7.6, 9.85, 0, 1, 1.0, 'none');
        surroundings.update({
          solar,
          solarHour: hour,
          backdropStyle: 'garden',
          theme,
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 1.0,
          centerX: 7.6,
          centerZ: 9.85,
          cameraPitchRad: -0.64,
        });
        fx.update(state, 0.016, 1.0, theme, emptyCut, toBeamContext(hour, 'clear'), true, 'high');
        residenceFx.update(state, 0.016, 1.0);
        const dc = countVisibleDrawCalls(roots);
        expect(countVisibleDrawCalls([surroundings.root])).toBe(1);
        expect(countVisibleDrawCalls([backdrop.root])).toBe(0);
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
