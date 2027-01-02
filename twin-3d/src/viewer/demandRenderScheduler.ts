/**
 * Issue #903: 高性能按需渲染（Demand Render）调度器。
 *
 * 在 Home Assistant 仪表盘卡片等常驻面板场景下（`demandRender: true`）：
 * - 画面静止且无相机阻尼、无设备状态动画、无告警闪烁时，彻底停止 `requestAnimationFrame` 空转（0 RAF / 0% Idle GPU）；
 * - 一旦发生拖拽、滚轮缩放、点击交互、尺寸变化或 HA 实体差量更新，立即零延迟唤醒平滑渲染，并在动效收敛后自动回落休眠；
 * - 当 `demandRender: false` 时，保持与历史连续渲染循环 100% 一致，确保首页 `/` 与 `/twin-3d` 零回归。
 */

export interface DemandRenderActivityInput {
  demandRender: boolean;
  isInteractiveActive: boolean;
  openingsAnimating: boolean;
  vehiclesAnimating: boolean;
  lightmapBlending: boolean;
  controlsMoved: boolean;
  hasAlert: boolean;
  standbyOrWarmup: boolean;
  renderedFrames: number;
}

export interface DemandRenderState {
  settledFrames: number;
  sleeping: boolean;
  wakeCount: number;
  sleepCount: number;
}

export interface DemandRenderDecision {
  shouldScheduleNextRaf: boolean;
  enteringSleep: boolean;
}

export const DEFAULT_DEMAND_IDLE_GRACE_FRAMES = 2;

export function createDemandRenderState(): DemandRenderState {
  return {
    settledFrames: 0,
    sleeping: false,
    wakeCount: 0,
    sleepCount: 0,
  };
}

/**
 * 判定当前帧渲染完成后是否需要继续预约下一帧 `requestAnimationFrame`。
 * 纯函数，便于在 Vitest 中脱离 WebGL 精确验证 0-RAF 休眠与唤醒收敛边界。
 */
export function evaluateDemandRenderContinuation(
  state: DemandRenderState,
  input: DemandRenderActivityInput,
  idleGraceFrames = DEFAULT_DEMAND_IDLE_GRACE_FRAMES,
): DemandRenderDecision {
  if (!input.demandRender) {
    state.settledFrames = 0;
    state.sleeping = false;
    return { shouldScheduleNextRaf: true, enteringSleep: false };
  }

  if (input.standbyOrWarmup) {
    state.settledFrames = 0;
    const enteringSleep = !state.sleeping;
    if (enteringSleep) {
      state.sleeping = true;
      state.sleepCount += 1;
    }
    return { shouldScheduleNextRaf: false, enteringSleep };
  }

  const activeNow =
    input.renderedFrames === 0 ||
    input.isInteractiveActive ||
    input.openingsAnimating ||
    input.vehiclesAnimating ||
    input.lightmapBlending ||
    input.controlsMoved ||
    input.hasAlert;

  if (activeNow) {
    state.settledFrames = 0;
    state.sleeping = false;
    return { shouldScheduleNextRaf: true, enteringSleep: false };
  }

  state.settledFrames += 1;
  if (state.settledFrames < Math.max(1, idleGraceFrames)) {
    return { shouldScheduleNextRaf: true, enteringSleep: false };
  }

  const enteringSleep = !state.sleeping;
  if (enteringSleep) {
    state.sleeping = true;
    state.sleepCount += 1;
  }
  return { shouldScheduleNextRaf: false, enteringSleep };
}

/** 按需渲染模式下的轻量交互爆发窗口（毫秒），兼顾阻尼丝滑度与快速回落 0% GPU 休眠。 */
export function resolveDemandBurstMs(demandRender: boolean, legacyMs: number, demandMs: number): number {
  return demandRender ? Math.min(legacyMs, demandMs) : legacyMs;
}

export interface DemandRenderLoopOptions {
  canRun: () => boolean;
  onFrame: () => boolean;
  onSleepStateChange?: (sleeping: boolean) => void;
  requestFrame?: (cb: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
}

export interface DemandRenderLoopController {
  wake: () => boolean;
  pause: () => void;
  dispose: () => void;
  isRunning: () => boolean;
  isSleeping: () => boolean;
  getWakeCount: () => number;
  getSleepCount: () => number;
}

/**
 * 封装零空转 RAF 驱动器：先清 `rafId = 0` 再执行帧逻辑，
 * 仅在 `onFrame()` 明确返回 `true` 且 `canRun()` 允许时预约下一帧。
 */
export function createDemandRenderLoop(options: DemandRenderLoopOptions): DemandRenderLoopController {
  const reqFrame =
    options.requestFrame ??
    ((cb: FrameRequestCallback) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0));
  const cancelFrame =
    options.cancelFrame ??
    ((id: number) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
    });

  let rafId = 0;
  let disposed = false;
  let sleeping = true;
  let wakeCount = 0;
  let sleepCount = 0;

  const setSleeping = (next: boolean) => {
    if (sleeping === next) return;
    sleeping = next;
    if (next) sleepCount += 1;
    else wakeCount += 1;
    options.onSleepStateChange?.(next);
  };

  const tick: FrameRequestCallback = () => {
    rafId = 0;
    if (disposed || !options.canRun()) {
      setSleeping(true);
      return;
    }
    const shouldContinue = options.onFrame();
    if (!disposed && shouldContinue && options.canRun()) {
      if (!rafId) rafId = reqFrame(tick);
      return;
    }
    if (!rafId) setSleeping(true);
  };

  const wake = (): boolean => {
    if (disposed || !options.canRun()) return false;
    setSleeping(false);
    if (!rafId) {
      rafId = reqFrame(tick);
      return true;
    }
    return false;
  };

  const pause = (): void => {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    setSleeping(true);
  };

  const dispose = (): void => {
    disposed = true;
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    sleeping = true;
  };

  return {
    wake,
    pause,
    dispose,
    isRunning: () => rafId !== 0,
    isSleeping: () => sleeping,
    getWakeCount: () => wakeCount,
    getSleepCount: () => sleepCount,
  };
}
