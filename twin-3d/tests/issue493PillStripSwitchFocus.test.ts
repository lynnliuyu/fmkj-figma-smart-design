import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSceneInteractionFxOverlay } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { buildNonDestructiveMergedBatch } from '../src/core/meshMerge';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec, Vec2Mm } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import {
  compileEeveeProjectToFloorPlan,
  FloorPlanStudioEngine,
  type EeveeProjectTwinPayload,
} from '../src/eevee';
import { getZonePreset } from '../src/presets';
import {
  clampLinearFixtureToRoomContour,
  clipWallSpanToRoomContour,
  isPointInPolygon2D,
} from '../src/smart/roomContourClamp';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import type { SmartSceneId } from '../src/smart/smartHomeTypes';
import {
  buildItemFocusTargetMm,
  computeDeviceFocusPose,
  getWallFocusMode,
} from '../src/viewer/deviceFocusCamera';
import {
  ACTIVE_SCENE_STATUS_LABEL,
  formatSmartControlStatusSummary,
} from '../src/viewer/SmartControlPanel';

function compileSpec(plan: FloorPlanSpec) {
  return compileFloorPlan(plan, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
}

describe('Issue #493: 3D status pill scene sync, room-clamped strips & wall-mounted focus camera', () => {
  it('syncs the top-left status pill label and live lit light count across all scenes and custom fallback', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
    });

    const expectedScenes: Array<{ sceneId: SmartSceneId; label: string; expectZeroLights?: boolean }> = [
      { sceneId: 'home', label: '归家欢迎' },
      { sceneId: 'bright', label: '亲友会客' },
      { sceneId: 'cinema', label: '家庭影院' },
      { sceneId: 'night', label: '柔和起夜' },
      { sceneId: 'away', label: '离家布防', expectZeroLights: true },
      { sceneId: 'warm_vibe', label: '暖居氛围' },
      { sceneId: 'soft_glow', label: '柔光氛围' },
    ];

    for (const { sceneId, label, expectZeroLights } of expectedScenes) {
      engine.handleInboundMessage({ kind: 'eevee:set_scene', sceneId });
      const snap = engine.getSnapshot();
      expect(snap.smartState.activeScene).toBe(sceneId);
      expect(ACTIVE_SCENE_STATUS_LABEL[sceneId]).toBe(label);

      const litCount = snap.smartState.lights.filter((l) => l.on).length;
      const summary = formatSmartControlStatusSummary(snap.smartState);
      expect(summary).toBe(`灯 ${litCount} 开 · ${label}`);
      if (expectZeroLights) {
        expect(litCount).toBe(0);
        expect(summary).toBe('灯 0 开 · 离家布防');
      } else {
        expect(litCount).toBeGreaterThan(0);
        if (sceneId !== 'away') {
          expect(summary).not.toContain('居家布防');
        }
      }
    }

    // 手动调节单灯后切回 custom，状态胶囊自动回退显示当前安防态势与实开灯数
    engine.handleInboundMessage({ kind: 'eevee:set_scene', sceneId: 'cinema' });
    const firstLight = engine.getSnapshot().smartState.lights[0];
    expect(firstLight).toBeDefined();
    engine.dispatchUserIntent({ type: 'light', id: firstLight.id, on: !firstLight.on });
    const customSnap = engine.getSnapshot();
    expect(customSnap.smartState.activeScene).toBe('custom');
    const customLit = customSnap.smartState.lights.filter((l) => l.on).length;
    expect(formatSmartControlStatusSummary(customSnap.smartState)).toBe(`灯 ${customLit} 开 · 居家布防`);

    // 手动切换安防模式后胶囊同步展示对应布防/撤防文案
    engine.dispatchUserIntent({ type: 'security.arm', armMode: 'disarmed' });
    expect(formatSmartControlStatusSummary(engine.getSnapshot().smartState)).toBe(
      `灯 ${customLit} 开 · 已撤防`
    );
  });

  it('strictly clamps ceiling cove, baseboard, and no-main linear lighting inside room contours (eliminating Case 05 pipe-shaft overhang)', () => {
    // 复现 Case 05 北侧 500㎡ 异形管井场景：
    // - W_NORTH_OVERHANG 横跨 [0..7000]，其中 [0..3000] 为非户内管井缺口，仅 [3000..7000] 属于多功能兴趣室（中点 3500 恰好在房内！）
    // - 另含凹形 L 客厅与跨房间长隔墙，验证灯槽、踢脚线、无主灯轨道与 Eevee 线性灯点位全量零外溢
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

    // 1. 纯几何裁剪：跨管井外墙 [180..6820] 必须完全截断在 x >= 3000 + 140
    const clipped = clipWallSpanToRoomContour(
      [0, 0],
      [1, 0],
      [0, 1],
      180,
      6820,
      148,
      hobbyPoly,
      { endClearanceMm: 140, minLengthMm: 480, deepProbeExtraMm: 85 }
    );
    expect(clipped).toHaveLength(1);
    expect(clipped[0][0]).toBeGreaterThanOrEqual(3140);
    expect(clipped[0][1]).toBeLessThanOrEqual(6820);

    // 2. 完整 3D 特效场景：核查每个吊顶灯槽段中心与两端严格落在其所属房间多边形内，绝不越入 [0..3000] 管井区
    const megaFlatPlan: FloorPlanSpec = {
      meta: {
        id: 'case05_pipe_shaft_regression',
        name: 'Case 05 管井退界回归夹具',
        unit: 'mm',
        lightingDesignMode: 'no_main_light',
      },
      walls: [
        { id: 'W_NORTH_OVERHANG', start: [0, 0], end: [7000, 0], type: 'exterior', thickness: 240 },
        { id: 'W_EAST', start: [7000, 0], end: [7000, 8200], type: 'exterior', thickness: 240 },
        { id: 'W_SOUTH_E', start: [7000, 8200], end: [3000, 8200], type: 'exterior', thickness: 240 },
        { id: 'W_NOTCH_V', start: [3000, 8200], end: [3000, 5600], type: 'exterior', thickness: 240 },
        { id: 'W_SOUTH_W', start: [3000, 5600], end: [0, 5600], type: 'exterior', thickness: 240 },
        { id: 'W_WEST_L', start: [0, 5600], end: [0, 3600], type: 'exterior', thickness: 240 },
        { id: 'W_SHAFT_S', start: [0, 3600], end: [7000, 3600], type: 'interior', thickness: 150 },
        { id: 'W_HOBBY_W', start: [3000, 0], end: [3000, 3600], type: 'exterior', thickness: 240 },
      ],
      openings: [],
      rooms: [
        { id: 'room_hobby', name: '多功能兴趣室', type: 'study', polygon: hobbyPoly },
        { id: 'room_living', name: '异形客厅', type: 'living', polygon: lLivingPoly },
      ],
      items: [],
    };

    const compiled = compileSpec(megaFlatPlan);
    const fx = createSmartEffectsController(compiled, { qualityTier: 'balanced' });
    try {
      const coveGroup = fx.root.getObjectByName('fx_strip_ceiling_cove');
      expect(coveGroup).not.toBeNull();
      const roomPolyMap = new Map(megaFlatPlan.rooms.map((r) => [r.id, r.polygon]));
      let checkedCoveSegments = 0;

      coveGroup!.updateMatrixWorld(true);
      for (const child of coveGroup!.children) {
        const roomId = child.userData?.roomId as string | undefined;
        const spanLenMm = child.userData?.spanLenMm as number | undefined;
        if (!roomId || !spanLenMm) continue;
        checkedCoveSegments += 1;
        const poly = roomPolyMap.get(roomId);
        expect(poly).toBeDefined();

        const cxMm = child.position.x * 1000;
        const czMm = child.position.z * 1000;
        const ux = Math.cos(child.rotation.y);
        const uz = -Math.sin(child.rotation.y);
        const halfMm = spanLenMm * 0.5;
        for (const s of [-halfMm, 0, halfMm]) {
          const px = cxMm + ux * s;
          const pz = czMm + uz * s;
          expect(
            isPointInPolygon2D(px, pz, poly!),
            `cove ${child.name} (${roomId}) sample (${Math.round(px)}, ${Math.round(pz)}) must stay inside room`
          ).toBe(true);
          // 严格排除北侧管井区 (x < 3000 && y < 3600)
          expect(px < 3000 && pz < 3600).toBe(false);
        }
      }
      expect(checkedCoveSegments).toBeGreaterThanOrEqual(3);

      // 无主灯磁吸轨道与筒灯在凹形 L 客厅中绝不落入缺口 (x < 3000 && y > 5600)
      const noMainLiving = fx.root.getObjectByName('no_main_room_living');
      expect(noMainLiving).not.toBeNull();
      noMainLiving!.updateMatrixWorld(true);
      for (const obj of noMainLiving!.children) {
        const bx = obj.position.x * 1000;
        const bz = obj.position.z * 1000;
        if (bx === 0 && bz === 0) continue;
        expect(isPointInPolygon2D(bx, bz, lLivingPoly)).toBe(true);
      }

      // 踢脚线灯带与吊顶灯槽合批后的真实渲染网格顶点绝不落入北侧管井区 (x < 2920 && z < 3520)
      const assertNoVerticesInPipeShaft = (group: THREE.Object3D, label: string) => {
        group.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        let meshCount = 0;
        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if ((obj.layers.mask & 1) === 0) return; // 跳过仅用于射线拾取的 Layer 2 隐形热区
          meshCount += 1;
          const pos = obj.geometry.getAttribute('position');
          if (!pos) return;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            const vxMm = v.x * 1000;
            const vzMm = v.z * 1000;
            expect(
              vxMm < 2960 && vzMm < 3560,
              `${label} vertex (${Math.round(vxMm)}, ${Math.round(vzMm)}) must not spill into north pipe shaft`
            ).toBe(false);
          }
        });
        expect(meshCount).toBeGreaterThan(0);
      };

      assertNoVerticesInPipeShaft(coveGroup!, 'strip_ceiling_cove');
      const baseboard = fx.root.getObjectByName('fx_baseboard_leds');
      expect(baseboard).not.toBeNull();
      assertNoVerticesInPipeShaft(baseboard!, 'baseboard_leds');

      // 同步验证 #464 巡航不变量为 0
      expect(fx.getCameraGeoRebuildCount?.()).toBe(0);
    } finally {
      fx.dispose();
    }

    // 3. Eevee 点位线性灯带紧邻外墙角时也必须钳制进房间轮廓内
    const eeveePayload: EeveeProjectTwinPayload = {
      projectId: 'proj_case05_strip_clamp',
      projectName: 'Case 05 线性灯带钳制校验',
      sheet: { id: 's1', name: '1F', width: 700, height: 820, x: 0, y: 0 },
      points: [
        {
          id: 'pt_edge_strip',
          code: 'LD1',
          deviceType: 'light-strip',
          areaId: 'room_hobby',
          rx: 3060 / 7000,
          ry: 150 / 8200,
        },
      ],
      shell: {
        walls: megaFlatPlan.walls,
        openings: [],
        rooms: megaFlatPlan.rooms,
      },
    };
    const eeveeResult = compileEeveeProjectToFloorPlan(eeveePayload);
    const stripItem = eeveeResult.plan.items.find((i) => i.id === 'eevee_pt_pt_edge_strip');
    expect(stripItem?.placement.mode).toBe('world');
    if (stripItem && stripItem.placement.mode === 'world') {
      const [sx, sy] = stripItem.placement.position;
      const halfW = (stripItem.size?.width ?? 760) * 0.5;
      const rot = ((stripItem.placement.rotationDeg ?? 0) * Math.PI) / 180;
      const ux = Math.cos(rot);
      const uy = -Math.sin(rot);
      expect(isPointInPolygon2D(sx - ux * halfW, sy - uy * halfW, hobbyPoly)).toBe(true);
      expect(isPointInPolygon2D(sx + ux * halfW, sy + uy * halfW, hobbyPoly)).toBe(true);
    }

    // 4. 线性灯纯函数钳制校验
    const clampedBar = clampLinearFixtureToRoomContour(3050, 400, 1200, 0, hobbyPoly, {
      endClearanceMm: 110,
      minLengthMm: 240,
    });
    expect(clampedBar.inside).toBe(true);
    expect(clampedBar.wasClamped).toBe(true);
    expect(clampedBar.cxMm - clampedBar.lengthMm * 0.5).toBeGreaterThanOrEqual(3109);
  });

  it('keeps all ceiling cove strips strictly inside rooms across built-in demo residences', () => {
    for (const demo of DEMO_FLOOR_PLANS) {
      const compiled = compileSpec(demo);
      const fx = createSmartEffectsController(compiled, { qualityTier: 'balanced' });
      try {
        const coveGroup = fx.root.getObjectByName('fx_strip_ceiling_cove');
        expect(coveGroup).not.toBeNull();
        const roomPolyMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.polygon]));
        let segCount = 0;

        for (const child of coveGroup!.children) {
          const roomId = child.userData?.roomId as string | undefined;
          const spanLenMm = child.userData?.spanLenMm as number | undefined;
          if (!roomId || !spanLenMm) continue;
          segCount += 1;
          const poly = roomPolyMap.get(roomId)!;
          const cxMm = child.position.x * 1000;
          const czMm = child.position.z * 1000;
          const ux = Math.cos(child.rotation.y);
          const uz = -Math.sin(child.rotation.y);
          const halfMm = spanLenMm * 0.5;
          for (const s of [-halfMm, 0, halfMm]) {
            expect(isPointInPolygon2D(cxMm + ux * s, czMm + uz * s, poly)).toBe(true);
          }
        }
        expect(segCount).toBeGreaterThan(0);
      } finally {
        fx.dispose();
      }
    }
  });

  it('offsets focus camera along the room-facing wall normal at 35°-45° elevation for wall-mounted switches, panels, locks & doorbells without occluding walls', () => {
    // 复现 Case 05 小尺寸保姆房 (2000×2200mm) + 四面墙各贴装 86 开关 / 中控屏 / 门铃 / 门锁
    const maidPoly: Vec2Mm[] = [
      [0, 0],
      [2000, 0],
      [2000, 2200],
      [0, 2200],
    ];
    const walls: FloorPlanSpec['walls'] = [
      { id: 'W_N', start: [0, 0], end: [2000, 0], type: 'exterior', thickness: 240 },
      { id: 'W_E', start: [2000, 0], end: [2000, 2200], type: 'interior', thickness: 150 },
      { id: 'W_S', start: [2000, 2200], end: [0, 2200], type: 'interior', thickness: 150 },
      { id: 'W_W', start: [0, 2200], end: [0, 0], type: 'exterior', thickness: 240 },
    ];

    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj_case05_maid_switches',
      projectName: '保姆房四向贴墙设备聚焦校验',
      sheet: { id: 's1', name: '1F', width: 2000, height: 2200, x: 0, y: 0 },
      points: [
        // 故意紧贴南墙中轴线且无 angle（原逻辑会朝南 +Z 穿背墙看到黑灰墙面！）
        { id: 'k1_south', code: 'K1', deviceType: 'switch-1', areaId: 'room_maid', rx: 0.5, ry: 0.99 },
        // 贴东墙中控屏
        { id: 'p1_east', code: 'P1', deviceType: 'touch-panel', areaId: 'room_maid', rx: 0.99, ry: 0.5 },
        // 贴西墙门铃
        { id: 'db_west', code: 'D1', deviceType: 'doorbell', areaId: 'room_maid', rx: 0.01, ry: 0.5 },
        // 贴北墙智能门锁
        { id: 'lk_north', code: 'LK1', deviceType: 'smart-lock', areaId: 'room_maid', rx: 0.5, ry: 0.02 },
      ],
      shell: {
        walls,
        openings: [],
        rooms: [{ id: 'room_maid', name: '保姆房', type: 'bedroom', polygon: maidPoly }],
      },
    };

    const eevee = compileEeveeProjectToFloorPlan(payload);
    const compiled = compileSpec(eevee.plan);

    const expectedNormals: Record<string, Vec2Mm> = {
      eevee_pt_k1_south: [0, -1], // 南墙法线向北（室内）
      eevee_pt_p1_east: [-1, 0], // 东墙法线向西（室内）
      eevee_pt_db_west: [1, 0], // 西墙法线向东（室内）
      eevee_pt_lk_north: [0, 1], // 北墙法线向南（室内）
    };

    for (const [itemId, expNormal] of Object.entries(expectedNormals)) {
      const item = compiled.resolvedItems.find((i) => i.spec.id === itemId);
      expect(item, `${itemId} exists`).toBeDefined();
      expect(getWallFocusMode(item!.asset.id, item!.asset.mountType)).not.toBeNull();

      // 贴墙 86 开关 / 中控屏 / 门铃不得埋进墙体中心线，必须露在室内墙面侧
      if (item!.asset.id !== 'smart_lock_hardware') {
        expect(
          isPointInPolygon2D(item!.worldCenterMm.x, item!.worldCenterMm.z, maidPoly),
          `${itemId} must sit on room-facing inner surface`
        ).toBe(true);
      }

      const focusTarget = buildItemFocusTargetMm(item!, compiled);
      expect(focusTarget.wallNormal).toBeDefined();
      const normalDot =
        focusTarget.wallNormal![0] * expNormal[0] + focusTarget.wallNormal![1] * expNormal[1];
      expect(normalDot, `${itemId} wall normal points into room`).toBeGreaterThan(0.95);

      const pose = computeDeviceFocusPose(focusTarget);
      const camOffsetX = pose.pos.x - pose.target.x;
      const camOffsetY = pose.pos.y - pose.target.y;
      const camOffsetZ = pose.pos.z - pose.target.z;
      const horizDist = Math.hypot(camOffsetX, camOffsetZ);

      // 相机必须严格位于设备正面（墙体室侧法线正半空间），告别贴背墙灰面
      const frontDot = camOffsetX * expNormal[0] + camOffsetZ * expNormal[1];
      expect(frontDot, `${itemId} camera must stand in front of wall`).toBeGreaterThan(0.45);

      // 抬升俯角严格位于 35°–45° 区间
      const elevDeg = (Math.atan2(camOffsetY, horizDist) * 180) / Math.PI;
      expect(elevDeg, `${itemId} elevation angle`).toBeGreaterThanOrEqual(35);
      expect(elevDeg, `${itemId} elevation angle`).toBeLessThanOrEqual(45);

      // 小房间内相机绝不穿出对面实墙外侧
      expect(
        isPointInPolygon2D(pose.pos.x * 1000, pose.pos.z * 1000, maidPoly),
        `${itemId} camera stays inside compact room (${pose.pos.x.toFixed(2)}, ${pose.pos.z.toFixed(2)})`
      ).toBe(true);
    }

    // 同步核查示范户型自带的 wall_attach 开关聚焦 + #488 精雕底座微光环完整保留
    const refCompiled = compileSpec(REFERENCE_RESIDENCE_PLAN);
    const refSwitch = refCompiled.resolvedItems.find((i) => i.asset.id.startsWith('switch_'));
    expect(refSwitch).toBeDefined();
    const refFocus = buildItemFocusTargetMm(refSwitch!, refCompiled);
    expect(refFocus.wallNormal).toBeDefined();
    const refPose = computeDeviceFocusPose(refFocus);
    const refElevDeg =
      (Math.atan2(
        refPose.pos.y - refPose.target.y,
        Math.hypot(refPose.pos.x - refPose.target.x, refPose.pos.z - refPose.target.z)
      ) *
        180) /
      Math.PI;
    expect(refElevDeg).toBeGreaterThanOrEqual(35);
    expect(refElevDeg).toBeLessThanOrEqual(45);

    const dummyScene = new THREE.Scene();
    const overlay = createSceneInteractionFxOverlay(dummyScene);
    try {
      const overlayRoot = dummyScene.getObjectByName('fx_scene_interaction_overlay');
      expect(overlayRoot).not.toBeNull();
    } finally {
      overlay.dispose();
    }
  });

  it('updates sibling mesh world matrices during buildNonDestructiveMergedBatch so secondary cove strips never teleport to world origin (0,0,0)', () => {
    const parent = new THREE.Group();
    const g0 = new THREE.Group();
    g0.position.set(5, 2.65, 3);
    const g1 = new THREE.Group();
    g1.position.set(8, 2.65, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const m0 = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 0.02), mat);
    const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 0.02), mat);
    g0.add(m0);
    g1.add(m1);
    parent.add(g0, g1);

    // 刻意不提前调用 parent.updateMatrixWorld(true)，复现首次构建阶段合并兄弟灯槽分组的场景
    const batch = buildNonDestructiveMergedBatch([m0, m1], g0);
    try {
      expect(batch.batchedSources).toHaveLength(2);
      g0.add(batch.group);
      parent.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(batch.group);
      // 合并结果必须严格覆盖 [4.5..8.5] × [2.64..2.66] × [2.99..6.01]，绝不能出现落在原点 (0,0,0) 的残留顶点
      expect(box.min.x).toBeGreaterThan(4.4);
      expect(box.max.x).toBeLessThan(8.6);
      expect(box.min.y).toBeGreaterThan(2.5);
      expect(box.min.z).toBeGreaterThan(2.9);
      expect(box.max.z).toBeLessThan(6.1);
    } finally {
      for (const g of batch.createdGeometries) g.dispose();
      m0.geometry.dispose();
      m1.geometry.dispose();
      mat.dispose();
    }
  });
});
