import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createInMemoryAuthCreditEnv } from '@/test-utils/domain-fixtures'

const env = createInMemoryAuthCreditEnv({ explicitLoginOnly: true })

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => env.payloadMock }))
vi.mock('next/headers', () => ({
  headers: async () => env.state.requestHeaders,
  cookies: () => env.cookies(),
}))

import { POST as wechatQrPost } from '@/app/(frontend)/auth/wechat/qr/route'
import {
  getWxacodeStateForTest,
  resetWxacodeStateForTest,
  tryCreateWxacodeDataUrl,
  WECHAT_CIRCUIT_OPEN_MS,
  WECHAT_TOKEN_PROACTIVE_REFRESH_MS,
  WECHAT_TOKEN_TIMEOUT_MS,
  WECHAT_WXACODE_TIMEOUT_MS,
} from '@/lib/mp/wxacode'

const BASE_TIME = Date.parse('2026-12-31T01:00:00.000Z')
const FAKE_PNG = Buffer.alloc(320, 0x89)

function makeQrPostReq(ip = '198.51.100.10', body: Record<string, unknown> = {}) {
  return new Request('https://fmkj.top/auth/wechat/qr', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
}

describe('Wave 2B-1: 微信扫码并行 + 紧超时 + 60s 熔断器 + 5 分钟令牌预刷新', () => {
  const prevAppId = process.env.WECHAT_MP_APPID
  const prevSecret = process.env.WECHAT_MP_SECRET
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TIME)
    env.reset()
    resetWxacodeStateForTest()
    process.env.WECHAT_MP_APPID = 'wx_test_appid'
    process.env.WECHAT_MP_SECRET = 'wx_test_secret'
  })

  afterEach(() => {
    vi.useRealTimers()
    globalThis.fetch = originalFetch
    if (prevAppId === undefined) delete process.env.WECHAT_MP_APPID
    else process.env.WECHAT_MP_APPID = prevAppId
    if (prevSecret === undefined) delete process.env.WECHAT_MP_SECRET
    else process.env.WECHAT_MP_SECRET = prevSecret
  })

  it('常量契约：token 超时 1800ms、wxacode 超时 2200ms、熔断窗口 60s、令牌提前 5 分钟预刷新', () => {
    expect(WECHAT_TOKEN_TIMEOUT_MS).toBe(1_800)
    expect(WECHAT_WXACODE_TIMEOUT_MS).toBe(2_200)
    expect(WECHAT_CIRCUIT_OPEN_MS).toBe(60_000)
    expect(WECHAT_TOKEN_PROACTIVE_REFRESH_MS).toBe(300_000)
  })

  it('POST /auth/wechat/qr 将 payload.create 与 tryCreateWxacodeDataUrl 通过 Promise.all 并行执行', async () => {
    let markCreateStarted!: () => void
    let markFetchStarted!: () => void
    const createStarted = new Promise<void>((r) => {
      markCreateStarted = r
    })
    const fetchStarted = new Promise<void>((r) => {
      markFetchStarted = r
    })
    let releaseCreate!: () => void
    let releaseFetch!: () => void

    const origCreate = env.payloadMock.create.getMockImplementation()!
    env.payloadMock.create.mockImplementationOnce(async (args) => {
      markCreateStarted()
      await new Promise<void>((r) => {
        releaseCreate = r
      })
      return origCreate(args)
    })

    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      markFetchStarted()
      if (url.includes('/cgi-bin/token')) {
        await new Promise<void>((r) => {
          releaseFetch = r
        })
        return new Response(JSON.stringify({ access_token: 'tok-par-1', expires_in: 7200 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(FAKE_PNG, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    }) as unknown as typeof fetch

    const postPromise = wechatQrPost(makeQrPostReq('198.51.100.11'))
    // 若两者串行则其中一个不会启动，此屏障必然死锁；并行时会双双到达
    await Promise.all([createStarted, fetchStarted])

    releaseCreate()
    releaseFetch()
    const res = await postPromise
    expect(res.status).toBe(200)
    const json = (await res.json()) as { ok: boolean; mode: string; qrImage: string }
    expect(json.ok).toBe(true)
    expect(json.mode).toBe('wxacode')
    expect(json.qrImage.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('上游超时/失败触发 60s 熔断器：窗口内 0 次上游请求并瞬时回退本地 SVG QR，60s 后自动半开恢复', async () => {
    let fetchCount = 0
    let shouldFail = true
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      fetchCount += 1
      if (shouldFail) throw new DOMException('timeout', 'TimeoutError')
      const url = String(input)
      if (url.includes('/cgi-bin/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-recovered', expires_in: 7200 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(FAKE_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
    }) as unknown as typeof fetch

    // 第 1 次失败：熔断打开并立刻降级本地 SVG QR
    const r1 = await wechatQrPost(makeQrPostReq('198.51.100.21'))
    const j1 = (await r1.json()) as { ok: boolean; mode: string; qrImage: string }
    expect(j1.ok).toBe(true)
    expect(j1.mode).toBe('qrcode')
    expect(j1.qrImage.startsWith('data:image/svg+xml')).toBe(true)
    expect(fetchCount).toBe(1)
    expect(getWxacodeStateForTest().circuitOpenUntil).toBe(BASE_TIME + WECHAT_CIRCUIT_OPEN_MS)

    // 熔断窗口内（+10s、+59s）：0 次上游 fetch，秒级返回本地 SVG QR
    vi.setSystemTime(BASE_TIME + 10_000)
    const r2 = await wechatQrPost(makeQrPostReq('198.51.100.22'))
    expect(((await r2.json()) as { mode: string }).mode).toBe('qrcode')
    vi.setSystemTime(BASE_TIME + 59_999)
    const r3 = await wechatQrPost(makeQrPostReq('198.51.100.23'))
    expect(((await r3.json()) as { mode: string }).mode).toBe('qrcode')
    expect(fetchCount).toBe(1)

    // 超过 60s 后熔断半开，上游恢复后立即回到 wxacode 并清零熔断
    shouldFail = false
    vi.setSystemTime(BASE_TIME + 60_001)
    const r4 = await wechatQrPost(makeQrPostReq('198.51.100.24'))
    const j4 = (await r4.json()) as { mode: string; qrImage: string }
    expect(j4.mode).toBe('wxacode')
    expect(j4.qrImage.startsWith('data:image/png;base64,')).toBe(true)
    expect(fetchCount).toBe(3) // +1 token, +1 wxacode
    expect(getWxacodeStateForTest().circuitOpenUntil).toBe(0)
  })

  it('access_token 到期前 5 分钟内后台主动预刷新，当前请求零阻塞使用旧有效令牌', async () => {
    let tokenSeq = 0
    const usedTokens: string[] = []
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('/cgi-bin/token')) {
        tokenSeq += 1
        return new Response(
          JSON.stringify({ access_token: `tok-v${tokenSeq}`, expires_in: 7200 }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      const parsed = new URL(url)
      usedTokens.push(parsed.searchParams.get('access_token') ?? '')
      return new Response(FAKE_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
    }) as unknown as typeof fetch

    // 首次拉取：获得 tok-v1（ttl = 7000s）
    const img1 = await tryCreateWxacodeDataUrl('scene-1')
    expect(img1).toBeTruthy()
    expect(tokenSeq).toBe(1)
    expect(usedTokens).toEqual(['tok-v1'])
    const firstExp = getWxacodeStateForTest().tokenExpiresAt!

    // 距到期还有 4 分钟（< 5 分钟预刷新窗）：当次立刻复用 tok-v1，并在后台静默刷出 tok-v2
    vi.setSystemTime(firstExp - 4 * 60 * 1000)
    const img2 = await tryCreateWxacodeDataUrl('scene-2')
    expect(img2).toBeTruthy()
    expect(usedTokens[1]).toBe('tok-v1')
    await Promise.resolve()
    await Promise.resolve()
    expect(tokenSeq).toBe(2)
    expect(getWxacodeStateForTest().tokenExpiresAt!).toBeGreaterThan(firstExp)

    // 下次请求直接命中新令牌 tok-v2
    const img3 = await tryCreateWxacodeDataUrl('scene-3')
    expect(img3).toBeTruthy()
    expect(usedTokens[2]).toBe('tok-v2')
  })

  it('微信令牌失效错误码 (40001/40014/42001) 仅清令牌不熔断，下次请求立即重新换票恢复', async () => {
    for (const errcode of [40001, 40014, 42001]) {
      resetWxacodeStateForTest()
      let tokenSeq = 0
      let codeAttempt = 0
      globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes('/cgi-bin/token')) {
          tokenSeq += 1
          return new Response(
            JSON.stringify({ access_token: `tok-${errcode}-${tokenSeq}`, expires_in: 7200 }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        codeAttempt += 1
        if (codeAttempt === 1) {
          return new Response(JSON.stringify({ errcode, errmsg: 'invalid token' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(FAKE_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
      }) as unknown as typeof fetch

      const first = await tryCreateWxacodeDataUrl(`scene-kicked-${errcode}`)
      expect(first).toBeNull()
      expect(getWxacodeStateForTest().hasToken).toBe(false)
      expect(getWxacodeStateForTest().circuitOpenUntil).toBe(0)

      const second = await tryCreateWxacodeDataUrl(`scene-recovered-${errcode}`)
      expect(second?.startsWith('data:image/png;base64,')).toBe(true)
      expect(tokenSeq).toBe(2)
      expect(getWxacodeStateForTest().circuitOpenUntil).toBe(0)
    }
  })

  it('expires_in <= 360 时不触发后台无限预刷新，有效期届满前复用原令牌', async () => {
    for (const expiresIn of [360, 180]) {
      resetWxacodeStateForTest()
      let tokenSeq = 0
      globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes('/cgi-bin/token')) {
          tokenSeq += 1
          return new Response(
            JSON.stringify({ access_token: `tok-short-${tokenSeq}`, expires_in: expiresIn }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(FAKE_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
      }) as unknown as typeof fetch

      expect(await tryCreateWxacodeDataUrl(`scene-short-1-${expiresIn}`)).toBeTruthy()
      expect(tokenSeq).toBe(1)

      vi.setSystemTime(Date.now() + 10_000)
      expect(await tryCreateWxacodeDataUrl(`scene-short-2-${expiresIn}`)).toBeTruthy()
      await Promise.resolve()
      await Promise.resolve()
      expect(tokenSeq).toBe(1)
    }
  })
})
