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
  brandName?: string | null;
  unitPrice?: number | null;
  areaId?: string | null;
  /** 场景坐标中心 */
  cx?: number;
  cy?: number;
  /** 相对图纸比例坐标（0~1） */
  rx?: number | null;
  ry?: number | null;
  /** 图标旋转弧度 */
  angle?: number;
  customData?: Record<string, unknown>;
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
  shell: EeveeTwin3dShell;
}

/** 投影到 3D 空间后的真实 Eevee 点位元数据（供 3D 选中联动、高亮与商品信息展示） */
export interface EeveeCompiledPointMeta {
  pointId: string;
  pointCode: string;
  deviceType: string;
  roomId: string;
  xMm: number;
  yMm: number;
  /** 若映射为 3D ItemSpec，此处记录对应 item.id */
  itemId?: string;
  /** 对应的智能域分类 */
  smartKind:
    | 'switch'
    | 'socket'
    | 'light_main'
    | 'light_no_main'
    | 'light_strip'
    | 'curtain'
    | 'ac'
    | 'sensor'
    | 'lock'
    | 'camera'
    | 'gateway'
    | 'network'
    | 'other';
  productId?: string | null;
  productName?: string | null;
  brandName?: string | null;
  unitPrice?: number | null;
}

export interface CompiledEeveeProjectResult {
  plan: FloorPlanSpec;
  /** 按 Eevee pointId 索引的 3D 点位元数据 */
  pointMetaByPointId: Record<string, EeveeCompiledPointMeta>;
  /** 按 3D itemId 索引的 Eevee 点位元数据（仅真实点位有记录，纯展示家具不在其中） */
  pointMetaByItemId: Record<string, EeveeCompiledPointMeta>;
  /** 从点位图统计与推断出的摘要信息 */
  summary: {
    totalPoints: number;
    projectedItemCount: number;
    inferredLightingMode: LightingDesignMode;
    inferredAcMode: AcDesignMode;
  };
}

/** 将 Eevee `src/lib/area-types.ts` 17 种区域类型映射到 3D 引擎 RoomType */
export function mapEeveeAreaTypeToRoomType(areaType: string, roomName = ''): RoomType {
  const lower = areaType.toLowerCase();
  if (lower === 'entrance') return 'entry';
  if (lower === 'living') return 'living';
  if (lower === 'dining') return 'dining';
  if (lower === 'kitchen') return 'kitchen';
  if (lower === 'bathroom') return 'bathroom';
  if (lower === 'balcony') return 'balcony';
  if (lower === 'corridor' || lower === 'stairs' || lower === 'closet') return 'hallway';
  if (lower === 'utility') return 'balcony';
  if (lower === 'study' || lower === 'theater' || lower === 'leisure') return 'study';
  if (lower === 'bedroom') {
    return /主卧|套房|master/i.test(roomName) ? 'master_bedroom' : 'bedroom';
  }
  if (lower === 'kids') return 'bedroom';
  return 'living';
}

const WET_AREA_TYPES = new Set<RoomType>(['bathroom', 'kitchen', 'balcony']);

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

function classifyEeveeDeviceType(deviceType: string): {
  smartKind: EeveeCompiledPointMeta['smartKind'];
  assetId?: string;
  elevationMm?: number;
} {
  switch (deviceType) {
    case 'switch-1':
      return { smartKind: 'switch', assetId: 'switch_single', elevationMm: 1300 };
    case 'switch-2':
    case 'switch-3':
    case 'switch-4':
    case 'touch-panel':
      return { smartKind: 'switch', assetId: 'switch_double', elevationMm: 1300 };
    case 'socket':
    case 'socket-double':
    case 'socket-usb':
    case 'network-panel':
      return { smartKind: 'socket', assetId: 'socket_general', elevationMm: 350 };
    case 'ceiling-light':
    case 'panel-light':
      return { smartKind: 'light_main', assetId: 'ceiling_light' };
    case 'pendant-light':
      return { smartKind: 'light_main', assetId: 'pendant_light' };
    case 'downlight':
    case 'spotlight':
    case 'track-light':
    case 'wall-light':
    case 'other-light':
      return { smartKind: 'light_no_main' };
    case 'light-strip':
      return { smartKind: 'light_strip' };
    case 'curtain-track':
      return { smartKind: 'curtain' };
    case 'vrf-controller':
      return { smartKind: 'ac' };
    case 'motion-sensor':
    case 'contact-sensor':
    case 'smoke-sensor':
    case 'water-sensor':
    case 'temp-sensor':
      return { smartKind: 'sensor' };
    case 'smart-lock':
    case 'doorbell':
      return { smartKind: 'lock' };
    case 'camera':
      return { smartKind: 'camera' };
    case 'gateway':
    case 'speaker':
      return { smartKind: 'gateway' };
    case 'ac-router':
    case 'ceiling-ap':
    case 'ap-node':
      return { smartKind: 'network' };
    default:
      return { smartKind: 'other' };
  }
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

  // 2. 根据 Eevee 真实点位智能推断照明与空调设计方案（若 shell 已显式指定则尊重显式配置）
  const hasNoMainLights = points.some(
    (p) => p.deviceType === 'downlight' || p.deviceType === 'spotlight' || p.deviceType === 'track-light'
  );
  const hasMainCeilingLights = points.some(
    (p) => p.deviceType === 'ceiling-light' || p.deviceType === 'panel-light'
  );
  const hasVrf = points.some((p) => p.deviceType === 'vrf-controller');

  const inferredLightingMode: LightingDesignMode =
    shell.lightingDesignMode ??
    (hasNoMainLights && !hasMainCeilingLights ? 'no_main_light' : 'main_light');
  const inferredAcMode: AcDesignMode =
    shell.acDesignMode ?? (hasVrf ? 'central' : 'central');

  // 3. 保留纯展示软装家具（不绑定真实商品）+ 投影真实 Eevee 设备点位
  const items: ItemSpec[] = [...(shell.furniture ?? [])];
  const pointMetaByPointId: Record<string, EeveeCompiledPointMeta> = {};
  const pointMetaByItemId: Record<string, EeveeCompiledPointMeta> = {};
  let projectedItemCount = 0;

  for (const pt of points) {
    const [xMm, yMm] =
      typeof pt.rx === 'number' && typeof pt.ry === 'number'
        ? projector.projectRelativeXY(pt.rx, pt.ry)
        : projector.projectSceneXY(pt.cx ?? 0, pt.cy ?? 0);

    // 房间归属：优先用 Eevee areaId，否则按多边形命中兜底
    let roomId = pt.areaId && roomById.has(pt.areaId) ? pt.areaId : '';
    if (!roomId) {
      const hit = rooms.find((r) => r.polygon.length >= 3 && pointInPolygon(xMm, yMm, r.polygon));
      roomId = hit?.id ?? rooms[0]?.id ?? 'default_room';
    }

    const mapped = classifyEeveeDeviceType(pt.deviceType);
    const meta: EeveeCompiledPointMeta = {
      pointId: pt.id,
      pointCode: pt.code,
      deviceType: pt.deviceType,
      roomId,
      xMm,
      yMm,
      smartKind: mapped.smartKind,
      productId: pt.productId ?? null,
      productName: pt.productName ?? null,
      brandName: pt.brandName ?? null,
      unitPrice: pt.unitPrice ?? null,
    };

    // 将有对应 3D 机电模型的真实点位投影到 items（如吸顶灯/吊灯/开关/插座）
    if (mapped.assetId) {
      const itemId = `eevee_pt_${pt.id}`;
      const room = roomById.get(roomId);
      const assetId =
        mapped.assetId === 'socket_general' && room?.isWetArea
          ? 'socket_splash'
          : mapped.assetId;
      const rotDeg =
        typeof pt.angle === 'number' && Number.isFinite(pt.angle)
          ? Math.round((-pt.angle * 180) / Math.PI)
          : 0;

      items.push({
        id: itemId,
        assetId,
        label: pt.productName ? `${pt.code} · ${pt.productName}` : `${pt.code} (${pt.deviceType})`,
        roomId,
        placement: {
          mode: 'world',
          position: [xMm, yMm],
          rotationDeg: rotDeg,
          ...(mapped.elevationMm !== undefined ? { elevation: mapped.elevationMm } : {}),
        },
        params: {
          eeveePointId: pt.id,
          eeveePointCode: pt.code,
          eeveeDeviceType: pt.deviceType,
          ...(pt.productId ? { eeveeProductId: pt.productId } : {}),
        },
      });
      meta.itemId = itemId;
      pointMetaByItemId[itemId] = meta;
      projectedItemCount += 1;
    }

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
    summary: {
      totalPoints: points.length,
      projectedItemCount,
      inferredLightingMode,
      inferredAcMode,
    },
  };
}
