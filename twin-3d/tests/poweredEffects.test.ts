import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  createPoweredAssetFxRig,
  createPoweredResidenceFxController,
  createSceneInteractionFxOverlay,
  POWERED_ASSET_FX_MAP,
  POWERED_FX_CATEGORIES,
} from '../src/assets/poweredEffects';
import {
  buildCrossedRibbonGeometry,
  buildHoloCornerBracketsGeometry,
  buildMusicEqBarsGeometry,
  buildRisingThermalWispsGeometry,
  createCameraFovScanShaderMaterial,
  createHoloHudRingShaderMaterial,
  createHoloScreenScanShaderMaterial,
  createLaserStreamShaderMaterial,
  createMicroStardustShaderMaterial,
  createMusicEqBarsShaderMaterial,
  createScreenLuminousShaderMaterial,
  createSmartLockIconShaderMaterial,
  createSoftVolumetricConeShaderMaterial,
  createThermalConvectionShaderMaterial,
  createWifiSignalArcShaderMaterial,
  OPTICAL_PALETTES,
  type PoweredFxShaderKind,
} from '../src/assets/poweredFxShaders';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function collectRenderableMaterials(root: THREE.Object3D): THREE.Material[] {
  const mats: THREE.Material[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      const m = obj.material;
      if (Array.isArray(m)) mats.push(...m);
      else if (m) mats.push(m);
    }
  });
  return mats;
}

describe('Asset-Level Powered Device 5-State FX System (#386 / #415 / #488 Model-Centric FX)', () => {
  it('binds poweredFx metadata across all 16 powered device categories with zero orphan references and zero ordinary sockets', () => {
    expect(POWERED_FX_CATEGORIES).toHaveLength(16);
    expect(Object.keys(POWERED_ASSET_FX_MAP)).toHaveLength(47);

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

  it('builds custom GLSL ShaderMaterials cleanly in headless Node and covers all optical shader kinds with zero TorusGeometry/SphereGeometry', () => {
    // Direct shader factory verification (headless-safe, additive, transparent, depthWrite=false)
    const factories = [
      createLaserStreamShaderMaterial(),
      createHoloHudRingShaderMaterial(),
      createMicroStardustShaderMaterial(),
      createSoftVolumetricConeShaderMaterial(),
      createHoloScreenScanShaderMaterial(),
      createScreenLuminousShaderMaterial(),
      createWifiSignalArcShaderMaterial(),
      createCameraFovScanShaderMaterial(),
      createSmartLockIconShaderMaterial(),
      createMusicEqBarsShaderMaterial(),
      createThermalConvectionShaderMaterial(),
    ];
    try {
      for (const sm of factories) {
        expect(sm).toBeInstanceOf(THREE.ShaderMaterial);
        expect(sm.transparent).toBe(true);
        expect(sm.depthWrite).toBe(false);
        expect(sm.blending).toBe(THREE.AdditiveBlending);
        expect(sm.vertexShader.length).toBeGreaterThan(40);
        expect(sm.fragmentShader.length).toBeGreaterThan(80);
      }

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.2, -0.1, 0.4),
        new THREE.Vector3(0.3, -0.4, 0.9),
      ]);
      const ribbonGeo = buildCrossedRibbonGeometry(curve, 0.02, 20);
      expect(ribbonGeo.getAttribute('position').count).toBe((20 + 1) * 2 * 2);
      expect(ribbonGeo.index?.count).toBe(20 * 6 * 2);
      ribbonGeo.dispose();

      const bracketsGeo = buildHoloCornerBracketsGeometry(0.6, 0.8, 0.6);
      // 8 corners × 3 segments × 2 endpoints = 48 vertices
      expect(bracketsGeo.getAttribute('position').count).toBe(48);
      bracketsGeo.dispose();

      const eqGeo = buildMusicEqBarsGeometry(7, 0.18, 0.16, 0.013);
      // 7 bars × 2 crossed strips × 4 verts = 56 vertices
      expect(eqGeo.getAttribute('position').count).toBe(56);
      expect(eqGeo.getAttribute('aBarFrac').count).toBe(56);
      eqGeo.dispose();

      const thermalGeo = buildRisingThermalWispsGeometry(
        [{ x: 1, yBase: 0.05, z: 2, height: 0.42, phase: 0.25 }],
        0.055,
        12
      );
      expect(thermalGeo.getAttribute('position').count).toBe((12 + 1) * 2 * 2);
      thermalGeo.dispose();
    } finally {
      for (const sm of factories) sm.dispose();
    }

    // Verify all 42 powered assets use custom GLSL ShaderMaterial with ZERO TorusGeometry and ZERO SphereGeometry
    const seenKinds = new Set<PoweredFxShaderKind>();
    for (const assetId of Object.keys(POWERED_ASSET_FX_MAP)) {
      const asset = getAssetDefinition(assetId)!;
      const rig = createPoweredAssetFxRig(asset, asset.defaultSize, { showcaseContext: true });
      try {
        let shaderMatCount = 0;
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.geometry, `${assetId} must not use TorusGeometry`).not.toBeInstanceOf(
              THREE.TorusGeometry
            );
            expect(obj.geometry, `${assetId} must not use SphereGeometry`).not.toBeInstanceOf(
              THREE.SphereGeometry
            );
          }
          if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
            const mat = obj.material;
            if (mat instanceof THREE.ShaderMaterial) {
              shaderMatCount += 1;
              expect(mat.transparent).toBe(true);
              expect(mat.depthWrite).toBe(false);
              expect(mat.blending).toBe(THREE.AdditiveBlending);
              const kind = mat.userData.fxShaderKind as PoweredFxShaderKind | undefined;
              if (kind) seenKinds.add(kind);
            }
          }
        });
        expect(shaderMatCount, `${assetId} must use custom GLSL ShaderMaterials`).toBeGreaterThanOrEqual(3);
      } finally {
        rig.dispose();
      }
    }

    expect(seenKinds.has('laser_stream')).toBe(true);
    expect(seenKinds.has('holo_hud_ring')).toBe(true);
    expect(seenKinds.has('micro_stardust')).toBe(true);
    expect(seenKinds.has('soft_volumetric_cone')).toBe(true);
    expect(seenKinds.has('screen_luminous')).toBe(true);
    expect(seenKinds.has('wifi_signal_arc')).toBe(true);
    expect(seenKinds.has('camera_fov_scan')).toBe(true);
    expect(seenKinds.has('smart_lock_icon')).toBe(true);
    expect(seenKinds.has('music_eq_bars')).toBe(true);
  });

  it('disposes all tracked GLSL ShaderMaterials and BufferGeometries cleanly when rig.dispose() is called', () => {
    const asset = getAssetDefinition('ac_wall_indoor')!;
    const rig = createPoweredAssetFxRig(asset, asset.defaultSize, { showcaseContext: true });

    const shaderMats = collectRenderableMaterials(rig.root).filter(
      (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
    );
    const uniqueMats = [...new Set(shaderMats)];
    expect(uniqueMats.length).toBeGreaterThanOrEqual(8);

    const uniqueGeos = new Set<THREE.BufferGeometry>();
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
        uniqueGeos.add(obj.geometry);
      }
    });
    expect(uniqueGeos.size).toBeGreaterThanOrEqual(8);

    const matSpies = uniqueMats.map((m) => vi.spyOn(m, 'dispose'));
    const geoSpies = [...uniqueGeos].map((g) => vi.spyOn(g, 'dispose'));

    rig.dispose();

    for (const spy of matSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
    for (const spy of geoSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it('drives hover contour+brackets, selected anchor ring, click GLSL shockwave + restrained bounce, and smooth starting->running shader FX across all 16 categories', () => {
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
          expect(rig.getState()).toEqual({
            hovered: false,
            selected: false,
            active: false,
            pulseActive: false,
            powerLevel: 0,
            lifecycleState: 'idle',
          });
          const hoverLayer = rig.root.getObjectByName('fx_hover_layer')!;
          const selectedLayer = rig.root.getObjectByName('fx_selected_layer')!;
          const pulseLayer = rig.root.getObjectByName('fx_click_pulse_layer')!;
          const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
          expect(hoverLayer.visible).toBe(false);
          expect(selectedLayer.visible).toBe(false);
          expect(pulseLayer.visible).toBe(false);
          expect(activeLayer.visible).toBe(false);

          // Hover layer contains 8-corner brackets (48 vertices) + GLSL fitted contour glow
          const hoverLines = hoverLayer.children.find(
            (c): c is THREE.LineSegments => c instanceof THREE.LineSegments
          );
          expect(hoverLines).toBeDefined();
          expect(hoverLines!.geometry.getAttribute('position').count).toBe(48);
          const hoverShaders = collectRenderableMaterials(hoverLayer).filter(
            (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
          );
          expect(hoverShaders.length).toBeGreaterThanOrEqual(1);

          // 1. Hover state: clearly visible & resets with zero residue
          rig.setHovered(true);
          expect(hoverLayer.visible).toBe(true);
          expect(rig.getState().lifecycleState).toBe('hover');
          expect(rig.update(0.016, 0.42)).toBe(true);
          expect(hoverShaders[0].uniforms.uTime.value).toBeCloseTo(0.42, 4);
          rig.setHovered(false);
          expect(hoverLayer.visible).toBe(false);

          // 1b. Selected state: sculpted double-contour base ring + anchor breathing ring
          rig.setSelected(true);
          expect(selectedLayer.visible).toBe(true);
          expect(rig.getState().lifecycleState).toBe('selected');
          expect(rig.update(0.016, 0.5)).toBe(true);
          rig.setSelected(false);
          expect(selectedLayer.visible).toBe(false);

          // 2. Click feedback state: GLSL shockwave + restrained elastic bounce -> restores exact scale(1,1,1)
          const pulseShaders = collectRenderableMaterials(pulseLayer).filter(
            (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
          );
          expect(pulseShaders.length).toBeGreaterThanOrEqual(1);
          rig.triggerClickPulse();
          expect(pulseLayer.visible).toBe(true);
          expect(rig.getState().pulseActive).toBe(true);
          let maxScale = 1;
          for (let step = 0; step < 26; step++) {
            rig.update(0.02, 0.3 + step * 0.02);
            maxScale = Math.max(maxScale, modelGroup.scale.x);
          }
          expect(maxScale).toBeGreaterThan(1.005);
          expect(maxScale).toBeLessThanOrEqual(1.035);
          // Finish pulse lifecycle cleanly
          for (let step = 0; step < 8; step++) {
            rig.update(0.05, 0.9 + step * 0.05);
          }
          expect(rig.getState().pulseActive).toBe(false);
          expect(pulseLayer.visible).toBe(false);
          expect(modelGroup.scale.x).toBeCloseTo(1, 4);
          expect(modelGroup.scale.y).toBeCloseTo(1, 4);
          expect(modelGroup.scale.z).toBeCloseTo(1, 4);

          // 3. Active starting (~0.40s) -> running state + smooth 0.36s fade-out to idle
          const activeShaders = collectRenderableMaterials(activeLayer).filter(
            (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
          );
          const minActiveCount = cat.id === 'smart_panel' ? 1 : 2;
          expect(activeShaders.length, `${cat.id} active shader count`).toBeGreaterThanOrEqual(minActiveCount);

          rig.setActive(true, { mode: cat.id === 'hvac_ac' ? 'heat' : 'boost' });
          expect(activeLayer.visible).toBe(true);
          expect(activeLayer.children.length).toBeGreaterThanOrEqual(minActiveCount);
          expect(rig.update(0.08, 1.25)).toBe(true);
          expect(rig.getState().lifecycleState).toBe('starting');
          expect(rig.getState().powerLevel).toBeGreaterThan(0);
          expect(rig.getState().powerLevel).toBeLessThan(1);
          expect(activeShaders[0].uniforms.uTime.value).toBeGreaterThan(0);

          // Complete 0.40s progressive startup into steady running
          for (let step = 0; step < 6; step++) {
            rig.update(0.08, 1.35 + step * 0.08);
          }
          expect(rig.getState().lifecycleState).toBe('running');
          expect(rig.getState().powerLevel).toBeCloseTo(1, 3);

          if (cat.id === 'hvac_ac') {
            expect(activeShaders[0].uniforms.uHaloColor.value.getHex()).toBe(OPTICAL_PALETTES.warm.halo);
            rig.setActive(true, { mode: 'cool' });
            rig.update(0.032, 1.9);
            expect(activeShaders[0].uniforms.uHaloColor.value.getHex()).toBe(OPTICAL_PALETTES.cool.halo);
          }

          // Smooth shutdown (~0.36s decay back to clean idle, zero residue)
          rig.setActive(false);
          rig.update(0.08, 2.0);
          expect(rig.getState().powerLevel).toBeGreaterThan(0);
          expect(rig.getState().powerLevel).toBeLessThan(1);
          for (let step = 0; step < 8; step++) {
            rig.update(0.08, 2.1 + step * 0.08);
          }
          expect(rig.getState().powerLevel).toBe(0);
          expect(rig.getState().lifecycleState).toBe('idle');
          expect(activeLayer.visible).toBe(false);
        } finally {
          rig.dispose();
        }
      }
    } finally {
      materials.dispose();
    }
  });

  it('manages scene-wide hover brackets+radar and GLSL click pulse shockwaves cleanly without TorusGeometry or leaked scale', () => {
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
      overlay.setHoverTarget(hostGroup, 0x22e5a8);
      expect(overlay.getHoverActive()).toBe(true);
      expect(overlay.update(0.016, 0.25)).toBe(true);

      // Zero TorusGeometry in scene interaction overlay
      overlay.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          expect(obj.geometry).not.toBeInstanceOf(THREE.TorusGeometry);
        }
      });

      overlay.setHoverTarget(null);
      expect(overlay.getHoverActive()).toBe(false);

      overlay.triggerClickPulse(hostGroup, 0x22e5a8);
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

      // Away mode smoothly decays all running FX over ~0.36s down to clean standby
      const awayState = applyEeveeCommand(withWasherAndHood, { type: 'scene', sceneId: 'away' }, compiled);
      for (let i = 0; i < 6; i++) {
        resFx.update(awayState, 0.08, 2.0 + i * 0.08);
      }
      expect(washerRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
      expect(hoodRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
      expect(purifierRig?.getObjectByName('fx_active_layer')?.visible).toBe(false);
    } finally {
      resFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('supports reversible direct-click state & 3D FX toggling for fridge, tv, bathroom fixtures, and network nodes (#408 / #416 + #415 GLSL boost)', () => {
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

      for (let i = 0; i < 6; i++) {
        resFx.update(state, 0.08, 2.0 + i * 0.08);
      }
      snap = resFx.getSnapshot();
      expect(snap.kit_fridge?.activeLayerVisible).toBe(false);
      expect(snap.living_tv_wall?.activeLayerVisible).toBe(false);
      expect(snap.pbath_shower?.activeLayerVisible).toBe(true);
      expect(snap.pbath_toilet?.activeLayerVisible).toBe(true);
      expect(snap.mep_living_wifi_router?.activeLayerVisible).toBe(true);

      // Verify router boost mode drives GLSL ShaderMaterial intensity & speed up cleanly
      const routerRigObj = resFx.root.getObjectByName('powered_fx_wifi_ac_router')!;
      const routerShaders = collectRenderableMaterials(routerRigObj).filter(
        (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
      );
      expect(routerShaders.length).toBeGreaterThanOrEqual(2);
      expect(routerShaders[0].uniforms.uIntensity.value).toBeGreaterThan(1.7);

      // Reversible toggle back (including fridge boost mode driving GLSL intensity up)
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

      for (let i = 0; i < 6; i++) {
        resFx.update(state, 0.08, 3.0 + i * 0.08);
      }
      snap = resFx.getSnapshot();
      expect(snap.kit_fridge?.activeLayerVisible).toBe(true);
      expect(snap.living_tv_wall?.activeLayerVisible).toBe(true);
      expect(snap.pbath_shower?.activeLayerVisible).toBe(false);
      expect(snap.mep_living_wifi_router?.activeLayerVisible).toBe(false);

      const fridgeRigObj = resFx.root.getObjectByName('powered_fx_fridge_double')!;
      const fridgeShaders = collectRenderableMaterials(fridgeRigObj).filter(
        (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
      );
      expect(fridgeShaders.length).toBeGreaterThanOrEqual(5);
      expect(fridgeShaders[0].uniforms.uIntensity.value).toBeGreaterThan(1.6);
    } finally {
      resFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('enforces real physical semantics per device: pure tunable light colors, camera FOV scan, padlock unlock icon, speaker music EQ, and clutter-free washer/purifier/screens', () => {
    // 1. Smart lights: ZERO holo_hud_ring radar/ticks, pure soft_volumetric_cone light beam/aperture/pool with tunable color temperature cycling
    const lightAssetIds = Object.keys(POWERED_ASSET_FX_MAP).filter(
      (id) => id.includes('light') || id.includes('lamp') || id.includes('spotlight') || id.includes('downlight')
    );
    expect(lightAssetIds.length).toBeGreaterThanOrEqual(8);
    for (const lightId of lightAssetIds) {
      const def = getAssetDefinition(lightId)!;
      const rig = createPoweredAssetFxRig(def, def.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const activeShaders = collectRenderableMaterials(activeLayer).filter(
          (m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial
        );
        expect(activeShaders.length).toBe(3);
        for (const sm of activeShaders) {
          expect(sm.userData.fxShaderKind, `${lightId} must use pure light shader, never radar rings`).toBe(
            'soft_volumetric_cone'
          );
        }
        rig.setActive(true);
        rig.update(0.016, 0.2);
        const warmHex = activeShaders[0].uniforms.uColorA.value.getHex();
        rig.update(0.016, 8.5);
        const shiftedHex = activeShaders[0].uniforms.uColorA.value.getHex();
        expect(shiftedHex, `${lightId} smoothly cycles tunable color temperature in showcase`).not.toBe(
          warmHex
        );
      } finally {
        rig.dispose();
      }
    }

    // 2. Smart camera: forward-projecting FOV area scan light sheet with left-right patrol sweep
    {
      const camAsset = getAssetDefinition('smart_camera')!;
      const rig = createPoweredAssetFxRig(camAsset, camAsset.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const panPivot = activeLayer.getObjectByName('fx_camera_fov_pan_pivot')!;
        const fovSheet = activeLayer.getObjectByName('fx_camera_fov_sheet') as THREE.Mesh;
        expect(panPivot).toBeDefined();
        expect(fovSheet).toBeDefined();
        expect((fovSheet.material as THREE.ShaderMaterial).userData.fxShaderKind).toBe('camera_fov_scan');
        // Geometry strictly projects forward (+Z >= 0), never behind wall
        const posAttr = fovSheet.geometry.getAttribute('position');
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < posAttr.count; i++) {
          minZ = Math.min(minZ, posAttr.getZ(i));
          maxZ = Math.max(maxZ, posAttr.getZ(i));
        }
        expect(minZ).toBeGreaterThanOrEqual(-1e-4);
        expect(maxZ).toBeGreaterThan(0.9);

        rig.setActive(true);
        rig.update(0.016, 0.2);
        const yawA = panPivot.rotation.y;
        rig.update(0.016, 2.5);
        const yawB = panPivot.rotation.y;
        expect(Math.abs(yawA - yawB)).toBeGreaterThan(0.05);
      } finally {
        rig.dispose();
      }
    }

    // 3. Smart lock: crisp floating padlock unlock icon animation (zero holo_screen_scan)
    {
      const lockAsset = getAssetDefinition('smart_lock_hardware')!;
      const rig = createPoweredAssetFxRig(lockAsset, lockAsset.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const iconMesh = activeLayer.getObjectByName('fx_smart_lock_icon') as THREE.Mesh;
        expect(iconMesh).toBeDefined();
        const iconMat = iconMesh.material as THREE.ShaderMaterial;
        expect(iconMat.userData.fxShaderKind).toBe('smart_lock_icon');
        const kinds = collectRenderableMaterials(activeLayer)
          .filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial)
          .map((m) => m.userData.fxShaderKind);
        expect(kinds).not.toContain('holo_screen_scan');
        rig.setActive(true);
        rig.update(0.016, 1.4);
        expect(iconMat.uniforms.uTime.value).toBeCloseTo(1.4, 4);
      } finally {
        rig.dispose();
      }
    }

    // 4. Smart speaker: 3D music EQ bars + symmetric soundwave ripples, ZERO floating humidifier stardust
    {
      const spkAsset = getAssetDefinition('smart_speaker')!;
      const rig = createPoweredAssetFxRig(spkAsset, spkAsset.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const eqMesh = activeLayer.getObjectByName('fx_speaker_music_eq') as THREE.Mesh;
        const waveMesh = activeLayer.getObjectByName('fx_speaker_soundwave') as THREE.Mesh;
        expect(eqMesh).toBeDefined();
        expect(waveMesh).toBeDefined();
        expect((eqMesh.material as THREE.ShaderMaterial).userData.fxShaderKind).toBe('music_eq_bars');
        expect((waveMesh.material as THREE.ShaderMaterial).uniforms.uSweepArc.value).toBe(0);
        const kinds = collectRenderableMaterials(activeLayer)
          .filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial)
          .map((m) => m.userData.fxShaderKind);
        expect(kinds).not.toContain('micro_stardust');
      } finally {
        rig.dispose();
      }
    }

    // 5. Screens (10" panel / 4" panel / TV): luminous screen surface without harsh border wireframes
    //    Smart panels (10"/4"/standard) must have ZERO outer halo meshes and stay strictly inside physical bezel bounds
    for (const screenId of ['smart_panel_10', 'smart_panel_4', 'smart_control_panel', 'tv_wall']) {
      const def = getAssetDefinition(screenId)!;
      const rig = createPoweredAssetFxRig(def, def.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const kinds = collectRenderableMaterials(activeLayer)
          .filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial)
          .map((m) => m.userData.fxShaderKind);
        expect(kinds).toContain('screen_luminous');
        expect(kinds).not.toContain('holo_screen_scan');
        expect(kinds).not.toContain('micro_stardust');
        if (screenId !== 'tv_wall') {
          expect(kinds, `${screenId} must have zero outer halo/fog shaders`).toEqual(['screen_luminous']);
          expect(activeLayer.children.length).toBe(1);
          const scrMesh = activeLayer.getObjectByName('fx_panel_luminous_screen') as THREE.Mesh;
          expect(scrMesh).toBeDefined();
          scrMesh.geometry.computeBoundingBox();
          const box = scrMesh.geometry.boundingBox!;
          const halfW = (def.defaultSize.width / 1000) * 0.5;
          const halfH = (def.defaultSize.height / 1000) * 0.5;
          expect(Math.abs(scrMesh.position.x + box.min.x)).toBeLessThan(halfW);
          expect(Math.abs(scrMesh.position.x + box.max.x)).toBeLessThan(halfW);
          expect(scrMesh.position.y + box.max.y).toBeLessThan(halfH);
          expect(scrMesh.position.y + box.min.y).toBeGreaterThan(-halfH);
        }
      } finally {
        rig.dispose();
      }
    }

    // 6. Washer & Air Purifier: redundant outer dashed tick rings removed (tickCount === 0)
    for (const cleanId of ['washer_dryer', 'air_purifier', 'toilet_standard']) {
      const def = getAssetDefinition(cleanId)!;
      const rig = createPoweredAssetFxRig(def, def.defaultSize, { showcaseContext: true });
      try {
        const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
        const ringMats = collectRenderableMaterials(activeLayer).filter(
          (m): m is THREE.ShaderMaterial =>
            m instanceof THREE.ShaderMaterial && m.userData.fxShaderKind === 'holo_hud_ring'
        );
        expect(ringMats.length).toBeGreaterThanOrEqual(1);
        for (const rm of ringMats) {
          expect(rm.uniforms.uTickCount.value, `${cleanId} should have zero outer ticks`).toBe(0);
        }
      } finally {
        rig.dispose();
      }
    }
  });

  it('renders rising thermal convection wisps & warm thermal dust (0.05m-0.55m) when floor heating X-ray is on, hides with 0 residue when off, and disposes cleanly', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const noCutWalls = new Set<string>();

    try {
      const fhGroup = fx.root.getObjectByName('fx_floor_heating')!;
      expect(fhGroup).toBeDefined();

      const thermalWispMeshes: THREE.Mesh[] = [];
      const thermalDustClouds: THREE.Points[] = [];
      fhGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.name.startsWith('thermal_wisps_')) {
          thermalWispMeshes.push(obj);
        } else if (obj instanceof THREE.Points && obj.name.startsWith('thermal_dust_')) {
          thermalDustClouds.push(obj);
        }
      });

      expect(thermalWispMeshes.length).toBeGreaterThanOrEqual(4);
      expect(thermalDustClouds.length).toBeGreaterThanOrEqual(4);

      // Verify restrained vertical envelope (0.05m <= height above room floor <= 0.55m) and custom GLSL ShaderMaterial
      const floorElevByZoneId = new Map(
        compiled.spec.rooms.map((r) => [`fh_${r.id}`, (r.floorElevationMm ?? 0) / 1000])
      );
      for (const wm of thermalWispMeshes) {
        const sm = wm.material as THREE.ShaderMaterial;
        expect(sm).toBeInstanceOf(THREE.ShaderMaterial);
        expect(sm.userData.fxShaderKind).toBe('thermal_convection');
        expect(sm.depthWrite).toBe(false);
        const zoneId = wm.name.replace(/^thermal_wisps_/, '');
        const floorBaseM = floorElevByZoneId.get(zoneId) ?? 0;
        const pos = wm.geometry.getAttribute('position');
        let minRelY = Infinity;
        let maxRelY = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          const relY = pos.getY(i) - floorBaseM;
          minRelY = Math.min(minRelY, relY);
          maxRelY = Math.max(maxRelY, relY);
        }
        expect(minRelY).toBeGreaterThanOrEqual(0.049);
        expect(maxRelY).toBeLessThanOrEqual(0.551);
      }

      // Turn floor heating pipe X-ray ON -> wisps & dust become visible and animate
      const baseState = deriveSmartHomeState(compiled, 'home');
      const xrayOnState = { ...baseState, floorHeatingPipeVisible: true };
      for (let i = 0; i < 16; i++) {
        fx.update(xrayOnState, 0.1, 1.0 + i * 0.1, 'night', noCutWalls);
      }
      for (const wm of thermalWispMeshes) {
        expect(wm.visible).toBe(true);
        const sm = wm.material as THREE.ShaderMaterial;
        expect(sm.uniforms.uOpacity.value).toBeGreaterThan(0.25);
        expect(sm.uniforms.uTime.value).toBeGreaterThan(1.5);
      }
      for (const dp of thermalDustClouds) {
        expect(dp.visible).toBe(true);
        const sm = dp.material as THREE.ShaderMaterial;
        expect(sm.uniforms.uOpacity.value).toBeGreaterThan(0.25);
      }

      // Turn floor heating pipe X-ray OFF (and all heating zones off) -> 0 residue
      const xrayOffState = {
        ...baseState,
        floorHeatingPipeVisible: false,
        floorHeating: baseState.floorHeating.map((z) => ({ ...z, on: false })),
      };
      for (let i = 0; i < 40; i++) {
        fx.update(xrayOffState, 0.12, 3.0 + i * 0.12, 'night', noCutWalls);
      }
      for (const wm of thermalWispMeshes) {
        expect(wm.visible).toBe(false);
      }
      for (const dp of thermalDustClouds) {
        expect(dp.visible).toBe(false);
      }

      // Verify clean GPU disposal of all thermal ShaderMaterials & BufferGeometries
      const matSpies = [
        ...thermalWispMeshes.map((m) => vi.spyOn(m.material as THREE.Material, 'dispose')),
        ...thermalDustClouds.map((p) => vi.spyOn(p.material as THREE.Material, 'dispose')),
      ];
      const geoSpies = [
        ...thermalWispMeshes.map((m) => vi.spyOn(m.geometry, 'dispose')),
        ...thermalDustClouds.map((p) => vi.spyOn(p.geometry, 'dispose')),
      ];
      fx.dispose();
      for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      fx.dispose();
    }
  });

  it('plays smart lock unlock animation strictly once per explicit trigger and stays 100% frozen (delta === 0) for >= 12s afterwards (#415 r3)', () => {
    const lockAsset = getAssetDefinition('smart_lock_hardware')!;
    const rig = createPoweredAssetFxRig(lockAsset, lockAsset.defaultSize, { showcaseContext: true });

    try {
      const activeLayer = rig.root.getObjectByName('fx_active_layer')!;
      const iconMesh = activeLayer.getObjectByName('fx_smart_lock_icon') as THREE.Mesh;
      const haloMesh = activeLayer.getObjectByName('fx_smart_lock_halo') as THREE.Mesh;
      const doorPivot = activeLayer.getObjectByName('fx_smart_lock_door_pivot')!;
      const iconMat = iconMesh.material as THREE.ShaderMaterial;
      const haloMat = haloMesh.material as THREE.ShaderMaterial;

      const sampleLockState = () => ({
        shackleLift: iconMat.uniforms.uShackleLift.value as number,
        shackleAngle: iconMat.uniforms.uShackleAngle.value as number,
        waveOpacity: iconMat.uniforms.uWaveOpacity.value as number,
        waveProgress: iconMat.uniforms.uWaveProgress.value as number,
        unlockColorMix: iconMat.uniforms.uUnlockColorMix.value as number,
        haloTime: haloMat.uniforms.uTime.value as number,
        doorYaw: doorPivot.rotation.y,
      });

      // Trigger 1: active false -> true starts one-shot ~1.8s unlock playback
      let elapsed = 0;
      rig.setActive(true);
      let maxLift = 0;
      let maxAngle = 0;
      let maxWaveOpacity = 0;
      for (let i = 0; i < 20; i++) {
        elapsed += 0.1;
        rig.update(0.1, elapsed);
        const s = sampleLockState();
        maxLift = Math.max(maxLift, s.shackleLift);
        maxAngle = Math.max(maxAngle, s.shackleAngle);
        maxWaveOpacity = Math.max(maxWaveOpacity, s.waveOpacity);
      }
      expect(maxLift).toBeGreaterThan(0.8);
      expect(maxAngle).toBeGreaterThan(0.3);
      expect(maxWaveOpacity).toBeGreaterThan(0.3);

      // After 2.0s (> 1.8s), cleanly settled into static resting state
      const settled = sampleLockState();
      expect(settled.shackleLift).toBe(0);
      expect(settled.shackleAngle).toBe(0);
      expect(settled.waveOpacity).toBe(0);
      expect(settled.unlockColorMix).toBe(0);

      // Advance continuously for 12.0s (> 10s): strictly ZERO delta across every frame!
      for (let step = 0; step < 120; step++) {
        elapsed += 0.1;
        const stillAnimating = rig.update(0.1, elapsed);
        expect(stillAnimating).toBe(false);
        const cur = sampleLockState();
        expect(cur.shackleLift - settled.shackleLift).toBe(0);
        expect(cur.shackleAngle - settled.shackleAngle).toBe(0);
        expect(cur.waveOpacity - settled.waveOpacity).toBe(0);
        expect(cur.waveProgress - settled.waveProgress).toBe(0);
        expect(cur.unlockColorMix - settled.unlockColorMix).toBe(0);
        expect(cur.haloTime - settled.haloTime).toBe(0);
        expect(cur.doorYaw - settled.doorYaw).toBe(0);
      }

      // Repeated setActive(true) while already active must NOT re-trigger unlock
      rig.setActive(true);
      elapsed += 0.1;
      rig.update(0.1, elapsed);
      expect(sampleLockState().shackleLift).toBe(0);

      // Trigger 2: explicit triggerClickPulse() replays the one-shot animation once, then freezes >= 12s again
      rig.triggerClickPulse();
      let clickMaxLift = 0;
      let clickMaxWave = 0;
      for (let i = 0; i < 20; i++) {
        elapsed += 0.1;
        rig.update(0.1, elapsed);
        const s = sampleLockState();
        clickMaxLift = Math.max(clickMaxLift, s.shackleLift);
        clickMaxWave = Math.max(clickMaxWave, s.waveOpacity);
      }
      expect(clickMaxLift).toBeGreaterThan(0.8);
      expect(clickMaxWave).toBeGreaterThan(0.3);

      const settled2 = sampleLockState();
      expect(settled2.shackleLift).toBe(0);
      expect(settled2.shackleAngle).toBe(0);
      expect(settled2.waveOpacity).toBe(0);

      for (let step = 0; step < 120; step++) {
        elapsed += 0.1;
        expect(rig.update(0.1, elapsed)).toBe(false);
        const cur = sampleLockState();
        expect(cur.shackleLift - settled2.shackleLift).toBe(0);
        expect(cur.shackleAngle - settled2.shackleAngle).toBe(0);
        expect(cur.waveOpacity - settled2.waveOpacity).toBe(0);
      }
    } finally {
      rig.dispose();
    }
  });

  it('aligns washer drum rings to real washer_dryer.glb center (462.2mm) and Balmuda air_purifier top ring flush at 639.7mm (<0.5mm gap, zero clip/overhang) (#415 r3 / #423)', () => {
    // 1. Asset-level rigs
    const washerAsset = getAssetDefinition('washer_dryer')!;
    const washerRig = createPoweredAssetFxRig(washerAsset, washerAsset.defaultSize, {
      showcaseContext: true,
    });
    const purifierAsset = getAssetDefinition('air_purifier')!;
    const purifierRig = createPoweredAssetFxRig(purifierAsset, purifierAsset.defaultSize, {
      showcaseContext: true,
    });

    // 2. Residence-level smartEffects3D rigs
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const smartFx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });

    try {
      // Washer asset rig: centered at 462.2mm (<= 5mm tolerance)
      const outerHud = washerRig.root.getObjectByName('fx_washer_outer_hud') as THREE.Mesh;
      const innerHud = washerRig.root.getObjectByName('fx_washer_inner_hud') as THREE.Mesh;
      expect(outerHud).toBeDefined();
      expect(innerHud).toBeDefined();
      expect(Math.abs(outerHud.position.y * 1000 - 462.2)).toBeLessThanOrEqual(5);
      expect(Math.abs(innerHud.position.y * 1000 - 462.2)).toBeLessThanOrEqual(5);

      // Washer residence smartEffects3D rig: also centered at 462.2mm (<= 5mm tolerance)
      const resWasherGroup = smartFx.root.getObjectByName('fx_washer_home_washer')!;
      const resWasherHalo = resWasherGroup.getObjectByName('fx_washer_halo_home_washer') as THREE.Mesh;
      const resWasherArc = resWasherGroup.getObjectByName('fx_washer_arc_home_washer') as THREE.Mesh;
      expect(resWasherHalo).toBeDefined();
      expect(resWasherArc).toBeDefined();
      expect(Math.abs(resWasherHalo.position.y * 1000 - 462.2)).toBeLessThanOrEqual(5);
      expect(Math.abs(resWasherArc.position.y * 1000 - 462.2)).toBeLessThanOrEqual(5);

      // Balmuda Air Purifier GLB scaled half-width is 118.19mm, top rim half-width 116.32mm,
      // and decoded top rim vertex maxY at r=95..105mm is 639.492mm.
      // Ring sits at 639.7mm -> +0.208mm clearance (> 0 zero clipping, < 0.5mm flush fit).
      const BALMUDA_BODY_HALF_MM = 118.19;
      const BALMUDA_RIM_MAX_Y_MM = 639.492;
      const topRing = purifierRig.root.getObjectByName('fx_purifier_top_ring') as THREE.Mesh;
      expect(topRing).toBeDefined();
      const topRingYmm = topRing.position.y * 1000;
      expect(topRingYmm).toBeCloseTo(639.7, 1);
      expect(topRingYmm - BALMUDA_RIM_MAX_Y_MM).toBeGreaterThan(0);
      expect(topRingYmm - BALMUDA_RIM_MAX_Y_MM).toBeLessThan(0.5);
      topRing.geometry.computeBoundingBox();
      const topRingHalfWmm = topRing.geometry.boundingBox!.max.x * 1000;
      expect(topRingHalfWmm).toBeLessThanOrEqual(BALMUDA_BODY_HALF_MM);

      // Residence smartEffects3D purifier top ring: flush at 639.7mm (<0.5mm gap, zero clip/overhang)
      const resPurifierGroup = smartFx.root.getObjectByName('fx_purifier_living_air_purifier')!;
      const resPurifierRing = resPurifierGroup.getObjectByName(
        'fx_purifier_aqi_ring_living_air_purifier'
      ) as THREE.Mesh;
      expect(resPurifierRing).toBeDefined();
      const resRingYmm = resPurifierRing.position.y * 1000;
      expect(resRingYmm).toBeCloseTo(639.7, 1);
      expect(resRingYmm - BALMUDA_RIM_MAX_Y_MM).toBeGreaterThan(0);
      expect(resRingYmm - BALMUDA_RIM_MAX_Y_MM).toBeLessThan(0.5);
      resPurifierRing.geometry.computeBoundingBox();
      const resRingHalfWmm = resPurifierRing.geometry.boundingBox!.max.x * 1000;
      expect(resRingHalfWmm).toBeLessThanOrEqual(BALMUDA_BODY_HALF_MM);
    } finally {
      washerRig.dispose();
      purifierRig.dispose();
      smartFx.dispose();
    }
  });
});
