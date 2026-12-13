import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials, getDoorFinishes } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec, StudioTheme } from '../src/core/types';
import { buildArchitecture } from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { getZonePreset } from '../src/presets';

function findOpeningRoot(archRoot: THREE.Object3D, openingId: string): THREE.Object3D[] {
  const matches: THREE.Object3D[] = [];
  archRoot.traverse((obj) => {
    if (obj.name === `opening_${openingId}`) {
      matches.push(obj);
    }
  });
  return matches;
}

/**
 * 通过双向射线段求交检测两个实体网格集合是否存在内部贯穿交点：
 * 在目标网格 X/Y/Z 采样射线上，若可动网格点严格落入静态门套/影缝内部，或静态影缝表面穿透门扇实心体，即判为碰撞。
 */
function findRaycastIntersections(
  movingMeshes: THREE.Mesh[],
  staticMeshes: THREE.Mesh[]
): THREE.Vector3[] {
  const hits: THREE.Vector3[] = [];
  const raycaster = new THREE.Raycaster();
  const prevDoubleSideStatic = staticMeshes.map((m) => (m.material as THREE.Material).side);
  const prevDoubleSideMoving = movingMeshes.map((m) => (m.material as THREE.Material).side);

  for (const m of [...staticMeshes, ...movingMeshes]) {
    (m.material as THREE.Material).side = THREE.DoubleSide;
  }

  try {
    const movingBox = new THREE.Box3();
    for (const m of movingMeshes) movingBox.expandByObject(m);

    const staticBox = new THREE.Box3();
    for (const m of staticMeshes) staticBox.expandByObject(m);

    // 1. 先检查水平多个高度切片上的垂直/水平交叉射线（对应巡检仪器的扫描截面）
    const yLevels = [
      movingBox.min.y + 0.08,
      (movingBox.min.y + movingBox.max.y) * 0.5,
      movingBox.max.y - 0.03,
      movingBox.max.y + 0.002,
      staticBox.max.y - 0.035,
    ];

    const minX = Math.min(movingBox.min.x, staticBox.min.x) - 0.05;
    const maxX = Math.max(movingBox.max.x, staticBox.max.x) + 0.05;
    const minZ = Math.min(movingBox.min.z, staticBox.min.z) - 0.05;
    const maxZ = Math.max(movingBox.max.z, staticBox.max.z) + 0.05;

    const getSolidIntervals = (origin: THREE.Vector3, dir: THREE.Vector3, targets: THREE.Mesh[]) => {
      const intervals: Array<[number, number]> = [];
      for (const target of targets) {
        raycaster.set(origin, dir);
        const isects = raycaster.intersectObject(target, false);
        const uniqueDist: number[] = [];
        for (const hit of isects) {
          if (uniqueDist.length === 0 || hit.distance - uniqueDist[uniqueDist.length - 1] > 1e-4) {
            uniqueDist.push(hit.distance);
          }
        }
        for (let i = 0; i + 1 < uniqueDist.length; i += 2) {
          intervals.push([uniqueDist[i], uniqueDist[i + 1]]);
        }
      }
      return intervals;
    };

    const intervalsOverlap = (a: [number, number], b: [number, number], eps = 5e-4) =>
      Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > eps;

    for (const y of yLevels) {
      // 沿 +X 扫描 Z 线
      const stepsZ = 24;
      for (let iz = 0; iz <= stepsZ; iz++) {
        const z = minZ + ((maxZ - minZ) * iz) / stepsZ;
        const origin = new THREE.Vector3(minX, y, z);
        const dir = new THREE.Vector3(1, 0, 0);
        const mInts = getSolidIntervals(origin, dir, movingMeshes);
        if (mInts.length === 0) continue;
        const sInts = getSolidIntervals(origin, dir, staticMeshes);
        for (const ma of mInts) {
          for (const sb of sInts) {
            if (intervalsOverlap(ma, sb)) {
              const tMid = (Math.max(ma[0], sb[0]) + Math.min(ma[1], sb[1])) * 0.5;
              hits.push(origin.clone().addScaledVector(dir, tMid));
            }
          }
        }
      }

      // 沿 +Z 扫描 X 线
      const stepsX = 24;
      for (let ix = 0; ix <= stepsX; ix++) {
        const x = minX + ((maxX - minX) * ix) / stepsX;
        const origin = new THREE.Vector3(x, y, minZ);
        const dir = new THREE.Vector3(0, 0, 1);
        const mInts = getSolidIntervals(origin, dir, movingMeshes);
        if (mInts.length === 0) continue;
        const sInts = getSolidIntervals(origin, dir, staticMeshes);
        for (const ma of mInts) {
          for (const sb of sInts) {
            if (intervalsOverlap(ma, sb)) {
              const tMid = (Math.max(ma[0], sb[0]) + Math.min(ma[1], sb[1])) * 0.5;
              hits.push(origin.clone().addScaledVector(dir, tMid));
            }
          }
        }
      }
    }

    // 2. 沿垂直 +Y 扫描门扇顶部净空（验证顶门头影缝绝不压入门扇）
    const topBandXSteps = 12;
    for (let ix = 0; ix <= topBandXSteps; ix++) {
      const x = movingBox.min.x + ((movingBox.max.x - movingBox.min.x) * ix) / topBandXSteps;
      const zMid = (movingBox.min.z + movingBox.max.z) * 0.5;
      const origin = new THREE.Vector3(x, movingBox.max.y - 0.12, zMid);
      const dir = new THREE.Vector3(0, 1, 0);
      const mInts = getSolidIntervals(origin, dir, movingMeshes);
      const sInts = getSolidIntervals(origin, dir, staticMeshes);
      for (const ma of mInts) {
        for (const sb of sInts) {
          if (intervalsOverlap(ma, sb)) {
            const tMid = (Math.max(ma[0], sb[0]) + Math.min(ma[1], sb[1])) * 0.5;
            hits.push(origin.clone().addScaledVector(dir, tMid));
          }
        }
      }
    }
  } finally {
    staticMeshes.forEach((m, i) => {
      (m.material as THREE.Material).side = prevDoubleSideStatic[i];
    });
    movingMeshes.forEach((m, i) => {
      (m.material as THREE.Material).side = prevDoubleSideMoving[i];
    });
  }

  return hits;
}

describe('Issue #419: solid door materials, frames, entry-only smart lock & integrated combo asset', () => {
  const ALL_THEMES: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];

  it('keeps doorEntry and doorInterior strictly opaque across all 4 themes and translucent blends', () => {
    const materials = createWhiteModelMaterials('night');
    const blends = [0, 0.25, 0.5, 0.75, 1];
    try {
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;
      const doorEntryMat = materials.get('doorEntry') as THREE.MeshPhysicalMaterial;
      const doorInteriorMat = materials.get('doorInterior') as THREE.MeshStandardMaterial;
      const grain = doorInteriorMat.map;
      expect(grain).toBeInstanceOf(THREE.DataTexture);
      expect(doorInteriorMat.roughnessMap).toBe(grain);
      expect(doorInteriorMat.bumpMap).toBe(grain);
      expect(doorEntryMat.clearcoat).toBeGreaterThan(0);

      for (const theme of ALL_THEMES) {
        materials.setTheme(theme);
        expect(doorInteriorMat.map).toBe(grain);
        expect(doorInteriorMat.color.r).toBeGreaterThan(doorInteriorMat.color.b);
        expect(doorInteriorMat.color.g).toBeGreaterThan(0.55);

        // 入户大门与室内木门颜色互不相同，且均与墙体颜色明确分离
        expect(doorEntryMat.color.getHex()).not.toBe(doorInteriorMat.color.getHex());
        expect(doorEntryMat.color.getHex()).not.toBe(wallMat.color.getHex());
        expect(doorInteriorMat.color.getHex()).not.toBe(wallMat.color.getHex());

        for (const blend of blends) {
          materials.setTranslucentBlend?.(blend);
          for (const [role, mat] of [
            ['doorEntry', doorEntryMat],
            ['doorInterior', doorInteriorMat],
          ] as const) {
            expect(mat.transparent, `${theme} blend=${blend} ${role} transparent`).toBe(false);
            expect(mat.opacity, `${theme} blend=${blend} ${role} opacity`).toBe(1);
            expect(mat.depthWrite, `${theme} blend=${blend} ${role} depthWrite`).toBe(true);
          }
        }

        materials.setTranslucentMode(true);
        expect(wallMat.transparent, `${theme} wall becomes translucent`).toBe(true);
        expect(doorEntryMat.transparent).toBe(false);
        expect(doorEntryMat.opacity).toBe(1);
        expect(doorEntryMat.depthWrite).toBe(true);
        expect(doorInteriorMat.transparent).toBe(false);
        expect(doorInteriorMat.opacity).toBe(1);
        expect(doorInteriorMat.depthWrite).toBe(true);

        materials.setTranslucentMode(false);
      }
    } finally {
      materials.dispose();
    }
  });

  it('separates entry_door, interior_door, and sliding_door from wall material and gives smart lock only to entry_door', () => {
    const syntheticPlan: FloorPlanSpec = {
      meta: {
        id: 'issue_419_doors_check',
        name: 'Issue 419 Doors Test',
        unit: 'mm',
      },
      walls: [
        { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 240 },
        { id: 'W2', start: [0, 3000], end: [6000, 3000], type: 'interior', thickness: 120 },
      ],
      openings: [
        {
          id: 'D_TEST_ENTRY',
          wallId: 'W1',
          type: 'entry_door',
          offsetAlongWall: 1500,
          width: 980,
          hingeAt: 'end',
          swingSide: 'right',
          openAngleDeg: 0,
        },
        {
          id: 'D_TEST_INTERIOR',
          wallId: 'W2',
          type: 'interior_door',
          offsetAlongWall: 1400,
          width: 820,
          hingeAt: 'start',
          swingSide: 'right',
          openAngleDeg: 0,
        },
        {
          id: 'D_TEST_SLIDING',
          wallId: 'W2',
          type: 'sliding_door',
          offsetAlongWall: 4200,
          width: 1800,
        },
      ],
      rooms: [],
      items: [],
    };

    const compiled = compileFloorPlan(syntheticPlan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');

    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials);
      const wallMat = materials.get('wall');
      const doorEntryMat = materials.get('doorEntry');
      const doorInteriorMat = materials.get('doorInterior');
      const windowFrameMat = materials.get('windowFrame');

      // 1. 检查三类门都不再使用 wall 材质，并带有门套（windowFrame / doorInterior）
      for (const openingId of ['D_TEST_ENTRY', 'D_TEST_INTERIOR', 'D_TEST_SLIDING']) {
        const roots = findOpeningRoot(arch.group, openingId);
        expect(roots.length).toBeGreaterThan(0);
        // 取 fullGroup（index 0）验证实体
        const fullOpening = roots[0];
        const meshMaterials = new Set<THREE.Material>();
        fullOpening.traverse((obj) => {
          if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
            meshMaterials.add(obj.material);
          }
        });
        expect(meshMaterials.has(wallMat), `${openingId} must NOT use wall material`).toBe(false);
        expect(meshMaterials.has(windowFrameMat), `${openingId} has crisp frame/reveal`).toBe(true);
      }

      // 2. 检查入户大门使用 doorEntry 实心门扇且配备智能门锁 + 72° 旋转
      const entryPivot = arch.group.getObjectByName('opening_pivot_D_TEST_ENTRY');
      expect(entryPivot).toBeDefined();
      expect(entryPivot?.userData.deviceKind).toBe('lock');
      expect(Math.round(THREE.MathUtils.radToDeg(Math.abs(entryPivot?.userData.openRad ?? 0)))).toBe(72);
      const entryLockBody = entryPivot?.getObjectByName('smart_lock_body');
      expect(entryLockBody).toBeDefined();
      expect(entryLockBody?.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);
      let entryHasDoorLeafMat = false;
      entryPivot?.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === doorEntryMat) {
          entryHasDoorLeafMat = true;
        }
      });
      expect(entryHasDoorLeafMat).toBe(true);

      // 3. 检查室内门使用 doorInterior 实心木门、62° 旋转、彻底移除 smart_lock_body（仅保留极简横执手）
      const interiorPivot = arch.group.getObjectByName('opening_pivot_D_TEST_INTERIOR');
      expect(interiorPivot).toBeDefined();
      expect(interiorPivot?.userData.deviceKind).toBe('contact');
      expect(Math.round(THREE.MathUtils.radToDeg(Math.abs(interiorPivot?.userData.openRad ?? 0)))).toBe(62);
      expect(interiorPivot?.getObjectByName('smart_lock_body')).toBeUndefined();
      let interiorHasDoorMat = false;
      let hasBulkyLockBlock = false;
      interiorPivot?.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.material === doorInteriorMat) interiorHasDoorMat = true;
          if (obj.geometry instanceof THREE.BoxGeometry) {
            const p = obj.geometry.parameters;
            if (p.height >= 0.1 && p.depth >= 0.04) {
              hasBulkyLockBlock = true;
            }
          }
        }
      });
      expect(interiorHasDoorMat).toBe(true);
      expect(hasBulkyLockBlock).toBe(false);

      const slidingRoots = findOpeningRoot(arch.group, 'D_TEST_SLIDING');
      const slidingFull = slidingRoots[0];
      const { smokedGlass, bronze } = getDoorFinishes(materials);
      expect(smokedGlass).not.toBe(materials.get('glass'));
      expect(smokedGlass.transparent).toBe(true);
      expect(smokedGlass.opacity).toBeGreaterThan(0);
      expect(smokedGlass.opacity).toBeLessThan(0.5);
      const slidingMaterials = new Set<THREE.Material>();
      slidingFull.traverse((obj) => {
        if (obj instanceof THREE.Mesh) slidingMaterials.add(obj.material);
        expect(obj.userData.deviceKind).not.toBe('lock');
      });
      expect(slidingMaterials.has(smokedGlass)).toBe(true);
      expect(slidingMaterials.has(bronze)).toBe(true);
      expect(slidingMaterials.has(doorInteriorMat)).toBe(false);
      expect(slidingFull.getObjectByName('smart_lock_body')).toBeUndefined();
    } finally {
      materials.dispose();
    }
  });

  it('verifies referenceResidence doors keep real solid wood/entry materials and entry-only lock', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials);
      const wallMat = materials.get('wall');

      for (const id of ['D_ENTRY', 'D_BED2', 'D_PBATH', 'D_MBATH', 'D_MASTER']) {
        const roots = findOpeningRoot(arch.group, id);
        expect(roots.length).toBeGreaterThan(0);
        roots[0].traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.material, `${id} must never reuse wall material`).not.toBe(wallMat);
          }
        });
      }

      const entryPivot = arch.group.getObjectByName('opening_pivot_D_ENTRY');
      expect(entryPivot?.userData.deviceKind).toBe('lock');
      expect(entryPivot?.getObjectByName('smart_lock_body')).toBeDefined();

      for (const interiorId of ['D_BED2', 'D_PBATH', 'D_MBATH', 'D_MASTER']) {
        const pivot = arch.group.getObjectByName(`opening_pivot_${interiorId}`);
        expect(pivot).toBeDefined();
        expect(pivot?.userData.deviceKind).toBe('contact');
        expect(pivot?.getObjectByName('smart_lock_body')).toBeUndefined();
      }
    } finally {
      materials.dispose();
    }
  });

  it('upgrades smart_lock_hardware into a grounded 980x90x2150mm combo asset with flush AssetFxLab pedestal alignment', () => {
    const asset = getAssetDefinition('smart_lock_hardware');
    expect(asset).toBeDefined();
    expect(asset?.nameZh).toBe('智能门锁入户门');
    expect(asset?.pivotY).toBe('bottom');
    expect(asset?.defaultElevationMm).toBe(0);
    expect(asset?.defaultSize).toEqual({ width: 980, depth: 90, height: 2150 });

    const materials = createWhiteModelMaterials('night');
    try {
      const built = asset!.build({
        size: asset!.defaultSize,
        materials,
        showEdges: true,
      });
      built.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(built);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.002);
      expect(box.min.y).toBeLessThanOrEqual(0.002);
      expect(size.x).toBeCloseTo(0.98, 2);
      expect(size.y).toBeCloseTo(2.15, 2);
      expect(size.z).toBeCloseTo(0.09, 2);
      expect(Math.abs(center.z)).toBeLessThan(0.002);

      const lockNode = built.getObjectByName('smart_lock_body');
      expect(lockNode).toBeDefined();
      expect(lockNode?.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);
      expect(built.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);

      const nodeAnchorWorld = lockNode!.localToWorld(
        (lockNode!.userData.lockAnchorLocal as THREE.Vector3).clone()
      );
      const rootAnchorWorld = built.localToWorld(
        (built.userData.lockAnchorLocal as THREE.Vector3).clone()
      );
      expect(nodeAnchorWorld.distanceTo(rootAnchorWorld)).toBeLessThan(1e-5);

      const usedMats = new Set<THREE.Material>();
      built.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
          usedMats.add(obj.material);
        }
      });
      expect(usedMats.has(materials.get('doorEntry'))).toBe(true);
      expect(usedMats.has(materials.get('windowFrame'))).toBe(true);
      expect(usedMats.has(materials.get('applianceGunmetal'))).toBe(true);
      expect(usedMats.has(materials.get('sanitaryMetal'))).toBe(true);

      // 校验 AssetFxLab 展台圆盘顶面 (y=0.06) 与 mountY 齐平，不嵌入底座 5mm
      const labSrc = fs.readFileSync(
        path.resolve(__dirname, '../src/viewer/AssetFxLab.tsx'),
        'utf8'
      );
      const slotLine = labSrc
        .split('\n')
        .find((l) => l.includes("assetId: 'smart_lock_hardware'"));
      expect(slotLine).toBeDefined();
      expect(slotLine).toContain('mountY: 0.06');
    } finally {
      materials.dispose();
    }
  });

  it('guarantees zero raycast intersection between door leaves/hardware and door frames/reveals across 25/50/75/100% open angles', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const fractions = [0, 0.25, 0.5, 0.75, 1];

    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials);
      arch.group.updateMatrixWorld(true);

      for (const openingId of ['D_ENTRY', 'D_BED2', 'D_PBATH', 'D_MBATH', 'D_MASTER']) {
        const openingRoot = findOpeningRoot(arch.group, openingId)[0];
        const pivot = arch.group.getObjectByName(`opening_pivot_${openingId}`);
        expect(openingRoot, `${openingId} root exists`).toBeDefined();
        expect(pivot, `${openingId} pivot exists`).toBeDefined();

        const movingMeshes: THREE.Mesh[] = [];
        const staticMeshes: THREE.Mesh[] = [];
        const pivotSet = new Set<THREE.Object3D>();
        pivot!.traverse((obj) => {
          pivotSet.add(obj);
          if (obj instanceof THREE.Mesh) movingMeshes.push(obj);
        });
        openingRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh && !pivotSet.has(obj)) {
            staticMeshes.push(obj);
          }
        });

        expect(movingMeshes.length).toBeGreaterThan(0);
        expect(staticMeshes.length).toBeGreaterThan(0);

        const closedRad = (pivot!.userData.closedRad as number) ?? 0;
        const openRad = pivot!.userData.openRad as number;

        for (const f of fractions) {
          pivot!.rotation.y = closedRad + (openRad - closedRad) * f;
          arch.group.updateMatrixWorld(true);
          const hits = findRaycastIntersections(movingMeshes, staticMeshes);
          expect(
            hits,
            `${openingId} at ${(f * 100).toFixed(0)}% open angle must have 0 frame/reveal intersections`
          ).toHaveLength(0);
        }
      }

      // 同样检查一体化组合资产 smart_lock_hardware 在四个开度下零相交
      const comboAsset = getAssetDefinition('smart_lock_hardware')!;
      const comboBuilt = comboAsset.build({
        size: comboAsset.defaultSize,
        materials,
        showEdges: false,
      });
      comboBuilt.updateMatrixWorld(true);
      let comboPivot: THREE.Object3D | null = null;
      comboBuilt.traverse((obj) => {
        if (!comboPivot && typeof obj.userData.openRad === 'number') {
          comboPivot = obj;
        }
      });
      expect(comboPivot).not.toBeNull();
      const comboPivotSet = new Set<THREE.Object3D>();
      const comboMoving: THREE.Mesh[] = [];
      const comboStatic: THREE.Mesh[] = [];
      comboPivot!.traverse((obj) => {
        comboPivotSet.add(obj);
        if (obj instanceof THREE.Mesh) comboMoving.push(obj);
      });
      comboBuilt.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !comboPivotSet.has(obj)) {
          comboStatic.push(obj);
        }
      });
      for (const f of fractions) {
        comboPivot!.rotation.y = (comboPivot!.userData.openRad as number) * f;
        comboBuilt.updateMatrixWorld(true);
        const hits = findRaycastIntersections(comboMoving, comboStatic);
        expect(hits, `smart_lock_hardware at ${(f * 100).toFixed(0)}%`).toHaveLength(0);
      }
    } finally {
      materials.dispose();
    }
  });

  it('prevents any bounding-box overlap between sliding_door leaves, stiles, track, and side jambs', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'sliding_gap_check', name: 'Sliding Gap Check', unit: 'mm' },
      walls: [{ id: 'W_SLIDE', start: [0, 0], end: [4000, 0], type: 'interior', thickness: 120 }],
      openings: [{ id: 'D_SLIDE', wallId: 'W_SLIDE', type: 'sliding_door', offsetAlongWall: 2000, width: 1800 }],
      rooms: [],
      items: [],
    };
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');
    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials);
      arch.group.updateMatrixWorld(true);

      const slideRoot = findOpeningRoot(arch.group, 'D_SLIDE')[0];
      expect(slideRoot).toBeDefined();

      const { smokedGlass, bronze, champagne } = getDoorFinishes(materials);
      const frameMeshes: THREE.Mesh[] = [];
      const doorMeshes: THREE.Mesh[] = [];
      slideRoot.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.material === smokedGlass) {
          doorMeshes.push(obj);
        } else if (obj.material === materials.get('windowFrame') || obj.material === bronze || obj.material === champagne) {
          frameMeshes.push(obj);
        }
      });
      expect(doorMeshes.length).toBeGreaterThan(0);
      expect(frameMeshes.length).toBeGreaterThanOrEqual(3);
      const tracks = new Set<number>();
      for (const pane of doorMeshes) {
        const position = pane.geometry.getAttribute('position');
        for (let index = 0; index < position.count; index++) {
          tracks.add(Math.round(1000 * position.getZ(index)));
        }
      }
      expect([...tracks].sort((first, second) => first - second)).toEqual([-20, -12, 12, 20]);

      // 射线截面核验 doorMeshes vs frameMeshes（包含左右门套、顶轨、竖挺）零实心重合
      const hits = findRaycastIntersections(doorMeshes, frameMeshes);
      expect(hits).toHaveLength(0);
    } finally {
      materials.dispose();
    }
  });

  it('seals the 94cm bedroom_2↔dining_room wall/door gap at x=3230, y=2650..3590 and verifies closed exterior shell (#354)', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });

    // 1. Exterior walls form a watertight closed polygon loop (0mm gap at every corner)
    const exteriorWalls = compiled.spec.walls.filter((w) => w.type === 'exterior');
    expect(exteriorWalls.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < exteriorWalls.length; i++) {
      const cur = exteriorWalls[i];
      const next = exteriorWalls[(i + 1) % exteriorWalls.length];
      const cornerGap = Math.hypot(cur.end[0] - next.start[0], cur.end[1] - next.start[1]);
      expect(cornerGap, `exterior gap between ${cur.id} and ${next.id}`).toBeLessThanOrEqual(1);
    }

    // 2. W_BED2_E spans full y=0..3590 without the legacy 94cm gap, and hosts interior door D_BED2
    const bed2East = compiled.spec.walls.find((w) => w.id === 'W_BED2_E');
    expect(bed2East).toBeDefined();
    expect(bed2East!.start).toEqual([3230, 0]);
    expect(bed2East!.end).toEqual([3230, 3590]);

    const bed2Door = compiled.spec.openings.find((o) => o.id === 'D_BED2');
    expect(bed2Door).toBeDefined();
    expect(bed2Door!.wallId).toBe('W_BED2_E');
    expect(bed2Door!.type).toBe('interior_door');
    const bed2DoorWidth = bed2Door!.width ?? 800;
    const doorMinY = bed2Door!.offsetAlongWall - bed2DoorWidth / 2;
    const doorMaxY = bed2Door!.offsetAlongWall + bed2DoorWidth / 2;
    expect(doorMinY).toBeGreaterThan(2650);
    expect(doorMaxY).toBeLessThan(3590);

    // 3. Every opening lies strictly within its host wall with >= 18mm margin on both ends
    for (const op of compiled.spec.openings) {
      const host = compiled.spec.walls.find((w) => w.id === op.wallId);
      expect(host, `host wall ${op.wallId} exists for ${op.id}`).toBeDefined();
      const wallLen = Math.hypot(host!.end[0] - host!.start[0], host!.end[1] - host!.start[1]);
      const opWidth = op.width ?? 800;
      expect(op.offsetAlongWall - opWidth / 2, `${op.id} start margin`).toBeGreaterThanOrEqual(18);
      expect(wallLen - (op.offsetAlongWall + opWidth / 2), `${op.id} end margin`).toBeGreaterThanOrEqual(18);
    }

    // 4. Physical 3D raycast across x=3230 from bedroom_2 (x=2800) to dining_room (x=3700)
    //    must hit solid architecture (wall pier / header / closed door leaf) at every height & y sample
    const materials = createWhiteModelMaterials('night');
    try {
      const arch = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials);
      arch.group.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster();
      const archMeshes: THREE.Mesh[] = [];
      arch.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) archMeshes.push(obj);
      });

      const ySamplesMm = [2680, 2715, 2850, 3115, 3400, 3515];
      const hSamplesMm = [400, 1200, 2400];
      for (const yMm of ySamplesMm) {
        for (const hMm of hSamplesMm) {
          raycaster.set(
            new THREE.Vector3(2.8, hMm / 1000, yMm / 1000),
            new THREE.Vector3(1, 0, 0)
          );
          raycaster.far = 0.9;
          const hits = raycaster.intersectObjects(archMeshes, false);
          expect(
            hits.length,
            `solid barrier expected across x=3230 at y=${yMm}mm, h=${hMm}mm (no #354 light-leak gap)`
          ).toBeGreaterThan(0);
        }
      }
      // Also verify from dining_room side (-X) at the south corner junction y=3560mm
      raycaster.set(new THREE.Vector3(3.7, 1.2, 3.56), new THREE.Vector3(-1, 0, 0));
      raycaster.far = 0.9;
      expect(raycaster.intersectObjects(archMeshes, false).length).toBeGreaterThan(0);
    } finally {
      materials.dispose();
    }
  });
});
