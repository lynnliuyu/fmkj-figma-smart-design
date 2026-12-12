import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireCmsAdminSession: vi.fn(),
  loadAdminAnalyticsOverview: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('@/lib/admin-analytics-auth', () => ({
  requireCmsAdminSession: mocks.requireCmsAdminSession,
}))

vi.mock('@/lib/admin-analytics', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/admin-analytics')>('@/lib/admin-analytics')
  return {
    ...actual,
    loadAdminAnalyticsOverview: mocks.loadAdminAnalyticsOverview,
  }
})

import { GET } from '@/app/api/admin/analytics/overview/route'

describe('GET /api/admin/analytics/overview 权限与参数边界', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('未登录返回 401 且不触发聚合查询', async () => {
    mocks.requireCmsAdminSession.mockResolvedValue({
      ok: false,
      status: 401,
      error: '请先登录 Payload 管理后台',
    })
    const res = await GET(new Request('http://localhost:3000/api/admin/analytics/overview'))
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(mocks.loadAdminAnalyticsOverview).not.toHaveBeenCalled()
  })

  it('普通成员返回 403 且不触发聚合查询', async () => {
    mocks.requireCmsAdminSession.mockResolvedValue({
      ok: false,
      status: 403,
      error: '普通成员无权访问管理员运营驾驶舱',
    })
    const res = await GET(new Request('http://localhost:3000/api/admin/analytics/overview'))
    expect(res.status).toBe(403)
    expect(mocks.loadAdminAnalyticsOverview).not.toHaveBeenCalled()
  })

  it('admins 会话放行 200 并正确解析 range 参数', async () => {
    mocks.requireCmsAdminSession.mockResolvedValue({
      ok: true,
      adminId: 'admin-1',
      email: 'admin@fmkj.top',
    })
    mocks.loadAdminAnalyticsOverview.mockResolvedValue({ range: '30d', online: { total: 3 } })

    const res = await GET(
      new Request('http://localhost:3000/api/admin/analytics/overview?range=30d'),
    )
    expect(res.status).toBe(200)
    expect(mocks.loadAdminAnalyticsOverview).toHaveBeenCalledWith('30d')
    const json = (await res.json()) as { ok: boolean; data: { range: string } }
    expect(json.ok).toBe(true)
    expect(json.data.range).toBe('30d')
  })
})
