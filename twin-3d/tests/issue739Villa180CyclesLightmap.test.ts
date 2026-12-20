import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  computeRoomLightPowerTargets,
  createCyclesLightmapController,
  createCyclesLightmapSharedUniforms,
} from '../src/core/cyclesLightmapSystem';
import {
  buildWallLightmapAtlas,
  computeFloorLightmapDomain,
  computeFloorLightmapUv,
  getLightmapPackUrls,
  isCyclesLightmapPlan,
} from '../src/core/cyclesLightmapUv';
import { createWhiteModelMaterials } from '../src/core/materials';
import { getWallGeometry } from '../src/core/placementSolver';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { computeVisualProfile } from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');

function makeMockTex(r: number, g: number, b: number, colorSpace: THREE.ColorSpace): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

describe('Issue #739 · 180㎡ 双车位人车家别墅（villa_garage_180）Cycles OptiX 整屋+庭院光影烘焙', () => {
  const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
  const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
  const compiledCustom = compileFloorPlan(
    { ...VILLA_GARAGE_180_PLAN, meta: { ...VILLA_GARAGE_180_PLAN.meta, id: 'custom_client_villa_739' } },
    {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    }
  );

  it('为 villa_garage_180 生成零重叠 52 面墙体 UV2 图集与完整地面域（含户外露台 floorDeck、双车库 floorGarage、门廊 floorPorch 与地毯 rugFabric）', () => {
    expect(isCyclesLightmapPlan('villa_garage_180')).toBe(true);
    expect(isCyclesLightmapPlan('reference_residence_110')).toBe(true);
    expect(isCyclesLightmapPlan('custom_client_villa_739')).toBe(false);

    const domain = computeFloorLightmapDomain(compiled180.boundsMm);
    expect(domain.span).toBeCloseTo(21.1, 2);
    const uvTerrace = computeFloorLightmapUv(10.85, 2.65, domain);
    const uvGarage = computeFloorLightmapUv(3.61, 16.11, domain);
    expect(uvTerrace[0]).toBeGreaterThan(0.05);
    expect(uvTerrace[0]).toBeLessThan(0.95);
    expect(uvGarage[1]).toBeGreaterThan(0.5);
    expect(uvGarage[1]).toBeLessThan(0.98);

    const wallGeos = new Map(compiled180.spec.walls.map((w) => [w.id, getWallGeometry(w, compiled180.standards)]));
    const trims = new Map(
      compiled180.spec.walls.map((w) => {
        const g = wallGeos.get(w.id)!;
        const p = computeVisualProfile(g);
        return [w.id, { startExtMm: p.visualThickMm * 0.5, endExtMm: p.visualThickMm * 0.5 }];
      })
    );
    const atlas = buildWallLightmapAtlas(compiled180.spec.walls, wallGeos, trims);
    expect(atlas.rects).toHaveLength(compiled180.spec.walls.length * 2);
    expect(atlas.pxPerMeter).toBeGreaterThanOrEqual(60);
    for (let i = 0; i < atlas.rects.length; i++) {
      const a = atlas.rects[i];
      for (let j = i + 1; j < atlas.rects.length; j++) {
        const b = atlas.rects[j];
        const overlapX = Math.min(a.u0 + a.uSpan, b.u0 + b.uSpan) - Math.max(a.u0, b.u0);
        const overlapY = Math.min(a.v0 + a.vSpan, b.v0 + b.vSpan) - Math.max(a.v0, b.v0);
        expect(overlapX > 0 && overlapY > 0, `overlap ${a.wallId}:${a.side} vs ${b.wallId}:${b.side}`).toBe(false);
      }
    }

    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled180, materials);
      expect(built.architecture.floorLightmapDomain).not.toBeNull();
      expect(built.architecture.wallLightmapAtlas).not.toBeNull();

      for (const role of ['floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch', 'rugFabric'] as const) {
        expect(
          (materials.get(role) as THREE.MeshStandardMaterial).userData.cyclesFloorLightmapBound,
          `${role} must bind floor Cycles lightmap shader`
        ).toBe(true);
      }
      expect((materials.get('wall') as THREE.MeshPhysicalMaterial).userData.cyclesWallLightmapBound).toBe(true);

      const boundFloorMats = new Set([
        materials.get('floor'),
        materials.get('floorWood'),
        materials.get('floorWet'),
        materials.get('floorGarage'),
        materials.get('floorDeck'),
        materials.get('floorPorch'),
      ]);
      const seenUv1Roles = new Set<THREE.Material>();
      built.architecture.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (boundFloorMats.has(obj.material as THREE.Material) && obj.geometry.getAttribute('uv1')) {
          seenUv1Roles.add(obj.material as THREE.Material);
        }
      });
      expect(seenUv1Roles.has(materials.get('floorDeck'))).toBe(true);
      expect(seenUv1Roles.has(materials.get('floorGarage'))).toBe(true);
      expect(seenUv1Roles.has(materials.get('floorPorch'))).toBe(true);

      built.setSettledBatchEnabled?.(true);
      const batchGroup = built.root.getObjectByName('settled_static_batch');
      expect(batchGroup).toBeDefined();
      let batchedWallHasUv1 = false;
      batchGroup?.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === materials.get('wall') && obj.geometry.getAttribute('uv1')) {
          batchedWallHasUv1 = true;
        }
      });
      expect(batchedWallHasUv1).toBe(true);
      // Single-instance floorDeck/floorGarage keep uv1 intact on visible architecture/batch meshes
      let visibleDeckHasUv1 = false;
      built.root.traverseVisible((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === materials.get('floorDeck') && obj.geometry.getAttribute('uv1')) {
          visibleDeckHasUv1 = true;
        }
      });
      expect(visibleDeckHasUv1).toBe(true);
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('支持 day ↔ night 平滑插值、离家全关灯 15 房严格归零（含露台与车库，绝不死亮）以及单房独立开关', async () => {
    const { uniforms, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const loadedUrls: string[] = [];
    const ctrl = createCyclesLightmapController(compiled180, uniforms, {
      textureLoader: async (url, cs) => {
        loadedUrls.push(url);
        return makeMockTex(196, 178, 152, cs);
      },
    });
    await new Promise((r) => setTimeout(r, 10));

    try {
      const expected = getLightmapPackUrls('villa_garage_180');
      expect(ctrl.supported).toBe(true);
      expect(ctrl.isLoaded()).toBe(true);
      expect(loadedUrls).toEqual([
        expected.floorDay,
        expected.floorNight,
        expected.floorAo,
        expected.wallsDay,
        expected.wallsNight,
        expected.wallsAo,
      ]);

      const homeState = applySmartScene(deriveSmartHomeState(compiled180), 'home', compiled180);
      const awayState = applySmartScene(homeState, 'away', compiled180);

      for (let i = 0; i < 45; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: homeState });
      }
      expect(uniforms.uLmBlend.value).toBeGreaterThan(0.99);
      expect(uniforms.uLmNightMix.value).toBeGreaterThan(0.99);

      const sampleRoomByte = (roomId: string): number => {
        const rm = compiled180.roomMetrics.find((r) => r.id === roomId)!;
        const [u, v] = computeFloorLightmapUv(rm.centroidMm[0] / 1000, rm.centroidMm[1] / 1000, ctrl.domain!);
        const px = Math.min(127, Math.max(0, Math.floor(u * 128)));
        const py = Math.min(127, Math.max(0, Math.floor(v * 128)));
        const data = uniforms.uRoomLightMask.value.image.data as Uint8Array;
        return data[(py * 128 + px) * 4];
      };

      expect(sampleRoomByte('villa_living_dining')).toBeGreaterThan(150);
      expect(sampleRoomByte('villa_entry')).toBeGreaterThan(140);
      expect(sampleRoomByte('villa_master_bed')).toBeGreaterThan(110);
      // Issue #778: 默认归家欢迎情景点亮 180㎡ 车库 4000K 迎宾光、露台景观灯、门厅过厅与主卫；单独关闭单房后立即归零
      expect(sampleRoomByte('villa_terrace')).toBeGreaterThan(130);
      expect(sampleRoomByte('villa_garage')).toBeGreaterThan(140);

      const terraceGarageOff = {
        ...homeState,
        lights: homeState.lights.map((l) =>
          l.roomId === 'villa_terrace' || l.roomId === 'villa_garage' ? { ...l, on: false } : l
        ),
      };
      for (let i = 0; i < 60; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: terraceGarageOff });
      }
      expect(sampleRoomByte('villa_terrace')).toBe(0);
      expect(sampleRoomByte('villa_garage')).toBe(0);

      // 离家全关灯：全部 15 房 + 外缘均归零（绝不死亮！）
      for (let i = 0; i < 60; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: awayState });
      }
      const awayTargets = computeRoomLightPowerTargets(compiled180, awayState);
      expect(awayTargets).toHaveLength(15);
      expect(Array.from(awayTargets).every((v) => v === 0)).toBe(true);
      const maskData = uniforms.uRoomLightMask.value.image.data as Uint8Array;
      let maxByte = 0;
      for (let i = 0; i < 128 * 128; i++) {
        if (maskData[i * 4] > maxByte) maxByte = maskData[i * 4];
      }
      expect(maxByte).toBe(0);

      // 日间插值验证：午后晴天平滑回落至 nightMix ≈ 0
      const midday = computePhysicalSolarLighting(13.2, 'clear');
      for (let i = 0; i < 60; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: midday.indoorWarmBalance, theme: 'sunny', smartState: homeState });
      }
      expect(uniforms.uLmNightMix.value).toBeLessThan(0.15);
    } finally {
      ctrl.dispose();
      disposeFallbacks();
    }
  });

  it('110㎡ ↔ 180㎡ 反复切换 4 轮零 VRAM/Texture 泄漏，且客户自定义户型保持 0 请求零回归', async () => {
    const { uniforms, fallbacks, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const disposeSpies: Array<ReturnType<typeof vi.spyOn>> = [];

    try {
      const sequence = [compiled110, compiled180, compiled110, compiled180] as const;
      for (const plan of sequence) {
        const ctrl = createCyclesLightmapController(plan, uniforms, {
          textureLoader: async (_url, cs) => {
            const tex = makeMockTex(180, 170, 150, cs);
            disposeSpies.push(vi.spyOn(tex, 'dispose'));
            return tex;
          },
        });
        await new Promise((r) => setTimeout(r, 10));
        expect(ctrl.isLoaded()).toBe(true);
        ctrl.dispose();
        // Dispose 后共享 uniform 立即切回 1x1 fallback，绝不悬空引用已释放贴图
        expect(uniforms.uLmFloorDay.value).toBe(fallbacks.floorDay);
        expect(uniforms.uLmFloorNight.value).toBe(fallbacks.floorNight);
        expect(uniforms.uLmFloorAo.value).toBe(fallbacks.floorAo);
        expect(uniforms.uLmWallsDay.value).toBe(fallbacks.wallsDay);
        expect(uniforms.uLmWallsNight.value).toBe(fallbacks.wallsNight);
        expect(uniforms.uLmWallsAo.value).toBe(fallbacks.wallsAo);
        expect(uniforms.uLmBlend.value).toBe(0);
      }

      expect(disposeSpies).toHaveLength(24);
      for (const spy of disposeSpies) {
        expect(spy).toHaveBeenCalledTimes(1);
      }

      // 客户自定义户型严格零请求
      const customLoader = vi.fn(async (_url: string, cs: THREE.ColorSpace) => makeMockTex(128, 128, 128, cs));
      const customCtrl = createCyclesLightmapController(compiledCustom, uniforms, { textureLoader: customLoader });
      try {
        expect(customCtrl.supported).toBe(false);
        expect(customCtrl.getStatus().requestedUrls).toEqual([]);
        expect(customLoader).not.toHaveBeenCalled();
        expect(uniforms.uLmBlend.value).toBe(0);
      } finally {
        customCtrl.dispose();
      }
    } finally {
      disposeFallbacks();
    }
  });

  it('public/models/lightmaps/villa_garage_180/ 6 张 Cycles OptiX WebP 贴图落盘完整、RIFF/WEBP 合法且总计 <= 2.5 MiB', () => {
    const urls = getLightmapPackUrls('villa_garage_180');
    const allUrls = [urls.floorDay, urls.floorNight, urls.floorAo, urls.wallsDay, urls.wallsNight, urls.wallsAo];
    let totalBytes = 0;
    for (const url of allUrls) {
      const diskPath = path.join(REPO_PUBLIC_DIR, url.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath), `missing baked lightmap: ${diskPath}`).toBe(true);
      const buf = fs.readFileSync(diskPath);
      expect(buf.length, `${url} non-empty`).toBeGreaterThan(4096);
      expect(buf.subarray(0, 4).toString('ascii'), `${url} RIFF header`).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii'), `${url} WEBP signature`).toBe('WEBP');
      totalBytes += buf.length;
    }
    expect(totalBytes, 'villa_garage_180 6 WebPs <= 2.5 MiB').toBeLessThanOrEqual(2.5 * 1024 * 1024);
  });
});
