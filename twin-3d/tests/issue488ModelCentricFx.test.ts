import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createPoweredAssetFxRig,
  createSceneInteractionFxOverlay,
  POWERED_ASSET_FX_MAP,
  POWERED_FX_CATEGORIES,
} from '../src/assets/poweredEffects';
import {
  createPoweredFxLifecycleTracker,
  FX_CLICK_PULSE_DURATION_SEC,
  FX_STARTING_DURATION_SEC,
  FX_STOPPING_DURATION_SEC,
} from '../src/assets/poweredEffectsLifecycle';
import {
  createFootprintContourGlowShaderMaterial,
  createPoolCausticsShaderMaterial,
} from '../src/assets/poweredFxShaders';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import type { PoolWaterRig } from '../src/core/poolWaterBuilder';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function collectShaderMaterials(root: THREE.Object3D): THREE.ShaderMaterial[] {
  const out: THREE.ShaderMaterial[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.ShaderMaterial) out.push(m);
      }
    }
  });
  return out;
}

describe('Issue #488: Model-Centric 5-State Interaction FX & Vehicle/Pool Asset Lab', () => {
  it('enforces the unified 5-state lifecycle (idle -> hover -> selected -> click -> starting(0.35-0.45s) -> running -> smooth fade-out)', () => {
    expect(FX_STARTING_DURATION_SEC).toBeGreaterThanOrEqual(0.35);
    expect(FX_STARTING_DURATION_SEC).toBeLessThanOrEqual(0.45);
    expect(FX_STOPPING_DURATION_SEC).toBeGreaterThanOrEqual(0.3);
    expect(FX_CLICK_PULSE_DURATION_SEC).toBeGreaterThanOrEqual(0.4);

    const tracker = createPoweredFxLifecycleTracker();
    expect(tracker.getSnapshot()).toEqual({
      hovered: false,
      selected: false,
      active: false,
      pulseActive: false,
      powerLevel: 0,
      lifecycleState: 'idle',
    });

    // Hover & Selected priority
    tracker.setHovered(true);
    expect(tracker.getSnapshot().lifecycleState).toBe('hover');
    tracker.setSelected(true);
    expect(tracker.getSnapshot().lifecycleState).toBe('selected');

    // Click transient pulse
    tracker.triggerClick();
    expect(tracker.getSnapshot().lifecycleState).toBe('click');
    let step = tracker.step(0.1);
    expect(step.pulseActive).toBe(true);
    expect(step.clickResponse).toBeGreaterThan(0.2);

    // Finish click pulse
    for (let i = 0; i < 6; i++) step = tracker.step(0.1);
    expect(step.pulseActive).toBe(false);
    expect(tracker.getSnapshot().lifecycleState).toBe('selected');

    // Progressive starting ramp over ~0.40s: monotonically increasing powerLevel
    // Also verify repeated per-frame setActive(true) calls do NOT reset ramp progress
    tracker.setSelected(false);
    tracker.setHovered(false);
    tracker.setActive(true);
    const levels: number[] = [];
    for (let i = 0; i < 5; i++) {
      tracker.setActive(true);
      step = tracker.step(0.08); // 0.08, 0.16, 0.24, 0.32, 0.40
      levels.push(step.powerLevel);
      if (i < 4) {
        expect(tracker.getSnapshot().lifecycleState).toBe('starting');
      }
    }
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    }
    expect(levels[0]).toBeGreaterThan(0.05);
    expect(levels[2]).toBeGreaterThan(0.45);
    expect(levels[2]).toBeLessThan(0.95);
    expect(tracker.getSnapshot().lifecycleState).toBe('running');
    expect(tracker.getSnapshot().powerLevel).toBeCloseTo(1, 4);

    // Smooth shutdown ramp over ~0.36s down to 0 (repeated per-frame setActive(false) must still finish cleanly)
    tracker.setActive(false);
    const midOff = tracker.step(0.12);
    expect(midOff.powerLevel).toBeGreaterThan(0.15);
    expect(midOff.powerLevel).toBeLessThan(0.85);
    expect(tracker.isPowerVisible()).toBe(true);
    for (let i = 0; i < 5; i++) {
      tracker.setActive(false);
      tracker.step(0.08);
    }
    expect(tracker.getSnapshot().powerLevel).toBe(0);
    expect(tracker.getSnapshot().lifecycleState).toBe('idle');
    expect(tracker.isPowerVisible()).toBe(false);
  });

  it('upgrades SceneInteractionFxOverlay with fitted hover/selected sculpted base contour glow + anchor breathing ring (zero TorusGeometry / zero Z-fighting)', () => {
    const contourMat = createFootprintContourGlowShaderMaterial({ mode: 1 });
    const causticMat = createPoolCausticsShaderMaterial();
    try {
      expect(contourMat.userData.fxShaderKind).toBe('footprint_contour_glow');
      expect(contourMat.polygonOffset).toBe(true);
      expect(contourMat.depthWrite).toBe(false);
      expect(contourMat.blending).toBe(THREE.AdditiveBlending);
      expect(causticMat.userData.fxShaderKind).toBe('pool_caustics');
      expect(causticMat.polygonOffset).toBe(true);
      expect(causticMat.depthWrite).toBe(false);
    } finally {
      contourMat.dispose();
      causticMat.dispose();
    }

    const scene = new THREE.Scene();
    const overlay = createSceneInteractionFxOverlay(scene);
    const hostGroup = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.4, 4.6), new THREE.MeshBasicMaterial());
    mesh.position.set(2.5, 0.7, -1.2);
    hostGroup.add(mesh);
    scene.add(hostGroup);

    try {
      expect(overlay.getHoverActive()).toBe(false);
      expect(overlay.getSelectedActive()).toBe(false);

      overlay.setSelectedTarget(hostGroup, 0x38bdf8);
      expect(overlay.getSelectedActive()).toBe(true);
      expect(overlay.update(0.016, 0.8)).toBe(true);

      const selGroup = overlay.root.getObjectByName('scene_selected_highlight')!;
      expect(selGroup.visible).toBe(true);
      const selShaders = collectShaderMaterials(selGroup);
      expect(selShaders.some((m) => m.userData.fxShaderKind === 'footprint_contour_glow')).toBe(true);
      expect(selShaders.some((m) => m.userData.fxShaderKind === 'holo_hud_ring')).toBe(true);

      // Zero TorusGeometry or SphereGeometry anywhere in overlay
      overlay.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          expect(obj.geometry).not.toBeInstanceOf(THREE.TorusGeometry);
          expect(obj.geometry).not.toBeInstanceOf(THREE.SphereGeometry);
        }
      });

      overlay.setSelectedTarget(null);
      expect(overlay.getSelectedActive()).toBe(false);
      expect(selGroup.visible).toBe(false);
    } finally {
      overlay.dispose();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });

  it('registers all 4 heavy vehicle/pool assets (16 categories / 47 assets) and drives their bespoke 5-state FX cleanly', () => {
    expect(POWERED_FX_CATEGORIES).toHaveLength(16);
    expect(Object.keys(POWERED_ASSET_FX_MAP).length).toBeGreaterThanOrEqual(46);

    const newIds = ['car_sedan', 'garage_door', 'ev_charger_wallbox', 'swimming_pool'] as const;
    const materials = createWhiteModelMaterials('night');

    try {
      // 1. Tesla Model 3 (car_sedan): welcome headlamp/taillight scan + warm cabin pre-warming + charging flow
      const carDef = getAssetDefinition('car_sedan')!;
      expect(carDef.poweredFx?.category).toBe('ev_vehicle');
      const carModel = carDef.build({ size: carDef.defaultSize, materials, showEdges: true });
      const carHost = new THREE.Group();
      carHost.add(carModel);
      const carRig = createPoweredAssetFxRig(carDef, carDef.defaultSize, {
        bounceTarget: carHost,
        showcaseContext: true,
      });
      try {
        expect(carRig.root.getObjectByName('fx_tesla_headlamp_l')).toBeDefined();
        expect(carRig.root.getObjectByName('fx_tesla_tail_glow')).toBeDefined();
        expect(carRig.root.getObjectByName('fx_tesla_cabin_warmth')).toBeDefined();
        expect(carRig.root.getObjectByName('fx_tesla_charge_arc')).toBeDefined();

        // Click pulse triggers welcome scan even from idle
        carRig.triggerClickPulse();
        expect(carRig.update(0.08, 0.2)).toBe(true);
        expect(carRig.root.getObjectByName('fx_active_layer')!.visible).toBe(true);

        // Running state ramps up charging flow & headlamp cones
        carRig.setActive(true, { mode: 'heat' });
        for (let i = 0; i < 6; i++) carRig.update(0.08, 0.3 + i * 0.08);
        expect(carRig.getState().lifecycleState).toBe('running');
        const headCone = carRig.root.getObjectByName('fx_tesla_headlamp_l') as THREE.Mesh;
        expect((headCone.material as THREE.ShaderMaterial).uniforms.uIntensity.value).toBeGreaterThan(0.5);
        const chargeMesh = carRig.root.getObjectByName('fx_tesla_charge_arc') as THREE.Mesh;
        expect((chargeMesh.material as THREE.ShaderMaterial).uniforms.uIntensity.value).toBeGreaterThan(0.8);
      } finally {
        carRig.dispose();
      }

      // 2. Smart Roller Garage Door (garage_door): 6 slats smoothly roll up on running & close on idle + safety beams
      const garageDef = getAssetDefinition('garage_door')!;
      expect(garageDef.poweredFx?.category).toBe('garage_door');
      const garageModel = garageDef.build({ size: garageDef.defaultSize, materials, showEdges: true });
      const garageHost = new THREE.Group();
      garageHost.add(garageModel);
      const garageRig = createPoweredAssetFxRig(garageDef, garageDef.defaultSize, {
        bounceTarget: garageHost,
        showcaseContext: true,
      });
      try {
        const pivot = garageModel.userData.garagePivot as THREE.Object3D;
        expect(pivot).toBeDefined();
        const slats = pivot.userData.garageSections as THREE.Object3D[];
        expect(slats).toHaveLength(6);
        const closedBottomY = slats[0].position.y;

        garageRig.setActive(true);
        for (let i = 0; i < 12; i++) garageRig.update(0.08, 0.1 + i * 0.08);
        expect(garageRig.getState().lifecycleState).toBe('running');
        expect(slats[0].position.y).toBeGreaterThan(closedBottomY + 0.8);
        expect(garageRig.root.getObjectByName('fx_garage_guide_l')).toBeDefined();

        // Smooth close back to idle
        garageRig.setActive(false);
        for (let i = 0; i < 18; i++) garageRig.update(0.08, 1.2 + i * 0.08);
        expect(slats[0].position.y).toBeCloseTo(closedBottomY, 2);
        expect(garageRig.root.getObjectByName('fx_active_layer')!.visible).toBe(false);
      } finally {
        garageRig.dispose();
      }

      // 3. 11kW EV Charger (ev_charger_wallbox): nozzle breathing ring + 11kW flowing energy beam
      const chargerDef = getAssetDefinition('ev_charger_wallbox')!;
      expect(chargerDef.poweredFx?.category).toBe('ev_charger');
      const chargerModel = chargerDef.build({ size: chargerDef.defaultSize, materials, showEdges: true });
      const chargerHost = new THREE.Group();
      chargerHost.add(chargerModel);
      const chargerRig = createPoweredAssetFxRig(chargerDef, chargerDef.defaultSize, {
        bounceTarget: chargerHost,
        showcaseContext: true,
      });
      try {
        const beamMesh = chargerRig.root.getObjectByName('fx_ev_charger_11kw_beam') as THREE.Mesh;
        expect(beamMesh).toBeDefined();
        expect(chargerRig.root.getObjectByName('fx_ev_charger_status_hud')).toBeDefined();
        expect(chargerRig.root.getObjectByName('fx_ev_charger_nozzle_ring')).toBeDefined();

        chargerRig.setActive(true, { mode: 'boost' });
        for (let i = 0; i < 6; i++) chargerRig.update(0.08, 0.1 + i * 0.08);
        expect((beamMesh.material as THREE.ShaderMaterial).uniforms.uIntensity.value).toBeGreaterThan(1.0);
      } finally {
        chargerRig.dispose();
      }

      // 4. Swimming Pool (swimming_pool): continuous clearcoat water ripple + azure caustics + click ripple wave
      const poolDef = getAssetDefinition('swimming_pool')!;
      expect(poolDef.poweredFx?.category).toBe('swimming_pool');
      const poolModel = poolDef.build({ size: poolDef.defaultSize, materials, showEdges: true });
      const poolHost = new THREE.Group();
      poolHost.add(poolModel);
      const poolRig = createPoweredAssetFxRig(poolDef, poolDef.defaultSize, {
        bounceTarget: poolHost,
        showcaseContext: true,
      });
      try {
        const waterRig = poolModel.userData.poolWaterRig as PoolWaterRig;
        expect(waterRig).toBeDefined();
        const causticMesh = poolRig.root.getObjectByName('fx_pool_underwater_caustics') as THREE.Mesh;
        expect(causticMesh).toBeDefined();
        const causticMat = causticMesh.material as THREE.ShaderMaterial;
        expect(causticMat.userData.fxShaderKind).toBe('pool_caustics');

        // Standby: clearcoat water material stays live (rippleTex animates in browser DOM), active FX layer remains hidden
        poolRig.update(0.08, 1.5);
        expect(waterRig.waterMat.clearcoat).toBeGreaterThanOrEqual(0.9);
        if (waterRig.rippleTex) {
          expect(waterRig.rippleTex.offset.x).toBeGreaterThan(0);
        }
        expect(poolRig.root.getObjectByName('fx_active_layer')!.visible).toBe(false);

        // Click triggers underwater ripple pulse
        poolRig.triggerClickPulse();
        poolRig.update(0.08, 1.7);
        expect(causticMat.uniforms.uPulseStrength.value).toBeGreaterThan(0.5);
        expect(poolRig.root.getObjectByName('fx_active_layer')!.visible).toBe(true);

        // Active running illuminates underwater azure floor lights & caustic web
        poolRig.setActive(true);
        const idleFloorEmissive = waterRig.basinFloorMat.emissiveIntensity;
        for (let i = 0; i < 6; i++) poolRig.update(0.08, 2.0 + i * 0.08);
        expect(causticMat.uniforms.uOpacity.value).toBeGreaterThan(0.75);
        expect(waterRig.basinFloorMat.emissiveIntensity).toBeGreaterThan(idleFloorEmissive);
      } finally {
        poolRig.dispose();
        const ownedMats = poolModel.userData.ownedMaterials as THREE.Material[] | undefined;
        const ownedTex = poolModel.userData.ownedTextures as THREE.Texture[] | undefined;
        ownedMats?.forEach((m) => m.dispose());
        ownedTex?.forEach((t) => t.dispose());
      }

      // Ensure all 4 new IDs are present in POWERED_ASSET_FX_MAP
      for (const id of newIds) {
        expect(POWERED_ASSET_FX_MAP[id]).toBeDefined();
      }
    } finally {
      materials.dispose();
    }
  });

  it('keeps extracted smartEffects3D subsystems (TV cinema, device specials, floor heating, Wi-Fi coverage) functioning cleanly with zero regression', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const fx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });

    try {
      expect(fx.root.getObjectByName('fx_tv_cinema')).toBeDefined();
      expect(fx.root.getObjectByName('fx_device_specials')).toBeDefined();
      expect(fx.root.getObjectByName('fx_floor_heating')).toBeDefined();
      expect(fx.root.getObjectByName('fx_wifi_coverage')).toBeDefined();

      let state = deriveSmartHomeState(compiled, 'home');
      state = {
        ...state,
        floorHeating: state.floorHeating.map((z) => ({ ...z, on: true, targetTemp: 26 })),
      };
      state = applyEeveeCommand(state, { type: 'appliance', id: 'appliance_home_washer', on: true }, compiled);

      const emptyCut = new Set<string>();
      for (let i = 0; i < 6; i++) {
        fx.update(state, 0.08, 1.0 + i * 0.08, 'night', emptyCut, undefined, true);
      }

      expect(fx.root.getObjectByName('fx_tv_cinema')!.visible).toBe(true);
      expect(fx.root.getObjectByName('fx_floor_heating')!.visible).toBe(true);
      expect(fx.root.getObjectByName('fx_wifi_coverage')!.visible).toBe(true);
      expect(fx.root.getObjectByName('fx_washer_home_washer')!.visible).toBe(true);
    } finally {
      fx.dispose();
    }
  });
});
