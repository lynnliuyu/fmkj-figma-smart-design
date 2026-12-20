export type ViewportQualityProfile = 'auto' | 'high' | 'balanced' | 'lite';

export interface ResolvedQualityConfig {
  tier: 'high' | 'balanced' | 'lite';
  maxDpr: number; interactiveDpr: number; shadowMapSize: number; shadowRadius: number; idleFps: number; overlaySkipFrames: number;
}
export interface QualityEnvHint {
  innerWidth?: number; hardwareConcurrency?: number; coarsePointer?: boolean;
  embedMode?: 'standalone' | 'design' | 'share' | 'live' | 'hero';
}

export const HERO_SHADOW_THROTTLE_MS = 50;
const ADAPTIVE_SLOW_FRAME_MS = 20;
const ADAPTIVE_SLOW_STREAK_TRIGGER = 6;
export const ADAPTIVE_DOWNGRADE_COOLDOWN_MS = 650;
export const ADAPTIVE_UPGRADE_IDLE_MS = 420;
const DPR_LADDER = [1.0, 1.25, 1.5, 1.75, 2.0] as const;

export function resolveRenderQuality(profile: ViewportQualityProfile, embedHero = false, envHint?: QualityEnvHint): ResolvedQualityConfig {
  const effective: 'high' | 'balanced' | 'lite' = (() => {
    if (profile !== 'auto') return profile;
    const w = envHint?.innerWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
    const cores = envHint?.hardwareConcurrency ?? (typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8);
    const touch = envHint?.coarsePointer ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    return w <= 900 || touch || cores <= 4 ? 'lite' : 'balanced';
  })();

  if (embedHero) {
    return effective === 'lite'
      ? { tier: 'balanced', maxDpr: 1.25, interactiveDpr: 1.25, shadowMapSize: 1024, shadowRadius: 2.5, idleFps: 0, overlaySkipFrames: 1 }
      : { tier: 'high', maxDpr: 1.5, interactiveDpr: 1.5, shadowMapSize: 2048, shadowRadius: 2.1, idleFps: 0, overlaySkipFrames: 1 };
  }
  if (profile === 'auto' && (envHint?.embedMode === 'design' || envHint?.embedMode === 'share')) {
    return effective === 'lite'
      ? { tier: 'balanced', maxDpr: 1.5, interactiveDpr: 1.5, shadowMapSize: 1024, shadowRadius: 2.2, idleFps: 0, overlaySkipFrames: 1 }
      : { tier: 'high', maxDpr: 2.0, interactiveDpr: 2.0, shadowMapSize: 2048, shadowRadius: 2.0, idleFps: 0, overlaySkipFrames: 1 };
  }
  if (effective === 'high') return { tier: 'high', maxDpr: 2, interactiveDpr: 1.5, shadowMapSize: 2048, shadowRadius: 2.0, idleFps: 60, overlaySkipFrames: 1 };
  if (effective === 'lite') return { tier: 'lite', maxDpr: 1.25, interactiveDpr: 1.0, shadowMapSize: 1024, shadowRadius: 2.4, idleFps: 24, overlaySkipFrames: 2 };
  return { tier: 'balanced', maxDpr: 1.75, interactiveDpr: 1.5, shadowMapSize: 1024, shadowRadius: 2.4, idleFps: 36, overlaySkipFrames: 1 };
}

export function stepDownDprLadder(currentDpr: number): number {
  for (let i = DPR_LADDER.length - 1; i >= 0; i--) if (DPR_LADDER[i] < currentDpr - 0.01) return DPR_LADDER[i];
  return 1.0;
}

export interface AdaptiveDprState { currentDpr: number; adaptiveCapDpr: number; slowStreak: number; lastDowngradeMs: number; }
export function createAdaptiveDprState(devicePixelRatio: number, quality: ResolvedQualityConfig, isSoftware: boolean, _startInteractive = true): AdaptiveDprState {
  void _startInteractive;
  const deviceCap = isSoftware ? 1.0 : Math.min(Math.max(1, devicePixelRatio || 1), quality.maxDpr);
  return { currentDpr: isSoftware ? 1.0 : deviceCap, adaptiveCapDpr: deviceCap, slowStreak: 0, lastDowngradeMs: -Infinity };
}

export interface AdaptiveDprStepInput {
  nowMs: number; frameCostMs: number; ewmaRenderMs: number; devicePixelRatio: number;
  quality: ResolvedQualityConfig; isSoftware: boolean; isInteracting: boolean;
}
export interface AdaptiveDprStepResult { nextDpr: number; changed: boolean; reason: 'none' | 'downgrade_slow' | 'cap_clamp'; }

export function stepAdaptiveDpr(state: AdaptiveDprState, input: AdaptiveDprStepInput): AdaptiveDprStepResult {
  const { nowMs, frameCostMs, devicePixelRatio, quality, isSoftware } = input;
  if (isSoftware) {
    const changed = Math.abs(state.currentDpr - 1.0) > 1e-4;
    state.currentDpr = state.adaptiveCapDpr = 1.0; state.slowStreak = 0;
    return { nextDpr: 1.0, changed, reason: changed ? 'cap_clamp' : 'none' };
  }
  const deviceCap = Math.min(Math.max(1, devicePixelRatio || 1), quality.maxDpr);
  if (state.adaptiveCapDpr > deviceCap) state.adaptiveCapDpr = deviceCap;

  if (frameCostMs > ADAPTIVE_SLOW_FRAME_MS) {
    state.slowStreak += 1;
    if (state.slowStreak >= ADAPTIVE_SLOW_STREAK_TRIGGER && state.currentDpr > 1.0 + 1e-3 && nowMs - state.lastDowngradeMs >= ADAPTIVE_DOWNGRADE_COOLDOWN_MS) {
      const lowered = stepDownDprLadder(state.currentDpr);
      state.slowStreak = 0; state.adaptiveCapDpr = Math.min(state.adaptiveCapDpr, lowered);
      state.currentDpr = lowered; state.lastDowngradeMs = nowMs;
      return { nextDpr: lowered, changed: true, reason: 'downgrade_slow' };
    }
  } else state.slowStreak = 0;

  if (state.currentDpr > deviceCap + 0.01) { state.currentDpr = deviceCap; return { nextDpr: deviceCap, changed: true, reason: 'cap_clamp' }; }
  return { nextDpr: state.currentDpr, changed: false, reason: 'none' };
}

export interface SettledBatchDecisionInput {
  isHeroScrub: boolean; smoothedHeroProgress: number; isMorphRunning: boolean; activeViewMode: '2d' | '3d';
  selectedItemId: string | null; mepHighlight: boolean; showEdges: boolean; translucentMoving: boolean;
  activePulseCount: number; glbFadeInCount: number; wallMode: string;
}

export function shouldEnableSettledBatch(input: SettledBatchDecisionInput): boolean {
  const isSettled3d = input.isHeroScrub
    ? input.smoothedHeroProgress >= 0.985
    : !input.isMorphRunning && input.activeViewMode === '3d' && !input.selectedItemId && !input.mepHighlight && !input.showEdges;
  // Issue #778: 智能半切墙模式（cutaway）同样享受静态合批（syncCutawayWallAttachments 仅在切墙集合变化时自动清空重建），稳住 ~115 Draw Calls 与 >=60fps
  const wallBatchable = input.wallMode === 'full' || input.wallMode === 'cutaway';
  return Boolean(isSettled3d && !input.translucentMoving && input.activePulseCount === 0 && input.glbFadeInCount === 0 && wallBatchable);
}

export interface ShadowBakeThrottleState { lastBakeMs: number; framesSinceLastBake: number; pendingFinalBake: boolean; }
export const createShadowBakeThrottle = (): ShadowBakeThrottleState => ({ lastBakeMs: -Infinity, framesSinceLastBake: 999, pendingFinalBake: false });
export interface ShadowBakeDecisionInput { nowMs: number; shadowsDirty: boolean; isContinuousChange: boolean; skipInPure2D: boolean; minIntervalMs?: number; minFramesBetweenContinuousBakes?: number; }
export interface ShadowBakeDecision { shouldBake: boolean; clearDirty: boolean; }

export function evaluateShadowBakeThrottle(state: ShadowBakeThrottleState, input: ShadowBakeDecisionInput): ShadowBakeDecision {
  const interval = input.minIntervalMs ?? HERO_SHADOW_THROTTLE_MS;
  const minFrames = input.minFramesBetweenContinuousBakes ?? 1;
  state.framesSinceLastBake += 1;
  if (input.skipInPure2D) return { shouldBake: false, clearDirty: false };
  if (input.isContinuousChange) {
    if (!input.shadowsDirty) return { shouldBake: false, clearDirty: false };
    if (input.nowMs - state.lastBakeMs >= interval && state.framesSinceLastBake >= minFrames) {
      state.lastBakeMs = input.nowMs; state.framesSinceLastBake = 0; state.pendingFinalBake = false;
      return { shouldBake: true, clearDirty: true };
    }
    state.pendingFinalBake = true;
    return { shouldBake: false, clearDirty: false };
  }
  if (input.shadowsDirty || state.pendingFinalBake) {
    state.lastBakeMs = input.nowMs; state.framesSinceLastBake = 0; state.pendingFinalBake = false;
    return { shouldBake: true, clearDirty: true };
  }
  return { shouldBake: false, clearDirty: false };
}

/** Normalize optional external Hero ref / prop progress (`undefined` in non-Hero modes becomes `null`). */
export function resolveLiveHeroProgress(
  externalRefValue: number | null | undefined,
  propProgress: number | null | undefined
): number | null {
  const candidate = externalRefValue ?? propProgress;
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

/** Standalone / design / share 3D↔2D morph is allowed whenever no active Hero progress driver owns morphing. */
export function isStandaloneViewDimensionMorphAllowed(
  externalRefValue: number | null | undefined,
  propProgress: number | null | undefined
): boolean {
  return resolveLiveHeroProgress(externalRefValue, propProgress) === null;
}
