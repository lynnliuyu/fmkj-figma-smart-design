import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import { facingToRotationY, getPolygonCentroid } from '../core/placementSolver';
import type { CompiledFloorPlan, MountType, ResolvedItem, Vec2Mm } from '../core/types';
import { getLightStripEntityIdForSpec, groupLightStripItems } from '../eevee/polylineStripCompiler';
import { findNearestWallMountPose, type NearestWallMountPose } from '../smart/roomContourClamp';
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

/**
 * 为任意 3D 选中设备构建聚焦目标；对 86 开关 / 中控屏 / 门锁 / 门铃等贴墙设备，
 * 自动解算安装墙室侧法线、优选无遮挡水平侧斜方向与防穿墙安全净空距离。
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
  if (!wallFocusMode) return base;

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
