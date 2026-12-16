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

const BATCH6_SPECS = [
  { id: 'coffee_table_round_set', dims: [1.05, 0.38, 0.85] as const, inDefaultCatalog: true, doubleSided: undefined },
  { id: 'dining_table_round', dims: [1.35, 0.75, 1.35] as const, inDefaultCatalog: false, doubleSided: undefined },
  { id: 'sofa_curved', dims: [2.60, 0.78, 1.12] as const, inDefaultCatalog: true, doubleSided: undefined },
  { id: 'bed_bench', dims: [1.50, 0.45, 0.44] as const, inDefaultCatalog: false, doubleSided: undefined },
  { id: 'indoor_planter', dims: [0.95, 0.92, 0.38] as const, inDefaultCatalog: true, doubleSided: true },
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
  const baseTex = new THREE.DataTexture(new Uint8Array([208, 194, 174, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([215, 215, 215, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.62,
    metalness: 0.08,
  });
  return { atlasMat, textures: [baseTex, aoTex] };
}

describe('Issue #722 · Batch 6 五大意式雕塑感家具与绿植 DeepSeek 展厅级精模（子母圆茶几/圆餐桌/弧形沙发/床尾凳/建筑花槽）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，Draco + TEXCOORD_1 AO + y=0 + 全 1 DC 契约完备', () => {
    let totalBytes = 0;
    for (const spec of BATCH6_SPECS) {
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

      const posIdx = primitives[0]?.attributes?.POSITION;
      expect(posIdx, `${spec.id} POSITION accessor`).toBeDefined();
      const acc = gltf.accessors?.[posIdx!];
      expect(acc?.min && acc?.max, `${spec.id} accessor min/max`).toBeTruthy();
      expect(acc!.min![1], `${spec.id} bottom flush at y=0`).toBeCloseTo(0, 3);
      expect(acc!.max![0] - acc!.min![0], `${spec.id} width`).toBeCloseTo(spec.dims[0], 2);
      expect(acc!.max![1] - acc!.min![1], `${spec.id} height`).toBeCloseTo(spec.dims[1], 2);
      expect(acc!.max![2] - acc!.min![2], `${spec.id} depth`).toBeCloseTo(spec.dims[2], 2);

      const mapping = GLB_ASSET_OVERRIDES[spec.id];
      expect(mapping, `${spec.id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id], `${spec.id} external override`).toBeDefined();
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      expect(mapping.sourceForwardRotationDeg, `${spec.id} canonical +Z forward`).toBeUndefined();
      if (spec.doubleSided) {
        expect(mapping.doubleSided, `${spec.id} doubleSided foliage`).toBe(true);
      }

      if (spec.inDefaultCatalog) {
        const defaultMapping = DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides[spec.id];
        expect(defaultMapping.url, `${spec.id} default catalog url`).toBe(
          `${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`
        );
        expect(defaultMapping.materialMode, `${spec.id} default catalog preserve`).toBe('preserve');
        expect(defaultMapping.sourceForwardRotationDeg, `${spec.id} no legacy rotation hack`).toBeUndefined();
      }
    }

    // Batch 6 合计 ~863 KB，严守 < 1.0 MiB
    expect(totalBytes).toBeLessThan(1.0 * 1024 * 1024);
  });

  it('护栏 1：sofa_curved 凹弧朝 +Z 无遗留偏置、dining_table_round 精确 0.750m 匹配餐椅、bed_bench 床尾居中不穿床', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('sofa_curved')) {
          // 模拟弧形沙发：靠背中段在 -Z，两翼向前微收，凹弧面向 +Z
          const base = new THREE.Mesh(createBoxWithUv1(2.60, 0.40, 1.12, 0, 0.20, 0), atlasMat);
          const backCenter = new THREE.Mesh(createBoxWithUv1(1.40, 0.38, 0.22, 0, 0.59, -0.45), atlasMat);
          root.add(base, backCenter);
        } else if (url.includes('dining_table_round')) {
          root.add(new THREE.Mesh(createBoxWithUv1(1.35, 0.75, 1.35, 0, 0.375, 0), atlasMat));
        } else {
          root.add(new THREE.Mesh(createBoxWithUv1(1.50, 0.45, 0.44, 0, 0.225, 0), atlasMat));
        }
        return root;
      });

      // 1) sofa_curved 靠背归一化后仍严格留在背面（pivotZ='back' => 靠背近 z=0，座面向 +Z 展开）
      const sofaDef = getAssetDefinition('sofa_curved')!;
      const sofa = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.sofa_curved,
        sofaDef.defaultSize,
        sofaDef.pivotY,
        sofaDef.pivotZ,
        materials,
        { assetId: 'sofa_curved' }
      );
      sofa.updateMatrixWorld(true);
      const sofaBox = new THREE.Box3().setFromObject(sofa);
      expect(sofaBox.min.y).toBeCloseTo(0, 3);
      let hiZSum = 0;
      let hiCnt = 0;
      sofa.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const pos = o.geometry.getAttribute('position');
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.y > sofaBox.max.y * 0.72) { hiZSum += v.z; hiCnt += 1; }
          }
        }
      });
      expect(hiCnt).toBeGreaterThan(0);
      const midZ = (sofaBox.min.z + sofaBox.max.z) * 0.5;
      expect(hiZSum / hiCnt, 'curved sofa backrest stays on back half (-Z), concave faces +Z').toBeLessThan(midZ);

      // 2) dining_table_round 归一化高度严格 0.750m，与餐椅（座高 ~0.45m、总高 0.80m）比例协调
      const tableDef = getAssetDefinition('dining_table_round')!;
      const table = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.dining_table_round,
        tableDef.defaultSize,
        tableDef.pivotY,
        tableDef.pivotZ,
        materials,
        { assetId: 'dining_table_round' }
      );
      const tableBox = new THREE.Box3().setFromObject(table);
      expect(tableBox.min.y).toBeCloseTo(0, 3);
      expect(tableBox.max.y).toBeCloseTo(0.75, 3);

      // 3) bed_bench 通过 relative_to 放置在主卧床尾时居中不穿床且底面贴地 y=0
      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const planWithBench = {
        ...refPlan,
        items: [
          ...(refPlan.items ?? []),
          {
            id: 'master_bed_bench',
            assetId: 'bed_bench',
            label: '主卧床尾凳',
            roomId: 'master_bedroom',
            placement: { mode: 'relative_to' as const, targetItemId: 'master_bed', relation: 'front' as const, gapMm: 140 },
          },
        ],
      };
      const compiled = compileFloorPlan(planWithBench, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const bed = compiled.resolvedItems.find((r) => r.spec.id === 'master_bed')!;
      const bench = compiled.resolvedItems.find((r) => r.spec.id === 'master_bed_bench')!;
      expect(bench.xMm, 'bed_bench centered along master_bed width').toBeCloseTo(bed.xMm, 0);
      const distY = Math.abs(bench.yMm - bed.yMm);
      const minNoClipY = bed.size.depth / 2 + bench.size.depth / 2;
      expect(distY, 'bed_bench clears master_bed foot with zero clipping').toBeGreaterThanOrEqual(minNoClipY + 100);
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：多组 indoor_planter（3 组同屋）启用 DoubleSide 防叶片背面发黑，且共享材质缓存静态合批为 1 DC 并保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        root.add(new THREE.Mesh(createBoxWithUv1(0.95, 0.92, 0.38, 0, 0.46, 0), atlasMat));
        return root;
      });

      const plan = {
        ...COMPACT_PRESET_APT_PLAN,
        items: [
          ...(COMPACT_PRESET_APT_PLAN.items ?? []),
          { id: 'planter_1', assetId: 'indoor_planter', label: '建筑花槽 1', roomId: 'living_dining', placement: { mode: 'world' as const, position: [1400, 1250] as [number, number], rotationDeg: 0 } },
          { id: 'planter_2', assetId: 'indoor_planter', label: '建筑花槽 2', roomId: 'living_dining', placement: { mode: 'world' as const, position: [2800, 1250] as [number, number], rotationDeg: 0 } },
          { id: 'planter_3', assetId: 'indoor_planter', label: '建筑花槽 3', roomId: 'living_dining', placement: { mode: 'world' as const, position: [4100, 1250] as [number, number], rotationDeg: 90 } },
        ],
      };

      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { indoor_planter: GLB_ASSET_OVERRIDES.indoor_planter },
      });
      await built.glbReadyPromise;

      try {
        const mats = new Set<THREE.Material>();
        for (const id of ['planter_1', 'planter_2', 'planter_3']) {
          const holder = built.itemGroups.get(id)!.group;
          expect(holder.userData.glbSwapped, `${id} swapped`).toBe(true);
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && !Array.isArray(o.material)) {
              mats.add(o.material);
              expect(o.material.side, `${id} DoubleSide botanical leaves`).toBe(THREE.DoubleSide);
            }
          });
        }
        expect(mats.size, '3x indoor_planter share 1 cached Atlas_Opaque material').toBe(1);
        const sharedMat = [...mats][0];

        built.setSettledBatchEnabled?.(true);
        const batchGroup = built.root.getObjectByName('settled_static_batch')!;
        expect(batchGroup).toBeDefined();
        const matched: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedMat) matched.push(o);
        });
        expect(matched, '3x indoor_planter merged into 1 DC').toHaveLength(1);
        const uv1 = matched[0].geometry.getAttribute('uv1');
        expect(uv1, 'indoor_planter batch preserves uv1').toBeDefined();
        expect(uv1.count).toBe(matched[0].geometry.getAttribute('position').count);
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });
});
