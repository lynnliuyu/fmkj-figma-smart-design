import type { LightingDesignMode } from '../core/types';

export type EeveeSmartKind =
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
  | 'ev_charger'
  | 'garage_door'
  | 'other';

export interface EeveeDeviceTypeSpec {
  value: string;
  labelZh: string;
  categoryName: string;
  categorySlug: string;
  assetId: string;
  wetAssetId?: string;
  smartKind: EeveeSmartKind;
  elevationMm?: number;
  defaultCoverageRangeMm?: number;
  defaultCoverageFovDeg?: number;
  isWifiSource?: boolean;
  lightingHint?: LightingDesignMode;
}

const CAT = {
  car: ['人车家', 'other'],
  switch: ['智能开关', 'switch'],
  socket: ['插座面板', 'socket'],
  lighting: ['智能照明', 'lighting'],
  sensor: ['环境传感', 'sensor'],
  lock: ['智能门锁', 'lock'],
  security: ['安防监控', 'security'],
  curtain: ['窗帘电轨', 'curtain'],
  gateway: ['网关中控', 'gateway'],
  network: ['全屋网络', 'network'],
  vrf: ['暖通控制', 'vrf'],
  other: ['其他设备', 'other'],
} as const;

const spec = (
  value: string,
  labelZh: string,
  cat: keyof typeof CAT,
  assetId: string,
  smartKind: EeveeSmartKind,
  extra?: Partial<Omit<EeveeDeviceTypeSpec, 'value' | 'labelZh' | 'categoryName' | 'categorySlug' | 'assetId' | 'smartKind'>>,
): EeveeDeviceTypeSpec => ({
  value,
  labelZh,
  categoryName: CAT[cat][0],
  categorySlug: CAT[cat][1],
  assetId,
  smartKind,
  ...extra,
});

/** Eevee 全量 36 种标准设备与 3D 孪生硬件唯一规范映射表（与宿主 src/lib/device-types.ts 1:1 同步） */
export const EEVEE_DEVICE_SPECS: readonly EeveeDeviceTypeSpec[] = [
  // 人·车·家（2）
  spec('ev-charger', '电动汽车充电桩', 'car', 'ev_charger_wallbox', 'ev_charger', { elevationMm: 1350 }),
  spec('garage-door-ctrl', '车库门控制器', 'car', 'smart_generic_node', 'garage_door', { elevationMm: 2200 }),
  // 开关面板（4）
  spec('switch-4', '四开智能开关', 'switch', 'switch_quad', 'switch', { elevationMm: 1300 }),
  spec('switch-3', '三开智能开关', 'switch', 'switch_triple', 'switch', { elevationMm: 1300 }),
  spec('switch-2', '双开智能开关', 'switch', 'switch_double', 'switch', { elevationMm: 1300 }),
  spec('switch-1', '单开智能开关', 'switch', 'switch_single', 'switch', { elevationMm: 1300 }),
  // 插座面板（3）
  spec('socket-usb', 'USB 智能插座', 'socket', 'socket_usb', 'socket', { wetAssetId: 'socket_splash', elevationMm: 350 }),
  spec('socket-double', '双联五孔插座', 'socket', 'socket_double_panel', 'socket', { wetAssetId: 'socket_splash', elevationMm: 350 }),
  spec('socket', '五孔插座', 'socket', 'socket_general', 'socket', { wetAssetId: 'socket_splash', elevationMm: 350 }),
  // 智能照明（9）
  spec('spotlight', '防眩射灯', 'lighting', 'spotlight_fixture', 'light_no_main', { lightingHint: 'no_main_light' }),
  spec('track-light', '磁吸轨道灯', 'lighting', 'track_light_bar', 'light_no_main', { lightingHint: 'no_main_light' }),
  spec('downlight', '深杯筒灯', 'lighting', 'downlight_fixture', 'light_no_main', { lightingHint: 'no_main_light' }),
  spec('ceiling-light', '智能吸顶灯', 'lighting', 'ceiling_light', 'light_main', { lightingHint: 'main_light' }),
  spec('pendant-light', '餐厅吊灯', 'lighting', 'pendant_light', 'light_main'),
  spec('wall-light', '氛围壁灯', 'lighting', 'wall_light_fixture', 'light_no_main', { elevationMm: 1850 }),
  spec('panel-light', '厨卫平板灯', 'lighting', 'panel_light_fixture', 'light_main', { lightingHint: 'main_light' }),
  spec('light-strip', '线性暗藏灯带', 'lighting', 'light_strip_bar', 'light_strip', { elevationMm: 2520 }),
  spec('other-light', '其他智能灯具', 'lighting', 'spotlight_fixture', 'light_no_main'),
  // 环境与安防传感（5）
  spec('motion-sensor', '人体存在传感器', 'sensor', 'sensor_motion', 'sensor', { elevationMm: 2480, defaultCoverageRangeMm: 5000, defaultCoverageFovDeg: 120 }),
  spec('smoke-sensor', '烟雾报警传感器', 'sensor', 'sensor_smoke', 'sensor'),
  spec('water-sensor', '水浸漏水传感器', 'sensor', 'sensor_water', 'sensor', { elevationMm: 15 }),
  spec('temp-sensor', '温湿度传感器', 'sensor', 'sensor_climate', 'sensor', { elevationMm: 1450 }),
  spec('contact-sensor', '门窗磁传感器', 'sensor', 'sensor_contact', 'sensor', { elevationMm: 2020 }),
  // 门锁门禁 / 安防监控 / 窗帘（4）
  spec('smart-lock', '智能门锁', 'lock', 'smart_lock_hardware', 'lock', { elevationMm: 1050 }),
  spec('doorbell', '可视智能门铃', 'lock', 'smart_doorbell', 'lock', { elevationMm: 1450 }),
  spec('camera', '智能监控摄像头', 'security', 'smart_camera', 'camera', { elevationMm: 2250, defaultCoverageRangeMm: 5500, defaultCoverageFovDeg: 84 }),
  spec('curtain-track', '电动窗帘轨', 'curtain', 'curtain_motor', 'curtain', { elevationMm: 2520 }),
  // 网关与中控（3）
  spec('speaker', '智能音箱', 'gateway', 'smart_speaker', 'gateway', { elevationMm: 820 }),
  spec('touch-panel', '智能中控屏', 'gateway', 'smart_control_panel', 'gateway', { elevationMm: 1350 }),
  spec('gateway', '智能主机网关', 'gateway', 'smart_gateway', 'gateway', { elevationMm: 1250 }),
  // 网络覆盖（4）
  spec('ac-router', 'AC 主路由', 'network', 'wifi_ac_router', 'network', { elevationMm: 500, defaultCoverageRangeMm: 8200, isWifiSource: true }),
  spec('ceiling-ap', '吸顶 Wi-Fi AP', 'network', 'wifi_ceiling_ap', 'network', { defaultCoverageRangeMm: 7500, isWifiSource: true }),
  spec('ap-node', '86 面板 AP', 'network', 'wifi_ap_panel', 'network', { elevationMm: 350, defaultCoverageRangeMm: 5400, isWifiSource: true }),
  spec('network-panel', '千兆信息面板', 'network', 'network_panel', 'socket', { elevationMm: 350 }),
  // 暖通控制 & 其他（2）
  spec('vrf-controller', '中央空调温控器', 'vrf', 'vrf_thermostat', 'ac', { elevationMm: 1350 }),
  spec('other', '其他智能设备', 'other', 'smart_generic_node', 'other', { elevationMm: 1200 }),
] as const;

const SPEC_BY_TYPE = new Map<string, EeveeDeviceTypeSpec>(EEVEE_DEVICE_SPECS.map((s) => [s.value, s]));
const FALLBACK_SPEC = SPEC_BY_TYPE.get('other')!;

/** 按 Eevee deviceType 查询 3D 投影与交互唯一规范；兼容 wifi-ap / ap 等旧别名 */
export function resolveEeveeDeviceSpec(deviceType: string): EeveeDeviceTypeSpec {
  const exact = SPEC_BY_TYPE.get(deviceType);
  if (exact) return exact;
  if (deviceType === 'smoke_sensor' || deviceType === 'gas_sensor') return SPEC_BY_TYPE.get('smoke-sensor')!;
  if (deviceType === 'water_leak_sensor') return SPEC_BY_TYPE.get('water-sensor')!;
  if (/^(?:wi[\s-]?fi[\s-]?)?ap$/i.test(deviceType.trim())) return SPEC_BY_TYPE.get('ap-node')!;
  return FALLBACK_SPEC;
}

export const EEVEE_DEVICE_TYPE_VALUES = EEVEE_DEVICE_SPECS.map((s) => s.value);
