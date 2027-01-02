import { describe, expect, it, vi } from 'vitest';
import {
  createDemandRenderLoop,
  createDemandRenderState,
  evaluateDemandRenderContinuation,
  resolveDemandBurstMs,
  type DemandRenderActivityInput,
} from '../src/viewer/demandRenderScheduler';

function baseActivity(overrides: Partial<DemandRenderActivityInput> = {}): DemandRenderActivityInput {
  return {
    demandRender: true,
    isInteractiveActive: false,
    openingsAnimating: false,
    vehiclesAnimating: false,
    lightmapBlending: false,
    controlsMoved: false,
    hasAlert: false,
    standbyOrWarmup: false,
    renderedFrames: 1,
    ...overrides,
  };
}

describe('demandRenderScheduler (Issue #903 · 0% Idle GPU / 0 RAF)', () => {
  it('legacy mode (demandRender=false) keeps continuous RAF scheduling unchanged', () => {
    const state = createDemandRenderState();
    for (let i = 0; i < 10; i++) {
      const decision = evaluateDemandRenderContinuation(
        state,
        baseActivity({ demandRender: false, renderedFrames: i + 1 }),
      );
      expect(decision.shouldScheduleNextRaf).toBe(true);
      expect(decision.enteringSleep).toBe(false);
    }
    expect(state.sleeping).toBe(false);
    expect(state.sleepCount).toBe(0);
  });

  it('demandRender=true settles after grace frames and stops scheduling RAF completely', () => {
    const state = createDemandRenderState();
    // Initial frame before renderedFrames > 0 stays awake
    expect(
      evaluateDemandRenderContinuation(state, baseActivity({ renderedFrames: 0 })).shouldScheduleNextRaf,
    ).toBe(true);

    // 1st settled idle frame (grace frame 1 of 2)
    const d1 = evaluateDemandRenderContinuation(state, baseActivity({ renderedFrames: 1 }));
    expect(d1.shouldScheduleNextRaf).toBe(true);
    expect(d1.enteringSleep).toBe(false);

    // 2nd settled idle frame -> enters sleep (0 RAF)
    const d2 = evaluateDemandRenderContinuation(state, baseActivity({ renderedFrames: 2 }));
    expect(d2.shouldScheduleNextRaf).toBe(false);
    expect(d2.enteringSleep).toBe(true);
    expect(state.sleeping).toBe(true);
    expect(state.sleepCount).toBe(1);

    // Any active trigger immediately resets settled counter and resumes scheduling
    const dWake = evaluateDemandRenderContinuation(state, baseActivity({ openingsAnimating: true }));
    expect(dWake.shouldScheduleNextRaf).toBe(true);
    expect(state.sleeping).toBe(false);
    expect(state.settledFrames).toBe(0);
  });

  it('stays awake for active alerts, vehicle motion, camera damping, or lightmap blend', () => {
    const flags: Array<Partial<DemandRenderActivityInput>> = [
      { isInteractiveActive: true },
      { openingsAnimating: true },
      { vehiclesAnimating: true },
      { lightmapBlending: true },
      { controlsMoved: true },
      { hasAlert: true },
    ];
    for (const patch of flags) {
      const state = createDemandRenderState();
      for (let i = 0; i < 5; i++) {
        expect(evaluateDemandRenderContinuation(state, baseActivity(patch)).shouldScheduleNextRaf).toBe(true);
      }
      expect(state.sleeping).toBe(false);
    }
  });

  it('sleeps immediately during standby or warmup in demandRender mode', () => {
    const state = createDemandRenderState();
    const d = evaluateDemandRenderContinuation(state, baseActivity({ standbyOrWarmup: true }));
    expect(d.shouldScheduleNextRaf).toBe(false);
    expect(d.enteringSleep).toBe(true);
    expect(state.sleeping).toBe(true);
  });

  it('DemandRenderLoop executes 0 RAF callbacks while idle and wakes instantaneously on trigger', () => {
    let nextId = 1;
    const pending = new Map<number, FrameRequestCallback>();
    const requestFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    });
    const cancelFrame = vi.fn((id: number) => {
      pending.delete(id);
    });

    const flushOne = () => {
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) cb(performance.now());
      return entries.length;
    };

    const demandState = createDemandRenderState();
    let activeFramesLeft = 2;
    let frameCount = 0;
    const sleepHistory: boolean[] = [];

    const loop = createDemandRenderLoop({
      canRun: () => true,
      requestFrame,
      cancelFrame,
      onSleepStateChange: (sleeping) => sleepHistory.push(sleeping),
      onFrame: () => {
        frameCount += 1;
        const isActive = activeFramesLeft > 0;
        if (activeFramesLeft > 0) activeFramesLeft -= 1;
        return evaluateDemandRenderContinuation(
          demandState,
          baseActivity({ isInteractiveActive: isActive, renderedFrames: frameCount }),
        ).shouldScheduleNextRaf;
      },
    });

    // Boot wake -> renders 2 active frames + 2 idle settle frames -> sleeps with 0 pending RAFs
    expect(loop.wake()).toBe(true);
    expect(loop.isRunning()).toBe(true);
    expect(loop.isSleeping()).toBe(false);

    while (pending.size > 0) flushOne();

    expect(frameCount).toBe(4);
    expect(loop.isRunning()).toBe(false);
    expect(loop.isSleeping()).toBe(true);
    expect(loop.getWakeCount()).toBe(1);
    expect(loop.getSleepCount()).toBe(1);
    expect(pending.size).toBe(0);

    // Idle window: 0 RAFs scheduled or executed!
    const rafCallsBeforeIdle = requestFrame.mock.calls.length;
    expect(flushOne()).toBe(0);
    expect(requestFrame.mock.calls.length).toBe(rafCallsBeforeIdle);

    // External HA entity delta / user pointer click wakes immediately
    activeFramesLeft = 1;
    expect(loop.wake()).toBe(true);
    expect(loop.isRunning()).toBe(true);
    expect(loop.isSleeping()).toBe(false);

    while (pending.size > 0) flushOne();
    expect(frameCount).toBe(7); // +1 active +2 settle frames
    expect(loop.isRunning()).toBe(false);
    expect(loop.isSleeping()).toBe(true);
    expect(loop.getWakeCount()).toBe(2);
    expect(loop.getSleepCount()).toBe(2);
    expect(sleepHistory).toEqual([false, true, false, true]);

    // Dispose cancels and prevents future wakes
    activeFramesLeft = 10;
    loop.wake();
    expect(loop.isRunning()).toBe(true);
    loop.dispose();
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(loop.isRunning()).toBe(false);
    expect(loop.wake()).toBe(false);
  });

  it('resolveDemandBurstMs clamps interactive bursts when demandRender is enabled', () => {
    expect(resolveDemandBurstMs(false, 2000, 600)).toBe(2000);
    expect(resolveDemandBurstMs(true, 2000, 600)).toBe(600);
    expect(resolveDemandBurstMs(true, 250, 600)).toBe(250);
  });
});
