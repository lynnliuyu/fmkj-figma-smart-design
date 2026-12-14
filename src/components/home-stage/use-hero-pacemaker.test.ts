import { describe, expect, it } from 'vitest'

import {
  GROWTH_KEYFRAMES,
  GROWTH_MS,
  OPENING_CURTAIN_FADE_MS,
  OPENING_MORPH_KEYFRAMES,
  OPENING_MORPH_MS,
  OPENING_PLAN_HOLD_MS,
  RETURN_TO_PLAN_MS,
  growthProgressAt,
  openingMorphProgressAt,
  returnProgressAt,
} from './use-hero-pacemaker'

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
})
