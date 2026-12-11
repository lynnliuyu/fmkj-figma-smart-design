import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { mm } from '../src/core/geometryUtils';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import {
  computeHeroIsoPose,
  HERO_ISO_DESKTOP_MAX_HALF_X,
  HERO_ISO_DESKTOP_MAX_HALF_Y,
} from '../src/viewer/FloorPlanViewport';

type Compiled = ReturnType<typeof compileFloorPlan>;

/** 把户型墙体顶端点投影到 NDC，返回实墙外轮廓的屏幕包围盒（与 computeHeroIsoPose 同一套透视数学）。 */
function projectWallBounds(compiled: Compiled, aspect: number) {
  const pose = computeHeroIsoPose(compiled, aspect);
  const cam = new THREE.PerspectiveCamera(pose.fov, aspect, 0.1, 500);
  cam.position.copy(pose.pos);
  cam.lookAt(pose.target);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const v = new THREE.Vector3();
  for (const w of compiled.spec.walls) {
    const h = mm(w.height ?? compiled.standards.architecture.ceilingHeight);
    for (const pt of [w.start, w.end]) {
      for (const y of [0, h]) {
        v.set(mm(pt[0]), y, mm(pt[1])).project(cam);
        minX = Math.min(minX, v.x);
        maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
      }
    }
  }
  return { pose, minX, maxX, minY, maxY };
}

const compile = (plan: typeof REFERENCE_RESIDENCE_PLAN) =>
  compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });

describe('Issue #468 hero overview camera: large architectural framing', () => {
  const plans = [
    ['110㎡ 示例 01', compile(REFERENCE_RESIDENCE_PLAN)],
    ['180㎡ 别墅示例 02', compile(VILLA_GARAGE_180_PLAN)],
  ] as const;

  it('targets a wide desktop safe area close to boss-target-view.png proportions', () => {
    expect(HERO_ISO_DESKTOP_MAX_HALF_X).toBeGreaterThanOrEqual(0.8);
    expect(HERO_ISO_DESKTOP_MAX_HALF_Y).toBeGreaterThanOrEqual(0.86);
    expect(HERO_ISO_DESKTOP_MAX_HALF_X).toBeLessThan(0.95);
    expect(HERO_ISO_DESKTOP_MAX_HALF_Y).toBeLessThan(0.95);
  });

  it.each(plans)('%s: desktop 1440×900 walls fill the stage yet never crop at the edges', (_label, compiled) => {
    const { minX, maxX, minY, maxY } = projectWallBounds(compiled, 1440 / 900);
    // 不裁切：全部实墙顶点都留在视口内
    expect(minX).toBeGreaterThan(-0.98);
    expect(maxX).toBeLessThan(0.98);
    expect(minY).toBeGreaterThan(-0.98);
    expect(maxY).toBeLessThan(0.98);
    // 大视野：实墙投影至少横向铺开 1.4 NDC（≈ 70% 视宽，旧版 ≈ 52%）或纵向铺开 1.5 NDC
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    expect(spanX >= 1.4 || spanY >= 1.5).toBe(true);
    // 画面居中：桌面以实墙外轮廓水平居中，左右余量差 < 0.06 NDC
    expect(Math.abs(1 + minX - (1 - maxX))).toBeLessThan(0.06);
  });

  it.each(plans)('%s: mobile 390×844 keeps the whole house in frame', (_label, compiled) => {
    const { minX, maxX, minY, maxY } = projectWallBounds(compiled, 390 / 844);
    expect(minX).toBeGreaterThan(-1);
    expect(maxX).toBeLessThan(1);
    expect(minY).toBeGreaterThan(-1);
    expect(maxY).toBeLessThan(1);
  });

  it('keeps an elegant overhead tilt (30°–40° elevation) for the desktop overview', () => {
    const compiled = plans[1][1];
    const { pose } = projectWallBounds(compiled, 1440 / 900);
    const d = pose.pos.clone().sub(pose.target).normalize();
    const elevationDeg = THREE.MathUtils.radToDeg(Math.asin(d.y));
    expect(elevationDeg).toBeGreaterThan(30);
    expect(elevationDeg).toBeLessThan(40);
  });
});
