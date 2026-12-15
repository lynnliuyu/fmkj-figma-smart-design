import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { StudioTheme, WhiteMaterialRole } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  createSmartEffectsController,
  resolveRoomShadowBudget,
} from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

describe('Issue #343: double-sided light-blocking walls, solid cabinets, and per-room shadow pool', () => {
  it('enables shadowSide=DoubleSide on walls in both solid and glass modes across all themes', () => {
    const materials = createWhiteModelMaterials('night');
    const themes: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];
    try {
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;

      for (const theme of themes) {
        materials.setTheme(theme);

        // 默认/切回实墙模式
        materials.setTranslucentMode(false);
        expect(wallMat.transparent).toBe(false);
        expect(wallMat.opacity).toBe(1);
        expect(wallMat.side).toBe(THREE.FrontSide);
        expect(wallMat.shadowSide).toBe(THREE.DoubleSide);

        // 切换玻璃透明墙模式：视觉仍保持单面透视，阴影保持双面阻光
        materials.setTranslucentMode(true);
        expect(wallMat.transparent).toBe(true);
        expect(wallMat.side).toBe(THREE.FrontSide);
        expect(wallMat.shadowSide).toBe(THREE.DoubleSide);
      }
    } finally {
      materials.dispose();
    }
  });

  it('tames night glass-wall clearcoat/sheen while keeping daytime glass highlights and truly opaque solid cabinets', () => {
    const materials = createWhiteModelMaterials('night');
    const cabinetRoles: WhiteMaterialRole[] = [
      'cabinet',
      'cabinetKitchen',
      'cabinetWardrobe',
      'cabinetWood',
      'cabinetAccent',
    ];
    try {
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;

      // 1. 夜间玻璃墙：进一步压低反光泛白与雾感（clearcoat 0.22 / sheen 0.10 / opacity 0.40）
      materials.setTheme('night');
      materials.setTranslucentMode(true);
      expect(wallMat.clearcoat).toBeCloseTo(0.22, 4);
      expect(wallMat.sheen).toBeCloseTo(0.1, 4);
      expect(wallMat.opacity).toBeCloseTo(0.4, 4);

      // 日间玻璃墙：保留既有通透高光层次（clearcoat 0.72 / sheen 0.50）
      materials.setTheme('sunny');
      expect(wallMat.clearcoat).toBeCloseTo(0.72, 4);
      expect(wallMat.sheen).toBeCloseTo(0.5, 4);

      // 玻璃墙模式下柜体恢复轻微通透感
      for (const role of cabinetRoles) {
        const cab = materials.get(role) as THREE.MeshPhysicalMaterial;
        expect(cab.transparent, `${role} translucent`).toBe(true);
        expect(cab.opacity, `${role} translucent opacity`).toBeLessThan(0.42);
        expect(cab.depthWrite, `${role} translucent depthWrite`).toBe(false);
      }

      // 2. 实墙模式（默认态）：所有柜体真不透明（transparent: false, opacity: 1）
      materials.setTranslucentMode(false);
      for (const role of cabinetRoles) {
        const cab = materials.get(role) as THREE.MeshPhysicalMaterial;
        expect(cab.transparent, `${role} solid transparent`).toBe(false);
        expect(cab.opacity, `${role} solid opacity`).toBe(1);
        expect(cab.depthWrite, `${role} solid depthWrite`).toBe(true);
      }
    } finally {
      materials.dispose();
    }
  });

  it('uses a fixed PointLight pool (<=7 room slots) with 1 invariant hero shadow slot to prevent shader recompiles (#689)', () => {
    expect(resolveRoomShadowBudget('lite')).toEqual({
      tier: 'lite',
      maxShadowLights: 1,
      shadowMapSize: 256,
    });
    expect(resolveRoomShadowBudget('balanced')).toEqual({
      tier: 'balanced',
      maxShadowLights: 1,
      shadowMapSize: 256,
    });
    expect(resolveRoomShadowBudget('high')).toEqual({
      tier: 'high',
      maxShadowLights: 1,
      shadowMapSize: 512,
    });

    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(compiled.roomMetrics.length).toBeGreaterThanOrEqual(5);

    const baseState = deriveSmartHomeState(compiled, 'home');
    const fx = createSmartEffectsController(compiled, { qualityTier: 'balanced' });
    try {
      const roomLightsGroup = fx.root.getObjectByName('fx_room_lights');
      expect(roomLightsGroup).not.toBeNull();
      const getRoomPointLights = (): THREE.PointLight[] =>
        (roomLightsGroup?.children.filter(
          (obj): obj is THREE.PointLight => obj instanceof THREE.PointLight
        ) ?? []);

      const allLights = getRoomPointLights();
      expect(allLights.length).toBe(Math.min(compiled.roomMetrics.length, 7));
      for (const pl of allLights) {
        expect(pl.visible).toBe(true);
        expect(pl.shadow.mapSize.width).toBe(256);
        expect(pl.shadow.mapSize.height).toBe(256);
        expect(pl.shadow.bias).toBeLessThan(0);
        expect(pl.shadow.normalBias).toBeGreaterThan(0);
        expect(pl.shadow.normalBias).toBeLessThan(0.03);
        expect(pl.shadow.autoUpdate).toBe(false);
      }

      // 1. 全关场景：所有槽位保持 visible=true & Slot 0 castShadow=true 不变（零重编译），但 intensity 归零且不重烘阴影
      const awayState = applySmartScene(baseState, 'away', compiled);
      fx.update(awayState, 0.016, 0.5, 'night', new Set());
      expect(allLights.filter((pl) => pl.visible)).toHaveLength(allLights.length);
      expect(allLights.filter((pl) => pl.castShadow)).toHaveLength(1);
      expect(allLights.every((pl) => pl.intensity === 0)).toBe(true);

      // 2. 夜间仅开单房灯：Slot 0 动态绑定到该亮灯房间并点亮，其余槽位保持 visible=true、intensity=0
      const targetRoomId = compiled.roomMetrics[0].id;
      const singleRoomState = {
        ...awayState,
        lights: awayState.lights.map((l) =>
          l.roomId === targetRoomId ? { ...l, on: true, brightness: 95, kelvin: 3200 } : l
        ),
      };
      for (let step = 0; step < 6; step++) {
        fx.update(singleRoomState, 0.2, 1.0 + step * 0.2, 'night', new Set());
      }
      const litCast = allLights.filter((pl) => pl.castShadow);
      expect(litCast).toHaveLength(1);
      expect(litCast[0].userData.roomId).toBe(targetRoomId);
      expect(litCast[0].intensity).toBeGreaterThan(0.5);
      expect(litCast[0].visible).toBe(true);
      for (const other of allLights) {
        if (other !== litCast[0]) {
          expect(other.castShadow).toBe(false);
          expect(other.visible).toBe(true);
          expect(other.intensity).toBe(0);
        }
      }

      // 3. 全屋开灯：Slot 0 始终指向面积最大的主房间，所有画质档位保持 1 盏主点光阴影不增减
      const allOnState = {
        ...awayState,
        lights: awayState.lights.map((l) => ({ ...l, on: true, brightness: 90, kelvin: 3500 })),
      };
      for (let step = 0; step < 6; step++) {
        fx.update(allOnState, 0.2, 3.0 + step * 0.2, 'night', new Set(), undefined, true, 'balanced');
      }
      const topRoomId = [...compiled.roomMetrics]
        .sort((a, b) => b.areaSqm - a.areaSqm || a.id.localeCompare(b.id))[0].id;
      const balancedCasters = allLights.filter((pl) => pl.castShadow);
      expect(balancedCasters).toHaveLength(1);
      expect(balancedCasters[0].userData.roomId).toBe(topRoomId);

      // 切至 high 档位：仍保持 1 盏固定阴影槽，shadowMapSize 升至 512
      fx.update(allOnState, 0.2, 5.4, 'night', new Set(), undefined, true, 'high');
      expect(allLights.filter((pl) => pl.castShadow)).toHaveLength(1);
      for (const pl of allLights) {
        expect(pl.shadow.mapSize.width).toBe(512);
      }

      // 日间保持 castShadow 标志不变（杜绝着色器重编译）且跳过阴影重烘
      fx.update(allOnState, 0.2, 5.8, 'sunny', new Set(), undefined, true, 'high');
      expect(allLights.filter((pl) => pl.castShadow)).toHaveLength(1);
      expect(allLights[0].shadow.needsUpdate).toBe(false);
    } finally {
      fx.dispose();
    }
  });
});
