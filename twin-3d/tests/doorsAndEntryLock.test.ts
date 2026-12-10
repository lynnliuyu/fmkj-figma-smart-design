import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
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

describe('Issue #419: solid door materials, frames, entry-only smart lock & integrated combo asset', () => {
  const ALL_THEMES: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];

  it('keeps doorEntry and doorInterior strictly opaque across all 4 themes and translucent blends', () => {
    const materials = createWhiteModelMaterials('night');
    const blends = [0, 0.25, 0.5, 0.75, 1];
    try {
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;
      const doorEntryMat = materials.get('doorEntry') as THREE.MeshPhysicalMaterial;
      const doorInteriorMat = materials.get('doorInterior') as THREE.MeshStandardMaterial;

      for (const theme of ALL_THEMES) {
        materials.setTheme(theme);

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

      // 4. 检查推拉门使用 doorInterior 门扇 + 门套，且不带智能锁
      const slidingRoots = findOpeningRoot(arch.group, 'D_TEST_SLIDING');
      const slidingFull = slidingRoots[0];
      let slidingHasDoorMat = false;
      slidingFull.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === doorInteriorMat) {
          slidingHasDoorMat = true;
        }
        expect(obj.userData.deviceKind).not.toBe('lock');
      });
      expect(slidingHasDoorMat).toBe(true);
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

      for (const id of ['D_ENTRY', 'D_PBATH', 'D_MBATH', 'D_MASTER']) {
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

      for (const interiorId of ['D_PBATH', 'D_MBATH', 'D_MASTER']) {
        const pivot = arch.group.getObjectByName(`opening_pivot_${interiorId}`);
        expect(pivot).toBeDefined();
        expect(pivot?.userData.deviceKind).toBe('contact');
        expect(pivot?.getObjectByName('smart_lock_body')).toBeUndefined();
      }
    } finally {
      materials.dispose();
    }
  });

  it('upgrades smart_lock_hardware into a grounded full-height entry door + smart lock combo asset', () => {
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
      box.getSize(size);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.005);
      expect(box.min.y).toBeLessThanOrEqual(0.005);
      expect(size.x).toBeCloseTo(0.98, 2);
      expect(size.y).toBeCloseTo(2.15, 2);

      const lockNode = built.getObjectByName('smart_lock_body');
      expect(lockNode).toBeDefined();
      expect(lockNode?.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);
      expect(built.userData.lockAnchorLocal).toBeInstanceOf(THREE.Vector3);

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
    } finally {
      materials.dispose();
    }
  });
});
