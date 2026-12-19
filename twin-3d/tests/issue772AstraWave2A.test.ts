import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findBlenderHardwareById } from '../src/assets/blenderHardwareCatalog';
import { getAssetDefinition } from '../src/assets/registry';
import {
  BLENDER_PACK_EXTERNAL_GLB_OVERRIDES,
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
  MEP_GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { getZonePreset } from '../src/presets';
import { createRecessedLightLocatorsSubsystem } from '../src/smart/recessedLightLocators3D';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_ROOT = path.resolve(HERE, '..');
const TWIN3D_PUBLIC_DIR = path.join(TWIN3D_ROOT, 'public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

interface Wave2ASpec {
  id: 'oven_tall_cabinet' | 'smart_rail_socket';
  expectedBytes: number;
  expectedSha256: string;
  expectedMin: [number, number, number];
  expectedMax: [number, number, number];
  expectedPrimCount: number;
}

const WAVE2A_SPECS: readonly Wave2ASpec[] = [
  {
    id: 'oven_tall_cabinet',
    expectedBytes: 85644,
    expectedSha256: '317d200e6d4dc2218ce090f9224fd4e6fbda98737214fe09c9fab9a82bee9bf6',
    expectedMin: [-0.325, 0, -0.3],
    expectedMax: [0.325, 2.3, 0.3],
    expectedPrimCount: 6,
  },
  {
    id: 'smart_rail_socket',
    expectedBytes: 78472,
    expectedSha256: 'a667b5fd50414616e98da4a4218e0fda7625d8a65f2c8f4d4a6a14afe2b3d740',
    expectedMin: [-0.5, -0.043, -0.011],
    expectedMax: [0.5, 0.043, 0.011],
    expectedPrimCount: 5,
  },
];

interface ParsedGltf {
  extensionsUsed?: string[];
  bufferViews?: Array<{ byteOffset?: number; byteLength: number }>;
  meshes?: Array<{
    name?: string;
    primitives?: Array<{
      attributes?: Record<string, number>;
      material?: number;
      extensions?: {
        KHR_draco_mesh_compression?: {
          bufferView: number;
          attributes: Record<string, number>;
        };
      };
    }>;
  }>;
  materials?: Array<{
    name?: string;
    occlusionTexture?: { index: number; texCoord?: number };
  }>;
}

interface DracoModuleLike {
  Decoder: new () => {
    DecodeBufferToMesh: (buf: unknown, mesh: unknown) => { ok: () => boolean; error_msg: () => string };
    GetAttributeByUniqueId: (mesh: unknown, id: number) => unknown;
    GetAttributeFloatForAllPoints: (mesh: unknown, attr: unknown, out: unknown) => void;
    GetFaceFromMesh: (mesh: unknown, faceIdx: number, out: unknown) => void;
  };
  DecoderBuffer: new () => { Init: (data: Int8Array, len: number) => void };
  Mesh: new () => { num_points: () => number; num_faces: () => number };
  DracoFloat32Array: new () => { GetValue: (idx: number) => number };
  DracoInt32Array: new () => { GetValue: (idx: number) => number };
  destroy: (obj: unknown) => void;
}

let dracoPromise: Promise<DracoModuleLike> | null = null;
function getDracoModule(): Promise<DracoModuleLike> {
  if (!dracoPromise) {
    const js = fs.readFileSync(path.join(TWIN3D_PUBLIC_DIR, 'draco/draco_decoder.js'), 'utf8');
    const wasm = fs.readFileSync(path.join(TWIN3D_PUBLIC_DIR, 'draco/draco_decoder.wasm'));
    const sb: Record<string, unknown> = {
      console, Uint8Array, Int8Array, Int16Array, Uint16Array, Int32Array, Uint32Array,
      Float32Array, Float64Array, ArrayBuffer, DataView, WebAssembly, Math, Object, Array,
      Error, TypeError, RangeError, String, Number, Boolean, Promise, performance, setTimeout, clearTimeout,
    };
    sb.self = sb;
    vm.runInNewContext(js, sb);
    dracoPromise = (sb.DracoDecoderModule as (opts: { wasmBinary: Buffer }) => Promise<DracoModuleLike>)({ wasmBinary: wasm });
  }
  return dracoPromise;
}

describe('Issue #772 (Wave 2A) · oven_tall_cabinet & smart_rail_socket 0 退化面精模实装 + Stage 4 除草', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('2 枚 Wave 2A GLB 字节/SHA-256 精确匹配、真 Draco 解码 0 退化面、TEXCOORD_0/1 AO 与 Y-up/中心枢轴包络完备，且外置目录严守 <= 16.0 MiB', async () => {
    const draco = await getDracoModule();

    for (const spec of WAVE2A_SPECS) {
      const diskPath = path.join(EXTERNAL_PACK_DIR, `${spec.id}.glb`);
      expect(fs.existsSync(diskPath), `${spec.id} exists in blender-pack`).toBe(true);

      const buf = fs.readFileSync(diskPath);
      expect(buf.length, `${spec.id} exact byte size`).toBe(spec.expectedBytes);
      const sha256 = createHash('sha256').update(buf).digest('hex');
      expect(sha256, `${spec.id} exact SHA-256`).toBe(spec.expectedSha256);

      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
      expect(buf.readUInt32LE(4)).toBe(2);
      const jsonLen = buf.readUInt32LE(12);
      const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
      expect(jsonText).not.toMatch(/https?:\/\//i);
      const gltf = JSON.parse(jsonText) as ParsedGltf;
      expect(gltf.extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');

      const binOffset = 20 + jsonLen;
      const binLen = buf.readUInt32LE(binOffset);
      const binData = buf.subarray(binOffset + 8, binOffset + 8 + binLen);

      for (const mat of gltf.materials ?? []) {
        expect(mat.occlusionTexture?.texCoord, `${spec.id}/${mat.name} TEXCOORD_1 AO`).toBe(1);
      }

      const prims = (gltf.meshes ?? []).flatMap((m) => m.primitives ?? []);
      expect(prims, `${spec.id} primitive count`).toHaveLength(spec.expectedPrimCount);

      const uMin: [number, number, number] = [Infinity, Infinity, Infinity];
      const uMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      let totalTris = 0;
      let degenerateTris = 0;

      for (const prim of prims) {
        expect(prim.attributes?.TEXCOORD_0).toBeDefined();
        expect(prim.attributes?.TEXCOORD_1).toBeDefined();
        const ext = prim.extensions?.KHR_draco_mesh_compression;
        expect(ext).toBeDefined();

        const bv = gltf.bufferViews![ext!.bufferView];
        const slice = binData.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
        const decoder = new draco.Decoder();
        const dBuf = new draco.DecoderBuffer();
        const dMesh = new draco.Mesh();
        const posArr = new draco.DracoFloat32Array();
        const faceIdx = new draco.DracoInt32Array();
        try {
          dBuf.Init(new Int8Array(slice.buffer, slice.byteOffset, slice.byteLength), slice.byteLength);
          const st = decoder.DecodeBufferToMesh(dBuf, dMesh);
          expect(st.ok(), `Draco decode ${spec.id}: ${st.error_msg()}`).toBe(true);
          const vCount = dMesh.num_points();
          const fCount = dMesh.num_faces();
          totalTris += fCount;
          const posAttr = decoder.GetAttributeByUniqueId(dMesh, ext!.attributes.POSITION);
          decoder.GetAttributeFloatForAllPoints(dMesh, posAttr, posArr);

          for (let i = 0; i < vCount; i++) {
            const x = posArr.GetValue(i * 3);
            const y = posArr.GetValue(i * 3 + 1);
            const z = posArr.GetValue(i * 3 + 2);
            uMin[0] = Math.min(uMin[0], x); uMax[0] = Math.max(uMax[0], x);
            uMin[1] = Math.min(uMin[1], y); uMax[1] = Math.max(uMax[1], y);
            uMin[2] = Math.min(uMin[2], z); uMax[2] = Math.max(uMax[2], z);
          }

          for (let f = 0; f < fCount; f++) {
            decoder.GetFaceFromMesh(dMesh, f, faceIdx);
            const a = faceIdx.GetValue(0);
            const b = faceIdx.GetValue(1);
            const c = faceIdx.GetValue(2);
            const ux = posArr.GetValue(b * 3) - posArr.GetValue(a * 3);
            const uy = posArr.GetValue(b * 3 + 1) - posArr.GetValue(a * 3 + 1);
            const uz = posArr.GetValue(b * 3 + 2) - posArr.GetValue(a * 3 + 2);
            const vx = posArr.GetValue(c * 3) - posArr.GetValue(a * 3);
            const vy = posArr.GetValue(c * 3 + 1) - posArr.GetValue(a * 3 + 1);
            const vz = posArr.GetValue(c * 3 + 2) - posArr.GetValue(a * 3 + 2);
            const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
            if (area2 < 1e-10) degenerateTris += 1;
          }
        } finally {
          draco.destroy(faceIdx);
          draco.destroy(posArr);
          draco.destroy(dMesh);
          draco.destroy(dBuf);
          draco.destroy(decoder);
        }
      }

      expect(totalTris, `${spec.id} decoded triangles`).toBeGreaterThan(5000);
      expect(degenerateTris, `${spec.id} post-Draco degenerate triangles`).toBe(0);
      for (let k = 0; k < 3; k++) {
        expect(uMin[k], `${spec.id} min[${k}]`).toBeCloseTo(spec.expectedMin[k], 3);
        expect(uMax[k], `${spec.id} max[${k}]`).toBeCloseTo(spec.expectedMax[k], 3);
      }
    }

    // Verify external pack routing + hardware catalog metadata + <= 16.0 MiB budget
    expect(GLB_ASSET_OVERRIDES.oven_tall_cabinet.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}oven_tall_cabinet.glb`);
    expect(GLB_ASSET_OVERRIDES.oven_tall_cabinet.materialMode).toBe('preserve');
    expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES.oven_tall_cabinet).toEqual(GLB_ASSET_OVERRIDES.oven_tall_cabinet);

    expect(MEP_GLB_ASSET_OVERRIDES.smart_rail_socket.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}smart_rail_socket.glb`);
    expect(MEP_GLB_ASSET_OVERRIDES.smart_rail_socket.minDepthMm).toBe(22);
    expect(findBlenderHardwareById('smart_rail_socket').fileSizeKb).toBe(77);

    const blenderPackBytes = fs
      .readdirSync(EXTERNAL_PACK_DIR)
      .filter((f) => f.endsWith('.glb'))
      .reduce((sum, f) => sum + fs.statSync(path.join(EXTERNAL_PACK_DIR, f)).size, 0);
    expect(blenderPackBytes).toBeLessThanOrEqual(16 * 1024 * 1024);
  });

  it('oven_tall_cabinet 严格贴地 y=0 且 smart_rail_socket 保持 pivotY=center（minY=-0.043）离地 1150mm 贴墙不插地不悬空', async () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const ovenDef = getAssetDefinition('oven_tall_cabinet')!;
      const railDef = getAssetDefinition('smart_rail_socket')!;
      expect(ovenDef.pivotY).toBe('bottom');
      expect(ovenDef.pivotZ).toBe('back');
      expect(railDef.mountType).toBe('wall');
      expect(railDef.pivotY).toBe('center');
      expect(railDef.pivotZ).toBe('back');
      expect(railDef.defaultElevationMm).toBe(1150);

      setGlbLoadHandlerForTest(async (url) => {
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ name: 'MockMat', roughness: 0.3, metalness: 0.4 });
        if (url.includes('oven_tall_cabinet')) {
          const box = new THREE.BoxGeometry(0.65, 2.3, 0.6);
          box.translate(0, 1.15, 0);
          g.add(new THREE.Mesh(box, mat));
        } else {
          const box = new THREE.BoxGeometry(1.0, 0.086, 0.022);
          g.add(new THREE.Mesh(box, mat));
        }
        return g;
      });

      const ovenModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.oven_tall_cabinet,
        ovenDef.defaultSize,
        ovenDef.pivotY,
        ovenDef.pivotZ,
        materials,
        { assetId: 'oven_tall_cabinet' }
      );
      const ovenBox = new THREE.Box3().setFromObject(ovenModel);
      expect(ovenBox.min.y).toBeCloseTo(0, 5);
      expect(ovenBox.max.y).toBeCloseTo(2.3, 4);
      expect(ovenBox.min.z).toBeCloseTo(0, 5);

      const railModel = await loadNormalizedGlbAsset(
        { url: MEP_GLB_ASSET_OVERRIDES.smart_rail_socket.url, materialMode: 'preserve', preserveAspect: false },
        railDef.defaultSize,
        railDef.pivotY,
        railDef.pivotZ,
        materials,
        { assetId: 'smart_rail_socket' }
      );
      const railBox = new THREE.Box3().setFromObject(railModel);
      expect(railBox.min.y).toBeCloseTo(-0.043, 4);
      expect(railBox.max.y).toBeCloseTo(0.043, 4);
      expect(railBox.min.z).toBeCloseTo(0, 5);
      expect(railBox.max.z).toBeCloseTo(0.022, 4);
    } finally {
      materials.dispose();
    }
  });

  it('Stage 4 除草回归：recessedLightLocators3D.dispose() 显式释放两只 InstancedMesh 缓冲，且旧 build-sanitary/wardrobe-glbs.mjs 已清理', () => {
    expect(fs.existsSync(path.join(TWIN3D_ROOT, 'scripts/build-sanitary-glbs.mjs'))).toBe(false);
    expect(fs.existsSync(path.join(TWIN3D_ROOT, 'scripts/build-wardrobe-glbs.mjs'))).toBe(false);

    const plan: FloorPlanSpec = {
      meta: { id: 'wave2a_locator_dispose_test', name: 'Locator Dispose Test', unit: 'mm' },
      walls: [
        { id: 'W_N', start: [0, 0], end: [4000, 0], thickness: 200, height: 2800 },
        { id: 'W_E', start: [4000, 0], end: [4000, 3000], thickness: 200, height: 2800 },
        { id: 'W_S', start: [4000, 3000], end: [0, 3000], thickness: 200, height: 2800 },
        { id: 'W_W', start: [0, 3000], end: [0, 0], thickness: 200, height: 2800 },
      ],
      openings: [],
      rooms: [{ id: 'R1', name: '客厅', type: 'living', polygon: [[100, 100], [3900, 100], [3900, 2900], [100, 2900]] }],
      items: [
        { id: 'dl_1', assetId: 'downlight_fixture', label: '筒灯 1', roomId: 'R1', placement: { mode: 'world', position: [1500, 1500], rotationDeg: 0 } },
        { id: 'sp_1', assetId: 'spotlight_fixture', label: '射灯 1', roomId: 'R1', placement: { mode: 'world', position: [2500, 1500], rotationDeg: 0 } },
      ],
    };
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const sub = createRecessedLightLocatorsSubsystem({ compiled, radialGlowTex: null });

    sub.update({
      elapsedSec: 1.0,
      theme: 'night',
      firstPersonMode: false,
      mepHighlight: true,
      selectedItemId: null,
      mepLayerVisible: true,
    });
    expect(sub.root.visible).toBe(true);
    expect(sub.getActiveLocatorCount()).toBe(2);

    const ringMesh = sub.root.getObjectByName('recessed_locator_rings') as THREE.InstancedMesh;
    const coreMesh = sub.root.getObjectByName('recessed_locator_cores') as THREE.InstancedMesh;
    expect(ringMesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(coreMesh).toBeInstanceOf(THREE.InstancedMesh);

    const ringDisposeSpy = vi.spyOn(ringMesh, 'dispose');
    const coreDisposeSpy = vi.spyOn(coreMesh, 'dispose');

    sub.dispose();
    expect(ringDisposeSpy).toHaveBeenCalledTimes(1);
    expect(coreDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sub.root.children).toHaveLength(0);
  });
});
