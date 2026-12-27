import { facingToRotationY, getOpeningDimensions, getPolygonCentroid, getWallGeometry } from '../core/placementSolver';
import { resolveStandards } from '../core/standards';
import type {
  AcDesignMode, Backdrop2dCalibration, FloorPlanSpec, ItemSpec, LightingDesignMode,
  OpeningSpec, ResidentialStandards, RoomSpec, RoomType, StandardsOverride, Vec2Mm, WallSpec, ZonePresetInvocation,
} from '../core/types';
import { clampLinearFixtureToRoomContour, findNearestWallMountPose } from '../smart/roomContourClamp';
import { resolveEeveeDeviceSpec, type EeveeSmartKind } from './deviceSpec';
import { compilePolylineLightStripSegments } from './polylineStripCompiler';

const WALL_SURFACE_SNAP_ASSETS = new Set([
  'switch_single', 'switch_double', 'switch_triple', 'switch_quad', 'smart_control_panel',
  'smart_panel_10', 'smart_panel_4', 'vrf_thermostat', 'smart_doorbell', 'smart_door_lock', 'wifi_ap_panel',
  'network_panel', 'socket_general', 'socket_bedside', 'socket_counter', 'socket_splash',
  'socket_ac', 'socket_usb', 'socket_double_panel', 'sensor_climate', 'sensor_contact',
  'wall_light_fixture', 'ev_charger_wallbox', 'smart_gateway', 'smart_generic_node',
]);

const LINEAR_CLAMP_ASSET_WIDTHS: Record<string, { defaultMm: number; minMm: number }> = {
  light_strip_bar: { defaultMm: 760, minMm: 240 },
  track_light_bar: { defaultMm: 900, minMm: 400 },
};

export interface EeveeSheetPayload {
  id: string; name: string; imageUrl?: string | null; width: number; height: number;
  x?: number; y?: number; mmPerUnit?: number | null; sourceWidth?: number; sourceHeight?: number;
  contentBox?: { x: number; y: number; width: number; height: number };
}

export interface EeveeAreaPayload {
  id: string; name: string; areaType: string; x: number; y: number; width: number; height: number;
  poly?: Array<[number, number]>;
}

export interface EeveePointPayload {
  id: string; code: string; deviceType: string;
  productId?: string | null; productName?: string | null; productModel?: string | null;
  brandName?: string | null; productImageUrl?: string | null; categoryName?: string | null;
  unitPrice?: number | null; quoteId?: string | null; quoteItemId?: string | null; quoteQty?: number | null;
  coverageRadiusMm?: number | null; coverageAngleDeg?: number | null; areaId?: string | null;
  cx?: number; cy?: number; rx?: number | null; ry?: number | null; angle?: number;
  stripPath?: Array<[number, number]>; stripLengthMm?: number | null;
  customData?: Record<string, unknown>;
}

export interface EeveeQuoteContext {
  hasQuote: boolean; quoteId?: string | null; quoteName?: string | null;
  isFinalized: boolean; lockDesignModes: boolean; lockReason?: string | null;
  derivedLightingMode: LightingDesignMode; derivedAcMode: AcDesignMode;
}

export interface EeveeTwin3dShell {
  backdrop2d?: Backdrop2dCalibration; walls: WallSpec[]; openings: OpeningSpec[];
  rooms?: RoomSpec[]; furniture?: ItemSpec[]; zones?: ZonePresetInvocation[];
  lightingDesignMode?: LightingDesignMode; acDesignMode?: AcDesignMode;
  standards?: StandardsOverride; itemColorOverrides?: Record<string, string>; entityBindings?: Record<string, string>;
}

export interface EeveeProjectTwinPayload {
  projectId: string; projectName: string; community?: string; platform?: string;
  sheet?: EeveeSheetPayload | null; areas?: EeveeAreaPayload[]; points?: EeveePointPayload[];
  quoteContext?: EeveeQuoteContext | null; shell: EeveeTwin3dShell;
}

export interface EeveeCompiledPointMeta {
  pointId: string; pointCode: string; deviceType: string; deviceLabel: string; categoryName?: string | null;
  roomId: string; roomName?: string | null; xMm: number; yMm: number;
  itemId?: string; itemIds?: string[]; stripLengthMm?: number | null; smartKind: EeveeSmartKind;
  boundOpeningId?: string | null; boundLockId?: string | null;
  productId?: string | null; productName?: string | null; productModel?: string | null;
  brandName?: string | null; productImageUrl?: string | null; unitPrice?: number | null;
  quoteId?: string | null; quoteItemId?: string | null; quoteQty?: number | null;
  coverageRadiusMm?: number | null; coverageAngleDeg?: number | null; angleRad?: number;
}

export interface CompiledEeveeProjectResult {
  plan: FloorPlanSpec;
  pointMetaByPointId: Record<string, EeveeCompiledPointMeta>;
  pointMetaByItemId: Record<string, EeveeCompiledPointMeta>;
  quoteContext: EeveeQuoteContext | null;
  summary: {
    totalPoints: number; projectedItemCount: number;
    inferredLightingMode: LightingDesignMode; inferredAcMode: AcDesignMode;
  };
}

const AREA_TYPE_MAP: Record<string, RoomType> = {
  garage: 'garage', pool: 'pool', swimming_pool: 'pool', terrace: 'terrace', porch: 'porch',
  laundry: 'laundry', utility: 'utility', closet: 'closet', entrance: 'entry', living: 'living',
  dining: 'dining', kitchen: 'kitchen', bathroom: 'bathroom', balcony: 'balcony',
  corridor: 'hallway', stairs: 'hallway', study: 'study', theater: 'study', leisure: 'study', kids: 'bedroom',
};

const ROOM_NAME_FALLBACKS: readonly [RegExp, RoomType][] = [
  [/\bpool\b|游泳池|泳池|piscina/i, 'pool'],
  [/车库|гараж|garage|parqueo|garaje|carport/i, 'garage'],
  [/露台|庭院|веранд|террас|terrace|veranda/i, 'terrace'],
  [/门廊|入户廊|крыльц|porch/i, 'porch'],
  [/洗衣|家政|постироч|laundry/i, 'laundry'],
  [/锅炉|设备间|机房|котельн|boiler|utility/i, 'utility'],
  [/衣帽间|储衣|гардероб|closet|wardrobe/i, 'closet'],
];

export function mapEeveeAreaTypeToRoomType(areaType: string, roomName = ''): RoomType {
  const lower = areaType.toLowerCase();
  if (lower === 'bedroom') return /主卧|套房|master/i.test(roomName) ? 'master_bedroom' : 'bedroom';
  if (AREA_TYPE_MAP[lower]) return AREA_TYPE_MAP[lower];
  const normalizedName = roomName.replace(/[_-]+/g, ' ');
  for (const [re, rt] of ROOM_NAME_FALLBACKS) {
    if (re.test(rt === 'pool' ? normalizedName : roomName)) return rt;
  }
  return 'living';
}

const WET_AREA_TYPES = new Set<RoomType>(['bathroom', 'kitchen', 'laundry']);

function computeWallBoundsMm(walls: WallSpec[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const w of walls) {
    for (const [x, y] of [w.start, w.end]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : { minX: 0, maxX: 10000, minY: 0, maxY: 8000 };
}

function buildBackdropFromPayload(
  sheet: EeveeSheetPayload | null | undefined,
  shellBackdrop: Backdrop2dCalibration | undefined,
  wallBoundsMm: { minX: number; maxX: number; minY: number; maxY: number }
): Backdrop2dCalibration | undefined {
  if (shellBackdrop) return shellBackdrop;
  if (!sheet?.imageUrl) return undefined;
  const sourceWidth = sheet.sourceWidth && sheet.sourceWidth > 0 ? sheet.sourceWidth : Math.max(1, Math.round(sheet.width));
  const sourceHeight = sheet.sourceHeight && sheet.sourceHeight > 0 ? sheet.sourceHeight : Math.max(1, Math.round(sheet.height));
  const cb = sheet.contentBox;
  const cropPx = cb && cb.width > 0 && cb.height > 0 ? {
    left: Math.round(cb.x * sourceWidth), top: Math.round(cb.y * sourceHeight),
    right: Math.round((cb.x + cb.width) * sourceWidth), bottom: Math.round((cb.y + cb.height) * sourceHeight),
  } : undefined;
  return { imageUrl: sheet.imageUrl, sourceWidth, sourceHeight, ...(cropPx ? { cropPx } : {}), wallBoundsMm };
}

function createSheetProjector(
  sheet: EeveeSheetPayload | null | undefined,
  backdrop: Backdrop2dCalibration | undefined,
  wallBoundsMm: { minX: number; maxX: number; minY: number; maxY: number }
) {
  const sheetX = sheet?.x ?? 0, sheetY = sheet?.y ?? 0;
  const sheetW = Math.max(1, sheet?.width ?? 1200), sheetH = Math.max(1, sheet?.height ?? 800);
  const spanXMm = Math.max(500, wallBoundsMm.maxX - wallBoundsMm.minX);
  const spanYMm = Math.max(500, wallBoundsMm.maxY - wallBoundsMm.minY);

  const projectRelativeXY = (rx: number, ry: number): Vec2Mm => {
    if (
      backdrop?.wallBoundsPx && backdrop.wallBoundsPx.east > backdrop.wallBoundsPx.west &&
      backdrop.wallBoundsPx.south > backdrop.wallBoundsPx.north && backdrop.sourceWidth > 0 && backdrop.sourceHeight > 0
    ) {
      const cropL = backdrop.cropPx?.left ?? 0, cropR = backdrop.cropPx?.right ?? backdrop.sourceWidth;
      const cropT = backdrop.cropPx?.top ?? 0, cropB = backdrop.cropPx?.bottom ?? backdrop.sourceHeight;
      const pxX = cropL + rx * (cropR - cropL), pxY = cropT + ry * (cropB - cropT);
      const wb = backdrop.wallBoundsPx, wbMm = backdrop.wallBoundsMm ?? wallBoundsMm;
      return [
        Math.round(wbMm.minX + ((pxX - wb.west) / (wb.east - wb.west)) * (wbMm.maxX - wbMm.minX)),
        Math.round(wbMm.minY + ((pxY - wb.north) / (wb.south - wb.north)) * (wbMm.maxY - wbMm.minY)),
      ];
    }
    return [Math.round(wallBoundsMm.minX + rx * spanXMm), Math.round(wallBoundsMm.minY + ry * spanYMm)];
  };

  const projectSceneXY = (x: number, y: number): Vec2Mm =>
    sheet?.mmPerUnit && sheet.mmPerUnit > 0 && !backdrop?.wallBoundsPx
      ? [Math.round(wallBoundsMm.minX + (x - sheetX) * sheet.mmPerUnit), Math.round(wallBoundsMm.minY + (y - sheetY) * sheet.mmPerUnit)]
      : projectRelativeXY((x - sheetX) / sheetW, (y - sheetY) / sheetH);

  return { projectSceneXY, projectRelativeXY };
}

function pointInPolygon(x: number, y: number, poly: Vec2Mm[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}

function distanceSqToPolygonBoundary(px: number, py: number, poly: Vec2Mm[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
    const t = lenSq <= 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const dSq = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
    if (dSq < best) best = dSq;
  }
  return best;
}

function findNearestRoomByPolygon(probePoints: Vec2Mm[], rooms: RoomSpec[]): RoomSpec | null {
  let bestRoom: RoomSpec | null = null, bestDistSq = Infinity;
  for (const room of rooms) {
    if (room.polygon.length < 3) continue;
    for (const [px, py] of probePoints) {
      const dSq = distanceSqToPolygonBoundary(px, py, room.polygon);
      if (dSq < bestDistSq) { bestDistSq = dSq; bestRoom = room; }
    }
  }
  return bestRoom;
}

const SMART_LOCK_ENTRY_BIND_MAX_DIST_MM = 1650;
const SMART_LOCK_INTERIOR_BIND_MAX_DIST_MM = 1150;
const OUTDOOR_LOCK_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'balcony', 'pool']);

interface SmartLockDoorMatch {
  opening: OpeningSpec;
  isEntryDoor: boolean;
  posX: number;
  posY: number;
  rotDeg: number;
}

function matchDoorOpeningForSmartLock(params: {
  xMm: number;
  yMm: number;
  room: RoomSpec | undefined;
  walls: WallSpec[];
  openings: OpeningSpec[];
  rooms: RoomSpec[];
  standards: ResidentialStandards;
  boundsCenter: Vec2Mm;
  usedOpeningIds: Set<string>;
}): SmartLockDoorMatch | null {
  const { xMm, yMm, room, walls, openings, rooms, standards, boundsCenter, usedOpeningIds } = params;
  if (!openings.length || !walls.length) return null;
  const wallById = new Map(walls.map((w) => [w.id, w]));

  const findBest = (targetType: 'entry_door' | 'interior_door', maxDistMm: number) => {
    let best: { opening: OpeningSpec; wall: WallSpec; dist: number; ox: number; oy: number } | null = null;
    for (const op of openings) {
      if (op.type !== targetType || usedOpeningIds.has(op.id)) continue;
      const wall = wallById.get(op.wallId);
      if (!wall) continue;
      const wg = getWallGeometry(wall, standards);
      const ox = wall.start[0] + wg.tx * op.offsetAlongWall;
      const oy = wall.start[1] + wg.ty * op.offsetAlongWall;
      const dist = Math.hypot(xMm - ox, yMm - oy);
      if (dist <= maxDistMm && (!best || dist < best.dist)) {
        best = { opening: op, wall, dist, ox, oy };
      }
    }
    return best;
  };

  const matched =
    findBest('entry_door', SMART_LOCK_ENTRY_BIND_MAX_DIST_MM) ??
    findBest('interior_door', SMART_LOCK_INTERIOR_BIND_MAX_DIST_MM);
  if (!matched) return null;

  const { opening, wall, ox, oy } = matched;
  const wg = getWallGeometry(wall, standards);
  const dim = getOpeningDimensions(opening, standards);
  const halfThick = wg.thickness * 0.5;

  const isIndoorRoomAt = (px: number, py: number) =>
    rooms.some((r) => r.polygon.length >= 3 && !OUTDOOR_LOCK_ROOM_TYPES.has(r.type) && pointInPolygon(px, py, r.polygon));

  const probeDist = halfThick + 80;
  const rightIndoor = isIndoorRoomAt(ox + wg.normalRight[0] * probeDist, oy + wg.normalRight[1] * probeDist);
  const leftIndoor = isIndoorRoomAt(ox + wg.normalLeft[0] * probeDist, oy + wg.normalLeft[1] * probeDist);

  let inwardNormal: Vec2Mm;
  if (wall.type === 'exterior' || rightIndoor !== leftIndoor) {
    if (rightIndoor !== leftIndoor) {
      inwardNormal = rightIndoor ? wg.normalRight : wg.normalLeft;
    } else {
      const dotCenter = (boundsCenter[0] - ox) * wg.normalRight[0] + (boundsCenter[1] - oy) * wg.normalRight[1];
      inwardNormal = dotCenter >= 0 ? wg.normalRight : wg.normalLeft;
    }
  } else {
    const dotPt = (xMm - ox) * wg.normalRight[0] + (yMm - oy) * wg.normalRight[1];
    if (Math.abs(dotPt) > 15) {
      inwardNormal = dotPt >= 0 ? wg.normalRight : wg.normalLeft;
    } else if (room && room.polygon.length >= 3) {
      const [rcx, rcy] = getPolygonCentroid(room.polygon);
      const dotRoom = (rcx - ox) * wg.normalRight[0] + (rcy - oy) * wg.normalRight[1];
      inwardNormal = dotRoom >= 0 ? wg.normalRight : wg.normalLeft;
    } else {
      const dotCenter = (boundsCenter[0] - ox) * wg.normalRight[0] + (boundsCenter[1] - oy) * wg.normalRight[1];
      inwardNormal = dotCenter >= 0 ? wg.normalRight : wg.normalLeft;
    }
  }

  const dirFromHinge: 1 | -1 = (opening.hingeAt ?? 'start') === 'start' ? 1 : -1;
  const rotDeg = Math.round((facingToRotationY(inwardNormal[0], inwardNormal[1]) * 180) / Math.PI);

  if (opening.type === 'entry_door') {
    // 锚定到真实入户门锁舌侧室内面（与 smartSecurityFx3D.ts 锁具锚点严格一致，且不重复渲染门体）
    const latchAlong = opening.offsetAlongWall + dirFromHinge * Math.max(120, dim.width * 0.34);
    const outOff = halfThick + 36;
    return {
      opening,
      isEntryDoor: true,
      posX: Math.round(wall.start[0] + wg.tx * latchAlong + inwardNormal[0] * outOff),
      posY: Math.round(wall.start[1] + wg.ty * latchAlong + inwardNormal[1] * outOff),
      rotDeg,
    };
  }

  // 室内门：紧凑智能门锁机身紧贴门洞锁舌侧门套外缘墙面，门体旋转开启时绝不悬空穿墙
  const margin = 56;
  const preferredJamb = opening.offsetAlongWall + dirFromHinge * (dim.width * 0.5 + 62);
  const altJamb = opening.offsetAlongWall - dirFromHinge * (dim.width * 0.5 + 62);
  let jambAlong = preferredJamb;
  if (jambAlong < margin || jambAlong > wg.length - margin) {
    if (altJamb >= margin && altJamb <= wg.length - margin) jambAlong = altJamb;
    else jambAlong = Math.max(margin, Math.min(wg.length - margin, jambAlong));
  }
  const flushOff = halfThick + 2;
  return {
    opening,
    isEntryDoor: false,
    posX: Math.round(wall.start[0] + wg.tx * jambAlong + inwardNormal[0] * flushOff),
    posY: Math.round(wall.start[1] + wg.ty * jambAlong + inwardNormal[1] * flushOff),
    rotDeg,
  };
}

export function compileEeveeProjectToFloorPlan(payload: EeveeProjectTwinPayload): CompiledEeveeProjectResult {
  const { shell, sheet } = payload;
  const points = payload.points ?? [];
  const wallBoundsMm = shell.backdrop2d?.wallBoundsMm ?? computeWallBoundsMm(shell.walls);
  const backdrop2d = buildBackdropFromPayload(sheet, shell.backdrop2d, wallBoundsMm);
  const projector = createSheetProjector(sheet, backdrop2d, wallBoundsMm);

  const rooms: RoomSpec[] = shell.rooms?.length
    ? shell.rooms
    : (payload.areas ?? []).map((area) => {
        const roomType = mapEeveeAreaTypeToRoomType(area.areaType, area.name);
        const polygon: Vec2Mm[] = area.poly && area.poly.length >= 3
          ? area.poly.map(([px, py]) => projector.projectSceneXY(px, py))
          : [
              projector.projectSceneXY(area.x, area.y),
              projector.projectSceneXY(area.x + area.width, area.y),
              projector.projectSceneXY(area.x + area.width, area.y + area.height),
              projector.projectSceneXY(area.x, area.y + area.height),
            ];
        return { id: area.id, name: area.name, type: roomType, polygon, isWetArea: WET_AREA_TYPES.has(roomType) };
      });

  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const standards = resolveStandards(shell.standards);
  const boundsCenter: Vec2Mm = [(wallBoundsMm.minX + wallBoundsMm.maxX) * 0.5, (wallBoundsMm.minY + wallBoundsMm.maxY) * 0.5];

  const hasNoMainLights = points.some((p) => resolveEeveeDeviceSpec(p.deviceType).lightingHint === 'no_main_light');
  const hasMainCeilingLights = points.some((p) => resolveEeveeDeviceSpec(p.deviceType).lightingHint === 'main_light');
  const fallbackLightingMode: LightingDesignMode = hasNoMainLights && !hasMainCeilingLights ? 'no_main_light' : 'main_light';
  const fallbackAcMode: AcDesignMode = points.some((p) => p.deviceType === 'vrf-controller') ? 'central' : shell.acDesignMode ?? 'central';

  const quoteContext = payload.quoteContext ?? null;
  const inferredLightingMode: LightingDesignMode = quoteContext?.isFinalized
    ? quoteContext.derivedLightingMode
    : shell.lightingDesignMode ?? quoteContext?.derivedLightingMode ?? fallbackLightingMode;
  const inferredAcMode: AcDesignMode = quoteContext?.isFinalized
    ? quoteContext.derivedAcMode
    : shell.acDesignMode ?? quoteContext?.derivedAcMode ?? fallbackAcMode;

  const items: ItemSpec[] = [...(shell.furniture ?? [])];
  const pointMetaByPointId: Record<string, EeveeCompiledPointMeta> = {};
  const pointMetaByItemId: Record<string, EeveeCompiledPointMeta> = {};
  const boundLockOpeningIds = new Set<string>();
  let projectedItemCount = 0;

  for (const pt of points) {
    const validStripPath = pt.deviceType === 'light-strip' && Array.isArray(pt.stripPath) && pt.stripPath.length >= 2
      ? pt.stripPath.filter((v): v is [number, number] => Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]))
      : [];
    const hasStripPath = validStripPath.length >= 2;
    const [xMm, yMm] = typeof pt.rx === 'number' && typeof pt.ry === 'number'
      ? projector.projectRelativeXY(pt.rx, pt.ry)
      : hasStripPath
        ? projector.projectRelativeXY(validStripPath[0][0], validStripPath[0][1])
        : projector.projectSceneXY(pt.cx ?? 0, pt.cy ?? 0);

    let roomId = pt.areaId && roomById.has(pt.areaId) ? pt.areaId : '';
    if (!roomId) {
      const hit = rooms.find((r) => r.polygon.length >= 3 && pointInPolygon(xMm, yMm, r.polygon));
      if (hit) roomId = hit.id;
      else if (hasStripPath) {
        const pathWorld = validStripPath.map(([vx, vy]) => projector.projectRelativeXY(vx, vy));
        const probePoints: Vec2Mm[] = [...pathWorld];
        for (let i = 0; i < pathWorld.length - 1; i++) {
          probePoints.push([(pathWorld[i][0] + pathWorld[i + 1][0]) * 0.5, (pathWorld[i][1] + pathWorld[i + 1][1]) * 0.5]);
        }
        const pathHit = rooms.find((r) => r.polygon.length >= 3 && probePoints.some(([px, py]) => pointInPolygon(px, py, r.polygon)));
        roomId = pathHit?.id ?? findNearestRoomByPolygon(probePoints, rooms)?.id ?? rooms[0]?.id ?? 'default_room';
      } else {
        roomId = findNearestRoomByPolygon([[xMm, yMm]], rooms)?.id ?? rooms[0]?.id ?? 'default_room';
      }
    }
    const room = roomById.get(roomId);
    const mapped = resolveEeveeDeviceSpec(pt.deviceType);
    const hasAngle = typeof pt.angle === 'number' && Number.isFinite(pt.angle);
    const meta: EeveeCompiledPointMeta = {
      pointId: pt.id, pointCode: pt.code, deviceType: pt.deviceType, deviceLabel: mapped.labelZh,
      categoryName: pt.categoryName ?? mapped.categoryName, roomId, roomName: room?.name ?? null, xMm, yMm,
      smartKind: mapped.smartKind, productId: pt.productId ?? null, productName: pt.productName ?? null,
      productModel: pt.productModel ?? null, brandName: pt.brandName ?? null, productImageUrl: pt.productImageUrl ?? null,
      unitPrice: pt.unitPrice ?? null, quoteId: pt.quoteId ?? quoteContext?.quoteId ?? null,
      quoteItemId: pt.quoteItemId ?? null, quoteQty: pt.quoteQty ?? null,
      coverageRadiusMm: pt.coverageRadiusMm ?? mapped.defaultCoverageRangeMm ?? null,
      coverageAngleDeg: pt.coverageAngleDeg ?? mapped.defaultCoverageFovDeg ?? null,
      angleRad: hasAngle ? pt.angle : undefined,
      ...(typeof pt.stripLengthMm === 'number' && Number.isFinite(pt.stripLengthMm) ? { stripLengthMm: pt.stripLengthMm } : {}),
    };

    const itemId = `eevee_pt_${pt.id}`;
    const assetId = room?.isWetArea && mapped.wetAssetId ? mapped.wetAssetId : mapped.assetId;
    const itemLabel = pt.productName ? `${pt.code} · ${pt.productName}` : `${pt.code} · ${mapped.labelZh}`;
    const baseParams: Record<string, number | string | boolean> = {
      eeveePointId: pt.id, eeveePointCode: pt.code, eeveeDeviceType: pt.deviceType, eeveeDeviceLabel: mapped.labelZh,
      ...(pt.productId ? { eeveeProductId: pt.productId } : {}),
      ...(hasAngle ? { eeveeAngleRad: pt.angle! } : {}),
    };

    if (hasStripPath && assetId === 'light_strip_bar') {
      const polylineCompiled = compilePolylineLightStripSegments({
        stripPath: validStripPath, projectRelativeXY: projector.projectRelativeXY,
        roomPolygon: room && room.polygon.length >= 3 ? room.polygon : undefined,
      });
      if (polylineCompiled && polylineCompiled.segments.length > 0) {
        const roomCeilMm = room?.ceilingHeight ?? (room?.isWetArea ? standards.architecture.wetAreaCeilingHeight : standards.architecture.ceilingHeight);
        const stripElevationMm = mapped.elevationMm !== undefined ? Math.min(mapped.elevationMm, roomCeilMm - 120) : undefined;
        const resolvedLengthMm = typeof pt.stripLengthMm === 'number' && Number.isFinite(pt.stripLengthMm) && pt.stripLengthMm > 0
          ? Math.round(pt.stripLengthMm) : polylineCompiled.totalLengthMm;
        const segIds: string[] = [];
        meta.xMm = polylineCompiled.boundsCenterMm[0]; meta.yMm = polylineCompiled.boundsCenterMm[1];
        meta.itemId = itemId; meta.stripLengthMm = resolvedLengthMm;

        polylineCompiled.segments.forEach((seg, segIdx) => {
          const segItemId = segIdx === 0 ? itemId : `${itemId}__seg${segIdx}`;
          segIds.push(segItemId);
          items.push({
            id: segItemId, assetId, label: itemLabel, roomId, size: { width: seg.lengthMm },
            placement: {
              mode: 'world', position: [seg.cxMm, seg.cyMm], rotationDeg: seg.rotationDeg,
              ...(stripElevationMm !== undefined ? { elevation: stripElevationMm } : {}),
            },
            params: {
              ...baseParams, eeveeStripPrimaryItemId: itemId, eeveeStripSegmentIndex: segIdx,
              eeveeStripSegmentCount: polylineCompiled.segments.length, eeveeStripLengthMm: resolvedLengthMm,
            },
          });
          pointMetaByItemId[segItemId] = meta;
        });
        meta.itemIds = segIds;
        projectedItemCount += 1;
        pointMetaByPointId[pt.id] = meta;
        continue;
      }
    }

    const hasExplicitNonZeroAngle = hasAngle && Math.abs(pt.angle!) >= 1e-3;
    let rotDeg = hasAngle ? Math.round((-pt.angle! * 180) / Math.PI) : 0;
    let posX = xMm, posY = yMm;
    let clampedSize: ItemSpec['size'] | undefined;
    let lockBindParams: Record<string, string | boolean> | undefined;

    if (assetId === 'smart_door_lock') {
      const doorMatch = matchDoorOpeningForSmartLock({
        xMm: posX, yMm: posY, room, walls: shell.walls, openings: shell.openings,
        rooms, standards, boundsCenter, usedOpeningIds: boundLockOpeningIds,
      });
      if (doorMatch) {
        boundLockOpeningIds.add(doorMatch.opening.id);
        posX = doorMatch.posX;
        posY = doorMatch.posY;
        rotDeg = doorMatch.rotDeg;
        const boundLockId = `lock_${doorMatch.opening.id}`;
        meta.boundOpeningId = doorMatch.opening.id;
        meta.boundLockId = boundLockId;
        lockBindParams = {
          eeveeBoundOpeningId: doorMatch.opening.id,
          eeveeBoundLockId: boundLockId,
          ...(doorMatch.isEntryDoor ? { eeveeBoundToEntryDoor: true } : {}),
        };
      } else {
        const standaloneLockId = `lock_${itemId}`;
        meta.boundOpeningId = null;
        meta.boundLockId = standaloneLockId;
        lockBindParams = { eeveeBoundLockId: standaloneLockId };
      }
    }

    if (!lockBindParams?.eeveeBoundOpeningId && WALL_SURFACE_SNAP_ASSETS.has(assetId) && shell.walls.length > 0) {
      const wallMount = findNearestWallMountPose({ xMm: posX, yMm: posY, room, walls: shell.walls, standards, boundsCenter, maxDistMm: 420 });
      if (wallMount) {
        if (!hasExplicitNonZeroAngle) rotDeg = Math.round((wallMount.rotationRad * 180) / Math.PI);
        if (wallMount.distMm <= wallMount.halfThicknessMm + 12 || (!hasExplicitNonZeroAngle && wallMount.distMm <= 260)) {
          posX = Math.round(wallMount.surfacePoint[0]); posY = Math.round(wallMount.surfacePoint[1]);
        }
      }
    }

    const linearSpec = LINEAR_CLAMP_ASSET_WIDTHS[assetId];
    if (linearSpec && room && room.polygon.length >= 3) {
      const rotRad = (rotDeg * Math.PI) / 180;
      const clampOpts = { endClearanceMm: 110, minLengthMm: linearSpec.minMm };
      let clamped = clampLinearFixtureToRoomContour(posX, posY, linearSpec.defaultMm, rotRad, room.polygon, clampOpts);
      if (!clamped.inside) {
        const [rcx, rcy] = getPolygonCentroid(room.polygon);
        for (const alpha of [0.25, 0.5, 0.75, 1.0]) {
          const attempt = clampLinearFixtureToRoomContour(posX + (rcx - posX) * alpha, posY + (rcy - posY) * alpha, linearSpec.defaultMm, rotRad, room.polygon, clampOpts);
          if (attempt.inside) { clamped = attempt; break; }
        }
      }
      if (clamped.inside) {
        posX = Math.round(clamped.cxMm); posY = Math.round(clamped.cyMm);
        if (clamped.lengthMm < linearSpec.defaultMm - 10) clampedSize = { width: Math.round(clamped.lengthMm) };
      }
    }

    meta.xMm = posX; meta.yMm = posY; meta.itemId = itemId; meta.itemIds = [itemId];
    items.push({
      id: itemId, assetId, label: itemLabel, roomId, ...(clampedSize ? { size: clampedSize } : {}),
      placement: { mode: 'world', position: [posX, posY], rotationDeg: rotDeg, ...(mapped.elevationMm !== undefined ? { elevation: mapped.elevationMm } : {}) },
      params: {
        ...baseParams,
        ...(lockBindParams ?? {}),
        ...(meta.coverageRadiusMm ? { eeveeCoverageRadiusMm: meta.coverageRadiusMm } : {}),
        ...(meta.coverageAngleDeg ? { eeveeCoverageAngleDeg: meta.coverageAngleDeg } : {}),
        ...(mapped.isWifiSource ? { eeveeWifiSource: true } : {}),
      },
    });
    pointMetaByItemId[itemId] = meta;
    pointMetaByPointId[pt.id] = meta;
    projectedItemCount += 1;
  }

  return {
    plan: {
      meta: {
        id: `eevee_${payload.projectId}`, name: payload.projectName,
        description: [payload.community, payload.platform].filter(Boolean).join(' · ') || undefined,
        unit: 'mm', lightingDesignMode: inferredLightingMode, acDesignMode: inferredAcMode,
        ...(backdrop2d ? { backdrop2d } : {}), ...(shell.standards ? { standards: shell.standards } : {}),
      },
      walls: shell.walls, openings: shell.openings, rooms,
      ...(shell.zones?.length ? { zones: shell.zones } : {}), items,
    },
    pointMetaByPointId, pointMetaByItemId, quoteContext,
    summary: { totalPoints: points.length, projectedItemCount, inferredLightingMode, inferredAcMode },
  };
}
