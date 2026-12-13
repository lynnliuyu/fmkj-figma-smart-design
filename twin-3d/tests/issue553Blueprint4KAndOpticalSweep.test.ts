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

  it('drives 2D floor optical sweep then continuous 3D elevation sweep with zero residue at 0 and 1', () => {
    const maxH = 2.8;
    expect(sampleOpticalSweep(0, maxH).visible).toBe(false);
    expect(sampleOpticalSweep(OPTICAL_FLOOR_SWEEP_START, maxH).visible).toBe(false);

    const floorMid = sampleOpticalSweep((OPTICAL_FLOOR_SWEEP_START + OPTICAL_FLOOR_SWEEP_END) * 0.5, maxH);
    expect(floorMid.visible).toBe(true);
    expect(floorMid.floorSweep).toBe(1);
    expect(floorMid.envelope).toBeGreaterThan(0.8);

    const rise28 = sampleOpticalSweep(0.28, maxH);
    const rise37 = sampleOpticalSweep(0.37, maxH);
    expect(rise28.visible && rise37.visible).toBe(true);
    expect(rise28.floorSweep).toBe(0);
    expect(rise37.scanYM).toBeGreaterThan(rise28.scanYM);

    expect(sampleOpticalSweep(0.95, maxH).visible).toBe(false);
    expect(sampleOpticalSweep(1, maxH).visible).toBe(false);

    const compiled = compilePlan('reference_residence_110');
    const scan = createLaserScanlineController(compiled.boundsMm, 2720);
    try {
      const darkFloor = scan.update(0.08, 'night', 0.5);
      expect(darkFloor.visible).toBe(true);
      const dayMid = scan.update(0.3, 'sunny', 1.2);
      expect(dayMid.visible).toBe(true);
      const planeMat = (scan.root.getObjectByName('laser_scan_plane') as THREE.Mesh).material as THREE.ShaderMaterial;
      expect(planeMat.blending).toBe(THREE.NormalBlending);
      scan.update(0.3, 'night', 1.2);
      expect(planeMat.blending).toBe(THREE.AdditiveBlending);
      expect(scan.update(1, 'night', 4.0).visible).toBe(false);
    } finally {
      scan.dispose();
    }
  });

  it('keeps architectural ink lines crisp during wall extrusion and hidden on settled 2D/3D across 110㎡ & 180㎡', () => {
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
        morph.applyHeroProgress(0, 'night', built, camera, target, finalCam, finalTarget, 32);
        expect(morph.getLaserScanlineState().visible).toBe(false);
        morph.applyHeroProgress(0.28, 'night', built, camera, target, finalCam, finalTarget, 32);
        expect(morph.getLaserScanlineState().visible).toBe(true);
        morph.applyHeroProgress(1, 'night', built, camera, target, finalCam, finalTarget, 32);
        expect(morph.getLaserScanlineState().visible).toBe(false);
      } finally {
        morph.dispose();
      }
    }
  });
});
