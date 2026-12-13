import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CLIENT_ERROR_WINDOW_MS,
  MAX_SAME_FINGERPRINT_PER_WINDOW,
  resetClientErrorRateLimiter,
  shouldReportClientError,
  trackAiStepResult,
  trackClientError,
  trackCreditsInsufficient,
  trackWechatQrOpen,
} from '@/lib/analytics-client'

describe('analytics-client 脱敏上报、指纹限频与静默容错', () => {
  const sentPayloads: Array<Record<string, unknown>> = []
  let origWindow: unknown
  let origNavigator: unknown
  let origFetch: unknown

  beforeEach(() => {
    sentPayloads.length = 0
    resetClientErrorRateLimiter()
    origWindow = globalThis.window
    origNavigator = globalThis.navigator
    origFetch = globalThis.fetch

    const storage = new Map<string, string>()
    const sendBeacon = vi.fn((_url: string, blob: Blob) => {
      void blob.text().then((txt) => {
        sentPayloads.push(JSON.parse(txt) as Record<string, unknown>)
      })
      return true
    })

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: { pathname: '/projects/550e8400-e29b-41d4-a716-446655440000/3d' },
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => {
            storage.set(k, v)
          },
        },
      },
    })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        platform: 'MacIntel',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        sendBeacon,
      },
    })
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator })
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: origFetch })
  })

  it('同一指纹 60 秒内最多放行 3 次，不同指纹与时间窗滑动后可继续上报', () => {
    const t0 = 1_700_000_000_000
    for (let i = 0; i < MAX_SAME_FINGERPRINT_PER_WINDOW; i++) {
      expect(shouldReportClientError('fp_1111222233334444', t0 + i * 1000)).toBe(true)
    }
    // 第 4 次同指纹触发限频
    expect(shouldReportClientError('fp_1111222233334444', t0 + 4000)).toBe(false)
    // 不同指纹不受该指纹桶限制
    expect(shouldReportClientError('fp_aaaabbbbccccdddd', t0 + 4000)).toBe(true)
    // 超过 60s 窗口后恢复上报
    expect(shouldReportClientError('fp_1111222233334444', t0 + CLIENT_ERROR_WINDOW_MS + 10)).toBe(
      true,
    )
  })

  it('trackClientError 严格脱敏敏感信息、过滤良性报错并按指纹防风暴', async () => {
    const t0 = 1_700_000_000_000
    const err = new TypeError(
      'Load failed https://fmkj.top/api?token=secret999&email=vip@fmkj.top Authorization: Bearer jwt_secret_token password=Pass123!',
    )

    const r1 = trackClientError({ error: err, source: 'window-error', nowMs: t0 })
    const r2 = trackClientError({ error: err, source: 'window-error', nowMs: t0 + 1000 })
    const r3 = trackClientError({ error: err, source: 'window-error', nowMs: t0 + 2000 })
    const r4 = trackClientError({ error: err, source: 'window-error', nowMs: t0 + 3000 })

    expect(r1.sent).toBe(true)
    expect(r2.sent).toBe(true)
    expect(r3.sent).toBe(true)
    expect(r4.sent).toBe(false)
    expect(r1.fingerprint).toBe(r4.fingerprint)

    // 良性错误直接跳过
    expect(trackClientError({ error: 'ResizeObserver loop limit exceeded', nowMs: t0 }).sent).toBe(
      false,
    )

    await new Promise((r) => setTimeout(r, 10))
    expect(sentPayloads).toHaveLength(3)
    const raw = JSON.stringify(sentPayloads[0])
    expect(raw).not.toContain('secret999')
    expect(raw).not.toContain('vip@fmkj.top')
    expect(raw).not.toContain('jwt_secret_token')
    expect(raw).not.toContain('Pass123!')
    expect(sentPayloads[0]?.path).toBe('/projects/[id]/3d')
  })

  it('上报通道抛错时静默吞掉，绝不引起二次报错，且支持宣传期快捷事件上报', async () => {
    const throwingBeacon = vi.fn(() => {
      throw new Error('beacon exploded')
    })
    const rejectingFetch = vi.fn(() => Promise.reject(new Error('network down')))
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Chrome', sendBeacon: throwingBeacon },
    })
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: rejectingFetch })

    expect(() =>
      trackClientError({ error: new Error('boom'), source: 'window-error' }),
    ).not.toThrow()
    expect(() => trackWechatQrOpen('home-cta')).not.toThrow()
    expect(() =>
      trackCreditsInsufficient({ aiAction: 'standardize', reasonCode: '402' }),
    ).not.toThrow()
    expect(() =>
      trackAiStepResult({ aiAction: 'smart_points', ok: true, durationMs: 1200 }),
    ).not.toThrow()
    expect(() =>
      trackAiStepResult({
        aiAction: 'twin3d',
        ok: false,
        durationMs: 2400,
        reasonCode: 'webgl_lost',
      }),
    ).not.toThrow()
  })
})
