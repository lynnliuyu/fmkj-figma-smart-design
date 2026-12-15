import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { FirstPersonFreeWalkController } from '../src/viewer/firstPersonFreeWalk';
import {
  buildFreeWalkInteractionPlan,
  buildFreeWalkSpatialIndex,
  computeWallOcclusionDistance,
  FREEWALK_CLICK_MAX_DRAG_PX,
  FREEWALK_MAX_INTERACT_DIST_M,
  getNextSceneCycle,
  resolveFreeWalkTarget,
  type FreeWalkInteractTarget,
  type FreeWalkSceneCycleId,
} from '../src/viewer/freeWalkDeviceInteraction';

const compileCtx = { getAsset: getAssetDefinition, getPreset: getZonePreset };

describe('Issue #679: First-Person Free-Walk Real Device Click & Reticle Interaction', () => {
  const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, compileCtx);
  const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, compileCtx);

  it('occludes targets behind solid walls and enforces 6.5m distance cap without false cross-room hits', () => {
    const spatial110 = buildFreeWalkSpatialIndex(compiled110);
    expect(spatial110.wallOccluders.length).toBeGreaterThan(8);
    expect(spatial110.lightHotspots.length).toBeGreaterThanOrEqual(6);

    // 从客厅 (8.6, 1.5, 5.2) 朝北穿过全高实墙 W_MASTER_S (z=3.60) 看主卧床 (z=1.5)
    const rayAcrossWall = new THREE.Ray(
      new THREE.Vector3(8.6, 1.5, 5.2),
      new THREE.Vector3(0, 0, -1),
    );
    const wallDist = computeWallOcclusionDistance(rayAcrossWall, spatial110.wallOccluders);
    expect(wallDist).toBeGreaterThan(1.4);
    expect(wallDist).toBeLessThan(1.75);

    // 使用真实相机 + resolveFreeWalkTarget：穿过 W_MASTER_S 不得拾取主卧床头吊灯
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.08, 100);
    cam.position.set(8.6, 1.48, 5.2);
    cam.lookAt(7.4, 1.48, 1.4);
    cam.updateMatrixWorld(true);
    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
    const hitThroughWall = resolveFreeWalkTarget({
      ndcX: 0,
      ndcY: 0,
      camera: cam,
      raycaster: new THREE.Raycaster(),
      pointerNdc: new THREE.Vector2(),
      pickablesBuf: [],
      compiled: compiled110,
      spatialIndex: spatial110,
      built: null,
      smartFx: null,
      poweredResFx: null,
      smartState: engine.getSnapshot().smartState,
      sceneCycleId: 'home',
    });
    expect(hitThroughWall).toBeNull();

    // 在主卧内部直视床头吊灯（无实墙阻挡且距离 <= 6.5m）可精准命中
    const masterPendant = spatial110.lightHotspots.find((h) => h.key.startsWith('fixture_master_pendant'));
    expect(masterPendant).toBeDefined();
    cam.position.set(8.6, 1.48, 2.5);
    cam.lookAt(masterPendant!.center);
    cam.updateMatrixWorld(true);
    const hitDirect = resolveFreeWalkTarget({
      ndcX: 0,
      ndcY: 0,
      camera: cam,
      raycaster: new THREE.Raycaster(),
      pointerNdc: new THREE.Vector2(),
      pickablesBuf: [],
      compiled: compiled110,
      spatialIndex: spatial110,
      built: null,
      smartFx: null,
      poweredResFx: null,
      smartState: engine.getSnapshot().smartState,
      sceneCycleId: 'home',
    });
    expect(hitDirect).not.toBeNull();
    expect(hitDirect!.category).toBe('light');
    expect(hitDirect!.distanceM).toBeLessThanOrEqual(FREEWALK_MAX_INTERACT_DIST_M);
    expect(hitDirect!.promptText).toContain('点击或按 E');
    engine.dispose();
  });

  it('executes all 6 device interaction categories cleanly with real SmartHomeState transitions', () => {
    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN, initialScene: 'home' });
    let state = engine.getSnapshot().smartState;

    const applyAll = (cmds: ReturnType<typeof buildFreeWalkInteractionPlan>['commands']) => {
      for (const c of cmds) state = applyEeveeCommand(state, c, compiled110);
    };

    // 1) 房间灯具 / 开关
    const masterLightTarget: FreeWalkInteractTarget = {
      key: 'light_room_master_bedroom',
      category: 'light',
      title: '主卧床头吊灯',
      actionLabel: '点击或按 E 开灯',
      promptText: '主卧床头吊灯 · 点击或按 E 开灯',
      compactPromptText: '主卧床头吊灯 · 轻触开灯',
      distanceM: 2.1,
      roomId: 'master_bedroom',
      accentColor: 0xf5c77e,
      hostObj: null,
      raw: { kind: 'fixture_light', roomId: 'master_bedroom', roomName: '主卧', label: '主卧床头吊灯' },
    };
    const beforeMasterOn = state.lights.filter((l) => l.roomId === 'master_bedroom').some((l) => l.on);
    const lightPlan = buildFreeWalkInteractionPlan({ target: masterLightTarget, compiled: compiled110, smartState: state, sceneCycleId: 'home' });
    applyAll(lightPlan.commands);
    const afterMasterOn = state.lights.filter((l) => l.roomId === 'master_bedroom').some((l) => l.on);
    expect(afterMasterOn).toBe(!beforeMasterOn);

    // 2) 电动窗帘
    const curtain = state.curtains[0];
    expect(curtain).toBeDefined();
    const beforeCurtainOpen = curtain.openPercent > 50;
    const curtainTarget: FreeWalkInteractTarget = {
      key: `curtain_${curtain.id}`,
      category: 'curtain',
      title: curtain.name,
      actionLabel: '点击或按 E 合拢',
      promptText: `${curtain.name} · 点击或按 E 合拢`,
      compactPromptText: `${curtain.name} · 轻触合拢`,
      distanceM: 2.5,
      accentColor: 0xfbbf24,
      hostObj: null,
      raw: { kind: 'smart_device', device: { kind: 'curtain', entityId: curtain.id } },
    };
    const curtainPlan = buildFreeWalkInteractionPlan({ target: curtainTarget, compiled: compiled110, smartState: state, sceneCycleId: 'home' });
    applyAll(curtainPlan.commands);
    const updatedCurtain = state.curtains.find((c) => c.id === curtain.id)!;
    expect(updatedCurtain.openPercent > 50).toBe(!beforeCurtainOpen);

    // 3) 壁挂电视 + 背光壁灯联动
    const tvItem = compiled110.resolvedItems.find((i) => i.asset.id === 'tv_wall')!;
    const tvTarget: FreeWalkInteractTarget = {
      key: 'tv_living',
      category: 'tv',
      title: '客厅 75 寸壁挂电视',
      actionLabel: '点击或按 E 开启',
      promptText: '客厅 75 寸壁挂电视 · 点击或按 E 开启',
      compactPromptText: '客厅 75 寸壁挂电视 · 轻触开启',
      distanceM: 2.4,
      accentColor: 0xe8c78a,
      hostObj: null,
      raw: { kind: 'item', resolved: tvItem },
    };
    const beforeTvOn = state.tvs[0].on;
    const tvPlan = buildFreeWalkInteractionPlan({ target: tvTarget, compiled: compiled110, smartState: state, sceneCycleId: 'home' });
    applyAll(tvPlan.commands);
    expect(state.tvs[0].on).toBe(!beforeTvOn);
    const tvStrip = state.lightStrips.find((s) => s.zone === 'tv_backdrop');
    if (tvStrip) expect(tvStrip.on).toBe(!beforeTvOn);

    // 4) 入户门 / 智能门锁 + 自由漫游手动开门覆盖
    const freeWalk = new FirstPersonFreeWalkController(compiled110);
    const lock = state.security.locks[0];
    const doorTarget: FreeWalkInteractTarget = {
      key: `door_${lock.openingId}`,
      category: 'door',
      title: '入户门',
      actionLabel: '点击或按 E 开门',
      promptText: '入户门 · 点击或按 E 开门',
      compactPromptText: '入户门 · 轻触开门',
      distanceM: 1.9,
      openingId: lock.openingId,
      accentColor: 0x34d399,
      hostObj: null,
      raw: { kind: 'smart_device', device: { kind: 'lock', entityId: lock.id } },
    };
    const doorPlan = buildFreeWalkInteractionPlan({
      target: doorTarget,
      compiled: compiled110,
      smartState: state,
      sceneCycleId: 'home',
      doorOpenLookup: (opId) => freeWalk.getDoorOpenState(opId),
    });
    expect(doorPlan.manualDoorToggle?.nextOpen).toBe(true);
    freeWalk.setManualDoorOpen(doorPlan.manualDoorToggle!.openingId, doorPlan.manualDoorToggle!.nextOpen);
    applyAll(doorPlan.commands);
    expect(state.security.locks[0].locked).toBe(false);
    expect(freeWalk.getDoorOpenState(lock.openingId)).toBe(true);

    // 5) 墙面智能中控屏 4 情景循环：归家 → 影院 → 会客 → 睡眠 → 归家
    const panelItem = compiled110.resolvedItems.find((i) => i.asset.id === 'smart_panel_10')!;
    const panelTarget: FreeWalkInteractTarget = {
      key: `panel_${panelItem.spec.id}`,
      category: 'smart_panel',
      title: panelItem.spec.label || '墙面中控屏',
      actionLabel: '点击或按 E 切换情景',
      promptText: '客餐厅中控屏 · 点击或按 E 切换情景',
      compactPromptText: '客餐厅中控屏 · 轻触切换情景',
      distanceM: 1.8,
      accentColor: 0xe8c78a,
      hostObj: null,
      raw: { kind: 'item', resolved: panelItem },
    };
    let cycle: FreeWalkSceneCycleId = 'home';
    const visited: FreeWalkSceneCycleId[] = [];
    for (let step = 0; step < 4; step++) {
      const expectedNext = getNextSceneCycle(cycle).id;
      const p = buildFreeWalkInteractionPlan({ target: panelTarget, compiled: compiled110, smartState: state, sceneCycleId: cycle });
      expect(p.nextSceneCycleId).toBe(expectedNext);
      applyAll(p.commands);
      cycle = p.nextSceneCycleId!;
      visited.push(cycle);
      if (cycle === 'cinema') {
        expect(state.tvs[0].on).toBe(true);
        expect(state.curtains.every((c) => c.openPercent === 0)).toBe(true);
      }
      if (cycle === 'sleep') {
        expect(state.lights.every((l) => !l.on)).toBe(true);
        expect(state.curtains.every((c) => c.openPercent === 0)).toBe(true);
      }
    }
    expect(visited).toEqual(['cinema', 'guest', 'sleep', 'home']);

    // 6) 其他 poweredEffects 智能设备（空气净化器）
    const purifierItem = compiled110.resolvedItems.find((i) => i.asset.id === 'air_purifier')!;
    const beforePurifierOn = state.appliances.find((a) => a.itemId === purifierItem.spec.id)!.on;
    const purifierTarget: FreeWalkInteractTarget = {
      key: `app_${purifierItem.spec.id}`,
      category: 'appliance',
      title: '客厅智能空气净化器',
      actionLabel: '点击或按 E 切换',
      promptText: '客厅智能空气净化器 · 点击或按 E 切换',
      compactPromptText: '客厅智能空气净化器 · 轻触切换',
      distanceM: 2.2,
      accentColor: 0x38bdf8,
      hostObj: null,
      raw: { kind: 'item', resolved: purifierItem },
    };
    const appPlan = buildFreeWalkInteractionPlan({ target: purifierTarget, compiled: compiled110, smartState: state, sceneCycleId: cycle });
    applyAll(appPlan.commands);
    expect(state.appliances.find((a) => a.itemId === purifierItem.spec.id)!.on).toBe(!beforePurifierOn);
    engine.dispose();
  });

  it('enforces drag-vs-click threshold (<=6px) and covers 180m2 villa spatial index', () => {
    expect(FREEWALK_CLICK_MAX_DRAG_PX).toBe(6);
    const spatial180 = buildFreeWalkSpatialIndex(compiled180);
    expect(spatial180.wallOccluders.length).toBeGreaterThan(12);
    expect(spatial180.lightHotspots.some((h) => h.key.startsWith('fixture_master_pendant'))).toBe(true);
    expect(spatial180.lightHotspots.some((h) => h.key.startsWith('fixture_tv_sconce'))).toBe(true);
  });
});
