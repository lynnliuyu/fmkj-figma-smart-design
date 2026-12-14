import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  computeHeroPlanCameraHeight,
  createBlueprintMorphController,
} from '../src/smart/blueprintMorph3D';
import {
  APPLE_PLAN_MARGIN_MM,
  PLAN_PALETTES,
  WARM_PLAN_MARGIN_MM,
  computePlanCanvasLayout,
  resolvePlanMarginMm,
  resolvePlanTextureSize,
} from '../src/smart/blueprintPlanTexture';
import {
  OPTICAL_FLOOR_SWEEP_END,
  OPTICAL_FLOOR_SWEEP_START,
  OPTICAL_SWEEP_COLORS,
  createLaserScanlineController,
  evaluateBlueprintSoftDissolve,
  sampleOpticalSweep,
} from '../src/smart/laserScanline3D';

function compilePlan(id: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === id) ?? DEMO_FLOOR_PLANS[0];
  return compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
}

describe('Issue #553: 4K architectural blueprint texture & cinematic optical sweep', () => {
  it('resolves 4096 supersampling on desktop and adapts down to 2048 on mobile/constrained devices', () => {
    expect(resolvePlanTextureSize({ innerWidth: 1440, coarsePointer: false, deviceMemoryGb: 8, maxTextureSize: 8192 })).toBe(4096);
    expect(resolvePlanTextureSize({ innerWidth: 768, coarsePointer: false, deviceMemoryGb: 8, maxTextureSize: 8192 })).toBe(2048);
    expect(resolvePlanTextureSize({ innerWidth: 1440, coarsePointer: true, deviceMemoryGb: 8, maxTextureSize: 8192 })).toBe(2048);
    expect(resolvePlanTextureSize({ innerWidth: 1440, coarsePointer: false, deviceMemoryGb: 2, maxTextureSize: 8192 })).toBe(2048);
    expect(resolvePlanTextureSize({ innerWidth: 1440, coarsePointer: false, deviceMemoryGb: 8, maxTextureSize: 2048 })).toBe(2048);
  });

  it('tightens apple-mode margins and computes uniform aspect-preserving 4K layout', () => {
    expect(resolvePlanMarginMm('apple')).toBe(APPLE_PLAN_MARGIN_MM);
    expect(resolvePlanMarginMm('warm')).toBe(WARM_PLAN_MARGIN_MM);
    expect(APPLE_PLAN_MARGIN_MM).toBeLessThan(WARM_PLAN_MARGIN_MM);

    const layout4k = computePlanCanvasLayout(12000, 9600, 4096);
    expect(layout4k.pxW).toBe(4096);
    expect(layout4k.pxH).toBe(Math.round((4096 * 9600) / 12000));
    expect(layout4k.supersample).toBe(2);
    // 严格均匀 px/mm，避免非等比拉伸文字与门扇圆弧
    expect(layout4k.pxW / 12000).toBeCloseTo(layout4k.pxH / 9600, 3);

    const layout2k = computePlanCanvasLayout(10000, 14000, 2048);
    expect(layout2k.pxH).toBe(2048);
    expect(layout2k.supersample).toBe(1);
    expect(layout2k.pxW / 10000).toBeCloseTo(layout2k.pxH / 14000, 3);
  });

  it('frames hero 2D plan generously without clipping portrait viewports', () => {
    const landscapeH = computeHeroPlanCameraHeight(12, 16 / 9, 24);
    expect(landscapeH).toBeLessThan(12 * 3.5);
    expect(landscapeH).toBeGreaterThan(12 * 3.0);

    const portraitH = computeHeroPlanCameraHeight(12, 390 / 844, 24);
    expect(portraitH).toBeGreaterThan(landscapeH);
  });

  it('replaces fluorescent green with obsidian/warm-champagne & porcelain-white architectural palettes', () => {
    // 暗夜黑曜石与日间暖瓷白高对比度配色
    expect(PLAN_PALETTES.dark.paper).toBe('#0c0d10');
    expect(PLAN_PALETTES.apple.paper).toBe('#f6f3ed');
    expect(OPTICAL_SWEEP_COLORS.dark.core).not.toBe(0x3be8c8);
    expect(OPTICAL_SWEEP_COLORS.dark.glow).not.toBe(0x3be8c8);
    expect(OPTICAL_SWEEP_COLORS.light.core).not.toBe(0x3be8c8);
    expect(OPTICAL_SWEEP_COLORS.light.glow).not.toBe(0x3be8c8);
  });

  it('disables 2D floor optical sweep and 3D laser scanline geometry across 0..1 (#610)', () => {
    const maxH = 2.8;
    for (const p of [0, OPTICAL_FLOOR_SWEEP_START, (OPTICAL_FLOOR_SWEEP_START + OPTICAL_FLOOR_SWEEP_END) * 0.5, 0.25, 0.28, 0.37, 0.45, 0.65, 0.95, 1]) {
      const sample = sampleOpticalSweep(p, maxH);
      expect(sample, `sampleOpticalSweep(${p})`).toEqual({
        visible: false,
        scanYM: 0,
        envelope: 0,
        floorSweep: 0,
        sweepPhase: 0,
      });
    }

    const compiled = compilePlan('reference_residence_110');
    const scan = createLaserScanlineController(compiled.boundsMm, 2720);
    try {
      expect(scan.root.children).toHaveLength(0);
      expect(scan.root.getObjectByName('laser_scan_plane')).toBeUndefined();
      expect(scan.root.getObjectByName('laser_scan_curtain')).toBeUndefined();
      expect(scan.update(0.08, 'night', 0.5)).toEqual({ visible: false, scanYM: 0, intensity: 0 });
      expect(scan.update(0.3, 'sunny', 1.2)).toEqual({ visible: false, scanYM: 0, intensity: 0 });
      expect(scan.update(0.3, 'night', 1.2)).toEqual({ visible: false, scanYM: 0, intensity: 0 });
      expect(scan.update(1, 'night', 4.0)).toEqual({ visible: false, scanYM: 0, intensity: 0 });
      expect(scan.root.visible).toBe(false);
    } finally {
      scan.dispose();
    }
  });

  it('cross-dissolves 2D blueprint smoothly into 3D without laser scanlines across 110㎡ & 180㎡ in night and sunny themes (#610)', () => {
    for (const planId of ['reference_residence_110', 'villa_garage_180']) {
      const compiled = compilePlan(planId);
      const materials = createWhiteModelMaterials('night');
      const built = buildThreeFloorPlan(compiled, materials);
      const morph = createBlueprintMorphController(compiled, { paperStyle: 'apple', maxAnisotropy: 16 });
      const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 120);
      const target = new THREE.Vector3();
      const finalCam = new THREE.Vector3(12, 10, 14);
      const finalTarget = new THREE.Vector3(5, 0.2, 5);
      try {
        for (const theme of ['night', 'sunny'] as const) {
          for (const p of [0, 0.12, 0.25, 0.45, 0.65, 1]) {
            morph.applyHeroProgress(p, theme, built, camera, target, finalCam, finalTarget, 32);
            expect(morph.getLaserScanlineState()).toEqual({ visible: false, scanYM: 0, intensity: 0 });
          }
          expect(morph.root.visible).toBe(false);
        }
        // warm 模式下同样为连续交叉溶解，无扫描截断与跳变
        let prevWarmTotal = 0;
        for (let i = 0; i <= 50; i++) {
          const p = i / 50;
          const d = evaluateBlueprintSoftDissolve(p, 'warm');
          const sum = d.rawSheetOpacity + d.normSheetOpacity;
          if (i > 0) expect(Math.abs(sum - prevWarmTotal)).toBeLessThan(0.28);
          prevWarmTotal = sum;
        }
      } finally {
        morph.dispose();
        built.disposeDynamicMaterials();
        materials.dispose();
      }
    }
  });
});
