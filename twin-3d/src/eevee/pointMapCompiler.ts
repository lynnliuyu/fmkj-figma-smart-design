import { getPolygonCentroid } from '../core/placementSolver';
import { resolveStandards } from '../core/standards';
import type {
  AcDesignMode,
  Backdrop2dCalibration,
  FloorPlanSpec,
  ItemSpec,
  LightingDesignMode,
  OpeningSpec,
  RoomSpec,
  RoomType,
  StandardsOverride,
  Vec2Mm,
  WallSpec,
  ZonePresetInvocation,
} from '../core/types';
import {
  clampLinearFixtureToRoomContour,
  findNearestWallMountPose,
} from '../smart/roomContourClamp';

import { resolveEeveeDeviceSpec, type EeveeSmartKind } from './deviceSpec';
import { compilePolylineLightStripSegments } from './polylineStripCompiler';

const WALL_SURFACE_SNAP_ASSETS = new Set<string>([
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'smart_control_panel',
  'smart_panel_10',
  'smart_panel_4',
  'vrf_thermostat',
  'smart_doorbell',
  'wifi_ap_panel',
  'network_panel',
  'socket_general',
  'socket_bedside',
  'socket_counter',
  'socket_splash',
  'socket_ac',
  'socket_usb',
  'socket_double_panel',
  'sensor_climate',
  'sensor_contact',
  'wall_light_fixture',
  'ev_charger_wallbox',
  'smart_gateway',
  'smart_generic_node',
]);

const LINEAR_CLAMP_ASSET_WIDTHS: Record<string, { defaultMm: number; minMm: number }> = {
  light_strip_bar: { defaultMm: 760, minMm: 240 },
  track_light_bar: { defaultMm: 900, minMm: 400 },
};

/**
 * Eevee 点位图图纸描述（字段口径与 Eevee `src/lib/point-scene.ts` 的 `SheetInfo` / `SheetObj` 一致）
 */
export interface EeveeSheetPayload {
  id: string;
  name: string;
  imageUrl?: string | null;
  width: number;
  height: number;
  x?: number;
  y?: number;
  /** 每场景单位代表的真实毫米数（来自 Eevee SheetObj.mmPerUnit） */
  mmPerUnit?: number | null;
  /** 原图原始像素宽高及内容裁剪框（来自 Eevee SheetSourceGeometry） */
  sourceWidth?: number;
  sourceHeight?: number;
  contentBox?: { x: number; y: number; width: number; height: number };
}

/**
 * Eevee 房间区域描述（字段口径与 Eevee `src/lib/point-scene.ts` 的 `AreaInfo` 一致）
 */
export interface EeveeAreaPayload {
  id: string;
  name: string;
  areaType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 场景坐标多边形顶点；省略时退化为矩形外接框 */
  poly?: Array<[number, number]>;
}

/**
 * Eevee 设备点位描述（字段口径与 Eevee `src/lib/point-scene.ts` 的 `PointInfo` + 产品库信息一致）
 * 严格遵循：点位图是智能设备与报价型号的唯一数据源；墙体/门窗/家具不关联真实商品。
 */
export interface EeveePointPayload {
  id: string;
  code: string;
  /** 对应 Eevee `src/lib/device-types.ts` 固定字典值（如 switch-2 / downlight / light-strip / curtain-track / vrf-controller 等） */
  deviceType: string;
  productId?: string | null;
  productName?: string | null;
  /** 报价单 / 产品库匹配的真实型号（SKU） */
  productModel?: string | null;
  brandName?: string | null;
  /** 报价单 / 产品库商品图 URL */
  productImageUrl?: string | null;
  /** 中文设备品类名称 */
  categoryName?: string | null;
  unitPrice?: number | null;
  /** 匹配的当前有效报价单上下文与数量 */
  quoteId?: string | null;
  quoteItemId?: string | null;
  quoteQty?: number | null;
  /** 可选覆盖半径（mm）与角度（度），来自 Eevee 点位覆盖编辑 */
  coverageRadiusMm?: number | null;
  coverageAngleDeg?: number | null;
  areaId?: string | null;
  /** 场景坐标中心 */
  cx?: number;
  cy?: number;
  /** 相对图纸比例坐标（0~1） */
  rx?: number | null;
  ry?: number | null;
  /** 图标旋转弧度 */
  angle?: number;
  /** 仅线性/折线灯带可选：相对底图 0~1 归一化折点数组（>=2 点，支持直线/L型/U型） */
  stripPath?: Array<[number, number]>;
  /** 可选：标定图纸时的真实总长度（mm） */
  stripLengthMm?: number | null;
  customData?: Record<string, unknown>;
}

/** 报价阶段与方案锁定上下文（用于有主灯/无主灯、中央空调/挂机空调阶段性控制） */
export interface EeveeQuoteContext {
  hasQuote: boolean;
  quoteId?: string | null;
  quoteName?: string | null;
  isFinalized: boolean;
  lockDesignModes: boolean;
  lockReason?: string | null;
  derivedLightingMode: LightingDesignMode;
  derivedAcMode: AcDesignMode;
}

/**
 * 存于 Eevee `Projects.twin3d` 的纯空间 3D 建筑与氛围软装壳：
 * - 墙体、门窗、家具仅作空间形态与光影呈现，不绑定 Eevee 真实商品库；
 * - 智能点位不在此处重复存储，渲染时始终由 Eevee `pointMap` 实时投影合并。
 */
export interface EeveeTwin3dShell {
  backdrop2d?: Backdrop2dCalibration;
  walls: WallSpec[];
  openings: OpeningSpec[];
  /** 可选自定义房间列表；省略时自动从 Eevee `areas` 转换 */
  rooms?: RoomSpec[];
  /** 纯白模软装家具（床、沙发、餐桌、玻璃展柜、厨卫柜等，不关联商品 SKU） */
  furniture?: ItemSpec[];
  /** 可选参数化软装套组 */
  zones?: ZonePresetInvocation[];
  lightingDesignMode?: LightingDesignMode;
  acDesignMode?: AcDesignMode;
  standards?: StandardsOverride;
  itemColorOverrides?: Record<string, string>;
  /** 现场 HA 实体绑定映射（供桌面端实景控屏使用） */
  entityBindings?: Record<string, string>;
}

/** Eevee 宿主下发给 3D 孪生引擎的完整项目载荷 */
export interface EeveeProjectTwinPayload {
  projectId: string;
  projectName: string;
  community?: string;
  platform?: string;
  sheet?: EeveeSheetPayload | null;
  areas?: EeveeAreaPayload[];
  points?: EeveePointPayload[];
  quoteContext?: EeveeQuoteContext | null;
  shell: EeveeTwin3dShell;
}

/** 投影到 3D 空间后的真实 Eevee 点位元数据（供 3D 选中联动、高亮与商品信息展示） */
export interface EeveeCompiledPointMeta {
  pointId: string;
  pointCode: string;
  deviceType: string;
  /** 中文设备类型名（用于前端可读展示） */
  deviceLabel: string;
  categoryName?: string | null;
  roomId: string;
  roomName?: string | null;
  xMm: number;
  yMm: number;
  /** 若映射为 3D ItemSpec，此处记录对应 item.id（多段折线灯带为主段 ID） */
  itemId?: string;
  /** 多段折线灯带拆出的全部 3D ItemSpec ID（含主段与所有后续拐段） */
  itemIds?: string[];
  /** 可选：标定图纸时的真实总长度或编译后有效总长度（mm） */
  stripLengthMm?: number | null;
  /** 对应的智能域分类 */
  smartKind: EeveeSmartKind;
  productId?: string | null;
  productName?: string | null;
  productModel?: string | null;
  brandName?: string | null;
  productImageUrl?: string | null;
  unitPrice?: number | null;
  quoteId?: string | null;
  quoteItemId?: string | null;
  quoteQty?: number | null;
  coverageRadiusMm?: number | null;
  coverageAngleDeg?: number | null;
  angleRad?: number;
}

export interface CompiledEeveeProjectResult {
  plan: FloorPlanSpec;
  /** 按 Eevee pointId 索引的 3D 点位元数据 */
  pointMetaByPointId: Record<string, EeveeCompiledPointMeta>;
  /** 按 3D itemId 索引的 Eevee 点位元数据（仅真实点位有记录，纯展示家具不在其中） */
  pointMetaByItemId: Record<string, EeveeCompiledPointMeta>;
  quoteContext: EeveeQuoteContext | null;
  /** 从点位图统计与推断出的摘要信息 */
  summary: {
    totalPoints: number;
    projectedItemCount: number;
    inferredLightingMode: LightingDesignMode;
    inferredAcMode: AcDesignMode;
  };
}

/** 将 Eevee `src/lib/area-types.ts` 区域类型映射到 3D 引擎 RoomType（含别墅 6 新房型及俄/中关键词兜底） */
export function mapEeveeAreaTypeToRoomType(areaType: string, roomName = ''): RoomType {
  const lower = areaType.toLowerCase();
  if (lower === 'garage') return 'garage';
  if (lower === 'pool' || lower === 'swimming_pool') return 'pool';
  if (lower === 'terrace') return 'terrace';
  if (lower === 'porch') return 'porch';
  if (lower === 'laundry') return 'laundry';
  if (lower === 'utility') return 'utility';
  if (lower === 'closet') return 'closet';
  if (lower === 'entrance') return 'entry';
  if (lower === 'living') return 'living';
  if (lower === 'dining') return 'dining';
  if (lower === 'kitchen') return 'kitchen';
  if (lower === 'bathroom') return 'bathroom';
  if (lower === 'balcony') return 'balcony';
  if (lower === 'corridor' || lower === 'stairs') return 'hallway';
  if (lower === 'study' || lower === 'theater' || lower === 'leisure') return 'study';
  if (lower === 'bedroom') {
    return /主卧|套房|master/i.test(roomName) ? 'master_bedroom' : 'bedroom';
  }
  if (lower === 'kids') return 'bedroom';
  // 多语种房名兜底（兼容西/俄/英/中文别墅平面图）
  if (/\bpool\b|游泳池|泳池|piscina/i.test(roomName.replace(/[_-]+/g, ' '))) return 'pool';
  if (/车库|гараж|garage|parqueo|garaje|carport/i.test(roomName)) return 'garage';
  if (/露台|庭院|веранд|террас|terrace|veranda/i.test(roomName)) return 'terrace';
  if (/门廊|入户廊|крыльц|porch/i.test(roomName)) return 'porch';
  if (/洗衣|家政|постироч|laundry/i.test(roomName)) return 'laundry';
  if (/锅炉|设备间|机房|котельн|boiler|utility/i.test(roomName)) return 'utility';
  if (/衣帽间|储衣|гардероб|closet|wardrobe/i.test(roomName)) return 'closet';
  return 'living';
}

const WET_AREA_TYPES = new Set<RoomType>(['bathroom', 'kitchen', 'laundry']);

function computeWallBoundsMm(walls: WallSpec[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    for (const [x, y] of [w.start, w.end]) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 10000, minY: 0, maxY: 8000 };
  }
  return { minX, maxX, minY, maxY };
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
  const cropPx =
    cb && cb.width > 0 && cb.height > 0
      ? {
          left: Math.round(cb.x * sourceWidth),
          top: Math.round(cb.y * sourceHeight),
          right: Math.round((cb.x + cb.width) * sourceWidth),
          bottom: Math.round((cb.y + cb.height) * sourceHeight),
        }
      : undefined;

  return {
    imageUrl: sheet.imageUrl,
    sourceWidth,
    sourceHeight,
    ...(cropPx ? { cropPx } : {}),
    wallBoundsMm,
  };
}

interface SheetProjector {
  projectSceneXY: (x: number, y: number) => Vec2Mm;
  projectRelativeXY: (rx: number, ry: number) => Vec2Mm;
}

function createSheetProjector(
  sheet: EeveeSheetPayload | null | undefined,
  backdrop: Backdrop2dCalibration | undefined,
  wallBoundsMm: { minX: number; maxX: number; minY: number; maxY: number }
): SheetProjector {
  const sheetX = sheet?.x ?? 0;
  const sheetY = sheet?.y ?? 0;
  const sheetW = Math.max(1, sheet?.width ?? 1200);
  const sheetH = Math.max(1, sheet?.height ?? 800);
  const spanXMm = Math.max(500, wallBoundsMm.maxX - wallBoundsMm.minX);
  const spanYMm = Math.max(500, wallBoundsMm.maxY - wallBoundsMm.minY);

  const projectRelativeXY = (rx: number, ry: number): Vec2Mm => {
    // 优先采用与 2D 底图一致的外墙轴线像素标定，保证点位与 2D 图纸/3D 墙体 1:1 重合
    if (
      backdrop?.wallBoundsPx &&
      backdrop.wallBoundsPx.east > backdrop.wallBoundsPx.west &&
      backdrop.wallBoundsPx.south > backdrop.wallBoundsPx.north &&
      backdrop.sourceWidth > 0 &&
      backdrop.sourceHeight > 0
    ) {
      const cropL = backdrop.cropPx?.left ?? 0;
      const cropR = backdrop.cropPx?.right ?? backdrop.sourceWidth;
      const cropT = backdrop.cropPx?.top ?? 0;
      const cropB = backdrop.cropPx?.bottom ?? backdrop.sourceHeight;
      const pxX = cropL + rx * (cropR - cropL);
      const pxY = cropT + ry * (cropB - cropT);
      const wb = backdrop.wallBoundsPx;
      const wbMm = backdrop.wallBoundsMm ?? wallBoundsMm;
      const mmX = wbMm.minX + ((pxX - wb.west) / (wb.east - wb.west)) * (wbMm.maxX - wbMm.minX);
      const mmY = wbMm.minY + ((pxY - wb.north) / (wb.south - wb.north)) * (wbMm.maxY - wbMm.minY);
      return [Math.round(mmX), Math.round(mmY)];
    }

    return [
      Math.round(wallBoundsMm.minX + rx * spanXMm),
      Math.round(wallBoundsMm.minY + ry * spanYMm),
    ];
  };

  const projectSceneXY = (x: number, y: number): Vec2Mm => {
    if (sheet?.mmPerUnit && sheet.mmPerUnit > 0 && !backdrop?.wallBoundsPx) {
      return [
        Math.round(wallBoundsMm.minX + (x - sheetX) * sheet.mmPerUnit),
        Math.round(wallBoundsMm.minY + (y - sheetY) * sheet.mmPerUnit),
      ];
    }
    const rx = (x - sheetX) / sheetW;
    const ry = (y - sheetY) / sheetH;
    return projectRelativeXY(rx, ry);
  };

  return { projectSceneXY, projectRelativeXY };
}

function classifyEeveeDeviceType(deviceType: string) {
  return resolveEeveeDeviceSpec(deviceType);
}

function pointInPolygon(x: number, y: number, poly: Vec2Mm[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distanceSqPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function distanceSqToPolygonBoundary(px: number, py: number, poly: Vec2Mm[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const dSq = distanceSqPointToSegment(px, py, ax, ay, bx, by);
    if (dSq < best) best = dSq;
  }
  return best;
}

function findNearestRoomByPolygon(probePoints: Vec2Mm[], rooms: RoomSpec[]): RoomSpec | null {
  let bestRoom: RoomSpec | null = null;
  let bestDistSq = Infinity;
  for (const room of rooms) {
    if (room.polygon.length < 3) continue;
    for (const [px, py] of probePoints) {
      const dSq = distanceSqToPolygonBoundary(px, py, room.polygon);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestRoom = room;
      }
    }
  }
  return bestRoom;
}

/**
 * 将 Eevee 真实项目（Sheet 底图 + Area 房间 + PointMap 真实设备点位）与纯空间 3D 壳（墙/门窗/软装白模）
 * 合并编译为 3D 引擎可渲染的标准 FloorPlanSpec。
 *
 * 原则：
 * 1. 墙体、门窗、家具不匹配真实商品，仅负责空间形态与氛围；
 * 2. 所有真实设备点位由 Eevee `points` 单源驱动，保留 `pointId / code / deviceType / productId` 供双向联动。
 */
export function compileEeveeProjectToFloorPlan(
  payload: EeveeProjectTwinPayload
): CompiledEeveeProjectResult {
  const { shell, sheet } = payload;
  const points = payload.points ?? [];
  const wallBoundsMm = shell.backdrop2d?.wallBoundsMm ?? computeWallBoundsMm(shell.walls);
  const backdrop2d = buildBackdropFromPayload(sheet, shell.backdrop2d, wallBoundsMm);
  const projector = createSheetProjector(sheet, backdrop2d, wallBoundsMm);

  // 1. 房间列表：优先使用 shell.rooms，缺省时直接从 Eevee areas 多边形转换
  const rooms: RoomSpec[] =
    shell.rooms && shell.rooms.length > 0
      ? shell.rooms
      : (payload.areas ?? []).map((area) => {
          const roomType = mapEeveeAreaTypeToRoomType(area.areaType, area.name);
          const polygon: Vec2Mm[] =
            area.poly && area.poly.length >= 3
              ? area.poly.map(([px, py]) => projector.projectSceneXY(px, py))
              : [
                  projector.projectSceneXY(area.x, area.y),
                  projector.projectSceneXY(area.x + area.width, area.y),
                  projector.projectSceneXY(area.x + area.width, area.y + area.height),
                  projector.projectSceneXY(area.x, area.y + area.height),
                ];
          return {
            id: area.id,
            name: area.name,
            type: roomType,
            polygon,
            isWetArea: WET_AREA_TYPES.has(roomType),
          };
        });

  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const standards = resolveStandards(shell.standards);
  const boundsCenter: Vec2Mm = [
    (wallBoundsMm.minX + wallBoundsMm.maxX) * 0.5,
    (wallBoundsMm.minY + wallBoundsMm.maxY) * 0.5,
  ];

  // 2. 根据 Eevee 真实点位与报价阶段推导照明/空调设计方案（定稿报价阶段强制以报价结论为准）
  const hasNoMainLights = points.some((p) => {
    const spec = classifyEeveeDeviceType(p.deviceType);
    return spec.lightingHint === 'no_main_light';
  });
  const hasMainCeilingLights = points.some((p) => {
    const spec = classifyEeveeDeviceType(p.deviceType);
    return spec.lightingHint === 'main_light';
  });
  const hasVrf = points.some((p) => p.deviceType === 'vrf-controller');

  const fallbackLightingMode: LightingDesignMode =
    hasNoMainLights && !hasMainCeilingLights ? 'no_main_light' : 'main_light';
  const fallbackAcMode: AcDesignMode = hasVrf ? 'central' : shell.acDesignMode ?? 'central';

  const quoteContext = payload.quoteContext ?? null;
  const inferredLightingMode: LightingDesignMode = quoteContext?.isFinalized
    ? quoteContext.derivedLightingMode
    : shell.lightingDesignMode ?? quoteContext?.derivedLightingMode ?? fallbackLightingMode;
  const inferredAcMode: AcDesignMode = quoteContext?.isFinalized
    ? quoteContext.derivedAcMode
    : shell.acDesignMode ?? quoteContext?.derivedAcMode ?? fallbackAcMode;

  // 3. 保留纯展示软装家具（不绑定真实商品）+ 投影全量 34 类真实 Eevee 设备点位
  const items: ItemSpec[] = [...(shell.furniture ?? [])];
  const pointMetaByPointId: Record<string, EeveeCompiledPointMeta> = {};
  const pointMetaByItemId: Record<string, EeveeCompiledPointMeta> = {};
  let projectedItemCount = 0;

  for (const pt of points) {
    const validStripPath =
      pt.deviceType === 'light-strip' && Array.isArray(pt.stripPath) && pt.stripPath.length >= 2
        ? pt.stripPath.filter(
            (v): v is [number, number] =>
              Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1])
          )
        : [];
    const hasStripPath = validStripPath.length >= 2;

    const [xMm, yMm] =
      typeof pt.rx === 'number' && typeof pt.ry === 'number'
        ? projector.projectRelativeXY(pt.rx, pt.ry)
        : hasStripPath
          ? projector.projectRelativeXY(validStripPath[0][0], validStripPath[0][1])
          : projector.projectSceneXY(pt.cx ?? 0, pt.cy ?? 0);

    // 房间归属：优先直连已绑定的 Eevee areaId；未命中时按真实 3D 房间多边形包含与最近邻轮廓兜底（折线灯带同步探测全部折点与首段中点）
    let roomId = pt.areaId && roomById.has(pt.areaId) ? pt.areaId : '';
    if (!roomId) {
      const hit = rooms.find((r) => r.polygon.length >= 3 && pointInPolygon(xMm, yMm, r.polygon));
      if (hit) {
        roomId = hit.id;
      } else if (hasStripPath) {
        const pathWorld = validStripPath.map(([vx, vy]) => projector.projectRelativeXY(vx, vy));
        const probePoints: Vec2Mm[] = [...pathWorld];
        for (let i = 0; i < pathWorld.length - 1; i++) {
          probePoints.push([
            (pathWorld[i][0] + pathWorld[i + 1][0]) * 0.5,
            (pathWorld[i][1] + pathWorld[i + 1][1]) * 0.5,
          ]);
        }
        const pathHit = rooms.find(
          (r) => r.polygon.length >= 3 && probePoints.some(([px, py]) => pointInPolygon(px, py, r.polygon))
        );
        roomId =
          pathHit?.id ??
          findNearestRoomByPolygon(probePoints, rooms)?.id ??
          rooms[0]?.id ??
          'default_room';
      } else {
        roomId =
          findNearestRoomByPolygon([[xMm, yMm]], rooms)?.id ??
          rooms[0]?.id ??
          'default_room';
      }
    }
    const room = roomById.get(roomId);

    const mapped = classifyEeveeDeviceType(pt.deviceType);
    const hasAngle = typeof pt.angle === 'number' && Number.isFinite(pt.angle);
    const meta: EeveeCompiledPointMeta = {
      pointId: pt.id,
      pointCode: pt.code,
      deviceType: pt.deviceType,
      deviceLabel: mapped.labelZh,
      categoryName: pt.categoryName ?? mapped.categoryName,
      roomId,
      roomName: room?.name ?? null,
      xMm,
      yMm,
      smartKind: mapped.smartKind,
      productId: pt.productId ?? null,
      productName: pt.productName ?? null,
      productModel: pt.productModel ?? null,
      brandName: pt.brandName ?? null,
      productImageUrl: pt.productImageUrl ?? null,
      unitPrice: pt.unitPrice ?? null,
      quoteId: pt.quoteId ?? quoteContext?.quoteId ?? null,
      quoteItemId: pt.quoteItemId ?? null,
      quoteQty: pt.quoteQty ?? null,
      coverageRadiusMm: pt.coverageRadiusMm ?? mapped.defaultCoverageRangeMm ?? null,
      coverageAngleDeg: pt.coverageAngleDeg ?? mapped.defaultCoverageFovDeg ?? null,
      angleRad: hasAngle ? pt.angle : undefined,
      ...(typeof pt.stripLengthMm === 'number' && Number.isFinite(pt.stripLengthMm)
        ? { stripLengthMm: pt.stripLengthMm }
        : {}),
    };

    const itemId = `eevee_pt_${pt.id}`;
    const assetId =
      room?.isWetArea && mapped.wetAssetId ? mapped.wetAssetId : mapped.assetId;
    const itemLabel = pt.productName ? `${pt.code} · ${pt.productName}` : `${pt.code} · ${mapped.labelZh}`;

    // 多段折线灯带（light-strip + stripPath >= 2 折点）：逐段编译为连续 light_strip_bar 并严格钳制在房间轮廓内
    if (hasStripPath && assetId === 'light_strip_bar') {
      const polylineCompiled = compilePolylineLightStripSegments({
        stripPath: validStripPath,
        projectRelativeXY: projector.projectRelativeXY,
        roomPolygon: room && room.polygon.length >= 3 ? room.polygon : undefined,
      });

      if (polylineCompiled && polylineCompiled.segments.length > 0) {
        const roomCeilMm =
          room?.ceilingHeight ??
          (room?.isWetArea ? standards.architecture.wetAreaCeilingHeight : standards.architecture.ceilingHeight);
        const stripElevationMm =
          mapped.elevationMm !== undefined ? Math.min(mapped.elevationMm, roomCeilMm - 120) : undefined;
        const resolvedLengthMm =
          typeof pt.stripLengthMm === 'number' && Number.isFinite(pt.stripLengthMm) && pt.stripLengthMm > 0
            ? Math.round(pt.stripLengthMm)
            : polylineCompiled.totalLengthMm;
        const segIds: string[] = [];

        meta.xMm = polylineCompiled.boundsCenterMm[0];
        meta.yMm = polylineCompiled.boundsCenterMm[1];
        meta.itemId = itemId;
        meta.stripLengthMm = resolvedLengthMm;

        polylineCompiled.segments.forEach((seg, segIdx) => {
          const segItemId = segIdx === 0 ? itemId : `${itemId}__seg${segIdx}`;
          segIds.push(segItemId);
          items.push({
            id: segItemId,
            assetId,
            label: itemLabel,
            roomId,
            size: { width: seg.lengthMm },
            placement: {
              mode: 'world',
              position: [seg.cxMm, seg.cyMm],
              rotationDeg: seg.rotationDeg,
              ...(stripElevationMm !== undefined ? { elevation: stripElevationMm } : {}),
            },
            params: {
              eeveePointId: pt.id,
              eeveePointCode: pt.code,
              eeveeDeviceType: pt.deviceType,
              eeveeDeviceLabel: mapped.labelZh,
              ...(pt.productId ? { eeveeProductId: pt.productId } : {}),
              ...(hasAngle ? { eeveeAngleRad: pt.angle! } : {}),
              eeveeStripPrimaryItemId: itemId,
              eeveeStripSegmentIndex: segIdx,
              eeveeStripSegmentCount: polylineCompiled.segments.length,
              eeveeStripLengthMm: resolvedLengthMm,
            },
          });
          pointMetaByItemId[segItemId] = meta;
        });

        meta.itemIds = segIds;
        // 多段折线灯带在业务上仍是 1 个点位，绝不虚增 projectedItemCount
        projectedItemCount += 1;
        pointMetaByPointId[pt.id] = meta;
        continue;
      }
    }

    const hasExplicitNonZeroAngle = hasAngle && Math.abs(pt.angle!) >= 1e-3;
    let rotDeg = hasAngle ? Math.round((-pt.angle! * 180) / Math.PI) : 0;
    let posX = xMm;
    let posY = yMm;
    let clampedSize: ItemSpec['size'] | undefined;

    // 贴墙设备（86 开关 / 中控屏 / 门铃 / 温控器 / 插座等）靠近实墙时，自动贴合室侧内墙面并朝向室内，避免埋入墙体或背向镜头
    if (WALL_SURFACE_SNAP_ASSETS.has(assetId) && shell.walls.length > 0) {
      const wallMount = findNearestWallMountPose({
        xMm: posX,
        yMm: posY,
        room,
        walls: shell.walls,
        standards,
        boundsCenter,
        maxDistMm: 420,
      });
      if (wallMount) {
        if (!hasExplicitNonZeroAngle) {
          rotDeg = Math.round((wallMount.rotationRad * 180) / Math.PI);
        }
        if (wallMount.distMm <= wallMount.halfThicknessMm + 12 || (!hasExplicitNonZeroAngle && wallMount.distMm <= 260)) {
          posX = Math.round(wallMount.surfacePoint[0]);
          posY = Math.round(wallMount.surfacePoint[1]);
        }
      }
    }

    // 线性灯带 / 轨道灯点位严格钳制在所属房间多边形轮廓内，杜绝越出外墙顶缘的溢出白条
    const linearSpec = LINEAR_CLAMP_ASSET_WIDTHS[assetId];
    if (linearSpec && room && room.polygon.length >= 3) {
      const rotRad = (rotDeg * Math.PI) / 180;
      let clamped = clampLinearFixtureToRoomContour(
        posX,
        posY,
        linearSpec.defaultMm,
        rotRad,
        room.polygon,
        { endClearanceMm: 110, minLengthMm: linearSpec.minMm }
      );
      if (!clamped.inside) {
        const [rcx, rcy] = getPolygonCentroid(room.polygon);
        for (const alpha of [0.25, 0.5, 0.75, 1.0]) {
          const tryX = posX + (rcx - posX) * alpha;
          const tryY = posY + (rcy - posY) * alpha;
          const attempt = clampLinearFixtureToRoomContour(
            tryX,
            tryY,
            linearSpec.defaultMm,
            rotRad,
            room.polygon,
            { endClearanceMm: 110, minLengthMm: linearSpec.minMm }
          );
          if (attempt.inside) {
            clamped = attempt;
            break;
          }
        }
      }
      if (clamped.inside) {
        posX = Math.round(clamped.cxMm);
        posY = Math.round(clamped.cyMm);
        if (clamped.lengthMm < linearSpec.defaultMm - 10) {
          clampedSize = { width: Math.round(clamped.lengthMm) };
        }
      }
    }

    meta.xMm = posX;
    meta.yMm = posY;

    items.push({
      id: itemId,
      assetId,
      label: itemLabel,
      roomId,
      ...(clampedSize ? { size: clampedSize } : {}),
      placement: {
        mode: 'world',
        position: [posX, posY],
        rotationDeg: rotDeg,
        ...(mapped.elevationMm !== undefined ? { elevation: mapped.elevationMm } : {}),
      },
      params: {
        eeveePointId: pt.id,
        eeveePointCode: pt.code,
        eeveeDeviceType: pt.deviceType,
        eeveeDeviceLabel: mapped.labelZh,
        ...(pt.productId ? { eeveeProductId: pt.productId } : {}),
        ...(hasAngle ? { eeveeAngleRad: pt.angle! } : {}),
        ...(meta.coverageRadiusMm ? { eeveeCoverageRadiusMm: meta.coverageRadiusMm } : {}),
        ...(meta.coverageAngleDeg ? { eeveeCoverageAngleDeg: meta.coverageAngleDeg } : {}),
        ...(mapped.isWifiSource ? { eeveeWifiSource: true } : {}),
      },
    });
    meta.itemId = itemId;
    meta.itemIds = [itemId];
    pointMetaByItemId[itemId] = meta;
    projectedItemCount += 1;

    pointMetaByPointId[pt.id] = meta;
  }

  const plan: FloorPlanSpec = {
    meta: {
      id: `eevee_${payload.projectId}`,
      name: payload.projectName,
      description: [payload.community, payload.platform].filter(Boolean).join(' · ') || undefined,
      unit: 'mm',
      lightingDesignMode: inferredLightingMode,
      acDesignMode: inferredAcMode,
      ...(backdrop2d ? { backdrop2d } : {}),
      ...(shell.standards ? { standards: shell.standards } : {}),
    },
    walls: shell.walls,
    openings: shell.openings,
    rooms,
    ...(shell.zones && shell.zones.length > 0 ? { zones: shell.zones } : {}),
    items,
  };

  return {
    plan,
    pointMetaByPointId,
    pointMetaByItemId,
    quoteContext,
    summary: {
      totalPoints: points.length,
      projectedItemCount,
      inferredLightingMode,
      inferredAcMode,
    },
  };
}
