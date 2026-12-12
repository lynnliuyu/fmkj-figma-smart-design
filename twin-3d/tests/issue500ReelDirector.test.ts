import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import {
  buildCarScriptCommands,
  computeSceneBounds,
  normalizeDirectorCameraPose,
  normalizeStudioOptionsPatch,
  parseBooleanUrlParam,
  resolveInitialUrlDirectorFlags,
} from '../src/viewer/reelDirector';

describe('Issue #500 — 9:16 竖屏电影直录导演控制口', () => {
  describe('URL 参数解析与零回归默认值', () => {
    it('未传参数时 100% 保持既有默认值不变（standalone 与 embed=hero）', () => {
      const empty = new URLSearchParams('');
      expect(resolveInitialUrlDirectorFlags(empty, 'standalone')).toEqual({
        initialTranslucent: false,
        initialShowAnnotations: true,
      });
      expect(resolveInitialUrlDirectorFlags(empty, 'hero')).toEqual({
        initialTranslucent: false,
        initialShowAnnotations: false,
      });
      expect(resolveInitialUrlDirectorFlags(empty, 'design')).toEqual({
        initialTranslucent: false,
        initialShowAnnotations: true,
      });
    });

    it('支持 ?translucent=1&annotations=0 及布尔字符串并忽略非法值', () => {
      expect(parseBooleanUrlParam('1')).toBe(true);
      expect(parseBooleanUrlParam('true')).toBe(true);
      expect(parseBooleanUrlParam('0')).toBe(false);
      expect(parseBooleanUrlParam('false')).toBe(false);
      expect(parseBooleanUrlParam('invalid')).toBeUndefined();
      expect(parseBooleanUrlParam(null)).toBeUndefined();

      const reelParams = new URLSearchParams('plan=villa_garage_180&embed=hero&theme=night&translucent=1&annotations=0');
      expect(resolveInitialUrlDirectorFlags(reelParams, 'hero')).toEqual({
        initialTranslucent: true,
        initialShowAnnotations: false,
      });

      const standaloneHidden = new URLSearchParams('translucent=true&annotations=0');
      expect(resolveInitialUrlDirectorFlags(standaloneHidden, 'standalone')).toEqual({
        initialTranslucent: true,
        initialShowAnnotations: false,
      });

      const heroWithAnn = new URLSearchParams('translucent=0&annotations=1');
      expect(resolveInitialUrlDirectorFlags(heroWithAnn, 'hero')).toEqual({
        initialTranslucent: false,
        initialShowAnnotations: true,
      });
    });
  });

  describe('setCameraPose 参数归一化与边界防护', () => {
    it('支持 durationSec === 0 硬切、durationSec > 0 平滑推轨与 null 释放锁定', () => {
      expect(normalizeDirectorCameraPose(null)).toBeNull();
      expect(normalizeDirectorCameraPose(undefined)).toBeNull();

      const hardCut = normalizeDirectorCameraPose({
        position: [3.6, 2.2, 22.4],
        target: [3.6, 0.9, 16.0],
        fov: 34,
        durationSec: 0,
      });
      expect(hardCut).toEqual({
        position: [3.6, 2.2, 22.4],
        target: [3.6, 0.9, 16.0],
        fov: 34,
        durationMs: 0,
      });

      const dolly = normalizeDirectorCameraPose({
        position: [13.2, 3.1, 11.4],
        target: [12.1, 0.8, 7.6],
        durationSec: 1.85,
      });
      expect(dolly).toEqual({
        position: [13.2, 3.1, 11.4],
        target: [12.1, 0.8, 7.6],
        fov: null,
        durationMs: 1850,
      });
    });

    it('拒绝非有限数值并保护退化重合位姿与极端 FOV', () => {
      expect(
        normalizeDirectorCameraPose({
          position: [Number.NaN, 2, 3],
          target: [0, 0, 0],
        })
      ).toBeNull();

      const clampedFov = normalizeDirectorCameraPose({
        position: [5, 5, 5],
        target: [0, 0, 0],
        fov: 200,
        durationSec: -1,
      });
      expect(clampedFov?.fov).toBe(110);
      expect(clampedFov?.durationMs).toBe(0);

      const degenerate = normalizeDirectorCameraPose({
        position: [3, 1, 4],
        target: [3, 1, 4],
      });
      expect(degenerate).not.toBeNull();
      expect(
        Math.hypot(
          degenerate!.position[0] - degenerate!.target[0],
          degenerate!.position[1] - degenerate!.target[1],
          degenerate!.position[2] - degenerate!.target[2]
        )
      ).toBeGreaterThan(0.01);
    });
  });

  describe('getSceneBounds 世界坐标包围盒、房间与关键焦点设备', () => {
    it('在 180㎡ 别墅车库户型返回准确的世界坐标米级包围盒、15 房间与关键焦点设备', () => {
      const engine = new FloorPlanStudioEngine({
        initialPlan: VILLA_GARAGE_180_PLAN,
        initialTheme: 'night',
        initialTranslucent: true,
        initialShowAnnotations: false,
      });
      const snap = engine.getSnapshot();
      const bounds = computeSceneBounds(snap.compiled, { smartState: snap.smartState });

      expect(bounds.planId).toBe('villa_garage_180');
      expect(bounds.unit).toBe('m');
      expect(bounds.plan.min).toEqual([0, 0, 0]);
      expect(bounds.plan.max[0]).toBeCloseTo(15.2, 2);
      expect(bounds.plan.max[1]).toBeCloseTo(2.8, 2);
      expect(bounds.plan.max[2]).toBeCloseTo(19.7, 2);
      expect(bounds.plan.size[0]).toBeCloseTo(15.2, 2);
      expect(bounds.plan.size[2]).toBeCloseTo(19.7, 2);

      // 15 间房全部含 id/roomId/name/type/center/size
      expect(bounds.rooms.length).toBe(VILLA_GARAGE_180_PLAN.rooms.length);
      const garage = bounds.rooms.find((r) => r.id === 'villa_garage');
      expect(garage).toBeDefined();
      expect(garage!.roomId).toBe('villa_garage');
      expect(garage!.type).toBe('garage');
      expect(garage!.center[0]).toBeCloseTo(3.61, 1);
      expect(garage!.center[2]).toBeCloseTo(16.11, 1);
      expect(garage!.size[0]).toBeCloseTo(7.22, 1);
      expect(garage!.size[2]).toBeCloseTo(7.18, 1);

      // 关键焦点设备：双特斯拉、卷帘车库门、双充电桩、客厅电视与电视柜、主卧大床
      expect(bounds.byAssetId.car_sedan?.length).toBe(2);
      expect(bounds.byAssetId.ev_charger_wallbox?.length).toBe(2);
      expect(bounds.byAssetId.garage_door?.length).toBe(1);
      expect(bounds.byAssetId.tv_console?.length).toBe(1);
      expect(bounds.byAssetId.tv_wall?.length).toBe(1);
      expect(bounds.byAssetId.sofa_l_shape?.length).toBe(1);
      expect(bounds.byAssetId.bed_master_king?.length).toBeGreaterThanOrEqual(1);

      const car1 = bounds.byAssetId.car_sedan[0];
      expect(car1.center[0]).toBeGreaterThan(0);
      expect(car1.center[2]).toBeGreaterThan(12.5);
      expect(car1.size[0]).toBeGreaterThan(1.5);
      expect(car1.size[2]).toBeGreaterThan(4.0);

      const door = bounds.byAssetId.garage_door[0];
      expect(door.kind).toBe('opening');
      expect(door.center[2]).toBeCloseTo(19.7, 1);
      expect(door.size[0]).toBeCloseTo(5.89, 1);

      // 无主灯 + 中央空调模式下不返回隐藏的挂机空调
      expect(bounds.byAssetId.ac_wall_indoor).toBeUndefined();
    });

    it('在 110㎡ 参考三居也能准确返回房间与焦点设备', () => {
      const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
      const snap = engine.getSnapshot();
      const bounds = computeSceneBounds(snap.compiled, { smartState: snap.smartState });
      expect(bounds.planId).toBe(REFERENCE_RESIDENCE_PLAN.meta.id);
      expect(bounds.rooms.length).toBeGreaterThanOrEqual(5);
      expect(bounds.focusItems.length).toBeGreaterThan(0);
    });
  });

  describe('setStudioOptions 与原子状态切换', () => {
    it('单次调用原子生效 theme / translucent / wifi / underfloorHeating / weather / solarHour / showAnnotations', () => {
      const engine = new FloorPlanStudioEngine({
        initialPlan: VILLA_GARAGE_180_PLAN,
        initialTheme: 'sunny',
        initialTranslucent: false,
        initialShowAnnotations: true,
      });
      engine.setWifiCoverageVisible(false);

      let notifyCount = 0;
      const unsub = engine.subscribe(() => {
        notifyCount += 1;
      });

      const patch = normalizeStudioOptionsPatch({
        theme: 'night',
        translucent: true,
        wallMode: 'full',
        wifi: true,
        underfloorHeating: true,
        weather: 'rain',
        solarHour: 22.5,
        showAnnotations: false,
      });
      engine.applyStudioOptions(patch);
      unsub();

      const snap = engine.getSnapshot();
      expect(notifyCount).toBe(1);
      expect(snap.theme).toBe('night');
      expect(snap.solarHour).toBe(22.5);
      expect(snap.translucentMode).toBe(true);
      expect(snap.wifiCoverageVisible).toBe(true);
      expect(snap.weather).toBe('rain');
      expect(snap.showAnnotations).toBe(false);
      expect(snap.smartState.floorHeatingPipeVisible).toBe(true);
      expect(snap.smartState.floorHeating.length).toBeGreaterThan(0);
      expect(snap.smartState.floorHeating.every((z) => z.on)).toBe(true);

      // 一键关闭地暖与 Wi-Fi
      engine.applyStudioOptions(normalizeStudioOptionsPatch({ underfloorHeating: false, wifi: false }));
      const afterOff = engine.getSnapshot();
      expect(afterOff.wifiCoverageVisible).toBe(false);
      expect(afterOff.smartState.floorHeatingPipeVisible).toBe(false);
      expect(afterOff.smartState.floorHeating.every((z) => !z.on)).toBe(true);
    });

    it('非法选项值被过滤不污染状态', () => {
      const patch = normalizeStudioOptionsPatch({
        theme: 'invalid_theme' as never,
        weather: 'typhoon' as never,
        wallMode: 'invisible' as never,
        solarHour: Number.NaN,
      });
      expect(patch).toEqual({});
    });
  });

  describe('triggerCarScript 人·车·家一键脚本与安全不变量', () => {
    it('在 villa_garage_180 上稳定触发 arrival / charge / departure / cabin 及 5 大场景', () => {
      const engine = new FloorPlanStudioEngine({
        initialPlan: VILLA_GARAGE_180_PLAN,
        syncMode: 'optimistic',
      });

      // 1. arrival: 卷帘门升起 + 车辆入库归家 + 迎宾灯光
      const arrivalRes = buildCarScriptCommands('arrival', engine.getSnapshot().smartState);
      expect(arrivalRes.ok).toBe(true);
      for (const cmd of arrivalRes.commands) engine.dispatchUserIntent(cmd);
      let st = engine.getSnapshot().smartState;
      expect(st.garageDoors[0].openPercent).toBe(100);
      expect(st.vehicles[0].presence).toBe('arriving');
      expect(st.vehicles[0].headlightsOn).toBe(true);

      // 2. charge: 11kW 智能充电桩能量流开启
      const chargeRes = buildCarScriptCommands('charge', engine.getSnapshot().smartState);
      expect(chargeRes.ok).toBe(true);
      for (const cmd of chargeRes.commands) engine.dispatchUserIntent(cmd);
      st = engine.getSnapshot().smartState;
      expect(st.evChargers[0].charging).toBe(true);
      expect(st.evChargers[0].powerKw).toBe(11);

      // 3. cabin: 先闭合车库门再开启座舱预温（严格走安全门禁）
      const cabinRes = buildCarScriptCommands('cabin', engine.getSnapshot().smartState);
      expect(cabinRes.ok).toBe(true);
      expect(cabinRes.commands.map((c) => c.type)).toEqual(['garage_door', 'vehicle.precondition']);
      for (const cmd of cabinRes.commands) engine.dispatchUserIntent(cmd);
      st = engine.getSnapshot().smartState;
      expect(st.garageDoors[0].openPercent).toBe(0);
      expect(st.vehicles[0].cabinPrecondition).toBe('heating');
      expect(st.lastCommandRejection ?? null).toBeNull();

      // 4. departure: 停止充电 + 卷帘门升起 + 车辆出库
      const depRes = buildCarScriptCommands('departure', engine.getSnapshot().smartState);
      expect(depRes.ok).toBe(true);
      for (const cmd of depRes.commands) engine.dispatchUserIntent(cmd);
      st = engine.getSnapshot().smartState;
      expect(st.evChargers[0].charging).toBe(false);
      expect(st.evChargers[0].powerKw).toBe(0);
      expect(st.garageDoors[0].openPercent).toBe(100);
      expect(st.vehicles[0].presence).toBe('departing');

      // 5. 全屋 5 大场景一键切换验证
      for (const sceneId of ['home', 'cinema', 'night', 'away'] as const) {
        engine.dispatchUserIntent({ type: 'scene', sceneId });
        expect(engine.getSnapshot().smartState.activeScene).toBe(sceneId);
      }
    });

    it('在无车库户型优雅返回 ok: false 而不抛错', () => {
      const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
      const st = engine.getSnapshot().smartState;
      expect(buildCarScriptCommands('arrival', st).ok).toBe(false);
      expect(buildCarScriptCommands('charge', st).ok).toBe(false);
      expect(buildCarScriptCommands('departure', st).ok).toBe(false);
      expect(buildCarScriptCommands('cabin', st).ok).toBe(false);
    });
  });

  describe('导演锁镜压制 embedHero 滚动抢镜 & 按需懒构建低墙', () => {
    it('directorCameraLocked=true 时 applyHeroProgress 全程不改写相机位置/目标/FOV，释放后立即恢复', () => {
      const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const morph = createBlueprintMorphController(compiled, { paperStyle: 'apple' });
      const cam = new THREE.PerspectiveCamera(34, 1080 / 1920, 0.4, 160);
      const target = new THREE.Vector3(3.6, 0.9, 16.0);
      cam.position.set(3.6, 2.2, 22.8);
      cam.lookAt(target);

      const isoPos = new THREE.Vector3(24, 18, 28);
      const isoTarget = new THREE.Vector3(7.6, 0.9, 9.8);

      // 即使 heroProgress 在 0.0 / 0.5 / 0.85 / 1.0 全段变动，导演锁镜期间相机纹丝不动
      for (const p of [0, 0.5, 0.85, 1.0]) {
        morph.applyHeroProgress(p, 'night', null, cam, target, isoPos, isoTarget, 32, {
          aspect: 1080 / 1920,
          directorCameraLocked: true,
        });
        expect(cam.position.x).toBeCloseTo(3.6, 5);
        expect(cam.position.y).toBeCloseTo(2.2, 5);
        expect(cam.position.z).toBeCloseTo(22.8, 5);
        expect(target.x).toBeCloseTo(3.6, 5);
        expect(target.y).toBeCloseTo(0.9, 5);
        expect(target.z).toBeCloseTo(16.0, 5);
        expect(cam.fov).toBeCloseTo(34, 5);
      }

      // 释放导演锁镜后，applyHeroProgress 正常接管相机
      morph.applyHeroProgress(1.0, 'night', null, cam, target, isoPos, isoTarget, 32, {
        aspect: 1080 / 1920,
        directorCameraLocked: false,
      });
      expect(cam.position.distanceTo(isoPos)).toBeLessThan(0.05);
      morph.dispose();
    });

    it('embedHero 启用 skipCutGroup 时默认不构建低墙，切 wallMode=cutaway/low 时按需懒构建可见低墙', () => {
      const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const materials = createWhiteModelMaterials('night', { slimMaterials: true });
      const built = buildThreeFloorPlan(compiled, materials, {
        skipEdges: true,
        skipCutGroup: true,
      });

      // 默认 full 模式零低墙开销
      expect(built.architecture.wallHandles.every((h) => h.cutGroup.children.length === 0)).toBe(true);

      // 切到 low 模式后，按需懒构建可见剖切低墙
      const cutIds = built.architecture.setWallDisplayMode('low', new THREE.Vector3(10, 8, 22));
      expect(cutIds.size).toBe(built.architecture.wallHandles.length);
      expect(built.architecture.wallHandles.some((h) => h.cutGroup.children.length > 0)).toBe(true);

      built.disposeDynamicMaterials();
      materials.dispose();
    });
  });
});
