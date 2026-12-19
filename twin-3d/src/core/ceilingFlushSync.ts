import { mm, RENDERED_FULL_WALL_MAX_HEIGHT_MM } from './geometryUtils';
import { FIRST_PERSON_CEILING_UNDERSIDE_MM, getFirstPersonCeilingHeightAtM } from '../smart/firstPersonCeiling3D';
import type { CompiledFloorPlan, ResolvedItem, RoomType } from './types';

export { RENDERED_FULL_WALL_MAX_HEIGHT_MM };

const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);
const WET_CEILING_ROOM_TYPES = new Set<RoomType>(['bathroom', 'kitchen', 'laundry', 'utility']);

/**
 * 嵌入式无主灯筒射灯（深杯暗装，俯视开顶模式隐藏悬空黑散热杯，第一人称真实吊顶开孔模式完整现身）。
 */
export const RECESSED_CEILING_LIGHT_ASSET_IDS: ReadonlySet<string> = new Set([
  'downlight_fixture',
  'spotlight_fixture',
]);

export function isRecessedCeilingLightAsset(assetId: string): boolean {
  return RECESSED_CEILING_LIGHT_ASSET_IDS.has(assetId);
}

/**
 * 全部吸顶贴顶类 MEP / 灯具资产集合。
 * 注意：wall_attach 吸顶设备（如贴墙顶安装的 `smart_camera` / `garage_cam_1`）默认随墙顶与第一人称吊顶联动贴顶；
 * 仅当用户显式指定低于吊顶的墙腰标高（`elevation < FIRST_PERSON_CEILING_UNDERSIDE_MM`）时才保持原壁挂标高。
 */
export const CEILING_FLUSH_ASSET_IDS: ReadonlySet<string> = new Set([
  'downlight_fixture',
  'spotlight_fixture',
  'track_light_bar',
  'smart_camera',
  'sensor_motion',
  'sensor_presence',
  'sensor_smoke',
  'wifi_ceiling_ap',
  'ceiling_bgm_speaker',
  'bathroom_heater_ceiling',
  'panel_light_fixture',
  'pendant_light',
  'ceiling_light',
  'smart_drying_rack',
]);

export function isCeilingFlushItem(resolved: ResolvedItem): boolean {
  const isCeilingAsset = CEILING_FLUSH_ASSET_IDS.has(resolved.asset.id) || resolved.asset.mountType === 'ceiling';
  if (!isCeilingAsset) return false;
  if (resolved.spec.placement.mode === 'wall_attach') {
    const explicitElev = resolved.spec.placement.elevation;
    if (explicitElev !== undefined && explicitElev < FIRST_PERSON_CEILING_UNDERSIDE_MM) return false;
  }
  return true;
}

/**
 * 解析房间在当前模式下的墙顶 / 第一人称吊顶标高 (mm)，供无 itemId 兜底摄像头与吸顶设备共用单一真相。
 */
export function resolveRoomWallTopElevationMm(
  compiled: CompiledFloorPlan,
  roomId: string | undefined,
  xMm: number,
  yMm: number,
  firstPersonCeilingActive: boolean
): number {
  const room = roomId ? compiled.spec.rooms.find((r) => r.id === roomId) : undefined;
  if (firstPersonCeilingActive && (!room || !OUTDOOR_ROOM_TYPES.has(room.type))) {
    return Math.round(getFirstPersonCeilingHeightAtM(compiled, mm(xMm), mm(yMm)) * 1000);
  }
  const arch = compiled.standards.architecture;
  const cap = (h: number) => Math.min(h, RENDERED_FULL_WALL_MAX_HEIGHT_MM);
  if (!room) return cap(arch.ceilingHeight);
  if (room.ceilingHeight !== undefined) return cap(room.ceilingHeight);
  if (room.type === 'garage') return cap(arch.garageCeilingHeight);
  if (OUTDOOR_ROOM_TYPES.has(room.type)) return cap(arch.ceilingHeight);
  if (room.isWetArea || WET_CEILING_ROOM_TYPES.has(room.type)) return cap(arch.wetAreaCeilingHeight);
  return cap(arch.ceilingHeight);
}

/**
 * 解析吸顶设备在当前模式下的目标顶面标高 (mm)：
 * - 俯视 / 开顶模式 (`firstPersonCeilingActive = false`)：保留编译期 `resolved.elevationMm`（2800 / 2400 / 2642 等，不穿帮、不破坏既有断言）；
 * - 第一人称跌级吊顶模式 (`firstPersonCeilingActive = true`)：按 `(xMm, yMm)` 严丝合缝吸附 `getFirstPersonCeilingHeightAtM`
 *   真实顶面（外圈 `2665mm` / 中间内凹 `2785mm` / 卫浴湿区 `2400mm`），0mm 悬空缝隙。
 */
export function resolveCeilingMountElevationMm(
  compiled: CompiledFloorPlan,
  resolved: ResolvedItem,
  firstPersonCeilingActive: boolean
): number {
  if (!firstPersonCeilingActive || !isCeilingFlushItem(resolved)) return resolved.elevationMm;
  const room = resolved.spec.roomId ? compiled.spec.rooms.find((r) => r.id === resolved.spec.roomId) : undefined;
  if (room && OUTDOOR_ROOM_TYPES.has(room.type)) return resolved.elevationMm;
  return Math.round(getFirstPersonCeilingHeightAtM(compiled, mm(resolved.xMm), mm(resolved.yMm)) * 1000);
}

/**
 * 同步场景内全部吸顶设备的 `holder.position.y` 与世界矩阵。
 * 返回是否有非 GPU-Instanced 吸顶元素发生了位移（用于按需重建 `settled_static_batch`）。
 */
export function syncBuiltCeilingItemsY(
  compiled: CompiledFloorPlan,
  itemGroups: ReadonlyMap<string, { group: { position: { y: number }; updateMatrix: () => void; updateMatrixWorld: (force?: boolean) => void; userData?: Record<string, unknown> }; resolved: ResolvedItem }>,
  firstPersonCeilingActive: boolean
): { anyChanged: boolean; nonInstancedChanged: boolean } {
  let anyChanged = false;
  let nonInstancedChanged = false;
  for (const { group, resolved } of itemGroups.values()) {
    if (!isCeilingFlushItem(resolved)) continue;
    const targetYM = mm(resolveCeilingMountElevationMm(compiled, resolved, firstPersonCeilingActive));
    if (Math.abs(group.position.y - targetYM) > 1e-4) {
      group.position.y = targetYM;
      group.updateMatrix();
      group.updateMatrixWorld(true);
      anyChanged = true;
      if (!group.userData?.mepGlbInstanced) nonInstancedChanged = true;
    }
  }
  return { anyChanged, nonInstancedChanged };
}
