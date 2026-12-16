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

const BATCH2_HERO_IDS = [
  'dining_chair',
  'sofa_3seat',
  'sideboard',
  'pendant_light',
  'floor_lamp',
] as const;

interface ParsedGltfHeader {
  extensionsUsed?: string[];
  nodes?: Array<{ name?: string; mesh?: number }>;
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
  const baseTex = new THREE.DataTexture(new Uint8Array([210, 198, 180, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([205, 205, 205, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.65,
    metalness: 0.1,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    name: 'Warm_Glow',
    color: new THREE.Color(1, 0.86, 0.66),
    emissive: new THREE.Color(1, 0.8, 0.55),
    emissiveIntensity: 1.6,
    roughness: 0.35,
    metalness: 0,
  });
  return { atlasMat, warmGlowMat, textures: [baseTex, aoTex] };
}

describe('Issue #711 · 5 款高频软装与灯具 DeepSeek 展厅级精模 Batch 2（餐椅/三人沙发/餐边柜/餐吊灯/落地灯）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，且 Draco + TEXCOORD_1 AO + Warm_Glow 契约完备', () => {
    let totalBytes = 0;
    for (const id of BATCH2_HERO_IDS) {
      expect(getAssetDefinition(id), `${id} asset definition`).toBeDefined();
      expect(
        fs.existsSync(path.join(TWIN3D_PUBLIC_DIR, 'models', `${id}.glb`)),
        `${id} old low-poly duplicate must be removed from twin-3d/public/models`
      ).toBe(false);

      const diskPath = path.join(EXTERNAL_PACK_DIR, `${id}.glb`);
      expect(fs.existsSync(diskPath), `${id} external GLB exists`).toBe(true);
      totalBytes += fs.statSync(diskPath).size;

      const gltf = parseGlbHeader(diskPath);
      expect(gltf.extensionsUsed ?? [], `${id} Draco compression`).toContain('KHR_draco_mesh_compression');

      const atlasMat = (gltf.materials ?? []).find((m) => m.name === 'Atlas_Opaque');
      expect(atlasMat, `${id} Atlas_Opaque material`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.baseColorTexture, `${id} BaseColor`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.metallicRoughnessTexture, `${id} ORM`).toBeDefined();
      expect(atlasMat?.occlusionTexture?.texCoord, `${id} TEXCOORD_1 AO`).toBe(1);

      const hasTexcoord1 = (gltf.meshes ?? []).some((m) =>
        (m.primitives ?? []).some((p) => p.attributes?.TEXCOORD_1 !== undefined)
      );
      expect(hasTexcoord1, `${id} TEXCOORD_1`).toBe(true);

      const mapping = GLB_ASSET_OVERRIDES[id];
      expect(mapping, `${id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[id], `${id} in BLENDER_PACK_EXTERNAL_GLB_OVERRIDES`).toBeDefined();
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
    }

    // DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.dining_chair 同步指向外置目录，不残留旧路径
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.dining_chair.url).toBe(
      `${EXTERNAL_BLENDER_PACK_URL_PREFIX}dining_chair.glb`
    );
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.dining_chair.materialMode).toBe('preserve');

    // Batch 2 合计 1.04 MiB，严守 < 1.2 MiB
    expect(totalBytes).toBeLessThan(1.2 * 1024 * 1024);

    // 校验 pendant_light.glb 吸顶坐标 y∈[-0.780, 0] 与 2 DC Warm_Glow
    const pendantGltf = parseGlbHeader(path.join(EXTERNAL_PACK_DIR, 'pendant_light.glb'));
    expect(pendantGltf.meshes ?? []).toHaveLength(2);
    expect((pendantGltf.materials ?? []).some((m) => m.name === 'Warm_Glow')).toBe(true);
    let minY = Infinity;
    let maxY = -Infinity;
    for (const m of pendantGltf.meshes ?? []) {
      for (const pr of m.primitives ?? []) {
        const posIdx = pr.attributes?.POSITION;
        if (posIdx === undefined) continue;
        const acc = pendantGltf.accessors?.[posIdx];
        if (acc?.min) minY = Math.min(minY, acc.min[1]);
        if (acc?.max) maxY = Math.max(maxY, acc.max[1]);
      }
    }
    expect(maxY).toBeCloseTo(0, 3);
    expect(minY).toBeCloseTo(-0.78, 3);

    // 校验 floor_lamp.glb 2 DC Warm_Glow
    const floorLampGltf = parseGlbHeader(path.join(EXTERNAL_PACK_DIR, 'floor_lamp.glb'));
    expect(floorLampGltf.meshes ?? []).toHaveLength(2);
    expect((floorLampGltf.materials ?? []).some((m) => m.name === 'Warm_Glow')).toBe(true);
  });

  it('护栏 1：pendant_light 按 pivotY="top" 归一化后吸顶盒紧贴 y=0、灯体自然下垂至 y=-0.780（绝不穿顶倒置），保留 2 DC', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(1.1, 0.7755, 0.12, 0, -0.38775, 0), atlasMat);
        body.name = 'Body';
        const glow = new THREE.Mesh(createBoxWithUv1(0.94, 0.0158, 0.054, 0, -0.7721, 0), warmGlowMat);
        glow.name = 'Glow';
        root.add(body, glow);
        return root;
      });

      const def = getAssetDefinition('pendant_light')!;
      expect(def.mountType).toBe('ceiling');
      expect(def.pivotY).toBe('top');
      expect(def.pivotZ).toBe('center');

      const pendant = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.pendant_light,
        def.defaultSize,
        def.pivotY,
        def.pivotZ,
        materials,
        { assetId: 'pendant_light' }
      );

      const box = new THREE.Box3().setFromObject(pendant);
      expect(box.max.y).toBeCloseTo(0, 3);
      expect(box.min.y).toBeCloseTo(-0.78, 3);
      expect((box.min.x + box.max.x) * 0.5).toBeCloseTo(0, 3);
      expect((box.min.z + box.max.z) * 0.5).toBeCloseTo(0, 3);

      const meshes: THREE.Mesh[] = [];
      pendant.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
      expect(meshes).toHaveLength(2);

      const glowMesh = meshes.find((m) => (m.material as THREE.MeshStandardMaterial).userData?.isWarmGlowDiffuser);
      expect(glowMesh, 'Warm_Glow mesh').toBeDefined();
      expect(glowMesh!.castShadow).toBe(false);
      expect(glowMesh!.receiveShadow).toBe(false);
      expect(glowMesh!.userData.keepUnmerged).toBe(true);
      expect((glowMesh!.material as THREE.MeshStandardMaterial).userData.dynamicEmissive).toBe(true);
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：pendant_light 与 floor_lamp 的 Warm_Glow 接入 Home / Cinema / Away 情景联动且按房间独立隔离、不被静态合批吞并', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('pendant_light')) {
          root.add(
            new THREE.Mesh(createBoxWithUv1(1.1, 0.7755, 0.12, 0, -0.38775, 0), atlasMat),
            new THREE.Mesh(createBoxWithUv1(0.94, 0.0158, 0.054, 0, -0.7721, 0), warmGlowMat)
          );
        } else if (url.includes('floor_lamp')) {
          root.add(
            new THREE.Mesh(createBoxWithUv1(0.38, 1.62, 0.38, 0, 0.81, 0), atlasMat),
            new THREE.Mesh(createBoxWithUv1(0.37, 0.42, 0.37, 0, 1.41, 0), warmGlowMat)
          );
        } else {
          root.add(new THREE.Mesh(createBoxWithUv1(0.5, 0.8, 0.5, 0, 0.4, 0), atlasMat));
        }
        return root;
      });

      const plan = {
        ...COMPACT_PRESET_APT_PLAN,
        items: [
          ...(COMPACT_PRESET_APT_PLAN.items ?? []),
          {
            id: 'living_floor_lamp',
            assetId: 'floor_lamp',
            label: '客厅落地灯',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [1200, 3200] as [number, number], rotationDeg: 0 },
          },
          {
            id: 'master_floor_lamp',
            assetId: 'floor_lamp',
            label: '主卧落地灯',
            roomId: 'master_bedroom',
            placement: { mode: 'world' as const, position: [5600, 2600] as [number, number], rotationDeg: 0 },
          },
        ],
      };

      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: {
          pendant_light: GLB_ASSET_OVERRIDES.pendant_light,
          floor_lamp: GLB_ASSET_OVERRIDES.floor_lamp,
        },
      });
      await built.glbReadyPromise;

      const findWarmGlowMat = (itemId: string): THREE.MeshStandardMaterial => {
        const holder = built.itemGroups.get(itemId)!.group;
        let found: THREE.MeshStandardMaterial | undefined;
        holder.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
            found = o.material;
          }
        });
        expect(found, `${itemId} Warm_Glow material`).toBeDefined();
        return found!;
      };

      try {
        const pendantGlow = findWarmGlowMat('dining_light');
        const livingLampGlow = findWarmGlowMat('living_floor_lamp');
        const masterLampGlow = findWarmGlowMat('master_floor_lamp');

        // 两个房间的落地灯绝不共享同一材质实例（按实例隔离）
        expect(livingLampGlow).not.toBe(masterLampGlow);
        expect(pendantGlow).not.toBe(livingLampGlow);

        // 开启静态合批后 Warm_Glow 仍保留在 Layer 0，不被合并
        built.setSettledBatchEnabled?.(true);
        for (const id of ['dining_light', 'living_floor_lamp', 'master_floor_lamp']) {
          const holder = built.itemGroups.get(id)!.group;
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
              expect(o.layers.isEnabled(0), `${id} Warm_Glow stays unbatched on layer 0`).toBe(true);
            }
          });
        }

        // 1) Home 模式：客餐厅与主卧均点亮
        const homeState = deriveSmartHomeState(compiled, 'home');
        built.syncFixtureLights(homeState.lights, 'night', false);
        const homePendantIntensity = pendantGlow.emissiveIntensity;
        const homeLivingIntensity = livingLampGlow.emissiveIntensity;
        expect(homePendantIntensity).toBeGreaterThan(1.1);
        expect(homeLivingIntensity).toBeGreaterThan(1.1);
        expect(pendantGlow.opacity).toBe(1);
        expect(pendantGlow.transparent).toBe(false);

        // 2) Cinema 模式：客餐厅柔和暗化至暖琥珀，主卧关闭不互相串扰
        const cinemaState = applySmartScene(homeState, 'cinema', compiled);
        built.syncFixtureLights(cinemaState.lights, 'night', false);
        expect(pendantGlow.emissiveIntensity).toBeGreaterThan(0.5);
        expect(pendantGlow.emissiveIntensity).toBeLessThan(homePendantIntensity);
        expect(livingLampGlow.emissiveIntensity).toBeLessThan(homeLivingIntensity);
        expect(masterLampGlow.emissiveIntensity).toBe(0);
        expect(masterLampGlow.color.getHex()).toBe(0xd2ccc2);

        // 3) Away 模式：全部柔光罩干净熄灭，呈哑光蛋白石暖白（不发黑不漏光）
        const awayState = applySmartScene(cinemaState, 'away', compiled);
        built.syncFixtureLights(awayState.lights, 'night', false);
        expect(pendantGlow.emissiveIntensity).toBe(0);
        expect(pendantGlow.emissive.getHex()).toBe(0x000000);
        expect(pendantGlow.color.getHex()).toBe(0xd2ccc2);
        expect(livingLampGlow.emissiveIntensity).toBe(0);
        expect(livingLampGlow.color.getHex()).toBe(0xd2ccc2);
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

  it('护栏 3：180㎡ 别墅 10 把 dining_chair 共享材质缓存并在静态合批中合并为 1 DC 且保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        root.add(new THREE.Mesh(createBoxWithUv1(0.46, 0.8, 0.5, 0, 0.4, 0), atlasMat));
        return root;
      });

      const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const compiled = compileFloorPlan(villaPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const chairItems = compiled.resolvedItems.filter((r) => r.asset.id === 'dining_chair');
      expect(chairItems.length).toBe(10);

      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { dining_chair: GLB_ASSET_OVERRIDES.dining_chair },
      });
      await built.glbReadyPromise;

      try {
        // 验证 10 把餐椅共享同一个缓存后的 Atlas_Opaque 材质实例
        const chairMats = new Set<THREE.Material>();
        for (const c of chairItems) {
          const holder = built.itemGroups.get(c.spec.id)!.group;
          expect(holder.userData.glbSwapped).toBe(true);
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && !Array.isArray(o.material)) chairMats.add(o.material);
          });
        }
        expect(chairMats.size).toBe(1);
        const sharedChairMat = [...chairMats][0];

        // 开启静态合批：10 把餐椅源 mesh 全部迁至 Layer 2，由 settled_static_batch 中 1 个合并 mesh (1 DC) 承载且保留 uv1
        built.setSettledBatchEnabled?.(true);
        const batchGroup = built.root.getObjectByName('settled_static_batch')!;
        expect(batchGroup).toBeDefined();
        const chairBatchMeshes: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedChairMat) chairBatchMeshes.push(o);
        });
        expect(chairBatchMeshes).toHaveLength(1);
        expect(chairBatchMeshes[0].geometry.getAttribute('uv1')).toBeDefined();
        expect(chairBatchMeshes[0].geometry.getAttribute('uv1').count).toBe(
          chairBatchMeshes[0].geometry.getAttribute('position').count
        );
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
});
