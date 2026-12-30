// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeViewport'
import type { Twin3dOutboundLoadingProgress } from '@/lib/twin3d-payload'
import { createDomHarness } from '@/test-utils/commerce-fixtures'

import {
  GROWTH_KEYFRAMES,
  GROWTH_MS,
  OPENING_CURTAIN_FADE_MS,
  OPENING_LOAD_FALLBACK_GRACE_MS,
  OPENING_LOAD_SAFETY_MAX_MS,
  OPENING_MORPH_KEYFRAMES,
  OPENING_MORPH_MS,
  OPENING_PLAN_HOLD_MS,
  RETURN_TO_PLAN_MS,
  growthProgressAt,
  openingMorphProgressAt,
  returnProgressAt,
  useHeroPacemaker,
} from './use-hero-pacemaker'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function makeProgress(percent: number, done = false): Twin3dOutboundLoadingProgress {
  return {
    protocol: '1.0',
    kind: 'twin:loading_progress',
    percent,
    stage: done ? 'done' : 'assets',
    loadedCount: percent,
    totalCount: 100,
    loadedBytes: percent * 100,
    totalBytes: 10000,
    done,
  }
}

describe('use-hero-pacemaker timing & curves (#614)', () => {
  it('enforces snappy preloader fade (250–300ms), brief 2D hold (350–450ms), and 3.2–3.8s opening 2D→3D morph', () => {
    expect(OPENING_CURTAIN_FADE_MS).toBeGreaterThanOrEqual(250)
    expect(OPENING_CURTAIN_FADE_MS).toBeLessThanOrEqual(300)
    expect(OPENING_PLAN_HOLD_MS).toBeGreaterThanOrEqual(350)
    expect(OPENING_PLAN_HOLD_MS).toBeLessThanOrEqual(450)
    expect(OPENING_MORPH_MS).toBeGreaterThanOrEqual(3200)
    expect(OPENING_MORPH_MS).toBeLessThanOrEqual(3800)

    // 压缩纯 2D 滞留占比：0→0.17 必须在 <= 220ms 内走完，立即进入墙体拔起与镜头升维
    const [riseStartMs, riseStartP] = OPENING_MORPH_KEYFRAMES[1]
    expect(riseStartP).toBeCloseTo(0.17, 4)
    expect(riseStartMs).toBeLessThanOrEqual(220)
    expect(openingMorphProgressAt(0)).toBe(0)
    expect(openingMorphProgressAt(OPENING_MORPH_MS)).toBe(1)

    for (const [ms, expected] of OPENING_MORPH_KEYFRAMES) {
      expect(openingMorphProgressAt(ms)).toBeCloseTo(expected, 6)
    }

    let prev = 0
    for (let t = 20; t <= OPENING_MORPH_MS; t += 20) {
      const cur = openingMorphProgressAt(t)
      expect(cur).toBeGreaterThanOrEqual(prev)
      expect(cur).toBeLessThanOrEqual(1)
      prev = cur
    }
  })

  it('preserves manual cinematic replay growth & return curves monotonically', () => {
    expect(RETURN_TO_PLAN_MS).toBeGreaterThanOrEqual(650)
    expect(GROWTH_MS).toBeGreaterThanOrEqual(5800)
    expect(returnProgressAt(0)).toBe(1)
    expect(returnProgressAt(RETURN_TO_PLAN_MS)).toBe(0)
    for (const [ms, expected] of GROWTH_KEYFRAMES) {
      expect(growthProgressAt(ms)).toBeCloseTo(expected, 6)
    }
  })

  it('caps curtain wait at OPENING_LOAD_SAFETY_MAX_MS wall-clock from engineReady even with continuous done:false ticks', () => {
    vi.useFakeTimers()
    const dom = createDomHarness()
    dom.mount()
    const engineRef = {
      current: {
        setHeroProgress: vi.fn(),
        isReady: () => true,
      } as unknown as Twin3dIframeHandle,
    }
    let latestState: { curtainState: string; introPhase: string } | null = null

    function Harness({ progress }: { progress: Twin3dOutboundLoadingProgress | null }) {
      const res = useHeroPacemaker({
        demoKey: 'reference_residence_110',
        engineRef,
        engineReady: true,
        loadingProgress: progress,
        visible: true,
        onViewModeSync: vi.fn(),
      })
      latestState = { curtainState: res.curtainState, introPhase: res.introPhase }
      return null
    }

    try {
      dom.renderSync(React.createElement(Harness, { progress: makeProgress(5) }))
      expect(latestState).toEqual({ curtainState: 'visible', introPhase: 'loading' })

      // 连续每 500ms 推入 done:false 进度 tick，总计推进到 3499ms 时仍未越过墙钟上限
      for (let pct = 15; pct <= 65; pct += 10) {
        act(() => {
          vi.advanceTimersByTime(500)
        })
        dom.renderSync(React.createElement(Harness, { progress: makeProgress(pct) }))
        expect(latestState).toEqual({ curtainState: 'visible', introPhase: 'loading' })
      }
      act(() => {
        vi.advanceTimersByTime(499)
      })
      expect(latestState).toEqual({ curtainState: 'visible', introPhase: 'loading' })

      // 严格在 engineReady 后第 3500ms 揭幕（绝不被 done:false 重置）
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(latestState).toEqual({ curtainState: 'fading', introPhase: 'hold_2d' })
      expect(OPENING_LOAD_SAFETY_MAX_MS).toBe(3500)
    } finally {
      dom.unmountSync()
    }
  })

  it('unblocks after OPENING_LOAD_FALLBACK_GRACE_MS when loadingProgress stays null', () => {
    vi.useFakeTimers()
    const dom = createDomHarness()
    dom.mount()
    const engineRef = {
      current: {
        setHeroProgress: vi.fn(),
        isReady: () => true,
      } as unknown as Twin3dIframeHandle,
    }
    let latestState: { curtainState: string; introPhase: string } | null = null

    function Harness() {
      const res = useHeroPacemaker({
        demoKey: 'reference_residence_110',
        engineRef,
        engineReady: true,
        loadingProgress: null,
        visible: true,
        onViewModeSync: vi.fn(),
      })
      latestState = { curtainState: res.curtainState, introPhase: res.introPhase }
      return null
    }

    try {
      dom.renderSync(React.createElement(Harness))
      act(() => {
        vi.advanceTimersByTime(OPENING_LOAD_FALLBACK_GRACE_MS - 1)
      })
      expect(latestState).toEqual({ curtainState: 'visible', introPhase: 'loading' })
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(latestState).toEqual({ curtainState: 'fading', introPhase: 'hold_2d' })
    } finally {
      dom.unmountSync()
    }
  })
})
