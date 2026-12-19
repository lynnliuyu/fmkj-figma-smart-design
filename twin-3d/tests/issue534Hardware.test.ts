import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createModelSpecialsFxSubsystem } from '../src/assets/poweredEffectsModelSpecials';
import { resetGlbAdapterForTest, setGlbLoadHandlerForTest } from '../src/core/glbAdapter';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { atWorld, item, rect, room } from '../src/demos/planHelpers';
import { getZonePreset } from '../src/presets';
import { deriveSmartHomeState, kelvinToHex } from '../src/smart/smartHomeEngine';

const fixtures = ['downlight_fixture', 'spotlight_fixture', 'track_light_bar', 'panel_light_fixture'];
const products = [
  ...fixtures, 'switch_single', 'switch_double', 'switch_triple', 'switch_quad',
  'socket_general', 'socket_bedside', 'socket_counter', 'socket_splash', 'socket_ac',
  'socket_usb', 'socket_double_panel', 'smart_panel_4', 'smart_panel_10', 'smart_control_panel',
  'wifi_ap_panel', 'network_panel', 'vrf_thermostat', 'sensor_motion', 'sensor_smoke',
  'sensor_water', 'sensor_climate', 'sensor_contact', 'smart_camera', 'smart_doorbell',
  'wall_light_fixture', 'wifi_ceiling_ap', 'smart_gateway', 'curtain_motor',
];

function layout(ids: string[]) {
  return compileFloorPlan({
    meta: { id: 'hardware', name: 'Hardware', unit: 'mm' },
    walls: [], openings: [],
    rooms: [room('living', 'Living', 'living', rect(0, 0, 8000, 8000))],
    items: ids.map((id, i) => item(id, id, id, 'living', atWorld(500 + 800 * (i % 8), 500 + 800 * Math.floor(i / 8)))),
  }, { getAsset: getAssetDefinition, getPreset: getZonePreset });
}

afterEach(() => resetGlbAdapterForTest());

describe('#534 architectural hardware', () => {
  it('keeps one shared finish atlas through house theming, batching and disposal', () => {
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(layout(products), materials, { glbOverrides: {}, skipEdges: true });
    const surfaces = new Set<THREE.MeshStandardMaterial>();
    try {
      materials.setTheme('night');
      materials.setTranslucentMode(true);
      built.setSettledBatchEnabled!(true);
      for (const id of products) {
        const host = built.itemGroups.get(id)!.group;
        const meshes: THREE.Mesh[] = [];
        host.traverse((m) => {
          if (m instanceof THREE.Mesh && m.material.name === 'architectural_hardware') meshes.push(m);
        });
        expect(meshes, id).toHaveLength(1);
        const mesh = meshes[0];
        surfaces.add(mesh.material as THREE.MeshStandardMaterial);
        expect(mesh.geometry.getAttribute('uv').count, id).toBe(mesh.geometry.getAttribute('position').count);
        const bounds = new THREE.Box3().setFromObject(host).getSize(new THREE.Vector3());
        if (id.startsWith('switch_')) expect(bounds.z).toBeLessThan(0.011);
        if (id === 'downlight_fixture') expect(bounds.y).toBeLessThan(0.02);
      }
      expect(surfaces.size).toBe(1);
      const [surface] = surfaces;
      const pixels = surface.map!.image.data as Uint8Array;
      expect(Math.min(...pixels.slice(0, 3))).toBeGreaterThan(220);
      const release = vi.spyOn(surface.map!, 'dispose');
      materials.dispose();
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      built.disposeDynamicMaterials();
      disposeObjectGeometries(built.root);
    }
  });

  it('tracks room dimming and colour temperature without replacing the fixture shell', () => {
    const compiled = layout(fixtures);
    const state = deriveSmartHomeState(compiled, 'home');
    const fx = createModelSpecialsFxSubsystem({ compiled, roomMap: new Map(), heroMode: false, radialGlowTex: null });
    try {
      const light = state.lights[0];
      Object.assign(light, { on: true, brightness: 55, kelvin: 2700 });
      const update = (first: boolean) => fx.update(state, 0.4, 1, 'night', new Set(), 0, 1, 1, first);
      // 方案 A：俯视开顶模式下隐藏嵌入式筒/射灯裸 COB 光点，保留轨道灯与平板灯发光口
      update(true);
      for (const id of fixtures) {
        const group = fx.deviceSpecialsGroup.getObjectByName('fx_aperture_' + id)!;
        const isRecessed = id === 'downlight_fixture' || id === 'spotlight_fixture';
        expect(group.visible).toBe(!isRecessed);
      }
      // 进入第一人称真实吊顶模式：全部 4 类灯具（含深杯筒/射灯）发光口按亮度与色温点亮
      fx.setFirstPersonCeilingMode(true);
      update(true);
      for (const id of fixtures) {
        const group = fx.deviceSpecialsGroup.getObjectByName('fx_aperture_' + id)!;
        expect(group.visible).toBe(true);
        expect(group.children).toHaveLength(id === 'track_light_bar' ? 2 : 1);
        const face = group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        expect(face.material.color.getHex()).toBe(kelvinToHex(2700));
        expect(face.material.opacity).toBeCloseTo(0.58 * 0.55);
      }
      light.on = false;
      update(false);
      expect(fx.deviceSpecialsGroup.children.every((g) => !g.visible)).toBe(true);
    } finally {
      fx.dispose();
    }
  });

  it('mounts the external preserved-PBR camera GLB without legacy shell overwrite or mutating the cached mesh', async () => {
    const lensMat = new THREE.MeshPhysicalMaterial({ name: 'Optical_Lens_Glass', color: 0x0b1a36, roughness: 0.05, metalness: 0.74, clearcoat: 1.0 });
    const original = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.115, 0.088), lensMat);
    const source = new THREE.Group();
    source.add(original);
    setGlbLoadHandlerForTest(async () => source);
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(layout(['smart_camera']), materials);
    try {
      await built.glbReadyPromise;
      const host = built.itemGroups.get('smart_camera')!.group;
      expect(host.userData.glbSwapped).toBe(true);
      const glbChild = host.children.find((c) => c.userData.isGlbAsset)!;
      expect(glbChild).toBeDefined();
      expect(glbChild.userData.glbMaterialMode).toBe('preserve');
      expect(host.getObjectByName('camera_optics')).toBeUndefined();
      expect(source.children).toEqual([original]);
      const cached = vi.spyOn(original.geometry, 'dispose');
      built.disposeDynamicMaterials();
      expect(cached).not.toHaveBeenCalled();
    } finally {
      disposeObjectGeometries(built.root);
      materials.dispose();
      original.geometry.dispose();
      lensMat.dispose();
    }
  });
});
