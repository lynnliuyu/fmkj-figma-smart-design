import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPayloadClient: vi.fn(),
  getPluginFlags: vi.fn(),
  withPrepaidAi: vi.fn(),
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
vi.mock('@/lib/credit-charge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/credit-charge')>()
  return { ...actual, withPrepaidAi: mocks.withPrepaidAi }
})
vi.mock('@/plugins/ai-copilot/style-transfer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/ai-copilot/style-transfer')>()
  return { ...actual, generateStyledFloorPlan: mocks.generateStyledFloorPlan }
})

import { StyleTransferError } from '@/plugins/ai-copilot/style-transfer'
import { GET as getImages, POST as postImages } from './route'
import { GET as getStyle, POST as postStyle } from './style/route'

describe('/api/ai/images 与 /api/ai/images/style 鉴权门禁', () => {
  beforeEach(() => {
    mocks.getCurrentUser.mockReset()
    mocks.getPayloadClient.mockReset()
    mocks.getPluginFlags.mockReset()
    mocks.withPrepaidAi.mockReset()
    mocks.generateStyledFloorPlan.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('未登录调用 GET /api/ai/images 返回 401 且不返回 models/cost', async () => {
    mocks.getCurrentUser.mockResolvedValue(null)
    const res = await getImages()
    expect(res.status).toBe(401)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual({ ok: false, error: '请先登录' })
    expect(body).not.toHaveProperty('models')
    expect(body).not.toHaveProperty('cost')
  })

  it('未登录调用 GET /api/ai/images/style 返回 401 且不返回 cost/templates', async () => {
    mocks.getCurrentUser.mockResolvedValue(null)
    const res = await getStyle()
    expect(res.status).toBe(401)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual({ ok: false, error: '请先登录' })
    expect(body).not.toHaveProperty('cost')
    expect(body).not.toHaveProperty('templates')
  })

  it('未登录调用 POST /api/ai/images 与 POST /api/ai/images/style 均返回 401', async () => {
    mocks.getCurrentUser.mockResolvedValue(null)
    const r1 = await postImages(new Request('http://localhost/api/ai/images', { method: 'POST' }))
    const r2 = await postStyle(
      new Request('http://localhost/api/ai/images/style', { method: 'POST' }),
    )
    expect(r1.status).toBe(401)
    expect(r2.status).toBe(401)
  })

  it('已登录调用 GET /api/ai/images 与 GET /api/ai/images/style 正常返回 200', async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: 'u-1', collection: 'users', status: 'active' })
    const r1 = await getImages()
    const r2 = await getStyle()
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    const b1 = (await r1.json()) as { ok: boolean; models: unknown[] }
    const b2 = (await r2.json()) as { ok: boolean; templates: unknown[] }
    expect(b1.ok).toBe(true)
    expect(Array.isArray(b1.models)).toBe(true)
    expect(b2.ok).toBe(true)
    expect(Array.isArray(b2.templates)).toBe(true)
  })

  it('POST /api/ai/images/style 对 500 兜底异常脱敏，同时保留 400 StyleTransferError 与 402 业务拒绝契约', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'sk-CANARY-STYLE-KEY')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.getCurrentUser.mockResolvedValue({ id: 'u-1', collection: 'users', status: 'active' })
    mocks.getPluginFlags.mockResolvedValue({ 'ai-copilot': true })
    mocks.getPayloadClient.mockResolvedValue({})
    mocks.withPrepaidAi.mockImplementation(
      async (_payload: unknown, _meta: unknown, run: () => Promise<unknown>) => ({
        result: await run(),
        balance: 92,
      }),
    )

    const makeReq = () =>
      new Request('http://localhost/api/ai/images/style', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sourceImage: 'data:image/png;base64,iVBORw0KGgo=',
          styleId: 'cream-minimal',
        }),
      })

    // 1. 未预期内部错误 → 500 通用中文文案，绝不透出上游 URL/IP/密钥
    mocks.generateStyledFloorPlan.mockRejectedValueOnce(
      Object.assign(new Error('dial https://10.2.3.4/secret?key=sk-CANARY-STYLE-KEY'), {
        code: 'ECONNRESET',
      }),
    )
    const r500 = await postStyle(makeReq())
    expect(r500.status).toBe(500)
    const b500 = (await r500.json()) as { ok: boolean; error: string }
    expect(b500).toEqual({ ok: false, error: '风格化失败，请稍后重试' })
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('sk-CANARY')
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('10.2.3.4')
    expect(JSON.stringify(warnSpy.mock.calls)).toContain('ECONNRESET')

    // 2. StyleTransferError → 400 保留脱敏用户提示
    mocks.generateStyledFloorPlan.mockRejectedValueOnce(
      new StyleTransferError('下载生成图体积超限'),
    )
    const r400 = await postStyle(makeReq())
    expect(r400.status).toBe(400)
    expect(await r400.json()).toEqual({ ok: false, error: '下载生成图体积超限' })

    // 3. 积分不足等业务拒绝 → 保持 402
    mocks.withPrepaidAi.mockRejectedValueOnce(
      Object.assign(new Error('积分不足'), { businessRejection: true, status: 402 }),
    )
    const r402 = await postStyle(makeReq())
    expect(r402.status).toBe(402)
    expect(await r402.json()).toEqual({ ok: false, error: '积分不足' })
  })
})
