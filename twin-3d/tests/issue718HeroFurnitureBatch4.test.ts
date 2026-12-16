import { execFileSync } from 'node:child_process';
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
const REPO_ROOT = path.resolve(HERE, '../..');
const REPO_PUBLIC_DIR = path.resolve(HERE, '../../public');
const TWIN3D_PUBLIC_DIR = path.resolve(HERE, '../public');
const EXTERNAL_PACK_DIR = path.join(REPO_PUBLIC_DIR, 'models/blender-pack');

const BATCH4_SPECS = [
  { id: 'nightstand', dims: [0.52, 0.50, 0.42] as const, inDefaultCatalog: true },
  { id: 'bar_stool', dims: [0.44, 0.88, 0.46] as const, inDefaultCatalog: false },
  { id: 'side_table_round', dims: [0.46, 0.52, 0.46] as const, inDefaultCatalog: true },
  { id: 'desk_study', dims: [1.50, 0.75, 0.70] as const, inDefaultCatalog: true },
  { id: 'office_chair', dims: [0.60, 0.88, 0.58] as const, inDefaultCatalog: true },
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
  const baseTex = new THREE.DataTexture(new Uint8Array([198, 178, 154, 255]), 1, 1);
  baseTex.needsUpdate = true;
  const aoTex = new THREE.DataTexture(new Uint8Array([212, 212, 212, 255]), 1, 1);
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

function forwardVectorFromRotationDeg(rotationDeg: number): [number, number] {
  const rad = (rotationDeg * Math.PI) / 180;
  // Twin-3D 约定: rotationDeg=0 朝南 (+Z / +yMm)，rotationDeg=90 朝东 (+X / +xMm)
  return [Math.sin(rad), Math.cos(rad)];
}

describe('Issue #718 · Batch 4 五大高频配角软装 DeepSeek 展厅级精模 + blender-pack 独立预算', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('5 款精模全部落在 public/models/blender-pack/、清理 twin-3d/public/models/ 旧低模，Draco + TEXCOORD_1 AO + y=0 + 1 DC 契约完备', () => {
    let totalBytes = 0;
    for (const spec of BATCH4_SPECS) {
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

      if (spec.inDefaultCatalog) {
        const defaultMapping = DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides[spec.id];
        expect(defaultMapping.url, `${spec.id} default catalog url`).toBe(
          `${EXTERNAL_BLENDER_PACK_URL_PREFIX}${spec.id}.glb`
        );
        expect(defaultMapping.materialMode, `${spec.id} default catalog preserve`).toBe('preserve');
        expect(defaultMapping.sourceForwardRotationDeg, `${spec.id} no legacy forward hack`).toBeUndefined();
      }
    }

    // Batch 4 合计 ~795 KB，严守 < 1.0 MiB
    expect(totalBytes).toBeLessThan(1.0 * 1024 * 1024);
  });

  it('护栏 1：office_chair 移除旧 130° 偏置后归一化保持规范 +Z 朝向，且 110㎡ / 160㎡ 书房书椅与吧台椅全部正面朝向书桌/岛台、床头柜贴床不穿床', async () => {
    const materials = createWhiteModelMaterials('night');
    const { atlasMat, textures } = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        // 靠背位于 -Z（z=-0.22），座面向 +Z 开口，验证无额外旋转篡改
        const seat = new THREE.Mesh(createBoxWithUv1(0.60, 0.45, 0.58, 0, 0.225, 0), atlasMat);
        const backrest = new THREE.Mesh(createBoxWithUv1(0.54, 0.43, 0.08, 0, 0.665, -0.22), atlasMat);
        root.add(seat, backrest);
        return root;
      });

      const def = getAssetDefinition('office_chair')!;
      const chair = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.office_chair,
        def.defaultSize,
        def.pivotY,
        def.pivotZ,
        materials,
        { assetId: 'office_chair' }
      );
      const box = new THREE.Box3().setFromObject(chair);
      expect(box.min.y).toBeCloseTo(0, 3);
      // preserveAspect: true 按最小轴缩放比例（0.58 / 0.60）等比缩放，避免压扁或拉宽
      expect(box.max.y).toBeCloseTo(0.88 * (def.defaultSize.width / 600), 3);

      // 靠背（上半部分）归一化后仍严格留在 -Z，证明朝向未被 legacy sourceForwardRotationDeg=130 扭歪
      const meshBackPositions: number[] = [];
      chair.updateMatrixWorld(true);
      chair.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const pos = o.geometry.getAttribute('position');
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.y > 0.65) meshBackPositions.push(v.z);
          }
        }
      });
      expect(meshBackPositions.length).toBeGreaterThan(0);
      const meanBackZ = meshBackPositions.reduce((a, b) => a + b, 0) / meshBackPositions.length;
      expect(meanBackZ).toBeLessThan(-0.15);

      // 校验 110㎡ 真实预设：多功能房 2 把 office_chair 全部面向 multi_desk，主卧 2 个 nightstand 紧贴 master_bed 两侧不穿床
      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled110 = compileFloorPlan(refPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const byId110 = new Map(compiled110.resolvedItems.map((it) => [it.spec.id, it]));

      const multiDesk = byId110.get('multi_desk')!;
      for (const chairId of ['multi_chair_1', 'multi_chair_2'] as const) {
        const ch = byId110.get(chairId)!;
        const fx = Math.sin(ch.rotationRad);
        const fy = Math.cos(ch.rotationRad);
        const dx = multiDesk.xMm - ch.xMm;
        const dy = multiDesk.yMm - ch.yMm;
        const norm = Math.hypot(dx, dy);
        expect((fx * dx + fy * dy) / norm, `${chairId} faces multi_desk`).toBeGreaterThan(0.5);
      }

      const masterBed = byId110.get('master_bed')!;
      for (const nsId of ['master_ns_l', 'master_ns_r'] as const) {
        const ns = byId110.get(nsId)!;
        expect(ns.rotationRad, `${nsId} aligned with bed`).toBeCloseTo(masterBed.rotationRad, 4);
        const centerDistX = Math.abs(ns.xMm - masterBed.xMm);
        const minNonOverlapX = masterBed.size.width / 2 + ns.size.width / 2;
        expect(centerDistX, `${nsId} does not clip master_bed`).toBeGreaterThanOrEqual(minNonOverlapX - 1);
      }

      // 校验 160㎡ 真实项目 fixture：F_4 面向 F_3 书桌、F_44/F_45 面向 F_43 长书桌、F_35 吧台椅面向 F_30 中岛台
      const fixture160 = JSON.parse(
        fs.readFileSync(path.join(HERE, 'fixtures/issue697-160sqm-shell.json'), 'utf8')
      ) as {
        shell: {
          furniture: Array<{
            id: string;
            assetId: string;
            placement: { position: [number, number]; rotationDeg: number };
          }>;
        };
      };
      const f160 = new Map(fixture160.shell.furniture.map((it) => [it.id, it]));
      const assertFaces = (sitterId: string, targetId: string): void => {
        const sitter = f160.get(sitterId)!;
        const target = f160.get(targetId)!;
        const [fx, fy] = forwardVectorFromRotationDeg(sitter.placement.rotationDeg);
        const dx = target.placement.position[0] - sitter.placement.position[0];
        const dy = target.placement.position[1] - sitter.placement.position[1];
        const norm = Math.hypot(dx, dy);
        expect((fx * dx + fy * dy) / norm, `160sqm ${sitterId} faces ${targetId}`).toBeGreaterThan(0.5);
      };
      assertFaces('F_4', 'F_3');
      assertFaces('F_44', 'F_43');
      assertFaces('F_45', 'F_43');
      assertFaces('F_35', 'F_30');
    } finally {
      atlasMat.dispose();
      for (const t of textures) t.dispose();
      materials.dispose();
    }
  });

  it('护栏 2：多把 bar_stool（3 把）、多个 nightstand（3 个）与多把 office_chair（2 把）共享材质缓存并静态合批为各 1 DC 且保留 uv1', async () => {
    const materials = createWhiteModelMaterials('night');
    const nsMat = createMockAtlasMaterial();
    const stoolMat = createMockAtlasMaterial();
    const chairMat = createMockAtlasMaterial();
    try {
      setGlbLoadHandlerForTest(async (url) => {
        const root = new THREE.Group();
        if (url.includes('nightstand')) {
          root.add(new THREE.Mesh(createBoxWithUv1(0.52, 0.50, 0.42, 0, 0.25, 0), nsMat.atlasMat));
        } else if (url.includes('bar_stool')) {
          root.add(new THREE.Mesh(createBoxWithUv1(0.44, 0.88, 0.46, 0, 0.44, 0), stoolMat.atlasMat));
        } else if (url.includes('office_chair')) {
          root.add(new THREE.Mesh(createBoxWithUv1(0.60, 0.88, 0.58, 0, 0.44, 0), chairMat.atlasMat));
        } else {
          root.add(new THREE.Mesh(createBoxWithUv1(0.5, 0.5, 0.5, 0, 0.25, 0), nsMat.atlasMat));
        }
        return root;
      });

      // 1) 110㎡ 真实项目：3 个 nightstand + 2 把 office_chair 各合批为 1 DC
      const refPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
      const compiled110 = compileFloorPlan(refPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const built110 = buildThreeFloorPlan(compiled110, materials, {
        glbOverrides: {
          nightstand: GLB_ASSET_OVERRIDES.nightstand,
          office_chair: GLB_ASSET_OVERRIDES.office_chair,
        },
      });
      await built110.glbReadyPromise;

      try {
        const checkSingleBatchedDc = (
          built: ReturnType<typeof buildThreeFloorPlan>,
          itemIds: string[],
          label: string
        ): void => {
          const seenMats = new Set<THREE.Material>();
          for (const id of itemIds) {
            const holder = built.itemGroups.get(id)!.group;
            expect(holder.userData.glbSwapped, `${label} ${id} swapped`).toBe(true);
            holder.traverse((o) => {
              if (o instanceof THREE.Mesh && !Array.isArray(o.material)) seenMats.add(o.material);
            });
          }
          expect(seenMats.size, `${label} shared cached material`).toBe(1);
          const sharedMat = [...seenMats][0];

          built.setSettledBatchEnabled?.(true);
          const batchGroup = built.root.getObjectByName('settled_static_batch')!;
          expect(batchGroup, `${label} settled_static_batch`).toBeDefined();
          const matched: THREE.Mesh[] = [];
          batchGroup.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material === sharedMat) matched.push(o);
          });
          expect(matched, `${label} merged into 1 DC`).toHaveLength(1);
          const uv1 = matched[0].geometry.getAttribute('uv1');
          expect(uv1, `${label} uv1 preserved`).toBeDefined();
          expect(uv1.count).toBe(matched[0].geometry.getAttribute('position').count);
        };

        checkSingleBatchedDc(built110, ['master_ns_l', 'master_ns_r', 'bed2_nightstand'], '110sqm 3x nightstand');
        checkSingleBatchedDc(built110, ['multi_chair_1', 'multi_chair_2'], '110sqm 2x office_chair');
      } finally {
        built110.disposeDynamicMaterials();
      }

      // 2) 多把 bar_stool（3 把并排面对岛台）：共享材质并合批为 1 DC（不增 DC）
      const barPlan = {
        ...COMPACT_PRESET_APT_PLAN,
        items: [
          ...(COMPACT_PRESET_APT_PLAN.items ?? []),
          {
            id: 'bar_stool_1',
            assetId: 'bar_stool',
            label: '吧台椅 1',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [1800, 2600] as [number, number], rotationDeg: 0 },
          },
          {
            id: 'bar_stool_2',
            assetId: 'bar_stool',
            label: '吧台椅 2',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [2400, 2600] as [number, number], rotationDeg: 0 },
          },
          {
            id: 'bar_stool_3',
            assetId: 'bar_stool',
            label: '吧台椅 3',
            roomId: 'living_dining',
            placement: { mode: 'world' as const, position: [3000, 2600] as [number, number], rotationDeg: 0 },
          },
        ],
      };
      const compiledBar = compileFloorPlan(barPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const builtBar = buildThreeFloorPlan(compiledBar, materials, {
        glbOverrides: { bar_stool: GLB_ASSET_OVERRIDES.bar_stool },
      });
      await builtBar.glbReadyPromise;
      try {
        const stoolMats = new Set<THREE.Material>();
        for (const id of ['bar_stool_1', 'bar_stool_2', 'bar_stool_3']) {
          const holder = builtBar.itemGroups.get(id)!.group;
          expect(holder.userData.glbSwapped).toBe(true);
          holder.traverse((o) => {
            if (o instanceof THREE.Mesh && !Array.isArray(o.material)) stoolMats.add(o.material);
          });
        }
        expect(stoolMats.size).toBe(1);
        const sharedStoolMat = [...stoolMats][0];

        builtBar.setSettledBatchEnabled?.(true);
        const batchGroup = builtBar.root.getObjectByName('settled_static_batch')!;
        const stoolMeshes: THREE.Mesh[] = [];
        batchGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material === sharedStoolMat) stoolMeshes.push(o);
        });
        expect(stoolMeshes).toHaveLength(1);
        expect(stoolMeshes[0].geometry.getAttribute('uv1').count).toBe(
          stoolMeshes[0].geometry.getAttribute('position').count
        );
      } finally {
        builtBar.disposeDynamicMaterials();
      }
    } finally {
      for (const bundle of [nsMat, stoolMat, chairMat]) {
        bundle.atlasMat.dispose();
        for (const t of bundle.textures) t.dispose();
      }
      materials.dispose();
    }
  });

  it('护栏 3：scripts/stakes-public-routes.mjs 将 public/models/blender-pack/ 独立为 <= 16 MiB 预算并从通用 40 MiB 扣减且打印 blenderPack=X.XXMiB', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
        import fs from 'node:fs';
        import path from 'node:path';
        import { checkPublicRoutesAndDocs } from './scripts/stakes-public-routes.mjs';
        const root = process.cwd();
        const rel = (p) => path.relative(root, p).split(path.sep).join('/');
        const walkFiles = (dir, pred = () => true, skip = () => false) => {
          const res = [];
          if (!fs.existsSync(dir)) return res;
          const st = [dir];
          while (st.length) {
            const cur = st.pop();
            for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
              const full = path.join(cur, e.name);
              if (e.isDirectory()) { if (!skip(full, e.name)) st.push(full); }
              else if (e.isFile() && pred(full)) res.push(full);
            }
          }
          return res;
        };
        const dirSizeBytes = (dir) => walkFiles(dir).reduce((s, f) => s + fs.statSync(f).size, 0);
        const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
        const summary = checkPublicRoutesAndDocs({ root, walkFiles, rel, dirSizeBytes, assert });
        // 反向探针：模拟 blender-pack 超 16 MiB 时必须触发独立预算红灯
        let overBudgetMsg = '';
        try {
          checkPublicRoutesAndDocs({
            root,
            walkFiles,
            rel,
            dirSizeBytes: (dir) => {
              if (dir.endsWith('blender-pack')) return 17 * 1024 * 1024;
              if (dir.endsWith('public')) return 50 * 1024 * 1024;
              return dirSizeBytes(dir);
            },
            assert,
          });
        } catch (err) {
          overBudgetMsg = String(err.message || err);
        }
        console.log(JSON.stringify({ summary, overBudgetMsg }));
        `,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    const parsed = JSON.parse(out.trim()) as { summary: string; overBudgetMsg: string };
    expect(parsed.summary).toMatch(/public=\d+\.\dMiB, blenderPack=\d+\.\d{2}MiB/);
    expect(parsed.overBudgetMsg).toContain('16 MiB');
  });
});
