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
    subtitleZh: '双层冷暖送风气流带 + 摆叶摆动 + 状态光条',
    accentColor: 0x38bdf8,
    showcaseAssetId: 'ac_wall_indoor',
  },
  {
    id: 'air_purifier',
    order: 2,
    titleZh: '空气净化器',
    subtitleZh: '高亮度 AQI 顶环呼吸 + 立体盘旋洁净气流',
    accentColor: 0x10b981,
    showcaseAssetId: 'air_purifier',
  },
  {
    id: 'range_hood',
    order: 3,
    titleZh: '抽油烟机',
    subtitleZh: '暖白灶台光锥照明 + 上升油烟吸入流带',
    accentColor: 0xf59e0b,
    showcaseAssetId: 'range_hood',
  },
  {
    id: 'washer_dryer',
    order: 4,
    titleZh: '洗烘一体机',
    subtitleZh: '舱门高速旋转滚筒 + 湛蓝水波背光 + 进度灯',
    accentColor: 0x0ea5e9,
    showcaseAssetId: 'washer_dryer',
  },
  {
    id: 'fridge',
    order: 5,
    titleZh: '双开门冰箱',
    subtitleZh: '门缝柔白冷气微飘 + 冰蓝保鲜状态光条',
    accentColor: 0x67e8f9,
    showcaseAssetId: 'fridge_double',
  },
  {
    id: 'tv_media',
    order: 6,
    titleZh: '电视影音',
    subtitleZh: '动态屏幕亮显 + 背景墙环境溢彩光晕',
    accentColor: 0x818cf8,
    showcaseAssetId: 'tv_wall',
  },
  {
    id: 'curtain',
    order: 7,
    titleZh: '电动窗帘',
    subtitleZh: '双翼静音平滑开合 + 导轨运行微光流',
    accentColor: 0xfbbf24,
    showcaseAssetId: 'curtain_motor',
  },
  {
    id: 'lock_door',
    order: 8,
    titleZh: '智能门锁门窗',
    subtitleZh: '开锁翠绿脉冲环 + 门扇大角度摆开 + 迎宾灯',
    accentColor: 0x34d399,
    showcaseAssetId: 'smart_lock_hardware',
  },
  {
    id: 'smart_switch',
    order: 9,
    titleZh: '智能开关',
    subtitleZh: '1/2/3/4 开高对比按键灯条明暗切换 + 按压回弹',
    accentColor: 0xfde047,
    showcaseAssetId: 'switch_quad',
  },
  {
    id: 'smart_panel',
    order: 10,
    titleZh: '中控屏与音箱',
    subtitleZh: '10"/4" OLED 亮屏区分 + 音箱环形声波呼吸',
    accentColor: 0x38bdf8,
    showcaseAssetId: 'smart_panel_10',
  },
  {
    id: 'smart_bath',
    order: 11,
    titleZh: '智能卫浴',
    subtitleZh: '马桶底部感应夜灯光池 + 淋浴立体水雾落滴',
    accentColor: 0x22d3ee,
    showcaseAssetId: 'toilet_standard',
  },
  {
    id: 'network_sensor_light',
    order: 12,
    titleZh: '网络传感灯具',
    subtitleZh: 'AP 呼吸环 + 传感器探测波 + 3000K 射灯光锥',
    accentColor: 0x60a5fa,
    showcaseAssetId: 'wifi_ac_router',
  },
] as const;

/** 资产库全部用电设备资产 ID → 统一三态特效声明（排除普通强电插座 socket_*） */
export const POWERED_ASSET_FX_MAP: Readonly<Record<string, PoweredFxSpec>> = {
  // 1. 空调暖通
  ac_wall_indoor: {
    category: 'hvac_ac',
    accentColor: 0x38bdf8,
    secondaryColor: 0xfb923c,
    actionHintZh: '点击启停空调送风',
    runningLabelZh: '送风运行中 · 双层气流与摆叶启动',
    standbyLabelZh: '空调待机中',
    animated: true,
    defaultActive: true,
  },
  vrf_thermostat: {
    category: 'hvac_ac',
    accentColor: 0x38bdf8,
    secondaryColor: 0xfb923c,
    actionHintZh: '点击切换暖通控温',
    runningLabelZh: '恒温联动中 · 屏幕背光点亮',
    standbyLabelZh: '温控待机中',
    animated: true,
  },

  // 2. 空气净化器
  air_purifier: {
    category: 'air_purifier',
    accentColor: 0x10b981,
    secondaryColor: 0xf59e0b,
    actionHintZh: '点击启停空气净化',
    runningLabelZh: '洁净净化中 · AQI 翠绿顶环与螺旋气流',
    standbyLabelZh: '净化器待机 · 琥珀监测',
    animated: true,
    defaultActive: true,
  },

  // 3. 抽油烟机
  range_hood: {
    category: 'range_hood',
    accentColor: 0xf59e0b,
    secondaryColor: 0xfef3c7,
    actionHintZh: '点击启停油烟机抽排',
    runningLabelZh: '强力抽排中 · 灶台暖白光锥与上升油烟流',
    standbyLabelZh: '油烟机关闭',
    animated: true,
    defaultActive: true,
  },

  // 4. 洗烘一体机
  washer_dryer: {
    category: 'washer_dryer',
    accentColor: 0x0ea5e9,
    secondaryColor: 0x818cf8,
    actionHintZh: '点击启停洗烘程序',
    runningLabelZh: '洗烘运转中 · 高速旋转滚筒与湛蓝水波光晕',
    standbyLabelZh: '洗烘机待机',
    animated: true,
    defaultActive: true,
  },

  // 5. 双开门冰箱
  fridge_double: {
    category: 'fridge',
    accentColor: 0x67e8f9,
    secondaryColor: 0xbae6fd,
    actionHintZh: '点击切换速冷保鲜 / 节能静默',
    runningLabelZh: '零度保鲜中 · 冷白雾气微飘与冰蓝状态条',
    standbyLabelZh: '节能静默中',
    animated: true,
    defaultActive: true,
  },

  // 6. 电视 / 影音
  tv_wall: {
    category: 'tv_media',
    accentColor: 0x818cf8,
    secondaryColor: 0x38bdf8,
    actionHintZh: '点击开关电视与溢彩',
    runningLabelZh: '观影点亮中 · 屏幕光感与背景墙溢彩光晕',
    standbyLabelZh: '电视息屏待机',
    animated: true,
    defaultActive: true,
  },

  // 7. 电动窗帘 & 电机
  curtain_motor: {
    category: 'curtain',
    accentColor: 0xfbbf24,
    secondaryColor: 0xfde68a,
    actionHintZh: '点击开合电动窗帘',
    runningLabelZh: '窗帘展开中 · 静音导轨微光流',
    standbyLabelZh: '窗帘合拢遮光',
    animated: true,
    defaultActive: true,
  },

  // 8. 智能门锁 & 门窗磁 / 门铃
  smart_lock_hardware: {
    category: 'lock_door',
    accentColor: 0x34d399,
    secondaryColor: 0xf59e0b,
    actionHintZh: '点击开锁 / 反锁入户门',
    runningLabelZh: '已开锁 · 翠绿脉冲光环与门扇 72° 摆开',
    standbyLabelZh: '已反锁布防',
    animated: true,
    defaultActive: true,
  },
  sensor_contact: {
    category: 'lock_door',
    accentColor: 0x34d399,
    secondaryColor: 0x38bdf8,
    actionHintZh: '点击模拟门窗开合',
    runningLabelZh: '门窗开启 · 光学传感呼吸光带',
    standbyLabelZh: '门窗闭合守护',
    animated: true,
  },
  smart_doorbell: {
    category: 'lock_door',
    accentColor: 0x34d399,
    secondaryColor: 0x38bdf8,
    actionHintZh: '点击触发可视门铃迎宾',
    runningLabelZh: '来客监测中 · 门铃环灯与视角微光',
    standbyLabelZh: '门铃待机守卫',
    animated: true,
  },

  // 9. 智能开关（1/2/3/4 开）
  switch_single: {
    category: 'smart_switch',
    accentColor: 0xfde047,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换单开智能照明',
    runningLabelZh: '回路已点亮 · 暖白微光灯条',
    standbyLabelZh: '回路已关闭',
    animated: true,
  },
  switch_double: {
    category: 'smart_switch',
    accentColor: 0xfde047,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换双开智能照明',
    runningLabelZh: '双路已点亮 · 高对比按键灯条',
    standbyLabelZh: '双路已关闭',
    animated: true,
  },
  switch_triple: {
    category: 'smart_switch',
    accentColor: 0xfde047,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换三开情景开关',
    runningLabelZh: '三路情景开启 · 按键呼吸亮显',
    standbyLabelZh: '三路已关闭',
    animated: true,
  },
  switch_quad: {
    category: 'smart_switch',
    accentColor: 0xfde047,
    secondaryColor: 0x64748b,
    actionHintZh: '点击切换四开情景面板',
    runningLabelZh: '四路情景点亮 · 全按键高对比光条',
    standbyLabelZh: '四路已关闭',
    animated: true,
    defaultActive: true,
  },

  // 10. 智能中控屏 & 智能音箱
  smart_panel_10: {
    category: 'smart_panel',
    accentColor: 0x38bdf8,
    secondaryColor: 0x818cf8,
    actionHintZh: '点击唤醒 10 寸中控屏',
    runningLabelZh: '中控屏点亮 · OLED 全屋交互界面',
    standbyLabelZh: '中控屏息屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_panel_4: {
    category: 'smart_panel',
    accentColor: 0x38bdf8,
    secondaryColor: 0x818cf8,
    actionHintZh: '点击唤醒 4 寸智慧屏',
    runningLabelZh: '智慧屏点亮 · 语音与灯控就绪',
    standbyLabelZh: '智慧屏待机',
    animated: true,
    defaultActive: true,
  },
  smart_control_panel: {
    category: 'smart_panel',
    accentColor: 0x38bdf8,
    secondaryColor: 0x818cf8,
    actionHintZh: '点击唤醒智能面板',
    runningLabelZh: '触控屏点亮 · 场景联动就绪',
    standbyLabelZh: '触控屏待机',
    animated: true,
  },
  smart_speaker: {
    category: 'smart_panel',
    accentColor: 0xa855f7,
    secondaryColor: 0x38bdf8,
    actionHintZh: '点击唤醒语音音箱声波',
    runningLabelZh: '语音聆听中 · 顶部环形彩光声波呼吸',
    standbyLabelZh: '音箱静默待命',
    animated: true,
    defaultActive: true,
  },

  // 11. 智能卫浴
  toilet_standard: {
    category: 'smart_bath',
    accentColor: 0x22d3ee,
    secondaryColor: 0xfbbf24,
    actionHintZh: '点击切换智能马桶夜灯',
    runningLabelZh: '感应夜灯点亮 · 柔光暖池与座圈指示',
    standbyLabelZh: '马桶节能待机',
    animated: true,
    defaultActive: true,
  },
  shower_set: {
    category: 'smart_bath',
    accentColor: 0x38bdf8,
    secondaryColor: 0x67e8f9,
    actionHintZh: '点击启停恒温淋浴水雾',
    runningLabelZh: '恒温淋浴中 · 立体水雾锥与落滴波环',
    standbyLabelZh: '花洒关闭',
    animated: true,
    defaultActive: true,
  },

  // 12. 网络 AP / 传感器 / 照明灯具
  wifi_ac_router: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    secondaryColor: 0x0ea5e9,
    actionHintZh: '点击展示主路由信号脉冲',
    runningLabelZh: '高速组网中 · 立体信号脉冲发射',
    standbyLabelZh: '网络节点待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ceiling_ap: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    actionHintZh: '点击展示吸顶 AP 信号环',
    runningLabelZh: '吸顶漫游覆盖中 · 青蓝指示环呼吸',
    standbyLabelZh: 'AP 待机',
    animated: true,
    defaultActive: true,
  },
  wifi_ap_panel: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    actionHintZh: '点击展示面板 AP 覆盖',
    runningLabelZh: '面板 AP 满格发射中',
    standbyLabelZh: '面板 AP 待机',
    animated: true,
  },
  smart_gateway: {
    category: 'network_sensor_light',
    accentColor: 0x60a5fa,
    actionHintZh: '点击查看本地中枢心跳',
    runningLabelZh: '本地中枢在线 · 蓝青心跳脉冲',
    standbyLabelZh: '网关待机',
    animated: true,
  },
  network_panel: {
    category: 'network_sensor_light',
    accentColor: 0x60a5fa,
    actionHintZh: '点击查看网口链路状态',
    runningLabelZh: '千兆链路在线',
    standbyLabelZh: '端口待机',
  },
  smart_camera: {
    category: 'network_sensor_light',
    accentColor: 0x34d399,
    actionHintZh: '点击启停安防摄像头巡航',
    runningLabelZh: '巡航守护中 · 翡翠光学扫描视锥',
    standbyLabelZh: '隐私遮蔽休眠',
    animated: true,
    defaultActive: true,
  },
  sensor_motion: {
    category: 'network_sensor_light',
    accentColor: 0x34d399,
    actionHintZh: '点击测试毫米波存在探测',
    runningLabelZh: '人体存在感应中 · 柔绿雷达涟漪',
    standbyLabelZh: '无人静默监测',
    animated: true,
  },
  sensor_smoke: {
    category: 'network_sensor_light',
    accentColor: 0xef4444,
    secondaryColor: 0x34d399,
    actionHintZh: '点击测试烟感声光自检',
    runningLabelZh: '烟雾监测警戒 · 脉冲指示环',
    standbyLabelZh: '绿点安全守护',
    animated: true,
  },
  sensor_water: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    secondaryColor: 0xef4444,
    actionHintZh: '点击测试水浸告警自检',
    runningLabelZh: '水浸预警激活 · 波纹提示环',
    standbyLabelZh: '干爽守护中',
    animated: true,
  },
  sensor_climate: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    actionHintZh: '点击查看环境传感采样',
    runningLabelZh: '温湿度实时采集中',
    standbyLabelZh: '低功耗采样中',
    animated: true,
  },
  smart_generic_node: {
    category: 'network_sensor_light',
    accentColor: 0x60a5fa,
    actionHintZh: '点击测试智能节点联动',
    runningLabelZh: '节点联动在线',
    standbyLabelZh: '节点待机',
    animated: true,
  },
  distribution_box: {
    category: 'network_sensor_light',
    accentColor: 0xf59e0b,
    actionHintZh: '点击查看强电总控状态',
    runningLabelZh: '全屋回路供电正常',
    standbyLabelZh: '监测待机',
    animated: true,
  },
  weak_current_box: {
    category: 'network_sensor_light',
    accentColor: 0x38bdf8,
    actionHintZh: '点击查看弱电光纤链路',
    runningLabelZh: '光纤与局域网运行中',
    standbyLabelZh: '弱电箱待机',
    animated: true,
  },
  ceiling_light: {
    category: 'network_sensor_light',
    accentColor: 0xfde68a,
    actionHintZh: '点击开关吸顶主灯',
    runningLabelZh: '照明已点亮 · 3000K 暖光光池',
    standbyLabelZh: '照明已关闭',
  },
  pendant_light: {
    category: 'network_sensor_light',
    accentColor: 0xfde68a,
    actionHintZh: '点击开关线性吊灯',
    runningLabelZh: '餐桌暖光点亮中',
    standbyLabelZh: '吊灯已关闭',
  },
  panel_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfef3c7,
    actionHintZh: '点击开关平板灯',
    runningLabelZh: '厨卫无影照明点亮中',
    standbyLabelZh: '平板灯关闭',
  },
  downlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfde68a,
    actionHintZh: '点击开关防眩筒灯',
    runningLabelZh: '防眩筒灯 3000K 暖光洗亮',
    standbyLabelZh: '筒灯关闭',
  },
  spotlight_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfde68a,
    actionHintZh: '点击开关深杯射灯',
    runningLabelZh: '射灯光锥与地面光池点亮',
    standbyLabelZh: '射灯关闭',
    defaultActive: true,
  },
  track_light_bar: {
    category: 'network_sensor_light',
    accentColor: 0xfde68a,
    actionHintZh: '点击开关磁吸轨道灯',
    runningLabelZh: '磁吸轨道线性暖光点亮',
    standbyLabelZh: '轨道灯关闭',
  },
  wall_light_fixture: {
    category: 'network_sensor_light',
    accentColor: 0xfdba74,
    actionHintZh: '点击开关洗墙壁灯',
    runningLabelZh: '上下柔和洗墙光晕点亮',
    standbyLabelZh: '壁灯关闭',
  },
  light_strip_bar: {
    category: 'network_sensor_light',
    accentColor: 0xfdba74,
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

/** 共享柔光径向渐变贴图（Node/无 DOM 环境下自动返回 null，测试安全） */
let cachedSoftGlowTex: THREE.CanvasTexture | null | undefined;
function getSoftGlowTexture(): THREE.CanvasTexture | null {
  if (cachedSoftGlowTex !== undefined) return cachedSoftGlowTex;
  if (typeof document === 'undefined') {
    cachedSoftGlowTex = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedSoftGlowTex = null;
    return null;
  }
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSoftGlowTex = tex;
  return tex;
}

/** 共享平滑气流条带贴图（两头羽化、中段高亮，用于空调/油烟/净化/冰箱冷气） */
let cachedStreamTex: THREE.CanvasTexture | null | undefined;
function getStreamRibbonTexture(): THREE.CanvasTexture | null {
  if (cachedStreamTex !== undefined) return cachedStreamTex;
  if (typeof document === 'undefined') {
    cachedStreamTex = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cachedStreamTex = null;
    return null;
  }
  const gX = ctx.createLinearGradient(0, 0, 128, 0);
  gX.addColorStop(0, 'rgba(255,255,255,0)');
  gX.addColorStop(0.24, 'rgba(255,255,255,0.88)');
  gX.addColorStop(0.76, 'rgba(255,255,255,0.88)');
  gX.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gX;
  ctx.fillRect(0, 0, 128, 64);

  ctx.globalCompositeOperation = 'destination-in';
  const gY = ctx.createLinearGradient(0, 0, 0, 64);
  gY.addColorStop(0, 'rgba(255,255,255,0)');
  gY.addColorStop(0.5, 'rgba(255,255,255,1)');
  gY.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gY;
  ctx.fillRect(0, 0, 128, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedStreamTex = tex;
  return tex;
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
      accentColor: 0x38bdf8,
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
  const disableRaycast = (obj: THREE.Object3D) => {
    obj.raycast = () => {};
    return obj;
  };

  const b = getLocalBoundsFromSpec(asset, sizeMm);
  const footprintR = Math.max(0.16, Math.hypot(b.w, b.d) * 0.54);
  const softGlowTex = getSoftGlowTexture();
  const streamTex = getStreamRibbonTexture();

  // ---- A. 悬停态图层（高对比发光轮廓框 + 呼吸定位环 + 柔光底盘） ----
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'fx_hover_layer';
  hoverGroup.visible = false;
  let hoverEdgeMat: THREE.LineBasicMaterial | null = null;
  let hoverRingMat: THREE.MeshBasicMaterial | null = null;
  let hoverDiscMat: THREE.MeshBasicMaterial | null = null;
  let hoverRingMesh: THREE.Mesh | null = null;

  // ---- B. 点击脉冲图层（双圈 3D 扩散波纹 + 机身瞬间高亮闪光壳 + 弹性缩放） ----
  const pulseGroup = new THREE.Group();
  pulseGroup.name = 'fx_click_pulse_layer';
  pulseGroup.visible = false;
  const pulseRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; delay: number }> = [];
  let flashShellMat: THREE.MeshBasicMaterial | null = null;

  if (!options.activeOnly) {
    const pad = Math.min(0.036, Math.max(0.016, Math.min(b.w, b.h, b.d) * 0.08));
    const boxGeo = new THREE.BoxGeometry(b.w + pad * 2, b.h + pad * 2, b.d + pad * 2);
    const edgesGeo = trackGeo(new THREE.EdgesGeometry(boxGeo));
    boxGeo.dispose();
    hoverEdgeMat = trackMat(
      new THREE.LineBasicMaterial({
        color: spec.accentColor,
        transparent: true,
        opacity: 0.56,
        depthTest: false,
      })
    );
    const edgeLines = disableRaycast(new THREE.LineSegments(edgesGeo, hoverEdgeMat));
    edgeLines.position.set(0, b.centerY, b.centerZ);
    edgeLines.renderOrder = 24;
    hoverGroup.add(edgeLines);

    const ringGeo = trackGeo(new THREE.TorusGeometry(footprintR, Math.max(0.0055, footprintR * 0.018), 10, 48));
    ringGeo.rotateX(Math.PI / 2);
    hoverRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    hoverRingMesh = disableRaycast(new THREE.Mesh(ringGeo, hoverRingMat)) as THREE.Mesh;
    hoverRingMesh.position.set(0, b.minY + 0.016, b.centerZ);
    hoverRingMesh.renderOrder = 22;
    hoverGroup.add(hoverRingMesh);

    const discGeo = trackGeo(new THREE.CircleGeometry(footprintR * 1.14, 36));
    discGeo.rotateX(-Math.PI / 2);
    hoverDiscMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        map: softGlowTex,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const hoverDisc = disableRaycast(new THREE.Mesh(discGeo, hoverDiscMat));
    hoverDisc.position.set(0, b.minY + 0.012, b.centerZ);
    hoverDisc.renderOrder = 21;
    hoverGroup.add(hoverDisc);
    root.add(hoverGroup);

    // 点击 3 层极细光学扩散涟漪 + 轻薄机身微光壳（克制通透，告别粗重块感）
    for (let i = 0; i < 3; i++) {
      const pGeo = trackGeo(
        new THREE.TorusGeometry(footprintR * 0.88, Math.max(0.0055, footprintR * 0.018), 10, 48)
      );
      pGeo.rotateX(Math.PI / 2);
      const pMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: spec.accentColor,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const pMesh = disableRaycast(new THREE.Mesh(pGeo, pMat)) as THREE.Mesh;
      pMesh.position.set(0, b.minY + 0.02 + i * 0.028, b.centerZ);
      pMesh.renderOrder = 26;
      pulseGroup.add(pMesh);
      pulseRings.push({ mesh: pMesh, mat: pMat, delay: i * 0.07 });
    }

    const flashGeo = trackGeo(new THREE.BoxGeometry(b.w + 0.014, b.h + 0.014, b.d + 0.014));
    flashShellMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const flashMesh = disableRaycast(new THREE.Mesh(flashGeo, flashShellMat));
    flashMesh.position.set(0, b.centerY, b.centerZ);
    flashMesh.renderOrder = 25;
    pulseGroup.add(flashMesh);
    root.add(pulseGroup);
  }

  // ---- C. 运行态高辨识 3D 特效图层（12 大类全覆盖） ----
  const activeGroup = new THREE.Group();
  activeGroup.name = 'fx_active_layer';
  activeGroup.visible = false;
  root.add(activeGroup);

  const animators: ActiveSlotAnimator[] = [];

  const buildCategoryActiveFx = () => {
    switch (spec.category) {
      case 'hvac_ac': {
        // 空调：克制通透的冷蓝/暖橙细气流丝带 + 轻缓摆叶 + 纤细状态微光条
        const stripGeo = trackGeo(new THREE.BoxGeometry(b.w * 0.68, 0.008, 0.01));
        const stripMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: spec.accentColor,
            transparent: true,
            opacity: 0.72,
          })
        );
        const strip = disableRaycast(new THREE.Mesh(stripGeo, stripMat));
        strip.position.set(0, b.minY + b.h * 0.24, b.maxZ + 0.01);
        activeGroup.add(strip);

        const vaneGeo = trackGeo(new THREE.BoxGeometry(b.w * 0.82, 0.014, 0.036));
        const vaneMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xe0f2fe,
            transparent: true,
            opacity: 0.56,
          })
        );
        const vane = disableRaycast(new THREE.Mesh(vaneGeo, vaneMat));
        vane.position.set(0, b.minY + 0.032, b.maxZ + 0.016);
        activeGroup.add(vane);

        const ribbons: Array<{
          mesh: THREE.Mesh;
          mat: THREE.MeshBasicMaterial;
          laneX: number;
          layer: number;
          phase: number;
        }> = [];
        const ribbonGeo = trackGeo(new THREE.PlaneGeometry(0.13, 0.36));
        for (let layer = 0; layer < 2; layer++) {
          for (let i = 0; i < 4; i++) {
            const laneX = ((i - 1.5) / 1.5) * Math.max(0.2, b.w * 0.32);
            const mat = trackMat(
              new THREE.MeshBasicMaterial({
                color: spec.accentColor,
                map: streamTex,
                transparent: true,
                opacity: 0.44,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const mesh = disableRaycast(new THREE.Mesh(ribbonGeo, mat)) as THREE.Mesh;
            mesh.rotation.x = -Math.PI * 0.32;
            mesh.renderOrder = 18;
            activeGroup.add(mesh);
            ribbons.push({ mesh, mat, laneX, layer, phase: i * 0.24 + layer * 0.5 });
          }
        }
        animators.push({
          update(elapsed, active, mode) {
            const hex = mode === 'heat' ? (spec.secondaryColor ?? 0xfb923c) : spec.accentColor;
            stripMat.color.setHex(hex);
            vane.rotation.x = active ? 0.32 + 0.26 * Math.sin(elapsed * 1.25) : 0;
            for (const r of ribbons) {
              const cyc = (elapsed * 0.52 + r.phase) % 1;
              const fade = Math.sin(cyc * Math.PI);
              const dist = 0.08 + cyc * 1.08;
              const drop = cyc * (0.54 + r.layer * 0.2);
              r.mesh.position.set(
                r.laneX * (1 + cyc * 0.28),
                b.minY + 0.02 - drop,
                b.maxZ + dist
              );
              r.mesh.scale.set(0.75 + 0.38 * cyc, 0.8 + 0.42 * fade, 1);
              r.mat.color.setHex(hex);
              r.mat.opacity = fade * (r.layer === 0 ? 0.48 : 0.32);
            }
          },
        });
        break;
      }

      case 'air_purifier': {
        // 空气净化器：纤细 360° AQI 顶环呼吸 + 轻雾顶晕 + 6 束缓升洁净微气流
        const crownR = Math.max(0.11, Math.min(b.w, b.d) * 0.48);
        const aqiGeo = trackGeo(new THREE.TorusGeometry(crownR, 0.0075, 12, 44));
        aqiGeo.rotateX(Math.PI / 2);
        const aqiMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: spec.accentColor,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const aqiRing = disableRaycast(new THREE.Mesh(aqiGeo, aqiMat));
        aqiRing.position.set(0, b.maxY + 0.012, b.centerZ);
        aqiRing.renderOrder = 20;
        activeGroup.add(aqiRing);

        const glowGeo = trackGeo(new THREE.CircleGeometry(crownR * 1.38, 36));
        glowGeo.rotateX(-Math.PI / 2);
        const glowMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x34d399,
            map: softGlowTex,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const glowDisc = disableRaycast(new THREE.Mesh(glowGeo, glowMat));
        glowDisc.position.set(0, b.maxY + 0.018, b.centerZ);
        activeGroup.add(glowDisc);

        const streams: Array<{
          mesh: THREE.Mesh;
          mat: THREE.MeshBasicMaterial;
          angleOff: number;
          phase: number;
        }> = [];
        const sGeo = trackGeo(new THREE.PlaneGeometry(0.09, 0.28));
        for (let i = 0; i < 6; i++) {
          const sMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x6ee7b7,
              map: streamTex,
              transparent: true,
              opacity: 0.46,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const sMesh = disableRaycast(new THREE.Mesh(sGeo, sMat)) as THREE.Mesh;
          sMesh.renderOrder = 19;
          activeGroup.add(sMesh);
          streams.push({
            mesh: sMesh,
            mat: sMat,
            angleOff: (i / 6) * Math.PI * 2,
            phase: i / 6,
          });
        }
        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const pulse = 0.5 + 0.5 * Math.sin(elapsed * (isBoost ? 2.4 : 1.5));
            const ringHex = isBoost ? 0x38bdf8 : spec.accentColor;
            aqiMat.color.setHex(ringHex);
            aqiMat.opacity = 0.56 + 0.2 * pulse;
            glowMat.color.setHex(ringHex);
            glowMat.opacity = 0.24 + 0.14 * pulse;
            const speed = isBoost ? 0.56 : 0.4;
            for (const s of streams) {
              const cyc = (elapsed * speed + s.phase) % 1;
              const fade = Math.sin(cyc * Math.PI);
              const ang = s.angleOff + cyc * Math.PI * 1.45;
              const rad = crownR * (0.35 + 0.95 * cyc);
              s.mesh.position.set(
                Math.cos(ang) * rad,
                b.maxY + 0.05 + cyc * 0.84,
                b.centerZ + Math.sin(ang) * rad
              );
              s.mesh.rotation.y = -ang;
              s.mesh.scale.set(0.75 + 0.38 * fade, 0.85 + 0.42 * fade, 1);
              s.mat.color.setHex(isBoost ? 0x7dd3fc : 0x6ee7b7);
              s.mat.opacity = fade * 0.46;
            }
          },
        });
        break;
      }

      case 'range_hood': {
        // 抽油烟机：柔和暖白灶台任务光锥 + 6 束轻薄上升油烟微丝 + 纤细灯条
        const coneH = 0.72;
        const coneGeo = trackGeo(new THREE.ConeGeometry(b.w * 0.58, coneH, 28, 1, true));
        const coneMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfff3d1,
            transparent: true,
            opacity: 0.14,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const cone = disableRaycast(new THREE.Mesh(coneGeo, coneMat));
        cone.position.set(0, b.minY - coneH * 0.5, b.centerZ + 0.04);
        activeGroup.add(cone);

        const poolGeo = trackGeo(new THREE.CircleGeometry(b.w * 0.56, 32));
        poolGeo.rotateX(-Math.PI / 2);
        const poolMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffe4b5,
            map: softGlowTex,
            transparent: true,
            opacity: 0.4,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
        pool.position.set(0, b.minY - coneH + 0.02, b.centerZ + 0.06);
        activeGroup.add(pool);

        const barGeo = trackGeo(new THREE.BoxGeometry(b.w * 0.72, 0.012, 0.014));
        const barMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfef3c7,
            transparent: true,
            opacity: 0.78,
          })
        );
        const bar = disableRaycast(new THREE.Mesh(barGeo, barMat));
        bar.position.set(0, b.minY + 0.036, b.maxZ + 0.012);
        activeGroup.add(bar);

        const wisps: Array<{
          mesh: THREE.Mesh;
          mat: THREE.MeshBasicMaterial;
          baseX: number;
          phase: number;
        }> = [];
        const wGeo = trackGeo(new THREE.PlaneGeometry(0.11, 0.28));
        for (let i = 0; i < 6; i++) {
          const wMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xe2e8f0,
              map: streamTex,
              transparent: true,
              opacity: 0.4,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const wMesh = disableRaycast(new THREE.Mesh(wGeo, wMat)) as THREE.Mesh;
          wMesh.renderOrder = 19;
          activeGroup.add(wMesh);
          wisps.push({
            mesh: wMesh,
            mat: wMat,
            baseX: ((i - 2.5) / 2.5) * b.w * 0.34,
            phase: i / 6,
          });
        }
        animators.push({
          update(elapsed) {
            const breathe = 0.9 + 0.1 * Math.sin(elapsed * 1.4);
            coneMat.opacity = 0.14 * breathe;
            poolMat.opacity = 0.4 * breathe;
            for (let idx = 0; idx < wisps.length; idx++) {
              const w = wisps[idx];
              const cyc = (elapsed * 0.46 + w.phase) % 1;
              const fade = Math.sin(cyc * Math.PI);
              // 由灶台处宽散上升并向油烟机进风口收拢吸入
              const converge = 1 - cyc * 0.62;
              const sway = Math.sin(elapsed * 1.8 + idx * 1.5) * 0.025;
              w.mesh.position.set(
                w.baseX * converge + sway,
                b.minY - coneH + 0.08 + cyc * (coneH - 0.06),
                b.centerZ + 0.08 * (1 - cyc * 0.5)
              );
              w.mesh.scale.set(1.05 - 0.4 * cyc, 0.85 + 0.35 * fade, 1);
              w.mat.opacity = fade * 0.4;
            }
          },
        });
        break;
      }

      case 'washer_dryer': {
        // 洗烘一体机：平顺优雅旋转滚筒光环 + 柔和湛蓝背光 + 纤细面板呼吸灯
        const drumY = b.minY + b.h * 0.52;
        const drumR = Math.min(b.w, b.h) * 0.28;
        const doorZ = b.maxZ + 0.016;

        const haloGeo = trackGeo(new THREE.CircleGeometry(drumR * 1.38, 36));
        const haloMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x0ea5e9,
            map: softGlowTex,
            transparent: true,
            opacity: 0.38,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const halo = disableRaycast(new THREE.Mesh(haloGeo, haloMat));
        halo.position.set(0, drumY, doorZ - 0.004);
        activeGroup.add(halo);

        const drumRotor = new THREE.Group();
        drumRotor.position.set(0, drumY, doorZ + 0.004);
        const arcGeo = trackGeo(new THREE.TorusGeometry(drumR * 0.84, 0.0085, 8, 36, Math.PI * 1.35));
        const arcMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        drumRotor.add(disableRaycast(new THREE.Mesh(arcGeo, arcMat)));
        // 3 片纤细旋转内筒光翼
        const finGeo = trackGeo(new THREE.BoxGeometry(drumR * 0.58, 0.013, 0.008));
        const finMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xbae6fd,
            transparent: true,
            opacity: 0.56,
            blending: THREE.AdditiveBlending,
          })
        );
        for (let k = 0; k < 3; k++) {
          const fin = disableRaycast(new THREE.Mesh(finGeo, finMat));
          const a = (k / 3) * Math.PI * 2;
          fin.position.set(Math.cos(a) * drumR * 0.34, Math.sin(a) * drumR * 0.34, 0.002);
          fin.rotation.z = a;
          drumRotor.add(fin);
        }
        activeGroup.add(drumRotor);

        const panelLedGeo = trackGeo(new THREE.BoxGeometry(b.w * 0.52, 0.011, 0.01));
        const panelLedMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.72,
          })
        );
        const panelLed = disableRaycast(new THREE.Mesh(panelLedGeo, panelLedMat));
        panelLed.position.set(0, b.maxY - 0.09, doorZ);
        activeGroup.add(panelLed);

        animators.push({
          update(elapsed) {
            drumRotor.rotation.z = -elapsed * 2.6;
            const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.1);
            haloMat.opacity = 0.28 + 0.16 * pulse;
            arcMat.color.setHex(pulse > 0.5 ? 0x38bdf8 : 0x818cf8);
            panelLedMat.opacity = 0.52 + 0.24 * pulse;
          },
        });
        break;
      }

      case 'fridge': {
        // 双开门冰箱：极细中缝冰蓝状态线 + 轻薄缓沉冷气微雾
        const seamGeo = trackGeo(new THREE.BoxGeometry(0.009, b.h * 0.72, 0.01));
        const seamMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x67e8f9,
            transparent: true,
            opacity: 0.56,
            blending: THREE.AdditiveBlending,
          })
        );
        const seam = disableRaycast(new THREE.Mesh(seamGeo, seamMat));
        seam.position.set(0, b.centerY, b.maxZ + 0.012);
        activeGroup.add(seam);

        const frostWisps: Array<{
          mesh: THREE.Mesh;
          mat: THREE.MeshBasicMaterial;
          xOff: number;
          phase: number;
        }> = [];
        const fGeo = trackGeo(new THREE.PlaneGeometry(0.15, 0.34));
        for (let i = 0; i < 5; i++) {
          const fMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xe0f2fe,
              map: streamTex,
              transparent: true,
              opacity: 0.34,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const fMesh = disableRaycast(new THREE.Mesh(fGeo, fMat)) as THREE.Mesh;
          fMesh.renderOrder = 19;
          activeGroup.add(fMesh);
          frostWisps.push({
            mesh: fMesh,
            mat: fMat,
            xOff: ((i - 2) / 2) * b.w * 0.32,
            phase: i / 5,
          });
        }
        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const breathe = 0.8 + 0.2 * Math.sin(elapsed * (isBoost ? 1.8 : 1.2));
            seamMat.opacity = (isBoost ? 0.72 : 0.54) * breathe;
            const speed = isBoost ? 0.44 : 0.3;
            const wispOpacity = isBoost ? 0.44 : 0.34;
            for (const fw of frostWisps) {
              const cyc = (elapsed * speed + fw.phase) % 1;
              const fade = Math.sin(cyc * Math.PI);
              fw.mesh.position.set(
                fw.xOff + Math.sin(elapsed * 0.9 + fw.phase * 6) * 0.032,
                b.maxY - 0.25 - cyc * (b.h * 0.66),
                b.maxZ + 0.045 + cyc * 0.2
              );
              fw.mesh.scale.set(0.85 + 0.32 * cyc, 0.85 + 0.3 * fade, 1);
              fw.mat.opacity = fade * wispOpacity;
            }
          },
        });
        break;
      }

      case 'tv_media': {
        // 电视/影音：温润柔和屏幕微光 + 背景墙克制溢彩光晕（Ambilight）
        const screenGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.94, b.h * 0.9));
        const screenMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x93c5fd,
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const screen = disableRaycast(new THREE.Mesh(screenGeo, screenMat));
        screen.position.set(0, b.centerY, b.maxZ + 0.012);
        activeGroup.add(screen);

        const ambiGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.48, b.h * 1.55));
        const ambiMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x818cf8,
            map: softGlowTex,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const ambi = disableRaycast(new THREE.Mesh(ambiGeo, ambiMat));
        ambi.position.set(0, b.centerY, b.minZ + 0.008);
        ambi.renderOrder = 16;
        activeGroup.add(ambi);

        const colorA = new THREE.Color(0x6366f1);
        const colorB = new THREE.Color(0x38bdf8);
        const colorC = new THREE.Color(0xf472b6);
        const tmpCol = new THREE.Color();

        animators.push({
          update(elapsed) {
            const t = (Math.sin(elapsed * 0.48) + 1) * 0.5;
            const t2 = (Math.cos(elapsed * 0.32) + 1) * 0.5;
            tmpCol.copy(colorA).lerp(colorB, t).lerp(colorC, t2 * 0.32);
            ambiMat.color.copy(tmpCol);
            ambiMat.opacity = 0.36 + 0.1 * Math.sin(elapsed * 1.05);
            screenMat.color.copy(tmpCol).lerp(new THREE.Color(0xffffff), 0.35);
            screenMat.opacity = 0.22 + 0.08 * Math.sin(elapsed * 1.25);
          },
        });
        break;
      }

      case 'curtain': {
        // 电动窗帘：纤细导轨暖光丝 + 展台上下文补全双翼慢速优雅开合
        const railW = options.showcaseContext ? 1.4 : Math.max(b.w, 0.9);
        const railGeo = trackGeo(new THREE.BoxGeometry(railW, 0.012, 0.018));
        const railMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfde68a,
            transparent: true,
            opacity: 0.52,
            blending: THREE.AdditiveBlending,
          })
        );
        const rail = disableRaycast(new THREE.Mesh(railGeo, railMat));
        rail.position.set(0, b.maxY + 0.014, b.centerZ);
        activeGroup.add(rail);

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
          leftWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat)) as THREE.Mesh;
          rightWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat)) as THREE.Mesh;
          leftWing.position.set(-railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          rightWing.position.set(railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          activeGroup.add(leftWing, rightWing);
        }

        const runnerGeo = trackGeo(new THREE.SphereGeometry(0.018, 12, 12));
        const runnerMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfbbf24,
            transparent: true,
            opacity: 0.68,
            blending: THREE.AdditiveBlending,
          })
        );
        const runnerL = disableRaycast(new THREE.Mesh(runnerGeo, runnerMat));
        const runnerR = disableRaycast(new THREE.Mesh(runnerGeo, runnerMat));
        activeGroup.add(runnerL, runnerR);

        animators.push({
          update(elapsed) {
            const wave = 0.5 + 0.5 * Math.sin(elapsed * 0.72);
            const openFrac = 0.22 + 0.68 * wave;
            railMat.opacity = 0.4 + 0.18 * wave;
            const offset = railW * (0.1 + 0.36 * openFrac);
            runnerL.position.set(-offset, b.maxY + 0.014, b.centerZ + 0.018);
            runnerR.position.set(offset, b.maxY + 0.014, b.centerZ + 0.018);
            if (leftWing && rightWing) {
              const wingScale = 1 - openFrac * 0.72;
              leftWing.scale.x = wingScale;
              rightWing.scale.x = wingScale;
              leftWing.position.x = -railW * 0.5 + (railW * 0.46 * wingScale) * 0.5;
              rightWing.position.x = railW * 0.5 - (railW * 0.46 * wingScale) * 0.5;
            }
          },
        });
        break;
      }

      case 'lock_door': {
        // 智能门锁 & 门窗：极细翠绿光学脉冲环 + 展台上下文补全缓摆门扇
        const lockRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
        for (let i = 0; i < 2; i++) {
          const rGeo = trackGeo(new THREE.TorusGeometry(0.14, 0.0065, 10, 44));
          const rMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x34d399,
              transparent: true,
              opacity: 0.54,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const rMesh = disableRaycast(new THREE.Mesh(rGeo, rMat)) as THREE.Mesh;
          rMesh.position.set(0, b.centerY, b.maxZ + 0.024);
          activeGroup.add(rMesh);
          lockRings.push({ mesh: rMesh, mat: rMat, phase: i * 0.5 });
        }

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
            for (const lr of lockRings) {
              const cyc = (elapsed * 0.46 + lr.phase) % 1;
              const sc = 0.65 + cyc * 1.75;
              lr.mesh.scale.set(sc, sc, 1);
              lr.mat.opacity = Math.sin(cyc * Math.PI) * 0.54;
            }
            if (doorPivot) {
              const targetAngle = THREE.MathUtils.degToRad(62 + 8 * Math.sin(elapsed * 0.65));
              doorPivot.rotation.y = targetAngle;
            }
          },
        });
        break;
      }

      case 'smart_switch': {
        // 1/2/3/4 开智能开关：精致纤细暖白微光键条 + 克制墙面微晕
        const gangs =
          asset.id === 'switch_quad'
            ? 4
            : asset.id === 'switch_triple'
              ? 3
              : asset.id === 'switch_double'
                ? 2
                : 1;
        const bars: THREE.MeshBasicMaterial[] = [];
        const barW = Math.max(0.012, (b.w * 0.68) / gangs - 0.008);
        const barGeo = trackGeo(new THREE.BoxGeometry(barW, 0.0055, 0.006));
        for (let g = 0; g < gangs; g++) {
          const bMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xfef08a,
              transparent: true,
              opacity: 0.78,
              blending: THREE.AdditiveBlending,
            })
          );
          const bar = disableRaycast(new THREE.Mesh(barGeo, bMat));
          const x =
            gangs === 1 ? 0 : ((g / (gangs - 1)) - 0.5) * (b.w * 0.6);
          bar.position.set(x, b.centerY + b.h * 0.14, b.maxZ + 0.007);
          activeGroup.add(bar);
          bars.push(bMat);
        }

        const backGeo = trackGeo(new THREE.PlaneGeometry(b.w * 2.1, b.h * 2.1));
        const backMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfde047,
            map: softGlowTex,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const back = disableRaycast(new THREE.Mesh(backGeo, backMat));
        back.position.set(0, b.centerY, b.maxZ + 0.004);
        activeGroup.add(back);

        animators.push({
          update(elapsed) {
            const glow = 0.88 + 0.12 * Math.sin(elapsed * 1.4);
            backMat.opacity = 0.28 * glow;
            for (const bm of bars) bm.opacity = 0.76 * glow;
          },
        });
        break;
      }

      case 'smart_panel': {
        if (asset.id === 'smart_speaker') {
          // 智能音箱：极细顶部环形声波柔和升腾
          const rings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
          const spR = Math.max(0.06, Math.min(b.w, b.d) * 0.44);
          for (let i = 0; i < 3; i++) {
            const rGeo = trackGeo(new THREE.TorusGeometry(spR, 0.0055, 10, 44));
            rGeo.rotateX(Math.PI / 2);
            const rMat = trackMat(
              new THREE.MeshBasicMaterial({
                color: i % 2 === 0 ? 0xa855f7 : 0x38bdf8,
                transparent: true,
                opacity: 0.52,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const rMesh = disableRaycast(new THREE.Mesh(rGeo, rMat)) as THREE.Mesh;
            activeGroup.add(rMesh);
            rings.push({ mesh: rMesh, mat: rMat, phase: i / 3 });
          }
          animators.push({
            update(elapsed) {
              for (const r of rings) {
                const cyc = (elapsed * 0.48 + r.phase) % 1;
                const sc = 0.85 + cyc * 1.95;
                r.mesh.position.set(0, b.maxY + 0.015 + cyc * 0.28, b.centerZ);
                r.mesh.scale.set(sc, 1, sc);
                r.mat.opacity = Math.sin(cyc * Math.PI) * 0.52;
              }
            },
          });
        } else {
          // 10"/4"/中控面板：低眩光 OLED 柔和屏幕微亮 + 克制周边交互微晕
          const scrGeo = trackGeo(new THREE.PlaneGeometry(b.w * 0.84, b.h * 0.76));
          const scrMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              transparent: true,
              opacity: 0.52,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const scr = disableRaycast(new THREE.Mesh(scrGeo, scrMat));
          scr.position.set(0, b.centerY, b.maxZ + 0.012);
          activeGroup.add(scr);

          const haloGeo = trackGeo(new THREE.PlaneGeometry(b.w * 1.75, b.h * 1.75));
          const haloMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              map: softGlowTex,
              transparent: true,
              opacity: 0.28,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const halo = disableRaycast(new THREE.Mesh(haloGeo, haloMat));
          halo.position.set(0, b.centerY, b.maxZ + 0.006);
          activeGroup.add(halo);

          animators.push({
            update(elapsed) {
              const breathe = 0.88 + 0.12 * Math.sin(elapsed * 1.3);
              scrMat.opacity = 0.52 * breathe;
              haloMat.opacity = 0.28 * breathe;
            },
          });
        }
        break;
      }

      case 'smart_bath': {
        if (asset.id === 'shower_set') {
          // 淋浴花洒：轻薄水雾柱 + 3 道纤细落滴波环
          const mistH = Math.max(0.95, b.h * 0.78);
          const mistGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.26, mistH, 24, 1, true));
          const mistMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x7dd3fc,
              transparent: true,
              opacity: 0.15,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const mist = disableRaycast(new THREE.Mesh(mistGeo, mistMat));
          mist.position.set(0, b.maxY - mistH * 0.5 - 0.08, b.centerZ + 0.18);
          activeGroup.add(mist);

          const drops: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
          for (let i = 0; i < 3; i++) {
            const dGeo = trackGeo(new THREE.TorusGeometry(0.14, 0.0055, 8, 36));
            dGeo.rotateX(Math.PI / 2);
            const dMat = trackMat(
              new THREE.MeshBasicMaterial({
                color: 0xbae6fd,
                transparent: true,
                opacity: 0.44,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const dMesh = disableRaycast(new THREE.Mesh(dGeo, dMat)) as THREE.Mesh;
            activeGroup.add(dMesh);
            drops.push({ mesh: dMesh, mat: dMat, phase: i / 3 });
          }
          animators.push({
            update(elapsed) {
              mistMat.opacity = 0.13 + 0.04 * Math.sin(elapsed * 2.0);
              for (const dr of drops) {
                const cyc = (elapsed * 0.52 + dr.phase) % 1;
                const sc = 0.75 + cyc * 1.05;
                dr.mesh.position.set(0, b.maxY - 0.12 - cyc * mistH, b.centerZ + 0.18);
                dr.mesh.scale.set(sc, 1, sc);
                dr.mat.opacity = Math.sin(cyc * Math.PI) * 0.44;
              }
            },
          });
        } else {
          // 智能马桶：底部温润克制感应夜灯光池 + 细腻指示点
          const poolGeo = trackGeo(new THREE.CircleGeometry(footprintR * 1.38, 36));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xfde68a,
              map: softGlowTex,
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.position.set(0, b.minY + 0.015, b.centerZ + 0.05);
          activeGroup.add(pool);

          const dotGeo = trackGeo(new THREE.SphereGeometry(0.014, 12, 12));
          const dotMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0x22d3ee,
              transparent: true,
              opacity: 0.76,
              blending: THREE.AdditiveBlending,
            })
          );
          const dot = disableRaycast(new THREE.Mesh(dotGeo, dotMat));
          dot.position.set(b.w * 0.34, b.minY + b.h * 0.56, b.centerZ + 0.06);
          activeGroup.add(dot);

          animators.push({
            update(elapsed) {
              const breath = 0.5 + 0.5 * Math.sin(elapsed * 1.3);
              poolMat.opacity = 0.34 + 0.14 * breath;
              dotMat.opacity = 0.62 + 0.2 * breath;
            },
          });
        }
        break;
      }

      case 'network_sensor_light':
      default: {
        // 区分照明灯具（3000K 柔和暖光锥+地面光池）vs 网络 AP / 传感器（极细光学扩散波环）
        const isFixture =
          asset.id.includes('light') || asset.id.includes('spotlight') || asset.id.includes('downlight');
        if (isFixture) {
          const coneH = 0.85;
          const coneGeo = trackGeo(new THREE.ConeGeometry(0.4, coneH, 28, 1, true));
          const coneMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xffe4b5,
              transparent: true,
              opacity: 0.14,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const cone = disableRaycast(new THREE.Mesh(coneGeo, coneMat));
          cone.position.set(0, b.minY - coneH * 0.5, b.centerZ);
          activeGroup.add(cone);

          const poolGeo = trackGeo(new THREE.CircleGeometry(0.52, 32));
          poolGeo.rotateX(-Math.PI / 2);
          const poolMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xffdfa8,
              map: softGlowTex,
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const pool = disableRaycast(new THREE.Mesh(poolGeo, poolMat));
          pool.position.set(0, b.minY - coneH + 0.02, b.centerZ);
          activeGroup.add(pool);

          animators.push({
            update(elapsed) {
              const g = 0.92 + 0.08 * Math.sin(elapsed * 1.15);
              coneMat.opacity = 0.14 * g;
              poolMat.opacity = 0.42 * g;
            },
          });
        } else {
          // 网络 AP / 路由器 / 摄像头 / 传感器：2 道极细缓慢扩散光学波环 + 精致核心微光珠
          const isCeilingMount = asset.mountType === 'ceiling';
          const isWallMount = asset.mountType === 'wall' && asset.id !== 'wifi_ac_router';
          const waveZ = isWallMount ? b.maxZ + 0.025 : b.centerZ;
          const waves: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
          const baseR = Math.max(0.12, footprintR * 0.84);
          for (let i = 0; i < 2; i++) {
            const wGeo = trackGeo(new THREE.TorusGeometry(baseR, 0.006, 10, 44));
            wGeo.rotateX(Math.PI / 2);
            const wMat = trackMat(
              new THREE.MeshBasicMaterial({
                color: spec.accentColor,
                transparent: true,
                opacity: 0.48,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const wMesh = disableRaycast(new THREE.Mesh(wGeo, wMat)) as THREE.Mesh;
            wMesh.position.set(0, b.centerY, waveZ);
            activeGroup.add(wMesh);
            waves.push({ mesh: wMesh, mat: wMat, phase: i * 0.5 });
          }

          const coreGeo = trackGeo(new THREE.SphereGeometry(0.016, 12, 12));
          const coreMat = trackMat(
            new THREE.MeshBasicMaterial({
              color: spec.accentColor,
              transparent: true,
              opacity: 0.78,
              blending: THREE.AdditiveBlending,
            })
          );
          const core = disableRaycast(new THREE.Mesh(coreGeo, coreMat));
          core.position.set(
            0,
            isCeilingMount ? b.minY - 0.014 : isWallMount ? b.centerY : b.maxY + 0.018,
            isWallMount ? b.maxZ + 0.014 : b.centerZ
          );
          activeGroup.add(core);

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              coreMat.opacity = (isBoost ? 0.78 : 0.64) + 0.18 * Math.sin(elapsed * (isBoost ? 2.8 : 1.9));
              const speed = isBoost ? 0.58 : 0.4;
              const peakOp = isBoost ? 0.62 : 0.48;
              for (const w of waves) {
                const cyc = (elapsed * speed + w.phase) % 1;
                const sc = 0.58 + cyc * 2.15;
                w.mesh.scale.set(sc, 1, sc);
                w.mat.opacity = Math.sin(cyc * Math.PI) * peakOp;
              }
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
    for (const pr of pulseRings) {
      pr.mat.color.setHex(hex);
      pr.mat.opacity = 0.56;
      pr.mesh.scale.set(0.76, 1, 0.76);
    }
    if (flashShellMat) {
      flashShellMat.color.setHex(hex).lerp(new THREE.Color(0xffffff), 0.45);
      flashShellMat.opacity = 0.22;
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

    // 1. 细腻克制的悬停呼吸动效（2.2 rad/s 轻缓微动）
    if (hovered && !options.activeOnly) {
      animating = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 2.2);
      if (hoverEdgeMat) hoverEdgeMat.opacity = 0.42 + 0.22 * breath;
      if (hoverRingMat) hoverRingMat.opacity = 0.44 + 0.22 * breath;
      if (hoverRingMesh) {
        const sc = 0.985 + 0.045 * breath;
        hoverRingMesh.scale.set(sc, 1, sc);
      }
      if (hoverDiscMat) hoverDiscMat.opacity = 0.14 + 0.1 * breath;
    }

    // 2. 极细光学点击涟漪 + 轻薄闪光 + 克制弹性微动（0.52s 干净归零至 scale 1.0000）
    if (pulseAge >= 0 && !options.activeOnly) {
      pulseAge += safeDt;
      const t = pulseAge / PULSE_DURATION;
      if (t >= 1) {
        pulseAge = -1;
        pulseGroup.visible = false;
        applyBounceScale(1);
      } else {
        animating = true;
        for (const pr of pulseRings) {
          const localT = Math.max(0, Math.min(1, (pulseAge - pr.delay) / (PULSE_DURATION - pr.delay)));
          if (localT <= 0) {
            pr.mat.opacity = 0;
            continue;
          }
          const eased = 1 - Math.pow(1 - localT, 3);
          const sc = 0.76 + eased * 1.65;
          pr.mesh.scale.set(sc, 1, sc);
          pr.mat.opacity = Math.pow(1 - localT, 1.75) * 0.56;
        }
        if (flashShellMat) {
          flashShellMat.opacity = Math.max(0, (1 - t * 1.65) * 0.22);
        }
        // 克制阻尼微弹性缩放（峰值 ≤ 1.024，零廉价弹跳，0.52s 后严格归位 1.0）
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
  rings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; delay: number; baseR: number }>;
  flashMesh: THREE.Mesh;
  flashMat: THREE.MeshBasicMaterial;
  bounceTarget: THREE.Object3D | null;
  origScale: THREE.Vector3;
  age: number;
  duration: number;
}

export function createSceneInteractionFxOverlay(scene: THREE.Scene): SceneInteractionFxOverlay {
  const root = new THREE.Group();
  root.name = 'powered_scene_interaction_fx';
  scene.add(root);

  const softGlowTex = getSoftGlowTexture();
  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();
  const tmpSize = new THREE.Vector3();

  // --- 共享悬停轮廓框 + 贴地/贴墙呼吸环 + 柔光底盘 ---
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'scene_hover_highlight';
  hoverGroup.visible = false;

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitEdgesGeo = new THREE.EdgesGeometry(unitBoxGeo);
  const hoverEdgeMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.56,
    depthTest: false,
  });
  const hoverOutline = new THREE.LineSegments(unitEdgesGeo, hoverEdgeMat);
  hoverOutline.renderOrder = 24;
  hoverOutline.raycast = () => {};
  hoverGroup.add(hoverOutline);

  const hoverRingGeo = new THREE.TorusGeometry(0.24, 0.0055, 10, 48);
  hoverRingGeo.rotateX(Math.PI / 2);
  const hoverRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hoverRing = new THREE.Mesh(hoverRingGeo, hoverRingMat);
  hoverRing.renderOrder = 23;
  hoverRing.raycast = () => {};
  hoverGroup.add(hoverRing);

  const hoverDiscGeo = new THREE.CircleGeometry(0.3, 36);
  hoverDiscGeo.rotateX(-Math.PI / 2);
  const hoverDiscMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    map: softGlowTex,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hoverDisc = new THREE.Mesh(hoverDiscGeo, hoverDiscMat);
  hoverDisc.renderOrder = 22;
  hoverDisc.raycast = () => {};
  hoverGroup.add(hoverDisc);

  root.add(hoverGroup);

  let hoverBaseRingScale = 1;
  let hoveredHost: THREE.Object3D | null = null;

  // 共享极细光学脉冲几何体（避免频繁创建销毁 Geometry）
  const sharedPulseRingGeo = new THREE.TorusGeometry(0.24, 0.006, 10, 48);
  sharedPulseRingGeo.rotateX(Math.PI / 2);
  const activePulses: ActiveClickPulse[] = [];

  const setHoverTarget = (hostObj: THREE.Object3D | null, accentColor = 0x38bdf8) => {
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

    const padX = Math.max(0.022, tmpSize.x * 0.055);
    const padY = Math.max(0.022, tmpSize.y * 0.055);
    const padZ = Math.max(0.022, tmpSize.z * 0.055);

    hoverOutline.position.copy(tmpCenter);
    hoverOutline.scale.set(
      Math.max(0.12, tmpSize.x + padX),
      Math.max(0.12, tmpSize.y + padY),
      Math.max(0.12, tmpSize.z + padZ)
    );
    hoverEdgeMat.color.setHex(accentColor);

    const radiusM = Math.max(0.16, Math.min(0.82, Math.hypot(tmpSize.x, tmpSize.z) * 0.54));
    hoverBaseRingScale = radiusM / 0.24;
    const baseY = Math.max(0.04, tmpBox.min.y + 0.022);
    hoverRing.position.set(tmpCenter.x, baseY, tmpCenter.z);
    hoverRing.scale.set(hoverBaseRingScale, 1, hoverBaseRingScale);
    hoverRingMat.color.setHex(accentColor);

    hoverDisc.position.set(tmpCenter.x, baseY - 0.005, tmpCenter.z);
    hoverDisc.scale.set(hoverBaseRingScale, 1, hoverBaseRingScale);
    hoverDiscMat.color.setHex(accentColor);

    hoverGroup.visible = true;
  };

  const triggerClickPulse = (hostObj: THREE.Object3D | null, accentColor = 0x38bdf8) => {
    if (!hostObj) return;
    tmpBox.setFromObject(hostObj);
    if (tmpBox.isEmpty()) return;
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pulseGrp = new THREE.Group();
    const baseR = Math.max(0.2, Math.min(0.86, Math.hypot(tmpSize.x, tmpSize.z) * 0.54));
    const baseY = Math.max(0.045, tmpBox.min.y + 0.028);
    const rings: ActiveClickPulse['rings'] = [];
    for (let i = 0; i < 3; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: accentColor,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const rMesh = new THREE.Mesh(sharedPulseRingGeo, rMat);
      rMesh.position.set(tmpCenter.x, baseY + i * 0.036, tmpCenter.z);
      const initSc = (baseR * 0.78) / 0.24;
      rMesh.scale.set(initSc, 1, initSc);
      rMesh.renderOrder = 26;
      rMesh.raycast = () => {};
      pulseGrp.add(rMesh);
      rings.push({ mesh: rMesh, mat: rMat, delay: i * 0.07, baseR });
    }

    const flashMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentColor).lerp(new THREE.Color(0xffffff), 0.45),
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flashMesh = new THREE.Mesh(unitBoxGeo, flashMat);
    flashMesh.position.copy(tmpCenter);
    flashMesh.scale.set(
      Math.max(0.12, tmpSize.x + 0.016),
      Math.max(0.12, tmpSize.y + 0.016),
      Math.max(0.12, tmpSize.z + 0.016)
    );
    flashMesh.renderOrder = 25;
    flashMesh.raycast = () => {};
    pulseGrp.add(flashMesh);

    root.add(pulseGrp);

    // 仅对常规独立 itemGroup 做克制微弹性反馈，不对门窗枢轴或已存在同目标未结束脉冲重复叠加
    const canBounce =
      hostObj.userData?.selectableType === 'item' &&
      !activePulses.some((p) => p.bounceTarget === hostObj);

    activePulses.push({
      group: pulseGrp,
      rings,
      flashMesh,
      flashMat,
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
    for (const r of p.rings) r.mat.dispose();
    p.flashMat.dispose();
    root.remove(p.group);
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    let needsRender = false;

    if (hoverGroup.visible && hoveredHost) {
      needsRender = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 2.2);
      hoverEdgeMat.opacity = 0.42 + 0.22 * breath;
      hoverRingMat.opacity = 0.46 + 0.22 * breath;
      const sc = hoverBaseRingScale * (0.985 + 0.045 * breath);
      hoverRing.scale.set(sc, 1, sc);
      hoverDiscMat.opacity = 0.14 + 0.1 * breath;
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
      for (const r of p.rings) {
        const lt = Math.max(0, Math.min(1, (p.age - r.delay) / (p.duration - r.delay)));
        if (lt <= 0) {
          r.mat.opacity = 0;
          continue;
        }
        const eased = 1 - Math.pow(1 - lt, 3);
        const sc = (r.baseR * (0.78 + eased * 1.6)) / 0.24;
        r.mesh.scale.set(sc, 1, sc);
        r.mat.opacity = Math.pow(1 - lt, 1.75) * 0.56;
      }
      p.flashMat.opacity = Math.max(0, (1 - t * 1.65) * 0.22);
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
    unitBoxGeo.dispose();
    unitEdgesGeo.dispose();
    hoverEdgeMat.dispose();
    hoverRingGeo.dispose();
    hoverRingMat.dispose();
    hoverDiscGeo.dispose();
    hoverDiscMat.dispose();
    sharedPulseRingGeo.dispose();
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
