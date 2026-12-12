import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPoweredAssetFxRig, createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { airflowReach } from '../src/assets/poweredEffectsClimateFx';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { Vec2Mm } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { prepareWallBoxes } from '../src/smart/visibilityGeometry';
import { resolveDeviceShowcaseSnapshot } from '../src/viewer/deviceShowcaseState';

type FxMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const mesh = (root: THREE.Object3D, name: string) => root.getObjectByName(name) as FxMesh;
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function showcase(id: string) {
  const asset = getAssetDefinition(id)!;
  const rig = createPoweredAssetFxRig(asset, asset.defaultSize, { activeOnly: true });
  cleanup.push(rig.dispose);
  rig.setActive(true, { immediate: true });
  rig.update(0.02, 1);
  return { rig, layer: rig.root.getObjectByName('fx_active_layer')! };
}

function checkSkin(surface: FxMesh) {
  const { geometry, material } = surface;
  expect(material).toBeInstanceOf(THREE.ShaderMaterial);
  expect(material.transparent && material.depthTest && material.forceSinglePass).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(Object.values(material.uniforms).some((u) => u.value instanceof THREE.Texture)).toBe(false);
  expect(geometry.index).not.toBeNull();
  const p = geometry.attributes.position;
  // Each cross section spans a volume. A billboard cannot satisfy all three extents.
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  expect(Math.min(...size.toArray())).toBeGreaterThan(0.08);
  expect([...p.array].every(Number.isFinite)).toBe(true);
  expect(material.fragmentShader).toContain('fresnel()');
  expect(material.fragmentShader).toContain('fwidth(');
  expect(new THREE.Raycaster().intersectObject(surface)).toEqual([]);
}

describe('#507 climate optics', () => {
  it('emits a single widening, descending AC shell and a slot with distinct cool/heat/fan palettes', () => {
    const { rig, layer } = showcase('ac_wall_indoor');
    const air = mesh(layer, 'fx_ac_laminar');
    const slot = mesh(layer, 'fx_ac_slot');
    checkSkin(air);
    expect(layer.children).toHaveLength(2);
    const pos = air.geometry.attributes.position;
    const uv = air.geometry.attributes.uv;
    const widths = [0, 0];
    for (let i = 0; i < pos.count; i++) {
      const t = uv.getY(i);
      if (t !== 0 && t !== 1) continue;
      widths[t] = Math.max(widths[t], Math.abs(pos.getX(i)));
      if (t === 1) expect(pos.getY(i)).toBeLessThan(-0.35);
      else expect(pos.getZ(i)).toBeCloseTo(0);
    }
    expect(widths[1]).toBeGreaterThan(widths[0]);
    const colors = new Set<number>();
    for (const mode of ['cool', 'heat', 'fan'] as const) {
      rig.setActive(true, { mode });
      rig.update(0.016, 2);
      const tint = air.material.uniforms.uHaloColor.value as THREE.Color;
      colors.add(tint.getHex());
      expect(slot.material.uniforms.uHaloColor.value.equals(tint)).toBe(true);
      if (mode === 'cool') expect(tint.b).toBeGreaterThan(tint.r);
      if (mode === 'heat') expect(tint.r).toBeGreaterThan(tint.b);
      if (mode === 'fan') expect(air.material.uniforms.uOpacity.value).toBeLessThan(0.7);
    }
    expect(colors.size).toBe(3);
  });

  it('anchors a tall cabinet at the upper grille instead of the floor', () => {
    const asset = getAssetDefinition('ac_wall_indoor')!;
    const rig = createPoweredAssetFxRig(asset, { width: 460, height: 1800, depth: 400 }, { activeOnly: true });
    cleanup.push(rig.dispose);
    rig.setActive(true, { mode: 'heat', immediate: true });
    rig.update(0.016, 1);
    const slot = mesh(rig.root, 'fx_ac_slot');
    const air = mesh(rig.root, 'fx_ac_laminar');
    expect(slot.position.y).toBeCloseTo(1.494);
    expect(slot.position.z).toBeGreaterThan(0.4);
    expect(air.position.equals(slot.position)).toBe(true);
    checkSkin(air);
    expect(air.geometry.boundingBox!.min.y + air.position.y).toBeGreaterThan(0);
  });

  it('clips the complete outlet against an off-axis wall, a concave corner and reverse-facing mounts', () => {
    const host = new THREE.Group();
    const polygon: Vec2Mm[] = [
      [-1000, 0],
      [1000, 0],
      [1000, 600],
      [410, 600],
      [410, 2000],
      [-1000, 2000],
    ];
    const room = { host, polygon, walls: [] };
    expect(airflowReach(room, 0.1, 0.72, 1.5)).toBeCloseTo(0.488);
    host.rotation.y = Math.PI;
    expect(airflowReach(room, 0.1, 0.72, 1.5)).toBe(0);
    host.rotation.y = Math.PI / 2;
    const walls = prepareWallBoxes([
      { id: 'partition', type: 'interior', thickness: 120, start: [870, 240], end: [870, 550] },
    ]);
    expect(airflowReach({ host, walls }, 0.1, 0.72, 1.5)).toBeCloseTo(0.698);
    expect(airflowReach({ host, walls: [] }, 0.1, 0.72, 1.5)).toBe(1.5);
  });

  it('fits the actual rim, keeps boost phase continuous and reacts to the panel PM2.5 boundary', () => {
    const { rig, layer } = showcase('air_purifier');
    expect(layer.children).toHaveLength(3);
    const ring = mesh(layer, 'fx_purifier_top_ring');
    const plume = mesh(layer, 'fx_purifier_plume');
    checkSkin(plume);
    const p = ring.geometry.attributes.position;
    let radius = 0;
    for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
    expect(radius).toBeLessThan(0.11819);
    expect(ring.position.y).toBeCloseTo(0.6397, 6);
    expect(ring.position.y - 0.639492).toBeGreaterThan(0);
    expect(ring.position.y - 0.639492).toBeLessThan(0.0005);
    expect(ring.material.defines.CLIMATE_HAIRLINE).toBe(1);
    const phase = plume.material.uniforms.uTime;
    rig.setActive(true, { mode: 'auto', pm25: 35 });
    rig.update(0.05, 80);
    const start = phase.value;
    const color = ring.material.uniforms.uCoreColor.value.getHex();
    rig.update(0.05, 80.05);
    const auto = phase.value - start;
    rig.setActive(true, { mode: 'boost', pm25: 36 });
    rig.update(0.05, 80.1);
    expect(phase.value - start - auto).toBeCloseTo(auto * 1.85);
    expect(ring.material.uniforms.uCoreColor.value.getHex()).not.toBe(color);
    expect(mesh(layer, 'fx_purifier_status').material.uniforms.uOpacity.value).toBeLessThan(0.5);
  });

  it.each(['ac_wall_indoor', 'air_purifier'])(
    'reverses without jumps and zeros every %s uniform at 350 ms',
    (id) => {
      const { rig, layer } = showcase(id);
      const shaders = layer.children.map((o) => (o as FxMesh).material);
      expect(layer.children.every((o) => o instanceof THREE.Mesh)).toBe(true);
      rig.setActive(false);
      rig.update(0.175, 2);
      expect(rig.getState().powerLevel).toBeCloseTo(0.5);
      rig.setActive(true);
      expect(rig.getState().powerLevel).toBeCloseTo(0.5);
      rig.update(0.05, 2.05);
      expect(rig.getState().powerLevel).toBeGreaterThan(0.5);
      rig.setActive(false);
      rig.update(0.349, 2.399);
      expect(layer.visible).toBe(true);
      rig.update(0.001, 2.4);
      expect(rig.getState().powerLevel).toBe(0);
      expect(layer.visible).toBe(false);
      for (const shader of shaders) expect(shader.uniforms.uOpacity.value).toBe(0);
    }
  );

  it('uses one renderer per device in the studio, keeps picking, and fades both real room rigs', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const smart = createSmartEffectsController(compiled, { heroMode: false });
    const powered = createPoweredResidenceFxController(compiled, built, smart.root);
    cleanup.push(powered.dispose, smart.dispose, built.disposeDynamicMaterials, materials.dispose);
    const state = deriveSmartHomeState(compiled, 'home');
    const ap = state.appliances.find((a) => a.itemId === 'living_air_purifier')!;
    ap.on = true;
    ap.mode = 'boost';
    const ac = state.acs.find((a) => a.roomId === ap.roomId)!;
    ac.on = true;
    ac.mode = 'fan';
    const step = (dt: number) => smart.update(state, dt, 2, 'night', new Set());
    step(0.016);
    const group = smart.root.getObjectByName('fx_purifier_living_air_purifier')!;
    const ring = mesh(group, 'fx_purifier_aqi_ring_living_air_purifier');
    const plume = mesh(group, 'fx_purifier_plume');
    const dispose = vi.spyOn(plume.geometry, 'dispose');
    expect(ring.position.y).toBeCloseTo(0.6397, 6);
    expect(powered.root.getObjectByName('fx_purifier_plume')).toBeUndefined();
    expect(powered.root.getObjectByName('fx_ac_laminar')).toBeUndefined();
    expect(powered.root.getObjectByName('hit_proxy_living_air_purifier')?.layers.isEnabled(2)).toBe(true);
    expect(
      resolveDeviceShowcaseSnapshot({ source: 'item', itemId: ap.itemId! }, compiled, state)?.fxMode
    ).toBe('boost');
    const vent = smart.root.getObjectByName('ac_central_' + ac.roomId)!;
    const air = mesh(vent, 'fx_ac_laminar');
    checkSkin(air);
    expect(air.material.uniforms.uOpacity.value).toBeCloseTo(0.59);
    ap.on = ac.on = false;
    step(0.175);
    expect(air.material.uniforms.uOpacity.value).toBeCloseTo(0.295);
    expect(plume.material.uniforms.uOpacity.value).toBeGreaterThan(0);
    step(0.175);
    expect(group.visible).toBe(false);
    expect(vent.visible).toBe(true);
    expect(air.parent!.visible).toBe(false);
    for (const m of [air, ring, plume]) expect(m.material.uniforms.uOpacity.value).toBe(0);
    state.acDesignMode = 'wall_split';
    ac.on = true;
    step(0.05);
    expect(vent.visible).toBe(false);
    const split = smart.root.getObjectByName('ac_split_' + ac.roomId)!;
    expect(mesh(split, 'fx_ac_laminar').parent!.visible).toBe(true);
    cleanup.push(() => expect(dispose).toHaveBeenCalledTimes(1));
  });

  it.each(DEMO_FLOOR_PLANS)(
    'keeps each $meta.id AC attached through split/central switching and wall cuts',
    (plan) => {
      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const smart = createSmartEffectsController(compiled, { heroMode: true });
      cleanup.push(smart.dispose);
      const state = deriveSmartHomeState(compiled, 'home');
      for (const ac of state.acs) ac.on = true;
      const group = smart.root.getObjectByName('fx_ac_airflow')!;
      for (const design of ['wall_split', 'central'] as const) {
        state.acDesignMode = design;
        smart.update(state, 0.05, 1, 'night', new Set());
        const outlets: THREE.Object3D[] = [];
        group.traverseVisible((o) => {
          if (o.name === 'fx_ac_laminar') outlets.push(o);
        });
        expect(outlets, state.acs.map((ac) => ac.id).join(',')).toHaveLength(state.acs.length);
        for (const air of outlets) expect(air.parent!.getObjectByName('fx_ac_slot')).toBeDefined();
        smart.update(state, 0.05, 2, 'night', new Set(compiled.spec.walls.map((w) => w.id)));
        group.traverseVisible((o) => expect(o.name).not.toBe('fx_ac_laminar'));
      }
    }
  );
});
