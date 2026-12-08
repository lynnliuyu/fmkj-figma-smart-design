import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPayloadClient: vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: mocks.getCurrentUser },
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: mocks.getPayloadClient,
}))

import { DELETE as deleteChannel, PATCH as patchChannel } from './[key]/route'
import { POST as testChannel } from './[key]/test/route'
import { GET as listChannels, POST as createChannel } from './route'

function sameOriginReq(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      host: 'localhost',
      origin: 'http://localhost',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

async function expectUnauthorized401(res: Response) {
  expect(res.status).toBe(401)
  const body = (await res.json()) as Record<string, unknown>
  expect(body).toEqual({ ok: false, error: '请先登录' })
  expect(body).not.toHaveProperty('channels')
  expect(body).not.toHaveProperty('channel')
  expect(body).not.toHaveProperty('models')
  expect(body).not.toHaveProperty('cost')
  expect(mocks.getCurrentUser).toHaveBeenCalledTimes(1)
  expect(mocks.getPayloadClient).not.toHaveBeenCalled()
}

describe('/api/ai/channels* 全部 5 个 handler 未登录必返 401 门禁', () => {
  beforeEach(() => {
    mocks.getCurrentUser.mockReset()
    mocks.getPayloadClient.mockReset()
    mocks.getCurrentUser.mockResolvedValue(null)
  })

  it('GET /api/ai/channels 未登录返回 401', async () => {
    const res = await listChannels(sameOriginReq('http://localhost/api/ai/channels', 'GET'))
    await expectUnauthorized401(res)
  })

  it('POST /api/ai/channels 未登录返回 401', async () => {
    const res = await createChannel(
      sameOriginReq('http://localhost/api/ai/channels', 'POST', { name: 'x' }),
    )
    await expectUnauthorized401(res)
  })

  it('PATCH /api/ai/channels/[key] 未登录返回 401', async () => {
    const res = await patchChannel(
      sameOriginReq('http://localhost/api/ai/channels/ch-1', 'PATCH', { name: 'y' }),
      { params: Promise.resolve({ key: 'ch-1' }) },
    )
    await expectUnauthorized401(res)
  })

  it('DELETE /api/ai/channels/[key] 未登录返回 401', async () => {
    const res = await deleteChannel(
      sameOriginReq('http://localhost/api/ai/channels/ch-1', 'DELETE'),
      { params: Promise.resolve({ key: 'ch-1' }) },
    )
    await expectUnauthorized401(res)
  })

  it('POST /api/ai/channels/[key]/test 未登录返回 401', async () => {
    const res = await testChannel(
      sameOriginReq('http://localhost/api/ai/channels/ch-1/test', 'POST'),
      { params: Promise.resolve({ key: 'ch-1' }) },
    )
    await expectUnauthorized401(res)
  })
})
