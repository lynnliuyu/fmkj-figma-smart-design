import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { DEFAULT_STUDIO_VISUAL_CONFIG } from '../src/core/assetCatalogConfig';
import {
  BLENDER_PACK_EXTERNAL_GLB_OVERRIDES,
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { COMPACT_PRESET_APT_PLAN } from '../src/demos/compactPresetApt';
import { getZonePreset } from '../src/presets';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const BATCH5_SPECS = [
  { id: 'fridge_double', dims: [0.90, 1.85, 0.72] as const, primCount: 1, hasWarmGlow: false, inDefaultCatalog: true },
  { id: 'dressing_table', dims: [1.20, 1.45, 0.48] as const, primCount: 2, hasWarmGlow: true, inDefaultCatalog: false },
  { id: 'potted_plant', dims: [0.62, 1.68, 0.62] as const, primCount: 1, hasWarmGlow: false, inDefaultCatalog: true },
  { id: 'bed_double', dims: [1.80, 1.22, 2.15] as const, primCount: 1, hasWarmGlow: false, inDefaultCatalog: true },
  { id: 'shoe_bench', dims: [1.10, 0.46, 0.40] as const, primCount: 1, hasWarmGlow: false, inDefaultCatalog: false },
] as const;

interface ParsedGltfHeader {
  extensionsUsed?: string[];
  accessors?: Array<{ min?: number[]; max?: number[] }>;
  meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: Record<string, number>; material?: number }> }>;
  materials?: Array<{
    name?: string;
    emissiveFactor?: number[];
    extensions?: { KHR_materials_emissive_strength?: { emissiveStrength?: number } };
    occlusionTexture?: { index: number; texCoord?: number };
    pbrMetallicRoughness?: {
      baseColorTexture?: { index: number };
      metallicRoughnessTexture?: { index: number };
    };
  }>;
}

function parseGlbHeader(diskPath: string): ParsedGltfHeader {
  const buf = fs.readFileSync(diskPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  expect(jsonText).not.toMatch(/https?:\/\//i);
  return JSON.parse(jsonText) as ParsedGltfHeader;
}

function createBoxWithUv1(w: number, h: number, d: number, cx = 0, cy = 0, cz = 0): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(cx, cy, cz);
  const uv = geo.getAttribute('uv');
  const uv1Data = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    uv1Data[i * 2] = uv.getX(i) * 0.5 + 0.25;
    uv1Data[i * 2 + 1] = uv.getY(i) * 0.5 + 0.125;
  }
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1Data, 2));
  return geo;
}

function createMockMaterials(): {
  atlasMat: THREE.MeshStandardMaterial;
  warmGlowMat: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
} {
  const baseTex = new THREE.DataTexture(new Uint8Array([196, 176, 152, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([210, 210, 210, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.6,
    metalness: 0.12,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    name: 'Warm_Glow',
    color: new THREE.Color(1, 0.86, 0.66),
    emissive: new THREE.Color(1, 0.82, 0.6),
    emissiveIntensity: 1.5,
    roughness: 0.35,
    metalness: 0,
  });
  return { atlasMat, warmGlowMat, textures: [baseTex, aoTex] };
}

describe('Issue #720 · Batch 5 五大核心家具与绿植 DeepSeek 展厅级精模（双门冰箱/背光梳妆台/洞石盆栽/双人床/换鞋凳）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，Draco + TEXCOORD_1 AO + y=0 + 1/2 DC 契约完备', () => {
    let totalBytes = 0;
    for (const spec of BATCH5_SPECS) {
      expect(getAssetDefinition(spec.id), `${spec.id} asset definition`).toBeDefined();
      expect(
        fs.existsSync(path.join(TWIN3D_PUBLIC_DIR, 'models', `${spec.id}.glb`)),
        `${spec.id} old low-poly duplicate must be removed from twin-3d/public/models`
      ).toBe(false);

      const diskPath = path.join(EXTERNAL_PACK_DIR, `${spec.id}.glb`);
      expect(fs.existsSync(diskPath), `${spec.id} external GLB exists`).toBe(true);
      totalBytes += fs.statSync(diskPath).size;

      const gltf = parseGlbHeader(diskPath);
      expect(gltf.extensionsUsed ?? [], `${spec.id} Draco compression`).toContain('KHR_draco_mesh_compression');

      const allPrims = (gltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
      expect(allPrims, `${spec.id} primitive count`).toHaveLength(spec.primCount);
      for (const pr of allPrims) {
        expect(pr.attributes?.TEXCOORD_1, `${spec.id} TEXCOORD_1`).toBeDefined();
      }

      const atlasMat = (gltf.materials ?? []).find((m) => m.name === 'Atlas_Opaque');
      expect(atlasMat, `${spec.id} Atlas_Opaque`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.baseColorTexture, `${spec.id} BaseColor`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.metallicRoughnessTexture, `${spec.id} ORM`).toBeDefined();
      expect(atlasMat?.occlusionTexture?.texCoord, `${spec.id} AO TEXCOORD_1`).toBe(1);

      const warmGlow = (gltf.materials ?? []).find((m) => m.name === 'Warm_Glow');
      if (spec.hasWarmGlow) {
        expect(warmGlow, `${spec.id} Warm_Glow material`).toBeDefined();
      } else {
        expect(warmGlow, `${spec.id} unexpected Warm_Glow`).toBeUndefined();
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const pr of allPrims) {
        const posIdx = pr.attributes?.POSITION;
        if (posIdx === undefined) continue;
        const acc = gltf.accessors?.[posIdx];
        if (!acc?.min || !acc?.max) continue;
        minX = Math.min(minX, acc.min[0]);
        maxX = Math.max(maxX, acc.max[0]);
        minY = Math.min(minY, acc.min[1]);
        maxY = Math.max(maxY, acc.max[1]);
        minZ = Math.min(minZ, acc.min[2]);
        maxZ = Math.max(maxZ, acc.max[2]);
      }
      expect(minY, `${spec.id} bottom flush at y=0`).toBeCloseTo(0, 3);
      expect(maxX - minX, `${spec.id} width`).toBeCloseTo(spec.dims[0], 2);
      expect(maxY - minY, `${spec.id} height`).toBeCloseTo(spec.dims[1], 2);
      expect(maxZ - minZ, `${spec.id} depth`).toBeCloseTo(spec.dims[2], 2);

      const mapping = GLB_ASSET_OVERRIDES[spec.id];
      expect(mapping, `${spec.id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id], `${spec.id} external override`).toBeDefined();
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      expect(mapping.sourceForwardRotationDeg, `${spec.id} canonical +Z forward`).toBeUndefined();

      if (spec.inDefaultCatalog) {
        const defaultMapping = DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides[spec.id];
        expect(defaultMapping.url, `${spec.id} default catalog url`).toBe(
          `${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`
        );
        expect(defaultMapping.materialMode, `${spec.id} default catalog preserve`).toBe('preserve');
        expect(defaultMapping.sourceForwardRotationDeg, `${spec.id} no legacy -90 forward hack`).toBeUndefined();
      }
    }

    // Batch 5 合计 ~881 KB，严守 < 1.0 MiB
    expect(totalBytes).toBeLessThan(1.0 * 1024 * 1024);
  });

  it('护栏 1：fridge_double 移除旧 -90° 偏置后门面板保持 +Z 正向，110㎡/160㎡/180㎡ 冰箱面向操作区、bed_double 床头贴墙、shoe_bench 贴墙不堵门', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        // 模拟冰箱箱体 + 前门双拉手（严格位于 +Z=+0.34）
        const body = new THREE.Mesh(createBoxWithUv1(0.90, 1.85, 0.68, 0, 0.925, -0.02), atlasMat);
        const frontHandles = new THREE.Mesh(createBoxWithUv1(0.20, 1.10, 0.04, 0, 1.20, 0.34), atlasMat);
        frontHandles.name = 'FrontHandles';
        root.add(body, frontHandles);
        return root;
      });

      const def = getAssetDefinition('fridge_double')!;
      const fridge = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.fridge_double,
        def.defaultSize,
        def.pivotY,
        def.pivotZ,
        materials,
        { assetId: 'fridge_double' }
      );
      const box = new THREE.Box3().setFromObject(fridge);
      expect(box.min.y).toBeCloseTo(0, 3);
      expect(box.max.y).toBeCloseTo(def.defaultSize.height / 1000, 2);

      // 前门拉手位于 y>1.65 之外无遮挡？直接在箱体正面 +Z 放置小凸起（总深度 +Z 端顶点多于 -Z 端），验证归一化后门面板仍在 +Z 侧
      // （若仍残余 sourceForwardRotationDeg:-90，+Z 凸起会被偏转到 ±X 侧）
      fridge.updateMatrixWorld(true);
      let posZVerts = 0;
      let negZVerts = 0;
      let posXVerts = 0;
      let negXVerts = 0;
      fridge.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const pos = o.geometry.getAttribute('position');
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.z > 0.62) posZVerts += 1;
            if (v.z < 0.06) negZVerts += 1;
            if (v.x > 0.42) posXVerts += 1;
            if (v.x < -0.42) negXVerts += 1;
          }
        }
      });
      // pivotZ='back' => 冰箱占 z∈[0, 0.68]，前门拉手（24 顶点）落在 z≈0.68，故 +Z 端顶点明显多于 -Z 端，且左右对称
      expect(posZVerts).toBeGreaterThan(negZVerts);
      expect(posXVerts).toBe(negXVerts);

      // 校验 110㎡ 厨房冰箱 kit_fridge 朝南 (+yMm) 面向厨房室内中心
      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled110 = compileFloorPlan(refPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const kitFridge110 = compiled110.resolvedItems.find((r) => r.spec.id === 'kit_fridge')!;
      expect(Math.cos(kitFridge110.rotationRad), '110sqm kit_fridge faces south into kitchen').toBeGreaterThan(0.95);

      // 校验 180㎡ 别墅：kitchen_fridge 朝东面向厨房操作区、beds_bed 床头贴南墙面向室内、entry_shoe_bench 在玄关且不挡入户门
      const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const compiled180 = compileFloorPlan(villaPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const kitFridge180 = compiled180.resolvedItems.find((r) => r.spec.id === 'kitchen_fridge')!;
      expect(Math.sin(kitFridge180.rotationRad), '180sqm kitchen_fridge faces east into kitchen').toBeGreaterThan(0.95);

      const southBed180 = compiled180.resolvedItems.find((r) => r.spec.id === 'beds_bed')!;
      expect(southBed180.asset.id).toBe('bed_double');
      // 贴南墙 W_BEDS_S，面向室内北侧 (-yMm => cos(rotationRad) < -0.95)
      expect(Math.cos(southBed180.rotationRad), '180sqm beds_bed headboard on south wall facing north').toBeLessThan(-0.95);

      const entryBench180 = compiled180.resolvedItems.find((r) => r.spec.id === 'entry_shoe_bench')!;
      expect(entryBench180.asset.id).toBe('shoe_bench');
      expect(entryBench180.spec.roomId).toBe('villa_entry');
      expect(entryBench180.size.depth).toBeLessThanOrEqual(450);
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：dressing_table 的 Warm_Glow 拱形镜背灯环按实例克隆且保留 2 DC 不被合批吞并，HOME / CINEMA / AWAY 三情景自然联动且跨房间隔离', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(1.20, 1.45, 0.48, 0, 0.725, 0), atlasMat);
        body.name = 'Body';
        const glow = new THREE.Mesh(createBoxWithUv1(0.54, 0.58, 0.02, 0, 1.15, -0.17), warmGlowMat);
        glow.name = 'Glow';
        root.add(body, glow);
        return root;
      });

      const plan = {
        ...COMPACT_PRESET_APT_PLAN,
        items: [
          ...(COMPACT_PRESET_APT_PLAN.items ?? []),
          {
            id: 'living_dressing_table',
            assetId: 'dressing_table',
            label: '客厅背光梳妆台',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [3650, 1250] as [number, number], rotationDeg: 0 },
          },
          {
            id: 'master_dressing_table',
            assetId: 'dressing_table',
            label: '主卧背光梳妆台',
            roomId: 'master_bedroom',
            placement: { mode: 'world' as const, position: [5600, 1400] as [number, number], rotationDeg: 0 },
          },
        ],
      };

      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { dressing_table: GLB_ASSET_OVERRIDES.dressing_table },
      });
      await built.glbReadyPromise;

      const findWarmGlowMeshAndMat = (itemId: string): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } => {
        const holder = built.itemGroups.get(itemId)!.group;
        let found: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } | undefined;
        holder.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
            found = { mesh: o, mat: o.material };
          }
        });
        expect(found, `${itemId} Warm_Glow mesh`).toBeDefined();
        return found!;
      };

      try {
        const livingGlow = findWarmGlowMeshAndMat('living_dressing_table');
        const masterGlow = findWarmGlowMeshAndMat('master_dressing_table');

        // 1) 按实例克隆，绝不共享同一 Warm_Glow 材质；保留 keepUnmerged + 禁投影
        expect(livingGlow.mat).not.toBe(masterGlow.mat);
        expect(livingGlow.mesh.userData.keepUnmerged).toBe(true);
        expect(livingGlow.mesh.castShadow).toBe(false);
        expect(livingGlow.mesh.receiveShadow).toBe(false);
        expect(livingGlow.mat.userData.dynamicEmissive).toBe(true);

        // 2) 开启静态合批：2 张梳妆台的 Body 合批为 1 DC，各自的 Warm_Glow 保持在 Layer 0 不被吞并
        built.setSettledBatchEnabled?.(true);
        expect(livingGlow.mesh.layers.isEnabled(0)).toBe(true);
        expect(masterGlow.mesh.layers.isEnabled(0)).toBe(true);

        // 3) HOME：客厅与主卧背光灯环均暖亮
        const homeState = deriveSmartHomeState(compiled, 'home');
        built.syncFixtureLights(homeState.lights, 'night', false);
        const homeLivingIntensity = livingGlow.mat.emissiveIntensity;
        const homeMasterIntensity = masterGlow.mat.emissiveIntensity;
        expect(homeLivingIntensity).toBeGreaterThan(1.1);
        expect(homeMasterIntensity).toBeGreaterThan(0.9);

        // 4) CINEMA：客厅柔和暗化至暖琥珀 2700K，主卧独立关闭不串扰
        const cinemaState = applySmartScene(homeState, 'cinema', compiled);
        built.syncFixtureLights(cinemaState.lights, 'night', false);
        expect(livingGlow.mat.emissiveIntensity).toBeGreaterThan(0.5);
        expect(livingGlow.mat.emissiveIntensity).toBeLessThan(homeLivingIntensity);
        expect(masterGlow.mat.emissiveIntensity).toBe(0);
        expect(masterGlow.mat.color.getHex()).toBe(0xd2ccc2);

        // 5) AWAY：全部背光灯环干净熄灭（哑光蛋白石暖白，emissive=0）
        const awayState = applySmartScene(cinemaState, 'away', compiled);
        built.syncFixtureLights(awayState.lights, 'night', false);
        expect(livingGlow.mat.emissiveIntensity).toBe(0);
        expect(livingGlow.mat.emissive.getHex()).toBe(0x000000);
        expect(livingGlow.mat.color.getHex()).toBe(0xd2ccc2);
        expect(masterGlow.mat.emissiveIntensity).toBe(0);
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 3：多株 potted_plant（3 株同屋）与多张 shoe_bench（2 张）共享材质缓存并在静态合批中合并为各 1 DC 且保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const plantMat = createMockMaterials();
    const benchMat = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('potted_plant')) {
          root.add(new THREE.Mesh(createBoxWithUv1(0.62, 1.68, 0.62, 0, 0.84, 0), plantMat.atlasMat));
        } else {
          root.add(new THREE.Mesh(createBoxWithUv1(1.10, 0.46, 0.40, 0, 0.23, 0), benchMat.atlasMat));
        }
        return root;
      });

      const plan = {
        ...COMPACT_PRESET_APT_PLAN,
        items: [
          ...(COMPACT_PRESET_APT_PLAN.items ?? []),
          { id: 'plant_1', assetId: 'potted_plant', label: '景观树 1', roomId: 'living_dining', placement: { mode: 'world' as const, position: [1400, 1300] as [number, number], rotationDeg: 0 } },
          { id: 'plant_2', assetId: 'potted_plant', label: '景观树 2', roomId: 'living_dining', placement: { mode: 'world' as const, position: [2400, 1300] as [number, number], rotationDeg: 45 } },
          { id: 'plant_3', assetId: 'potted_plant', label: '景观树 3', roomId: 'living_dining', placement: { mode: 'world' as const, position: [3400, 1300] as [number, number], rotationDeg: -30 } },
          { id: 'bench_1', assetId: 'shoe_bench', label: '玄关换鞋凳 1', roomId: 'living_dining', placement: { mode: 'world' as const, position: [1800, 3200] as [number, number], rotationDeg: 0 } },
          { id: 'bench_2', assetId: 'shoe_bench', label: '玄关换鞋凳 2', roomId: 'living_dining', placement: { mode: 'world' as const, position: [3200, 3200] as [number, number], rotationDeg: 0 } },
        ],
      };

      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: {
          potted_plant: GLB_ASSET_OVERRIDES.potted_plant,
          shoe_bench: GLB_ASSET_OVERRIDES.shoe_bench,
        },
      });
      await built.glbReadyPromise;

      try {
        const checkMerged1Dc = (itemIds: string[], label: string): void => {
          const mats = new Set<THREE.Material>();
          for (const id of itemIds) {
            const holder = built.itemGroups.get(id)!.group;
            expect(holder.userData.glbSwapped, `${label} ${id} swapped`).toBe(true);
            holder.traverse((o) => {
              if (o instanceof THREE.Mesh && !Array.isArray(o.material)) mats.add(o.material);
            });
          }
          expect(mats.size, `${label} shared cached material`).toBe(1);
          const sharedMat = [...mats][0];

          built.setSettledBatchEnabled?.(true);
          const batchGroup = built.root.getObjectByName('settled_static_batch')!;
          expect(batchGroup).toBeDefined();
          const matched: THREE.Mesh[] = [];
          batchGroup.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material === sharedMat) matched.push(o);
          });
          expect(matched, `${label} merged into 1 DC`).toHaveLength(1);
          const uv1 = matched[0].geometry.getAttribute('uv1');
          expect(uv1, `${label} uv1 preserved`).toBeDefined();
          expect(uv1.count).toBe(matched[0].geometry.getAttribute('position').count);
        };

        checkMerged1Dc(['plant_1', 'plant_2', 'plant_3'], '3x potted_plant');
        checkMerged1Dc(['bench_1', 'bench_2'], '2x shoe_bench');
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      for (const b of [plantMat, benchMat]) {
        b.atlasMat.dispose();
        b.warmGlowMat.dispose();
        for (const t of b.textures) t.dispose();
      }
      materials.dispose();
    }
  });
});
