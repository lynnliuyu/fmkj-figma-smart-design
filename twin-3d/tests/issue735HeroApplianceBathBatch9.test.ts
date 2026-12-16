import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { DEFAULT_STUDIO_VISUAL_CONFIG } from '../src/core/assetCatalogConfig';
import {
  applyGlbMaterialMode,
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
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');
const BUILTIN_MODELS_DIR = path.resolve(HERE, '../public/models');

interface Batch9Spec {
  id: 'ac_wall_indoor' | 'tv_wall' | 'range_hood' | 'mirror_cabinet' | 'shower_set';
  expectedSizeM: [number, number, number]; // [W, H, D]
  expectedPrims: number;
  expectedMaterials: readonly string[];
  preserveAspect: boolean;
}

const BATCH9_SPECS: readonly Batch9Spec[] = [
  { id: 'ac_wall_indoor', expectedSizeM: [0.9, 0.3, 0.22], expectedPrims: 1, expectedMaterials: ['Atlas_Opaque'], preserveAspect: false },
  { id: 'tv_wall', expectedSizeM: [1.45, 0.84, 0.058], expectedPrims: 1, expectedMaterials: ['Atlas_Opaque'], preserveAspect: false },
  { id: 'range_hood', expectedSizeM: [0.9, 0.65, 0.48], expectedPrims: 1, expectedMaterials: ['Atlas_Opaque'], preserveAspect: true },
  { id: 'mirror_cabinet', expectedSizeM: [0.9, 0.75, 0.16], expectedPrims: 2, expectedMaterials: ['Atlas_Opaque', 'Mirror_Glass'], preserveAspect: false },
  { id: 'shower_set', expectedSizeM: [0.28, 1.15, 0.36], expectedPrims: 1, expectedMaterials: ['Atlas_Opaque'], preserveAspect: true },
];

interface GlbJson {
  extensionsUsed?: string[];
  accessors?: Array<{ min?: number[]; max?: number[] }>;
  meshes?: Array<{ primitives?: Array<{ attributes?: Record<string, number>; material?: number }> }>;
  materials?: Array<{
    name?: string;
    pbrMetallicRoughness?: { metallicFactor?: number; roughnessFactor?: number };
    occlusionTexture?: { index?: number; texCoord?: number };
  }>;
  buffers?: Array<{ uri?: string }>;
  images?: Array<{ uri?: string }>;
}

function readGlbJson(diskPath: string): { bytes: number; gltf: GlbJson } {
  const buf = fs.readFileSync(diskPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  expect(jsonText).not.toMatch(/https?:\/\//i);
  return { bytes: buf.length, gltf: JSON.parse(jsonText) as GlbJson };
}

describe('Issue #735 · Batch 9 五大高频智能家电与卫浴 DeepSeek 展厅级精模实装与动态 FX 锚点校准', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款 GLB 全部外置落盘于 public/models/blender-pack/（合计 <= 730 KiB），清理旧内置副本，含 Draco + TEXCOORD_1 AO 与精确 DC/尺度', () => {
    let totalBytes = 0;
    for (const spec of BATCH9_SPECS) {
      const extPath = path.join(EXTERNAL_PACK_DIR, `${spec.id}.glb`);
      const oldPath = path.join(BUILTIN_MODELS_DIR, `${spec.id}.glb`);
      expect(fs.existsSync(extPath), `missing external ${spec.id}.glb`).toBe(true);
      expect(fs.existsSync(oldPath), `legacy built-in ${spec.id}.glb must be removed`).toBe(false);

      const { bytes, gltf } = readGlbJson(extPath);
      totalBytes += bytes;
      expect(gltf.extensionsUsed ?? [], `${spec.id} Draco`).toContain('KHR_draco_mesh_compression');

      const prims = (gltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
      expect(prims, `${spec.id} primitive count (DC)`).toHaveLength(spec.expectedPrims);

      const matNames = (gltf.materials ?? []).map((m) => m.name);
      expect(matNames, `${spec.id} material names`).toEqual(spec.expectedMaterials);

      const atlasMat = gltf.materials?.find((m) => m.name === 'Atlas_Opaque');
      expect(atlasMat?.occlusionTexture?.texCoord, `${spec.id} TEXCOORD_1 AO`).toBe(1);

      if (spec.id === 'mirror_cabinet') {
        const mirrorMat = gltf.materials?.find((m) => m.name === 'Mirror_Glass');
        expect(mirrorMat?.pbrMetallicRoughness?.metallicFactor).toBeGreaterThanOrEqual(0.95);
        expect(mirrorMat?.pbrMetallicRoughness?.roughnessFactor).toBeLessThanOrEqual(0.05);
      }

      // 合并所有 primitive 包围盒验证真实尺寸与 y=0 贴地
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (const p of prims) {
        const posIdx = p.attributes?.POSITION;
        expect(posIdx, `${spec.id} POSITION accessor`).toBeTypeOf('number');
        const acc = gltf.accessors![posIdx!];
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], acc.min![k]);
          max[k] = Math.max(max[k], acc.max![k]);
        }
      }
      expect(min[1], `${spec.id} y_min = 0`).toBeCloseTo(0, 3);
      expect(max[0] - min[0], `${spec.id} width`).toBeCloseTo(spec.expectedSizeM[0], 2);
      expect(max[1] - min[1], `${spec.id} height`).toBeCloseTo(spec.expectedSizeM[1], 2);
      expect(max[2] - min[2], `${spec.id} depth`).toBeCloseTo(spec.expectedSizeM[2], 2);
    }

    expect(totalBytes, 'Batch 9 total <= 730 KiB').toBeLessThanOrEqual(730 * 1024);

    // 红线核验：smart_camera.glb 严禁被改动（仍为 #730 v3 104×104×64mm，y ∈ [-0.064, 0]）
    const camPath = path.join(EXTERNAL_PACK_DIR, 'smart_camera.glb');
    const { gltf: camGltf } = readGlbJson(camPath);
    const camPrims = (camGltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(camPrims).toHaveLength(2);
    const camPos = camGltf.accessors![camPrims[0].attributes!.POSITION!];
    expect(camPos.max![1]).toBeCloseTo(0, 3);
    expect(camPos.min![1]).toBeCloseTo(-0.064, 3);
  });

  it('5 款资产全部注册在 BLENDER_PACK_EXTERNAL_GLB_OVERRIDES（preserve 模式），shower_set 已移除旧 -90° 旋转', () => {
    for (const spec of BATCH9_SPECS) {
      const extMapping = BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id];
      const mergedMapping = GLB_ASSET_OVERRIDES[spec.id];
      expect(extMapping, `missing external override for ${spec.id}`).toBeDefined();
      expect(mergedMapping).toEqual(extMapping);
      expect(mergedMapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(mergedMapping.materialMode).toBe('preserve');
      expect(mergedMapping.preserveAspect).toBe(spec.preserveAspect);
      expect(mergedMapping.sourceForwardRotationDeg).toBeUndefined();
    }
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.range_hood.url).toBe('/models/blender-pack/range_hood.glb');
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.tv_wall.url).toBe('/models/blender-pack/tv_wall.glb');
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.shower_set.url).toBe('/models/blender-pack/shower_set.glb');
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.shower_set.sourceForwardRotationDeg).toBeUndefined();
  });

  it('mirror_cabinet preserve 材质同时保留 Atlas_Opaque PBR+AO 与高反光 Mirror_Glass 银镜且允许双卫浴合批', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const mockMirrorCabinet = new THREE.Group();
      const mapTex = new THREE.DataTexture(new Uint8Array([180, 140, 100, 255]), 1, 1);
      const aoTex = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1);
      const atlasMat = new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque', map: mapTex, aoMap: aoTex, aoMapIntensity: 1.0 });
      const glassMat = new THREE.MeshStandardMaterial({ name: 'Mirror_Glass', color: 0xf0f2f4, metalness: 0.96, roughness: 0.04 });
      const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.16), atlasMat);
      const mirrorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.883, 0.733, 0.007), glassMat);
      mirrorMesh.position.z = 0.0765;
      mockMirrorCabinet.add(bodyMesh, mirrorMesh);

      const res = applyGlbMaterialMode(mockMirrorCabinet, GLB_ASSET_OVERRIDES.mirror_cabinet, materials, 'mirror_cabinet');
      expect(res.mode).toBe('preserve');
      expect(res.preservedPbrMeshCount).toBe(2);

      const tunedAtlas = bodyMesh.material as THREE.MeshStandardMaterial;
      const tunedGlass = mirrorMesh.material as THREE.MeshStandardMaterial;
      expect(tunedAtlas.map?.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(tunedAtlas.aoMapIntensity).toBeLessThanOrEqual(0.85);
      expect(tunedGlass.metalness).toBeGreaterThanOrEqual(0.96);
      expect(tunedGlass.roughness).toBeLessThanOrEqual(0.04);
      expect(tunedGlass.envMapIntensity).toBeGreaterThanOrEqual(1.45);
      expect(bodyMesh.userData.keepUnmerged).not.toBe(true);
      expect(mirrorMesh.userData.keepUnmerged).not.toBe(true);

      mapTex.dispose();
      aoTex.dispose();
      atlasMat.dispose();
      glassMat.dispose();
      bodyMesh.geometry.dispose();
      mirrorMesh.geometry.dispose();
    } finally {
      materials.dispose();
    }
  });

  it('5 款动态 FX 锚点与新精模几何精确对齐（shower_set 45孔顶喷 y=1.055、tv_wall 嵌框零穿模、range_hood 中心 z=0.245、ac 下风口、mirror_cabinet 上下洗墙）', () => {
    // 1. shower_set: rain_silk 起点对齐新顶喷底面 (x=0, y=1.055, z=0.277)，告别旧 0.874m 腰部出雾
    const showerAsset = getAssetDefinition('shower_set')!;
    const showerRig = createPoweredAssetFxRig(showerAsset, showerAsset.defaultSize, { activeOnly: true });
    try {
      const rain = showerRig.root.getObjectByName('fx_rain_silk') as THREE.Mesh;
      expect(rain).toBeInstanceOf(THREE.Mesh);
      expect(rain.position.x).toBeCloseTo(0, 4);
      expect(rain.position.y).toBeCloseTo(1.055, 3);
      expect(rain.position.z).toBeCloseTo(0.277, 3);
    } finally {
      showerRig.dispose();
    }

    // 2. tv_wall: screen_luminous 严格嵌在 11mm 钛金属边框内且位于 3mm 内凹玻璃前方（无 Z-fighting、无边框外溢）
    const tvAsset = getAssetDefinition('tv_wall')!;
    expect(tvAsset.defaultSize).toEqual({ width: 1450, depth: 58, height: 840 });
    const tvRig = createPoweredAssetFxRig(tvAsset, tvAsset.defaultSize, { activeOnly: true });
    try {
      const glass = tvRig.root.getObjectByName('fx_smoked_glass') as THREE.Mesh;
      const screen = tvRig.root.getObjectByName('fx_screen_luminous') as THREE.Mesh;
      const ambilight = tvRig.root.getObjectByName('fx_cinema_ambilight') as THREE.Mesh;
      expect(glass).toBeInstanceOf(THREE.Mesh);
      expect(screen).toBeInstanceOf(THREE.Mesh);
      expect(ambilight).toBeInstanceOf(THREE.Mesh);
      const maxZ = tvAsset.defaultSize.depth / 1000;
      expect(glass.position.z).toBeGreaterThan(maxZ - 0.0025);
      expect(glass.position.z).toBeLessThan(maxZ);
      expect(screen.position.z).toBeGreaterThan(glass.position.z);
      expect(screen.position.z).toBeLessThan(maxZ);
      screen.geometry.computeBoundingBox();
      const scrSize = screen.geometry.boundingBox!.getSize(new THREE.Vector3());
      expect(scrSize.x).toBeLessThan(tvAsset.defaultSize.width / 1000 - 0.022);
      expect(scrSize.y).toBeLessThan(tvAsset.defaultSize.height / 1000 - 0.022);
    } finally {
      tvRig.dispose();
    }

    // 3. range_hood: hood_extraction 锚定底面 3 组滤网进气中心 z = minZ + 0.245 (raw z = +0.005)
    const hoodAsset = getAssetDefinition('range_hood')!;
    const hoodRig = createPoweredAssetFxRig(hoodAsset, hoodAsset.defaultSize, { activeOnly: true });
    try {
      const extraction = hoodRig.root.getObjectByName('fx_hood_extraction') as THREE.Mesh;
      expect(extraction).toBeInstanceOf(THREE.Mesh);
      expect(extraction.position.y).toBeCloseTo(0, 4);
      expect(extraction.position.z).toBeCloseTo(0.245, 3);
    } finally {
      hoodRig.dispose();
    }

    // 4. ac_wall_indoor: fx_ac_slot & fx_ac_laminar 对齐下沿 18° 导风槽
    const acAsset = getAssetDefinition('ac_wall_indoor')!;
    const acRig = createPoweredAssetFxRig(acAsset, acAsset.defaultSize, { activeOnly: true });
    try {
      const slot = acRig.root.getObjectByName('fx_ac_slot') as THREE.Mesh;
      const laminar = acRig.root.getObjectByName('fx_ac_laminar') as THREE.Mesh;
      expect(slot.position.y).toBeCloseTo(0.048, 3);
      expect(slot.position.z).toBeCloseTo(0.222, 3);
      expect(laminar.position.equals(slot.position)).toBe(true);
    } finally {
      acRig.dispose();
    }

    // 5. 110㎡ 双卫浴 mirror_cabinet 与 shower_set 场景实例化 + 洗墙灯槽零异常
    const plan110 = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
    const compiled = compileFloorPlan(plan110, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const mirrorItems = compiled.resolvedItems.filter((i) => i.asset.id === 'mirror_cabinet');
    const showerItems = compiled.resolvedItems.filter((i) => i.asset.id === 'shower_set');
    expect(mirrorItems.length).toBeGreaterThanOrEqual(2);
    expect(showerItems.length).toBeGreaterThanOrEqual(2);
    const smart = createSmartEffectsController(compiled, { heroMode: true });
    try {
      const archStrips = smart.root.getObjectByName('fx_arch_light_strips');
      const cabinetUnder = smart.root.getObjectByName('fx_strip_cabinet_under');
      expect(archStrips).toBeDefined();
      expect(cabinetUnder).toBeDefined();
    } finally {
      smart.dispose();
    }
  });

  it('5 款外置 GLB 在 110㎡ 真实场景热替换全部成功且 min.z/min.y 贴墙贴底零偏移', async () => {
    const materials = createWhiteModelMaterials('night');
    setGlbLoadHandlerForTest(async (url, onProgress) => {
      onProgress?.(4096, 4096);
      const spec = BATCH9_SPECS.find((s) => url.endsWith(`/${s.id}.glb`));
      const g = new THREE.Group();
      const [w, h, d] = spec ? spec.expectedSizeM : [0.5, 0.5, 0.5];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque' }));
      mesh.position.y = h / 2;
      g.add(mesh);
      return g;
    });

    try {
      for (const spec of BATCH9_SPECS) {
        const asset = getAssetDefinition(spec.id)!;
        const normalized = await loadNormalizedGlbAsset(
          GLB_ASSET_OVERRIDES[spec.id],
          asset.defaultSize,
          asset.pivotY,
          asset.pivotZ,
          materials,
          { assetId: spec.id },
        );
        const box = new THREE.Box3().setFromObject(normalized);
        expect(box.min.z, `${spec.id} wall-flush min.z = 0`).toBeCloseTo(0, 3);
        if (asset.pivotY === 'bottom') {
          expect(box.min.y, `${spec.id} bottom min.y = 0`).toBeCloseTo(0, 3);
        }
      }

      const plan110 = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled = compileFloorPlan(plan110, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const subset = Object.fromEntries(BATCH9_SPECS.map((s) => [s.id, GLB_ASSET_OVERRIDES[s.id]]));
      const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: subset });
      try {
        const snap = await built.glbReadyPromise;
        expect(snap.done).toBe(true);
        expect(snap.failedCount).toBe(0);
        expect(built.getLoadedGlbCount()).toBeGreaterThanOrEqual(6);
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      materials.dispose();
    }
  });
});
