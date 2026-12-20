import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { computeRoomLightPowerTargets } from '../src/core/cyclesLightmapSystem';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import {
  buildArchitecturalStudioSoftboxScene,
  resolveStudioEnvIntensity,
  STUDIO_SOFTBOX_PANELS,
} from '../src/core/studioSoftboxEnv';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { FloorPlanStudioEngine } from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { createFirstPersonCeilingController } from '../src/smart/firstPersonCeiling3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import { shouldHideWifiCoverageByDefault } from '../src/viewer/client3dBootPolicy';
import { resolveInitialUrlDirectorFlags } from '../src/viewer/reelDirector';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };
const compiled110 = compileFloorPlan(DEMO_FLOOR_PLANS[0], registry);
const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, registry);

describe('Issue #778 · 方案 A「3D 第一眼视觉脱胎换骨包」四大支柱门禁', () => {
  it('支柱 1：默认首屏彻底隐藏 Wi-Fi 半空波纹环，手动开启后贴地投影且低透明收敛', () => {
    for (const embedMode of ['standalone', 'hero', 'design', 'share'] as const) {
      expect(shouldHideWifiCoverageByDefault({ embedMode, shareMode: 'none' })).toBe(true);
    }

    const engine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    try {
      expect(engine.getSnapshot().wifiCoverageVisible).toBe(false);
      engine.setWifiCoverageVisible(true);
      expect(engine.getSnapshot().wifiCoverageVisible).toBe(true);
    } finally {
      engine.dispose();
    }

    const fx = createSmartEffectsController(compiled110);
    const home = deriveSmartHomeState(compiled110, 'home');
    try {
      // 默认关闭：0 Wi-Fi 网格
      fx.update(home, 0.016, 1.0, 'night', new Set(), undefined, false);
      const wifiGroup = fx.root.getObjectByName('fx_wifi_coverage')!;
      expect(wifiGroup.visible).toBe(false);
      expect(wifiGroup.children).toHaveLength(0);

      // 手动开启：贴地投影（距房间地面约 55mm，绝不浮在 2.6m 半空）且透明度收敛
      fx.update(home, 0.016, 1.2, 'night', new Set(), undefined, true);
      fx.root.updateWorldMatrix(true, true);
      expect(wifiGroup.visible).toBe(true);
      const centre = new THREE.Vector3();
      const maxRoomFloorM = Math.max(0, ...compiled110.spec.rooms.map((r) => (r.floorElevationMm ?? 0) / 1000));
      wifiGroup.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.userData.fxShaderKind === 'wifi_origin_wave') {
          centre.fromBufferAttribute(o.geometry.getAttribute('position'), 0).applyMatrix4(o.matrixWorld);
          expect(centre.y).toBeGreaterThanOrEqual(0.03);
          expect(centre.y).toBeLessThanOrEqual(maxRoomFloorM + 0.08);
          expect(o.material.uniforms.uWaveOpacity.value).toBeLessThanOrEqual(0.36);
          expect(o.material.uniforms.uFieldOpacity.value).toBeLessThanOrEqual(0.05);
        }
      });
    } finally {
      fx.dispose();
    }
  });

  it('支柱 2：默认实体厚墙（translucentMode=false）+ 智能前墙半高切墙，旧 host set_theme 不强刷半透，手动切换与第一人称全高恢复均正常', () => {
    expect(resolveInitialUrlDirectorFlags(new URLSearchParams(''), 'hero').initialTranslucent).toBe(false);
    expect(resolveInitialUrlDirectorFlags(new URLSearchParams('translucent=1'), 'standalone').initialTranslucent).toBe(true);

    const engine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    try {
      expect(engine.getSnapshot().translucentMode).toBe(false);

      // 模拟旧宿主页在 ready / 滑动时间时发来的 legacy translucentMode: true，保持实体墙不被覆写
      const res = engine.receiveRawMessage({
        kind: 'eevee:set_theme',
        theme: 'night',
        solarHour: 21.3,
        weather: 'clear',
        translucentMode: true,
      });
      expect(res.ok).toBe(true);
      expect(engine.getSnapshot().translucentMode).toBe(false);

      // 用户手动切换半透/实体墙与显式 eevee:set_mood 依旧完全可用
      engine.setTranslucentMode(true);
      expect(engine.getSnapshot().translucentMode).toBe(true);
      engine.setTranslucentMode(false);
      expect(engine.getSnapshot().translucentMode).toBe(false);
      engine.receiveRawMessage({ kind: 'eevee:set_mood', theme: 'night', translucentMode: true });
      expect(engine.getSnapshot().translucentMode).toBe(true);
    } finally {
      engine.dispose();
    }

    // 相机面朝外墙自动半切，切回 full（第一人称）100% 恢复全高墙体
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled110, materials);
      const isoCamPos = new THREE.Vector3(-4, 12, 16);
      const cutWalls = built.architecture.setWallDisplayMode('cutaway', isoCamPos);
      built.syncCutawayWallAttachments(cutWalls, compiled110.standards.architecture.cutawayWallHeight);
      expect(cutWalls.size).toBeGreaterThanOrEqual(1);
      expect(cutWalls.size).toBeLessThan(built.architecture.wallHandles.length);
      for (const h of built.architecture.wallHandles) {
        expect(h.cutGroup.visible).toBe(cutWalls.has(h.wallId));
        expect(h.fullGroup.visible).toBe(!cutWalls.has(h.wallId));
      }
      // 贴附于被切外墙上的通顶高柜（如书房南墙 2350mm 展柜）自动隐去不挡视线，切回 full 立即恢复
      const multiCabinet = built.itemGroups.get('multi_storage_wall')!.group;
      if (cutWalls.has('W_S_MULTI')) expect(multiCabinet.visible).toBe(false);

      const fullWalls = built.architecture.setWallDisplayMode('full', isoCamPos);
      built.syncCutawayWallAttachments(fullWalls, compiled110.standards.architecture.cutawayWallHeight);
      expect(fullWalls.size).toBe(0);
      expect(multiCabinet.visible).toBe(true);
      for (const h of built.architecture.wallHandles) {
        expect(h.fullGroup.visible).toBe(true);
        expect(h.cutGroup.visible).toBe(false);
      }
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('支柱 3：180㎡ 别墅默认夜景 home 层次通透明亮（客餐/车库 4000K/主卫/门厅/露台全活），切换 away 严格全暗归零', () => {
    const home180 = deriveSmartHomeState(compiled180, 'home');
    const byRoom = new Map(home180.lights.map((l) => [l.roomId, l]));

    expect(byRoom.get('villa_living_dining')?.on).toBe(true);
    expect(byRoom.get('villa_entry')?.on).toBe(true);
    expect(byRoom.get('villa_hall')?.on).toBe(true);
    expect(byRoom.get('villa_master_bed')?.on).toBe(true);
    expect(byRoom.get('villa_master_bath')?.on).toBe(true);
    expect(byRoom.get('villa_garage')?.on).toBe(true);
    expect(byRoom.get('villa_garage')?.kelvin).toBe(4000);
    expect(byRoom.get('villa_terrace')?.on).toBe(true);
    expect(byRoom.get('villa_porch')?.on).toBe(true);

    const homeTargets = computeRoomLightPowerTargets(compiled180, home180);
    const litTargetCount = Array.from(homeTargets).filter((v) => v > 0.5).length;
    expect(litTargetCount).toBeGreaterThanOrEqual(8);

    // 切换离家模式 away：15 房全部严格归零（零发灰死亮地板）
    const away180 = applySmartScene(home180, 'away', compiled180);
    expect(away180.lights.every((l) => !l.on)).toBe(true);
    expect(away180.lightStrips.every((s) => !s.on)).toBe(true);
    const awayTargets = computeRoomLightPowerTargets(compiled180, away180);
    expect(Array.from(awayTargets).every((v) => v === 0)).toBe(true);
  });

  it('支柱 4：全站室内暖色反射穹消灭镜面黑铁片 + 白天微灰棚拍底色与接地影 + 离家模式严格零光晕', () => {
    // 4A. 360° 室内暖灰墙面反射穹（防止垂直镜面反射黑洞）
    const studio = buildArchitecturalStudioSoftboxScene();
    try {
      expect(STUDIO_SOFTBOX_PANELS.length).toBeGreaterThanOrEqual(14);
      for (const panelName of [
        'softbox_interior_wall_north',
        'softbox_interior_wall_south',
        'softbox_interior_wall_east',
        'softbox_interior_wall_west',
      ]) {
        expect(studio.scene.getObjectByName(panelName)).toBeInstanceOf(THREE.Mesh);
      }
      const enclosure = studio.scene.getObjectByName('softbox_dark_enclosure') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      expect(enclosure.material.color.r).toBeGreaterThan(0.14);
      expect(resolveStudioEnvIntensity('night', 0.048)).toBeLessThanOrEqual(0.32);
    } finally {
      studio.dispose();
    }

    // 4B. 白天微灰棚拍底色（与浅米白墙面/石材底座形成清晰对比）+ 扎实接地影
    const noon = computePhysicalSolarLighting(13.0, 'clear');
    const night = computePhysicalSolarLighting(22.0, 'clear');
    expect(noon.shadowOpacity).toBeGreaterThanOrEqual(0.75);
    expect(noon.backdropVignetteStrength).toBeGreaterThanOrEqual(0.18);
    expect(noon.backdropFloorColor.r).toBeLessThan(0.5);
    expect(noon.backdropHorizonColor.r).toBeLessThan(0.75);
    expect(night.shadowOpacity).toBeGreaterThanOrEqual(0.75);

    // 4C. 第一人称吊顶与灯带在 away 模式下严格零光晕、<= 6 FP-only Draw Calls
    const ceiling = createFirstPersonCeilingController(compiled110);
    const home110 = deriveSmartHomeState(compiled110, 'home');
    const away110 = applySmartScene(home110, 'away', compiled110);
    try {
      expect(ceiling.root.children.length).toBeLessThanOrEqual(6);
      ceiling.updateTheme('night');
      ceiling.updateSmartState(home110);
      const glow = ceiling.root.getObjectByName('first_person_tray_cove_glow') as THREE.Mesh;
      expect(glow.visible).toBe(true);

      ceiling.updateSmartState(away110);
      expect(glow.visible).toBe(false);
    } finally {
      ceiling.dispose();
    }
  });
});
