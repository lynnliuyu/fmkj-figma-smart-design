import {
  getOpeningDimensions,
  getPolygonCentroid,
  getWallGeometry,
  resolveWallSide,
} from '../core/placementSolver';
import type {
  FloorPlanSpec,
  ItemSpec,
  ResidentialStandards,
  Vec2Mm,
  ZonePresetDefinition,
  ZonePresetInvocation,
} from '../core/types';

type RelativeRelation = Extract<ItemSpec['placement'], { mode: 'relative_to' }>['relation'];

const makeItemId = (inv: ZonePresetInvocation, suffix: string): string => `${inv.id}__${suffix}`;

function optNumber(options: Record<string, number | string | boolean> | undefined, key: string, fallback: number): number {
  const value = options?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return fallback;
}

function optString(options: Record<string, number | string | boolean> | undefined, key: string, fallback: string): string {
  const value = options?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

function wallItem(
  inv: ZonePresetInvocation,
  suffix: string,
  assetId: string,
  label: string,
  wallId: string,
  offsetAlongWall: number,
  extra: { size?: ItemSpec['size']; params?: ItemSpec['params']; wallGap?: number; elevation?: number } = {}
): ItemSpec {
  return {
    id: makeItemId(inv, suffix),
    assetId,
    label,
    roomId: inv.roomId,
    ...(extra.size ? { size: extra.size } : {}),
    ...(extra.params ? { params: extra.params } : {}),
    placement: {
      mode: 'wall_attach',
      wallId,
      roomId: inv.roomId,
      anchor: 'center',
      offsetAlongWall,
      ...(extra.wallGap !== undefined ? { wallGap: extra.wallGap } : {}),
      ...(extra.elevation !== undefined ? { elevation: extra.elevation } : {}),
    },
  };
}

function relItem(
  inv: ZonePresetInvocation,
  suffix: string,
  assetId: string,
  label: string,
  targetItemId: string,
  relation: RelativeRelation,
  gap: number,
  extra: { size?: ItemSpec['size']; lateralOffset?: number; rotationOffsetDeg?: number } = {}
): ItemSpec {
  return {
    id: makeItemId(inv, suffix),
    assetId,
    label,
    roomId: inv.roomId,
    ...(extra.size ? { size: extra.size } : {}),
    placement: {
      mode: 'relative_to',
      targetItemId,
      relation,
      gap,
      ...(extra.lateralOffset !== undefined ? { lateralOffset: extra.lateralOffset } : {}),
      ...(extra.rotationOffsetDeg !== undefined ? { rotationOffsetDeg: extra.rotationOffsetDeg } : {}),
    },
  };
}

/** 获取主墙朝向目标房间内侧时，家具局部 +X（right）方向与墙体 start->end 方向的符号关系（+1 或 -1）。 */
function getWallTangentSign(wallId: string, roomId: string, plan: FloorPlanSpec, standards: ResidentialStandards): 1 | -1 {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return 1;
  const wallGeo = getWallGeometry(wall, standards);
  const roomCentroids = new Map<string, Vec2Mm>(plan.rooms.map((r) => [r.id, getPolygonCentroid(r.polygon)]));
  return resolveWallSide(wallGeo, undefined, roomId, roomCentroids) === 'right' ? 1 : -1;
}

/** 计算目标房间多边形在指定墙体方向上的投影范围 [minS, maxS]（相对 wall.start）。 */
function getRoomSpanOnWall(wallId: string, roomId: string, plan: FloorPlanSpec, standards: ResidentialStandards): [number, number] | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!wall || !room || room.polygon.length === 0) return null;
  const wGeo = getWallGeometry(wall, standards);
  let minS = Infinity, maxS = -Infinity;
  for (const [px, py] of room.polygon) {
    const s = (px - wall.start[0]) * wGeo.tx + (py - wall.start[1]) * wGeo.ty;
    if (s < minS) minS = s;
    if (s > maxS) maxS = s;
  }
  const lo = Math.max(0, minS), hi = Math.min(wGeo.length, maxS);
  return hi > lo + 100 ? [lo, hi] : null;
}

/** 将主墙上的某偏移点垂直投影到对侧墙上，返回相对于对侧墙中点的偏移（mm）。 */
function getOppositeAlignedOffset(inv: ZonePresetInvocation, plan: FloorPlanSpec, standards: ResidentialStandards, marginMm = 800): number {
  const primaryWall = plan.walls.find((w) => w.id === inv.primaryWallId);
  const oppositeWall = inv.oppositeWallId ? plan.walls.find((w) => w.id === inv.oppositeWallId) : undefined;
  if (!primaryWall || !oppositeWall) return inv.offsetAlongWall ?? 0;

  const pGeo = getWallGeometry(primaryWall, standards), oGeo = getWallGeometry(oppositeWall, standards);
  const sAlongPrimary = pGeo.length / 2 + (inv.offsetAlongWall ?? 0);
  const worldX = primaryWall.start[0] + pGeo.tx * sAlongPrimary;
  const worldY = primaryWall.start[1] + pGeo.ty * sAlongPrimary;
  const projAlongOpp = (worldX - oppositeWall.start[0]) * oGeo.tx + (worldY - oppositeWall.start[1]) * oGeo.ty;
  const [spanStart, spanEnd] = getRoomSpanOnWall(oppositeWall.id, inv.roomId, plan, standards) ?? [0, oGeo.length];
  const safeMargin = Math.min(marginMm, (spanEnd - spanStart) * 0.35);
  return Math.round(Math.min(spanEnd - safeMargin, Math.max(spanStart + safeMargin, projAlongOpp)) - oGeo.length / 2);
}

/** 将主墙中心偏移量钳制在墙体安全范围内（避免床头等两侧点位超出短墙边界） */
function clampWallCenterOffset(wallId: string, offsetFromCenter: number, edgeMarginMm: number, plan: FloorPlanSpec, standards: ResidentialStandards): number {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return offsetFromCenter;
  const maxAbs = Math.max(0, getWallGeometry(wall, standards).length / 2 - edgeMarginMm);
  return Math.round(Math.max(-maxAbs, Math.min(maxAbs, offsetFromCenter)));
}

/** 为次墙（如侧墙衣柜、书柜、花洒）寻找属于当前房间且避开洞口与主墙拐角干涉的安全偏移（mm） */
function getSafeSecondaryWallOffset(
  secondaryWallId: string, primaryWallId: string, roomId: string, plan: FloorPlanSpec,
  standards: ResidentialStandards, itemWidthMm: number, cornerClearanceMm = 500
): number {
  const secWall = plan.walls.find((w) => w.id === secondaryWallId);
  if (!secWall) return 0;
  const sGeo = getWallGeometry(secWall, standards);
  const [spanStart, spanEnd] = getRoomSpanOnWall(secondaryWallId, roomId, plan, standards) ?? [0, sGeo.length];
  const wallMid = sGeo.length / 2, spanMid = (spanStart + spanEnd) / 2;

  const blocked: Array<[number, number]> = [];
  for (const opening of plan.openings) {
    if (opening.wallId !== secondaryWallId) continue;
    const half = getOpeningDimensions(opening, standards).width / 2 + 100;
    blocked.push([opening.offsetAlongWall - half, opening.offsetAlongWall + half]);
  }

  const primWall = plan.walls.find((w) => w.id === primaryWallId);
  if (primWall) {
    const pGeo = getWallGeometry(primWall, standards);
    const distToPrimLine = (s: number): number => {
      const vx = secWall.start[0] + sGeo.tx * s - primWall.start[0];
      const vy = secWall.start[1] + sGeo.ty * s - primWall.start[1];
      const proj = vx * pGeo.tx + vy * pGeo.ty;
      return proj < -300 || proj > pGeo.length + 300 ? Infinity : Math.abs(vx * pGeo.normalRight[0] + vy * pGeo.normalRight[1]);
    };
    if (distToPrimLine(spanStart) < 360) blocked.push([spanStart, spanStart + cornerClearanceMm]);
    if (distToPrimLine(spanEnd) < 360) blocked.push([spanEnd - cornerClearanceMm, spanEnd]);
  }
  if (blocked.length === 0) return Math.round(spanMid - wallMid);

  blocked.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of blocked) {
    const cs = Math.max(spanStart, start), ce = Math.min(spanEnd, end);
    if (ce <= cs) continue;
    const last = merged[merged.length - 1];
    if (last && cs <= last[1]) last[1] = Math.max(last[1], ce);
    else merged.push([cs, ce]);
  }

  const freeSpans: Array<[number, number]> = [];
  let cursor = spanStart;
  for (const [bs, be] of merged) {
    if (bs > cursor) freeSpans.push([cursor, bs]);
    cursor = Math.max(cursor, be);
  }
  if (cursor < spanEnd) freeSpans.push([cursor, spanEnd]);
  if (freeSpans.length === 0) return Math.round(spanMid - wallMid);

  const halfItem = itemWidthMm / 2;
  if (freeSpans.some(([a, b]) => spanMid - halfItem >= a && spanMid + halfItem <= b)) return Math.round(spanMid - wallMid);
  let best = freeSpans[0];
  for (const sp of freeSpans) if (sp[1] - sp[0] > best[1] - best[0]) best = sp;
  return Math.round((best[0] + best[1]) / 2 - wallMid);
}

export const ROOM_PRESETS: ZonePresetDefinition[] = [
  {
    id: 'living_standard', nameZh: '客厅标准组合', nameEn: 'Standard Living Room Suite',
    roomTypes: ['living', 'living_dining'],
    description: '沿主墙居中摆放三人位或转角沙发，前方配地毯与茶几，可选对侧电视背景墙（电视柜、挂壁电视、点位）与主吸顶灯。',
    defaultOptions: { sofaType: '3seat', coffeeTableType: 'rect' },
    expand: (inv, plan, standards) => {
      const mirrorSign = inv.mirror ? -1 : 1;
      const isLShape = optString(inv.options, 'sofaType', '3seat') === 'l_shape';
      const coffeeTableType = optString(inv.options, 'coffeeTableType', 'rect');
      const sofaId = makeItemId(inv, 'sofa'), coffeeId = makeItemId(inv, 'coffee_table');
      const items: ItemSpec[] = [
        wallItem(inv, 'sofa', isLShape ? 'sofa_l_shape' : 'sofa_3seat', isLShape ? '客厅转角沙发' : '客厅三人沙发',
          inv.primaryWallId, inv.offsetAlongWall ?? 0, isLShape ? { params: { chaiseSide: inv.mirror ? 'left' : 'right' } } : {}),
        relItem(inv, 'rug', 'rug_rect', '客厅地毯', sofaId, 'front', -150, { size: { width: isLShape ? 2800 : 2500, depth: 1800 } }),
        relItem(inv, 'coffee_table', coffeeTableType === 'round' ? 'coffee_table_round_set' : 'coffee_table_rect', '客厅茶几', sofaId, 'front', standards.ergonomics.coffeeTableGap),
        relItem(inv, 'ceiling_light', 'ceiling_light', '客厅吸顶灯', coffeeId, 'center_above', 0),
      ];
      if (inv.oppositeWallId) {
        const oppOffset = getOppositeAlignedOffset(inv, plan, standards, 900);
        const oppLat = mirrorSign * getWallTangentSign(inv.oppositeWallId, inv.roomId, plan, standards);
        const floorBase = plan.rooms.find((r) => r.id === inv.roomId)?.floorElevationMm ?? 0;
        items.push(
          wallItem(inv, 'tv_console', 'tv_console', '电视柜', inv.oppositeWallId, oppOffset, { size: { width: optNumber(inv.options, 'tvConsoleWidth', 1800) } }),
          wallItem(inv, 'tv_wall', 'tv_wall', '客厅挂壁电视', inv.oppositeWallId, oppOffset),
          wallItem(inv, 'socket_tv_wall', 'socket_general', '电视背景墙高位插座', inv.oppositeWallId, oppOffset + 220 * oppLat, { elevation: floorBase + standards.mep.tvWallSocketHeight }),
          wallItem(inv, 'socket_tv_cabinet', 'socket_general', '电视柜弱电/电源插座', inv.oppositeWallId, oppOffset - 220 * oppLat, { elevation: floorBase + standards.mep.tvCabinetSocketHeight }),
        );
      }
      return items;
    },
  },
  {
    id: 'dining_set', nameZh: '餐厅组合', nameEn: 'Dining Room Suite',
    roomTypes: ['dining', 'living_dining'],
    description: '沿基准墙留出餐椅拉开净距放置餐桌，按 4 座或 6 座环绕布置餐椅并自动面向餐桌，正上方居中配一字型餐厅吊灯。',
    defaultOptions: { diningSeats: 4, wallGap: 950 },
    expand: (inv) => {
      const seats = optNumber(inv.options, 'diningSeats', 4) >= 6 ? 6 : 4;
      const lat = seats === 6 ? 380 : 340, tableId = makeItemId(inv, 'table');
      const items: ItemSpec[] = [
        wallItem(inv, 'table', 'dining_table', seats === 6 ? '六人位餐桌' : '四人位餐桌', inv.primaryWallId, inv.offsetAlongWall ?? 0,
          { size: { width: seats === 6 ? 1650 : 1400, depth: seats === 6 ? 900 : 850 }, wallGap: optNumber(inv.options, 'wallGap', 950) }),
        relItem(inv, 'chair_back_l', 'dining_chair', '餐椅', tableId, 'back', 60, { lateralOffset: -lat, rotationOffsetDeg: 0 }),
        relItem(inv, 'chair_back_r', 'dining_chair', '餐椅', tableId, 'back', 60, { lateralOffset: lat, rotationOffsetDeg: 0 }),
        relItem(inv, 'chair_front_l', 'dining_chair', '餐椅', tableId, 'front', 60, { lateralOffset: -lat, rotationOffsetDeg: 180 }),
        relItem(inv, 'chair_front_r', 'dining_chair', '餐椅', tableId, 'front', 60, { lateralOffset: lat, rotationOffsetDeg: 180 }),
      ];
      if (seats === 6) {
        items.push(
          relItem(inv, 'chair_side_l', 'dining_chair', '端头餐椅', tableId, 'left', 60, { rotationOffsetDeg: 90 }),
          relItem(inv, 'chair_side_r', 'dining_chair', '端头餐椅', tableId, 'right', 60, { rotationOffsetDeg: -90 }),
        );
      }
      items.push(relItem(inv, 'pendant_light', 'pendant_light', '餐厅吊灯', tableId, 'center_above', 0));
      return items;
    },
  },
  {
    id: 'master_bedroom_suite', nameZh: '主卧标准套组', nameEn: 'Master Bedroom Suite',
    roomTypes: ['master_bedroom', 'bedroom'],
    description: '沿主墙居中放双人床，两侧紧邻对称床头柜与床头开关五孔面板，床下铺地毯，可选次墙衣柜与顶面主吸顶灯。',
    defaultOptions: { bedWidth: 1900 },
    expand: (inv, plan, standards) => {
      const wallSign = getWallTangentSign(inv.primaryWallId, inv.roomId, plan, standards);
      const bedWidth = optNumber(inv.options, 'bedWidth', 1900), bedOffset = inv.offsetAlongWall ?? 0, bedId = makeItemId(inv, 'bed');
      const nightstandHalfSpan = bedWidth / 2 + 40 + 250;
      const items: ItemSpec[] = [
        wallItem(inv, 'bed', 'bed_double', '双人主床', inv.primaryWallId, bedOffset, { size: { width: bedWidth } }),
        relItem(inv, 'nightstand_left', 'nightstand', '左侧床头柜', bedId, 'left', 40),
        relItem(inv, 'nightstand_right', 'nightstand', '右侧床头柜', bedId, 'right', 40),
        relItem(inv, 'rug', 'rug_rect', '床下地毯', bedId, 'front', -1350, { size: { width: bedWidth + 700, depth: 1800 } }),
        wallItem(inv, 'socket_bedside_left', 'socket_bedside', '左侧床头双联面板', inv.primaryWallId, clampWallCenterOffset(inv.primaryWallId, bedOffset - nightstandHalfSpan * wallSign, 120, plan, standards)),
        wallItem(inv, 'socket_bedside_right', 'socket_bedside', '右侧床头双联面板', inv.primaryWallId, clampWallCenterOffset(inv.primaryWallId, bedOffset + nightstandHalfSpan * wallSign, 120, plan, standards)),
        relItem(inv, 'ceiling_light', 'ceiling_light', '卧室主吸顶灯', bedId, 'center_above', 0),
      ];
      if (inv.secondaryWallId) {
        const wWidth = optNumber(inv.options, 'wardrobeWidth', 1800);
        items.push(wallItem(inv, 'wardrobe', 'wardrobe', '卧室玻璃展柜', inv.secondaryWallId,
          getSafeSecondaryWallOffset(inv.secondaryWallId, inv.primaryWallId, inv.roomId, plan, standards, wWidth, 500),
          { size: { width: wWidth }, params: { showcase: true } }));
      }
      return items;
    },
  },
  {
    id: 'study_corner', nameZh: '书房办公区套组', nameEn: 'Study & Home Office Corner',
    roomTypes: ['study', 'bedroom', 'living'],
    description: '沿主墙配置书桌与面对书桌的办公椅，墙面加装台面带开关插座，若指定次墙则联动配落地书柜。',
    defaultOptions: { deskWidth: 1400 },
    expand: (inv, plan, standards) => {
      const mirrorSign = inv.mirror ? -1 : 1, wallSign = getWallTangentSign(inv.primaryWallId, inv.roomId, plan, standards);
      const deskWidth = optNumber(inv.options, 'deskWidth', 1400), deskOffset = inv.offsetAlongWall ?? 0, deskId = makeItemId(inv, 'desk');
      const items: ItemSpec[] = [
        wallItem(inv, 'desk', 'desk_study', '书桌', inv.primaryWallId, deskOffset, { size: { width: deskWidth } }),
        relItem(inv, 'chair', 'office_chair', '办公转椅', deskId, 'front', 100, { rotationOffsetDeg: 180 }),
        wallItem(inv, 'socket_counter', 'socket_counter', '书桌台面插座', inv.primaryWallId, deskOffset + Math.round(deskWidth * 0.25) * mirrorSign * wallSign),
      ];
      if (inv.secondaryWallId) {
        const shelfW = optNumber(inv.options, 'bookshelfWidth', 1100);
        items.push(wallItem(inv, 'bookshelf', 'bookshelf', '落地书柜', inv.secondaryWallId,
          getSafeSecondaryWallOffset(inv.secondaryWallId, inv.primaryWallId, inv.roomId, plan, standards, shelfW, 720),
          { size: { width: shelfW } }));
      }
      return items;
    },
  },
  {
    id: 'kitchen_linear', nameZh: '一字型厨房套组', nameEn: 'Linear Kitchen Suite',
    roomTypes: ['kitchen'],
    description: '沿主墙无缝拼接洗菜盆柜(900)+备餐台柜(800)+灶台柜(900)，上方对应挂接油烟机与吊柜，备餐区配2个台面带开关插座。',
    defaultOptions: { sinkWidth: 900, baseWidth: 800, stoveWidth: 900 },
    expand: (inv, plan, standards) => {
      const mirror = Boolean(inv.mirror), dirSign = (mirror ? -1 : 1) * getWallTangentSign(inv.primaryWallId, inv.roomId, plan, standards);
      const sinkW = optNumber(inv.options, 'sinkWidth', 900), baseW = optNumber(inv.options, 'baseWidth', 800), stoveW = optNumber(inv.options, 'stoveWidth', 900);
      const counterDepth = standards.ergonomics.kitchenCounterDepth, wallCabDepth = standards.ergonomics.kitchenWallCabinetDepth;
      const baseOffset = inv.offsetAlongWall ?? 0, baseId = makeItemId(inv, 'base_cabinet');
      return [
        wallItem(inv, 'base_cabinet', 'kitchen_base_cabinet', '厨房备餐地柜', inv.primaryWallId, baseOffset, { size: { width: baseW, depth: counterDepth } }),
        relItem(inv, 'sink_cabinet', 'kitchen_sink_cabinet', '洗菜盆地柜', baseId, mirror ? 'right' : 'left', 0, { size: { width: sinkW, depth: counterDepth } }),
        relItem(inv, 'stove_cabinet', 'kitchen_stove_cabinet', '灶台地柜', baseId, mirror ? 'left' : 'right', 0, { size: { width: stoveW, depth: counterDepth } }),
        wallItem(inv, 'range_hood', 'range_hood', '抽油烟机', inv.primaryWallId, baseOffset + ((baseW + stoveW) / 2) * dirSign, { size: { width: stoveW } }),
        wallItem(inv, 'wall_cabinet', 'kitchen_wall_cabinet', '厨房吊柜', inv.primaryWallId, baseOffset - (sinkW / 2) * dirSign, { size: { width: sinkW + baseW, depth: wallCabDepth } }),
        wallItem(inv, 'socket_counter_1', 'socket_counter', '厨房台面插座 A', inv.primaryWallId, baseOffset - Math.round(baseW * 0.25) * dirSign),
        wallItem(inv, 'socket_counter_2', 'socket_counter', '厨房台面插座 B', inv.primaryWallId, baseOffset + Math.round(baseW * 0.25) * dirSign),
      ];
    },
  },
  {
    id: 'bathroom_compact', nameZh: '标准卫浴套组', nameEn: 'Compact Bathroom Suite',
    roomTypes: ['bathroom'],
    description: '沿主墙依次布局浴室柜(900)、镜柜、防溅盒插座与坐便器，若提供次墙则联动布局淋浴花洒。',
    defaultOptions: { vanityWidth: 900 },
    expand: (inv, plan, standards) => {
      const mirror = Boolean(inv.mirror), dirSign = (mirror ? -1 : 1) * getWallTangentSign(inv.primaryWallId, inv.roomId, plan, standards);
      const vanityW = optNumber(inv.options, 'vanityWidth', 900), vanityCenter = (inv.offsetAlongWall ?? 0) - 320 * dirSign, vanityId = makeItemId(inv, 'vanity');
      const items: ItemSpec[] = [
        wallItem(inv, 'vanity', 'bathroom_vanity', '浴室柜', inv.primaryWallId, vanityCenter, { size: { width: vanityW } }),
        wallItem(inv, 'mirror_cabinet', 'mirror_cabinet', '浴室镜柜', inv.primaryWallId, vanityCenter, { size: { width: vanityW } }),
        wallItem(inv, 'socket_splash', 'socket_splash', '浴室防溅插座', inv.primaryWallId, vanityCenter + (vanityW / 2 + 110) * dirSign),
        relItem(inv, 'toilet', 'toilet_standard', '坐便器', vanityId, mirror ? 'left' : 'right', 220),
      ];
      if (inv.secondaryWallId) {
        items.push(wallItem(inv, 'shower_set', 'shower_set', '淋浴花洒', inv.secondaryWallId,
          getSafeSecondaryWallOffset(inv.secondaryWallId, inv.primaryWallId, inv.roomId, plan, standards, 400, 750)));
      }
      return items;
    },
  },
];
