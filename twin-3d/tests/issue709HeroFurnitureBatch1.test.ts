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
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from '../src/core/meshMerge';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const BATCH1_HERO_IDS = [
  'sofa_l_shape',
  'bed_master_king',
  'coffee_table_rect',
  'tv_console',
  'dining_table',
] as const;

interface ParsedGltfHeader {
  extensionsUsed?: string[];
  nodes?: Array<{ name?: string; mesh?: number }>;
  meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: Record<string, number>; material?: number }> }>;
  materials?: Array<{
    name?: string;
    alphaMode?: string;
    doubleSided?: boolean;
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

function createMockAtlasMaterial(): { mat: THREE.MeshStandardMaterial; textures: THREE.Texture[] } {
  const baseTex = new THREE.DataTexture(new Uint8Array([210, 198, 180, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
  aoTex.channel = 1;
  aoTex.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({
    name: 'Atlas_Opaque',
    map: baseTex,
    aoMap: aoTex,
    aoMapIntensity: 1.0,
    roughness: 0.72,
    metalness: 0.05,
  });
  return { mat, textures: [baseTex, aoTex] };
}

describe('Issue #709 · 5 大旗舰家具 DeepSeek 展厅级精模 Batch 1（沙发/大床/茶几/电视柜/餐桌）', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧低模，并满足 Draco + TEXCOORD_1 AO + preserve 路由契约', () => {
    let totalBytes = 0;
    for (const id of BATCH1_HERO_IDS) {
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
      expect(hasTexcoord1, `${id} geometry has TEXCOORD_1`).toBe(true);

      const mapping = GLB_ASSET_OVERRIDES[id];
      expect(mapping, `${id} GLB_ASSET_OVERRIDES`).toBeDefined();
      expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES[id], `${id} in BLENDER_PACK_EXTERNAL_GLB_OVERRIDES`).toBeDefined();
      expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`);
      expect(mapping.materialMode).toBe('preserve');
      expect(mapping.castShadow).toBe(true);
    }

    // 1.65 MiB 实际体积，严格 < 1.9 MiB
    expect(totalBytes).toBeLessThan(1.9 * 1024 * 1024);

    // 专项结构契约
    const coffeeGltf = parseGlbHeader(path.join(EXTERNAL_PACK_DIR, 'coffee_table_rect.glb'));
    const coffeeNodeNames = new Set((coffeeGltf.nodes ?? []).map((n) => n.name));
    expect(coffeeNodeNames.has('Body')).toBe(true);
    expect(coffeeNodeNames.has('Decor')).toBe(true);
    expect(GLB_ASSET_OVERRIDES.coffee_table_rect.scaleRefNodeName).toBe('Body');

    const tvGltf = parseGlbHeader(path.join(EXTERNAL_PACK_DIR, 'tv_console.glb'));
    const smokedGlass = (tvGltf.materials ?? []).find((m) => m.name === 'Smoked_Glass');
    expect(smokedGlass, 'tv_console Smoked_Glass').toBeDefined();
    expect(smokedGlass?.alphaMode).toBe('BLEND');
    expect(smokedGlass?.doubleSided).toBe(true);

    expect(GLB_ASSET_OVERRIDES.dining_table.autoAlignLongAxis).toBe(true);
  });

  it('护栏 1：coffee_table_rect 以 Body(0.40m) 为缩放与居中基准，Decor(0.40..0.577m) 自然立于桌面且合并为 1 DC 并保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const { mat: atlasMat, textures } = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const body = new THREE.Mesh(createBoxWithUv1(1.2, 0.4, 0.65, 0, 0.2, 0), atlasMat);
        body.name = 'Body';
        // 故意偏心摆件以验证 pivot 以 Body 居中而不受摆件偏移影响
        const decor = new THREE.Mesh(createBoxWithUv1(0.42, 0.177, 0.26, -0.18, 0.4 + 0.177 * 0.5, -0.06), atlasMat);
        decor.name = 'Decor';
        root.add(body, decor);
        return root;
      });

      const defaultTable = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.coffee_table_rect,
        { width: 1200, depth: 650, height: 400 },
        'bottom',
        'center',
        materials,
        { assetId: 'coffee_table_rect' }
      );
      const boxDefault = new THREE.Box3().setFromObject(defaultTable);
      expect(boxDefault.min.y).toBeCloseTo(0, 3);
      // 关键断言：整体总高必须保留 0.577m（桌面 0.40m + 摆件 0.177m），绝不能被压扁成 0.40m
      expect(boxDefault.max.y).toBeCloseTo(0.577, 3);
      expect(boxDefault.max.x - boxDefault.min.x).toBeCloseTo(1.2, 3);
      expect(boxDefault.max.z - boxDefault.min.z).toBeCloseTo(0.65, 3);
      expect((boxDefault.min.x + boxDefault.max.x) * 0.5).toBeCloseTo(0, 3);
      expect((boxDefault.min.z + boxDefault.max.z) * 0.5).toBeCloseTo(0, 3);

      // 验证合并为 1 DC 且保留 uv1 (TEXCOORD_1 AO)
      const meshes: THREE.Mesh[] = [];
      defaultTable.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
      expect(meshes).toHaveLength(1);
      expect(meshes[0].geometry.getAttribute('uv1')).toBeDefined();
      expect(meshes[0].geometry.getAttribute('uv1').count).toBe(meshes[0].geometry.getAttribute('position').count);
      expect((defaultTable.userData.ownedGeometries as THREE.BufferGeometry[])?.length).toBeGreaterThanOrEqual(1);

      // 二次实例（模拟 160㎡ 王先生客厅 1200×800×400）仍能找到原型 Body（未被 proto-merge 吞掉）
      const wideTable = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.coffee_table_rect,
        { width: 1200, depth: 800, height: 400 },
        'bottom',
        'center',
        materials,
        { assetId: 'coffee_table_rect' }
      );
      const boxWide = new THREE.Box3().setFromObject(wideTable);
      expect(boxWide.min.y).toBeCloseTo(0, 3);
      expect(boxWide.max.y).toBeCloseTo(0.577, 3);
      expect(boxWide.max.x - boxWide.min.x).toBeCloseTo(1.2, 3);
      expect(boxWide.max.z - boxWide.min.z).toBeCloseTo(0.8, 3);

      for (const g of (defaultTable.userData.ownedGeometries as THREE.BufferGeometry[]) ?? []) g.dispose();
      for (const g of (wideTable.userData.ownedGeometries as THREE.BufferGeometry[]) ?? []) g.dispose();
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：sofa_l_shape 在 chaiseSide="left" 时采用正行列式几何镜像（scale.x > 0、绕序外翻不发黑、uv1 完整）', async () => {
    const materials = createWhiteModelMaterials('night');
    const { mat: atlasMat, textures } = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        // 主座宽 2.8m，贵妃榻偏在 +X 侧（[0.5..1.4] × [0.8..1.66]）
        const mainSeat = new THREE.Mesh(createBoxWithUv1(2.8, 0.78, 0.9, 0, 0.39, 0.45), atlasMat);
        const chaise = new THREE.Mesh(createBoxWithUv1(0.9, 0.45, 0.76, 0.95, 0.225, 1.28), atlasMat);
        root.add(mainSeat, chaise);
        return root;
      });

      const rightSofa = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.sofa_l_shape,
        { width: 2800, depth: 1660, height: 788 },
        'bottom',
        'back',
        materials,
        { assetId: 'sofa_l_shape', itemParams: { chaiseSide: 'right' } }
      );
      const leftSofa = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.sofa_l_shape,
        { width: 2800, depth: 1660, height: 788 },
        'bottom',
        'back',
        materials,
        { assetId: 'sofa_l_shape', itemParams: { chaiseSide: 'left' } }
      );

      // 测量前半区（z > 1.0m，即贵妃位）的顶点平均 X：right 应在 +X，left 应在 -X
      const measureChaiseMeanX = (obj: THREE.Object3D): number => {
        obj.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        let sumX = 0;
        let count = 0;
        obj.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const pos = o.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.z > 1.05) { sumX += v.x; count += 1; }
          }
        });
        expect(count).toBeGreaterThan(0);
        return sumX / count;
      };

      expect(measureChaiseMeanX(rightSofa)).toBeGreaterThan(0.5);
      expect(measureChaiseMeanX(leftSofa)).toBeLessThan(-0.5);

      // 校验 leftSofa 全链条正行列式（绝无 scale.x < 0 背面反转）且每个三角形几何法线与顶点法线同向
      leftSofa.updateMatrixWorld(true);
      leftSofa.traverse((o) => {
        expect(o.scale.x).toBeGreaterThan(0);
        expect(o.matrixWorld.determinant()).toBeGreaterThan(0);
        if (!(o instanceof THREE.Mesh)) return;
        const geo = o.geometry;
        const pos = geo.getAttribute('position');
        const norm = geo.getAttribute('normal');
        expect(geo.getAttribute('uv1')).toBeDefined();
        const idx = geo.index;
        const triCount = (idx ? idx.count : pos.count) / 3;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        const ab = new THREE.Vector3(), ac = new THREE.Vector3(), faceN = new THREE.Vector3();
        const vertN = new THREE.Vector3();
        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          a.fromBufferAttribute(pos, i0);
          b.fromBufferAttribute(pos, i1);
          c.fromBufferAttribute(pos, i2);
          ab.subVectors(b, a);
          ac.subVectors(c, a);
          faceN.crossVectors(ab, ac);
          vertN.fromBufferAttribute(norm, i0);
          if (faceN.lengthSq() > 1e-10) {
            expect(faceN.dot(vertN)).toBeGreaterThan(0);
          }
        }
      });

      expect((leftSofa.userData.ownedGeometries as THREE.BufferGeometry[])?.length).toBeGreaterThanOrEqual(1);
      for (const g of (leftSofa.userData.ownedGeometries as THREE.BufferGeometry[]) ?? []) g.dispose();
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 3：tv_console 的 Smoked_Glass 通透不投黑影、Atlas_Opaque 保持 sRGB 与低暗角 AO；dining_table 自动对齐长轴不拉伸', async () => {
    const materials = createWhiteModelMaterials('night');
    const { mat: atlasMat, textures } = createMockAtlasMaterial();
    const smokedGlassMat = new THREE.MeshStandardMaterial({
      name: 'Smoked_Glass',
      color: new THREE.Color(0.06, 0.065, 0.075),
      transparent: true,
      opacity: 0.34,
      roughness: 0.06,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('tv_console')) {
          const body = new THREE.Mesh(createBoxWithUv1(2.2, 0.44, 0.42, 0, 0.22, 0), atlasMat);
          const glass = new THREE.Mesh(createBoxWithUv1(0.95, 0.22, 0.01, 0, 0.24, 0.205), smokedGlassMat);
          root.add(body, glass);
        } else {
          // dining_table: X=1.6m, Y=0.75m, Z=0.85m
          const top = new THREE.Mesh(createBoxWithUv1(1.6, 0.05, 0.85, 0, 0.725, 0), atlasMat);
          const legL = new THREE.Mesh(createBoxWithUv1(0.18, 0.7, 0.18, -0.46, 0.35, 0), atlasMat);
          const legR = new THREE.Mesh(createBoxWithUv1(0.18, 0.7, 0.18, 0.46, 0.35, 0), atlasMat);
          root.add(top, legL, legR);
        }
        return root;
      });

      // 1) tv_console Smoked_Glass vs Atlas_Opaque
      const tvConsole = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.tv_console,
        { width: 2200, depth: 420, height: 440 },
        'bottom',
        'back',
        materials,
        { assetId: 'tv_console' }
      );
      let sawAtlas = false;
      let sawGlass = false;
      tvConsole.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
        if (o.material.name === 'Smoked_Glass') {
          sawGlass = true;
          expect(o.castShadow).toBe(false);
          expect(o.receiveShadow).toBe(false);
          expect(o.material.transparent).toBe(true);
          expect(o.material.depthWrite).toBe(false);
          expect(o.material.side).toBe(THREE.DoubleSide);
          expect(o.material.envMapIntensity).toBeGreaterThanOrEqual(1.25);
        } else if (o.material.name === 'Atlas_Opaque') {
          sawAtlas = true;
          expect(o.castShadow).toBe(true);
          expect(o.receiveShadow).toBe(true);
          expect(o.material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
          expect(o.material.aoMapIntensity).toBeLessThanOrEqual(0.85);
          expect(o.material.envMapIntensity).toBeGreaterThanOrEqual(0.95);
        }
      });
      expect(sawAtlas).toBe(true);
      expect(sawGlass).toBe(true);

      // 2) dining_table: 180㎡ 别墅 Z 向长餐桌 (1050×1950×750) 自动旋转 90° 后尺寸精准、无 3.5× 拉伸
      const zLongDining = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.dining_table,
        { width: 1050, depth: 1950, height: 750 },
        'bottom',
        'center',
        materials,
        { assetId: 'dining_table' }
      );
      const zBox = new THREE.Box3().setFromObject(zLongDining);
      const zSize = zBox.getSize(new THREE.Vector3());
      expect(zSize.x).toBeCloseTo(1.05, 3);
      expect(zSize.y).toBeCloseTo(0.75, 3);
      expect(zSize.z).toBeCloseTo(1.95, 3);
      expect(zLongDining.getObjectByName('glb_axis_align')).toBeDefined();

      // 3) dining_table: X 向长餐桌 (1800×900×750) 保持原朝向、尺寸精准
      const xLongDining = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.dining_table,
        { width: 1800, depth: 900, height: 750 },
        'bottom',
        'center',
        materials,
        { assetId: 'dining_table' }
      );
      const xBox = new THREE.Box3().setFromObject(xLongDining);
      const xSize = xBox.getSize(new THREE.Vector3());
      expect(xSize.x).toBeCloseTo(1.8, 3);
      expect(xSize.y).toBeCloseTo(0.75, 3);
      expect(xSize.z).toBeCloseTo(0.9, 3);
      expect(xLongDining.getObjectByName('glb_axis_align')).toBeUndefined();
    } finally {
      atlasMat.dispose();
      smokedGlassMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('meshMerge.ts 在 mergeGroupMeshesByMaterial 与 buildNonDestructiveMergedBatch 中完整保留 uv1 (TEXCOORD_1 AO)', () => {
    const { mat: atlasMat, textures } = createMockAtlasMaterial();
    try {
      // 1) mergeGroupMeshesByMaterial
      const g1 = new THREE.Group();
      const m1 = new THREE.Mesh(createBoxWithUv1(1, 1, 1, -1, 0, 0), atlasMat);
      const m2 = new THREE.Mesh(createBoxWithUv1(1, 1, 1, 1, 0, 0), atlasMat);
      g1.add(m1, m2);
      const mergedCount = mergeGroupMeshesByMaterial(g1, { disposeOriginals: true });
      expect(mergedCount).toBe(1);
      const mergedMesh = g1.children[0] as THREE.Mesh;
      const mergedUv1 = mergedMesh.geometry.getAttribute('uv1');
      expect(mergedUv1).toBeDefined();
      expect(mergedUv1.count).toBe(mergedMesh.geometry.getAttribute('position').count);
      expect(mergedUv1.getX(0)).toBeGreaterThanOrEqual(0.24);
      mergedMesh.geometry.dispose();

      // 2) buildNonDestructiveMergedBatch
      const g2 = new THREE.Group();
      const b1 = new THREE.Mesh(createBoxWithUv1(1, 1, 1, -1, 0, 0), atlasMat);
      const b2 = new THREE.Mesh(createBoxWithUv1(1, 1, 1, 1, 0, 0), atlasMat);
      g2.add(b1, b2);
      const batch = buildNonDestructiveMergedBatch([b1, b2], g2, { enableOpaquePbrUberBatch: true });
      expect(batch.batchedSources).toHaveLength(2);
      expect(batch.createdGeometries).toHaveLength(1);
      const batchUv1 = batch.createdGeometries[0].getAttribute('uv1');
      expect(batchUv1).toBeDefined();
      expect(batchUv1.count).toBe(batch.createdGeometries[0].getAttribute('position').count);
      for (const g of batch.createdGeometries) g.dispose();
      b1.geometry.dispose();
      b2.geometry.dispose();
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
    }
  });
});
