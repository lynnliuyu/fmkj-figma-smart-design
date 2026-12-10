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
  /** Eevee `src/lib/device-types.ts` 固定设备字典值 */
  value: string;
  /** 用户可读中文显示名 */
  labelZh: string;
  /** 中文品类名称（避免在 UI 暴露内部英文枚举） */
  categoryName: string;
  /** Eevee 品类 slug */
  categorySlug: string;
  /** 3D 机电资产 ID（registered in twin-3d/src/assets/mep.ts） */
  assetId: string;
  /** 湿区（厨卫阳台）时的替换资产 ID（如防溅插座） */
  wetAssetId?: string;
  /** 对应的智能控制域分类 */
  smartKind: EeveeSmartKind;
  /** 默认离地安装高度 (mm)；吸顶设备省略 */
  elevationMm?: number;
  /** 若该设备具备覆盖范围（摄像头 / Wi-Fi），给出默认参数 */
  defaultCoverageRangeMm?: number;
  defaultCoverageFovDeg?: number;
  /** 该类设备是否属于 Wi-Fi 网络覆盖源 */
  isWifiSource?: boolean;
  /** 该类设备属于哪一种照明设计模式（用于报价阶段自动推导有/无主灯） */
  lightingHint?: LightingDesignMode;
}

/**
 * Eevee 全量 36 种标准设备与 3D 孪生硬件唯一规范映射表。
 * 必须与宿主仓库 `src/lib/device-types.ts` 的 `DEVICE_TYPES`（36 项）保持 1:1 全覆盖同步。
 */
export const EEVEE_DEVICE_SPECS: readonly EeveeDeviceTypeSpec[] = [
  // 零、人·车·家专项（2 项）
  {
    value: 'ev-charger',
    labelZh: '电动汽车充电桩',
    categoryName: '人车家',
    categorySlug: 'other',
    assetId: 'ev_charger_wallbox',
    smartKind: 'ev_charger',
    elevationMm: 1350,
  },
  {
    value: 'garage-door-ctrl',
    labelZh: '车库门控制器',
    categoryName: '人车家',
    categorySlug: 'other',
    assetId: 'smart_generic_node',
    smartKind: 'garage_door',
    elevationMm: 2200,
  },
  // 一、开关面板（4 项）
  {
    value: 'switch-4',
    labelZh: '四开智能开关',
    categoryName: '智能开关',
    categorySlug: 'switch',
    assetId: 'switch_quad',
    smartKind: 'switch',
    elevationMm: 1300,
  },
  {
    value: 'switch-3',
    labelZh: '三开智能开关',
    categoryName: '智能开关',
    categorySlug: 'switch',
    assetId: 'switch_triple',
    smartKind: 'switch',
    elevationMm: 1300,
  },
  {
    value: 'switch-2',
    labelZh: '双开智能开关',
    categoryName: '智能开关',
    categorySlug: 'switch',
    assetId: 'switch_double',
    smartKind: 'switch',
    elevationMm: 1300,
  },
  {
    value: 'switch-1',
    labelZh: '单开智能开关',
    categoryName: '智能开关',
    categorySlug: 'switch',
    assetId: 'switch_single',
    smartKind: 'switch',
    elevationMm: 1300,
  },

  // 二、插座面板（3 项）
  {
    value: 'socket-usb',
    labelZh: 'USB 智能插座',
    categoryName: '插座面板',
    categorySlug: 'socket',
    assetId: 'socket_usb',
    wetAssetId: 'socket_splash',
    smartKind: 'socket',
    elevationMm: 350,
  },
  {
    value: 'socket-double',
    labelZh: '双联五孔插座',
    categoryName: '插座面板',
    categorySlug: 'socket',
    assetId: 'socket_double_panel',
    wetAssetId: 'socket_splash',
    smartKind: 'socket',
    elevationMm: 350,
  },
  {
    value: 'socket',
    labelZh: '五孔插座',
    categoryName: '插座面板',
    categorySlug: 'socket',
    assetId: 'socket_general',
    wetAssetId: 'socket_splash',
    smartKind: 'socket',
    elevationMm: 350,
  },

  // 三、智能照明（9 项）
  {
    value: 'spotlight',
    labelZh: '防眩射灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'spotlight_fixture',
    smartKind: 'light_no_main',
    lightingHint: 'no_main_light',
  },
  {
    value: 'track-light',
    labelZh: '磁吸轨道灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'track_light_bar',
    smartKind: 'light_no_main',
    lightingHint: 'no_main_light',
  },
  {
    value: 'downlight',
    labelZh: '深杯筒灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'downlight_fixture',
    smartKind: 'light_no_main',
    lightingHint: 'no_main_light',
  },
  {
    value: 'ceiling-light',
    labelZh: '智能吸顶灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'ceiling_light',
    smartKind: 'light_main',
    lightingHint: 'main_light',
  },
  {
    value: 'pendant-light',
    labelZh: '餐厅吊灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'pendant_light',
    smartKind: 'light_main',
  },
  {
    value: 'wall-light',
    labelZh: '氛围壁灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'wall_light_fixture',
    smartKind: 'light_no_main',
    elevationMm: 1850,
  },
  {
    value: 'panel-light',
    labelZh: '厨卫平板灯',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'panel_light_fixture',
    smartKind: 'light_main',
    lightingHint: 'main_light',
  },
  {
    value: 'light-strip',
    labelZh: '线性暗藏灯带',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'light_strip_bar',
    smartKind: 'light_strip',
    elevationMm: 2520,
  },
  {
    value: 'other-light',
    labelZh: '其他智能灯具',
    categoryName: '智能照明',
    categorySlug: 'lighting',
    assetId: 'spotlight_fixture',
    smartKind: 'light_no_main',
  },

  // 四、环境与安防传感（5 项）
  {
    value: 'motion-sensor',
    labelZh: '人体存在传感器',
    categoryName: '环境传感',
    categorySlug: 'sensor',
    assetId: 'sensor_motion',
    smartKind: 'sensor',
    elevationMm: 2480,
    defaultCoverageRangeMm: 5000,
    defaultCoverageFovDeg: 120,
  },
  {
    value: 'smoke-sensor',
    labelZh: '烟雾报警传感器',
    categoryName: '环境传感',
    categorySlug: 'sensor',
    assetId: 'sensor_smoke',
    smartKind: 'sensor',
  },
  {
    value: 'water-sensor',
    labelZh: '水浸漏水传感器',
    categoryName: '环境传感',
    categorySlug: 'sensor',
    assetId: 'sensor_water',
    smartKind: 'sensor',
    elevationMm: 15,
  },
  {
    value: 'temp-sensor',
    labelZh: '温湿度传感器',
    categoryName: '环境传感',
    categorySlug: 'sensor',
    assetId: 'sensor_climate',
    smartKind: 'sensor',
    elevationMm: 1450,
  },
  {
    value: 'contact-sensor',
    labelZh: '门窗磁传感器',
    categoryName: '环境传感',
    categorySlug: 'sensor',
    assetId: 'sensor_contact',
    smartKind: 'sensor',
    elevationMm: 2020,
  },

  // 五、门锁门禁（2 项）
  {
    value: 'smart-lock',
    labelZh: '智能门锁',
    categoryName: '智能门锁',
    categorySlug: 'lock',
    assetId: 'smart_lock_hardware',
    smartKind: 'lock',
    elevationMm: 1050,
  },
  {
    value: 'doorbell',
    labelZh: '可视智能门铃',
    categoryName: '智能门锁',
    categorySlug: 'lock',
    assetId: 'smart_doorbell',
    smartKind: 'lock',
    elevationMm: 1450,
  },

  // 六、安防监控（1 项）
  {
    value: 'camera',
    labelZh: '智能监控摄像头',
    categoryName: '安防监控',
    categorySlug: 'security',
    assetId: 'smart_camera',
    smartKind: 'camera',
    elevationMm: 2250,
    defaultCoverageRangeMm: 5500,
    defaultCoverageFovDeg: 84,
  },

  // 七、窗帘遮阳（1 项）
  {
    value: 'curtain-track',
    labelZh: '电动窗帘轨',
    categoryName: '窗帘电轨',
    categorySlug: 'curtain',
    assetId: 'curtain_motor',
    smartKind: 'curtain',
    elevationMm: 2520,
  },

  // 八、网关与中控（3 项）
  {
    value: 'speaker',
    labelZh: '智能音箱',
    categoryName: '网关中控',
    categorySlug: 'gateway',
    assetId: 'smart_speaker',
    smartKind: 'gateway',
    elevationMm: 820,
  },
  {
    value: 'touch-panel',
    labelZh: '智能中控屏',
    categoryName: '网关中控',
    categorySlug: 'gateway',
    assetId: 'smart_control_panel',
    smartKind: 'gateway',
    elevationMm: 1350,
  },
  {
    value: 'gateway',
    labelZh: '智能主机网关',
    categoryName: '网关中控',
    categorySlug: 'gateway',
    assetId: 'smart_gateway',
    smartKind: 'gateway',
    elevationMm: 1250,
  },

  // 九、网络覆盖（4 项）
  {
    value: 'ac-router',
    labelZh: 'AC 主路由',
    categoryName: '全屋网络',
    categorySlug: 'network',
    assetId: 'wifi_ac_router',
    smartKind: 'network',
    elevationMm: 500,
    defaultCoverageRangeMm: 6500,
    isWifiSource: true,
  },
  {
    value: 'ceiling-ap',
    labelZh: '吸顶 Wi-Fi AP',
    categoryName: '全屋网络',
    categorySlug: 'network',
    assetId: 'wifi_ceiling_ap',
    smartKind: 'network',
    defaultCoverageRangeMm: 5800,
    isWifiSource: true,
  },
  {
    value: 'ap-node',
    labelZh: '86 面板 AP',
    categoryName: '全屋网络',
    categorySlug: 'network',
    assetId: 'wifi_ap_panel',
    smartKind: 'network',
    elevationMm: 350,
    defaultCoverageRangeMm: 4200,
    isWifiSource: true,
  },
  {
    value: 'network-panel',
    labelZh: '千兆信息面板',
    categoryName: '全屋网络',
    categorySlug: 'network',
    assetId: 'network_panel',
    smartKind: 'socket',
    elevationMm: 350,
  },

  // 十、暖通控制（1 项）
  {
    value: 'vrf-controller',
    labelZh: '中央空调温控器',
    categoryName: '暖通控制',
    categorySlug: 'vrf',
    assetId: 'vrf_thermostat',
    smartKind: 'ac',
    elevationMm: 1350,
  },

  // 十一、其他设备（1 项）
  {
    value: 'other',
    labelZh: '其他智能设备',
    categoryName: '其他设备',
    categorySlug: 'other',
    assetId: 'smart_generic_node',
    smartKind: 'other',
    elevationMm: 1200,
  },
] as const;

const SPEC_BY_TYPE = new Map<string, EeveeDeviceTypeSpec>(
  EEVEE_DEVICE_SPECS.map((s) => [s.value, s])
);

const FALLBACK_SPEC = SPEC_BY_TYPE.get('other')!;

/** 按 Eevee deviceType 查询 3D 投影与交互唯一规范；兼容 wifi-ap / ap 等旧别名 */
export function resolveEeveeDeviceSpec(deviceType: string): EeveeDeviceTypeSpec {
  const exact = SPEC_BY_TYPE.get(deviceType);
  if (exact) return exact;
  const trimmed = deviceType.trim();
  if (/^(?:wi[\s-]?fi[\s-]?)?ap$/i.test(trimmed)) {
    return SPEC_BY_TYPE.get('ap-node')!;
  }
  return FALLBACK_SPEC;
}

export const EEVEE_DEVICE_TYPE_VALUES = EEVEE_DEVICE_SPECS.map((s) => s.value);
