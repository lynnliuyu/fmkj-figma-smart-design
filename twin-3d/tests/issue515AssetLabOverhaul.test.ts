import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { catalogGroups, filterCatalog } from '../src/assets/assetLabCatalog';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { GLB_ASSET_OVERRIDES } from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  createPoweredAssetFxRig,
  createPoweredResidenceFxController,
  POWERED_ASSET_FX_MAP,
} from '../src/assets/poweredEffects';

const matchingIds = (...args: Parameters<typeof filterCatalog>) =>
  filterCatalog(...args).flatMap((group) => group.assets.map((asset) => asset.id));

describe('#515 whole-house collection', () => {
  it('partitions the live registry exactly once and searches Chinese names, aliases and identifiers', () => {
    expect(catalogGroups).toHaveLength(6);
    const all = matchingIds('', 'all');
    expect(all).toHaveLength(125);
    expect(new Set(all)).toEqual(new Set(ALL_ASSETS.map((asset) => asset.id)));
    expect(all.filter((id) => GLB_ASSET_OVERRIDES[id])).toHaveLength(60);
    expect(matchingIds('长虹玻璃屏风', 'living')).toContain('screen_partition');
    expect(matchingIds('深飘窗', 'bedroom')).toContain('bay_window_seat');
    expect(matchingIds('共享学习长桌', 'living')).toContain('shared_long_desk');
    expect(matchingIds('手办展示柜', 'living')).toContain('glass_display_cabinet');
    expect(matchingIds('阳台花池', 'outdoor')).toContain('balcony_planter_strip');
    expect(matchingIds('电梯门', 'living')).toContain('elevator_door');
    expect(matchingIds('衣帽间中岛', 'bedroom')).toContain('closet_island');
    expect(matchingIds('圆弧长桌', 'bedroom')).toContain('activity_table');
    expect(matchingIds('沙发', 'living')).toContain('sofa_3seat');
    expect(matchingIds('bed master-KING', 'bedroom')).toEqual(['bed_master_king']);
    expect(matchingIds('衣柜', 'bedroom')).toContain('wardrobe');
    expect(matchingIds('closet', 'bedroom')).toContain('wardrobe');
    expect(matchingIds('沙发', 'bedroom')).toEqual([]);
    expect(matchingIds('充电桩', 'outdoor')).toContain('ev_charger_wallbox');
    expect(matchingIds('泳池', 'outdoor')).toContain('swimming_pool');
    expect(matchingIds('双车库门', 'outdoor')).toContain('garage_door_double');
    expect(matchingIds('遮阳伞', 'outdoor')).toContain('patio_umbrella');
    expect(matchingIds('支撑方柱', 'outdoor')).toContain('arch_column');
    expect(matchingIds('草坪柱灯', 'outdoor')).toContain('outdoor_garden_light');
    expect(matchingIds('种植箱', 'outdoor')).toContain('raised_garden_bed');
    expect(matchingIds('汀步', 'outdoor')).toContain('stepping_stones');
    expect(matchingIds('储藏间', 'kitchen')).toContain('pantry_shelving');
    expect(matchingIds('入户台阶', 'outdoor')).toContain('entry_steps');
  });

  it('builds every non-GLB product with finite physical extents and PBR surfaces', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      for (const asset of ALL_ASSETS.filter((a) => !GLB_ASSET_OVERRIDES[a.id])) {
        const size = asset.defaultSize;
        const model = asset.build({ size, materials, showEdges: false, params: { assetLabDetail: true } });
        const bounds = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
        expect(
          bounds.toArray().every((n) => Number.isFinite(n) && n > 0),
          asset.id
        ).toBe(true);
        let surfaces = 0;
        model.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.material instanceof THREE.MeshStandardMaterial) surfaces++;
          obj.geometry.dispose();
        });
        expect(surfaces, asset.id).toBeGreaterThan(0);
        for (const resource of [
          ...(model.userData.ownedMaterials ?? []),
          ...(model.userData.ownedTextures ?? []),
        ])
          resource.dispose();
      }
    } finally {
      materials.dispose();
    }
  });
});

describe('#515 device optics', () => {
  it.each(Object.keys(POWERED_ASSET_FX_MAP))(
    '%s has no point sprites, fades through half power and stops at 350ms',
    (id) => {
      const asset = getAssetDefinition(id)!;
      const rig = createPoweredAssetFxRig(asset, asset.defaultSize, { showcaseContext: true });
      const layer = rig.root.getObjectByName('fx_active_layer')!;
      const shaders = new Set<THREE.ShaderMaterial>();
      layer.traverse((obj) => {
        expect(obj).not.toBeInstanceOf(THREE.Points);
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial)
          shaders.add(obj.material);
      });
      expect(shaders.size).toBeGreaterThan(0);
      const dispose = Array.from(shaders, (m) => vi.spyOn(m, 'dispose'));
      try {
        rig.setActive(true, { immediate: true });
        rig.update(0.016, 1);
        rig.triggerClickPulse();
        rig.setActive(false);
        rig.update(0.175, 1.175);
        expect(rig.getState().powerLevel).toBeCloseTo(0.5);
        expect(layer.visible).toBe(true);
        rig.setActive(false);
        rig.update(0.175, 1.35);
        expect(rig.getState().powerLevel).toBe(0);
        expect(layer.visible).toBe(false);
        for (const shader of shaders) {
          const u = shader.uniforms;
          if (u.uOpacity && !['ev_vehicle', 'ev_charger'].includes(rig.spec.category))
            expect(u.uOpacity.value, shader.userData.fxShaderKind).toBe(0);
        }
        rig.setActive(true);
        rig.update(0.08, 1.43);
        expect(layer.visible).toBe(true);
        rig.setActive(false);
        rig.update(0.35, 1.78);
        expect(layer.visible).toBe(false);
      } finally {
        rig.dispose();
      }
      for (const spy of dispose) expect(spy).toHaveBeenCalledTimes(1);
    }
  );

  it('shows the standalone curtain motor only while the rail assembly is stowed', () => {
    const asset = getAssetDefinition('curtain_motor')!;
    const host = new THREE.Group();
    const motor = new THREE.Group();
    host.add(motor);
    const rig = createPoweredAssetFxRig(asset, asset.defaultSize, {
      bounceTarget: host,
      showcaseContext: true,
    });
    try {
      rig.setActive(true, { immediate: true });
      rig.update(0.016, 0.016);
      expect(motor.visible).toBe(false);
      expect(rig.root.getObjectByName('fx_curtain_showcase_motor')).toBeDefined();
      rig.setActive(false);
      rig.update(0.35, 0.366);
      expect(motor.visible).toBe(true);
    } finally {
      rig.dispose();
    }
  });

  it('aligns the track beam, lens and wash with the two physical reflectors', () => {
    const asset = getAssetDefinition('track_light_bar')!;
    const rig = createPoweredAssetFxRig(asset);
    try {
      const layers = rig.root.getObjectByName('fx_active_layer')!.children;
      expect(layers).toHaveLength(3);
      for (const layer of layers) {
        const mat = (layer as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
        expect(mat.uniforms.uOffset.value).toBeCloseTo((asset.defaultSize.width * 0.26) / 1000);
      }
    } finally {
      rig.dispose();
    }
  });

  it('registers all four switch layouts inside the bezel, including two rows on the quad', () => {
    for (const [index, suffix] of ['single', 'double', 'triple', 'quad'].entries()) {
      const asset = getAssetDefinition('switch_' + suffix)!;
      const rig = createPoweredAssetFxRig(asset);
      try {
        const keys = rig.root.getObjectByName('fx_active_layer')!.children;
        expect(keys.length).toBe(index + 1);
        expect(new Set(keys.map((key) => key.position.y)).size).toBe(index === 3 ? 2 : 1);
        for (const key of keys) {
          const bounds = new THREE.Box3().setFromObject(key);
          expect(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x))).toBeLessThan(
            asset.defaultSize.width / 2000
          );
          expect(key.position.z * 1000).toBeCloseTo(asset.defaultSize.depth + 0.65, 3);
        }
      } finally {
        rig.dispose();
      }
    }
  });

  it('keeps one set of appliance surfaces in a furnished home and preserves pick proxies on shutdown', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const smart = createSmartEffectsController(compiled, { heroMode: false });
    const powered = createPoweredResidenceFxController(compiled, built, smart.root);
    const state = deriveSmartHomeState(compiled, 'home');
    const update = (dt: number) => {
      smart.update(state, dt, 2, 'night', new Set());
      powered.update(state, dt, 2);
    };
    try {
      for (const appliance of state.appliances) appliance.on = true;
      update(0.016);
      const devices = state.appliances.filter((a) =>
        ['range_hood', 'washer_dryer', 'shower_set', 'toilet_standard'].includes(a.kind)
      );
      expect(devices.length).toBeGreaterThanOrEqual(4);
      for (const device of devices) {
        expect(powered.root.getObjectByName('powered_fx_' + device.kind)).toBeUndefined();
        expect(powered.root.getObjectByName('hit_proxy_' + device.itemId)?.layers.isEnabled(2)).toBe(true);
        device.on = false;
      }
      const active = ['hood_extraction', 'washer_refraction', 'rain_silk', 'porcelain_nightlight'];
      const surfaces: Array<{ material: THREE.ShaderMaterial; parent: THREE.Object3D }> = [];
      smart.root.traverseVisible((o) => {
        if (
          o instanceof THREE.Mesh &&
          o.material instanceof THREE.ShaderMaterial &&
          active.includes(o.material.userData.fxShaderKind)
        )
          surfaces.push({ material: o.material, parent: o.parent! });
      });
      expect(surfaces).toHaveLength(devices.length);
      update(0.175);
      for (const o of surfaces) expect(o.material.uniforms.uOpacity.value).toBeCloseTo(0.5);
      update(0.175);
      for (const o of surfaces) {
        expect(o.material.uniforms.uOpacity.value).toBe(0);
        expect(o.parent.visible).toBe(false);
      }
    } finally {
      powered.dispose();
      smart.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
