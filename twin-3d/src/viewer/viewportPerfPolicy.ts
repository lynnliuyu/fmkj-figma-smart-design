export type ViewportQualityProfile = 'auto' | 'high' | 'balanced' | 'lite';

export interface ResolvedQualityConfig {
  tier: 'high' | 'balanced' | 'lite';
  /** 静止稳态可达到的最高 DPR（embedHero 桌面端上限 1.75，不再强拉 2.0 造成 4x 像素过载） */
  maxDpr: number;
  /** 滚动/自动演进/轨道拖拽等动态交互期间锁定的丝滑 DPR（embedHero 桌面端默认 1.5） */
  interactiveDpr: number;
  shadowMapSize: number;
  shadowRadius: number;
  idleFps: number;
  overlaySkipFrames: number;
}

export interface QualityEnvHint {
  innerWidth?: number;
  hardwareConcurrency?: number;
  coarsePointer?: boolean;
}

export const HERO_SHADOW_THROTTLE_MS = 50; // <= 20 Hz 连续演进/日照阴影烘焙节流间隔
export const ADAPTIVE_SLOW_FRAME_MS = 20; // < 50 fps 即视为潜在掉帧
export const ADAPTIVE_SLOW_STREAK_TRIGGER = 6; // 连续 6 帧 > 20ms 立刻温和退档
export const ADAPTIVE_FAST_FRAME_MS = 12; // 静止后单帧 < 12ms 才允许回升至 settledMaxDpr
export const ADAPTIVE_DOWNGRADE_COOLDOWN_MS = 650; // 退档防抖，杜绝频繁 resize 闪烁
export const ADAPTIVE_UPGRADE_IDLE_MS = 420; // 交互停止并静止至少 420ms 后再平滑提升
export const ADAPTIVE_UPGRADE_AFTER_DOWNGRADE_MS = 3200; // 退档后冷却期，避免上下抖动

const DPR_LADDER = [1.0, 1.25, 1.5, 1.75, 2.0] as const;

export function resolveRenderQuality(
  profile: ViewportQualityProfile,
  embedHero = false,
  envHint?: QualityEnvHint
): ResolvedQualityConfig {
  const effective: 'high' | 'balanced' | 'lite' = (() => {
    if (profile !== 'auto') return profile;
    const w =
      envHint?.innerWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
    const cores =
      envHint?.hardwareConcurrency ??
      (typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8);
    const touch =
      envHint?.coarsePointer ??
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches);
    if (w <= 900 || touch || cores <= 4) return 'lite';
    return 'balanced';
  })();

  if (embedHero) {
    // Issue #459: 官网展厅模式智能分层 DPR + 1024² 柔边软影（阴影 pass 降耗 75%，像素着色降耗 44%，肉眼清晰无损）
    if (effective === 'lite') {
      return {
        tier: 'balanced',
        maxDpr: 1.5,
        interactiveDpr: 1.25,
        shadowMapSize: 1024,
        shadowRadius: 2.6,
        idleFps: 0,
        overlaySkipFrames: 1,
      };
    }
    return {
      tier: 'high',
      maxDpr: 1.75,
      interactiveDpr: 1.5,
      shadowMapSize: 1024,
      shadowRadius: 2.6,
      idleFps: 0,
      overlaySkipFrames: 1,
    };
  }

  if (effective === 'high') {
    return {
      tier: 'high',
      maxDpr: 2,
      interactiveDpr: 1.5,
      shadowMapSize: 2048,
      shadowRadius: 2.0,
      idleFps: 60,
      overlaySkipFrames: 1,
    };
  }
  if (effective === 'lite') {
    return {
      tier: 'lite',
      maxDpr: 1.25,
      interactiveDpr: 1.0,
      shadowMapSize: 1024,
      shadowRadius: 2.4,
      idleFps: 24,
      overlaySkipFrames: 2,
    };
  }
  return {
    tier: 'balanced',
    maxDpr: 1.75,
    interactiveDpr: 1.5,
    shadowMapSize: 1024,
    shadowRadius: 2.4,
    idleFps: 36,
    overlaySkipFrames: 1,
  };
}

export function stepDownDprLadder(currentDpr: number): number {
  for (let i = DPR_LADDER.length - 1; i >= 0; i--) {
    if (DPR_LADDER[i] < currentDpr - 0.01) {
      return DPR_LADDER[i];
    }
  }
  return 1.0;
}

export interface AdaptiveDprState {
  currentDpr: number;
  adaptiveCapDpr: number;
  slowStreak: number;
  lastDowngradeMs: number;
  lastDprChangeMs: number;
  idleSinceMs: number | null;
}

export function createAdaptiveDprState(
  devicePixelRatio: number,
  quality: ResolvedQualityConfig,
  isSoftware: boolean,
  startInteractive = true
): AdaptiveDprState {
  const deviceCap = isSoftware ? 1.0 : Math.min(Math.max(1, devicePixelRatio || 1), quality.maxDpr);
  const initialDpr = isSoftware
    ? 1.0
    : Math.min(deviceCap, startInteractive ? quality.interactiveDpr : quality.maxDpr);
  return {
    currentDpr: initialDpr,
    adaptiveCapDpr: deviceCap,
    slowStreak: 0,
    lastDowngradeMs: -Infinity,
    lastDprChangeMs: -Infinity,
    idleSinceMs: startInteractive ? null : 0,
  };
}

export interface AdaptiveDprStepInput {
  nowMs: number;
  frameCostMs: number;
  ewmaRenderMs: number;
  devicePixelRatio: number;
  quality: ResolvedQualityConfig;
  isSoftware: boolean;
  /** 是否处于拖拽/滚动演进/日照滑动等连续交互中（拖拽中途严禁升档，杜绝闪屏） */
  isInteracting: boolean;
}

export interface AdaptiveDprStepResult {
  nextDpr: number;
  changed: boolean;
  reason: 'none' | 'downgrade_slow' | 'interactive_tier' | 'settled_promote' | 'cap_clamp';
}

/**
 * 智能分层 DPR + 疾速自适应防卡顿状态机：
 * 1. 连续 6 帧单帧 > 20ms (<50fps) 且满足防抖冷却，立即温和退档（1.75 → 1.5 → 1.25 → 1.0）；
 * 2. 连续交互开始时若当前处于高于 interactiveDpr (1.5) 的静态高清档，平滑切回 1.5 稳帧，拖拽中绝不来回跳变；
 * 3. 交互结束并静止 >= 420ms 且 ewmaRenderMs < 12ms 且不在退档冷却期，平滑提升 1 次至 min(devicePixelRatio, 1.75)。
 */
export function stepAdaptiveDpr(
  state: AdaptiveDprState,
  input: AdaptiveDprStepInput
): AdaptiveDprStepResult {
  const { nowMs, frameCostMs, ewmaRenderMs, devicePixelRatio, quality, isSoftware, isInteracting } =
    input;

  if (isSoftware) {
    const changed = Math.abs(state.currentDpr - 1.0) > 1e-4;
    state.currentDpr = 1.0;
    state.adaptiveCapDpr = 1.0;
    state.slowStreak = 0;
    return { nextDpr: 1.0, changed, reason: changed ? 'cap_clamp' : 'none' };
  }

  const deviceCap = Math.min(Math.max(1, devicePixelRatio || 1), quality.maxDpr);
  if (state.adaptiveCapDpr > deviceCap) {
    state.adaptiveCapDpr = deviceCap;
  }

  if (isInteracting) {
    state.idleSinceMs = null;
  } else if (state.idleSinceMs === null) {
    state.idleSinceMs = nowMs;
  }

  // 1. 疾速掉帧保护：连续 6 帧 > 20ms (<50fps) 立即温和退档
  if (frameCostMs > ADAPTIVE_SLOW_FRAME_MS) {
    state.slowStreak += 1;
    if (
      state.slowStreak >= ADAPTIVE_SLOW_STREAK_TRIGGER &&
      state.currentDpr > 1.0 + 1e-3 &&
      nowMs - state.lastDowngradeMs >= ADAPTIVE_DOWNGRADE_COOLDOWN_MS
    ) {
      const lowered = stepDownDprLadder(state.currentDpr);
      state.slowStreak = 0;
      state.adaptiveCapDpr = Math.min(state.adaptiveCapDpr, lowered);
      state.currentDpr = lowered;
      state.lastDowngradeMs = nowMs;
      state.lastDprChangeMs = nowMs;
      return { nextDpr: lowered, changed: true, reason: 'downgrade_slow' };
    }
  } else {
    state.slowStreak = 0;
  }

  // 2. 交互期间锁定至 interactiveDpr (1.5)，避免 1.75 满载拖拽掉帧且绝不在拖拽中途升档
  if (isInteracting) {
    const targetInteractive = Math.min(deviceCap, state.adaptiveCapDpr, quality.interactiveDpr);
    if (
      state.currentDpr > targetInteractive + 0.01 &&
      nowMs - state.lastDprChangeMs >= ADAPTIVE_DOWNGRADE_COOLDOWN_MS
    ) {
      state.currentDpr = targetInteractive;
      state.slowStreak = 0;
      state.lastDprChangeMs = nowMs;
      return { nextDpr: targetInteractive, changed: true, reason: 'interactive_tier' };
    }
    return { nextDpr: state.currentDpr, changed: false, reason: 'none' };
  }

  // 3. 静止稳态且单帧 < 12ms：平滑提升至 min(devicePixelRatio, adaptiveCapDpr, 1.75)
  const settledTarget = Math.min(deviceCap, state.adaptiveCapDpr);
  if (
    state.currentDpr < settledTarget - 0.01 &&
    ewmaRenderMs < ADAPTIVE_FAST_FRAME_MS &&
    frameCostMs < ADAPTIVE_FAST_FRAME_MS + 4 &&
    state.idleSinceMs !== null &&
    nowMs - state.idleSinceMs >= ADAPTIVE_UPGRADE_IDLE_MS &&
    nowMs - state.lastDowngradeMs >= ADAPTIVE_UPGRADE_AFTER_DOWNGRADE_MS
  ) {
    state.currentDpr = settledTarget;
    state.lastDprChangeMs = nowMs;
    return { nextDpr: settledTarget, changed: true, reason: 'settled_promote' };
  }

  if (state.currentDpr > deviceCap + 0.01) {
    state.currentDpr = deviceCap;
    state.lastDprChangeMs = nowMs;
    return { nextDpr: deviceCap, changed: true, reason: 'cap_clamp' };
  }

  return { nextDpr: state.currentDpr, changed: false, reason: 'none' };
}

export interface ShadowBakeThrottleState {
  lastBakeMs: number;
  framesSinceLastBake: number;
  pendingFinalBake: boolean;
}

export function createShadowBakeThrottle(): ShadowBakeThrottleState {
  return {
    lastBakeMs: -Infinity,
    framesSinceLastBake: 999,
    pendingFinalBake: false,
  };
}

export interface ShadowBakeDecisionInput {
  nowMs: number;
  shadowsDirty: boolean;
  isContinuousChange: boolean;
  skipInPure2D: boolean;
  minIntervalMs?: number;
  /** 慢帧/软件光栅化时强制至少间隔 N 帧才重烘一次，防止低帧率设备连续每帧烘焙 */
  minFramesBetweenContinuousBakes?: number;
}

export interface ShadowBakeDecision {
  shouldBake: boolean;
  clearDirty: boolean;
}

/**
 * 阴影按需节流调度器：
 * - 纯 2D 阶段：0 烘焙；
 * - 连续演进/日照滑轨期间：严格按 >= 50ms（<= 20 Hz）时间节流（慢帧环境叠加帧间隔节流），拒绝 60Hz 全屋重绘；
 * - 仅当连续期间确有跳过帧时，停止后自动补烘最后 1 帧定格精影；
 * - 3D 静态与纯轨道旋转：0 烘焙。
 */
export function evaluateShadowBakeThrottle(
  state: ShadowBakeThrottleState,
  input: ShadowBakeDecisionInput
): ShadowBakeDecision {
  const interval = input.minIntervalMs ?? HERO_SHADOW_THROTTLE_MS;
  const minFrames = input.minFramesBetweenContinuousBakes ?? 1;
  state.framesSinceLastBake += 1;

  if (input.skipInPure2D) {
    return { shouldBake: false, clearDirty: false };
  }

  if (input.isContinuousChange) {
    if (!input.shadowsDirty) {
      return { shouldBake: false, clearDirty: false };
    }
    if (
      input.nowMs - state.lastBakeMs >= interval &&
      state.framesSinceLastBake >= minFrames
    ) {
      state.lastBakeMs = input.nowMs;
      state.framesSinceLastBake = 0;
      state.pendingFinalBake = false;
      return { shouldBake: true, clearDirty: true };
    }
    // 节流窗口内跳过本次烘焙，保留待补烘标记，待变化停止后立即补 1 帧精影
    state.pendingFinalBake = true;
    return { shouldBake: false, clearDirty: false };
  }

  // 非连续变化（已停稳，或离散点击/开关门/GLB 热替换）：若脏或有挂起终帧则立刻烘焙 1 次
  if (input.shadowsDirty || state.pendingFinalBake) {
    state.lastBakeMs = input.nowMs;
    state.framesSinceLastBake = 0;
    state.pendingFinalBake = false;
    return { shouldBake: true, clearDirty: true };
  }

  return { shouldBake: false, clearDirty: false };
}
