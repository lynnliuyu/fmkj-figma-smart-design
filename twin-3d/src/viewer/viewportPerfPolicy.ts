export type ViewportQualityProfile = 'auto' | 'high' | 'balanced' | 'lite';

export interface ResolvedQualityConfig {
  tier: 'high' | 'balanced' | 'lite';
  /** 稳态与交互共享的单一恒定丝滑基线 DPR（embedHero 桌面稳锁 1.5、移动端稳锁 1.25，彻底消除 1.75↔1.5 乒乓 resize） */
  maxDpr: number;
  /** 交互期参考 DPR（embedHero 下与 maxDpr 严格一致，零帧缓冲重分配） */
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
  /** 嵌入模式：桌面 design/share 对齐首页高定画质（2048 阴影、maxDpr 2.0、idleFps 0 静止零功耗） */
  embedMode?: 'standalone' | 'design' | 'share' | 'live' | 'hero';
}

export const HERO_SHADOW_THROTTLE_MS = 50; // <= 20 Hz 连续演进/日照阴影烘焙节流间隔
const ADAPTIVE_SLOW_FRAME_MS = 20; // < 50 fps 即视为潜在掉帧
const ADAPTIVE_SLOW_STREAK_TRIGGER = 6; // 连续 6 帧 > 20ms 立刻温和退档
export const ADAPTIVE_DOWNGRADE_COOLDOWN_MS = 650; // 退档防抖，杜绝频繁 resize 闪烁
export const ADAPTIVE_UPGRADE_IDLE_MS = 420; // 兼容导出（#464 单向退档）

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
    // Issue #464 + #559: 官网展厅模式单一恒定丝滑基线 DPR（桌面 1.5 / 移动 1.25），零乒乓 resize；
    // 桌面硬件渲染阴影升级至 2048 清晰度（移动端/软渲染器继续安全兜底 1024）
    if (effective === 'lite') {
      return {
        tier: 'balanced',
        maxDpr: 1.25,
        interactiveDpr: 1.25,
        shadowMapSize: 1024,
        shadowRadius: 2.5,
        idleFps: 0,
        overlaySkipFrames: 1,
      };
    }
    return {
      tier: 'high',
      maxDpr: 1.5,
      interactiveDpr: 1.5,
      shadowMapSize: 2048,
      shadowRadius: 2.1,
      idleFps: 0,
      overlaySkipFrames: 1,
    };
  }

  // Issue #527: 客户端设计工作台（design）与业主分享沙盒（share）对齐高定画质 + 静止零功耗 + 单一恒定基线 DPR
  if (profile === 'auto' && (envHint?.embedMode === 'design' || envHint?.embedMode === 'share')) {
    if (effective === 'lite') {
      return {
        tier: 'balanced',
        maxDpr: 1.5,
        interactiveDpr: 1.5,
        shadowMapSize: 1024,
        shadowRadius: 2.2,
        idleFps: 0,
        overlaySkipFrames: 1,
      };
    }
    return {
      tier: 'high',
      maxDpr: 2.0,
      interactiveDpr: 2.0,
      shadowMapSize: 2048,
      shadowRadius: 2.0,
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
}

export function createAdaptiveDprState(
  devicePixelRatio: number,
  quality: ResolvedQualityConfig,
  isSoftware: boolean,
  _startInteractive = true
): AdaptiveDprState {
  void _startInteractive;
  const deviceCap = isSoftware ? 1.0 : Math.min(Math.max(1, devicePixelRatio || 1), quality.maxDpr);
  // 恒定基线启动：embedHero 下 maxDpr === interactiveDpr（桌面 1.5 / 移动 1.25），启动后零帧缓冲重分配
  const initialDpr = isSoftware ? 1.0 : deviceCap;
  return {
    currentDpr: initialDpr,
    adaptiveCapDpr: deviceCap,
    slowStreak: 0,
    lastDowngradeMs: -Infinity,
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
  reason: 'none' | 'downgrade_slow' | 'cap_clamp';
}

/**
 * 单一恒定丝滑基线 + 单向疾速掉帧保护状态机（Issue #464）：
 * 1. 全程保持恒定基线 DPR（embedHero 桌面 1.5 / 移动 1.25），交互/切场景/切机位起止 0 次乒乓 resize、0 次 WebGL MSAA 帧缓冲重分配；
 * 2. 仅当连续 6 帧单帧 > 20ms (<50fps) 且满足防抖冷却时，执行单向温和保护退档（1.5 → 1.25 → 1.0），不来回升档抖动。
 */
export function stepAdaptiveDpr(
  state: AdaptiveDprState,
  input: AdaptiveDprStepInput
): AdaptiveDprStepResult {
  const { nowMs, frameCostMs, devicePixelRatio, quality, isSoftware } = input;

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

  // 1. 疾速单向掉帧保护：连续 6 帧 > 20ms (<50fps) 且满足冷却防抖，单向温和退档（绝不回弹制造重分配顿挫）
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
      return { nextDpr: lowered, changed: true, reason: 'downgrade_slow' };
    }
  } else {
    state.slowStreak = 0;
  }

  if (state.currentDpr > deviceCap + 0.01) {
    state.currentDpr = deviceCap;
    return { nextDpr: deviceCap, changed: true, reason: 'cap_clamp' };
  }

  return { nextDpr: state.currentDpr, changed: false, reason: 'none' };
}

export interface SettledBatchDecisionInput {
  isHeroScrub: boolean;
  smoothedHeroProgress: number;
  isMorphRunning: boolean;
  activeViewMode: '2d' | '3d';
  selectedItemId: string | null;
  mepHighlight: boolean;
  showEdges: boolean;
  translucentMoving: boolean;
  activePulseCount: number;
  glbFadeInCount: number;
  wallMode: string;
}

/**
 * 静态合批启用判定（Issue #464）：
 * 静态家具/墙体合批不受相机飞镜（camAnim）、太阳光轨（solarMoving）或独立门窗/车库门开合（openingsAnimating）影响，
 * 确保切换 5 套场景与 4 个机位期间静态合批全程零拆散、drawCalls 零尖峰。
 */
export function shouldEnableSettledBatch(input: SettledBatchDecisionInput): boolean {
  const isSettled3d = input.isHeroScrub
    ? input.smoothedHeroProgress >= 0.985
    : !input.isMorphRunning &&
      input.activeViewMode === '3d' &&
      !input.selectedItemId &&
      !input.mepHighlight &&
      !input.showEdges;

  return Boolean(
    isSettled3d &&
      !input.translucentMoving &&
      input.activePulseCount === 0 &&
      input.glbFadeInCount === 0 &&
      input.wallMode === 'full'
  );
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
