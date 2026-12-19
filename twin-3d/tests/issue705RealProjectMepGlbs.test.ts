import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import {
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
  MEP_GLB_ASSET_OVERRIDES,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  computeMepAlignedLocalTransform,
  tuneMepHardwareMaterial,
} from '../src/core/mepGlbInstancer';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { getZonePreset } from '../src/presets';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');

function resolveDiskPath(glbUrl: string): string {
  if (glbUrl.startsWith(EXTERNAL_BLENDER_PACK_URL_PREFIX)) {
    return path.join(REPO_PUBLIC_DIR, glbUrl.replace(/^\/+/, ''));
  }
  return path.join(TWIN3D_PUBLIC_DIR, glbUrl.replace(/^\.\//, ''));
}

function makeMockPrototype(url: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `mock_${path.basename(url)}`;
  const addBox = (
    name: string,
    w: number,
    h: number,
    d: number,
    cy: number,
    cz: number,
    mat: THREE.Material
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, cy, cz);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    g.add(mesh);
  };

  if (url.includes('aqara_panel_s1_plus')) {
    addBox('body', 0.172, 0.086, 0.0132, 0, 0.0066, new THREE.MeshStandardMaterial({ color: 0x1e2024 }));
    addBox(
      'glass',
      0.17,
      0.084,
      0.0008,
      0,
      0.0135,
      new THREE.MeshPhysicalMaterial({ color: 0xe6f4fa, transmission: 1, ior: 1.52, clearcoat: 1, roughness: 0.022 })
    );
    addBox(
      'screen',
      0.168,
      0.082,
      0.0002,
      0,
      0.0131,
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1.35 })
    );
  } else if (url.includes('aqara_switch_s1e')) {
    addBox('body', 0.086, 0.086, 0.0124, 0, 0.0062, new THREE.MeshStandardMaterial({ color: 0x1e2024 }));
    addBox(
      'glass',
      0.083,
      0.083,
      0.0007,
      0,
      0.01255,
      new THREE.MeshPhysicalMaterial({ color: 0xe6f4fa, transmission: 1, ior: 1.52, clearcoat: 1, roughness: 0.022 })
    );
    addBox(
      'screen',
      0.082,
      0.082,
      0.0002,
      0,
      0.0121,
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1.35 })
    );
  } else if (url.includes('aqara_switch_h1_pro')) {
    addBox('body', 0.086, 0.086, 0.0109, 0, 0.00545, new THREE.MeshStandardMaterial({ color: 0x2a2d33 }));
    addBox('ag', 0.084, 0.078, 0.0016, 0.003, 0.01, new THREE.MeshPhysicalMaterial({ color: 0x181b20, clearcoat: 0.35 }));
    addBox('strip', 0.084, 0.006, 0.0012, -0.039, 0.0098, new THREE.MeshStandardMaterial({ color: 0x454a52 }));
    addBox('led', 0.062, 0.0008, 0.0002, -0.03, 0.0108, new THREE.MeshStandardMaterial({ color: 0x99ccff, emissive: 0x66aaff, emissiveIntensity: 1.1 }));
  } else if (url.includes('aqara_switch_d1_2g')) {
    addBox('body', 0.086, 0.086, 0.0109, 0, 0.00545, new THREE.MeshStandardMaterial({ color: 0xf4f3ef }));
    addBox('led', 0.046, 0.0006, 0.0002, -0.029, 0.0108, new THREE.MeshStandardMaterial({ color: 0x77bbff, emissive: 0x5599ff, emissiveIntensity: 1.35 }));
  } else if (url.includes('smart_curtain_motor')) {
    addBox('body', 0.075, 0.28, 0.075, 0, 0, new THREE.MeshStandardMaterial({ color: 0xd6d7da, metalness: 0.65, roughness: 0.32 }));
    addBox('led', 0.061, 0.003, 0.061, -0.112, 0, new THREE.MeshStandardMaterial({ color: 0x88ccff, emissive: 0x55aaff, emissiveIntensity: 1.35 }));
  } else if (url.includes('vrf_thermostat_s3')) {
    addBox('pcba', 0.08, 0.08, 0.006, 0, -0.0035, new THREE.MeshStandardMaterial({ color: 0x111216 }));
    addBox('frame', 0.086, 0.086, 0.0057, 0, 0.00235, new THREE.MeshStandardMaterial({ color: 0x262930, metalness: 0.9 }));
    addBox('ui', 0.0786, 0.0786, 0.0026, 0, 0.0052, new THREE.MeshStandardMaterial({ color: 0x11151d, emissive: 0xffffff, emissiveIntensity: 1.0 }));
    addBox('led', 0.012, 0.0014, 0.001, -0.041, 0.0056, new THREE.MeshStandardMaterial({ color: 0xbbd8ff, emissive: 0x88bbff, emissiveIntensity: 1.1 }));
  } else if (url.includes('aqara_fp2_sensor')) {
    addBox('body', 0.065, 0.065, 0.0316, 0, 0.0048, new THREE.MeshStandardMaterial({ color: 0xf4f4f1 }));
    addBox('trim', 0.065, 0.065, 0.027, 0, -0.0075, new THREE.MeshStandardMaterial({ color: 0x999b98 }));
    addBox('inlay', 0.049, 0.049, 0.0007, 0, 0.02065, new THREE.MeshStandardMaterial({ color: 0x626564 }));
    addBox('led', 0.0032, 0.0032, 0.0006, -0.0205, 0.0207, new THREE.MeshStandardMaterial({ color: 0x3377ff, emissive: 0x2266ff, emissiveIntensity: 1.2 }));
    addBox('ball', 0.04, 0.04, 0.018, 0, -0.0095, new THREE.MeshStandardMaterial({ color: 0x8e9296, metalness: 0.7 }));
  } else if (url.includes('recessed_anti_glare_spotlight')) {
    addBox('body', 0.095, 0.068, 0.095, 0.034, 0, new THREE.MeshStandardMaterial({ color: 0x1b1c20 }));
    addBox('cob', 0.03, 0.003, 0.03, 0.0455, 0, new THREE.MeshStandardMaterial({ color: 0xffd79e, emissive: 0xff9a44, emissiveIntensity: 1.7 }));
  } else if (url.includes('magnetic_track_light_kit')) {
    addBox('track', 1.2, 0.0625, 0.045, -0.03125, 0, new THREE.MeshStandardMaterial({ color: 0x191a1e }));
    addBox('emissive', 1.01, 0.0094, 0.0215, -0.0603, 0, new THREE.MeshStandardMaterial({ color: 0xffe0aa, emissive: 0xffb055, emissiveIntensity: 1.9 }));
  } else if (url.includes('smart_rail_socket')) {
    addBox('rail', 1.0, 0.086, 0.022, 0, 0, new THREE.MeshStandardMaterial({ color: 0x2e333c, metalness: 0.9 }));
    addBox('led', 0.8, 0.004, 0.002, 0, 0.01, new THREE.MeshStandardMaterial({ color: 0x44aaff, emissive: 0x2299ff, emissiveIntensity: 1.2 }));
  } else if (url.includes('bathroom_heater_ceiling')) {
    addBox('frame', 0.6, 0.08, 0.3, -0.04, 0, new THREE.MeshStandardMaterial({ color: 0xf0eee9 }));
    addBox('diffuser', 0.36, 0.007, 0.21, -0.0765, 0, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 1.2 }));
  } else if (url.includes('ceiling_bgm_speaker')) {
    addBox('can', 0.2, 0.08, 0.2, -0.04, 0, new THREE.MeshStandardMaterial({ color: 0xeeeae4 }));
    addBox('grille', 0.175, 0.01, 0.175, -0.075, 0, new THREE.MeshStandardMaterial({ color: 0xd8d6d0, metalness: 0.65 }));
  } else {
    addBox('fallback', 0.1, 0.1, 0.1, 0, 0, new THREE.MeshStandardMaterial({ color: 0xcccccc }));
  }
  return g;
}

function buildDenseMepTestPlan(): FloorPlanSpec {
  const items: FloorPlanSpec['items'] = [];
  let idx = 0;
  const push = (assetId: string, placement: FloorPlanSpec['items'][number]['placement']) => {
    idx += 1;
    items.push({ id: `mep_${idx}_${assetId}`, assetId, label: assetId, roomId: 'living', placement });
  };

  // 21 downlights + 7 spotlights (mirroring Mr.Wang 160sqm live project = 28 lights sharing 1 GLB)
  for (let i = 0; i < 21; i++) {
    push('downlight_fixture', { mode: 'world', position: [1000 + (i % 7) * 800, 1200 + Math.floor(i / 7) * 1200], elevation: 2800 });
  }
  for (let i = 0; i < 7; i++) {
    push('spotlight_fixture', { mode: 'world', position: [1200 + i * 750, 4600], elevation: 2800 });
  }
  // 12 D1 switches (7 single + 5 double) + 4 H1 Pro switches (2 triple + 2 quad) on wall_n & wall_s
  for (let i = 0; i < 7; i++) {
    push('switch_single', { mode: 'wall_attach', wallId: 'wall_n', anchor: 'start', offsetAlongWall: 600 + i * 500, side: 'right', elevation: 1300 });
  }
  for (let i = 0; i < 5; i++) {
    push('switch_double', { mode: 'wall_attach', wallId: 'wall_s', anchor: 'start', offsetAlongWall: 600 + i * 600, side: 'right', elevation: 1300 });
  }
  for (let i = 0; i < 2; i++) {
    push('switch_triple', { mode: 'wall_attach', wallId: 'wall_n', anchor: 'start', offsetAlongWall: 4400 + i * 400, side: 'right', elevation: 1300 });
    push('switch_quad', { mode: 'wall_attach', wallId: 'wall_s', anchor: 'start', offsetAlongWall: 4200 + i * 400, side: 'right', elevation: 1300 });
  }
  // Smart panels, VRF thermostat, rail socket
  push('smart_panel_10', { mode: 'wall_attach', wallId: 'wall_n', anchor: 'start', offsetAlongWall: 5600, side: 'right', elevation: 1400 });
  push('smart_control_panel', { mode: 'wall_attach', wallId: 'wall_w', anchor: 'start', offsetAlongWall: 1800, side: 'right', elevation: 1350 });
  push('smart_control_panel', { mode: 'wall_attach', wallId: 'wall_e', anchor: 'start', offsetAlongWall: 1800, side: 'right', elevation: 1350 });
  push('smart_panel_4', { mode: 'wall_attach', wallId: 'wall_w', anchor: 'start', offsetAlongWall: 2800, side: 'right', elevation: 1350 });
  push('smart_panel_4', { mode: 'wall_attach', wallId: 'wall_e', anchor: 'start', offsetAlongWall: 2800, side: 'right', elevation: 1350 });
  push('vrf_thermostat', { mode: 'wall_attach', wallId: 'wall_w', anchor: 'start', offsetAlongWall: 3600, side: 'right', elevation: 1350 });
  push('smart_rail_socket', { mode: 'wall_attach', wallId: 'wall_e', anchor: 'start', offsetAlongWall: 3800, side: 'right', elevation: 1150 });
  // 6 FP2 ceiling presence sensors + 1 track light + 4 curtain motors + 1 bathroom heater + 1 ceiling BGM speaker
  for (let i = 0; i < 6; i++) {
    push('sensor_motion', { mode: 'world', position: [1500 + i * 900, 2600], elevation: 2480 });
  }
  push('track_light_bar', { mode: 'world', position: [3500, 3100], elevation: 2800 });
  for (let i = 0; i < 4; i++) {
    push('curtain_motor', { mode: 'world', position: [1400 + i * 1400, 5750], elevation: 2520 });
  }
  push('bathroom_heater_ceiling', { mode: 'world', position: [2400, 3800], elevation: 2400 });
  push('ceiling_bgm_speaker', { mode: 'world', position: [4600, 3800], elevation: 2800 });

  return {
    meta: { id: 'issue705_dense_mep', name: 'Issue 705 Dense MEP Test', unit: 'mm' },
    walls: [
      { id: 'wall_n', start: [0, 0], end: [7000, 0], type: 'exterior', thickness: 200 },
      { id: 'wall_e', start: [7000, 0], end: [7000, 6000], type: 'exterior', thickness: 200 },
      { id: 'wall_s', start: [7000, 6000], end: [0, 6000], type: 'exterior', thickness: 200 },
      { id: 'wall_w', start: [0, 6000], end: [0, 0], type: 'exterior', thickness: 200 },
    ],
    openings: [],
    rooms: [{ id: 'living', name: '客厅', type: 'living', polygon: [[200, 200], [6800, 200], [6800, 5800], [200, 5800]] }],
    items,
  };
}

describe('Issue #705 · 真实项目 MEP 智能硬件全量实装 DeepSeek 精模 + GPU Instancing', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('MEP_GLB_ASSET_OVERRIDES 全量覆盖核心硬件且全部为本地 Draco GLB（0 外链），不破坏既有 71/135 总库口径', () => {
    expect(Object.keys(GLB_ASSET_OVERRIDES).length).toBe(71);
    expect(ALL_ASSETS.length).toBe(135);
    expect(getAssetDefinition('smart_rail_socket')).toBeDefined();
    expect(getAssetDefinition('ceiling_bgm_speaker')).toBeDefined();
    expect(getAssetDefinition('bathroom_heater_ceiling')).toBeDefined();

    const requiredIds = [
      'switch_single', 'switch_double', 'switch_triple', 'switch_quad',
      'smart_panel_10', 'smart_control_panel', 'smart_panel_4',
      'vrf_thermostat', 'sensor_motion', 'downlight_fixture', 'spotlight_fixture',
      'track_light_bar', 'curtain_motor', 'smart_rail_socket',
      'bathroom_heater_ceiling', 'ceiling_bgm_speaker',
    ];
    for (const id of requiredIds) {
      const mapping = MEP_GLB_ASSET_OVERRIDES[id];
      expect(mapping, `missing MEP GLB mapping for ${id}`).toBeDefined();
      expect(mapping.url).not.toMatch(/^https?:\/\//i);
      const diskPath = resolveDiskPath(mapping.url);
      expect(fs.existsSync(diskPath), `missing GLB file for ${id}: ${diskPath}`).toBe(true);
      const buf = fs.readFileSync(diskPath);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
      const jsonText = buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8');
      expect(jsonText).not.toMatch(/https?:\/\//i);
      expect(JSON.parse(jsonText).extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');
    }
  });

  it('64 台真实项目 MEP 设备复用 12 个 GLB 原型并合批为 GPU InstancedMesh，零重复下载且扁平化 transmission pass', async () => {
    const loadCounts = new Map<string, number>();
    setGlbLoadHandlerForTest(async (url) => {
      loadCounts.set(url, (loadCounts.get(url) ?? 0) + 1);
      return makeMockPrototype(url);
    });

    const compiled = compileFloorPlan(buildDenseMepTestPlan(), { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled, materials);
    await built.glbReadyPromise;

    const stats = built.getMepInstancingStats!();
    expect(stats.pendingInstances).toBe(64);
    expect(stats.mountedInstances).toBe(64);
    expect(stats.failedUrls).toBe(0);
    expect(stats.uniqueUrlsRequested).toBe(12);
    expect(stats.uniqueUrlsLoaded).toBe(12);
    // 方案 A：俯视开顶模式隐藏 28 盏嵌入式筒射灯黑壳，其余 36 台明装/墙装/吸顶智能硬件正常显示
    expect(stats.activeVisibleInstances).toBe(36);

    // 每个唯一 GLB URL 只拉取 1 次
    for (const [url, count] of loadCounts.entries()) {
      expect(count, `GLB prototype loaded more than once: ${url}`).toBe(1);
    }

    // 校验 GPU InstancedMesh 共享：28 盏筒射灯复用同一组 2 个 InstancedMesh（俯视隐藏 count=0，第一人称完整现身 count=28）
    const instancedRoot = built.root.getObjectByName('mep_glb_instanced_root')!;
    expect(instancedRoot).toBeDefined();
    const instancedMeshes: THREE.InstancedMesh[] = [];
    instancedRoot.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) instancedMeshes.push(obj);
    });
    expect(instancedMeshes.length).toBe(stats.instancedMeshCount);

    const spotMeshes = instancedMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('recessed_anti_glare_spotlight'));
    expect(spotMeshes.length).toBe(2);
    expect(spotMeshes.every((m) => m.count === 0 && !m.visible)).toBe(true);

    // 切换第一人称真实吊顶模式：全部 28 盏深杯筒射灯立即完整现身（总可见实例恢复 64）
    built.setFirstPersonCeilingMode!(true);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(64);
    expect(spotMeshes.every((m) => m.count === 28 && m.visible)).toBe(true);

    // 退出第一人称模式：28 盏嵌入式黑壳立即隐回
    built.setFirstPersonCeilingMode!(false);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(36);
    expect(spotMeshes.every((m) => m.count === 0 && !m.visible)).toBe(true);

    const d1Meshes = instancedMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('aqara_switch_d1_2g'));
    expect(d1Meshes.length).toBe(2);
    expect(d1Meshes.every((m) => m.count === 12)).toBe(true);

    const s1PlusMeshes = instancedMeshes.filter((m) => String(m.userData.mepGlbUrl).includes('aqara_panel_s1_plus'));
    expect(s1PlusMeshes.length).toBe(3);
    expect(s1PlusMeshes.every((m) => m.count === 3)).toBe(true);

    // 零 transmission > 0（防止 WebGLRenderer 触发整场二次 transmission pass）且全部关闭投影与 frustumCulled
    for (const im of instancedMeshes) {
      expect(im.castShadow).toBe(false);
      expect(im.frustumCulled).toBe(false);
      const mat = im.material as THREE.MeshPhysicalMaterial;
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        expect(mat.transmission).toBe(0);
      }
    }

    built.disposeDynamicMaterials();
    materials.dispose();
  });

  it('墙面齐平 (minZ=0) / 吊顶齐平 (maxY=0) / FP2 顶装朝下 (-Y) / 窗帘电机保圆柱比例', () => {
    // 1. 墙面开关/温控器：minZ 严格贴墙 0mm，朝 +Z 突入室内
    const vrfRaw = new THREE.Box3(new THREE.Vector3(-0.043, -0.043, -0.0065), new THREE.Vector3(0.043, 0.043, 0.0065));
    const vrfRes = computeMepAlignedLocalTransform(vrfRaw, { width: 86, height: 86, depth: 13 }, 'center', 'back', {});
    expect(Math.abs(vrfRes.localAlignedBox.min.z)).toBeLessThan(1e-5);
    expect(vrfRes.localAlignedBox.max.z).toBeCloseTo(0.013, 4);

    // 2. 吸顶筒射灯：maxY 严格贴顶 0mm，向 -Y 垂直向下
    const spotRaw = new THREE.Box3(new THREE.Vector3(-0.0475, 0, -0.0475), new THREE.Vector3(0.0475, 0.068, 0.0475));
    const spotRes = computeMepAlignedLocalTransform(spotRaw, { width: 96, height: 58, depth: 96 }, 'top', 'center', {});
    expect(Math.abs(spotRes.localAlignedBox.max.y)).toBeLessThan(1e-5);
    expect(spotRes.localAlignedBox.min.y).toBeCloseTo(-0.058, 4);

    // 3. 顶装 Aqara FP2：+90° X 俯仰使原 +Z 雷达正脸垂直朝下 (-Y)，背面紧贴吊顶 (maxY=0)
    const fp2Raw = new THREE.Box3(new THREE.Vector3(-0.0325, -0.0325, -0.021), new THREE.Vector3(0.0325, 0.0325, 0.021));
    const fp2Res = computeMepAlignedLocalTransform(fp2Raw, { width: 65, height: 42, depth: 65 }, 'top', 'center', { pitchXDeg: 90 });
    expect(Math.abs(fp2Res.localAlignedBox.max.y)).toBeLessThan(1e-5);
    expect(fp2Res.localAlignedBox.min.y).toBeCloseTo(-0.042, 4);
    const frontFaceWorld = new THREE.Vector3(0, 0, 0.021).applyMatrix4(fp2Res.localMatrix);
    expect(frontFaceWorld.y).toBeCloseTo(-0.042, 4);

    // 4. 窗帘电机保圆柱比例：75×280×75 装入 220×64×240 仍为等宽圆柱（不被拉扁成 220mm 宽盒）
    const motorRaw = new THREE.Box3(new THREE.Vector3(-0.0375, -0.14, -0.0375), new THREE.Vector3(0.0375, 0.14, 0.0375));
    const motorRes = computeMepAlignedLocalTransform(motorRaw, { width: 220, height: 240, depth: 64 }, 'top', 'center', { preserveAspect: true });
    const motorSize = motorRes.localAlignedBox.getSize(new THREE.Vector3());
    expect(motorSize.x).toBeCloseTo(motorSize.z, 4);
    expect(motorSize.x).toBeLessThan(0.07);
    expect(Math.abs(motorRes.localAlignedBox.max.y)).toBeLessThan(1e-5);

    // 5. Cover glass transmission 扁平化校验
    const glassMat = new THREE.MeshPhysicalMaterial({ transmission: 1, clearcoat: 1, roughness: 0.02 });
    const tuned = tuneMepHardwareMaterial(glassMat);
    expect((tuned.material as THREE.MeshPhysicalMaterial).transmission).toBe(0);
    expect(tuned.material.transparent).toBe(true);
    expect(tuned.isEmissiveOrGlass).toBe(true);
    glassMat.dispose();
    tuned.material.dispose();
  });

  it('完整保留 Layer-2 拾取代理与包围盒，支持剖切隐藏、MEP 图层开关与 settledBatch 零重影', async () => {
    setGlbLoadHandlerForTest(async (url) => makeMockPrototype(url));

    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled, materials);
    await built.glbReadyPromise;

    // 110㎡ 含 12 开关 + 1 块 10" 屏 + 2 块 4" 屏 = 15 台 MEP 硬件实装（4 个 GLB 原型）
    const statsBefore = built.getMepInstancingStats!();
    expect(statsBefore.mountedInstances).toBe(15);
    expect(statsBefore.uniqueUrlsLoaded).toBe(4);
    expect(statsBefore.activeVisibleInstances).toBe(15);

    // 拾取代理迁移至 Layer 2（0 Draw Call），同时保持可见与有限 Box3
    const livingPanel = built.itemGroups.get('mep_living_panel_10')!;
    expect(livingPanel.group.userData.mepGlbInstanced).toBe(true);
    let pickProxyCount = 0;
    livingPanel.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        expect(obj.layers.isEnabled(0)).toBe(false);
        expect(obj.layers.isEnabled(2)).toBe(true);
        expect(obj.userData.keepUnmerged).toBe(true);
        pickProxyCount += 1;
      }
    });
    expect(pickProxyCount).toBeGreaterThan(0);
    const panelBox = new THREE.Box3().setFromObject(livingPanel.group);
    expect(panelBox.isEmpty()).toBe(false);

    // 启用/关闭 settledBatch 后，Layer-2 拾取代理绝不被还原回 Layer 0（防重影）
    built.setSettledBatchEnabled!(true);
    built.setSettledBatchEnabled!(false);
    livingPanel.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        expect(obj.layers.isEnabled(0)).toBe(false);
        expect(obj.layers.isEnabled(2)).toBe(true);
      }
    });

    // 关闭 MEP 图层 → 所有 MEP InstancedMesh 压缩至 count=0 且不可见
    built.setLayerVisibility({ architecture: true, furniture: true, mep: false, edges: true });
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(0);

    // 恢复 MEP 图层 → 15 台全部恢复
    built.setLayerVisibility({ architecture: true, furniture: true, mep: true, edges: true });
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(15);

    // 剖切 W_MASTER_S 墙（上挂 10" 中控屏 + 客厅四开 + 主卧三开）→ 对应实例隐藏，其余保留
    built.syncCutawayWallAttachments(new Set(['W_MASTER_S']), 420);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(12);

    // 切换 edges 开关后，已降级 MEP 边线不应被恢复 visible=true (🟡-4)
    built.setLayerVisibility({ architecture: true, furniture: true, mep: true, edges: false });
    built.setLayerVisibility({ architecture: true, furniture: true, mep: true, edges: true });
    livingPanel.group.traverse((obj) => {
      if (obj.userData?.isEdgeLine) expect(obj.visible).toBe(false);
    });

    // 清理后 root 中不再残留 mep_glb_instanced_root
    built.disposeDynamicMaterials();
    expect(built.root.getObjectByName('mep_glb_instanced_root')).toBeUndefined();
    materials.dispose();
  });

  it('r2 🔴-1 回归：先 prewarmSettledBatch/setSettledBatchEnabled(true) 后异步解析 MEP GLB，Layer-2 代理绝不被打回 Layer 0', async () => {
    const pendingResolvers: Array<() => void> = [];
    const swappedEvents: string[] = [];
    setGlbLoadHandlerForTest(
      (url) =>
        new Promise<THREE.Group>((resolve) => {
          pendingResolvers.push(() => resolve(makeMockPrototype(url)));
        })
    );

    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled, materials, {
      onGlbAssetSwapped: ({ assetId }) => swappedEvents.push(assetId),
    });

    // 模拟生产冷启动并发时序：MEP GLB 尚未到达前，先触发 prewarm + settledBatch(true)
    built.prewarmSettledBatch!();
    built.setSettledBatchEnabled!(true);
    expect(built.getSettledBatchStats!().active).toBe(true);

    // 随后异步分批释放所有 GLB（触发 onBatchMounted -> disposeMainSettledBatch -> rebuild）
    while (pendingResolvers.length > 0) {
      pendingResolvers.shift()!();
      await Promise.resolve();
    }
    await built.glbReadyPromise;
    await new Promise((r) => setTimeout(r, 0));

    // 🟡-2：MEP 批挂载后通知 onGlbAssetSwapped 以唤醒按需渲染
    expect(swappedEvents.length).toBeGreaterThan(0);

    const assertAllMepProxiesStayLayer2 = (stage: string) => {
      let checkedMeshes = 0;
      for (const { group, resolved } of built.itemGroups.values()) {
        if (!MEP_GLB_ASSET_OVERRIDES[resolved.asset.id]) continue;
        expect(group.userData.mepGlbInstanced, `${stage}: ${resolved.spec.id}`).toBe(true);
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.layers.isEnabled(0), `${stage}: ${resolved.spec.id} leaked to Layer 0`).toBe(false);
            expect(obj.layers.isEnabled(2), `${stage}: ${resolved.spec.id} missing Layer 2`).toBe(true);
            checkedMeshes += 1;
          }
        });
      }
      expect(checkedMeshes).toBeGreaterThan(0);
    };

    assertAllMepProxiesStayLayer2('after async GLB settle');
    built.setSettledBatchEnabled!(false);
    assertAllMepProxiesStayLayer2('after setSettledBatchEnabled(false)');
    built.setSettledBatchEnabled!(true);
    built.invalidateSettledBatch!();
    assertAllMepProxiesStayLayer2('after invalidateSettledBatch()');

    built.disposeDynamicMaterials();
    materials.dispose();
  });

  it('r2 🔴-2 + 🟡-1 回归：2D 平面图与 Hero p<0.88 蓝图态下 MEP 实例零悬浮；smart_rail_socket 居中无 +43mm 偏移', async () => {
    // 🟡-1: smart_rail_socket 程序化回退/拾取代理与 GLB 同中心（y ∈ [-43, +43]mm）
    const railDef = getAssetDefinition('smart_rail_socket')!;
    const materials = createWhiteModelMaterials();
    const railFallback = railDef.build({ size: railDef.defaultSize, materials, showEdges: false });
    const railBox = new THREE.Box3().setFromObject(railFallback);
    expect(railBox.min.y).toBeCloseTo(-0.043, 3);
    expect(railBox.max.y).toBeCloseTo(0.043, 3);

    // 🔴-2a: 同步与异步进入 2D / Hero p=0..0.80 态时，所有 MEP InstancedMesh 必须完全隐藏
    const pendingResolvers: Array<() => void> = [];
    setGlbLoadHandlerForTest(
      (url) =>
        new Promise<THREE.Group>((resolve) => {
          pendingResolvers.push(() => resolve(makeMockPrototype(url)));
        })
    );

    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const built = buildThreeFloorPlan(compiled, materials);
    const morph = createBlueprintMorphController(compiled);
    const cam = new THREE.PerspectiveCamera(45, 1.6, 0.1, 100);
    const target = new THREE.Vector3();
    const finalCamPos = new THREE.Vector3(6, 12, 14);
    const finalTarget = new THREE.Vector3(5, 0, 5);

    // 模拟 FloorPlanViewport Hero 首屏初始化（setMorphState(0,0) + holder.scale=0.0001 在 GLB 到达之前）
    built.architecturalPolish.setMorphState(0, 0);
    for (const { group } of built.itemGroups.values()) {
      group.scale.set(0.0001, 0.0001, 0.0001);
      group.updateMatrix();
    }

    while (pendingResolvers.length > 0) {
      pendingResolvers.shift()!();
      await Promise.resolve();
    }
    await built.glbReadyPromise;

    const instRoot = built.root.getObjectByName('mep_glb_instanced_root')!;
    expect(instRoot).toBeDefined();
    expect(instRoot.visible).toBe(false);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(0);

    // Hero p = 0 与 p = 0.80（墙体/家具已升起但 tier-2 MEP 尚未到达 p=0.88）均不可悬浮显示
    for (const p of [0, 0.45, 0.80]) {
      morph.applyHeroProgress(p, 'night', built, cam, target, finalCamPos, finalTarget, 45);
      expect(built.getMepInstancingStats!().activeVisibleInstances, `Hero p=${p} must hide MEP`).toBe(0);
      instRoot.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          expect(obj.count, `Hero p=${p} InstancedMesh.count`).toBe(0);
          expect(obj.visible, `Hero p=${p} InstancedMesh.visible`).toBe(false);
        }
      });
    }

    // Hero p = 1.0 → 全部 15 台 MEP 硬件正常恢复
    morph.applyHeroProgress(1.0, 'night', built, cam, target, finalCamPos, finalTarget, 45);
    expect(instRoot.visible).toBe(true);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(15);

    // 切回 2D 平面图模式（applyFlat2DPose）→ 全部 15 台 MEP 硬件立刻隐藏，绝不悬浮于 2D 图纸上方
    morph.skip(built, '2d');
    expect(instRoot.visible).toBe(false);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(0);

    // 切回 3D 完整模式（applyFull3DPose）→ 全部 15 台 MEP 硬件恢复
    morph.skip(built, '3d');
    expect(instRoot.visible).toBe(true);
    expect(built.getMepInstancingStats!().activeVisibleInstances).toBe(15);

    morph.dispose();
    built.disposeDynamicMaterials();
    materials.dispose();
  });
});
