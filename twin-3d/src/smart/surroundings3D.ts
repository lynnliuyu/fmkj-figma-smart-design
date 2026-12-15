import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { CLIENT_STANDBY_PLAN_ID } from '../viewer/client3dBootPolicy';
import { CYCLORAMA_SKY_GLSL } from './atmosphereBackdrop3D';
import { createCityDioramaVolumes, type CityTowerFootprint } from './dioramaCityVolumes3D';
import { createGardenDioramaVolumes, type GardenObstacleSummary } from './dioramaGardenVolumes3D';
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
  streetLampCount: number;
  terraceLayerCount: number;
  hasMirrorPool: boolean;
  treeCount: number;
  canopyClusterCount: number;
  hedgeCount: number;
  stoneWallCount: number;
  bollardCount: number;
  towerFootprintsM: ReadonlyArray<CityTowerFootprint>;
  gardenObstaclesM: ReadonlyArray<GardenObstacleSummary>;
}

export interface SceneSurroundingsUpdateParams {
  solar: PhysicalSolarLighting;
  solarHour?: number;
  backdropStyle?: BackdropStyle;
  theme: StudioTheme;
  weather: WeatherType;
  reveal: number;
  /** 可选天幕透明度（默认等于 reveal，用于 2D→3D 入场过渡保持无缝融合） */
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
 * 连续日照时段权重（day + sunset + night = 1）。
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
 * 纯函数：统一计算 2D 态纯净隐退与 2D→3D 同步柔和浮现因子（0..1）。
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
// Issue #661: 高定真 3D 售楼处实体沙盘地坪底板 + 同源无影棚天幕（1 DC 基底，搭配真 3D 建筑/阶梯台地群）
// - 彻底告别发灰发闷与平面假绿画线：
//   - `city` 基底：清透石灰华石材礼仪广场 + 正交微下沉城市大道 + 3000K 底座漫射光映照（承托 40-56 栋真 3D 磨砂亚克力楼群）；
//   - `garden` 基底：温润意大利洞石错缝庭院露台 + 建筑禅意砾石边带 + 极简美术馆沙盘台面（彻底消除假绿地毯与平面线，
//     由 dioramaGardenVolumes3D 的 4 层真 3D 莫兰迪石灰华阶梯台地 + 镜面水池 + 白模树阵 + 庭院地灯撑起立体雕塑层次！）。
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

// 0.0 = city（城市实体沙盘）, 1.0 = garden（园林实体沙盘）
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

float aaGridAxis(float coord, float spacing, float lineWidthM, float pxStepM) {
  float s = coord / spacing;
  float fw = max(pxStepM / spacing, 1e-4);
  float dist = abs(fract(s - 0.5) - 0.5);
  float halfW = max(lineWidthM / spacing * 0.5, fw * 0.52);
  float line = 1.0 - smoothstep(halfW - fw * 0.45, halfW + fw * 0.65, dist);
  float nyquist = 1.0 - smoothstep(0.28, 0.62, fw);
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
// 城市沙盘地坪基底（配合真 3D 磨砂白模楼群与 3000K 微光街灯）
// ============================================================================
vec3 evalCityTableBase(vec2 p, float rNorm, vec2 pxStepXZ) {
  // 白天清透明亮暖白石灰华 + 浅蓝灰道路；黄昏琥珀暖石 + 暮蓝大道；夜晚深邃午夜玄武岩丝绒台面
  vec3 plazaCol = blendTimeColor(
    vec3(0.922, 0.912, 0.894),
    vec3(0.565, 0.468, 0.402),
    vec3(0.104, 0.120, 0.152)
  );
  vec3 roadCol = blendTimeColor(
    vec3(0.805, 0.822, 0.848),
    vec3(0.320, 0.315, 0.375),
    vec3(0.056, 0.070, 0.098)
  );
  vec3 blockBaseCol = blendTimeColor(
    vec3(0.885, 0.886, 0.892),
    vec3(0.455, 0.398, 0.382),
    vec3(0.088, 0.105, 0.136)
  );
  vec3 lineCol = blendTimeColor(
    vec3(0.65, 0.68, 0.72),
    vec3(0.76, 0.62, 0.48),
    vec3(0.28, 0.35, 0.46)
  );
  vec3 curbHighlight = blendTimeColor(
    vec3(0.975, 0.970, 0.960),
    vec3(0.72, 0.60, 0.49),
    vec3(0.22, 0.26, 0.33)
  );
  vec3 electronicAmber = srgbToLin(vec3(1.0, 0.82, 0.50));
  vec3 electronicCool = srgbToLin(vec3(0.52, 0.72, 0.96));

  float fineGrain = (valueNoise(p * 4.2) * 0.6 + valueNoise(p * 12.5) * 0.4) - 0.5;
  float macroTone = fbm3(p * 0.085) - 0.5;
  float distFadeDetail = 1.0 - smoothstep(0.42, 0.92, rNorm);
  float aaEdge = max(length(pxStepXZ) * 1.1, 0.028);

  // 中心石材礼仪广场（与 dioramaCityVolumes3D 严格同源坐标）
  vec2 plazaHalf = uPedestalHalfXZ + vec2(uCourtyardW);
  float plazaSdf = sdRoundedBox2D(p, plazaHalf, 0.26);
  float inPlaza = 1.0 - smoothstep(-aaEdge, aaEdge, plazaSdf);

  vec2 tileId = floor(p / 1.25);
  float tileTone = (hash12(tileId) - 0.5) * 0.038;
  float plazaJoint = max(aaGridAxis(p.x, 1.25, 0.018, pxStepXZ.x), aaGridAxis(p.y, 1.25, 0.018, pxStepXZ.y));
  vec3 plazaSurface = plazaCol * (1.0 + tileTone + fineGrain * 0.035);
  plazaSurface = mix(plazaSurface, plazaSurface * 0.86, plazaJoint * 0.44);

  float copingBand = smoothstep(-0.30, -0.24, plazaSdf) * (1.0 - smoothstep(-0.02, 0.02, plazaSdf));
  float copingSeam = exp(-pow((plazaSdf + 0.28) / 0.028, 2.0));
  plazaSurface = mix(plazaSurface, curbHighlight, copingBand * 0.34);
  plazaSurface *= 1.0 - copingSeam * 0.12;

  // 正交城市规划大道 + 街区底台（严格与 3D 磨砂楼群一一对应）
  float streetPeriod = clamp(floor(uPedestalSpan * 0.84 + 0.5), 11.0, 16.0);
  float roadW = clamp(uPedestalSpan * 0.17, 2.2, 3.0);
  float subRoadHalf = 0.82;
  vec2 absP = abs(p);
  vec2 outAxis = max(absP - plazaHalf, vec2(0.0));
  vec2 modAxis = mod(outAxis, streetPeriod);

  float blockHalfX;
  float localX;
  float onRoadX;
  float roadAxisDistX;
  if (absP.x >= plazaHalf.x) {
    float bw = streetPeriod - roadW;
    blockHalfX = bw * 0.5;
    localX = (modAxis.x - roadW) - blockHalfX;
    onRoadX = 1.0 - smoothstep(roadW - aaEdge, roadW + aaEdge, modAxis.x);
    roadAxisDistX = abs(modAxis.x - roadW * 0.5);
  } else {
    float bw = max(plazaHalf.x - subRoadHalf, 2.0);
    blockHalfX = bw * 0.5;
    localX = (absP.x - subRoadHalf) - blockHalfX;
    onRoadX = 1.0 - smoothstep(subRoadHalf - aaEdge, subRoadHalf + aaEdge, absP.x);
    roadAxisDistX = absP.x;
  }

  float blockHalfZ;
  float localZ;
  float onRoadZ;
  float roadAxisDistZ;
  if (absP.y >= plazaHalf.y) {
    float bd = streetPeriod - roadW;
    blockHalfZ = bd * 0.5;
    localZ = (modAxis.y - roadW) - blockHalfZ;
    onRoadZ = 1.0 - smoothstep(roadW - aaEdge, roadW + aaEdge, modAxis.y);
    roadAxisDistZ = abs(modAxis.y - roadW * 0.5);
  } else {
    float bd = max(plazaHalf.y - subRoadHalf, 2.0);
    blockHalfZ = bd * 0.5;
    localZ = (absP.y - subRoadHalf) - blockHalfZ;
    onRoadZ = 1.0 - smoothstep(subRoadHalf - aaEdge, subRoadHalf + aaEdge, absP.y);
    roadAxisDistZ = absP.y;
  }

  vec2 cellLocal = vec2(localX, localZ);
  vec2 blockHalf = vec2(blockHalfX, blockHalfZ);

  float blockSdf = sdRoundedBox2D(cellLocal, blockHalf, 0.24);
  float inBlock = (1.0 - smoothstep(-aaEdge, aaEdge, blockSdf)) * (1.0 - inPlaza);
  float inRoad = (1.0 - inBlock) * (1.0 - inPlaza);
  float blockRim = exp(-pow(blockSdf / 0.075, 2.0)) * (1.0 - inPlaza) * distFadeDetail;

  // 微下沉道路纵深阴影 + 路口渐隐中线
  vec3 outerSurface = roadCol * (1.0 + fineGrain * 0.025 + macroTone * 0.045);
  float plazaDropShadow = exp(-max(plazaSdf, 0.0) / 0.28) * step(-0.02, plazaSdf);
  float blockDropShadow = exp(-max(blockSdf, 0.0) / 0.24) * step(-0.02, blockSdf) * inRoad;
  outerSurface *= 1.0 - plazaDropShadow * 0.26 - blockDropShadow * 0.18;

  float stopDistX = max(blockHalfX - abs(localX), 0.0);
  float stopDistZ = max(blockHalfZ - abs(localZ), 0.0);
  float taperAlongZ = smoothstep(0.12, 0.78, stopDistZ) * (1.0 - onRoadZ);
  float taperAlongX = smoothstep(0.12, 0.78, stopDistX) * (1.0 - onRoadX);
  float laneLineX = (1.0 - smoothstep(0.014, 0.036, roadAxisDistX)) * onRoadX * taperAlongZ;
  float laneLineZ = (1.0 - smoothstep(0.014, 0.036, roadAxisDistZ)) * onRoadZ * taperAlongX;
  float roadCenterHairline = max(laneLineX, laneLineZ) * inRoad * distFadeDetail;
  outerSurface = mix(outerSurface, lineCol, roadCenterHairline * mix(0.32, 0.20, uNightFactor));

  // 铺设街区石材人行道基底
  vec3 blk = blockBaseCol * (1.0 + fineGrain * 0.03);
  outerSurface = mix(outerSurface, blk, inBlock);
  outerSurface = mix(outerSurface, curbHighlight, blockRim * 0.34);

  vec3 col = mix(outerSurface, plazaSurface, inPlaza);

  // 极克制建筑比例刻度微底纹
  float majorGrid = max(aaGridAxis(p.x, 10.0, 0.018, pxStepXZ.x), aaGridAxis(p.y, 10.0, 0.018, pxStepXZ.y));
  col = mix(col, curbHighlight, majorGrid * 0.12 * (1.0 - inPlaza) * distFadeDetail);

  // 夜景 / 黄昏：精致售楼处光纤道路脉络与广场收边暖金细线
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.45, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    float radialAtten = 1.0 - smoothstep(0.28, 0.88, rNorm);
    float plazaFiberRim = exp(-pow(plazaSdf / 0.036, 2.0));
    col += electronicAmber * plazaFiberRim * 0.11 * duskOrNight;
    col += mix(electronicAmber, electronicCool, 0.22) * roadCenterHairline * 0.08 * duskOrNight * radialAtten;
  }

  if (uRainFactor > 0.01) {
    float wetArea = clamp(inRoad + inPlaza * 0.45, 0.0, 1.0);
    col = mix(col, col * 0.84 + uHorizonColor * 0.14, wetArea * uRainFactor * 0.55);
  }
  if (uSnowFactor > 0.01) {
    vec3 frostCol = srgbToLin(vec3(0.88, 0.91, 0.96)) * mix(1.0, 0.24, uNightFactor);
    col = mix(col, frostCol, (inBlock * 0.4 + inPlaza * 0.2) * uSnowFactor * 0.36);
  }

  return col;
}

// ============================================================================
// 园林实体沙盘地坪基底（零平面假绿草坪、零 2D 画线！）：
// - 内圈：清透温润意大利石灰华错缝庭院大板 + 禅意砾石暗槽收边；
// - 外圈：沉稳极简美术馆沙盘石材台面，承托真 3D 4 层莫兰迪石灰华阶梯台地 + 镜面水池 + 白模树阵 + 庭院地灯！
// ============================================================================
vec3 evalGardenTableBase(vec2 p, float rNorm, vec2 pxStepXZ) {
  vec3 terraceCol = blendTimeColor(
    vec3(0.935, 0.914, 0.878),
    vec3(0.565, 0.478, 0.425),
    vec3(0.098, 0.112, 0.136)
  );
  vec3 copingCol = blendTimeColor(
    vec3(0.975, 0.960, 0.934),
    vec3(0.695, 0.592, 0.515),
    vec3(0.168, 0.184, 0.212)
  );
  vec3 gravelCol = blendTimeColor(
    vec3(0.815, 0.798, 0.764),
    vec3(0.415, 0.370, 0.355),
    vec3(0.072, 0.084, 0.102)
  );
  // 外围沙盘展桌底面：白天清透浅石灰华暖白、黄昏暮蓝暖石过渡、夜晚深邃午夜石板（绝无廉价饱和假绿！）
  vec3 tableBaseCol = blendTimeColor(
    vec3(0.872, 0.858, 0.824),
    vec3(0.355, 0.335, 0.372),
    vec3(0.056, 0.076, 0.084)
  );
  vec3 tickCol = blendTimeColor(
    vec3(0.70, 0.69, 0.65),
    vec3(0.72, 0.58, 0.46),
    vec3(0.24, 0.30, 0.30)
  );
  vec3 warmLampCol = srgbToLin(vec3(1.0, 0.82, 0.52));

  float aaEdge = max(length(pxStepXZ) * 1.1, 0.028);
  float distFadeDetail = 1.0 - smoothstep(0.42, 0.90, rNorm);
  float fineGrain = (valueNoise(p * 4.6) * 0.55 + valueNoise(p * 14.0) * 0.45) - 0.5;
  float pebbleGrain = (valueNoise(p * 24.0) * 0.6 + valueNoise(p * 46.0) * 0.4) - 0.5;

  // 紧贴底座的意大利洞石庭院大板露台 + 36cm 建筑砾石暗槽
  vec2 terraceHalf = uPedestalHalfXZ + vec2(uCourtyardW);
  float terraceSdf = sdRoundedBox2D(p, terraceHalf, 0.28);
  float gravelW = 0.36;
  float inTerrace = 1.0 - smoothstep(-aaEdge, aaEdge, terraceSdf);
  float inGravel = smoothstep(-aaEdge, aaEdge, terraceSdf)
                 * (1.0 - smoothstep(gravelW - aaEdge, gravelW + aaEdge, terraceSdf));
  float inTable = smoothstep(gravelW - aaEdge, gravelW + aaEdge, terraceSdf);

  float rowIdx = floor(p.y / 0.88);
  float staggerX = p.x + mod(rowIdx, 2.0) * 0.68;
  vec2 slabId = vec2(floor(staggerX / 1.36), rowIdx);
  float slabTone = (hash12(slabId) - 0.5) * 0.044;
  float slabJoint = max(aaGridAxis(staggerX, 1.36, 0.018, pxStepXZ.x), aaGridAxis(p.y, 0.88, 0.018, pxStepXZ.y));

  vec3 terraceSurface = terraceCol * (1.0 + slabTone + fineGrain * 0.038);
  terraceSurface = mix(terraceSurface, terraceSurface * 0.85, slabJoint * 0.45);

  float copingBand = smoothstep(-0.30, -0.24, terraceSdf) * (1.0 - smoothstep(-0.02, 0.02, terraceSdf));
  float copingGroove = exp(-pow((terraceSdf + 0.28) / 0.028, 2.0));
  terraceSurface = mix(terraceSurface, copingCol, copingBand * 0.38);
  terraceSurface *= 1.0 - copingGroove * 0.12;

  vec3 gravelSurface = gravelCol * (1.0 + pebbleGrain * 0.14 + fineGrain * 0.04);
  float terraceDropShadow = exp(-max(terraceSdf, 0.0) / 0.18) * step(-0.02, terraceSdf);
  gravelSurface *= 1.0 - terraceDropShadow * 0.26;

  // 外围纯净高定石材沙盘展台（极细微石纹 + 5m 建筑比例微十字标，衬托真 3D 立体台地与镜面水池）
  float macroStone = fbm3(p * 0.08) - 0.5;
  vec3 tableSurface = tableBaseCol * (1.0 + macroStone * 0.08 + fineGrain * 0.04);
  float gravelOuterShadow = exp(-max(terraceSdf - gravelW, 0.0) / 0.22) * step(gravelW - 0.02, terraceSdf);
  tableSurface *= 1.0 - gravelOuterShadow * 0.16;

  vec2 crossP = abs(fract(p / 5.0 + 0.5) - 0.5) * 5.0;
  float crossArmX = (1.0 - smoothstep(0.010, 0.026, crossP.y)) * (1.0 - smoothstep(0.16, 0.20, crossP.x));
  float crossArmZ = (1.0 - smoothstep(0.010, 0.026, crossP.x)) * (1.0 - smoothstep(0.16, 0.20, crossP.y));
  float crossTick = max(crossArmX, crossArmZ) * distFadeDetail;
  tableSurface = mix(tableSurface, tickCol, crossTick * 0.22);

  vec3 col = terraceSurface * inTerrace + gravelSurface * inGravel + tableSurface * inTable;

  // 夜景 / 黄昏：庭院露台收边极纤细暖金轮廓线
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.42, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    float terraceFiberGlow = exp(-pow(terraceSdf / 0.034, 2.0));
    col += warmLampCol * terraceFiberGlow * 0.075 * duskOrNight;
  }

  if (uRainFactor > 0.01) {
    float wetStone = clamp(inTerrace + inGravel * 0.6, 0.0, 1.0);
    col = mix(col, col * 0.85 + uHorizonColor * 0.13, wetStone * uRainFactor * 0.52);
  }
  if (uSnowFactor > 0.01) {
    vec3 frostCol = srgbToLin(vec3(0.88, 0.91, 0.95)) * mix(1.0, 0.24, uNightFactor);
    col = mix(col, frostCol, (0.28 + 0.24 * inTable) * uSnowFactor * 0.40);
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

  // 2. 全视角无分支安全解析求交（在均匀控制流内仅调用一次 fwidth）
  float camAbove = step(uGroundY + 0.02, cameraPosition.y);
  float safeRayY = min(viewDir.y, -0.015);
  float tPlane = max((uGroundY - cameraPosition.y) / safeRayY, 0.0);
  vec3 hitPos = cameraPosition + viewDir * tPlane;
  vec2 localXZ = hitPos.xz - uCenterXZ;
  vec2 pxStepXZ = max(fwidth(localXZ), vec2(1e-4));

  float boxDist = sdBox2D(localXZ, uPedestalHalfXZ);
  float rCirc = length(localXZ) / max(uScaleRadius, 12.0);
  float outerSpan = max(uScaleRadius - max(uPedestalHalfXZ.x, uPedestalHalfXZ.y), 8.0);
  float rBox = max(boxDist, 0.0) / outerSpan;
  float rNorm = mix(rCirc, rBox, 0.44);

  // 地平线低掠角柔和消隐 + 展厅聚光灯级丝滑径向雾化（0 硬切圆边、0 水平线切痕）
  float rayDownMask = smoothstep(-0.006, -0.065, viewDir.y) * camAbove;
  float radialFade = pow(1.0 - smoothstep(0.24, 0.94, rNorm), 1.55);
  float floorAlpha = clamp(radialFade * rayDownMask * uDioramaReveal, 0.0, 1.0);

  vec3 col = skyCol;
  if (floorAlpha > 0.001) {
    vec3 dioramaCol = uGardenMode < 0.5
      ? evalCityTableBase(localXZ, rNorm, pxStepXZ)
      : evalGardenTableBase(localXZ, rNorm, pxStepXZ);

    dioramaCol *= uWeatherDim;

    // 3. 精确矩形双层建筑展台落地接触阴影 AO + 夜晚/黄昏 3000K 底座暖金溢光晕
    float dEdge = max(boxDist, 0.0);
    float tightAo = mix(0.40, 0.56, uNightFactor) * exp(-dEdge / 0.34);
    float midAo = mix(0.20, 0.30, uNightFactor) * exp(-dEdge / 1.45);
    float underPedestal = 1.0 - smoothstep(-0.28, 0.08, boxDist);
    float aoFactor = mix(clamp(1.0 - tightAo - midAo, 0.24, 1.0), 0.36, underPedestal * 0.72);
    dioramaCol *= aoFactor;

    float warmGlowMask = clamp(uNightWeight + uSunsetWeight * 0.45, 0.0, 1.0);
    if (warmGlowMask > 0.04) {
      float warmSpill = exp(-dEdge / 1.25) * smoothstep(-0.08, 0.22, boxDist);
      dioramaCol += srgbToLin(vec3(0.96, 0.76, 0.46)) * warmSpill * 0.105 * warmGlowMask;
    }

    // 柔和暗角呼应
    float radSq = dot(vScreenNdc * vec2(0.8, 0.9), vScreenNdc * vec2(0.8, 0.9));
    float floorVig = 1.0 - smoothstep(0.44, 1.68, radSq) * (uVignetteStrength * 0.48);
    dioramaCol *= floorVig;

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
 * Issue #661：全项目通用「高定真 3D 售楼处实体沙盘」控制器（100% 程序化几何与 GLSL，零外部全景照片）。
 * - 统一无影棚天幕 + 地坪基底（1 DC，1-for-1 替代纯天幕穹顶，零净增基础开销）；
 * - `city`（城市实体沙盘）：+2~3 DC（40–56 栋真 3D 半透明磨砂白模建筑群 + 3000K 微光街灯 + 夜/暮光晕）；
 * - `garden`（园林实体沙盘）：+5~6 DC（4 层真 3D 莫兰迪石灰华阶梯台地 + 微下沉镜面水池 + 30+ 建筑模型风白模树阵 + 16 盏庭院地灯）；
 * - `pure`（极简苹果无影棚）与 2D 蓝图态均严格完全隐退（0 DC）。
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
      uHorizonColor: { value: new THREE.Color(0x16243d) },
      uFloorColor: { value: new THREE.Color(0x070b14) },
      uHaloColor: { value: new THREE.Color(0x2c456e) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.6).normalize() },
      uHaloStrength: { value: 0.48 },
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

  // 真 3D 实体沙盘立体建筑/景观子层（各自严格合批/实例化，未激活模式 0 Draw Calls）
  const cityVolumes = createCityDioramaVolumes(bounds);
  const gardenVolumes = createGardenDioramaVolumes(bounds);
  root.add(cityVolumes.root, gardenVolumes.root);

  const metadata: SceneSurroundingsMetadata = {
    kind,
    // 城市：1 基底 + 3 立体（夜）= 4 DC；园林：1 基底 + 6 立体（夜）= 7 DC（严格 <= +10 DC 预算）
    drawCallBudget: kind === 'villa_garden' ? 7 : 4,
    domeRadiusM: bounds.domeRadiusM,
    groundRadiusM: bounds.scaleRadiusM,
    groundY: bounds.groundY,
    pedestalBounds: bounds,
    towerCount: cityVolumes.towerCount,
    streetLampCount: cityVolumes.lampCount,
    terraceLayerCount: gardenVolumes.terraceLayerCount,
    hasMirrorPool: gardenVolumes.hasMirrorPool,
    treeCount: gardenVolumes.treeCount,
    canopyClusterCount: gardenVolumes.treeCount * 5,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: gardenVolumes.bollardCount,
    towerFootprintsM: cityVolumes.towerFootprintsM,
    gardenObstaclesM: gardenVolumes.gardenObstaclesM,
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

    if (!visible || style === 'pure') {
      cityVolumes.root.visible = false;
      gardenVolumes.root.visible = false;
      return;
    }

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

    const volParams = {
      solar: params.solar,
      dayWeight: weights.day,
      sunsetWeight: weights.sunset,
      nightWeight: weights.night,
      nightFactor: domeMat.uniforms.uNightFactor.value as number,
      reveal: safeReveal,
      weatherDim: domeMat.uniforms.uWeatherDim.value as number,
      elapsedSec: params.elapsedSec,
      centerX: cx,
      centerZ: cz,
    };

    cityVolumes.update({ ...volParams, visible: style === 'city' });
    gardenVolumes.update({ ...volParams, visible: style === 'garden' });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cityVolumes.dispose();
    gardenVolumes.dispose();
    domeGeo.dispose();
    domeMat.dispose();
    root.clear();
  };

  return { root, kind, metadata, update, dispose };
}
