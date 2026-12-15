import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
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
  PEDESTAL_DECK_MARGIN_M,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController, type SolarBeamContext } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import {
  BACKDROP_STYLES,
  computeBackdropTimeWeights,
  computeDioramaBounds,
  computeSurroundingsReveal,
  createSceneSurroundings,
  defaultBackdropStyleForPlan,
  DIORAMA_GROUND_Y,
  DIORAMA_MIN_DOME_RADIUS_M,
  DIORAMA_MIN_SCALE_RADIUS_M,
  DIORAMA_SCALE_FACTOR,
  parseBackdropStyle,
  resolveSurroundingsKind,
} from '../src/smart/surroundings3D';
import { CLIENT_STANDBY_PLAN_ID } from '../src/viewer/client3dBootPolicy';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function compileDemo(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan ${planId}`);
  return compileFloorPlan(plan, registry);
}

/** 构造用户上传的 350㎡ 不规则 L 形大平层自定义项目，验证全项目 100% 通用自适应包围盒 */
function createCustomIrregularPlan(id: string, widthMm: number, depthMm: number): FloorPlanSpec {
  const w = widthMm;
  const d = depthMm;
  const midX = Math.round(w * 0.58);
  const midY = Math.round(d * 0.55);
  return {
    meta: {
      id,
      name: `自定义大平层 ${Math.round((w * d) / 1_000_000)}㎡`,
      description: '用户上传自定义不规则 L 形大平层测试户型',
      unit: 'mm',
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
    },
    walls: [
      { id: 'w1', start: [0, 0], end: [w, 0], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w2', start: [w, 0], end: [w, midY], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w3', start: [w, midY], end: [midX, midY], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w4', start: [midX, midY], end: [midX, d], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w5', start: [midX, d], end: [0, d], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w6', start: [0, d], end: [0, 0], type: 'exterior', thickness: 240, height: 2800 },
      { id: 'w7', start: [midX, 0], end: [midX, midY], type: 'interior', thickness: 140, height: 2800 },
    ],
    openings: [
      { id: 'o1', wallId: 'w1', type: 'floor_window', offsetAlongWall: 3600, width: 4200, height: 2200, sillHeight: 400 },
      { id: 'o2', wallId: 'w5', type: 'entry_door', offsetAlongWall: 2800, width: 1100, height: 2200, sillHeight: 0 },
    ],
    rooms: [
      {
        id: 'living_grand',
        name: '全景横厅',
        type: 'living',
        polygon: [
          [0, 0],
          [midX, 0],
          [midX, d],
          [0, d],
        ],
      },
      {
        id: 'master_wing',
        name: '主卧套房',
        type: 'bedroom',
        polygon: [
          [midX, 0],
          [w, 0],
          [w, midY],
          [midX, midY],
        ],
      },
    ],
    items: [],
  };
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

describe('Issue #659 (superseding #657 / #642): Universal Procedural GLSL Architectural Electronic Diorama Base', () => {
  it('removes all legacy 360° photo backdrop files so twin-3d is 100% procedural GLSL with zero network image latency', () => {
    const backdropsDir = path.resolve(process.cwd(), 'public/backdrops');
    if (fs.existsSync(backdropsDir)) {
      const remaining = fs.readdirSync(backdropsDir).filter((f) => f.endsWith('.webp') || f === 'CREDITS.md');
      expect(remaining).toEqual([]);
    }
  });

  it('universally adapts diorama scale, center, and flush groundY across 60㎡, 110㎡, 180㎡, and custom 350㎡/500㎡ irregular plans', () => {
    const plan110 = compileDemo('reference_residence_110');
    const plan180 = compileDemo('villa_garage_180');
    const compactPlan = DEMO_FLOOR_PLANS.find(
      (p) => p.meta.id !== 'reference_residence_110' && p.meta.id !== 'villa_garage_180'
    );
    expect(compactPlan).toBeDefined();
    const compiledCompact = compileFloorPlan(compactPlan!, registry);
    const compiledCustom350 = compileFloorPlan(createCustomIrregularPlan('eevee_project_custom_350', 24000, 17000), registry);
    const compiledVilla500 = compileFloorPlan(createCustomIrregularPlan('custom_estate_villa_500', 30000, 22000), registry);

    expect(BACKDROP_STYLES).toEqual(['pure', 'city', 'garden']);
    expect(defaultBackdropStyleForPlan('reference_residence_110')).toBe('city');
    expect(defaultBackdropStyleForPlan('villa_garage_180')).toBe('garden');
    expect(defaultBackdropStyleForPlan(compactPlan!.meta.id)).toBe('city');
    expect(defaultBackdropStyleForPlan('eevee_project_custom_350')).toBe('city');
    expect(defaultBackdropStyleForPlan('custom_estate_villa_500')).toBe('garden');
    expect(defaultBackdropStyleForPlan(CLIENT_STANDBY_PLAN_ID)).toBe('pure');
    expect(defaultBackdropStyleForPlan(null)).toBe('pure');

    expect(resolveSurroundingsKind(plan110)).toBe('city_skyline');
    expect(resolveSurroundingsKind(plan180)).toBe('villa_garden');
    expect(resolveSurroundingsKind(compiledCompact)).toBe('city_skyline');
    expect(resolveSurroundingsKind(compiledCustom350)).toBe('city_skyline');
    expect(resolveSurroundingsKind(compiledVilla500)).toBe('villa_garden');

    // Ground flush at PEDESTAL_BOTTOM_Y - 0.008m with zero floating gap
    expect(DIORAMA_GROUND_Y).toBeCloseTo(PEDESTAL_BOTTOM_Y - 0.008, 4);

    const boundsCompact = computeDioramaBounds(compiledCompact);
    const bounds110 = computeDioramaBounds(plan110);
    const bounds180 = computeDioramaBounds(plan180);
    const bounds350 = computeDioramaBounds(compiledCustom350);
    const bounds500 = computeDioramaBounds(compiledVilla500);

    // Monotonic adaptive scaling: larger floor plans automatically get larger diorama radius and wrapping dome
    expect(bounds110.scaleRadiusM).toBeGreaterThanOrEqual(boundsCompact.scaleRadiusM);
    expect(bounds180.scaleRadiusM).toBeGreaterThan(bounds110.scaleRadiusM);
    expect(bounds350.scaleRadiusM).toBeGreaterThan(bounds180.scaleRadiusM);
    expect(bounds500.scaleRadiusM).toBeGreaterThan(bounds350.scaleRadiusM);

    for (const [compiled, bounds] of [
      [compiledCompact, boundsCompact],
      [plan110, bounds110],
      [plan180, bounds180],
      [compiledCustom350, bounds350],
      [compiledVilla500, bounds500],
    ] as const) {
      expect(bounds.groundY).toBeCloseTo(DIORAMA_GROUND_Y, 4);
      expect(bounds.pedestalWidthM).toBeCloseTo(bounds.houseWidthM + PEDESTAL_DECK_MARGIN_M, 3);
      expect(bounds.pedestalDepthM).toBeCloseTo(bounds.houseDepthM + PEDESTAL_DECK_MARGIN_M, 3);
      expect(bounds.scaleRadiusM).toBeGreaterThanOrEqual(
        Math.max(DIORAMA_MIN_SCALE_RADIUS_M, bounds.pedestalSpanM * DIORAMA_SCALE_FACTOR) - 1e-4
      );
      expect(bounds.domeRadiusM).toBeGreaterThanOrEqual(
        Math.max(DIORAMA_MIN_DOME_RADIUS_M, bounds.scaleRadiusM * 2.4) - 1e-4
      );

      const ctrl = createSceneSurroundings(compiled);
      try {
        expect(ctrl.metadata.drawCallBudget).toBe(1);
        expect(ctrl.metadata.towerCount).toBe(0);
        expect(ctrl.metadata.treeCount).toBe(0);
        expect(ctrl.metadata.bollardCount).toBe(0);
        expect(ctrl.metadata.towerFootprintsM).toHaveLength(0);
        expect(ctrl.metadata.gardenObstaclesM).toHaveLength(0);
        expect(ctrl.metadata.pedestalBounds.scaleRadiusM).toBeCloseTo(bounds.scaleRadiusM, 3);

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

        // City diorama in 3D -> visible with exactly 1 unified procedural draw call
        ctrl.update({
          solar,
          solarHour: 21.3,
          backdropStyle: 'city',
          theme: 'night',
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 1,
        });
        expect(ctrl.root.visible).toBe(true);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(1);

        const dome = ctrl.root.getObjectByName('surround_diorama_dome') as THREE.Mesh;
        expect(dome).toBeInstanceOf(THREE.Mesh);
        expect(dome.position.y).toBeCloseTo(DIORAMA_GROUND_Y, 4);
        const mat = dome.material as THREE.ShaderMaterial;
        expect(mat.uniforms.uGardenMode.value).toBe(0);
        expect(mat.uniforms.uScaleRadius.value).toBeCloseTo(bounds.scaleRadiusM, 3);
        expect(mat.fragmentShader).toContain('evalStudioCyclorama');
        expect(mat.fragmentShader).toContain('evalCityDiorama');
        expect(mat.fragmentShader).toContain('evalGardenDiorama');
        expect(mat.fragmentShader).not.toContain('sampleEquirectSeamless');
        expect(mat.fragmentShader).not.toContain('sampler2D');

        // Garden diorama in 3D -> switches instantaneously without texture fetch
        ctrl.update({
          solar: computePhysicalSolarLighting(11.2, 'clear'),
          solarHour: 11.2,
          backdropStyle: 'garden',
          theme: 'sunny',
          weather: 'clear',
          reveal: 1,
          alpha: 1,
          elapsedSec: 2,
        });
        expect(ctrl.root.visible).toBe(true);
        expect(mat.uniforms.uGardenMode.value).toBe(1);
        expect(mat.uniforms.uDayWeight.value).toBeGreaterThan(0.9);

        // 2D mode (reveal = 0) -> completely hidden, 0 draw calls
        ctrl.update({
          solar,
          solarHour: 21.3,
          backdropStyle: 'garden',
          theme: 'night',
          weather: 'clear',
          reveal: 0,
          alpha: 1,
          elapsedSec: 3,
        });
        expect(ctrl.root.visible).toBe(false);
        expect(countVisibleDrawCalls([ctrl.root])).toBe(0);
      } finally {
        ctrl.dispose();
        ctrl.dispose();
      }
    }
  });

  it('parses backdrop styles and computes continuous day/sunset/night weights cleanly', () => {
    expect(parseBackdropStyle('pure')).toBe('pure');
    expect(parseBackdropStyle('CITY')).toBe('city');
    expect(parseBackdropStyle(' garden ')).toBe('garden');
    expect(parseBackdropStyle('invalid', 'city')).toBe('city');
    expect(parseBackdropStyle(null, 'garden')).toBe('garden');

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
  });

  it('handles eevee:set_backdrop_style protocol and adapts defaults across 110㎡, 180㎡, and custom projects without reload', () => {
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

    const custom350 = createCustomIrregularPlan('eevee_project_user_350', 23000, 16500);
    engine.loadFloorPlan(custom350);
    expect(engine.getSnapshot().backdropStyle).toBe('city');

    // Explicit user override persists across plan changes
    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'pure' });
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.loadFloorPlan(REFERENCE_RESIDENCE_PLAN);
    expect(engine.getSnapshot().backdropStyle).toBe('pure');

    engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'garden' });
    expect(engine.getSnapshot().backdropStyle).toBe('garden');

    engine.dispose();
  });

  it('completely hides diorama base in 2D blueprint mode or heroProgress < 0.16 and reveals smoothly in 3D', () => {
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

  it('keeps full 180㎡ villa Layer-0 drawCalls <= 240 with procedural diorama active (net +0 DC vs pure cyclorama)', () => {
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
        // Unified diorama dome replaces pure sky dome 1-for-1 (net +0 draw calls)
        backdrop.update(solar, 7.6, 9.85, 0, 1, 1.0, 'none');
        surroundings.update({
          solar,
          solarHour: hour,
          backdropStyle: 'garden',
          theme,
          weather: 'clear',
          reveal: 1,
          skyOpacity: 1,
          alpha: 1,
          elapsedSec: 1.0,
          centerX: 7.6,
          centerZ: 9.85,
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
