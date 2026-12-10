import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, classifyAssetMaterialGroup, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  createBlueprintMorphController,
  evaluateFurniturePopIn,
} from '../src/smart/blueprintMorph3D';

function compileReference() {
  const plan =
    DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110') ?? DEMO_FLOOR_PLANS[0];
  return compileFloorPlan(plan, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
}

describe('Issue #402: Bouncy furniture pop-in & crisp apple-mode 2D plan', () => {
  it('evaluateFurniturePopIn produces clear overshoot, non-negative upward hop, and exact settle invariants', () => {
    for (const tier of [0, 1] as const) {
      const start = evaluateFurniturePopIn(0, tier);
      expect(start.visible).toBe(false);
      expect(start.scaleY).toBeLessThan(0.001);
      expect(start.offsetY).toBe(0);

      let maxScaleY = 0;
      let maxScaleXZ = 0;
      let maxOffsetY = 0;
      let minOffsetY = Infinity;
      for (let i = 1; i < 200; i++) {
        const t = i / 200;
        const s = evaluateFurniturePopIn(t, tier);
        expect(s.visible).toBe(true);
        expect(s.offsetY, `tier ${tier} t=${t} never clips below floor`).toBeGreaterThanOrEqual(0);
        maxScaleY = Math.max(maxScaleY, s.scaleY);
        maxScaleXZ = Math.max(maxScaleXZ, s.scaleXZ);
        maxOffsetY = Math.max(maxOffsetY, s.offsetY);
        minOffsetY = Math.min(minOffsetY, s.offsetY);
      }

      // 明确弹性过冲与轻盈向上跃出（绝不下穿地板）
      expect(maxScaleY, `tier ${tier} maxScaleY`).toBeGreaterThan(1.08);
      expect(maxScaleY, `tier ${tier} maxScaleY upper`).toBeLessThanOrEqual(1.18);
      expect(maxScaleXZ, `tier ${tier} maxScaleXZ`).toBeGreaterThan(1.04);
      expect(maxScaleXZ, `tier ${tier} maxScaleXZ upper`).toBeLessThanOrEqual(1.12);
      expect(maxOffsetY, `tier ${tier} maxOffsetY`).toBeGreaterThan(0.04);
      expect(maxOffsetY, `tier ${tier} maxOffsetY upper`).toBeLessThanOrEqual(0.14);
      expect(minOffsetY).toBeGreaterThanOrEqual(0);

      // 硬性落定不变量
      const end = evaluateFurniturePopIn(1, tier);
      expect(end).toEqual({ visible: true, scaleXZ: 1, scaleY: 1, offsetY: 0 });
    }
  });

  it('staggers furniture pop-in across L4 with overshoot and strictly locks all items at p=1 and skip(3d)', () => {
    const compiled = compileReference();
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const morph = createBlueprintMorphController(compiled, {
      paperStyle: 'apple',
      maxAnisotropy: 16,
    });
    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 120);
    const target = new THREE.Vector3();
    const finalCamPos = new THREE.Vector3(12, 10, 14);
    const finalTarget = new THREE.Vector3(5, 0.2, 5);

    const furnitureEntries = compiled.resolvedItems
      .filter((item) => {
        const g = classifyAssetMaterialGroup(item.asset);
        return g !== 'device' && item.asset.category !== 'mep';
      })
      .map((item) => ({ id: item.spec.id, baseY: item.elevationMm / 1000 }));

    try {
      // p = 0 apple 模式：跳过 rawHeroSheetMat (sheetMesh)，直接显示清晰程序化 normSheetMesh 且无白雾
      morph.applyHeroProgress(0, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      const meshes = morph.root.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
      const rawSheet = meshes[0];
      const normSheet = meshes[1];
      expect(rawSheet.visible).toBe(false);
      expect(normSheet.visible).toBe(true);
      const normMat = normSheet.material as THREE.ShaderMaterial;
      expect(normMat.uniforms.uDissolve.value).toBe(1);
      expect(normMat.uniforms.uMistStrength.value).toBe(0);
      expect(normMat.uniforms.uOpacity.value).toBe(1);

      // L4 采样：检测错峰出现（部分已弹跳、部分尚在等待）以及真实过冲与 >= baseY 跃出
      let observedOvershootScaleY = 0;
      let observedHopAboveBaseY = 0;
      let observedStaggerSpread = false;

      for (let step = 0; step <= 44; step++) {
        const p = 0.5 + (step / 44) * 0.22;
        morph.applyHeroProgress(p, 'night', built, camera, target, finalCamPos, finalTarget, 32);
        let hiddenCount = 0;
        let activeCount = 0;
        for (const f of furnitureEntries) {
          const rec = built.itemGroups.get(f.id);
          if (!rec) continue;
          if (rec.group.scale.y <= 0.001) {
            hiddenCount++;
          } else {
            activeCount++;
            observedOvershootScaleY = Math.max(observedOvershootScaleY, rec.group.scale.y);
            const dy = rec.group.position.y - f.baseY;
            expect(dy, `${f.id} at p=${p.toFixed(3)} never sinks below floor`).toBeGreaterThanOrEqual(-1e-6);
            observedHopAboveBaseY = Math.max(observedHopAboveBaseY, dy);
          }
        }
        if (hiddenCount > 0 && activeCount > 0) {
          observedStaggerSpread = true;
        }
      }

      expect(observedStaggerSpread).toBe(true);
      expect(observedOvershootScaleY).toBeGreaterThan(1.08);
      expect(observedHopAboveBaseY).toBeGreaterThan(0.04);

      // 硬性落定不变量：p = 1 全部物品严格 scale=(1,1,1), position.y===baseY，且全部家具 visible===true
      const furnitureIdSet = new Set(furnitureEntries.map((f) => f.id));
      morph.applyHeroProgress(1, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      for (const item of compiled.resolvedItems) {
        const rec = built.itemGroups.get(item.spec.id);
        if (!rec) continue;
        if (furnitureIdSet.has(item.spec.id)) {
          expect(rec.group.visible, `${item.spec.id} visible at p=1`).toBe(true);
        }
        expect(rec.group.scale.x, `${item.spec.id} scale.x at p=1`).toBe(1);
        expect(rec.group.scale.y, `${item.spec.id} scale.y at p=1`).toBe(1);
        expect(rec.group.scale.z, `${item.spec.id} scale.z at p=1`).toBe(1);
        expect(rec.group.position.y, `${item.spec.id} baseY at p=1`).toBeCloseTo(
          item.elevationMm / 1000,
          6
        );
      }

      // skip('3d') 同样严格锁定所有物品
      morph.skip(built, '2d');
      morph.skip(built, '3d');
      for (const item of compiled.resolvedItems) {
        const rec = built.itemGroups.get(item.spec.id);
        if (!rec) continue;
        if (furnitureIdSet.has(item.spec.id)) {
          expect(rec.group.visible).toBe(true);
        }
        expect(rec.group.scale.x).toBe(1);
        expect(rec.group.scale.y).toBe(1);
        expect(rec.group.scale.z).toBe(1);
        expect(rec.group.position.y).toBeCloseTo(item.elevationMm / 1000, 6);
      }
    } finally {
      morph.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
