import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createPoweredAssetFxRig,
  createPoweredResidenceFxController,
  createSceneInteractionFxOverlay,
  POWERED_ASSET_FX_MAP,
  POWERED_FX_CATEGORIES,
} from '../src/assets/poweredEffects';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

describe('Asset-Level Powered Device 3-State FX System (#386)', () => {
  it('binds poweredFx metadata across all 12 powered device categories with zero orphan references and zero ordinary sockets', () => {
    expect(POWERED_FX_CATEGORIES).toHaveLength(12);

    // Every mapped asset ID must exist in ALL_ASSETS and carry attached poweredFx metadata
    for (const [assetId, expectedSpec] of Object.entries(POWERED_ASSET_FX_MAP)) {
      const def = getAssetDefinition(assetId);
      expect(def, `POWERED_ASSET_FX_MAP contains orphan asset id: ${assetId}`).toBeDefined();
      expect(def!.poweredFx).toEqual(expectedSpec);
      expect(assetId.startsWith('socket_')).toBe(false);
    }

    // Every single one of the 12 categories must have its showcaseAssetId registered & covered
    const coveredCategories = new Set(
      ALL_ASSETS.filter((a) => a.poweredFx).map((a) => a.poweredFx!.category)
    );
    for (const cat of POWERED_FX_CATEGORIES) {
      expect(coveredCategories.has(cat.id), `Missing category ${cat.id}`).toBe(true);
      const showcaseAsset = getAssetDefinition(cat.showcaseAssetId);
      expect(showcaseAsset, `Missing showcase asset ${cat.showcaseAssetId}`).toBeDefined();
      expect(showcaseAsset!.poweredFx?.category).toBe(cat.id);
    }

    // Ordinary sockets must not carry poweredFx
    const sockets = ALL_ASSETS.filter((a) => a.id.startsWith('socket_'));
    expect(sockets.length).toBeGreaterThan(0);
    for (const sock of sockets) {
      expect(sock.poweredFx).toBeUndefined();
    }
  });

  it('drives hover outline+halo, click shockwave+flash+elastic bounce, and active running FX cleanly across all 12 categories', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      for (const cat of POWERED_FX_CATEGORIES) {
        const asset = getAssetDefinition(cat.showcaseAssetId)!;
        const modelGroup = asset.build({
          size: asset.defaultSize,
          materials,
          showEdges: true,
        });
        const rig = createPoweredAssetFxRig(asset, asset.defaultSize, {
          bounceTarget: modelGroup,
          showcaseContext: true,
        });

        try {
          // Initial state: clean standby
          expect(rig.getState()).toEqual({ hovered: false, active: false, pulseActive: false });
          const hoverLayer = rig.root.getObjectByName('fx_hover_layer')!;
          const pulseLayer = rig.root.getObjectByName('fx_click_pulse_layer')!;
          const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
          expect(hoverLayer.visible).toBe(false);
          expect(pulseLayer.visible).toBe(false);
          expect(activeLayer.visible).toBe(false);

          // 1. Hover state: clearly visible & resets with zero residue
          rig.setHovered(true);
          expect(hoverLayer.visible).toBe(true);
          expect(rig.update(0.016, 0.2)).toBe(true);
          rig.setHovered(false);
          expect(hoverLayer.visible).toBe(false);

          // 2. Click feedback state: shockwave + flash + elastic bounce -> restores exact scale(1,1,1)
          rig.triggerClickPulse();
          expect(pulseLayer.visible).toBe(true);
          expect(rig.getState().pulseActive).toBe(true);
          rig.update(0.06, 0.3);
          expect(modelGroup.scale.x).not.toBeCloseTo(1, 3);
          // Finish pulse lifecycle (~0.5s)
          for (let step = 0; step < 12; step++) {
            rig.update(0.05, 0.35 + step * 0.05);
          }
          expect(rig.getState().pulseActive).toBe(false);
          expect(pulseLayer.visible).toBe(false);
          expect(modelGroup.scale.x).toBeCloseTo(1, 4);
          expect(modelGroup.scale.y).toBeCloseTo(1, 4);
          expect(modelGroup.scale.z).toBeCloseTo(1, 4);

          // 3. Active running state: visible + animates + cleanly shuts down on standby
          rig.setActive(true, { mode: cat.id === 'hvac_ac' ? 'heat' : 'boost' });
          expect(activeLayer.visible).toBe(true);
          expect(activeLayer.children.length).toBeGreaterThanOrEqual(2);
          expect(rig.update(0.032, 1.2)).toBe(true);
          rig.setActive(false);
          expect(activeLayer.visible).toBe(false);
        } finally {
          rig.dispose();
        }
      }
    } finally {
      materials.dispose();
    }
  });

  it('manages scene-wide hover highlight and click pulse shockwaves cleanly without leaking scale or objects', () => {
    const scene = new THREE.Scene();
    const overlay = createSceneInteractionFxOverlay(scene);
    const hostGroup = new THREE.Group();
    hostGroup.userData = { selectableType: 'item', itemId: 'demo_purifier' };
    const bodyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.65, 0.32),
      new THREE.MeshBasicMaterial()
    );
    bodyMesh.position.y = 0.325;
    hostGroup.add(bodyMesh);
    scene.add(hostGroup);

    try {
      expect(overlay.getHoverActive()).toBe(false);
      overlay.setHoverTarget(hostGroup, 0x10b981);
      expect(overlay.getHoverActive()).toBe(true);
      expect(overlay.update(0.016, 0.25)).toBe(true);
      overlay.setHoverTarget(null);
      expect(overlay.getHoverActive()).toBe(false);

      overlay.triggerClickPulse(hostGroup, 0x10b981);
      expect(overlay.getActivePulseCount()).toBe(1);
      overlay.update(0.06, 0.35);
      expect(hostGroup.scale.x).not.toBeCloseTo(1, 3);
      for (let i = 0; i < 12; i++) {
        overlay.update(0.05, 0.4 + i * 0.05);
      }
      expect(overlay.getActivePulseCount()).toBe(0);
      expect(hostGroup.scale.x).toBeCloseTo(1, 4);
      expect(overlay.update(0.016, 2.0)).toBe(false);
    } finally {
      overlay.dispose();
      bodyMesh.geometry.dispose();
      (bodyMesh.material as THREE.Material).dispose();
    }
  });

  it('mounts PoweredResidenceFxController onto reference_residence_110 and toggles appliance running FX cleanly', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const resFx = createPoweredResidenceFxController(compiled, built);

    try {
      expect(resFx.root.children.length).toBeGreaterThanOrEqual(7);
      const homeState = deriveSmartHomeState(compiled, 'home');
      const withWasherAndHood = applyEeveeCommand(
        applyEeveeCommand(
          homeState,
          { type: 'appliance', id: 'appliance_home_washer', on: true },
          compiled
        ),
        { type: 'appliance', id: 'appliance_kit_hood', on: true, mode: 'boost' },
        compiled
      );
      expect(resFx.update(withWasherAndHood, 0.032, 1.0)).toBe(true);

      const washerRig = resFx.root.getObjectByName('powered_fx_washer_dryer');
      const hoodRig = resFx.root.getObjectByName('powered_fx_range_hood');
      const purifierRig = resFx.root.getObjectByName('powered_fx_air_purifier');
      expect(washerRig?.getObjectByName('fx_active_layer')?.visible).toBe(true);
      expect(hoodRig?.getObjectByName('fx_active_layer')?.visible).toBe(true);
      expect(purifierRig?.getObjectByName('fx_active_layer')?.visible).toBe(true);

      // Away mode shuts down all running FX cleanly
      const awayState = applyEeveeCommand(withWasherAndHood, { type: 'scene', sceneId: 'away' }, compiled);
      resFx.update(awayState, 0.032, 2.0);
      expect(washerRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
      expect(hoodRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
      expect(purifierRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
    } finally {
      resFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('supports reversible direct-click state & 3D FX toggling for fridge, tv, bathroom fixtures, and network nodes (#408)', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const resFx = createPoweredResidenceFxController(compiled, built);

    try {
      let state = deriveSmartHomeState(compiled, 'home');
      expect(state.appliances.find((a) => a.itemId === 'kit_fridge')).toMatchObject({
        kind: 'fridge_double',
        on: true,
        mode: 'auto',
      });
      expect(state.tvs.find((t) => t.itemId === 'living_tv_wall')?.on).toBe(true);
      expect(state.appliances.find((a) => a.itemId === 'pbath_shower')).toMatchObject({
        kind: 'shower_set',
        on: false,
      });
      expect(state.appliances.find((a) => a.itemId === 'pbath_toilet')).toMatchObject({
        kind: 'toilet_standard',
        on: false,
      });
      expect(state.appliances.find((a) => a.itemId === 'mep_living_wifi_router')).toMatchObject({
        kind: 'network_node',
        on: false,
      });

      resFx.update(state, 0.032, 1.0);
      let snap = resFx.getSnapshot();
      expect(snap.kit_fridge?.activeLayerVisible).toBe(true);
      expect(snap.living_tv_wall?.activeLayerVisible).toBe(true);
      expect(snap.pbath_shower?.activeLayerVisible).toBe(false);
      expect(snap.pbath_toilet?.activeLayerVisible).toBe(false);
      expect(snap.mep_living_wifi_router?.activeLayerVisible).toBe(false);

      // Verify Layer 2 hit proxies exist for shower and router without adding Layer 0 draw calls
      const showerProxy = resFx.root.getObjectByName('hit_proxy_pbath_shower');
      const routerProxy = resFx.root.getObjectByName('hit_proxy_mep_living_wifi_router');
      expect(showerProxy).toBeDefined();
      expect(routerProxy).toBeDefined();
      expect(showerProxy!.layers.isEnabled(0)).toBe(false);
      expect(showerProxy!.layers.isEnabled(2)).toBe(true);
      expect(routerProxy!.layers.isEnabled(0)).toBe(false);
      expect(routerProxy!.layers.isEnabled(2)).toBe(true);

      // Toggle all 4 categories
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_kit_fridge', on: false, mode: 'quiet' },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'tv', id: 'tv_living_tv_wall', on: false },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_pbath_shower', on: true },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_pbath_toilet', on: true },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_mep_living_wifi_router', on: true, mode: 'boost' },
        compiled
      );

      resFx.update(state, 0.032, 2.0);
      snap = resFx.getSnapshot();
      expect(snap.kit_fridge?.activeLayerVisible).toBe(false);
      expect(snap.living_tv_wall?.activeLayerVisible).toBe(false);
      expect(snap.pbath_shower?.activeLayerVisible).toBe(true);
      expect(snap.pbath_toilet?.activeLayerVisible).toBe(true);
      expect(snap.mep_living_wifi_router?.activeLayerVisible).toBe(true);

      // Reversible toggle back
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_kit_fridge', on: true, mode: 'boost' },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'tv', id: 'tv_living_tv_wall', on: true },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_pbath_shower', on: false },
        compiled
      );
      state = applyEeveeCommand(
        state,
        { type: 'appliance', id: 'appliance_mep_living_wifi_router', on: false, mode: 'quiet' },
        compiled
      );

      resFx.update(state, 0.032, 3.0);
      snap = resFx.getSnapshot();
      expect(snap.kit_fridge?.activeLayerVisible).toBe(true);
      expect(snap.living_tv_wall?.activeLayerVisible).toBe(true);
      expect(snap.pbath_shower?.activeLayerVisible).toBe(false);
      expect(snap.mep_living_wifi_router?.activeLayerVisible).toBe(false);
    } finally {
      resFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
