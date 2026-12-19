import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { mountLabModel } from '../src/assets/assetLabModel';
import { BLENDER_HARDWARE_GLBS } from '../src/assets/blenderHardwareCatalog';
import { getAssetDefinition } from '../src/assets/registry';
import { isRecessedCeilingLightAsset } from '../src/core/ceilingFlushSync';
import { resetGlbAdapterForTest, setGlbLoadHandlerForTest } from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { MEP_GLB_ASSET_OVERRIDES } from '../src/core/mepGlbInstancer';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { resolveViewportRaycastTarget } from '../src/viewer/viewportInteraction';

const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function buildOverviewPlanWithRecessedAndSurfaceDevices(): FloorPlanSpec {
  return {
    meta: {
      id: 'plan_a_overview_recessed_test',
      name: 'Plan A Overview Clean Downlights Test',
      unit: 'mm',
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
    },
    walls: [
      { id: 'w_n', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 200 },
      { id: 'w_e', start: [6000, 0], end: [6000, 5000], type: 'exterior', thickness: 200 },
      { id: 'w_s', start: [6000, 5000], end: [0, 5000], type: 'exterior', thickness: 200 },
      { id: 'w_w', start: [0, 5000], end: [0, 0], type: 'exterior', thickness: 200 },
    ],
    openings: [],
    rooms: [
      {
        id: 'living',
        name: '客厅',
        type: 'living',
        polygon: [[200, 200], [5800, 200], [5800, 4800], [200, 4800]],
      },
    ],
    items: [
      { id: 'dl_1', assetId: 'downlight_fixture', label: '客厅防眩筒灯 1', roomId: 'living', placement: { mode: 'world', position: [2000, 2000], rotationDeg: 0 } },
      { id: 'dl_2', assetId: 'downlight_fixture', label: '客厅防眩筒灯 2', roomId: 'living', placement: { mode: 'world', position: [4000, 2000], rotationDeg: 0 } },
      { id: 'sp_1', assetId: 'spotlight_fixture', label: '客厅洗墙射灯 1', roomId: 'living', placement: { mode: 'world', position: [3000, 3200], rotationDeg: 0 } },
      { id: 'trk_1', assetId: 'track_light_bar', label: '客厅磁吸轨道灯', roomId: 'living', placement: { mode: 'world', position: [3000, 2500], rotationDeg: 0 } },
      { id: 'cam_1', assetId: 'smart_camera', label: '客厅吸顶摄像头', roomId: 'living', placement: { mode: 'world', position: [1200, 1200], rotationDeg: 0 } },
      { id: 'ap_1', assetId: 'wifi_ceiling_ap', label: '客厅吸顶 AP', roomId: 'living', placement: { mode: 'world', position: [4800, 1200], rotationDeg: 0 } },
      { id: 'fp2_1', assetId: 'sensor_motion', label: '人体存在传感器', roomId: 'living', placement: { mode: 'world', position: [4800, 3800], rotationDeg: 0 } },
    ],
  };
}

function makeMockPrototype(url: string): THREE.Group {
  const g = new THREE.Group();
  const geo = url.includes('recessed_anti_glare_spotlight')
    ? new THREE.BoxGeometry(0.095, 0.068, 0.095).translate(0, 0.034, 0)
    : new THREE.BoxGeometry(0.12, 0.05, 0.12);
  g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x22262e })));
  return g;
}

function countLayer0MeshesInObject(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.visible && o.layers.isEnabled(0)) count += 1;
  });
  return count;
}

describe('方案 A · 俯视开顶藏筒射灯黑壳留暖光效，第一人称漫游现真灯 + 暖金定位环 + Asset Lab 无损', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('俯视开顶模式隐藏嵌入式筒射灯黑壳（GPU Instanced & 程序化回退双路径），其他核心吸顶设备保持显示，第一人称完整现身', async () => {
    expect(isRecessedCeilingLightAsset('downlight_fixture')).toBe(true);
    expect(isRecessedCeilingLightAsset('spotlight_fixture')).toBe(true);
    expect(isRecessedCeilingLightAsset('track_light_bar')).toBe(false);
    expect(isRecessedCeilingLightAsset('smart_camera')).toBe(false);

    setGlbLoadHandlerForTest(async (url) => makeMockPrototype(url));
    const compiled = compileFloorPlan(buildOverviewPlanWithRecessedAndSurfaceDevices(), COMPILE_CTX);
    const mats = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, mats, { glbOverrides: {}, mepGlbOverrides: MEP_GLB_ASSET_OVERRIDES });
    try {
      await built.glbReadyPromise;

      const instMeshes: THREE.InstancedMesh[] = [];
      built.root.traverse((o) => { if (o instanceof THREE.InstancedMesh) instMeshes.push(o); });
      const spotInst = instMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('recessed_anti_glare_spotlight'));
      const trackInst = instMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('magnetic_track_light_kit'));
      const fp2Inst = instMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('aqara_fp2_sensor'));

      // 1. 俯视开顶模式：3 盏嵌入式筒射灯黑壳完全隐藏（count=0, visible=false），磁吸轨道灯/FP2/摄像头/吸顶 AP 全部正常显示
      expect(spotInst.length).toBeGreaterThan(0);
      expect(spotInst.every((m) => m.count === 0 && !m.visible)).toBe(true);
      expect(trackInst.every((m) => m.count === 1 && m.visible)).toBe(true);
      expect(fp2Inst.every((m) => m.count === 1 && m.visible)).toBe(true);
      expect(countLayer0MeshesInObject(built.itemGroups.get('dl_1')!.group)).toBe(0);
      expect(countLayer0MeshesInObject(built.itemGroups.get('sp_1')!.group)).toBe(0);
      expect(countLayer0MeshesInObject(built.itemGroups.get('cam_1')!.group)).toBeGreaterThan(0);
      expect(countLayer0MeshesInObject(built.itemGroups.get('ap_1')!.group)).toBeGreaterThan(0);

      // 2. 进入第一人称漫游模式：3 盏嵌入式筒射灯立即完整现身（count=3, visible=true）
      built.setFirstPersonCeilingMode!(true);
      expect(spotInst.every((m) => m.count === 3 && m.visible)).toBe(true);
      // 拾取代理依然守在 Layer 2（防重影）
      expect(countLayer0MeshesInObject(built.itemGroups.get('dl_1')!.group)).toBe(0);

      // 3. 退出第一人称模式：立即隐回黑壳
      built.setFirstPersonCeilingMode!(false);
      expect(spotInst.every((m) => m.count === 0 && !m.visible)).toBe(true);
    } finally {
      built.disposeDynamicMaterials();
      mats.dispose();
    }

    // 4. 程序化回退路径（mepGlbOverrides: {} + settledBatch）：俯视同样 0 可见黑壳，第一人称显示，退出后不泄露回 Layer 0
    const matsProc = createWhiteModelMaterials('night');
    const builtProc = buildThreeFloorPlan(compiled, matsProc, { glbOverrides: {}, mepGlbOverrides: {} });
    try {
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('dl_1')!.group)).toBe(0);
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('sp_1')!.group)).toBe(0);
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('trk_1')!.group)).toBeGreaterThan(0);

      builtProc.setSettledBatchEnabled!(true);
      builtProc.setFirstPersonCeilingMode!(true);
      builtProc.setSettledBatchEnabled!(false);
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('dl_1')!.group)).toBeGreaterThan(0);

      builtProc.setSettledBatchEnabled!(true);
      builtProc.setFirstPersonCeilingMode!(false);
      builtProc.setSettledBatchEnabled!(false);
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('dl_1')!.group)).toBe(0);
      expect(countLayer0MeshesInObject(builtProc.itemGroups.get('sp_1')!.group)).toBe(0);
    } finally {
      builtProc.disposeDynamicMaterials();
      matsProc.dispose();
    }
  });

  it('俯视保留全部暖光池与 IES 洗墙小山丘、隐藏浮空程序化筒灯杯与裸 COB 斑点，并在 mepHighlight/单灯选中时浮出克制暖金定位光环', () => {
    const compiled = compileFloorPlan(buildOverviewPlanWithRecessedAndSurfaceDevices(), COMPILE_CTX);
    const homeState = deriveSmartHomeState(compiled, 'home', 'no_main_light');
    const fx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });
    try {
      // 1. 默认俯视（mepHighlight=false, selectedItemId=null）
      fx.update(homeState, 0.016, 1.0, 'night', new Set(), undefined, false, undefined, {
        cyclesLightmapBlend: 0, mepHighlight: false, selectedItemId: null, mepLayerVisible: true,
      });

      // 程序化 addDownlight 浮空杯壳隐藏，但洗墙小山丘与地面暖光池保持激活
      const noMain = fx.root.getObjectByName('fx_no_main_lighting')!;
      const wallScallops = fx.root.getObjectByName('fx_wall_scallops')!;
      expect(wallScallops.visible).toBe(true);
      let hiddenDownlightMeshes = 0;
      noMain.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData?.recessedOverviewHidden === true) {
          expect(o.visible).toBe(false);
          hiddenDownlightMeshes += 1;
        }
      });
      expect(hiddenDownlightMeshes).toBeGreaterThanOrEqual(6);

      // 嵌入式裸 COB 光点在俯视隐藏，同房间磁吸轨道灯发光口保持亮起
      const dlAperture = fx.root.getObjectByName('fx_aperture_dl_1')!;
      const trkAperture = fx.root.getObjectByName('fx_aperture_trk_1')!;
      expect(dlAperture.visible).toBe(false);
      expect(trkAperture.visible).toBe(true);

      // 暖金定位环平时完全隐藏（0 Draw Call）
      const locators = fx.root.getObjectByName('fx_recessed_light_locators')!;
      const rings = locators.getObjectByName('recessed_locator_rings') as THREE.InstancedMesh;
      const cores = locators.getObjectByName('recessed_locator_cores') as THREE.InstancedMesh;
      expect(locators.visible).toBe(false);
      expect(rings.count).toBe(0);
      expect(cores.count).toBe(0);

      // 2. 开启 mepHighlight -> 全部 3 盏嵌入式筒射灯浮出暖金定位光环
      fx.update(homeState, 0.016, 1.1, 'night', new Set(), undefined, false, undefined, {
        cyclesLightmapBlend: 0, mepHighlight: true, selectedItemId: null, mepLayerVisible: true,
      });
      expect(locators.visible).toBe(true);
      expect(rings.count).toBe(3);
      expect(cores.count).toBe(3);

      // 3. 关闭 mepHighlight、仅在点位清单选中单灯 sp_1 -> 仅浮出 1 个暖金定位环
      fx.update(homeState, 0.016, 1.2, 'night', new Set(), undefined, false, undefined, {
        cyclesLightmapBlend: 0, mepHighlight: false, selectedItemId: 'sp_1', mepLayerVisible: true,
      });
      expect(locators.visible).toBe(true);
      expect(rings.count).toBe(1);
      expect(cores.count).toBe(1);

      // 4. 进入第一人称漫游 -> 定位环自动隐藏，嵌入式 COB 内杯光芯在真实深杯内亮起
      fx.setFirstPersonCeilingMode!(true);
      fx.update(homeState, 0.016, 1.3, 'night', new Set(), undefined, false, undefined, {
        cyclesLightmapBlend: 0, mepHighlight: true, selectedItemId: 'sp_1', mepLayerVisible: true,
      });
      expect(locators.visible).toBe(false);
      expect(rings.count).toBe(0);
      expect(dlAperture.visible).toBe(true);

      // 5. 离家场景依然可平滑关灯，零退化
      fx.setFirstPersonCeilingMode!(false);
      const awayState = applySmartScene(homeState, 'away', compiled);
      for (let i = 0; i < 6; i++) {
        fx.update(awayState, 0.5, 2 + i * 0.5, 'night', new Set(), undefined, false, undefined, { cyclesLightmapBlend: 0 });
      }
      expect(fx.root.getObjectByName('fx_room_floor_pools')?.visible ?? false).toBe(false);
    } finally {
      fx.dispose();
    }
  });

  it('俯视常规态点击地面家具不被隐藏筒灯拦截；开启 mepHighlight 或选中时仍可正常拾取筒射灯', async () => {
    setGlbLoadHandlerForTest(async (url) => makeMockPrototype(url));
    const compiled = compileFloorPlan(buildOverviewPlanWithRecessedAndSurfaceDevices(), COMPILE_CTX);
    const state = deriveSmartHomeState(compiled, 'home', 'no_main_light');
    const mats = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, mats, { glbOverrides: {}, mepGlbOverrides: MEP_GLB_ASSET_OVERRIDES });
    try {
      await built.glbReadyPromise;
      built.root.updateMatrixWorld(true);

      const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
      // 正上方垂直向下瞄准 dl_1 (x=2.0, y=2.8, z=2.0)
      cam.position.set(2.0, 5.0, 2.0);
      cam.lookAt(2.0, 0, 2.0);
      cam.updateMatrixWorld(true);

      const raycaster = new THREE.Raycaster();
      raycaster.layers.enable(2);
      const fakeDom = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } as HTMLCanvasElement;

      // 常规俯视（mepHighlight=false）：隐藏筒灯不截胡鼠标拾取
      const hitOverview = resolveViewportRaycastTarget({
        clientX: 50, clientY: 50, domElement: fakeDom, camera: cam, raycaster,
        pointerNdc: new THREE.Vector2(), pickablesBuf: [],
        built, smartFx: null, poweredResFx: null, smartState: state,
        mepHighlight: false, selectedItemId: null,
      });
      expect(hitOverview).toBeNull();

      // 开启 mepHighlight：可直接点选暖金环位置的 dl_1
      const hitMep = resolveViewportRaycastTarget({
        clientX: 50, clientY: 50, domElement: fakeDom, camera: cam, raycaster,
        pointerNdc: new THREE.Vector2(), pickablesBuf: [],
        built, smartFx: null, poweredResFx: null, smartState: state,
        mepHighlight: true, selectedItemId: null,
      });
      expect(hitMep?.kind).toBe('item');
      if (hitMep?.kind === 'item') expect(hitMep.resolved.spec.id).toBe('dl_1');
    } finally {
      built.disposeDynamicMaterials();
      mats.dispose();
    }
  });

  it('Asset Lab 单件展台与 110㎡ 示范户型无损兼容（spotlight_fixture / downlight_fixture 展台完整渲染）', () => {
    const spotDef = getAssetDefinition('spotlight_fixture')!;
    const dlDef = getAssetDefinition('downlight_fixture')!;
    const mats = createWhiteModelMaterials('night');
    const hostSpot = new THREE.Group();
    const hostDl = new THREE.Group();
    const releaseSpot = mountLabModel(hostSpot, spotDef, mats);
    const releaseDl = mountLabModel(hostDl, dlDef, mats);
    try {
      expect(countLayer0MeshesInObject(hostSpot)).toBeGreaterThan(0);
      expect(countLayer0MeshesInObject(hostDl)).toBeGreaterThan(0);
      expect(BLENDER_HARDWARE_GLBS.some((e) => e.id === 'recessed_anti_glare_spotlight')).toBe(true);

      // 110㎡ 示范户型（无显式筒灯项）无报错且定位器 0 Draw Call
      const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
      const fx110 = createSmartEffectsController(compiled110, { heroMode: true });
      try {
        fx110.update(deriveSmartHomeState(compiled110, 'home', 'no_main_light'), 0.016, 0.5, 'night', new Set(), undefined, false, undefined, { mepHighlight: true });
        expect(fx110.root.getObjectByName('fx_recessed_light_locators')?.visible).toBe(false);
      } finally {
        fx110.dispose();
      }
    } finally {
      releaseSpot();
      releaseDl();
      mats.dispose();
    }
  });
});
