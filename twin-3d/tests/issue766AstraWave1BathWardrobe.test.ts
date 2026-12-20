import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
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
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

interface Wave1Spec {
  id: 'bathroom_vanity' | 'double_vanity' | 'bathtub' | 'wardrobe' | 'wardrobe_l_corner';
  expectedSizeM: [number, number, number]; // [W, H, D]
  hasWarmGlow: boolean;
}

const WAVE1_SPECS: readonly Wave1Spec[] = [
  { id: 'bathroom_vanity', expectedSizeM: [0.9, 0.8275, 0.5], hasWarmGlow: true },
  { id: 'double_vanity', expectedSizeM: [1.5, 1.85, 0.56], hasWarmGlow: true },
  { id: 'bathtub', expectedSizeM: [1.6464, 0.579, 0.7836], hasWarmGlow: false },
  { id: 'wardrobe', expectedSizeM: [2.0, 2.4, 0.6], hasWarmGlow: true },
  { id: 'wardrobe_l_corner', expectedSizeM: [1.4, 2.4, 1.4], hasWarmGlow: true },
];

interface ParsedGltfHeader {
  extensionsUsed?: string[];
  images?: Array<{ mimeType?: string; name?: string }>;
  bufferViews?: Array<{ byteOffset?: number; byteLength: number }>;
  nodes?: Array<{ name?: string; scale?: number[] }>;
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
    emissiveFactor?: number[];
    extensions?: { KHR_materials_emissive_strength?: { emissiveStrength?: number } };
    occlusionTexture?: { index: number; texCoord?: number };
    normalTexture?: { index: number };
    pbrMetallicRoughness?: {
      baseColorTexture?: { index: number };
      metallicRoughnessTexture?: { index: number };
    };
  }>;
}

interface DracoDecoderModuleLike {
  Decoder: new () => {
    DecodeBufferToMesh: (buf: unknown, mesh: unknown) => { ok: () => boolean; error_msg: () => string };
    GetAttributeByUniqueId: (mesh: unknown, id: number) => unknown;
    GetAttributeFloatForAllPoints: (mesh: unknown, attr: unknown, out: unknown) => void;
  };
  DecoderBuffer: new () => { Init: (data: Int8Array, len: number) => void };
  Mesh: new () => { num_points: () => number; num_faces: () => number };
  DracoFloat32Array: new () => { GetValue: (idx: number) => number };
  destroy: (obj: unknown) => void;
}

let cachedDracoModulePromise: Promise<DracoDecoderModuleLike> | null = null;
function loadLocalDracoDecoder(): Promise<DracoDecoderModuleLike> {
  if (!cachedDracoModulePromise) {
    const dracoJs = fs.readFileSync(path.join(TWIN3D_PUBLIC_DIR, 'draco/draco_decoder.js'), 'utf8');
    const dracoWasm = fs.readFileSync(path.join(TWIN3D_PUBLIC_DIR, 'draco/draco_decoder.wasm'));
    const sandbox: Record<string, unknown> = {
      console, Uint8Array, Int8Array, Int16Array, Uint16Array, Int32Array, Uint32Array,
      Float32Array, Float64Array, ArrayBuffer, DataView, WebAssembly, Math, Object, Array,
      Error, TypeError, RangeError, String, Number, Boolean, Promise, performance, setTimeout, clearTimeout,
    };
    sandbox.self = sandbox;
    vm.runInNewContext(dracoJs, sandbox);
    const factory = sandbox.DracoDecoderModule as (opts: { wasmBinary: Buffer }) => Promise<DracoDecoderModuleLike>;
    cachedDracoModulePromise = factory({ wasmBinary: dracoWasm });
  }
  return cachedDracoModulePromise;
}

interface DecodedPrimitiveBounds {
  meshName: string;
  materialName: string;
  vertices: number;
  triangles: number;
  min: [number, number, number];
  max: [number, number, number];
  quadrants: { qPP: number; qPN: number; qNP: number; qNN: number; highYFrontZ: number; highYBackZ: number };
}

async function decodeRealDracoGlb(diskPath: string): Promise<{ bytes: number; gltf: ParsedGltfHeader; decoded: DecodedPrimitiveBounds[] }> {
  const buf = fs.readFileSync(diskPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  expect(jsonText).not.toMatch(/https?:\/\//i);
  const gltf = JSON.parse(jsonText) as ParsedGltfHeader;

  const binOffset = 20 + jsonLen;
  const binChunkLen = buf.readUInt32LE(binOffset);
  const binData = buf.subarray(binOffset + 8, binOffset + 8 + binChunkLen);

  const draco = await loadLocalDracoDecoder();
  const decoded: DecodedPrimitiveBounds[] = [];

  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const ext = prim.extensions?.KHR_draco_mesh_compression;
      expect(ext, `${mesh.name} Draco primitive`).toBeDefined();
      const bv = gltf.bufferViews![ext!.bufferView];
      const slice = binData.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
      const decoder = new draco.Decoder();
      const dBuf = new draco.DecoderBuffer();
      const dMesh = new draco.Mesh();
      const posArr = new draco.DracoFloat32Array();
      try {
        dBuf.Init(new Int8Array(slice.buffer, slice.byteOffset, slice.byteLength), slice.byteLength);
        const status = decoder.DecodeBufferToMesh(dBuf, dMesh);
        expect(status.ok(), `Draco decode ${mesh.name}: ${status.error_msg()}`).toBe(true);
        const vCount = dMesh.num_points();
        const tCount = dMesh.num_faces();
        const posAttr = decoder.GetAttributeByUniqueId(dMesh, ext!.attributes.POSITION);
        decoder.GetAttributeFloatForAllPoints(dMesh, posAttr, posArr);

        const min: [number, number, number] = [Infinity, Infinity, Infinity];
        const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
        const quadrants = { qPP: 0, qPN: 0, qNP: 0, qNN: 0, highYFrontZ: 0, highYBackZ: 0 };
        for (let i = 0; i < vCount; i++) {
          const x = posArr.GetValue(i * 3);
          const y = posArr.GetValue(i * 3 + 1);
          const z = posArr.GetValue(i * 3 + 2);
          if (x < min[0]) min[0] = x;
          if (x > max[0]) max[0] = x;
          if (y < min[1]) min[1] = y;
          if (y > max[1]) max[1] = y;
          if (z < min[2]) min[2] = z;
          if (z > max[2]) max[2] = z;
          if (x > 0.1 && z > 0.1) quadrants.qPP += 1;
          if (x > 0.1 && z < -0.1) quadrants.qPN += 1;
          if (x < -0.1 && z > 0.1) quadrants.qNP += 1;
          if (x < -0.1 && z < -0.1) quadrants.qNN += 1;
          if (y > 0.9) {
            if (z > 0) quadrants.highYFrontZ += 1;
            else quadrants.highYBackZ += 1;
          }
        }
        decoded.push({
          meshName: mesh.name ?? '',
          materialName: prim.material !== undefined ? gltf.materials?.[prim.material]?.name ?? '' : '',
          vertices: vCount,
          triangles: tCount,
          min,
          max,
          quadrants,
        });
      } finally {
        draco.destroy(posArr);
        draco.destroy(dMesh);
        draco.destroy(dBuf);
        draco.destroy(decoder);
      }
    }
  }
  return { bytes: buf.length, gltf, decoded };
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

function createMockWave1Materials(): {
  atlasMat: THREE.MeshStandardMaterial;
  warmGlowMat: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
} {
  const baseTex = new THREE.DataTexture(new Uint8Array([198, 178, 154, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([215, 215, 215, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const atlasMat = new THREE.MeshStandardMaterial({
    name: 'Atelier',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.58,
    metalness: 0.08,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    name: 'Warm_Glow',
    color: new THREE.Color(1, 0.86, 0.66),
    emissive: new THREE.Color(1, 0.45, 0.16),
    emissiveIntensity: 9.0,
    roughness: 0.35,
    metalness: 0,
  });
  return { atlasMat, warmGlowMat, textures: [baseTex, aoTex] };
}

describe('Issue #766 · Astra Wave 1 五款卫浴与衣柜展厅精模外置实装 + Warm_Glow 三情景联动', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('护栏 1（真 Draco 解码校验）：5 款精模全部落盘 public/models/blender-pack/、清空旧素模副本，精准尺寸/贴地 y=0/+Z 朝向/L 转角开口/TEXCOORD_1 AO 全部达标', async () => {
    let totalBytes = 0;

    for (const spec of WAVE1_SPECS) {
      expect(getAssetDefinition(spec.id), `${spec.id} asset registered`).toBeDefined();
      expect(
        fs.existsSync(path.join(TWIN3D_PUBLIC_DIR, 'models', `${spec.id}.glb`)),
        `${spec.id} legacy low-poly duplicate must be removed from twin-3d/public/models/`
      ).toBe(false);

      const extPath = path.join(EXTERNAL_PACK_DIR, `${spec.id}.glb`);
      expect(fs.existsSync(extPath), `${spec.id} external GLB exists`).toBe(true);

      const { bytes, gltf, decoded } = await decodeRealDracoGlb(extPath);
      totalBytes += bytes;

      // Draco + 3 embedded textures (BaseColor / ORM / Normal) + unit node scale
      expect(gltf.extensionsUsed ?? [], `${spec.id} Draco`).toContain('KHR_draco_mesh_compression');
      expect(gltf.images ?? [], `${spec.id} 3 PBR textures`).toHaveLength(3);
      for (const node of gltf.nodes ?? []) {
        if (node.scale) expect(node.scale).toEqual([1, 1, 1]);
      }

      // DC & material contract: bathtub=1 DC (Atelier), other 4=2 DC (Atelier + Warm_Glow)
      expect(decoded, `${spec.id} DC count`).toHaveLength(spec.hasWarmGlow ? 2 : 1);
      const atlasMat = (gltf.materials ?? []).find((m) => m.name === 'Atelier');
      expect(atlasMat, `${spec.id} Atelier material`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.baseColorTexture, `${spec.id} BaseColor`).toBeDefined();
      expect(atlasMat?.pbrMetallicRoughness?.metallicRoughnessTexture, `${spec.id} ORM`).toBeDefined();
      expect(atlasMat?.normalTexture, `${spec.id} Normal`).toBeDefined();
      expect(atlasMat?.occlusionTexture?.texCoord, `${spec.id} TEXCOORD_1 AO`).toBe(1);

      const hasUv1 = (gltf.meshes ?? []).every((m) =>
        (m.primitives ?? []).every((p) => p.attributes?.TEXCOORD_1 !== undefined)
      );
      expect(hasUv1, `${spec.id} TEXCOORD_1 on all primitives`).toBe(true);

      // Union bounds from real Draco-decoded vertex positions
      const uMin: [number, number, number] = [Infinity, Infinity, Infinity];
      const uMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (const d of decoded) {
        expect(d.triangles, `${spec.id}/${d.meshName} decoded triangles`).toBeGreaterThan(0);
        for (let k = 0; k < 3; k++) {
          uMin[k] = Math.min(uMin[k], d.min[k]);
          uMax[k] = Math.max(uMax[k], d.max[k]);
        }
      }
      expect(uMin[1], `${spec.id} grounded at y=0`).toBeCloseTo(0, 3);
      expect(uMax[0] - uMin[0], `${spec.id} width`).toBeCloseTo(spec.expectedSizeM[0], 2);
      expect(uMax[1] - uMin[1], `${spec.id} height`).toBeCloseTo(spec.expectedSizeM[1], 2);
      expect(uMax[2] - uMin[2], `${spec.id} depth`).toBeCloseTo(spec.expectedSizeM[2], 2);

      // Mathematical +Z forward orientation checks on decoded vertices
      const body = decoded.find((d) => d.materialName === 'Atelier')!;
      const glow = decoded.find((d) => d.materialName === 'Warm_Glow');
      if (spec.hasWarmGlow) {
        expect(glow, `${spec.id} Warm_Glow primitive`).toBeDefined();
        const glowMat = (gltf.materials ?? []).find((m) => m.name === 'Warm_Glow');
        expect(glowMat?.extensions?.KHR_materials_emissive_strength?.emissiveStrength).toBeGreaterThanOrEqual(1.4);
      }
      if (spec.id === 'bathroom_vanity') {
        expect(body.quadrants.qPP + body.quadrants.qNP).toBeGreaterThan(body.quadrants.qPN + body.quadrants.qNN);
        expect(glow!.min[2]).toBeGreaterThan(0.15); // Front under-cabinet glow on +Z
      } else if (spec.id === 'double_vanity') {
        // Dual oval mirrors sit on back wall (-Z) facing +Z; cabinet drawer detail concentrates toward +Z
        expect(body.quadrants.highYBackZ).toBeGreaterThan(1000);
        expect(body.quadrants.highYFrontZ).toBe(0);
        expect(body.quadrants.qPP + body.quadrants.qNP).toBeGreaterThan(body.quadrants.qPN + body.quadrants.qNN);
      } else if (spec.id === 'bathtub') {
        // Horizontal soaking tub (width > depth > height)
        expect(uMax[0] - uMin[0]).toBeGreaterThan(uMax[2] - uMin[2]);
        expect(uMax[2] - uMin[2]).toBeGreaterThan(uMax[1] - uMin[1]);
      } else if (spec.id === 'wardrobe') {
        // Front doors + right-side open shelf glow face +Z
        expect(body.quadrants.qPP + body.quadrants.qNP).toBeGreaterThan(body.quadrants.qPN + body.quadrants.qNN);
        expect(glow!.min[0]).toBeGreaterThan(0.2);
        expect(glow!.min[2]).toBeGreaterThan(0.2);
      } else if (spec.id === 'wardrobe_l_corner') {
        // L-corner: open walk-in interior at (-X, +Z) => qNP === 0; right wing extends along +Z (qPP > 0); open shelves & Warm_Glow at -X back
        expect(body.quadrants.qNP).toBe(0);
        expect(body.quadrants.qPP).toBeGreaterThan(500);
        expect(glow!.max[0]).toBeLessThan(-0.2);
      }

      // External override contract
      const mapping = GLB_ASSET_OVERRIDES[spec.id];
      expect(mapping, `${spec.id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[spec.id], `${spec.id} in BLENDER_PACK_EXTERNAL_GLB_OVERRIDES`).toEqual(mapping);
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      expect(mapping.materialSlot).toBeUndefined();
      expect(mapping.sourceForwardRotationDeg).toBeUndefined();
    }

    // 5 Wave 1 GLBs total ~2.33 MiB <= 2.5 MiB
    expect(totalBytes).toBeLessThan(2.5 * 1024 * 1024);
  });

  it('护栏 2：Warm_Glow 按实例隔离、标记 dynamicEmissive/isWarmGlowDiffuser/keepUnmerged，接入 fixtureLightingSync 实现回家暖亮/影院柔暖/离家熄灭与跨房隔离', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockWave1Materials();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const spec = WAVE1_SPECS.find((s) => url.endsWith(`/${s.id}.glb`))!;
        const [w, h, d] = spec.expectedSizeM;
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), atlasMat);
        body.name = spec.id;
        root.add(body);
        if (spec.hasWarmGlow) {
          const gx = spec.id === 'wardrobe_l_corner' ? -0.49 : spec.id === 'wardrobe' ? 0.65 : 0;
          const gz = spec.id === 'wardrobe_l_corner' ? -0.19 : d * 0.42;
          const glow = new THREE.Mesh(createBoxWithUv1(Math.min(w * 0.6, 0.78), 0.02, 0.02, gx, h * 0.5, gz), warmGlowMat);
          glow.name = 'Warm_Glow';
          root.add(glow);
        }
        return root;
      });

      // Test on 110㎡ (bathroom_vanity×3 + wardrobe×5 + wardrobe_l_corner×1) and 180㎡ (double_vanity + bathtub + bathroom_vanity + wardrobe×2)
      const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const villaCompiled = compileFloorPlan(villaPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const wave1Overrides = Object.fromEntries(WAVE1_SPECS.map((s) => [s.id, GLB_ASSET_OVERRIDES[s.id]]));
      const villaBuilt = buildThreeFloorPlan(villaCompiled, materials, { glbOverrides: wave1Overrides });
      await villaBuilt.glbReadyPromise;

      const findWarmGlow = (built: ReturnType<typeof buildThreeFloorPlan>, itemId: string) => {
        const holder = built.itemGroups.get(itemId)!.group;
        let mesh: THREE.Mesh | undefined;
        let mat: THREE.MeshStandardMaterial | undefined;
        holder.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
            mesh = o;
            mat = o.material;
          }
        });
        expect(mesh, `${itemId} Warm_Glow mesh`).toBeDefined();
        expect(mat, `${itemId} Warm_Glow material`).toBeDefined();
        return { mesh: mesh!, mat: mat! };
      };

      try {
        const mbVanity = findWarmGlow(villaBuilt, 'mbath_vanity');
        const utilSink = findWarmGlow(villaBuilt, 'utility_sink');
        const masterWard = findWarmGlow(villaBuilt, 'master_wardrobe');
        const closetWard = findWarmGlow(villaBuilt, 'closet_wardrobe');

        // 1) Per-instance isolation & metadata contract
        const allGlows = [mbVanity, utilSink, masterWard, closetWard];
        expect(new Set(allGlows.map((g) => g.mat)).size).toBe(allGlows.length);
        for (const g of allGlows) {
          expect(g.mat.userData.dynamicEmissive).toBe(true);
          expect(g.mat.userData.isWarmGlowDiffuser).toBe(true);
          expect(g.mat.userData.sharedCachedMaterial).toBe(false);
          expect(g.mat.emissiveIntensity).toBeLessThanOrEqual(2.4);
          expect(g.mesh.userData.keepUnmerged).toBe(true);
          expect(g.mesh.castShadow).toBe(false);
        }

        // 2) Static batching NEVER swallows Warm_Glow meshes (stay unmerged on Layer 0)
        villaBuilt.setSettledBatchEnabled?.(true);
        for (const g of allGlows) {
          expect(g.mesh.layers.isEnabled(0)).toBe(true);
        }

        // 3) Home scene: master_bedroom wardrobe & master_bath double_vanity (#778) glow warm; unlit rooms stay cleanly OFF (cross-room isolation!)
        const homeState = deriveSmartHomeState(villaCompiled, 'home');
        villaBuilt.syncFixtureLights(homeState.lights, 'night', false);
        const masterHomeIntensity = masterWard.mat.emissiveIntensity;
        expect(masterHomeIntensity).toBeGreaterThan(0.9);
        expect(mbVanity.mat.emissiveIntensity).toBeGreaterThan(0.9);
        expect(closetWard.mat.emissiveIntensity).toBe(0);
        expect(utilSink.mat.emissiveIntensity).toBe(0);

        // 4) Night scene: bathroom double_vanity glows soft warm (2700K), while bedroom wardrobes stay cleanly OFF!
        const nightState = applySmartScene(homeState, 'night', villaCompiled);
        villaBuilt.syncFixtureLights(nightState.lights, 'night', false);
        expect(mbVanity.mat.emissiveIntensity).toBeGreaterThan(0.7);
        expect(mbVanity.mat.emissive.getHex()).toBe(0xffcf92);
        expect(masterWard.mat.emissiveIntensity).toBe(0);
        expect(utilSink.mat.emissiveIntensity).toBe(0);

        // 5) Bright vs Cinema custom dim: full bright > soft cinema warm > away 0
        const brightState = applySmartScene(nightState, 'bright', villaCompiled);
        villaBuilt.syncFixtureLights(brightState.lights, 'night', false);
        const mbBrightIntensity = mbVanity.mat.emissiveIntensity;
        const utilBrightIntensity = utilSink.mat.emissiveIntensity;
        expect(mbBrightIntensity).toBeGreaterThan(1.4);
        expect(utilBrightIntensity).toBeGreaterThan(1.4);
        expect(masterWard.mat.emissiveIntensity).toBeGreaterThan(1.4);
        expect(closetWard.mat.emissiveIntensity).toBeGreaterThan(1.4);

        // Cinema dim in master bath (24% @ 2700K) while utility sink & master bedroom stay OFF
        const cinemaDimLights = brightState.lights.map((l) =>
          l.roomId === 'villa_master_bath'
            ? { ...l, on: true, brightness: 24, kelvin: 2700 }
            : { ...l, on: false }
        );
        villaBuilt.syncFixtureLights(cinemaDimLights, 'night', false);
        expect(mbVanity.mat.emissiveIntensity).toBeGreaterThan(0.5);
        expect(mbVanity.mat.emissiveIntensity).toBeLessThan(mbBrightIntensity);
        expect(utilSink.mat.emissiveIntensity).toBe(0);
        expect(masterWard.mat.emissiveIntensity).toBe(0);

        // 6) Away scene: ALL Warm_Glow strips cleanly extinguished (emissive=0, intensity=0, opaque ceramic off color)
        const awayState = applySmartScene(brightState, 'away', villaCompiled);
        villaBuilt.syncFixtureLights(awayState.lights, 'night', false);
        for (const g of allGlows) {
          expect(g.mat.emissiveIntensity).toBe(0);
          expect(g.mat.emissive.getHex()).toBe(0x000000);
          expect(g.mat.color.getHex()).toBe(0xd2ccc2);
          expect(g.mat.transparent).toBe(false);
          expect(g.mat.opacity).toBe(1);
        }

        // 7) Verify bathtub has 1 DC shared cached Atelier material & NO Warm_Glow, and batches into settled_static_batch with uv1
        const tubHolder = villaBuilt.itemGroups.get('mbath_bathtub')!.group;
        const tubMeshes: THREE.Mesh[] = [];
        tubHolder.traverse((o) => {
          if (o instanceof THREE.Mesh) tubMeshes.push(o);
        });
        expect(tubMeshes).toHaveLength(1);
        const tubMat = tubMeshes[0].material as THREE.MeshStandardMaterial;
        expect(tubMat.userData.sharedCachedMaterial).toBe(true);
        expect(tubMat.userData.isWarmGlowDiffuser).toBeUndefined();
        expect(tubMeshes[0].geometry.getAttribute('uv1')).toBeDefined();

        const batchGroup = villaBuilt.root.getObjectByName('settled_static_batch')!;
        expect(batchGroup).toBeDefined();
        const batchedTubs: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === tubMat) batchedTubs.push(o);
        });
        expect(batchedTubs.length).toBeGreaterThanOrEqual(1);
        expect(batchedTubs[0].geometry.getAttribute('uv1')).toBeDefined();
      } finally {
        villaBuilt.disposeDynamicMaterials();
      }
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 3：110㎡ 多实例 bathroom_vanity(×3) & wardrobe(×5) + wardrobe_l_corner 共享 Atelier 静态合批保留 uv1，同时全部 Warm_Glow 独立响应房间灯光', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockWave1Materials();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const spec = WAVE1_SPECS.find((s) => url.endsWith(`/${s.id}.glb`))!;
        const [w, h, d] = spec.expectedSizeM;
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(w, h, d, 0, h / 2, 0), atlasMat);
        body.name = spec.id;
        root.add(body);
        if (spec.hasWarmGlow) {
          const glow = new THREE.Mesh(createBoxWithUv1(0.5, 0.02, 0.02, 0, h * 0.5, d * 0.4), warmGlowMat);
          glow.name = 'Warm_Glow';
          root.add(glow);
        }
        return root;
      });

      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled = compileFloorPlan(refPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const wave1Overrides = Object.fromEntries(WAVE1_SPECS.map((s) => [s.id, GLB_ASSET_OVERRIDES[s.id]]));
      const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: wave1Overrides });
      await built.glbReadyPromise;

      try {
        const vanities = compiled.resolvedItems.filter((r) => r.asset.id === 'bathroom_vanity');
        const wardrobes = compiled.resolvedItems.filter((r) => r.asset.id === 'wardrobe');
        const cornerClosets = compiled.resolvedItems.filter((r) => r.asset.id === 'wardrobe_l_corner');
        expect(vanities.length).toBe(3);
        expect(wardrobes.length).toBe(5);
        expect(cornerClosets.length).toBe(1);

        // Shared body material per asset class
        const bodyMats = new Set<THREE.Material>();
        const glowMats = new Set<THREE.Material>();
        for (const item of [...vanities, ...wardrobes, ...cornerClosets]) {
          const holder = built.itemGroups.get(item.spec.id)!.group;
          expect(holder.userData.glbSwapped).toBe(true);
          holder.traverse((o) => {
            if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
            if (o.material.userData?.isWarmGlowDiffuser) glowMats.add(o.material);
            else bodyMats.add(o.material);
          });
        }
        expect(bodyMats.size).toBe(1);
        expect(glowMats.size).toBe(vanities.length + wardrobes.length + cornerClosets.length);

        const sharedBodyMat = [...bodyMats][0];
        built.setSettledBatchEnabled?.(true);
        const batchGroup = built.root.getObjectByName('settled_static_batch')!;
        const batchedBodies: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedBodyMat) batchedBodies.push(o);
        });
        expect(batchedBodies).toHaveLength(1);
        expect(batchedBodies[0].geometry.getAttribute('uv1')).toBeDefined();
        expect(batchedBodies[0].geometry.getAttribute('uv1').count).toBe(
          batchedBodies[0].geometry.getAttribute('position').count
        );

        // Verify wardrobe_l_corner in master_bedroom responds to home/away independently of public_bath vanity
        const homeState = deriveSmartHomeState(compiled, 'home');
        built.syncFixtureLights(homeState.lights, 'night', false);
        const getGlow = (id: string) => {
          let mat: THREE.MeshStandardMaterial | undefined;
          built.itemGroups.get(id)!.group.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData?.isWarmGlowDiffuser) {
              mat = o.material;
            }
          });
          return mat!;
        };
        expect(getGlow('master_closet_l').emissiveIntensity).toBeGreaterThan(0.9);
        expect(getGlow('pbath_vanity').emissiveIntensity).toBe(0);

        const awayState = applySmartScene(homeState, 'away', compiled);
        built.syncFixtureLights(awayState.lights, 'night', false);
        expect(getGlow('master_closet_l').emissiveIntensity).toBe(0);
        expect(getGlow('master_wardrobe').emissiveIntensity).toBe(0);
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

  it('护栏 4：wardrobe_l_corner wingSide="left" 采用正行列式几何镜像（scale > 0、保留 uv1、Warm_Glow 精准翻至 +X）', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, warmGlowMat, textures } = createMockWave1Materials();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(1.4, 2.4, 1.4, 0, 1.2, 0), atlasMat);
        body.name = 'wardrobe_l_corner';
        const glow = new THREE.Mesh(createBoxWithUv1(0.346, 1.943, 0.025, -0.494, 1.382, -0.19), warmGlowMat);
        glow.name = 'Warm_Glow';
        root.add(body, glow);
        return root;
      });
      const def = getAssetDefinition('wardrobe_l_corner')!;
      const rightModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.wardrobe_l_corner,
        def.defaultSize,
        def.pivotY,
        def.pivotZ,
        materials,
        { assetId: 'wardrobe_l_corner', itemParams: { wingSide: 'right' } }
      );
      const leftModel = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.wardrobe_l_corner,
        def.defaultSize,
        def.pivotY,
        def.pivotZ,
        materials,
        { assetId: 'wardrobe_l_corner', itemParams: { wingSide: 'left' } }
      );
      leftModel.traverse((obj) => {
        expect(obj.scale.x).toBeGreaterThan(0);
        if (obj instanceof THREE.Mesh) {
          expect(obj.geometry.getAttribute('uv1')).toBeDefined();
        }
      });
      const rightGlowBox = new THREE.Box3().setFromObject(rightModel.getObjectByName('Warm_Glow')!);
      const leftGlowBox = new THREE.Box3().setFromObject(leftModel.getObjectByName('Warm_Glow')!);
      expect(rightGlowBox.max.x).toBeLessThan(0);
      expect(leftGlowBox.min.x).toBeGreaterThan(0);
    } finally {
      atlasMat.dispose();
      warmGlowMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });
});
