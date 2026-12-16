import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  DOOR_CASING_MARGIN_MM,
  ENTRY_DOOR_FRONT_CLEARANCE_MM,
  SCREEN_ENTRY_MIN_DIST_MM,
  enforceDoorClearanceAndEntryFlow,
} from '../src/core/doorClearanceSolver';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec, ResolvedItem, Vec2Mm } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { compileEeveeProjectToFloorPlan, type EeveeProjectTwinPayload } from '../src/eevee';
import { getZonePreset } from '../src/presets';
import fixture160Raw from './fixtures/issue697-160sqm-shell.json';

const FIXTURE_160_PAYLOAD = fixture160Raw as unknown as EeveeProjectTwinPayload;

const OUTDOOR_ROOM_TYPES = new Set(['terrace', 'porch', 'balcony', 'garage', 'pool']);

function getBbox(item: ResolvedItem) {
  const xs = item.footprintCornersMm.map((c) => c[0]);
  const ys = item.footprintCornersMm.map((c) => c[1]);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function getRotDeg(item: ResolvedItem): number {
  return ((Math.round((item.rotationRad * 180) / Math.PI) % 360) + 360) % 360;
}

function pointInPolygon(x: number, y: number, poly: readonly Vec2Mm[], eps = 2): boolean {
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq)) : 0;
    if (Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) <= eps) return true;
  }
  let inside = false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function segmentCrossesCorners(a: Vec2Mm, b: Vec2Mm, corners: readonly Vec2Mm[]): boolean {
  const cross = (o: Vec2Mm, p: Vec2Mm, q: Vec2Mm) =>
    (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const inter = (p1: Vec2Mm, p2: Vec2Mm, p3: Vec2Mm, p4: Vec2Mm) => {
    const d1 = cross(p3, p4, p1);
    const d2 = cross(p3, p4, p2);
    const d3 = cross(p1, p2, p3);
    const d4 = cross(p1, p2, p4);
    return ((d1 > 1 && d2 < -1) || (d1 < -1 && d2 > 1)) && ((d3 > 1 && d4 < -1) || (d3 < -1 && d4 > 1));
  };
  for (let i = 0; i < corners.length; i++) {
    if (inter(a, b, corners[i], corners[(i + 1) % corners.length])) return true;
  }
  return false;
}

describe('Issue #697 · 门洞净空与玄关防堵门自动避让求解器', () => {
  it('160㎡ 真实户型回归：餐边柜 F_29 避让主卧门洞 OP_10 >= 120mm，玄关柜 F_48 旋转贴东实墙且不堵入户门 OP_2，屏风 F_49 保留，客卫 F_53 避让门洞 OP_16', () => {
    const { plan } = compileEeveeProjectToFloorPlan(FIXTURE_160_PAYLOAD);
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const byId = new Map(compiled.resolvedItems.map((it) => [it.spec.id, it]));

    // 1. F_29 餐边柜（靠 W_19 西墙）避让主卧门洞 OP_10 (y=[6750, 7650]) 留足 >= 120mm
    const f29 = byId.get('F_29');
    expect(f29).toBeDefined();
    const f29Box = getBbox(f29!);
    expect(getRotDeg(f29!)).toBe(90);
    expect(f29Box.minX).toBeGreaterThanOrEqual(4000);
    expect(f29Box.maxX).toBeLessThanOrEqual(4500);
    expect(6750 - f29Box.maxY).toBeGreaterThanOrEqual(DOOR_CASING_MARGIN_MM);
    expect(f29!.size.width).toBeLessThanOrEqual(1410);
    expect(f29!.size.width).toBeGreaterThanOrEqual(1200);

    // 2. F_48 玄关柜旋转 90° (rot=270° 面朝西) 贴东侧无门实墙 W_4，入户门 OP_2 (x=[11350, 12350], y=5800) 正面 950mm 零遮挡
    const f48 = byId.get('F_48');
    expect(f48).toBeDefined();
    const f48Box = getBbox(f48!);
    expect(getRotDeg(f48!)).toBe(270);
    expect(f48!.size.width).toBe(1400);
    expect(f48!.size.depth).toBe(450);
    expect(f48Box.maxX).toBeLessThanOrEqual(12850); // 贴 W_4 且不侵入错位隔墙 W_29 西面 (x=12850)
    expect(f48Box.minX).toBeGreaterThanOrEqual(12350); // 完全让出入户门 OP_2 净宽 [11350, 12350]

    // 确认入户门 OP_2 正面 950mm 净空区 (x=[11350, 12350], y=[5900, 5900+950]) 内无任何落地柜体遮挡
    const entryFrontMaxY = 5900 + ENTRY_DOOR_FRONT_CLEARANCE_MM;
    const entryBlockers = compiled.resolvedItems.filter((it) => {
      if (it.asset.category === 'mep' || it.asset.mountType === 'ceiling' || it.asset.mountType === 'wall') return false;
      if (it.asset.id === 'rug_rect' || it.asset.id === 'rug_round') return false;
      const b = getBbox(it);
      const ox = Math.min(b.maxX, 12350) - Math.max(b.minX, 11350);
      const oy = Math.min(b.maxY, entryFrontMaxY) - Math.max(b.minY, 5900);
      return ox > 1 && oy > 1;
    });
    expect(entryBlockers.map((b) => b.spec.id)).toEqual([]);

    // 3. F_49 玄关屏风正确保留（距入户门 >= 1100mm 且与 F_48 零碰撞）
    const f49 = byId.get('F_49');
    expect(f49).toBeDefined();
    const f49Box = getBbox(f49!);
    expect(f49Box.minY - 5900).toBeGreaterThanOrEqual(SCREEN_ENTRY_MIN_DIST_MM);
    expect(f48Box.maxY).toBeLessThanOrEqual(f49Box.minY - 20);

    // 4. F_53 客卫洗手台避让客卫门洞 OP_16 (y=[7600, 8400])，落回南墙 W_30 且不与马桶 F_52 冲突
    const f53 = byId.get('F_53');
    const f52 = byId.get('F_52');
    expect(f53).toBeDefined();
    expect(f52).toBeDefined();
    const f53Box = getBbox(f53!);
    const f52Box = getBbox(f52!);
    expect(getRotDeg(f53!)).toBe(180);
    expect(f53Box.minY).toBeGreaterThanOrEqual(8400);
    expect(f53Box.maxX).toBeLessThanOrEqual(f52Box.minX);

    // 5. 全屋室内家具零穿墙、零越房
    const roomById = new Map(plan.rooms.map((r) => [r.id, r]));
    const indoorViolations: string[] = [];
    for (const item of compiled.resolvedItems) {
      if (item.asset.category === 'mep' || !item.spec.roomId) continue;
      const room = roomById.get(item.spec.roomId);
      if (!room || OUTDOOR_ROOM_TYPES.has(room.type)) continue;
      for (const [cx, cy] of item.footprintCornersMm) {
        if (!pointInPolygon(cx, cy, room.polygon, 3)) {
          indoorViolations.push(`${item.spec.id} corner out of room ${room.id}`);
          break;
        }
      }
      for (const wall of plan.walls) {
        if (segmentCrossesCorners(wall.start, wall.end, item.footprintCornersMm)) {
          indoorViolations.push(`${item.spec.id} crosses wall ${wall.id}`);
          break;
        }
      }
    }
    expect(indoorViolations).toEqual([]);
  });

  it('通用规则：同墙侵占房门的柜体自动沿实墙平移（空间充足时不缩宽，空间不足时安全缩宽并保留 >= 120mm 门套余量）', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'synth_same_wall_door', name: 'Synthetic Same Wall Door Test', unit: 'mm' },
      walls: [
        { id: 'W_N', start: [0, 0], end: [5000, 0], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W_E', start: [5000, 0], end: [5000, 4000], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W_S', start: [0, 4000], end: [5000, 4000], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W_W', start: [0, 0], end: [0, 4000], type: 'exterior', thickness: 200, height: 2800 },
      ],
      openings: [
        // 西墙上的房门：y = [2600, 3500]，留出北侧实墙 y=[100, 2480] (净长 2380mm)
        { id: 'OP_D1', wallId: 'W_W', type: 'interior_door', offsetAlongWall: 3050, width: 900 },
      ],
      rooms: [
        { id: 'R_1', name: '餐厅', type: 'dining', polygon: [[100, 100], [4900, 100], [4900, 3900], [100, 3900]] },
      ],
      items: [
        // 1600mm 餐边柜故意侵占门洞 400mm (y=[1400, 3000])，北侧实墙够长应仅平移不缩宽
        {
          id: 'CAB_SHIFT',
          assetId: 'sideboard',
          roomId: 'R_1',
          placement: { mode: 'world', position: [340, 2200], rotationDeg: 90 },
          size: { width: 1600, depth: 450 },
        },
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const cab = compiled.resolvedItems.find((i) => i.spec.id === 'CAB_SHIFT')!;
    const box = getBbox(cab);
    expect(getRotDeg(cab)).toBe(90);
    expect(cab.size.width).toBe(1600); // 空间足够，保持原宽不缩宽
    expect(2600 - box.maxY).toBeGreaterThanOrEqual(DOOR_CASING_MARGIN_MM);
  });

  it('通用规则：玄关端景屏风距入户门 < 1100mm 时自动后退至 >= 1100mm 并保证至少一侧留足通行口', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'synth_entry_screen', name: 'Synthetic Entry Screen Test', unit: 'mm' },
      walls: [
        { id: 'W_N', start: [0, 0], end: [2600, 0], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W_E', start: [2600, 0], end: [2600, 3000], type: 'exterior', thickness: 200, height: 2800 },
        { id: 'W_S', start: [0, 3000], end: [2600, 3000], type: 'interior', thickness: 120, height: 2800 },
        { id: 'W_W', start: [0, 0], end: [0, 3000], type: 'exterior', thickness: 200, height: 2800 },
      ],
      openings: [
        { id: 'OP_ENTRY', wallId: 'W_N', type: 'entry_door', offsetAlongWall: 1300, width: 1000 },
      ],
      rooms: [
        { id: 'R_ENTRY', name: '玄关', type: 'entry', polygon: [[100, 100], [2500, 100], [2500, 2940], [100, 2940]] },
      ],
      items: [
        // 故意紧贴入户门 (仅距内墙 600mm) 且过宽 (2100mm 两侧都仅剩 150mm)
        {
          id: 'SCR_1',
          assetId: 'screen_partition',
          roomId: 'R_ENTRY',
          placement: { mode: 'world', position: [1300, 750], rotationDeg: 0 },
          size: { width: 2100, depth: 100 },
        },
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const scr = compiled.resolvedItems.find((i) => i.spec.id === 'SCR_1')!;
    const box = getBbox(scr);
    expect(box.minY - 100).toBeGreaterThanOrEqual(SCREEN_ENTRY_MIN_DIST_MM);
    const leftGap = box.minX - 100;
    const rightGap = 2500 - box.maxX;
    expect(Math.max(leftGap, rightGap)).toBeGreaterThanOrEqual(750);
  });

  it('手绘示范户型（110㎡ / 180㎡ / compact）零漂移：求解器直接跳过并返回原引用', () => {
    for (const demoPlan of DEMO_FLOOR_PLANS) {
      const compiled = compileFloorPlan(demoPlan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const after = enforceDoorClearanceAndEntryFlow(demoPlan, compiled.resolvedItems, compiled.standards);
      expect(after).toBe(compiled.resolvedItems);
    }
  });
});
