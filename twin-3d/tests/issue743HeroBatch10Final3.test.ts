import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig } from '../src/assets/poweredEffects';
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
import { getZonePreset } from '../src/presets';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');
const BUILTIN_MODELS_DIR = path.resolve(HERE, '../public/models');

interface Batch10Spec {
  id: 'ev_charger_wallbox' | 'wall_boiler' | 'art_pedestal';
  expectedSizeM: [number, number, number]; // [W, H, D]
}

const BATCH10_SPECS: readonly Batch10Spec[] = [
  { id: 'ev_charger_wallbox', expectedSizeM: [0.26, 0.38, 0.12] },
  { id: 'wall_boiler', expectedSizeM: [0.44, 0.74, 0.32] },
  { id: 'art_pedestal', expectedSizeM: [0.55, 0.92, 0.45] },
];

interface GlbJson {
  extensionsUsed?: string[];
  accessors?: Array<{ min?: number[]; max?: number[] }>;
  meshes?: Array<{ primitives?: Array<{ attributes?: Record<string, number>; material?: number }> }>;
  materials?: Array<{
    name?: string;
    occlusionTexture?: { index?: number; texCoord?: number };
  }>;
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

describe('Issue #743 · Batch 10 收官最后 3 款 DeepSeek 展厅级精模实装与 EV 充电桩锚点校准', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('3 款 GLB 全部外置落盘于 public/models/blender-pack/（合计 <= 440 KiB），删除旧内置副本，含 Draco + TEXCOORD_1 AO 与 1 DC 精确尺寸', () => {
    let totalBytes = 0;
    for (const spec of BATCH10_SPECS) {
      const extPath = path.join(EXTERNAL_PACK_DIR, `${spec.id}.glb`);
      const oldPath = path.join(BUILTIN_MODELS_DIR, `${spec.id}.glb`);
      expect(fs.existsSync(extPath), `missing external ${spec.id}.glb`).toBe(true);
      expect(fs.existsSync(oldPath), `legacy built-in ${spec.id}.glb must be removed`).toBe(false);

      const { bytes, gltf } = readGlbJson(extPath);
      totalBytes += bytes;
      expect(gltf.extensionsUsed ?? [], `${spec.id} Draco`).toContain('KHR_draco_mesh_compression');

      const prims = (gltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
      expect(prims, `${spec.id} 1 DC`).toHaveLength(1);
      const matNames = (gltf.materials ?? []).map((m) => m.name);
      expect(matNames, `${spec.id} Atlas_Opaque`).toEqual(['Atlas_Opaque']);
      expect(gltf.materials?.[0]?.occlusionTexture?.texCoord, `${spec.id} TEXCOORD_1 AO`).toBe(1);

      const pos = gltf.accessors![prims[0].attributes!.POSITION!];
      expect(pos.min![1], `${spec.id} y_min = 0`).toBeCloseTo(0, 3);
      expect(pos.max![0] - pos.min![0], `${spec.id} width`).toBeCloseTo(spec.expectedSizeM[0], 2);
      expect(pos.max![1] - pos.min![1], `${spec.id} height`).toBeCloseTo(spec.expectedSizeM[1], 2);
      expect(pos.max![2] - pos.min![2], `${spec.id} depth`).toBeCloseTo(spec.expectedSizeM[2], 2);
    }

    expect(totalBytes, 'Batch 10 total <= 440 KiB').toBeLessThanOrEqual(440 * 1024);

    // 红线核验：smart_camera.glb 未受任何影响
    const camPath = path.join(EXTERNAL_PACK_DIR, 'smart_camera.glb');
    const { gltf: camGltf } = readGlbJson(camPath);
    const camPrims = (camGltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(camPrims).toHaveLength(2);
  });

  it('3 款资产全部切入 BLENDER_PACK_EXTERNAL_GLB_OVERRIDES（preserve 模式），旧内置路径彻底清空', () => {
    for (const spec of BATCH10_SPECS) {
      const extMapping = BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id];
      const mergedMapping = GLB_ASSET_OVERRIDES[spec.id];
      expect(extMapping, `missing external override for ${spec.id}`).toBeDefined();
      expect(mergedMapping).toEqual(extMapping);
      expect(mergedMapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(mergedMapping.materialMode).toBe('preserve');
      expect(mergedMapping.preserveAspect).toBe(true);
    }
    expect(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides.art_pedestal.url).toBe('/models/blender-pack/art_pedestal.glb');
  });

  it('ev_charger_wallbox 的 statusRingMesh 贴合内凹 LED 槽（无 +0.006 悬空）且 cableAnchorLocal 精准对齐底部 Type-2 插口', async () => {
    const materials = createWhiteModelMaterials('night');
    setGlbLoadHandlerForTest(async (_url, onProgress) => {
      onProgress?.(4096, 4096);
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.38, 0.12),
        new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque' })
      );
      mesh.position.y = 0.19;
      g.add(mesh);
      return g;
    });

    try {
      const chargerAsset = getAssetDefinition('ev_charger_wallbox')!;
      const model = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.ev_charger_wallbox,
        chargerAsset.defaultSize,
        chargerAsset.pivotY,
        chargerAsset.pivotZ,
        materials,
        { assetId: 'ev_charger_wallbox' }
      );
      const statusRing = model.userData.statusRingMesh as THREE.Mesh;
      const cableAnchor = model.userData.cableAnchorLocal as THREE.Vector3;
      expect(statusRing).toBeInstanceOf(THREE.Mesh);
      expect(cableAnchor).toBeInstanceOf(THREE.Vector3);

      // Normalized depth [0..0.12]: front ceramic panel = 0.1011, LED recess floor = 0.0991, Type-2 collar = 0.1200
      // statusRingMesh sits strictly inside the LED recess (0.0991..0.103), NEVER floating at 0.126!
      expect(statusRing.position.x).toBeCloseTo(0, 4);
      expect(statusRing.position.z).toBeGreaterThan(0.099);
      expect(statusRing.position.z).toBeLessThan(0.105);

      // cableAnchorLocal aligns with Type-2 socket center (x=0, raw y=0.0532 => normalized -0.1368, raw z=+0.074 => normalized 0.134)
      expect(cableAnchor.x).toBeCloseTo(0, 4);
      expect(cableAnchor.y).toBeCloseTo(-0.19 + 0.0532, 3);
      expect(cableAnchor.z).toBeCloseTo(0.12 + 0.014, 3);

      // Asset Lab FX status ribbon also sits flush on LED channel (never floating at maxZ + 0.016)
      const fxRig = createPoweredAssetFxRig(chargerAsset, chargerAsset.defaultSize, { activeOnly: true });
      try {
        const hudMesh = fxRig.root.getObjectByName('fx_ev_charger_status_hud') as THREE.Mesh;
        expect(hudMesh).toBeInstanceOf(THREE.Mesh);
        hudMesh.geometry.computeBoundingBox();
        const hudMaxZ = hudMesh.geometry.boundingBox!.max.z + hudMesh.position.z;
        expect(hudMaxZ).toBeGreaterThan(0.099);
        expect(hudMaxZ).toBeLessThan(0.11);
      } finally {
        fxRig.dispose();
      }
    } finally {
      materials.dispose();
    }
  });

  it('110㎡ 玄关（art_pedestal）与 180㎡ 车库/设备间（ev_charger_wallbox×2 / wall_boiler）热替换全部成功零偏移', async () => {
    const materials = createWhiteModelMaterials('night');
    setGlbLoadHandlerForTest(async (url, onProgress) => {
      onProgress?.(4096, 4096);
      const spec = BATCH10_SPECS.find((s) => url.endsWith(`/${s.id}.glb`));
      const [w, h, d] = spec ? spec.expectedSizeM : [0.5, 0.5, 0.5];
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque' }));
      mesh.position.y = h / 2;
      g.add(mesh);
      return g;
    });

    try {
      const subset = Object.fromEntries(BATCH10_SPECS.map((s) => [s.id, GLB_ASSET_OVERRIDES[s.id]]));
      for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
        const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId)!;
        const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
        const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: subset });
        try {
          const snap = await built.glbReadyPromise;
          expect(snap.done).toBe(true);
          expect(snap.failedCount).toBe(0);
          expect(built.getLoadedGlbCount()).toBeGreaterThanOrEqual(planId === 'villa_garage_180' ? 3 : 1);
        } finally {
          built.disposeDynamicMaterials();
        }
      }
    } finally {
      materials.dispose();
    }
  });
});
