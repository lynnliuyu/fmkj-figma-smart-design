import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSceneInteractionFxOverlay } from '../src/assets/poweredEffects';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan } from '../src/core/sceneCompiler';
import type { Vec2Mm, WallSpec } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import {
  compileEeveeProjectToFloorPlan,
  EEVEE_PROTOCOL_VERSION,
  FloorPlanStudioEngine,
  parseEeveeInboundMessage,
  type EeveeOutboundMessage,
  type EeveeProjectTwinPayload,
} from '../src/eevee';
import { isPointInPolygon2D } from '../src/smart/roomContourClamp';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { buildItemFocusTargetMm } from '../src/viewer/deviceFocusCamera';
import { resolveDeviceShowcaseSnapshot } from '../src/viewer/deviceShowcaseState';

function makeRoomBoxShell(widthMm = 8000, depthMm = 6000): EeveeProjectTwinPayload['shell'] {
  const walls: WallSpec[] = [
    { id: 'w_n', start: [0, 0], end: [widthMm, 0], type: 'exterior', thickness: 240 },
    { id: 'w_e', start: [widthMm, 0], end: [widthMm, depthMm], type: 'exterior', thickness: 240 },
    { id: 'w_s', start: [widthMm, depthMm], end: [0, depthMm], type: 'exterior', thickness: 240 },
    { id: 'w_w', start: [0, depthMm], end: [0, 0], type: 'exterior', thickness: 240 },
  ];
  return {
    walls,
    openings: [],
    rooms: [
      {
        id: 'room_living',
        name: '客厅',
        type: 'living',
        polygon: [
          [120, 120],
          [widthMm - 120, 120],
          [widthMm - 120, depthMm - 120],
          [120, depthMm - 120],
        ],
      },
    ],
    lightingDesignMode: 'no_main_light',
  };
}

function getDiffuserMaterial(group: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.userData?.isLightStripDiffuser && obj.material instanceof THREE.MeshStandardMaterial) {
      found = obj.material;
    }
  });
  return found;
}

describe('Issue #497: 3D compiler multi-segment polyline light strip (stripPath) support', () => {
  it('preserves stripPath and stripLengthMm through protocol Zod validation and compiles straight 2-point strips accurately', () => {
    const project: EeveeProjectTwinPayload = {
      projectId: 'proj_strip_straight',
      projectName: '直线灯带协议与投影校验',
      sheet: { id: 's1', name: '1F', width: 800, height: 600, x: 0, y: 0 },
      points: [
        {
          id: 'pt_straight',
          code: 'LD1',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.5,
          ry: 0.1,
          stripPath: [
            [0.2, 0.1],
            [0.8, 0.1],
          ],
          stripLengthMm: 4800,
          productId: 'sku_strip_01',
          productName: '极简暗藏调色灯带',
        },
      ],
      shell: makeRoomBoxShell(8000, 6000),
    };

    // 1. 协议入站校验必须完整保留 stripPath 与 stripLengthMm
    const parsed = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:init_from_project',
      project,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.message.kind !== 'eevee:init_from_project') return;
    expect(parsed.message.project.points?.[0]?.stripPath).toEqual([
      [0.2, 0.1],
      [0.8, 0.1],
    ]);
    expect(parsed.message.project.points?.[0]?.stripLengthMm).toBe(4800);

    // 2. 编译结果：单段 4800mm、0° 朝向、中心 (4000, 600)、绝不虚增点位数
    const result = compileEeveeProjectToFloorPlan(parsed.message.project);
    expect(result.summary.totalPoints).toBe(1);
    expect(result.summary.projectedItemCount).toBe(1);
    expect(Object.keys(result.pointMetaByPointId)).toEqual(['pt_straight']);

    const stripItems = result.plan.items.filter((it) => it.assetId === 'light_strip_bar');
    expect(stripItems).toHaveLength(1);
    expect(stripItems[0].id).toBe('eevee_pt_pt_straight');
    expect(stripItems[0].size?.width).toBe(4800);
    expect(stripItems[0].placement).toMatchObject({
      mode: 'world',
      position: [4000, 600],
      rotationDeg: 0,
      elevation: 2520,
    });
    expect(stripItems[0].params).toMatchObject({
      eeveePointId: 'pt_straight',
      eeveePointCode: 'LD1',
      eeveeStripLengthMm: 4800,
    });
    expect(result.pointMetaByPointId.pt_straight.stripLengthMm).toBe(4800);
    expect(result.pointMetaByPointId.pt_straight.itemIds).toEqual(['eevee_pt_pt_straight']);
  });

  it('compiles L-shape (3 pts) and U-shape (4 pts) polylines into continuous segments, filters degenerate micro-segments, and never inflates point counts', () => {
    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_strip_lu',
      projectName: 'L型与U型多段折线灯带校验',
      sheet: { id: 's1', name: '1F', width: 800, height: 600, x: 0, y: 0 },
      points: [
        {
          id: 'pt_l_strip',
          code: 'LD-L',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.3,
          ry: 0.2,
          // L 型折线 + 中间夹杂 1 段 32mm 抖动退化段，必须被自动过滤并输出连续 2 段
          stripPath: [
            [0.15, 0.12],
            [0.45, 0.12],
            [0.454, 0.12], // 32mm 退化段 -> 应过滤
            [0.45, 0.52],
          ],
        },
        {
          id: 'pt_u_strip',
          code: 'LD-U',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.7,
          ry: 0.45,
          // U 型三段折线：北段(向东 2000mm) -> 东段(向南 2400mm) -> 南段(向西 2000mm)
          stripPath: [
            [0.6, 0.2],
            [0.85, 0.2],
            [0.85, 0.6],
            [0.6, 0.6],
          ],
          stripLengthMm: 6400,
        },
      ],
      shell: makeRoomBoxShell(8000, 6000),
    };

    const result = compileEeveeProjectToFloorPlan(payload);
    // 2 个灯带点位共拆出 2 + 3 = 5 根 3D 灯槽，但业务点位计数严格保持 2
    expect(result.summary.totalPoints).toBe(2);
    expect(result.summary.projectedItemCount).toBe(2);
    expect(Object.keys(result.pointMetaByPointId)).toHaveLength(2);

    const lSegs = result.plan.items.filter((i) => i.params?.eeveePointId === 'pt_l_strip');
    expect(lSegs.map((s) => s.id)).toEqual(['eevee_pt_pt_l_strip', 'eevee_pt_pt_l_strip__seg1']);
    expect(lSegs[0].size?.width).toBe(2400);
    expect(lSegs[0].placement.mode === 'world' ? lSegs[0].placement.rotationDeg : null).toBe(0);
    expect(lSegs[1].size?.width).toBe(2400);
    expect(lSegs[1].placement.mode === 'world' ? lSegs[1].placement.rotationDeg : null).toBe(-90);
    expect(lSegs.every((s) => s.params?.eeveePointCode === 'LD-L')).toBe(true);

    const uSegs = result.plan.items.filter((i) => i.params?.eeveePointId === 'pt_u_strip');
    expect(uSegs.map((s) => s.id)).toEqual([
      'eevee_pt_pt_u_strip',
      'eevee_pt_pt_u_strip__seg1',
      'eevee_pt_pt_u_strip__seg2',
    ]);
    expect(uSegs.map((s) => s.size?.width)).toEqual([2000, 2400, 2000]);
    expect(
      uSegs.map((s) => (s.placement.mode === 'world' ? s.placement.rotationDeg : null))
    ).toEqual([0, -90, 180]);

    // 检验 U 型首尾拐点连续衔接（seg0 终点 === seg1 起点，seg1 终点 === seg2 起点）
    const segmentEnd = (item: (typeof uSegs)[number], dirSign: -1 | 1): Vec2Mm => {
      if (item.placement.mode !== 'world') return [0, 0];
      const [cx, cy] = item.placement.position;
      const rot = ((item.placement.rotationDeg ?? 0) * Math.PI) / 180;
      const half = (item.size?.width ?? 0) * 0.5;
      return [cx + Math.cos(rot) * half * dirSign, cy - Math.sin(rot) * half * dirSign];
    };
    const [s0EndX, s0EndY] = segmentEnd(uSegs[0], 1);
    const [s1StartX, s1StartY] = segmentEnd(uSegs[1], -1);
    const [s1EndX, s1EndY] = segmentEnd(uSegs[1], 1);
    const [s2StartX, s2StartY] = segmentEnd(uSegs[2], -1);
    expect(Math.hypot(s0EndX - s1StartX, s0EndY - s1StartY)).toBeLessThan(2);
    expect(Math.hypot(s1EndX - s2StartX, s1EndY - s2StartY)).toBeLessThan(2);

    // 同一折线所有子段在 pointMetaByItemId 中均指向同一主元数据
    const uMeta = result.pointMetaByPointId.pt_u_strip;
    expect(uMeta.itemIds).toEqual([
      'eevee_pt_pt_u_strip',
      'eevee_pt_pt_u_strip__seg1',
      'eevee_pt_pt_u_strip__seg2',
    ]);
    for (const segId of uMeta.itemIds!) {
      expect(result.pointMetaByItemId[segId]).toBe(uMeta);
    }
  });

  it('strictly clamps polyline strip segments inside irregular concave & Case 05 pipe-shaft room polygons with zero exterior overhang', () => {
    const hobbyPoly: Vec2Mm[] = [
      [3000, 0],
      [7000, 0],
      [7000, 3600],
      [3000, 3600],
    ];
    const lLivingPoly: Vec2Mm[] = [
      [0, 3600],
      [7000, 3600],
      [7000, 8200],
      [3000, 8200],
      [3000, 5600],
      [0, 5600],
    ];

    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_case05_polyline_clamp',
      projectName: 'Case 05 异形房与管井退界折线灯带钳制校验',
      sheet: { id: 's1', name: '1F', width: 700, height: 820, x: 0, y: 0 },
      points: [
        {
          id: 'pt_hobby_overhang',
          code: 'LD-H',
          deviceType: 'light-strip',
          areaId: 'room_hobby',
          rx: 5000 / 7000,
          ry: 300 / 8200,
          // 北段故意探入北侧管井缺口 x=1500，东段贴外墙中轴线 x=7000 绘制
          stripPath: [
            [1500 / 7000, 260 / 8200],
            [7000 / 7000, 260 / 8200],
            [7000 / 7000, 3400 / 8200],
          ],
        },
        {
          id: 'pt_living_concave',
          code: 'LD-C',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 4500 / 7000,
          ry: 5000 / 8200,
          // 凹形客厅内折线，南段故意越过西南缺口边界 x=1200（y=7800 位于缺口外侧！）
          stripPath: [
            [6800 / 7000, 4000 / 8200],
            [6800 / 7000, 7800 / 8200],
            [1200 / 7000, 7800 / 8200],
          ],
        },
      ],
      shell: {
        walls: [
          { id: 'W_NORTH', start: [0, 0], end: [7000, 0], type: 'exterior', thickness: 240 },
          { id: 'W_EAST', start: [7000, 0], end: [7000, 8200], type: 'exterior', thickness: 240 },
          { id: 'W_SOUTH_E', start: [7000, 8200], end: [3000, 8200], type: 'exterior', thickness: 240 },
          { id: 'W_NOTCH_V', start: [3000, 8200], end: [3000, 5600], type: 'exterior', thickness: 240 },
          { id: 'W_SOUTH_W', start: [3000, 5600], end: [0, 5600], type: 'exterior', thickness: 240 },
          { id: 'W_WEST_L', start: [0, 5600], end: [0, 3600], type: 'exterior', thickness: 240 },
          { id: 'W_DIV', start: [0, 3600], end: [7000, 3600], type: 'interior', thickness: 150 },
          { id: 'W_HOBBY_W', start: [3000, 0], end: [3000, 3600], type: 'exterior', thickness: 240 },
        ],
        openings: [],
        rooms: [
          { id: 'room_hobby', name: '多功能兴趣室', type: 'study', polygon: hobbyPoly },
          { id: 'room_living', name: '异形客厅', type: 'living', polygon: lLivingPoly },
        ],
      },
    };

    const result = compileEeveeProjectToFloorPlan(payload);
    const polyByRoom = new Map<string, Vec2Mm[]>([
      ['room_hobby', hobbyPoly],
      ['room_living', lLivingPoly],
    ]);

    const hobbySegs = result.plan.items.filter((i) => i.params?.eeveePointId === 'pt_hobby_overhang');
    const livingSegs = result.plan.items.filter((i) => i.params?.eeveePointId === 'pt_living_concave');
    expect(hobbySegs).toHaveLength(2);
    expect(livingSegs).toHaveLength(2);

    // 验证每根灯带段的起点、中点、终点全部严格位于所属房间多边形内部，彻底无外墙/管井白条
    for (const seg of [...hobbySegs, ...livingSegs]) {
      expect(seg.placement.mode).toBe('world');
      if (seg.placement.mode !== 'world') continue;
      const poly = polyByRoom.get(seg.roomId!)!;
      const [cx, cy] = seg.placement.position;
      const halfW = (seg.size?.width ?? 760) * 0.5;
      const rot = ((seg.placement.rotationDeg ?? 0) * Math.PI) / 180;
      const ux = Math.cos(rot);
      const uy = -Math.sin(rot);
      for (const s of [-halfW, 0, halfW]) {
        const px = cx + ux * s;
        const py = cy + uy * s;
        expect(
          isPointInPolygon2D(px, py, poly),
          `${seg.id} sample (${Math.round(px)}, ${Math.round(py)}) must stay inside ${seg.roomId}`
        ).toBe(true);
        if (seg.roomId === 'room_hobby') {
          expect(px).toBeGreaterThanOrEqual(3045);
          expect(px).toBeLessThanOrEqual(6985);
        }
        if (seg.roomId === 'room_living') {
          // 绝不探入西南缺口 (x < 3000 && y > 5600)
          expect(px < 3000 && py > 5600).toBe(false);
        }
      }
    }
  });

  it('preserves 100% legacy single-point light-strip fallback when stripPath is omitted, <2 points, or all-degenerate', () => {
    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_legacy_strip_fallback',
      projectName: '历史单点灯带零回归校验',
      sheet: { id: 's1', name: '1F', width: 800, height: 600, x: 0, y: 0 },
      points: [
        {
          id: 'pt_legacy_none',
          code: 'LD1',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.35,
          ry: 0.3,
          angle: Math.PI / 2,
        },
        {
          id: 'pt_legacy_single_vertex',
          code: 'LD2',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.55,
          ry: 0.3,
          stripPath: [[0.55, 0.3]],
        },
        {
          id: 'pt_legacy_degenerate',
          code: 'LD3',
          deviceType: 'light-strip',
          areaId: 'room_living',
          rx: 0.7,
          ry: 0.3,
          stripPath: [
            [0.7, 0.3],
            [0.701, 0.3],
          ],
        },
      ],
      shell: makeRoomBoxShell(8000, 6000),
    };

    const result = compileEeveeProjectToFloorPlan(payload);
    expect(result.summary.totalPoints).toBe(3);
    expect(result.summary.projectedItemCount).toBe(3);

    const items = result.plan.items.filter((i) => i.assetId === 'light_strip_bar');
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.id)).toEqual([
      'eevee_pt_pt_legacy_none',
      'eevee_pt_pt_legacy_single_vertex',
      'eevee_pt_pt_legacy_degenerate',
    ]);
    // 历史单点保留原有 760mm 默认宽度（未传 size 覆盖）与旋转角度换算
    expect(items[0].size).toBeUndefined();
    expect(items[0].placement).toMatchObject({
      mode: 'world',
      position: [2800, 1800],
      rotationDeg: -90,
      elevation: 2520,
    });
  });

  it('synchronizes all segments across 5 scenes (incl. cinema 2700K), click-any-segment toggle, drawer highlight, #488 base ring, and #464 invariants', () => {
    const refPayload: EeveeProjectTwinPayload = {
      projectId: 'proj_ref_polyline_sync',
      projectName: '示范三居折线灯带全链路联动',
      sheet: { id: 's1', name: '1F', width: 1069.5, height: 1059.5, x: 0, y: 0 },
      points: [
        {
          id: 'pt_living_u',
          code: 'LD1',
          deviceType: 'light-strip',
          areaId: 'living_room',
          rx: 8000 / 10695,
          ry: 5400 / 10595,
          stripPath: [
            [6300 / 10695, 3850 / 10595],
            [10200 / 10695, 3850 / 10595],
            [10200 / 10695, 6850 / 10595],
            [7200 / 10695, 6850 / 10595],
          ],
          stripLengthMm: 9900,
          productId: 'prod_strip_u',
          productName: '客厅 U 型暗藏调色灯带',
          productModel: 'LS-PRO-2700K',
        },
        {
          id: 'pt_master_l',
          code: 'LD2',
          deviceType: 'light-strip',
          areaId: 'master_bedroom',
          rx: 8200 / 10695,
          ry: 1800 / 10595,
          stripPath: [
            [7000 / 10695, 350 / 10595],
            [10350 / 10695, 350 / 10595],
            [10350 / 10695, 3300 / 10595],
          ],
          productId: 'prod_strip_l',
          productName: '主卧 L 型暗藏氛围灯带',
        },
      ],
      shell: {
        walls: REFERENCE_RESIDENCE_PLAN.walls,
        openings: REFERENCE_RESIDENCE_PLAN.openings,
        rooms: REFERENCE_RESIDENCE_PLAN.rooms,
        furniture: REFERENCE_RESIDENCE_PLAN.items.filter((it) => !it.id.startsWith('eevee_')),
        lightingDesignMode: 'no_main_light',
      },
    };

    const outbound: EeveeOutboundMessage[] = [];
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      syncMode: 'optimistic',
    });
    engine.connectTransport({
      name: 'test-capture',
      connect() {},
      send(msg) { outbound.push(msg); },
      disconnect() {},
    });

    const compiledEevee = engine.loadEeveeProject(refPayload, { initialScene: 'home' });
    const snapHome = engine.getSnapshot();

    // 1. 两个折线灯带各对应且仅对应 1 条逻辑 SmartLightStripState（不按段数膨胀）
    expect(compiledEevee.summary.totalPoints).toBe(2);
    expect(compiledEevee.summary.projectedItemCount).toBe(2);
    const pointStrips = snapHome.smartState.lightStrips.filter((s) => Boolean(s.eeveePointId));
    expect(pointStrips).toHaveLength(2);
    const livingStrip = pointStrips.find((s) => s.eeveePointId === 'pt_living_u')!;
    expect(livingStrip.itemIds).toEqual([
      'eevee_pt_pt_living_u',
      'eevee_pt_pt_living_u__seg1',
      'eevee_pt_pt_living_u__seg2',
    ]);

    // 2. 构建真实 Three.js 场景树与智能光效控制器，校验全部拐段共用同一发光材质 + 场景同步
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(snapHome.compiled, materials);
    const smartFx = createSmartEffectsController(snapHome.compiled, { qualityTier: 'balanced' });
    const dummyScene = new THREE.Scene();
    dummyScene.add(built.root);
    const overlay = createSceneInteractionFxOverlay(dummyScene);

    try {
      const segGroups = livingStrip.itemIds!.map((id) => built.itemGroups.get(id)!.group);
      expect(segGroups).toHaveLength(3);
      const segMats = segGroups.map((g) => getDiffuserMaterial(g));
      expect(segMats[0]).not.toBeNull();
      // 同一条 U 型折线灯带全部 3 段共享同一个自发光材质实例
      expect(segMats[1]).toBe(segMats[0]);
      expect(segMats[2]).toBe(segMats[0]);

      // 切换至家庭影院场景：整条 U 型灯带以 2700K 暖光同步点亮
      engine.handleInboundMessage({ kind: 'eevee:set_scene', sceneId: 'cinema' });
      const cinemaSnap = engine.getSnapshot();
      const cinemaLivingStrip = cinemaSnap.smartState.lightStrips.find((s) => s.id === livingStrip.id)!;
      expect(cinemaLivingStrip.on).toBe(true);
      expect(cinemaLivingStrip.kelvin).toBe(2700);
      built.syncEmbeddedLightStrips(cinemaSnap.smartState.lightStrips, 'night');
      smartFx.update(cinemaSnap.smartState, 0.016, 1.0, 'night', new Set());
      expect(segMats[0]!.emissiveIntensity).toBeGreaterThan(1.0);
      expect(segMats[0]!.emissive.getHex()).toBe(0xffb866); // 2700K 暖琥珀色
      expect(smartFx.getDeviceObject('light_strip', livingStrip.id)).not.toBeNull();

      // 切换至离家布防：整条折线灯带全段同步熄灭
      engine.handleInboundMessage({ kind: 'eevee:set_scene', sceneId: 'away' });
      const awaySnap = engine.getSnapshot();
      expect(awaySnap.smartState.lightStrips.find((s) => s.id === livingStrip.id)?.on).toBe(false);
      built.syncEmbeddedLightStrips(awaySnap.smartState.lightStrips, 'night');
      expect(segMats[0]!.emissiveIntensity).toBe(0);

      // 3. 3D 点击第 3 段拐段（__seg2）：特写橱窗返回统一规范 key，开关指令同步点亮全 3 段
      const seg2Showcase = resolveDeviceShowcaseSnapshot(
        { source: 'item', itemId: 'eevee_pt_pt_living_u__seg2' },
        awaySnap.compiled,
        awaySnap.smartState
      );
      expect(seg2Showcase).not.toBeNull();
      expect(seg2Showcase!.key).toBe('item:eevee_pt_pt_living_u');
      expect(seg2Showcase!.fxKind).toBe('light_strip');
      expect(seg2Showcase!.canToggle).toBe(true);
      expect(seg2Showcase!.togglePlan?.commands).toEqual([
        { type: 'light_strip', id: livingStrip.id, on: true },
      ]);

      engine.dispatchUserIntent(seg2Showcase!.togglePlan!.commands[0]);
      const toggledSnap = engine.getSnapshot();
      expect(toggledSnap.smartState.lightStrips.find((s) => s.id === livingStrip.id)?.on).toBe(true);
      built.syncEmbeddedLightStrips(toggledSnap.smartState.lightStrips, 'night');
      expect(segMats[0]!.emissiveIntensity).toBeGreaterThan(1.0);

      // 4. 点选任意拐段上报 twin:point_selected 均回传同一 Eevee pointId/pointCode
      outbound.length = 0;
      engine.notifyItemSelected('eevee_pt_pt_living_u__seg2', 'light_strip_bar', 'living_room');
      const ptSelected = outbound.find((m) => m.kind === 'twin:point_selected');
      expect(ptSelected).toMatchObject({
        kind: 'twin:point_selected',
        pointId: 'pt_living_u',
        pointCode: 'LD1',
        itemId: 'eevee_pt_pt_living_u',
      });

      // 5. 2D/3D 点位抽屉下发 highlight_points + 聚焦相机目标覆盖整条 U 型折线中心
      engine.handleInboundMessage({
        kind: 'eevee:highlight_points',
        pointIds: ['pt_living_u'],
        focus: true,
      });
      const hiSnap = engine.getSnapshot();
      expect(hiSnap.highlightedPointIds).toEqual(['pt_living_u']);
      expect(hiSnap.activeRoomId).toBe('living_room');
      const seg0Resolved = hiSnap.compiled.resolvedItems.find((i) => i.spec.id === 'eevee_pt_pt_living_u')!;
      const seg2Resolved = hiSnap.compiled.resolvedItems.find((i) => i.spec.id === 'eevee_pt_pt_living_u__seg2')!;
      const focus0 = buildItemFocusTargetMm(seg0Resolved, hiSnap.compiled);
      const focus2 = buildItemFocusTargetMm(seg2Resolved, hiSnap.compiled);
      // 点击主段或末段聚焦目标一致，且位于整个 U 型跨度中央（而非单段北墙处）
      expect(focus0.x).toBeCloseTo(focus2.x, 1);
      expect(focus0.z).toBeCloseTo(focus2.z, 1);
      expect(focus0.z).toBeGreaterThan(4800);

      // 6. #488 精雕微光底环同步包裹全 3 段 U 型折线（尺寸明显大于单段）
      overlay.setSelectedTarget(segGroups, 0xf5c77e);
      expect(overlay.getSelectedActive()).toBe(true);
      const baseRing = overlay.root.getObjectByName('scene_selected_base_ring') as THREE.Mesh;
      expect(baseRing).not.toBeNull();
      expect(baseRing.scale.x).toBeGreaterThan(2.5);
      expect(baseRing.scale.z).toBeGreaterThan(2.5);

      // 7. #464 巡航与静态合批不变量为 0，且 Layer 2 隐形点击热区永不并入静态合批或漂移至 Layer 0
      built.setSettledBatchEnabled?.(true);
      const seg2HitProxy = built.itemGroups
        .get('eevee_pt_pt_living_u__seg2')
        ?.group.getObjectByName('strip_hit_proxy_eevee_pt_pt_living_u__seg2') as THREE.Mesh | undefined;
      expect(seg2HitProxy).toBeDefined();
      expect(seg2HitProxy!.userData.keepUnmerged).toBe(true);
      expect(seg2HitProxy!.layers.isEnabled(2)).toBe(true);
      expect(seg2HitProxy!.layers.isEnabled(0)).toBe(false);

      const beforeToggles = built.getSettledBatchStats?.().toggleCount ?? 0;
      engine.handleInboundMessage({ kind: 'eevee:set_scene', sceneId: 'warm_vibe' });
      built.syncEmbeddedLightStrips(engine.getSnapshot().smartState.lightStrips, 'night');
      smartFx.update(engine.getSnapshot().smartState, 0.016, 2.0, 'night', new Set());
      const afterToggles = built.getSettledBatchStats?.().toggleCount ?? 0;
      expect(afterToggles - beforeToggles).toBe(0);
      expect(smartFx.getCameraGeoRebuildCount?.()).toBe(0);

      // 关闭静态合批后 Layer 2 热区仍保持在 Layer 2（不产生渲染 Draw Call）
      built.setSettledBatchEnabled?.(false);
      expect(seg2HitProxy!.layers.isEnabled(2)).toBe(true);
      expect(seg2HitProxy!.layers.isEnabled(0)).toBe(false);
    } finally {
      overlay.dispose();
      smartFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
      engine.dispose();
    }
  });
});
