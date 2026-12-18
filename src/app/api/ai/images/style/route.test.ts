import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPayloadClient: vi.fn(),
  getPluginFlags: vi.fn(),
  generateStyledFloorPlan: vi.fn(),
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
  return { ...actual, generateStyledFloorPlan: mocks.generateStyledFloorPlan }
})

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
})
