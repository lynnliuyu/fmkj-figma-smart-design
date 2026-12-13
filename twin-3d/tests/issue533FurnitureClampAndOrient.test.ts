import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { Vec2Mm } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { compileEeveeProjectToFloorPlan, type EeveeProjectTwinPayload } from '../src/eevee';
import { getZonePreset } from '../src/presets';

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

/** 真实线上波兰二层存量项目完整几何载荷（5720×8500mm，23件无显式 size 的 AI 家具） */
const POLISH_2F_LEGACY_PAYLOAD: EeveeProjectTwinPayload = {
  projectId: '0b887e0c-2357-4df9-af2c-ae31d6742b65',
  projectName: '实测-波兰二层电气图-1213',
  points: [],
  shell: {
    walls: [
      { id: 'W_1', start: [0, 0], end: [5720, 0], type: 'exterior', thickness: 300, height: 2800 },
      { id: 'W_2', start: [5720, 0], end: [5720, 8500], type: 'exterior', thickness: 300, height: 2800 },
      { id: 'W_3', start: [0, 8500], end: [5720, 8500], type: 'exterior', thickness: 300, height: 2800 },
      { id: 'W_4', start: [0, 0], end: [0, 8500], type: 'exterior', thickness: 300, height: 2800 },
      { id: 'W_5', start: [0, 2965], end: [5720, 2965], type: 'interior', thickness: 130, height: 2800 },
      { id: 'W_6', start: [0, 4480], end: [2000, 4480], type: 'partition', thickness: 120, height: 2800 },
      { id: 'W_7', start: [0, 5420], end: [2000, 5420], type: 'partition', thickness: 120, height: 2800 },
      { id: 'W_8', start: [2000, 4480], end: [2000, 6170], type: 'partition', thickness: 120, height: 2800 },
      { id: 'W_9', start: [2000, 6170], end: [2955, 6170], type: 'partition', thickness: 120, height: 2800 },
      { id: 'W_10', start: [2955, 2965], end: [2955, 8500], type: 'interior', thickness: 150, height: 2800 },
      { id: 'W_11', start: [2955, 5120], end: [5720, 5120], type: 'partition', thickness: 120, height: 2800 },
      { id: 'W_12', start: [5205, 2965], end: [5205, 5120], type: 'partition', thickness: 120, height: 2800 },
    ],
    openings: [
      { id: 'OP_1', wallId: 'W_1', type: 'standard_window', offsetAlongWall: 2630, width: 1500 },
      { id: 'OP_2', wallId: 'W_4', type: 'standard_window', offsetAlongWall: 3725, width: 1250 },
      { id: 'OP_3', wallId: 'W_3', type: 'standard_window', offsetAlongWall: 1575, width: 850 },
      { id: 'OP_4', wallId: 'W_3', type: 'standard_window', offsetAlongWall: 4040, width: 1000 },
      { id: 'OP_5', wallId: 'W_5', type: 'interior_door', offsetAlongWall: 2490, width: 800 },
      { id: 'OP_6', wallId: 'W_8', type: 'interior_door', offsetAlongWall: 470, width: 700 },
      { id: 'OP_7', wallId: 'W_9', type: 'interior_door', offsetAlongWall: 480, width: 800 },
      { id: 'OP_8', wallId: 'W_10', type: 'interior_door', offsetAlongWall: 815, width: 750 },
      { id: 'OP_9', wallId: 'W_10', type: 'interior_door', offsetAlongWall: 2705, width: 800 },
    ],
    rooms: [
      { id: 'uu1lpw7u3jih', name: '主卧', type: 'master_bedroom', polygon: [[150, 150], [2710, 150], [2710, 2900], [150, 2900]] },
      { id: 'ydzw7jvkxuxk', name: '起居室', type: 'living', polygon: [[2710, 150], [5570, 150], [5570, 2900], [2710, 2900]] },
      { id: 'hmayblh7fng4', name: '楼梯间', type: 'hallway', polygon: [[150, 3030], [2000, 3030], [2000, 4420], [150, 4420]] },
      { id: '6yhnyucpiudm', name: '储藏间', type: 'utility', polygon: [[150, 4540], [1940, 4540], [1940, 5360], [150, 5360]] },
      { id: '4xoq0ymzmgqb', name: '过道', type: 'hallway', polygon: [[2060, 3030], [2880, 3030], [2880, 6110], [2060, 6110]] },
      { id: '0295jr2ufqbf', name: '卫生间', type: 'bathroom', polygon: [[3030, 3030], [5145, 3030], [5145, 5060], [3030, 5060]], isWetArea: true },
      { id: 'mvjbxxr4fka2', name: '次卧1', type: 'bedroom', polygon: [[150, 5480], [1940, 5480], [1940, 6230], [2880, 6230], [2880, 8350], [150, 8350]] },
      { id: 'aaika8gbhrqs', name: '次卧2', type: 'bedroom', polygon: [[3030, 5180], [5570, 5180], [5570, 8350], [3030, 8350]] },
    ],
    furniture: [
      { id: 'F_1', assetId: 'bed_master_king', label: '主卧大床', roomId: 'uu1lpw7u3jih', placement: { mode: 'world', position: [950, 1450], rotationDeg: 90 } },
      { id: 'F_2', assetId: 'nightstand', label: '床头柜', roomId: 'uu1lpw7u3jih', placement: { mode: 'world', position: [400, 410], rotationDeg: 90 } },
      { id: 'F_3', assetId: 'wardrobe', label: '主卧衣柜', roomId: 'uu1lpw7u3jih', placement: { mode: 'world', position: [450, 2530], rotationDeg: 90 } },
      { id: 'F_4', assetId: 'sofa_3seat', label: '三人沙发', roomId: 'ydzw7jvkxuxk', placement: { mode: 'world', position: [2950, 1600], rotationDeg: 90 } },
      { id: 'F_5', assetId: 'coffee_table_rect', label: '茶几', roomId: 'ydzw7jvkxuxk', placement: { mode: 'world', position: [3630, 1600], rotationDeg: 0 } },
      { id: 'F_6', assetId: 'wardrobe', label: '起居室北墙储物柜', roomId: 'ydzw7jvkxuxk', placement: { mode: 'world', position: [4750, 410], rotationDeg: 0 } },
      { id: 'F_7', assetId: 'sideboard', label: '起居室南墙边柜', roomId: 'ydzw7jvkxuxk', placement: { mode: 'world', position: [4730, 2670], rotationDeg: 180 } },
      { id: 'F_8', assetId: 'staircase_u_shape', label: 'U型楼梯', roomId: 'hmayblh7fng4', placement: { mode: 'world', position: [1075, 3725], rotationDeg: 0 } },
      { id: 'F_9', assetId: 'toilet_standard', label: '马桶', roomId: '0295jr2ufqbf', placement: { mode: 'world', position: [3570, 3330], rotationDeg: 0 } },
      { id: 'F_10', assetId: 'bathroom_vanity', label: '北墙洗手台', roomId: '0295jr2ufqbf', placement: { mode: 'world', position: [4130, 3300], rotationDeg: 0 } },
      { id: 'F_11', assetId: 'bathtub', label: '浴缸', roomId: '0295jr2ufqbf', placement: { mode: 'world', position: [4810, 3670], rotationDeg: 0 } },
      { id: 'F_12', assetId: 'shower_set', label: '淋浴区', roomId: '0295jr2ufqbf', placement: { mode: 'world', position: [4810, 4680], rotationDeg: 270 } },
      { id: 'F_13', assetId: 'bathroom_vanity', label: '南墙洗手台', roomId: '0295jr2ufqbf', placement: { mode: 'world', position: [3430, 4830], rotationDeg: 180 } },
      { id: 'F_14', assetId: 'wardrobe', label: '次卧1衣柜', roomId: 'mvjbxxr4fka2', placement: { mode: 'world', position: [1050, 5730], rotationDeg: 0 } },
      { id: 'F_15', assetId: 'bed_single', label: '次卧1单人床', roomId: 'mvjbxxr4fka2', placement: { mode: 'world', position: [510, 7530], rotationDeg: 180 } },
      { id: 'F_16', assetId: 'nightstand', label: '次卧1床头柜', roomId: 'mvjbxxr4fka2', placement: { mode: 'world', position: [1030, 8100], rotationDeg: 180 } },
      { id: 'F_17', assetId: 'desk_study', label: '书桌', roomId: 'mvjbxxr4fka2', placement: { mode: 'world', position: [2100, 8100], rotationDeg: 180 } },
      { id: 'F_18', assetId: 'office_chair', label: '书椅', roomId: 'mvjbxxr4fka2', placement: { mode: 'world', position: [2100, 7530], rotationDeg: 0 } },
      { id: 'F_19', assetId: 'wardrobe', label: '次卧2衣柜', roomId: 'aaika8gbhrqs', placement: { mode: 'world', position: [4730, 5430], rotationDeg: 0 } },
      { id: 'F_20', assetId: 'bed_guest_minimal', label: '次卧2客床', roomId: 'aaika8gbhrqs', placement: { mode: 'world', position: [5150, 7070], rotationDeg: 180 } },
      { id: 'F_21', assetId: 'nightstand', label: '次卧2床头柜', roomId: 'aaika8gbhrqs', placement: { mode: 'world', position: [5150, 8130], rotationDeg: 180 } },
      { id: 'F_22', assetId: 'bookshelf', label: '次卧2西墙长柜', roomId: 'aaika8gbhrqs', placement: { mode: 'world', position: [3230, 7340], rotationDeg: 90 } },
      { id: 'F_23', assetId: 'side_table_round', label: '圆边几', roomId: 'aaika8gbhrqs', placement: { mode: 'world', position: [3830, 7900], rotationDeg: 0 } },
      { id: 'fallback_6yhnyucpiudm_wall_boiler', assetId: 'wall_boiler', roomId: '6yhnyucpiudm', placement: { mode: 'world', position: [647, 4848], elevation: 1400 }, size: { width: 500, depth: 350 } },
    ],
    lightingDesignMode: 'no_main_light',
    acDesignMode: 'central',
  },
};

describe('Issue #533 Layer 3 · twin-3d 编译层最终防穿墙安全网（含历史波兰二层 JSON）', () => {
  it('波兰二层真实存量 JSON 编译后全部室内家具 0 穿墙、0 越房、0 穿出建筑内墙轮廓', () => {
    const { plan } = compileEeveeProjectToFloorPlan(POLISH_2F_LEGACY_PAYLOAD);
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const roomsById = new Map(plan.rooms.map((r) => [r.id, r]));

    const furnitureItems = compiled.resolvedItems.filter((it) => it.asset.category !== 'mep');
    expect(furnitureItems.length).toBeGreaterThanOrEqual(23);

    let outOfBoundsCount = 0;
    for (const item of furnitureItems) {
      const room = item.spec.roomId ? roomsById.get(item.spec.roomId) : undefined;
      expect(room, `${item.spec.id} room`).toBeDefined();
      const corners = item.footprintCornersMm;
      const inRoom = corners.every(([x, y]) => pointInPolygon(x, y, room!.polygon, 3));
      const inInnerBuilding = corners.every(
        ([x, y]) => x >= 147 && x <= 5573 && y >= 147 && y <= 8353
      );
      const crossesAnyWall = plan.walls.some((w) => segmentCrossesCorners(w.start, w.end, corners));

      if (!inRoom || !inInnerBuilding || crossesAnyWall) {
        outOfBoundsCount += 1;
      }
      expect(inRoom, `${item.spec.id} (${item.asset.id}) must stay inside ${room!.name}`).toBe(true);
      expect(inInnerBuilding, `${item.spec.id} must stay inside building inner envelope`).toBe(true);
      expect(crossesAnyWall, `${item.spec.id} must not cross any wall`).toBe(false);
    }
    expect(outOfBoundsCount).toBe(0);

    // 关键单件核验：次卧2客床、次卧2衣柜、起居室储物柜、主卧大床、卫生间浴缸、U型楼梯
    const byId = new Map(furnitureItems.map((i) => [i.spec.id, i]));
    const f20 = byId.get('F_20')!;
    expect(Math.max(...f20.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(5570);
    expect(Math.min(...f20.footprintCornersMm.map((c) => c[1]))).toBeGreaterThanOrEqual(5180);
    expect(f20.size.width).toBeLessThanOrEqual(1200);

    const f19 = byId.get('F_19')!;
    expect(Math.max(...f19.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(5570);
    expect(f19.size.depth).toBeLessThanOrEqual(520);
    expect(f19.size.height).toBeLessThanOrEqual(2180);

    const f6 = byId.get('F_6')!;
    expect(Math.max(...f6.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(5570);

    const f1 = byId.get('F_1')!;
    expect(Math.min(...f1.footprintCornersMm.map((c) => c[0]))).toBeGreaterThanOrEqual(150);
    expect(Math.max(...f1.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(2710);

    const f11 = byId.get('F_11')!;
    expect(Math.max(...f11.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(5145);

    const f8 = byId.get('F_8')!;
    expect(Math.max(...f8.footprintCornersMm.map((c) => c[0]))).toBeLessThanOrEqual(2000);
    expect(Math.max(...f8.footprintCornersMm.map((c) => c[1]))).toBeLessThanOrEqual(4420);
  });

  it('严格零回归：110㎡ 与 180㎡ 官网手工精调样板不受安全网改写', () => {
    for (const demo of [REFERENCE_RESIDENCE_PLAN, VILLA_GARAGE_180_PLAN]) {
      const compiled = compileFloorPlan(demo, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      for (const item of compiled.resolvedItems) {
        expect(item.placementSummary).not.toContain('已防穿墙贴合');
      }
    }
  });
});
