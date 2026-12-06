import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { WallSpec } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import {
  EEVEE_DEVICE_SPECS,
  EEVEE_DEVICE_TYPE_VALUES,
  EEVEE_PROTOCOL_VERSION,
  FloorPlanStudioEngine,
  compileEeveeProjectToFloorPlan,
  type EeveeProjectTwinPayload,
} from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  buildWifiCoveragePolygonToWalls,
  clipCameraFovPolygonToWalls,
  isPointInPolygon2D,
} from '../src/smart/visibilityGeometry';

function makeBoxWalls(): WallSpec[] {
  // 8m x 6m 外墙围合 + 中间 4m 处一道实心隔墙（从 y=0 到 y=6000）
  return [
    { id: 'w_n', start: [0, 0], end: [8000, 0], type: 'exterior', thickness: 240 },
    { id: 'w_e', start: [8000, 0], end: [8000, 6000], type: 'exterior', thickness: 240 },
    { id: 'w_s', start: [8000, 6000], end: [0, 6000], type: 'exterior', thickness: 240 },
    { id: 'w_w', start: [0, 6000], end: [0, 0], type: 'exterior', thickness: 240 },
    { id: 'w_mid', start: [4000, 0], end: [4000, 6000], type: 'interior', thickness: 120 },
  ];
}

describe('Issue #322 deep fusion: wall clipping, 34 devices, Wi-Fi & quote stage lock', () => {
  it('clips camera FOV polygon strictly at solid interior and exterior walls (zero wall penetration)', () => {
    const walls = makeBoxWalls();
    // 摄像头在左房 (2000, 3000) 面向东 +X (facingDeg = 90)，射程 6000mm
    const poly = clipCameraFovPolygonToWalls({
      originMm: [2000, 3000],
      facingDeg: 90,
      fovDeg: 90,
      rangeMm: 6000,
      walls,
      raySamples: 32,
    });

    // 同房间、实墙前 (x=3200, y=3000) 必须在可视范围内
    expect(isPointInPolygon2D([3200, 3000], poly)).toBe(true);
    // 隔墙另一侧 (x=4500, y=3000) 绝不能穿墙落入视锥内
    expect(isPointInPolygon2D([4500, 3000], poly)).toBe(false);
    // 所有多边形顶点都不超过隔墙中轴线 (x <= 4000)
    for (const [vx] of poly) {
      expect(vx).toBeLessThanOrEqual(4000.5);
    }

    // 外墙边缘测试：面向北墙外侧 (-Y) 时，外墙外侧点 (2000, -500) 不得泄漏进入视野
    const polyNorth = clipCameraFovPolygonToWalls({
      originMm: [2000, 1000],
      facingDeg: 180,
      fovDeg: 90,
      rangeMm: 4000,
      walls,
      raySamples: 24,
    });
    expect(isPointInPolygon2D([2000, 300], polyNorth)).toBe(true);
    expect(isPointInPolygon2D([2000, -300], polyNorth)).toBe(false);
  });

  it('bounds 360-degree Wi-Fi coverage polygon inside exterior walls with interior wall attenuation', () => {
    const walls = makeBoxWalls();
    const wifiPoly = buildWifiCoveragePolygonToWalls({
      originMm: [2000, 3000],
      rangeMm: 7000,
      walls,
    });
    // 外墙外侧不可漏出
    expect(isPointInPolygon2D([-300, 3000], wifiPoly)).toBe(false);
    expect(isPointInPolygon2D([8300, 3000], wifiPoly)).toBe(false);
    // 同房间内近距离点覆盖命中
    expect(isPointInPolygon2D([3200, 3000], wifiPoly)).toBe(true);
    // 跨过内墙一侧衰减显著：到右房极远端 (7500, 3000) 应因衰减不再覆满
    expect(isPointInPolygon2D([7500, 3000], wifiPoly)).toBe(false);
  });

  it('materializes all 34 Eevee device types into dedicated 3D MEP hardware without missing assets or switch_double fallback for touch-panel', () => {
    expect(EEVEE_DEVICE_SPECS).toHaveLength(34);
    expect(new Set(EEVEE_DEVICE_TYPE_VALUES).size).toBe(34);

    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_all_34',
      projectName: '全量设备验证项目',
      sheet: { id: 's1', name: '一层', width: 1000, height: 800, x: 0, y: 0 },
      areas: [
        { id: 'room_living', name: '客厅', areaType: 'living', x: 50, y: 50, width: 900, height: 700 },
      ],
      points: EEVEE_DEVICE_TYPE_VALUES.map((dt, idx) => ({
        id: `pt_${dt}`,
        code: `D${idx + 1}`,
        deviceType: dt,
        areaId: 'room_living',
        rx: 0.15 + (idx % 7) * 0.1,
        ry: 0.15 + Math.floor(idx / 7) * 0.15,
        productId: `prod_${dt}`,
        productName: `测试商品-${dt}`,
        productModel: `MOD-${idx + 1}`,
        brandName: 'Aqara',
        unitPrice: 100 + idx,
      })),
      shell: {
        walls: makeBoxWalls(),
        openings: [],
        lightingDesignMode: 'no_main_light',
        acDesignMode: 'central',
      },
    };

    const compiledEevee = compileEeveeProjectToFloorPlan(payload);
    expect(compiledEevee.summary.totalPoints).toBe(34);
    expect(compiledEevee.summary.projectedItemCount).toBe(34);

    const panelItem = compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_touch-panel');
    expect(panelItem?.assetId).toBe('smart_control_panel');
    expect(panelItem?.placement).toMatchObject({ elevation: 1350 });

    expect(
      compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_ac-router')?.assetId
    ).toBe('wifi_ac_router');
    expect(
      compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_ceiling-ap')?.assetId
    ).toBe('wifi_ceiling_ap');
    expect(
      compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_ap-node')?.assetId
    ).toBe('wifi_ap_panel');
    expect(
      compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_gateway')?.assetId
    ).toBe('smart_gateway');
    expect(
      compiledEevee.plan.items.find((i) => i.id === 'eevee_pt_pt_speaker')?.assetId
    ).toBe('smart_speaker');

    const scene = compileFloorPlan(compiledEevee.plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(scene.issues.filter((i) => i.code === 'UNKNOWN_ASSET')).toEqual([]);
  });

  it('drives security cameras from real pointMap points and removes fake demo cameras on Eevee projects', () => {
    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_real_cams',
      projectName: '真实摄像头点位校验',
      sheet: { id: 's1', name: '一层', width: 1000, height: 800, x: 0, y: 0 },
      areas: [
        { id: 'room_living', name: '客厅', areaType: 'living', x: 50, y: 50, width: 900, height: 700 },
      ],
      points: [
        {
          id: 'pt_real_cam_1',
          code: 'C01',
          deviceType: 'camera',
          areaId: 'room_living',
          rx: 0.25,
          ry: 0.5,
          angle: 0,
        },
        {
          id: 'pt_sw_1',
          code: 'S01',
          deviceType: 'switch-2',
          areaId: 'room_living',
          rx: 0.35,
          ry: 0.5,
        },
      ],
      shell: {
        walls: makeBoxWalls(),
        openings: [{ id: 'door_entry', wallId: 'w_s', type: 'entry_door', offsetAlongWall: 4000 }],
      },
    };

    const result = compileEeveeProjectToFloorPlan(payload);
    const compiled = compileFloorPlan(result.plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const smartState = deriveSmartHomeState(compiled, 'home');

    // 不得叠加假 demo cam_entry_* 或 cam_living 摄像头
    expect(smartState.security.cameras).toHaveLength(1);
    expect(smartState.security.cameras[0].id).toBe('cam_eevee_pt_pt_real_cam_1');
    expect(smartState.security.cameras[0].itemId).toBe('eevee_pt_pt_real_cam_1');
    expect(smartState.security.cameras[0].on).toBe(true);
  });

  it('locks lighting/AC design modes on finalized quote stage and allows toggling in unfinalized design stage', () => {
    const basePayload: EeveeProjectTwinPayload = {
      projectId: 'proj_lock_test',
      projectName: '定稿锁定校验',
      areas: [
        { id: 'room_living', name: '客厅', areaType: 'living', x: 50, y: 50, width: 900, height: 700 },
      ],
      points: [
        { id: 'pt_dl', code: 'L01', deviceType: 'downlight', areaId: 'room_living', rx: 0.4, ry: 0.5 },
        { id: 'pt_vrf', code: 'AC1', deviceType: 'vrf-controller', areaId: 'room_living', rx: 0.6, ry: 0.5 },
      ],
      quoteContext: {
        hasQuote: true,
        quoteId: 'q_final',
        quoteName: '定稿报价',
        isFinalized: true,
        lockDesignModes: true,
        lockReason: '已按定稿报价锁定，如需调整请先修改点位图与报价单',
        derivedLightingMode: 'no_main_light',
        derivedAcMode: 'central',
      },
      shell: {
        walls: makeBoxWalls(),
        openings: [],
        // 即使 shell 里保留旧值，定稿报价也必须强制收敛到点位图/报价单结论
        lightingDesignMode: 'main_light',
        acDesignMode: 'wall_split',
      },
    };

    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      syncMode: 'optimistic',
    });
    engine.loadEeveeProject(basePayload, { embedMode: 'design' });

    expect(engine.getSnapshot().lightingDesignMode).toBe('no_main_light');
    expect(engine.getSnapshot().acDesignMode).toBe('central');

    // UI/协议层尝试切换必须被锁定拦截
    engine.setLightingDesignMode('main_light');
    engine.setAcDesignMode('wall_split');
    engine.dispatchUserIntent({ type: 'lighting_design', mode: 'main_light' });
    engine.receiveRawMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:state_patch',
      commands: [{ type: 'ac_design', mode: 'wall_split' }],
    });

    expect(engine.getSnapshot().lightingDesignMode).toBe('no_main_light');
    expect(engine.getSnapshot().acDesignMode).toBe('central');
    expect(engine.getSnapshot().lastCommandNotice?.message).toBe(
      '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    );

    // 非定稿报价对比预览阶段允许自由切换对比
    engine.loadEeveeProject(
      {
        ...basePayload,
        quoteContext: {
          hasQuote: true,
          quoteId: 'q_draft',
          quoteName: '方案初稿',
          isFinalized: false,
          lockDesignModes: false,
          lockReason: null,
          derivedLightingMode: 'no_main_light',
          derivedAcMode: 'central',
        },
      },
      { embedMode: 'design' }
    );
    engine.dispatchUserIntent({ type: 'lighting_design', mode: 'main_light' });
    engine.dispatchUserIntent({ type: 'ac_design', mode: 'wall_split' });
    expect(engine.getSnapshot().lightingDesignMode).toBe('main_light');
    expect(engine.getSnapshot().acDesignMode).toBe('wall_split');
  });
});
