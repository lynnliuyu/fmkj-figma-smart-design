import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { StudioTheme } from '../core/types';

export interface LaserScanlineState {
  visible: boolean;
  scanYM: number;
  intensity: number;
}

export interface LaserScanlineController {
  root: THREE.Group;
  /** Issue #610 后移除激光扫描特效：恒返回不可见零强度状态，不挂载任何可见几何与着色器 */
  update: (progress: number, theme: StudioTheme, elapsedSec?: number) => LaserScanlineState;
  hide: () => void;
  getState: () => LaserScanlineState;
  dispose: () => void;
}

/** 光学扫光一帧采样（兼容保留类型；Issue #610 后恒返回不可见零包络） */
export interface OpticalSweepSample {
  visible: boolean;
  scanYM: number;
  /** 0..1 主题增益前的包络 */
  envelope: number;
  /** 1 = 2D 图纸上的平面掠光；0 = 随墙体生长的立体光学扫光面 */
  floorSweep: number;
  /** 平面掠光前沿位置（对角线 0..1） */
  sweepPhase: number;
}

export interface BlueprintSoftDissolveSample {
  rawSheetOpacity: number;
  normSheetOpacity: number;
  rawSheetVisible: boolean;
  normSheetVisible: boolean;
}

/** 兼容保留导出常量（Issue #610 后不再渲染任何激光扫光面或光幕） */
export const OPTICAL_FLOOR_SWEEP_START = 0.012;
export const OPTICAL_FLOOR_SWEEP_END = 0.165;

/** 兼容保留主题色标常量（已彻底停用荧光绿与激光扫光渲染） */
export const OPTICAL_SWEEP_COLORS = {
  dark: { core: 0xfff0d2, glow: 0xd6b576 },
  light: { core: 0xf7fafd, glow: 0xc2a46a },
} as const;

const INERT_LASER_STATE: Readonly<LaserScanlineState> = Object.freeze({
  visible: false,
  scanYM: 0,
  intensity: 0,
});

const INERT_SWEEP_SAMPLE: Readonly<OpticalSweepSample> = Object.freeze({
  visible: false,
  scanYM: 0,
  envelope: 0,
  floorSweep: 0,
  sweepPhase: 0,
});

/** C² 五次平滑插值（首尾一阶与二阶导数均为 0，适合建筑体量柔顺起落） */
export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** 外墙先起、室内隔墙错落柔顺升起（C² 五次缓动，无生硬拐点） */
export function wallRise(progress: number, exterior: boolean, wave: number): number {
  const start = (exterior ? 0.17 : 0.225) + wave * 0.043;
  return smootherstep(start, start + 0.11, progress);
}

/**
 * 2D 平面图 → 3D 建筑体量的直接柔和交叉溶解曲线（#610）：
 * - 全程仅采用连续 smoothstep 不透明度渐隐，绝无扫描线、光幕或对角截断边界；
 * - apple 模式：p ∈ [0, 0.17] 保持 100% 清晰 2D 建筑线稿，p ∈ [0.17, 0.44] 单段平滑淡出；
 * - warm 模式：原始底图与规范 2D 线稿柔和交叉溶解后，随墙体生长平稳消隐。
 */
export function evaluateBlueprintSoftDissolve(
  rawProgress: number,
  paperStyle: 'warm' | 'apple'
): BlueprintSoftDissolveSample {
  const p = clamp(rawProgress, 0, 1);
  const fadeOut = 1 - smoothstep(0.17, 0.44, p);
  if (paperStyle === 'apple') {
    const normSheetOpacity = fadeOut;
    return {
      rawSheetOpacity: 0,
      normSheetOpacity,
      rawSheetVisible: false,
      normSheetVisible: normSheetOpacity > 0.005,
    };
  }
  const rawSheetOpacity = (1 - smoothstep(0.04, 0.16, p)) * 0.98;
  const normFadeIn = smoothstep(0.02, 0.14, p);
  const normSheetOpacity = normFadeIn * fadeOut * 0.99;
  return {
    rawSheetOpacity,
    normSheetOpacity,
    rawSheetVisible: rawSheetOpacity > 0.005,
    normSheetVisible: normSheetOpacity > 0.005,
  };
}

/** 独立视图 / 业主分享页 2D ⇄ 3D 切换时的平面图纸连续柔和淡入淡出曲线 */
export function evaluateStandaloneSheetFade(
  rawProgress: number,
  direction: 'to_3d' | 'to_2d',
  maxAlpha: number
): number {
  const p = clamp(rawProgress, 0, 1);
  const factor =
    direction === 'to_3d' ? 1 - smoothstep(0.18, 0.62, p) : smoothstep(0.34, 0.82, p);
  return factor * maxAlpha;
}

/**
 * 光学扫光采样（#610 已正式移除 2D→3D 平面图激光扫描特效）：
 * 保留导出签名以确保类型与调用方兼容，全程恒返回不可见零包络。
 */
export function sampleOpticalSweep(_rawProgress: number, _maxHeightM: number): OpticalSweepSample {
  return { ...INERT_SWEEP_SAMPLE };
}

/**
 * 无几何空实现控制器（#610）：
 * - 不再创建 laser_scan_plane / laser_scan_curtain 或任何全息测绘网格与 ShaderMaterial；
 * - 零额外 drawCall、零多余着色器编译，getState()/update() 全程恒返回 visible: false, intensity: 0。
 */
export function createLaserScanlineController(
  _boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    depth: number;
    centerX: number;
    centerY: number;
  },
  _maxWallHeightMm = 2720
): LaserScanlineController {
  const root = new THREE.Group();
  root.name = 'laser_scanline_root';
  root.visible = false;

  const getInertState = (): LaserScanlineState => ({ ...INERT_LASER_STATE });

  return {
    root,
    update(_rawProgress: number, _theme: StudioTheme, _elapsedSec = 0): LaserScanlineState {
      root.visible = false;
      return getInertState();
    },
    hide() {
      root.visible = false;
    },
    getState() {
      return getInertState();
    },
    dispose() {
      root.visible = false;
      root.clear();
    },
  };
}
