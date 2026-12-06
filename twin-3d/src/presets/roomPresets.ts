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

function makeItemId(invocation: ZonePresetInvocation, suffix: string): string {
  return `${invocation.id}__${suffix}`;
}

function optNumber(
  options: Record<string, number | string | boolean> | undefined,
  key: string,
  fallback: number
): number {
  const value = options?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

function optString(
  options: Record<string, number | string | boolean> | undefined,
  key: string,
  fallback: string
): string {
  const value = options?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

/**
 * 获取主墙朝向目标房间内侧时，家具局部 +X（right）方向与墙体 start->end 方向的符号关系（+1 或 -1）。
 * 用于保证 wall_attach 沿墙偏移与 relative_to('left'|'right') 在任何画墙方向下完全对齐。
 */
function getWallTangentSign(
  wallId: string,
  roomId: string,
  plan: FloorPlanSpec,
  standards: ResidentialStandards
): 1 | -1 {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return 1;
  const wallGeo = getWallGeometry(wall, standards);
  const roomCentroids = new Map<string, Vec2Mm>();
  for (const room of plan.rooms) {
    roomCentroids.set(room.id, getPolygonCentroid(room.polygon));
  }
  const side = resolveWallSide(wallGeo, undefined, roomId, roomCentroids);
  return side === 'right' ? 1 : -1;
}

/**
 * 计算目标房间多边形在指定墙体方向上的投影范围 [minS, maxS]（相对 wall.start），
 * 确保在多房间共用的长墙上定位时不会越界跑到隔壁房间。
 */
function getRoomSpanOnWall(
  wallId: string,
  roomId: string,
  plan: FloorPlanSpec,
  standards: ResidentialStandards
): [number, number] | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!wall || !room || room.polygon.length === 0) return null;

  const wGeo = getWallGeometry(wall, standards);
  let minS = Infinity;
  let maxS = -Infinity;
  for (const [px, py] of room.polygon) {
    const s = (px - wall.start[0]) * wGeo.tx + (py - wall.start[1]) * wGeo.ty;
    if (s < minS) minS = s;
    if (s > maxS) maxS = s;
  }
  const clampedMin = Math.max(0, minS);
  const clampedMax = Math.min(wGeo.length, maxS);
  if (clampedMax <= clampedMin + 100) return null;
  return [clampedMin, clampedMax];
}

/**
 * 将主墙上的某偏移点垂直投影到对侧墙上，返回相对于对侧墙中点的偏移（mm）。
 * 可自动兼容对侧墙绘制方向相反、墙长不一致及多房间共用长墙的场景。
 */
function getOppositeAlignedOffset(
  invocation: ZonePresetInvocation,
  plan: FloorPlanSpec,
  standards: ResidentialStandards,
  marginMm = 800
): number {
  const primaryWall = plan.walls.find((w) => w.id === invocation.primaryWallId);
  const oppositeWall = invocation.oppositeWallId
    ? plan.walls.find((w) => w.id === invocation.oppositeWallId)
    : undefined;

  if (!primaryWall || !oppositeWall) {
    return invocation.offsetAlongWall ?? 0;
  }

  const pGeo = getWallGeometry(primaryWall, standards);
  const oGeo = getWallGeometry(oppositeWall, standards);
  const sAlongPrimary = pGeo.length / 2 + (invocation.offsetAlongWall ?? 0);
  const worldX = primaryWall.start[0] + pGeo.tx * sAlongPrimary;
  const worldY = primaryWall.start[1] + pGeo.ty * sAlongPrimary;

  const projAlongOpp =
    (worldX - oppositeWall.start[0]) * oGeo.tx + (worldY - oppositeWall.start[1]) * oGeo.ty;
  const [spanStart, spanEnd] = getRoomSpanOnWall(
    oppositeWall.id,
    invocation.roomId,
    plan,
    standards
  ) ?? [0, oGeo.length];
  const spanLen = spanEnd - spanStart;
  const safeMargin = Math.min(marginMm, spanLen * 0.35);
  const clamped = Math.min(spanEnd - safeMargin, Math.max(spanStart + safeMargin, projAlongOpp));
  return Math.round(clamped - oGeo.length / 2);
}

/**
 * 将主墙中心偏移量钳制在墙体安全范围内（避免床头等两侧点位超出短墙边界）
 */
function clampWallCenterOffset(
  wallId: string,
  offsetFromCenter: number,
  edgeMarginMm: number,
  plan: FloorPlanSpec,
  standards: ResidentialStandards
): number {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return offsetFromCenter;
  const geo = getWallGeometry(wall, standards);
  const maxAbs = Math.max(0, geo.length / 2 - edgeMarginMm);
  return Math.round(Math.max(-maxAbs, Math.min(maxAbs, offsetFromCenter)));
}

/**
 * 为次墙（如侧墙衣柜、书柜、花洒）寻找属于当前房间且避开洞口与主墙拐角干涉的安全偏移（mm）
 */
function getSafeSecondaryWallOffset(
  secondaryWallId: string,
  primaryWallId: string,
  roomId: string,
  plan: FloorPlanSpec,
  standards: ResidentialStandards,
  itemWidthMm: number,
  cornerClearanceMm = 500
): number {
  const secWall = plan.walls.find((w) => w.id === secondaryWallId);
  if (!secWall) return 0;
  const sGeo = getWallGeometry(secWall, standards);
  const [spanStart, spanEnd] = getRoomSpanOnWall(secondaryWallId, roomId, plan, standards) ?? [
    0,
    sGeo.length,
  ];
  const wallMid = sGeo.length / 2;
  const spanMid = (spanStart + spanEnd) / 2;

  const blocked: Array<[number, number]> = [];
  for (const opening of plan.openings) {
    if (opening.wallId !== secondaryWallId) continue;
    const dim = getOpeningDimensions(opening, standards);
    const pad = 100;
    blocked.push([
      opening.offsetAlongWall - dim.width / 2 - pad,
      opening.offsetAlongWall + dim.width / 2 + pad,
    ]);
  }

  // 若次墙在房间区间起点或终点附近与主墙相交，预留主墙家具深度对应的转角避让区
  const primWall = plan.walls.find((w) => w.id === primaryWallId);
  if (primWall) {
    const pGeo = getWallGeometry(primWall, standards);
    const spanStartPt: Vec2Mm = [
      secWall.start[0] + sGeo.tx * spanStart,
      secWall.start[1] + sGeo.ty * spanStart,
    ];
    const spanEndPt: Vec2Mm = [
      secWall.start[0] + sGeo.tx * spanEnd,
      secWall.start[1] + sGeo.ty * spanEnd,
    ];
    const distToPrimLine = (pt: Vec2Mm): number => {
      const vx = pt[0] - primWall.start[0];
      const vy = pt[1] - primWall.start[1];
      const proj = vx * pGeo.tx + vy * pGeo.ty;
      if (proj < -300 || proj > pGeo.length + 300) return Infinity;
      return Math.abs(vx * pGeo.normalRight[0] + vy * pGeo.normalRight[1]);
    };

    if (distToPrimLine(spanStartPt) < 360) {
      blocked.push([spanStart, spanStart + cornerClearanceMm]);
    }
    if (distToPrimLine(spanEndPt) < 360) {
      blocked.push([spanEnd - cornerClearanceMm, spanEnd]);
    }
  }

  if (blocked.length === 0) {
    return Math.round(spanMid - wallMid);
  }

  blocked.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of blocked) {
    const cs = Math.max(spanStart, start);
    const ce = Math.min(spanEnd, end);
    if (ce <= cs) continue;
    const last = merged[merged.length - 1];
    if (last && cs <= last[1]) {
      last[1] = Math.max(last[1], ce);
    } else {
      merged.push([cs, ce]);
    }
  }

  const freeSpans: Array<[number, number]> = [];
  let cursor = spanStart;
  for (const [bs, be] of merged) {
    if (bs > cursor) freeSpans.push([cursor, bs]);
    cursor = Math.max(cursor, be);
  }
  if (cursor < spanEnd) freeSpans.push([cursor, spanEnd]);
  if (freeSpans.length === 0) return Math.round(spanMid - wallMid);

  // 若房间区段中点本身已落在足够宽敞的空闲区间内，优先保持在房间内居中美观
  const halfItem = itemWidthMm / 2;
  const centerFits = freeSpans.some(([a, b]) => spanMid - halfItem >= a && spanMid + halfItem <= b);
  if (centerFits) return Math.round(spanMid - wallMid);

  // 否则选择最长空闲区间并居中放置
  let best = freeSpans[0];
  for (const span of freeSpans) {
    if (span[1] - span[0] > best[1] - best[0]) {
      best = span;
    }
  }
  return Math.round((best[0] + best[1]) / 2 - wallMid);
}

export const ROOM_PRESETS: ZonePresetDefinition[] = [
  {
    id: 'living_standard',
    nameZh: '客厅标准组合',
    nameEn: 'Standard Living Room Suite',
    roomTypes: ['living', 'living_dining'],
    description:
      '沿主墙居中摆放三人位或转角沙发，前方配地毯与茶几，可选对侧电视背景墙（电视柜、挂壁电视、点位）与主吸顶灯。',
    defaultOptions: {
      sofaType: '3seat',
      coffeeTableType: 'rect',
    },
    expand: (invocation, plan, standards) => {
      const mirrorSign = invocation.mirror ? -1 : 1;
      const sofaType = optString(invocation.options, 'sofaType', '3seat');
      const coffeeTableType = optString(invocation.options, 'coffeeTableType', 'rect');
      const isLShape = sofaType === 'l_shape';
      const sofaOffset = invocation.offsetAlongWall ?? 0;

      const items: ItemSpec[] = [
        {
          id: makeItemId(invocation, 'sofa'),
          assetId: isLShape ? 'sofa_l_shape' : 'sofa_3seat',
          label: isLShape ? '客厅转角沙发' : '客厅三人沙发',
          roomId: invocation.roomId,
          params: isLShape ? { chaiseSide: invocation.mirror ? 'left' : 'right' } : undefined,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: sofaOffset,
          },
        },
        {
          id: makeItemId(invocation, 'rug'),
          assetId: 'rug_rect',
          label: '客厅地毯',
          roomId: invocation.roomId,
          size: {
            width: isLShape ? 2800 : 2500,
            depth: 1800,
          },
          placement: {
            mode: 'relative_to',
            targetItemId: makeItemId(invocation, 'sofa'),
            relation: 'front',
            gap: -150,
          },
        },
        {
          id: makeItemId(invocation, 'coffee_table'),
          assetId: coffeeTableType === 'round' ? 'coffee_table_round_set' : 'coffee_table_rect',
          label: '客厅茶几',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: makeItemId(invocation, 'sofa'),
            relation: 'front',
            gap: standards.ergonomics.coffeeTableGap,
          },
        },
        {
          id: makeItemId(invocation, 'ceiling_light'),
          assetId: 'ceiling_light',
          label: '客厅吸顶灯',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: makeItemId(invocation, 'coffee_table'),
            relation: 'center_above',
            gap: 0,
          },
        },
      ];

      if (invocation.oppositeWallId) {
        const tvConsoleWidth = optNumber(invocation.options, 'tvConsoleWidth', 1800);
        const oppOffset = getOppositeAlignedOffset(invocation, plan, standards, 900);
        const oppWallSign = getWallTangentSign(
          invocation.oppositeWallId,
          invocation.roomId,
          plan,
          standards
        );
        const oppLateralSign = mirrorSign * oppWallSign;
        const floorBase = plan.rooms.find((r) => r.id === invocation.roomId)?.floorElevationMm ?? 0;
        items.push(
          {
            id: makeItemId(invocation, 'tv_console'),
            assetId: 'tv_console',
            label: '电视柜',
            roomId: invocation.roomId,
            size: { width: tvConsoleWidth },
            placement: {
              mode: 'wall_attach',
              wallId: invocation.oppositeWallId,
              roomId: invocation.roomId,
              anchor: 'center',
              offsetAlongWall: oppOffset,
            },
          },
          {
            id: makeItemId(invocation, 'tv_wall'),
            assetId: 'tv_wall',
            label: '客厅挂壁电视',
            roomId: invocation.roomId,
            placement: {
              mode: 'wall_attach',
              wallId: invocation.oppositeWallId,
              roomId: invocation.roomId,
              anchor: 'center',
              offsetAlongWall: oppOffset,
            },
          },
          {
            id: makeItemId(invocation, 'socket_tv_wall'),
            assetId: 'socket_general',
            label: '电视背景墙高位插座',
            roomId: invocation.roomId,
            placement: {
              mode: 'wall_attach',
              wallId: invocation.oppositeWallId,
              roomId: invocation.roomId,
              anchor: 'center',
              offsetAlongWall: oppOffset + 220 * oppLateralSign,
              elevation: floorBase + standards.mep.tvWallSocketHeight,
            },
          },
          {
            id: makeItemId(invocation, 'socket_tv_cabinet'),
            assetId: 'socket_general',
            label: '电视柜弱电/电源插座',
            roomId: invocation.roomId,
            placement: {
              mode: 'wall_attach',
              wallId: invocation.oppositeWallId,
              roomId: invocation.roomId,
              anchor: 'center',
              offsetAlongWall: oppOffset - 220 * oppLateralSign,
              elevation: floorBase + standards.mep.tvCabinetSocketHeight,
            },
          }
        );
      }

      return items;
    },
  },

  {
    id: 'dining_set',
    nameZh: '餐厅组合',
    nameEn: 'Dining Room Suite',
    roomTypes: ['dining', 'living_dining'],
    description:
      '沿基准墙留出餐椅拉开净距放置餐桌，按 4 座或 6 座环绕布置餐椅并自动面向餐桌，正上方居中配一字型餐厅吊灯。',
    defaultOptions: {
      diningSeats: 4,
      wallGap: 950,
    },
    expand: (invocation, _plan, _standards) => {
      const seats = optNumber(invocation.options, 'diningSeats', 4) >= 6 ? 6 : 4;
      const wallGap = optNumber(invocation.options, 'wallGap', 950);
      const tableWidth = seats === 6 ? 1650 : 1400;
      const tableDepth = seats === 6 ? 900 : 850;
      const latOffset = seats === 6 ? 380 : 340;
      const tableId = makeItemId(invocation, 'table');

      const items: ItemSpec[] = [
        {
          id: tableId,
          assetId: 'dining_table',
          label: seats === 6 ? '六人位餐桌' : '四人位餐桌',
          roomId: invocation.roomId,
          size: { width: tableWidth, depth: tableDepth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: invocation.offsetAlongWall ?? 0,
            wallGap,
          },
        },
        {
          id: makeItemId(invocation, 'chair_back_l'),
          assetId: 'dining_chair',
          label: '餐椅',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: tableId,
            relation: 'back',
            gap: 60,
            lateralOffset: -latOffset,
            rotationOffsetDeg: 0,
          },
        },
        {
          id: makeItemId(invocation, 'chair_back_r'),
          assetId: 'dining_chair',
          label: '餐椅',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: tableId,
            relation: 'back',
            gap: 60,
            lateralOffset: latOffset,
            rotationOffsetDeg: 0,
          },
        },
        {
          id: makeItemId(invocation, 'chair_front_l'),
          assetId: 'dining_chair',
          label: '餐椅',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: tableId,
            relation: 'front',
            gap: 60,
            lateralOffset: -latOffset,
            rotationOffsetDeg: 180,
          },
        },
        {
          id: makeItemId(invocation, 'chair_front_r'),
          assetId: 'dining_chair',
          label: '餐椅',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: tableId,
            relation: 'front',
            gap: 60,
            lateralOffset: latOffset,
            rotationOffsetDeg: 180,
          },
        },
      ];

      if (seats === 6) {
        items.push(
          {
            id: makeItemId(invocation, 'chair_side_l'),
            assetId: 'dining_chair',
            label: '端头餐椅',
            roomId: invocation.roomId,
            placement: {
              mode: 'relative_to',
              targetItemId: tableId,
              relation: 'left',
              gap: 60,
              rotationOffsetDeg: 90,
            },
          },
          {
            id: makeItemId(invocation, 'chair_side_r'),
            assetId: 'dining_chair',
            label: '端头餐椅',
            roomId: invocation.roomId,
            placement: {
              mode: 'relative_to',
              targetItemId: tableId,
              relation: 'right',
              gap: 60,
              rotationOffsetDeg: -90,
            },
          }
        );
      }

      items.push({
        id: makeItemId(invocation, 'pendant_light'),
        assetId: 'pendant_light',
        label: '餐厅吊灯',
        roomId: invocation.roomId,
        placement: {
          mode: 'relative_to',
          targetItemId: tableId,
          relation: 'center_above',
          gap: 0,
        },
      });

      return items;
    },
  },

  {
    id: 'master_bedroom_suite',
    nameZh: '主卧标准套组',
    nameEn: 'Master Bedroom Suite',
    roomTypes: ['master_bedroom', 'bedroom'],
    description:
      '沿主墙居中放双人床，两侧紧邻对称床头柜与床头开关五孔面板，床下铺地毯，可选次墙衣柜与顶面主吸顶灯。',
    defaultOptions: {
      bedWidth: 1900,
    },
    expand: (invocation, plan, standards) => {
      const wallSign = getWallTangentSign(invocation.primaryWallId, invocation.roomId, plan, standards);
      const bedWidth = optNumber(invocation.options, 'bedWidth', 1900);
      const bedOffset = invocation.offsetAlongWall ?? 0;
      const bedId = makeItemId(invocation, 'bed');

      // 床头柜标准宽 500mm，与床间距 40mm，使插座精准对准床头柜中轴
      const nightstandHalfSpan = bedWidth / 2 + 40 + 250;
      const leftSocketOffset = clampWallCenterOffset(
        invocation.primaryWallId,
        bedOffset - nightstandHalfSpan * wallSign,
        120,
        plan,
        standards
      );
      const rightSocketOffset = clampWallCenterOffset(
        invocation.primaryWallId,
        bedOffset + nightstandHalfSpan * wallSign,
        120,
        plan,
        standards
      );

      const items: ItemSpec[] = [
        {
          id: bedId,
          assetId: 'bed_double',
          label: '双人主床',
          roomId: invocation.roomId,
          size: { width: bedWidth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: bedOffset,
          },
        },
        {
          id: makeItemId(invocation, 'nightstand_left'),
          assetId: 'nightstand',
          label: '左侧床头柜',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: bedId,
            relation: 'left',
            gap: 40,
          },
        },
        {
          id: makeItemId(invocation, 'nightstand_right'),
          assetId: 'nightstand',
          label: '右侧床头柜',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: bedId,
            relation: 'right',
            gap: 40,
          },
        },
        {
          id: makeItemId(invocation, 'rug'),
          assetId: 'rug_rect',
          label: '床下地毯',
          roomId: invocation.roomId,
          size: { width: bedWidth + 700, depth: 1800 },
          placement: {
            mode: 'relative_to',
            targetItemId: bedId,
            relation: 'front',
            gap: -1350,
          },
        },
        {
          id: makeItemId(invocation, 'socket_bedside_left'),
          assetId: 'socket_bedside',
          label: '左侧床头双联面板',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: leftSocketOffset,
          },
        },
        {
          id: makeItemId(invocation, 'socket_bedside_right'),
          assetId: 'socket_bedside',
          label: '右侧床头双联面板',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: rightSocketOffset,
          },
        },
        {
          id: makeItemId(invocation, 'ceiling_light'),
          assetId: 'ceiling_light',
          label: '卧室主吸顶灯',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: bedId,
            relation: 'center_above',
            gap: 0,
          },
        },
      ];

      if (invocation.secondaryWallId) {
        const wardrobeWidth = optNumber(invocation.options, 'wardrobeWidth', 1800);
        const safeWardrobeOffset = getSafeSecondaryWallOffset(
          invocation.secondaryWallId,
          invocation.primaryWallId,
          invocation.roomId,
          plan,
          standards,
          wardrobeWidth,
          500
        );
        items.push({
          id: makeItemId(invocation, 'wardrobe'),
          assetId: 'wardrobe',
          label: '卧室玻璃展柜',
          roomId: invocation.roomId,
          size: { width: wardrobeWidth },
          params: { showcase: true },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.secondaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: safeWardrobeOffset,
          },
        });
      }

      return items;
    },
  },

  {
    id: 'study_corner',
    nameZh: '书房办公区套组',
    nameEn: 'Study & Home Office Corner',
    roomTypes: ['study', 'bedroom', 'living'],
    description:
      '沿主墙配置书桌与面对书桌的办公椅，墙面加装台面带开关插座，若指定次墙则联动配落地书柜。',
    defaultOptions: {
      deskWidth: 1400,
    },
    expand: (invocation, plan, standards) => {
      const mirrorSign = invocation.mirror ? -1 : 1;
      const wallSign = getWallTangentSign(invocation.primaryWallId, invocation.roomId, plan, standards);
      const deskWidth = optNumber(invocation.options, 'deskWidth', 1400);
      const deskOffset = invocation.offsetAlongWall ?? 0;
      const deskId = makeItemId(invocation, 'desk');

      const items: ItemSpec[] = [
        {
          id: deskId,
          assetId: 'desk_study',
          label: '书桌',
          roomId: invocation.roomId,
          size: { width: deskWidth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: deskOffset,
          },
        },
        {
          id: makeItemId(invocation, 'chair'),
          assetId: 'office_chair',
          label: '办公转椅',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: deskId,
            relation: 'front',
            gap: 100,
            rotationOffsetDeg: 180,
          },
        },
        {
          id: makeItemId(invocation, 'socket_counter'),
          assetId: 'socket_counter',
          label: '书桌台面插座',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: deskOffset + Math.round(deskWidth * 0.25) * mirrorSign * wallSign,
          },
        },
      ];

      if (invocation.secondaryWallId) {
        const bookshelfWidth = optNumber(invocation.options, 'bookshelfWidth', 1100);
        const safeShelfOffset = getSafeSecondaryWallOffset(
          invocation.secondaryWallId,
          invocation.primaryWallId,
          invocation.roomId,
          plan,
          standards,
          bookshelfWidth,
          720
        );
        items.push({
          id: makeItemId(invocation, 'bookshelf'),
          assetId: 'bookshelf',
          label: '落地书柜',
          roomId: invocation.roomId,
          size: { width: bookshelfWidth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.secondaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: safeShelfOffset,
          },
        });
      }

      return items;
    },
  },

  {
    id: 'kitchen_linear',
    nameZh: '一字型厨房套组',
    nameEn: 'Linear Kitchen Suite',
    roomTypes: ['kitchen'],
    description:
      '沿主墙无缝拼接洗菜盆柜(900)+备餐台柜(800)+灶台柜(900)，上方对应挂接油烟机与吊柜，备餐区配2个台面带开关插座。',
    defaultOptions: {
      sinkWidth: 900,
      baseWidth: 800,
      stoveWidth: 900,
    },
    expand: (invocation, plan, standards) => {
      const mirror = Boolean(invocation.mirror);
      const mirrorSign = mirror ? -1 : 1;
      const wallSign = getWallTangentSign(invocation.primaryWallId, invocation.roomId, plan, standards);
      const dirSign = mirrorSign * wallSign;
      const sinkW = optNumber(invocation.options, 'sinkWidth', 900);
      const baseW = optNumber(invocation.options, 'baseWidth', 800);
      const stoveW = optNumber(invocation.options, 'stoveWidth', 900);
      const counterDepth = standards.ergonomics.kitchenCounterDepth;
      const wallCabDepth = standards.ergonomics.kitchenWallCabinetDepth;

      const baseOffset = invocation.offsetAlongWall ?? 0;
      const baseId = makeItemId(invocation, 'base_cabinet');
      const stoveCenterOffset = baseOffset + ((baseW + stoveW) / 2) * dirSign;
      const wallCabinetWidth = sinkW + baseW;
      // 吊柜居中覆盖洗菜盆柜与备餐地柜组合区域
      const prepSpanCenter = baseOffset - (sinkW / 2) * dirSign;

      return [
        {
          id: baseId,
          assetId: 'kitchen_base_cabinet',
          label: '厨房备餐地柜',
          roomId: invocation.roomId,
          size: { width: baseW, depth: counterDepth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: baseOffset,
          },
        },
        {
          id: makeItemId(invocation, 'sink_cabinet'),
          assetId: 'kitchen_sink_cabinet',
          label: '洗菜盆地柜',
          roomId: invocation.roomId,
          size: { width: sinkW, depth: counterDepth },
          placement: {
            mode: 'relative_to',
            targetItemId: baseId,
            relation: mirror ? 'right' : 'left',
            gap: 0,
          },
        },
        {
          id: makeItemId(invocation, 'stove_cabinet'),
          assetId: 'kitchen_stove_cabinet',
          label: '灶台地柜',
          roomId: invocation.roomId,
          size: { width: stoveW, depth: counterDepth },
          placement: {
            mode: 'relative_to',
            targetItemId: baseId,
            relation: mirror ? 'left' : 'right',
            gap: 0,
          },
        },
        {
          id: makeItemId(invocation, 'range_hood'),
          assetId: 'range_hood',
          label: '抽油烟机',
          roomId: invocation.roomId,
          size: { width: stoveW },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: stoveCenterOffset,
          },
        },
        {
          id: makeItemId(invocation, 'wall_cabinet'),
          assetId: 'kitchen_wall_cabinet',
          label: '厨房吊柜',
          roomId: invocation.roomId,
          size: { width: wallCabinetWidth, depth: wallCabDepth },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: prepSpanCenter,
          },
        },
        {
          id: makeItemId(invocation, 'socket_counter_1'),
          assetId: 'socket_counter',
          label: '厨房台面插座 A',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: baseOffset - Math.round(baseW * 0.25) * dirSign,
          },
        },
        {
          id: makeItemId(invocation, 'socket_counter_2'),
          assetId: 'socket_counter',
          label: '厨房台面插座 B',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: baseOffset + Math.round(baseW * 0.25) * dirSign,
          },
        },
      ];
    },
  },

  {
    id: 'bathroom_compact',
    nameZh: '标准卫浴套组',
    nameEn: 'Compact Bathroom Suite',
    roomTypes: ['bathroom'],
    description:
      '沿主墙依次布局浴室柜(900)、镜柜、防溅盒插座与坐便器，若提供次墙则联动布局淋浴花洒。',
    defaultOptions: {
      vanityWidth: 900,
    },
    expand: (invocation, plan, standards) => {
      const mirror = Boolean(invocation.mirror);
      const mirrorSign = mirror ? -1 : 1;
      const wallSign = getWallTangentSign(invocation.primaryWallId, invocation.roomId, plan, standards);
      const dirSign = mirrorSign * wallSign;
      const vanityW = optNumber(invocation.options, 'vanityWidth', 900);
      const baseOffset = invocation.offsetAlongWall ?? 0;

      // 让 900mm 浴室柜 + 220mm 间隙 + 坐便器整体居中于主墙
      const vanityCenterOffset = baseOffset - 320 * dirSign;
      const vanityId = makeItemId(invocation, 'vanity');
      const socketOffset = vanityCenterOffset + (vanityW / 2 + 110) * dirSign;

      const items: ItemSpec[] = [
        {
          id: vanityId,
          assetId: 'bathroom_vanity',
          label: '浴室柜',
          roomId: invocation.roomId,
          size: { width: vanityW },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: vanityCenterOffset,
          },
        },
        {
          id: makeItemId(invocation, 'mirror_cabinet'),
          assetId: 'mirror_cabinet',
          label: '浴室镜柜',
          roomId: invocation.roomId,
          size: { width: vanityW },
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: vanityCenterOffset,
          },
        },
        {
          id: makeItemId(invocation, 'socket_splash'),
          assetId: 'socket_splash',
          label: '浴室防溅插座',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.primaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: socketOffset,
          },
        },
        {
          id: makeItemId(invocation, 'toilet'),
          assetId: 'toilet_standard',
          label: '坐便器',
          roomId: invocation.roomId,
          placement: {
            mode: 'relative_to',
            targetItemId: vanityId,
            relation: mirror ? 'left' : 'right',
            gap: 220,
          },
        },
      ];

      if (invocation.secondaryWallId) {
        const safeShowerOffset = getSafeSecondaryWallOffset(
          invocation.secondaryWallId,
          invocation.primaryWallId,
          invocation.roomId,
          plan,
          standards,
          400,
          750
        );
        items.push({
          id: makeItemId(invocation, 'shower_set'),
          assetId: 'shower_set',
          label: '淋浴花洒',
          roomId: invocation.roomId,
          placement: {
            mode: 'wall_attach',
            wallId: invocation.secondaryWallId,
            roomId: invocation.roomId,
            anchor: 'center',
            offsetAlongWall: safeShowerOffset,
          },
        });
      }

      return items;
    },
  },
];
