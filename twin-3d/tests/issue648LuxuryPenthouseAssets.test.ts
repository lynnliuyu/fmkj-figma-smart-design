import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { catalogSection, filterCatalog } from '../src/assets/assetLabCatalog';
import { showcaseFrame, type LabShowcaseSlot } from '../src/assets/assetLabFraming';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS } from '../src/core/assetCatalogConfig';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { getZonePreset } from '../src/presets';

const makeSlot = (assetId: string): LabShowcaseSlot => {
  const asset = getAssetDefinition(assetId)!;
  return {
    slotId: `test_${assetId}`,
    asset,
    categoryId: 'network_sensor_light',
    categoryOrder: 1,
    categoryTitle: '测试展位',
    gridCol: 0,
    gridRow: 0,
    worldX: 0,
    worldZ: 0,
    mountY: 0,
    scaleFactor: 1,
    plinthKind: 'round',
    focusDistance: 2.5,
  };
};

describe('Issue #648 · 350㎡ 大平层 3 款高频建筑白模（私梯门 / 衣帽间中岛 / 多功能房圆弧长桌）', () => {
  it('registers all 3 luxury penthouse assets cleanly in registry, assetCatalogConfig, and Asset Lab search', () => {
    expect(LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS).toEqual([
      'elevator_door',
      'closet_island',
      'activity_table',
    ]);
    expect(ALL_ASSETS).toHaveLength(125);

    const expectedSections: Record<string, string> = {
      elevator_door: 'living',
      closet_island: 'bedroom',
      activity_table: 'bedroom',
    };

    for (const id of LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS) {
      const def = getAssetDefinition(id);
      expect(def, `missing asset ${id}`).toBeDefined();
      expect(catalogSection(def!), `catalog section for ${id}`).toBe(expectedSections[id]);
      const frame = showcaseFrame(makeSlot(id), 16 / 9);
      expect(frame.position.distanceTo(frame.target)).toBeGreaterThan(0.8);
    }

    const searchMatrix: Array<[string, string]> = [
      ['私梯入户', 'elevator_door'],
      ['电梯门', 'elevator_door'],
      ['private lift', 'elevator_door'],
      ['衣帽间中岛', 'closet_island'],
      ['首饰中岛', 'closet_island'],
      ['jewelry island', 'closet_island'],
      ['圆弧长桌', 'activity_table'],
      ['多功能桌', 'activity_table'],
      ['workbench', 'activity_table'],
    ];
    for (const [query, expectedId] of searchMatrix) {
      const hits = filterCatalog(query, 'all').flatMap((g) => g.assets.map((a) => a.id));
      expect(hits, `query=${query}`).toContain(expectedId);
    }
  });

  it('builds low-draw-call architectural meshes with exact floor-flush bounds and dedicated details', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const meshBudget: Record<string, number> = {
        elevator_door: 6,
        closet_island: 8,
        activity_table: 4,
      };

      for (const id of LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS) {
        const asset = getAssetDefinition(id)!;
        const group = asset.build({
          size: asset.defaultSize,
          materials,
          showEdges: false,
          params: { assetLabDetail: true },
        });
        const box = new THREE.Box3().setFromObject(group);
        const sizeM = box.getSize(new THREE.Vector3());

        // 严格落于地面 y ≈ 0，且总高与默认毫米规格误差 <= 15mm
        expect(Math.abs(box.min.y), `${id} floor flush`).toBeLessThan(0.015);
        expect(Math.abs(sizeM.x - asset.defaultSize.width / 1000), `${id} width`).toBeLessThan(0.03);
        expect(Math.abs(sizeM.y - asset.defaultSize.height / 1000), `${id} height`).toBeLessThan(0.02);
        expect(Math.abs(sizeM.z - asset.defaultSize.depth / 1000), `${id} depth`).toBeLessThan(0.03);

        let meshCount = 0;
        let hasGlass = false;
        let hasEmissive = false;
        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          meshCount++;
          expect(obj.material).toBeInstanceOf(THREE.MeshStandardMaterial);
          const mat = obj.material as THREE.MeshStandardMaterial;
          if (mat.transparent && mat.opacity < 0.6) hasGlass = true;
          if (mat.emissive && mat.emissiveIntensity > 0.5) hasEmissive = true;
          obj.geometry.dispose();
        });

        expect(meshCount, `${id} draw-call mesh budget`).toBeGreaterThan(0);
        expect(meshCount, `${id} draw-call mesh budget`).toBeLessThanOrEqual(meshBudget[id]!);
        if (id === 'closet_island') expect(hasGlass, 'closet_island glass top').toBe(true);
        if (id === 'elevator_door') expect(hasEmissive, 'elevator_door indicator glow').toBe(true);
      }
    } finally {
      materials.dispose();
    }
  });

  it('compiles and builds cleanly inside a 350㎡ penthouse room plan without missing assets', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'test_penthouse_350', name: '350㎡ 实测样板', unit: 'mm' },
      walls: [
        { id: 'W_N', start: [0, 0], end: [12000, 0], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'W_E', start: [12000, 0], end: [12000, 6000], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'W_S', start: [12000, 6000], end: [0, 6000], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'W_W', start: [0, 6000], end: [0, 0], type: 'exterior', thickness: 240, height: 2800 },
      ],
      openings: [],
      rooms: [
        {
          id: 'r_lobby',
          name: '私梯电梯厅',
          type: 'entry',
          polygon: [
            [120, 120],
            [3600, 120],
            [3600, 5880],
            [120, 5880],
          ],
        },
        {
          id: 'r_closet',
          name: '主卧衣帽间',
          type: 'closet',
          polygon: [
            [3600, 120],
            [7600, 120],
            [7600, 5880],
            [3600, 5880],
          ],
        },
        {
          id: 'r_activity',
          name: '多功能活动室',
          type: 'study',
          polygon: [
            [7600, 120],
            [11880, 120],
            [11880, 5880],
            [7600, 5880],
          ],
        },
      ],
      items: [
        {
          id: 'it_elev',
          assetId: 'elevator_door',
          roomId: 'r_lobby',
          placement: { mode: 'wall_attach', wallId: 'W_N', roomId: 'r_lobby', anchor: 'start', offsetAlongWall: 1800 },
        },
        {
          id: 'it_closet_island',
          assetId: 'closet_island',
          roomId: 'r_closet',
          placement: { mode: 'world', position: [5600, 3000], rotationDeg: 0 },
        },
        {
          id: 'it_activity_table',
          assetId: 'activity_table',
          roomId: 'r_activity',
          placement: { mode: 'world', position: [9700, 3000], rotationDeg: 0 },
        },
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    expect(compiled.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
    expect(compiled.resolvedItems).toHaveLength(3);

    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    try {
      expect(built.itemGroups.size).toBe(3);
      for (const id of ['it_elev', 'it_closet_island', 'it_activity_table']) {
        expect(built.itemGroups.has(id)).toBe(true);
      }
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
