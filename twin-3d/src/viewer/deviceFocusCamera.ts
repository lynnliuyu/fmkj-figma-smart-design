import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import { facingToRotationY, getPolygonCentroid } from '../core/placementSolver';
import type { CompiledFloorPlan, MountType, ResolvedItem, RoomSpec, Vec2Mm } from '../core/types';
import { getLightStripEntityIdForSpec, groupLightStripItems } from '../eevee/polylineStripCompiler';
import { findNearestWallMountPose, isPointInPolygon2D, type NearestWallMountPose } from '../smart/roomContourClamp';
import { clipRayToWallsMm, prepareWallBoxes } from '../smart/visibilityGeometry';

export type { NearestWallMountPose };
export { findNearestWallMountPose };

export type WallFocusMode = 'compact_wall' | 'large_wall';

export interface FocusTargetMm {
  x: number;
  y: number;
  z: number;
  closeUp?: boolean;
  rotationRad?: number;
  /** 贴墙设备安装墙法线（单位 2D 向量，指向设备正面 / 室内观察侧） */
  wallNormal?: Vec2Mm;
  /** 正面斜角水平偏转方向（+1 / -1，自动避开墙角与近侧遮挡墙） */
  wallTangentSign?: 1 | -1;
  /** 贴墙聚焦档位：86 开关/智慧屏/门铃等小件 vs 10 寸屏/门锁/充电桩等大件 */
  wallFocusMode?: WallFocusMode;
  /** 沿选中正面斜角方向到对面/侧方实墙的净空距离 (mm)，防止小房间内穿墙遮挡 */
  wallClearanceMm?: number;
  /** 非贴墙设备（吊顶灯具/小房间落地设备）朝向房间中心/户型内侧的安全水平观察向量（单位 2D 向量） */
  inwardDir?: Vec2Mm;
  /** 沿 inwardDir 到最近实墙（内/外墙）的水平净空距离 (mm) */
  roomClearanceMm?: number;
  /** 沿 inwardDir 到最近外墙的水平净空距离 (mm) */
  exteriorClearanceMm?: number;
  /** 是否为吸顶/吊顶类高位点位（如吸顶灯、筒灯、射灯、面板灯等） */
  isCeilingTarget?: boolean;
  /** 房间墙高 (mm)，用于极小空间兜底校验视线上缘越墙净空 */
  wallHeightMm?: number;
  /** 多段折线灯带水平最大跨度 (mm)，用于自适应拉远以完整收纳 L/U 型全段 */
  spanMm?: number;
}

export interface DeviceFocusPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  durationMs: number;
}

const COMPACT_WALL_FOCUS_ASSETS = new Set<string>([
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'smart_control_panel',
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
  'smart_generic_node',
  'wall_light_fixture',
  'smart_gateway',
]);

const LARGE_WALL_FOCUS_ASSETS = new Set<string>([
  'smart_panel_10',
  'smart_lock_hardware',
  'ev_charger_wallbox',
  'ac_wall_indoor',
  'distribution_box',
  'weak_current_box',
  'wall_boiler',
]);

/** 贴墙正面斜角聚焦参数：40° 抬升角（位于 35°–45° 区间正中）+ 22° 水平侧斜角，完整看清开关本体与立体倒角 */
export const WALL_FOCUS_ELEVATION_DEG = 40;
export const WALL_FOCUS_AZIMUTH_DEG = 22;

export function getWallFocusMode(
  assetId: string,
  mountType?: MountType
): WallFocusMode | null {
  if (COMPACT_WALL_FOCUS_ASSETS.has(assetId)) return 'compact_wall';
  if (LARGE_WALL_FOCUS_ASSETS.has(assetId)) return 'large_wall';
  if (mountType === 'wall' && assetId !== 'light_strip_bar') return 'compact_wall';
  return null;
}

const OUTDOOR_ROOM_TYPES = new Set<RoomSpec['type']>([
  'terrace',
  'porch',
  'balcony',
  'garage',
  'pool',
]);

function normalizeVec2(x: number, z: number): Vec2Mm | null {
  const len = Math.hypot(x, z);
  if (len < 1e-4) return null;
  return [x / len, z / len];
}

function safeClearanceLimitMm(clearMm: number, preferredPadMm: number, tightPadMm: number, floorMm: number): number {
  if (!Number.isFinite(clearMm)) return Number.POSITIVE_INFINITY;
  return Math.max(floorMm, Math.min(clearMm - tightPadMm, Math.max(floorMm + 140, clearMm - preferredPadMm)));
}

function findContainingRoom(item: ResolvedItem, compiled: CompiledFloorPlan): RoomSpec | undefined {
  if (item.spec.roomId) {
    const byId = compiled.spec.rooms.find((r) => r.id === item.spec.roomId);
    if (byId) return byId;
  }
  for (const r of compiled.spec.rooms) {
    if (r.polygon.length >= 3 && isPointInPolygon2D(item.worldCenterMm.x, item.worldCenterMm.z, r.polygon)) {
      return r;
    }
  }
  return undefined;
}

/**
 * 为非贴墙点位（吸顶灯/筒灯/射灯等吊顶灯具及小房间落地设备）解算朝向房间中心/户型内侧的安全聚焦方向与净空距离：
 * - 严格避免将聚焦相机摆到外墙外侧被实墙遮挡；
 * - 贴外墙小房间优先沿室内开阔对角/内向向量收短机位留在房间净空内，确保灯具本体与选停环清晰无挡墙。
 */
function resolveRoomInwardFocus(
  item: ResolvedItem,
  compiled: CompiledFloorPlan
): Pick<FocusTargetMm, 'inwardDir' | 'roomClearanceMm' | 'exteriorClearanceMm' | 'isCeilingTarget' | 'wallHeightMm'> | null {
  const walls = compiled.spec.walls;
  const rooms = compiled.spec.rooms;
  if (walls.length === 0 && rooms.length === 0) return null;

  const ox = item.worldCenterMm.x;
  const oz = item.worldCenterMm.z;
  const origin: Vec2Mm = [ox, oz];
  const room = findContainingRoom(item, compiled);
  const indoorRooms = rooms.filter((r) => r.polygon.length >= 3 && !OUTDOOR_ROOM_TYPES.has(r.type));
  const isIndoor = room
    ? !OUTDOOR_ROOM_TYPES.has(room.type)
    : indoorRooms.some((r) => isPointInPolygon2D(ox, oz, r.polygon));

  const ceilingHeightMm = compiled.standards.architecture.ceilingHeight ?? 2800;
  const isCeilingTarget =
    item.asset.mountType === 'ceiling' ||
    item.worldCenterMm.y >= Math.max(1900, ceilingHeightMm - 600);
  const desiredHorizMm = isCeilingTarget ? 1850 : 2120;

  const allWallBoxes = prepareWallBoxes(walls, compiled.standards);
  const exteriorWalls = walls.filter((w) => w.type === 'exterior');
  const exteriorWallBoxes = prepareWallBoxes(exteriorWalls, compiled.standards);

  const roomCentroid = room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;
  const toRoomCentroid =
    roomCentroid && Math.hypot(roomCentroid[0] - ox, roomCentroid[1] - oz) > 40
      ? normalizeVec2(roomCentroid[0] - ox, roomCentroid[1] - oz)
      : null;
  const toBuildingCenter =
    isIndoor && Math.hypot(compiled.boundsMm.centerX - ox, compiled.boundsMm.centerY - oz) > 100
      ? normalizeVec2(compiled.boundsMm.centerX - ox, compiled.boundsMm.centerY - oz)
      : null;
  const rot = item.rotationRad;
  const defaultDir = normalizeVec2(
    Math.sin(rot) * 1.95 + Math.cos(rot) * 0.92,
    Math.cos(rot) * 1.95 - Math.sin(rot) * 0.92
  );

  const candidates: Vec2Mm[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    candidates.push([Math.sin(a), Math.cos(a)]);
  }
  if (defaultDir) candidates.push(defaultDir);
  if (toRoomCentroid) candidates.push(toRoomCentroid);
  if (toBuildingCenter) candidates.push(toBuildingCenter);

  let best: {
    dir: Vec2Mm;
    clearAllMm: number;
    clearExtMm: number;
    score: number;
  } | null = null;

  for (const [dx, dz] of candidates) {
    const clearAllMm =
      walls.length > 0
        ? clipRayToWallsMm(origin, dx, dz, 3600, walls, compiled.standards, allWallBoxes)
        : 3600;
    const clearExtMm =
      exteriorWalls.length > 0
        ? clipRayToWallsMm(origin, dx, dz, 3600, exteriorWalls, compiled.standards, exteriorWallBoxes)
        : 3600;

    const safeExtMm = safeClearanceLimitMm(clearExtMm, 280, 160, 180);
    const safeRoomMm = safeClearanceLimitMm(clearAllMm, 240, 140, 280);
    const plannedDistMm = Math.min(desiredHorizMm, safeExtMm, safeRoomMm);
    const probeX = ox + dx * plannedDistMm;
    const probeZ = oz + dz * plannedDistMm;

    let score = Math.min(clearAllMm, desiredHorizMm + 400) * 1.15;

    // 强硬规避朝向外墙外侧：若沿该方向很快撞上外墙，大幅扣分绝不选用
    if (clearExtMm < 950) {
      score -= 4200 - clearExtMm * 2;
    } else if (clearExtMm < desiredHorizMm + 280) {
      score -= (desiredHorizMm + 280 - clearExtMm) * 1.6;
    } else {
      score += 520;
    }

    // 房间内净空优先：相机落点留在当前房间多边形或建筑室内轮廓内
    const inOwnRoom = Boolean(room && room.polygon.length >= 3 && isPointInPolygon2D(probeX, probeZ, room.polygon));
    if (inOwnRoom) {
      score += 460;
    }
    if (isIndoor && indoorRooms.length > 0) {
      const inAnyIndoorRoom =
        inOwnRoom || indoorRooms.some((r) => isPointInPolygon2D(probeX, probeZ, r.polygon));
      score += inAnyIndoorRoom ? 280 : -2600;
    }

    // 偏向房间中心与户型内侧的自然俯视向量
    if (toRoomCentroid) {
      score += (dx * toRoomCentroid[0] + dz * toRoomCentroid[1]) * 260;
    }
    if (toBuildingCenter) {
      score += (dx * toBuildingCenter[0] + dz * toBuildingCenter[1]) * 240;
    }
    if (defaultDir) {
      score += (dx * defaultDir[0] + dz * defaultDir[1]) * 95;
    }

    if (!best || score > best.score) {
      best = { dir: [dx, dz], clearAllMm, clearExtMm, score };
    }
  }

  if (!best) return null;
  return {
    inwardDir: best.dir,
    roomClearanceMm: best.clearAllMm,
    exteriorClearanceMm: best.clearExtMm,
    isCeilingTarget,
    wallHeightMm: ceilingHeightMm,
  };
}

/**
 * 为任意 3D 选中设备构建聚焦目标；
 * - 贴墙设备（86 开关 / 中控屏 / 门锁 / 门铃等）：自动解算安装墙室侧法线、优选无遮挡水平侧斜方向与防穿墙安全净空距离；
 * - 非贴墙设备（吊顶吸顶灯/筒灯/射灯及小房间落地设备）：自动解算朝向房间中心/户型内侧的安全俯视向量，防止落到外墙外侧被实墙遮挡。
 */
export function buildItemFocusTargetMm(
  item: ResolvedItem,
  compiled: CompiledFloorPlan
): FocusTargetMm {
  // 多段折线灯带聚焦至整条灯带全段联合包围中心，点击任意一段都能完整构图
  if (item.asset.id === 'light_strip_bar') {
    const stripId = getLightStripEntityIdForSpec(item.spec);
    const group = groupLightStripItems(compiled.resolvedItems).find((g) => g.stripId === stripId);
    if (group && group.items.length > 1) {
      return {
        x: group.boundsCenterMm.x,
        y: group.boundsCenterMm.y,
        z: group.boundsCenterMm.z,
        closeUp: true,
        rotationRad: group.primaryItem.rotationRad,
        spanMm: group.spanMm,
      };
    }
  }

  const base: FocusTargetMm = {
    x: item.worldCenterMm.x,
    y: item.worldCenterMm.y,
    z: item.worldCenterMm.z,
    closeUp: true,
    rotationRad: item.rotationRad,
  };

  const wallFocusMode = getWallFocusMode(item.asset.id, item.asset.mountType);
  if (!wallFocusMode) {
    const inward = resolveRoomInwardFocus(item, compiled);
    return inward ? { ...base, ...inward } : base;
  }

  const room = item.spec.roomId
    ? compiled.spec.rooms.find((r) => r.id === item.spec.roomId)
    : undefined;
  const preferredWallId =
    item.spec.placement.mode === 'wall_attach' ? item.spec.placement.wallId : undefined;
  const boundsCenter: Vec2Mm = [compiled.boundsMm.centerX, compiled.boundsMm.centerY];
  const fallbackNormal: Vec2Mm = [Math.sin(item.rotationRad), Math.cos(item.rotationRad)];

  const wallMount = findNearestWallMountPose({
    xMm: item.worldCenterMm.x,
    yMm: item.worldCenterMm.z,
    room,
    walls: compiled.spec.walls,
    standards: compiled.standards,
    preferredWallId,
    boundsCenter,
    fallbackNormal,
  });

  let normal: Vec2Mm;
  if (wallMount) {
    normal = wallMount.normal;
  } else if (room && room.polygon.length >= 3) {
    const c = getPolygonCentroid(room.polygon);
    const vx = c[0] - item.worldCenterMm.x;
    const vy = c[1] - item.worldCenterMm.z;
    const vLen = Math.hypot(vx, vy);
    normal = vLen > 80 ? [vx / vLen, vy / vLen] : fallbackNormal;
  } else {
    normal = fallbackNormal;
  }

  const nLen = Math.hypot(normal[0], normal[1]) || 1;
  const nx = normal[0] / nLen;
  const nz = normal[1] / nLen;
  const tx = -nz;
  const tz = nx;

  // 在 +22° 与 -22° 两侧斜视角中分别向实墙投射视线，优先选取视野最开阔且偏向房间中心的一侧，避免贴背墙或撞侧墙
  const otherWalls = wallMount
    ? compiled.spec.walls.filter((w) => w.id !== wallMount.wallId)
    : compiled.spec.walls;
  const preparedBoxes = prepareWallBoxes(otherWalls, compiled.standards);
  const rayOrigin: Vec2Mm = [
    item.worldCenterMm.x + nx * 45,
    item.worldCenterMm.z + nz * 45,
  ];
  const roomCentroid =
    room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;
  const alphaRad = (WALL_FOCUS_AZIMUTH_DEG * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);

  const evalSide = (sign: 1 | -1) => {
    const dx = nx * cosA + tx * (sign * sinA);
    const dz = nz * cosA + tz * (sign * sinA);
    const clearMm = clipRayToWallsMm(
      rayOrigin,
      dx,
      dz,
      3600,
      otherWalls,
      compiled.standards,
      preparedBoxes
    );
    let centroidBonus = 0;
    if (roomCentroid) {
      const cx = roomCentroid[0] - item.worldCenterMm.x;
      const cz = roomCentroid[1] - item.worldCenterMm.z;
      const cLen = Math.hypot(cx, cz);
      if (cLen > 50) {
        centroidBonus = ((cx * dx + cz * dz) / cLen) * 180;
      }
    }
    return { sign, clearMm, score: Math.min(clearMm, 2200) + centroidBonus };
  };

  const posSide = evalSide(1);
  const negSide = evalSide(-1);
  const chosen = posSide.score >= negSide.score ? posSide : negSide;

  return {
    ...base,
    rotationRad: facingToRotationY(nx, nz),
    wallNormal: [nx, nz],
    wallTangentSign: chosen.sign,
    wallFocusMode,
    wallClearanceMm: chosen.clearMm,
  };
}

/**
 * 设备/空间点击聚焦相机位姿：
 * - 贴墙设备（86 开关 / 中控屏 / 门锁 / 门铃等）：沿安装墙法线向外偏移 + 水平 22° 斜角 + 40°（35°–45°）抬升俯视，
 *   并根据对面墙净空自适应收近，确保正对设备正面、绝不贴背墙灰面。
 * - 非贴墙设备（#397 项 8）：保持 ~2.73–2.94m 慷慨空间语境视角与 1180ms 球坐标平滑飞镜。
 */
export function computeDeviceFocusPose(focusPointMm: FocusTargetMm): DeviceFocusPose {
  const tx = mm(focusPointMm.x);
  const ty = mm(focusPointMm.y);
  const tz = mm(focusPointMm.z);
  const target = new THREE.Vector3(tx, ty, tz);

  if (focusPointMm.closeUp && focusPointMm.wallNormal) {
    const [rawNx, rawNz] = focusPointMm.wallNormal;
    const nLen = Math.hypot(rawNx, rawNz);
    if (nLen > 1e-4) {
      const nx = rawNx / nLen;
      const nz = rawNz / nLen;
      const tangX = -nz;
      const tangZ = nx;
      const sign = focusPointMm.wallTangentSign ?? 1;
      const alphaRad = (WALL_FOCUS_AZIMUTH_DEG * Math.PI) / 180;
      const hx = nx * Math.cos(alphaRad) + tangX * (sign * Math.sin(alphaRad));
      const hz = nz * Math.cos(alphaRad) + tangZ * (sign * Math.sin(alphaRad));

      const isLarge = focusPointMm.wallFocusMode === 'large_wall';
      const baseHorizM = isLarge ? 1.78 : 1.38;
      const horizDistM =
        focusPointMm.wallClearanceMm !== undefined && Number.isFinite(focusPointMm.wallClearanceMm)
          ? Math.min(baseHorizM, Math.max(0.58, mm(focusPointMm.wallClearanceMm) - 0.22))
          : baseHorizM;

      const elevRad = (WALL_FOCUS_ELEVATION_DEG * Math.PI) / 180;
      const dy = horizDistM * Math.tan(elevRad);

      return {
        pos: new THREE.Vector3(tx + hx * horizDistM, ty + dy, tz + hz * horizDistM),
        target,
        fov: isLarge ? 34 : 32,
        durationMs: 1180,
      };
    }
  }

  if (focusPointMm.closeUp && focusPointMm.spanMm && focusPointMm.spanMm > 1400) {
    const spanM = mm(focusPointMm.spanMm);
    const horizM = Math.max(2.95, spanM * 1.34);
    const elevM = Math.max(2.6, horizM * 0.92);
    return {
      pos: new THREE.Vector3(tx + horizM * 0.68, ty + elevM, tz + horizM * 0.73),
      target,
      fov: 36,
      durationMs: 1180,
    };
  }

  if (focusPointMm.closeUp && focusPointMm.inwardDir) {
    const [rawDx, rawDz] = focusPointMm.inwardDir;
    const len = Math.hypot(rawDx, rawDz);
    if (len > 1e-4) {
      const hx = rawDx / len;
      const hz = rawDz / len;
      const isCeiling = Boolean(focusPointMm.isCeilingTarget);
      const baseHorizM = isCeiling ? 1.85 : 2.12;
      const roomClearMm =
        focusPointMm.roomClearanceMm !== undefined && Number.isFinite(focusPointMm.roomClearanceMm)
          ? focusPointMm.roomClearanceMm
          : Number.POSITIVE_INFINITY;
      const extClearMm =
        focusPointMm.exteriorClearanceMm !== undefined && Number.isFinite(focusPointMm.exteriorClearanceMm)
          ? focusPointMm.exteriorClearanceMm
          : Number.POSITIVE_INFINITY;

      const maxSafeExtM = mm(safeClearanceLimitMm(extClearMm, 280, 160, 180));
      const maxSafeRoomM = mm(safeClearanceLimitMm(roomClearMm, 240, 140, 280));
      const horizDistM = Math.min(baseHorizM, maxSafeExtM, maxSafeRoomM);

      const compactness = Math.max(
        0,
        Math.min(1, (baseHorizM - horizDistM) / Math.max(0.4, baseHorizM - 0.52))
      );
      const elevDeg = isCeiling ? 43 + compactness * 13 : 39 + compactness * 12;
      const elevRad = (elevDeg * Math.PI) / 180;
      let dy = Math.max(isCeiling ? 0.78 : 0.95, horizDistM * Math.tan(elevRad));

      const roomClearM = mm(roomClearMm);
      if (Number.isFinite(roomClearM) && roomClearM < horizDistM && roomClearM > 0.08) {
        const wallH = mm(focusPointMm.wallHeightMm ?? 2800);
        const minDyForWallTop = (wallH + 0.35 - ty) * (horizDistM / roomClearM);
        if (minDyForWallTop > dy) {
          dy = Math.min(minDyForWallTop, 3.2);
        }
      }

      const camY = isCeiling ? ty + dy : Math.max(1.78, ty + dy);
      return {
        pos: new THREE.Vector3(tx + hx * horizDistM, camY, tz + hz * horizDistM),
        target,
        fov: isCeiling && compactness > 0.35 ? 36 : 34,
        durationMs: 1180,
      };
    }
  }

  if (focusPointMm.closeUp) {
    const rot = focusPointMm.rotationRad;
    const dx = rot !== undefined ? Math.sin(rot) * 1.95 + Math.cos(rot) * 0.92 : 1.62;
    const dz = rot !== undefined ? Math.cos(rot) * 1.95 - Math.sin(rot) * 0.92 : 1.78;
    return {
      pos: new THREE.Vector3(tx + dx, Math.max(1.78, ty + 1.68), tz + dz),
      target,
      fov: 34,
      durationMs: 1180,
    };
  }

  return {
    pos: new THREE.Vector3(tx + 4.2, Math.max(3.4, ty + 3.6), tz + 4.4),
    target,
    fov: 35,
    durationMs: 1180,
  };
}
