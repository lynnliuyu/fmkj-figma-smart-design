import { randomBytes } from 'node:crypto'
import dnsPromises from 'node:dns/promises'
import { EventEmitter } from 'node:events'
import https from 'node:https'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPayloadClient: vi.fn(),
  getPluginFlags: vi.fn(),
  generateStyledFloorPlan: vi.fn(),
  actualGenerateStyledFloorPlan: null as null | ((...args: never[]) => unknown),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: mocks.getCurrentUser },
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: mocks.getPayloadClient,
}))
vi.mock('@/plugins/state', () => ({
  getPluginFlags: mocks.getPluginFlags,
}))
vi.mock('@/plugins/ai-copilot/style-transfer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/ai-copilot/style-transfer')>()
  mocks.actualGenerateStyledFloorPlan = actual.generateStyledFloorPlan as (
    ...args: never[]
  ) => unknown
  return { ...actual, generateStyledFloorPlan: mocks.generateStyledFloorPlan }
})

import { STYLE_TEMPLATES } from '@/lib/style-templates'
import { STYLE_TRANSFER_COST, StyleTransferError } from '@/plugins/ai-copilot/style-transfer'

import { POST } from './route'

function makeRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/ai/images/style', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /api/ai/images/style 错误分类、全额退款与脱敏日志', () => {
  const ledgerCalls: Array<{ user: string; delta: number; reason: string }> = []

  beforeEach(() => {
    ledgerCalls.length = 0
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'sk-CANARY-ROUTE-KEY')
    mocks.getCurrentUser.mockResolvedValue({
      id: 'u-style-1',
      collection: 'users',
      status: 'active',
    })
    mocks.getPluginFlags.mockResolvedValue({ 'ai-copilot': true })
    mocks.getPayloadClient.mockResolvedValue({
      create: vi.fn(async (args: { data: { user: string; delta: number; reason: string } }) => {
        ledgerCalls.push({
          user: args.data.user,
          delta: args.data.delta,
          reason: args.data.reason,
        })
        return { balanceAfter: 100 + args.data.delta }
      }),
    })
    mocks.generateStyledFloorPlan.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('区分 400 客户端参数错误与 502/503 上游暂时故障，并在每次失败后通过真实 withPrepaidAi 全额退还积分', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 1. 客户端参数错误（格式非法）→ 400 + 预扣 8 积分后立刻全额退回 +8
    mocks.generateStyledFloorPlan.mockRejectedValueOnce(
      new StyleTransferError('源户型图格式不支持，请上传 PNG/JPG/WebP', 400, 'client'),
    )
    const r400 = await POST(makeRequest({ sourceImage: 'bad-image', styleId: 'cream-minimal' }))
    expect(r400.status).toBe(400)
    expect(await r400.json()).toEqual({
      ok: false,
      error: '源户型图格式不支持，请上传 PNG/JPG/WebP',
    })
    expect(ledgerCalls).toEqual([
      { user: 'u-style-1', delta: -STYLE_TRANSFER_COST, reason: 'AI 户型图风格化 · 风格模板' },
      {
        user: 'u-style-1',
        delta: STYLE_TRANSFER_COST,
        reason: '失败退款 · AI 户型图风格化 · 风格模板',
      },
    ])

    // 2. 上游网络不可用 / 503 → HTTP 503 + 全额退款 + stage 脱敏日志
    ledgerCalls.length = 0
    mocks.generateStyledFloorPlan.mockRejectedValueOnce(
      new StyleTransferError('风格化服务暂时不可用，请稍后重试', 503, 'upstream'),
    )
    const r503 = await POST(
      makeRequest({ sourceImage: 'data:image/png;base64,AAAA', styleId: 'cream-minimal' }),
    )
    expect(r503.status).toBe(503)
    expect(await r503.json()).toEqual({ ok: false, error: '风格化服务暂时不可用，请稍后重试' })
    expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])

    // 3. 上游 502 / 504 / 下载失败 / 上游 401（绝不误返客户端 401）→ HTTP 502 + 全额退款
    for (const upstreamErr of [
      new StyleTransferError('风格化服务返回异常（HTTP 502），请稍后重试', 502, 'upstream'),
      new StyleTransferError('风格化请求超时', 504, 'upstream'),
      new StyleTransferError('风格化服务返回异常（HTTP 401），请稍后重试', 401, 'upstream'),
      new StyleTransferError('下载生成图体积超限', undefined, 'upstream'),
    ]) {
      ledgerCalls.length = 0
      mocks.generateStyledFloorPlan.mockRejectedValueOnce(upstreamErr)
      const res = await POST(
        makeRequest({ sourceImage: 'data:image/png;base64,AAAA', styleId: 'cream-minimal' }),
      )
      expect(res.status).toBe(502)
      expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])
    }

    // 4. 上游 429 限流 → HTTP 503 + 全额退款
    ledgerCalls.length = 0
    mocks.generateStyledFloorPlan.mockRejectedValueOnce(
      new StyleTransferError('风格化服务返回异常（HTTP 429），请稍后重试', 429, 'upstream'),
    )
    const r429 = await POST(
      makeRequest({ sourceImage: 'data:image/png;base64,AAAA', styleId: 'cream-minimal' }),
    )
    expect(r429.status).toBe(503)
    expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])

    // 日志零泄露密钥与 URL/IP，包含结构化 stage
    const logged = JSON.stringify(warnSpy.mock.calls)
    expect(logged).toContain('route_upstream')
    expect(logged).not.toContain('sk-CANARY')
  })

  it('真实调用链（不跳过 generateStyledFloorPlan）：Sharp 坏图解码返 400、上游 JSON null/非对象与 307 重定向返 502 且全额退款', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.generateStyledFloorPlan.mockImplementation((args: never) =>
      mocks.actualGenerateStyledFloorPlan!(args),
    )
    const styleId = STYLE_TEMPLATES[0]!.id

    // 1. 合法 data URL 头 + 足够长度但内容损坏无法解码 → 真实 Sharp 异常归类为客户端 400（绝不逃逸 500）+ 全额退积分
    const corruptPng = `data:image/png;base64,${Buffer.alloc(2048, 0xab).toString('base64')}`
    const badDecodeRes = await POST(makeRequest({ sourceImage: corruptPng, styleId }))
    expect(badDecodeRes.status).toBe(400)
    expect(await badDecodeRes.json()).toEqual({
      ok: false,
      error: '源户型图无法解码，请上传有效的 PNG/JPG/WebP 图片',
    })
    expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])

    // 2. 有效图片走真实生产固定 IPv4 直连链路：上游返回合法 JSON `null` / `[]` / `123` / `{"data":[null]}` → 严格归类为上游 502（绝不逃逸 500）+ 全额退积分
    const validPngBuf = await sharp(randomBytes(64 * 64 * 3), {
      raw: { width: 64, height: 64, channels: 3 },
    })
      .png()
      .toBuffer()
    const validSource = `data:image/png;base64,${validPngBuf.toString('base64')}`
    const lookupSpy = vi
      .spyOn(dnsPromises, 'lookup')
      .mockResolvedValue([{ address: '104.20.23.154', family: 4 }] as never)
    const httpsSpy = vi.spyOn(https, 'request')
    const mockPinnedPostResponse = (statusCode: number, bodyText: string) => {
      httpsSpy.mockImplementationOnce(((
        options: Record<string, unknown>,
        cb?: (res: unknown) => void,
      ) => {
        expect(options.host).toBe('104.20.23.154')
        expect(options.servername).toBe('api.apikey.fan')
        expect(options.rejectUnauthorized).toBe(true)
        const req = Object.assign(new EventEmitter(), {
          end: () => {
            const res = Object.assign(new EventEmitter(), {
              statusCode,
              headers: {},
              complete: true,
              destroy: vi.fn(),
            })
            cb?.(res)
            if (statusCode >= 200 && statusCode < 300) {
              res.emit('data', Buffer.from(bodyText))
              res.emit('end')
            }
          },
          destroy: vi.fn(),
        })
        return req as never
      }) as never)
    }

    for (const badBody of ['null', '[]', '123', '{"data":[null]}']) {
      ledgerCalls.length = 0
      mockPinnedPostResponse(200, badBody)
      const res = await POST(makeRequest({ sourceImage: validSource, styleId }))
      expect(res.status).toBe(502)
      expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])
    }

    // 3. 生产主路径上游返回 307 重定向 → 直连层拒绝跟随且不重试，归类 502 + 全额退积分
    ledgerCalls.length = 0
    httpsSpy.mockClear()
    mockPinnedPostResponse(307, '')
    const redirRes = await POST(makeRequest({ sourceImage: validSource, styleId }))
    expect(redirRes.status).toBe(502)
    expect(httpsSpy).toHaveBeenCalledTimes(1)
    expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])

    // 4. 生产主路径系统 DNS 被重绑定至内网 IP（169.254.169.254）→ 0 次 HTTPS 建连、归类 502 + 全额退积分
    ledgerCalls.length = 0
    httpsSpy.mockClear()
    lookupSpy.mockResolvedValueOnce([{ address: '169.254.169.254', family: 4 }] as never)
    const rebindRes = await POST(makeRequest({ sourceImage: validSource, styleId }))
    expect(rebindRes.status).toBe(502)
    expect(httpsSpy).not.toHaveBeenCalled()
    expect(ledgerCalls.map((c) => c.delta)).toEqual([-STYLE_TRANSFER_COST, STYLE_TRANSFER_COST])
  })
})
