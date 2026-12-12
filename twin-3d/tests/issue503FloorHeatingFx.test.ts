import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFloorHeatingFxSubsystem } from '../src/assets/poweredEffectsFloorHeating';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import type { SmartHomeState } from '../src/smart/smartHomeTypes';

const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
  getAsset: getAssetDefinition,
  getPreset: getZonePreset,
});
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function setup() {
  const state = deriveSmartHomeState(compiled, 'home');
  const off = {
    ...state, floorHeatingPipeVisible: false,
    floorHeating: state.floorHeating.map((z) => ({ ...z, on: false })),
  };
  const on = { ...off, floorHeating: off.floorHeating.map((z) => ({ ...z, on: true, waterTempC: 40 })) };
  const shared = {
    floorPipeCoreTex: new THREE.Texture(), verticalWispTex: new THREE.Texture(),
    invisibleHitMat: new THREE.MeshBasicMaterial(), manifoldBodyMat: new THREE.MeshStandardMaterial(),
  };
  const fx = createFloorHeatingFxSubsystem({
    compiled, roomMap: new Map(compiled.spec.rooms.map((r) => [r.id, r])), ...shared,
    findBestWallMount: () => ({ wallId: 'wall', xMm: 0, yMm: 0, rotationY: 0 }),
  });
  cleanup.push(fx.dispose, () => Object.values(shared).forEach((resource) => resource.dispose()));
  const update = (next: SmartHomeState, seconds: number, theme: 'night' | 'sunny' = 'night') =>
    fx.update(next, seconds, theme, new Set(), 420, 1);
  const floors = on.floorHeating.map(({ id }) =>
    fx.root.getObjectByName(`thermal_floor_${id}`) as THREE.Mesh<THREE.ShapeGeometry, THREE.ShaderMaterial>
  );
  return { fx, on, off, update, floors, shared };
}

describe('#503 architectural floor heating', () => {
  it('clips one horizontal pass and its picking surface to the actual L-shaped living room', () => {
    const { fx, floors, on, off, update } = setup();
    expect(floors).toHaveLength(4);
    update(on, 0);
    update(on, 0.45);
    fx.root.updateMatrixWorld(true);
    const living = floors[0];
    const group = living.parent!;
    expect(fx.getDeviceObject(on.floorHeating[0].id)).toBe(group);
    expect(group.children.filter((o) => o.layers.isEnabled(0))).toEqual([living]);
    const hit = group.children.find((o) => o.layers.isEnabled(2)) as THREE.Mesh;
    expect(hit.geometry).toBe(living.geometry);
    const box = new THREE.Box3().setFromObject(living);
    expect(box.max.y - box.min.y).toBeLessThan(1e-6);
    expect(box.max.y).toBeCloseTo(0.003);
    const pick = (x: number, z: number) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
      ray.layers.set(2);
      return ray.intersectObject(hit).length;
    };
    expect(pick(9.8, 11)).toBeGreaterThan(0);
    expect(pick(9.8, 14)).toBe(0); // inside bounds, outside the polygon
    expect(pick(10.4, 14)).toBeGreaterThan(0);
    update(off, 1);
    update(off, 1.45);
    expect(pick(10.4, 14)).toBe(0);
    expect(fx.getDeviceObject(on.floorHeating[0].id)?.name).toBe('thermostat_fh_villa_living_dining');
  });

  it('joins alternating tangents with exact arc lengths and reuses buffers through theme changes', () => {
    const { floors, on, update } = setup();
    const phases = new Set<number>();
    update(on, 0);
    for (const floor of floors) {
      const u = floor.material.uniforms;
      phases.add(u.uPhase.value);
      expect([u.uSupply, u.uMiddle, u.uReturn].map((c) => c.value.getHex())).toEqual([0xff5c28, 0xff9d42, 0xffe09a]);
      const runs = u.uRuns.value as THREE.DataTexture;
      const data = runs.image.data as Float32Array;
      const halfTurn = Math.PI * u.uPitch.value / 2;
      let length = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [start, end, distance, bends] = data.subarray(i, i + 4);
        expect(Math.sign(end - start)).toBe(i % 8 === 0 ? 1 : -1);
        expect(distance).toBeCloseTo(length, 4);
        length += Math.abs(end - start);
        if (i + 4 < data.length) {
          expect(bends & 2).toBe(2);
          expect(data[i + 7] & 1).toBe(1);
          expect(end).toBe(data[i + 4]);
          length += halfTurn;
        }
      }
      expect(length).toBeCloseTo(u.uLength.value, 4);
      const geometry = floor.geometry;
      update(on, 2, 'sunny');
      expect(u.uNight.value).toBe(0);
      expect(u.uTime.value).toBe(2);
      expect(u.uRuns.value).toBe(runs);
      expect(floor.geometry).toBe(geometry);
    }
    expect(phases.size).toBe(floors.length);
  });

  it('distinguishes room telemetry at equal supply, independent switches and cold X-ray inspection', () => {
    const { on, off, floors, update } = setup();
    const [a, b, c] = floors.map((floor) => floor.material.uniforms);
    const [first, second] = on.floorHeating;
    on.rooms[first.roomId].tempC = 18;
    on.rooms[second.roomId].tempC = 27;
    on.floorHeating[2].on = false;
    update(on, 0);
    update(on, 0.45);
    expect(a.uTemperature.value).toBeLessThan(b.uTemperature.value);
    expect(a.uHeat.value).toBe(1);
    expect(c.uHeat.value).toBe(0);
    expect(floors[2].parent!.visible).toBe(false);
    const inspection = { ...off, floorHeatingPipeVisible: true };
    update(inspection, 1);
    update(inspection, 1.45);
    expect(a.uHeat.value).toBe(0);
    expect(a.uXray.value).toBe(1);
    expect(floors[0].parent!.visible).toBe(true);
  });

  it('fades continuously on reversal and reaches exact zero 450 ms after switch-off at irregular frame times', () => {
    const { on, off, floors, update } = setup();
    const u = floors[0].material.uniforms;
    update(on, 1);
    update(on, 1.225);
    expect(u.uHeat.value).toBeCloseTo(0.5);
    update(off, 1.225);
    update(off, 1.45);
    expect(u.uHeat.value).toBeCloseTo(0.25);
    update(on, 1.45);
    expect(u.uHeat.value).toBeCloseTo(0.25);
    update(on, 2);
    update(off, 2);
    expect(u.uHeat.value).toBe(1);
    update(off, 2.449);
    expect(u.uHeat.value).toBeGreaterThan(0);
    update(off, 2.45);
    expect(u.uHeat.value).toBe(0);
    expect(floors[0].parent!.visible).toBe(false);
  });

  it('releases every owned mesh, shader and row texture once without taking ownership of borrowed resources', () => {
    const { on, fx, floors, shared, update } = setup();
    update(on, 0);
    update(on, 1);
    const owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
    fx.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      owned.add(obj.geometry);
      if (!Object.values(shared).includes(obj.material)) owned.add(obj.material);
    });
    for (const floor of floors) owned.add(floor.material.uniforms.uRuns.value);
    const spies = [...owned].map((resource) => vi.spyOn(resource, 'dispose'));
    const borrowed = Object.values(shared).map((resource) => vi.spyOn(resource, 'dispose'));
    fx.dispose();
    fx.dispose();
    expect(fx.root.children).toHaveLength(0);
    expect(fx.getInteractivePickables()).toEqual([]);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of borrowed) expect(spy).not.toHaveBeenCalled();
  });
});
