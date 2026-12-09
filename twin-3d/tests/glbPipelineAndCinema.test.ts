import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createPoweredResidenceFxController,
  createSceneInteractionFxOverlay,
} from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { DEFAULT_STUDIO_VISUAL_CONFIG } from '../src/core/assetCatalogConfig';
import {
  CINEMA_CAMERA_PRESETS,
  applyBreathingCameraPose,
  computeCinemaCameraPose,
} from '../src/core/cinemaCameras';
import {
  getGlbLoaderStats,
  getLoadedGlbCount,
  getSharedGlbLoader,
  inferGlbMaterialSlot,
  isGlbUrlCached,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
  type GlbAssetMapping,
  type GlbLoadingProgressSnapshot,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { CinemaCameraPresetId } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import {
  EEVEE_PROTOCOL_VERSION,
  parseEeveeInboundMessage,
  type EeveeOutboundMessage,
  type EeveeTransportAdapter,
} from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function createMockRawGlb(options?: { withTexture?: boolean; width?: number; height?: number; depth?: number }): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(options?.width ?? 2.4, options?.height ?? 1.8, options?.depth ?? 1.2);
  let mat: THREE.MeshStandardMaterial;
  if (options?.withTexture) {
    const tex = new THREE.DataTexture(new Uint8Array([180, 140, 100, 255]), 1, 1);
    tex.needsUpdate = true;
    mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.1,
      metalness: 0.1,
    });
  } else {
    mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(1.5, 2.0, -0.8);
  group.add(mesh);
  return group;
}

describe('Issue #392: Meshopt/Draco GLB pipeline, luxury_dark materials, #387 FX compatibility & cinema cameras', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('registers local MeshoptDecoder and local Draco path with zero external CDN', () => {
    const loader = getSharedGlbLoader() as unknown as { meshoptDecoder?: unknown };
    expect(loader.meshoptDecoder).toBeTruthy();

    const stats = getGlbLoaderStats();
    expect(stats.localDracoPath).toBe('./draco/');
    expect(stats.localDracoPath).not.toMatch(/^https?:\/\//i);

    // 校验 17 件已登记精模 GLB 文件全部落地于 twin-3d/public/models/，且总大小严控在 1.5 MB 内
    const overrideEntries = Object.entries(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides);
    expect(overrideEntries.length).toBe(17);
    let totalBytes = 0;
    for (const [assetId, mapping] of overrideEntries) {
      expect(mapping.url, assetId).toMatch(/^\.\/models\/[a-z0-9_]+\.glb$/);
      const diskPath = path.resolve(__dirname, '../public', mapping.url.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath), `missing GLB file for ${assetId}: ${diskPath}`).toBe(true);
      totalBytes += fs.statSync(diskPath).size;
    }
    expect(totalBytes).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('infers luxury_dark semantic material slots for all 17 curated Windows models and tunes PBR textures', async () => {
    const expectedSlots: Record<string, string> = {
      fridge_double: 'appliance_glass',
      range_hood: 'appliance_glass',
      toilet_standard: 'ceramic',
      shower_set: 'brushed_metal',
      bed_double: 'fabric_sofa',
      desk_study: 'warm_wood',
      office_chair: 'fabric_sofa',
      tv_wall: 'appliance_glass',
      sofa_curved: 'fabric_sofa',
      armchair: 'fabric_sofa',
      coffee_table_round_set: 'warm_wood',
      side_table_round: 'warm_wood',
      dining_chair: 'fabric_sofa',
      potted_plant: 'foliage',
      indoor_planter: 'foliage',
      art_pedestal: 'warm_wood',
      nightstand: 'warm_wood',
    };
    for (const [assetId, slot] of Object.entries(expectedSlots)) {
      expect(inferGlbMaterialSlot(assetId), assetId).toBe(slot);
    }

    const materials = createWhiteModelMaterials('night');
    try {
      setGlbLoadHandlerForTest(async (url, onProgress) => {
        onProgress?.(4096, 4096);
        return createMockRawGlb({ withTexture: url.includes('textured') });
      });

      // 1. 无贴图白模 GLB -> luxury_dark 自动分配语义材质槽
      const whiteGlb = await loadNormalizedGlbAsset(
        { url: './models/sofa_curved.glb', preserveAspect: false },
        { width: 2200, depth: 950, height: 820 },
        'bottom',
        'center',
        materials,
        { assetId: 'sofa_curved' }
      );
      expect(whiteGlb.userData.glbMaterialMode).toBe('luxury_dark');
      expect(whiteGlb.userData.glbSlotAssignedMeshCount).toBeGreaterThan(0);
      const box = new THREE.Box3().setFromObject(whiteGlb);
      const size = new THREE.Vector3();
      box.getSize(size);
      expect(size.x).toBeCloseTo(2.2, 2);
      expect(size.y).toBeCloseTo(0.82, 2);
      expect(size.z).toBeCloseTo(0.95, 2);
      expect(box.min.y).toBeCloseTo(0, 2);

      // 2. 带 PBR 贴图 GLB -> 保留贴图并调优暗夜粗糙度与 sRGB
      const pbrGlb = await loadNormalizedGlbAsset(
        { url: './models/textured_table.glb' },
        { width: 1200, depth: 800, height: 750 },
        'bottom',
        'center',
        materials,
        { assetId: 'desk_study' }
      );
      expect(pbrGlb.userData.glbPreservedPbrMeshCount).toBe(1);
      let foundPreserved = false;
      pbrGlb.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          if (obj.material.userData.glbPreservedPbr) {
            foundPreserved = true;
            expect(obj.material.roughness).toBeGreaterThanOrEqual(0.36);
            expect(obj.material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
          }
        }
      });
      expect(foundPreserved).toBe(true);

      // 3. 兼容 white_sculpture 模式
      const sculptGlb = await loadNormalizedGlbAsset(
        { url: './models/sofa_curved.glb', materialMode: 'white_sculpture' },
        { width: 2000, depth: 900, height: 800 },
        'bottom',
        'center',
        materials,
        { assetId: 'sofa_curved' }
      );
      expect(sculptGlb.userData.glbMaterialMode).toBe('white_sculpture');
      expect(isGlbUrlCached('./models/sofa_curved.glb')).toBe(true);
    } finally {
      materials.dispose();
    }
  });

  it('hot-swaps GLBs with real progress reporting, silent fallback on failure, and zero regression on #387 powered FX', async () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const progressEvents: GlbLoadingProgressSnapshot[] = [];
    const swappedItems: Array<{ itemId: string; assetId: string; fromCache: boolean }> = [];

    setGlbLoadHandlerForTest(async (url, onProgress) => {
      if (url.includes('broken')) {
        throw new Error('simulated 404');
      }
      onProgress?.(2048, 4096);
      onProgress?.(4096, 4096);
      return createMockRawGlb();
    });

    const testOverrides: Record<string, GlbAssetMapping> = {
      fridge_double: { url: './models/fridge_double.glb', materialSlot: 'appliance_glass' },
      range_hood: { url: './models/range_hood.glb', materialSlot: 'appliance_glass' },
      tv_wall: { url: './models/tv_wall.glb', materialSlot: 'appliance_glass' },
      toilet_standard: { url: './models/toilet_standard.glb', materialSlot: 'ceramic' },
      sofa_curved: { url: './models/sofa_curved.glb', materialSlot: 'fabric_sofa' },
      washer_dryer: { url: './models/broken_washer.glb', materialSlot: 'appliance_glass' },
    };

    const built = buildThreeFloorPlan(compiled, materials, {
      glbOverrides: testOverrides,
      onGlbProgress: (snap) => progressEvents.push(snap),
      onGlbAssetSwapped: ({ itemId, assetId, fromCache }) => {
        swappedItems.push({ itemId, assetId, fromCache });
      },
    });

    const scene = new THREE.Scene();
    scene.add(built.root);
    const fxCtrl = createPoweredResidenceFxController(compiled, built);
    const interactionFx = createSceneInteractionFxOverlay(scene);
    scene.add(fxCtrl.root);

    try {
      const finalSnap = await built.glbReadyPromise;
      expect(finalSnap.done).toBe(true);
      expect(finalSnap.percent).toBe(100);
      expect(finalSnap.failedCount).toBe(1);
      expect(finalSnap.loadedCount).toBe(finalSnap.totalCount);
      expect(progressEvents.length).toBeGreaterThanOrEqual(2);
      expect(progressEvents[progressEvents.length - 1].done).toBe(true);

      // 成功的 5 类资产（含 2 件 toilet_standard = 共 6 实例）完成热替换
      expect(built.getLoadedGlbCount()).toBe(6);
      expect(swappedItems.length).toBe(6);
      expect(getLoadedGlbCount()).toBe(5);

      // 失败的 washer_dryer 静默保留程序化模型，不白屏不报错
      const washerEntry = [...built.itemGroups.values()].find(
        (e) => e.resolved.asset.id === 'washer_dryer'
      );
      expect(washerEntry).toBeDefined();
      expect(washerEntry?.group.children.length).toBeGreaterThan(0);
      expect(washerEntry?.group.userData.glbSwapped).toBeUndefined();

      // 已热替换的用电设备完整保留 interactiveDevice 标记，#387 悬停/点击/运行特效零退化
      const fridgeEntry = [...built.itemGroups.values()].find(
        (e) => e.resolved.asset.id === 'fridge_double'
      );
      expect(fridgeEntry?.group.userData.glbSwapped).toBe(true);
      expect(fridgeEntry?.group.userData.interactiveDevice).toBe(true);

      interactionFx.setHoverTarget(fridgeEntry!.group, 0x67e8f9);
      expect(interactionFx.getHoverActive()).toBe(true);
      interactionFx.triggerClickPulse(fridgeEntry!.group, 0x67e8f9);
      expect(interactionFx.getActivePulseCount()).toBe(1);
      interactionFx.update(0.016, 0.2);

      const smartState = deriveSmartHomeState(compiled, 'home');
      expect(() => fxCtrl.update(smartState, 0.016, 1.0)).not.toThrow();

      // 静态合批在热替换后可正常开启并压低 Draw Calls，同时总三角面稳控在预算内
      built.setSettledBatchEnabled?.(true);
      let visibleTris = 0;
      let visibleMeshes = 0;
      built.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.layers.isEnabled(0)) return;
        let p: THREE.Object3D | null = obj.parent;
        while (p) {
          if (!p.visible) return;
          p = p.parent;
        }
        visibleMeshes += 1;
        const g = obj.geometry;
        if (g.index) visibleTris += g.index.count / 3;
        else if (g.attributes.position) visibleTris += g.attributes.position.count / 3;
      });
      expect(visibleTris).toBeLessThan(90_000);
      expect(visibleMeshes).toBeLessThan(80);
      built.setSettledBatchEnabled?.(false);
    } finally {
      interactionFx.dispose();
      fxCtrl.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('computes 4 distinct architectural cinema camera poses, subtle breathing motion, and engine protocol', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(CINEMA_CAMERA_PRESETS.map((p) => p.labelZh)).toEqual([
      '全景沙盘',
      '客厅黄金角',
      '主卧氛围',
      '厨卫特写',
    ]);

    const ids: CinemaCameraPresetId[] = ['overview', 'living_golden', 'master_mood', 'kitchen_bath'];
    const poses = ids.map((id) => computeCinemaCameraPose(compiled, id));
    for (const pose of poses) {
      expect(Number.isFinite(pose.pos.x)).toBe(true);
      expect(Number.isFinite(pose.pos.y)).toBe(true);
      expect(Number.isFinite(pose.pos.z)).toBe(true);
      expect(pose.fov).toBeGreaterThanOrEqual(28);
      expect(pose.fov).toBeLessThanOrEqual(42);
    }
    // 四个机位视角彼此明显区分
    expect(poses[0].pos.distanceTo(poses[1].pos)).toBeGreaterThan(2);
    expect(poses[1].target.distanceTo(poses[2].target)).toBeGreaterThan(2);
    expect(poses[2].target.distanceTo(poses[3].target)).toBeGreaterThan(2);

    // 呼吸微运镜振幅温和（< 0.65m）
    const out = new THREE.Vector3();
    applyBreathingCameraPose(poses[0].pos, poses[0].target, 4.0, out);
    const drift = out.distanceTo(poses[0].pos);
    expect(drift).toBeGreaterThan(0.01);
    expect(drift).toBeLessThan(0.65);

    // 校验新协议字段与引擎状态流转
    expect(
      parseEeveeInboundMessage({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'eevee:camera_focus',
        cinemaPreset: 'living_golden',
      }).ok
    ).toBe(true);
    expect(
      parseEeveeInboundMessage({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'eevee:set_viewport_active',
        active: false,
      }).ok
    ).toBe(true);

    const outbound: EeveeOutboundMessage[] = [];
    const transport: EeveeTransportAdapter = {
      name: 'test-mem',
      connect() {},
      send(msg: EeveeOutboundMessage) {
        outbound.push(msg);
      },
      disconnect() {},
    };
    const engine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    engine.connectTransport(transport);

    engine.receiveRawMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:camera_focus',
      cinemaPreset: 'kitchen_bath',
    });
    expect(engine.getSnapshot().cinemaCameraPreset).toBe('kitchen_bath');
    expect(engine.getSnapshot().cinemaCameraRequestSeq).toBe(1);

    engine.receiveRawMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_viewport_active',
      active: false,
    });
    expect(engine.getSnapshot().viewportActive).toBe(false);

    engine.emitLoadingProgress({
      percent: 64,
      stage: '正在加载精选家居模型 (5/8)',
      loadedCount: 5,
      totalCount: 8,
      loadedBytes: 320_000,
      totalBytes: 500_000,
      done: false,
    });
    const lastProgress = [...outbound].reverse().find((m) => m.kind === 'twin:loading_progress');
    expect(lastProgress).toMatchObject({
      kind: 'twin:loading_progress',
      percent: 64,
      loadedCount: 5,
      totalCount: 8,
      done: false,
    });
    engine.disconnectTransport();
  });
});
