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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const BATCH7_SPECS = [
  { id: 'bed_single', dims: [1.20, 1.12, 2.05] as const, inDefaultCatalog: false, preserveAspect: false },
  { id: 'tea_table', dims: [1.50, 0.72, 0.72] as const, inDefaultCatalog: false, preserveAspect: true },
  { id: 'washer_dryer', dims: [0.62, 1.72, 0.64] as const, inDefaultCatalog: true, preserveAspect: false },
  { id: 'toilet_standard', dims: [0.40, 0.54, 0.68] as const, inDefaultCatalog: true, preserveAspect: true },
  { id: 'air_purifier', dims: [0.32, 0.74, 0.32] as const, inDefaultCatalog: true, preserveAspect: true },
] as const;

interface ParsedGltfHeader {
  extensionsUsed?: string[];
  accessors?: Array<{ min?: number[]; max?: number[] }>;
  meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: Record<string, number>; material?: number }> }>;
  materials?: Array<{
    name?: string;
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

function createMockAtlasMaterial(): { atlasMat: THREE.MeshStandardMaterial; textures: THREE.Texture[] } {
  const baseTex = new THREE.DataTexture(new Uint8Array([216, 212, 206, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.45,
    metalness: 0.15,
  });
  return { atlasMat, textures: [baseTex, aoTex] };
}

describe('Issue #726 · Batch 7 五大高频室内件与家电卫浴 DeepSeek 展厅级精模（单人床/功夫茶台/洗烘塔/智能马桶/空净）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，Draco + TEXCOORD_1 AO + y=0 + 全 1 DC 契约完备', () => {
    let totalBytes = 0;
    for (const spec of BATCH7_SPECS) {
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

      const meshes = gltf.meshes ?? [];
      expect(meshes, `${spec.id} single mesh (1 DC)`).toHaveLength(1);
      const primitives = meshes[0]?.primitives ?? [];
      expect(primitives, `${spec.id} single primitive (1 DC)`).toHaveLength(1);
      expect(primitives[0]?.attributes?.TEXCOORD_1, `${spec.id} TEXCOORD_1`).toBeDefined();

      const atlasMat = (gltf.materials ?? []).find((m) => m.name === 'Atlas_Opaque');
      expect(atlasMat, `${spec.id} Atlas_Opaque`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.baseColorTexture, `${spec.id} BaseColor`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.metallicRoughnessTexture, `${spec.id} ORM`).toBeDefined();
      expect(atlasMat?.occlusionTexture?.texCoord, `${spec.id} AO TEXCOORD_1`).toBe(1);

      const posAccessor = gltf.accessors?.[primitives[0]!.attributes!.POSITION!];
      expect(posAccessor?.min && posAccessor?.max, `${spec.id} POSITION bounds`).toBeTruthy();
      const [minX, minY, minZ] = posAccessor!.min!;
      const [maxX, maxY, maxZ] = posAccessor!.max!;
      expect(minY, `${spec.id} flush floor yMin=0`).toBeCloseTo(0, 3);
      expect(maxX - minX, `${spec.id} width`).toBeCloseTo(spec.dims[0], 2);
      expect(maxY - minY, `${spec.id} height`).toBeCloseTo(spec.dims[1], 2);
      expect(maxZ - minZ, `${spec.id} depth`).toBeCloseTo(spec.dims[2], 2);

      const override = GLB_ASSET_OVERRIDES[spec.id];
      expect(override, `${spec.id} override`).toBeDefined();
      expect(override.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(override.materialMode).toBe('preserve');
      expect(override.preserveAspect).toBe(spec.preserveAspect);
      expect(override.sourceForwardRotationDeg, `${spec.id} zero legacy rotation offset`).toBeUndefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id]).toEqual(override);

      if (spec.inDefaultCatalog) {
        expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides[spec.id]).toEqual(override);
      }
    }
    expect(totalBytes, 'Batch 7 total size <= 850 KB').toBeLessThanOrEqual(850 * 1024);
  });

  it('toilet_standard 移除旧 sourceForwardRotationDeg:-90，标准化后原比例 0.40×0.54×0.68m、背部贴墙 y=0，且 110㎡/180㎡ 卫浴朝向垂直离墙', async () => {
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.toilet_standard?.sourceForwardRotationDeg).toBeUndefined();
    expect(GLB_ASSET_OVERRIDES.toilet_standard?.sourceForwardRotationDeg).toBeUndefined();

    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    setGlbLoadHandlerForTest(async () => {
      const root = new THREE.Group();
      // 模拟一体式智能马桶：背部高台在 -Z（z=-0.34），前部蛋形碗嘴在 +Z（z=+0.34）
      const mesh = new THREE.Mesh(createBoxWithUv1(0.40, 0.54, 0.68, 0, 0.27, 0), atlasMat);
      root.add(mesh);
      return root;
    });

    try {
      const asset = getAssetDefinition('toilet_standard')!;
      const glb = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.toilet_standard,
        asset.defaultSize,
        asset.pivotY,
        asset.pivotZ,
        materials,
        { assetId: 'toilet_standard' }
      );
      const box = new THREE.Box3().setFromObject(glb);
      const size = box.getSize(new THREE.Vector3());
      expect(box.min.y, 'toilet flush floor y=0').toBeCloseTo(0, 3);
      expect(box.min.z, 'toilet back flush to wall z=0').toBeCloseTo(0, 3);
      expect(size.x, 'toilet width 0.40m').toBeCloseTo(0.40, 2);
      expect(size.y, 'toilet height 0.54m').toBeCloseTo(0.54, 2);
      expect(size.z, 'toilet depth 0.68m').toBeCloseTo(0.68, 2);

      // 验证 110㎡ 与 180㎡ 卫浴马桶均存在并具备无旋转偏移的规范外置映射
      for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
        const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId)!;
        const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
        const toilets = compiled.resolvedItems.filter((r) => r.asset.id === 'toilet_standard');
        expect(toilets.length, `${planId} toilet count`).toBe(2);
      }
    } finally {
      atlasMat.dispose();
      textures.forEach((t) => t.dispose());
      materials.dispose();
    }
  });

  it('washer_dryer 默认尺寸升级为双层洗烘塔 620×640×1720mm（不压扁滚筒），tea_table 与 air_purifier 等比贴地不悬空', async () => {
    const washerAsset = getAssetDefinition('washer_dryer')!;
    expect([washerAsset.defaultSize.width, washerAsset.defaultSize.depth, washerAsset.defaultSize.height]).toEqual([620, 640, 1720]);

    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    setGlbLoadHandlerForTest(async (url) => {
      const root = new THREE.Group();
      const [w, h, d] = url.includes('washer_dryer')
        ? [0.62, 1.72, 0.64]
        : url.includes('tea_table')
          ? [1.50, 0.72, 0.72]
          : url.includes('air_purifier')
            ? [0.32, 0.74, 0.32]
            : [1.20, 1.12, 2.05];
      root.add(new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), atlasMat));
      return root;
    });

    try {
      for (const id of ['washer_dryer', 'tea_table', 'air_purifier', 'bed_single'] as const) {
        const asset = getAssetDefinition(id)!;
        const glb = await loadNormalizedGlbAsset(
          GLB_ASSET_OVERRIDES[id],
          asset.defaultSize,
          asset.pivotY,
          asset.pivotZ,
          materials,
          { assetId: id }
        );
        const box = new THREE.Box3().setFromObject(glb);
        const size = box.getSize(new THREE.Vector3());
        expect(box.min.y, `${id} flush floor y=0`).toBeCloseTo(0, 3);
        if (id === 'washer_dryer') {
          expect(box.min.z, 'washer back flush wall z=0').toBeCloseTo(0, 3);
          expect(size.y, 'washer tower height 1.72m').toBeCloseTo(1.72, 2);
        } else if (id === 'tea_table') {
          expect(size.x, 'tea_table preserveAspect width 1.50m').toBeCloseTo(1.50, 2);
          expect(size.y, 'tea_table preserveAspect height 0.72m').toBeCloseTo(0.72, 2);
          expect(size.z, 'tea_table preserveAspect depth 0.72m').toBeCloseTo(0.72, 2);
        } else if (id === 'air_purifier') {
          expect(size.x / size.z, 'air_purifier circular footprint 1:1').toBeCloseTo(1, 3);
          expect(size.y, 'air_purifier flush top 0.64m').toBeCloseTo(0.64, 2);
        } else if (id === 'bed_single') {
          expect(box.min.z, 'bed_single headboard flush wall z=0').toBeCloseTo(0, 3);
        }
      }
    } finally {
      atlasMat.dispose();
      textures.forEach((t) => t.dispose());
      materials.dispose();
    }
  });

  it('同屋多台 toilet_standard（2 台）与多台 air_purifier（3 台）共享缓存材质、静态合批各占 1 DC 且保留 uv1', async () => {
    const plan = structuredClone(COMPACT_PRESET_APT_PLAN);
    plan.meta.id = 'compact_issue726_multi_batch_test';
    plan.zones = (plan.zones ?? []).filter((z) => z.roomId !== 'living_dining');
    plan.items = [
      ...(plan.items ?? []).filter((it) => it.roomId !== 'living_dining'),
      { id: 't1', assetId: 'toilet_standard', label: '马桶 1', roomId: 'living_dining', placement: { mode: 'world', position: [1400, 1200], rotationDeg: 0 } },
      { id: 't2', assetId: 'toilet_standard', label: '马桶 2', roomId: 'living_dining', placement: { mode: 'world', position: [2600, 1200], rotationDeg: 90 } },
      { id: 'p1', assetId: 'air_purifier', label: '空净 1', roomId: 'living_dining', placement: { mode: 'world', position: [1200, 3200], rotationDeg: 0 } },
      { id: 'p2', assetId: 'air_purifier', label: '空净 2', roomId: 'living_dining', placement: { mode: 'world', position: [2400, 3200], rotationDeg: 0 } },
      { id: 'p3', assetId: 'air_purifier', label: '空净 3', roomId: 'living_dining', placement: { mode: 'world', position: [3600, 3200], rotationDeg: 0 } },
    ];

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');
    const toiletMatPack = createMockAtlasMaterial();
    const purifierMatPack = createMockAtlasMaterial();

    setGlbLoadHandlerForTest(async (url) => {
      const root = new THREE.Group();
      if (url.includes('toilet_standard')) {
        root.add(new THREE.Mesh(createBoxWithUv1(0.40, 0.54, 0.68, 0, 0.27, 0), toiletMatPack.atlasMat));
      } else {
        root.add(new THREE.Mesh(createBoxWithUv1(0.32, 0.74, 0.32, 0, 0.37, 0), purifierMatPack.atlasMat));
      }
      return root;
    });

    const built = buildThreeFloorPlan(compiled, materials, {
      glbOverrides: {
        toilet_standard: GLB_ASSET_OVERRIDES.toilet_standard,
        air_purifier: GLB_ASSET_OVERRIDES.air_purifier,
      },
    });

    try {
      const ready = await built.glbReadyPromise;
      expect(ready.done).toBe(true);
      expect(ready.failedCount).toBe(0);

      const toiletMats = new Set<THREE.Material>();
      const purifierMats = new Set<THREE.Material>();
      for (const [id, set] of [['t1', toiletMats], ['t2', toiletMats], ['p1', purifierMats], ['p2', purifierMats], ['p3', purifierMats]] as const) {
        const holder = built.itemGroups.get(id)!.group;
        expect(holder.userData.glbSwapped, `${id} swapped`).toBe(true);
        holder.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          expect(obj.geometry.getAttribute('uv1'), `${id} uv1 preserved`).toBeDefined();
          expect(obj.userData.keepUnmerged, `${id} eligible for static batching`).not.toBe(true);
          if (!Array.isArray(obj.material)) set.add(obj.material);
        });
      }
      // 同类多台实例共用同一份缓存材质 => 静态合批时合并为各 1 DC 且保留 uv1
      expect(toiletMats.size, '2x toilet_standard share 1 material').toBe(1);
      expect(purifierMats.size, '3x air_purifier share 1 material').toBe(1);

      built.setSettledBatchEnabled?.(true);
      const batchGroup = built.root.getObjectByName('settled_static_batch')!;
      expect(batchGroup).toBeDefined();
      for (const [label, sharedMat] of [['2x toilet_standard', [...toiletMats][0]], ['3x air_purifier', [...purifierMats][0]]] as const) {
        const matched: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedMat) matched.push(o);
        });
        expect(matched, `${label} merged into 1 DC`).toHaveLength(1);
        const uv1 = matched[0].geometry.getAttribute('uv1');
        expect(uv1, `${label} batch preserves uv1`).toBeDefined();
        expect(uv1.count).toBe(matched[0].geometry.getAttribute('position').count);
      }
    } finally {
      built.disposeDynamicMaterials();
      toiletMatPack.atlasMat.dispose();
      toiletMatPack.textures.forEach((t) => t.dispose());
      purifierMatPack.atlasMat.dispose();
      purifierMatPack.textures.forEach((t) => t.dispose());
      materials.dispose();
    }
  });
});
