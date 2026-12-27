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
  x: number; y: number; z: number; closeUp?: boolean; rotationRad?: number;
  wallNormal?: Vec2Mm; wallTangentSign?: 1 | -1; wallFocusMode?: WallFocusMode;
  wallClearanceMm?: number; inwardDir?: Vec2Mm; roomClearanceMm?: number;
  exteriorClearanceMm?: number; isCeilingTarget?: boolean; wallHeightMm?: number; spanMm?: number;
}
export interface DeviceFocusPose { pos: THREE.Vector3; target: THREE.Vector3; fov: number; durationMs: number; }

const COMPACT_WALL_FOCUS_ASSETS = new Set<string>([
  'switch_single', 'switch_double', 'switch_triple', 'switch_quad', 'smart_control_panel',
  'smart_panel_4', 'vrf_thermostat', 'smart_doorbell', 'smart_door_lock', 'wifi_ap_panel', 'network_panel',
  'socket_general', 'socket_bedside', 'socket_counter', 'socket_splash', 'socket_ac',
  'socket_usb', 'socket_double_panel', 'sensor_climate', 'sensor_contact', 'smart_generic_node',
  'wall_light_fixture', 'smart_gateway',
]);
const LARGE_WALL_FOCUS_ASSETS = new Set<string>([
  'smart_panel_10', 'smart_lock_hardware', 'ev_charger_wallbox', 'ac_wall_indoor',
  'distribution_box', 'weak_current_box', 'wall_boiler',
]);
const OUTDOOR_ROOM_TYPES = new Set<RoomSpec['type']>(['terrace', 'porch', 'balcony', 'garage', 'pool']);

export const WALL_FOCUS_ELEVATION_DEG = 40;
export const WALL_FOCUS_AZIMUTH_DEG = 22;

export function getWallFocusMode(assetId: string, mountType?: MountType): WallFocusMode | null {
  if (COMPACT_WALL_FOCUS_ASSETS.has(assetId)) return 'compact_wall';
  if (LARGE_WALL_FOCUS_ASSETS.has(assetId)) return 'large_wall';
  return mountType === 'wall' && assetId !== 'light_strip_bar' ? 'compact_wall' : null;
}

const normalizeVec2 = (x: number, z: number): Vec2Mm | null => {
  const len = Math.hypot(x, z);
  return len < 1e-4 ? null : [x / len, z / len];
};
const safeClearanceLimitMm = (clearMm: number, prefPad: number, tightPad: number, floorMm: number): number =>
  Number.isFinite(clearMm) ? Math.max(floorMm, Math.min(clearMm - tightPad, Math.max(floorMm + 140, clearMm - prefPad))) : Number.POSITIVE_INFINITY;

function findContainingRoom(item: ResolvedItem, compiled: CompiledFloorPlan): RoomSpec | undefined {
  return (item.spec.roomId ? compiled.spec.rooms.find((r) => r.id === item.spec.roomId) : undefined) ??
    compiled.spec.rooms.find((r) => r.polygon.length >= 3 && isPointInPolygon2D(item.worldCenterMm.x, item.worldCenterMm.z, r.polygon));
}

function resolveRoomInwardFocus(item: ResolvedItem, compiled: CompiledFloorPlan) {
  const { walls, rooms } = compiled.spec;
  if (walls.length === 0 && rooms.length === 0) return null;
  const [ox, oz] = [item.worldCenterMm.x, item.worldCenterMm.z];
  const origin: Vec2Mm = [ox, oz];
  const room = findContainingRoom(item, compiled);
  const indoorRooms = rooms.filter((r) => r.polygon.length >= 3 && !OUTDOOR_ROOM_TYPES.has(r.type));
  const isIndoor = room ? !OUTDOOR_ROOM_TYPES.has(room.type) : indoorRooms.some((r) => isPointInPolygon2D(ox, oz, r.polygon));
  const ceilingHeightMm = compiled.standards.architecture.ceilingHeight ?? 2800;
  const isCeilingTarget = item.asset.mountType === 'ceiling' || item.worldCenterMm.y >= Math.max(1900, ceilingHeightMm - 600);
  const desiredHorizMm = isCeilingTarget ? 1850 : 2120;
  const allWallBoxes = prepareWallBoxes(walls, compiled.standards);
  const exteriorWalls = walls.filter((w) => w.type === 'exterior');
  const exteriorWallBoxes = prepareWallBoxes(exteriorWalls, compiled.standards);

  const roomCentroid = room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;
  const toRoom = roomCentroid && Math.hypot(roomCentroid[0] - ox, roomCentroid[1] - oz) > 40 ? normalizeVec2(roomCentroid[0] - ox, roomCentroid[1] - oz) : null;
  const toCenter = isIndoor && Math.hypot(compiled.boundsMm.centerX - ox, compiled.boundsMm.centerY - oz) > 100 ? normalizeVec2(compiled.boundsMm.centerX - ox, compiled.boundsMm.centerY - oz) : null;
  const defaultDir = normalizeVec2(Math.sin(item.rotationRad) * 1.95 + Math.cos(item.rotationRad) * 0.92, Math.cos(item.rotationRad) * 1.95 - Math.sin(item.rotationRad) * 0.92);

  const candidates: Vec2Mm[] = Array.from({ length: 16 }, (_, i) => {
    const a = (Math.PI * 2 * i) / 16;
    return [Math.sin(a), Math.cos(a)] as Vec2Mm;
  });
  if (defaultDir) candidates.push(defaultDir);
  if (toRoom) candidates.push(toRoom);
  if (toCenter) candidates.push(toCenter);

  let best: { dir: Vec2Mm; clearAllMm: number; clearExtMm: number; score: number } | null = null;
  for (const [dx, dz] of candidates) {
    const clearAllMm = walls.length > 0 ? clipRayToWallsMm(origin, dx, dz, 3600, walls, compiled.standards, allWallBoxes) : 3600;
    const clearExtMm = exteriorWalls.length > 0 ? clipRayToWallsMm(origin, dx, dz, 3600, exteriorWalls, compiled.standards, exteriorWallBoxes) : 3600;
    const planned = Math.min(desiredHorizMm, safeClearanceLimitMm(clearExtMm, 280, 160, 180), safeClearanceLimitMm(clearAllMm, 240, 140, 280));
    const [probeX, probeZ] = [ox + dx * planned, oz + dz * planned];
    let score = Math.min(clearAllMm, desiredHorizMm + 400) * 1.15;
    score += clearExtMm < 950 ? -(4200 - clearExtMm * 2) : clearExtMm < desiredHorizMm + 280 ? -((desiredHorizMm + 280 - clearExtMm) * 1.6) : 520;
    const inOwnRoom = Boolean(room && room.polygon.length >= 3 && isPointInPolygon2D(probeX, probeZ, room.polygon));
    if (inOwnRoom) score += 460;
    if (isIndoor && indoorRooms.length > 0) score += (inOwnRoom || indoorRooms.some((r) => isPointInPolygon2D(probeX, probeZ, r.polygon))) ? 280 : -2600;
    if (toRoom) score += (dx * toRoom[0] + dz * toRoom[1]) * 260;
    if (toCenter) score += (dx * toCenter[0] + dz * toCenter[1]) * 240;
    if (defaultDir) score += (dx * defaultDir[0] + dz * defaultDir[1]) * 95;
    if (!best || score > best.score) best = { dir: [dx, dz], clearAllMm, clearExtMm, score };
  }
  return best ? { inwardDir: best.dir, roomClearanceMm: best.clearAllMm, exteriorClearanceMm: best.clearExtMm, isCeilingTarget, wallHeightMm: ceilingHeightMm } : null;
}

export function buildItemFocusTargetMm(item: ResolvedItem, compiled: CompiledFloorPlan): FocusTargetMm {
  if (item.asset.id === 'light_strip_bar') {
    const group = groupLightStripItems(compiled.resolvedItems).find((g) => g.stripId === getLightStripEntityIdForSpec(item.spec));
    if (group && group.items.length > 1) {
      return { x: group.boundsCenterMm.x, y: group.boundsCenterMm.y, z: group.boundsCenterMm.z, closeUp: true, rotationRad: group.primaryItem.rotationRad, spanMm: group.spanMm };
    }
  }
  const base: FocusTargetMm = { x: item.worldCenterMm.x, y: item.worldCenterMm.y, z: item.worldCenterMm.z, closeUp: true, rotationRad: item.rotationRad };
  const wallFocusMode = getWallFocusMode(item.asset.id, item.asset.mountType);
  if (!wallFocusMode) {
    const inward = resolveRoomInwardFocus(item, compiled);
    return inward ? { ...base, ...inward } : base;
  }

  const room = item.spec.roomId ? compiled.spec.rooms.find((r) => r.id === item.spec.roomId) : undefined;
  const fallbackNormal: Vec2Mm = [Math.sin(item.rotationRad), Math.cos(item.rotationRad)];
  const wallMount = findNearestWallMountPose({
    xMm: item.worldCenterMm.x, yMm: item.worldCenterMm.z, room, walls: compiled.spec.walls, standards: compiled.standards,
    preferredWallId: item.spec.placement.mode === 'wall_attach' ? item.spec.placement.wallId : undefined,
    boundsCenter: [compiled.boundsMm.centerX, compiled.boundsMm.centerY], fallbackNormal,
  });
  let normal = wallMount?.normal ?? fallbackNormal;
  if (!wallMount && room && room.polygon.length >= 3) {
    const c = getPolygonCentroid(room.polygon);
    const n = normalizeVec2(c[0] - item.worldCenterMm.x, c[1] - item.worldCenterMm.z);
    if (n && Math.hypot(c[0] - item.worldCenterMm.x, c[1] - item.worldCenterMm.z) > 80) normal = n;
  }
  const nLen = Math.hypot(normal[0], normal[1]) || 1;
  const [nx, nz] = [normal[0] / nLen, normal[1] / nLen];
  const [tx, tz] = [-nz, nx];
  const otherWalls = wallMount ? compiled.spec.walls.filter((w) => w.id !== wallMount.wallId) : compiled.spec.walls;
  const preparedBoxes = prepareWallBoxes(otherWalls, compiled.standards);
  const rayOrigin: Vec2Mm = [item.worldCenterMm.x + nx * 45, item.worldCenterMm.z + nz * 45];
  const roomCentroid = room && room.polygon.length >= 3 ? getPolygonCentroid(room.polygon) : undefined;
  const alphaRad = (WALL_FOCUS_AZIMUTH_DEG * Math.PI) / 180;
  const [cosA, sinA] = [Math.cos(alphaRad), Math.sin(alphaRad)];

  const evalSide = (sign: 1 | -1) => {
    const [dx, dz] = [nx * cosA + tx * sign * sinA, nz * cosA + tz * sign * sinA];
    const clearMm = clipRayToWallsMm(rayOrigin, dx, dz, 3600, otherWalls, compiled.standards, preparedBoxes);
    let bonus = 0;
    if (roomCentroid) {
      const [cx, cz] = [roomCentroid[0] - item.worldCenterMm.x, roomCentroid[1] - item.worldCenterMm.z];
      const cLen = Math.hypot(cx, cz);
      if (cLen > 50) bonus = ((cx * dx + cz * dz) / cLen) * 180;
    }
    return { sign, clearMm, score: Math.min(clearMm, 2200) + bonus };
  };
  const [posSide, negSide] = [evalSide(1), evalSide(-1)];
  const chosen = posSide.score >= negSide.score ? posSide : negSide;
  return { ...base, rotationRad: facingToRotationY(nx, nz), wallNormal: [nx, nz], wallTangentSign: chosen.sign, wallFocusMode, wallClearanceMm: chosen.clearMm };
}

export function computeDeviceFocusPose(focusPointMm: FocusTargetMm): DeviceFocusPose {
  const [tx, ty, tz] = [mm(focusPointMm.x), mm(focusPointMm.y), mm(focusPointMm.z)];
  const target = new THREE.Vector3(tx, ty, tz);

  if (focusPointMm.closeUp && focusPointMm.wallNormal) {
    const n = normalizeVec2(focusPointMm.wallNormal[0], focusPointMm.wallNormal[1]);
    if (n) {
      const [nx, nz] = n;
      const sign = focusPointMm.wallTangentSign ?? 1;
      const a = (WALL_FOCUS_AZIMUTH_DEG * Math.PI) / 180;
      const [hx, hz] = [nx * Math.cos(a) - nz * sign * Math.sin(a), nz * Math.cos(a) + nx * sign * Math.sin(a)];
      const isLarge = focusPointMm.wallFocusMode === 'large_wall';
      const baseH = isLarge ? 1.78 : 1.38;
      const horizDistM = focusPointMm.wallClearanceMm !== undefined && Number.isFinite(focusPointMm.wallClearanceMm)
        ? Math.min(baseH, Math.max(0.58, mm(focusPointMm.wallClearanceMm) - 0.22)) : baseH;
      const dy = horizDistM * Math.tan((WALL_FOCUS_ELEVATION_DEG * Math.PI) / 180);
      return { pos: new THREE.Vector3(tx + hx * horizDistM, ty + dy, tz + hz * horizDistM), target, fov: isLarge ? 34 : 32, durationMs: 1180 };
    }
  }
  if (focusPointMm.closeUp && focusPointMm.spanMm && focusPointMm.spanMm > 1400) {
    const horizM = Math.max(2.95, mm(focusPointMm.spanMm) * 1.34);
    return { pos: new THREE.Vector3(tx + horizM * 0.68, ty + Math.max(2.6, horizM * 0.92), tz + horizM * 0.73), target, fov: 36, durationMs: 1180 };
  }
  if (focusPointMm.closeUp && focusPointMm.inwardDir) {
    const dir = normalizeVec2(focusPointMm.inwardDir[0], focusPointMm.inwardDir[1]);
    if (dir) {
      const [hx, hz] = dir;
      const isCeiling = Boolean(focusPointMm.isCeilingTarget);
      const baseH = isCeiling ? 1.85 : 2.12;
      const roomClearMm = focusPointMm.roomClearanceMm !== undefined && Number.isFinite(focusPointMm.roomClearanceMm) ? focusPointMm.roomClearanceMm : Number.POSITIVE_INFINITY;
      const extClearMm = focusPointMm.exteriorClearanceMm !== undefined && Number.isFinite(focusPointMm.exteriorClearanceMm) ? focusPointMm.exteriorClearanceMm : Number.POSITIVE_INFINITY;
      const horizDistM = Math.min(baseH, mm(safeClearanceLimitMm(extClearMm, 280, 160, 180)), mm(safeClearanceLimitMm(roomClearMm, 240, 140, 280)));
      const compactness = Math.max(0, Math.min(1, (baseH - horizDistM) / Math.max(0.4, baseH - 0.52)));
      const elevRad = ((isCeiling ? 43 + compactness * 13 : 39 + compactness * 12) * Math.PI) / 180;
      let dy = Math.max(isCeiling ? 0.78 : 0.95, horizDistM * Math.tan(elevRad));
      const roomClearM = mm(roomClearMm);
      if (Number.isFinite(roomClearM) && roomClearM < horizDistM && roomClearM > 0.08) {
        const minDy = (mm(focusPointMm.wallHeightMm ?? 2800) + 0.35 - ty) * (horizDistM / roomClearM);
        if (minDy > dy) dy = Math.min(minDy, 3.2);
      }
      return { pos: new THREE.Vector3(tx + hx * horizDistM, isCeiling ? ty + dy : Math.max(1.78, ty + dy), tz + hz * horizDistM), target, fov: isCeiling && compactness > 0.35 ? 36 : 34, durationMs: 1180 };
    }
  }
  if (focusPointMm.closeUp) {
    const rot = focusPointMm.rotationRad;
    const dx = rot !== undefined ? Math.sin(rot) * 1.95 + Math.cos(rot) * 0.92 : 1.62;
    const dz = rot !== undefined ? Math.cos(rot) * 1.95 - Math.sin(rot) * 0.92 : 1.78;
    return { pos: new THREE.Vector3(tx + dx, Math.max(1.78, ty + 1.68), tz + dz), target, fov: 34, durationMs: 1180 };
  }
  return { pos: new THREE.Vector3(tx + 4.2, Math.max(3.4, ty + 3.6), tz + 4.4), target, fov: 35, durationMs: 1180 };
}
