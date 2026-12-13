import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig, createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { WIFI_PANEL_HALF_ANGLE, wifiRadiusM } from '../src/assets/poweredEffectsWifiCoverage';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { resolveEeveeDeviceSpec } from '../src/eevee/deviceSpec';
import { compileEeveeProjectToFloorPlan } from '../src/eevee/pointMapCompiler';
import { getZonePreset } from '../src/presets';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState, SMART_SCENE_PRESETS } from '../src/smart/smartHomeEngine';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };
const reference = compileFloorPlan(DEMO_FLOOR_PLANS[0], registry);

describe('#542 camera privacy, network visibility and sensor optics', () => {
  it('keeps camera privacy and individual AP switches across all scene changes', () => {
    const home = deriveSmartHomeState(reference, 'home');
    const router = home.appliances.find(item => item.itemId === 'mep_living_wifi_router')!;
    const asleep = applyEeveeCommand(home, { type: 'security.camera', id: 'cam_living', on: false }, reference);
    const offline = applyEeveeCommand(asleep, { type: 'appliance', id: router.id, on: false }, reference);
    for (const scene of SMART_SCENE_PRESETS) {
      const defaults = deriveSmartHomeState(reference, scene.id);
      expect(defaults.security.cameras.map(camera => camera.on)).toEqual([true, true]);
      expect(defaults.appliances.filter(item => item.kind === 'network_node' && item.on)).toHaveLength(7);
      const switched = applySmartScene(offline, scene.id, reference);
      expect(switched.security.cameras.map(camera => camera.on)).toEqual([true, false]);
      expect(switched.appliances.find(item => item.id === router.id)?.on).toBe(false);
    }
  });

  it('honors project radii and suppresses all network layers without changing device power', () => {
    const { plan } = compileEeveeProjectToFloorPlan({
      projectId: 'network',
      projectName: '网络联调',
      areas: [{ id: 'living', name: '客厅', areaType: 'living', x: 0, y: 0, width: 800, height: 600 }],
      sheet: { id: 'sheet', name: '一层', width: 800, height: 600, mmPerUnit: 10 },
      points: ['ac-router', 'ceiling-ap', 'ap-node', 'gateway', 'camera', 'ceiling-ap'].map((deviceType, index) => ({
        id: `point${index}`, code: `P${index}`, deviceType, cx: 100 + index * 100, cy: 100, areaId: 'living',
        ...(index === 5 ? { coverageRadiusMm: 3100 } : {}),
      })),
      shell: { walls: [{ id: 'north', type: 'exterior', start: [0, 0], end: [8000, 0] }], openings: [] },
    });
    const compiled = compileFloorPlan(plan, registry);
    const sources = compiled.resolvedItems.filter(item => item.asset.id.startsWith('wifi_'));
    expect(sources.map(wifiRadiusM)).toEqual([8.2, 7.5, 5.4, 3.1]);
    expect(THREE.MathUtils.radToDeg(WIFI_PANEL_HALF_ANGLE)).toBeCloseTo(89);
    const state = deriveSmartHomeState(compiled, 'away');
    expect(state.appliances.filter(item => item.kind === 'network_node' && item.on)).toHaveLength(5);
    expect(state.security.cameras.map(camera => camera.on)).toEqual([true]);
    const effects = createSmartEffectsController(compiled);
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const residence = createPoweredResidenceFxController(compiled, built, effects.root);
    try {
      const layers = ['fx_wifi_coverage', 'fx_wifi_hardware_leds', 'fx_wifi_hardware_halos']
        .map(name => effects.root.getObjectByName(name)!);
      const gateway = compiled.resolvedItems.find(item => item.asset.id === 'smart_gateway')!;
      for (const visible of [true, false, true]) {
        effects.update(state, 0.016, 1, 'night', new Set(), undefined, visible);
        residence.update(state, 0.016, 1);
        expect(layers.every(layer => layer.visible === visible)).toBe(true);
        expect(layers[0].children).toHaveLength(visible ? 4 : 0);
        expect(residence.getSnapshot()[gateway.spec.id].active).toBe(visible);
        expect(state.appliances.every(item => item.on)).toBe(true);
      }
      const offline = applyEeveeCommand(state, { type: 'appliance', id: `appliance_${sources[0].spec.id}`, on: false }, compiled);
      effects.update(offline, 0.016, 2, 'sunny', new Set(), undefined, true);
      expect(layers[0].children.map(node => node.visible)).toEqual([false, true, true, true]);
    } finally {
      residence.dispose();
      effects.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('keeps the lab and room effects local to their sensor and clears them after reset', () => {
    const effects = createSmartEffectsController(reference);
    const home = deriveSmartHomeState(reference, 'home');
    const smoke = applyEeveeCommand(home, { type: 'security.hazard', id: 'smoke_kitchen', triggered: true }, reference);
    const both = applyEeveeCommand(smoke, { type: 'security.hazard', id: 'leak_kitchen', triggered: true }, reference);
    try {
      effects.update(both, 0.016, 1, 'night', new Set());
      const detector = effects.getDeviceObject('hazard', 'smoke_kitchen')!;
      const leak = effects.getDeviceObject('hazard', 'leak_kitchen')!;
      const wisps = detector.getObjectByName('fx_smoke_wisps')!;
      const ring = detector.getObjectByName('fx_smoke_warning')!;
      const film = leak.getObjectByName('fx_water_film')!;
      expect(new THREE.Box3().setFromObject(wisps).min.y).toBeGreaterThan(1.25);
      expect(new THREE.Box3().setFromObject(ring).getSize(new THREE.Vector3()).x).toBeLessThan(2);
      expect(new THREE.Box3().setFromObject(film).max.y).toBeLessThan(0.02);
      for (const group of [detector, leak]) expect(group.getObjectByProperty('isPointLight', true)).toBeUndefined();
      for (const deviceType of ['smoke_sensor', 'gas_sensor', 'water_leak_sensor']) {
        const asset = getAssetDefinition(resolveEeveeDeviceSpec(deviceType).assetId)!;
        const rig = createPoweredAssetFxRig(asset);
        try {
          rig.setActive(true, { immediate: true });
          rig.update(0.016, 1);
          expect(rig.root.getObjectByName(deviceType === 'water_leak_sensor' ? film.name : wisps.name)?.visible).toBe(true);
        } finally {
          rig.dispose();
        }
      }
      expect([wisps, ring, film].every(mesh => mesh.visible)).toBe(true);
      for (let frame = 0; frame < 30; frame++) effects.update(home, 0.06, 2 + frame * 0.06, 'night', new Set());
      expect([wisps, ring, film].some(mesh => mesh.visible)).toBe(false);
    } finally {
      effects.dispose();
    }
  });
});
