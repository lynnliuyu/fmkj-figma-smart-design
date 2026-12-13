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
  keyHex: 0x9ec0ee,
  keyIntensity: 0.16,
  hemiSkyHex: 0x8eb2e6,
  hemiGroundHex: 0xffd1a3,
  hemiIntensity: 0.072,
  fillHex: 0xffd7b0,
  fillIntensity: 0.16,
  rimHex: 0x94beff,
  rimIntensity: 0.54,
  beamHex: 0xaac4e6,
  beamIntensity: 0.08,
  shadowOpacity: 0.74,
  exposure: 0.97,
  envIntensity: 0.052,
  indoorWarmBalance: 1.0,
  backdropZenithHex: 0x0a101c,
  backdropHorizonHex: 0x203048,
  backdropFloorHex: 0x0e1522,
  backdropHaloHex: 0x3a577c,
  backdropHaloStrength: 0.52,
  backdropVignetteStrength: 0.3,
};

const KEYFRAMES: SolarKeyframe[] = [
  moonlight,
  {
    hour: 5.2, // 黎明前静谧蓝调
    keyHex: 0xb9cce8,
    keyIntensity: 0.19,
    hemiSkyHex: 0x95aed2,
    hemiGroundHex: 0xe3bfa2,
    hemiIntensity: 0.11,
    fillHex: 0xf0d6be,
    fillIntensity: 0.17,
    rimHex: 0xc2d4f0,
    rimIntensity: 0.44,
    beamHex: 0xc8d8ec,
    beamIntensity: 0.14,
    shadowOpacity: 0.64,
    exposure: 0.95,
    envIntensity: 0.085,
    indoorWarmBalance: 0.88,
    backdropZenithHex: 0x131d30,
    backdropHorizonHex: 0x354761,
    backdropFloorHex: 0x17202e,
    backdropHaloHex: 0x7084a0,
    backdropHaloStrength: 0.38,
    backdropVignetteStrength: 0.3,
  },
  {
    hour: 6.4, // 破晓初露（东方微暖 + 冷青薄雾过渡）
    keyHex: 0xffd1a3,
    keyIntensity: 1.18,
    hemiSkyHex: 0xb8cee4,
    hemiGroundHex: 0x807268,
    hemiIntensity: 0.36,
    fillHex: 0xc6d6ea,
    fillIntensity: 0.21,
    rimHex: 0xffe4c4,
    rimIntensity: 0.34,
    beamHex: 0xffd09c,
    beamIntensity: 0.48,
    shadowOpacity: 0.52,
    exposure: 0.96,
    envIntensity: 0.22,
    indoorWarmBalance: 0.58,
    backdropZenithHex: 0x4b607a,
    backdropHorizonHex: 0xb8bcc2,
    backdropFloorHex: 0x627082,
    backdropHaloHex: 0xffd9b3,
    backdropHaloStrength: 0.42,
    backdropVignetteStrength: 0.22,
  },
  {
    hour: 7.5, // 晨曦（06:30–08:30：低角度清透东升暖白光 + 微凉青灰天光暗部）
    keyHex: 0xffe3bd,
    keyIntensity: 1.98,
    hemiSkyHex: 0xd0dfef,
    hemiGroundHex: 0x696460,
    hemiIntensity: 0.5,
    fillHex: 0xc2d4ea,
    fillIntensity: 0.22,
    rimHex: 0xfff0da,
    rimIntensity: 0.28,
    beamHex: 0xffdfb2,
    beamIntensity: 0.56,
    shadowOpacity: 0.46,
    exposure: 0.97,
    envIntensity: 0.31,
    indoorWarmBalance: 0.36,
    backdropZenithHex: 0x8195ad,
    backdropHorizonHex: 0xd7dde3,
    backdropFloorHex: 0x9aa6b4,
    backdropHaloHex: 0xffe8cb,
    backdropHaloStrength: 0.4,
    backdropVignetteStrength: 0.16,
  },
  {
    hour: 9.8, // 上午清朗（暖白晴光 + 干净建筑影调）
    keyHex: 0xfff4e4,
    keyIntensity: 2.24,
    hemiSkyHex: 0xdbe6f5,
    hemiGroundHex: 0x888179,
    hemiIntensity: 0.56,
    fillHex: 0xd7dee8,
    fillIntensity: 0.19,
    rimHex: 0xfffaf2,
    rimIntensity: 0.24,
    beamHex: 0xfff0d2,
    beamIntensity: 0.52,
    shadowOpacity: 0.45,
    exposure: 0.96,
    envIntensity: 0.35,
    indoorWarmBalance: 0.18,
    backdropZenithHex: 0xd0d6de,
    backdropHorizonHex: 0xefede8,
    backdropFloorHex: 0xcac8c3,
    backdropHaloHex: 0xfff9f0,
    backdropHaloStrength: 0.32,
    backdropVignetteStrength: 0.12,
  },
  {
    hour: 13.0, // 正午/日间（10:00–15:30：通透立体高阳阴影，克制室内人工泛光避免发灰过曝）
    keyHex: 0xfff6ea,
    keyIntensity: 2.28,
    hemiSkyHex: 0xdce7f6,
    hemiGroundHex: 0x9b9084,
    hemiIntensity: 0.57,
    fillHex: 0xd9e0e9,
    fillIntensity: 0.17,
    rimHex: 0xffffff,
    rimIntensity: 0.21,
    beamHex: 0xfff4dc,
    beamIntensity: 0.44,
    shadowOpacity: 0.47,
    exposure: 0.94,
    envIntensity: 0.36,
    indoorWarmBalance: 0.14,
    backdropZenithHex: 0xd8dce1,
    backdropHorizonHex: 0xf4f2ed,
    backdropFloorHex: 0xd4d1cb,
    backdropHaloHex: 0xffffff,
    backdropHaloStrength: 0.28,
    backdropVignetteStrength: 0.11,
  },
  {
    hour: 15.6, // 午后斜阳（光色渐暖，投影拉长）
    keyHex: 0xffdeb0,
    keyIntensity: 2.34,
    hemiSkyHex: 0xc8d4e6,
    hemiGroundHex: 0x86705d,
    hemiIntensity: 0.49,
    fillHex: 0xcad6e8,
    fillIntensity: 0.19,
    rimHex: 0xffe4bc,
    rimIntensity: 0.27,
    beamHex: 0xffcf8b,
    beamIntensity: 0.58,
    shadowOpacity: 0.5,
    exposure: 0.96,
    envIntensity: 0.31,
    indoorWarmBalance: 0.28,
    backdropZenithHex: 0xa2aab9,
    backdropHorizonHex: 0xe6dcd0,
    backdropFloorHex: 0xaba39a,
    backdropHaloHex: 0xffe0b2,
    backdropHaloStrength: 0.38,
    backdropVignetteStrength: 0.15,
  },
  {
    hour: 16.9, // 黄金时刻起势（低仰角暖金 + 阴影冷青初现）
    keyHex: 0xffbd76,
    keyIntensity: 2.46,
    hemiSkyHex: 0xa6b9d8,
    hemiGroundHex: 0x8a644b,
    hemiIntensity: 0.44,
    fillHex: 0xa4b9da,
    fillIntensity: 0.22,
    rimHex: 0xffc684,
    rimIntensity: 0.32,
    beamHex: 0xffb362,
    beamIntensity: 0.68,
    shadowOpacity: 0.55,
    exposure: 0.96,
    envIntensity: 0.25,
    indoorWarmBalance: 0.52,
    backdropZenithHex: 0x45526c,
    backdropHorizonHex: 0xb78464,
    backdropFloorHex: 0x4f4544,
    backdropHaloHex: 0xf4b26e,
    backdropHaloStrength: 0.52,
    backdropVignetteStrength: 0.22,
  },
  {
    hour: 17.75, // 黄金日落（16:45–18:45：低仰角暖琥珀斜阳修长投影 + 阴影冷青高级冷暖反差）
    keyHex: 0xff9f4d,
    keyIntensity: 2.52,
    hemiSkyHex: 0x8ea6cc,
    hemiGroundHex: 0x7d5842,
    hemiIntensity: 0.4,
    fillHex: 0x8ba7cf,
    fillIntensity: 0.24,
    rimHex: 0xffb166,
    rimIntensity: 0.34,
    beamHex: 0xffa450,
    beamIntensity: 0.72,
    shadowOpacity: 0.6,
    exposure: 0.96,
    envIntensity: 0.21,
    indoorWarmBalance: 0.74,
    backdropZenithHex: 0x222c44,
    backdropHorizonHex: 0x9b6446,
    backdropFloorHex: 0x2a232d,
    backdropHaloHex: 0xf2a258,
    backdropHaloStrength: 0.64,
    backdropVignetteStrength: 0.25,
  },
  {
    hour: 18.7, // 晚霞落幕（蓝调暮色渐浓，室内暖金接管视觉中心）
    keyHex: 0xd98a64,
    keyIntensity: 0.88,
    hemiSkyHex: 0x7f95be,
    hemiGroundHex: 0x996d53,
    hemiIntensity: 0.22,
    fillHex: 0xa4b8d8,
    fillIntensity: 0.2,
    rimHex: 0xb7a6cc,
    rimIntensity: 0.38,
    beamHex: 0xd89c78,
    beamIntensity: 0.32,
    shadowOpacity: 0.66,
    exposure: 0.94,
    envIntensity: 0.13,
    indoorWarmBalance: 0.88,
    backdropZenithHex: 0x141b2c,
    backdropHorizonHex: 0x4a3946,
    backdropFloorHex: 0x181824,
    backdropHaloHex: 0xa96d54,
    backdropHaloStrength: 0.46,
    backdropVignetteStrength: 0.31,
  },
  {
    hour: 19.6, // 入夜蓝调（冷蓝暮空 + 温暖室内初绽）
    keyHex: 0x9db4d8,
    keyIntensity: 0.25,
    hemiSkyHex: 0x839fc9,
    hemiGroundHex: 0xd4a984,
    hemiIntensity: 0.11,
    fillHex: 0xf4cfa9,
    fillIntensity: 0.18,
    rimHex: 0x9eb9e8,
    rimIntensity: 0.46,
    beamHex: 0xb0c2de,
    beamIntensity: 0.12,
    shadowOpacity: 0.7,
    exposure: 0.95,
    envIntensity: 0.075,
    indoorWarmBalance: 0.96,
    backdropZenithHex: 0x0d1423,
    backdropHorizonHex: 0x243148,
    backdropFloorHex: 0x101624,
    backdropHaloHex: 0x455c7c,
    backdropHaloStrength: 0.44,
    backdropVignetteStrength: 0.33,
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
    backdropZenithColor: new THREE.Color(0x090e18),
    backdropHorizonColor: new THREE.Color(0x192538),
    backdropFloorColor: new THREE.Color(0x0c121d),
    backdropHaloColor: new THREE.Color(0x304968),
    backdropHaloStrength: 0.44,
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
    azimuthDeg = lerpNum(82, 274, dayProgress);
    const arc = Math.sin(dayProgress * Math.PI);
    // 日出/黄金日落低仰角（11°~17°）拉出修长斜影穿透落地窗，正午 60° 立体高阳
    elevationDeg = 10.5 + Math.pow(arc, 0.92) * 50.5;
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
