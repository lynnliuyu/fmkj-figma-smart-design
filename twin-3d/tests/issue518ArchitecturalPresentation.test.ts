import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  createCameraFovDynamicBuffers,
  updateCameraFovBuffersInPlace,
  updateCameraOptics,
} from '../src/smart/cameraFovBuffer';
import { createLaserScanlineController, wallRise } from '../src/smart/laserScanline3D';
import { createPedestalShadow, createSandboxPedestal, fitPedestalShadow } from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

describe('#518 建筑展厅表现', () => {
  it('点灯第一帧即确定灯光与投影数量，亮度渐变期间不切换着色器组合', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition, getPreset: getZonePreset,
    });
    const home = deriveSmartHomeState(compiled, 'home');
    const effects = createSmartEffectsController(compiled, { qualityTier: 'high' });
    const cut = new Set<string>();
    const sample = () => {
      let lights = 0;
      let shadows = 0;
      let intensity = 0;
      effects.root.traverseVisible((node) => {
        if (!(node instanceof THREE.PointLight)) return;
        lights++;
        if (node.castShadow) shadows++;
        intensity += node.intensity;
      });
      return { lights, shadows, intensity };
    };
    try {
      effects.update(applySmartScene(home, 'away', compiled), 0, 0, 'night', cut);
      effects.update(home, 1 / 60, 0, 'night', cut);
      const first = sample();
      expect(first.shadows).toBeGreaterThan(0);
      for (let frame = 1; frame <= 60; frame++) {
        effects.update(home, 1 / 60, frame / 60, 'night', cut);
        expect(sample()).toMatchObject({ lights: first.lights, shadows: first.shadows });
      }
      expect(sample().intensity).toBeGreaterThan(first.intensity);
    } finally {
      effects.dispose();
    }
  });

  it('摄像头扇面从镜头连接到裁切边界，线段只绘制两端渐隐的贴地弧', () => {
    const buffers = createCameraFovDynamicBuffers(5000, 2.6);
    const { coneGeo, conePosAttr, sectorPosAttr, segments } = buffers;
    const lut = new Float32Array(720).fill(3200);
    for (const yaw of [0, 1.4, -2.8]) {
      updateCameraFovBuffersInPlace(buffers, lut, yaw, 90, 5000, 2.6, 0.025);
      expect(conePosAttr.count).toBe(segments * 2);
      for (let index = 0; index < conePosAttr.count; index++) {
        expect(conePosAttr.getY(index)).toBeCloseTo(0.026, 5);
        expect(Math.hypot(conePosAttr.getX(index), conePosAttr.getZ(index))).toBeCloseTo(3.2);
        const triangle = Math.floor(index / 2) * 3;
        expect(sectorPosAttr.getY(triangle) + 0.025).toBeCloseTo(2.6);
        const endpoint = triangle + 1 + index % 2;
        expect(sectorPosAttr.getX(endpoint)).toBe(conePosAttr.getX(index));
        expect(sectorPosAttr.getZ(endpoint)).toBe(conePosAttr.getZ(index));
      }
    }
    const colors = coneGeo.getAttribute('color');
    expect(colors.getW(0)).toBe(0);
    expect(colors.getW(segments)).toBeCloseTo(1);
    expect(colors.getW(colors.count - 1)).toBeCloseTo(0);
  });

  it('关闭摄像头后同时隐藏镜头光、扇面和投影，重新开启可恢复', () => {
    const rig = {
      sectorMesh: new THREE.Mesh(),
      sectorMat: new THREE.ShaderMaterial({
        uniforms: { uColorA: { value: new THREE.Color() }, uTime: { value: 0 }, uIntensity: { value: 0 } },
      }),
      arc: new THREE.LineSegments(),
      arcMat: new THREE.LineBasicMaterial(),
      podMat: new THREE.MeshBasicMaterial(),
    };
    for (const power of [1, 0, 1]) {
      updateCameraOptics(rig, power, true, false, 1);
      for (const part of [rig.sectorMesh, rig.arc, rig.podMat]) {
        expect(part.visible).toBe(power === 1);
      }
    }
  });

  it('外墙先起、隔墙柔顺接续，全程不挂载或显示任何激光扫描面/光幕 (#610)', () => {
    expect(wallRise(0.24, true, 0.5)).toBeGreaterThan(wallRise(0.24, false, 0.5));
    expect(wallRise(0.38, false, 1)).toBe(1);
    // 墙体拔起曲线全程单调平滑无跳变
    let prevExt = 0;
    let prevInt = 0;
    for (let i = 0; i <= 100; i++) {
      const p = i / 100;
      const ext = wallRise(p, true, 0.5);
      const intr = wallRise(p, false, 0.5);
      expect(ext).toBeGreaterThanOrEqual(prevExt);
      expect(intr).toBeGreaterThanOrEqual(prevInt);
      expect(ext - prevExt).toBeLessThan(0.2);
      expect(intr - prevInt).toBeLessThan(0.2);
      prevExt = ext;
      prevInt = intr;
    }

    const scan = createLaserScanlineController({
      minX: 0, minY: 0, maxX: 12000, maxY: 8000, centerX: 6000, centerY: 4000, width: 12000, depth: 8000,
    });
    expect(scan.root.children).toHaveLength(0);
    expect(scan.root.getObjectByName('laser_scan_plane')).toBeUndefined();
    expect(scan.root.getObjectByName('laser_scan_curtain')).toBeUndefined();
    for (const p of [0, 0.08, 0.25, 0.38, 0.45, 0.65, 0.76, 1]) {
      const state = scan.update(p, 'night');
      expect(state).toEqual({ visible: false, scanYM: 0, intensity: 0 });
      expect(scan.root.visible).toBe(false);
    }
    scan.dispose();
  });

  it('同一接影面适配不同户型，覆盖台座且不与底板共面', () => {
    const ground = createPedestalShadow();
    for (const plan of DEMO_FLOOR_PLANS) {
      const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const deck = createSandboxPedestal(compiled);
      fitPedestalShadow(ground, compiled);
      const bounds = new THREE.Box3().setFromObject(deck.root);
      const shadow = new THREE.Box3().setFromObject(ground);
      expect(shadow.max.y).toBeLessThan(deck.pedestalBottomY);
      for (const axis of ['x', 'z'] as const) {
        expect(shadow.min[axis]).toBeLessThan(bounds.min[axis]);
        expect(shadow.max[axis]).toBeGreaterThan(bounds.max[axis]);
      }
      deck.dispose();
    }
    ground.geometry.dispose();
    ground.material.dispose();
  });
});
