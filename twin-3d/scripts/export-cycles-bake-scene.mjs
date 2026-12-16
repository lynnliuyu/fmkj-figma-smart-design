#!/usr/bin/env node
/* global process, Buffer, console, WebAssembly, setTimeout, clearTimeout, TextDecoder, TextEncoder */
/**
 * Reproducible Cycles Bake Scene Exporter for Issue #728/#733 (reference_residence_110)
 * and Issue #739 (villa_garage_180).
 *
 * Uses the EXACT runtime floorplan compiler, wall builder, deterministic UV2 packer,
 * and Draco-decoded GLB furniture/exterior assets so Windows RTX 4080 Cycles OptiX
 * lightmaps align to sub-millimeter precision with live Three.js rendering.
 *
 * Usage:
 *   node twin-3d/scripts/export-cycles-bake-scene.mjs [--plan=reference_residence_110|villa_garage_180] [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createServer } from '../node_modules/vite/dist/node/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TWIN3D_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(TWIN3D_ROOT, '..');
const cliArgs = process.argv.slice(2);
const planFlag = cliArgs.find((a) => a.startsWith('--plan='));
const TARGET_PLAN_ID = planFlag ? planFlag.slice('--plan='.length) : 'reference_residence_110';
const positionalOut = cliArgs.find((a) => !a.startsWith('--'));
const DEFAULT_OUT_DIR = TARGET_PLAN_ID === 'villa_garage_180'
  ? '/Users/noonebook/Desktop/noone/你的伙伴-eevee/.artifacts/2026-12-16/issue-739/export'
  : '/Users/noonebook/Desktop/noone/你的伙伴-eevee/.artifacts/2026-12-16/issue-733/export';
const OUT_DIR = path.resolve(positionalOut || DEFAULT_OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });

// Minimal FileReader polyfill for Three.js GLTFExporter binary mode under Node.js
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      }).catch((err) => {
        this.error = err;
        this.onerror?.(err);
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        const b64 = Buffer.from(buf).toString('base64');
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      }).catch((err) => {
        this.error = err;
        this.onerror?.(err);
      });
    }
  };
}

function threeToBlenderPos([x, y, z]) {
  return [Number(x.toFixed(4)), Number((-z).toFixed(4)), Number(y.toFixed(4))];
}

function threeToBlenderDir([x, y, z]) {
  return [Number(x.toFixed(5)), Number((-z).toFixed(5)), Number(y.toFixed(5))];
}

async function createNodeDracoDecoder() {
  const wrapperCode = fs.readFileSync(path.join(TWIN3D_ROOT, 'public/draco/draco_wasm_wrapper.js'), 'utf8');
  const wasmBinary = fs.readFileSync(path.join(TWIN3D_ROOT, 'public/draco/draco_decoder.wasm'));
  const sandbox = {
    console, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array,
    Float32Array, ArrayBuffer, DataView, WebAssembly, Math, Promise, setTimeout, clearTimeout,
    TextDecoder, TextEncoder,
  };
  vm.createContext(sandbox);
  vm.runInContext(wrapperCode, sandbox);
  return new Promise((resolve) => {
    sandbox.DracoDecoderModule({ wasmBinary, onModuleLoaded: (m) => resolve(m) });
  });
}

function readGltfAccessorArray(json, bin, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  const bv = json.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compCount = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 1;
  const stride = bv.byteStride || 0;
  const ctorMap = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const Ctor = ctorMap[acc.componentType];
  const bpe = Ctor.BYTES_PER_ELEMENT;
  if (!stride || stride === compCount * bpe) {
    const view = new Ctor(bin.buffer, bin.byteOffset + byteOffset, acc.count * compCount);
    return acc.componentType === 5126 ? new Float32Array(view) : new Uint32Array(view);
  }
  const out = acc.componentType === 5126 ? new Float32Array(acc.count * compCount) : new Uint32Array(acc.count * compCount);
  const dv = new DataView(bin.buffer, bin.byteOffset + byteOffset);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < compCount; c++) {
      const off = i * stride + c * bpe;
      out[i * compCount + c] =
        acc.componentType === 5126 ? dv.getFloat32(off, true) :
        acc.componentType === 5123 ? dv.getUint16(off, true) :
        acc.componentType === 5125 ? dv.getUint32(off, true) :
        dv.getUint8(off);
    }
  }
  return out;
}

function decodeGlbToThreeGroup(diskPath, THREE, draco, meshoptDecoder) {
  const buf = fs.readFileSync(diskPath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart);

  const root = new THREE.Group();
  const nodeObjs = (json.nodes || []).map((n) => {
    const o = new THREE.Group();
    if (n.name) o.name = n.name;
    if (Array.isArray(n.matrix) && n.matrix.length === 16) {
      const m = new THREE.Matrix4().fromArray(n.matrix);
      m.decompose(o.position, o.quaternion, o.scale);
    } else {
      if (n.translation) o.position.set(n.translation[0], n.translation[1], n.translation[2]);
      if (n.rotation) o.quaternion.set(n.rotation[0], n.rotation[1], n.rotation[2], n.rotation[3]);
      if (n.scale) o.scale.set(n.scale[0], n.scale[1], n.scale[2]);
    }
    return o;
  });

  const gltfMats = (json.materials || []).map((m) => {
    const f = m.pbrMetallicRoughness?.baseColorFactor || [0.78, 0.74, 0.68, 1];
    const rough = m.pbrMetallicRoughness?.roughnessFactor ?? 0.68;
    const metal = m.pbrMetallicRoughness?.metallicFactor ?? 0.05;
    const mat = new THREE.MeshStandardMaterial({
      name: m.name || 'GlbMat',
      color: new THREE.Color(f[0], f[1], f[2]),
      roughness: rough,
      metalness: metal,
    });
    return mat;
  });

  const decoder = new draco.Decoder();
  try {
    (json.nodes || []).forEach((n, ni) => {
      const obj = nodeObjs[ni];
      if (Array.isArray(n.children)) {
        for (const ci of n.children) obj.add(nodeObjs[ci]);
      }
      if (typeof n.mesh !== 'number') return;
      const meshDef = json.meshes[n.mesh];
      for (const prim of meshDef.primitives || []) {
        const geo = new THREE.BufferGeometry();
        const dracoExt = prim.extensions?.KHR_draco_mesh_compression;
        if (dracoExt) {
          const bv = json.bufferViews[dracoExt.bufferView];
          const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
          const dbuf = new draco.DecoderBuffer();
          dbuf.Init(new Int8Array(slice.buffer, slice.byteOffset, slice.byteLength), slice.byteLength);
          const dmesh = new draco.Mesh();
          const st = decoder.DecodeBufferToMesh(dbuf, dmesh);
          if (st.ok()) {
            const numPts = dmesh.num_points();
            const numFaces = dmesh.num_faces();
            const posAttr = decoder.GetAttributeByUniqueId(dmesh, dracoExt.attributes.POSITION);
            if (posAttr) {
              const arr = new draco.DracoFloat32Array();
              decoder.GetAttributeFloatForAllPoints(dmesh, posAttr, arr);
              const out = new Float32Array(numPts * 3);
              for (let i = 0; i < out.length; i++) out[i] = arr.GetValue(i);
              geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
              draco.destroy(arr);
            }
            if (typeof dracoExt.attributes.NORMAL === 'number') {
              const nAttr = decoder.GetAttributeByUniqueId(dmesh, dracoExt.attributes.NORMAL);
              if (nAttr) {
                const arr = new draco.DracoFloat32Array();
                decoder.GetAttributeFloatForAllPoints(dmesh, nAttr, arr);
                const out = new Float32Array(numPts * 3);
                for (let i = 0; i < out.length; i++) out[i] = arr.GetValue(i);
                geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
                draco.destroy(arr);
              }
            }
            const idx = new Uint32Array(numFaces * 3);
            const face = new draco.DracoInt32Array();
            for (let f = 0; f < numFaces; f++) {
              decoder.GetFaceFromMesh(dmesh, f, face);
              idx[f * 3] = face.GetValue(0);
              idx[f * 3 + 1] = face.GetValue(1);
              idx[f * 3 + 2] = face.GetValue(2);
            }
            draco.destroy(face);
            geo.setIndex(new THREE.BufferAttribute(idx, 1));
          }
          draco.destroy(dmesh);
          draco.destroy(dbuf);
        } else {
          // Handle Meshopt or uncompressed bufferViews
          const hasMeshopt = (bvIdx) => Boolean(json.bufferViews[bvIdx]?.extensions?.EXT_meshopt_compression);
          const decodeAccessor = (accIdx) => {
            const acc = json.accessors[accIdx];
            const bv = json.bufferViews[acc.bufferView];
            const mopt = bv?.extensions?.EXT_meshopt_compression;
            if (mopt && meshoptDecoder) {
              const src = bin.subarray(mopt.byteOffset || 0, (mopt.byteOffset || 0) + mopt.byteLength);
              const dst = new Uint8Array(mopt.count * mopt.byteStride);
              meshoptDecoder.decodeGltfBuffer(dst, mopt.count, mopt.byteStride, src, mopt.mode, mopt.filter || 'NONE');
              const compCount = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4;
              const ctorMap = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
              const Ctor = ctorMap[acc.componentType];
              const bpe = Ctor.BYTES_PER_ELEMENT;
              const out = acc.componentType === 5126 ? new Float32Array(acc.count * compCount) : new Uint32Array(acc.count * compCount);
              const dv = new DataView(dst.buffer, dst.byteOffset + (acc.byteOffset || 0));
              for (let i = 0; i < acc.count; i++) {
                for (let c = 0; c < compCount; c++) {
                  const off = i * mopt.byteStride + c * bpe;
                  out[i * compCount + c] =
                    acc.componentType === 5126 ? dv.getFloat32(off, true) :
                    acc.componentType === 5123 ? dv.getUint16(off, true) :
                    acc.componentType === 5125 ? dv.getUint32(off, true) :
                    dv.getUint8(off);
                }
              }
              return out;
            }
            void hasMeshopt;
            return readGltfAccessorArray(json, bin, accIdx);
          };
          if (typeof prim.attributes?.POSITION === 'number') {
            const pos = decodeAccessor(prim.attributes.POSITION);
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
          }
          if (typeof prim.attributes?.NORMAL === 'number') {
            const norm = decodeAccessor(prim.attributes.NORMAL);
            geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(norm), 3));
          }
          if (typeof prim.indices === 'number') {
            const idx = decodeAccessor(prim.indices);
            geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
          }
        }
        if (geo.getAttribute('position')) {
          if (!geo.getAttribute('normal')) geo.computeVertexNormals();
          const mat = typeof prim.material === 'number' && gltfMats[prim.material]
            ? gltfMats[prim.material]
            : new THREE.MeshStandardMaterial({ color: 0xc8c0b4, roughness: 0.72, metalness: 0.05 });
          obj.add(new THREE.Mesh(geo, mat));
        }
      }
    });
  } finally {
    draco.destroy(decoder);
  }

  const sceneDef = json.scenes?.[json.scene ?? 0];
  for (const ni of sceneDef?.nodes || []) root.add(nodeObjs[ni]);
  return root;
}

/** Extract only triangles matching predicate into a clean non-indexed world-space BufferGeometry (position, normal, uv, uv1). */
function extractFilteredWorldGeometry(mesh, THREE, triPredicate, includeUvs = true) {
  mesh.updateWorldMatrix(true, false);
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count <= 0) return null;
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const uv1Attr = geo.getAttribute('uv1');
  const indexAttr = geo.index;
  const totalCount = indexAttr ? indexAttr.count : posAttr.count;
  const wm = mesh.matrixWorld;
  const nm = new THREE.Matrix3().getNormalMatrix(wm);
  const flipWinding = wm.determinant() < 0;

  const outPos = [];
  const outNorm = [];
  const outUv = [];
  const outUv1 = [];

  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  const ln0 = new THREE.Vector3(), ln1 = new THREE.Vector3(), ln2 = new THREE.Vector3();

  for (let i = 0; i + 2 < totalCount; i += 3) {
    const i0 = indexAttr ? indexAttr.getX(i) : i;
    const i1 = indexAttr ? indexAttr.getX(flipWinding ? i + 2 : i + 1) : (flipWinding ? i + 2 : i + 1);
    const i2 = indexAttr ? indexAttr.getX(flipWinding ? i + 1 : i + 2) : (flipWinding ? i + 1 : i + 2);

    v0.fromBufferAttribute(posAttr, i0).applyMatrix4(wm);
    v1.fromBufferAttribute(posAttr, i1).applyMatrix4(wm);
    v2.fromBufferAttribute(posAttr, i2).applyMatrix4(wm);

    if (normAttr) {
      ln0.fromBufferAttribute(normAttr, i0);
      ln1.fromBufferAttribute(normAttr, i1);
      ln2.fromBufferAttribute(normAttr, i2);
      n0.copy(ln0).applyMatrix3(nm).normalize();
      n1.copy(ln1).applyMatrix3(nm).normalize();
      n2.copy(ln2).applyMatrix3(nm).normalize();
    } else {
      n0.subVectors(v1, v0).cross(new THREE.Vector3().subVectors(v2, v0)).normalize();
      n1.copy(n0); n2.copy(n0);
      ln0.copy(n0); ln1.copy(n0); ln2.copy(n0);
    }

    const triAvgWorldN = new THREE.Vector3().add(n0).add(n1).add(n2).multiplyScalar(1 / 3);
    const triAvgLocalN = new THREE.Vector3().add(ln0).add(ln1).add(ln2).multiplyScalar(1 / 3);
    const triCenter = new THREE.Vector3().add(v0).add(v1).add(v2).multiplyScalar(1 / 3);

    if (triPredicate && !triPredicate({ worldN: triAvgWorldN, localN: triAvgLocalN, center: triCenter, i0, i1, i2, uv1Attr })) {
      continue;
    }

    outPos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    outNorm.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
    if (includeUvs) {
      for (const vi of [i0, i1, i2]) {
        outUv.push(uvAttr ? uvAttr.getX(vi) : 0, uvAttr ? uvAttr.getY(vi) : 0);
        outUv1.push(uv1Attr ? uv1Attr.getX(vi) : 0, uv1Attr ? uv1Attr.getY(vi) : 0);
      }
    }
  }

  if (outPos.length === 0) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  if (includeUvs) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    out.setAttribute('uv1', new THREE.Float32BufferAttribute(outUv1, 2));
  }
  return out;
}

function mergeNonIndexedGeos(geos, THREE, includeUvs = true) {
  const valid = geos.filter(Boolean);
  if (valid.length === 0) return null;
  let totalVerts = 0;
  for (const g of valid) totalVerts += g.getAttribute('position').count;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = includeUvs ? new Float32Array(totalVerts * 2) : null;
  const uv1 = includeUvs ? new Float32Array(totalVerts * 2) : null;
  let off = 0;
  for (const g of valid) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u0 = includeUvs ? g.getAttribute('uv') : null;
    const u1 = includeUvs ? g.getAttribute('uv1') : null;
    const c = p.count;
    pos.set(p.array, off * 3);
    if (n) norm.set(n.array, off * 3);
    if (uv && u0) uv.set(u0.array, off * 2);
    if (uv1 && u1) uv1.set(u1.array, off * 2);
    off += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (uv1) out.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  return out;
}

const ASSET_DIFFUSE_BOUNCE_HEX = {
  sofa_curved: 0xd9d1c5,
  armchair: 0xcabca8,
  coffee_table_round_set: 0xcdc4b6,
  side_table_round: 0xd0c7b8,
  tv_console: 0x5c4433,
  tv_wall: 0x1a1c22,
  dining_chair: 0x9b826a,
  sideboard: 0x5c4433,
  bed_master_king: 0xd0c6b8,
  bed_single: 0xd4ccbf,
  nightstand: 0x614937,
  wardrobe: 0x7b756d,
  wardrobe_l_corner: 0x7b756d,
  entry_cabinet: 0xcdc4b5,
  desk_study: 0x5c4433,
  office_chair: 0x8f745a,
  fridge_double: 0x3b4049,
  range_hood: 0x30353d,
  washer_dryer: 0x2c323c,
  toilet_standard: 0xe6e2da,
  bathroom_vanity: 0x6c655d,
  mirror_cabinet: 0x7e838b,
  shower_set: 0x454952,
  air_purifier: 0xe3dfd8,
  indoor_planter: 0x6b7c5e,
  potted_plant: 0x5a7350,
  art_pedestal: 0xd2cbc0,
  rug_rect: 0xb0a699,
  rug_round: 0xb7aea2,
  island_dining_combo: 0xbcb5aa,
  // Issue #739: Villa 180㎡ + Batch 8 exterior + double-bay Tesla garage bounce albedos
  sofa_l_shape: 0xd5cdc0,
  dining_table: 0xc8bfb2,
  bed_double: 0xd2c9bc,
  bed_guest_minimal: 0xd0c8bc,
  bathtub: 0xebe7e0,
  double_vanity: 0x70685f,
  wall_boiler: 0xe2dfd8,
  shoe_bench: 0x9c8976,
  car_sedan: 0x989ca4,
  ev_charger_wallbox: 0x3b4048,
  outdoor_dining_table: 0xbca88f,
  patio_lounge_chair: 0xc9b9a3,
  outdoor_table_round: 0xc2b6a6,
  outdoor_armchair: 0xa4886b,
  courtyard_tree: 0x566c49,
};

const SKIP_OCCLUDER_IDS = new Set([
  'switch_single', 'switch_double', 'switch_triple', 'switch_quad',
  'smart_panel_4', 'smart_panel_10', 'wifi_ac_router', 'wifi_ceiling_ap',
  'wifi_ap_panel', 'distribution_box', 'weak_current_box', 'ac_wall_indoor',
  'smart_camera', 'smart_doorbell',
  // Issue #733 / #739: Exclude flat floor rugs from occluders so BakeTarget_Floor bakes true Cycles GI + sofa/table/bed soft shadows across rug footprints (runtime rugFabric samples lightmap_floor_{day,night,ao} in world XZ!)
  'rug_rect', 'rug_round',
]);

async function main() {
  const vite = await createServer({
    root: TWIN3D_ROOT,
    logLevel: 'error',
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const THREE = await vite.ssrLoadModule('three');
    const { GLTFExporter } = await vite.ssrLoadModule('three/examples/jsm/exporters/GLTFExporter.js');
    const { MeshoptDecoder } = await vite.ssrLoadModule('three/examples/jsm/libs/meshopt_decoder.module.js');
    await MeshoptDecoder.ready;

    const { REFERENCE_RESIDENCE_PLAN } = await vite.ssrLoadModule('/src/demos/referenceResidence.ts');
    const { VILLA_GARAGE_180_PLAN } = await vite.ssrLoadModule('/src/demos/villaGarageResidence.ts');
    const { compileFloorPlan } = await vite.ssrLoadModule('/src/core/sceneCompiler.ts');
    const { getAssetDefinition } = await vite.ssrLoadModule('/src/assets/registry.ts');
    const { getZonePreset } = await vite.ssrLoadModule('/src/presets/index.ts');
    const { createWhiteModelMaterials } = await vite.ssrLoadModule('/src/core/materials.ts');
    const { buildArchitecture, resolveRoomFloorRole } = await vite.ssrLoadModule('/src/core/wallBuilder.ts');
    const { GLB_ASSET_OVERRIDES, loadNormalizedGlbAsset, setGlbLoadHandlerForTest } = await vite.ssrLoadModule('/src/core/glbAdapter.ts');
    const {
      LIGHTMAP_IRRADIANCE_SCALE,
      assignFloorPlanarUv2,
      computeFloorLightmapUv,
    } = await vite.ssrLoadModule('/src/core/cyclesLightmapUv.ts');
    const { PEDESTAL_DECK_MARGIN_M } = await vite.ssrLoadModule('/src/smart/sandboxPedestal3D.ts');
    const { computePhysicalSolarLighting } = await vite.ssrLoadModule('/src/smart/solarLighting.ts');
    const { mm } = await vite.ssrLoadModule('/src/core/geometryUtils.ts');

    const isVilla180 = TARGET_PLAN_ID === 'villa_garage_180';
    const planSpec = isVilla180 ? VILLA_GARAGE_180_PLAN : REFERENCE_RESIDENCE_PLAN;
    const draco = await createNodeDracoDecoder();
    const compiled = compileFloorPlan(planSpec, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
    arch.setWallDisplayMode('full');
    arch.group.updateMatrixWorld(true);

    const floorDomain = arch.floorLightmapDomain;
    const wallAtlas = arch.wallLightmapAtlas;
    if (!floorDomain || !wallAtlas) throw new Error(`Expected lightmap UV2 metadata for ${TARGET_PLAN_ID}`);

    // Verify zero UV2 overlap across all wall atlas rects
    for (let i = 0; i < wallAtlas.rects.length; i++) {
      const a = wallAtlas.rects[i];
      for (let j = i + 1; j < wallAtlas.rects.length; j++) {
        const b = wallAtlas.rects[j];
        const overlapX = a.px < b.px + b.pw + wallAtlas.gutterPx - 1 && a.px + a.pw + wallAtlas.gutterPx - 1 > b.px;
        const overlapY = a.py < b.py + b.ph + wallAtlas.gutterPx - 1 && a.py + a.ph + wallAtlas.gutterPx - 1 > b.py;
        if (overlapX && overlapY) {
          throw new Error(`Wall atlas UV overlap detected between ${a.wallId}(${a.side}) and ${b.wallId}(${b.side})`);
        }
      }
    }

    const exportScene = new THREE.Scene();
    exportScene.name = `${TARGET_PLAN_ID}_cycles_bake`;

    // 1. BakeTarget_Floor: all upward-facing room floor slabs (incl. terrace deck, garage epoxy & porch) + exposed outer rim of pedestal deck (NO hidden interior overlap!)
    const floorGeos = [];
    const floorExtraGeos = [];
    const floorBakeMats = new Set([
      materials.get('floor'),
      materials.get('floorWood'),
      materials.get('floorWet'),
      materials.get('floorGarage'),
      materials.get('floorDeck'),
      materials.get('floorPorch'),
    ]);
    const floorGroup = arch.group.getObjectByName('room_floors');
    floorGroup.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      if (floorBakeMats.has(obj.material) && obj.geometry.getAttribute('uv1')) {
        const topGeo = extractFilteredWorldGeometry(obj, THREE, ({ worldN, center }) => worldN.y > 0.6 && center.y >= -0.004);
        if (topGeo) floorGeos.push(topGeo);
        const sideGeo = extractFilteredWorldGeometry(obj, THREE, ({ worldN, center }) => !(worldN.y > 0.6 && center.y >= -0.004), false);
        if (sideGeo) floorExtraGeos.push(sideGeo);
      } else {
        const extraGeo = extractFilteredWorldGeometry(obj, THREE, null, false);
        if (extraGeo) floorExtraGeos.push(extraGeo);
      }
    });

    // Exposed outer rim of pedestal upper deck at y = -0.052m with exact house+terrace+porch+garage perimeter cut out as a hole!
    const b = compiled.boundsMm;
    const deckHalfW = (mm(b.width) + PEDESTAL_DECK_MARGIN_M) * 0.5;
    const deckHalfD = (mm(b.depth) + PEDESTAL_DECK_MARGIN_M) * 0.5;
    const cx = mm(b.centerX), cz = mm(b.centerY);
    const rimShape = new THREE.Shape();
    rimShape.moveTo(cx - deckHalfW, -(cz - deckHalfD));
    rimShape.lineTo(cx + deckHalfW, -(cz - deckHalfD));
    rimShape.lineTo(cx + deckHalfW, -(cz + deckHalfD));
    rimShape.lineTo(cx - deckHalfW, -(cz + deckHalfD));
    rimShape.closePath();

    const houseHole = new THREE.Path();
    const extLoop = isVilla180
      ? [
          [0, 0], [10100, 0], [10100, 500], [15200, 500], [15200, 16560],
          [10080, 16560], [10080, 19360], [7220, 19360], [7220, 19700], [0, 19700],
        ]
      : [
          [0, 0], [10695, 0], [10695, 10595], [6950, 10595], [6950, 9150],
          [3550, 9150], [3550, 8450], [1550, 8450], [1550, 9150], [0, 9150],
        ];
    extLoop.forEach(([x, y], idx) => (idx === 0 ? houseHole.moveTo(mm(x), -mm(y)) : houseHole.lineTo(mm(x), -mm(y))));
    houseHole.closePath();
    rimShape.holes.push(houseHole);

    const rimGeo = new THREE.ShapeGeometry(rimShape);
    rimGeo.rotateX(-Math.PI / 2);
    rimGeo.translate(0, -0.052, 0);
    assignFloorPlanarUv2(rimGeo, new THREE.Matrix4(), floorDomain);
    const rimMesh = new THREE.Mesh(rimGeo);
    const rimWorldGeo = extractFilteredWorldGeometry(rimMesh, THREE, ({ worldN }) => worldN.y > 0.5);
    if (rimWorldGeo) floorGeos.push(rimWorldGeo);

    const mergedFloorGeo = mergeNonIndexedGeos(floorGeos, THREE);
    const floorBakeMat = new THREE.MeshStandardMaterial({
      name: 'BakeMat_Floor_WoodStone',
      color: 0xa68e76,
      roughness: 0.62,
      metalness: 0.02,
    });
    const bakeFloorMesh = new THREE.Mesh(mergedFloorGeo, floorBakeMat);
    bakeFloorMesh.name = 'BakeTarget_Floor';
    exportScene.add(bakeFloorMesh);

    // 2. BakeTarget_Walls: vertical wall faces with exact wall-atlas TEXCOORD_1 + Occluder_Architecture_Extras (caps/jambs/frames/doors, NO window glass!)
    const wallBakeGeos = [];
    const archExtraGeos = [...floorExtraGeos];
    const glassMatRef = materials.get('glass');
    const wallMatRef = materials.get('wall');

    const wallsGroup = arch.group.getObjectByName('walls_group');
    wallsGroup.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry || !obj.visible) return;
      // Skip invisible parent groups (cutGroup is hidden because wallMode='full')
      let p = obj.parent;
      while (p) { if (!p.visible) return; p = p.parent; }
      // Skip window glazing panes so sunlight enters unobstructed during Cycles daylight bake!
      if (obj.material === glassMatRef || obj.material?.transparent) return;

      if (obj.material === wallMatRef && obj.geometry.getAttribute('uv1')) {
        const vertWallGeo = extractFilteredWorldGeometry(obj, THREE, ({ i0, i1, i2, uv1Attr }) => {
          const u0 = uv1Attr.getX(i0), v0 = uv1Attr.getY(i0);
          const u1 = uv1Attr.getX(i1), v1 = uv1Attr.getY(i1);
          const u2 = uv1Attr.getX(i2), v2 = uv1Attr.getY(i2);
          return u0 > 0.002 && v0 > 0.002 && u1 > 0.002 && v1 > 0.002 && u2 > 0.002 && v2 > 0.002;
        });
        if (vertWallGeo) wallBakeGeos.push(vertWallGeo);
        const capJambGeo = extractFilteredWorldGeometry(obj, THREE, ({ i0, i1, i2, uv1Attr }) => {
          const u0 = uv1Attr.getX(i0), v0 = uv1Attr.getY(i0);
          const u1 = uv1Attr.getX(i1), v1 = uv1Attr.getY(i1);
          const u2 = uv1Attr.getX(i2), v2 = uv1Attr.getY(i2);
          return !(u0 > 0.002 && v0 > 0.002 && u1 > 0.002 && v1 > 0.002 && u2 > 0.002 && v2 > 0.002);
        });
        if (capJambGeo) archExtraGeos.push(capJambGeo);
      } else {
        const extraGeo = extractFilteredWorldGeometry(obj, THREE);
        if (extraGeo) archExtraGeos.push(extraGeo);
      }
    });

    const mergedWallsGeo = mergeNonIndexedGeos(wallBakeGeos, THREE);
    const wallBakeMat = new THREE.MeshStandardMaterial({
      name: 'BakeMat_Walls_MicroCement',
      color: 0xd0c6b8,
      roughness: 0.86,
      metalness: 0.02,
    });
    const bakeWallsMesh = new THREE.Mesh(mergedWallsGeo, wallBakeMat);
    bakeWallsMesh.name = 'BakeTarget_Walls';
    exportScene.add(bakeWallsMesh);

    // Add pedestal lower body as occluder so light never leaks upward from underneath
    const pedDeckSolid = new THREE.Mesh(new THREE.BoxGeometry(deckHalfW * 2, 0.32, deckHalfD * 2));
    pedDeckSolid.position.set(cx, -0.22, cz);
    const pedSolidGeo = extractFilteredWorldGeometry(pedDeckSolid, THREE);
    if (pedSolidGeo) archExtraGeos.push(pedSolidGeo);

    const mergedArchExtraGeo = mergeNonIndexedGeos(archExtraGeos, THREE, false);
    if (mergedArchExtraGeo) {
      const extraMesh = new THREE.Mesh(
        mergedArchExtraGeo,
        new THREE.MeshStandardMaterial({ name: 'OccluderMat_Architecture', color: 0x6b645c, roughness: 0.78, metalness: 0.08 })
      );
      extraMesh.name = 'Occluder_Architecture_Extras';
      exportScene.add(extraMesh);
    }

    // 3. Occluder_Furniture_All: real Batch 1-7 Draco GLB meshes + procedural fallbacks at EXACT runtime transforms!
    const glbRawCache = new Map();
    setGlbLoadHandlerForTest(async (url) => {
      if (glbRawCache.has(url)) return glbRawCache.get(url).clone(true);
      const diskPath = url.startsWith('/models/blender-pack/')
        ? path.join(REPO_ROOT, 'public', url.replace(/^\/+/, ''))
        : path.join(TWIN3D_ROOT, 'public', url.replace(/^\.\//, ''));
      const decoded = decodeGlbToThreeGroup(diskPath, THREE, draco, MeshoptDecoder);
      glbRawCache.set(url, decoded);
      return decoded.clone(true);
    });

    const furnitureRoot = new THREE.Group();
    furnitureRoot.name = 'Occluder_Furniture_All';
    let glbLoadedCount = 0;
    let proceduralCount = 0;
    let skippedRugCount = 0;

    for (const resolved of compiled.resolvedItems) {
      const assetId = resolved.asset.id;
      if (assetId === 'rug_rect' || assetId === 'rug_round') {
        skippedRugCount++;
        continue;
      }
      if (SKIP_OCCLUDER_IDS.has(assetId)) continue;
      const mapping = GLB_ASSET_OVERRIDES[assetId];
      let model = null;
      if (mapping) {
        try {
          model = await loadNormalizedGlbAsset(
            mapping,
            resolved.size,
            resolved.asset.pivotY,
            resolved.asset.pivotZ,
            materials,
            { assetId, itemParams: resolved.spec.params }
          );
          glbLoadedCount++;
        } catch (err) {
          console.warn(`[export] fallback procedural for ${resolved.spec.id} (${assetId}):`, err.message);
        }
      }
      if (!model) {
        model = resolved.asset.build({
          size: resolved.size,
          materials,
          showEdges: false,
          params: resolved.spec.params,
        });
        proceduralCount++;
      }

      const holder = new THREE.Group();
      holder.name = `item_${resolved.spec.id}_${assetId}`;
      holder.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      holder.rotation.y = resolved.rotationRad;
      holder.add(model);
      holder.updateMatrixWorld(true);

      const bounceHex = ASSET_DIFFUSE_BOUNCE_HEX[assetId] ?? 0x9b9287;
      const geos = [];
      holder.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry) return;
        // Skip transparent glass panels (e.g., shower_enclosure glass) so bath light isn't blocked
        if (obj.material === glassMatRef || (obj.material && obj.material.transparent && obj.material.opacity < 0.5)) return;
        const g = extractFilteredWorldGeometry(obj, THREE, null, false);
        if (g) geos.push(g);
      });
      const mergedItemGeo = mergeNonIndexedGeos(geos, THREE, false);
      if (mergedItemGeo) {
        const itemMesh = new THREE.Mesh(
          mergedItemGeo,
          new THREE.MeshStandardMaterial({
            name: `OccMat_${assetId}`,
            color: bounceHex,
            roughness: 0.72,
            metalness: 0.05,
          })
        );
        itemMesh.name = `Occ_${resolved.spec.id}`;
        furnitureRoot.add(itemMesh);
      }
    }
    exportScene.add(furnitureRoot);

    // Export binary GLB
    const exporter = new GLTFExporter();
    const glbArrayBuf = await exporter.parseAsync(exportScene, { binary: true });
    const glbBuf = Buffer.from(glbArrayBuf);
    const glbFileName = `${TARGET_PLAN_ID}_bake_scene.glb`;
    const glbPath = path.join(OUT_DIR, glbFileName);
    fs.writeFileSync(glbPath, glbBuf);

    // Self-check exported GLB header for TEXCOORD_1 on both BakeTarget nodes
    const jsonLen = glbBuf.readUInt32LE(12);
    const gltfJson = JSON.parse(glbBuf.subarray(20, 20 + jsonLen).toString('utf8'));
    const findNodeMeshJson = (name) => {
      const node = (gltfJson.nodes || []).find((n) => n.name === name);
      return node && typeof node.mesh === 'number' ? gltfJson.meshes[node.mesh] : null;
    };
    const floorJson = findNodeMeshJson('BakeTarget_Floor');
    const wallsJson = findNodeMeshJson('BakeTarget_Walls');
    if (!floorJson?.primitives?.[0]?.attributes?.TEXCOORD_1) throw new Error('BakeTarget_Floor missing TEXCOORD_1 in exported GLB!');
    if (!wallsJson?.primitives?.[0]?.attributes?.TEXCOORD_1) throw new Error('BakeTarget_Walls missing TEXCOORD_1 in exported GLB!');

    // 4. Build bake_manifest.json with exact solar rig, room downlights, architectural strips, and UV2 specs
    const solarDay = computePhysicalSolarLighting(13.2, 'clear');
    const solarNight = computePhysicalSolarLighting(22.0, 'clear');

    // Issue #733 / #739: Soft ambient ceiling bounce (reduced ~78% so narrow-beam architectural spotlights drive crisp chiaroscuro & contact shadows)
    const roomDownlights = compiled.roomMetrics.map((rm) => {
      const room = compiled.spec.rooms.find((r) => r.id === rm.id);
      const isWet = Boolean(room?.isWetArea || room?.type === 'bathroom' || room?.type === 'kitchen' || room?.type === 'laundry' || room?.type === 'utility');
      const isGarage = room?.type === 'garage';
      const isOutdoor = room?.type === 'terrace' || room?.type === 'porch';
      const isPrimary = room?.type === 'living' || room?.type === 'living_dining' || room?.type === 'dining' || room?.type === 'master_bedroom';
      const threePos = [mm(rm.centroidMm[0]), mm(rm.ceilingHeightMm) - 0.16, mm(rm.centroidMm[1])];
      const kelvin = isGarage ? 4000 : isWet ? 3800 : room?.type === 'study' ? 3500 : isOutdoor ? 2800 : 2950;
      const watts = isOutdoor
        ? Number(Math.max(4.0, Math.min(7.5, rm.areaSqm * 0.22)).toFixed(1))
        : isGarage
          ? Number(Math.min(18.0, Math.max(8.0, rm.areaSqm * 0.34)).toFixed(1))
          : Number((Math.max(3.5, Math.min(48.0, rm.areaSqm * (isPrimary ? 0.72 : 0.68)))).toFixed(1));
      const sizeM = Number(Math.min(1.35, Math.max(0.5, Math.sqrt(rm.areaSqm) * 0.24)).toFixed(2));
      return {
        roomId: rm.id,
        roomName: rm.name,
        roomType: rm.type,
        areaSqm: rm.areaSqm,
        floorRole: resolveRoomFloorRole(room),
        floorElevationM: mm(room?.floorElevationMm ?? 0),
        ceilingHeightM: mm(rm.ceilingHeightMm),
        threePos: threePos.map((v) => Number(v.toFixed(4))),
        blenderPos: threeToBlenderPos(threePos),
        kelvin,
        colorRgb: kelvin >= 3900 ? [0.97, 0.96, 0.92] : kelvin >= 3700 ? [1.0, 0.94, 0.85] : kelvin >= 3400 ? [1.0, 0.89, 0.74] : [1.0, 0.82, 0.58],
        watts,
        areaSizeM: sizeM,
        polygonThreeM: (room?.polygon || []).map(([x, y]) => [Number(mm(x).toFixed(4)), Number(mm(y).toFixed(4))]),
        uvBounds: {
          center: computeFloorLightmapUv(mm(rm.centroidMm[0]), mm(rm.centroidMm[1]), floorDomain),
        },
      };
    });

    const rawSpotlights = isVilla180
      ? [
          // Outdoor Terrace (villa_terrace, open sky: warm resort dining + lounge + olive tree accent + facade wash scallops)
          { id: 'spot_terrace_facade_w', roomId: 'villa_terrace', role: 'wall_wash', threePos: [9.75, 2.55, 4.02], threeTarget: [9.75, 1.05, 4.38], spotSizeDeg: 40, spotBlend: 0.62, radiusM: 0.05, kelvin: 2800, watts: 56 },
          { id: 'spot_terrace_facade_e', roomId: 'villa_terrace', role: 'wall_wash', threePos: [13.45, 2.55, 4.02], threeTarget: [13.45, 1.05, 4.38], spotSizeDeg: 40, spotBlend: 0.62, radiusM: 0.05, kelvin: 2800, watts: 56 },
          { id: 'spot_terrace_dining', roomId: 'villa_terrace', role: 'focal_downlight', threePos: [10.85, 2.85, 2.65], threeTarget: [10.85, 0.0, 2.65], spotSizeDeg: 46, spotBlend: 0.60, radiusM: 0.06, kelvin: 2750, watts: 105 },
          { id: 'spot_terrace_lounge', roomId: 'villa_terrace', role: 'focal_downlight', threePos: [13.55, 2.75, 2.55], threeTarget: [13.75, 0.2, 2.55], spotSizeDeg: 46, spotBlend: 0.62, radiusM: 0.06, kelvin: 2750, watts: 82 },
          { id: 'spot_terrace_tree_accent', roomId: 'villa_terrace', role: 'art_accent', threePos: [8.85, 2.72, 1.65], threeTarget: [8.42, 0.45, 0.88], spotSizeDeg: 42, spotBlend: 0.58, radiusM: 0.05, kelvin: 2800, watts: 74 },
          { id: 'spot_terrace_lounger', roomId: 'villa_terrace', role: 'focal_downlight', threePos: [8.50, 2.68, 2.92], threeTarget: [8.50, 0.1, 2.92], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.055, kelvin: 2750, watts: 62 },
          // Great Room Living Rug + L-Sofa + Coffee Table (crisp soft contact shadows across woven rug!)
          { id: 'spot_living_coffee_hero', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [12.05, 2.68, 7.62], threeTarget: [11.95, 0.0, 7.62], spotSizeDeg: 34, spotBlend: 0.56, radiusM: 0.048, kelvin: 2900, watts: 135 },
          { id: 'spot_living_sofa_n', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [13.65, 2.68, 6.70], threeTarget: [14.20, 0.25, 6.70], spotSizeDeg: 38, spotBlend: 0.62, radiusM: 0.055, kelvin: 2800, watts: 78 },
          { id: 'spot_living_sofa_s', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [13.65, 2.68, 8.60], threeTarget: [14.20, 0.25, 8.60], spotSizeDeg: 38, spotBlend: 0.62, radiusM: 0.055, kelvin: 2800, watts: 78 },
          // Dining 6-seat slab table twin pins + East pier wall scallops
          { id: 'spot_dining_n', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [13.10, 2.68, 12.05], threeTarget: [13.10, 0.0, 12.05], spotSizeDeg: 34, spotBlend: 0.56, radiusM: 0.05, kelvin: 2900, watts: 92 },
          { id: 'spot_dining_s', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [13.10, 2.68, 13.15], threeTarget: [13.10, 0.0, 13.15], spotSizeDeg: 34, spotBlend: 0.56, radiusM: 0.05, kelvin: 2900, watts: 92 },
          { id: 'spot_dining_wall_scallop_mid', roomId: 'villa_living_dining', role: 'wall_wash', threePos: [14.70, 2.66, 10.65], threeTarget: [15.08, 1.42, 10.65], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 56 },
          { id: 'spot_dining_wall_scallop_s', roomId: 'villa_living_dining', role: 'wall_wash', threePos: [14.70, 2.66, 15.10], threeTarget: [15.08, 1.42, 15.10], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 52 },
          // Kitchen work zone task spots
          { id: 'spot_kitchen_w', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [11.05, 2.66, 14.55], threeTarget: [10.60, 0.85, 14.55], spotSizeDeg: 44, spotBlend: 0.62, radiusM: 0.055, kelvin: 3600, watts: 66 },
          { id: 'spot_kitchen_s', roomId: 'villa_living_dining', role: 'focal_downlight', threePos: [12.60, 2.66, 15.65], threeTarget: [12.60, 0.85, 16.05], spotSizeDeg: 44, spotBlend: 0.62, radiusM: 0.055, kelvin: 3600, watts: 68 },
          // Grand Hallway (villa_hall) signature gallery IES wall scallops + TV feature wall back graze
          { id: 'spot_hall_scallop_n', roomId: 'villa_hall', role: 'wall_wash', threePos: [7.72, 2.66, 5.65], threeTarget: [7.30, 1.42, 5.65], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 52 },
          { id: 'spot_hall_scallop_mid', roomId: 'villa_hall', role: 'wall_wash', threePos: [7.72, 2.66, 8.85], threeTarget: [7.30, 1.42, 8.85], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 52 },
          { id: 'spot_hall_scallop_s', roomId: 'villa_hall', role: 'wall_wash', threePos: [7.72, 2.66, 10.75], threeTarget: [7.30, 1.42, 10.75], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 52 },
          { id: 'spot_hall_tv_back', roomId: 'villa_hall', role: 'wall_wash', threePos: [8.88, 2.66, 7.52], threeTarget: [9.35, 1.32, 7.52], spotSizeDeg: 38, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 48 },
          // Entry & Porch
          { id: 'spot_entry_center', roomId: 'villa_entry', role: 'focal_downlight', threePos: [8.65, 2.68, 14.54], threeTarget: [8.65, 0.0, 14.54], spotSizeDeg: 44, spotBlend: 0.62, radiusM: 0.055, kelvin: 3000, watts: 72 },
          { id: 'spot_entry_cabinet_wash', roomId: 'villa_entry', role: 'wall_wash', threePos: [9.48, 2.66, 14.54], threeTarget: [9.95, 1.35, 14.54], spotSizeDeg: 38, spotBlend: 0.60, radiusM: 0.045, kelvin: 2950, watts: 48 },
          { id: 'spot_porch_entry', roomId: 'villa_porch', role: 'focal_downlight', threePos: [8.65, 2.66, 17.65], threeTarget: [8.65, 0.0, 17.65], spotSizeDeg: 48, spotBlend: 0.64, radiusM: 0.055, kelvin: 2850, watts: 72 },
          // Master Suite + Bedrooms + Closet + Corridor
          { id: 'spot_master_bed_n', roomId: 'villa_master_bed', role: 'focal_downlight', threePos: [0.85, 2.66, 1.15], threeTarget: [0.65, 0.45, 1.15], spotSizeDeg: 30, spotBlend: 0.58, radiusM: 0.045, kelvin: 2700, watts: 48 },
          { id: 'spot_master_bed_s', roomId: 'villa_master_bed', role: 'focal_downlight', threePos: [0.85, 2.66, 3.35], threeTarget: [0.65, 0.45, 3.35], spotSizeDeg: 30, spotBlend: 0.58, radiusM: 0.045, kelvin: 2700, watts: 48 },
          { id: 'spot_master_center', roomId: 'villa_master_bed', role: 'focal_downlight', threePos: [2.55, 2.68, 2.35], threeTarget: [2.35, 0.0, 2.35], spotSizeDeg: 42, spotBlend: 0.64, radiusM: 0.055, kelvin: 2800, watts: 64 },
          { id: 'spot_master_desk', roomId: 'villa_master_bed', role: 'focal_downlight', threePos: [0.85, 2.66, 4.75], threeTarget: [0.55, 0.75, 4.75], spotSizeDeg: 34, spotBlend: 0.58, radiusM: 0.045, kelvin: 3300, watts: 44 },
          { id: 'spot_bedn_center', roomId: 'villa_bed_north', role: 'focal_downlight', threePos: [5.55, 2.66, 1.95], threeTarget: [5.65, 0.15, 1.95], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.055, kelvin: 2850, watts: 62 },
          { id: 'spot_beds_center', roomId: 'villa_bed_south', role: 'focal_downlight', threePos: [2.05, 2.66, 7.80], threeTarget: [2.05, 0.15, 7.80], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.055, kelvin: 2850, watts: 62 },
          { id: 'spot_closet', roomId: 'villa_closet', role: 'focal_downlight', threePos: [6.20, 2.66, 5.20], threeTarget: [6.45, 0.4, 5.20], spotSizeDeg: 46, spotBlend: 0.62, radiusM: 0.055, kelvin: 3000, watts: 46 },
          { id: 'spot_corridor_n', roomId: 'villa_corridor', role: 'focal_downlight', threePos: [4.55, 2.66, 5.15], threeTarget: [4.55, 0.0, 5.15], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.05, kelvin: 2950, watts: 38 },
          { id: 'spot_corridor_s', roomId: 'villa_corridor', role: 'focal_downlight', threePos: [5.65, 2.66, 7.25], threeTarget: [5.65, 0.0, 7.25], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.05, kelvin: 2950, watts: 38 },
          // Master Bath (Bathtub + Double Vanity), Guest Bath, Laundry, Utility
          { id: 'spot_mbath_tub', roomId: 'villa_master_bath', role: 'focal_downlight', threePos: [5.05, 2.32, 11.20], threeTarget: [5.15, 0.35, 11.30], spotSizeDeg: 46, spotBlend: 0.64, radiusM: 0.055, kelvin: 3000, watts: 52 },
          { id: 'spot_mbath_vanity', roomId: 'villa_master_bath', role: 'focal_downlight', threePos: [3.75, 2.32, 11.55], threeTarget: [3.75, 0.85, 12.10], spotSizeDeg: 46, spotBlend: 0.62, radiusM: 0.055, kelvin: 3800, watts: 50 },
          { id: 'spot_gbath', roomId: 'villa_guest_bath', role: 'focal_downlight', threePos: [6.52, 2.32, 11.35], threeTarget: [6.52, 0.4, 11.35], spotSizeDeg: 50, spotBlend: 0.65, radiusM: 0.055, kelvin: 3800, watts: 40 },
          { id: 'spot_laundry', roomId: 'villa_laundry', role: 'focal_downlight', threePos: [6.30, 2.32, 9.15], threeTarget: [6.30, 0.4, 9.15], spotSizeDeg: 50, spotBlend: 0.65, radiusM: 0.055, kelvin: 3800, watts: 40 },
          { id: 'spot_utility', roomId: 'villa_utility', role: 'focal_downlight', threePos: [1.45, 2.32, 11.05], threeTarget: [1.45, 0.4, 11.05], spotSizeDeg: 52, spotBlend: 0.65, radiusM: 0.055, kelvin: 3800, watts: 42 },
          // Double-Bay EV Garage (4 automotive showroom 4000K spots carving crisp Tesla Model 3 underbody shadows!)
          { id: 'spot_garage_bay1_n', roomId: 'villa_garage', role: 'focal_downlight', threePos: [2.05, 2.68, 14.65], threeTarget: [2.05, 0.0, 14.65], spotSizeDeg: 50, spotBlend: 0.60, radiusM: 0.06, kelvin: 4000, watts: 92 },
          { id: 'spot_garage_bay1_s', roomId: 'villa_garage', role: 'focal_downlight', threePos: [2.05, 2.68, 17.25], threeTarget: [2.05, 0.0, 17.25], spotSizeDeg: 50, spotBlend: 0.60, radiusM: 0.06, kelvin: 4000, watts: 92 },
          { id: 'spot_garage_bay2_n', roomId: 'villa_garage', role: 'focal_downlight', threePos: [5.15, 2.68, 14.65], threeTarget: [5.15, 0.0, 14.65], spotSizeDeg: 50, spotBlend: 0.60, radiusM: 0.06, kelvin: 4000, watts: 92 },
          { id: 'spot_garage_bay2_s', roomId: 'villa_garage', role: 'focal_downlight', threePos: [5.15, 2.68, 17.25], threeTarget: [5.15, 0.0, 17.25], spotSizeDeg: 50, spotBlend: 0.60, radiusM: 0.06, kelvin: 4000, watts: 92 },
        ]
      : [
          // Living room north gallery wall scallops (W_MASTER_S inner face z=3.675, Morandi painting centered at [8.22, 1.56, 3.69])
          { id: 'spot_living_wall_scallop_w', roomId: 'living_room', role: 'wall_wash', threePos: [7.32, 2.66, 4.02], threeTarget: [7.32, 1.42, 3.68], spotSizeDeg: 38, spotBlend: 0.62, radiusM: 0.045, kelvin: 2900, watts: 46 },
          { id: 'spot_living_art_hero', roomId: 'living_room', role: 'art_accent', threePos: [8.22, 2.66, 4.02], threeTarget: [8.22, 1.52, 3.68], spotSizeDeg: 32, spotBlend: 0.55, radiusM: 0.042, kelvin: 2950, watts: 68 },
          { id: 'spot_living_wall_scallop_e', roomId: 'living_room', role: 'wall_wash', threePos: [9.18, 2.66, 4.02], threeTarget: [9.18, 1.42, 3.68], spotSizeDeg: 38, spotBlend: 0.62, radiusM: 0.045, kelvin: 2900, watts: 46 },
          { id: 'spot_living_wall_scallop_far_e', roomId: 'living_room', role: 'wall_wash', threePos: [10.02, 2.66, 4.02], threeTarget: [10.02, 1.42, 3.68], spotSizeDeg: 38, spotBlend: 0.62, radiusM: 0.045, kelvin: 2900, watts: 40 },
          // Living room round rug + curved sofa + coffee table hero focal pools (cast crisp Cycles contact shadows onto round rug!)
          { id: 'spot_living_coffee_hero', roomId: 'living_room', role: 'focal_downlight', threePos: [8.32, 2.68, 5.55], threeTarget: [8.32, 0.0, 5.62], spotSizeDeg: 32, spotBlend: 0.56, radiusM: 0.045, kelvin: 2900, watts: 120 },
          { id: 'spot_living_sofa_graze', roomId: 'living_room', role: 'focal_downlight', threePos: [9.28, 2.68, 4.68], threeTarget: [9.25, 0.35, 4.30], spotSizeDeg: 34, spotBlend: 0.62, radiusM: 0.055, kelvin: 2800, watts: 64 },
          { id: 'spot_living_lounge_w', roomId: 'living_room', role: 'focal_downlight', threePos: [7.18, 2.68, 5.22], threeTarget: [7.12, 0.25, 5.15], spotSizeDeg: 34, spotBlend: 0.62, radiusM: 0.055, kelvin: 2850, watts: 52 },
          // Dining room table focus + gallery wall scallop west of D_MASTER
          { id: 'spot_dining_table_w', roomId: 'dining_room', role: 'focal_downlight', threePos: [4.45, 2.68, 5.05], threeTarget: [4.45, 0.0, 5.05], spotSizeDeg: 34, spotBlend: 0.56, radiusM: 0.05, kelvin: 2900, watts: 76 },
          { id: 'spot_dining_table_e', roomId: 'dining_room', role: 'focal_downlight', threePos: [5.85, 2.68, 5.05], threeTarget: [5.85, 0.0, 5.05], spotSizeDeg: 34, spotBlend: 0.56, radiusM: 0.05, kelvin: 2900, watts: 80 },
          { id: 'spot_dining_wall_scallop', roomId: 'dining_room', role: 'wall_wash', threePos: [5.22, 2.66, 4.02], threeTarget: [5.22, 1.42, 3.68], spotSizeDeg: 36, spotBlend: 0.60, radiusM: 0.045, kelvin: 2900, watts: 42 },
          // Master bedroom intimate bedside pins + foot-of-bed rug grazing + closet wash
          { id: 'spot_master_bedside_w', roomId: 'master_bedroom', role: 'focal_downlight', threePos: [7.35, 2.66, 0.68], threeTarget: [7.35, 0.45, 0.52], spotSizeDeg: 28, spotBlend: 0.58, radiusM: 0.045, kelvin: 2700, watts: 46 },
          { id: 'spot_master_bedside_e', roomId: 'master_bedroom', role: 'focal_downlight', threePos: [10.00, 2.66, 0.68], threeTarget: [10.00, 0.45, 0.52], spotSizeDeg: 28, spotBlend: 0.58, radiusM: 0.045, kelvin: 2700, watts: 46 },
          { id: 'spot_master_foot_rug', roomId: 'master_bedroom', role: 'focal_downlight', threePos: [8.68, 2.68, 2.52], threeTarget: [8.68, 0.0, 2.15], spotSizeDeg: 40, spotBlend: 0.64, radiusM: 0.055, kelvin: 2800, watts: 58 },
          { id: 'spot_master_closet', roomId: 'master_bedroom', role: 'focal_downlight', threePos: [6.00, 2.66, 2.82], threeTarget: [5.85, 0.4, 2.85], spotSizeDeg: 42, spotBlend: 0.62, radiusM: 0.055, kelvin: 3000, watts: 38 },
          // Entrance museum pin-spot on ceramic vase + gallery wall artwork scallop
          { id: 'spot_entry_pedestal_pin', roomId: 'entrance_art', role: 'art_accent', threePos: [5.12, 2.68, 8.38], threeTarget: [5.12, 0.55, 8.45], spotSizeDeg: 24, spotBlend: 0.52, radiusM: 0.04, kelvin: 3000, watts: 72 },
          { id: 'spot_entry_art_wall', roomId: 'entrance_art', role: 'wall_wash', threePos: [6.48, 2.66, 8.22], threeTarget: [6.86, 1.48, 8.22], spotSizeDeg: 34, spotBlend: 0.58, radiusM: 0.045, kelvin: 2950, watts: 48 },
          { id: 'spot_entry_door', roomId: 'entrance_art', role: 'focal_downlight', threePos: [4.25, 2.68, 8.10], threeTarget: [4.25, 0.0, 8.10], spotSizeDeg: 42, spotBlend: 0.64, radiusM: 0.055, kelvin: 3000, watts: 36 },
          // Multifunction study twin desk spotlights + raised floor pool
          { id: 'spot_study_desk_w', roomId: 'multifunction_room', role: 'focal_downlight', threePos: [7.95, 2.66, 7.82], threeTarget: [7.95, 0.75, 7.62], spotSizeDeg: 32, spotBlend: 0.56, radiusM: 0.048, kelvin: 3400, watts: 58 },
          { id: 'spot_study_desk_e', roomId: 'multifunction_room', role: 'focal_downlight', threePos: [9.15, 2.66, 7.82], threeTarget: [9.15, 0.75, 7.62], spotSizeDeg: 32, spotBlend: 0.56, radiusM: 0.048, kelvin: 3400, watts: 58 },
          { id: 'spot_study_floor', roomId: 'multifunction_room', role: 'focal_downlight', threePos: [8.80, 2.68, 9.25], threeTarget: [8.80, 0.15, 9.25], spotSizeDeg: 42, spotBlend: 0.65, radiusM: 0.055, kelvin: 3200, watts: 42 },
          // Kitchen twin task spots (ceiling 2.40m)
          { id: 'spot_kitchen_n', roomId: 'kitchen', role: 'focal_downlight', threePos: [1.55, 2.28, 4.45], threeTarget: [1.55, 0.85, 4.10], spotSizeDeg: 46, spotBlend: 0.62, radiusM: 0.055, kelvin: 3800, watts: 46 },
          { id: 'spot_kitchen_s', roomId: 'kitchen', role: 'focal_downlight', threePos: [1.65, 2.28, 5.95], threeTarget: [1.65, 0.85, 6.20], spotSizeDeg: 46, spotBlend: 0.62, radiusM: 0.055, kelvin: 3800, watts: 48 },
          // Bedroom 2 bed/rug spot + desk spot
          { id: 'spot_bed2_center', roomId: 'bedroom_2', role: 'focal_downlight', threePos: [1.75, 2.66, 1.92], threeTarget: [1.75, 0.15, 1.92], spotSizeDeg: 44, spotBlend: 0.64, radiusM: 0.055, kelvin: 2900, watts: 58 },
          { id: 'spot_bed2_desk', roomId: 'bedroom_2', role: 'focal_downlight', threePos: [0.85, 2.66, 2.70], threeTarget: [0.55, 0.75, 2.65], spotSizeDeg: 34, spotBlend: 0.58, radiusM: 0.045, kelvin: 3300, watts: 36 },
          // Baths & homemaking
          { id: 'spot_pbath', roomId: 'public_bath', role: 'focal_downlight', threePos: [3.98, 2.28, 1.45], threeTarget: [3.98, 0.4, 1.45], spotSizeDeg: 50, spotBlend: 0.65, radiusM: 0.055, kelvin: 3800, watts: 38 },
          { id: 'spot_mbath', roomId: 'master_bath', role: 'focal_downlight', threePos: [5.75, 2.28, 1.15], threeTarget: [5.75, 0.4, 1.15], spotSizeDeg: 50, spotBlend: 0.65, radiusM: 0.055, kelvin: 3800, watts: 42 },
          { id: 'spot_homemaking', roomId: 'homemaking_cloak', role: 'focal_downlight', threePos: [1.95, 2.28, 7.65], threeTarget: [1.95, 0.4, 7.65], spotSizeDeg: 52, spotBlend: 0.65, radiusM: 0.055, kelvin: 3600, watts: 38 },
        ];

    const spotlights = rawSpotlights.map((s) => ({
      ...s,
      blenderPos: threeToBlenderPos(s.threePos),
      blenderTarget: threeToBlenderPos(s.threeTarget),
      colorRgb: s.kelvin >= 3900 ? [0.97, 0.96, 0.92] : s.kelvin >= 3700 ? [1.0, 0.94, 0.85] : s.kelvin >= 3300 ? [1.0, 0.89, 0.74] : s.kelvin >= 2900 ? [1.0, 0.82, 0.58] : [1.0, 0.76, 0.48],
    }));

    // Architectural warm accent strips positioned cleanly clear of walls/TV/wardrobes
    const rawAccentStrips = isVilla180
      ? [
          { id: 'tv_backdrop_villa', roomId: 'villa_living_dining', threeStart: [9.68, 1.28, 6.45], threeEnd: [9.68, 1.28, 8.60], kelvin: 2850, watts: 22 },
          { id: 'cove_living_east', roomId: 'villa_living_dining', threeStart: [14.88, 2.52, 5.20], threeEnd: [14.88, 2.52, 11.40], kelvin: 2950, watts: 20 },
          { id: 'cove_terrace_eave', roomId: 'villa_terrace', threeStart: [7.75, 2.50, 4.18], threeEnd: [14.85, 2.50, 4.18], kelvin: 2800, watts: 20 },
          { id: 'master_headboard_villa', roomId: 'villa_master_bed', threeStart: [0.34, 1.42, 1.35], threeEnd: [0.34, 1.42, 3.15], kelvin: 2700, watts: 20 },
          { id: 'master_wardrobe_villa', roomId: 'villa_master_bed', threeStart: [0.90, 1.85, 5.30], threeEnd: [2.90, 1.85, 5.30], kelvin: 2950, watts: 14 },
          { id: 'bedn_headboard_villa', roomId: 'villa_bed_north', threeStart: [7.06, 1.20, 1.15], threeEnd: [7.06, 1.20, 2.75], kelvin: 2800, watts: 14 },
          { id: 'beds_headboard_villa', roomId: 'villa_bed_south', threeStart: [1.25, 1.20, 9.26], threeEnd: [2.85, 1.20, 9.26], kelvin: 2800, watts: 14 },
          { id: 'kitchen_counter_wash', roomId: 'villa_living_dining', threeStart: [10.65, 1.42, 15.85], threeEnd: [14.55, 1.42, 15.85], kelvin: 3500, watts: 16 },
        ]
      : [
          { id: 'cove_living_north', roomId: 'living_room', threeStart: [6.85, 2.52, 3.80], threeEnd: [10.45, 2.52, 3.80], kelvin: 2950, watts: 18 },
          { id: 'cove_dining_north', roomId: 'dining_room', threeStart: [4.85, 2.52, 3.80], threeEnd: [6.65, 2.52, 3.80], kelvin: 2950, watts: 14 },
          { id: 'tv_backdrop_living', roomId: 'living_room', threeStart: [7.25, 1.35, 6.94], threeEnd: [9.75, 1.35, 6.94], kelvin: 2850, watts: 20 },
          { id: 'master_headboard_glow', roomId: 'master_bedroom', threeStart: [7.65, 1.42, 0.30], threeEnd: [9.70, 1.42, 0.30], kelvin: 2700, watts: 22 },
          { id: 'master_wardrobe_wash', roomId: 'master_bedroom', threeStart: [7.10, 1.85, 2.84], threeEnd: [10.20, 1.85, 2.84], kelvin: 2950, watts: 16 },
          { id: 'bed2_headboard_glow', roomId: 'bedroom_2', threeStart: [0.35, 1.15, 0.30], threeEnd: [1.75, 1.15, 0.30], kelvin: 2800, watts: 14 },
          { id: 'multi_desk_wash', roomId: 'multifunction_room', threeStart: [7.30, 1.65, 7.38], threeEnd: [9.70, 1.65, 7.38], kelvin: 3400, watts: 14 },
        ];

    const accentStrips = rawAccentStrips.map((s) => ({
      ...s,
      blenderStart: threeToBlenderPos(s.threeStart),
      blenderEnd: threeToBlenderPos(s.threeEnd),
      colorRgb: s.kelvin <= 2850 ? [1.0, 0.78, 0.50] : s.kelvin <= 3100 ? [1.0, 0.83, 0.58] : [1.0, 0.90, 0.74],
    }));

    const manifest = {
      schemaVersion: 2,
      issue: isVilla180 ? 739 : 733,
      planId: TARGET_PLAN_ID,
      generatedAt: new Date().toISOString(),
      glbFile: glbFileName,
      glbBytes: glbBuf.length,
      stats: {
        floorTriangles: mergedFloorGeo.getAttribute('position').count / 3,
        wallTriangles: mergedWallsGeo.getAttribute('position').count / 3,
        furnitureGlbOccluders: glbLoadedCount,
        furnitureProceduralOccluders: proceduralCount,
        skippedRugOccluders: skippedRugCount,
        spotlightCount: spotlights.length,
        wallAtlasRectCount: wallAtlas.rects.length,
        wallAtlasPxPerMeter: wallAtlas.pxPerMeter,
      },
      coordinateSystem: {
        source: 'Three.js / glTF 2.0 right-handed Y-up (+X East, +Y Up, +Z South)',
        blenderOnGltfImport: 'Z-up (X_bl = X_three, Y_bl = -Z_three, Z_bl = Y_three)',
      },
      uvConvention: {
        bakeUvAttribute: 'TEXCOORD_1',
        blenderUvLayerIndex: 1,
        flipY: false,
        note: 'Blender glTF importer maps glTF v_gltf -> v_blender = 1 - v_gltf; baking to image saves row 0 at top; Three.js loads WebP with flipY=false so texel coordinates match 1:1. Rug meshes are excluded from Occluder_Furniture_All so BakeTarget_Floor cleanly captures furniture soft shadows across rug footprints with zero UV2 overlap.',
      },
      encoding: {
        irradianceScale: LIGHTMAP_IRRADIANCE_SCALE,
        cyclesDiffusePass: {
          type: 'DIFFUSE',
          use_pass_direct: true,
          use_pass_indirect: true,
          use_pass_color: false,
          postScaleBeforeSrgbEncode: 1 / LIGHTMAP_IRRADIANCE_SCALE,
          note: 'Bake pure incoming irradiance (use_pass_color=False) while keeping furniture/floor/wall materials colored for accurate GI bounce; multiply linear baked buffer by 0.5 before sRGB WebP encoding so HDR pools up to 2.0 never clip.',
        },
        cyclesAoPass: {
          type: 'AO',
          aoDistanceM: 1.05,
          samples: 256,
          denoise: true,
        },
      },
      bakeTargets: {
        floorMeshName: 'BakeTarget_Floor',
        wallsMeshName: 'BakeTarget_Walls',
        occluderNodeNames: ['Occluder_Architecture_Extras', 'Occluder_Furniture_All'],
      },
      floorDomain,
      wallAtlas: {
        atlasSize: wallAtlas.atlasSize,
        gutterPx: wallAtlas.gutterPx,
        pxPerMeter: wallAtlas.pxPerMeter,
        rects: wallAtlas.rects,
      },
      dayRig: {
        solarHour: 13.2,
        elevationDeg: Number(solarDay.elevationDeg.toFixed(2)),
        azimuthDeg: Number(solarDay.azimuthDeg.toFixed(2)),
        sunDirThree: [Number(solarDay.sunDir.x.toFixed(5)), Number(solarDay.sunDir.y.toFixed(5)), Number(solarDay.sunDir.z.toFixed(5))],
        sunDirBlender: threeToBlenderDir([solarDay.sunDir.x, solarDay.sunDir.y, solarDay.sunDir.z]),
        sunColorRgb: [1.0, 0.955, 0.865],
        sunStrength: 4.6,
        sunAngleDeg: 1.6,
        skyDomeColorRgb: [0.74, 0.84, 0.98],
        skyDomeStrength: 0.48,
        note: 'All indoor lamps OFF for day pass; crisp afternoon sunlight (4.6 strength, 1.6 deg) cuts dramatic window shafts across the living room round rug & oak floors with deep furniture shadows.',
      },
      nightRig: {
        solarHour: 22.0,
        lunarDirThree: [Number(solarNight.sunDir.x.toFixed(5)), Number(solarNight.sunDir.y.toFixed(5)), Number(solarNight.sunDir.z.toFixed(5))],
        lunarDirBlender: threeToBlenderDir([solarNight.sunDir.x, solarNight.sunDir.y, solarNight.sunDir.z]),
        lunarSkyColorRgb: [0.09, 0.14, 0.25],
        lunarSkyStrength: 0.08,
        roomDownlights,
        spotlights,
        accentStrips,
        blenderSpotSetupNote: 'Instantiate every nightRig.spotlights entry as a Blender SPOT light at blenderPos aimed at blenderTarget (local -Z along target-pos), energy=watts, color=colorRgb, spot_size=radians(spotSizeDeg), spot_blend=spotBlend, shadow_soft_size=radiusM. Keep roomDownlights AREA lights at their reduced manifest watts (soft bounce only) so 24-38 deg spotlights carve strong luxury chiaroscuro, parabolic wall-wash scallops on W_MASTER_S, and crisp soft shadows of curved sofa / coffee table / chairs onto the round living rug!',
        note: 'Issue #733 v2 high-contrast architectural lighting: 27 narrow-beam Blender SPOT lights + low ambient bounce + warm architectural strips. Zero rug occlusion holes.',
      },
      outputs: [
        { file: 'lightmap_floor_day.webp', target: 'BakeTarget_Floor', pass: 'DIFFUSE_IRRADIANCE_DAY', resolution: 2048, marginPx: 14, format: 'WEBP', quality: 88 },
        { file: 'lightmap_floor_night.webp', target: 'BakeTarget_Floor', pass: 'DIFFUSE_IRRADIANCE_NIGHT', resolution: 2048, marginPx: 14, format: 'WEBP', quality: 88 },
        { file: 'lightmap_floor_ao.webp', target: 'BakeTarget_Floor', pass: 'AO', resolution: 1024, marginPx: 10, format: 'WEBP', quality: 84 },
        { file: 'lightmap_walls_day.webp', target: 'BakeTarget_Walls', pass: 'DIFFUSE_IRRADIANCE_DAY', resolution: 2048, marginPx: 10, format: 'WEBP', quality: 88 },
        { file: 'lightmap_walls_night.webp', target: 'BakeTarget_Walls', pass: 'DIFFUSE_IRRADIANCE_NIGHT', resolution: 2048, marginPx: 10, format: 'WEBP', quality: 88 },
        { file: 'lightmap_walls_ao.webp', target: 'BakeTarget_Walls', pass: 'AO', resolution: 1024, marginPx: 8, format: 'WEBP', quality: 84 },
      ],
    };

    const manifestPath = path.join(OUT_DIR, 'bake_manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    console.log('=== CYCLES BAKE SCENE EXPORTED ===');
    console.log('GLB:', glbPath, `(${(glbBuf.length / (1024 * 1024)).toFixed(2)} MiB)`);
    console.log('Manifest:', manifestPath);
    console.log('Stats:', JSON.stringify(manifest.stats));
    console.log('Floor domain:', JSON.stringify(floorDomain));
    console.log('Wall atlas:', `${wallAtlas.rects.length} rects @ ${wallAtlas.pxPerMeter} px/m in ${wallAtlas.atlasSize}x${wallAtlas.atlasSize} (gutter ${wallAtlas.gutterPx}px)`);
  } finally {
    await vite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
