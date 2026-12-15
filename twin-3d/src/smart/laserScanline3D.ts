import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { StudioTheme } from '../core/types';

export interface LaserScanlineState { visible: boolean; scanYM: number; intensity: number; }
export interface LaserScanlineController {
  root: THREE.Group;
  update: (progress: number, theme: StudioTheme, elapsedSec?: number) => LaserScanlineState;
  hide: () => void;
  getState: () => LaserScanlineState;
  dispose: () => void;
}
export interface OpticalSweepSample {
  visible: boolean; scanYM: number; envelope: number; floorSweep: number; sweepPhase: number;
}
export interface BlueprintSoftDissolveSample {
  rawSheetOpacity: number; normSheetOpacity: number; rawSheetVisible: boolean; normSheetVisible: boolean;
}

export const OPTICAL_FLOOR_SWEEP_START = 0.012;
export const OPTICAL_FLOOR_SWEEP_END = 0.165;
export const OPTICAL_SWEEP_COLORS = {
  dark: { core: 0xfff0d2, glow: 0xd6b576 },
  light: { core: 0xf7fafd, glow: 0xc2a46a },
} as const;

const INERT_LASER_STATE: Readonly<LaserScanlineState> = Object.freeze({ visible: false, scanYM: 0, intensity: 0 });
const INERT_SWEEP_SAMPLE: Readonly<OpticalSweepSample> = Object.freeze({ visible: false, scanYM: 0, envelope: 0, floorSweep: 0, sweepPhase: 0 });

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function wallRise(progress: number, exterior: boolean, wave: number): number {
  const start = (exterior ? 0.17 : 0.225) + wave * 0.043;
  return smootherstep(start, start + 0.11, progress);
}

export function evaluateBlueprintSoftDissolve(rawProgress: number, paperStyle: 'warm' | 'apple'): BlueprintSoftDissolveSample {
  const p = clamp(rawProgress, 0, 1);
  const fadeOut = 1 - smoothstep(0.17, 0.44, p);
  if (paperStyle === 'apple') {
    return { rawSheetOpacity: 0, normSheetOpacity: fadeOut, rawSheetVisible: false, normSheetVisible: fadeOut > 0.005 };
  }
  const rawSheetOpacity = (1 - smoothstep(0.04, 0.16, p)) * 0.98;
  const normSheetOpacity = smoothstep(0.02, 0.14, p) * fadeOut * 0.99;
  return {
    rawSheetOpacity, normSheetOpacity,
    rawSheetVisible: rawSheetOpacity > 0.005, normSheetVisible: normSheetOpacity > 0.005,
  };
}

export function evaluateStandaloneSheetFade(rawProgress: number, direction: 'to_3d' | 'to_2d', maxAlpha: number): number {
  const p = clamp(rawProgress, 0, 1);
  return (direction === 'to_3d' ? 1 - smoothstep(0.18, 0.62, p) : smoothstep(0.34, 0.82, p)) * maxAlpha;
}

export function sampleOpticalSweep(_rawProgress: number, _maxHeightM: number): OpticalSweepSample {
  return { ...INERT_SWEEP_SAMPLE };
}

export function createLaserScanlineController(
  _boundsMm: { minX: number; maxX: number; minY: number; maxY: number; width: number; depth: number; centerX: number; centerY: number },
  _maxWallHeightMm = 2720,
): LaserScanlineController {
  const root = new THREE.Group();
  root.name = 'laser_scanline_root';
  root.visible = false;
  const getInert = (): LaserScanlineState => ({ ...INERT_LASER_STATE });
  return {
    root,
    update(_p: number, _theme: StudioTheme, _elapsedSec = 0) { root.visible = false; return getInert(); },
    hide() { root.visible = false; },
    getState: getInert,
    dispose() { root.visible = false; root.clear(); },
  };
}
