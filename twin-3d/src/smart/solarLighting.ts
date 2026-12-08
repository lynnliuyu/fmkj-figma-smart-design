import * as THREE from 'three';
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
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
}

const KEYFRAMES: SolarKeyframe[] = [
  {
    hour: 0.0,
    keyHex: 0x9ab4d6,
    keyIntensity: 0.11,
    hemiSkyHex: 0x1b2232,
    hemiGroundHex: 0x050609,
    hemiIntensity: 0.08,
    fillHex: 0x3b4456,
    fillIntensity: 0.02,
    rimHex: 0x90a8cc,
    rimIntensity: 0.07,
    beamHex: 0xc8daf0,
    beamIntensity: 0.14,
    shadowOpacity: 0.68,
    exposure: 0.88,
    envIntensity: 0.075,
  },
  {
    hour: 5.5,
    keyHex: 0xe2e5ec,
    keyIntensity: 0.22,
    hemiSkyHex: 0x343844,
    hemiGroundHex: 0x101216,
    hemiIntensity: 0.16,
    fillHex: 0x707582,
    fillIntensity: 0.05,
    rimHex: 0xe6e8f0,
    rimIntensity: 0.11,
    beamHex: 0xe8ebf2,
    beamIntensity: 0.2,
    shadowOpacity: 0.56,
    exposure: 0.92,
    envIntensity: 0.09,
  },
  {
    hour: 7.5, // 晨曦微光（东向斜阳 + 纯净中性天光补光）
    keyHex: 0xffe4c4,
    keyIntensity: 1.85,
    hemiSkyHex: 0xe6e7ea,
    hemiGroundHex: 0x525255,
    hemiIntensity: 0.54,
    fillHex: 0xd8d9dc,
    fillIntensity: 0.18,
    rimHex: 0xfff3e2,
    rimIntensity: 0.26,
    beamHex: 0xffe5bd,
    beamIntensity: 0.66,
    shadowOpacity: 0.38,
    exposure: 1.0,
    envIntensity: 0.32,
  },
  {
    hour: 10.5, // 上午晴空（强直射暖白日光 + 中性天光，彻底杜绝蓝色偏色）
    keyHex: 0xfff6e8,
    keyIntensity: 2.25,
    hemiSkyHex: 0xecedf0,
    hemiGroundHex: 0x5c5c5e,
    hemiIntensity: 0.58,
    fillHex: 0xdcdde0,
    fillIntensity: 0.18,
    rimHex: 0xffffff,
    rimIntensity: 0.24,
    beamHex: 0xfff2d6,
    beamIntensity: 0.7,
    shadowOpacity: 0.4,
    exposure: 1.0,
    envIntensity: 0.34,
  },
  {
    hour: 13.2, // 正午日间高阳（通透立体阴影，中性建筑白模还原度最高）
    keyHex: 0xfff9f0,
    keyIntensity: 2.38,
    hemiSkyHex: 0xf0f1f4,
    hemiGroundHex: 0x626265,
    hemiIntensity: 0.6,
    fillHex: 0xe0e1e4,
    fillIntensity: 0.18,
    rimHex: 0xffffff,
    rimIntensity: 0.22,
    beamHex: 0xfff7e2,
    beamIntensity: 0.66,
    shadowOpacity: 0.4,
    exposure: 1.0,
    envIntensity: 0.35,
  },
  {
    hour: 16.0, // 午后暖阳
    keyHex: 0xffd9a4,
    keyIntensity: 2.25,
    hemiSkyHex: 0xdcd8d4,
    hemiGroundHex: 0x695443,
    hemiIntensity: 0.52,
    fillHex: 0xe2c4a2,
    fillIntensity: 0.16,
    rimHex: 0xffe4bc,
    rimIntensity: 0.28,
    beamHex: 0xffcc82,
    beamIntensity: 0.78,
    shadowOpacity: 0.44,
    exposure: 0.99,
    envIntensity: 0.31,
  },
  {
    hour: 17.75, // 黄昏黄金低斜阳（电影级强明暗比 + 超长黄金投影）
    keyHex: 0xff9244,
    keyIntensity: 2.55,
    hemiSkyHex: 0x5d5362,
    hemiGroundHex: 0x472412,
    hemiIntensity: 0.34,
    fillHex: 0xc88452,
    fillIntensity: 0.11,
    rimHex: 0xffb874,
    rimIntensity: 0.32,
    beamHex: 0xffa44a,
    beamIntensity: 0.9,
    shadowOpacity: 0.54,
    exposure: 0.96,
    envIntensity: 0.22,
  },
  {
    hour: 19.2, // 暮色微昏
    keyHex: 0xb69fb2,
    keyIntensity: 0.34,
    hemiSkyHex: 0x2a2936,
    hemiGroundHex: 0x0c0b10,
    hemiIntensity: 0.16,
    fillHex: 0x4f4c58,
    fillIntensity: 0.045,
    rimHex: 0xb8a8ba,
    rimIntensity: 0.1,
    beamHex: 0xc8b4c4,
    beamIntensity: 0.2,
    shadowOpacity: 0.6,
    exposure: 0.91,
    envIntensity: 0.11,
  },
  {
    hour: 22.0, // 静谧深夜（深邃冷月暗调，压低环境底亮让 2700K-3000K 室内暖光成为绝对主角）
    keyHex: 0x9ab4d6,
    keyIntensity: 0.11,
    hemiSkyHex: 0x1b2232,
    hemiGroundHex: 0x050609,
    hemiIntensity: 0.08,
    fillHex: 0x3b4456,
    fillIntensity: 0.02,
    rimHex: 0x90a8cc,
    rimIntensity: 0.07,
    beamHex: 0xc8daf0,
    beamIntensity: 0.14,
    shadowOpacity: 0.68,
    exposure: 0.88,
    envIntensity: 0.075,
  },
  {
    hour: 24.0,
    keyHex: 0x9ab4d6,
    keyIntensity: 0.11,
    hemiSkyHex: 0x1b2232,
    hemiGroundHex: 0x050609,
    hemiIntensity: 0.08,
    fillHex: 0x3b4456,
    fillIntensity: 0.02,
    rimHex: 0x90a8cc,
    rimIntensity: 0.07,
    beamHex: 0xc8daf0,
    beamIntensity: 0.14,
    shadowOpacity: 0.68,
    exposure: 0.88,
    envIntensity: 0.075,
  },
];

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColorHex(hexA: number, hexB: number, t: number): THREE.Color {
  return new THREE.Color(hexA).lerp(new THREE.Color(hexB), t);
}

/**
 * 真实物理太阳/月亮轨迹与天气光学衰减计算器：
 * - 06:00 -> 18:40 太阳自东(+X)经南(+Z)高空弧线西落(-X)，日出/日落仰角低至 12°~15° 产生超长斜向阴影，
 *   正午仰角升至 60° 产生短促锐利建筑阴影；
 * - 19:00 -> 05:30 月亮沿东北偏高空缓慢行进，提供柔和银蓝冷月影并让室内灯光成为绝对主角；
 * - 天气（多云/细雨/飘雪/轻雾）同步物理衰减直射太阳光、抬升漫反射或叠加雨雪冷调反光。
 */
export function computePhysicalSolarLighting(
  solarHour: number,
  weather: WeatherType
): PhysicalSolarLighting {
  const h = ((solarHour % 24) + 24) % 24;

  // 1. 插值关键帧光学参数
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
    azimuthDeg = lerpNum(84, 272, dayProgress);
    const arc = Math.sin(dayProgress * Math.PI);
    elevationDeg = 10 + arc * 52; // 日出/黄昏 12~16° 长影，正午 62° 高阳
  } else {
    // 夜间月亮从东北偏东向东南缓缓移动（34~42° 优雅月影角度）
    const nightProgress = h >= 19.0 ? (h - 19.0) / 10.8 : (h + 5.0) / 10.8;
    azimuthDeg = lerpNum(56, 128, clamp(nightProgress, 0, 1));
    elevationDeg = 34 + Math.sin(clamp(nightProgress, 0, 1) * Math.PI) * 10;
  }

  const azRad = THREE.MathUtils.degToRad(azimuthDeg);
  const elRad = THREE.MathUtils.degToRad(elevationDeg);
  const cosEl = Math.cos(elRad);
  // 0°=北(-Z), 90°=东(+X), 180°=南(+Z), 270°=西(-X)
  const sunDir = new THREE.Vector3(
    Math.sin(azRad) * cosEl,
    Math.sin(elRad),
    -Math.cos(azRad) * cosEl
  ).normalize();

  const keyColor = lerpColorHex(kfA.keyHex, kfB.keyHex, t);
  const hemiSkyColor = lerpColorHex(kfA.hemiSkyHex, kfB.hemiSkyHex, t);
  const hemiGroundColor = lerpColorHex(kfA.hemiGroundHex, kfB.hemiGroundHex, t);
  const fillColor = lerpColorHex(kfA.fillHex, kfB.fillHex, t);
  const rimColor = lerpColorHex(kfA.rimHex, kfB.rimHex, t);
  const beamColor = lerpColorHex(kfA.beamHex, kfB.beamHex, t);

  let keyIntensity = lerpNum(kfA.keyIntensity, kfB.keyIntensity, t);
  let hemiIntensity = lerpNum(kfA.hemiIntensity, kfB.hemiIntensity, t);
  let fillIntensity = lerpNum(kfA.fillIntensity, kfB.fillIntensity, t);
  let rimIntensity = lerpNum(kfA.rimIntensity, kfB.rimIntensity, t);
  let beamIntensity = lerpNum(kfA.beamIntensity, kfB.beamIntensity, t);
  let shadowOpacity = lerpNum(kfA.shadowOpacity, kfB.shadowOpacity, t);
  let exposure = lerpNum(kfA.exposure, kfB.exposure, t);
  let envIntensity = lerpNum(kfA.envIntensity, kfB.envIntensity, t);
  let weatherFactor = 1.0;

  // 3. 天气光学衰减与中性氛围调制（保持真实阴雨雪雾质感，无蓝色偏色）
  if (weather === 'cloudy') {
    keyIntensity *= 0.48;
    hemiIntensity *= 1.16;
    fillIntensity *= 1.1;
    shadowOpacity *= 0.56;
    weatherFactor = 0.28;
    keyColor.lerp(new THREE.Color(0xd6d7da), 0.35);
    hemiSkyColor.lerp(new THREE.Color(0xa6a8ac), 0.3);
  } else if (weather === 'rain') {
    keyIntensity *= 0.32;
    hemiIntensity *= 0.92;
    fillIntensity *= 0.95;
    shadowOpacity *= 0.42;
    exposure *= 0.95;
    envIntensity *= 1.15; // 湿润反光略增
    weatherFactor = 0.1;
    keyColor.lerp(new THREE.Color(0x9ea1a6), 0.45);
    hemiSkyColor.lerp(new THREE.Color(0x63666c), 0.45);
  } else if (weather === 'snow') {
    keyIntensity *= 0.45;
    hemiIntensity *= 1.24;
    fillIntensity *= 1.2;
    shadowOpacity *= 0.5;
    weatherFactor = 0.18;
    keyColor.lerp(new THREE.Color(0xeeeff2), 0.42);
    hemiSkyColor.lerp(new THREE.Color(0xdcdde0), 0.35);
    hemiGroundColor.lerp(new THREE.Color(0x8e9094), 0.35); // 雪地柔白漫反射补光
  } else if (weather === 'fog') {
    keyIntensity *= 0.38;
    hemiIntensity *= 1.12;
    shadowOpacity *= 0.44;
    weatherFactor = 0.22;
    keyColor.lerp(new THREE.Color(0xd8d9dc), 0.38);
    hemiSkyColor.lerp(new THREE.Color(0xb4b6ba), 0.38);
  }

  return {
    sunDir,
    elevationDeg,
    azimuthDeg,
    isNightLunar,
    keyColor,
    keyIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    fillColor,
    fillIntensity,
    rimColor,
    rimIntensity,
    shadowOpacity,
    exposure,
    envIntensity,
    beamColorHex: beamColor.getHex(),
    beamIntensity,
    weatherFactor,
  };
}
