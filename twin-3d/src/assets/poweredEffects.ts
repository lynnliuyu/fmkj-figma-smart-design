import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type {
  AssetDefinition,
  CompiledFloorPlan,
  DimensionsMm,
  PoweredFxCategoryId,
  PoweredFxSpec,
} from '../core/types';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import {
  buildCrossedRibbonGeometry,
  buildHoloCornerBracketsGeometry,
  buildStardustPointsGeometry,
  createHoloHudRingShaderMaterial,
  createHoloScreenScanShaderMaterial,
  createLaserStreamShaderMaterial,
  createMicroStardustShaderMaterial,
  createSoftVolumetricConeShaderMaterial,
  deriveOpticalColors,
  OPTICAL_PALETTES,
} from './poweredFxShaders';

export interface PoweredFxCategoryMeta {
  id: PoweredFxCategoryId;
  order: number;
  titleZh: string;
  subtitleZh: string;
  accentColor: number;
  showcaseAssetId: string;
}

/** 资产库 12 大类核心用电设备元数据（用于统一注册、展台陈列与验收校验） */
export const POWERED_FX_CATEGORIES: readonly PoweredFxCategoryMeta[] = [
  {
    id: 'hvac_ac',
    order: 1,
    titleZh: '空调暖通',
    subtitleZh: '空气动力学激光微流丝 + 出风温控光丝 + 顺流星尘',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'ac_wall_indoor',
  },
  {
    id: 'air_purifier',
    order: 2,
    titleZh: '空气净化器',
    subtitleZh: '全息 AQI 精密脉冲光刃环 + 螺旋洁净微流丝 + 玉白星尘',
    accentColor: 0x22e5a8,
    showcaseAssetId: 'air_purifier',
  },
  {
    id: 'range_hood',
    order: 3,
    titleZh: '抽油烟机',
    subtitleZh: '柔羽化暖白灶台光幕 + 收束上升吸气激光微流丝',
    accentColor: 0xf5c77e,
    showcaseAssetId: 'range_hood',
  },
  {
    id: 'washer_dryer',
    order: 4,
    titleZh: '洗烘一体机',
    subtitleZh: '双层激光 HUD 刻度扫描细环 + 高速相干水波弧 + 进度激光丝',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'washer_dryer',
  },
  {
    id: 'fridge',
    order: 5,
    titleZh: '双开门冰箱',
    subtitleZh: '门缝发丝冰白激光线 + 下沉冷气微流丝与冰晶星尘',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'fridge_double',
  },
  {
    id: 'tv_media',
    order: 6,
    titleZh: '电视影音',
    subtitleZh: '超薄屏幕相干扫描流光 + 墙背柔羽化 Ambilight 光晕',
    accentColor: 0x60a5fa,
    showcaseAssetId: 'tv_wall',
  },
  {
    id: 'curtain',
    order: 7,
    titleZh: '电动窗帘',
    subtitleZh: '导轨香槟激光微流丝 + 同步滑行星尘微光点',
    accentColor: 0xf5c77e,
    showcaseAssetId: 'curtain_motor',
  },
  {
    id: 'lock_door',
    order: 8,
    titleZh: '智能门锁门窗',
    subtitleZh: '微型生物识别激光扫线 + 全息脉冲解锁细环',
    accentColor: 0x22e5a8,
    showcaseAssetId: 'smart_lock_hardware',
  },
  {
    id: 'smart_switch',
    order: 9,
    titleZh: '智能开关',
    subtitleZh: '1/2/3/4 开极细按键激光微框 + 柔羽化暖白背光',
    accentColor: 0xf5c77e,
    showcaseAssetId: 'switch_quad',
  },
  {
    id: 'smart_panel',
    order: 10,
    titleZh: '中控屏与音箱',
    subtitleZh: '10"/4" 全息扫描微光边角光点 + 音箱雷达声波细环',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'smart_panel_10',
  },
  {
    id: 'smart_bath',
    order: 11,
    titleZh: '智能卫浴',
    subtitleZh: '马桶贴地光学氛围细环 + 花洒垂直光丝水幕流线',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'toilet_standard',
  },
  {
    id: 'network_sensor_light',
    order: 12,
    titleZh: '网络传感灯具',
    subtitleZh: '全息雷达外扩双细环 + 扫描弧段 + 3000K 柔羽化光幕',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'wifi_ac_router',
  },
] as const;

/** 资产库全部用电设备资产 ID → 统一三态特效声明（排除普通强电插座 socket_*） */
export const POWERED_ASSET_FX_MAP: Readonly<Record<string, PoweredFxSpec>> = {
  // 1. 空调暖通
  ac_wall_indoor: {
    category: 'hvac_ac',
    accentColor: 0x38d9ff,
    secondaryColor: 0xf5c77e,
    actionHintZh: '点击启停空调送风',
    runningLabelZh: '送风运行中 · 空气动力学微流丝与顺流星尘',
    standbyLabelZh: '空调待机中',
    animated: true,
    defaultActive: true,
  },
  vrf_thermostat: {
    category: 'hvac_ac',
    accentColor: 0x38d9ff,
    secondaryColor: 0xf5c77e,
    actionHintZh: '点击切换暖通控温',
    runningLabelZh: '恒温联动中 · 精密温控激光流丝点亮',
    standbyLabelZh: '温控待机中',
    animated: true,
  },

  // 2. 空气净化器
  air_purifier: {
    category: 'air_purifier',
    accentColor: 0x22e5a8,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击启停空气净化',
    runningLabelZh: '洁净净化中 · 全息 AQI 光刃环与螺旋洁净微流丝',
    standbyLabelZh: '净化器待机 · 监测守候',
    animated: true,
    defaultActive: true,
  },

  // 3. 抽油烟机
  range_hood: {
    category: 'range_hood',
    accentColor: 0xf5c77e,
    secondaryColor: 0xfff7e6,
    actionHintZh: '点击启停油烟机抽排',
    runningLabelZh: '强力抽排中 · 柔羽化灶台光幕与收束吸气微流丝',
    standbyLabelZh: '油烟机关闭',
    animated: true,
    defaultActive: true,
  },

  // 4. 洗烘一体机
  washer_dryer: {
    category: 'washer_dryer',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击启停洗烘程序',
    runningLabelZh: '洗烘运转中 · 双层激光 HUD 刻度扫描环与进度光丝',
    standbyLabelZh: '洗烘机待机',
    animated: true,
    defaultActive: true,
  },

  // 5. 双开门冰箱
  fridge_double: {
    category: 'fridge',
    accentColor: 0x38d9ff,
    secondaryColor: 0xe8f8ff,
    actionHintZh: '点击切换速冷保鲜 / 节能静默',
    runningLabelZh: '零度保鲜中 · 门缝冰白激光线与下沉冷气微流丝',
    standbyLabelZh: '节能静默中',
    animated: true,
    defaultActive: true,
  },

  // 6. 电视 / 影音
  tv_wall: {
    category: 'tv_media',
    accentColor: 0x60a5fa,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击开关电视与溢彩',
    runningLabelZh: '观影点亮中 · 屏幕相干扫描流光与墙背柔羽化溢彩',
    standbyLabelZh: '电视息屏待机',
    animated: true,
    defaultActive: true,
  },

  // 7. 电动窗帘 & 电机
  curtain_motor: {
    category: 'curtain',
    accentColor: 0xf5c77e,
    secondaryColor: 0xfff7e6,
    actionHintZh: '点击开合电动窗帘',
    runningLabelZh: '窗帘展开中 · 导轨香槟激光流光丝与滑行微光点',
    standbyLabelZh: '窗帘合拢遮光',
    animated: true,
    defaultActive: true,
  },

  // 8. 智能门锁 & 门窗磁 / 门铃
  smart_lock_hardware: {
    category: 'lock_door',
    accentColor: 0x22e5a8,
    secondaryColor: 0xf5c77e,
    actionHintZh: '点击开锁 / 反锁入户门',
    runningLabelZh: '已开锁 · 全息生物识别扫线与解锁脉冲细环',
    standbyLabelZh: '已反锁布防',
    animated: true,
    defaultActive: true,
  },
  sensor_contact: {
    category: 'lock_door',
    accentColor: 0x22e5a8,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击模拟门窗开合',
    runningLabelZh: '门窗开启 · 光学传感微光扫线',
    standbyLabelZh: '门窗闭合守护',
    animated: true,
  },
  smart_doorbell: {
    category: 'lock_door',
    accentColor: 0x22e5a8,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击触发可视门铃迎宾',
    runningLabelZh: '来客监测中 · 全息迎宾脉冲环与光学扫线',
    standbyLabelZh: '门铃待机守卫',
    animated: true,
  },

  // 9. 智能开关（1/2/3/4 开）
  switch_single: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换单开智能照明',
    runningLabelZh: '回路已点亮 · 极细按键背光激光微框',
    standbyLabelZh: '回路已关闭',
    animated: true,
  },
  switch_double: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换双开智能照明',
    runningLabelZh: '双路已点亮 · 极细双键激光微框',
    standbyLabelZh: '双路已关闭',
    animated: true,
  },
  switch_triple: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换三开情景开关',
    runningLabelZh: '三路情景开启 · 按键激光微框亮显',
    standbyLabelZh: '三路已关闭',
    animated: true,
  },
  switch_quad: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换四开情景面板',
    runningLabelZh: '四路情景点亮 · 全按键极细激光微框',
    standbyLabelZh: '四路已关闭',
    animated: true,
    defaultActive: true,
  },

  // 10. 智能中控屏 & 智能音箱
  smart_panel_10: {
    category: 'smart_panel',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击唤醒 10 寸中控屏',
    runningLabelZh: '中控屏点亮 · 全息扫描微光与边角星尘光点',
    standbyLabelZh: '中控屏息屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_panel_4: {
    category: 'smart_panel',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击唤醒 4 寸智慧屏',
    runningLabelZh: '智慧屏点亮 · 极细扫描微光就绪',
    standbyLabelZh: '智慧屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_control_panel: {
    category: 'smart_panel',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击唤醒智能面板',
    runningLabelZh: '触控屏点亮 · 场景联动光学微框就绪',
    standbyLabelZh: '触控屏待机',
    animated: true,
  },
  smart_speaker: {
    category: 'smart_panel',
    accentColor: 0x60a5fa,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击唤醒语音音箱声波',
    runningLabelZh: '语音聆听中 · 全息雷达声波细环与星尘微光',
    standbyLabelZh: '音箱静默待命',
    animated: true,
    defaultActive: true,
  },

  // 11. 智能卫浴
  toilet_standard: {
    category: 'smart_bath',
    accentColor: 0x38d9ff,
    secondaryColor: 0xf5c77e,
    actionHintZh: '点击切换智能马桶夜灯',
    runningLabelZh: '感应夜灯点亮 · 贴地光学氛围细环与柔光池',
    standbyLabelZh: '马桶节能待机',
    animated: true,
    defaultActive: true,
  },
  shower_set: {
    category: 'smart_bath',
    accentColor: 0x38d9ff,
    secondaryColor: 0xe8f8ff,
    actionHintZh: '点击启停恒温淋浴水雾',
    runningLabelZh: '恒温淋浴中 · 垂直光丝水幕流线与星尘水滴',
    standbyLabelZh: '花洒关闭',
    animated: true,
    defaultActive: true,
  },

  // 12. 网络 AP / 传感器 / 照明灯具
  wifi_ac_router: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    secondaryColor: 0xe8f8ff,
    actionHintZh: '点击展示主路由信号脉冲',
    runningLabelZh: '高速组网中 · 全息雷达外扩双细环与扫描光弧',
    standbyLabelZh: '网络节点待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ceiling_ap: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击展示吸顶 AP 信号环',
    runningLabelZh: '吸顶漫游覆盖中 · 全息雷达双细环扫描',
    standbyLabelZh: 'AP 待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ap_panel: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击展示面板 AP 覆盖',
    runningLabelZh: '面板 AP 满格发射中 · 雷达细环扫描',
    standbyLabelZh: '面板 AP 待机',
    animated: true,
  },
  smart_gateway: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看本地中枢心跳',
    runningLabelZh: '本地中枢在线 · 精密雷达心跳细环',
    standbyLabelZh: '网关待机',
    animated: true,
  },
  network_panel: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看网口链路状态',
    runningLabelZh: '千兆链路在线',
    standbyLabelZh: '端口待机',
  },
  smart_camera: {
    category: 'network_sensor_light',
    accentColor: 0x22e5a8,
    actionHintZh: '点击启停安防摄像头巡航',
    runningLabelZh: '巡航守护中 · 翡翠全息雷达扫描细环',
    standbyLabelZh: '隐私遮蔽休眠',
    animated: true,
    defaultActive: true,
  },
  sensor_motion: {
    category: 'network_sensor_light',
    accentColor: 0x22e5a8,
    actionHintZh: '点击测试毫米波存在探测',
    runningLabelZh: '人体存在感应中 · 翡翠精密雷达扫描细环',
    standbyLabelZh: '无人静默监测',
    animated: true,
  },
  sensor_smoke: {
    category: 'network_sensor_light',
    accentColor: 0xfb7185,
    secondaryColor: 0x22e5a8,
    actionHintZh: '点击测试烟感声光自检',
    runningLabelZh: '烟雾监测警戒 · 精密脉冲雷达细环',
    standbyLabelZh: '安全守护',
    animated: true,
  },
  sensor_water: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    secondaryColor: 0xfb7185,
    actionHintZh: '点击测试水浸告警自检',
    runningLabelZh: '水浸预警激活 · 全息波纹细环',
    standbyLabelZh: '干爽守护中',
    animated: true,
  },
  sensor_climate: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看环境传感采样',
    runningLabelZh: '温湿度实时采集中 · 雷达微环扫描',
    standbyLabelZh: '低功耗采样中',
    animated: true,
  },
  smart_generic_node: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击测试智能节点联动',
    runningLabelZh: '节点联动在线',
    standbyLabelZh: '节点待机',
    animated: true,
  },
  distribution_box: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击查看强电总控状态',
    runningLabelZh: '全屋回路供电正常',
    standbyLabelZh: '监测待机',
    animated: true,
  },
  weak_current_box: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看弱电光纤链路',
    runningLabelZh: '光纤与局域网运行中',
    standbyLabelZh: '弱电箱待机',
    animated: true,
  },
  ceiling_light: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关吸顶主灯',
    runningLabelZh: '照明已点亮 · 3000K 柔羽化光幕与光池',
    standbyLabelZh: '照明已关闭',
  },
  pendant_light: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关线性吊灯',
    runningLabelZh: '餐桌暖光点亮中',
    standbyLabelZh: '吊灯已关闭',
  },
  panel_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfff7e6,
    actionHintZh: '点击开关平板灯',
    runningLabelZh: '厨卫无影照明点亮中',
    standbyLabelZh: '平板灯关闭',
  },
  downlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关防眩筒灯',
    runningLabelZh: '防眩筒灯 3000K 柔光洗亮',
    standbyLabelZh: '筒灯关闭',
  },
  spotlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关深杯射灯',
    runningLabelZh: '射灯柔羽化光幕与地面光池点亮',
    standbyLabelZh: '射灯关闭',
    defaultActive: true,
  },
  track_light_bar: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关磁吸轨道灯',
    runningLabelZh: '磁吸轨道线性暖光点亮',
    standbyLabelZh: '轨道灯关闭',
  },
  wall_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关洗墙壁灯',
    runningLabelZh: '上下柔羽化洗墙光晕点亮',
    standbyLabelZh: '壁灯关闭',
  },
  light_strip_bar: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关暗藏灯带',
    runningLabelZh: '3000K 线性暗藏氛围灯带点亮',
    standbyLabelZh: '灯带关闭',
  },
};

export function getPoweredFxSpec(assetId: string): PoweredFxSpec | undefined {
  return POWERED_ASSET_FX_MAP[assetId];
}

/** 在资产注册阶段自动挂载所有用电设备的 `poweredFx` 元数据 */
export function attachPoweredFxMetadata(assets: AssetDefinition[]): void {
  for (const asset of assets) {
    const spec = POWERED_ASSET_FX_MAP[asset.id];
    if (spec) {
      asset.poweredFx = spec;
    }
  }
}

// ============================================================================
// 1. 单个资产的完整三态特效容器（用于资产特效展台 & 住宅运行特效复用）
// ============================================================================

export interface PoweredAssetFxRigOptions {
  /** 供弹性缩放微动作用的宿主模型组（可选） */
  bounceTarget?: THREE.Object3D;
  /** 是否在展台模式中补全附带上下文（如窗帘导轨双翼、门锁门扇） */
  showcaseContext?: boolean;
  /** 仅构建运行特效层（供住宅场景叠加，不重复创建 hover/click 层） */
  activeOnly?: boolean;
}

export interface PoweredAssetFxRig {
  assetId: string;
  spec: PoweredFxSpec;
  root: THREE.Group;
  setHovered: (hovered: boolean) => void;
  triggerClickPulse: (overrideColor?: number) => void;
  setActive: (active: boolean, opts?: { mode?: 'cool' | 'heat' | 'auto' | 'boost' }) => void;
  getState: () => { hovered: boolean; active: boolean; pulseActive: boolean };
  update: (dtSec: number, elapsedSec: number) => boolean;
  dispose: () => void;
}

interface ActiveSlotAnimator {
  update: (elapsedSec: number, active: boolean, mode: string) => void;
}

function getLocalBoundsFromSpec(asset: AssetDefinition, sizeMm: DimensionsMm) {
  const w = mm(sizeMm.width);
  const h = mm(sizeMm.height);
  const d = mm(sizeMm.depth);
  const minY = asset.pivotY === 'center' ? -h * 0.5 : asset.pivotY === 'top' ? -h : 0;
  const maxY = minY + h;
  const minZ = asset.pivotZ === 'back' ? 0 : -d * 0.5;
  const maxZ = minZ + d;
  return {
    w,
    h,
    d,
    minY,
    maxY,
    centerY: (minY + maxY) * 0.5,
    minZ,
    maxZ,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

export function createPoweredAssetFxRig(
  asset: AssetDefinition,
  sizeMm: DimensionsMm = asset.defaultSize,
  options: PoweredAssetFxRigOptions = {}
): PoweredAssetFxRig {
  const spec: PoweredFxSpec =
    asset.poweredFx ??
    POWERED_ASSET_FX_MAP[asset.id] ?? {
      category: 'network_sensor_light',
      accentColor: 0x38d9ff,
      actionHintZh: '点击交互设备',
      runningLabelZh: '运行中',
      standbyLabelZh: '待机中',
      animated: true,
    };

  const root = new THREE.Group();
  root.name = `powered_fx_${asset.id}`;
  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMats.push(m);
    return m;
  };
  const disableRaycast = <T extends THREE.Object3D>(obj: T): T => {
    obj.raycast = () => {};
    return obj;
  };

  const b = getLocalBoundsFromSpec(asset, sizeMm);
  const footprintR = Math.max(0.16, Math.hypot(b.w, b.d) * 0.54);
  const specOptical = deriveOpticalColors(spec.accentColor);

  // ---- A. 悬停态图层（8 角精密全息取景细角标 + 贴地全息雷达扫描细环，移开严格 0 残留） ----
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'fx_hover_layer';
  hoverGroup.visible = false;
  let hoverBracketMat: THREE.LineBasicMaterial | null = null;
  let hoverRadarMat: THREE.ShaderMaterial | null = null;

  // ---- B. 点击脉冲图层（高速外扩 GLSL 激光冲击波细环 + 全息角标瞬闪 + 克制弹性微动） ----
  const pulseGroup = new THREE.Group();
  pulseGroup.name = 'fx_click_pulse_layer';
  pulseGroup.visible = false;
  let pulseWaveMat: THREE.ShaderMaterial | null = null;
  let pulseFlashBracketMat: THREE.LineBasicMaterial | null = null;
  let pulseFlashBrackets: THREE.LineSegments | null = null;

  if (!options.activeOnly) {
    const pad = Math.min(0.04, Math.max(0.018, Math.min(b.w, b.h, b.d) * 0.09));
    const bracketsGeo = trackGeo(
      buildHoloCornerBracketsGeometry(b.w + pad * 2, b.h + pad * 2, b.d + pad * 2, 0.24)
    );
    hoverBracketMat = trackMat(
      new THREE.LineBasicMaterial({
        color: specOptical.core,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const hoverBrackets = disableRaycast(new THREE.LineSegments(bracketsGeo, hoverBracketMat));
    hoverBrackets.position.set(0, b.centerY, b.centerZ);
    hoverBrackets.renderOrder = 25;
    hoverGroup.add(hoverBrackets);

    const radarSize = footprintR * 2.75;
    const radarGeo = trackGeo(new THREE.PlaneGeometry(radarSize, radarSize));
    radarGeo.rotateX(-Math.PI / 2);
    hoverRadarMat = trackMat(
      createHoloHudRingShaderMaterial({
        coreColor: specOptical.core.getHex(),
        haloColor: specOptical.halo.getHex(),
        opacity: 0.92,
        radius1: 0.84,
        thickness1: 0.009,
        radius2: 0.68,
        thickness2: 0.007,
        tickCount: 8,
        tickDuty: 0.36,
        rotSpeed1: -0.4,
        rotSpeed2: 2.2,
        sweepArc: 1.9,
        sweepFill: 0.11,
        expandMode: 0,
        intensity: 1.62,
      })
    );
    const hoverRadar = disableRaycast(new THREE.Mesh(radarGeo, hoverRadarMat));
    hoverRadar.position.set(0, b.minY + 0.016, b.centerZ);
    hoverRadar.renderOrder = 23;
    hoverGroup.add(hoverRadar);
    root.add(hoverGroup);

    // 点击高速外扩激光冲击波细环（零粗 TorusGeometry）
    const waveSize = footprintR * 4.4;
    const waveGeo = trackGeo(new THREE.PlaneGeometry(waveSize, waveSize));
    waveGeo.rotateX(-Math.PI / 2);
    pulseWaveMat = trackMat(
      createHoloHudRingShaderMaterial({
        coreColor: specOptical.core.getHex(),
        haloColor: specOptical.halo.getHex(),
        opacity: 0.98,
        thickness1: 0.0095,
        thickness2: 0.007,
        expandMode: 2,
        intensity: 1.72,
      })
    );
    const pulseWaveMesh = disableRaycast(new THREE.Mesh(waveGeo, pulseWaveMat));
    pulseWaveMesh.position.set(0, b.minY + 0.022, b.centerZ);
    pulseWaveMesh.renderOrder = 27;
    pulseGroup.add(pulseWaveMesh);

    const flashGeo = trackGeo(
      buildHoloCornerBracketsGeometry(b.w + pad * 2.6, b.h + pad * 2.6, b.d + pad * 2.6, 0.28)
    );
    pulseFlashBracketMat = trackMat(
      new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })
    );
    pulseFlashBrackets = disableRaycast(new THREE.LineSegments(flashGeo, pulseFlashBracketMat));
    pulseFlashBrackets.position.set(0, b.centerY, b.centerZ);
    pulseFlashBrackets.renderOrder = 28;
    pulseGroup.add(pulseFlashBrackets);
    root.add(pulseGroup);
  }

  // ---- C. 运行态精密光学 3D 特效图层（12 大类全自定义 GLSL ShaderMaterial） ----
  const activeGroup = new THREE.Group();
  activeGroup.name = 'fx_active_layer';
  activeGroup.visible = false;
  root.add(activeGroup);

  const animators: ActiveSlotAnimator[] = [];

  const buildCategoryActiveFx = () => {
    switch (spec.category) {
      case 'hvac_ac': {
        // 1. 壁挂空调：6 股空气动力学弯曲激光微流丝 + 出风口发丝温控光丝 + 28 颗顺流高速星尘
        const outletY = b.minY + 0.032;
        const outletZ = b.maxZ + 0.012;
        const streamMats: THREE.ShaderMaterial[] = [];
        const laneCount = 6;
        const scaleSpan = Math.min(1.15, Math.max(0.28, b.w / 0.86));
        const halfSpan = b.w * 0.4;

        for (let i = 0; i < laneCount; i++) {
          const u = (i / (laneCount - 1)) * 2 - 1; // -1 .. +1
          const x0 = u * halfSpan;
          const archBoost = 1 - Math.abs(u) * 0.18;
          const reachZ = (1.02 + 0.24 * archBoost) * scaleSpan * (i % 2 === 0 ? 1.0 : 0.92);
          const dropY = (0.46 + 0.18 * (1 - Math.abs(u) * 0.35)) * scaleSpan;
          const fanOutX = u * 0.22 * scaleSpan;

          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x0, outletY, outletZ),
            new THREE.Vector3(x0 + fanOutX * 0.26, outletY - dropY * 0.12, outletZ + reachZ * 0.32),
            new THREE.Vector3(x0 + fanOutX * 0.68, outletY - dropY * 0.48, outletZ + reachZ * 0.72),
            new THREE.Vector3(x0 + fanOutX, outletY - dropY, outletZ + reachZ),
          ]);
          const ribbonGeo = trackGeo(buildCrossedRibbonGeometry(curve, 0.028, 44));
          const mat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.98,
              speed: 1.08 + (i % 3) * 0.12,
              pulseFreq: 2.25,
              phase: i * 0.17,
              corePower: 7.4,
              haloFalloff: 4.3,
              baseVisibility: 0.52,
              intensity: 1.78,
            })
          );
          const mesh = disableRaycast(new THREE.Mesh(ribbonGeo, mat));
          mesh.renderOrder = 20;
          activeGroup.add(mesh);
          streamMats.push(mat);
        }

        // 出风口发丝级高精度温控激光丝
        const ventCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-b.w * 0.4, outletY + 0.012, outletZ + 0.004),
          new THREE.Vector3(0, outletY + 0.012, outletZ + 0.008),
          new THREE.Vector3(b.w * 0.4, outletY + 0.012, outletZ + 0.004),
        ]);
        const ventGeo = trackGeo(buildCrossedRibbonGeometry(ventCurve, 0.011, 24));
        const ventMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.98,
            speed: 0.55,
            pulseFreq: 1.2,
            phase: 0.25,
            corePower: 6.2,
            haloFalloff: 4.8,
            baseVisibility: 0.56,
            intensity: 1.55,
          })
        );
        const ventLine = disableRaycast(new THREE.Mesh(ventGeo, ventMat));
        ventLine.renderOrder = 21;
        activeGroup.add(ventLine);
        streamMats.push(ventMat);

        // 顺流高速星尘微粒（GPU 弧垂轨迹）
        const dustParticles = Array.from({ length: 28 }, (_, idx) => {
          const lane = ((idx % 7) / 6) * 2 - 1;
          const jitter = Math.sin(idx * 12.9898) * 0.024;
          return {
            pos: [lane * halfSpan + jitter, outletY - 0.01, outletZ + 0.02] as [number, number, number],
            phase: (idx / 28 + (idx % 3) * 0.11) % 1,
            size: 10 + (idx % 4) * 2.8,
            param: [1.05 + (idx % 3) * 0.12, 0.54 + (idx % 4) * 0.06, lane * 0.2] as [number, number, number],
          };
        });
        const dustGeo = trackGeo(buildStardustPointsGeometry(dustParticles));
        const dustMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.94,
            sizeScale: 19,
            speed: 0.62,
            flowMode: 2,
            intensity: 1.56,
          })
        );
        const dustPoints = disableRaycast(new THREE.Points(dustGeo, dustMat));
        dustPoints.renderOrder = 22;
        activeGroup.add(dustPoints);

        animators.push({
          update(elapsed, _active, mode) {
            const pal = mode === 'heat' ? OPTICAL_PALETTES.warm : OPTICAL_PALETTES.cool;
            for (const m of streamMats) {
              m.uniforms.uTime.value = elapsed;
              m.uniforms.uCoreColor.value.setHex(pal.core);
              m.uniforms.uHaloColor.value.setHex(pal.halo);
            }
            dustMat.uniforms.uTime.value = elapsed;
            dustMat.uniforms.uCoreColor.value.setHex(pal.core);
            dustMat.uniforms.uHaloColor.value.setHex(pal.halo);
          },
        });
        break;
      }

      case 'air_purifier': {
        // 2. 空气净化器：顶面全息 AQI 脉冲光刃环 + 3 股螺旋洁净微流丝 + 26 颗上升玉白星尘
        const crownR = Math.max(0.115, Math.min(b.w, b.d) * 0.5);

        const aqiGeo = trackGeo(new THREE.PlaneGeometry(crownR * 2.95, crownR * 2.95));
        aqiGeo.rotateX(-Math.PI / 2);
        const aqiMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.eco.core,
            haloColor: OPTICAL_PALETTES.eco.halo,
            opacity: 0.98,
            radius1: 0.78,
            thickness1: 0.01,
            radius2: 0.56,
            thickness2: 0.008,
            tickCount: 24,
            tickDuty: 0.34,
            rotSpeed1: 0.36,
            rotSpeed2: -2.1,
            sweepArc: 2.1,
            sweepFill: 0.12,
            expandMode: 0,
            intensity: 1.65,
          })
        );
        const aqiRing = disableRaycast(new THREE.Mesh(aqiGeo, aqiMat));
        aqiRing.position.set(0, b.maxY + 0.016, b.centerZ);
        aqiRing.renderOrder = 21;
        activeGroup.add(aqiRing);

        // 3 股自下而上螺旋缠绕的极细洁净激光微流丝
        const spiralHost = new THREE.Group();
        spiralHost.position.set(0, b.maxY - 0.06, b.centerZ);
        activeGroup.add(spiralHost);

        const spiralMats: THREE.ShaderMaterial[] = [];
        const helixCount = 3;
        const riseH = 0.88;
        for (let i = 0; i < helixCount; i++) {
          const baseAng = (i / helixCount) * Math.PI * 2;
          const pts: THREE.Vector3[] = [];
          const steps = 14;
          for (let s = 0; s <= steps; s++) {
            const frac = s / steps;
            const ang = baseAng + frac * Math.PI * 2.45;
            const rad = crownR * (0.42 + 0.92 * Math.pow(frac, 0.82));
            pts.push(new THREE.Vector3(Math.cos(ang) * rad, frac * riseH, Math.sin(ang) * rad));
          }
          const curve = new THREE.CatmullRomCurve3(pts);
          const geo = trackGeo(buildCrossedRibbonGeometry(curve, 0.022, 52));
          const mat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.eco.core,
              haloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.98,
              speed: 0.92,
              pulseFreq: 2.1,
              phase: i / helixCount,
              corePower: 7.2,
              haloFalloff: 4.6,
              baseVisibility: 0.52,
              intensity: 1.76,
            })
          );
          const mesh = disableRaycast(new THREE.Mesh(geo, mat));
          mesh.renderOrder = 20;
          spiralHost.add(mesh);
          spiralMats.push(mat);
        }

        // 26 颗上升消隐玉白星尘粒子
        const stardust = Array.from({ length: 26 }, (_, idx) => ({
          pos: [0, b.maxY + 0.01, b.centerZ] as [number, number, number],
          phase: idx / 26,
          size: 9.5 + (idx % 4) * 2.6,
          param: [crownR * (0.78 + (idx % 3) * 0.26), riseH * 1.06, (idx * 2.39996) % (Math.PI * 2)] as [
            number,
            number,
            number,
          ],
        }));
        const dustGeo = trackGeo(buildStardustPointsGeometry(stardust));
        const dustMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.eco.core,
            haloColor: OPTICAL_PALETTES.eco.halo,
            opacity: 0.94,
            sizeScale: 19,
            speed: 0.44,
            flowMode: 1,
            intensity: 1.56,
          })
        );
        const dustPoints = disableRaycast(new THREE.Points(dustGeo, dustMat));
        dustPoints.renderOrder = 22;
        activeGroup.add(dustPoints);

        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const pal = isBoost ? OPTICAL_PALETTES.cool : OPTICAL_PALETTES.eco;
            const speedMult = isBoost ? 1.45 : 1.0;

            aqiMat.uniforms.uTime.value = elapsed * speedMult;
            aqiMat.uniforms.uCoreColor.value.setHex(pal.core);
            aqiMat.uniforms.uHaloColor.value.setHex(pal.halo);
            aqiMat.uniforms.uOpacity.value = 0.88 + 0.1 * Math.sin(elapsed * 2.1);

            spiralHost.rotation.y = elapsed * (isBoost ? 0.52 : 0.32);
            for (const m of spiralMats) {
              m.uniforms.uTime.value = elapsed * speedMult;
              m.uniforms.uCoreColor.value.setHex(pal.core);
              m.uniforms.uHaloColor.value.setHex(pal.halo);
            }
            dustMat.uniforms.uTime.value = elapsed * speedMult;
            dustMat.uniforms.uCoreColor.value.setHex(pal.core);
            dustMat.uniforms.uHaloColor.value.setHex(pal.halo);
          },
        });
        break;
      }

      case 'range_hood': {
        // 3. 抽油烟机：柔羽化暖白灶台光幕 + 4 股向内收束上升吸气微流丝 + 进风激光条 + 上升微粒
        const coneH = 0.72;
        const curtainGeo = trackGeo(new THREE.CylinderGeometry(b.w * 0.24, b.w * 0.54, coneH, 36, 1, true));
        const curtainMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: OPTICAL_PALETTES.warm.halo,
            colorB: OPTICAL_PALETTES.warm.core,
            opacity: 0.24,
            shapeMode: 0,
            fresnelPower: 2.1,
            intensity: 1.22,
          })
        );
        const curtain = disableRaycast(new THREE.Mesh(curtainGeo, curtainMat));
        curtain.position.set(0, b.minY - coneH * 0.5, b.centerZ + 0.04);
        curtain.renderOrder = 17;
        activeGroup.add(curtain);

        const poolGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.18, b.w * 1.18));
        poolGeo.rotateX(-Math.PI / 2);
        const poolMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: OPTICAL_PALETTES.warm.halo,
            colorB: OPTICAL_PALETTES.warm.core,
            opacity: 0.42,
            shapeMode: 2,
            falloff: 3.1,
            intensity: 1.24,
          })
        );
        const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
        pool.position.set(0, b.minY - coneH + 0.02, b.centerZ + 0.06);
        pool.renderOrder = 16;
        activeGroup.add(pool);

        // 4 股由灶台向内收束上升的精密吸气微流丝
        const streamMats: THREE.ShaderMaterial[] = [];
        for (let i = 0; i < 4; i++) {
          const u = (i / 3) * 2 - 1; // -1 .. +1
          const startX = u * b.w * 0.38;
          const endX = u * b.w * 0.12;
          const startZ = b.centerZ + 0.11;
          const endZ = b.centerZ + 0.02;
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(startX, b.minY - coneH + 0.05, startZ),
            new THREE.Vector3(startX * 0.78, b.minY - coneH * 0.62, startZ * 0.85 + endZ * 0.15),
            new THREE.Vector3(endX * 1.35, b.minY - coneH * 0.25, endZ + 0.02),
            new THREE.Vector3(endX, b.minY - 0.01, endZ),
          ]);
          const geo = trackGeo(buildCrossedRibbonGeometry(curve, 0.019, 36));
          const mat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.92,
              speed: 1.0 + (i % 2) * 0.16,
              pulseFreq: 2.3,
              phase: i * 0.25,
              corePower: 6.5,
              haloFalloff: 5.2,
              baseVisibility: 0.34,
              intensity: 1.42,
            })
          );
          const mesh = disableRaycast(new THREE.Mesh(geo, mat));
          mesh.renderOrder = 20;
          activeGroup.add(mesh);
          streamMats.push(mat);
        }

        // 前沿极细暖白任务灯激光丝
        const barCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-b.w * 0.38, b.minY + 0.036, b.maxZ + 0.012),
          new THREE.Vector3(0, b.minY + 0.036, b.maxZ + 0.014),
          new THREE.Vector3(b.w * 0.38, b.minY + 0.036, b.maxZ + 0.012),
        ]);
        const barGeo = trackGeo(buildCrossedRibbonGeometry(barCurve, 0.012, 20));
        const barMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.96,
            speed: 0.45,
            pulseFreq: 1.1,
            baseVisibility: 0.65,
            intensity: 1.5,
          })
        );
        const bar = disableRaycast(new THREE.Mesh(barGeo, barMat));
        bar.renderOrder = 21;
        activeGroup.add(bar);
        streamMats.push(barMat);

        // 18 颗上升收束星尘微粒
        const dustPts = Array.from({ length: 18 }, (_, idx) => {
          const u = ((idx % 6) / 5) * 2 - 1;
          return {
            pos: [0, b.minY - coneH + 0.05, b.centerZ + 0.02] as [number, number, number],
            phase: idx / 18,
            size: 8.5 + (idx % 3) * 2.4,
            param: [u * b.w * 0.36, coneH - 0.06, 0.09] as [number, number, number],
          };
        });
        const dustGeo = trackGeo(buildStardustPointsGeometry(dustPts));
        const dustMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.88,
            sizeScale: 24,
            speed: 0.56,
            flowMode: 4,
            intensity: 1.4,
          })
        );
        const dust = disableRaycast(new THREE.Points(dustGeo, dustMat));
        dust.renderOrder = 21;
        activeGroup.add(dust);

        animators.push({
          update(elapsed, _active, mode) {
            const mult = mode === 'boost' ? 1.4 : 1.0;
            curtainMat.uniforms.uTime.value = elapsed;
            poolMat.uniforms.uTime.value = elapsed;
            dustMat.uniforms.uTime.value = elapsed * mult;
            for (const m of streamMats) {
              m.uniforms.uTime.value = elapsed * mult;
            }
          },
        });
        break;
      }

      case 'washer_dryer': {
        // 4. 洗烘一体机：严丝合缝贴合滚筒舱门的双层激光 HUD 刻度扫描细环 + 操控区发丝进度激光丝
        const drumY = b.minY + b.h * 0.455;
        const drumR = Math.min(b.w, b.h) * 0.3;
        const doorZ = b.maxZ + 0.015;

        const hudSize = drumR * 2.52;
        const hudGeo = trackGeo(new THREE.PlaneGeometry(hudSize, hudSize));
        const hudMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.98,
            radius1: 0.82,
            thickness1: 0.0082,
            radius2: 0.62,
            thickness2: 0.0085,
            tickCount: 36,
            tickDuty: 0.36,
            rotSpeed1: -0.52,
            rotSpeed2: 3.15,
            sweepArc: 2.25,
            sweepFill: 0.13,
            expandMode: 0,
            intensity: 1.76,
          })
        );
        const hudMesh = disableRaycast(new THREE.Mesh(hudGeo, hudMat));
        hudMesh.position.set(0, drumY, doorZ);
        hudMesh.renderOrder = 21;
        activeGroup.add(hudMesh);

        // 内筒第二层极细全息相干脉冲环（略前置 7mm 形成轻盈悬浮 HUD 视差）
        const innerHudGeo = trackGeo(new THREE.PlaneGeometry(hudSize * 0.68, hudSize * 0.68));
        const innerHudMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: 0x60a5fa,
            opacity: 0.9,
            radius1: 0.66,
            thickness1: 0.0075,
            radius2: 0,
            tickCount: 0,
            rotSpeed2: -4.2,
            sweepArc: 1.55,
            sweepFill: 0,
            expandMode: 0,
            intensity: 1.62,
          })
        );
        const innerHud = disableRaycast(new THREE.Mesh(innerHudGeo, innerHudMat));
        innerHud.position.set(0, drumY, doorZ + 0.007);
        innerHud.renderOrder = 22;
        activeGroup.add(innerHud);

        // 操控区极细高亮呼吸进度激光丝
        const progCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-b.w * 0.34, b.maxY - 0.095, doorZ + 0.004),
          new THREE.Vector3(0, b.maxY - 0.095, doorZ + 0.007),
          new THREE.Vector3(b.w * 0.34, b.maxY - 0.095, doorZ + 0.004),
        ]);
        const progGeo = trackGeo(buildCrossedRibbonGeometry(progCurve, 0.011, 24));
        const progMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.98,
            speed: 0.92,
            pulseFreq: 1.65,
            corePower: 6.8,
            haloFalloff: 5.4,
            baseVisibility: 0.56,
            intensity: 1.68,
          })
        );
        const progLine = disableRaycast(new THREE.Mesh(progGeo, progMat));
        progLine.renderOrder = 22;
        activeGroup.add(progLine);

        animators.push({
          update(elapsed, _active, mode) {
            const mult = mode === 'boost' ? 1.45 : 1.0;
            hudMat.uniforms.uTime.value = elapsed * mult;
            innerHudMat.uniforms.uTime.value = elapsed * mult;
            progMat.uniforms.uTime.value = elapsed * mult;
          },
        });
        break;
      }

      case 'fridge': {
        // 5. 双开门冰箱：门缝发丝冰白激光线 + 柔羽化冷气门缝场 + 4 股下沉冷气微流丝 + 冰晶星尘
        const seamZ = b.maxZ + 0.013;
        const seamCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, b.maxY - b.h * 0.12, seamZ),
          new THREE.Vector3(0, b.centerY, seamZ + 0.004),
          new THREE.Vector3(0, b.minY + b.h * 0.12, seamZ),
        ]);
        const seamGeo = trackGeo(buildCrossedRibbonGeometry(seamCurve, 0.013, 32));
        const seamMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.96,
            speed: 0.62,
            pulseFreq: 1.8,
            corePower: 6.4,
            haloFalloff: 4.8,
            baseVisibility: 0.52,
            intensity: 1.5,
          })
        );
        const seam = disableRaycast(new THREE.Mesh(seamGeo, seamMat));
        seam.renderOrder = 21;
        activeGroup.add(seam);

        const glowGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.52, b.h * 0.86));
        const glowMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: OPTICAL_PALETTES.cool.halo,
            colorB: OPTICAL_PALETTES.cool.core,
            opacity: 0.2,
            shapeMode: 1,
            falloff: 3.8,
            intensity: 1.15,
          })
        );
        const glowField = disableRaycast(new THREE.Mesh(glowGeo, glowMat));
        glowField.position.set(0, b.centerY, seamZ - 0.003);
        glowField.renderOrder = 18;
        activeGroup.add(glowField);

        // 4 股极细下沉冷气微流丝
        const chillMats: THREE.ShaderMaterial[] = [];
        for (let i = 0; i < 4; i++) {
          const side = i < 2 ? -1 : 1;
          const tier = i % 2;
          const x0 = side * (0.015 + tier * 0.03);
          const y0 = b.maxY - b.h * (0.24 + tier * 0.18);
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x0, y0, seamZ + 0.008),
            new THREE.Vector3(x0 + side * 0.08, y0 - b.h * 0.2, seamZ + 0.09),
            new THREE.Vector3(x0 + side * 0.17, y0 - b.h * 0.42, seamZ + 0.18),
            new THREE.Vector3(x0 + side * 0.24, b.minY + 0.06, seamZ + 0.26),
          ]);
          const geo = trackGeo(buildCrossedRibbonGeometry(curve, 0.018, 36));
          const mat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.86,
              speed: 0.62 + tier * 0.1,
              pulseFreq: 2.0,
              phase: i * 0.25,
              corePower: 6.5,
              haloFalloff: 5.2,
              baseVisibility: 0.3,
              intensity: 1.38,
            })
          );
          const mesh = disableRaycast(new THREE.Mesh(geo, mat));
          mesh.renderOrder = 20;
          activeGroup.add(mesh);
          chillMats.push(mat);
        }

        const frostPts = Array.from({ length: 20 }, (_, idx) => ({
          pos: [((idx % 5) - 2) * 0.075, b.maxY - 0.28 - (idx % 4) * 0.14, seamZ + 0.035] as [
            number,
            number,
            number,
          ],
          phase: idx / 20,
          size: 8.5 + (idx % 3) * 2.5,
          param: [0.22, b.h * 0.56, 0.025] as [number, number, number],
        }));
        const dustGeo = trackGeo(buildStardustPointsGeometry(frostPts));
        const dustMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.88,
            sizeScale: 24,
            speed: 0.32,
            flowMode: 3,
            intensity: 1.42,
          })
        );
        const dust = disableRaycast(new THREE.Points(dustGeo, dustMat));
        dust.renderOrder = 21;
        activeGroup.add(dust);

        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const speedMult = isBoost ? 1.48 : 1.0;
            seamMat.uniforms.uTime.value = elapsed * speedMult;
            seamMat.uniforms.uOpacity.value = isBoost ? 1.0 : 0.94;
            seamMat.uniforms.uIntensity.value = isBoost ? 1.72 : 1.5;
            glowMat.uniforms.uTime.value = elapsed * speedMult;
            glowMat.uniforms.uOpacity.value = isBoost ? 0.28 : 0.2;
            dustMat.uniforms.uTime.value = elapsed * speedMult;
            dustMat.uniforms.uOpacity.value = isBoost ? 0.98 : 0.88;
            for (const m of chillMats) {
              m.uniforms.uTime.value = elapsed * speedMult;
              m.uniforms.uOpacity.value = isBoost ? 0.96 : 0.86;
            }
          },
        });
        break;
      }

      case 'tv_media': {
        // 6. 电视影音：超薄屏幕动态扫描流光 Shader + 墙背柔羽化 Ambilight 溢彩光晕
        const screenGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.96, b.h * 0.92));
        const screenMat = trackMat(
          createHoloScreenScanShaderMaterial({
            coreColor: OPTICAL_PALETTES.media.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.84,
            borderWidth: 0.012,
            scanSpeed: 0.28,
            scanAxis: 0,
            intensity: 1.44,
          })
        );
        const screen = disableRaycast(new THREE.Mesh(screenGeo, screenMat));
        screen.position.set(0, b.centerY, b.maxZ + 0.011);
        screen.renderOrder = 20;
        activeGroup.add(screen);

        const ambiGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.54, b.h * 1.62));
        const ambiMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: 0x60a5fa,
            colorB: 0x38d9ff,
            opacity: 0.44,
            shapeMode: 1,
            falloff: 2.6,
            intensity: 1.24,
          })
        );
        const ambi = disableRaycast(new THREE.Mesh(ambiGeo, ambiMat));
        ambi.position.set(0, b.centerY, b.minZ + 0.008);
        ambi.renderOrder = 16;
        activeGroup.add(ambi);

        const colA = new THREE.Color(0x60a5fa);
        const colB = new THREE.Color(0x38d9ff);
        const colC = new THREE.Color(0x818cf8);
        const tmpCol = new THREE.Color();

        animators.push({
          update(elapsed) {
            screenMat.uniforms.uTime.value = elapsed;
            ambiMat.uniforms.uTime.value = elapsed;
            const t1 = 0.5 + 0.5 * Math.sin(elapsed * 0.45);
            const t2 = 0.5 + 0.5 * Math.cos(elapsed * 0.31);
            tmpCol.copy(colA).lerp(colB, t1).lerp(colC, t2 * 0.35);
            ambiMat.uniforms.uColorA.value.copy(tmpCol);
          },
        });
        break;
      }

      case 'curtain': {
        // 7. 电动窗帘：导轨极细香槟激光流光丝 + 同步滑行星尘微光点（前置净空避免被帘头遮挡）
        const railW = options.showcaseContext ? 1.4 : Math.max(b.w, 0.9);
        const railY = b.maxY + 0.022;
        const railZ = b.centerZ + 0.052;

        const leftRailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, railY, railZ),
          new THREE.Vector3(-railW * 0.25, railY, railZ),
          new THREE.Vector3(-railW * 0.5, railY, railZ),
        ]);
        const rightRailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, railY, railZ),
          new THREE.Vector3(railW * 0.25, railY, railZ),
          new THREE.Vector3(railW * 0.5, railY, railZ),
        ]);
        const leftRailMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.96,
            speed: 0.72,
            pulseFreq: 1.8,
            corePower: 6.2,
            haloFalloff: 4.8,
            baseVisibility: 0.48,
            intensity: 1.5,
          })
        );
        const rightRailMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.96,
            speed: 0.72,
            pulseFreq: 1.8,
            phase: 0.5,
            corePower: 6.2,
            haloFalloff: 4.8,
            baseVisibility: 0.48,
            intensity: 1.5,
          })
        );
        const leftRail = disableRaycast(
          new THREE.Mesh(trackGeo(buildCrossedRibbonGeometry(leftRailCurve, 0.022, 24)), leftRailMat)
        );
        const rightRail = disableRaycast(
          new THREE.Mesh(trackGeo(buildCrossedRibbonGeometry(rightRailCurve, 0.022, 24)), rightRailMat)
        );
        leftRail.renderOrder = 21;
        rightRail.renderOrder = 21;
        activeGroup.add(leftRail, rightRail);

        // 双翼开启前沿极细香槟激光滑轨竖丝（视觉指示开合行程）
        const edgeLen = options.showcaseContext ? 1.02 : Math.max(0.45, b.h * 0.9);
        const edgeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, -edgeLen * 0.5, 0),
          new THREE.Vector3(0, -edgeLen, 0),
        ]);
        const edgeGeo = trackGeo(buildCrossedRibbonGeometry(edgeCurve, 0.014, 18));
        const edgeLaserL = disableRaycast(new THREE.Mesh(edgeGeo, leftRailMat));
        const edgeLaserR = disableRaycast(new THREE.Mesh(edgeGeo, rightRailMat));
        edgeLaserL.renderOrder = 21;
        edgeLaserR.renderOrder = 21;
        activeGroup.add(edgeLaserL, edgeLaserR);

        // 同步滑行的精密星尘微光点（左右双核）
        const runnerGeo = trackGeo(
          buildStardustPointsGeometry([{ pos: [0, 0, 0], phase: 0, size: 18, param: [0, 0, 0] }])
        );
        const runnerMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.98,
            sizeScale: 32,
            speed: 0.85,
            flowMode: 0,
            intensity: 1.6,
          })
        );
        const runnerL = disableRaycast(new THREE.Points(runnerGeo, runnerMat));
        const runnerR = disableRaycast(new THREE.Points(runnerGeo, runnerMat));
        runnerL.renderOrder = 22;
        runnerR.renderOrder = 22;
        activeGroup.add(runnerL, runnerR);

        let leftWing: THREE.Mesh | null = null;
        let rightWing: THREE.Mesh | null = null;
        if (options.showcaseContext) {
          const drapeH = 1.05;
          const wingGeo = trackGeo(new THREE.BoxGeometry(railW * 0.46, drapeH, 0.04));
          const wingMat = trackMat(
            new THREE.MeshStandardMaterial({
              color: 0x8a837b,
              roughness: 0.84,
              metalness: 0.02,
              transparent: true,
              opacity: 0.92,
            })
          );
          leftWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat));
          rightWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat));
          leftWing.position.set(-railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          rightWing.position.set(railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          activeGroup.add(leftWing, rightWing);
        }

        animators.push({
          update(elapsed) {
            leftRailMat.uniforms.uTime.value = elapsed;
            rightRailMat.uniforms.uTime.value = elapsed;
            runnerMat.uniforms.uTime.value = elapsed;
            const wave = 0.5 + 0.5 * Math.sin(elapsed * 0.72);
            const openFrac = 0.22 + 0.68 * wave;
            const offset = railW * (0.1 + 0.36 * openFrac);
            runnerL.position.set(-offset, railY, railZ + 0.01);
            runnerR.position.set(offset, railY, railZ + 0.01);
            edgeLaserL.position.set(-offset, railY - 0.02, railZ + 0.008);
            edgeLaserR.position.set(offset, railY - 0.02, railZ + 0.008);
            if (leftWing && rightWing) {
              const wingScale = 1 - openFrac * 0.72;
              leftWing.scale.x = wingScale;
              rightWing.scale.x = wingScale;
              leftWing.position.x = -railW * 0.5 + railW * 0.46 * wingScale * 0.5;
              rightWing.position.x = railW * 0.5 - railW * 0.46 * wingScale * 0.5;
            }
          },
        });
        break;
      }

      case 'lock_door': {
        // 8. 智能门锁：微型生物识别全息激光扫描线 + 门缝细脉冲解锁光波（零粗圆环）
        const scanGeo = trackGeo(
          new THREE.PlaneGeometry(Math.max(0.085, b.w * 1.18), Math.max(0.22, b.h * 0.88))
        );
        const scanMat = trackMat(
          createHoloScreenScanShaderMaterial({
            coreColor: OPTICAL_PALETTES.eco.core,
            haloColor: OPTICAL_PALETTES.eco.halo,
            opacity: 0.96,
            borderWidth: 0.032,
            scanSpeed: 0.62,
            scanAxis: 1,
            intensity: 1.56,
          })
        );
        const scanMesh = disableRaycast(new THREE.Mesh(scanGeo, scanMat));
        scanMesh.position.set(0, b.centerY, b.maxZ + 0.014);
        scanMesh.renderOrder = 22;
        activeGroup.add(scanMesh);

        const waveGeo = trackGeo(new THREE.PlaneGeometry(0.46, 0.46));
        const waveMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.eco.core,
            haloColor: OPTICAL_PALETTES.eco.halo,
            opacity: 0.94,
            radius1: 0.62,
            thickness1: 0.015,
            sweepArc: 1.85,
            rotSpeed2: 2.2,
            centerDot: 0.036,
            expandMode: 1,
            expandSpeed: 0.52,
            intensity: 1.52,
          })
        );
        const waveMesh = disableRaycast(new THREE.Mesh(waveGeo, waveMat));
        waveMesh.position.set(0, b.centerY, b.maxZ + 0.024);
        waveMesh.renderOrder = 21;
        activeGroup.add(waveMesh);

        let doorPivot: THREE.Group | null = null;
        if (options.showcaseContext) {
          doorPivot = new THREE.Group();
          doorPivot.position.set(-0.34, b.minY - 0.52, b.minZ - 0.02);
          const leafGeo = trackGeo(new THREE.BoxGeometry(0.68, 1.15, 0.045));
          const leafMat = trackMat(
            new THREE.MeshStandardMaterial({
              color: 0x334155,
              roughness: 0.42,
              metalness: 0.25,
              transparent: true,
              opacity: 0.72,
            })
          );
          const leaf = disableRaycast(new THREE.Mesh(leafGeo, leafMat));
          leaf.position.set(0.34, 0.575, 0);
          doorPivot.add(leaf);
          activeGroup.add(doorPivot);
        }

        animators.push({
          update(elapsed) {
            scanMat.uniforms.uTime.value = elapsed;
            waveMat.uniforms.uTime.value = elapsed;
            if (doorPivot) {
              doorPivot.rotation.y = THREE.MathUtils.degToRad(62 + 8 * Math.sin(elapsed * 0.65));
            }
          },
        });
        break;
      }

      case 'smart_switch': {
        // 9. 智能开关：极细按键背光激光微框 + 柔羽化暖白墙面微场
        const gangs =
          asset.id === 'switch_quad'
            ? 4
            : asset.id === 'switch_triple'
              ? 3
              : asset.id === 'switch_double'
                ? 2
                : 1;

        const frameGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.94, b.h * 0.94));
        const frameMat = trackMat(
          createHoloScreenScanShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.92,
            borderWidth: 0.028,
            scanSpeed: 0.32,
            scanAxis: 0,
            intensity: 1.5,
          })
        );
        const frameMesh = disableRaycast(new THREE.Mesh(frameGeo, frameMat));
        frameMesh.position.set(0, b.centerY, b.maxZ + 0.008);
        frameMesh.renderOrder = 21;
        activeGroup.add(frameMesh);

        const barMats: THREE.ShaderMaterial[] = [];
        const barW = Math.max(0.012, (b.w * 0.68) / gangs - 0.006);
        for (let g = 0; g < gangs; g++) {
          const x = gangs === 1 ? 0 : (g / (gangs - 1) - 0.5) * (b.w * 0.6);
          const barCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x - barW * 0.5, b.centerY + b.h * 0.14, b.maxZ + 0.01),
            new THREE.Vector3(x, b.centerY + b.h * 0.14, b.maxZ + 0.011),
            new THREE.Vector3(x + barW * 0.5, b.centerY + b.h * 0.14, b.maxZ + 0.01),
          ]);
          const barGeo = trackGeo(buildCrossedRibbonGeometry(barCurve, 0.0065, 10));
          const bMat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.96,
              speed: 0.6,
              pulseFreq: 1.0,
              phase: g * 0.25,
              baseVisibility: 0.68,
              intensity: 1.55,
            })
          );
          const bar = disableRaycast(new THREE.Mesh(barGeo, bMat));
          bar.renderOrder = 22;
          activeGroup.add(bar);
          barMats.push(bMat);
        }

        const backGeo = trackGeo(new THREE.PlaneGeometry(b.w * 2.1, b.h * 2.1));
        const backMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: OPTICAL_PALETTES.warm.halo,
            colorB: OPTICAL_PALETTES.warm.core,
            opacity: 0.28,
            shapeMode: 1,
            falloff: 3.4,
            intensity: 1.2,
          })
        );
        const back = disableRaycast(new THREE.Mesh(backGeo, backMat));
        back.position.set(0, b.centerY, b.maxZ + 0.004);
        back.renderOrder = 19;
        activeGroup.add(back);

        animators.push({
          update(elapsed) {
            frameMat.uniforms.uTime.value = elapsed;
            backMat.uniforms.uTime.value = elapsed;
            for (const bm of barMats) bm.uniforms.uTime.value = elapsed;
          },
        });
        break;
      }

      case 'smart_panel': {
        if (asset.id === 'smart_speaker') {
          // 10b. 智能音箱：顶面全息雷达声波外扩双细环 + 上升声波星尘微粒（零 TorusGeometry）
          const spR = Math.max(0.08, Math.min(b.w, b.d) * 0.52);
          const radarGeo = trackGeo(new THREE.PlaneGeometry(spR * 4.4, spR * 4.4));
          radarGeo.rotateX(-Math.PI / 2);
          const radarMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: OPTICAL_PALETTES.media.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.96,
              radius1: 0.72,
              thickness1: 0.015,
              sweepArc: 2.1,
              rotSpeed2: 2.4,
              centerDot: 0.045,
              expandMode: 1,
              expandSpeed: 0.58,
              intensity: 1.54,
            })
          );
          const radar = disableRaycast(new THREE.Mesh(radarGeo, radarMat));
          radar.position.set(0, b.maxY + 0.018, b.centerZ);
          radar.renderOrder = 21;
          activeGroup.add(radar);

          const voiceDust = Array.from({ length: 16 }, (_, idx) => ({
            pos: [0, b.maxY + 0.015, b.centerZ] as [number, number, number],
            phase: idx / 16,
            size: 8.5 + (idx % 3) * 2.5,
            param: [spR * 0.85, 0.34, (idx * 2.39996) % (Math.PI * 2)] as [number, number, number],
          }));
          const dustGeo = trackGeo(buildStardustPointsGeometry(voiceDust));
          const dustMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.media.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.94,
              sizeScale: 24,
              speed: 0.52,
              flowMode: 1,
              intensity: 1.5,
            })
          );
          const dust = disableRaycast(new THREE.Points(dustGeo, dustMat));
          dust.renderOrder = 22;
          activeGroup.add(dust);

          animators.push({
            update(elapsed) {
              radarMat.uniforms.uTime.value = elapsed;
              dustMat.uniforms.uTime.value = elapsed;
            },
          });
        } else {
          // 10a. 智能中控屏（10"/4"/触控面板）：极细屏幕扫描微光 + 边角全息光点 + 柔羽化壁面微晕
          const scrGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.88, b.h * 0.8));
          const scrMat = trackMat(
            createHoloScreenScanShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.94,
              borderWidth: 0.022,
              scanSpeed: 0.38,
              scanAxis: 0,
              intensity: 1.52,
            })
          );
          const scr = disableRaycast(new THREE.Mesh(scrGeo, scrMat));
          scr.position.set(0, b.centerY, b.maxZ + 0.011);
          scr.renderOrder = 21;
          activeGroup.add(scr);

          const hw = b.w * 0.44;
          const hh = b.h * 0.4;
          const cornerPts = trackGeo(
            buildStardustPointsGeometry([
              { pos: [-hw, b.centerY + hh, b.maxZ + 0.014], phase: 0.0, size: 12, param: [0, 0, 0] },
              { pos: [hw, b.centerY + hh, b.maxZ + 0.014], phase: 0.25, size: 12, param: [0, 0, 0] },
              { pos: [hw, b.centerY - hh, b.maxZ + 0.014], phase: 0.5, size: 12, param: [0, 0, 0] },
              { pos: [-hw, b.centerY - hh, b.maxZ + 0.014], phase: 0.75, size: 12, param: [0, 0, 0] },
            ])
          );
          const cornerMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.96,
              sizeScale: 24,
              speed: 0.9,
              flowMode: 0,
              intensity: 1.55,
            })
          );
          const corners = disableRaycast(new THREE.Points(cornerPts, cornerMat));
          corners.renderOrder = 22;
          activeGroup.add(corners);

          const haloGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.78, b.h * 1.78));
          const haloMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.cool.halo,
              colorB: OPTICAL_PALETTES.cool.core,
              opacity: 0.26,
              shapeMode: 1,
              falloff: 3.4,
              intensity: 1.2,
            })
          );
          const halo = disableRaycast(new THREE.Mesh(haloGeo, haloMat));
          halo.position.set(0, b.centerY, b.maxZ + 0.005);
          halo.renderOrder = 19;
          activeGroup.add(halo);

          animators.push({
            update(elapsed) {
              scrMat.uniforms.uTime.value = elapsed;
              cornerMat.uniforms.uTime.value = elapsed;
              haloMat.uniforms.uTime.value = elapsed;
            },
          });
        }
        break;
      }

      case 'smart_bath': {
        if (asset.id === 'shower_set') {
          // 11a. 淋浴花洒：5 股极细垂直光丝水幕流线 + 柔羽化水雾光幕 + 下落微光星尘滴
          const mistH = Math.max(0.95, b.h * 0.78);
          const headY = b.maxY - 0.1;
          const headZ = b.centerZ + 0.18;

          const mistGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.24, mistH, 32, 1, true));
          const mistMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.cool.halo,
              colorB: OPTICAL_PALETTES.cool.core,
              opacity: 0.16,
              shapeMode: 0,
              fresnelPower: 2.2,
              intensity: 1.2,
            })
          );
          const mist = disableRaycast(new THREE.Mesh(mistGeo, mistMat));
          mist.position.set(0, headY - mistH * 0.5, headZ);
          mist.renderOrder = 18;
          activeGroup.add(mist);

          const jetMats: THREE.ShaderMaterial[] = [];
          const jetOffsets: Array<[number, number]> = [
            [0, 0],
            [-0.06, 0.04],
            [0.06, 0.04],
            [-0.055, -0.045],
            [0.055, -0.045],
          ];
          jetOffsets.forEach(([ox, oz], idx) => {
            const curve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(ox * 0.7, headY, headZ + oz * 0.7),
              new THREE.Vector3(ox * 1.15, headY - mistH * 0.35, headZ + oz * 1.15),
              new THREE.Vector3(ox * 1.65, headY - mistH * 0.72, headZ + oz * 1.65),
              new THREE.Vector3(ox * 2.0, headY - mistH, headZ + oz * 2.0),
            ]);
            const geo = trackGeo(buildCrossedRibbonGeometry(curve, 0.015, 28));
            const mat = trackMat(
              createLaserStreamShaderMaterial({
                coreColor: OPTICAL_PALETTES.cool.core,
                haloColor: OPTICAL_PALETTES.cool.halo,
                opacity: 0.92,
                speed: 1.55 + (idx % 3) * 0.15,
                pulseFreq: 3.1,
                phase: idx * 0.21,
                corePower: 6.8,
                haloFalloff: 5.4,
                baseVisibility: 0.32,
                intensity: 1.44,
              })
            );
            const mesh = disableRaycast(new THREE.Mesh(geo, mat));
            mesh.renderOrder = 20;
            activeGroup.add(mesh);
            jetMats.push(mat);
          });

          const dropPts = Array.from({ length: 18 }, (_, idx) => {
            const a = (idx / 18) * Math.PI * 2;
            const r = 0.05 + (idx % 3) * 0.035;
            return {
              pos: [0, headY - 0.02, headZ] as [number, number, number],
              phase: idx / 18,
              size: 8.5 + (idx % 3) * 2.2,
              param: [Math.cos(a) * r, mistH, Math.sin(a) * r] as [number, number, number],
            };
          });
          const dropGeo = trackGeo(buildStardustPointsGeometry(dropPts));
          const dropMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.9,
              sizeScale: 24,
              speed: 0.78,
              flowMode: 5,
              intensity: 1.45,
            })
          );
          const drops = disableRaycast(new THREE.Points(dropGeo, dropMat));
          drops.renderOrder = 21;
          activeGroup.add(drops);

          animators.push({
            update(elapsed) {
              mistMat.uniforms.uTime.value = elapsed;
              dropMat.uniforms.uTime.value = elapsed;
              for (const jm of jetMats) jm.uniforms.uTime.value = elapsed;
            },
          });
        } else {
          // 11b. 智能马桶：极细贴地光学氛围环 + 柔羽化感应夜光池 + 极细冰青状态星尘点
          const ringSize = footprintR * 2.75;
          const auraRingGeo = trackGeo(new THREE.PlaneGeometry(ringSize, ringSize));
          auraRingGeo.rotateX(-Math.PI / 2);
          const auraRingMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.92,
              radius1: 0.8,
              thickness1: 0.0095,
              radius2: 0.64,
              thickness2: 0.007,
              tickCount: 16,
              tickDuty: 0.32,
              rotSpeed1: 0.24,
              rotSpeed2: -1.25,
              sweepArc: 1.65,
              sweepFill: 0.08,
              expandMode: 0,
              intensity: 1.56,
            })
          );
          const auraRing = disableRaycast(new THREE.Mesh(auraRingGeo, auraRingMat));
          auraRing.position.set(0, b.minY + 0.018, b.centerZ + 0.04);
          auraRing.renderOrder = 20;
          activeGroup.add(auraRing);

          const poolGeo = trackGeo(new THREE.PlaneGeometry(ringSize * 1.04, ringSize * 1.04));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.warm.halo,
              colorB: OPTICAL_PALETTES.warm.core,
              opacity: 0.34,
              shapeMode: 2,
              falloff: 3.3,
              intensity: 1.18,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.position.set(0, b.minY + 0.014, b.centerZ + 0.04);
          pool.renderOrder = 18;
          activeGroup.add(pool);

          const dotGeo = trackGeo(
            buildStardustPointsGeometry([
              { pos: [b.w * 0.34, b.minY + b.h * 0.56, b.centerZ + 0.06], phase: 0, size: 15, param: [0, 0, 0] },
            ])
          );
          const dotMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.95,
              sizeScale: 26,
              speed: 0.8,
              flowMode: 0,
              intensity: 1.5,
            })
          );
          const dot = disableRaycast(new THREE.Points(dotGeo, dotMat));
          dot.renderOrder = 22;
          activeGroup.add(dot);

          animators.push({
            update(elapsed) {
              auraRingMat.uniforms.uTime.value = elapsed;
              poolMat.uniforms.uTime.value = elapsed;
              dotMat.uniforms.uTime.value = elapsed;
            },
          });
        }
        break;
      }

      case 'network_sensor_light':
      default: {
        // 12. 照明灯具（3000K 柔羽化光幕 + 地面光池 + 极细光学灯口环）vs 网络 AP/传感（全息雷达外扩双细环 + 精密核心光点）
        const isFixture =
          asset.id.includes('light') || asset.id.includes('spotlight') || asset.id.includes('downlight');
        if (isFixture) {
          const coneH = 0.85;
          const coneGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.42, coneH, 32, 1, true));
          const coneMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.warm.halo,
              colorB: OPTICAL_PALETTES.warm.core,
              opacity: 0.17,
              shapeMode: 0,
              fresnelPower: 2.35,
              intensity: 1.18,
            })
          );
          const cone = disableRaycast(new THREE.Mesh(coneGeo, coneMat));
          cone.position.set(0, b.minY - coneH * 0.5, b.centerZ);
          cone.renderOrder = 17;
          activeGroup.add(cone);

          const poolGeo = trackGeo(new THREE.PlaneGeometry(1.06, 1.06));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.warm.halo,
              colorB: OPTICAL_PALETTES.warm.core,
              opacity: 0.42,
              shapeMode: 2,
              falloff: 3.1,
              intensity: 1.24,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.position.set(0, b.minY - coneH + 0.02, b.centerZ);
          pool.renderOrder = 16;
          activeGroup.add(pool);

          const lensR = Math.max(0.08, Math.min(b.w, b.d) * 0.85);
          const lensGeo = trackGeo(new THREE.PlaneGeometry(lensR * 2.4, lensR * 2.4));
          lensGeo.rotateX(-Math.PI / 2);
          const lensMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.9,
              radius1: 0.72,
              thickness1: 0.018,
              radius2: 0,
              sweepArc: 1.8,
              rotSpeed2: 1.2,
              centerDot: 0.09,
              expandMode: 0,
              intensity: 1.48,
            })
          );
          const lens = disableRaycast(new THREE.Mesh(lensGeo, lensMat));
          lens.position.set(0, b.minY + 0.008, b.centerZ);
          lens.renderOrder = 21;
          activeGroup.add(lens);

          animators.push({
            update(elapsed) {
              coneMat.uniforms.uTime.value = elapsed;
              poolMat.uniforms.uTime.value = elapsed;
              lensMat.uniforms.uTime.value = elapsed;
            },
          });
        } else {
          // 网络 AP / 路由器 / 摄像头 / 传感器：极细全息雷达外扩双细环（含清晰扫描弧段与精密核心光点）
          const isCeilingMount = asset.mountType === 'ceiling';
          const isWallMount = asset.mountType === 'wall' && asset.id !== 'wifi_ac_router';
          const waveZ = isWallMount ? b.maxZ + 0.025 : b.centerZ;
          const baseR = Math.max(0.14, footprintR * 0.92);
          const radarOpt = deriveOpticalColors(spec.accentColor);

          const waveGeo = trackGeo(new THREE.PlaneGeometry(baseR * 4.6, baseR * 4.6));
          waveGeo.rotateX(-Math.PI / 2);
          const waveMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: radarOpt.core.getHex(),
              haloColor: radarOpt.halo.getHex(),
              opacity: 0.96,
              radius1: 0.82,
              thickness1: 0.009,
              sweepArc: 2.15,
              rotSpeed2: 1.95,
              centerDot: 0.038,
              expandMode: 1,
              expandSpeed: 0.44,
              intensity: 1.66,
            })
          );
          const waveMesh = disableRaycast(new THREE.Mesh(waveGeo, waveMat));
          waveMesh.position.set(0, b.centerY, waveZ);
          waveMesh.renderOrder = 20;
          activeGroup.add(waveMesh);

          const reticleGeo = trackGeo(new THREE.PlaneGeometry(baseR * 2.5, baseR * 2.5));
          reticleGeo.rotateX(-Math.PI / 2);
          const reticleMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: radarOpt.core.getHex(),
              haloColor: radarOpt.halo.getHex(),
              opacity: 0.86,
              radius1: 0.78,
              thickness1: 0.0085,
              radius2: 0.54,
              thickness2: 0.007,
              tickCount: 24,
              tickDuty: 0.34,
              rotSpeed1: -0.42,
              rotSpeed2: 2.35,
              sweepArc: 1.65,
              sweepFill: 0.12,
              centerDot: 0.042,
              expandMode: 0,
              intensity: 1.6,
            })
          );
          const reticleMesh = disableRaycast(new THREE.Mesh(reticleGeo, reticleMat));
          reticleMesh.position.set(
            0,
            isCeilingMount ? b.minY - 0.014 : isWallMount ? b.centerY : b.maxY + 0.018,
            isWallMount ? b.maxZ + 0.014 : b.centerZ
          );
          reticleMesh.renderOrder = 21;
          activeGroup.add(reticleMesh);

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              const speedMult = isBoost ? 1.45 : 1.0;
              waveMat.uniforms.uTime.value = elapsed * speedMult;
              waveMat.uniforms.uOpacity.value = isBoost ? 1.0 : 0.92;
              waveMat.uniforms.uIntensity.value = isBoost ? 1.84 : 1.66;
              reticleMat.uniforms.uTime.value = elapsed * speedMult;
              reticleMat.uniforms.uOpacity.value = isBoost ? 0.98 : 0.86;
              reticleMat.uniforms.uIntensity.value = isBoost ? 1.76 : 1.6;
            },
          });
        }
        break;
      }
    }
  };

  buildCategoryActiveFx();

  let hovered = false;
  let active = false;
  let activeMode = 'auto';
  let pulseAge = -1;
  const PULSE_DURATION = 0.52;
  const baseScale = options.bounceTarget ? options.bounceTarget.scale.clone() : new THREE.Vector3(1, 1, 1);

  const applyBounceScale = (factor: number) => {
    if (!options.bounceTarget) return;
    options.bounceTarget.scale.set(
      baseScale.x * factor,
      baseScale.y * factor,
      baseScale.z * factor
    );
  };

  const setHovered = (next: boolean) => {
    hovered = next;
    if (!options.activeOnly) {
      hoverGroup.visible = hovered;
    }
  };

  const triggerClickPulse = (overrideColor?: number) => {
    if (options.activeOnly) return;
    pulseAge = 0;
    pulseGroup.visible = true;
    const hex = overrideColor ?? spec.accentColor;
    const pal = deriveOpticalColors(hex);
    if (pulseWaveMat) {
      pulseWaveMat.uniforms.uCoreColor.value.copy(pal.core);
      pulseWaveMat.uniforms.uHaloColor.value.copy(pal.halo);
      pulseWaveMat.uniforms.uProgress.value = 0;
      pulseWaveMat.uniforms.uOpacity.value = 0.98;
    }
    if (pulseFlashBracketMat) {
      pulseFlashBracketMat.color.copy(pal.core);
      pulseFlashBracketMat.opacity = 0.95;
    }
    if (pulseFlashBrackets) {
      pulseFlashBrackets.scale.setScalar(1.0);
    }
  };

  const setActive = (next: boolean, opts?: { mode?: 'cool' | 'heat' | 'auto' | 'boost' }) => {
    active = next;
    if (opts?.mode) activeMode = opts.mode;
    activeGroup.visible = active;
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    let animating = false;

    // 1. 精密全息取景角标 + 贴地雷达扫描环悬停动效
    if (hovered && !options.activeOnly) {
      animating = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 2.4);
      if (hoverBracketMat) hoverBracketMat.opacity = 0.72 + 0.24 * breath;
      if (hoverRadarMat) {
        hoverRadarMat.uniforms.uTime.value = safeElapsed;
        hoverRadarMat.uniforms.uOpacity.value = 0.84 + 0.14 * breath;
      }
    }

    // 2. 高速外扩 GLSL 激光冲击波细环 + 角标瞬闪 + 克制弹性微动（0.52s 严格归 1.0000）
    if (pulseAge >= 0 && !options.activeOnly) {
      pulseAge += safeDt;
      const t = pulseAge / PULSE_DURATION;
      if (t >= 1) {
        pulseAge = -1;
        pulseGroup.visible = false;
        applyBounceScale(1);
      } else {
        animating = true;
        if (pulseWaveMat) {
          pulseWaveMat.uniforms.uProgress.value = t;
          pulseWaveMat.uniforms.uTime.value = safeElapsed;
        }
        if (pulseFlashBracketMat) {
          pulseFlashBracketMat.opacity = Math.max(0, Math.pow(1 - t, 1.8) * 0.95);
        }
        if (pulseFlashBrackets) {
          const expand = 1 + t * 0.08;
          pulseFlashBrackets.scale.setScalar(expand);
        }
        // 严格保持既有弹性缩放契约：1.005 < maxScale <= 1.035，脉冲结束后严格归 1.0000
        const bounce = 1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.026;
        applyBounceScale(bounce);
      }
    }

    // 3. 运行态持续动画
    if (active) {
      for (const a of animators) {
        a.update(safeElapsed, true, activeMode);
      }
      if (spec.animated !== false) {
        animating = true;
      }
    }

    return animating;
  };

  const dispose = () => {
    applyBounceScale(1);
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
  };

  return {
    assetId: asset.id,
    spec,
    root,
    setHovered,
    triggerClickPulse,
    setActive,
    getState: () => ({ hovered, active, pulseActive: pulseAge >= 0 }),
    update,
    dispose,
  };
}

// ============================================================================
// 2. 全场景通用 3D 悬停高亮 + 点击脉冲反馈管理器（供 FloorPlanViewport 统一挂载）
// ============================================================================

export interface SceneInteractionFxOverlay {
  root: THREE.Group;
  setHoverTarget: (hostObj: THREE.Object3D | null, accentColor?: number) => void;
  triggerClickPulse: (hostObj: THREE.Object3D | null, accentColor?: number) => void;
  update: (dtSec: number, elapsedSec: number) => boolean;
  getHoverActive: () => boolean;
  getActivePulseCount: () => number;
  dispose: () => void;
}

interface ActiveClickPulse {
  group: THREE.Group;
  waveMat: THREE.ShaderMaterial;
  flashBrackets: THREE.LineSegments;
  flashMat: THREE.LineBasicMaterial;
  baseBracketScale: THREE.Vector3;
  bounceTarget: THREE.Object3D | null;
  origScale: THREE.Vector3;
  age: number;
  duration: number;
}

export function createSceneInteractionFxOverlay(scene: THREE.Scene): SceneInteractionFxOverlay {
  const root = new THREE.Group();
  root.name = 'powered_scene_interaction_fx';
  scene.add(root);

  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();
  const tmpSize = new THREE.Vector3();

  // --- 共享 8 角全息取景角标 + 贴地全息雷达扫描细环（零粗 TorusGeometry） ---
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'scene_hover_highlight';
  hoverGroup.visible = false;

  const unitBracketsGeo = buildHoloCornerBracketsGeometry(1, 1, 1, 0.24);
  const hoverBracketMat = new THREE.LineBasicMaterial({
    color: OPTICAL_PALETTES.cool.core,
    transparent: true,
    opacity: 0.88,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const hoverOutline = new THREE.LineSegments(unitBracketsGeo, hoverBracketMat);
  hoverOutline.renderOrder = 25;
  hoverOutline.raycast = () => {};
  hoverGroup.add(hoverOutline);

  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);
  const hoverRadarMat = createHoloHudRingShaderMaterial({
    coreColor: OPTICAL_PALETTES.cool.core,
    haloColor: OPTICAL_PALETTES.cool.halo,
    opacity: 0.92,
    radius1: 0.84,
    thickness1: 0.009,
    radius2: 0.68,
    thickness2: 0.007,
    tickCount: 8,
    tickDuty: 0.36,
    rotSpeed1: -0.4,
    rotSpeed2: 2.2,
    sweepArc: 1.9,
    sweepFill: 0.11,
    expandMode: 0,
    intensity: 1.62,
  });
  const hoverRadar = new THREE.Mesh(unitPlaneGeo, hoverRadarMat);
  hoverRadar.renderOrder = 23;
  hoverRadar.raycast = () => {};
  hoverGroup.add(hoverRadar);

  root.add(hoverGroup);

  let hoveredHost: THREE.Object3D | null = null;
  const activePulses: ActiveClickPulse[] = [];

  const setHoverTarget = (hostObj: THREE.Object3D | null, accentColor = 0x38d9ff) => {
    hoveredHost = hostObj;
    if (!hostObj) {
      hoverGroup.visible = false;
      return;
    }
    tmpBox.setFromObject(hostObj);
    if (tmpBox.isEmpty()) {
      hoverGroup.visible = false;
      return;
    }
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pal = deriveOpticalColors(accentColor);
    const padX = Math.max(0.024, tmpSize.x * 0.06);
    const padY = Math.max(0.024, tmpSize.y * 0.06);
    const padZ = Math.max(0.024, tmpSize.z * 0.06);

    hoverOutline.position.copy(tmpCenter);
    hoverOutline.scale.set(
      Math.max(0.12, tmpSize.x + padX),
      Math.max(0.12, tmpSize.y + padY),
      Math.max(0.12, tmpSize.z + padZ)
    );
    hoverBracketMat.color.copy(pal.core);

    const radiusM = Math.max(0.18, Math.min(0.86, Math.hypot(tmpSize.x, tmpSize.z) * 0.56));
    const baseY = Math.max(0.04, tmpBox.min.y + 0.022);
    hoverRadar.position.set(tmpCenter.x, baseY, tmpCenter.z);
    hoverRadar.scale.set(radiusM * 2.7, 1, radiusM * 2.7);
    hoverRadarMat.uniforms.uCoreColor.value.copy(pal.core);
    hoverRadarMat.uniforms.uHaloColor.value.copy(pal.halo);

    hoverGroup.visible = true;
  };

  const triggerClickPulse = (hostObj: THREE.Object3D | null, accentColor = 0x38d9ff) => {
    if (!hostObj) return;
    tmpBox.setFromObject(hostObj);
    if (tmpBox.isEmpty()) return;
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pal = deriveOpticalColors(accentColor);
    const pulseGrp = new THREE.Group();
    const baseR = Math.max(0.2, Math.min(0.88, Math.hypot(tmpSize.x, tmpSize.z) * 0.55));
    const baseY = Math.max(0.045, tmpBox.min.y + 0.026);

    const waveMat = createHoloHudRingShaderMaterial({
      coreColor: pal.core.getHex(),
      haloColor: pal.halo.getHex(),
      opacity: 0.98,
      thickness1: 0.0095,
      thickness2: 0.007,
      expandMode: 2,
      intensity: 1.72,
    });
    const waveMesh = new THREE.Mesh(unitPlaneGeo, waveMat);
    waveMesh.position.set(tmpCenter.x, baseY, tmpCenter.z);
    waveMesh.scale.set(baseR * 4.4, 1, baseR * 4.4);
    waveMesh.renderOrder = 27;
    waveMesh.raycast = () => {};
    pulseGrp.add(waveMesh);

    const flashMat = new THREE.LineBasicMaterial({
      color: pal.core,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const flashBrackets = new THREE.LineSegments(unitBracketsGeo, flashMat);
    flashBrackets.position.copy(tmpCenter);
    const baseBracketScale = new THREE.Vector3(
      Math.max(0.12, tmpSize.x + 0.028),
      Math.max(0.12, tmpSize.y + 0.028),
      Math.max(0.12, tmpSize.z + 0.028)
    );
    flashBrackets.scale.copy(baseBracketScale);
    flashBrackets.renderOrder = 28;
    flashBrackets.raycast = () => {};
    pulseGrp.add(flashBrackets);

    root.add(pulseGrp);

    // 仅对常规独立 itemGroup 做克制微弹性反馈，不对门窗枢轴或已存在同目标未结束脉冲重复叠加
    const canBounce =
      hostObj.userData?.selectableType === 'item' &&
      !activePulses.some((p) => p.bounceTarget === hostObj);

    activePulses.push({
      group: pulseGrp,
      waveMat,
      flashBrackets,
      flashMat,
      baseBracketScale,
      bounceTarget: canBounce ? hostObj : null,
      origScale: hostObj.scale.clone(),
      age: 0,
      duration: 0.52,
    });
  };

  const cleanupPulse = (p: ActiveClickPulse) => {
    if (p.bounceTarget) {
      p.bounceTarget.scale.copy(p.origScale);
    }
    p.waveMat.dispose();
    p.flashMat.dispose();
    root.remove(p.group);
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    let needsRender = false;

    if (hoverGroup.visible && hoveredHost) {
      needsRender = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 2.4);
      hoverBracketMat.opacity = 0.72 + 0.24 * breath;
      hoverRadarMat.uniforms.uTime.value = safeElapsed;
      hoverRadarMat.uniforms.uOpacity.value = 0.84 + 0.14 * breath;
    }

    for (let i = activePulses.length - 1; i >= 0; i--) {
      const p = activePulses[i];
      p.age += safeDt;
      const t = p.age / p.duration;
      if (t >= 1) {
        cleanupPulse(p);
        activePulses.splice(i, 1);
        continue;
      }
      needsRender = true;
      p.waveMat.uniforms.uProgress.value = t;
      p.waveMat.uniforms.uTime.value = safeElapsed;
      p.flashMat.opacity = Math.max(0, Math.pow(1 - t, 1.8) * 0.95);
      const expand = 1 + t * 0.08;
      p.flashBrackets.scale.set(
        p.baseBracketScale.x * expand,
        p.baseBracketScale.y * expand,
        p.baseBracketScale.z * expand
      );
      if (p.bounceTarget) {
        const bounce = 1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.026;
        p.bounceTarget.scale.set(
          p.origScale.x * bounce,
          p.origScale.y * bounce,
          p.origScale.z * bounce
        );
      }
    }

    return needsRender;
  };

  const dispose = () => {
    for (const p of activePulses) cleanupPulse(p);
    activePulses.length = 0;
    unitBracketsGeo.dispose();
    unitPlaneGeo.dispose();
    hoverBracketMat.dispose();
    hoverRadarMat.dispose();
    scene.remove(root);
  };

  return {
    root,
    setHoverTarget,
    triggerClickPulse,
    update,
    getHoverActive: () => hoverGroup.visible,
    getActivePulseCount: () => activePulses.length,
    dispose,
  };
}

// ============================================================================
// 3. 全屋住宅场景复用资产级运行特效控制器（挂载于 FloorPlanViewport，零膨胀 smartEffects3D）
// ============================================================================

export interface PoweredResidenceFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => boolean;
  getSnapshot: () => Record<
    string,
    { assetId: string; active: boolean; activeLayerVisible: boolean; visible: boolean }
  >;
  dispose: () => void;
}

const RESIDENCE_ENHANCED_ASSET_IDS = new Set([
  'air_purifier',
  'washer_dryer',
  'range_hood',
  'fridge_double',
  'tv_wall',
  'ac_wall_indoor',
  'smart_panel_10',
  'smart_panel_4',
  'smart_speaker',
  'toilet_standard',
  'shower_set',
  'wifi_ac_router',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'smart_gateway',
  'network_panel',
]);

const COMPACT_HIT_PROXY_ASSET_IDS = new Set([
  'shower_set',
  'wifi_ac_router',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'smart_gateway',
  'network_panel',
  'smart_panel_10',
  'smart_panel_4',
  'smart_speaker',
]);

export function createPoweredResidenceFxController(
  compiled: CompiledFloorPlan,
  built: BuiltThreeFloorPlan
): PoweredResidenceFxController {
  const root = new THREE.Group();
  root.name = 'powered_residence_asset_fx';

  const hitProxyMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const hitProxyGeos: THREE.BufferGeometry[] = [];

  const entries: Array<{
    itemId: string;
    assetId: string;
    roomId: string;
    hostGroup: THREE.Group;
    rig: PoweredAssetFxRig;
  }> = [];

  for (const resolved of compiled.resolvedItems) {
    if (!RESIDENCE_ENHANCED_ASSET_IDS.has(resolved.asset.id)) continue;
    const itemEntry = built.itemGroups.get(resolved.spec.id);
    if (!itemEntry) continue;

    const rig = createPoweredAssetFxRig(resolved.asset, resolved.size, {
      activeOnly: true,
    });
    // 挂在 root 下并同步 itemGroup 空间变换，不干扰 itemGroup 包围盒或合批
    rig.root.position.copy(itemEntry.group.position);
    rig.root.rotation.copy(itemEntry.group.rotation);
    rig.root.userData = {
      itemId: resolved.spec.id,
      assetId: resolved.asset.id,
      roomId: resolved.spec.roomId ?? '',
    };

    // 为细小或窄管件设备增加 Layer 2 隐形触控热区（0 Draw Call），确保桌面端与移动端真点命中稳定
    if (COMPACT_HIT_PROXY_ASSET_IDS.has(resolved.asset.id)) {
      const b = getLocalBoundsFromSpec(resolved.asset, resolved.size);
      const isWallPanel =
        resolved.asset.mountType === 'wall' &&
        resolved.asset.id !== 'shower_set' &&
        resolved.asset.id !== 'wifi_ac_router';
      const isCeilingMount = resolved.asset.mountType === 'ceiling';
      const minExtent = resolved.asset.id === 'shower_set' ? 0.38 : isWallPanel ? 0.16 : 0.24;
      const hitW = Math.max(minExtent, b.w);
      const hitH = isCeilingMount ? Math.max(0.05, b.h) : Math.max(minExtent, b.h);
      const hitD = isWallPanel ? Math.max(0.06, b.d) : Math.max(minExtent, b.d);
      const hitGeo = new THREE.BoxGeometry(hitW, hitH, hitD);
      hitProxyGeos.push(hitGeo);
      const hitMesh = new THREE.Mesh(hitGeo, hitProxyMat);
      hitMesh.name = `hit_proxy_${resolved.spec.id}`;
      hitMesh.position.set(0, b.centerY, isWallPanel ? Math.max(b.centerZ, hitD * 0.5) : b.centerZ);
      hitMesh.layers.set(2);
      hitMesh.userData = {
        selectableType: 'item',
        interactiveDevice: true,
        itemId: resolved.spec.id,
      };
      rig.root.add(hitMesh);
    }

    root.add(rig.root);

    entries.push({
      itemId: resolved.spec.id,
      assetId: resolved.asset.id,
      roomId: resolved.spec.roomId ?? '',
      hostGroup: itemEntry.group,
      rig,
    });
  }

  const update = (state: SmartHomeState, dtSec: number, elapsedSec: number): boolean => {
    let anyAnimated = false;

    for (const e of entries) {
      e.rig.root.visible = e.hostGroup.visible;
      if (!e.hostGroup.visible) {
        e.rig.setActive(false);
        continue;
      }

      let isOn = false;
      let mode: 'cool' | 'heat' | 'auto' | 'boost' = 'auto';

      switch (e.assetId) {
        case 'air_purifier':
        case 'washer_dryer':
        case 'range_hood':
        case 'fridge_double':
        case 'shower_set':
        case 'toilet_standard':
        case 'wifi_ac_router':
        case 'wifi_ceiling_ap':
        case 'wifi_ap_panel':
        case 'smart_gateway':
        case 'network_panel': {
          const app = state.appliances?.find((a) => a.itemId === e.itemId);
          isOn = Boolean(app?.on);
          mode = app?.mode === 'boost' ? 'boost' : 'auto';
          break;
        }
        case 'tv_wall': {
          const tv = state.tvs.find((t) => t.itemId === e.itemId || t.roomId === e.roomId);
          isOn = Boolean(tv?.on);
          break;
        }
        case 'ac_wall_indoor': {
          const ac = state.acs.find((a) => a.roomId === e.roomId);
          isOn = Boolean(ac?.on);
          mode = ac?.mode === 'heat' ? 'heat' : 'cool';
          break;
        }
        case 'smart_panel_10':
        case 'smart_panel_4':
        case 'smart_speaker': {
          isOn = state.activeScene !== 'away';
          break;
        }
      }

      e.rig.setActive(isOn, { mode });
      if (e.rig.update(dtSec, elapsedSec)) {
        anyAnimated = true;
      }
    }

    return anyAnimated;
  };

  const getSnapshot = () => {
    const out: Record<
      string,
      { assetId: string; active: boolean; activeLayerVisible: boolean; visible: boolean }
    > = {};
    for (const e of entries) {
      const activeLayer = e.rig.root.getObjectByName('fx_active_layer');
      out[e.itemId] = {
        assetId: e.assetId,
        active: e.rig.getState().active,
        activeLayerVisible: Boolean(activeLayer?.visible),
        visible: e.rig.root.visible,
      };
    }
    return out;
  };

  const dispose = () => {
    for (const e of entries) {
      e.rig.dispose();
    }
    for (const g of hitProxyGeos) {
      g.dispose();
    }
    hitProxyGeos.length = 0;
    hitProxyMat.dispose();
    entries.length = 0;
  };

  return { root, update, getSnapshot, dispose };
}
