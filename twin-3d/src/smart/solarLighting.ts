import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { StudioTheme, WeatherType } from '../core/types';

export interface PhysicalSolarLighting {
  /** 从户型中心指向太阳/月亮的单位向量（Y >= 0 表示在地平线上方） */
  sunDir: THREE.Vector3;
  /** 太阳/月亮仰角（度） */
  elevationDeg: number;
  /** 方位角（度，0=北/-Z, 90=东/+X, 180=南/+Z, 270=西/-X） */
  azimuthDeg: number;
  isNightLunar: boolean;
  keyColor: THREE.Color;
  keyIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  rimColor: THREE.Color;
  rimIntensity: number;
  shadowOpacity: number;
  exposure: number;
  envIntensity: number;
  /** 传递给 smartEffects3D 的窗洞光束上下文 */
  beamColorHex: number;
  beamIntensity: number;
  weatherFactor: number;
  /** 连续室内人工照明占比（0=强日照克制泛光，1=暗夜室内暖金戏剧主场） */
  indoorWarmBalance: number;
  /** 随日照与天气连续演进的无边摄影棚柔焦纵深背景色板 */
  backdropZenithColor: THREE.Color;
  backdropHorizonColor: THREE.Color;
  backdropFloorColor: THREE.Color;
  backdropHaloColor: THREE.Color;
  backdropHaloStrength: number;
  backdropVignetteStrength: number;
}

export function defaultSolarHourForTheme(theme: StudioTheme): number {
  switch (theme) {
    case 'mist':
      return 7.5; // 07:30 晨曦东照
    case 'sunny':
      return 13.2; // 13:12 日间高阳
    case 'sunset':
      return 17.75; // 17:45 黄金西斜日落
    case 'night':
    default:
      return 22.0; // 22:00 静谧月夜
  }
}

export function themeFromSolarHour(hour: number): StudioTheme {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 6.0 && h < 8.8) return 'mist';
  if (h >= 8.8 && h < 16.4) return 'sunny';
  if (h >= 16.4 && h < 19.3) return 'sunset';
  return 'night';
}

export function formatSolarHour(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const hh = Math.floor(wrapped);
  const mm = Math.round((wrapped - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

interface SolarKeyframe {
  hour: number;
  keyHex: number;
  keyIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  fillHex: number;
  fillIntensity: number;
  rimHex: number;
  rimIntensity: number;
  beamHex: number;
  beamIntensity: number;
  shadowOpacity: number;
  exposure: number;
  envIntensity: number;
  indoorWarmBalance: number;
  backdropZenithHex: number;
  backdropHorizonHex: number;
  backdropFloorHex: number;
  backdropHaloHex: number;
  backdropHaloStrength: number;
  backdropVignetteStrength: number;
}

const moonlight: SolarKeyframe = {
  hour: 0,
  keyHex: 0x8eb4ea,
  keyIntensity: 0.15,
  hemiSkyHex: 0x7da4de,
  hemiGroundHex: 0xffd1a3,
  hemiIntensity: 0.05,
  fillHex: 0xffd5aa,
  fillIntensity: 0.14,
  rimHex: 0x8ab8ff,
  rimIntensity: 0.58,
  beamHex: 0x9ab8e4,
  beamIntensity: 0.0,
  shadowOpacity: 0.78,
  exposure: 0.99,
  envIntensity: 0.048,
  indoorWarmBalance: 1.0,
  backdropZenithHex: 0x05070d,
  backdropHorizonHex: 0x131e32,
  backdropFloorHex: 0x060910,
  backdropHaloHex: 0x263b5c,
  backdropHaloStrength: 0.44,
  backdropVignetteStrength: 0.34,
};

const KEYFRAMES: SolarKeyframe[] = [
  moonlight,
  {
    hour: 5.2, // 黎明前静谧蓝调
    keyHex: 0xb0c8e8,
    keyIntensity: 0.2,
    hemiSkyHex: 0x8faad2,
    hemiGroundHex: 0xdfbaa0,
    hemiIntensity: 0.1,
    fillHex: 0xebd0b8,
    fillIntensity: 0.16,
    rimHex: 0xbad0f0,
    rimIntensity: 0.46,
    beamHex: 0xc8d8ec,
    beamIntensity: 0.1,
    shadowOpacity: 0.66,
    exposure: 0.96,
    envIntensity: 0.085,
    indoorWarmBalance: 0.88,
    backdropZenithHex: 0x0d1526,
    backdropHorizonHex: 0x2a3b56,
    backdropFloorHex: 0x101824,
    backdropHaloHex: 0x5c7596,
    backdropHaloStrength: 0.4,
    backdropVignetteStrength: 0.3,
  },
  {
    hour: 6.4, // 破晓初露（06:24 东向清澈金桃斜阳 + 通透浅晨蓝天光，确保深色文字清晰可读）
    keyHex: 0xffd39e,
    keyIntensity: 1.88,
    hemiSkyHex: 0xb7d4f2,
    hemiGroundHex: 0x7d6f64,
    hemiIntensity: 0.36,
    fillHex: 0xc2d8ee,
    fillIntensity: 0.19,
    rimHex: 0xffe4c0,
    rimIntensity: 0.36,
    beamHex: 0xffd699,
    beamIntensity: 0.92,
    shadowOpacity: 0.58,
    exposure: 0.98,
    envIntensity: 0.23,
    indoorWarmBalance: 0.5,
    backdropZenithHex: 0x9cb9d6,
    backdropHorizonHex: 0xdfd3c4,
    backdropFloorHex: 0xabb8c6,
    backdropHaloHex: 0xffe2b8,
    backdropHaloStrength: 0.56,
    backdropVignetteStrength: 0.14,
  },
  {
    hour: 7.5, // 晨曦（06:30–08:30：低角度清透东升暖白光 + 清爽晨雾天光）
    keyHex: 0xffe3bd,
    keyIntensity: 2.38,
    hemiSkyHex: 0xc8ddf4,
    hemiGroundHex: 0x6f6861,
    hemiIntensity: 0.44,
    fillHex: 0xc2d6ee,
    fillIntensity: 0.19,
    rimHex: 0xfff0da,
    rimIntensity: 0.3,
    beamHex: 0xffe0ac,
    beamIntensity: 0.88,
    shadowOpacity: 0.54,
    exposure: 0.98,
    envIntensity: 0.3,
    indoorWarmBalance: 0.32,
    backdropZenithHex: 0xb2c9e0,
    backdropHorizonHex: 0xe6e0d6,
    backdropFloorHex: 0xbcc5cf,
    backdropHaloHex: 0xffead0,
    backdropHaloStrength: 0.48,
    backdropVignetteStrength: 0.13,
  },
  {
    hour: 9.8, // 上午清朗（高对比度暖白晴光 + 通透冷天光阴影，消除平面发灰感并凸显穿窗阳光束）
    keyHex: 0xfff0d4,
    keyIntensity: 3.04,
    hemiSkyHex: 0xc2daf8,
    hemiGroundHex: 0x726a62,
    hemiIntensity: 0.39,
    fillHex: 0xc4d4e8,
    fillIntensity: 0.13,
    rimHex: 0xfff6e4,
    rimIntensity: 0.28,
    beamHex: 0xffdc8a,
    beamIntensity: 1.08,
    shadowOpacity: 0.64,
    exposure: 0.94,
    envIntensity: 0.29,
    indoorWarmBalance: 0.15,
    backdropZenithHex: 0xc4d7ec,
    backdropHorizonHex: 0xf1efe9,
    backdropFloorHex: 0xd1cec7,
    backdropHaloHex: 0xfff6e2,
    backdropHaloStrength: 0.42,
    backdropVignetteStrength: 0.11,
  },
  {
    hour: 13.0, // 正午/日间（10:00–15:30：高对比通透立体高阳阴影 + 鲜明温暖日光束与地面光斑）
    keyHex: 0xfff4e0,
    keyIntensity: 3.12,
    hemiSkyHex: 0xc6ddfa,
    hemiGroundHex: 0x7d756b,
    hemiIntensity: 0.41,
    fillHex: 0xcbd8e8,
    fillIntensity: 0.12,
    rimHex: 0xffffff,
    rimIntensity: 0.25,
    beamHex: 0xffe092,
    beamIntensity: 1.02,
    shadowOpacity: 0.65,
    exposure: 0.93,
    envIntensity: 0.3,
    indoorWarmBalance: 0.13,
    backdropZenithHex: 0xc8daf0,
    backdropHorizonHex: 0xf5f3ed,
    backdropFloorHex: 0xd6d3cc,
    backdropHaloHex: 0xfff8e8,
    backdropHaloStrength: 0.38,
    backdropVignetteStrength: 0.1,
  },
  {
    hour: 15.6, // 午后斜阳（光色渐暖，斜阳拉长）
    keyHex: 0xffd9a0,
    keyIntensity: 2.78,
    hemiSkyHex: 0xbcd0ea,
    hemiGroundHex: 0x7e6855,
    hemiIntensity: 0.44,
    fillHex: 0xc0d2e8,
    fillIntensity: 0.17,
    rimHex: 0xffe2b4,
    rimIntensity: 0.31,
    beamHex: 0xffcd82,
    beamIntensity: 0.92,
    shadowOpacity: 0.58,
    exposure: 0.98,
    envIntensity: 0.3,
    indoorWarmBalance: 0.28,
    backdropZenithHex: 0x8fa3bd,
    backdropHorizonHex: 0xeadacc,
    backdropFloorHex: 0xa49c94,
    backdropHaloHex: 0xffdca8,
    backdropHaloStrength: 0.48,
    backdropVignetteStrength: 0.14,
  },
  {
    hour: 16.9, // 黄金时刻起势（低仰角暖金 + 冷青阴影反差）
    keyHex: 0xffb866,
    keyIntensity: 2.82,
    hemiSkyHex: 0x8faed6,
    hemiGroundHex: 0x7a563e,
    hemiIntensity: 0.4,
    fillHex: 0x8caad4,
    fillIntensity: 0.21,
    rimHex: 0xffc176,
    rimIntensity: 0.38,
    beamHex: 0xffb357,
    beamIntensity: 1.04,
    shadowOpacity: 0.62,
    exposure: 0.98,
    envIntensity: 0.24,
    indoorWarmBalance: 0.52,
    backdropZenithHex: 0x26324c,
    backdropHorizonHex: 0xc47e57,
    backdropFloorHex: 0x352a2e,
    backdropHaloHex: 0xf8ad60,
    backdropHaloStrength: 0.68,
    backdropVignetteStrength: 0.22,
  },
  {
    hour: 17.75, // 黄金日落（17:36–17:45：低仰角琥珀金长斜阳穿厅而过 + 深蓝暮空与琥珀玫瑰天际线反差）
    keyHex: 0xff943d,
    keyIntensity: 2.98,
    hemiSkyHex: 0x789bd0,
    hemiGroundHex: 0x6b4733,
    hemiIntensity: 0.35,
    fillHex: 0x7699ce,
    fillIntensity: 0.22,
    rimHex: 0xffab59,
    rimIntensity: 0.42,
    beamHex: 0xff9d3c,
    beamIntensity: 1.15,
    shadowOpacity: 0.68,
    exposure: 0.98,
    envIntensity: 0.2,
    indoorWarmBalance: 0.74,
    backdropZenithHex: 0x101526,
    backdropHorizonHex: 0xa85d42,
    backdropFloorHex: 0x11101a,
    backdropHaloHex: 0xf49848,
    backdropHaloStrength: 0.66,
    backdropVignetteStrength: 0.28,
  },
  {
    hour: 18.7, // 晚霞落幕（蓝调暮色渐浓，室内暖金接管视觉中心）
    keyHex: 0xd9845c,
    keyIntensity: 0.88,
    hemiSkyHex: 0x7892be,
    hemiGroundHex: 0x94684e,
    hemiIntensity: 0.2,
    fillHex: 0x9bb2d6,
    fillIntensity: 0.19,
    rimHex: 0xb29fc8,
    rimIntensity: 0.4,
    beamHex: 0xd8946c,
    beamIntensity: 0.36,
    shadowOpacity: 0.7,
    exposure: 0.96,
    envIntensity: 0.12,
    indoorWarmBalance: 0.88,
    backdropZenithHex: 0x0b101e,
    backdropHorizonHex: 0x46323e,
    backdropFloorHex: 0x10101a,
    backdropHaloHex: 0xa6644c,
    backdropHaloStrength: 0.48,
    backdropVignetteStrength: 0.32,
  },
  {
    hour: 19.6, // 入夜蓝调（黑曜石深空初现 + 温暖室内绽放）
    keyHex: 0x92add6,
    keyIntensity: 0.22,
    hemiSkyHex: 0x7c9ac8,
    hemiGroundHex: 0xd4a984,
    hemiIntensity: 0.095,
    fillHex: 0xf0c9a2,
    fillIntensity: 0.16,
    rimHex: 0x94b4e8,
    rimIntensity: 0.5,
    beamHex: 0xa6bcd8,
    beamIntensity: 0.06,
    shadowOpacity: 0.74,
    exposure: 0.97,
    envIntensity: 0.07,
    indoorWarmBalance: 0.96,
    backdropZenithHex: 0x070b15,
    backdropHorizonHex: 0x19253a,
    backdropFloorHex: 0x080c15,
    backdropHaloHex: 0x344a6c,
    backdropHaloStrength: 0.44,
    backdropVignetteStrength: 0.34,
  },
  { ...moonlight, hour: 21.5 },
  { ...moonlight, hour: 24 },
];

const _tmpColor = new THREE.Color();
const _beamColor = new THREE.Color();

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColorHexInto(target: THREE.Color, hexA: number, hexB: number, t: number): THREE.Color {
  target.setHex(hexA);
  _tmpColor.setHex(hexB);
  return target.lerp(_tmpColor, t);
}

export function createPhysicalSolarLightingScratch(): PhysicalSolarLighting {
  return {
    sunDir: new THREE.Vector3(0, 1, 0),
    elevationDeg: 0,
    azimuthDeg: 0,
    isNightLunar: false,
    keyColor: new THREE.Color(),
    keyIntensity: 0,
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    hemiIntensity: 0,
    fillColor: new THREE.Color(),
    fillIntensity: 0,
    rimColor: new THREE.Color(),
    rimIntensity: 0,
    shadowOpacity: 0,
    exposure: 1,
    envIntensity: 0,
    beamColorHex: 0xffffff,
    beamIntensity: 0,
    weatherFactor: 1,
    indoorWarmBalance: 1,
    backdropZenithColor: new THREE.Color(0x05070d),
    backdropHorizonColor: new THREE.Color(0x131e32),
    backdropFloorColor: new THREE.Color(0x060910),
    backdropHaloColor: new THREE.Color(0x263b5c),
    backdropHaloStrength: 0.48,
    backdropVignetteStrength: 0.34,
  };
}

/**
 * 真实物理太阳/月亮轨迹与天气光学衰减计算器：
 * - 06:00 -> 18:55 太阳自东(+X)经南(+Z)高空弧线西落(-X)，晨曦/黄金日落低仰角（11°~18°）拉出修长建筑斜影，
 *   正午升至 60° 呈现通透立体建筑阴影；
 * - 19:00 -> 05:45 月亮沿东北偏高空缓慢行进，提供深邃冷蓝月影与外部轮廓光，衬托室内 2700K–3000K 暖金主场；
 * - 同步输出连续演进的无边摄影棚柔焦纵深背景色板与天气光学衰减，确保拖动滑块全程如电影调光般丝滑无跳变。
 */
export function computePhysicalSolarLighting(
  solarHour: number,
  weather: WeatherType,
  out?: PhysicalSolarLighting
): PhysicalSolarLighting {
  const res = out ?? createPhysicalSolarLightingScratch();
  const h = ((solarHour % 24) + 24) % 24;

  // 1. 插值关键帧光学与背景氛围参数
  let kfA = KEYFRAMES[0];
  let kfB = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
      kfA = KEYFRAMES[i];
      kfB = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, kfB.hour - kfA.hour);
  const t = smoothstep(0, 1, (h - kfA.hour) / span);

  // 2. 物理太阳 / 月亮方位角与仰角（坐标系：+X=东, +Z=南, -X=西, -Z=北）
  const isNightLunar = h < 5.8 || h >= 19.0;
  let azimuthDeg: number;
  let elevationDeg: number;

  if (!isNightLunar) {
    // 太阳日间进度 0 (05:48 东升) -> 0.5 (12:24 正南高点) -> 1.0 (19:00 西落)
    const dayProgress = clamp((h - 5.8) / (19.0 - 5.8), 0, 1);
    // 贴合春夏北纬 ~31° 太阳方位角曲线：11:12 位于东南偏东 (~140°) 直穿东向落地窗，17:36 位于西偏南 (~266°)
    const azEase = clamp(dayProgress - 0.13 * Math.sin(dayProgress * Math.PI * 2), 0, 1);
    azimuthDeg = lerpNum(82, 274, azEase);
    const arc = Math.sin(dayProgress * Math.PI);
    // 晨曦(06:24 ~14.3°)/黄金日落(17:36 ~22.7°)低仰角拉出修长斜阳穿透客厅，正午 ~60.4° 立体高阳
    elevationDeg = 9.5 + Math.pow(arc, 1.22) * 51.5;
  } else {
    // 夜间月亮从东北偏东向东南缓缓移动（32°~42° 静谧月影角度）
    const nightProgress = h >= 19.0 ? (h - 19.0) / 10.8 : (h + 5.0) / 10.8;
    azimuthDeg = lerpNum(54, 126, clamp(nightProgress, 0, 1));
    elevationDeg = 32 + Math.sin(clamp(nightProgress, 0, 1) * Math.PI) * 10;
  }

  const azRad = THREE.MathUtils.degToRad(azimuthDeg);
  const elRad = THREE.MathUtils.degToRad(elevationDeg);
  const cosEl = Math.cos(elRad);
  // 0°=北(-Z), 90°=东(+X), 180°=南(+Z), 270°=西(-X)
  res.sunDir.set(Math.sin(azRad) * cosEl, Math.sin(elRad), -Math.cos(azRad) * cosEl).normalize();

  lerpColorHexInto(res.keyColor, kfA.keyHex, kfB.keyHex, t);
  lerpColorHexInto(res.hemiSkyColor, kfA.hemiSkyHex, kfB.hemiSkyHex, t);
  lerpColorHexInto(res.hemiGroundColor, kfA.hemiGroundHex, kfB.hemiGroundHex, t);
  lerpColorHexInto(res.fillColor, kfA.fillHex, kfB.fillHex, t);
  lerpColorHexInto(res.rimColor, kfA.rimHex, kfB.rimHex, t);
  lerpColorHexInto(_beamColor, kfA.beamHex, kfB.beamHex, t);

  lerpColorHexInto(res.backdropZenithColor, kfA.backdropZenithHex, kfB.backdropZenithHex, t);
  lerpColorHexInto(res.backdropHorizonColor, kfA.backdropHorizonHex, kfB.backdropHorizonHex, t);
  lerpColorHexInto(res.backdropFloorColor, kfA.backdropFloorHex, kfB.backdropFloorHex, t);
  lerpColorHexInto(res.backdropHaloColor, kfA.backdropHaloHex, kfB.backdropHaloHex, t);

  let keyIntensity = lerpNum(kfA.keyIntensity, kfB.keyIntensity, t);
  let hemiIntensity = lerpNum(kfA.hemiIntensity, kfB.hemiIntensity, t);
  let fillIntensity = lerpNum(kfA.fillIntensity, kfB.fillIntensity, t);
  const rimIntensity = lerpNum(kfA.rimIntensity, kfB.rimIntensity, t);
  const beamIntensity = lerpNum(kfA.beamIntensity, kfB.beamIntensity, t);
  let shadowOpacity = lerpNum(kfA.shadowOpacity, kfB.shadowOpacity, t);
  let exposure = lerpNum(kfA.exposure, kfB.exposure, t);
  let envIntensity = lerpNum(kfA.envIntensity, kfB.envIntensity, t);
  const indoorWarmBalance = lerpNum(kfA.indoorWarmBalance, kfB.indoorWarmBalance, t);
  let backdropHaloStrength = lerpNum(kfA.backdropHaloStrength, kfB.backdropHaloStrength, t);
  let backdropVignetteStrength = lerpNum(kfA.backdropVignetteStrength, kfB.backdropVignetteStrength, t);
  let weatherFactor = 1.0;

  // 3. 天气光学衰减与无边摄影棚空气散射调制（保持高级克制影调，零廉价发灰）
  if (weather === 'cloudy') {
    keyIntensity *= 0.48;
    hemiIntensity *= 1.15;
    fillIntensity *= 1.1;
    shadowOpacity *= 0.58;
    weatherFactor = 0.26;
    backdropHaloStrength *= 0.45;
    res.keyColor.lerp(_tmpColor.setHex(0xd6dae0), 0.36);
    res.hemiSkyColor.lerp(_tmpColor.setHex(0xa8b0ba), 0.32);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x6d7785), isNightLunar ? 0.14 : 0.34);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0xc4cbd3), isNightLunar ? 0.12 : 0.38);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0x88919c), isNightLunar ? 0.12 : 0.34);
  } else if (weather === 'rain') {
    keyIntensity *= 0.32;
    hemiIntensity *= 0.92;
    fillIntensity *= 0.95;
    shadowOpacity *= 0.44;
    exposure *= 0.95;
    envIntensity *= 1.12;
    weatherFactor = 0.1;
    backdropHaloStrength *= 0.34;
    backdropVignetteStrength = clamp(backdropVignetteStrength + 0.08, 0.1, 0.52);
    res.keyColor.lerp(_tmpColor.setHex(0x9aa4b2), 0.45);
    res.hemiSkyColor.lerp(_tmpColor.setHex(0x5f6b7d), 0.45);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x1e2a3b), isNightLunar ? 0.35 : 0.48);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0x526478), isNightLunar ? 0.22 : 0.46);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0x283546), isNightLunar ? 0.3 : 0.44);
  } else if (weather === 'snow') {
    keyIntensity *= 0.46;
    hemiIntensity *= 1.22;
    fillIntensity *= 1.18;
    shadowOpacity *= 0.52;
    weatherFactor = 0.18;
    backdropHaloStrength *= 0.55;
    res.keyColor.lerp(_tmpColor.setHex(0xedf1f7), 0.42);
    res.hemiSkyColor.lerp(_tmpColor.setHex(0xd8e0ea), 0.35);
    res.hemiGroundColor.lerp(_tmpColor.setHex(0x90969e), 0.35);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x9fb0c4), isNightLunar ? 0.16 : 0.38);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0xe5ecf4), isNightLunar ? 0.12 : 0.46);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0xbcc8d6), isNightLunar ? 0.12 : 0.42);
  }

  res.elevationDeg = elevationDeg;
  res.azimuthDeg = azimuthDeg;
  res.isNightLunar = isNightLunar;
  res.keyIntensity = keyIntensity;
  res.hemiIntensity = hemiIntensity;
  res.fillIntensity = fillIntensity;
  res.rimIntensity = rimIntensity;
  res.shadowOpacity = shadowOpacity;
  res.exposure = exposure;
  res.envIntensity = envIntensity;
  res.beamColorHex = _beamColor.getHex();
  res.beamIntensity = beamIntensity;
  res.weatherFactor = weatherFactor;
  res.indoorWarmBalance = indoorWarmBalance;
  res.backdropHaloStrength = backdropHaloStrength;
  res.backdropVignetteStrength = backdropVignetteStrength;
  return res;
}

// =========================================================================
// 建筑摄影级体积阳光光柱 & 地板日光光斑着色器/几何体构建器（单窗仅 2 Draw Calls）
// =========================================================================

const VOLUMETRIC_SHAFT_VERT = /* glsl */ `
attribute float aLayerWeight;
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vLayerWeight;

void main() {
  vUv = uv;
  vLayerWeight = aLayerWeight;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const VOLUMETRIC_SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPaneCount;
uniform float uTime;
uniform float uWarmShift;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vLayerWeight;

void main() {
  if (uOpacity <= 0.002) discard;

  // 1. 视角菲涅尔软羽化：彻底消除掠射角纸片硬边感，任意俯仰/环绕角度均为柔和体积雾柱
  float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
  float fresnelSoft = smoothstep(0.04, 0.46, ndotv);

  // 2. 沿光程指数散射衰减 + 窗框入口与地面尾端柔滑羽化
  float entrySoft = smoothstep(0.0, 0.075, vUv.y);
  float tailFade = 1.0 - smoothstep(0.72, 1.0, vUv.y);
  float scatterDecay = exp(-vUv.y * 1.18);

  // 3. 横向柔边羽化 + 窗棂分格光束纹（近窗清晰、远处因太阳张角半影自然融合）
  float sideFeather = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 1.18);
  float innerMask = smoothstep(0.06, 0.16, vUv.x) * smoothstep(0.06, 0.16, 1.0 - vUv.x);
  float panePhase = fract(vUv.x * max(1.0, uPaneCount));
  float distToMullion = min(panePhase, 1.0 - panePhase);
  float mullionSoft = 1.0 - innerMask * (1.0 - smoothstep(0.015, 0.095, distToMullion)) * mix(0.54, 0.16, vUv.y);

  // 4. 极细微空气浮尘慢速漂移光呼吸
  float airShimmer = 0.94 + 0.06 * sin(vUv.y * 8.5 - uTime * 0.42 + vUv.x * 5.2);

  float alpha = uOpacity * vLayerWeight * fresnelSoft * entrySoft * tailFade * scatterDecay * sideFeather * mullionSoft * airShimmer;
  if (alpha <= 0.002) discard;

  // 5. 窗洞核心明亮阳光向空气深处柔和过渡为温润散射色（AdditiveBlending 由 GPU 乘以 alpha）
  vec3 coreTint = mix(uColor, vec3(1.0, 0.96, 0.84), 0.24 * (1.0 - vUv.y));
  vec3 warmTail = uColor * mix(vec3(1.02, 0.93, 0.74), vec3(1.08, 0.82, 0.56), uWarmShift);
  vec3 col = mix(coreTint, warmTail, smoothstep(0.12, 0.85, vUv.y));

  gl_FragColor = vec4(col, alpha);
}
`;

const SUNLIT_FLOOR_POOL_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SUNLIT_FLOOR_POOL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPaneCount;
uniform float uHasTransom;
uniform float uDayBoost;

varying vec2 vUv;

void main() {
  if (uOpacity <= 0.002) discard;

  // 1. 随投影距离自然加宽的太阳半影边缘（近窗锐利、远端柔和）
  float penumbraX = mix(0.055, 0.14, vUv.y);
  float edgeX = smoothstep(0.0, penumbraX, vUv.x) * smoothstep(0.0, penumbraX, 1.0 - vUv.x);
  float edgeY = smoothstep(0.0, 0.065, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));
  float rectCore = edgeX * edgeY;

  // 2. 建筑窗棂柔焦半影格（让地板光斑一眼呈现真实穿窗日光质感）
  float innerMask = smoothstep(0.07, 0.15, vUv.x) * smoothstep(0.07, 0.15, 1.0 - vUv.x);
  float panePhase = fract(vUv.x * max(1.0, uPaneCount));
  float dMullion = min(panePhase, 1.0 - panePhase);
  float mullionWidth = mix(0.024, 0.058, vUv.y);
  float mullionMask = 1.0 - innerMask * (1.0 - smoothstep(mullionWidth * 0.4, mullionWidth * 1.85, dMullion)) * mix(0.66, 0.28, vUv.y);

  float transomMask = 1.0;
  if (uHasTransom > 0.5) {
    float dTransom = abs(vUv.y - 0.56);
    transomMask = 1.0 - (1.0 - smoothstep(0.014, 0.052, dTransom)) * 0.42;
  }

  // 3. 漫反射环境溢光外圈（真实地面漫反射微晕）+ 远端自然衰减
  float falloff = mix(1.0, 0.48, smoothstep(0.2, 0.96, vUv.y));
  float softHalo = smoothstep(0.0, 0.24, vUv.x) * smoothstep(0.0, 0.24, 1.0 - vUv.x)
                 * smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y)) * 0.28;

  float energy = (rectCore * mullionMask * transomMask * 0.92 + softHalo) * falloff;
  float alpha = clamp(uOpacity * energy, 0.0, 0.95);
  if (alpha <= 0.002) discard;

  // 4. 日间温暖香槟金日光池（在浅木/石材地板上清晰跳出）+ 黄昏浓郁琥珀金高饱和日光池
  vec3 dayGold = mix(uColor, vec3(1.0, 0.91, 0.64), 0.34);
  vec3 hotCore = mix(uColor, dayGold, uDayBoost);
  vec3 col = mix(uColor, hotCore, clamp(rectCore * (1.0 - vUv.y * 0.35), 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
}
`;

/** 预分配 4 层体积光柱合批几何体（单窗 16 顶点 / 8 三角形 = 1 Draw Call，原地零 GC 更新） */
export function createVolumetricSunShaftGeometry(): THREE.BufferGeometry {
  const quadCount = 4;
  const positions = new Float32Array(quadCount * 4 * 3);
  const normals = new Float32Array(quadCount * 4 * 3);
  const uvs = new Float32Array(quadCount * 4 * 2);
  const weights = new Float32Array(quadCount * 4);
  const indices: number[] = [];
  const layerWeights = [0.64, 1.0, 0.78, 0.54];

  for (let q = 0; q < quadCount; q++) {
    const vBase = q * 4;
    const uvBase = vBase * 2;
    uvs[uvBase] = 0; uvs[uvBase + 1] = 0;
    uvs[uvBase + 2] = 1; uvs[uvBase + 3] = 0;
    uvs[uvBase + 4] = 0; uvs[uvBase + 5] = 1;
    uvs[uvBase + 6] = 1; uvs[uvBase + 7] = 1;
    const w = layerWeights[q];
    weights[vBase] = w; weights[vBase + 1] = w; weights[vBase + 2] = w; weights[vBase + 3] = w;
    indices.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aLayerWeight', new THREE.BufferAttribute(weights, 1));
  geo.setIndex(indices);
  return geo;
}

const _shaftE1 = new THREE.Vector3();
const _shaftE2 = new THREE.Vector3();
const _shaftNorm = new THREE.Vector3();

function writeShaftQuad(
  posArr: Float32Array,
  normArr: Float32Array,
  quadIdx: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number
): void {
  const base = quadIdx * 12;
  posArr[base] = ax; posArr[base + 1] = ay; posArr[base + 2] = az;
  posArr[base + 3] = bx; posArr[base + 4] = by; posArr[base + 5] = bz;
  posArr[base + 6] = cx; posArr[base + 7] = cy; posArr[base + 8] = cz;
  posArr[base + 9] = dx; posArr[base + 10] = dy; posArr[base + 11] = dz;

  _shaftE1.set(bx - ax, by - ay, bz - az);
  _shaftE2.set(cx - ax, cy - ay, cz - az);
  _shaftNorm.crossVectors(_shaftE1, _shaftE2);
  if (_shaftNorm.lengthSq() < 1e-8) _shaftNorm.set(0, 1, 0);
  else _shaftNorm.normalize();

  for (let v = 0; v < 4; v++) {
    const ni = base + v * 3;
    normArr[ni] = _shaftNorm.x;
    normArr[ni + 1] = _shaftNorm.y;
    normArr[ni + 2] = _shaftNorm.z;
  }
}

export interface VolumetricShaftLayout {
  halfOpenW: number;
  farHalfW: number;
  sillY: number;
  topY: number;
  floorY: number;
  wallInnerZ: number;
  nearZOffset: number;
  farZOffset: number;
  latSlope: number;
}

/** 原地更新单窗 4 层交叉体积光柱顶点与法线（零堆分配） */
export function updateVolumetricSunShaftGeometry(
  geo: THREE.BufferGeometry,
  layout: VolumetricShaftLayout
): void {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;

  const {
    halfOpenW, farHalfW, sillY, topY, floorY,
    wallInnerZ, nearZOffset, farZOffset, latSlope,
  } = layout;
  const safeTopY = Math.max(sillY + 0.18, topY);
  const spanH = safeTopY - sillY;
  const z0 = wallInnerZ + 0.012;
  const floorHitY = floorY + 0.025;

  // Layer 0: 窗顶至远端地面斜射主光帘
  const zFar0 = farZOffset;
  const xFar0 = zFar0 * latSlope;
  writeShaftQuad(
    posArr, normArr, 0,
    -halfOpenW, safeTopY, z0,
    halfOpenW, safeTopY, z0,
    -farHalfW + xFar0, floorHitY, wallInnerZ + zFar0,
    farHalfW + xFar0, floorHitY, wallInnerZ + zFar0
  );

  // Layer 1: 窗中上部核心体积光层（与 Layer 0 平行错层营造厚实光柱体积）
  const y1 = sillY + spanH * 0.66;
  const zFar1 = nearZOffset + (farZOffset - nearZOffset) * 0.72;
  const xFar1 = zFar1 * latSlope;
  const w1 = halfOpenW * 0.94;
  const fw1 = farHalfW * 0.95;
  writeShaftQuad(
    posArr, normArr, 1,
    -w1, y1, z0,
    w1, y1, z0,
    -fw1 + xFar1, floorHitY, wallInnerZ + zFar1,
    fw1 + xFar1, floorHitY, wallInnerZ + zFar1
  );

  // Layer 2: 窗中下部暖雾体积层
  const y2 = sillY + spanH * 0.34;
  const zFar2 = nearZOffset + (farZOffset - nearZOffset) * 0.45;
  const xFar2 = zFar2 * latSlope;
  const w2 = halfOpenW * 0.88;
  const fw2 = farHalfW * 0.9;
  writeShaftQuad(
    posArr, normArr, 2,
    -w2, y2, z0,
    w2, y2, z0,
    -fw2 + xFar2, floorHitY, wallInnerZ + zFar2,
    fw2 + xFar2, floorHitY, wallInnerZ + zFar2
  );

  // Layer 3: 纵深垂直中轴光幕（法线近似水平，与 Layer 0/1/2 正交互补，任意俯仰环绕均呈真实体积厚度）
  const zFar3 = farZOffset * 0.88;
  const xFar3 = zFar3 * latSlope;
  writeShaftQuad(
    posArr, normArr, 3,
    0, safeTopY, z0,
    0, Math.max(floorHitY + 0.06, sillY), z0,
    xFar3, floorHitY + spanH * 0.26, wallInnerZ + zFar3,
    xFar3, floorHitY, wallInnerZ + zFar3
  );

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

export function createVolumetricSunShaftMaterial(paneCount: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VOLUMETRIC_SHAFT_VERT,
    fragmentShader: VOLUMETRIC_SHAFT_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(0xffcf88) },
      uOpacity: { value: 0 },
      uPaneCount: { value: paneCount },
      uTime: { value: 0 },
      uWarmShift: { value: 0 },
    },
  });
}

export function createSunlitFloorPoolMaterial(
  paneCount: number,
  hasTransom: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SUNLIT_FLOOR_POOL_VERT,
    fragmentShader: SUNLIT_FLOOR_POOL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uColor: { value: new THREE.Color(0xffcf88) },
      uOpacity: { value: 0 },
      uPaneCount: { value: paneCount },
      uHasTransom: { value: hasTransom ? 1 : 0 },
      uDayBoost: { value: 0.5 },
    },
  });
}
