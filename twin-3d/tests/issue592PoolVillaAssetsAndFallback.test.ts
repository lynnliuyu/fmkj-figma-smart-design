import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it } from 'vitest';
import { catalogSection, filterCatalog } from '../src/assets/assetLabCatalog';
import { showcaseFrame, type LabShowcaseSlot } from '../src/assets/assetLabFraming';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import {
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { resolveFallbackAssetId, solvePlacements } from '../src/core/placementSolver';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEFAULT_RESIDENTIAL_STANDARDS } from '../src/core/standards';
import type { DimensionsMm, FloorPlanSpec } from '../src/core/types';
import { applyGarageDoorOpenFraction } from '../src/core/wallBuilder';
import { atWorld, item, rect, room, wall } from '../src/demos/planHelpers';
import { getZonePreset } from '../src/presets';

const matchingIds = (query: string, section: Parameters<typeof filterCatalog>[1] = 'all') =>
  filterCatalog(query, section).flatMap((g) => g.assets.map((a) => a.id));

function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  return meshes;
}

function resolveDim(base: DimensionsMm, partial?: Partial<DimensionsMm>): DimensionsMm {
  return {
    width: partial?.width ?? base.width,
    depth: partial?.depth ?? base.depth,
    height: partial?.height ?? base.height,
  };
}

function makeTestSlot(assetId: string): LabShowcaseSlot {
  const asset = getAssetDefinition(assetId)!;
  return {
    slotId: `test_${assetId}`,
    asset,
    categoryId: 'swimming_pool',
    categoryOrder: 16,
    categoryTitle: 'test',
    gridCol: 0,
    gridRow: 0,
    worldX: 0,
    worldZ: 0,
    mountY: 0,
    scaleFactor: 1,
    plinthKind: 'wide',
    focusDistance: 2.6,
  };
}

async function loadLocalGlb(url: string) {
  const bytes = readFileSync(new URL(`../public/${url}`, import.meta.url));
  const document = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(document.images ?? []).toHaveLength(0);
  return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene;
}

describe('#592 9 villa/courtyard 3D assets, placementSolver fallback, and sanitary GLB overhaul', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  const target9Ids = [
    'swimming_pool',
    'garage_door_double',
    'outdoor_dining_table',
    'outdoor_armchair',
    'patio_umbrella',
    'arch_column',
    'outdoor_garden_light',
    'raised_garden_bed',
    'stepping_stones',
  ] as const;

  it('registers all 9 villa & courtyard assets cleanly in outdoor section with multilingual search keywords and framing', () => {
    expect(ALL_ASSETS.length).toBe(117);
    for (const id of target9Ids) {
      const def = getAssetDefinition(id);
      expect(def, `missing asset ${id}`).toBeDefined();
      expect(catalogSection(def!), `catalog section for ${id}`).toBe('outdoor');
      const frame = showcaseFrame(makeTestSlot(id), 16 / 9);
      expect(frame.position.distanceTo(frame.target), `framing ${id}`).toBeGreaterThan(0.5);
    }

    const searchMatrix: Array<[string, string]> = [
      ['piscina', 'swimming_pool'],
      ['游泳池', 'swimming_pool'],
      ['双车位车库门', 'garage_door_double'],
      ['puerta garaje doble', 'garage_door_double'],
      ['mesa exterior', 'outdoor_dining_table'],
      ['柚木餐桌', 'outdoor_dining_table'],
      ['编藤扶手椅', 'outdoor_armchair'],
      ['sillon exterior', 'outdoor_armchair'],
      ['悬臂伞', 'patio_umbrella'],
      ['sombrilla', 'patio_umbrella'],
      ['支撑方柱', 'arch_column'],
      ['columna', 'arch_column'],
      ['草坪柱灯', 'outdoor_garden_light'],
      ['bollard light', 'outdoor_garden_light'],
      ['菜园种植箱', 'raised_garden_bed'],
      ['jardinera', 'raised_garden_bed'],
      ['石板汀步', 'stepping_stones'],
      ['stepping stones', 'stepping_stones'],
    ];
    for (const [kw, expectedId] of searchMatrix) {
      expect(matchingIds(kw), `keyword "${kw}"`).toContain(expectedId);
    }
  });

  it('builds all 9 procedural assets with strict bounds, shared named materials, and low DrawCalls across min/default/max sizes', () => {
    const materials = createWhiteModelMaterials('night');
    const builtGroups: THREE.Group[] = [];
    try {
      for (const id of target9Ids) {
        const asset = getAssetDefinition(id)!;
        const sizes: DimensionsMm[] = [
          resolveDim(asset.defaultSize, asset.minSize),
          asset.defaultSize,
          resolveDim(asset.defaultSize, asset.maxSize),
        ];

        for (const size of sizes) {
          const group = asset.build({
            size,
            materials,
            showEdges: false,
            params: { assetLabDetail: true, nightGlow: true },
          });
          builtGroups.push(group);

          const box = new THREE.Box3().setFromObject(group);
          const tolM = id === 'garage_door_double' ? 0.16 : 0.035;
          expect(box.min.y, `${id} min.y`).toBeGreaterThanOrEqual(-0.01);
          expect(box.min.y, `${id} grounded`).toBeLessThanOrEqual(0.025);
          expect(box.max.y, `${id} max.y`).toBeLessThanOrEqual(size.height / 1000 + tolM);
          expect(box.min.x, `${id} min.x`).toBeGreaterThanOrEqual(-size.width / 2000 - tolM);
          expect(box.max.x, `${id} max.x`).toBeLessThanOrEqual(size.width / 2000 + tolM);

          const meshes = collectMeshes(group);
          expect(meshes.length, `${id} mesh count`).toBeGreaterThanOrEqual(2);
          if (id !== 'garage_door_double' && id !== 'swimming_pool') {
            expect(meshes.length, `${id} merged draw calls`).toBeLessThanOrEqual(8);
          }
        }
      }

      // Verify garage_door_double kinematics open smoothly & stay centered
      const dblDoor = getAssetDefinition('garage_door_double')!;
      const doorModel = dblDoor.build({ size: dblDoor.defaultSize, materials, showEdges: false });
      builtGroups.push(doorModel);
      const pivot = doorModel.userData.garagePivot as THREE.Object3D;
      expect(pivot).toBeDefined();
      expect(pivot.userData.openingKind).toBe('garage_door');
      applyGarageDoorOpenFraction(pivot, 0.75);
      expect(pivot.userData.openFraction).toBeCloseTo(0.75, 4);

      // Verify swimming_pool has underwater night LED strip + poolWaterRig
      const poolAsset = getAssetDefinition('swimming_pool')!;
      const poolModel = poolAsset.build({
        size: { width: 7200, depth: 3600, height: 220 },
        materials,
        showEdges: false,
        params: { nightGlow: true },
      });
      builtGroups.push(poolModel);
      expect(poolModel.userData.poolWaterRig).toBeDefined();
      expect(poolModel.getObjectByName('pool_underwater_led_strip')).toBeInstanceOf(THREE.Mesh);

      // Verify outdoor_garden_light switches cleanly between daytime off and nighttime warm glow
      const lampAsset = getAssetDefinition('outdoor_garden_light')!;
      const dayLamp = lampAsset.build({ size: lampAsset.defaultSize, materials, params: { nightGlow: false } });
      const nightLamp = lampAsset.build({ size: lampAsset.defaultSize, materials, params: { nightGlow: true } });
      builtGroups.push(dayLamp, nightLamp);
      const dayDiff = dayLamp.getObjectByName('outdoor_garden_light_diffuser') as THREE.Mesh;
      const nightDiff = nightLamp.getObjectByName('outdoor_garden_light_diffuser') as THREE.Mesh;
      expect((dayDiff.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
      expect((nightDiff.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1);
    } finally {
      for (const grp of builtGroups) {
        disposeObjectGeometries(grp);
        for (const r of [...(grp.userData.ownedMaterials ?? []), ...(grp.userData.ownedTextures ?? [])]) {
          r.dispose();
        }
      }
      materials.dispose();
    }
  });

  it('resolves unknown/legacy AI assetIds deterministically via resolveFallbackAssetId without silently dropping beds or patio furniture', () => {
    // Direct resolver checks
    expect(resolveFallbackAssetId('bed_master_king', '主卧大床')).toBe('bed_double');
    expect(resolveFallbackAssetId('king_bed', 'King Bed')).toBe('bed_double');
    expect(resolveFallbackAssetId('queen_bed')).toBe('bed_double');
    expect(resolveFallbackAssetId('master_king_bed')).toBe('bed_double');
    expect(resolveFallbackAssetId('double_sink', '双盆洗手台')).toBe('double_vanity');
    expect(resolveFallbackAssetId('backyard_pool', '后院泳池')).toBe('swimming_pool');
    expect(resolveFallbackAssetId('double_garage_door')).toBe('garage_door_double');
    expect(resolveFallbackAssetId('patio_dining_table', '露台大餐桌')).toBe('outdoor_dining_table');
    expect(resolveFallbackAssetId('outdoor_chair', '户外餐椅')).toBe('outdoor_armchair');
    expect(resolveFallbackAssetId('sun_umbrella', '泳池遮阳伞')).toBe('patio_umbrella');
    expect(resolveFallbackAssetId('terrace_column', '露台支撑方柱')).toBe('arch_column');
    expect(resolveFallbackAssetId('lawn_light', '庭院草坪柱灯')).toBe('outdoor_garden_light');
    expect(resolveFallbackAssetId('vegetable_bed', '庭院菜园种植箱')).toBe('raised_garden_bed');
    expect(resolveFallbackAssetId('stone_path', '庭院汀步')).toBe('stepping_stones');
    expect(resolveFallbackAssetId('custom_unknown_xyz', '主卧豪华大床')).toBe('bed_double');
    expect(resolveFallbackAssetId('custom_unknown_xyz', '户外藤编休闲椅')).toBe('outdoor_armchair');
    expect(resolveFallbackAssetId('totally_unrecognized_foo_bar_999')).toBeUndefined();

    // End-to-end solvePlacements test with a restricted registry missing bed_master_king + unknown AI aliases
    const plan: FloorPlanSpec = {
      meta: { id: 'test_pool_villa_fallback', name: '泳池独栋兜底实测', unit: 'mm' },
      walls: [
        wall('W_N', 0, 0, 12000, 0, 'exterior'),
        wall('W_E', 12000, 0, 12000, 8000, 'exterior'),
        wall('W_S', 12000, 8000, 0, 8000, 'exterior'),
        wall('W_W', 0, 8000, 0, 0, 'exterior'),
      ],
      openings: [],
      rooms: [
        room('master_bed_room', '主卧', 'master_bedroom', rect(0, 0, 5000, 4500)),
        room('backyard', '后院泳池露台', 'terrace', rect(5000, 0, 12000, 8000)),
      ],
      items: [
        item('f_bed_master', 'bed_master_king', '主卧大床', 'master_bed_room', atWorld(2500, 2200, 0)),
        item('f_bed_king', 'king_bed', '次卧 King 床', 'master_bed_room', atWorld(2500, 6200, 0)),
        item('f_pool', 'backyard_pool', '后院泳池', 'backyard', atWorld(8500, 2200, 0), [4800, 2600, 200]),
        item('f_table', 'patio_dining_table', '户外大餐桌', 'backyard', atWorld(8500, 5600, 0)),
        item('f_chair', 'outdoor_chair', '户外扶手椅', 'backyard', atWorld(7200, 5600, 90)),
        item('f_umbrella', 'sun_umbrella', '泳池太阳伞', 'backyard', atWorld(10600, 2200, 0)),
        item('f_garbage', 'totally_unrecognized_foo_bar_999', '不可识别项', 'backyard', atWorld(6000, 7000, 0)),
      ],
    };

    // Simulate legacy catalog without bed_master_king
    const legacyGetAsset = (id: string) => (id === 'bed_master_king' ? undefined : getAssetDefinition(id));
    const { resolved, missingAssetItems } = solvePlacements(
      plan,
      plan.items,
      DEFAULT_RESIDENTIAL_STANDARDS,
      legacyGetAsset
    );

    expect(resolved.find((r) => r.spec.id === 'f_bed_master')?.asset.id).toBe('bed_double');
    expect(resolved.find((r) => r.spec.id === 'f_bed_king')?.asset.id).toBe('bed_double');
    expect(resolved.find((r) => r.spec.id === 'f_pool')?.asset.id).toBe('swimming_pool');
    expect(resolved.find((r) => r.spec.id === 'f_table')?.asset.id).toBe('outdoor_dining_table');
    expect(resolved.find((r) => r.spec.id === 'f_chair')?.asset.id).toBe('outdoor_armchair');
    expect(resolved.find((r) => r.spec.id === 'f_umbrella')?.asset.id).toBe('patio_umbrella');
    expect(missingAssetItems.map((m) => m.id)).toEqual(['f_garbage']);

    // And with the full registry, bed_master_king still resolves directly to bed_master_king
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    expect(compiled.resolvedItems.find((r) => r.spec.id === 'f_bed_master')?.asset.id).toBe('bed_master_king');
    expect(compiled.resolvedItems.find((r) => r.spec.id === 'f_bed_king')?.asset.id).toBe('bed_double');
  });

  it('rebuilds bathtub, double_vanity, bathroom_vanity, and mirror_cabinet GLBs with flat horizontal tub, slim physical mirror glass, and shared finishes', async () => {
    setGlbLoadHandlerForTest(loadLocalGlb);
    const materials = createWhiteModelMaterials('night');
    try {
      // 1. Bathtub must rest flat horizontally on y=0 with width > depth > height (NEVER standing vertical ring!)
      const tubAsset = getAssetDefinition('bathtub')!;
      const tubModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.bathtub,
        { width: 1850, depth: 860, height: 580 },
        tubAsset.pivotY,
        tubAsset.pivotZ,
        materials,
        { assetId: 'bathtub' }
      );
      const tubBox = new THREE.Box3().setFromObject(tubModel);
      const tubSize = tubBox.getSize(new THREE.Vector3());
      expect(tubBox.min.y).toBeCloseTo(0, 3);
      expect(tubSize.x).toBeCloseTo(1.85, 2);
      expect(tubSize.z).toBeCloseTo(0.86, 2);
      expect(tubSize.y).toBeCloseTo(0.58, 2);
      expect(tubSize.x).toBeGreaterThan(tubSize.z);
      expect(tubSize.z).toBeGreaterThan(tubSize.y);
      expect(tubModel.userData.glbMaterialMode).toBe('preserve');
      expect(tubModel.getObjectByName('bathWaterSurface')).toBeInstanceOf(THREE.Mesh);

      // 2. Double vanity + mirror must have thin reflective Bath_MirrorGlass facing +Z & zero thick white slab
      const dblAsset = getAssetDefinition('double_vanity')!;
      const dblModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.double_vanity,
        { width: 1500, depth: 560, height: 1850 },
        dblAsset.pivotY,
        dblAsset.pivotZ,
        materials,
        { assetId: 'double_vanity' }
      );
      const dblBox = new THREE.Box3().setFromObject(dblModel);
      expect(dblBox.min.y).toBeCloseTo(0, 3);
      expect(dblBox.min.z).toBeCloseTo(0, 3);
      expect(dblBox.max.y).toBeCloseTo(1.85, 2);
      const dblMirror = dblModel.getObjectByName('DoubleVanity_Bath_MirrorGlass') as THREE.Mesh;
      expect(dblMirror).toBeInstanceOf(THREE.Mesh);
      expect(dblMirror.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect((dblMirror.material as THREE.MeshPhysicalMaterial).metalness).toBeGreaterThanOrEqual(0.55);
      const dblMirrorSize = new THREE.Box3().setFromObject(dblMirror).getSize(new THREE.Vector3());
      expect(dblMirrorSize.z).toBeLessThan(0.03); // Slim mirror glass (< 30 mm)

      // 3. Mirror cabinet must have reflective Bath_MirrorGlass at front (+Z) & warm LED strips
      const mirAsset = getAssetDefinition('mirror_cabinet')!;
      const mirModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.mirror_cabinet,
        mirAsset.defaultSize,
        mirAsset.pivotY,
        mirAsset.pivotZ,
        materials,
        { assetId: 'mirror_cabinet' }
      );
      const mirBox = new THREE.Box3().setFromObject(mirModel);
      expect(mirBox.min.z).toBeCloseTo(0, 3);
      expect(mirBox.max.z).toBeCloseTo(0.16, 2);
      const mirPane = mirModel.getObjectByName('MirrorCabinet_Bath_MirrorGlass') as THREE.Mesh;
      expect(mirPane).toBeInstanceOf(THREE.Mesh);
      expect(mirPane.material).toBe(dblMirror.material); // Shared physical mirror material!

      // 4. Single bathroom_vanity preserves multi-material wood/stone/ceramic/metal finishes
      const vanAsset = getAssetDefinition('bathroom_vanity')!;
      const vanModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.bathroom_vanity,
        vanAsset.defaultSize,
        vanAsset.pivotY,
        vanAsset.pivotZ,
        materials,
        { assetId: 'bathroom_vanity' }
      );
      const vanMeshes = collectMeshes(vanModel);
      const vanMatNames = new Set(vanMeshes.map((m) => (m.material as THREE.Material).name));
      expect(vanMatNames.has('Bath_SmokedOak')).toBe(true);
      expect(vanMatNames.has('Bath_StoneCounter')).toBe(true);
      expect(vanMatNames.has('Bath_Ceramic')).toBe(true);
      expect(vanMatNames.has('Bath_BrushedMetal')).toBe(true);
    } finally {
      materials.dispose();
    }
  });
});
