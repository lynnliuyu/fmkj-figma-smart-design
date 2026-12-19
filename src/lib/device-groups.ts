/**
 * 智能设备分组常量、默认比例常数与安装面分类唯一共享模块（Issue #773 Stage 4 收敛）。
 * 严禁引入 DOM / React / Three / Next。
 */
import { isDeviceType, isWifiApAlias } from '@/lib/device-types'
import { SHEET } from '@/lib/sheet-spec'

/** 未标定图纸时的统一默认估算比例（标准户型宽约 14m）。 */
export const ESTIMATED_MM_PER_UNIT = 14_000 / (SHEET.width * (1 - 2 * SHEET.padding))

export const SWITCH_TYPES: ReadonlySet<string> = new Set([
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
])

export const SOCKET_TYPES: ReadonlySet<string> = new Set(['socket', 'socket-double', 'socket-usb'])

export const WALL_CONTROL_TYPES: ReadonlySet<string> = new Set([...SWITCH_TYPES, 'touch-panel'])

/** 具备房间无线 WiFi 覆盖能力的 AP 节点（不含常装在弱电箱内的 `ac-router`）。 */
export const AP_COVERAGE_TYPES: ReadonlySet<string> = new Set(['ap-node', 'ceiling-ap'])

/** 强弱电汇集 / 网络主干基准点（弱电箱 AC 路由 / 智能网关）。 */
export const WEAK_HUB_TYPES: ReadonlySet<string> = new Set(['ac-router', 'gateway'])

export const SPOT_DOWNLIGHT_TYPES: ReadonlySet<string> = new Set(['spotlight', 'downlight'])

/** 墙面 86 型底盒设备（同墙面 ≤450mm 并排视作合法连体底盒组合）。 */
export const WALL_BOX_86_TYPES: ReadonlySet<string> = new Set([
  ...SWITCH_TYPES,
  'touch-panel',
  ...SOCKET_TYPES,
  'ap-node',
  'network-panel',
])

/** 常规 86 标准底盒设备（不含需 ≥50mm 深底盒的智能开关与中控屏）。 */
export const STANDARD_BOX_86_TYPES: ReadonlySet<string> = new Set([
  ...SOCKET_TYPES,
  'curtain-track',
  'ap-node',
  'network-panel',
  'garage-door-ctrl',
])

export const HABITABLE_ROOM_TYPES: ReadonlySet<string> = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kids',
  'theater',
  'leisure',
])

const CEILING_MOUNT_TYPES: ReadonlySet<string> = new Set([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'panel-light',
  'track-light',
  'light-strip',
  'other-light',
  'ceiling-ap',
  'smoke-sensor',
  'curtain-track',
  'drying-rack',
])

const FLOOR_MOUNT_TYPES: ReadonlySet<string> = new Set(['water-sensor', 'ev-charger'])

export type DeviceMountSurface = 'ceiling' | 'wall' | 'floor'

/** 判断设备典型安装面（吸顶 / 墙面 / 地面），避免不同高度面的设备在 2D 投影中被误判碰撞。 */
export function mountSurfaceOf(deviceType: string): DeviceMountSurface {
  if (CEILING_MOUNT_TYPES.has(deviceType)) return 'ceiling'
  if (FLOOR_MOUNT_TYPES.has(deviceType)) return 'floor'
  return 'wall'
}

/** 统一规范化设备类型（兼容历史 WiFi AP 别名，未知类型安全归入 `other`）。 */
export function normalizeDeviceType(deviceType: unknown): string {
  if (isDeviceType(deviceType)) return deviceType
  if (isWifiApAlias(deviceType)) return 'ap-node'
  return 'other'
}
