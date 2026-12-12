import { describe, expect, it } from 'vitest';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import {
  EEVEE_PROTOCOL_VERSION,
  FloorPlanStudioEngine,
  type EeveeOutboundMessage,
  type EeveeProjectTwinPayload,
  type EeveeTransportAdapter,
} from '../src/eevee';
import {
  CLIENT_MORPH_WARMUP_MAX_MS,
  CLIENT_STANDBY_PLACEHOLDER_PLAN,
  CLIENT_STANDBY_PLAN_ID,
  computeTailGlbRevealBudget,
  isClientStandbyPlanId,
  resolveInitialBootPlan,
  resolveTailGlbSwapAction,
  shouldAllowScenePrecompile,
  shouldAwaitHostProjectPlan,
  shouldWarmupBeforeClientMorph,
  summarizeMorphFrameDeltas,
} from '../src/viewer/client3dBootPolicy';

function createCaptureTransport(): {
  transport: EeveeTransportAdapter;
  outbound: EeveeOutboundMessage[];
  emitInbound: (msg: unknown) => void;
} {
  const outbound: EeveeOutboundMessage[] = [];
  let inboundHandler: ((raw: unknown) => void) | null = null;
  return {
    outbound,
    transport: {
      name: 'test-capture',
      connect(onInbound) {
        inboundHandler = onInbound;
      },
      send(msg) {
        outbound.push(msg);
      },
      disconnect() {
        inboundHandler = null;
      },
    },
    emitInbound(msg) {
      inboundHandler?.(msg);
    },
  };
}

function buildSampleEeveeProjectPayload(): EeveeProjectTwinPayload {
  return {
    projectId: 'proj_issue508_custom',
    projectName: '天悦壹号 · 客户实测三居',
    sheet: {
      id: 'sheet_1',
      name: '主平面图',
      imageUrl: null,
      width: 1000,
      height: 800,
      mmPerUnit: 10,
    },
    areas: [
      { id: 'area_living', name: '客厅', areaType: 'living', x: 0, y: 0, width: 520, height: 420 },
      { id: 'area_master', name: '主卧', areaType: 'bedroom', x: 520, y: 0, width: 420, height: 420 },
      { id: 'area_kitchen', name: '厨房', areaType: 'kitchen', x: 0, y: 420, width: 360, height: 320 },
      { id: 'area_bath', name: '主卫', areaType: 'bathroom', x: 360, y: 420, width: 260, height: 320 },
    ],
    points: [
      { id: 'pt_sw_1', code: 'SW-01', deviceType: 'switch-2', cx: 40, cy: 200, areaId: 'area_living' },
      { id: 'pt_dl_1', code: 'DL-01', deviceType: 'downlight', cx: 260, cy: 210, areaId: 'area_living' },
      { id: 'pt_cur_1', code: 'CUR-01', deviceType: 'curtain-track', cx: 260, cy: 15, areaId: 'area_living' },
      { id: 'pt_ac_1', code: 'AC-01', deviceType: 'vrf-controller', cx: 720, cy: 200, areaId: 'area_master' },
    ],
    shell: {
      walls: [
        { id: 'W_N', start: [0, 0], end: [9400, 0], type: 'exterior' },
        { id: 'W_E', start: [9400, 0], end: [9400, 7400], type: 'exterior' },
        { id: 'W_S', start: [9400, 7400], end: [0, 7400], type: 'exterior' },
        { id: 'W_W', start: [0, 7400], end: [0, 0], type: 'exterior' },
        { id: 'W_DIV_V', start: [5200, 0], end: [5200, 4200], type: 'interior' },
        { id: 'W_DIV_H', start: [0, 4200], end: [6200, 4200], type: 'interior' },
      ],
      openings: [
        { id: 'WIN_LIVING', wallId: 'W_N', offsetAlongWall: 2600, type: 'floor_window', width: 2400 },
        { id: 'DOOR_MAIN', wallId: 'W_S', offsetAlongWall: 4700, type: 'entry_door', width: 1000 },
      ],
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
    },
  };
}

describe('Issue #508 — 客户端切入 3D 零示范屋闪现与入场动画防卡顿门禁', () => {
  describe('1. 启动户型策略：embed=design / embed=share 零示范屋挂载与零回归矩阵', () => {
    it('embed=design 与 embed=share 未显式带 ?plan= 时进入空白黑曜石待命态，零示范屋与零底图引用', () => {
      for (const embedMode of ['design', 'share'] as const) {
        const res = resolveInitialBootPlan(
          new URLSearchParams(`embed=${embedMode}&origin=http://localhost:3000`),
          embedMode,
          DEMO_FLOOR_PLANS,
          false
        );
        expect(res.awaitHostProject).toBe(true);
        expect(res.hasExplicitPlanParam).toBe(false);
        expect(res.initialPlan.meta.id).toBe(CLIENT_STANDBY_PLAN_ID);
        expect(isClientStandbyPlanId(res.initialPlan.meta.id)).toBe(true);
        expect(res.initialPlan.meta.backdrop2d).toBeUndefined();
        expect(res.initialPlan.walls).toHaveLength(0);
        expect(res.initialPlan.rooms).toHaveLength(0);
        expect(res.initialPlan.items).toHaveLength(0);
        expect(res.initialPlan.openings).toHaveLength(0);
      }
    });

    it('embed=hero、standalone、显式 ?plan= 与 ?mode=asset-lab 100% 保持既有行为零回归', () => {
      // standalone
      const standalone = resolveInitialBootPlan(new URLSearchParams(''), 'standalone', DEMO_FLOOR_PLANS, false);
      expect(standalone.awaitHostProject).toBe(false);
      expect(standalone.initialPlan.meta.id).toBe(DEMO_FLOOR_PLANS[0].meta.id);

      // embed=hero 默认与 180㎡ 车库
      const heroDefault = resolveInitialBootPlan(new URLSearchParams('embed=hero'), 'hero', DEMO_FLOOR_PLANS, false);
      expect(heroDefault.awaitHostProject).toBe(false);
      expect(heroDefault.initialPlan.meta.id).toBe(DEMO_FLOOR_PLANS[0].meta.id);

      const heroVilla = resolveInitialBootPlan(
        new URLSearchParams('embed=hero&plan=villa_garage_180'),
        'hero',
        DEMO_FLOOR_PLANS,
        false
      );
      expect(heroVilla.awaitHostProject).toBe(false);
      expect(heroVilla.initialPlan.meta.id).toBe('villa_garage_180');

      // embed=design 显式带 ?plan=
      const designExplicit = resolveInitialBootPlan(
        new URLSearchParams('embed=design&plan=villa_garage_180'),
        'design',
        DEMO_FLOOR_PLANS,
        false
      );
      expect(designExplicit.awaitHostProject).toBe(false);
      expect(designExplicit.hasExplicitPlanParam).toBe(true);
      expect(designExplicit.initialPlan.meta.id).toBe('villa_garage_180');

      // ?mode=asset-lab 即使携带 embed=design 也不拦截
      expect(
        shouldAwaitHostProjectPlan({
          embedMode: 'design',
          hasExplicitPlanParam: false,
          initialAssetLab: true,
        })
      ).toBe(false);
    });

    it('待命态引擎立即可发出 twin:ready 握手，收到 eevee:init_from_project 后单次切入真实项目', () => {
      const cap = createCaptureTransport();
      const engine = new FloorPlanStudioEngine({
        initialPlan: CLIENT_STANDBY_PLACEHOLDER_PLAN,
        syncMode: 'optimistic_confirmed',
      });
      engine.connectTransport(cap.transport);

      // 1. 立即发出 twin:ready，且未编译任何示范屋（无 reference_residence_110 / 无 backdrop2d）
      const firstReady = cap.outbound.find((m) => m.kind === 'twin:ready');
      expect(firstReady).toBeDefined();
      expect(firstReady && firstReady.kind === 'twin:ready' ? firstReady.planId : '').toBe(
        CLIENT_STANDBY_PLAN_ID
      );
      const standbySnap = engine.getSnapshot();
      expect(isClientStandbyPlanId(standbySnap.plan.meta.id)).toBe(true);
      expect(standbySnap.plan.meta.backdrop2d).toBeUndefined();
      expect(standbySnap.compiled.resolvedItems).toHaveLength(0);

      // 2. 宿主延迟下发 eevee:init_from_project → 单次编译真实项目并退出待命态
      const payload = buildSampleEeveeProjectPayload();
      cap.emitInbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'eevee:init_from_project',
        project: payload,
        embedMode: 'design',
        initialViewMode: '3d',
      });

      const realSnap = engine.getSnapshot();
      expect(isClientStandbyPlanId(realSnap.plan.meta.id)).toBe(false);
      expect(realSnap.plan.meta.id).toBe('eevee_proj_issue508_custom');
      expect(realSnap.compiled.roomMetrics.length).toBeGreaterThanOrEqual(4);
      expect(realSnap.plan.meta.backdrop2d).toBeUndefined();

      const readyMsgs = cap.outbound.filter((m) => m.kind === 'twin:ready');
      expect(readyMsgs.length).toBe(2);
      expect(readyMsgs[1].kind === 'twin:ready' ? readyMsgs[1].planId : '').toBe(
        'eevee_proj_issue508_custom'
      );

      engine.dispose();
    });
  });

  describe('2. 入场动画流畅护栏：短预热窗口、禁动画期同步 compile、尾包 GLB 按帧限流', () => {
    it('客户端 3D 入场启用 <=900ms 预热窗口，待命态 / 2D / hero 滚动态不阻断', () => {
      expect(CLIENT_MORPH_WARMUP_MAX_MS).toBeLessThanOrEqual(900);
      expect(CLIENT_MORPH_WARMUP_MAX_MS).toBeGreaterThanOrEqual(300);

      expect(
        shouldWarmupBeforeClientMorph({
          warmupBeforeMorph: true,
          standby: false,
          isHeroScrub: false,
          viewDimension: '3d',
        })
      ).toBe(true);
      expect(
        shouldWarmupBeforeClientMorph({
          warmupBeforeMorph: true,
          standby: true,
          isHeroScrub: false,
          viewDimension: '3d',
        })
      ).toBe(false);
      expect(
        shouldWarmupBeforeClientMorph({
          warmupBeforeMorph: true,
          standby: false,
          isHeroScrub: false,
          viewDimension: '2d',
        })
      ).toBe(false);
      expect(
        shouldWarmupBeforeClientMorph({
          warmupBeforeMorph: false,
          standby: false,
          isHeroScrub: false,
          viewDimension: '3d',
        })
      ).toBe(false);
    });

    it('2D→3D 动画播放期间严禁触发同步 renderer.compile（一律延后至动画结束）', () => {
      expect(shouldAllowScenePrecompile({ morphActive: true, warmingUp: false })).toEqual({
        allowNow: false,
        deferUntilAfterMorph: true,
      });
      expect(shouldAllowScenePrecompile({ morphActive: true, warmingUp: false, force: true })).toEqual({
        allowNow: false,
        deferUntilAfterMorph: true,
      });
      // 预热进行中跳过零散编译，收口 force=true 执行唯一一次预编译
      expect(shouldAllowScenePrecompile({ morphActive: false, warmingUp: true })).toEqual({
        allowNow: false,
        deferUntilAfterMorph: false,
      });
      expect(shouldAllowScenePrecompile({ morphActive: false, warmingUp: true, force: true })).toEqual({
        allowNow: true,
        deferUntilAfterMorph: false,
      });
      expect(shouldAllowScenePrecompile({ morphActive: false, warmingUp: false })).toEqual({
        allowNow: true,
        deferUntilAfterMorph: false,
      });
    });

    it('尾包 GLB 在动画期间入队按帧限流（<=1 个/帧），预热期静默就位，稳态正常淡入', () => {
      expect(resolveTailGlbSwapAction({ warmingUp: true, morphActive: false })).toBe('immediate_silent');
      expect(resolveTailGlbSwapAction({ warmingUp: false, morphActive: true })).toBe('queue_throttled');
      expect(resolveTailGlbSwapAction({ warmingUp: false, morphActive: false })).toBe('immediate_fade');
      expect(computeTailGlbRevealBudget(true)).toBe(1);
      expect(computeTailGlbRevealBudget(false)).toBe(2);
    });

    it('帧间隔统计正确计算 p50 / p95 / max 与 >50ms 长帧数', () => {
      const summary = summarizeMorphFrameDeltas([16.4, 16.7, 16.8, 17.1, 16.5, 16.9, 18.2, 54.0, 16.6, 17.0]);
      expect(summary.count).toBe(10);
      expect(summary.p50Ms).toBeLessThan(18);
      expect(summary.maxMs).toBe(54);
      expect(summary.longFrameCount50Ms).toBe(1);
    });
  });
});
