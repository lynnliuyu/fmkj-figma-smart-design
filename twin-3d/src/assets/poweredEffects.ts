import { MODEL_SPECIAL_GROUPS } from './poweredEffectsModelSpecials';
import { buildInteriorFx } from './poweredEffectsInterior';
import { buildOpticalFx, makeOpticalMaterial, welcomeRing } from './poweredEffectsOptics';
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
import { buildShowcaseSerpentineCurtainRig } from '../smart/curtainDrape3D';
import type { AcMode, SmartHomeState } from '../smart/smartHomeTypes';
import { prepareWallBoxes } from '../smart/visibilityGeometry';
import { buildAirflow, buildPurifier, unitOutlet, type AirflowRoom } from './poweredEffectsClimateFx';
import {
  buildCrossedRibbonGeometry,
  createLaserStreamShaderMaterial,
  createSmartLockIconShaderMaterial,
  createSoftVolumetricConeShaderMaterial,
  OPTICAL_PALETTES,
} from './poweredFxShaders';
import {
  getLocalBoundsFromSpec,
  buildModelInteractionLayers,
  createPoweredFxLifecycleTracker,
  type ModelInteractionLayers,
  type PoweredAssetFxStateSnapshot,
} from './poweredEffectsLifecycle';
import {
  buildEvChargerActiveFx,
  buildEvVehicleActiveFx,
  buildGarageDoorActiveFx,
  buildSwimmingPoolActiveFx,
  type VehiclePoolSlotAnimator,
} from './poweredEffectsVehiclePool';

export {
  createPoweredFxLifecycleTracker,
  createSceneInteractionFxOverlay,
  FX_CLICK_PULSE_DURATION_SEC,
  FX_STARTING_DURATION_SEC,
  FX_STOPPING_DURATION_SEC,
  type PoweredAssetFxStateSnapshot,
  type SceneInteractionFxOverlay,
  type SceneInteractionHostTarget,
} from './poweredEffectsLifecycle';

const NO_RAYCAST = () => {};

function disableRaycast<T extends THREE.Object3D>(obj: T): T {
  obj.raycast = NO_RAYCAST;
  return obj;
}

export interface PoweredFxCategoryMeta {
  id: PoweredFxCategoryId;
  order: number;
  titleZh: string;
  subtitleZh: string;
  accentColor: number;
  showcaseAssetId: string;
}

/** 资产库 16 大类核心智控设备元数据（含车家互联与泳池水体，用于统一注册、展台陈列与验收校验） */
export const POWERED_FX_CATEGORIES: readonly PoweredFxCategoryMeta[] = [
  { id: 'hvac_ac', order: 1, titleZh: '空调暖通', subtitleZh: '弧面层流风幕与冷暖送风指示', accentColor: 0x38d9ff, showcaseAssetId: 'ac_wall_indoor' },
  { id: 'air_purifier', order: 2, titleZh: '空气净化器', subtitleZh: '翡翠空气质量光环与层流洁净气旋', accentColor: 0x22e5a8, showcaseAssetId: 'air_purifier' },
  { id: 'range_hood', order: 3, titleZh: '抽油烟机', subtitleZh: '柔羽化暖白灶台光幕 + 负压收束上升气流', accentColor: 0xf5c77e, showcaseAssetId: 'range_hood' },
  { id: 'washer_dryer', order: 4, titleZh: '洗烘一体机', subtitleZh: '滚筒玻璃折射水幕与洗涤进度微弧', accentColor: 0x38d9ff, showcaseAssetId: 'washer_dryer' },
  { id: 'fridge', order: 5, titleZh: '双开门冰箱', subtitleZh: '门缝发丝级低饱和冰白微光 + 贴地无颗粒冰雾薄晕 + 极简温控细条', accentColor: 0x9ec5d8, showcaseAssetId: 'fridge_double' },
  { id: 'tv_media', order: 6, titleZh: '电视影音', subtitleZh: '动态影院柔光自发光屏 + 墙背柔羽化 Ambilight 溢彩', accentColor: 0x60a5fa, showcaseAssetId: 'tv_wall' },
  { id: 'curtain', order: 7, titleZh: '电动窗帘', subtitleZh: '顶装嵌入式哑光双轨 + 静音电机 + 双层蛇形垂坠自然收拢动画', accentColor: 0xd8c3a5, showcaseAssetId: 'curtain_motor' },
  { id: 'lock_door', order: 8, titleZh: '智能门锁门窗', subtitleZh: '生物识别迎宾微环与解锁涟漪', accentColor: 0x22e5a8, showcaseAssetId: 'smart_lock_hardware' },
  { id: 'smart_switch', order: 9, titleZh: '智能开关', subtitleZh: '1/2/3/4 开按键边缘柔和暖白微光背光指示灯', accentColor: 0xf5c77e, showcaseAssetId: 'switch_quad' },
  { id: 'smart_panel', order: 10, titleZh: '中控屏与音箱', subtitleZh: '10"/4" 屏幕玻璃柔光自发光 + 音箱 环形声场与律动微光', accentColor: 0x38d9ff, showcaseAssetId: 'smart_panel_10' },
  { id: 'smart_bath', order: 11, titleZh: '智能卫浴', subtitleZh: '马桶底座暖光起夜柔光夜灯 + 花洒斜落温水与热气薄晕', accentColor: 0x38d9ff, showcaseAssetId: 'toilet_standard' },
  { id: 'network_sensor_light', order: 12, titleZh: '网络传感灯具', subtitleZh: '路由器向外 Wi-Fi 信号弧波 + 摄像头 FOV 扇形扫描 + 灯具真实色温光束', accentColor: 0x38d9ff, showcaseAssetId: 'wifi_ac_router' },
  { id: 'ev_vehicle', order: 13, titleZh: '特斯拉 Model 3', subtitleZh: '柔羽化前照光毯 + 贯穿宝石红尾灯扫光 + 全景天幕内部暖/冷漫反射与车门迎宾光池', accentColor: 0x94b8d8, showcaseAssetId: 'car_sedan' },
  { id: 'garage_door', order: 14, titleZh: '智能车库卷帘门', subtitleZh: '选停柔光底框 + 卷帘门平顺垂直升降 + 顶部导轨安全光束', accentColor: 0x22e5a8, showcaseAssetId: 'garage_door' },
  { id: 'ev_charger', order: 15, titleZh: '11kW 智能充电桩', subtitleZh: '哑光黑实体柔性悬链充电缆 + 沿缆翡翠青→纯白脉冲光波 + 竖向极简 LED 灯条', accentColor: 0x18d69c, showcaseAssetId: 'ev_charger_wallbox' },
  { id: 'swimming_pool', order: 16, titleZh: '泳池水体与池底灯', subtitleZh: '清漆微涟漪水面 + 渐亮水下蔚蓝池底光与动态焦散波纹', accentColor: 0x18b4ee, showcaseAssetId: 'swimming_pool' },
] as const;

function fxSpec(
  category: PoweredFxCategoryId,
  accentColor: number,
  actionHintZh: string,
  runningLabelZh: string,
  standbyLabelZh: string,
  opts?: { secondaryColor?: number; animated?: boolean; defaultActive?: boolean }
): PoweredFxSpec {
  const out: PoweredFxSpec = { category, accentColor, actionHintZh, runningLabelZh, standbyLabelZh };
  if (opts?.secondaryColor !== undefined) out.secondaryColor = opts.secondaryColor;
  if (opts?.animated !== undefined) out.animated = opts.animated;
  if (opts?.defaultActive !== undefined) out.defaultActive = opts.defaultActive;
  return out;
}

/** 资产库全部用电设备资产 ID → 统一五态特效声明（排除普通强电插座 socket_*） */
export const POWERED_ASSET_FX_MAP: Readonly<Record<string, PoweredFxSpec>> = {
  // 1. 空调暖通
  ac_wall_indoor: fxSpec('hvac_ac', 0x38d9ff, '点击启停空调送风', '送风运行中 · 弧面层流风幕', '空调待机中', { secondaryColor: 0xf5c77e, animated: true, defaultActive: true }),
  vrf_thermostat: fxSpec('hvac_ac', 0x38d9ff, '点击切换暖通控温', '恒温联动中 · 温控风幕点亮', '温控待机中', { secondaryColor: 0xf5c77e, animated: true }),
  wall_boiler: fxSpec('hvac_ac', 0xf5c77e, '点击启停壁挂采暖锅炉', '恒温暖流循环中 · 采暖温控指示运行', '采暖锅炉待机中', { secondaryColor: 0x38d9ff, animated: true }),
  // 2. 空气净化器
  air_purifier: fxSpec('air_purifier', 0x22e5a8, '点击启停空气净化', '洁净净化中 · 空气质量光环与洁净气旋', '净化器待机 · 监测守候', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 3. 抽油烟机
  range_hood: fxSpec('range_hood', 0xf5c77e, '点击启停油烟机抽排', '强力抽排中 · 柔羽化灶台光幕与收束吸气微流丝', '油烟机关闭', { secondaryColor: 0xfff7e6, animated: true, defaultActive: true }),
  // 4. 洗烘一体机
  washer_dryer: fxSpec('washer_dryer', 0x38d9ff, '点击启停洗烘程序', '洗烘运转中 · 滚筒水幕与进度微弧', '洗烘机待机', { secondaryColor: 0x60a5fa, animated: true, defaultActive: true }),
  // 5. 双开门冰箱
  fridge_double: fxSpec('fridge', 0x9ec5d8, '点击切换零度速冷 / 节能静默', '零度保鲜中 · 门缝发丝冰白微光 + 贴地极淡冰雾薄晕与温控细条', '节能静默中', { secondaryColor: 0xf2f7fb, animated: true, defaultActive: true }),
  // 6. 电视 / 影音
  tv_wall: fxSpec('tv_media', 0x60a5fa, '点击开关电视与溢彩', '观影点亮中 · 屏幕柔光画面自发光与墙背 Ambilight 溢彩', '电视息屏待机', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 7. 电动窗帘 & 电机
  curtain_motor: fxSpec('curtain', 0xd8c3a5, '点击开合双层蛇形电动窗帘', '双层蛇形帘静音开合中 · 嵌入式哑光双轨与自然褶皱堆叠', '窗帘合拢遮光', { secondaryColor: 0xf5efe6, animated: true, defaultActive: true }),
  // 8. 智能门锁 & 门窗磁 / 门铃
  smart_lock_hardware: fxSpec('lock_door', 0x22e5a8, '点击开锁 / 反锁入户门', '智能开锁中 · 锁形图标锁梁弹起解锁动画与确认光波', '已反锁布防', { secondaryColor: 0xf5c77e, animated: true, defaultActive: true }),
  sensor_contact: fxSpec('lock_door', 0x22e5a8, '点击模拟门窗开合', '门窗开启 · 光学传感微光提示', '门窗闭合守护', { secondaryColor: 0x38d9ff, animated: true }),
  smart_doorbell: fxSpec('lock_door', 0x22e5a8, '点击触发可视门铃迎宾', '来客监测中 · 门铃柔和迎宾光环', '门铃待机守卫', { secondaryColor: 0x38d9ff, animated: true }),
  // 9. 智能开关（1/2/3/4 开）
  switch_single: fxSpec('smart_switch', 0xf5c77e, '点击切换单开智能照明', '回路已点亮 · 按键边缘暖白微光背光指示', '回路已关闭', { secondaryColor: 0x64748b, animated: true }),
  switch_double: fxSpec('smart_switch', 0xf5c77e, '点击切换双开智能照明', '双路已点亮 · 双键柔和背光指示灯', '双路已关闭', { secondaryColor: 0x64748b, animated: true }),
  switch_triple: fxSpec('smart_switch', 0xf5c77e, '点击切换三开情景开关', '三路情景开启 · 三键柔和背光指示灯', '三路已关闭', { secondaryColor: 0x64748b, animated: true }),
  switch_quad: fxSpec('smart_switch', 0xf5c77e, '点击切换四开情景面板', '四路情景点亮 · 按键边缘柔和微光背光指示灯', '四路已关闭', { secondaryColor: 0x64748b, animated: true, defaultActive: true }),
  // 10. 智能中控屏 & 智能音箱
  smart_panel_10: fxSpec('smart_panel', 0x38d9ff, '点击唤醒 10 寸中控屏', '中控屏点亮 · 屏幕玻璃柔光自发光界面', '中控屏息屏待机', { secondaryColor: 0x60a5fa, animated: true, defaultActive: true }),
  smart_panel_4: fxSpec('smart_panel', 0x38d9ff, '点击唤醒 4 寸智慧屏', '智慧屏点亮 · 屏幕玻璃柔光自发光就绪', '智慧屏待机', { secondaryColor: 0x60a5fa, animated: true, defaultActive: true }),
  smart_control_panel: fxSpec('smart_panel', 0x38d9ff, '点击唤醒智能面板', '触控屏点亮 · 柔和自发光面板界面', '触控屏待机', { secondaryColor: 0x60a5fa, animated: true }),
  smart_speaker: fxSpec('smart_panel', 0x60a5fa, '点击播放智能音箱音乐动效', '音乐播放中 · 立体声场与律动微环', '音箱静默待命', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 11. 智能卫浴
  toilet_standard: fxSpec('smart_bath', 0x38d9ff, '点击切换智能马桶起夜夜灯', '感应起夜夜灯 · 底座温暖柔光夜灯光晕', '马桶节能待机', { secondaryColor: 0xf5c77e, animated: true, defaultActive: true }),
  shower_set: fxSpec('smart_bath', 0x38d9ff, '点击启停恒温淋浴水雾', '恒温淋浴中 · 温水斜落与热气薄晕', '花洒关闭', { secondaryColor: 0xe8f8ff, animated: true, defaultActive: true }),
  // 12. 网络 AP / 传感器 / 照明灯具
  wifi_ac_router: fxSpec('network_sensor_light', 0x38d9ff, '点击展示主路由 Wi-Fi 信号发射', '高速组网中 · 多层极细 Wi-Fi 信号弧形波纹持续外扩', '网络节点待机', { secondaryColor: 0xe8f8ff, animated: true, defaultActive: true }),
  wifi_ceiling_ap: fxSpec('network_sensor_light', 0x38d9ff, '点击展示吸顶 AP 信号发射', '吸顶漫游覆盖中 · 极细 Wi-Fi 信号弧波向下外扩', 'AP 待机', { animated: true, defaultActive: true }),
  wifi_ap_panel: fxSpec('network_sensor_light', 0x38d9ff, '点击展示面板 AP 信号发射', '面板 AP 满格发射中 · 极细 Wi-Fi 扇形信号弧外扩', '面板 AP 待机', { animated: true, defaultActive: true }),
  smart_gateway: fxSpec('network_sensor_light', 0x38d9ff, '点击查看本地中枢信号状态', '本地中枢在线 · 无线信号弧波发射中', '网关待机', { animated: true, defaultActive: true }),
  network_panel: fxSpec('network_sensor_light', 0x38d9ff, '点击查看网口链路状态', '千兆链路在线 · 无线微弱信号脉冲', '端口待机'),
  smart_camera: fxSpec('network_sensor_light', 0x22e5a8, '点击启停安防摄像头区域扫描', '巡检监控中 · 镜头前方扇形 FOV 区域扫描光幕左右摆动', '隐私遮蔽休眠', { animated: true, defaultActive: true }),
  sensor_motion: fxSpec('network_sensor_light', 0x22e5a8, '点击测试毫米波存在探测', '人体存在感应中 · 翡翠精密雷达扫描细环', '无人静默监测', { animated: true }),
  sensor_smoke: fxSpec('network_sensor_light', 0xffac79, '点击测试烟感声光自检', '烟雾监测警戒 · 琥珀呼吸环', '安全守护', { secondaryColor: 0x22e5a8, animated: true }),
  sensor_water: fxSpec('network_sensor_light', 0xa4d4e2, '点击测试水浸告警自检', '水浸预警激活 · 贴地涟漪', '干爽守护中', { secondaryColor: 0xfb7185, animated: true }),
  sensor_climate: fxSpec('network_sensor_light', 0x38d9ff, '点击查看环境传感采样', '温湿度实时采集中 · 雷达微环扫描', '低功耗采样中', { animated: true }),
  smart_generic_node: fxSpec('network_sensor_light', 0x38d9ff, '点击测试智能节点联动', '节点联动在线', '节点待机', { animated: true }),
  distribution_box: fxSpec('network_sensor_light', 0xf5c77e, '点击查看强电总控状态', '全屋回路供电正常', '监测待机', { animated: true }),
  weak_current_box: fxSpec('network_sensor_light', 0x38d9ff, '点击查看弱电光纤链路', '光纤与局域网运行中', '弱电箱待机', { animated: true }),
  ceiling_light: fxSpec('network_sensor_light', 0xf5c77e, '点击开关吸顶主灯', '照明已点亮 · 可调色温柔羽化真实光束与光晕', '照明已关闭', { animated: true }),
  pendant_light: fxSpec('network_sensor_light', 0xf5c77e, '点击开关线性吊灯', '餐桌暖光点亮中 · 真实色温柔光洗亮', '吊灯已关闭', { animated: true }),
  panel_light_fixture: fxSpec('network_sensor_light', 0xfff7e6, '点击开关平板灯', '厨卫无影照明点亮中 · 柔白面光源发光', '平板灯关闭', { animated: true }),
  downlight_fixture: fxSpec('network_sensor_light', 0xf5c77e, '点击开关防眩筒灯', '防眩筒灯点亮 · 可调色温真实光束与地面光晕', '筒灯关闭', { animated: true }),
  spotlight_fixture: fxSpec('network_sensor_light', 0xf5c77e, '点击开关智能可调色射灯', '智能调光点亮 · 2700K–6000K 与柔和氛围光束展示', '射灯关闭', { animated: true, defaultActive: true }),
  track_light_bar: fxSpec('network_sensor_light', 0xf5c77e, '点击开关磁吸轨道灯', '磁吸轨道线性暖光点亮', '轨道灯关闭', { animated: true }),
  wall_light_fixture: fxSpec('network_sensor_light', 0xf5c77e, '点击开关洗墙壁灯', '上下柔羽化洗墙光晕点亮', '壁灯关闭', { animated: true }),
  light_strip_bar: fxSpec('network_sensor_light', 0xf5c77e, '点击开关暗藏灯带', '智能可调色暗藏氛围灯带点亮', '灯带关闭', { animated: true }),
  outdoor_garden_light: fxSpec('network_sensor_light', 0xf5c77e, '点击开关户外庭院草坪柱灯', '庭院暖光已点亮 · 2700K 防眩草坪光晕与路径柔洗', '庭院柱灯日间待机', { animated: true }),
  // 13. 特斯拉 Model 3 车家互联座驾
  car_sedan: fxSpec('ev_vehicle', 0x94b8d8, '点击触发迎宾光毯/尾灯扫光与天幕内部预温', '迎宾备车与充能中 · 柔羽化光毯 + 贯穿宝石红尾灯 + 全景天幕内部漫反射', '座驾静默泊停中', { secondaryColor: 0xe6a15c, animated: true, defaultActive: true }),
  // 14. 智能车库卷帘门（单/双车位）
  garage_door: fxSpec('garage_door', 0x22e5a8, '点击升降卷帘门并激活顶部安全光束', '车库门平顺升起 · 顶部导轨安全光束与泊车导引线激活', '车库门严密闭合布防', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  garage_door_double: fxSpec('garage_door', 0x22e5a8, '点击升降双车位宽幅卷帘门并激活安全光束', '双车位车库门平顺升起 · 双轨安全光束与宽幅泊车导引线激活', '双车位车库门严密闭合布防', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 15. 11kW 直流/交流智能充电桩
  ev_charger_wallbox: fxSpec('ev_charger', 0x18d69c, '点击启动 11kW 实体悬链充电缆脉冲充能', '11kW 高效充电中 · 哑光黑实缆脉冲光波 + 竖向极简 LED 状态呼吸', '充电桩待机守候', { secondaryColor: 0xf4fffc, animated: true, defaultActive: true }),
  // 16. 泳池水体与水下池底灯
  swimming_pool: fxSpec('swimming_pool', 0x18b4ee, '点击渐亮水下蔚蓝池底灯与焦散波纹', '泳池夜光开启 · 清漆微涟漪水面 + 水下蔚蓝池底光与动态焦散', '泳池静谧微涟漪待机', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
};

export function getPoweredFxSpec(assetId: string): PoweredFxSpec | undefined {
  return POWERED_ASSET_FX_MAP[assetId];
}

/** 在资产注册阶段自动挂载所有用电设备的 `poweredFx` 元数据 */
export function attachPoweredFxMetadata(assets: AssetDefinition[]): void {
  for (const asset of assets) {
    const spec = POWERED_ASSET_FX_MAP[asset.id];
    if (spec) asset.poweredFx = spec;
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
  airflowRoom?: AirflowRoom;
  receiverY?: number;
}

export interface PoweredAssetFxRig {
  assetId: string;
  spec: PoweredFxSpec;
  root: THREE.Group;
  setHovered: (hovered: boolean) => void;
  setSelected: (selected: boolean) => void;
  triggerClickPulse: (overrideColor?: number) => void;
  setActive: (active: boolean, opts?: { mode?: AcMode | 'auto' | 'boost'; immediate?: boolean; pm25?: number }) => void;
  getState: () => PoweredAssetFxStateSnapshot;
  update: (dtSec: number, elapsedSec: number) => boolean;
  dispose: () => void;
}

type ActiveSlotAnimator = VehiclePoolSlotAnimator;

type Vec3Tuple = [number, number, number];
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
  const trackedMats = new Set<THREE.Material>();
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.add(m), m);

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: Vec3Tuple,
    name?: string
  ): THREE.Mesh => {
    const mesh = disableRaycast(new THREE.Mesh(trackGeo(geo), trackMat(mat)));
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (name) mesh.name = name;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };

  const addPlane = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    mat: THREE.Material,
    renderOrder: number,
    pos: Vec3Tuple,
    opts?: { flat?: boolean; name?: string }
  ): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(w, h);
    if (opts?.flat) geo.rotateX(-Math.PI / 2);
    return addMesh(parent, geo, mat, renderOrder, pos, opts?.name);
  };

  const addRibbon = (
    parent: THREE.Object3D,
    pts: THREE.Vector3[],
    width: number,
    segs: number,
    matOpts: Parameters<typeof createLaserStreamShaderMaterial>[0],
    renderOrder: number
  ): THREE.ShaderMaterial => {
    const mat = createLaserStreamShaderMaterial(matOpts);
    addMesh(parent, buildCrossedRibbonGeometry(new THREE.CatmullRomCurve3(pts), width, segs), mat, renderOrder);
    return mat;
  };

  const b = getLocalBoundsFromSpec(asset, sizeMm);
  // ---- A/B. 统一模型贴合交互图层（Hover 轻泛光引导 / Selected 精雕底环 + 锚点呼吸环 / Click 反馈脉冲波纹） ----
  let interactionLayers: ModelInteractionLayers | null = null;
  if (!options.activeOnly) {
    interactionLayers = buildModelInteractionLayers(b, spec.accentColor, trackGeo, trackMat);
    root.add(interactionLayers.hoverGroup, interactionLayers.selectedGroup, interactionLayers.pulseGroup);
  }

  // ---- C. 运行态精密光学 3D 特效图层（16 大类全自定义 GLSL ShaderMaterial + 0.4s 渐进启停包络） ----
  const activeGroup = new THREE.Group();
  activeGroup.name = 'fx_active_layer';
  activeGroup.visible = false;
  root.add(activeGroup);

  const animators: ActiveSlotAnimator[] = [];
  let managedPowerEnvelope = false;

  const { warm } = OPTICAL_PALETTES;
  const syncTime = (mats: THREE.ShaderMaterial[], t: number) => {
    for (const m of mats) m.uniforms.uTime.value = t;
  };
  const resources = { trackGeo, trackMat };
  const climate = spec.category === 'hvac_ac'
    ? buildAirflow(activeGroup, resources, unitOutlet(b.w, b.h, b.maxZ, b.minY), options.airflowRoom)
    : spec.category === 'air_purifier' ? buildPurifier(activeGroup, resources, b) : null;

  const { category } = spec;
  const surface = category === 'range_hood' || category === 'washer_dryer' || category === 'tv_media' || category === 'smart_bath'
    ? buildInteriorFx(asset.id, activeGroup, b, {receiverY: options.receiverY})
    : category === 'smart_switch' || category === 'smart_panel' || category === 'network_sensor_light' ||
        (category === 'lock_door' && asset.id !== 'smart_lock_hardware')
      ? buildOpticalFx(asset.id, activeGroup, b) : null;

  const buildCategoryActiveFx = () => {
    if (climate || surface) return;
    switch (spec.category) {
      case 'fridge': {
        // 5. 双开门冰箱（Issue #501 卡萨帝/博世顶奢极简冷感重做）：
        // 彻底移除正面乱飞的 microStardust 亮青雪花点与突兀外喷光丝，
        // 改为：对开门中缝发丝级低饱和冰白微光 + 极轻门缝倒角漫射 + 门面极简微光温控细条 + 贴地双层极淡无颗粒冰雾薄晕
        const iceCore = 0xf4f8fc;
        const iceMist = 0x9ec4d8;
        const iceSoft = 0xb8d4e3;
        const seamZ = b.maxZ + 0.014;

        // 5a) 对开门中缝发丝级低饱和冰白微光（远看融入黑曜石厨房，近看精致细腻）
        const seamMat = addRibbon(
          activeGroup,
          [
            new THREE.Vector3(0, b.maxY - b.h * 0.08, seamZ),
            new THREE.Vector3(0, b.centerY, seamZ + 0.002),
            new THREE.Vector3(0, b.minY + b.h * 0.08, seamZ),
          ],
          0.0062,
          28,
          {
            coreColor: iceCore,
            haloColor: iceMist,
            opacity: 0.56,
            speed: 0.24,
            pulseFreq: 1.1,
            corePower: 8.8,
            haloFalloff: 7.8,
            baseVisibility: 0.68,
            intensity: 1.28,
          },
          21
        );
        const seamMesh = activeGroup.children[activeGroup.children.length - 1];
        if (seamMesh) seamMesh.name = 'fx_fridge_seam_hairline';

        // 5b) 门缝极克制倒角微漫射（贴门不外溢）
        const seamFeatherMat = createSoftVolumetricConeShaderMaterial({
          colorA: iceSoft,
          colorB: iceCore,
          opacity: 0.085,
          shapeMode: 1,
          falloff: 5.2,
          intensity: 1.04,
        });
        addPlane(activeGroup, b.w * 0.14, b.h * 0.8, seamFeatherMat, 18, [0, b.centerY, seamZ - 0.002], {
          name: 'fx_fridge_seam_feather',
        });

        // 5c) 门面极简微光温控显示细条（右门上方卡萨帝/博世式嵌入式发丝温控条）
        const tempY = b.minY + b.h * 0.78;
        const tempCenterX = b.w * 0.24;
        const tempHalfW = b.w * 0.11;
        const tempStripMat = addRibbon(
          activeGroup,
          [
            new THREE.Vector3(tempCenterX - tempHalfW, tempY, seamZ + 0.002),
            new THREE.Vector3(tempCenterX, tempY, seamZ + 0.003),
            new THREE.Vector3(tempCenterX + tempHalfW, tempY, seamZ + 0.002),
          ],
          0.0056,
          16,
          {
            coreColor: iceCore,
            haloColor: iceMist,
            opacity: 0.66,
            speed: 0.18,
            pulseFreq: 0.85,
            corePower: 8.4,
            haloFalloff: 7.2,
            baseVisibility: 0.82,
            intensity: 1.26,
          },
          22
        );
        const tempMesh = activeGroup.children[activeGroup.children.length - 1];
        if (tempMesh) tempMesh.name = 'fx_fridge_temp_strip';

        // 5d) 贴地极淡无颗粒冰雾薄晕（核心薄雾 + 外圈羽化过渡，零粒子点）
        const floorMistCoreMat = createSoftVolumetricConeShaderMaterial({
          colorA: iceMist,
          colorB: iceCore,
          opacity: 0.105,
          shapeMode: 2,
          falloff: 3.3,
          intensity: 1.06,
        });
        addPlane(activeGroup, b.w * 1.12, 0.46, floorMistCoreMat, 17, [0, b.minY + 0.013, b.maxZ + 0.18], {
          flat: true,
          name: 'fx_fridge_floor_mist_core',
        });

        const floorMistOuterMat = createSoftVolumetricConeShaderMaterial({
          colorA: 0x8db4c8,
          colorB: 0xdcebf4,
          opacity: 0.052,
          shapeMode: 2,
          falloff: 4.2,
          intensity: 0.98,
        });
        addPlane(activeGroup, b.w * 1.44, 0.68, floorMistOuterMat, 16, [0, b.minY + 0.01, b.maxZ + 0.24], {
          flat: true,
          name: 'fx_fridge_floor_mist_outer',
        });

        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const t = elapsed * (isBoost ? 1.32 : 1.0);
            const calmBreath = 0.92 + 0.08 * Math.sin(elapsed * 1.4);
            seamMat.uniforms.uTime.value = t;
            seamMat.uniforms.uOpacity.value = (isBoost ? 0.74 : 0.54) * calmBreath;
            seamMat.uniforms.uIntensity.value = isBoost ? 1.68 : 1.28;
            seamFeatherMat.uniforms.uTime.value = t;
            seamFeatherMat.uniforms.uOpacity.value = (isBoost ? 0.125 : 0.082) * calmBreath;
            tempStripMat.uniforms.uTime.value = t;
            tempStripMat.uniforms.uOpacity.value = (isBoost ? 0.84 : 0.64) * calmBreath;
            tempStripMat.uniforms.uIntensity.value = isBoost ? 1.54 : 1.26;
            floorMistCoreMat.uniforms.uTime.value = t;
            floorMistCoreMat.uniforms.uOpacity.value = (isBoost ? 0.14 : 0.1) * calmBreath;
            floorMistOuterMat.uniforms.uTime.value = t;
            floorMistOuterMat.uniforms.uOpacity.value = (isBoost ? 0.075 : 0.05) * calmBreath;
          },
        });
        break;
      }

      case 'curtain': {
        // 7. 电动窗帘（Issue #501 顶装极简双轨 + 静音电机 + 双层蛇形帘自然收拢堆叠展台同步重做）
        const railW = options.showcaseContext ? 1.48 : Math.max(b.w, 0.9);
        const railY = b.maxY + 0.012;
        const railZ = b.centerZ + 0.056;
        const railOpts = { coreColor: warm.core, haloColor: warm.halo, opacity: 0.36, speed: 0.48, pulseFreq: 1.2, corePower: 7.8, haloFalloff: 6.4, baseVisibility: 0.26, intensity: 1.12 };

        const leftRailMat = addRibbon(activeGroup, [new THREE.Vector3(0, railY, railZ), new THREE.Vector3(-railW * 0.25, railY, railZ), new THREE.Vector3(-railW * 0.5, railY, railZ)], 0.007, 22, railOpts, 21);
        const rightRailMat = addRibbon(activeGroup, [new THREE.Vector3(0, railY, railZ), new THREE.Vector3(railW * 0.25, railY, railZ), new THREE.Vector3(railW * 0.5, railY, railZ)], 0.007, 22, { ...railOpts, phase: 0.5 }, 21);

        // Two flush optical inserts travel with the physical drapes.
        const runnerMat = makeOpticalMaterial('rail_insert', `
          float r = length(p);
          emit(vec3(1.,.81,.54), .72*exp(-6.*r*r));
        `);
        const runnerL = addPlane(activeGroup,.016,.016,runnerMat,22,[0,0,0]);
        const runnerR = addPlane(activeGroup,.016,.016,runnerMat,22,[0,0,0]);

        const showcaseCurtain = options.showcaseContext
          ? buildShowcaseSerpentineCurtainRig({
              railWidthM: railW,
              drapeHeightM: 1.08,
              railTopY: b.maxY,
              baseZ: b.centerZ + 0.015,
              trackGeo,
              trackMat,
              disableRaycast,
            })
          : null;
        if (showcaseCurtain) {
          activeGroup.add(showcaseCurtain.group);
        }

        const curtainMats = [leftRailMat, rightRailMat, runnerMat];
        animators.push({
          update(elapsed) {
            syncTime(curtainMats, elapsed);
            const openFrac = 0.18 + 0.72 * (0.5 + 0.5 * Math.sin(elapsed * 0.65));
            const offset = railW * (0.08 + 0.38 * openFrac);
            runnerL.position.set(-offset, railY, railZ + 0.008);
            runnerR.position.set(offset, railY, railZ + 0.008);
            showcaseCurtain?.update(openFrac, elapsed);
          },
        });
        break;
      }

      case 'lock_door': {
        // Both optics and the real leaf follow the hinge. The assembly exposes
        // the local biometric anchor even when its meshes have been batched.
        const assembly = options.bounceTarget?.getObjectByName('entry_door_smart_lock_assembly');
        const leaf = assembly?.getObjectByName('smart_lock_body')?.parent;
        const anchor = assembly?.userData.lockAnchorLocal as THREE.Vector3 | undefined;
        const hingeX = leaf?.position.x ?? -0.5 * (b.w - 0.09);
        const doorPivot = new THREE.Group();
        doorPivot.name = 'fx_smart_lock_door_pivot';
        doorPivot.position.set(hingeX, 0, 0.02);
        activeGroup.add(doorPivot);
        const x = (anchor?.x ?? -hingeX - 0.078) - hingeX;
        const y = anchor?.y ?? Math.min(1.04, (b.h - 0.059) * 0.52);
        const UNLOCK_ANIM_DURATION_SEC = 1.8;
        const lockIconMat = createSmartLockIconShaderMaterial({
          lockedCoreColor: 0xfff0d6,
          lockedHaloColor: 0xb9996e,
          unlockedCoreColor: 0xe3fff5,
          unlockedHaloColor: 0x7fbcab,
          opacity: 0.84,
          lineWidth: 0.021,
          intensity: 1.12,
        });
        const lockIconMesh = addPlane(doorPivot, 0.047, 0.047, lockIconMat, 23, [x, y + 0.062, 0.014], {
          name: 'fx_smart_lock_icon',
        });
        const backHaloMat = makeOpticalMaterial(
          'lock_welcome',
          welcomeRing,
          'uniform float uWaveProgress, uWaveOpacity;'
        );
        backHaloMat.uniforms.uWaveProgress = lockIconMat.uniforms.uWaveProgress;
        backHaloMat.uniforms.uWaveOpacity = lockIconMat.uniforms.uWaveOpacity;
        addPlane(doorPivot, 0.14, 0.14, backHaloMat, 20, [x, y + 0.122, 0.0165], {
          name: 'fx_smart_lock_halo',
        });
        const grip = makeOpticalMaterial(
          'grip_reflection',
          `
            float d=abs(abs(p.x)-.74);
            float glow=exp(-d*9.)*(1.-smoothstep(.74,.99,abs(p.y)));
            emit(uColorA,glow*(.39+.5*exp(-abs(p.y-1.+uTime*1.3)*3.)));
          `
        );
        const gripMesh = addPlane(activeGroup, 0.026, 0.165, grip, 21, [x + hingeX, y - 0.034, 0.046], {
          name: 'fx_lock_grip',
        });
        const swing = (angle: number) => {
          doorPivot.rotation.y = angle;
          if (leaf) leaf.rotation.y = angle;
          gripMesh.position
            .set(x, y - 0.034, 0.026)
            .applyQuaternion(doorPivot.quaternion)
            .add(doorPivot.position);
          gripMesh.rotation.y = angle;
          grip.uniforms.uTime.value = backHaloMat.uniforms.uTime.value;
        };

        const lockedCol = new THREE.Color(0xffdeb0);
        const unlockedCol = new THREE.Color(0xb9eedb);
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
          swing(0);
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
            if (!nextActive) applyStaticRestingPose();
            else if (!wasActive) triggerUnlockOnce();
          },
          onTriggerClick: triggerUnlockOnce,
          update(elapsed, _active, _mode, dtSec) {
            if (!unlockPlaying) return false;
            unlockAgeSec += dtSec;
            if (unlockAgeSec >= UNLOCK_ANIM_DURATION_SEC) {
              applyStaticRestingPose();
              return false;
            }
            const t = Math.max(0, Math.min(1, unlockAgeSec / UNLOCK_ANIM_DURATION_SEC));
            const openRise =
              THREE.MathUtils.smoothstep(t, 0.02, 0.24) * (1 - THREE.MathUtils.smoothstep(t, 0.7, 0.96));
            const openSwing =
              THREE.MathUtils.smoothstep(t, 0.08, 0.28) * (1 - THREE.MathUtils.smoothstep(t, 0.68, 0.94));
            const unlockColorMix =
              THREE.MathUtils.smoothstep(t, 0.04, 0.22) * (1 - THREE.MathUtils.smoothstep(t, 0.72, 0.96));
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
            backHaloMat.uniforms.uColorA.value.copy(
              tmpGlow.copy(lockedCol).lerp(unlockedCol, unlockColorMix)
            );
            swing(-0.105 * openRise);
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
        break;
      }

      case 'ev_vehicle':
      case 'garage_door':
      case 'ev_charger':
      case 'swimming_pool': {
        managedPowerEnvelope = true;
        const build = {
          ev_vehicle: buildEvVehicleActiveFx,
          garage_door: buildGarageDoorActiveFx,
          ev_charger: buildEvChargerActiveFx,
          swimming_pool: buildSwimmingPoolActiveFx,
        }[spec.category];
        animators.push(build({
          activeGroup, b, bounceTarget: options.bounceTarget,
          trackGeo, trackMat, addMesh, addPlane, addRibbon,
        }));
        break;
      }
    }
  };

  buildCategoryActiveFx();

  // 记录经典 12 大类运行态 ShaderMaterial 基础不透明度，供 0.40s 渐进启动 / 0.35s 平滑关机与点击微亮响应统一包络驱动
  const activeFadeBindings: Array<{ mat: THREE.ShaderMaterial; baseOpacity: number }> = [];
  if (!managedPowerEnvelope && !climate && !surface) {
    const seenFadeMats = new Set<THREE.ShaderMaterial>();
    activeGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Points)) return;
      const mat = obj.material;
      if (mat instanceof THREE.ShaderMaterial && mat.uniforms?.uOpacity && !seenFadeMats.has(mat)) {
        seenFadeMats.add(mat);
        activeFadeBindings.push({ mat, baseOpacity: Number(mat.uniforms.uOpacity.value) || 0.85 });
      }
    });
  }

  // The full curtain assembly already includes its own motor at the rail end.
  // Keep the standalone motor for inspection when the assembly is off.
  const standaloneMotor = category === 'curtain' && options.showcaseContext
    ? options.bounceTarget?.children[0] : undefined;
  const lifecycle = createPoweredFxLifecycleTracker();
  let pm25: number | undefined;
  let surfaceVisible = false;
  let idlePulse = false;
  let activeMode = 'auto';
  const baseScale = options.bounceTarget ? options.bounceTarget.scale.clone() : new THREE.Vector3(1, 1, 1);

  const applyBounceScale = (factor: number) => {
    if (options.bounceTarget) {
      options.bounceTarget.scale.set(baseScale.x * factor, baseScale.y * factor, baseScale.z * factor);
    }
  };

  const setHovered = (next: boolean) => {
    lifecycle.setHovered(next);
    interactionLayers?.setHoverVisible(next);
  };

  const setSelected = (next: boolean) => {
    lifecycle.setSelected(next);
    interactionLayers?.setSelectedVisible(next);
  };

  const triggerClickPulse = (overrideColor?: number) => {
    for (const a of animators) a.onTriggerClick?.();
    lifecycle.triggerClick();
    idlePulse = !lifecycle.isPowerVisible();
    if (managedPowerEnvelope) activeGroup.visible = true;
    interactionLayers?.triggerClickVisual(overrideColor);
  };

  const setActive = (next: boolean, opts?: { mode?: AcMode | 'auto' | 'boost'; immediate?: boolean; pm25?: number }) => {
    if (opts?.mode) activeMode = opts.mode;
    pm25 = opts?.pm25;
    const wasActive = lifecycle.getSnapshot().active;
    const changed = lifecycle.setActive(next, Boolean(opts?.immediate));
    activeGroup.visible = lifecycle.isPowerVisible();
    if (changed) {
      idlePulse = false;
      for (const a of animators) a.onActiveChange?.(next, wasActive);
    }
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const step = lifecycle.step(dtSec);
    const snap = lifecycle.getSnapshot();
    let animating = step.ramping;

    if (snap.hovered && interactionLayers) {
      animating = true;
      interactionLayers.updateHover(safeElapsed);
    }

    if (snap.selected && interactionLayers) {
      animating = true;
      interactionLayers.updateSelected(safeElapsed);
    }

    if (step.pulseJustFinished) {
      interactionLayers?.hidePulse();
      applyBounceScale(1);
    } else if (step.pulseActive && interactionLayers) {
      animating = true;
      interactionLayers.updatePulse(step.pulseProgress, safeElapsed);
      const t = step.pulseProgress;
      applyBounceScale(1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.026);
    }

    if (climate || surface) {
      const visible = step.powerLevel > 0;
      if (visible || surfaceVisible) {
        surface?.update(safeElapsed, step.powerLevel * (1 + .12 * step.clickResponse), activeMode);
        climate?.update(safeElapsed, activeMode, step.powerLevel * (1 + .12 * step.clickResponse), safeDt, pm25);
      }
      surfaceVisible = activeGroup.visible = visible;
      return animating || visible;
    }

    const powerVisible = snap.active || step.powerLevel > 0;
    if (standaloneMotor) standaloneMotor.visible = !powerVisible;
    const response = snap.active || idlePulse ? step.clickResponse : 0;
    const shouldTickSlots = powerVisible || animators.some((a) => a.alwaysTick);
    if (shouldTickSlots) {
      if (!managedPowerEnvelope) {
        for (const binding of activeFadeBindings) {
          binding.mat.uniforms.uOpacity.value = binding.baseOpacity;
        }
      }

      let slotAnimating = false;
      for (const a of animators) {
        const res = a.update(safeElapsed, snap.active, activeMode, safeDt, step.powerLevel, response);
        if (res !== false) slotAnimating = true;
      }

      if (!managedPowerEnvelope) {
        const clickKick = 1 + step.clickResponse * .2;
        for (const {mat} of activeFadeBindings) {
          mat.uniforms.uOpacity.value = Math.min(1, mat.uniforms.uOpacity.value * step.powerLevel * clickKick);
        }
        activeGroup.visible = powerVisible;
      } else {
        activeGroup.visible = powerVisible || response > 0.004 || slotAnimating;
      }

      if (spec.animated !== false && slotAnimating && (powerVisible || response > 0.004)) {
        animating = true;
      }
    } else {
      if (activeGroup.visible) {
        for (const {mat} of activeFadeBindings) mat.uniforms.uOpacity.value = 0;
      }
      activeGroup.visible = false;
    }

    return animating;
  };

  const dispose = () => {
    for (const animator of animators) animator.onActiveChange?.(false, true);
    applyBounceScale(1);
    if (standaloneMotor) standaloneMotor.visible = true;
    surface?.dispose();
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    trackedGeos.length = 0;
    trackedMats.clear();
  };

  return {
    assetId: asset.id,
    spec,
    root,
    setHovered,
    setSelected,
    triggerClickPulse,
    setActive,
    getState: lifecycle.getSnapshot,
    update,
    dispose,
  };
}

// ============================================================================
// 2. 全屋住宅场景复用资产级五态运行特效控制器（挂载于 FloorPlanViewport，零膨胀 smartEffects3D）
// ============================================================================

export interface PoweredResidenceFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => boolean;
  getSnapshot: () => Record<
    string,
    {
      assetId: string;
      active: boolean;
      activeLayerVisible: boolean;
      visible: boolean;
      powerLevel: number;
      lifecycleState: PoweredAssetFxStateSnapshot['lifecycleState'];
    }
  >;
  dispose: () => void;
}

const RESIDENCE_ENHANCED_ASSET_IDS = new Set([
  'air_purifier', 'washer_dryer', 'range_hood', 'fridge_double', 'tv_wall', 'ac_wall_indoor',
  'smart_panel_10', 'smart_panel_4', 'smart_speaker', 'toilet_standard', 'shower_set',
  'wifi_ac_router', 'wifi_ceiling_ap', 'wifi_ap_panel', 'smart_gateway', 'network_panel',
]);

const COMPACT_HIT_PROXY_ASSET_IDS = new Set([
  'air_purifier', 'ac_wall_indoor', 'washer_dryer', 'range_hood', 'toilet_standard', 'shower_set',
  'wifi_ac_router', 'wifi_ceiling_ap', 'wifi_ap_panel', 'smart_gateway', 'network_panel',
  'smart_panel_10', 'smart_panel_4', 'smart_speaker',
]);

export function createPoweredResidenceFxController(
  compiled: CompiledFloorPlan,
  built: BuiltThreeFloorPlan,
  smartRoot?: THREE.Group
): PoweredResidenceFxController {
  const root = new THREE.Group();
  root.name = 'powered_residence_asset_fx';

  const hitProxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const hitProxyGeos: THREE.BufferGeometry[] = [];
  const entries: Array<{ itemId: string; assetId: string; roomId: string; hostGroup: THREE.Group; rig: PoweredAssetFxRig }> = [];
  const proxyHosts: Array<{ proxy: THREE.Group; host: THREE.Group }> = [];
  const wifiLayer = smartRoot?.getObjectByName('fx_wifi_coverage');
  let walls: ReturnType<typeof prepareWallBoxes> | undefined;
  let initialized = false;

  for (const resolved of compiled.resolvedItems) {
    if (!RESIDENCE_ENHANCED_ASSET_IDS.has(resolved.asset.id)) continue;
    const itemEntry = built.itemGroups.get(resolved.spec.id);
    if (!itemEntry) continue;

    // The full studio owns the model specials. Hero mode omits them.
    // Keep one pick proxy either way, and never stack two luminous surfaces.
    const isAc = resolved.asset.id === 'ac_wall_indoor';
    const prefix = MODEL_SPECIAL_GROUPS[resolved.asset.id];
    const owned = smartRoot && (isAc || (wifiLayer && resolved.asset.id.startsWith('wifi_')) ||
      (prefix && smartRoot.getObjectByName(`fx_${prefix}_${resolved.spec.id}`)));
    const room = compiled.spec.rooms.find(r => r.id === resolved.spec.roomId);
    const receiver = (room?.floorElevationMm ?? 0) + (resolved.asset.id === 'range_hood'
      ? compiled.standards.ergonomics.kitchenCounterHeight : 8);
    const rig = owned ? null : createPoweredAssetFxRig(resolved.asset, resolved.size, {
      receiverY: mm(receiver - resolved.elevationMm),
      activeOnly: true,
      airflowRoom: isAc ? {
        host: itemEntry.group,
        polygon: room?.polygon,
        walls: walls ??= prepareWallBoxes(compiled.spec.walls, compiled.standards),
      } : undefined,
    });
    const mount = rig?.root ?? new THREE.Group();
    mount.position.copy(itemEntry.group.position);
    mount.rotation.copy(itemEntry.group.rotation);
    mount.userData = { itemId: resolved.spec.id, assetId: resolved.asset.id, roomId: resolved.spec.roomId ?? '' };

    if (COMPACT_HIT_PROXY_ASSET_IDS.has(resolved.asset.id)) {
      const b = getLocalBoundsFromSpec(resolved.asset, resolved.size);
      const isWallPanel = resolved.asset.mountType === 'wall' && resolved.asset.id !== 'shower_set' && resolved.asset.id !== 'wifi_ac_router';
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
      hitMesh.userData = { selectableType: 'item', interactiveDevice: true, itemId: resolved.spec.id };
      mount.add(hitMesh);
    }

    root.add(mount);
    if (!rig) {
      proxyHosts.push({ proxy: mount, host: itemEntry.group });
      continue;
    }
    entries.push({ itemId: resolved.spec.id, assetId: resolved.asset.id, roomId: resolved.spec.roomId ?? '', hostGroup: itemEntry.group, rig });
  }

  const tvByItemId = new Map<string, SmartHomeState['tvs'][number]>();
  const tvByRoomId = new Map<string, SmartHomeState['tvs'][number]>();
  const acByItemId = new Map<string, SmartHomeState['acs'][number]>();
  const acByRoomId = new Map<string, SmartHomeState['acs'][number]>();
  const appByItemId = new Map<string, NonNullable<SmartHomeState['appliances']>[number]>();

  const update = (state: SmartHomeState, dtSec: number, elapsedSec: number): boolean => {
    const snapImmediate = !initialized;
    initialized = true;
    let anyAnimated = false;
    for (const { proxy, host } of proxyHosts) proxy.visible = host.visible;

    tvByItemId.clear(); tvByRoomId.clear();
    for (const t of state.tvs) {
      if (t.itemId) tvByItemId.set(t.itemId, t);
      if (!tvByRoomId.has(t.roomId)) tvByRoomId.set(t.roomId, t);
    }
    acByItemId.clear(); acByRoomId.clear();
    for (const a of state.acs) {
      if (a.itemId) acByItemId.set(a.itemId, a);
      if (!acByRoomId.has(a.roomId)) acByRoomId.set(a.roomId, a);
    }
    appByItemId.clear();
    if (state.appliances) {
      for (const a of state.appliances) appByItemId.set(a.itemId, a);
    }

    for (const e of entries) {
      e.rig.root.visible = e.hostGroup.visible;
      if (!e.hostGroup.visible) {
        e.rig.setActive(false, { immediate: true });
        e.rig.update(dtSec, elapsedSec);
        continue;
      }

      let isOn = false;
      let mode: AcMode | 'auto' | 'boost' = 'auto';
      let pm25: number | undefined;
      if (e.assetId === 'tv_wall') {
        isOn = Boolean((tvByItemId.get(e.itemId) ?? tvByRoomId.get(e.roomId))?.on);
      } else if (e.assetId === 'ac_wall_indoor') {
        const ac = acByItemId.get(e.itemId) ?? acByRoomId.get(e.roomId);
        isOn = state.acDesignMode !== 'central' && Boolean(ac?.on);
        mode = ac?.mode ?? 'cool';
      } else if (e.assetId === 'smart_panel_10' || e.assetId === 'smart_panel_4' || e.assetId === 'smart_speaker') {
        isOn = state.activeScene !== 'away';
      } else {
        const app = appByItemId.get(e.itemId);
        isOn = Boolean(app?.on);
        mode = app?.mode === 'boost' ? 'boost' : 'auto';
        pm25 = app?.pm25;
      }

      const hideNetwork = appByItemId.get(e.itemId)?.kind === 'network_node' && wifiLayer?.visible === false;
      e.rig.setActive(isOn && !hideNetwork, { mode, immediate: snapImmediate || hideNetwork, pm25 });
      if (e.rig.update(dtSec, elapsedSec)) anyAnimated = true;
    }
    return anyAnimated;
  };

  const getSnapshot = () => {
    const out: Record<
      string,
      {
        assetId: string;
        active: boolean;
        activeLayerVisible: boolean;
        visible: boolean;
        powerLevel: number;
        lifecycleState: PoweredAssetFxStateSnapshot['lifecycleState'];
      }
    > = {};
    for (const e of entries) {
      const st = e.rig.getState();
      out[e.itemId] = {
        assetId: e.assetId,
        active: st.active,
        activeLayerVisible: Boolean(e.rig.root.getObjectByName('fx_active_layer')?.visible),
        visible: e.rig.root.visible,
        powerLevel: st.powerLevel,
        lifecycleState: st.lifecycleState,
      };
    }
    return out;
  };

  const dispose = () => {
    for (const e of entries) e.rig.dispose();
    for (const g of hitProxyGeos) g.dispose();
    hitProxyGeos.length = 0;
    hitProxyMat.dispose();
    entries.length = proxyHosts.length = 0;
    tvByItemId.clear(); tvByRoomId.clear(); acByItemId.clear(); acByRoomId.clear(); appByItemId.clear();
    root.clear();
  };

  return { root, update, getSnapshot, dispose };
}
