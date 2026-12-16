import { mm } from './geometryUtils';
import { getFirstPersonCeilingHeightAtM } from '../smart/firstPersonCeiling3D';
import type { CompiledFloorPlan, ResolvedItem, RoomType } from './types';

const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);

/**
 * 全部吸顶贴顶类 MEP / 灯具资产集合。
 * 注意：显式 `wall_attach`（如 `villa_garage` 壁挂在北墙的 `garage_cam_1`）保持壁装，绝不强拉至吊顶。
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
  if (resolved.spec.placement.mode === 'wall_attach') return false;
  return CEILING_FLUSH_ASSET_IDS.has(resolved.asset.id) || resolved.asset.mountType === 'ceiling';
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
