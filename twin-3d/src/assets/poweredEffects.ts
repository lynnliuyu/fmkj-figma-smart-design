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
  buildMusicEqBarsGeometry,
  buildStardustPointsGeometry,
  createCameraFovScanShaderMaterial,
  createHoloHudRingShaderMaterial,
  createLaserStreamShaderMaterial,
  createMicroStardustShaderMaterial,
  createMusicEqBarsShaderMaterial,
  createScreenLuminousShaderMaterial,
  createSmartLockIconShaderMaterial,
  createSoftVolumetricConeShaderMaterial,
  createWifiSignalArcShaderMaterial,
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
    subtitleZh: '紧贴顶沿翡翠 AQI 光圈 + 螺旋洁净微流丝 + 玉白星尘',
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
    subtitleZh: '滚筒双层极细旋转水流光弧 + 顶部极细进度激光丝',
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
    subtitleZh: '动态影院柔光自发光屏 + 墙背柔羽化 Ambilight 溢彩',
    accentColor: 0x60a5fa,
    showcaseAssetId: 'tv_wall',
  },
  {
    id: 'curtain',
    order: 7,
    titleZh: '电动窗帘',
    subtitleZh: '导轨极细静音滑行微光点',
    accentColor: 0xf5c77e,
    showcaseAssetId: 'curtain_motor',
  },
  {
    id: 'lock_door',
    order: 8,
    titleZh: '智能门锁门窗',
    subtitleZh: '悬浮极细发光锁形图标开锁动画 + 解锁微光波',
    accentColor: 0x22e5a8,
    showcaseAssetId: 'smart_lock_hardware',
  },
  {
    id: 'smart_switch',
    order: 9,
    titleZh: '智能开关',
    subtitleZh: '1/2/3/4 开按键边缘柔和暖白微光背光指示灯',
    accentColor: 0xf5c77e,
    showcaseAssetId: 'switch_quad',
  },
  {
    id: 'smart_panel',
    order: 10,
    titleZh: '中控屏与音箱',
    subtitleZh: '10"/4" 屏幕玻璃柔光自发光 + 音箱 3D 音乐 EQ 律动条与声波细环',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'smart_panel_10',
  },
  {
    id: 'smart_bath',
    order: 11,
    titleZh: '智能卫浴',
    subtitleZh: '马桶底座暖光起夜柔光夜灯 + 花洒垂直水流光丝',
    accentColor: 0x38d9ff,
    showcaseAssetId: 'toilet_standard',
  },
  {
    id: 'network_sensor_light',
    order: 12,
    titleZh: '网络传感灯具',
    subtitleZh: '路由器向外 Wi-Fi 信号弧波 + 摄像头 FOV 扇形扫描 + 灯具真实色温光束',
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
    runningLabelZh: '洁净净化中 · 顶沿翡翠 AQI 光圈与螺旋洁净微流丝',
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
    runningLabelZh: '洗烘运转中 · 滚筒双层极细旋转水流光弧与进度光丝',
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
    runningLabelZh: '观影点亮中 · 屏幕柔光画面自发光与墙背 Ambilight 溢彩',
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
    runningLabelZh: '窗帘静音运行中 · 导轨极细滑行微光点',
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
    runningLabelZh: '智能开锁中 · 锁形图标锁梁弹起解锁动画与确认光波',
    standbyLabelZh: '已反锁布防',
    animated: true,
    defaultActive: true,
  },
  sensor_contact: {
    category: 'lock_door',
    accentColor: 0x22e5a8,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击模拟门窗开合',
    runningLabelZh: '门窗开启 · 光学传感微光提示',
    standbyLabelZh: '门窗闭合守护',
    animated: true,
  },
  smart_doorbell: {
    category: 'lock_door',
    accentColor: 0x22e5a8,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击触发可视门铃迎宾',
    runningLabelZh: '来客监测中 · 门铃柔和迎宾光环',
    standbyLabelZh: '门铃待机守卫',
    animated: true,
  },

  // 9. 智能开关（1/2/3/4 开）
  switch_single: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换单开智能照明',
    runningLabelZh: '回路已点亮 · 按键边缘暖白微光背光指示',
    standbyLabelZh: '回路已关闭',
    animated: true,
  },
  switch_double: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换双开智能照明',
    runningLabelZh: '双路已点亮 · 双键柔和背光指示灯',
    standbyLabelZh: '双路已关闭',
    animated: true,
  },
  switch_triple: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换三开情景开关',
    runningLabelZh: '三路情景开启 · 三键柔和背光指示灯',
    standbyLabelZh: '三路已关闭',
    animated: true,
  },
  switch_quad: {
    category: 'smart_switch',
    accentColor: 0xf5c77e,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换四开情景面板',
    runningLabelZh: '四路情景点亮 · 按键边缘柔和微光背光指示灯',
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
    runningLabelZh: '中控屏点亮 · 屏幕玻璃柔光自发光界面',
    standbyLabelZh: '中控屏息屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_panel_4: {
    category: 'smart_panel',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击唤醒 4 寸智慧屏',
    runningLabelZh: '智慧屏点亮 · 屏幕玻璃柔光自发光就绪',
    standbyLabelZh: '智慧屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_control_panel: {
    category: 'smart_panel',
    accentColor: 0x38d9ff,
    secondaryColor: 0x60a5fa,
    actionHintZh: '点击唤醒智能面板',
    runningLabelZh: '触控屏点亮 · 柔和自发光面板界面',
    standbyLabelZh: '触控屏待机',
    animated: true,
  },
  smart_speaker: {
    category: 'smart_panel',
    accentColor: 0x60a5fa,
    secondaryColor: 0x38d9ff,
    actionHintZh: '点击播放智能音箱音乐动效',
    runningLabelZh: '音乐播放中 · 3D 音频柱 EQ 律动条与轻盈声波细环',
    standbyLabelZh: '音箱静默待命',
    animated: true,
    defaultActive: true,
  },

  // 11. 智能卫浴
  toilet_standard: {
    category: 'smart_bath',
    accentColor: 0x38d9ff,
    secondaryColor: 0xf5c77e,
    actionHintZh: '点击切换智能马桶起夜夜灯',
    runningLabelZh: '感应起夜夜灯 · 底座温暖柔光夜灯光晕',
    standbyLabelZh: '马桶节能待机',
    animated: true,
    defaultActive: true,
  },
  shower_set: {
    category: 'smart_bath',
    accentColor: 0x38d9ff,
    secondaryColor: 0xe8f8ff,
    actionHintZh: '点击启停恒温淋浴水雾',
    runningLabelZh: '恒温淋浴中 · 垂直水流光丝下落与微光水滴',
    standbyLabelZh: '花洒关闭',
    animated: true,
    defaultActive: true,
  },

  // 12. 网络 AP / 传感器 / 照明灯具
  wifi_ac_router: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    secondaryColor: 0xe8f8ff,
    actionHintZh: '点击展示主路由 Wi-Fi 信号发射',
    runningLabelZh: '高速组网中 · 多层极细 Wi-Fi 信号弧形波纹持续外扩',
    standbyLabelZh: '网络节点待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ceiling_ap: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击展示吸顶 AP 信号发射',
    runningLabelZh: '吸顶漫游覆盖中 · 极细 Wi-Fi 信号弧波向下外扩',
    standbyLabelZh: 'AP 待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ap_panel: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击展示面板 AP 信号发射',
    runningLabelZh: '面板 AP 满格发射中 · 极细 Wi-Fi 扇形信号弧外扩',
    standbyLabelZh: '面板 AP 待机',
    animated: true,
  },
  smart_gateway: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看本地中枢信号状态',
    runningLabelZh: '本地中枢在线 · 无线信号弧波发射中',
    standbyLabelZh: '网关待机',
    animated: true,
  },
  network_panel: {
    category: 'network_sensor_light',
    accentColor: 0x38d9ff,
    actionHintZh: '点击查看网口链路状态',
    runningLabelZh: '千兆链路在线 · 无线微弱信号脉冲',
    standbyLabelZh: '端口待机',
  },
  smart_camera: {
    category: 'network_sensor_light',
    accentColor: 0x22e5a8,
    actionHintZh: '点击启停安防摄像头区域扫描',
    runningLabelZh: '巡检监控中 · 镜头前方扇形 FOV 区域扫描光幕左右摆动',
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
    runningLabelZh: '照明已点亮 · 可调色温柔羽化真实光束与光晕',
    standbyLabelZh: '照明已关闭',
    animated: true,
  },
  pendant_light: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关线性吊灯',
    runningLabelZh: '餐桌暖光点亮中 · 真实色温柔光洗亮',
    standbyLabelZh: '吊灯已关闭',
    animated: true,
  },
  panel_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfff7e6,
    actionHintZh: '点击开关平板灯',
    runningLabelZh: '厨卫无影照明点亮中 · 柔白面光源发光',
    standbyLabelZh: '平板灯关闭',
    animated: true,
  },
  downlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关防眩筒灯',
    runningLabelZh: '防眩筒灯点亮 · 可调色温真实光束与地面光晕',
    standbyLabelZh: '筒灯关闭',
    animated: true,
  },
  spotlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关智能可调色射灯',
    runningLabelZh: '智能调光点亮 · 2700K–6000K 与柔和氛围光束展示',
    standbyLabelZh: '射灯关闭',
    animated: true,
    defaultActive: true,
  },
  track_light_bar: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关磁吸轨道灯',
    runningLabelZh: '磁吸轨道线性暖光点亮',
    standbyLabelZh: '轨道灯关闭',
    animated: true,
  },
  wall_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关洗墙壁灯',
    runningLabelZh: '上下柔羽化洗墙光晕点亮',
    standbyLabelZh: '壁灯关闭',
    animated: true,
  },
  light_strip_bar: {
    category: 'network_sensor_light',
    accentColor: 0xf5c77e,
    actionHintZh: '点击开关暗藏灯带',
    runningLabelZh: '智能可调色暗藏氛围灯带点亮',
    standbyLabelZh: '灯带关闭',
    animated: true,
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
  update: (elapsedSec: number, active: boolean, mode: string, dtSec: number) => boolean | void;
  onActiveChange?: (nextActive: boolean, wasActive: boolean) => void;
  onTriggerClick?: () => void;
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
        // 1. 壁挂空调：5 股空气动力学弯曲激光微流丝 + 出风口发丝温控光丝 + 26 颗顺流高速星尘
        const outletY = b.minY + 0.032;
        const outletZ = b.maxZ + 0.012;
        const streamMats: THREE.ShaderMaterial[] = [];
        const laneCount = 5;
        const scaleSpan = Math.min(1.15, Math.max(0.28, b.w / 0.86));
        const halfSpan = b.w * 0.39;

        for (let i = 0; i < laneCount; i++) {
          const u = (i / (laneCount - 1)) * 2 - 1; // -1 .. +1
          const x0 = u * halfSpan;
          const archBoost = 1 - Math.abs(u) * 0.16;
          const reachZ = (1.04 + 0.22 * archBoost) * scaleSpan * (i % 2 === 0 ? 1.0 : 0.93);
          const dropY = (0.46 + 0.17 * (1 - Math.abs(u) * 0.32)) * scaleSpan;
          const fanOutX = u * 0.21 * scaleSpan;

          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x0, outletY, outletZ),
            new THREE.Vector3(x0 + fanOutX * 0.26, outletY - dropY * 0.12, outletZ + reachZ * 0.32),
            new THREE.Vector3(x0 + fanOutX * 0.68, outletY - dropY * 0.48, outletZ + reachZ * 0.72),
            new THREE.Vector3(x0 + fanOutX, outletY - dropY, outletZ + reachZ),
          ]);
          const ribbonGeo = trackGeo(buildCrossedRibbonGeometry(curve, 0.026, 44));
          const mat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.cool.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.98,
              speed: 1.08 + (i % 3) * 0.11,
              pulseFreq: 2.2,
              phase: i * 0.2,
              corePower: 7.4,
              haloFalloff: 4.4,
              baseVisibility: 0.54,
              intensity: 1.82,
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
        // 2. 空气净化器：严格贴合巴慕达 air_purifier.glb（preserveAspect 真实机身半宽 ≈ 0.1845*h = 118.1mm，顶沿实测高度 639.492mm，顶沿半宽 116.3mm，顶部圆格栅半径 101.9mm）
        // 顶环微压至 y = b.maxY - 0.0003（639.7mm，距实测 639.492mm 顶沿间隙仅 0.208mm < 0.5mm，零穿模、零外伸），螺旋洁净微流丝从顶面格栅内部优雅升起
        const bodyHalfSpan = Math.min(b.w * 0.5, b.d * 0.5, b.h * 0.1845);
        const grilleR = Math.min(bodyHalfSpan * 0.87, b.h * 0.16);
        const aqiPlaneSize = bodyHalfSpan * 1.97;

        const aqiGeo = trackGeo(new THREE.PlaneGeometry(aqiPlaneSize, aqiPlaneSize));
        aqiGeo.rotateX(-Math.PI / 2);
        const aqiMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.eco.core,
            haloColor: OPTICAL_PALETTES.eco.halo,
            opacity: 0.92,
            radius1: 0.86,
            thickness1: 0.014,
            radius2: 0,
            tickCount: 0,
            rotSpeed1: 0,
            rotSpeed2: 0,
            sweepArc: 0,
            sweepFill: 0,
            expandMode: 0,
            intensity: 1.52,
          })
        );
        const aqiRing = disableRaycast(new THREE.Mesh(aqiGeo, aqiMat));
        aqiRing.name = 'fx_purifier_top_ring';
        aqiRing.position.set(0, b.maxY - 0.0003, b.centerZ);
        aqiRing.renderOrder = 21;
        activeGroup.add(aqiRing);

        // 3 股从真实顶面格栅内部优雅升起的极细螺旋洁净激光微流丝
        const spiralHost = new THREE.Group();
        spiralHost.name = 'fx_purifier_spiral_host';
        spiralHost.position.set(0, b.maxY - 0.006, b.centerZ);
        activeGroup.add(spiralHost);

        const spiralMats: THREE.ShaderMaterial[] = [];
        const helixCount = 3;
        const riseH = 0.84;
        for (let i = 0; i < helixCount; i++) {
          const baseAng = (i / helixCount) * Math.PI * 2;
          const pts: THREE.Vector3[] = [];
          const steps = 14;
          for (let s = 0; s <= steps; s++) {
            const frac = s / steps;
            const ang = baseAng + frac * Math.PI * 2.45;
            const rad = grilleR * (0.36 + 0.78 * Math.pow(frac, 0.85));
            pts.push(new THREE.Vector3(Math.cos(ang) * rad, frac * riseH, Math.sin(ang) * rad));
          }
          const curve = new THREE.CatmullRomCurve3(pts);
          const geo = trackGeo(buildCrossedRibbonGeometry(curve, 0.02, 52));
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

        // 26 颗从格栅内部上升消隐的玉白星尘粒子
        const stardust = Array.from({ length: 26 }, (_, idx) => ({
          pos: [0, b.maxY + 0.004, b.centerZ] as [number, number, number],
          phase: idx / 26,
          size: 9.5 + (idx % 4) * 2.6,
          param: [grilleR * (0.68 + (idx % 3) * 0.2), riseH * 1.04, (idx * 2.39996) % (Math.PI * 2)] as [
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
        // 4. 洗烘一体机：精准对齐真 washer_dryer.glb 滚筒门心 462.2mm（0.5438 * h）与滚筒玻璃前缘（z = b.maxZ + 0.008）
        const drumY = b.minY + b.h * 0.5438;
        const drumR = Math.min(b.w, b.h) * 0.305;
        const doorZ = b.maxZ + 0.008;

        const hudSize = drumR * 2.12;
        const hudGeo = trackGeo(new THREE.PlaneGeometry(hudSize, hudSize));
        const hudMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.96,
            radius1: 0.78,
            thickness1: 0.0062,
            radius2: 0.56,
            thickness2: 0.0056,
            tickCount: 0,
            rotSpeed1: 0,
            rotSpeed2: 3.15,
            sweepArc: 2.35,
            sweepFill: 0.06,
            expandMode: 0,
            intensity: 1.66,
          })
        );
        const hudMesh = disableRaycast(new THREE.Mesh(hudGeo, hudMat));
        hudMesh.name = 'fx_washer_outer_hud';
        hudMesh.position.set(0, drumY, doorZ);
        hudMesh.renderOrder = 21;
        activeGroup.add(hudMesh);

        // 内筒第二层极细反向旋转相干水流光弧（轻盈层次，与主光环同心对齐 462.2mm）
        const innerHudGeo = trackGeo(new THREE.PlaneGeometry(hudSize * 0.74, hudSize * 0.74));
        const innerHudMat = trackMat(
          createHoloHudRingShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: 0x60a5fa,
            opacity: 0.88,
            radius1: 0.64,
            thickness1: 0.0058,
            radius2: 0,
            tickCount: 0,
            rotSpeed2: -4.1,
            sweepArc: 1.7,
            sweepFill: 0,
            expandMode: 0,
            intensity: 1.56,
          })
        );
        const innerHud = disableRaycast(new THREE.Mesh(innerHudGeo, innerHudMat));
        innerHud.name = 'fx_washer_inner_hud';
        innerHud.position.set(0, drumY, doorZ + 0.004);
        innerHud.renderOrder = 22;
        activeGroup.add(innerHud);

        // 操控区极细高亮呼吸进度激光丝（紧贴真 GLB 上部操控面板前缘）
        const progCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-b.w * 0.34, b.maxY - 0.072, b.maxZ - 0.006),
          new THREE.Vector3(0, b.maxY - 0.072, b.maxZ - 0.003),
          new THREE.Vector3(b.w * 0.34, b.maxY - 0.072, b.maxZ - 0.006),
        ]);
        const progGeo = trackGeo(buildCrossedRibbonGeometry(progCurve, 0.01, 24));
        const progMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.cool.core,
            haloColor: OPTICAL_PALETTES.cool.halo,
            opacity: 0.96,
            speed: 0.92,
            pulseFreq: 1.65,
            corePower: 7.0,
            haloFalloff: 5.5,
            baseVisibility: 0.54,
            intensity: 1.64,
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
        // 6. 电视影音：屏幕面板清晰细腻动态画面柔光自发光（去掉生硬边框线）+ 墙背柔和贴墙 Ambilight 溢彩
        const screenGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.94, b.h * 0.89));
        const screenMat = trackMat(
          createScreenLuminousShaderMaterial({
            colorA: 0x3b82f6,
            colorB: 0x38bdf8,
            coreColor: 0xfde68a,
            opacity: 0.84,
            variant: 1,
            intensity: 1.24,
          })
        );
        const screen = disableRaycast(new THREE.Mesh(screenGeo, screenMat));
        screen.position.set(0, b.centerY, b.maxZ + 0.01);
        screen.renderOrder = 20;
        activeGroup.add(screen);

        const ambiGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.56, b.h * 1.64));
        const ambiMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: 0x60a5fa,
            colorB: 0x38d9ff,
            opacity: 0.48,
            shapeMode: 1,
            falloff: 2.55,
            intensity: 1.28,
          })
        );
        const ambi = disableRaycast(new THREE.Mesh(ambiGeo, ambiMat));
        ambi.position.set(0, b.centerY, b.minZ + 0.008);
        ambi.renderOrder = 16;
        activeGroup.add(ambi);

        const colA = new THREE.Color(0x3b82f6);
        const colB = new THREE.Color(0x38d9ff);
        const colC = new THREE.Color(0xf59e0b);
        const tmpCol = new THREE.Color();

        animators.push({
          update(elapsed) {
            screenMat.uniforms.uTime.value = elapsed;
            ambiMat.uniforms.uTime.value = elapsed;
            const t1 = 0.5 + 0.5 * Math.sin(elapsed * 0.42);
            const t2 = 0.5 + 0.5 * Math.cos(elapsed * 0.29);
            tmpCol.copy(colA).lerp(colB, t1).lerp(colC, t2 * 0.28);
            ambiMat.uniforms.uColorA.value.copy(tmpCol);
            screenMat.uniforms.uColorA.value.copy(tmpCol);
          },
        });
        break;
      }

      case 'curtain': {
        // 7. 电动窗帘：仅保留导轨极细静音滑行微光点（去掉抢戏的大框线与竖直激光杠）
        const railW = options.showcaseContext ? 1.4 : Math.max(b.w, 0.9);
        const railY = b.maxY + 0.02;
        const railZ = b.centerZ + 0.05;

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
            opacity: 0.42,
            speed: 0.58,
            pulseFreq: 1.4,
            corePower: 7.4,
            haloFalloff: 6.2,
            baseVisibility: 0.3,
            intensity: 1.18,
          })
        );
        const rightRailMat = trackMat(
          createLaserStreamShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.42,
            speed: 0.58,
            pulseFreq: 1.4,
            phase: 0.5,
            corePower: 7.4,
            haloFalloff: 6.2,
            baseVisibility: 0.3,
            intensity: 1.18,
          })
        );
        const leftRail = disableRaycast(
          new THREE.Mesh(trackGeo(buildCrossedRibbonGeometry(leftRailCurve, 0.0085, 22)), leftRailMat)
        );
        const rightRail = disableRaycast(
          new THREE.Mesh(trackGeo(buildCrossedRibbonGeometry(rightRailCurve, 0.0085, 22)), rightRailMat)
        );
        leftRail.renderOrder = 21;
        rightRail.renderOrder = 21;
        activeGroup.add(leftRail, rightRail);

        // 导轨极细静音滑行微光点（左右双核）
        const runnerGeo = trackGeo(
          buildStardustPointsGeometry([{ pos: [0, 0, 0], phase: 0, size: 17, param: [0, 0, 0] }])
        );
        const runnerMat = trackMat(
          createMicroStardustShaderMaterial({
            coreColor: OPTICAL_PALETTES.warm.core,
            haloColor: OPTICAL_PALETTES.warm.halo,
            opacity: 0.96,
            sizeScale: 28,
            speed: 0.72,
            flowMode: 0,
            intensity: 1.56,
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
        // 8. 智能门锁：单次触发开锁小动画（约 1.8s 播放后干净落定进入严格静止态，彻底杜绝自动循环开锁！）
        const isDoorLock = asset.id.includes('lock');
        if (isDoorLock) {
          const UNLOCK_ANIM_DURATION_SEC = 1.8;
          const RESTING_DOOR_YAW_RAD = THREE.MathUtils.degToRad(58);
          const iconSize = Math.max(0.28, b.h * 0.88);
          const lockIconGeo = trackGeo(new THREE.PlaneGeometry(iconSize, iconSize));
          const lockIconMat = trackMat(
            createSmartLockIconShaderMaterial({
              lockedCoreColor: OPTICAL_PALETTES.warm.core,
              lockedHaloColor: OPTICAL_PALETTES.warm.halo,
              unlockedCoreColor: OPTICAL_PALETTES.eco.core,
              unlockedHaloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.98,
              lineWidth: 0.016,
              intensity: 1.72,
            })
          );
          const lockIconMesh = disableRaycast(new THREE.Mesh(lockIconGeo, lockIconMat));
          lockIconMesh.name = 'fx_smart_lock_icon';
          lockIconMesh.position.set(0, b.centerY + 0.02, b.maxZ + 0.055);
          lockIconMesh.renderOrder = 23;
          activeGroup.add(lockIconMesh);

          const backHaloGeo = trackGeo(new THREE.PlaneGeometry(iconSize * 1.15, iconSize * 1.15));
          const backHaloMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.warm.halo,
              colorB: OPTICAL_PALETTES.warm.core,
              opacity: 0.22,
              shapeMode: 2,
              falloff: 3.4,
              intensity: 1.16,
            })
          );
          const backHalo = disableRaycast(new THREE.Mesh(backHaloGeo, backHaloMat));
          backHalo.name = 'fx_smart_lock_halo';
          backHalo.position.set(0, b.centerY + 0.02, b.maxZ + 0.036);
          backHalo.renderOrder = 20;
          activeGroup.add(backHalo);

          let doorPivot: THREE.Group | null = null;
          if (options.showcaseContext) {
            doorPivot = new THREE.Group();
            doorPivot.name = 'fx_smart_lock_door_pivot';
            doorPivot.position.set(-0.34, b.minY - 0.52, b.minZ - 0.02);
            doorPivot.rotation.y = RESTING_DOOR_YAW_RAD;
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

          const lockedCol = new THREE.Color(OPTICAL_PALETTES.warm.halo);
          const unlockedCol = new THREE.Color(OPTICAL_PALETTES.eco.halo);
          const tmpGlow = new THREE.Color();

          let unlockPlaying = false;
          let unlockAgeSec = -1;

          const applyStaticRestingPose = () => {
            unlockPlaying = false;
            unlockAgeSec = -1;
            lockIconMat.uniforms.uShackleLift.value = 0;
            lockIconMat.uniforms.uShackleAngle.value = 0;
            lockIconMat.uniforms.uUnlockColorMix.value = 0;
            lockIconMat.uniforms.uWaveProgress.value = 0;
            lockIconMat.uniforms.uWaveOpacity.value = 0;
            backHaloMat.uniforms.uTime.value = 0;
            backHaloMat.uniforms.uColorA.value.copy(lockedCol);
            if (doorPivot) {
              doorPivot.rotation.y = RESTING_DOOR_YAW_RAD;
            }
            lockIconMesh.userData.lockAnimState = {
              playing: false,
              shackleLift: 0,
              shackleAngle: 0,
              waveProgress: 0,
              waveOpacity: 0,
              unlockColorMix: 0,
            };
          };

          const triggerUnlockOnce = () => {
            unlockPlaying = true;
            unlockAgeSec = 0;
          };

          applyStaticRestingPose();

          animators.push({
            onActiveChange(nextActive, wasActive) {
              if (!nextActive) {
                applyStaticRestingPose();
              } else if (!wasActive) {
                // active 从 false -> true 跃迁：单次触发开锁小动画
                triggerUnlockOnce();
              }
            },
            onTriggerClick() {
              // 收到用户点击 / 展台「触发点击特效」：单次触发开锁小动画
              triggerUnlockOnce();
            },
            update(elapsed, _active, _mode, dtSec) {
              if (!unlockPlaying) {
                // 静止稳态：绝对零更新、零抖动、零循环重开
                return false;
              }

              unlockAgeSec += dtSec;
              if (unlockAgeSec >= UNLOCK_ANIM_DURATION_SEC) {
                applyStaticRestingPose();
                return false;
              }

              const t = Math.max(0, Math.min(1, unlockAgeSec / UNLOCK_ANIM_DURATION_SEC));
              const openRise =
                THREE.MathUtils.smoothstep(t, 0.02, 0.24) *
                (1 - THREE.MathUtils.smoothstep(t, 0.7, 0.96));
              const openSwing =
                THREE.MathUtils.smoothstep(t, 0.08, 0.28) *
                (1 - THREE.MathUtils.smoothstep(t, 0.68, 0.94));
              const unlockColorMix =
                THREE.MathUtils.smoothstep(t, 0.04, 0.22) *
                (1 - THREE.MathUtils.smoothstep(t, 0.72, 0.96));

              const waveT = Math.max(0, Math.min(1, (t - 0.16) / 0.44));
              const waveOpacity =
                waveT > 0 && waveT < 1
                  ? THREE.MathUtils.smoothstep(waveT, 0, 0.12) * Math.pow(1 - waveT, 1.5)
                  : 0;
              const shackleAngle = openSwing * 0.44;

              lockIconMat.uniforms.uTime.value = elapsed;
              lockIconMat.uniforms.uShackleLift.value = openRise;
              lockIconMat.uniforms.uShackleAngle.value = shackleAngle;
              lockIconMat.uniforms.uUnlockColorMix.value = unlockColorMix;
              lockIconMat.uniforms.uWaveProgress.value = waveT;
              lockIconMat.uniforms.uWaveOpacity.value = waveOpacity;

              backHaloMat.uniforms.uTime.value = unlockAgeSec;
              tmpGlow.copy(lockedCol).lerp(unlockedCol, unlockColorMix);
              backHaloMat.uniforms.uColorA.value.copy(tmpGlow);

              if (doorPivot) {
                doorPivot.rotation.y = RESTING_DOOR_YAW_RAD + THREE.MathUtils.degToRad(10 * openRise);
              }
              lockIconMesh.userData.lockAnimState = {
                playing: true,
                shackleLift: openRise,
                shackleAngle,
                waveProgress: waveT,
                waveOpacity,
                unlockColorMix,
              };
              return true;
            },
          });
        } else {
          // 门窗磁 / 智能门铃：克制极细迎宾/传感微光脉冲 + 柔和墙面背光
          const ringGeo = trackGeo(new THREE.PlaneGeometry(0.28, 0.28));
          const ringMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: OPTICAL_PALETTES.eco.core,
              haloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.88,
              radius1: 0.65,
              thickness1: 0.012,
              sweepArc: 0,
              centerDot: 0.05,
              expandMode: 1,
              expandSpeed: 0.5,
              intensity: 1.46,
            })
          );
          const ringMesh = disableRaycast(new THREE.Mesh(ringGeo, ringMat));
          ringMesh.position.set(0, b.centerY, b.maxZ + 0.016);
          ringMesh.renderOrder = 21;
          activeGroup.add(ringMesh);

          const haloGeo = trackGeo(new THREE.PlaneGeometry(0.24, 0.24));
          const haloMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: OPTICAL_PALETTES.eco.halo,
              colorB: OPTICAL_PALETTES.eco.core,
              opacity: 0.24,
              shapeMode: 2,
              falloff: 3.4,
              intensity: 1.15,
            })
          );
          const haloMesh = disableRaycast(new THREE.Mesh(haloGeo, haloMat));
          haloMesh.position.set(0, b.centerY, b.maxZ + 0.008);
          haloMesh.renderOrder = 19;
          activeGroup.add(haloMesh);

          animators.push({
            update(elapsed) {
              ringMat.uniforms.uTime.value = elapsed;
              haloMat.uniforms.uTime.value = elapsed;
            },
          });
        }
        break;
      }

      case 'smart_switch': {
        // 9. 智能开关：仅保留按键边缘柔和暖白微光背光指示灯（去掉多余扫描边框）+ 极轻墙面柔和微光
        const gangs =
          asset.id === 'switch_quad'
            ? 4
            : asset.id === 'switch_triple'
              ? 3
              : asset.id === 'switch_double'
                ? 2
                : 1;

        const barMats: THREE.ShaderMaterial[] = [];
        const barW = Math.max(0.012, (b.w * 0.68) / gangs - 0.006);
        for (let g = 0; g < gangs; g++) {
          const x = gangs === 1 ? 0 : (g / (gangs - 1) - 0.5) * (b.w * 0.6);
          const barCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x - barW * 0.5, b.centerY + b.h * 0.14, b.maxZ + 0.008),
            new THREE.Vector3(x, b.centerY + b.h * 0.14, b.maxZ + 0.009),
            new THREE.Vector3(x + barW * 0.5, b.centerY + b.h * 0.14, b.maxZ + 0.008),
          ]);
          const barGeo = trackGeo(buildCrossedRibbonGeometry(barCurve, 0.006, 10));
          const bMat = trackMat(
            createLaserStreamShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.94,
              speed: 0.25,
              pulseFreq: 0.6,
              phase: g * 0.25,
              corePower: 6.4,
              haloFalloff: 5.2,
              baseVisibility: 0.84,
              intensity: 1.46,
            })
          );
          const bar = disableRaycast(new THREE.Mesh(barGeo, bMat));
          bar.renderOrder = 22;
          activeGroup.add(bar);
          barMats.push(bMat);
        }

        const backGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.48, b.h * 1.48));
        const backMat = trackMat(
          createSoftVolumetricConeShaderMaterial({
            colorA: OPTICAL_PALETTES.warm.halo,
            colorB: OPTICAL_PALETTES.warm.core,
            opacity: 0.22,
            shapeMode: 1,
            falloff: 3.6,
            intensity: 1.15,
          })
        );
        const back = disableRaycast(new THREE.Mesh(backGeo, backMat));
        back.position.set(0, b.centerY, b.maxZ + 0.004);
        back.renderOrder = 19;
        activeGroup.add(back);

        animators.push({
          update(elapsed) {
            backMat.uniforms.uTime.value = elapsed;
            for (const bm of barMats) bm.uniforms.uTime.value = elapsed;
          },
        });
        break;
      }

      case 'smart_panel': {
        if (asset.id === 'smart_speaker') {
          // 10b. 智能音箱：3D 音乐播放动效 —— 7 根极细发光音频柱 EQ 律动条 + 1–2 道轻盈同心声波细环（彻底删掉加湿器蓝点点！）
          const spR = Math.max(0.078, Math.min(b.w, b.d) * 0.54);

          const eqGeo = trackGeo(
            buildMusicEqBarsGeometry(7, spR * 2.1, Math.max(0.16, spR * 1.95), 0.013, spR * 0.26)
          );
          const eqMat = trackMat(
            createMusicEqBarsShaderMaterial({
              coreColor: OPTICAL_PALETTES.media.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              peakColor: 0x818cf8,
              opacity: 0.98,
              tempo: 1.0,
              intensity: 1.72,
            })
          );
          const eqBars = disableRaycast(new THREE.Mesh(eqGeo, eqMat));
          eqBars.name = 'fx_speaker_music_eq';
          eqBars.position.set(0, b.maxY + 0.014, b.centerZ);
          eqBars.renderOrder = 22;
          activeGroup.add(eqBars);

          // 随节拍从音箱向外轻盈扩散的 1–2 道极细同心声波细环（纯对称无雷达扫描）
          const waveGeo = trackGeo(new THREE.PlaneGeometry(spR * 4.4, spR * 4.4));
          waveGeo.rotateX(-Math.PI / 2);
          const waveMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: OPTICAL_PALETTES.media.core,
              haloColor: OPTICAL_PALETTES.cool.halo,
              opacity: 0.86,
              radius1: 0.72,
              thickness1: 0.0085,
              sweepArc: 0,
              rotSpeed2: 0,
              centerDot: 0,
              expandMode: 1,
              expandSpeed: 0.58,
              intensity: 1.54,
            })
          );
          const soundwave = disableRaycast(new THREE.Mesh(waveGeo, waveMat));
          soundwave.name = 'fx_speaker_soundwave';
          soundwave.position.set(0, b.maxY + 0.012, b.centerZ);
          soundwave.renderOrder = 21;
          activeGroup.add(soundwave);

          animators.push({
            update(elapsed, _active, mode) {
              const mult = mode === 'boost' ? 1.35 : 1.0;
              eqMat.uniforms.uTime.value = elapsed * mult;
              waveMat.uniforms.uTime.value = elapsed * mult;
              const beat = 0.8 + 0.2 * Math.sin(elapsed * 4.4);
              waveMat.uniforms.uOpacity.value = 0.76 * beat;
            },
          });
        } else {
          // 10a. 智能中控屏（10"/4"/触控面板）：纯屏内玻璃自发光，彻底去除任何屏外光晕/光雾网格
          // 尺寸严格收缩在 buildSmartScreenGroup 物理玻璃显示框内部（不越过面板物理边框 1 毫米）
          const isTenInch = asset.id === 'smart_panel_10';
          const scrW = b.w * (isTenInch ? 0.84 : 0.78);
          const scrH = b.h * (isTenInch ? 0.8 : 0.74);
          const scrY = b.centerY + b.h * (isTenInch ? 0.015 : 0.02);
          const scrGeo = trackGeo(new THREE.PlaneGeometry(scrW, scrH));
          const scrMat = trackMat(
            createScreenLuminousShaderMaterial({
              colorA: 0xc5e4ff,
              colorB: 0xffeccf,
              coreColor: 0xffffff,
              opacity: 0.9,
              variant: 0,
              intensity: 1.18,
            })
          );
          const scr = disableRaycast(new THREE.Mesh(scrGeo, scrMat));
          scr.name = 'fx_panel_luminous_screen';
          scr.position.set(0, scrY, b.maxZ + 0.0044);
          scr.renderOrder = 21;
          activeGroup.add(scr);

          animators.push({
            update(elapsed) {
              scrMat.uniforms.uTime.value = elapsed;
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
          // 11b. 智能马桶：底座一圈极克制温暖起夜柔光夜灯（去掉生硬雷达刻度圈）+ 极细侧边指示点
          const glowSize = footprintR * 2.85;
          const poolGeo = trackGeo(new THREE.PlaneGeometry(glowSize, glowSize));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: 0xffb354,
              colorB: 0xfff1d2,
              opacity: 0.58,
              shapeMode: 2,
              falloff: 2.75,
              intensity: 1.32,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.position.set(0, b.minY + 0.012, b.centerZ + 0.04);
          pool.renderOrder = 18;
          activeGroup.add(pool);

          // 贴合陶瓷底座下沿的一圈柔和连续暖夜灯光带（零刻度、零扫描）
          const rimGeo = trackGeo(new THREE.PlaneGeometry(glowSize * 0.86, glowSize * 0.86));
          rimGeo.rotateX(-Math.PI / 2);
          const rimMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: 0xfff3d8,
              haloColor: 0xffb354,
              opacity: 0.68,
              radius1: 0.66,
              thickness1: 0.042,
              radius2: 0,
              tickCount: 0,
              sweepArc: 0,
              sweepFill: 0,
              expandMode: 0,
              intensity: 1.26,
            })
          );
          const rim = disableRaycast(new THREE.Mesh(rimGeo, rimMat));
          rim.position.set(0, b.minY + 0.016, b.centerZ + 0.04);
          rim.renderOrder = 19;
          activeGroup.add(rim);

          const dotGeo = trackGeo(
            buildStardustPointsGeometry([
              { pos: [b.w * 0.34, b.minY + b.h * 0.56, b.centerZ + 0.06], phase: 0, size: 12, param: [0, 0, 0] },
            ])
          );
          const dotMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.warm.core,
              haloColor: OPTICAL_PALETTES.warm.halo,
              opacity: 0.88,
              sizeScale: 22,
              speed: 0.65,
              flowMode: 0,
              intensity: 1.38,
            })
          );
          const dot = disableRaycast(new THREE.Points(dotGeo, dotMat));
          dot.renderOrder = 22;
          activeGroup.add(dot);

          animators.push({
            update(elapsed) {
              poolMat.uniforms.uTime.value = elapsed;
              rimMat.uniforms.uTime.value = elapsed;
              dotMat.uniforms.uTime.value = elapsed;
            },
          });
        }
        break;
      }

      case 'network_sensor_light':
      default: {
        // 12. 严格区分真实物理语义：
        //     a) 智能灯具（light_* / lamp_* / spotlight / downlight）：纯真实灯光色温/彩光自发光灯口 + 柔羽化真实光束与地面光晕（0 雷达环/0 刻度圈！）
        //     b) 安防摄像头（camera_* / smart_camera）：镜头前方扇形 FOV 区域扫描光幕 + 亮边扫描线缓缓左右巡检摆动
        //     c) 路由器 / AP（wifi_* / smart_gateway / network_panel）：向外发射扩散的多层极细 Wi-Fi 信号弧形波纹
        //     d) 其余传感器：克制极细传感波纹
        const isFixture =
          asset.id.includes('light') ||
          asset.id.includes('lamp') ||
          asset.id.includes('spotlight') ||
          asset.id.includes('downlight');
        const isCamera = asset.id.includes('camera');
        const isWifiOrNet =
          asset.id.includes('wifi') ||
          asset.id === 'smart_gateway' ||
          asset.id === 'network_panel';

        if (isFixture) {
          const coneH = 0.88;
          const topR = Math.max(0.045, Math.min(b.w, b.d) * 0.45);
          const coneGeo = trackGeo(new THREE.CylinderGeometry(topR, 0.46, coneH, 36, 1, true));
          const coneMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: 0xff9e32,
              colorB: 0xffecc8,
              opacity: 0.38,
              shapeMode: 0,
              fresnelPower: 1.9,
              intensity: 1.48,
            })
          );
          const cone = disableRaycast(new THREE.Mesh(coneGeo, coneMat));
          cone.name = 'fx_light_real_beam';
          cone.position.set(0, b.minY - coneH * 0.5, b.centerZ);
          cone.renderOrder = 17;
          activeGroup.add(cone);

          const poolGeo = trackGeo(new THREE.PlaneGeometry(1.18, 1.18));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: 0xff9e32,
              colorB: 0xffecc8,
              opacity: 0.66,
              shapeMode: 2,
              falloff: 2.45,
              intensity: 1.44,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.name = 'fx_light_real_pool';
          pool.position.set(0, b.minY - coneH + 0.02, b.centerZ);
          pool.renderOrder = 16;
          activeGroup.add(pool);

          // 灯口本身纯粹真实自发光柔光面（绝不套全息雷达圆环/刻度圈）
          const mouthSize = Math.max(0.11, Math.min(b.w, b.d) * 1.18);
          const mouthGeo = trackGeo(new THREE.PlaneGeometry(mouthSize, mouthSize));
          mouthGeo.rotateX(-Math.PI / 2);
          const mouthMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: 0xffb85c,
              colorB: 0xfff6e5,
              opacity: 0.96,
              shapeMode: 2,
              falloff: 1.75,
              intensity: 1.88,
            })
          );
          const mouth = disableRaycast(new THREE.Mesh(mouthGeo, mouthMat));
          mouth.name = 'fx_light_real_aperture';
          mouth.position.set(0, b.minY + 0.005, b.centerZ);
          mouth.renderOrder = 20;
          activeGroup.add(mouth);

          // 真实智能可调色温 & 柔和氛围光色序列：2700K 暖黄 -> 4000K 柔白 -> 6000K 冰白 -> 氛围晚霞橙 -> 氛围柔青蓝
          const lightPaletteStops = [
            { halo: new THREE.Color(0xff9a2e), core: new THREE.Color(0xffebc4) }, // 2700K 暖黄
            { halo: new THREE.Color(0xffda94), core: new THREE.Color(0xfff9ec) }, // 4000K 柔白
            { halo: new THREE.Color(0x8ed6ff), core: new THREE.Color(0xedf8ff) }, // 6000K 冰白
            { halo: new THREE.Color(0xff7f66), core: new THREE.Color(0xffe2d6) }, // 柔和氛围珊瑚暖光
            { halo: new THREE.Color(0x5eead4), core: new THREE.Color(0xe6fff9) }, // 柔和氛围清透青光
          ];
          const curHalo = new THREE.Color();
          const curCore = new THREE.Color();

          animators.push({
            update(elapsed, _active, mode) {
              coneMat.uniforms.uTime.value = elapsed;
              poolMat.uniforms.uTime.value = elapsed;
              mouthMat.uniforms.uTime.value = elapsed;

              if (options.showcaseContext) {
                // 展台运行态平稳柔和轮展 2700K / 4000K / 6000K / 柔和氛围灯光色
                const count = lightPaletteStops.length;
                const pos = (elapsed * 0.24) % count;
                const idxA = Math.floor(pos);
                const idxB = (idxA + 1) % count;
                const frac = pos - idxA;
                const smoothFrac = frac * frac * (3 - 2 * frac);
                curHalo.copy(lightPaletteStops[idxA].halo).lerp(lightPaletteStops[idxB].halo, smoothFrac);
                curCore.copy(lightPaletteStops[idxA].core).lerp(lightPaletteStops[idxB].core, smoothFrac);
              } else if (mode === 'cool') {
                curHalo.copy(lightPaletteStops[2].halo);
                curCore.copy(lightPaletteStops[2].core);
              } else if (mode === 'boost') {
                curHalo.copy(lightPaletteStops[1].halo);
                curCore.copy(lightPaletteStops[1].core);
              } else {
                curHalo.copy(lightPaletteStops[0].halo);
                curCore.copy(lightPaletteStops[0].core);
              }

              coneMat.uniforms.uColorA.value.copy(curHalo);
              coneMat.uniforms.uColorB.value.copy(curCore);
              poolMat.uniforms.uColorA.value.copy(curHalo);
              poolMat.uniforms.uColorB.value.copy(curCore);
              mouthMat.uniforms.uColorA.value.copy(curHalo);
              mouthMat.uniforms.uColorB.value.copy(curCore);
            },
          });
        } else if (isCamera) {
          // 安防摄像头：镜头正前方极细扇形 FOV 区域扫描光幕 + 亮边扫描线，缓缓左右巡检摆动（绝不穿墙）
          const isCeilingMount = asset.mountType === 'ceiling';
          const scanRange = options.showcaseContext ? 1.15 : 1.35;
          const scanWidth = scanRange * 1.32;

          const panPivot = new THREE.Group();
          panPivot.name = 'fx_camera_fov_pan_pivot';
          panPivot.position.set(0, b.centerY - b.h * 0.04, b.maxZ + 0.012);
          activeGroup.add(panPivot);

          // 主水平倾角 FOV 区域扫描扇形光幕（vUv.y = 0 在镜头原点，沿 +Z 延伸，略向下俯视）
          const fovGeo = trackGeo(new THREE.PlaneGeometry(scanWidth, scanRange));
          fovGeo.rotateX(Math.PI / 2);
          // 将平面前移 scanRange/2 使镜头紧贴 vUv.y = 0 起点
          fovGeo.translate(0, 0, scanRange * 0.5);
          const fovMat = trackMat(
            createCameraFovScanShaderMaterial({
              coreColor: OPTICAL_PALETTES.eco.core,
              haloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.88,
              halfFov: 0.56,
              sweepSpeed: 1.25,
              veilOpacity: 0.16,
              intensity: 1.22,
            })
          );
          const fovMesh = disableRaycast(new THREE.Mesh(fovGeo, fovMat));
          fovMesh.name = 'fx_camera_fov_sheet';
          fovMesh.rotation.x = isCeilingMount ? 0.58 : 0.24;
          fovMesh.renderOrder = 21;
          panPivot.add(fovMesh);

          // 辅垂直极轻视角薄幕（低透明度避免光束过曝，仅增强正面视锥立体层次）
          const vertFovGeo = trackGeo(new THREE.PlaneGeometry(scanWidth * 0.44, scanRange));
          vertFovGeo.rotateX(Math.PI / 2);
          vertFovGeo.rotateZ(Math.PI / 2);
          vertFovGeo.translate(0, 0, scanRange * 0.5);
          const vertFovMat = trackMat(
            createCameraFovScanShaderMaterial({
              coreColor: OPTICAL_PALETTES.eco.core,
              haloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.22,
              halfFov: 0.28,
              sweepSpeed: 0.85,
              veilOpacity: 0.08,
              intensity: 1.05,
            })
          );
          const vertFovMesh = disableRaycast(new THREE.Mesh(vertFovGeo, vertFovMat));
          vertFovMesh.rotation.x = isCeilingMount ? 0.58 : 0.24;
          vertFovMesh.renderOrder = 20;
          panPivot.add(vertFovMesh);

          // 镜头光学工作指示微点
          const lensDotGeo = trackGeo(
            buildStardustPointsGeometry([{ pos: [0, 0, 0.008], phase: 0, size: 12, param: [0, 0, 0] }])
          );
          const lensDotMat = trackMat(
            createMicroStardustShaderMaterial({
              coreColor: OPTICAL_PALETTES.eco.core,
              haloColor: OPTICAL_PALETTES.eco.halo,
              opacity: 0.95,
              sizeScale: 24,
              speed: 0.9,
              flowMode: 0,
              intensity: 1.54,
            })
          );
          const lensDot = disableRaycast(new THREE.Points(lensDotGeo, lensDotMat));
          lensDot.renderOrder = 22;
          panPivot.add(lensDot);

          animators.push({
            update(elapsed, _active, mode) {
              const speedMult = mode === 'boost' ? 1.4 : 1.0;
              fovMat.uniforms.uTime.value = elapsed * speedMult;
              vertFovMat.uniforms.uTime.value = elapsed * speedMult;
              lensDotMat.uniforms.uTime.value = elapsed;
              // 镜头扇形光幕缓缓左右来回巡检摆动（±16°，绝不碰后墙）
              panPivot.rotation.y = Math.sin(elapsed * 0.58 * speedMult) * 0.28;
            },
          });
        } else if (isWifiOrNet) {
          // 路由器 / AP：向外连续发射扩散的多层极细 Wi-Fi 信号弧形波纹（保留 #416 boost 增强速率）
          const isCeilingMount = asset.mountType === 'ceiling';
          const isWallMount = asset.mountType === 'wall' && asset.id !== 'wifi_ac_router';
          const baseR = Math.max(0.16, footprintR * 1.05);
          const wifiOpt = deriveOpticalColors(spec.accentColor);

          // 1. 经典扇形向外发射的多层极细 Wi-Fi 弧形信号波
          const fanSize = baseR * 3.1;
          const fanGeo = trackGeo(new THREE.PlaneGeometry(fanSize, fanSize * 0.88));
          const fanMat = trackMat(
            createWifiSignalArcShaderMaterial({
              coreColor: wifiOpt.core.getHex(),
              haloColor: wifiOpt.halo.getHex(),
              opacity: 0.96,
              fanMode: 1,
              halfAngle: 0.94,
              waveCount: 4,
              speed: 0.56,
              thickness: 0.011,
              intensity: 1.66,
            })
          );
          const fanMesh = disableRaycast(new THREE.Mesh(fanGeo, fanMat));
          fanMesh.name = 'fx_wifi_signal_arcs';
          if (isCeilingMount) {
            // 吸顶 AP 向下发散扇形波纹
            fanMesh.rotation.z = Math.PI;
            fanMesh.position.set(0, b.minY - fanSize * 0.42, b.centerZ);
          } else if (isWallMount) {
            // 面板 AP 从墙面向室内 +Z 发射扇形波纹
            fanMesh.rotation.x = Math.PI / 2;
            fanMesh.position.set(0, b.centerY, b.maxZ + fanSize * 0.42);
          } else {
            // 桌面主路由从天线顶部向上/外发射经典 Wi-Fi 扇形波纹
            fanMesh.position.set(0, b.maxY + fanSize * 0.38, b.centerZ);
          }
          fanMesh.renderOrder = 21;
          activeGroup.add(fanMesh);

          // 2. 水平全向柔和信号涟漪（俯视全景与 45° 视角均一眼可见信号外扩）
          const rippleGeo = trackGeo(new THREE.PlaneGeometry(baseR * 4.5, baseR * 4.5));
          rippleGeo.rotateX(-Math.PI / 2);
          const rippleMat = trackMat(
            createWifiSignalArcShaderMaterial({
              coreColor: wifiOpt.core.getHex(),
              haloColor: wifiOpt.halo.getHex(),
              opacity: 0.88,
              fanMode: 0,
              waveCount: 3,
              speed: 0.48,
              thickness: 0.0095,
              intensity: 1.56,
            })
          );
          const rippleMesh = disableRaycast(new THREE.Mesh(rippleGeo, rippleMat));
          rippleMesh.name = 'fx_wifi_signal_ripples';
          rippleMesh.position.set(
            0,
            isCeilingMount ? b.minY - 0.014 : b.centerY,
            isWallMount ? b.maxZ + 0.02 : b.centerZ
          );
          rippleMesh.renderOrder = 20;
          activeGroup.add(rippleMesh);

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              const speedMult = isBoost ? 1.48 : 1.0;
              fanMat.uniforms.uTime.value = elapsed * speedMult;
              fanMat.uniforms.uOpacity.value = isBoost ? 1.0 : 0.94;
              fanMat.uniforms.uIntensity.value = isBoost ? 1.88 : 1.66;
              rippleMat.uniforms.uTime.value = elapsed * speedMult;
              rippleMat.uniforms.uOpacity.value = isBoost ? 0.98 : 0.86;
              rippleMat.uniforms.uIntensity.value = isBoost ? 1.82 : 1.56;
            },
          });
        } else {
          // 其余安防/环境传感节点：克制极细传感微脉冲细环 + 中心柔和状态光点
          const isWallMount = asset.mountType === 'wall';
          const waveZ = isWallMount ? b.maxZ + 0.022 : b.centerZ;
          const baseR = Math.max(0.13, footprintR * 0.9);
          const sensorOpt = deriveOpticalColors(spec.accentColor);

          const waveGeo = trackGeo(new THREE.PlaneGeometry(baseR * 3.8, baseR * 3.8));
          if (!isWallMount) waveGeo.rotateX(-Math.PI / 2);
          const waveMat = trackMat(
            createHoloHudRingShaderMaterial({
              coreColor: sensorOpt.core.getHex(),
              haloColor: sensorOpt.halo.getHex(),
              opacity: 0.9,
              radius1: 0.76,
              thickness1: 0.009,
              sweepArc: 0,
              rotSpeed2: 0,
              centerDot: 0.04,
              expandMode: 1,
              expandSpeed: 0.44,
              intensity: 1.52,
            })
          );
          const waveMesh = disableRaycast(new THREE.Mesh(waveGeo, waveMat));
          waveMesh.position.set(0, b.centerY, waveZ);
          waveMesh.renderOrder = 20;
          activeGroup.add(waveMesh);

          const glowGeo = trackGeo(new THREE.PlaneGeometry(baseR * 1.6, baseR * 1.6));
          if (!isWallMount) glowGeo.rotateX(-Math.PI / 2);
          const glowMat = trackMat(
            createSoftVolumetricConeShaderMaterial({
              colorA: sensorOpt.halo.getHex(),
              colorB: sensorOpt.core.getHex(),
              opacity: 0.24,
              shapeMode: 2,
              falloff: 3.4,
              intensity: 1.16,
            })
          );
          const glowMesh = disableRaycast(new THREE.Mesh(glowGeo, glowMat));
          glowMesh.position.set(0, b.centerY, isWallMount ? b.maxZ + 0.012 : b.centerZ);
          glowMesh.renderOrder = 19;
          activeGroup.add(glowMesh);

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              const speedMult = isBoost ? 1.45 : 1.0;
              waveMat.uniforms.uTime.value = elapsed * speedMult;
              waveMat.uniforms.uIntensity.value = isBoost ? 1.76 : 1.52;
              glowMat.uniforms.uTime.value = elapsed * speedMult;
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
    for (const a of animators) {
      a.onTriggerClick?.();
    }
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
    const wasActive = active;
    active = next;
    if (opts?.mode) activeMode = opts.mode;
    activeGroup.visible = active;
    if (wasActive !== next) {
      for (const a of animators) {
        a.onActiveChange?.(next, wasActive);
      }
    }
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

    // 3. 运行态动画（支持单次触发静止态动画返回 false 以严格冻结）
    if (active) {
      let slotAnimating = false;
      for (const a of animators) {
        const res = a.update(safeElapsed, true, activeMode, safeDt);
        if (res !== false) {
          slotAnimating = true;
        }
      }
      if (spec.animated !== false && slotAnimating) {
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
  'air_purifier',
  'ac_wall_indoor',
  'washer_dryer',
  'range_hood',
  'toilet_standard',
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
