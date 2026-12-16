import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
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
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const BATCH8_SPECS = [
  { id: 'outdoor_dining_table', dims: [2.00, 0.75, 0.95] as const, preserveAspect: false, doubleSided: undefined, autoAlignLongAxis: true },
  { id: 'patio_lounge_chair', dims: [0.78, 0.82, 1.95] as const, preserveAspect: true, doubleSided: undefined, autoAlignLongAxis: undefined },
  { id: 'outdoor_table_round', dims: [0.72, 0.46, 0.72] as const, preserveAspect: true, doubleSided: undefined, autoAlignLongAxis: undefined },
  { id: 'outdoor_armchair', dims: [0.64, 0.78, 0.66] as const, preserveAspect: true, doubleSided: undefined, autoAlignLongAxis: undefined },
  { id: 'courtyard_tree', dims: [2.40, 3.20, 2.40] as const, preserveAspect: true, doubleSided: true, autoAlignLongAxis: undefined },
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
  const baseTex = new THREE.DataTexture(new Uint8Array([198, 178, 152, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.55,
    metalness: 0.12,
  });
  return { atlasMat, textures: [baseTex, aoTex] };
}

describe('Issue #732 · Batch 8 五大庭院与户外 DeepSeek 展厅级精模（户外餐桌/躺椅/圆茶几/编藤扶手椅/庭院橄榄树）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，Draco + TEXCOORD_1 AO + y=0 + 全 1 DC 契约完备', () => {
    let totalBytes = 0;
    for (const spec of BATCH8_SPECS) {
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
      expect(override.doubleSided).toBe(spec.doubleSided);
      expect(override.autoAlignLongAxis).toBe(spec.autoAlignLongAxis);
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id]).toEqual(override);
    }
    expect(totalBytes, 'Batch 8 total size <= 920 KB').toBeLessThanOrEqual(920 * 1024);
  });

  it('courtyard_tree 开启双面橄榄叶渲染（DoubleSide），5 款户外精模均等比贴地 y=0 且 outdoor_dining_table 支持长轴自动对齐', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    setGlbLoadHandlerForTest(async (url) => {
      const root = new THREE.Group();
      const spec = BATCH8_SPECS.find((s) => url.includes(s.id)) ?? BATCH8_SPECS[0];
      const [w, h, d] = spec.dims;
      root.add(new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), atlasMat));
      return root;
    });

    try {
      for (const spec of BATCH8_SPECS) {
        const asset = getAssetDefinition(spec.id)!;
        const glb = await loadNormalizedGlbAsset(
          GLB_ASSET_OVERRIDES[spec.id],
          asset.defaultSize,
          asset.pivotY,
          asset.pivotZ,
          materials,
          { assetId: spec.id }
        );
        const box = new THREE.Box3().setFromObject(glb);
        const size = box.getSize(new THREE.Vector3());
        expect(box.min.y, `${spec.id} flush floor y=0`).toBeCloseTo(0, 3);
        expect(size.x, `${spec.id} default width`).toBeCloseTo(spec.dims[0], 2);
        expect(size.y, `${spec.id} default height`).toBeCloseTo(spec.dims[1], 2);
        expect(size.z, `${spec.id} default depth`).toBeCloseTo(spec.dims[2], 2);
        if (spec.id === 'courtyard_tree') {
          let sawDoubleSide = false;
          glb.traverse((o) => {
            if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.material.side === THREE.DoubleSide) sawDoubleSide = true;
          });
          expect(sawDoubleSide, 'courtyard_tree leaves rendered DoubleSide').toBe(true);
        }
      }

      // Rotated target footprint [950, 2000, 750] auto-aligns outdoor_dining_table without 2:1 squash
      const rotTable = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.outdoor_dining_table,
        { width: 950, depth: 2000, height: 750 },
        'bottom',
        'center',
        materials,
        { assetId: 'outdoor_dining_table' }
      );
      const rotSize = new THREE.Box3().setFromObject(rotTable).getSize(new THREE.Vector3());
      expect(rotSize.x).toBeCloseTo(0.95, 2);
      expect(rotSize.z).toBeCloseTo(2.0, 2);
    } finally {
      atlasMat.dispose();
      textures.forEach((t) => t.dispose());
      materials.dispose();
    }
  });

  it('180㎡ 别墅露台 5 款户外精模全部外置挂载，2 把 outdoor_armchair 共享缓存材质并静态合批为 1 DC（保留 uv1）', async () => {
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');
    const chairPack = createMockAtlasMaterial();
    setGlbLoadHandlerForTest(async (url) => {
      const root = new THREE.Group();
      const spec = BATCH8_SPECS.find((s) => url.includes(s.id));
      const [w, h, d] = spec ? spec.dims : [0.64, 0.78, 0.66];
      root.add(new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), chairPack.atlasMat));
      return root;
    });

    const built = buildThreeFloorPlan(compiled, materials, {
      glbOverrides: Object.fromEntries(BATCH8_SPECS.map((s) => [s.id, GLB_ASSET_OVERRIDES[s.id]])),
    });

    try {
      const ready = await built.glbReadyPromise;
      expect(ready.done).toBe(true);
      expect(ready.failedCount).toBe(0);

      const armchairMats = new Set<THREE.Material>();
      for (const id of ['terrace_armchair_1', 'terrace_armchair_2'] as const) {
        const holder = built.itemGroups.get(id)!.group;
        expect(holder.userData.glbSwapped, `${id} swapped`).toBe(true);
        holder.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          expect(o.geometry.getAttribute('uv1'), `${id} uv1`).toBeDefined();
          if (!Array.isArray(o.material)) armchairMats.add(o.material);
        });
      }
      expect(armchairMats.size, '2x outdoor_armchair share 1 cached material').toBe(1);

      built.setSettledBatchEnabled?.(true);
      const batchGroup = built.root.getObjectByName('settled_static_batch')!;
      expect(batchGroup).toBeDefined();
      const sharedMat = [...armchairMats][0];
      const matched: THREE.Mesh[] = [];
      batchGroup.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material === sharedMat) matched.push(o);
      });
      expect(matched, 'outdoor batch merges shared-material exterior meshes into 1 DC').toHaveLength(1);
      expect(matched[0].geometry.getAttribute('uv1')).toBeDefined();
    } finally {
      built.disposeDynamicMaterials();
      chairPack.atlasMat.dispose();
      chairPack.textures.forEach((t) => t.dispose());
      materials.dispose();
    }
  });
});
