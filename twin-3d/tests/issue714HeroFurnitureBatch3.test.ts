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

const BATCH3_HERO_IDS = [
  'armchair',
  'bed_guest_minimal',
  'entry_cabinet',
  'kitchen_island',
  'bookshelf',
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
  const baseTex = new THREE.DataTexture(new Uint8Array([215, 202, 184, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([210, 210, 210, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.65,
    metalness: 0.08,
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

describe('Issue #714 · 5 大核心家具 DeepSeek 展厅级精模 Batch 3（单人休闲椅/次卧软包床/玄关柜/厨房中岛/开放书柜）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧副本，Draco + TEXCOORD_1 AO + y=0 落地与 Warm_Glow 契约完备', () => {
    let totalBytes = 0;
    for (const id of BATCH3_HERO_IDS) {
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

      // Verify strict y=0 floor grounding across all primitives
      let minY = Infinity;
      for (const m of gltf.meshes ?? []) {
        for (const pr of m.primitives ?? []) {
          const posIdx = pr.attributes?.POSITION;
          const acc = posIdx !== undefined ? gltf.accessors?.[posIdx] : undefined;
          if (acc?.min) minY = Math.min(minY, acc.min[1]);
        }
      }
      expect(minY, `${id} grounded at y=0`).toBeCloseTo(0, 3);

      const isGlowCabinet = id === 'entry_cabinet' || id === 'bookshelf';
      expect(gltf.meshes ?? [], `${id} DC mesh count`).toHaveLength(isGlowCabinet ? 2 : 1);
      if (isGlowCabinet) {
        const glowMat = (gltf.materials ?? []).find((m) => m.name === 'Warm_Glow');
        expect(glowMat, `${id} Warm_Glow material`).toBeDefined();
        expect(glowMat?.extensions?.KHR_materials_emissive_strength?.emissiveStrength).toBeGreaterThanOrEqual(1.4);
      }

      const mapping = GLB_ASSET_OVERRIDES[id];
      expect(mapping, `${id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[id], `${id} in BLENDER_PACK_EXTERNAL_GLB_OVERRIDES`).toBeDefined();
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      expect(mapping.materialSlot).toBeUndefined();
    }

    // DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.armchair 同步指向外置目录，不残留旧路径
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.armchair.url).toBe(
      `${EXTERNAL_BLENDER_PACK_URL_PREFIX}armchair.glb`
    );
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.armchair.materialMode).toBe('preserve');

    // Batch 3 合计 ~1.01 MiB，严守 < 1.15 MiB
    expect(totalBytes).toBeLessThan(1.15 * 1024 * 1024);
  });

  it('护栏 1：5 款精模归一化后严密贴地 y=0、保留 uv1+AO，且 entry_cabinet / bookshelf 的 Warm_Glow 独立 2 DC 不被合批吞并', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    const specs: Array<{ id: (typeof BATCH3_HERO_IDS)[number]; dims: [number, number, number]; hasGlow: boolean }> = [
      { id: 'armchair', dims: [0.82, 0.78, 0.84], hasGlow: false },
      { id: 'bed_guest_minimal', dims: [1.5, 1.15, 2.05], hasGlow: false },
      { id: 'entry_cabinet', dims: [1.4, 2.35, 0.38], hasGlow: true },
      { id: 'kitchen_island', dims: [2.2, 0.9, 0.95], hasGlow: false },
      { id: 'bookshelf', dims: [1.6, 2.25, 0.36], hasGlow: true },
    ];
    try {
      for (const s of specs) {
        const [w, h, d] = s.dims;
        setGlbLoadHandlerForTest(async () => {
          const root = new THREE.Group();
          const body = new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), atlasMat);
          body.name = 'Body';
          root.add(body);
          if (s.hasGlow) {
            const glow = new THREE.Mesh(createBoxWithUv1(w * 0.84, 0.02, 0.015, 0, h * 0.52, d * 0.44), warmGlowMat);
            glow.name = 'Glow';
            root.add(glow);
          }
          return root;
        });

        const asset = getAssetDefinition(s.id)!;
        const loaded = await loadNormalizedGlbAsset(
          GLB_ASSET_OVERRIDES[s.id],
          asset.defaultSize,
          asset.pivotY,
          asset.pivotZ,
          materials,
          { assetId: s.id }
        );
        loaded.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(loaded);
        expect(box.min.y, `${s.id} floor grounded`).toBeCloseTo(0, 4);

        const meshes: THREE.Mesh[] = [];
        loaded.traverse((o) => {
          if (o instanceof THREE.Mesh) meshes.push(o);
        });
        expect(meshes, `${s.id} mesh count`).toHaveLength(s.hasGlow ? 2 : 1);
        const bodyMesh = meshes.find((m) => m.name === 'Body')!;
        expect(bodyMesh.geometry.getAttribute('uv1')).toBeDefined();
        const bodyMat = bodyMesh.material as THREE.MeshStandardMaterial;
        expect(bodyMat.aoMapIntensity).toBeLessThanOrEqual(0.85);
        expect(bodyMat.userData.glbPreservedMultiMaterial).toBe(true);

        if (s.hasGlow) {
          const glowMesh = meshes.find((m) => m.name === 'Glow')!;
          expect(glowMesh.userData.keepUnmerged).toBe(true);
          expect(glowMesh.castShadow).toBe(false);
          const glowMat = glowMesh.material as THREE.MeshStandardMaterial;
          expect(glowMat.userData.isWarmGlowDiffuser).toBe(true);
          expect(glowMat.userData.sharedCachedMaterial).toBe(false);
        }
      }
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：entry_cabinet 与 bookshelf 的 Warm_Glow 按实例隔离接入 fixtureLightingSync，回家/影院/离家三情景自然联动且离家干净熄灭', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('entry_cabinet')) {
          const body = new THREE.Mesh(createBoxWithUv1(1.4, 2.35, 0.38, 0, 1.175, 0), atlasMat);
          body.name = 'Body';
          const glow = new THREE.Mesh(createBoxWithUv1(1.18, 0.02, 0.015, 0, 1.38, 0.16), warmGlowMat);
          glow.name = 'Glow';
          root.add(body, glow);
        } else {
          const body = new THREE.Mesh(createBoxWithUv1(1.6, 2.25, 0.36, 0, 1.125, 0), atlasMat);
          body.name = 'Body';
          const glow = new THREE.Mesh(createBoxWithUv1(1.48, 0.02, 0.012, 0, 1.45, 0.14), warmGlowMat);
          glow.name = 'Glow';
          root.add(body, glow);
        }
        return root;
      });

      const plan = {
        ...COMPACT_PRESET_APT_PLAN,
        meta: { ...COMPACT_PRESET_APT_PLAN.meta, id: 'issue714_warm_glow_cabinet_test' },
        items: [
          ...COMPACT_PRESET_APT_PLAN.items,
          {
            id: 'living_bookshelf',
            assetId: 'bookshelf',
            label: '客厅书柜',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [3800, 1250] as [number, number], rotationDeg: 0 },
          },
          {
            id: 'master_bookshelf',
            assetId: 'bookshelf',
            label: '主卧书柜',
            roomId: 'master_bedroom',
            placement: { mode: 'world' as const, position: [5600, 1600] as [number, number], rotationDeg: 0 },
          },
        ],
      };

      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: {
          entry_cabinet: GLB_ASSET_OVERRIDES.entry_cabinet,
          bookshelf: GLB_ASSET_OVERRIDES.bookshelf,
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
        const entryGlow = findWarmGlowMat('entry_shoe_cab');
        const livingShelfGlow = findWarmGlowMat('living_bookshelf');
        const masterShelfGlow = findWarmGlowMat('master_bookshelf');

        // 三个柜体实例绝不共享同一 Warm_Glow 材质（按实例克隆隔离）
        expect(entryGlow).not.toBe(livingShelfGlow);
        expect(livingShelfGlow).not.toBe(masterShelfGlow);

        // 开启静态合批后 Warm_Glow 保留在 Layer 0，不被 settled_static_batch 吞并
        built.setSettledBatchEnabled?.(true);
        for (const id of ['entry_shoe_cab', 'living_bookshelf', 'master_bookshelf']) {
          const holder = built.itemGroups.get(id)!.group;
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
              expect(o.layers.isEnabled(0), `${id} Warm_Glow stays unbatched on layer 0`).toBe(true);
            }
          });
        }

        // 1) Home 模式：客餐厅与主卧柜体灯带均温暖点亮
        const homeState = deriveSmartHomeState(compiled, 'home');
        built.syncFixtureLights(homeState.lights, 'night', false);
        const homeEntryIntensity = entryGlow.emissiveIntensity;
        const homeLivingShelfIntensity = livingShelfGlow.emissiveIntensity;
        expect(homeEntryIntensity).toBeGreaterThan(1.1);
        expect(homeLivingShelfIntensity).toBeGreaterThan(1.1);
        expect(masterShelfGlow.emissiveIntensity).toBeGreaterThan(0.8);
        expect(entryGlow.opacity).toBe(1);
        expect(entryGlow.transparent).toBe(false);

        // 2) Cinema 模式：客餐厅玄关柜与书柜灯带柔和暗化至暖琥珀，主卧关闭零串扰
        const cinemaState = applySmartScene(homeState, 'cinema', compiled);
        built.syncFixtureLights(cinemaState.lights, 'night', false);
        expect(entryGlow.emissiveIntensity).toBeGreaterThan(0.5);
        expect(entryGlow.emissiveIntensity).toBeLessThan(homeEntryIntensity);
        expect(livingShelfGlow.emissiveIntensity).toBeGreaterThan(0.5);
        expect(livingShelfGlow.emissiveIntensity).toBeLessThan(homeLivingShelfIntensity);
        expect(masterShelfGlow.emissiveIntensity).toBe(0);
        expect(masterShelfGlow.color.getHex()).toBe(0xd2ccc2);

        // 3) Away 模式：全部柜体灯带干净熄灭，不漏光不发黑
        const awayState = applySmartScene(cinemaState, 'away', compiled);
        built.syncFixtureLights(awayState.lights, 'night', false);
        for (const glow of [entryGlow, livingShelfGlow, masterShelfGlow]) {
          expect(glow.emissiveIntensity).toBe(0);
          expect(glow.emissive.getHex()).toBe(0x000000);
          expect(glow.color.getHex()).toBe(0xd2ccc2);
        }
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

  it('护栏 3：110㎡ 客厅 3 把 armchair 共享材质缓存并在静态合批中合并为 1 DC 且保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockMaterials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        root.add(new THREE.Mesh(createBoxWithUv1(0.82, 0.78, 0.84, 0, 0.39, 0), atlasMat));
        return root;
      });

      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled = compileFloorPlan(refPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const armchairs = compiled.resolvedItems.filter((r) => r.asset.id === 'armchair');
      expect(armchairs.length).toBe(3);

      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { armchair: GLB_ASSET_OVERRIDES.armchair },
      });
      await built.glbReadyPromise;

      try {
        const matsSeen = new Set<THREE.Material>();
        for (const a of armchairs) {
          const holder = built.itemGroups.get(a.spec.id)!.group;
          expect(holder.userData.glbSwapped).toBe(true);
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && !Array.isArray(o.material)) matsSeen.add(o.material);
          });
        }
        expect(matsSeen.size).toBe(1);
        const sharedMat = [...matsSeen][0];

        built.setSettledBatchEnabled?.(true);
        const batchGroup = built.root.getObjectByName('settled_static_batch')!;
        expect(batchGroup).toBeDefined();
        const batchedArmchairs: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedMat) batchedArmchairs.push(o);
        });
        expect(batchedArmchairs).toHaveLength(1);
        expect(batchedArmchairs[0].geometry.getAttribute('uv1')).toBeDefined();
        expect(batchedArmchairs[0].geometry.getAttribute('uv1').count).toBe(
          batchedArmchairs[0].geometry.getAttribute('position').count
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
