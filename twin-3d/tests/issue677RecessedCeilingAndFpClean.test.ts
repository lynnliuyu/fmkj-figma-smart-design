import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import {
  createFirstPersonCeilingController,
  FIRST_PERSON_CEILING_RECESS_TOP_MM,
  FIRST_PERSON_CEILING_UNDERSIDE_MM,
  getFirstPersonCeilingHeightAtM,
  resolveArchitecturalTrayCoffers,
} from '../src/smart/firstPersonCeiling3D';
import { resolveInitialBootPlan } from '../src/viewer/client3dBootPolicy';
import {
  computeAdaptiveFirstPersonFov,
  FirstPersonTourRuntime,
} from '../src/viewer/firstPersonTourController';

const compileCtx = { getAsset: getAssetDefinition, getPreset: getZonePreset };

describe('Issue #677: architectural recessed tray ceiling & pure cinema mode (?autoTour=1&fpClean=1)', () => {
  it('merges 110m2 open-plan living+dining into one unified recessed coffer and frames master bedroom cleanly', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, compileCtx);
    const coffers110 = resolveArchitecturalTrayCoffers(compiled110);

    const unified = coffers110.find((c) => c.zoneId === 'unified_living_dining');
    const master = coffers110.find((c) => c.zoneId === 'master_bedroom');
    expect(unified).toBeDefined();
    expect(master).toBeDefined();
    // 统一客餐一体内凹灯槽横跨餐区与客厅（宽 > 5.4m），彻底消灭双板中间断层缝
    expect(unified!.wMm).toBeGreaterThan(5400);
    expect(unified!.hMm).toBeGreaterThan(2200);

    // 餐桌正上方落入内凹主顶（2.785m），厨房/边吊保持 2.665m 贴墙齐平底面
    const diningCenterCeil = getFirstPersonCeilingHeightAtM(compiled110, 5.2, 5.4);
    const kitchenCeil = getFirstPersonCeilingHeightAtM(compiled110, 1.8, 5.0);
    expect(diningCenterCeil).toBeCloseTo(FIRST_PERSON_CEILING_RECESS_TOP_MM / 1000, 3);
    expect(kitchenCeil).toBeCloseTo(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000, 3);

    // 所有吸顶 Wi-Fi AP 紧贴 2665mm 吊顶底面（零穿模、零悬空）
    for (const apId of ['mep_dining_wifi_ap', 'mep_kitchen_wifi_ap']) {
      const ap = compiled110.resolvedItems.find((it) => it.spec.id === apId);
      expect(ap).toBeDefined();
      expect(ap!.elevationMm).toBeLessThan(FIRST_PERSON_CEILING_UNDERSIDE_MM);
      expect(ap!.elevationMm).toBeGreaterThan(2600);
    }
  });

  it('builds 180m2 villa recessed coffers and responds cleanly to bright, cinema, and sleep smart states', () => {
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, compileCtx);
    const coffers180 = resolveArchitecturalTrayCoffers(compiled180);
    expect(coffers180.some((c) => c.zoneId === 'villa_living_dining')).toBe(true);
    expect(coffers180.some((c) => c.zoneId === 'villa_master_bed')).toBe(true);

    const ctrl = createFirstPersonCeilingController(compiled180);
    expect(ctrl.root.visible).toBe(false);
    expect(ctrl.root.children.length).toBeLessThanOrEqual(6);
    expect(ctrl.root.getObjectByName('first_person_indoor_ceiling')).toBeDefined();
    expect(ctrl.root.getObjectByName('first_person_coffer_public')).toBeDefined();
    expect(ctrl.root.getObjectByName('first_person_coffer_master')).toBeDefined();
    expect(ctrl.root.getObjectByName('first_person_ceiling_black_trim')).toBeDefined();

    ctrl.setActive(true);
    expect(ctrl.root.visible).toBe(true);

    const engine180 = new FloorPlanStudioEngine({ initialPlan: VILLA_GARAGE_180_PLAN, initialScene: 'home' });
    const state = engine180.getSnapshot().smartState;
    ctrl.updateSmartState(state);
    const publicGlow = ctrl.root.getObjectByName('first_person_tray_cove_glow');
    expect(publicGlow?.visible).toBe(true);

    // 睡眠暗态：全部主灯与灯带关闭，吊顶灯槽/筒灯微镜全部收束熄灭
    const sleepState = {
      ...state,
      lights: state.lights.map((l) => ({ ...l, on: false, brightness: 0 })),
      lightStrips: state.lightStrips.map((s) => ({ ...s, on: false, brightness: 0 })),
    };
    ctrl.updateSmartState(sleepState);
    expect(publicGlow?.visible).toBe(false);

    ctrl.dispose();
  });

  it('supports ?demo= alias in resolveInitialBootPlan while preserving design standby contract', () => {
    const byDemo = resolveInitialBootPlan(
      new URLSearchParams('demo=villa_garage_180&autoTour=1&fpClean=1'),
      'standalone',
      DEMO_FLOOR_PLANS,
      false,
    );
    expect(byDemo.initialPlan.meta.id).toBe('villa_garage_180');
    expect(byDemo.awaitHostProject).toBe(false);

    const designNoPlan = resolveInitialBootPlan(
      new URLSearchParams('embed=design'),
      'design',
      DEMO_FLOOR_PLANS,
      false,
    );
    expect(designNoPlan.awaitHostProject).toBe(true);
  });

  it('adapts vertical FOV cleanly for 9:16 portrait video without changing 16:9 landscape FOV', () => {
    expect(computeAdaptiveFirstPersonFov(52, 16 / 9)).toBe(52);
    expect(computeAdaptiveFirstPersonFov(56, 1440 / 900)).toBe(56);

    const portraitFov = computeAdaptiveFirstPersonFov(52, 9 / 16);
    expect(portraitFov).toBeGreaterThan(68);
    expect(portraitFov).toBeLessThanOrEqual(78);
  });

  it('reports accurate read-only telemetry state across idle, playing, and completed tour lifecycle', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, compileCtx);
    const runtime = new FirstPersonTourRuntime(compiled110);
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    const target = new THREE.Vector3();
    const cbs = {
      onHudChange: () => {},
      onTriggerActSmartState: () => {},
      onEnterTour: () => {},
      onExitTour: () => {},
    };

    const idle = runtime.getTelemetryState(true);
    expect(idle.active).toBe(false);
    expect(idle.done).toBe(false);
    expect(idle.fpClean).toBe(true);

    runtime.start(cam, target, cbs);
    runtime.step(6.5, cbs);
    const mid = runtime.getTelemetryState(true);
    expect(mid.active).toBe(true);
    expect(mid.done).toBe(false);
    expect(mid.progress).toBeGreaterThan(0.15);
    expect(mid.progress).toBeLessThan(0.5);

    runtime.step(30, cbs);
    const end = runtime.getTelemetryState(true);
    expect(end.active).toBe(true);
    expect(end.done).toBe(true);
    expect(end.progress).toBe(1);
    expect(end.actIndex).toBe(5);
    expect(end.status).toBe('completed');
  });
});
