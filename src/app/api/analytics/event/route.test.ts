import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  create: vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: mocks.getCurrentUser },
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({
    create: mocks.create,
  }),
}))

import { POST } from '@/app/api/analytics/event/route'
import { resetRateLimits } from '@/lib/rate-limit'

function makeReq(body: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/analytics/event', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      'x-forwarded-for': '203.0.113.10',
      ...headers,
    },
    body,
  })
}

describe('POST /api/analytics/event 防刷、脱敏与入库边界', () => {
  beforeEach(() => {
    resetRateLimits()
    vi.clearAllMocks()
    mocks.getCurrentUser.mockResolvedValue(null)
    mocks.create.mockResolvedValue({ id: 'ev-1' })
  })

  it('拒绝超过 4KB 的超大请求体（413）', async () => {
    const huge = JSON.stringify({
      eventType: 'pageview',
      path: '/',
      visitorHash: 'v1_0123456789abcdef0123456789abcdef',
      pad: 'x'.repeat(4200),
    })
    const res = await POST(makeReq(huge))
    expect(res.status).toBe(413)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('拒绝跨站 Origin（403）与非法事件载荷（400）', async () => {
    const cross = await POST(
      makeReq(
        JSON.stringify({
          eventType: 'pageview',
          path: '/',
          visitorHash: 'v1_0123456789abcdef0123456789abcdef',
        }),
        { origin: 'https://evil.example.com' },
      ),
    )
    expect(cross.status).toBe(403)

    const invalid = await POST(
      makeReq(JSON.stringify({ eventType: 'unknown', path: '/', visitorHash: 'bad' })),
    )
    expect(invalid.status).toBe(400)
  })

  it('自动忽略搜索引擎爬虫与 /admin 路径（返回 202 且不落库）', async () => {
    const botRes = await POST(
      makeReq(
        JSON.stringify({
          eventType: 'pageview',
          path: '/',
          visitorHash: 'v1_0123456789abcdef0123456789abcdef',
        }),
        { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
      ),
    )
    expect(botRes.status).toBe(202)

    const adminRes = await POST(
      makeReq(
        JSON.stringify({
          eventType: 'pageview',
          path: '/admin/collections/users',
          visitorHash: 'v1_0123456789abcdef0123456789abcdef',
        }),
      ),
    )
    expect(adminRes.status).toBe(202)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('合法事件写入脱敏数据：仅服务端解析 user，绝不落库客户端 IP，且支持限流 429', async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: 'user-uuid-1' })

    const res = await POST(
      makeReq(
        JSON.stringify({
          eventType: 'download',
          path: '/download?token=secret123',
          platform: 'desktop-mac',
          appVersion: '1.5.2',
          visitorHash: 'v1_0123456789abcdef0123456789abcdef',
          user: 'spoofed-user-id',
          meta: { target: 'mac-arm64', file: 'FanmengSpace-1.5.2-arm64.dmg', version: '1.5.2' },
        }),
      ),
    )
    expect(res.status).toBe(202)
    expect(mocks.create).toHaveBeenCalledTimes(1)
    const call = mocks.create.mock.calls[0]?.[0] as {
      collection: string
      data: Record<string, unknown>
    }
    expect(call.collection).toBe('site-analytics-events')
    expect(call.data.user).toBe('user-uuid-1')
    expect(call.data.path).toBe('/download')
    expect(JSON.stringify(call.data)).not.toContain('203.0.113.10')
    expect(JSON.stringify(call.data)).not.toContain('spoofed-user-id')

    // 超过单访客 60 次/分钟后触发 429
    let hit429 = false
    for (let i = 0; i < 65; i++) {
      const r = await POST(
        makeReq(
          JSON.stringify({
            eventType: 'heartbeat',
            path: '/',
            platform: 'web',
            visitorHash: 'v1_0123456789abcdef0123456789abcdef',
          }),
        ),
      )
      if (r.status === 429) {
        hit429 = true
        break
      }
    }
    expect(hit429).toBe(true)
  })

  it('#604 兼容接收宣传期语义事件并对同指纹错误做防风暴限频', async () => {
    const vid = 'v1_fedcba9876543210fedcba9876543210'

    const wxRes = await POST(
      makeReq(
        JSON.stringify({
          eventType: 'wechat_qr_open',
          path: '/',
          platform: 'web',
          visitorHash: vid,
          meta: { source: 'home-fab' },
        }),
      ),
    )
    expect(wxRes.status).toBe(202)
    expect(mocks.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'funnel',
          meta: expect.objectContaining({ step: 'wechat_qr_open', action: 'wechat_qr_open' }),
        }),
      }),
    )

    let hitErrStorm429 = false
    for (let i = 0; i < 15; i++) {
      const r = await POST(
        makeReq(
          JSON.stringify({
            eventType: 'client_error',
            path: '/projects/550e8400-e29b-41d4-a716-446655440000/3d',
            platform: 'web',
            visitorHash: vid,
            meta: {
              errorName: 'WebGLContextLost',
              errorSummary: 'WebGL context lost',
              fingerprint: 'fp_aaaa1111bbbb2222',
            },
          }),
        ),
      )
      if (r.status === 429) {
        hitErrStorm429 = true
        break
      }
    }
    expect(hitErrStorm429).toBe(true)
  })
})
