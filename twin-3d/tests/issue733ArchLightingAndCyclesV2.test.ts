import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createNoMainLightingBatcher } from '../src/core/archLightingBatch';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import type { FloorPlanSpec } from '../src/core/types';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIGHTMAP_DIR = path.resolve(HERE, '../../public/models/lightmaps/reference_residence_110');

function compile(spec: FloorPlanSpec) {
  return compileFloorPlan(spec, { getAsset: getAssetDefinition, getPreset: getZonePreset });
}

describe('Issue #733 · 无主灯筒射灯光学重塑 + IES 洗墙小山丘 + 地毯 Cycles Lightmap + 功耗小数修整', () => {
  it('彻底移除空中发雾锥形 beamMeshes，并保留防眩灯杯透镜与单 DC 建筑洗墙小山丘（含切墙实时隐藏与第一人称可见）', () => {
    const compiled180 = compile(VILLA_GARAGE_180_PLAN);
    const fx = createSmartEffectsController(compiled180, { heroMode: false, qualityTier: 'high' });
    try {
      const state = deriveSmartHomeState(compiled180, 'home', 'no_main_light');
      const noMainGroup = fx.root.getObjectByName('fx_no_main_lighting')!;
      const wallScallopsGroup = fx.root.getObjectByName('fx_wall_scallops')!;
      expect(noMainGroup).toBeDefined();
      expect(wallScallopsGroup).toBeDefined();

      // Zero foggy cone beams created
      expect(noMainGroup.getObjectByName('no_main_batch_beams')).toBeUndefined();
      expect(noMainGroup.getObjectByName('no_main_batch_lenses')).toBeInstanceOf(THREE.Mesh);

      // Update with cyclesLightmapBlend = 0 (unbaked villa): scallops & restrained floor pools active
      fx.update(state, 0.016, 0.2, 'night', new Set(), undefined, false, undefined, { cyclesLightmapBlend: 0 });
      expect(noMainGroup.visible).toBe(true);
      expect(wallScallopsGroup.visible).toBe(true);

      // First-person mode hides open-top ceiling rail visuals while keeping wall-wash scallops alive!
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(state, 0.016, 0.4, 'night', new Set(), undefined, false, undefined, { cyclesLightmapBlend: 0 });
      expect(noMainGroup.visible).toBe(false);
      expect(wallScallopsGroup.visible).toBe(true);

      // Away mode turns off lights smoothly (zero lingering pools/scallops after transition)
      fx.setFirstPersonCeilingMode?.(false);
      const awayState = applySmartScene(state, 'away', compiled180);
      for (let i = 0; i < 6; i++) {
        fx.update(awayState, 0.5, 1 + i * 0.5, 'night', new Set(), undefined, false, undefined, { cyclesLightmapBlend: 0 });
      }
      const floorPools = fx.root.getObjectByName('fx_room_floor_pools');
      expect(floorPools?.visible ?? false).toBe(false);
    } finally {
      fx.dispose();
    }

    // Verify 1-DC no_main_batch_scallops cutaway wall masking directly in Node vitest
    const parent = new THREE.Group();
    const scallopParent = new THREE.Group();
    const roomGrp = new THREE.Group();
    parent.add(roomGrp);
    const lensMat = new THREE.MeshStandardMaterial();
    const slotMat = new THREE.MeshStandardMaterial();
    const scallopMat = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending });
    const mW1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 2), scallopMat);
    const mW2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 2), scallopMat);
    scallopParent.add(mW1, mW2);
    const batcher = createNoMainLightingBatcher({
      parentGroup: parent,
      scallopParentGroup: scallopParent,
      lensMat: new THREE.MeshBasicMaterial({ vertexColors: true }),
      slotMat: new THREE.MeshBasicMaterial({ vertexColors: true }),
      beamMat: null,
      poolMat: null,
      scallopMat,
    });
    const rigs = [{
      roomId: 'living',
      group: roomGrp,
      lensMat,
      slotMat,
      beamMeshes: [],
      poolMeshes: [],
      scallopEntries: [{ wallId: 'W_NORTH', mesh: mW1 }, { wallId: 'W_EAST', mesh: mW2 }],
      currentLevel: 1,
      currentColor: new THREE.Color(0xffd79e),
    }];
    batcher.build(rigs);
    const batchedScallops = scallopParent.getObjectByName('no_main_batch_scallops') as THREE.Mesh;
    expect(batchedScallops).toBeInstanceOf(THREE.Mesh);
    // Cut W_EAST -> W_NORTH stays lit, W_EAST zeroes to (0,0,0) with zero rebuilds
    batcher.sync(rigs, { lens: 1, slot: 1, beam: 0, pool: 0, scallop: 0.5 }, new Set(['W_EAST']), true);
    expect(batchedScallops.visible).toBe(true);
    const colAttr = batchedScallops.geometry.getAttribute('color') as THREE.BufferAttribute;
    expect(colAttr.count).toBe(12); // 2 non-indexed quads = 6 verts each
    expect(colAttr.getX(0)).toBeGreaterThan(0.2); // W_NORTH lit
    expect(colAttr.getX(6)).toBe(0); // W_EAST cut -> masked to 0
    // Cut both walls -> entire scallop batch hidden
    batcher.sync(rigs, { lens: 1, slot: 1, beam: 0, pool: 0, scallop: 0.5 }, new Set(['W_NORTH', 'W_EAST']), true);
    expect(batchedScallops.visible).toBe(false);
    batcher.dispose();
    lensMat.dispose(); slotMat.dispose(); scallopMat.dispose();
  });

  it('110㎡ 启用 Cycles Lightmap 时自动抑制冗余加色地面光斑（防荷包蛋过曝），且 rugFabric 绑定世界平面 Cycles Lightmap 着色器', () => {
    const materials = createWhiteModelMaterials('night');
    const compiled110 = compile(REFERENCE_RESIDENCE_PLAN);
    const fx = createSmartEffectsController(compiled110, { heroMode: false, qualityTier: 'high' });
    try {
      const rugMat = materials.get('rugFabric') as THREE.MeshStandardMaterial;
      expect(rugMat.userData.cyclesFloorLightmapBound, 'rugFabric bound to Cycles floor lightmap').toBe(true);
      expect(rugMat.userData.cyclesLightmapUniforms).toBe(materials.cyclesLightmapUniforms);

      // Floor & wall lightmap contrast uniforms are tuned for v2 high-contrast spotlight bake
      expect(materials.cyclesLightmapUniforms!.uLmFloorStrength.value).toBeGreaterThanOrEqual(1.05);
      expect(materials.cyclesLightmapUniforms!.uLmWallStrength.value).toBeGreaterThanOrEqual(1.0);

      const state = deriveSmartHomeState(compiled110, 'home', 'no_main_light');
      fx.update(state, 0.016, 0.2, 'night', new Set(), undefined, false, undefined, { cyclesLightmapBlend: 1.0 });

      // Redundant flat room floor pool suppressed completely when Cycles Lightmap blend = 1
      const roomFloorPools = fx.root.getObjectByName('fx_room_floor_pools');
      expect(roomFloorPools?.visible ?? false).toBe(false);
    } finally {
      fx.dispose();
      materials.dispose();
    }
  });

  it('6 张 Cycles v2 光影 WebP 落盘完整、无外链且总体积 <= 2.5 MiB', () => {
    const files = [
      'lightmap_floor_day.webp',
      'lightmap_floor_night.webp',
      'lightmap_floor_ao.webp',
      'lightmap_walls_day.webp',
      'lightmap_walls_night.webp',
      'lightmap_walls_ao.webp',
    ] as const;
    let totalBytes = 0;
    for (const file of files) {
      const fullPath = path.join(LIGHTMAP_DIR, file);
      expect(fs.existsSync(fullPath), `${file} exists`).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.subarray(0, 4).toString('ascii'), `${file} RIFF header`).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii'), `${file} WEBP signature`).toBe('WEBP');
      totalBytes += buf.length;
    }
    expect(totalBytes, 'Cycles v2 6-pack <= 2.5 MiB').toBeLessThanOrEqual(2.5 * 1024 * 1024);
  });

  it('全场景实时功耗 totalPowerW 最多保留 1 位小数，杜绝 136.20000000000002 W 浮点长尾', () => {
    const compiled110 = compile(REFERENCE_RESIDENCE_PLAN);
    const base = deriveSmartHomeState(compiled110, 'home', 'no_main_light');
    for (const sceneId of ['home', 'warm_vibe', 'soft_glow', 'cinema', 'bright', 'night', 'away'] as const) {
      const st = applySmartScene(base, sceneId, compiled110);
      expect(Number.isFinite(st.totalPowerW)).toBe(true);
      expect(Math.abs(st.totalPowerW * 10 - Math.round(st.totalPowerW * 10)), `${sceneId} totalPowerW=${st.totalPowerW}`).toBeLessThan(1e-6);
      expect(String(st.totalPowerW)).not.toMatch(/\.\d{2,}/);
    }
  });
});
