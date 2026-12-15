import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { CLIENT_STANDBY_PLAN_ID } from '../viewer/client3dBootPolicy';
import { CYCLORAMA_SKY_GLSL } from './atmosphereBackdrop3D';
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

export type SceneSurroundingsKind = 'none' | 'city_skyline' | 'villa_garden';

/**
 * 全项目自适应建筑电子沙盘地坪包围盒参数（基于任意户型的实际 `boundsMm` 与 `PEDESTAL_BOTTOM_Y` 计算）。
 */
export interface DioramaBounds {
  centerX: number;
  centerZ: number;
  houseWidthM: number;
  houseDepthM: number;
  pedestalWidthM: number;
  pedestalDepthM: number;
  pedestalHalfW: number;
  pedestalHalfD: number;
  /** max(pedestalWidthM, pedestalDepthM) */
  pedestalSpanM: number;
  /** 外扩至 max(pedestalW, pedestalD) × 3.2 的自适应沙盘地坪半径（米），兼容 40㎡ ~ 800㎡ 任意户型 */
  scaleRadiusM: number;
  /** 紧贴底座四周的庭院/石材广场环带宽度（米，随户型尺度柔和自适应） */
  courtyardWidthM: number;
  /** 包裹天空穹顶半径（>= 140m 且 >= scaleRadiusM * 2.4，杜绝超大户型拉远裁剪） */
  domeRadiusM: number;
  /** 地坪标高（严格齐平 PEDESTAL_BOTTOM_Y - 0.008m，零穿插、零悬空） */
  groundY: number;
}

export interface SceneSurroundingsMetadata {
  kind: SceneSurroundingsKind;
  drawCallBudget: number;
  domeRadiusM: number;
  groundRadiusM: number;
  groundY: number;
  pedestalBounds: DioramaBounds;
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
  /** 可选天幕透明度（默认等于 reveal，用于 2D→3D 入场过渡保持严格单 Draw Call 无缝融合） */
  skyOpacity?: number;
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
const VILLA_PLAN_ID_RE = /(?:villa|courtyard|garden|estate)/i;

/** 电子沙盘地坪外扩倍率：max(pedestalWidth, pedestalDepth) × 3.2 */
export const DIORAMA_SCALE_FACTOR = 3.2;
export const DIORAMA_MIN_SCALE_RADIUS_M = 24;
export const DIORAMA_MIN_DOME_RADIUS_M = 140;
export const DIORAMA_GROUND_Y = PEDESTAL_BOTTOM_Y - 0.008;

export function parseBackdropStyle(raw: unknown, fallback: BackdropStyle = 'pure'): BackdropStyle {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (VALID_BACKDROP_STYLES.has(normalized)) {
      return normalized as BackdropStyle;
    }
  }
  return fallback;
}

/**
 * 全项目通用默认建筑电子沙盘风格：
 * - 空 ID 或客户端待命占位（`__eevee_client_standby__`）返回 `pure`（零额外渲染开销）；
 * - 180㎡ 独栋示范宅 `villa_garage_180` 及别墅/庭院类项目默认启用「园林建筑沙盘（garden）」；
 * - 110㎡ 示范宅 `reference_residence_110` 及任意用户自定义户型（350㎡/500㎡ 大平层、工作台与业主分享页）
 *   默认启用「城市建筑沙盘（city）」，且全部项目均支持实时自由切换 `city` / `garden` / `pure`。
 */
export function defaultBackdropStyleForPlan(planId: string | undefined | null): BackdropStyle {
  if (!planId || planId === CLIENT_STANDBY_PLAN_ID) return 'pure';
  if (planId === 'villa_garage_180' || VILLA_PLAN_ID_RE.test(planId)) return 'garden';
  return 'city';
}

/** 保持兼容导出：按任意户型解析推荐电子沙盘氛围类型 */
export function resolveSurroundingsKind(compiled: CompiledFloorPlan): SceneSurroundingsKind {
  const style = defaultBackdropStyleForPlan(compiled.spec.meta.id);
  if (style === 'garden') return 'villa_garden';
  if (style === 'city') return 'city_skyline';
  return 'none';
}

/**
 * 纯函数：基于任意户型的实际世界包围盒计算全项目自适应沙盘地坪尺度与定位。
 * - 自动居中于户型 `(centerX, centerZ)` 并严格贴合底座底面 `PEDESTAL_BOTTOM_Y - 0.008m`；
 * - 无论 60㎡ 小户型、110㎡ 住宅、180㎡ 独栋，还是 350㎡ / 500㎡ 不规则大平层，均按 `max(w, d) × 3.2` 黄金比例外扩。
 */
export function computeDioramaBounds(compiled: CompiledFloorPlan): DioramaBounds {
  const centerX = mm(compiled.boundsMm.centerX);
  const centerZ = mm(compiled.boundsMm.centerY);
  const houseWidthM = Math.max(2, mm(compiled.boundsMm.width));
  const houseDepthM = Math.max(2, mm(compiled.boundsMm.depth));
  const pedestalWidthM = houseWidthM + PEDESTAL_DECK_MARGIN_M;
  const pedestalDepthM = houseDepthM + PEDESTAL_DECK_MARGIN_M;
  const pedestalHalfW = pedestalWidthM * 0.5;
  const pedestalHalfD = pedestalDepthM * 0.5;
  const pedestalSpanM = Math.max(pedestalWidthM, pedestalDepthM);
  const scaleRadiusM = Math.max(DIORAMA_MIN_SCALE_RADIUS_M, pedestalSpanM * DIORAMA_SCALE_FACTOR);
  const courtyardWidthM = clamp(pedestalSpanM * 0.21, 2.2, 4.4);
  const domeRadiusM = Math.max(DIORAMA_MIN_DOME_RADIUS_M, scaleRadiusM * 2.4);

  return {
    centerX,
    centerZ,
    houseWidthM,
    houseDepthM,
    pedestalWidthM,
    pedestalDepthM,
    pedestalHalfW,
    pedestalHalfD,
    pedestalSpanM,
    scaleRadiusM,
    courtyardWidthM,
    domeRadiusM,
    groundY: DIORAMA_GROUND_Y,
  };
}

/**
 * 连续日照时段权重（day + sunset + night = 1）：
 * - 08:30 ~ 15:48：通透日间建筑沙盘影调；
 * - 05:00 ~ 08:30（晨曦）与 15:48 ~ 19:36（黄昏）：琥珀暖金过渡影调；
 * - 19:36 ~ 05:00（夜景）：沉稳深邃电子沙盘夜景（压暗外围，凸显 3000K 全屋暖光焦点）。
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
 * 纯函数：统一计算 2D 态纯净隐退与 2D→3D 同步柔和浮现因子（0..1）：
 * - 纯 2D 模式或 `heroProgress < 0.16` 严格返回 0（100% 隐退，4K 蓝图绝对纯净）；
 * - 随 2D→3D 生长过程平滑浮现融入 3D 电子沙盘地坪。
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
// Issue #659: 1-Draw-Call 全项目通用「高端建筑电子沙盘地坪」统一程序化 GLSL 着色器
// - 零外部图片、零网络延迟、零 3D 假树/高楼遮挡、100% 匹配任意项目 pedestalBounds；
// - 穹顶天幕复用 atmosphereBackdrop3D 同源 evalStudioCyclorama 算法，地坪边缘以平滑径向雾化
//   丝滑融入无影棚背景，杜绝任何硬切圆边、色差接缝或水平线裂纹；
// - `city`（现代建筑街区电子沙盘）：精细冷灰石材广场 + 环绕主大道 + 微浮雕城市街区肌理 + 克制夜景微光脉络；
// - `garden`（高端庄园园林电子沙盘）：温润莱姆石庭院露台 + 细腻低饱和庄园丝绒草坪 + 建筑等高线微纹 + 曲线步石径 + 静谧镜面水景带。
// ============================================================================
const DIORAMA_DOME_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vLocalDir;
varying vec2 vScreenNdc;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vLocalDir = normalize(position);
  vec4 clipPos = projectionMatrix * viewMatrix * wp;
  vScreenNdc = clipPos.xy / max(clipPos.w, 0.0001);
  gl_Position = clipPos;
}
`;

const DIORAMA_DOME_FRAG = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uFloorColor;
uniform vec3 uHaloColor;
uniform vec3 uSunDir;
uniform float uHaloStrength;
uniform float uVignetteStrength;
uniform float uSkyOpacity;
uniform float uDioramaReveal;
uniform float uNightFactor;
uniform float uStarStrength;
uniform float uTime;

// 0.0 = city（城市建筑沙盘）, 1.0 = garden（园林建筑沙盘）
uniform float uGardenMode;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uGroundY;
uniform vec2 uCenterXZ;
uniform vec2 uPedestalHalfXZ;
uniform float uPedestalSpan;
uniform float uScaleRadius;
uniform float uCourtyardW;
uniform float uWeatherDim;
uniform float uRainFactor;
uniform float uSnowFactor;

varying vec3 vWorldPos;
varying vec3 vLocalDir;
varying vec2 vScreenNdc;
${CYCLORAMA_SKY_GLSL}

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += amp * valueNoise(p);
    p = rot * p * 2.03 + vec2(19.7, 31.3);
    amp *= 0.5;
  }
  return v;
}

// 解析抗锯齿建筑刻线（基于外部统一计算的 pxStep + Nyquist 衰减，零非均匀分支 fwidth 伪影、零摩尔纹）
float aaGridAxis(float coord, float spacing, float lineWidthM, float pxStepM) {
  float s = coord / spacing;
  float fw = max(pxStepM / spacing, 1e-4);
  float dist = abs(fract(s - 0.5) - 0.5);
  float halfW = max(lineWidthM / spacing * 0.5, fw * 0.52);
  float line = 1.0 - smoothstep(halfW - fw * 0.45, halfW + fw * 0.65, dist);
  float nyquist = 1.0 - smoothstep(0.28, 0.62, fw);
  return line * nyquist;
}

// 解析抗锯齿等高线（使用解析地形梯度 topoSlope 与 pxStepXZ，完全避免条件分支内 fwidth）
float aaContourGrad(float field, vec2 fieldGrad, float interval, float widthPx, vec2 pxStepXZ) {
  float scaled = field / interval;
  float fw = max(length(fieldGrad * pxStepXZ) / interval, 1e-4);
  float distPx = abs(fract(scaled - 0.5) - 0.5) / fw;
  float line = 1.0 - smoothstep(widthPx * 0.45, widthPx * 0.45 + 1.05, distPx);
  float nyquist = 1.0 - smoothstep(0.32, 0.72, fw);
  return line * nyquist;
}

float sdBox2D(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float sdRoundedBox2D(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 blendTimeColor(vec3 daySrgb, vec3 sunsetSrgb, vec3 nightSrgb) {
  return srgbToLin(daySrgb) * uDayWeight
       + srgbToLin(sunsetSrgb) * uSunsetWeight
       + srgbToLin(nightSrgb) * uNightWeight;
}

// ============================================================================
// 模式 1：现代建筑街区电子沙盘（city）
// - 中央冷灰哑光精切石材礼仪广场（严丝合缝包裹任意矩形底座，锐利微倒角压顶收边 + 1.25m 石材缝）
// - 四向正交现代城市规划大道（标准十字街口 + 极纤细车道刻度与人行横道微标，彻底告别圆角跑道感）
// - 外围低矮微浮雕建筑总图街区（锐利矩形体块轮廓 + 方向斜光微倒角 + 1px 贴地微投影，绝无立体高楼遮挡）
// - 夜晚呈现售楼处电子沙盘级纤细香槟金干道光脉与远景微光街区，绝不抢室内 3000K 暖光主角
// ============================================================================
vec3 evalCityDiorama(vec2 p, float rNorm, vec2 sunXZ, vec2 pxStepXZ) {
  // 1. 昼 / 黄昏 / 夜建筑级克制冷灰玄武岩色板
  vec3 plazaCol = blendTimeColor(
    vec3(0.842, 0.848, 0.858),
    vec3(0.465, 0.408, 0.372),
    vec3(0.110, 0.126, 0.156)
  );
  vec3 roadCol = blendTimeColor(
    vec3(0.735, 0.748, 0.766),
    vec3(0.352, 0.312, 0.298),
    vec3(0.068, 0.082, 0.108)
  );
  vec3 blockBaseCol = blendTimeColor(
    vec3(0.802, 0.810, 0.824),
    vec3(0.415, 0.368, 0.344),
    vec3(0.096, 0.112, 0.140)
  );
  vec3 blockPadCol = blendTimeColor(
    vec3(0.888, 0.892, 0.900),
    vec3(0.535, 0.462, 0.414),
    vec3(0.142, 0.164, 0.202)
  );
  vec3 lineCol = blendTimeColor(
    vec3(0.56, 0.585, 0.62),
    vec3(0.70, 0.58, 0.46),
    vec3(0.28, 0.34, 0.43)
  );
  vec3 curbHighlight = blendTimeColor(
    vec3(0.94, 0.945, 0.952),
    vec3(0.65, 0.55, 0.46),
    vec3(0.22, 0.255, 0.315)
  );
  vec3 electronicAmber = srgbToLin(vec3(0.96, 0.80, 0.52));
  vec3 electronicCool = srgbToLin(vec3(0.48, 0.68, 0.94));

  float fineGrain = (valueNoise(p * 4.2) * 0.6 + valueNoise(p * 12.5) * 0.4) - 0.5;
  float macroTone = fbm3(p * 0.085) - 0.5;
  float distFadeDetail = 1.0 - smoothstep(0.38, 0.88, rNorm);
  float aaEdge = max(length(pxStepXZ) * 1.1, 0.028);

  // 2. 锐利矩形石材广场（紧贴任意户型 pedestalHalfXZ 外扩 uCourtyardW，微倒角 0.26m 呼应底座雕塑语言）
  vec2 plazaHalf = uPedestalHalfXZ + vec2(uCourtyardW);
  float plazaSdf = sdRoundedBox2D(p, plazaHalf, 0.26);
  float inPlaza = 1.0 - smoothstep(-aaEdge, aaEdge, plazaSdf);

  // 广场精切石板（1.25m × 1.25m）+ 26cm 压顶收边石带
  vec2 tileId = floor(p / 1.25);
  float tileTone = (hash12(tileId) - 0.5) * 0.044;
  float plazaJoint = max(aaGridAxis(p.x, 1.25, 0.020, pxStepXZ.x), aaGridAxis(p.y, 1.25, 0.020, pxStepXZ.y));
  vec3 plazaSurface = plazaCol * (1.0 + tileTone + fineGrain * 0.04);
  plazaSurface = mix(plazaSurface, plazaSurface * 0.82, plazaJoint * 0.48);

  float copingBand = smoothstep(-0.30, -0.24, plazaSdf) * (1.0 - smoothstep(-0.02, 0.02, plazaSdf));
  float copingSeam = exp(-pow((plazaSdf + 0.28) / 0.028, 2.0));
  plazaSurface = mix(plazaSurface, curbHighlight, copingBand * 0.36);
  plazaSurface *= 1.0 - copingSeam * 0.14;

  // 3. 正交建筑规划道路与街区网格（以 plazaHalf 为核心地块，四面延展笔直主大道 + 标准十字街口）
  float streetPeriod = clamp(floor(uPedestalSpan * 0.84 + 0.5), 11.0, 16.0);
  float roadW = clamp(uPedestalSpan * 0.17, 2.2, 3.0);
  float subRoadHalf = 0.82;
  vec2 absP = abs(p);
  vec2 outAxis = max(absP - plazaHalf, vec2(0.0));
  vec2 modAxis = mod(outAxis, streetPeriod);

  // 沿 X 轴划分：地块外按 streetPeriod 规则分块，地块投影带内以中心轴线一分为二形成对称双街区
  float blockHalfX;
  float localX;
  float cellIdxX;
  float onRoadX;
  float roadAxisDistX;
  if (absP.x >= plazaHalf.x) {
    float idx = floor(outAxis.x / streetPeriod);
    cellIdxX = (idx + 2.0) * (p.x >= 0.0 ? 1.0 : -1.0);
    float bw = streetPeriod - roadW;
    blockHalfX = bw * 0.5;
    localX = (modAxis.x - roadW) - blockHalfX;
    onRoadX = 1.0 - smoothstep(roadW - aaEdge, roadW + aaEdge, modAxis.x);
    roadAxisDistX = abs(modAxis.x - roadW * 0.5);
  } else {
    cellIdxX = p.x >= 0.0 ? 1.0 : -1.0;
    float bw = max(plazaHalf.x - subRoadHalf, 2.0);
    blockHalfX = bw * 0.5;
    localX = (absP.x - subRoadHalf) - blockHalfX;
    onRoadX = 1.0 - smoothstep(subRoadHalf - aaEdge, subRoadHalf + aaEdge, absP.x);
    roadAxisDistX = absP.x;
  }

  // 沿 Z 轴对称划分
  float blockHalfZ;
  float localZ;
  float cellIdxZ;
  float onRoadZ;
  float roadAxisDistZ;
  if (absP.y >= plazaHalf.y) {
    float idx = floor(outAxis.y / streetPeriod);
    cellIdxZ = (idx + 2.0) * (p.y >= 0.0 ? 1.0 : -1.0);
    float bd = streetPeriod - roadW;
    blockHalfZ = bd * 0.5;
    localZ = (modAxis.y - roadW) - blockHalfZ;
    onRoadZ = 1.0 - smoothstep(roadW - aaEdge, roadW + aaEdge, modAxis.y);
    roadAxisDistZ = abs(modAxis.y - roadW * 0.5);
  } else {
    cellIdxZ = p.y >= 0.0 ? 1.0 : -1.0;
    float bd = max(plazaHalf.y - subRoadHalf, 2.0);
    blockHalfZ = bd * 0.5;
    localZ = (absP.y - subRoadHalf) - blockHalfZ;
    onRoadZ = 1.0 - smoothstep(subRoadHalf - aaEdge, subRoadHalf + aaEdge, absP.y);
    roadAxisDistZ = absP.y;
  }

  vec2 cellId = vec2(cellIdxX, cellIdxZ);
  vec2 cellLocal = vec2(localX, localZ);
  vec2 blockHalf = vec2(blockHalfX, blockHalfZ);

  // 清晰锐利的街区边界与人行道缘石（微倒角 0.24m，彻底告别松软圆枕感）
  float blockSdf = sdRoundedBox2D(cellLocal, blockHalf, 0.24);
  float inBlock = (1.0 - smoothstep(-aaEdge, aaEdge, blockSdf)) * (1.0 - inPlaza);
  float inRoad = (1.0 - inBlock) * (1.0 - inPlaza);
  float blockRim = exp(-pow(blockSdf / 0.075, 2.0)) * (1.0 - inPlaza) * distFadeDetail;

  // 街区内现代微浮雕建筑总图基底（纯平面微浮雕，清晰锐利建筑几何）
  float h1 = hash12(cellId + vec2(3.7, 9.1));
  float h2 = hash12(cellId + vec2(17.3, 5.9));
  float h3 = hash12(cellId + vec2(29.1, 41.7));
  vec2 padHalf = max(blockHalf * vec2(mix(0.46, 0.68, h1), mix(0.44, 0.66, h2)), vec2(0.8));
  vec2 maxShift = max(blockHalf - padHalf - vec2(0.55), vec2(0.0));
  vec2 padOffset = (vec2(h2, h3) - 0.5) * maxShift * 1.1;
  vec2 padP = cellLocal - padOffset;
  float padSdf = sdRoundedBox2D(padP, padHalf, 0.10);

  // 可选精致现代双体块切分（L 形/错落规划基底）
  float subSdf = 999.0;
  vec2 subHalf = padHalf * vec2(0.52, 0.46);
  vec2 subShift = vec2(padHalf.x * 0.64, -padHalf.y * 0.60) * (h1 > 0.5 ? 1.0 : -1.0);
  if (h3 > 0.42 && min(blockHalf.x, blockHalf.y) > 2.4) {
    subSdf = sdRoundedBox2D(padP - subShift, subHalf, 0.08);
  }
  float parcelSdf = max(min(padSdf, subSdf), blockSdf + 0.48);
  float inParcel = (1.0 - smoothstep(-aaEdge, aaEdge, parcelSdf)) * inBlock;

  // 极克制微浮雕方向落影（0.24m 贴地建筑模型厚度感，零立体遮挡）
  vec2 shadowShift = sunXZ * 0.24;
  float shiftedSdf = sdRoundedBox2D(padP + shadowShift, padHalf, 0.10);
  if (h3 > 0.42 && min(blockHalf.x, blockHalf.y) > 2.4) {
    shiftedSdf = min(shiftedSdf, sdRoundedBox2D(padP + shadowShift - subShift, subHalf, 0.08));
  }
  shiftedSdf = max(shiftedSdf, blockSdf + 0.48);
  float parcelCastShadow = (1.0 - smoothstep(-aaEdge, aaEdge * 2.0, shiftedSdf)) * inBlock * (1.0 - inParcel);
  float parcelBevelRim = exp(-pow(parcelSdf / 0.055, 2.0)) * inBlock * distFadeDetail;

  // --- 道路表面：纤细正交建筑规划中心线（路口前 0.65m 优雅收笔，绝无生硬白棍断头） ---
  vec3 outerSurface = roadCol * (1.0 + fineGrain * 0.03 + macroTone * 0.055);
  float plazaDropShadow = exp(-max(plazaSdf, 0.0) / 0.24) * step(-0.02, plazaSdf);
  outerSurface *= 1.0 - plazaDropShadow * 0.24;

  float stopDistX = max(blockHalfX - abs(localX), 0.0);
  float stopDistZ = max(blockHalfZ - abs(localZ), 0.0);
  float taperAlongZ = smoothstep(0.10, 0.72, stopDistZ) * (1.0 - onRoadZ);
  float taperAlongX = smoothstep(0.10, 0.72, stopDistX) * (1.0 - onRoadX);
  float laneLineX = (1.0 - smoothstep(0.014, 0.038, roadAxisDistX)) * onRoadX * taperAlongZ;
  float laneLineZ = (1.0 - smoothstep(0.014, 0.038, roadAxisDistZ)) * onRoadZ * taperAlongX;
  float roadCenterHairline = max(laneLineX, laneLineZ) * inRoad * distFadeDetail;
  outerSurface = mix(outerSurface, lineCol, roadCenterHairline * mix(0.32, 0.18, uNightFactor));

  // --- 铺设街区底板与微浮雕建筑总图块 ---
  vec3 blk = blockBaseCol * (1.0 + (h1 - 0.5) * 0.045 + fineGrain * 0.032);
  outerSurface = mix(outerSurface, blk, inBlock);
  outerSurface = mix(outerSurface, curbHighlight, blockRim * 0.32);
  outerSurface *= 1.0 - parcelCastShadow * mix(0.18, 0.28, uDayWeight);

  float padSunGrad = clamp(dot(normalize(padP + vec2(1e-4)), sunXZ) * 0.5 + 0.5, 0.0, 1.0);
  vec3 padFinal = blockPadCol * (0.965 + 0.075 * padSunGrad + (h2 - 0.5) * 0.045 + fineGrain * 0.022);
  outerSurface = mix(outerSurface, padFinal, inParcel);
  outerSurface = mix(outerSurface, curbHighlight, parcelBevelRim * 0.42);

  vec3 col = mix(outerSurface, plazaSurface, inPlaza);

  // 4. 全局极细建筑规划比例底纹（2.5m 微刻线 + 10m 主轴十字微标）
  float scaleGrid = max(aaGridAxis(p.x, 2.5, 0.014, pxStepXZ.x), aaGridAxis(p.y, 2.5, 0.014, pxStepXZ.y));
  float majorGrid = max(aaGridAxis(p.x, 10.0, 0.020, pxStepXZ.x), aaGridAxis(p.y, 10.0, 0.020, pxStepXZ.y));
  float outerGridMask = (1.0 - inPlaza) * distFadeDetail;
  col = mix(col, lineCol, scaleGrid * 0.11 * outerGridMask);
  col = mix(col, curbHighlight, majorGrid * 0.15 * outerGridMask);

  // 5. 夜景 / 黄昏专属：极纤细高端售楼处电子沙盘光纤脉络（锐利克制、零霓虹模糊光带）
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.38, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    float radialAtten = 1.0 - smoothstep(0.24, 0.86, rNorm);
    // 广场石材压顶边缘极细香槟金暗槽线（0.030 锐利纤丝，低亮度呼应展台暗槽）
    float plazaFiberRim = exp(-pow(plazaSdf / 0.032, 2.0));
    col += electronicAmber * plazaFiberRim * 0.075 * duskOrNight;

    // 正交主干道极细电子光纤中线
    col += mix(electronicAmber, electronicCool, 0.34) * roadCenterHairline * 0.058 * duskOrNight * radialAtten;

    // 远景微浮雕街区极克制微光描边与细微规划底灯点
    float litParcel = step(0.45, h1);
    float farFactor = smoothstep(0.18, 0.46, rNorm) * radialAtten;
    col += electronicAmber * parcelBevelRim * litParcel * 0.09 * duskOrNight * farFactor;

    vec2 winGrid = abs(fract(padP * 0.92) - 0.5);
    float winDot = smoothstep(0.13, 0.03, length(winGrid)) * inParcel * litParcel;
    float winMask = step(0.62, hash12(floor(padP * 0.92) + cellId * 13.7));
    col += electronicAmber * winDot * winMask * 0.075 * uNightWeight * farFactor;
  }

  // 天气联动
  if (uRainFactor > 0.01) {
    float wetArea = clamp(inRoad + inPlaza * 0.45, 0.0, 1.0);
    col = mix(col, col * 0.84 + uHorizonColor * 0.12, wetArea * uRainFactor * 0.55);
  }
  if (uSnowFactor > 0.01) {
    vec3 frostCol = srgbToLin(vec3(0.84, 0.88, 0.93)) * mix(1.0, 0.24, uNightFactor);
    float snowMask = clamp(inParcel * 0.65 + inBlock * 0.30 + inPlaza * 0.20, 0.0, 1.0);
    col = mix(col, frostCol, snowMask * uSnowFactor * 0.34);
  }

  return col;
}

// ============================================================================
// 模式 2：高端庄园园林电子沙盘（garden）
// - 围绕任意矩形底座的锐利温润莱姆石庭院露台（错缝大板铺装 + 26cm 压顶收边 + 34cm 建筑砾石排水暗槽带）
// - 多频低饱和高端庄园丝绒草坪（精修微斜草道韵律 + 柔和自然起伏斜光 + 主/次两级建筑地形等高线微纹）
// - 极克制 4m 建筑比例微十字刻度，100% 通用适配所有不规则/大平层/独栋项目（无突兀假水池或错位步石）
// - 夜晚外围草坪深邃静谧，露台边沿仅留极克制微光暗槽，3000K 全屋通透玻璃建筑稳居绝对视觉中心
// ============================================================================
vec3 evalGardenDiorama(vec2 p, float rNorm, vec2 sunXZ, vec2 pxStepXZ) {
  // 1. 高定建筑沙盘低饱和色板（安缦/高尔夫庄园丝绒苔绿 + 温润莱姆石 + 建筑禅意砾石带）
  vec3 terraceCol = blendTimeColor(
    vec3(0.865, 0.840, 0.796),
    vec3(0.555, 0.458, 0.376),
    vec3(0.114, 0.124, 0.142)
  );
  vec3 copingCol = blendTimeColor(
    vec3(0.925, 0.904, 0.866),
    vec3(0.655, 0.548, 0.450),
    vec3(0.184, 0.190, 0.206)
  );
  vec3 gravelCol = blendTimeColor(
    vec3(0.745, 0.728, 0.692),
    vec3(0.415, 0.355, 0.304),
    vec3(0.088, 0.094, 0.104)
  );
  vec3 lawnLight = blendTimeColor(
    vec3(0.618, 0.684, 0.552),
    vec3(0.410, 0.372, 0.252),
    vec3(0.086, 0.120, 0.098)
  );
  vec3 lawnDeep = blendTimeColor(
    vec3(0.492, 0.568, 0.438),
    vec3(0.258, 0.272, 0.192),
    vec3(0.052, 0.080, 0.066)
  );
  vec3 contourCol = blendTimeColor(
    vec3(0.81, 0.85, 0.76),
    vec3(0.79, 0.64, 0.45),
    vec3(0.32, 0.39, 0.34)
  );
  vec3 warmLampCol = srgbToLin(vec3(0.97, 0.80, 0.52));

  float aaEdge = max(length(pxStepXZ) * 1.1, 0.028);
  float distFadeDetail = 1.0 - smoothstep(0.38, 0.88, rNorm);
  float fineGrain = (valueNoise(p * 4.8) * 0.55 + valueNoise(p * 14.5) * 0.45) - 0.5;
  float pebbleGrain = (valueNoise(p * 24.0) * 0.6 + valueNoise(p * 46.0) * 0.4) - 0.5;

  // --- Zone A: 紧贴底座的锐利矩形莱姆石庭院露台（错缝大板 + 26cm 压顶 + 36cm 建筑砾石收边带） ---
  vec2 terraceHalf = uPedestalHalfXZ + vec2(uCourtyardW);
  float terraceSdf = sdRoundedBox2D(p, terraceHalf, 0.28);
  float gravelW = 0.38;
  float inTerrace = 1.0 - smoothstep(-aaEdge, aaEdge, terraceSdf);
  float inGravel = smoothstep(-aaEdge, aaEdge, terraceSdf)
                 * (1.0 - smoothstep(gravelW - aaEdge, gravelW + aaEdge, terraceSdf));
  float inLawn = smoothstep(gravelW - aaEdge, gravelW + aaEdge, terraceSdf);

  float rowIdx = floor(p.y / 0.88);
  float staggerX = p.x + mod(rowIdx, 2.0) * 0.68;
  vec2 slabId = vec2(floor(staggerX / 1.36), rowIdx);
  float slabTone = (hash12(slabId) - 0.5) * 0.052;
  float slabJoint = max(aaGridAxis(staggerX, 1.36, 0.018, pxStepXZ.x), aaGridAxis(p.y, 0.88, 0.018, pxStepXZ.y));

  vec3 terraceSurface = terraceCol * (1.0 + slabTone + fineGrain * 0.042);
  terraceSurface = mix(terraceSurface, terraceSurface * 0.82, slabJoint * 0.48);

  float copingBand = smoothstep(-0.30, -0.24, terraceSdf) * (1.0 - smoothstep(-0.02, 0.02, terraceSdf));
  float copingGroove = exp(-pow((terraceSdf + 0.28) / 0.028, 2.0));
  terraceSurface = mix(terraceSurface, copingCol, copingBand * 0.42);
  terraceSurface *= 1.0 - copingGroove * 0.14;

  // 禅意建筑砾石排水边带（紧贴露台压顶外缘，高端现代独栋标配收口）
  vec3 gravelSurface = gravelCol * (1.0 + pebbleGrain * 0.14 + fineGrain * 0.05);
  float terraceDropShadow = exp(-max(terraceSdf, 0.0) / 0.16) * step(-0.02, terraceSdf);
  gravelSurface *= 1.0 - terraceDropShadow * 0.28;

  // --- Zone B: 多频低饱和庄园丝绒草坪 + 主次两级建筑地形等高线 ---
  float macroNoise = fbm3(p * 0.09);
  float midNoise = fbm3(p * 0.32 + vec2(7.3, 13.1));
  // 22° 高尔夫庄园精修丝绒微草带（极克制明暗韵律）
  float mowCoord = dot(p, vec2(0.927, 0.375));
  float mowStripe = sin(mowCoord * 2.1) * 0.5 + 0.5;
  float mowFade = 1.0 - smoothstep(0.28, 0.78, rNorm);

  float turfMix = clamp(macroNoise * 0.58 + midNoise * 0.30 + (mowStripe - 0.5) * 0.16 * mowFade, 0.0, 1.0);
  vec3 lawnSurface = mix(lawnDeep, lawnLight, turfMix) * (1.0 + fineGrain * 0.055);

  // 柔和有机景观微地形场（庭院外平缓延展，方向斜光 + 主/次两级精细建筑等高线）
  float outsideYard = smoothstep(gravelW + 0.1, gravelW + 2.8, terraceSdf);
  float topoH = fbm3(p * 0.058 + vec2(4.2, -2.8)) * 1.45 * outsideYard;
  float topoHx = fbm3((p + vec2(0.45, 0.0)) * 0.058 + vec2(4.2, -2.8)) * 1.45 * outsideYard;
  float topoHz = fbm3((p + vec2(0.0, 0.45)) * 0.058 + vec2(4.2, -2.8)) * 1.45 * outsideYard;
  vec2 topoSlope = vec2(topoHx - topoH, topoHz - topoH) / 0.45;
  float slopeLit = clamp(dot(topoSlope, sunXZ) * 1.65, -0.15, 0.15);
  lawnSurface *= 1.0 + slopeLit;

  float minorContour = aaContourGrad(topoH, topoSlope, 0.16, 0.90, pxStepXZ) * outsideYard * distFadeDetail;
  float majorContour = aaContourGrad(topoH, topoSlope, 0.48, 1.18, pxStepXZ) * outsideYard * distFadeDetail;
  lawnSurface = mix(lawnSurface, contourCol, minorContour * mix(0.14, 0.10, uNightFactor));
  lawnSurface = mix(lawnSurface, contourCol, majorContour * mix(0.22, 0.17, uNightFactor));

  // 砾石带外缘与草坪的极轻收口影
  float gravelOuterShadow = exp(-max(terraceSdf - gravelW, 0.0) / 0.22) * step(gravelW - 0.02, terraceSdf);
  lawnSurface *= 1.0 - gravelOuterShadow * 0.18;

  // --- Zone C: 极克制建筑比例微十字刻度（4m 精密十字标，优雅标示建筑电子沙盘身份） ---
  vec2 crossP = abs(fract(p / 4.0 + 0.5) - 0.5) * 4.0;
  float crossArmX = (1.0 - smoothstep(0.010, 0.028, crossP.y)) * (1.0 - smoothstep(0.16, 0.20, crossP.x));
  float crossArmZ = (1.0 - smoothstep(0.010, 0.028, crossP.x)) * (1.0 - smoothstep(0.16, 0.20, crossP.y));
  float crossTick = max(crossArmX, crossArmZ) * outsideYard * distFadeDetail;
  float grid4m = max(aaGridAxis(p.x, 4.0, 0.012, pxStepXZ.x), aaGridAxis(p.y, 4.0, 0.012, pxStepXZ.y)) * outsideYard * distFadeDetail;
  lawnSurface = mix(lawnSurface, contourCol, grid4m * 0.065);
  lawnSurface = mix(lawnSurface, copingCol, crossTick * mix(0.26, 0.20, uNightFactor));

  // 合并庭院露台、砾石暗槽与庄园草坪
  vec3 col = terraceSurface * inTerrace + gravelSurface * inGravel + lawnSurface * inLawn;

  // --- Zone D: 夜景/黄昏极克制露台压顶微光细线（纤细锐利、零厚重发光框） ---
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.35, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    float terraceFiberGlow = exp(-pow(terraceSdf / 0.032, 2.0));
    col += warmLampCol * terraceFiberGlow * 0.055 * duskOrNight;
    // 主等高线夜间极微柔和暖辉（售楼处立体沙盘微背光质感）
    col += warmLampCol * majorContour * 0.032 * uNightWeight * (1.0 - smoothstep(0.24, 0.80, rNorm));
  }

  // 天气联动
  if (uRainFactor > 0.01) {
    float wetStone = clamp(inTerrace + inGravel * 0.6, 0.0, 1.0);
    col = mix(col, col * 0.85 + uHorizonColor * 0.11, wetStone * uRainFactor * 0.52);
  }
  if (uSnowFactor > 0.01) {
    vec3 frostCol = srgbToLin(vec3(0.86, 0.90, 0.94)) * mix(1.0, 0.24, uNightFactor);
    float snowMask = clamp(0.35 + 0.30 * inLawn, 0.0, 1.0);
    col = mix(col, frostCol, snowMask * uSnowFactor * 0.42);
  }

  return col;
}

void main() {
  float maxVis = max(uSkyOpacity, uDioramaReveal);
  if (maxVis <= 0.004) discard;

  vec3 localDir = normalize(vLocalDir);
  vec3 viewDir = normalize(vWorldPos - cameraPosition);

  // 1. 极简无影棚天幕（与 pure 模式 100% 同源，保证径向柔雾边缘零色差无缝融合）
  vec3 skyCol = evalStudioCyclorama(
    localDir,
    vScreenNdc,
    uZenithColor,
    uHorizonColor,
    uFloorColor,
    uHaloColor,
    uSunDir,
    uHaloStrength,
    uVignetteStrength,
    uNightFactor,
    uStarStrength,
    uTime,
    1.0 - uGardenMode,
    uGardenMode
  );

  // 2. 全视角无分支安全解析求交（在均匀控制流内仅调用一次 fwidth，彻底杜绝地平线噪点）
  float camAbove = step(uGroundY + 0.02, cameraPosition.y);
  float safeRayY = min(viewDir.y, -0.015);
  float tPlane = max((uGroundY - cameraPosition.y) / safeRayY, 0.0);
  vec3 hitPos = cameraPosition + viewDir * tPlane;
  vec2 localXZ = hitPos.xz - uCenterXZ;
  vec2 pxStepXZ = max(fwidth(localXZ), vec2(1e-4));

  // 基于实际 pedestalBounds 的矩形自适应径向柔雾度量
  float boxDist = sdBox2D(localXZ, uPedestalHalfXZ);
  float rCirc = length(localXZ) / max(uScaleRadius, 12.0);
  float outerSpan = max(uScaleRadius - max(uPedestalHalfXZ.x, uPedestalHalfXZ.y), 8.0);
  float rBox = max(boxDist, 0.0) / outerSpan;
  float rNorm = mix(rCirc, rBox, 0.46);

  // 地平线低掠角柔和消隐 + 展厅聚光灯级丝滑径向雾化（让上缘与四角优雅融入无影棚天幕，0 硬切边）
  float rayDownMask = smoothstep(-0.006, -0.065, viewDir.y) * camAbove;
  float radialFade = pow(1.0 - smoothstep(0.18, 0.88, rNorm), 1.65);
  float floorAlpha = clamp(radialFade * rayDownMask * uDioramaReveal, 0.0, 1.0);

  vec3 col = skyCol;
  if (floorAlpha > 0.001) {
    vec2 sunXZ = normalize(uSunDir.xz + vec2(1e-4, 0.0));
    vec3 dioramaCol = uGardenMode < 0.5
      ? evalCityDiorama(localXZ, rNorm, sunXZ, pxStepXZ)
      : evalGardenDiorama(localXZ, rNorm, sunXZ, pxStepXZ);

    dioramaCol *= uWeatherDim;

    // 3. 精确矩形建筑展台多层次接触阴影 AO + 夜晚 3000K 全屋暖光溢光（稳稳托住雕塑石材展台）
    float dEdge = max(boxDist, 0.0);
    float tightAo = mix(0.42, 0.58, uNightFactor) * exp(-dEdge / 0.34);
    float midAo = mix(0.22, 0.32, uNightFactor) * exp(-dEdge / 1.45);
    float underPedestal = 1.0 - smoothstep(-0.28, 0.08, boxDist);
    float aoFactor = mix(clamp(1.0 - tightAo - midAo, 0.24, 1.0), 0.36, underPedestal * 0.72);
    dioramaCol *= aoFactor;

    if (uNightFactor > 0.04) {
      float warmSpill = exp(-dEdge / 1.65) * smoothstep(-0.08, 0.28, boxDist);
      dioramaCol += srgbToLin(vec3(0.42, 0.35, 0.25)) * warmSpill * 0.135 * uNightFactor;
    }

    // 柔和暗角呼应（与无影棚四周统一影调）
    float radSq = dot(vScreenNdc * vec2(0.8, 0.9), vScreenNdc * vec2(0.8, 0.9));
    float floorVig = 1.0 - smoothstep(0.42, 1.65, radSq) * (uVignetteStrength * 0.55);
    dioramaCol *= floorVig;

    // 丝滑融合进同源无影棚天幕（100% 零接缝、零硬边）
    col = mix(skyCol, dioramaCol, floorAlpha);
  }

  // 4. 极微 1/255 抖动消除暗部天空色带
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(maxVis, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

/**
 * Issue #659：单 Draw Call 全项目通用「高端建筑电子沙盘地坪」（100% 程序化 GLSL，零外部全景照片）。
 * - 自动读取任意户型的实际 `boundsMm` 与 `PEDESTAL_BOTTOM_Y` 居中缩放，无缝适配 110㎡ / 180㎡ / 350㎡ / 500㎡ 不规则大平层与别墅；
 * - 支持 `city`（现代建筑街区电子沙盘）、`garden`（高端庄园园林电子沙盘）及 `pure`（苹果极简无影棚，0 Draw Calls）；
 * - 2D 蓝图态自动完全隐退（0 Draw Calls），360° 环绕零切痕、零拉伸发虚、零网络加载延迟。
 */
export function createSceneSurroundings(
  compiled: CompiledFloorPlan,
  _options?: { onTextureReady?: () => void }
): SceneSurroundingsController {
  const kind = resolveSurroundingsKind(compiled);
  const bounds = computeDioramaBounds(compiled);

  const root = new THREE.Group();
  root.name = `scene_surroundings_${kind}`;
  root.visible = false;

  const domeGeo = new THREE.SphereGeometry(bounds.domeRadiusM, 48, 28);
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: DIORAMA_DOME_VERT,
    fragmentShader: DIORAMA_DOME_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x05070d) },
      uHorizonColor: { value: new THREE.Color(0x131e32) },
      uFloorColor: { value: new THREE.Color(0x060910) },
      uHaloColor: { value: new THREE.Color(0x263b5c) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.6).normalize() },
      uHaloStrength: { value: 0.44 },
      uVignetteStrength: { value: 0.34 },
      uSkyOpacity: { value: 0 },
      uDioramaReveal: { value: 0 },
      uNightFactor: { value: 1 },
      uStarStrength: { value: 1 },
      uTime: { value: 0 },
      uGardenMode: { value: kind === 'villa_garden' ? 1 : 0 },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uGroundY: { value: bounds.groundY },
      uCenterXZ: { value: new THREE.Vector2(bounds.centerX, bounds.centerZ) },
      uPedestalHalfXZ: { value: new THREE.Vector2(bounds.pedestalHalfW, bounds.pedestalHalfD) },
      uPedestalSpan: { value: bounds.pedestalSpanM },
      uScaleRadius: { value: bounds.scaleRadiusM },
      uCourtyardW: { value: bounds.courtyardWidthM },
      uWeatherDim: { value: 1 },
      uRainFactor: { value: 0 },
      uSnowFactor: { value: 0 },
    },
  });

  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'surround_diorama_dome';
  domeMesh.renderOrder = -95;
  domeMesh.frustumCulled = false;
  domeMesh.raycast = () => {};
  root.add(domeMesh);

  const metadata: SceneSurroundingsMetadata = {
    kind,
    drawCallBudget: 1,
    domeRadiusM: bounds.domeRadiusM,
    groundRadiusM: bounds.scaleRadiusM,
    groundY: bounds.groundY,
    pedestalBounds: bounds,
    towerCount: 0,
    treeCount: 0,
    canopyClusterCount: 0,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: 0,
    towerFootprintsM: [],
    gardenObstaclesM: [],
  };

  let initialized = false;
  let disposed = false;

  const update: SceneSurroundingsController['update'] = (params) => {
    if (disposed) return;
    const style = params.backdropStyle ?? defaultBackdropStyleForPlan(compiled.spec.meta.id);
    const safeReveal = style === 'pure' ? 0 : clamp(params.reveal, 0, 1);
    const safeSkyOpacity = style === 'pure' ? 0 : clamp(params.skyOpacity ?? safeReveal, 0, 1);
    const visible = Math.max(safeReveal, safeSkyOpacity) > 0.005;

    root.visible = visible;
    domeMesh.visible = visible;
    domeMat.uniforms.uDioramaReveal.value = safeReveal;
    domeMat.uniforms.uSkyOpacity.value = safeSkyOpacity;
    if (!visible || style === 'pure') return;

    const cx = params.centerX ?? bounds.centerX;
    const cz = params.centerZ ?? bounds.centerZ;
    domeMesh.position.set(cx, bounds.groundY, cz);
    (domeMat.uniforms.uCenterXZ.value as THREE.Vector2).set(cx, cz);

    const weights = computeBackdropTimeWeights(
      params.solarHour ?? (params.theme === 'sunny' ? 11.2 : params.theme === 'sunset' ? 17.6 : 21.3),
      params.theme
    );

    const targetNight = params.solar.isNightLunar
      ? 1
      : smoothstep(0.84, 0.98, params.solar.indoorWarmBalance);
    const targetStars = targetNight * smoothstep(0.16, 0.82, params.solar.weatherFactor);
    const targetWeatherDim =
      params.weather === 'rain' ? 0.86 : params.weather === 'cloudy' ? 0.93 : params.weather === 'snow' ? 0.95 : 1.0;
    const targetRain = params.weather === 'rain' ? 1 : 0;
    const targetSnow = params.weather === 'snow' ? 1 : 0;
    const targetGarden = style === 'garden' ? 1 : 0;

    domeMat.uniforms.uTime.value = Number.isFinite(params.elapsedSec) ? params.elapsedSec : 0;
    domeMat.uniforms.uGardenMode.value = targetGarden;
    domeMat.uniforms.uDayWeight.value = weights.day;
    domeMat.uniforms.uSunsetWeight.value = weights.sunset;
    domeMat.uniforms.uNightWeight.value = weights.night;

    const a = !initialized || params.alpha >= 1 ? 1 : clamp(params.alpha, 0, 1);
    initialized = true;

    if (a >= 1) {
      domeMat.uniforms.uZenithColor.value.copy(params.solar.backdropZenithColor);
      domeMat.uniforms.uHorizonColor.value.copy(params.solar.backdropHorizonColor);
      domeMat.uniforms.uFloorColor.value.copy(params.solar.backdropFloorColor);
      domeMat.uniforms.uHaloColor.value.copy(params.solar.backdropHaloColor);
      domeMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
      domeMat.uniforms.uHaloStrength.value = params.solar.backdropHaloStrength;
      domeMat.uniforms.uVignetteStrength.value = params.solar.backdropVignetteStrength;
      domeMat.uniforms.uNightFactor.value = targetNight;
      domeMat.uniforms.uStarStrength.value = targetStars;
      domeMat.uniforms.uWeatherDim.value = targetWeatherDim;
      domeMat.uniforms.uRainFactor.value = targetRain;
      domeMat.uniforms.uSnowFactor.value = targetSnow;
    } else {
      domeMat.uniforms.uZenithColor.value.lerp(params.solar.backdropZenithColor, a);
      domeMat.uniforms.uHorizonColor.value.lerp(params.solar.backdropHorizonColor, a);
      domeMat.uniforms.uFloorColor.value.lerp(params.solar.backdropFloorColor, a);
      domeMat.uniforms.uHaloColor.value.lerp(params.solar.backdropHaloColor, a);
      domeMat.uniforms.uSunDir.value.lerp(params.solar.sunDir, a).normalize();
      domeMat.uniforms.uHaloStrength.value +=
        (params.solar.backdropHaloStrength - domeMat.uniforms.uHaloStrength.value) * a;
      domeMat.uniforms.uVignetteStrength.value +=
        (params.solar.backdropVignetteStrength - domeMat.uniforms.uVignetteStrength.value) * a;
      domeMat.uniforms.uNightFactor.value += (targetNight - domeMat.uniforms.uNightFactor.value) * a;
      domeMat.uniforms.uStarStrength.value += (targetStars - domeMat.uniforms.uStarStrength.value) * a;
      domeMat.uniforms.uWeatherDim.value += (targetWeatherDim - domeMat.uniforms.uWeatherDim.value) * a;
      domeMat.uniforms.uRainFactor.value += (targetRain - domeMat.uniforms.uRainFactor.value) * a;
      domeMat.uniforms.uSnowFactor.value += (targetSnow - domeMat.uniforms.uSnowFactor.value) * a;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    domeGeo.dispose();
    domeMat.dispose();
    root.clear();
  };

  return { root, kind, metadata, update, dispose };
}
