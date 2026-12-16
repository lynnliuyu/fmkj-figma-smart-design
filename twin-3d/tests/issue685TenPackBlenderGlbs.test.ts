import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { filterCatalog } from '../src/assets/assetLabCatalog';
import {
  BLENDER_HARDWARE_GLBS,
  findBlenderHardwareById,
} from '../src/assets/blenderHardwareCatalog';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { GLB_ASSET_OVERRIDES } from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { resolveFallbackAssetId } from '../src/core/placementSolver';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(HERE, '../public');

function parseGlbJson(diskPath: string): {
  extensionsUsed?: string[];
  materials?: Array<{ name?: string; occlusionTexture?: unknown }>;
  meshes?: unknown[];
} {
  const buf = fs.readFileSync(diskPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  expect(jsonText).not.toMatch(/https?:\/\//i);
  return JSON.parse(jsonText);
}

describe('Issue #685: 10-Pack Windows 4080 Blender GLBs (5 Hardware v2 + 5 Penthouse Furniture)', () => {
  it('registers all 5 upgraded v2 hardware GLBs with Draco compression, baked AO channels, and zero external CDN', () => {
    const expectedIds = [
      'aqara_panel_s1_plus',
      'aqara_switch_h1_pro',
      'aqara_switch_d1_2g',
      'aqara_switch_s1e',
      'smart_curtain_motor',
    ] as const;

    // 原 5 款硬件 v2 + Issue #700 新增 9 款外置按需精模硬件 = 14 款
    expect(BLENDER_HARDWARE_GLBS).toHaveLength(14);
    expect(BLENDER_HARDWARE_GLBS.slice(0, 5).map((h) => h.id)).toEqual(expectedIds);

    for (const id of expectedIds) {
      const entry = findBlenderHardwareById(id);
      expect(entry.id).toBe(id);
      expect(entry.glbUrl).toBe(`./models/hardware/${id}.glb`);
      const diskPath = path.join(PUBLIC_DIR, 'models/hardware', `${id}.glb`);
      expect(fs.existsSync(diskPath), `${id} exists on disk`).toBe(true);

      const gltf = parseGlbJson(diskPath);
      expect(gltf.extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');
      const hasAo = (gltf.materials ?? []).some((m) => Boolean(m.occlusionTexture));
      expect(hasAo, `${id} preserves Cycles OptiX AO occlusionTexture`).toBe(true);
    }
  });

  it('registers all 5 160m2 penthouse furniture GLBs with preserve PBR mode, Draco + AO channels, exact sizes, and catalog search', () => {
    const specs: ReadonlyArray<{
      id: string;
      size: [number, number, number];
      section: 'living' | 'bedroom' | 'outdoor';
      queries: readonly string[];
    }> = [
      {
        id: 'screen_partition',
        size: [1200, 140, 2400],
        section: 'living',
        queries: ['玄关艺术屏风', '长虹玻璃隔断', 'fluted glass screen'],
      },
      {
        id: 'bay_window_seat',
        size: [2200, 900, 560],
        section: 'bedroom',
        queries: ['深飘窗', '飘窗台', 'bay window seat'],
      },
      {
        id: 'shared_long_desk',
        size: [2600, 720, 750],
        section: 'living',
        queries: ['沙发背共享学习长桌', '多人书桌', 'shared long desk'],
      },
      {
        id: 'glass_display_cabinet',
        size: [1200, 420, 2350],
        section: 'living',
        queries: ['手办展示柜', '发光玻璃酒柜', 'glass display cabinet'],
      },
      {
        id: 'balcony_planter_strip',
        size: [3200, 450, 520],
        section: 'outdoor',
        queries: ['阳台整排绿植花池', '阳台花槽', 'balcony planter strip'],
      },
    ];

    expect(ALL_ASSETS).toHaveLength(135);
    const materials = createWhiteModelMaterials('night');
    try {
      for (const spec of specs) {
        const asset = getAssetDefinition(spec.id);
        expect(asset, `${spec.id} registered in ALL_ASSETS`).toBeDefined();
        expect([asset!.defaultSize.width, asset!.defaultSize.depth, asset!.defaultSize.height]).toEqual(
          spec.size
        );

        const override = GLB_ASSET_OVERRIDES[spec.id];
        expect(override, `${spec.id} in GLB_ASSET_OVERRIDES`).toBeDefined();
        expect(override.url).toBe(`./models/${spec.id}.glb`);
        expect(override.materialMode).toBe('preserve');

        const diskPath = path.join(PUBLIC_DIR, 'models', `${spec.id}.glb`);
        expect(fs.existsSync(diskPath), `${spec.id}.glb exists on disk`).toBe(true);
        const gltf = parseGlbJson(diskPath);
        expect(gltf.extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');
        const hasAo = (gltf.materials ?? []).some((m) => Boolean(m.occlusionTexture));
        expect(hasAo, `${spec.id} preserves Cycles OptiX AO occlusionTexture`).toBe(true);

        // Catalog search & fallback resolver coverage
        const foundInSection = filterCatalog(spec.id, spec.section).flatMap((g) => g.assets.map((a) => a.id));
        expect(foundInSection).toContain(spec.id);
        for (const q of spec.queries) {
          expect(
            resolveFallbackAssetId('', q, (id) => Boolean(getAssetDefinition(id))),
            `fallback alias "${q}"`
          ).toBe(spec.id);
        }

        // Procedural fallback geometry builds finite PBR bounds
        const fallback = asset!.build({
          size: asset!.defaultSize,
          materials,
          showEdges: false,
          params: { assetLabDetail: true },
        });
        const bounds = new THREE.Box3().setFromObject(fallback).getSize(new THREE.Vector3());
        expect(bounds.toArray().every((v) => Number.isFinite(v) && v > 0)).toBe(true);
        fallback.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    } finally {
      materials.dispose();
    }
  });
});
