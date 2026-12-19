import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { filterCatalog } from '../src/assets/assetLabCatalog';
import { BLENDER_HARDWARE_GLBS, findBlenderHardwareById } from '../src/assets/blenderHardwareCatalog';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import {
  BLENDER_PACK_EXTERNAL_GLB_OVERRIDES,
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { resolveFallbackAssetId } from '../src/core/placementSolver';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { getZonePreset } from '../src/presets';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const HARDWARE_9_IDS = [
  'smart_entry_door_lock',
  'recessed_anti_glare_spotlight',
  'magnetic_track_light_kit',
  'linear_cove_light_module',
  'bathroom_heater_ceiling',
  'aqara_fp2_sensor',
  'vrf_thermostat_s3',
  'smart_rail_socket',
  'ceiling_bgm_speaker',
] as const;

const CATALOG_10_SPECS: ReadonlyArray<{
  id: string;
  size: [number, number, number];
  section: 'living' | 'kitchen' | 'bathroom' | 'outdoor';
  queries: readonly string[];
}> = [
  { id: 'water_bar_island', size: [1600, 900, 1109], section: 'kitchen', queries: ['水吧岛台', '西厨水吧', 'water bar island'] },
  { id: 'laundry_sink_cabinet', size: [1000, 600, 1198], section: 'bathroom', queries: ['家政洗衣盆', '陶瓷洗衣盆', 'laundry sink cabinet'] },
  { id: 'oven_tall_cabinet', size: [650, 600, 2300], section: 'kitchen', queries: ['蒸烤箱高柜', '双联蒸烤箱', 'oven tall cabinet'] },
  { id: 'smart_drying_rack', size: [1300, 320, 120], section: 'outdoor', queries: ['电动晾衣机', '隐藏晾衣架', 'smart drying rack'] },
  { id: 'interior_flush_door', size: [900, 80, 2350], section: 'outdoor', queries: ['通顶室内门', '隐形室内门', 'interior flush door'] },
  { id: 'panoramic_sliding_window', size: [2800, 140, 2400], section: 'outdoor', queries: ['三联动推拉窗', '极窄推拉窗', 'panoramic sliding window'] },
  { id: 'walnut_slat_wall_panel', size: [1200, 45, 2600], section: 'living', queries: ['胡桃木格栅', '木格栅护墙板', 'walnut slat wall panel'] },
  { id: 'stone_tv_feature_wall', size: [2800, 160, 2600], section: 'living', queries: ['岩板电视背景墙', '悬空背景墙', 'stone tv feature wall'] },
  { id: 'minimal_baseboard_footlight', size: [1200, 25, 80], section: 'outdoor', queries: ['暗装踢脚线', '感应地脚灯', 'minimal baseboard footlight'] },
  { id: 'recessed_curtain_pelmet', size: [2400, 220, 160], section: 'outdoor', queries: ['电动窗帘盒', '双轨窗帘盒', 'recessed curtain pelmet'] },
];

const ALL_19_IDS = [...HARDWARE_9_IDS, ...CATALOG_10_SPECS.map((s) => s.id)] as const;

function parseGlbJson(diskPath: string): {
  extensionsUsed?: string[];
  materials?: Array<{ name?: string; occlusionTexture?: unknown }>;
  meshes?: Array<{ primitives?: unknown[] }>;
} {
  const buf = fs.readFileSync(diskPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  expect(jsonText).not.toMatch(/https?:\/\//i);
  return JSON.parse(jsonText);
}

describe('Issue #700 · 19 款外置按需高精 Blender GLB 挂载 + Asset FX Lab + AI 场景实例化', () => {
  it('19 款 GLB 全部落在 public/models/blender-pack/（未污染 twin-3d/public/models/），均含 Draco + AO 且总计 < 2.2 MiB', () => {
    expect(fs.existsSync(EXTERNAL_PACK_DIR)).toBe(true);
    const diskFiles = fs.readdirSync(EXTERNAL_PACK_DIR).filter((f) => f.endsWith('.glb')).sort();
    expect(diskFiles).toEqual(expect.arrayContaining([...ALL_19_IDS].map((id) => `${id}.glb`)));

    let totalBytes = 0;
    for (const id of ALL_19_IDS) {
      // 严守 public/twin-3d <= 8.0 MiB：19 款新精模绝不复制进 twin-3d/public/models/
      expect(fs.existsSync(path.join(TWIN3D_PUBLIC_DIR, 'models', `${id}.glb`)), `${id} must not be in twin-3d/public/models`).toBe(false);
      expect(fs.existsSync(path.join(TWIN3D_PUBLIC_DIR, 'models/hardware', `${id}.glb`)), `${id} must not be in twin-3d/public/models/hardware`).toBe(false);

      const diskPath = path.join(EXTERNAL_PACK_DIR, `${id}.glb`);
      totalBytes += fs.statSync(diskPath).size;
      const gltf = parseGlbJson(diskPath);
      expect(gltf.extensionsUsed ?? [], `${id} Draco`).toContain('KHR_draco_mesh_compression');
      const primCount = (gltf.meshes ?? []).reduce((s, m) => s + (m.primitives?.length ?? 0), 0);
      expect(primCount, `${id} low DC primitives`).toBeGreaterThanOrEqual(1);
      expect(primCount, `${id} low DC primitives <= 6`).toBeLessThanOrEqual(6);
      const hasAo = (gltf.materials ?? []).some((m) => Boolean(m.occlusionTexture));
      expect(hasAo, `${id} baked AO channel`).toBe(true);
    }
    expect(totalBytes).toBeLessThan(2.2 * 1024 * 1024);
  });

  it('产品库精模硬件 5 → 14 款，新增 9 款全部指向外置按需路径 /models/blender-pack/<id>.glb', () => {
    expect(BLENDER_HARDWARE_GLBS).toHaveLength(14);
    const ceilingHwIds = new Set([
      'recessed_anti_glare_spotlight',
      'magnetic_track_light_kit',
      'linear_cove_light_module',
      'bathroom_heater_ceiling',
      'ceiling_bgm_speaker',
    ]);
    for (const id of HARDWARE_9_IDS) {
      const entry = findBlenderHardwareById(id);
      expect(entry.id).toBe(id);
      expect(entry.glbUrl).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`);
      expect(entry.dracoCompressed).toBe(true);
      expect(entry.dimensionsMm.width).toBeGreaterThan(0);
      expect(entry.dimensionsMm.height).toBeGreaterThan(0);
      expect(entry.dimensionsMm.depth).toBeGreaterThan(0);
      if (ceilingHwIds.has(id)) {
        expect(entry.heroAngle.elevationDeg, `${id} upward hero elevation`).toBeLessThan(0);
        expect(entry.macroAngle.elevationDeg, `${id} upward macro elevation`).toBeLessThan(0);
      }
    }
  });

  it('全屋模型总库 125 → 135 款，新增 10 款均为 preserve PBR 外置路径并支持搜索、兜底别名与有限尺寸程序化占位', () => {
    expect(ALL_ASSETS).toHaveLength(135);
    // 11 件 #700 + 5 件 #709 + 5 件 #711 + 1 件 #713 + 5 件 #714 + 5 件 #718 + 5 件 #720 + 5 件 #722 + 5 件 #726 + 5 件 #732 Batch 8 + 5 件 #735 Batch 9 + 3 件 #743 Batch 10 + 5 件 #766 Astra Wave 1 = 65 件外置按需精模
    expect(Object.keys(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES)).toHaveLength(65);

    const materials = createWhiteModelMaterials('night');
    try {
      for (const spec of CATALOG_10_SPECS) {
        const asset = getAssetDefinition(spec.id);
        expect(asset, `${spec.id} registered`).toBeDefined();
        expect([asset!.defaultSize.width, asset!.defaultSize.depth, asset!.defaultSize.height]).toEqual(spec.size);

        const override = GLB_ASSET_OVERRIDES[spec.id];
        expect(override, `${spec.id} override`).toBeDefined();
        expect(override.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
        expect(override.materialMode).toBe('preserve');

        const found = filterCatalog(spec.id, spec.section).flatMap((g) => g.assets.map((a) => a.id));
        expect(found, `${spec.id} in section ${spec.section}`).toContain(spec.id);

        for (const q of spec.queries) {
          expect(resolveFallbackAssetId('', q, (id) => Boolean(getAssetDefinition(id))), `alias "${q}"`).toBe(spec.id);
        }

        const fallback = asset!.build({ size: asset!.defaultSize, materials, showEdges: false, params: { assetLabDetail: true } });
        const bounds = new THREE.Box3().setFromObject(fallback).getSize(new THREE.Vector3());
        expect(bounds.toArray().every((v) => Number.isFinite(v) && v > 0), `${spec.id} finite fallback`).toBe(true);
        fallback.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    } finally {
      materials.dispose();
    }
  });

  it('AI 3D 识图 5 款高频房间实体（含吊顶 bathroom_heater_ceiling 与 smart_drying_rack）均可直接在场景编译解析', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'synth_issue700_5entities', name: 'Issue 700 5 Vision Entities Test', unit: 'mm' },
      walls: [
        { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W2', start: [6000, 0], end: [6000, 5000], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W3', start: [0, 5000], end: [6000, 5000], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W4', start: [0, 0], end: [0, 5000], type: 'exterior', thickness: 200, height: 2800 },
      ],
      openings: [],
      rooms: [
        { id: 'R_DIN', name: '餐厅', type: 'dining', polygon: [[100, 100], [3000, 100], [3000, 2500], [100, 2500]] },
        { id: 'R_KIT', name: '厨房', type: 'kitchen', polygon: [[3000, 100], [5900, 100], [5900, 2500], [3000, 2500]] },
        { id: 'R_BATH', name: '卫生间', type: 'bathroom', polygon: [[100, 2500], [3000, 2500], [3000, 4900], [100, 4900]], isWetArea: true },
        { id: 'R_BAL', name: '阳台', type: 'balcony', polygon: [[3000, 2500], [5900, 2500], [5900, 4900], [3000, 4900]] },
      ],
      items: [
        { id: 'I1', assetId: 'water_bar_island', roomId: 'R_DIN', placement: { mode: 'world', position: [1550, 1300], rotationDeg: 0 } },
        { id: 'I2', assetId: 'oven_tall_cabinet', roomId: 'R_KIT', placement: { mode: 'world', position: [4400, 450], rotationDeg: 0 } },
        { id: 'I3', assetId: 'laundry_sink_cabinet', roomId: 'R_BAL', placement: { mode: 'world', position: [4400, 2850], rotationDeg: 0 } },
        { id: 'I4', assetId: 'bathroom_heater_ceiling', roomId: 'R_BATH', placement: { mode: 'world', position: [1550, 3700], rotationDeg: 0 } },
        { id: 'I5', assetId: 'smart_drying_rack', roomId: 'R_BAL', placement: { mode: 'world', position: [4400, 3800], rotationDeg: 0 } },
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    expect(compiled.resolvedItems).toHaveLength(5);
    expect(compiled.resolvedItems.map((r) => r.asset.id)).toEqual([
      'water_bar_island',
      'oven_tall_cabinet',
      'laundry_sink_cabinet',
      'bathroom_heater_ceiling',
      'smart_drying_rack',
    ]);
    const byId = new Map(compiled.resolvedItems.map((r) => [r.spec.id, r]));
    expect(GLB_ASSET_OVERRIDES[byId.get('I4')!.asset.id]?.url).toBe('/models/blender-pack/bathroom_heater_ceiling.glb');
    expect(byId.get('I4')!.asset.mountType).toBe('ceiling');
    expect(byId.get('I4')!.elevationMm).toBe(compiled.standards.architecture.wetAreaCeilingHeight);
    expect(byId.get('I5')!.asset.mountType).toBe('ceiling');
    expect(byId.get('I5')!.elevationMm).toBe(compiled.standards.architecture.ceilingHeight);
  });

  it('r2 回归：主卫（淋浴房+马桶+吊顶浴霸）与室内家政间（洗烘+洗衣盆柜+吊顶晾衣机）同房共存零 2D 互推，且越界吊顶设备仍被安全夹回房内', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'eevee_r2_ceiling_floor_coexist', name: 'R2 Ceiling Floor Coexistence Test', unit: 'mm' },
      walls: [
        { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W2', start: [6000, 0], end: [6000, 2600], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W3', start: [0, 2600], end: [6000, 2600], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W4', start: [0, 0], end: [0, 2600], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W5', start: [3000, 0], end: [3000, 2600], type: 'interior', thickness: 120, height: 2800 },
      ],
      openings: [],
      rooms: [
        { id: 'R_BATH', name: '主卫', type: 'bathroom', polygon: [[100, 100], [2940, 100], [2940, 2500], [100, 2500]], isWetArea: true },
        { id: 'R_LAUNDRY', name: '家政间', type: 'laundry', polygon: [[3060, 100], [5900, 100], [5900, 2500], [3060, 2500]], isWetArea: true },
      ],
      items: [
        // 主卫：淋浴房上方放吊顶浴霸，且另一台吊顶浴霸排在马桶之前并与马桶 XY 重合
        { id: 'SHOWER', assetId: 'shower_enclosure', roomId: 'R_BATH', placement: { mode: 'world', position: [700, 700], rotationDeg: 0 } },
        { id: 'BH_OVER_SHOWER', assetId: 'bathroom_heater_ceiling', roomId: 'R_BATH', placement: { mode: 'world', position: [700, 700], rotationDeg: 0 } },
        { id: 'BH_OVER_TOILET', assetId: 'bathroom_heater_ceiling', roomId: 'R_BATH', placement: { mode: 'world', position: [1800, 1200], rotationDeg: 0 } },
        { id: 'TOILET', assetId: 'toilet_standard', roomId: 'R_BATH', placement: { mode: 'world', position: [1800, 1200], rotationDeg: 0 } },
        // 室内家政间（非阳台，会走室内防穿墙守卫）：洗烘机 + 洗衣盆柜上方放吊顶晾衣机
        { id: 'WASHER', assetId: 'washer_dryer', roomId: 'R_LAUNDRY', placement: { mode: 'world', position: [3800, 600], rotationDeg: 0 } },
        { id: 'RACK', assetId: 'smart_drying_rack', roomId: 'R_LAUNDRY', placement: { mode: 'world', position: [4200, 750], rotationDeg: 0 } },
        { id: 'SINK', assetId: 'laundry_sink_cabinet', roomId: 'R_LAUNDRY', placement: { mode: 'world', position: [4800, 1500], rotationDeg: 0 } },
        // 故意越界的吊顶浴霸仍应被房间多边形夹回
        { id: 'BH_OOB', assetId: 'bathroom_heater_ceiling', roomId: 'R_BATH', placement: { mode: 'world', position: [120, 150], rotationDeg: 0 } },
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const byId = new Map(compiled.resolvedItems.map((r) => [r.spec.id, r]));

    expect([byId.get('BH_OVER_SHOWER')!.worldCenterMm.x, byId.get('BH_OVER_SHOWER')!.worldCenterMm.z]).toEqual([700, 700]);
    expect([byId.get('BH_OVER_TOILET')!.worldCenterMm.x, byId.get('BH_OVER_TOILET')!.worldCenterMm.z]).toEqual([1800, 1200]);
    expect([byId.get('TOILET')!.worldCenterMm.x, byId.get('TOILET')!.worldCenterMm.z]).toEqual([1800, 1200]);
    expect([byId.get('RACK')!.worldCenterMm.x, byId.get('RACK')!.worldCenterMm.z]).toEqual([4200, 750]);
    expect([byId.get('SINK')!.worldCenterMm.x, byId.get('SINK')!.worldCenterMm.z]).toEqual([4800, 1500]);

    // 越界吊顶浴霸所有角点被夹回 R_BATH [100, 2940] × [100, 2500]
    const oob = byId.get('BH_OOB')!;
    for (const [x, y] of oob.footprintCornersMm) {
      expect(x).toBeGreaterThanOrEqual(100);
      expect(x).toBeLessThanOrEqual(2940);
      expect(y).toBeGreaterThanOrEqual(100);
      expect(y).toBeLessThanOrEqual(2500);
    }
  });
});
