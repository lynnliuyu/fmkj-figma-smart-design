import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { sanitizeClippedWallOpenings } from '../src/core/openingSanitizer';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { resolveEeveeDeviceSpec } from '../src/eevee/deviceSpec';
import { compileEeveeProjectToFloorPlan, type EeveeProjectTwinPayload } from '../src/eevee/pointMapCompiler';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { getWallFocusMode } from '../src/viewer/deviceFocusCamera';
import { resolveDeviceShowcaseSnapshot } from '../src/viewer/deviceShowcaseState';
import { resolveSelectedTargetHighlight } from '../src/viewer/viewportSceneHelpers';

function buildMultiLockCustomerPayload(): EeveeProjectTwinPayload {
  return {
    projectId: 'proj_issue828_multi_lock',
    projectName: 'Issue #828 多门锁户型测试',
    sheet: { id: 's1', name: '1F', width: 9200, height: 6400, x: 0, y: 0 },
    shell: {
      walls: [
        { id: 'w_north', start: [0, 0], end: [9200, 0], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'w_east', start: [9200, 0], end: [9200, 6400], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'w_south', start: [9200, 6400], end: [0, 6400], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'w_west', start: [0, 6400], end: [0, 0], type: 'exterior', thickness: 240, height: 2800 },
        { id: 'w_entry_div', start: [2200, 0], end: [2200, 2600], type: 'interior', thickness: 140, height: 2800 },
        { id: 'w_corridor_s', start: [2200, 3600], end: [9200, 3600], type: 'interior', thickness: 140, height: 2800 },
      ],
      openings: [
        { id: 'op_entry_1', wallId: 'w_north', type: 'entry_door', offsetAlongWall: 1150, width: 980, height: 2150, hingeAt: 'start', swingSide: 'right' },
        { id: 'op_door_master', wallId: 'w_corridor_s', type: 'interior_door', offsetAlongWall: 1650, width: 860, height: 2100, hingeAt: 'start', swingSide: 'right' },
      ],
      rooms: [
        { id: 'room_entry', name: '玄关', type: 'entry', polygon: [[0, 0], [2200, 0], [2200, 3600], [0, 3600]] },
        { id: 'room_living', name: '客厅', type: 'living', polygon: [[2200, 0], [9200, 0], [9200, 3600], [2200, 3600]] },
        { id: 'room_master', name: '主卧', type: 'master_bedroom', polygon: [[0, 3600], [9200, 3600], [9200, 6400], [0, 6400]] },
      ],
    },
    points: [
      {
        id: 'pt_lock_entry',
        code: 'MS1',
        deviceType: 'smart-lock',
        areaId: 'room_entry',
        rx: 1720 / 9200,
        ry: 620 / 6400,
        productName: '鹿客 V5 Max 掌静脉智能门锁',
        brandName: '鹿客',
        productModel: 'LK-V5MAX',
        unitPrice: 3699,
      },
      {
        id: 'pt_lock_corridor',
        code: 'MS2',
        deviceType: 'smart-lock',
        areaId: 'room_living',
        rx: 4320 / 9200,
        ry: 3420 / 6400,
        productName: '鹿客 S50M Pro 室内指纹锁',
        brandName: '鹿客',
        productModel: 'LK-S50MPRO',
        unitPrice: 1899,
      },
      {
        id: 'pt_lock_standalone',
        code: 'MS3',
        deviceType: 'smart-lock',
        areaId: 'room_living',
        rx: 8950 / 9200,
        ry: 1400 / 6400,
        productName: '独立储藏室智能门锁',
      },
    ],
  };
}

const compilePlan = (spec: FloorPlanSpec) => compileFloorPlan(spec, { getAsset: getAssetDefinition, getPreset: () => undefined });

describe('Issue #828 · 3D door & smart-lock full pipeline guard', () => {
  it('never maps 2D smart-lock points to floating full-door smart_lock_hardware and binds entry/interior/standalone locks cleanly', () => {
    const spec = resolveEeveeDeviceSpec('smart-lock');
    expect(spec.assetId).toBe('smart_door_lock');
    expect(spec.assetId).not.toBe('smart_lock_hardware');
    expect(getWallFocusMode('smart_door_lock', 'wall')).toBe('compact_wall');

    const eevee = compileEeveeProjectToFloorPlan(buildMultiLockCustomerPayload());
    const compiled = compilePlan(eevee.plan);

    // 硬门禁：任何 smart-lock 点位编译产物绝不得出现高度 > 1000mm 且离地 elevation > 0 的悬浮整门
    const floatingFullDoors = compiled.resolvedItems.filter(
      (it) =>
        it.asset.id === 'smart_lock_hardware' ||
        (it.spec.params?.eeveeDeviceType === 'smart-lock' && (it.size.height > 600 || it.size.width > 200)) ||
        (it.size.height > 1000 && it.elevationMm > 0 && it.asset.mountType === 'opening')
    );
    expect(floatingFullDoors).toHaveLength(0);

    // Lock #1 绑定到真实入户门 op_entry_1（不重复渲染第二套门体）
    const entryMeta = eevee.pointMetaByPointId['pt_lock_entry'];
    expect(entryMeta.boundOpeningId).toBe('op_entry_1');
    expect(entryMeta.boundLockId).toBe('lock_op_entry_1');
    const entryItem = compiled.resolvedItems.find((i) => i.spec.id === 'eevee_pt_pt_lock_entry')!;
    expect(entryItem.asset.id).toBe('smart_door_lock');
    expect(entryItem.spec.params?.eeveeBoundToEntryDoor).toBe(true);
    expect(entryItem.size.height).toBeLessThanOrEqual(460);

    // Lock #2 绑定到走廊主卧室内门 op_door_master（紧凑机身贴走廊侧门套旁墙面，不穿墙）
    const corridorMeta = eevee.pointMetaByPointId['pt_lock_corridor'];
    expect(corridorMeta.boundOpeningId).toBe('op_door_master');
    expect(corridorMeta.boundLockId).toBe('lock_op_door_master');
    const corridorItem = compiled.resolvedItems.find((i) => i.spec.id === 'eevee_pt_pt_lock_corridor')!;
    expect(corridorItem.spec.params?.eeveeBoundToEntryDoor).toBeUndefined();
    expect(corridorItem.yMm).toBeLessThan(3600); // 位于走廊北侧（<3600），背贴墙面朝走廊室内

    // Lock #3 远离门洞时自动贴附东墙内侧墙面并生成独立锁实体
    const standMeta = eevee.pointMetaByPointId['pt_lock_standalone'];
    expect(standMeta.boundOpeningId).toBeNull();
    expect(standMeta.boundLockId).toBe('lock_eevee_pt_pt_lock_standalone');
    const standItem = compiled.resolvedItems.find((i) => i.spec.id === 'eevee_pt_pt_lock_standalone')!;
    expect(standItem.xMm).toBeLessThan(9200 - 100); // 贴附东墙室内面（x = 9200 - 120）

    // SmartHomeEngine 双向绑定全部 3 把门锁并支持真实开锁联动动画与商品信息
    const smartState = deriveSmartHomeState(compiled, 'home');
    expect(smartState.security.locks).toHaveLength(3);

    const entryLock = smartState.security.locks.find((l) => l.openingId === 'op_entry_1')!;
    expect(entryLock.itemId).toBe('eevee_pt_pt_lock_entry');
    expect(entryLock.name).toContain('鹿客 V5 Max');

    const corridorLock = smartState.security.locks.find((l) => l.openingId === 'op_door_master')!;
    expect(corridorLock.itemId).toBe('eevee_pt_pt_lock_corridor');
    expect(corridorLock.locked).toBe(true);

    // 开锁室内门锁同步打开对应房门 contact（驱动 3D 门体旋转开启）
    const afterUnlock = applyEeveeCommand(smartState, { type: 'security.lock', id: corridorLock.id, locked: false }, compiled);
    expect(afterUnlock.security.locks.find((l) => l.id === corridorLock.id)?.locked).toBe(false);
    expect(afterUnlock.security.contacts.find((c) => c.openingId === 'op_door_master')?.open).toBe(true);

    // DeviceShowcaseSnapshot 保留完整特写橱窗能力且携带真实商品名与可切换指令
    const snap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: corridorItem.spec.id },
      compiled,
      smartState,
      { eeveePoint: corridorMeta }
    );
    expect(snap).not.toBeNull();
    expect(snap!.assetId).toBe('smart_lock_hardware');
    expect(snap!.titleZh).toBe('鹿客 S50M Pro 室内指纹锁');
    expect(snap!.togglePlan?.commands[0]).toEqual({ type: 'security.lock', id: corridorLock.id, locked: false });
  });

  it('renders zero duplicate meshes on entry-bound smart_door_lock, compact local-Z>=0 geometry on interior lock, and preserves full smart_lock_hardware for AssetFxLab', () => {
    const eevee = compileEeveeProjectToFloorPlan(buildMultiLockCustomerPayload());
    const compiled = compilePlan(eevee.plan);
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(compiled, materials);
    try {
      // 入户门绑定代理零冗余网格，选中高亮直接落到真实入户门扇 opening_pivot_op_entry_1
      const entryProxyGroup = built.itemGroups.get('eevee_pt_pt_lock_entry')!.group;
      let entryMeshCount = 0;
      entryProxyGroup.traverse((o) => { if (o instanceof THREE.Mesh) entryMeshCount += 1; });
      expect(entryMeshCount).toBe(0);

      const hlEntry = resolveSelectedTargetHighlight(
        null,
        { kind: 'lock', entityId: 'lock_op_entry_1', itemId: 'eevee_pt_pt_lock_entry' },
        built,
        { getDeviceObject: () => null } as never
      );
      expect(hlEntry.targetObj).not.toBeNull();
      expect((hlEntry.targetObj as THREE.Object3D).name).toBe('opening_pivot_op_entry_1');

      // 走廊室内门紧凑锁具具备实心紧凑几何（高度 <= 0.42m）且位于局部 +Z（不穿背墙）
      const corridorGroup = built.itemGroups.get('eevee_pt_pt_lock_corridor')!.group;
      const model = corridorGroup.children[0]!;
      model.updateMatrixWorld(true);
      const localBox = new THREE.Box3().setFromObject(model);
      const localSize = localBox.getSize(new THREE.Vector3());
      expect(localSize.y).toBeGreaterThan(0.28);
      expect(localSize.y).toBeLessThan(0.45);
      expect(localSize.x).toBeLessThan(0.15);

      // AssetFxLab 全门展示资产 smart_lock_hardware 100% 保持原样 980×90×2150mm
      const fullDoorAsset = getAssetDefinition('smart_lock_hardware')!;
      expect(fullDoorAsset.defaultSize).toEqual({ width: 980, depth: 90, height: 2150 });
      const nightMaterials = createWhiteModelMaterials('night');
      try {
        const fullDoorGroup = fullDoorAsset.build({ size: fullDoorAsset.defaultSize, materials: nightMaterials, showEdges: false });
        const box = new THREE.Box3().setFromObject(fullDoorGroup);
        expect(box.getSize(new THREE.Vector3()).y).toBeGreaterThan(2.0);
      } finally {
        nightMaterials.dispose();
      }
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('sanitizes overlapping and corner-clipped openings in wallBuilder so door frames never pierce wall corners or double-stack', () => {
    const sanitized = sanitizeClippedWallOpenings(
      [
        {
          opening: { id: 'op_arch', wallId: 'w1', type: 'archway', offsetAlongWall: 1200, width: 950 },
          dim: { width: 950, height: 2200, sillHeight: 0 },
          s0: 725, s1: 1675, y0: 0, y1: 2200,
        },
        {
          opening: { id: 'op_entry', wallId: 'w1', type: 'entry_door', offsetAlongWall: 1260, width: 980 },
          dim: { width: 980, height: 2150, sillHeight: 0 },
          s0: 770, s1: 1750, y0: 0, y1: 2150,
        },
        {
          opening: { id: 'op_corner', wallId: 'w1', type: 'interior_door', offsetAlongWall: 2800, width: 900 },
          dim: { width: 900, height: 2450, sillHeight: 0 },
          s0: 2350, s1: 2982, y0: 0, y1: 2450,
        },
      ],
      2200
    );

    // 重复叠加的 archway + entry_door 必须去重为 1 个高优先级 entry_door
    expect(sanitized.map((s) => s.opening.id)).toEqual(['op_entry', 'op_corner']);
    // 靠转角裁切的门洞宽度与超高门洞高度必须被严格收敛到墙洞尺寸，绝不穿墙/戳顶
    const corner = sanitized.find((s) => s.opening.id === 'op_corner')!;
    expect(corner.dim.width).toBe(632);
    expect(corner.dim.height).toBe(2200);

    // 端到端编译到 Three.js 场景验证门框几何完全落在墙体跨度内
    const plan: FloorPlanSpec = {
      meta: { id: 'corner_door_test', name: 'Corner Door Guard', unit: 'mm' },
      walls: [
        { id: 'w1', start: [0, 0], end: [3000, 0], type: 'interior', thickness: 140, height: 2200 },
      ],
      openings: [
        { id: 'op_corner', wallId: 'w1', type: 'interior_door', offsetAlongWall: 2800, width: 900, height: 2450 },
        { id: 'op_dup', wallId: 'w1', type: 'archway', offsetAlongWall: 1100, width: 900, height: 2150 },
        { id: 'op_entry', wallId: 'w1', type: 'entry_door', offsetAlongWall: 1150, width: 980, height: 2150 },
      ],
      rooms: [{ id: 'r1', name: '测试厅', type: 'living', polygon: [[0, 0], [3000, 0], [3000, 3000], [0, 3000]] }],
      items: [],
    };
    const compiled = compilePlan(plan);
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(compiled, materials);
    try {
      const fullWall = built.architecture.group.getObjectByName('wall_w1_full')!;
      fullWall.updateMatrixWorld(true);
      const wallBox = new THREE.Box3().setFromObject(fullWall);
      // 门框及门扇不得戳破 2.2m 墙顶，也不得严重戳出 X=3.0m 墙端
      expect(wallBox.max.y).toBeLessThanOrEqual(2.21);
      expect(wallBox.max.x).toBeLessThanOrEqual(3.05);
      // 重复 archway 被去重，只存在 2 个门体 pivot（op_entry + op_corner）
      expect(fullWall.getObjectByName('opening_pivot_op_entry')).toBeTruthy();
      expect(fullWall.getObjectByName('opening_pivot_op_corner')).toBeTruthy();
      expect(fullWall.getObjectByName('opening_pivot_op_dup')).toBeUndefined();
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
