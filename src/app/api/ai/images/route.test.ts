import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPayloadClient: vi.fn(),
  getPluginFlags: vi.fn(),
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

import { GET as getImages, POST as postImages } from './route'
import { GET as getStyle, POST as postStyle } from './style/route'

describe('/api/ai/images 与 /api/ai/images/style 鉴权门禁', () => {
  beforeEach(() => {
    mocks.getCurrentUser.mockReset()
    mocks.getPayloadClient.mockReset()
    mocks.getPluginFlags.mockReset()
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
})
