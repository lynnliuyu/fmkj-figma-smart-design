import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { PEDESTAL_BOTTOM_Y, PEDESTAL_DECK_MARGIN_M } from './sandboxPedestal3D';
import type { PhysicalSolarLighting } from './solarLighting';

export type BackdropStyle = 'pure' | 'city' | 'garden';

export const BACKDROP_STYLES: ReadonlyArray<BackdropStyle> = ['pure', 'city', 'garden'];
export const BACKDROP_STYLE_STORAGE_KEY = 'eevee_home_backdrop_style';

export type BackdropTimeSlot = 'day' | 'sunset' | 'night';

export interface BackdropTimeWeights {
  day: number;
  sunset: number;
  night: number;
}

export interface GroundedPanoramaCalibration {
  /** 2:1 360° 全景水平方位角偏移（弧度），确保默认 3/4 主视角正对最出片核心地标 */
  yawOffsetRad: number;
  /** GroundedSkybox 平坦地坪解析映射的虚拟拍摄机位高度（米，基准 110㎡ 尺度） */
  virtualHeightM: number;
  /** 3/4 俯视视角下上半球天际线的垂直取景倍率（保持接近 1:1 自然建筑比例，平视时回归 1.0） */
  skyVerticalScale: number;
  /** 天际线起始采样仰角微调（弧度，用于精确贴合河岸/湖面并避开近景杂物） */
  skyBaseElevRad: number;
  /** 整体影调曝光系数，保证 3D 玻璃建筑稳居视觉绝对主角 */
  exposure: number;
  /** 天际线/高空额外压暗系数（避免夜景强泛光老建筑过曝抢戏） */
  skyExposure: number;
  /** 外围地面压暗系数（夜景适度压暗凸显 3D 室内暖光） */
  groundAttenuation: number;
  /** 夜景地面适度降饱和系数（0..1，避免泛黄路灯地面抢戏） */
  groundDesat: number;
}

export type SceneSurroundingsKind = 'none' | 'city_skyline' | 'villa_garden';

export interface SceneSurroundingsMetadata {
  kind: SceneSurroundingsKind;
  drawCallBudget: number;
  domeRadiusM: number;
  groundRadiusM: number;
  groundY: number;
  towerCount: number;
  treeCount: number;
  canopyClusterCount: number;
  hedgeCount: number;
  stoneWallCount: number;
  bollardCount: number;
  towerFootprintsM: ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; topY: number }>;
  gardenObstaclesM: ReadonlyArray<{
    kind: 'tree' | 'hedge' | 'wall' | 'bollard';
    x: number;
    z: number;
    halfW: number;
    halfD: number;
    height: number;
  }>;
}

export interface SceneSurroundingsUpdateParams {
  solar: PhysicalSolarLighting;
  solarHour?: number;
  backdropStyle?: BackdropStyle;
  theme: StudioTheme;
  weather: WeatherType;
  reveal: number;
  alpha: number;
  elapsedSec: number;
  centerX?: number;
  centerZ?: number;
  cameraPitchRad?: number;
}

export interface SceneSurroundingsController {
  root: THREE.Group;
  kind: SceneSurroundingsKind;
  metadata: SceneSurroundingsMetadata;
  update: (params: SceneSurroundingsUpdateParams) => void;
  dispose: () => void;
}

const VALID_BACKDROP_STYLES = new Set<string>(BACKDROP_STYLES);
const TWO_PI = Math.PI * 2;
/** 默认 3/4 主视角（azimuth ≈ 36°）背景正中对应的未偏移 u 值：atan2(-cos36°, -sin36°)/(2π)+0.5 ≈ 0.15 */
const DEFAULT_HERO_BG_RAW_U = 0.15;

const yawRadForTargetU = (targetU: number): number => (targetU - DEFAULT_HERO_BG_RAW_U) * TWO_PI;

export const PANORAMA_DOME_RADIUS_M = 118;
export const PANORAMA_GROUND_RADIUS_M = 28;
export const PANORAMA_GROUND_Y = PEDESTAL_BOTTOM_Y - 0.008;
export const GROUNDED_EYE_LEVEL_RADIUS_M = 104;

/**
 * 6 套 Poly Haven CC0 真拍 2560×1280 2:1 360° 全景球场景标定参数（Issue #657）：
 * - 平坦欧氏 GroundedSkybox 地面映射（0 鱼眼小星球弯曲）+ 水平笔直天际线无缝融合；
 * - 每张全景按实际地标水平坐标 `u` 精确计算 `yawOffsetRad`，保证默认 3/4 主视角正对最美天际线/湖景/晚霞/皓月。
 */
export const GROUNDED_PANORAMA_CALIBRATION: Readonly<
  Record<Exclude<BackdropStyle, 'pure'>, Readonly<Record<BackdropTimeSlot, GroundedPanoramaCalibration>>>
> = {
  city: {
    // canary_wharf：正对 One Canada Square 与现代弧形玻璃幕墙摩天大楼群 + 顶部蓝天留白（u≈0.31）+ 笔直花岗岩广场
    day: {
      yawOffsetRad: yawRadForTargetU(0.31),
      virtualHeightM: 4.8,
      skyVerticalScale: 1.95,
      skyBaseElevRad: 0.08,
      exposure: 0.96,
      skyExposure: 0.98,
      groundAttenuation: 0.96,
      groundDesat: 0.05,
    },
    // shanghai_riverside：现代跨河景观桥（左肩）+ 暖金落日长空（右肩，u≈0.52）+ 开阔滨江石材广场
    sunset: {
      yawOffsetRad: yawRadForTargetU(0.51),
      virtualHeightM: 4.6,
      skyVerticalScale: 1.55,
      skyBaseElevRad: 0.0,
      exposure: 0.95,
      skyExposure: 0.96,
      groundAttenuation: 0.88,
      groundDesat: 0.08,
    },
    // shanghai_bund：左肩完整东方明珠（u≈0.585）+ 右肩陆家嘴三件套（u≈0.655）对称构图（u≈0.625）+ 沉稳暗夜外滩广场
    night: {
      yawOffsetRad: yawRadForTargetU(0.625),
      virtualHeightM: 4.8,
      skyVerticalScale: 1.65,
      skyBaseElevRad: 0.025,
      exposure: 0.86,
      skyExposure: 0.76,
      groundAttenuation: 0.5,
      groundDesat: 0.34,
    },
  },
  garden: {
    // limpopo_golf_course：高尔夫庄园绿茵草坪 + 镜面静谧湖泊（u≈0.64）与远林云天晴昼
    day: {
      yawOffsetRad: yawRadForTargetU(0.64),
      virtualHeightM: 5.2,
      skyVerticalScale: 1.45,
      skyBaseElevRad: -0.09,
      exposure: 0.96,
      skyExposure: 0.98,
      groundAttenuation: 0.95,
      groundDesat: 0.04,
    },
    // sunset_fairway：私家庄园绿茵球道（H=5.8 隐藏近处标桩）+ 桃金紫霞落日长空与远池倒影（u≈0.63）
    sunset: {
      yawOffsetRad: yawRadForTargetU(0.63),
      virtualHeightM: 5.8,
      skyVerticalScale: 1.65,
      skyBaseElevRad: -0.02,
      exposure: 0.95,
      skyExposure: 0.96,
      groundAttenuation: 0.86,
      groundDesat: 0.06,
    },
    // moonlit_golf：完整皓月（u≈0.555, v≈0.723）落于左上开阔夜空 + 剪影大树与林间暖黄灯火（u≈0.62..0.78）+ 静谧月色草坪
    night: {
      yawOffsetRad: yawRadForTargetU(0.58),
      virtualHeightM: 5.2,
      skyVerticalScale: 3.65,
      skyBaseElevRad: 0.02,
      exposure: 0.84,
      skyExposure: 0.86,
      groundAttenuation: 0.56,
      groundDesat: 0.18,
    },
  },
};

export function parseBackdropStyle(raw: unknown, fallback: BackdropStyle = 'pure'): BackdropStyle {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (VALID_BACKDROP_STYLES.has(normalized)) {
      return normalized as BackdropStyle;
    }
  }
  return fallback;
}

/** 默认首页示范户型背景偏好：110㎡ 默认都市远景、180㎡ 独栋默认静谧园林、其他自定义项目保持纯净 */
export function defaultBackdropStyleForPlan(planId: string | undefined | null): BackdropStyle {
  if (planId === 'reference_residence_110') return 'city';
  if (planId === 'villa_garage_180') return 'garden';
  return 'pure';
}

export function resolveBackdropAssetUrl(
  style: Exclude<BackdropStyle, 'pure'>,
  slot: BackdropTimeSlot
): string {
  return `./backdrops/${style}-${slot}.webp`;
}

/**
 * 连续日照时段跨图融合权重（day + sunset + night = 1）：
 * - 08:30 ~ 16:00：纯日间清透全景球；
 * - 05:30 ~ 08:30（晨曦）与 16:00 ~ 19:30（黄昏）：柔和融入暖金暮色过渡全景球；
 * - 19:30 ~ 05:30（夜景）：静谧低饱和夜景全景球。
 */
export function computeBackdropTimeWeights(solarHour: number, theme?: StudioTheme): BackdropTimeWeights {
  const h = Number.isFinite(solarHour)
    ? ((solarHour % 24) + 24) % 24
    : theme === 'sunny'
      ? 11.2
      : theme === 'sunset'
        ? 17.6
        : 21.3;

  const dayIn = smoothstep(6.75, 8.5, h);
  const dayOut = 1 - smoothstep(15.8, 17.35, h);
  const dayRaw = clamp(dayIn * dayOut, 0, 1);

  const dawnPeak = smoothstep(5.0, 6.4, h) * (1 - smoothstep(6.7, 8.3, h));
  const duskPeak = smoothstep(15.8, 17.35, h) * (1 - smoothstep(17.9, 19.6, h));
  const sunsetRaw = clamp(Math.max(dawnPeak, duskPeak), 0, 1);

  const nightRaw = clamp(1 - dayRaw - sunsetRaw, 0, 1);
  const total = dayRaw + sunsetRaw + nightRaw;
  if (total <= 1e-5) {
    return { day: 0, sunset: 0, night: 1 };
  }
  return {
    day: dayRaw / total,
    sunset: sunsetRaw / total,
    night: nightRaw / total,
  };
}

/**
 * 计算 360° 全景穹顶的自适应水平线仰角（弧度）：
 * - 低仰角平视环绕（cameraPitch ≈ 0°）：地平线严格贴合真实水平面 0°；
 * - 黄金俯视轴测（cameraPitch ≈ -36.7°）：将水平笔直地平线优雅锚定在建筑肩后（~ -32.4°）。
 */
export function computeSurroundHorizonElevRad(cameraPitchRad: number): number {
  const safePitch = Number.isFinite(cameraPitchRad) ? clamp(cameraPitchRad, -1.35, 0.25) : -0.64;
  const pitchRatio = smoothstep(-0.06, -0.46, safePitch);
  return clamp(safePitch * 0.92 * pitchRatio, -0.59, 0);
}

/**
 * 纯函数：计算平坦 GroundedSkybox 接地投影在当前相机俯仰与建筑尺度下的有效参数。
 * - 平视/低角度环绕（cameraPitch >= -0.08 rad）：退化为标准 Three.js GroundedSkybox（地平线严格 0°，skyVerticalScale = 1.0）；
 * - 默认 3/4 俯视主视角（cameraPitch ≈ -0.64 rad）：建筑周边保持 100% 笔直平坦的石材广场/绿茵草坪接地，
 *   建筑肩后无缝衔接水平笔直的 360° 摩天大楼天际线 / 湖面树林 / 晚霞与皓月夜空（彻底消除小星球鱼眼弯曲）。
 */
export function computeGroundedProjectionParams(params: {
  cameraPitchRad: number;
  houseScale: number;
  baseVirtualHeightM: number;
  baseSkyVerticalScale: number;
  baseSkyBaseElevRad: number;
}): {
  virtualHeightM: number;
  horizonShiftRad: number;
  skyVerticalScale: number;
  skyBaseElevRad: number;
  horizonRadiusM: number;
  heroBlend: number;
} {
  const safePitch = Number.isFinite(params.cameraPitchRad) ? clamp(params.cameraPitchRad, -1.35, 0.25) : -0.64;
  const safeScale = Math.max(0.75, Number.isFinite(params.houseScale) ? params.houseScale : 1);
  const heroBlend = smoothstep(-0.08, -0.52, safePitch);
  const horizonShiftRad = computeSurroundHorizonElevRad(safePitch);
  const virtualHeightM = params.baseVirtualHeightM * safeScale;
  const skyVerticalScale = 1 + (params.baseSkyVerticalScale - 1) * heroBlend;
  const skyBaseElevRad = params.baseSkyBaseElevRad * heroBlend;
  const horizonRadiusM = GROUNDED_EYE_LEVEL_RADIUS_M;
  return { virtualHeightM, horizonShiftRad, skyVerticalScale, skyBaseElevRad, horizonRadiusM, heroBlend };
}

/** 保持兼容导出：按户型标识解析推荐环境类型 */
export function resolveSurroundingsKind(compiled: CompiledFloorPlan): SceneSurroundingsKind {
  const id = compiled.spec.meta.id;
  if (id === 'reference_residence_110') return 'city_skyline';
  if (id === 'villa_garage_180') return 'villa_garden';
  return 'none';
}

/**
 * 纯函数：统一计算 2D 态纯净隐退与 2D→3D 同步柔和浮现因子（0..1）：
 * - 纯 2D 模式或 `heroProgress < 0.16` 严格返回 0（100% 隐退，4K 蓝图绝对纯净）；
 * - 随 2D→3D 生长过程平滑浮现融入 3D 360° 接地实景球面环境。
 */
export function computeSurroundingsReveal(params: {
  isHeroScrub: boolean;
  heroProgress: number;
  activeViewMode: '2d' | '3d';
  isMorphRunning: boolean;
  morphDirection: 'to_3d' | 'to_2d';
  morphProgress: number;
}): number {
  if (params.isHeroScrub) {
    if (params.heroProgress < 0.16) return 0;
    return smoothstep(0.16, 0.56, params.heroProgress);
  }
  if (params.isMorphRunning) {
    if (params.morphDirection === 'to_2d') {
      return 1 - smoothstep(0.04, 0.42, params.morphProgress);
    }
    if (params.morphProgress < 0.16) return 0;
    return smoothstep(0.16, 0.58, params.morphProgress);
  }
  return params.activeViewMode === '2d' ? 0 : 1;
}

// ============================================================================
// Issue #657: 1-Draw-Call 标准平坦 GroundedSkybox 2:1 真 360° 全景球 + 水平笔直天际线着色器
// - 彻底废除旧 16:9 镜像拼接与小星球弧弯；直接使用 2560×1280 2:1 Poly Haven CC0 实拍全景球；
// - 下半幅：纯欧氏平坦地坪解析求交（y = PEDESTAL_BOTTOM_Y - 0.008），地砖/木栈道/草坪透视笔直、世界 XZ 1:1 锁定；
// - 上半幅：水平笔直、竖直挺拔的 360° 城市天际线 / 湖景树林 / 晚霞 / 皓月夜空，0 鱼眼弧弯、0 裁剪、0 Mipmap 接缝；
// - 精确矩形建筑底座接触阴影 AO + 夜景克制影调收敛，让 3D 玻璃房子稳居视觉绝对主角！
// ============================================================================
const SURROUND_GROUNDED_VERT = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SURROUND_GROUNDED_FRAG = /* glsl */ `
uniform sampler2D uPanoDay;
uniform sampler2D uPanoSunset;
uniform sampler2D uPanoNight;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uYawDay;
uniform float uYawSunset;
uniform float uYawNight;
uniform float uHasTexture;
uniform float uOpacity;
uniform float uGroundY;
uniform vec2 uCenterXZ;
uniform vec2 uPedestalHalfXZ;
uniform float uVirtualHeight;
uniform float uHorizonShift;
uniform float uSkyVerticalScale;
uniform float uSkyBaseElev;
uniform float uHeroBlend;
uniform float uExposure;
uniform float uSkyExposure;
uniform float uGroundAttenuation;
uniform float uGroundDesat;
uniform float uNightFactor;
uniform float uWeatherDim;
uniform float uSnowFactor;
uniform vec3 uZenithColor;
uniform vec3 uHorizonMistColor;
uniform vec3 uGroundColor;

varying vec3 vWorldPos;

const float PI = 3.14159265359;
const float HALF_PI = 1.57079632679;
const float TWO_PI = 6.28318530718;

/**
 * 标准 2:1 等距柱状投影无接缝采样：
 * 对正负 X 半空间分别计算连续 atan，消除 WebGL Mipmap 在 u=0/1 接缝处的 dFdx 跳变裂纹。
 */
vec3 sampleEquirectSeamless(sampler2D tex, vec2 dirXZ, float elev, float yawOffset) {
  float c = cos(yawOffset);
  float s = sin(yawOffset);
  vec2 rd = vec2(dirXZ.x * c - dirXZ.y * s, dirXZ.x * s + dirXZ.y * c);
  float v = clamp(elev / PI + 0.5, 0.002, 0.998);
  float uPos = atan(rd.y, rd.x) / TWO_PI + 0.5;
  float uNeg = atan(-rd.y, -rd.x) / TWO_PI + 1.0;
  vec3 cPos = texture2D(tex, vec2(uPos, v)).rgb;
  vec3 cNeg = texture2D(tex, vec2(uNeg, v)).rgb;
  return rd.x >= 0.0 ? cPos : cNeg;
}

vec3 sampleBlendedPanorama(vec2 dirXZ, float elev) {
  vec3 col = vec3(0.0);
  if (uDayWeight > 0.002) {
    col += sampleEquirectSeamless(uPanoDay, dirXZ, elev, uYawDay) * uDayWeight;
  }
  if (uSunsetWeight > 0.002) {
    col += sampleEquirectSeamless(uPanoSunset, dirXZ, elev, uYawSunset) * uSunsetWeight;
  }
  if (uNightWeight > 0.002) {
    col += sampleEquirectSeamless(uPanoNight, dirXZ, elev, uYawNight) * uNightWeight;
  }
  return col;
}

void main() {
  if (uOpacity <= 0.004) discard;

  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float rayElev = asin(clamp(viewDir.y, -1.0, 1.0));
  vec2 rayXZ = normalize(viewDir.xz + vec2(1e-6, 0.0));

  // 1. 纯平坦 GroundedSkybox 解析地坪求交（y = PEDESTAL_BOTTOM_Y - 0.008）
  vec2 floorXZ = rayXZ;
  float floorElev = -0.002;
  float boxDist = 999.0;
  float hitGround = 0.0;
  if (viewDir.y < -0.0005) {
    float tPlane = (uGroundY - cameraPosition.y) / viewDir.y;
    if (tPlane > 0.0) {
      vec3 hitPos = cameraPosition + viewDir * tPlane;
      vec2 localXZ = hitPos.xz - uCenterXZ;
      float r = length(localXZ);
      floorXZ = r > 1e-4 ? (localXZ / r) : rayXZ;
      // 标准平坦 GroundedSkybox：elev = atan(-H, r)，地砖/栈道/草坪直线严格笔直无鱼眼弯曲
      floorElev = atan(-max(uVirtualHeight, 1.5), max(r, 0.001));
      vec2 q = abs(localXZ) - uPedestalHalfXZ;
      boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      hitGround = 1.0;
    }
  }

  // 2. 水平笔直天际线 + 上半球 360° 全景（与 viewDir 锁定，塔楼/湖岸/晚霞/皓月绝对横平竖直、不拉伸不拖尾）
  float relSkyElev = rayElev - uHorizonShift;
  float skyElev = clamp(uSkyBaseElev + relSkyElev * uSkyVerticalScale, -HALF_PI + 0.01, HALF_PI - 0.004);

  // 窄带柔景深空气过渡（仅在建筑肩后极窄带内从平坦广场/草坪过渡至水平天际线，0 拉伸、0 竖向拖尾、0 鱼眼弧弯）
  float transHalf = mix(0.012, 0.048, uHeroBlend);
  float skyMask = hitGround < 0.5 ? 1.0 : smoothstep(-transHalf, transHalf * 0.55, relSkyElev);
  float groundMask = 1.0 - skyMask;

  vec3 col;
  if (uHasTexture > 0.5) {
    vec3 floorCol = skyMask < 0.998 ? sampleBlendedPanorama(floorXZ, floorElev) : vec3(0.0);
    vec3 skyCol = skyMask > 0.002 ? sampleBlendedPanorama(rayXZ, skyElev) : vec3(0.0);

    // 夜景/建筑摄影克制调校：对地面适度降饱和并收敛外围亮度，夜景高光天际线微收敛防泛黄抢戏
    if (uGroundDesat > 0.005 && skyMask < 0.998) {
      float lum = dot(floorCol, vec3(0.2126, 0.7152, 0.0722));
      floorCol = mix(floorCol, vec3(lum), uGroundDesat);
    }
    floorCol *= uGroundAttenuation;
    skyCol *= uSkyExposure;

    col = mix(floorCol, skyCol, skyMask);

    // 极轻远景空气透视微带（仅在 3/4 俯视的地面-天际线交界处轻柔融合，绝不糊化上方天际线与脚下广场）
    float seamRibbon = sin(clamp(skyMask, 0.0, 1.0) * PI) * uHeroBlend;
    col = mix(col, uHorizonMistColor, seamRibbon * mix(0.14, 0.22, uNightFactor));
  } else {
    vec3 fallbackUpper = mix(uHorizonMistColor, uZenithColor, smoothstep(0.0, 0.55, skyElev));
    col = mix(uGroundColor, fallbackUpper, skyMask);
  }

  col *= uExposure * uWeatherDim;

  // 3. 雪天极克制微霜质感（晴天 uSnowFactor = 0 零雾化）
  if (uSnowFactor > 0.005 && groundMask > 0.005) {
    col = mix(col, vec3(0.68, 0.74, 0.82) * mix(1.0, 0.22, uNightFactor), uSnowFactor * groundMask * 0.24);
  }

  // 4. 精确矩形建筑台座接触阴影 AO + 夜晚微弱暖金建筑溢光（让房子稳稳“坐”在真实石材广场/绿茵草坪上）
  if (groundMask > 0.01 && boxDist < 90.0) {
    float dEdge = max(boxDist, 0.0);
    float aoStrength = mix(0.34, 0.46, uNightFactor);
    float contactAo = 1.0 - aoStrength * exp(-dEdge / 1.35);
    float underPedestal = 1.0 - smoothstep(-0.35, 0.12, boxDist);
    float aoFactor = mix(1.0, mix(contactAo, 0.45, underPedestal * 0.68), groundMask);
    col *= aoFactor;

    if (uNightFactor > 0.05) {
      float warmSpill = exp(-dEdge / 2.6) * smoothstep(-0.1, 0.35, boxDist) * groundMask;
      col += vec3(0.045, 0.032, 0.019) * warmSpill * uNightFactor;
    }
  }

  // 5. 极微 1/255 抖动消除暗部天空色带
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

interface SurroundPalette {
  groundDay: THREE.Color;
  groundSunset: THREE.Color;
  groundNight: THREE.Color;
  mistDay: THREE.Color;
  mistSunset: THREE.Color;
  mistNight: THREE.Color;
}

const SURROUND_PALETTES: Record<Exclude<BackdropStyle, 'pure'>, SurroundPalette> = {
  city: {
    groundDay: new THREE.Color(0xc5cbd2),
    groundSunset: new THREE.Color(0x524844),
    groundNight: new THREE.Color(0x0f141c),
    mistDay: new THREE.Color(0xd2dde8),
    mistSunset: new THREE.Color(0x9a806c),
    mistNight: new THREE.Color(0x161d2b),
  },
  garden: {
    groundDay: new THREE.Color(0x6e8554),
    groundSunset: new THREE.Color(0x3a422b),
    groundNight: new THREE.Color(0x101811),
    mistDay: new THREE.Color(0x9cb4a8),
    mistSunset: new THREE.Color(0x7a6652),
    mistNight: new THREE.Color(0x141d19),
  },
};

function createFallbackTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Issue #657：单 Draw Call 标准平坦 `GroundedSkybox` 2:1 真 360° 全景球 + 水平笔直天际线投影。
 * - 使用 6 套 Poly Haven CC0 2560×1280 实拍等距柱状全景球（城市：金丝雀码头/上海滨江/外滩陆家嘴；园林：高尔夫庄园湖景/晚霞草坪/皓月庄园）；
 * - 镜头围绕房子 360° 拖拽旋转或俯仰时，天空、笔直天际线与脚下真实石材广场/绿茵草坪 100% 物理视差同步转动；
 * - 零 3D 假树、零悬空假楼、零鱼眼小星球弯曲、2D 蓝图态自动隐退、`pure` 模式 0 Draw Calls。
 */
export function createSceneSurroundings(
  compiled: CompiledFloorPlan,
  options?: { onTextureReady?: () => void }
): SceneSurroundingsController {
  const kind = resolveSurroundingsKind(compiled);
  const root = new THREE.Group();
  root.name = `scene_surroundings_${kind}`;
  root.visible = false;

  const defaultCx = mm(compiled.boundsMm.centerX);
  const defaultCz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width);
  const houseD = mm(compiled.boundsMm.depth);
  const houseSpan = Math.max(houseW, houseD);
  const innerRadius = Math.max(6.8, houseSpan * 0.56);
  const houseScale = innerRadius / 6.8;
  const pedestalHalfW = (houseW + PEDESTAL_DECK_MARGIN_M) * 0.5;
  const pedestalHalfD = (houseD + PEDESTAL_DECK_MARGIN_M) * 0.5;

  const fallbackTex = createFallbackTexture();
  const textureCache = new Map<string, THREE.Texture>();
  const loadingKeys = new Set<string>();
  const loader =
    typeof document !== 'undefined' && typeof Image !== 'undefined' ? new THREE.TextureLoader() : null;

  let disposed = false;

  const domeGeo = new THREE.SphereGeometry(PANORAMA_DOME_RADIUS_M, 64, 32);
  const initCal = GROUNDED_PANORAMA_CALIBRATION.city;
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: SURROUND_GROUNDED_VERT,
    fragmentShader: SURROUND_GROUNDED_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uPanoDay: { value: fallbackTex },
      uPanoSunset: { value: fallbackTex },
      uPanoNight: { value: fallbackTex },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uYawDay: { value: initCal.day.yawOffsetRad },
      uYawSunset: { value: initCal.sunset.yawOffsetRad },
      uYawNight: { value: initCal.night.yawOffsetRad },
      uHasTexture: { value: 0 },
      uOpacity: { value: 0 },
      uGroundY: { value: PANORAMA_GROUND_Y },
      uCenterXZ: { value: new THREE.Vector2(defaultCx, defaultCz) },
      uPedestalHalfXZ: { value: new THREE.Vector2(pedestalHalfW, pedestalHalfD) },
      uVirtualHeight: { value: initCal.night.virtualHeightM * houseScale },
      uHorizonShift: { value: -0.56 },
      uSkyVerticalScale: { value: initCal.night.skyVerticalScale },
      uSkyBaseElev: { value: initCal.night.skyBaseElevRad },
      uHeroBlend: { value: 1 },
      uExposure: { value: initCal.night.exposure },
      uSkyExposure: { value: initCal.night.skyExposure },
      uGroundAttenuation: { value: initCal.night.groundAttenuation },
      uGroundDesat: { value: initCal.night.groundDesat },
      uNightFactor: { value: 1 },
      uWeatherDim: { value: 1 },
      uSnowFactor: { value: 0 },
      uZenithColor: { value: new THREE.Color(0x060910) },
      uHorizonMistColor: { value: new THREE.Color(0x161d2b) },
      uGroundColor: { value: new THREE.Color(0x0f141c) },
    },
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'surround_panorama_dome_360';
  domeMesh.renderOrder = -95;
  domeMesh.frustumCulled = false;
  domeMesh.raycast = () => {};
  root.add(domeMesh);

  const scratchGround = new THREE.Color();
  const scratchMist = new THREE.Color();
  let initialized = false;

  const ensureStyleTextures = (style: Exclude<BackdropStyle, 'pure'>, weights: BackdropTimeWeights) => {
    const slots: BackdropTimeSlot[] = ['day', 'sunset', 'night'];
    for (const slot of slots) {
      const key = `${style}:${slot}`;
      if (textureCache.has(key) || !loader || loadingKeys.has(key)) continue;
      loadingKeys.add(key);
      const url = resolveBackdropAssetUrl(style, slot);
      loader.load(
        url,
        (tex) => {
          loadingKeys.delete(key);
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = 8;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          textureCache.set(key, tex);
          options?.onTextureReady?.();
        },
        undefined,
        () => {
          loadingKeys.delete(key);
        }
      );
    }

    const dayTex = textureCache.get(`${style}:day`);
    const sunsetTex = textureCache.get(`${style}:sunset`);
    const nightTex = textureCache.get(`${style}:night`);
    const dominantReady =
      (weights.night >= 0.5 && Boolean(nightTex)) ||
      (weights.sunset >= 0.45 && Boolean(sunsetTex)) ||
      (weights.day >= 0.45 && Boolean(dayTex)) ||
      Boolean(dayTex && sunsetTex && nightTex);
    if (dominantReady) {
      domeMat.uniforms.uPanoDay.value = dayTex ?? sunsetTex ?? nightTex ?? fallbackTex;
      domeMat.uniforms.uPanoSunset.value = sunsetTex ?? dayTex ?? nightTex ?? fallbackTex;
      domeMat.uniforms.uPanoNight.value = nightTex ?? sunsetTex ?? dayTex ?? fallbackTex;
      domeMat.uniforms.uHasTexture.value = 1;
    } else {
      domeMat.uniforms.uHasTexture.value = 0;
    }
  };

  const metadata: SceneSurroundingsMetadata = {
    kind,
    drawCallBudget: 1,
    domeRadiusM: PANORAMA_DOME_RADIUS_M,
    groundRadiusM: PANORAMA_GROUND_RADIUS_M,
    groundY: PANORAMA_GROUND_Y,
    towerCount: 0,
    treeCount: 0,
    canopyClusterCount: 0,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: 0,
    towerFootprintsM: [],
    gardenObstaclesM: [],
  };

  const update: SceneSurroundingsController['update'] = (params) => {
    if (disposed) return;
    const style = params.backdropStyle ?? defaultBackdropStyleForPlan(compiled.spec.meta.id);
    const safeReveal = style === 'pure' ? 0 : clamp(params.reveal, 0, 1);
    const visible = safeReveal > 0.005;
    root.visible = visible;
    domeMesh.visible = visible;
    domeMat.uniforms.uOpacity.value = safeReveal;
    if (!visible || style === 'pure') return;

    const cx = params.centerX ?? defaultCx;
    const cz = params.centerZ ?? defaultCz;
    domeMesh.position.set(cx, PANORAMA_GROUND_Y, cz);
    (domeMat.uniforms.uCenterXZ.value as THREE.Vector2).set(cx, cz);

    const weights = computeBackdropTimeWeights(
      params.solarHour ?? (params.theme === 'sunny' ? 11.2 : params.theme === 'sunset' ? 17.6 : 21.3),
      params.theme
    );
    ensureStyleTextures(style, weights);

    const cal = GROUNDED_PANORAMA_CALIBRATION[style];
    domeMat.uniforms.uYawDay.value = cal.day.yawOffsetRad;
    domeMat.uniforms.uYawSunset.value = cal.sunset.yawOffsetRad;
    domeMat.uniforms.uYawNight.value = cal.night.yawOffsetRad;

    const baseVirtualHeightM =
      cal.day.virtualHeightM * weights.day +
      cal.sunset.virtualHeightM * weights.sunset +
      cal.night.virtualHeightM * weights.night;
    const baseSkyVerticalScale =
      cal.day.skyVerticalScale * weights.day +
      cal.sunset.skyVerticalScale * weights.sunset +
      cal.night.skyVerticalScale * weights.night;
    const baseSkyBaseElevRad =
      cal.day.skyBaseElevRad * weights.day +
      cal.sunset.skyBaseElevRad * weights.sunset +
      cal.night.skyBaseElevRad * weights.night;
    const targetExposure =
      cal.day.exposure * weights.day +
      cal.sunset.exposure * weights.sunset +
      cal.night.exposure * weights.night;
    const targetSkyExposure =
      cal.day.skyExposure * weights.day +
      cal.sunset.skyExposure * weights.sunset +
      cal.night.skyExposure * weights.night;
    const targetGroundAtten =
      cal.day.groundAttenuation * weights.day +
      cal.sunset.groundAttenuation * weights.sunset +
      cal.night.groundAttenuation * weights.night;
    const targetGroundDesat =
      cal.day.groundDesat * weights.day +
      cal.sunset.groundDesat * weights.sunset +
      cal.night.groundDesat * weights.night;

    const proj = computeGroundedProjectionParams({
      cameraPitchRad: params.cameraPitchRad ?? -0.64,
      houseScale,
      baseVirtualHeightM,
      baseSkyVerticalScale,
      baseSkyBaseElevRad,
    });

    const palette = SURROUND_PALETTES[style];
    scratchGround.setRGB(
      palette.groundDay.r * weights.day +
        palette.groundSunset.r * weights.sunset +
        palette.groundNight.r * weights.night,
      palette.groundDay.g * weights.day +
        palette.groundSunset.g * weights.sunset +
        palette.groundNight.g * weights.night,
      palette.groundDay.b * weights.day +
        palette.groundSunset.b * weights.sunset +
        palette.groundNight.b * weights.night
    );

    scratchMist.setRGB(
      palette.mistDay.r * weights.day +
        palette.mistSunset.r * weights.sunset +
        palette.mistNight.r * weights.night,
      palette.mistDay.g * weights.day +
        palette.mistSunset.g * weights.sunset +
        palette.mistNight.g * weights.night,
      palette.mistDay.b * weights.day +
        palette.mistSunset.b * weights.sunset +
        palette.mistNight.b * weights.night
    );

    const targetNight = params.solar.isNightLunar
      ? 1
      : smoothstep(0.84, 0.98, params.solar.indoorWarmBalance);
    const targetWeatherDim =
      params.weather === 'rain' ? 0.84 : params.weather === 'cloudy' ? 0.92 : params.weather === 'snow' ? 0.94 : 1.0;
    const targetSnow = params.weather === 'snow' ? 1 : 0;

    const a = !initialized || params.alpha >= 1 ? 1 : clamp(params.alpha, 0, 1);
    initialized = true;

    domeMat.uniforms.uDayWeight.value = weights.day;
    domeMat.uniforms.uSunsetWeight.value = weights.sunset;
    domeMat.uniforms.uNightWeight.value = weights.night;

    if (a >= 1) {
      domeMat.uniforms.uVirtualHeight.value = proj.virtualHeightM;
      domeMat.uniforms.uHorizonShift.value = proj.horizonShiftRad;
      domeMat.uniforms.uSkyVerticalScale.value = proj.skyVerticalScale;
      domeMat.uniforms.uSkyBaseElev.value = proj.skyBaseElevRad;
      domeMat.uniforms.uHeroBlend.value = proj.heroBlend;
      domeMat.uniforms.uExposure.value = targetExposure;
      domeMat.uniforms.uSkyExposure.value = targetSkyExposure;
      domeMat.uniforms.uGroundAttenuation.value = targetGroundAtten;
      domeMat.uniforms.uGroundDesat.value = targetGroundDesat;
      domeMat.uniforms.uNightFactor.value = targetNight;
      domeMat.uniforms.uWeatherDim.value = targetWeatherDim;
      domeMat.uniforms.uSnowFactor.value = targetSnow;
      domeMat.uniforms.uZenithColor.value.copy(params.solar.backdropZenithColor);
      domeMat.uniforms.uHorizonMistColor.value.copy(scratchMist);
      domeMat.uniforms.uGroundColor.value.copy(scratchGround);
    } else {
      domeMat.uniforms.uVirtualHeight.value += (proj.virtualHeightM - domeMat.uniforms.uVirtualHeight.value) * a;
      domeMat.uniforms.uHorizonShift.value += (proj.horizonShiftRad - domeMat.uniforms.uHorizonShift.value) * a;
      domeMat.uniforms.uSkyVerticalScale.value +=
        (proj.skyVerticalScale - domeMat.uniforms.uSkyVerticalScale.value) * a;
      domeMat.uniforms.uSkyBaseElev.value += (proj.skyBaseElevRad - domeMat.uniforms.uSkyBaseElev.value) * a;
      domeMat.uniforms.uHeroBlend.value += (proj.heroBlend - domeMat.uniforms.uHeroBlend.value) * a;
      domeMat.uniforms.uExposure.value += (targetExposure - domeMat.uniforms.uExposure.value) * a;
      domeMat.uniforms.uSkyExposure.value += (targetSkyExposure - domeMat.uniforms.uSkyExposure.value) * a;
      domeMat.uniforms.uGroundAttenuation.value +=
        (targetGroundAtten - domeMat.uniforms.uGroundAttenuation.value) * a;
      domeMat.uniforms.uGroundDesat.value += (targetGroundDesat - domeMat.uniforms.uGroundDesat.value) * a;
      domeMat.uniforms.uNightFactor.value += (targetNight - domeMat.uniforms.uNightFactor.value) * a;
      domeMat.uniforms.uWeatherDim.value += (targetWeatherDim - domeMat.uniforms.uWeatherDim.value) * a;
      domeMat.uniforms.uSnowFactor.value += (targetSnow - domeMat.uniforms.uSnowFactor.value) * a;
      domeMat.uniforms.uZenithColor.value.lerp(params.solar.backdropZenithColor, a);
      domeMat.uniforms.uHorizonMistColor.value.lerp(scratchMist, a);
      domeMat.uniforms.uGroundColor.value.lerp(scratchGround, a);
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    root.clear();
    domeGeo.dispose();
    domeMat.dispose();
    fallbackTex.dispose();
    for (const tex of textureCache.values()) {
      tex.dispose();
    }
    textureCache.clear();
    loadingKeys.clear();
  };

  return { root, kind, metadata, update, dispose };
}
