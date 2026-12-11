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

/** 资产库 12 大类核心用电设备元数据（用于统一注册、展台陈列与验收校验） */
export const POWERED_FX_CATEGORIES: readonly PoweredFxCategoryMeta[] = [
  { id: 'hvac_ac', order: 1, titleZh: '空调暖通', subtitleZh: '空气动力学激光微流丝 + 出风温控光丝 + 顺流星尘', accentColor: 0x38d9ff, showcaseAssetId: 'ac_wall_indoor' },
  { id: 'air_purifier', order: 2, titleZh: '空气净化器', subtitleZh: '紧贴顶沿翡翠 AQI 光圈 + 螺旋洁净微流丝 + 玉白星尘', accentColor: 0x22e5a8, showcaseAssetId: 'air_purifier' },
  { id: 'range_hood', order: 3, titleZh: '抽油烟机', subtitleZh: '柔羽化暖白灶台光幕 + 收束上升吸气激光微流丝', accentColor: 0xf5c77e, showcaseAssetId: 'range_hood' },
  { id: 'washer_dryer', order: 4, titleZh: '洗烘一体机', subtitleZh: '滚筒双层极细旋转水流光弧 + 顶部极细进度激光丝', accentColor: 0x38d9ff, showcaseAssetId: 'washer_dryer' },
  { id: 'fridge', order: 5, titleZh: '双开门冰箱', subtitleZh: '门缝发丝冰白激光线 + 下沉冷气微流丝与冰晶星尘', accentColor: 0x38d9ff, showcaseAssetId: 'fridge_double' },
  { id: 'tv_media', order: 6, titleZh: '电视影音', subtitleZh: '动态影院柔光自发光屏 + 墙背柔羽化 Ambilight 溢彩', accentColor: 0x60a5fa, showcaseAssetId: 'tv_wall' },
  { id: 'curtain', order: 7, titleZh: '电动窗帘', subtitleZh: '导轨极细静音滑行微光点', accentColor: 0xf5c77e, showcaseAssetId: 'curtain_motor' },
  { id: 'lock_door', order: 8, titleZh: '智能门锁门窗', subtitleZh: '悬浮极细发光锁形图标开锁动画 + 解锁微光波', accentColor: 0x22e5a8, showcaseAssetId: 'smart_lock_hardware' },
  { id: 'smart_switch', order: 9, titleZh: '智能开关', subtitleZh: '1/2/3/4 开按键边缘柔和暖白微光背光指示灯', accentColor: 0xf5c77e, showcaseAssetId: 'switch_quad' },
  { id: 'smart_panel', order: 10, titleZh: '中控屏与音箱', subtitleZh: '10"/4" 屏幕玻璃柔光自发光 + 音箱 3D 音乐 EQ 律动条与声波细环', accentColor: 0x38d9ff, showcaseAssetId: 'smart_panel_10' },
  { id: 'smart_bath', order: 11, titleZh: '智能卫浴', subtitleZh: '马桶底座暖光起夜柔光夜灯 + 花洒垂直水流光丝', accentColor: 0x38d9ff, showcaseAssetId: 'toilet_standard' },
  { id: 'network_sensor_light', order: 12, titleZh: '网络传感灯具', subtitleZh: '路由器向外 Wi-Fi 信号弧波 + 摄像头 FOV 扇形扫描 + 灯具真实色温光束', accentColor: 0x38d9ff, showcaseAssetId: 'wifi_ac_router' },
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

/** 资产库全部用电设备资产 ID → 统一三态特效声明（排除普通强电插座 socket_*） */
export const POWERED_ASSET_FX_MAP: Readonly<Record<string, PoweredFxSpec>> = {
  // 1. 空调暖通
  ac_wall_indoor: fxSpec('hvac_ac', 0x38d9ff, '点击启停空调送风', '送风运行中 · 空气动力学微流丝与顺流星尘', '空调待机中', { secondaryColor: 0xf5c77e, animated: true, defaultActive: true }),
  vrf_thermostat: fxSpec('hvac_ac', 0x38d9ff, '点击切换暖通控温', '恒温联动中 · 精密温控激光流丝点亮', '温控待机中', { secondaryColor: 0xf5c77e, animated: true }),
  // 2. 空气净化器
  air_purifier: fxSpec('air_purifier', 0x22e5a8, '点击启停空气净化', '洁净净化中 · 顶沿翡翠 AQI 光圈与螺旋洁净微流丝', '净化器待机 · 监测守候', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 3. 抽油烟机
  range_hood: fxSpec('range_hood', 0xf5c77e, '点击启停油烟机抽排', '强力抽排中 · 柔羽化灶台光幕与收束吸气微流丝', '油烟机关闭', { secondaryColor: 0xfff7e6, animated: true, defaultActive: true }),
  // 4. 洗烘一体机
  washer_dryer: fxSpec('washer_dryer', 0x38d9ff, '点击启停洗烘程序', '洗烘运转中 · 滚筒双层极细旋转水流光弧与进度光丝', '洗烘机待机', { secondaryColor: 0x60a5fa, animated: true, defaultActive: true }),
  // 5. 双开门冰箱
  fridge_double: fxSpec('fridge', 0x38d9ff, '点击切换速冷保鲜 / 节能静默', '零度保鲜中 · 门缝冰白激光线与下沉冷气微流丝', '节能静默中', { secondaryColor: 0xe8f8ff, animated: true, defaultActive: true }),
  // 6. 电视 / 影音
  tv_wall: fxSpec('tv_media', 0x60a5fa, '点击开关电视与溢彩', '观影点亮中 · 屏幕柔光画面自发光与墙背 Ambilight 溢彩', '电视息屏待机', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 7. 电动窗帘 & 电机
  curtain_motor: fxSpec('curtain', 0xf5c77e, '点击开合电动窗帘', '窗帘静音运行中 · 导轨极细滑行微光点', '窗帘合拢遮光', { secondaryColor: 0xfff7e6, animated: true, defaultActive: true }),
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
  smart_speaker: fxSpec('smart_panel', 0x60a5fa, '点击播放智能音箱音乐动效', '音乐播放中 · 3D 音频柱 EQ 律动条与轻盈声波细环', '音箱静默待命', { secondaryColor: 0x38d9ff, animated: true, defaultActive: true }),
  // 11. 智能卫浴
  toilet_standard: fxSpec('smart_bath', 0x38d9ff, '点击切换智能马桶起夜夜灯', '感应起夜夜灯 · 底座温暖柔光夜灯光晕', '马桶节能待机', { secondaryColor: 0xf5c77e, animated: true, defaultActive: true }),
  shower_set: fxSpec('smart_bath', 0x38d9ff, '点击启停恒温淋浴水雾', '恒温淋浴中 · 垂直水流光丝下落与微光水滴', '花洒关闭', { secondaryColor: 0xe8f8ff, animated: true, defaultActive: true }),
  // 12. 网络 AP / 传感器 / 照明灯具
  wifi_ac_router: fxSpec('network_sensor_light', 0x38d9ff, '点击展示主路由 Wi-Fi 信号发射', '高速组网中 · 多层极细 Wi-Fi 信号弧形波纹持续外扩', '网络节点待机', { secondaryColor: 0xe8f8ff, animated: true, defaultActive: true }),
  wifi_ceiling_ap: fxSpec('network_sensor_light', 0x38d9ff, '点击展示吸顶 AP 信号发射', '吸顶漫游覆盖中 · 极细 Wi-Fi 信号弧波向下外扩', 'AP 待机', { animated: true, defaultActive: true }),
  wifi_ap_panel: fxSpec('network_sensor_light', 0x38d9ff, '点击展示面板 AP 信号发射', '面板 AP 满格发射中 · 极细 Wi-Fi 扇形信号弧外扩', '面板 AP 待机', { animated: true }),
  smart_gateway: fxSpec('network_sensor_light', 0x38d9ff, '点击查看本地中枢信号状态', '本地中枢在线 · 无线信号弧波发射中', '网关待机', { animated: true }),
  network_panel: fxSpec('network_sensor_light', 0x38d9ff, '点击查看网口链路状态', '千兆链路在线 · 无线微弱信号脉冲', '端口待机'),
  smart_camera: fxSpec('network_sensor_light', 0x22e5a8, '点击启停安防摄像头区域扫描', '巡检监控中 · 镜头前方扇形 FOV 区域扫描光幕左右摆动', '隐私遮蔽休眠', { animated: true, defaultActive: true }),
  sensor_motion: fxSpec('network_sensor_light', 0x22e5a8, '点击测试毫米波存在探测', '人体存在感应中 · 翡翠精密雷达扫描细环', '无人静默监测', { animated: true }),
  sensor_smoke: fxSpec('network_sensor_light', 0xfb7185, '点击测试烟感声光自检', '烟雾监测警戒 · 精密脉冲雷达细环', '安全守护', { secondaryColor: 0x22e5a8, animated: true }),
  sensor_water: fxSpec('network_sensor_light', 0x38d9ff, '点击测试水浸告警自检', '水浸预警激活 · 全息波纹细环', '干爽守护中', { secondaryColor: 0xfb7185, animated: true }),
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
  return { w, h, d, minY, maxY, centerY: (minY + maxY) * 0.5, minZ, maxZ, centerZ: (minZ + maxZ) * 0.5 };
}

type Vec3Tuple = [number, number, number];
type StardustDef = { pos: Vec3Tuple; phase: number; size: number; param: Vec3Tuple };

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
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);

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

  const addStardust = (
    parent: THREE.Object3D,
    pts: StardustDef[],
    matOpts: Parameters<typeof createMicroStardustShaderMaterial>[0],
    renderOrder: number
  ): THREE.ShaderMaterial => {
    const mat = trackMat(createMicroStardustShaderMaterial(matOpts));
    const points = disableRaycast(new THREE.Points(trackGeo(buildStardustPointsGeometry(pts)), mat));
    points.renderOrder = renderOrder;
    parent.add(points);
    return mat;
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
    const makeBrackets = (padMult: number, frac: number, color: THREE.Color | number, opacity: number, ro: number, parent: THREE.Group) => {
      const geo = trackGeo(buildHoloCornerBracketsGeometry(b.w + pad * padMult, b.h + pad * padMult, b.d + pad * padMult, frac));
      const mat = trackMat(new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, blending: THREE.AdditiveBlending }));
      const segs = disableRaycast(new THREE.LineSegments(geo, mat));
      segs.position.set(0, b.centerY, b.centerZ);
      segs.renderOrder = ro;
      parent.add(segs);
      return { mat, segs };
    };

    hoverBracketMat = makeBrackets(2, 0.24, specOptical.core, 0.88, 25, hoverGroup).mat;
    hoverRadarMat = createHoloHudRingShaderMaterial({
      coreColor: specOptical.core.getHex(), haloColor: specOptical.halo.getHex(),
      opacity: 0.92, radius1: 0.84, thickness1: 0.009, radius2: 0.68, thickness2: 0.007,
      tickCount: 8, tickDuty: 0.36, rotSpeed1: -0.4, rotSpeed2: 2.2, sweepArc: 1.9, sweepFill: 0.11, expandMode: 0, intensity: 1.62,
    });
    addPlane(hoverGroup, footprintR * 2.75, footprintR * 2.75, hoverRadarMat, 23, [0, b.minY + 0.016, b.centerZ], { flat: true });
    root.add(hoverGroup);

    pulseWaveMat = createHoloHudRingShaderMaterial({
      coreColor: specOptical.core.getHex(), haloColor: specOptical.halo.getHex(),
      opacity: 0.98, thickness1: 0.0095, thickness2: 0.007, expandMode: 2, intensity: 1.72,
    });
    addPlane(pulseGroup, footprintR * 4.4, footprintR * 4.4, pulseWaveMat, 27, [0, b.minY + 0.022, b.centerZ], { flat: true });
    const flash = makeBrackets(2.6, 0.28, 0xffffff, 0, 28, pulseGroup);
    pulseFlashBracketMat = flash.mat;
    pulseFlashBrackets = flash.segs;
    root.add(pulseGroup);
  }

  // ---- C. 运行态精密光学 3D 特效图层（12 大类全自定义 GLSL ShaderMaterial） ----
  const activeGroup = new THREE.Group();
  activeGroup.name = 'fx_active_layer';
  activeGroup.visible = false;
  root.add(activeGroup);

  const animators: ActiveSlotAnimator[] = [];
  const { cool, warm, eco, media } = OPTICAL_PALETTES;
  const syncTime = (mats: THREE.ShaderMaterial[], t: number) => {
    for (const m of mats) m.uniforms.uTime.value = t;
  };
  const syncCoreHalo = (mats: THREE.ShaderMaterial[], t: number, pal: { core: number; halo: number }) => {
    for (const m of mats) {
      m.uniforms.uTime.value = t;
      m.uniforms.uCoreColor.value.setHex(pal.core);
      m.uniforms.uHaloColor.value.setHex(pal.halo);
    }
  };

  const buildCategoryActiveFx = () => {
    switch (spec.category) {
      case 'hvac_ac': {
        // 1. 壁挂空调：5 股空气动力学弯曲激光微流丝 + 出风口发丝温控光丝 + 28 颗顺流高速星尘
        const outletY = b.minY + 0.032;
        const outletZ = b.maxZ + 0.012;
        const streamMats: THREE.ShaderMaterial[] = [];
        const laneCount = 5;
        const scaleSpan = Math.min(1.15, Math.max(0.28, b.w / 0.86));
        const halfSpan = b.w * 0.39;

        for (let i = 0; i < laneCount; i++) {
          const u = (i / (laneCount - 1)) * 2 - 1;
          const x0 = u * halfSpan;
          const archBoost = 1 - Math.abs(u) * 0.16;
          const reachZ = (1.04 + 0.22 * archBoost) * scaleSpan * (i % 2 === 0 ? 1.0 : 0.93);
          const dropY = (0.46 + 0.17 * (1 - Math.abs(u) * 0.32)) * scaleSpan;
          const fanOutX = u * 0.21 * scaleSpan;
          streamMats.push(
            addRibbon(
              activeGroup,
              [
                new THREE.Vector3(x0, outletY, outletZ),
                new THREE.Vector3(x0 + fanOutX * 0.26, outletY - dropY * 0.12, outletZ + reachZ * 0.32),
                new THREE.Vector3(x0 + fanOutX * 0.68, outletY - dropY * 0.48, outletZ + reachZ * 0.72),
                new THREE.Vector3(x0 + fanOutX, outletY - dropY, outletZ + reachZ),
              ],
              0.026,
              44,
              { coreColor: cool.core, haloColor: cool.halo, opacity: 0.98, speed: 1.08 + (i % 3) * 0.11, pulseFreq: 2.2, phase: i * 0.2, corePower: 7.4, haloFalloff: 4.4, baseVisibility: 0.54, intensity: 1.82 },
              20
            )
          );
        }

        streamMats.push(
          addRibbon(
            activeGroup,
            [
              new THREE.Vector3(-b.w * 0.4, outletY + 0.012, outletZ + 0.004),
              new THREE.Vector3(0, outletY + 0.012, outletZ + 0.008),
              new THREE.Vector3(b.w * 0.4, outletY + 0.012, outletZ + 0.004),
            ],
            0.011,
            24,
            { coreColor: cool.core, haloColor: cool.halo, opacity: 0.98, speed: 0.55, pulseFreq: 1.2, phase: 0.25, corePower: 6.2, haloFalloff: 4.8, baseVisibility: 0.56, intensity: 1.55 },
            21
          )
        );

        const dustMat = addStardust(
          activeGroup,
          Array.from({ length: 28 }, (_, idx) => {
            const lane = ((idx % 7) / 6) * 2 - 1;
            return {
              pos: [lane * halfSpan + Math.sin(idx * 12.9898) * 0.024, outletY - 0.01, outletZ + 0.02] as Vec3Tuple,
              phase: (idx / 28 + (idx % 3) * 0.11) % 1,
              size: 10 + (idx % 4) * 2.8,
              param: [1.05 + (idx % 3) * 0.12, 0.54 + (idx % 4) * 0.06, lane * 0.2] as Vec3Tuple,
            };
          }),
          { coreColor: cool.core, haloColor: cool.halo, opacity: 0.94, sizeScale: 19, speed: 0.62, flowMode: 2, intensity: 1.56 },
          22
        );
        const allMats = [...streamMats, dustMat];

        animators.push({
          update(elapsed, _active, mode) {
            syncCoreHalo(allMats, elapsed, mode === 'heat' ? warm : cool);
          },
        });
        break;
      }

      case 'air_purifier': {
        // 2. 空气净化器：紧贴巴慕达 air_purifier.glb 顶沿 639.7mm（<0.5mm 零穿模、零外伸）
        const bodyHalfSpan = Math.min(b.w * 0.5, b.d * 0.5, b.h * 0.1845);
        const grilleR = Math.min(bodyHalfSpan * 0.87, b.h * 0.16);
        const aqiPlaneSize = bodyHalfSpan * 1.97;

        const aqiMat = createHoloHudRingShaderMaterial({
          coreColor: eco.core, haloColor: eco.halo, opacity: 0.92, radius1: 0.86, thickness1: 0.014,
          radius2: 0, tickCount: 0, rotSpeed1: 0, rotSpeed2: 0, sweepArc: 0, sweepFill: 0, expandMode: 0, intensity: 1.52,
        });
        addPlane(activeGroup, aqiPlaneSize, aqiPlaneSize, aqiMat, 21, [0, b.maxY - 0.0003, b.centerZ], { flat: true, name: 'fx_purifier_top_ring' });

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
          for (let s = 0; s <= 14; s++) {
            const frac = s / 14;
            const ang = baseAng + frac * Math.PI * 2.45;
            const rad = grilleR * (0.36 + 0.78 * Math.pow(frac, 0.85));
            pts.push(new THREE.Vector3(Math.cos(ang) * rad, frac * riseH, Math.sin(ang) * rad));
          }
          spiralMats.push(
            addRibbon(
              spiralHost,
              pts,
              0.02,
              52,
              { coreColor: eco.core, haloColor: eco.halo, opacity: 0.98, speed: 0.92, pulseFreq: 2.1, phase: i / helixCount, corePower: 7.2, haloFalloff: 4.6, baseVisibility: 0.52, intensity: 1.76 },
              20
            )
          );
        }

        const dustMat = addStardust(
          activeGroup,
          Array.from({ length: 26 }, (_, idx) => ({
            pos: [0, b.maxY + 0.004, b.centerZ] as Vec3Tuple,
            phase: idx / 26,
            size: 9.5 + (idx % 4) * 2.6,
            param: [grilleR * (0.68 + (idx % 3) * 0.2), riseH * 1.04, (idx * 2.39996) % (Math.PI * 2)] as Vec3Tuple,
          })),
          { coreColor: eco.core, haloColor: eco.halo, opacity: 0.94, sizeScale: 19, speed: 0.44, flowMode: 1, intensity: 1.56 },
          22
        );
        const allMats = [aqiMat, ...spiralMats, dustMat];

        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            syncCoreHalo(allMats, elapsed * (isBoost ? 1.45 : 1.0), isBoost ? cool : eco);
            aqiMat.uniforms.uOpacity.value = 0.88 + 0.1 * Math.sin(elapsed * 2.1);
            spiralHost.rotation.y = elapsed * (isBoost ? 0.52 : 0.32);
          },
        });
        break;
      }

      case 'range_hood': {
        // 3. 抽油烟机：柔羽化暖白灶台光幕 + 4 股向内收束上升吸气微流丝 + 进风激光条 + 上升微粒
        const coneH = 0.72;
        const curtainMat = createSoftVolumetricConeShaderMaterial({ colorA: warm.halo, colorB: warm.core, opacity: 0.24, shapeMode: 0, fresnelPower: 2.1, intensity: 1.22 });
        addMesh(activeGroup, new THREE.CylinderGeometry(b.w * 0.24, b.w * 0.54, coneH, 36, 1, true), curtainMat, 17, [0, b.minY - coneH * 0.5, b.centerZ + 0.04]);

        const poolMat = createSoftVolumetricConeShaderMaterial({ colorA: warm.halo, colorB: warm.core, opacity: 0.42, shapeMode: 2, falloff: 3.1, intensity: 1.24 });
        addPlane(activeGroup, b.w * 1.18, b.w * 1.18, poolMat, 16, [0, b.minY - coneH + 0.02, b.centerZ + 0.06], { flat: true });

        const streamMats: THREE.ShaderMaterial[] = [];
        for (let i = 0; i < 4; i++) {
          const u = (i / 3) * 2 - 1;
          const startX = u * b.w * 0.38;
          const endX = u * b.w * 0.12;
          const startZ = b.centerZ + 0.11;
          const endZ = b.centerZ + 0.02;
          streamMats.push(
            addRibbon(
              activeGroup,
              [
                new THREE.Vector3(startX, b.minY - coneH + 0.05, startZ),
                new THREE.Vector3(startX * 0.78, b.minY - coneH * 0.62, startZ * 0.85 + endZ * 0.15),
                new THREE.Vector3(endX * 1.35, b.minY - coneH * 0.25, endZ + 0.02),
                new THREE.Vector3(endX, b.minY - 0.01, endZ),
              ],
              0.019,
              36,
              { coreColor: warm.core, haloColor: warm.halo, opacity: 0.92, speed: 1.0 + (i % 2) * 0.16, pulseFreq: 2.3, phase: i * 0.25, corePower: 6.5, haloFalloff: 5.2, baseVisibility: 0.34, intensity: 1.42 },
              20
            )
          );
        }

        streamMats.push(
          addRibbon(
            activeGroup,
            [
              new THREE.Vector3(-b.w * 0.38, b.minY + 0.036, b.maxZ + 0.012),
              new THREE.Vector3(0, b.minY + 0.036, b.maxZ + 0.014),
              new THREE.Vector3(b.w * 0.38, b.minY + 0.036, b.maxZ + 0.012),
            ],
            0.012,
            20,
            { coreColor: warm.core, haloColor: warm.halo, opacity: 0.96, speed: 0.45, pulseFreq: 1.1, baseVisibility: 0.65, intensity: 1.5 },
            21
          )
        );

        const dustMat = addStardust(
          activeGroup,
          Array.from({ length: 18 }, (_, idx) => ({
            pos: [0, b.minY - coneH + 0.05, b.centerZ + 0.02] as Vec3Tuple,
            phase: idx / 18,
            size: 8.5 + (idx % 3) * 2.4,
            param: [(((idx % 6) / 5) * 2 - 1) * b.w * 0.36, coneH - 0.06, 0.09] as Vec3Tuple,
          })),
          { coreColor: warm.core, haloColor: warm.halo, opacity: 0.88, sizeScale: 24, speed: 0.56, flowMode: 4, intensity: 1.4 },
          21
        );
        const fastMats = [...streamMats, dustMat];

        animators.push({
          update(elapsed, _active, mode) {
            curtainMat.uniforms.uTime.value = elapsed;
            poolMat.uniforms.uTime.value = elapsed;
            syncTime(fastMats, elapsed * (mode === 'boost' ? 1.4 : 1.0));
          },
        });
        break;
      }

      case 'washer_dryer': {
        // 4. 洗烘一体机：精准对齐 washer_dryer.glb 滚筒门心 462.2mm (0.5438 * h)
        const drumY = b.minY + b.h * 0.5438;
        const drumR = Math.min(b.w, b.h) * 0.305;
        const doorZ = b.maxZ + 0.008;
        const hudSize = drumR * 2.12;

        const hudMat = createHoloHudRingShaderMaterial({
          coreColor: cool.core, haloColor: cool.halo, opacity: 0.96, radius1: 0.78, thickness1: 0.0062,
          radius2: 0.56, thickness2: 0.0056, tickCount: 0, rotSpeed1: 0, rotSpeed2: 3.15, sweepArc: 2.35, sweepFill: 0.06, expandMode: 0, intensity: 1.66,
        });
        addPlane(activeGroup, hudSize, hudSize, hudMat, 21, [0, drumY, doorZ], { name: 'fx_washer_outer_hud' });

        const innerHudMat = createHoloHudRingShaderMaterial({
          coreColor: cool.core, haloColor: 0x60a5fa, opacity: 0.88, radius1: 0.64, thickness1: 0.0058,
          radius2: 0, tickCount: 0, rotSpeed2: -4.1, sweepArc: 1.7, sweepFill: 0, expandMode: 0, intensity: 1.56,
        });
        addPlane(activeGroup, hudSize * 0.74, hudSize * 0.74, innerHudMat, 22, [0, drumY, doorZ + 0.004], { name: 'fx_washer_inner_hud' });

        const progMat = addRibbon(
          activeGroup,
          [
            new THREE.Vector3(-b.w * 0.34, b.maxY - 0.072, b.maxZ - 0.006),
            new THREE.Vector3(0, b.maxY - 0.072, b.maxZ - 0.003),
            new THREE.Vector3(b.w * 0.34, b.maxY - 0.072, b.maxZ - 0.006),
          ],
          0.01,
          24,
          { coreColor: cool.core, haloColor: cool.halo, opacity: 0.96, speed: 0.92, pulseFreq: 1.65, corePower: 7.0, haloFalloff: 5.5, baseVisibility: 0.54, intensity: 1.64 },
          22
        );
        const washerMats = [hudMat, innerHudMat, progMat];

        animators.push({
          update(elapsed, _active, mode) {
            syncTime(washerMats, elapsed * (mode === 'boost' ? 1.45 : 1.0));
          },
        });
        break;
      }

      case 'fridge': {
        // 5. 双开门冰箱：门缝发丝冰白激光线 + 柔羽化冷气门缝场 + 4 股下沉冷气微流丝 + 冰晶星尘
        const seamZ = b.maxZ + 0.013;
        const seamMat = addRibbon(
          activeGroup,
          [
            new THREE.Vector3(0, b.maxY - b.h * 0.12, seamZ),
            new THREE.Vector3(0, b.centerY, seamZ + 0.004),
            new THREE.Vector3(0, b.minY + b.h * 0.12, seamZ),
          ],
          0.013,
          32,
          { coreColor: cool.core, haloColor: cool.halo, opacity: 0.96, speed: 0.62, pulseFreq: 1.8, corePower: 6.4, haloFalloff: 4.8, baseVisibility: 0.52, intensity: 1.5 },
          21
        );

        const glowMat = createSoftVolumetricConeShaderMaterial({ colorA: cool.halo, colorB: cool.core, opacity: 0.2, shapeMode: 1, falloff: 3.8, intensity: 1.15 });
        addPlane(activeGroup, b.w * 0.52, b.h * 0.86, glowMat, 18, [0, b.centerY, seamZ - 0.003]);

        const chillMats: THREE.ShaderMaterial[] = [];
        for (let i = 0; i < 4; i++) {
          const side = i < 2 ? -1 : 1;
          const tier = i % 2;
          const x0 = side * (0.015 + tier * 0.03);
          const y0 = b.maxY - b.h * (0.24 + tier * 0.18);
          chillMats.push(
            addRibbon(
              activeGroup,
              [
                new THREE.Vector3(x0, y0, seamZ + 0.008),
                new THREE.Vector3(x0 + side * 0.08, y0 - b.h * 0.2, seamZ + 0.09),
                new THREE.Vector3(x0 + side * 0.17, y0 - b.h * 0.42, seamZ + 0.18),
                new THREE.Vector3(x0 + side * 0.24, b.minY + 0.06, seamZ + 0.26),
              ],
              0.018,
              36,
              { coreColor: cool.core, haloColor: cool.halo, opacity: 0.86, speed: 0.62 + tier * 0.1, pulseFreq: 2.0, phase: i * 0.25, corePower: 6.5, haloFalloff: 5.2, baseVisibility: 0.3, intensity: 1.38 },
              20
            )
          );
        }

        const dustMat = addStardust(
          activeGroup,
          Array.from({ length: 20 }, (_, idx) => ({
            pos: [((idx % 5) - 2) * 0.075, b.maxY - 0.28 - (idx % 4) * 0.14, seamZ + 0.035] as Vec3Tuple,
            phase: idx / 20,
            size: 8.5 + (idx % 3) * 2.5,
            param: [0.22, b.h * 0.56, 0.025] as Vec3Tuple,
          })),
          { coreColor: cool.core, haloColor: cool.halo, opacity: 0.88, sizeScale: 24, speed: 0.32, flowMode: 3, intensity: 1.42 },
          21
        );

        animators.push({
          update(elapsed, _active, mode) {
            const isBoost = mode === 'boost';
            const t = elapsed * (isBoost ? 1.48 : 1.0);
            seamMat.uniforms.uTime.value = t;
            seamMat.uniforms.uOpacity.value = isBoost ? 1.0 : 0.94;
            seamMat.uniforms.uIntensity.value = isBoost ? 1.72 : 1.5;
            glowMat.uniforms.uTime.value = t;
            glowMat.uniforms.uOpacity.value = isBoost ? 0.28 : 0.2;
            dustMat.uniforms.uTime.value = t;
            dustMat.uniforms.uOpacity.value = isBoost ? 0.98 : 0.88;
            for (const m of chillMats) {
              m.uniforms.uTime.value = t;
              m.uniforms.uOpacity.value = isBoost ? 0.96 : 0.86;
            }
          },
        });
        break;
      }

      case 'tv_media': {
        // 6. 电视影音：动态影院柔光自发光屏 + 墙背 Ambilight 溢彩
        const screenMat = createScreenLuminousShaderMaterial({ colorA: 0x3b82f6, colorB: 0x38bdf8, coreColor: 0xfde68a, opacity: 0.84, variant: 1, intensity: 1.24 });
        addPlane(activeGroup, b.w * 0.94, b.h * 0.89, screenMat, 20, [0, b.centerY, b.maxZ + 0.01]);

        const ambiMat = createSoftVolumetricConeShaderMaterial({ colorA: 0x60a5fa, colorB: 0x38d9ff, opacity: 0.48, shapeMode: 1, falloff: 2.55, intensity: 1.28 });
        addPlane(activeGroup, b.w * 1.56, b.h * 1.64, ambiMat, 16, [0, b.centerY, b.minZ + 0.008]);

        const colA = new THREE.Color(0x3b82f6);
        const colB = new THREE.Color(0x38d9ff);
        const colC = new THREE.Color(0xf59e0b);
        const tmpCol = new THREE.Color();

        animators.push({
          update(elapsed) {
            screenMat.uniforms.uTime.value = elapsed;
            ambiMat.uniforms.uTime.value = elapsed;
            tmpCol.copy(colA).lerp(colB, 0.5 + 0.5 * Math.sin(elapsed * 0.42)).lerp(colC, (0.5 + 0.5 * Math.cos(elapsed * 0.29)) * 0.28);
            ambiMat.uniforms.uColorA.value.copy(tmpCol);
            screenMat.uniforms.uColorA.value.copy(tmpCol);
          },
        });
        break;
      }

      case 'curtain': {
        // 7. 电动窗帘：导轨极细静音滑行微光点
        const railW = options.showcaseContext ? 1.4 : Math.max(b.w, 0.9);
        const railY = b.maxY + 0.02;
        const railZ = b.centerZ + 0.05;
        const railOpts = { coreColor: warm.core, haloColor: warm.halo, opacity: 0.42, speed: 0.58, pulseFreq: 1.4, corePower: 7.4, haloFalloff: 6.2, baseVisibility: 0.3, intensity: 1.18 };

        const leftRailMat = addRibbon(activeGroup, [new THREE.Vector3(0, railY, railZ), new THREE.Vector3(-railW * 0.25, railY, railZ), new THREE.Vector3(-railW * 0.5, railY, railZ)], 0.0085, 22, railOpts, 21);
        const rightRailMat = addRibbon(activeGroup, [new THREE.Vector3(0, railY, railZ), new THREE.Vector3(railW * 0.25, railY, railZ), new THREE.Vector3(railW * 0.5, railY, railZ)], 0.0085, 22, { ...railOpts, phase: 0.5 }, 21);

        const runnerGeo = trackGeo(buildStardustPointsGeometry([{ pos: [0, 0, 0], phase: 0, size: 17, param: [0, 0, 0] }]));
        const runnerMat = trackMat(createMicroStardustShaderMaterial({ coreColor: warm.core, haloColor: warm.halo, opacity: 0.96, sizeScale: 28, speed: 0.72, flowMode: 0, intensity: 1.56 }));
        const runnerL = disableRaycast(new THREE.Points(runnerGeo, runnerMat));
        const runnerR = disableRaycast(new THREE.Points(runnerGeo, runnerMat));
        runnerL.renderOrder = runnerR.renderOrder = 22;
        activeGroup.add(runnerL, runnerR);

        let leftWing: THREE.Mesh | null = null;
        let rightWing: THREE.Mesh | null = null;
        if (options.showcaseContext) {
          const drapeH = 1.05;
          const wingGeo = trackGeo(new THREE.BoxGeometry(railW * 0.46, drapeH, 0.04));
          const wingMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8a837b, roughness: 0.84, metalness: 0.02, transparent: true, opacity: 0.92 }));
          leftWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat));
          rightWing = disableRaycast(new THREE.Mesh(wingGeo, wingMat));
          leftWing.position.set(-railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          rightWing.position.set(railW * 0.25, b.maxY - drapeH * 0.5, b.centerZ + 0.02);
          activeGroup.add(leftWing, rightWing);
        }

        const curtainMats = [leftRailMat, rightRailMat, runnerMat];
        animators.push({
          update(elapsed) {
            syncTime(curtainMats, elapsed);
            const openFrac = 0.22 + 0.68 * (0.5 + 0.5 * Math.sin(elapsed * 0.72));
            const offset = railW * (0.1 + 0.36 * openFrac);
            runnerL.position.set(-offset, railY, railZ + 0.01);
            runnerR.position.set(offset, railY, railZ + 0.01);
            if (leftWing && rightWing) {
              const wingScale = 1 - openFrac * 0.72;
              leftWing.scale.x = rightWing.scale.x = wingScale;
              leftWing.position.x = -railW * 0.5 + railW * 0.46 * wingScale * 0.5;
              rightWing.position.x = railW * 0.5 - railW * 0.46 * wingScale * 0.5;
            }
          },
        });
        break;
      }

      case 'lock_door': {
        // 8. 智能门锁：单次触发开锁小动画（1.8s 播放后严格静止零循环）；门窗磁/门铃：极细传感光环
        if (asset.id.includes('lock')) {
          const UNLOCK_ANIM_DURATION_SEC = 1.8;
          const RESTING_DOOR_YAW_RAD = THREE.MathUtils.degToRad(58);
          const iconSize = Math.max(0.28, b.h * 0.88);
          const lockIconMat = createSmartLockIconShaderMaterial({
            lockedCoreColor: warm.core, lockedHaloColor: warm.halo, unlockedCoreColor: eco.core, unlockedHaloColor: eco.halo,
            opacity: 0.98, lineWidth: 0.016, intensity: 1.72,
          });
          const lockIconMesh = addPlane(activeGroup, iconSize, iconSize, lockIconMat, 23, [0, b.centerY + 0.02, b.maxZ + 0.055], { name: 'fx_smart_lock_icon' });

          const backHaloMat = createSoftVolumetricConeShaderMaterial({ colorA: warm.halo, colorB: warm.core, opacity: 0.22, shapeMode: 2, falloff: 3.4, intensity: 1.16 });
          addPlane(activeGroup, iconSize * 1.15, iconSize * 1.15, backHaloMat, 20, [0, b.centerY + 0.02, b.maxZ + 0.036], { name: 'fx_smart_lock_halo' });

          let doorPivot: THREE.Group | null = null;
          if (options.showcaseContext) {
            doorPivot = new THREE.Group();
            doorPivot.name = 'fx_smart_lock_door_pivot';
            doorPivot.position.set(-0.34, b.minY - 0.52, b.minZ - 0.02);
            doorPivot.rotation.y = RESTING_DOOR_YAW_RAD;
            addMesh(
              doorPivot,
              new THREE.BoxGeometry(0.68, 1.15, 0.045),
              new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.25, transparent: true, opacity: 0.72 }),
              0,
              [0.34, 0.575, 0]
            );
            activeGroup.add(doorPivot);
          }

          const lockedCol = new THREE.Color(warm.halo);
          const unlockedCol = new THREE.Color(eco.halo);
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
            if (doorPivot) doorPivot.rotation.y = RESTING_DOOR_YAW_RAD;
            lockIconMesh.userData.lockAnimState = { playing: false, shackleLift: 0, shackleAngle: 0, waveProgress: 0, waveOpacity: 0, unlockColorMix: 0 };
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
              const openRise = THREE.MathUtils.smoothstep(t, 0.02, 0.24) * (1 - THREE.MathUtils.smoothstep(t, 0.7, 0.96));
              const openSwing = THREE.MathUtils.smoothstep(t, 0.08, 0.28) * (1 - THREE.MathUtils.smoothstep(t, 0.68, 0.94));
              const unlockColorMix = THREE.MathUtils.smoothstep(t, 0.04, 0.22) * (1 - THREE.MathUtils.smoothstep(t, 0.72, 0.96));
              const waveT = Math.max(0, Math.min(1, (t - 0.16) / 0.44));
              const waveOpacity = waveT > 0 && waveT < 1 ? THREE.MathUtils.smoothstep(waveT, 0, 0.12) * Math.pow(1 - waveT, 1.5) : 0;
              const shackleAngle = openSwing * 0.44;

              lockIconMat.uniforms.uTime.value = elapsed;
              lockIconMat.uniforms.uShackleLift.value = openRise;
              lockIconMat.uniforms.uShackleAngle.value = shackleAngle;
              lockIconMat.uniforms.uUnlockColorMix.value = unlockColorMix;
              lockIconMat.uniforms.uWaveProgress.value = waveT;
              lockIconMat.uniforms.uWaveOpacity.value = waveOpacity;
              backHaloMat.uniforms.uTime.value = unlockAgeSec;
              backHaloMat.uniforms.uColorA.value.copy(tmpGlow.copy(lockedCol).lerp(unlockedCol, unlockColorMix));
              if (doorPivot) doorPivot.rotation.y = RESTING_DOOR_YAW_RAD + THREE.MathUtils.degToRad(10 * openRise);
              lockIconMesh.userData.lockAnimState = { playing: true, shackleLift: openRise, shackleAngle, waveProgress: waveT, waveOpacity, unlockColorMix };
              return true;
            },
          });
        } else {
          const ringMat = createHoloHudRingShaderMaterial({
            coreColor: eco.core, haloColor: eco.halo, opacity: 0.88, radius1: 0.65, thickness1: 0.012,
            sweepArc: 0, centerDot: 0.05, expandMode: 1, expandSpeed: 0.5, intensity: 1.46,
          });
          addPlane(activeGroup, 0.28, 0.28, ringMat, 21, [0, b.centerY, b.maxZ + 0.016]);
          const haloMat = createSoftVolumetricConeShaderMaterial({ colorA: eco.halo, colorB: eco.core, opacity: 0.24, shapeMode: 2, falloff: 3.4, intensity: 1.15 });
          addPlane(activeGroup, 0.24, 0.24, haloMat, 19, [0, b.centerY, b.maxZ + 0.008]);
          const mats = [ringMat, haloMat];
          animators.push({ update(elapsed) { syncTime(mats, elapsed); } });
        }
        break;
      }

      case 'smart_switch': {
        // 9. 智能开关：1/2/3/4 开按键边缘柔和暖白微光背光指示灯 + 墙面柔和微光
        const gangs = asset.id === 'switch_quad' ? 4 : asset.id === 'switch_triple' ? 3 : asset.id === 'switch_double' ? 2 : 1;
        const barW = Math.max(0.012, (b.w * 0.68) / gangs - 0.006);
        const switchMats: THREE.ShaderMaterial[] = [];
        for (let g = 0; g < gangs; g++) {
          const x = gangs === 1 ? 0 : (g / (gangs - 1) - 0.5) * (b.w * 0.6);
          const y = b.centerY + b.h * 0.14;
          switchMats.push(
            addRibbon(
              activeGroup,
              [new THREE.Vector3(x - barW * 0.5, y, b.maxZ + 0.008), new THREE.Vector3(x, y, b.maxZ + 0.009), new THREE.Vector3(x + barW * 0.5, y, b.maxZ + 0.008)],
              0.006,
              10,
              { coreColor: warm.core, haloColor: warm.halo, opacity: 0.94, speed: 0.25, pulseFreq: 0.6, phase: g * 0.25, corePower: 6.4, haloFalloff: 5.2, baseVisibility: 0.84, intensity: 1.46 },
              22
            )
          );
        }
        const backMat = createSoftVolumetricConeShaderMaterial({ colorA: warm.halo, colorB: warm.core, opacity: 0.22, shapeMode: 1, falloff: 3.6, intensity: 1.15 });
        addPlane(activeGroup, b.w * 1.48, b.h * 1.48, backMat, 19, [0, b.centerY, b.maxZ + 0.004]);
        switchMats.push(backMat);
        animators.push({ update(elapsed) { syncTime(switchMats, elapsed); } });
        break;
      }

      case 'smart_panel': {
        if (asset.id === 'smart_speaker') {
          // 10b. 智能音箱：7 根发光音频柱 EQ 律动条 + 轻盈同心声波细环
          const spR = Math.max(0.078, Math.min(b.w, b.d) * 0.54);
          const eqMat = createMusicEqBarsShaderMaterial({ coreColor: media.core, haloColor: cool.halo, peakColor: 0x818cf8, opacity: 0.98, tempo: 1.0, intensity: 1.72 });
          addMesh(activeGroup, buildMusicEqBarsGeometry(7, spR * 2.1, Math.max(0.16, spR * 1.95), 0.013, spR * 0.26), eqMat, 22, [0, b.maxY + 0.014, b.centerZ], 'fx_speaker_music_eq');

          const waveMat = createHoloHudRingShaderMaterial({
            coreColor: media.core, haloColor: cool.halo, opacity: 0.86, radius1: 0.72, thickness1: 0.0085,
            sweepArc: 0, rotSpeed2: 0, centerDot: 0, expandMode: 1, expandSpeed: 0.58, intensity: 1.54,
          });
          addPlane(activeGroup, spR * 4.4, spR * 4.4, waveMat, 21, [0, b.maxY + 0.012, b.centerZ], { flat: true, name: 'fx_speaker_soundwave' });

          animators.push({
            update(elapsed, _active, mode) {
              const t = elapsed * (mode === 'boost' ? 1.35 : 1.0);
              eqMat.uniforms.uTime.value = t;
              waveMat.uniforms.uTime.value = t;
              waveMat.uniforms.uOpacity.value = 0.76 * (0.8 + 0.2 * Math.sin(elapsed * 4.4));
            },
          });
        } else {
          // 10a. 智能中控屏（10"/4"/触控面板）：纯屏内玻璃自发光，严守物理边框内部
          const isTenInch = asset.id === 'smart_panel_10';
          const scrMat = createScreenLuminousShaderMaterial({ colorA: 0xc5e4ff, colorB: 0xffeccf, coreColor: 0xffffff, opacity: 0.9, variant: 0, intensity: 1.18 });
          addPlane(activeGroup, b.w * (isTenInch ? 0.84 : 0.78), b.h * (isTenInch ? 0.8 : 0.74), scrMat, 21, [0, b.centerY + b.h * (isTenInch ? 0.015 : 0.02), b.maxZ + 0.0044], { name: 'fx_panel_luminous_screen' });
          animators.push({ update(elapsed) { scrMat.uniforms.uTime.value = elapsed; } });
        }
        break;
      }

      case 'smart_bath': {
        if (asset.id === 'shower_set') {
          // 11a. 淋浴花洒：5 股垂直光丝水幕流线 + 柔羽化水雾光幕 + 下落微光星尘滴
          const mistH = Math.max(0.95, b.h * 0.78);
          const headY = b.maxY - 0.1;
          const headZ = b.centerZ + 0.18;
          const mistMat = createSoftVolumetricConeShaderMaterial({ colorA: cool.halo, colorB: cool.core, opacity: 0.16, shapeMode: 0, fresnelPower: 2.2, intensity: 1.2 });
          addMesh(activeGroup, new THREE.CylinderGeometry(0.095, 0.24, mistH, 32, 1, true), mistMat, 18, [0, headY - mistH * 0.5, headZ]);

          const showerMats: THREE.ShaderMaterial[] = [mistMat];
          const jetOffsets: Array<[number, number]> = [[0, 0], [-0.06, 0.04], [0.06, 0.04], [-0.055, -0.045], [0.055, -0.045]];
          jetOffsets.forEach(([ox, oz], idx) => {
            showerMats.push(
              addRibbon(
                activeGroup,
                [
                  new THREE.Vector3(ox * 0.7, headY, headZ + oz * 0.7),
                  new THREE.Vector3(ox * 1.15, headY - mistH * 0.35, headZ + oz * 1.15),
                  new THREE.Vector3(ox * 1.65, headY - mistH * 0.72, headZ + oz * 1.65),
                  new THREE.Vector3(ox * 2.0, headY - mistH, headZ + oz * 2.0),
                ],
                0.015,
                28,
                { coreColor: cool.core, haloColor: cool.halo, opacity: 0.92, speed: 1.55 + (idx % 3) * 0.15, pulseFreq: 3.1, phase: idx * 0.21, corePower: 6.8, haloFalloff: 5.4, baseVisibility: 0.32, intensity: 1.44 },
                20
              )
            );
          });

          showerMats.push(
            addStardust(
              activeGroup,
              Array.from({ length: 18 }, (_, idx) => {
                const a = (idx / 18) * Math.PI * 2;
                const r = 0.05 + (idx % 3) * 0.035;
                return { pos: [0, headY - 0.02, headZ] as Vec3Tuple, phase: idx / 18, size: 8.5 + (idx % 3) * 2.2, param: [Math.cos(a) * r, mistH, Math.sin(a) * r] as Vec3Tuple };
              }),
              { coreColor: cool.core, haloColor: cool.halo, opacity: 0.9, sizeScale: 24, speed: 0.78, flowMode: 5, intensity: 1.45 },
              21
            )
          );
          animators.push({ update(elapsed) { syncTime(showerMats, elapsed); } });
        } else {
          // 11b. 智能马桶：底座温暖起夜柔光夜灯 + 侧边指示点
          const glowSize = footprintR * 2.85;
          const poolMat = createSoftVolumetricConeShaderMaterial({ colorA: 0xffb354, colorB: 0xfff1d2, opacity: 0.58, shapeMode: 2, falloff: 2.75, intensity: 1.32 });
          addPlane(activeGroup, glowSize, glowSize, poolMat, 18, [0, b.minY + 0.012, b.centerZ + 0.04], { flat: true });

          const rimMat = createHoloHudRingShaderMaterial({
            coreColor: 0xfff3d8, haloColor: 0xffb354, opacity: 0.68, radius1: 0.66, thickness1: 0.042,
            radius2: 0, tickCount: 0, sweepArc: 0, sweepFill: 0, expandMode: 0, intensity: 1.26,
          });
          addPlane(activeGroup, glowSize * 0.86, glowSize * 0.86, rimMat, 19, [0, b.minY + 0.016, b.centerZ + 0.04], { flat: true });

          const dotMat = addStardust(
            activeGroup,
            [{ pos: [b.w * 0.34, b.minY + b.h * 0.56, b.centerZ + 0.06], phase: 0, size: 12, param: [0, 0, 0] }],
            { coreColor: warm.core, haloColor: warm.halo, opacity: 0.88, sizeScale: 22, speed: 0.65, flowMode: 0, intensity: 1.38 },
            22
          );
          const bathMats = [poolMat, rimMat, dotMat];
          animators.push({ update(elapsed) { syncTime(bathMats, elapsed); } });
        }
        break;
      }

      case 'network_sensor_light':
      default: {
        const isFixture = asset.id.includes('light') || asset.id.includes('lamp') || asset.id.includes('spotlight') || asset.id.includes('downlight');
        const isCamera = asset.id.includes('camera');
        const isWifiOrNet = asset.id.includes('wifi') || asset.id === 'smart_gateway' || asset.id === 'network_panel';

        if (isFixture) {
          // 12a. 智能灯具：纯真实灯光色温/彩光自发光灯口 + 柔羽化真实光束与地面光晕
          const coneH = 0.88;
          const topR = Math.max(0.045, Math.min(b.w, b.d) * 0.45);
          const coneMat = createSoftVolumetricConeShaderMaterial({ colorA: 0xff9e32, colorB: 0xffecc8, opacity: 0.38, shapeMode: 0, fresnelPower: 1.9, intensity: 1.48 });
          addMesh(activeGroup, new THREE.CylinderGeometry(topR, 0.46, coneH, 36, 1, true), coneMat, 17, [0, b.minY - coneH * 0.5, b.centerZ], 'fx_light_real_beam');

          const poolMat = createSoftVolumetricConeShaderMaterial({ colorA: 0xff9e32, colorB: 0xffecc8, opacity: 0.66, shapeMode: 2, falloff: 2.45, intensity: 1.44 });
          addPlane(activeGroup, 1.18, 1.18, poolMat, 16, [0, b.minY - coneH + 0.02, b.centerZ], { flat: true, name: 'fx_light_real_pool' });

          const mouthSize = Math.max(0.11, Math.min(b.w, b.d) * 1.18);
          const mouthMat = createSoftVolumetricConeShaderMaterial({ colorA: 0xffb85c, colorB: 0xfff6e5, opacity: 0.96, shapeMode: 2, falloff: 1.75, intensity: 1.88 });
          addPlane(activeGroup, mouthSize, mouthSize, mouthMat, 20, [0, b.minY + 0.005, b.centerZ], { flat: true, name: 'fx_light_real_aperture' });

          const lightStops = [
            [0xff9a2e, 0xffebc4], [0xffda94, 0xfff9ec], [0x8ed6ff, 0xedf8ff], [0xff7f66, 0xffe2d6], [0x5eead4, 0xe6fff9],
          ].map(([halo, core]) => ({ halo: new THREE.Color(halo), core: new THREE.Color(core) }));
          const curHalo = new THREE.Color();
          const curCore = new THREE.Color();
          const lightMats = [coneMat, poolMat, mouthMat];

          animators.push({
            update(elapsed, _active, mode) {
              if (options.showcaseContext) {
                const pos = (elapsed * 0.24) % lightStops.length;
                const idxA = Math.floor(pos);
                const idxB = (idxA + 1) % lightStops.length;
                const frac = pos - idxA;
                const s = frac * frac * (3 - 2 * frac);
                curHalo.copy(lightStops[idxA].halo).lerp(lightStops[idxB].halo, s);
                curCore.copy(lightStops[idxA].core).lerp(lightStops[idxB].core, s);
              } else {
                const stop = lightStops[mode === 'cool' ? 2 : mode === 'boost' ? 1 : 0];
                curHalo.copy(stop.halo);
                curCore.copy(stop.core);
              }
              for (const m of lightMats) {
                m.uniforms.uTime.value = elapsed;
                m.uniforms.uColorA.value.copy(curHalo);
                m.uniforms.uColorB.value.copy(curCore);
              }
            },
          });
        } else if (isCamera) {
          // 12b. 安防摄像头：镜头正前方扇形 FOV 区域扫描光幕 + 左右巡检摆动
          const tiltX = asset.mountType === 'ceiling' ? 0.58 : 0.24;
          const scanRange = options.showcaseContext ? 1.15 : 1.35;
          const scanWidth = scanRange * 1.32;
          const panPivot = new THREE.Group();
          panPivot.name = 'fx_camera_fov_pan_pivot';
          panPivot.position.set(0, b.centerY - b.h * 0.04, b.maxZ + 0.012);
          activeGroup.add(panPivot);

          const fovGeo = new THREE.PlaneGeometry(scanWidth, scanRange);
          fovGeo.rotateX(Math.PI / 2);
          fovGeo.translate(0, 0, scanRange * 0.5);
          const fovMat = createCameraFovScanShaderMaterial({ coreColor: eco.core, haloColor: eco.halo, opacity: 0.88, halfFov: 0.56, sweepSpeed: 1.25, veilOpacity: 0.16, intensity: 1.22 });
          const fovMesh = addMesh(panPivot, fovGeo, fovMat, 21, undefined, 'fx_camera_fov_sheet');
          fovMesh.rotation.x = tiltX;

          const vertFovGeo = new THREE.PlaneGeometry(scanWidth * 0.44, scanRange);
          vertFovGeo.rotateX(Math.PI / 2);
          vertFovGeo.rotateZ(Math.PI / 2);
          vertFovGeo.translate(0, 0, scanRange * 0.5);
          const vertFovMat = createCameraFovScanShaderMaterial({ coreColor: eco.core, haloColor: eco.halo, opacity: 0.22, halfFov: 0.28, sweepSpeed: 0.85, veilOpacity: 0.08, intensity: 1.05 });
          addMesh(panPivot, vertFovGeo, vertFovMat, 20).rotation.x = tiltX;

          const lensDotMat = addStardust(
            panPivot,
            [{ pos: [0, 0, 0.008], phase: 0, size: 12, param: [0, 0, 0] }],
            { coreColor: eco.core, haloColor: eco.halo, opacity: 0.95, sizeScale: 24, speed: 0.9, flowMode: 0, intensity: 1.54 },
            22
          );

          animators.push({
            update(elapsed, _active, mode) {
              const speedMult = mode === 'boost' ? 1.4 : 1.0;
              fovMat.uniforms.uTime.value = elapsed * speedMult;
              vertFovMat.uniforms.uTime.value = elapsed * speedMult;
              lensDotMat.uniforms.uTime.value = elapsed;
              panPivot.rotation.y = Math.sin(elapsed * 0.58 * speedMult) * 0.28;
            },
          });
        } else if (isWifiOrNet) {
          // 12c. 路由器 / AP：向外连续发射扩散的多层极细 Wi-Fi 信号弧形波纹
          const isCeilingMount = asset.mountType === 'ceiling';
          const isWallMount = asset.mountType === 'wall' && asset.id !== 'wifi_ac_router';
          const baseR = Math.max(0.16, footprintR * 1.05);
          const wifiOpt = deriveOpticalColors(spec.accentColor);
          const fanSize = baseR * 3.1;

          const fanMat = createWifiSignalArcShaderMaterial({
            coreColor: wifiOpt.core.getHex(), haloColor: wifiOpt.halo.getHex(), opacity: 0.96,
            fanMode: 1, halfAngle: 0.94, waveCount: 4, speed: 0.56, thickness: 0.011, intensity: 1.66,
          });
          const fanPos: Vec3Tuple = isCeilingMount
            ? [0, b.minY - fanSize * 0.42, b.centerZ]
            : isWallMount
              ? [0, b.centerY, b.maxZ + fanSize * 0.42]
              : [0, b.maxY + fanSize * 0.38, b.centerZ];
          const fanMesh = addPlane(activeGroup, fanSize, fanSize * 0.88, fanMat, 21, fanPos, { name: 'fx_wifi_signal_arcs' });
          if (isCeilingMount) fanMesh.rotation.z = Math.PI;
          else if (isWallMount) fanMesh.rotation.x = Math.PI / 2;

          const rippleMat = createWifiSignalArcShaderMaterial({
            coreColor: wifiOpt.core.getHex(), haloColor: wifiOpt.halo.getHex(), opacity: 0.88,
            fanMode: 0, waveCount: 3, speed: 0.48, thickness: 0.0095, intensity: 1.56,
          });
          addPlane(activeGroup, baseR * 4.5, baseR * 4.5, rippleMat, 20, [0, isCeilingMount ? b.minY - 0.014 : b.centerY, isWallMount ? b.maxZ + 0.02 : b.centerZ], { flat: true, name: 'fx_wifi_signal_ripples' });

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              const t = elapsed * (isBoost ? 1.48 : 1.0);
              fanMat.uniforms.uTime.value = t;
              fanMat.uniforms.uOpacity.value = isBoost ? 1.0 : 0.94;
              fanMat.uniforms.uIntensity.value = isBoost ? 1.88 : 1.66;
              rippleMat.uniforms.uTime.value = t;
              rippleMat.uniforms.uOpacity.value = isBoost ? 0.98 : 0.86;
              rippleMat.uniforms.uIntensity.value = isBoost ? 1.82 : 1.56;
            },
          });
        } else {
          // 12d. 其余安防/环境传感节点：克制极细传感微脉冲细环 + 中心柔和状态光点
          const isWallMount = asset.mountType === 'wall';
          const baseR = Math.max(0.13, footprintR * 0.9);
          const sensorOpt = deriveOpticalColors(spec.accentColor);

          const waveMat = createHoloHudRingShaderMaterial({
            coreColor: sensorOpt.core.getHex(), haloColor: sensorOpt.halo.getHex(), opacity: 0.9,
            radius1: 0.76, thickness1: 0.009, sweepArc: 0, rotSpeed2: 0, centerDot: 0.04, expandMode: 1, expandSpeed: 0.44, intensity: 1.52,
          });
          addPlane(activeGroup, baseR * 3.8, baseR * 3.8, waveMat, 20, [0, b.centerY, isWallMount ? b.maxZ + 0.022 : b.centerZ], { flat: !isWallMount });

          const glowMat = createSoftVolumetricConeShaderMaterial({ colorA: sensorOpt.halo.getHex(), colorB: sensorOpt.core.getHex(), opacity: 0.24, shapeMode: 2, falloff: 3.4, intensity: 1.16 });
          addPlane(activeGroup, baseR * 1.6, baseR * 1.6, glowMat, 19, [0, b.centerY, isWallMount ? b.maxZ + 0.012 : b.centerZ], { flat: !isWallMount });

          animators.push({
            update(elapsed, _active, mode) {
              const isBoost = mode === 'boost';
              const t = elapsed * (isBoost ? 1.45 : 1.0);
              waveMat.uniforms.uTime.value = t;
              waveMat.uniforms.uIntensity.value = isBoost ? 1.76 : 1.52;
              glowMat.uniforms.uTime.value = t;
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
    if (options.bounceTarget) {
      options.bounceTarget.scale.set(baseScale.x * factor, baseScale.y * factor, baseScale.z * factor);
    }
  };

  const setHovered = (next: boolean) => {
    hovered = next;
    if (!options.activeOnly) hoverGroup.visible = hovered;
  };

  const triggerClickPulse = (overrideColor?: number) => {
    for (const a of animators) a.onTriggerClick?.();
    if (options.activeOnly) return;
    pulseAge = 0;
    pulseGroup.visible = true;
    const pal = deriveOpticalColors(overrideColor ?? spec.accentColor);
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
    if (pulseFlashBrackets) pulseFlashBrackets.scale.setScalar(1.0);
  };

  const setActive = (next: boolean, opts?: { mode?: 'cool' | 'heat' | 'auto' | 'boost' }) => {
    const wasActive = active;
    active = next;
    if (opts?.mode) activeMode = opts.mode;
    activeGroup.visible = active;
    if (wasActive !== next) {
      for (const a of animators) a.onActiveChange?.(next, wasActive);
    }
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    let animating = false;

    if (hovered && !options.activeOnly) {
      animating = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 2.4);
      if (hoverBracketMat) hoverBracketMat.opacity = 0.72 + 0.24 * breath;
      if (hoverRadarMat) {
        hoverRadarMat.uniforms.uTime.value = safeElapsed;
        hoverRadarMat.uniforms.uOpacity.value = 0.84 + 0.14 * breath;
      }
    }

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
        if (pulseFlashBracketMat) pulseFlashBracketMat.opacity = Math.max(0, Math.pow(1 - t, 1.8) * 0.95);
        if (pulseFlashBrackets) pulseFlashBrackets.scale.setScalar(1 + t * 0.08);
        applyBounceScale(1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.026);
      }
    }

    if (active) {
      let slotAnimating = false;
      for (const a of animators) {
        if (a.update(safeElapsed, true, activeMode, safeDt) !== false) slotAnimating = true;
      }
      if (spec.animated !== false && slotAnimating) animating = true;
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

  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'scene_hover_highlight';
  hoverGroup.visible = false;

  const unitBracketsGeo = buildHoloCornerBracketsGeometry(1, 1, 1, 0.24);
  const hoverBracketMat = new THREE.LineBasicMaterial({
    color: OPTICAL_PALETTES.cool.core, transparent: true, opacity: 0.88, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const hoverOutline = disableRaycast(new THREE.LineSegments(unitBracketsGeo, hoverBracketMat));
  hoverOutline.renderOrder = 25;
  hoverGroup.add(hoverOutline);

  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);
  const hoverRadarMat = createHoloHudRingShaderMaterial({
    coreColor: OPTICAL_PALETTES.cool.core, haloColor: OPTICAL_PALETTES.cool.halo, opacity: 0.92,
    radius1: 0.84, thickness1: 0.009, radius2: 0.68, thickness2: 0.007, tickCount: 8, tickDuty: 0.36,
    rotSpeed1: -0.4, rotSpeed2: 2.2, sweepArc: 1.9, sweepFill: 0.11, expandMode: 0, intensity: 1.62,
  });
  const hoverRadar = disableRaycast(new THREE.Mesh(unitPlaneGeo, hoverRadarMat));
  hoverRadar.renderOrder = 23;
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
    hoverOutline.position.copy(tmpCenter);
    hoverOutline.scale.set(
      Math.max(0.12, tmpSize.x + Math.max(0.024, tmpSize.x * 0.06)),
      Math.max(0.12, tmpSize.y + Math.max(0.024, tmpSize.y * 0.06)),
      Math.max(0.12, tmpSize.z + Math.max(0.024, tmpSize.z * 0.06))
    );
    hoverBracketMat.color.copy(pal.core);

    const radiusM = Math.max(0.18, Math.min(0.86, Math.hypot(tmpSize.x, tmpSize.z) * 0.56));
    hoverRadar.position.set(tmpCenter.x, Math.max(0.04, tmpBox.min.y + 0.022), tmpCenter.z);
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
    const waveMat = createHoloHudRingShaderMaterial({
      coreColor: pal.core.getHex(), haloColor: pal.halo.getHex(), opacity: 0.98,
      thickness1: 0.0095, thickness2: 0.007, expandMode: 2, intensity: 1.72,
    });
    const waveMesh = disableRaycast(new THREE.Mesh(unitPlaneGeo, waveMat));
    waveMesh.position.set(tmpCenter.x, Math.max(0.045, tmpBox.min.y + 0.026), tmpCenter.z);
    waveMesh.scale.set(baseR * 4.4, 1, baseR * 4.4);
    waveMesh.renderOrder = 27;
    pulseGrp.add(waveMesh);

    const flashMat = new THREE.LineBasicMaterial({ color: pal.core, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending });
    const flashBrackets = disableRaycast(new THREE.LineSegments(unitBracketsGeo, flashMat));
    flashBrackets.position.copy(tmpCenter);
    const baseBracketScale = new THREE.Vector3(Math.max(0.12, tmpSize.x + 0.028), Math.max(0.12, tmpSize.y + 0.028), Math.max(0.12, tmpSize.z + 0.028));
    flashBrackets.scale.copy(baseBracketScale);
    flashBrackets.renderOrder = 28;
    pulseGrp.add(flashBrackets);
    root.add(pulseGrp);

    const canBounce = hostObj.userData?.selectableType === 'item' && !activePulses.some((p) => p.bounceTarget === hostObj);
    activePulses.push({
      group: pulseGrp, waveMat, flashBrackets, flashMat, baseBracketScale,
      bounceTarget: canBounce ? hostObj : null, origScale: hostObj.scale.clone(), age: 0, duration: 0.52,
    });
  };

  const cleanupPulse = (p: ActiveClickPulse) => {
    if (p.bounceTarget) p.bounceTarget.scale.copy(p.origScale);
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
      p.flashBrackets.scale.set(p.baseBracketScale.x * expand, p.baseBracketScale.y * expand, p.baseBracketScale.z * expand);
      if (p.bounceTarget) {
        const bounce = 1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.026;
        p.bounceTarget.scale.set(p.origScale.x * bounce, p.origScale.y * bounce, p.origScale.z * bounce);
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
  getSnapshot: () => Record<string, { assetId: string; active: boolean; activeLayerVisible: boolean; visible: boolean }>;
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
  built: BuiltThreeFloorPlan
): PoweredResidenceFxController {
  const root = new THREE.Group();
  root.name = 'powered_residence_asset_fx';

  const hitProxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const hitProxyGeos: THREE.BufferGeometry[] = [];
  const entries: Array<{ itemId: string; assetId: string; roomId: string; hostGroup: THREE.Group; rig: PoweredAssetFxRig }> = [];

  for (const resolved of compiled.resolvedItems) {
    if (!RESIDENCE_ENHANCED_ASSET_IDS.has(resolved.asset.id)) continue;
    const itemEntry = built.itemGroups.get(resolved.spec.id);
    if (!itemEntry) continue;

    const rig = createPoweredAssetFxRig(resolved.asset, resolved.size, { activeOnly: true });
    rig.root.position.copy(itemEntry.group.position);
    rig.root.rotation.copy(itemEntry.group.rotation);
    rig.root.userData = { itemId: resolved.spec.id, assetId: resolved.asset.id, roomId: resolved.spec.roomId ?? '' };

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
      rig.root.add(hitMesh);
    }

    root.add(rig.root);
    entries.push({ itemId: resolved.spec.id, assetId: resolved.asset.id, roomId: resolved.spec.roomId ?? '', hostGroup: itemEntry.group, rig });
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
      if (e.assetId === 'tv_wall') {
        isOn = Boolean(state.tvs.find((t) => t.itemId === e.itemId || t.roomId === e.roomId)?.on);
      } else if (e.assetId === 'ac_wall_indoor') {
        const ac = state.acs.find((a) => a.roomId === e.roomId);
        isOn = Boolean(ac?.on);
        mode = ac?.mode === 'heat' ? 'heat' : 'cool';
      } else if (e.assetId === 'smart_panel_10' || e.assetId === 'smart_panel_4' || e.assetId === 'smart_speaker') {
        isOn = state.activeScene !== 'away';
      } else {
        const app = state.appliances?.find((a) => a.itemId === e.itemId);
        isOn = Boolean(app?.on);
        mode = app?.mode === 'boost' ? 'boost' : 'auto';
      }

      e.rig.setActive(isOn, { mode });
      if (e.rig.update(dtSec, elapsedSec)) anyAnimated = true;
    }
    return anyAnimated;
  };

  const getSnapshot = () => {
    const out: Record<string, { assetId: string; active: boolean; activeLayerVisible: boolean; visible: boolean }> = {};
    for (const e of entries) {
      out[e.itemId] = {
        assetId: e.assetId,
        active: e.rig.getState().active,
        activeLayerVisible: Boolean(e.rig.root.getObjectByName('fx_active_layer')?.visible),
        visible: e.rig.root.visible,
      };
    }
    return out;
  };

  const dispose = () => {
    for (const e of entries) e.rig.dispose();
    for (const g of hitProxyGeos) g.dispose();
    hitProxyGeos.length = 0;
    hitProxyMat.dispose();
    entries.length = 0;
  };

  return { root, update, getSnapshot, dispose };
}
