import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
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

export interface SceneSurroundingsMetadata {
  kind: SceneSurroundingsKind;
  drawCallBudget: number;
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

export interface SceneSurroundingsController {
  root: THREE.Group;
  kind: SceneSurroundingsKind;
  metadata: SceneSurroundingsMetadata;
  update: (params: {
    solar: PhysicalSolarLighting;
    theme: StudioTheme;
    weather: WeatherType;
    reveal: number;
    alpha: number;
    elapsedSec: number;
  }) => void;
  dispose: () => void;
}

const VALID_BACKDROP_STYLES = new Set<string>(BACKDROP_STYLES);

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
 * - 08:30 ~ 16:00：纯日间清透平视底图；
 * - 05:30 ~ 08:30（晨曦）与 16:00 ~ 19:30（黄昏）：柔和融入暖金暮色过渡图；
 * - 19:30 ~ 05:30（夜景）：静谧低饱和黑曜石夜景平视底图。
 */
export function computeBackdropTimeWeights(solarHour: number, theme?: StudioTheme): BackdropTimeWeights {
  const h = Number.isFinite(solarHour) ? ((solarHour % 24) + 24) % 24 : theme === 'sunny' ? 11.2 : theme === 'sunset' ? 17.6 : 21.3;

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
 * - 随 2D→3D 生长过程平滑浮现融入摄影级平视背景板。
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

/**
 * Issue #636：彻底移除脚底悬空高楼（-17.5m）与 3D 建树/灌木/石墙/地脚灯。
 * 改为底层摄影级平视柔焦接地 WebP 背景板融合，此处返回 0-draw-call 轻量空控制器，
 * 保证零额外几何体、零穿模、零高空悬浮违和透视。
 */
export function createSceneSurroundings(compiled: CompiledFloorPlan): SceneSurroundingsController {
  const kind = resolveSurroundingsKind(compiled);
  const root = new THREE.Group();
  root.name = `scene_surroundings_${kind}`;
  root.visible = false;

  const metadata: SceneSurroundingsMetadata = {
    kind,
    drawCallBudget: 0,
    towerCount: 0,
    treeCount: 0,
    canopyClusterCount: 0,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: 0,
    towerFootprintsM: [],
    gardenObstaclesM: [],
  };

  return {
    root,
    kind,
    metadata,
    update: () => {
      root.visible = false;
    },
    dispose: () => {
      root.clear();
    },
  };
}
