import { beforeEach, describe, expect, it, vi } from 'vitest'

const authState = {
  user: null as { id: string; name: string; email: string } | null,
}

const plannerMocks = {
  loadProjectPlannerState: vi.fn(),
  persistProjectPlannerUpdate: vi.fn(),
}

const installMocks = {
  getProjectInstallOrderDraft: vi.fn(),
  listOwnerInstallOrders: vi.fn(),
  createInstallOrderForOwner: vi.fn(),
  getOwnerInstallOrderById: vi.fn(),
  updateOwnerInstallOrder: vi.fn(),
}

vi.mock('@/lib/mp/auth', () => ({
  getMpUser: vi.fn(async () => authState.user),
}))

vi.mock('@/lib/owner-planner-server', () => ({
  loadProjectPlannerState: (...args: unknown[]) => plannerMocks.loadProjectPlannerState(...args),
  persistProjectPlannerUpdate: (...args: unknown[]) =>
    plannerMocks.persistProjectPlannerUpdate(...args),
}))

vi.mock('@/lib/install-marketplace-server', () => ({
  getProjectInstallOrderDraft: (...args: unknown[]) =>
    installMocks.getProjectInstallOrderDraft(...args),
  listOwnerInstallOrders: (...args: unknown[]) => installMocks.listOwnerInstallOrders(...args),
  createInstallOrderForOwner: (...args: unknown[]) =>
    installMocks.createInstallOrderForOwner(...args),
  getOwnerInstallOrderById: (...args: unknown[]) => installMocks.getOwnerInstallOrderById(...args),
  updateOwnerInstallOrder: (...args: unknown[]) => installMocks.updateOwnerInstallOrder(...args),
}))

import { GET as plannerGet, PUT as plannerPut } from './route'
import { GET as ordersGet, POST as ordersPost } from '../../install-orders/route'
import { GET as orderByIdGet, PUT as orderByIdPut } from '../../install-orders/[id]/route'

const OWNER_USER = { id: 'u-owner', name: '林业主', email: 'owner@example.com' }

describe('/mp/v1 业主 5 步规划与安装单接口 (#791)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.user = null
  })

  it('未登录请求一律返回 401 UNAUTHORIZED', async () => {
    const r1 = await plannerGet(new Request('http://localhost/mp/v1/planner/p1'), {
      params: Promise.resolve({ projectId: 'p1' }),
    })
    const r2 = await plannerPut(
      new Request('http://localhost/mp/v1/planner/p1', { method: 'PUT', body: '{}' }),
      { params: Promise.resolve({ projectId: 'p1' }) },
    )
    const r3 = await ordersGet(new Request('http://localhost/mp/v1/install-orders'), {
      params: Promise.resolve({}),
    })
    const r4 = await ordersPost(
      new Request('http://localhost/mp/v1/install-orders', { method: 'POST', body: '{}' }),
      { params: Promise.resolve({}) },
    )
    const r5 = await orderByIdGet(new Request('http://localhost/mp/v1/install-orders/o1'), {
      params: Promise.resolve({ id: 'o1' }),
    })
    const r6 = await orderByIdPut(
      new Request('http://localhost/mp/v1/install-orders/o1', { method: 'PUT', body: '{}' }),
      { params: Promise.resolve({ id: 'o1' }) },
    )
    for (const res of [r1, r2, r3, r4, r5, r6]) {
      expect(res.status).toBe(401)
      const json = (await res.json()) as { ok: boolean; code: string }
      expect(json.ok).toBe(false)
      expect(json.code).toBe('UNAUTHORIZED')
    }
  })

  it('GET / PUT planner 透传归属校验结果、409 错误码且零成本/原链接泄露', async () => {
    authState.user = OWNER_USER
    plannerMocks.loadProjectPlannerState.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        state: {
          projectId: 'p1',
          projectName: '观云府',
          quoteTotal: 1200,
          quote: {
            lines: [
              {
                deviceType: 'spotlight',
                productId: 'prod-1',
                productName: '防眩射灯',
                hasJdLink: true,
                hasTaobaoUrl: false,
                hasTaobaoTpwd: true,
              },
            ],
          },
        },
        catalog: [],
      },
    })

    const getRes = await plannerGet(new Request('http://localhost/mp/v1/planner/p1'), {
      params: Promise.resolve({ projectId: 'p1' }),
    })
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('Cache-Control')).toBe('private, no-store')
    const rawText = await getRes.text()
    expect(rawText).not.toMatch(/costPrice|"cost"|jdUrl|tbUrl|tbTpwd|platformFeeYuan/)
    expect(plannerMocks.loadProjectPlannerState).toHaveBeenCalledWith(OWNER_USER, 'p1')

    plannerMocks.persistProjectPlannerUpdate.mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: '当前图纸包含手工或 AI 点位',
      code: 'CONFIRM_OVERWRITE_POINTS',
    })
    const conflictRes = await plannerPut(
      new Request('http://localhost/mp/v1/planner/p1', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules: { lightingMode: 'main_light', ecosystem: 'mijia' } }),
      }),
      { params: Promise.resolve({ projectId: 'p1' }) },
    )
    expect(conflictRes.status).toBe(409)
    const conflictJson = (await conflictRes.json()) as { ok: boolean; code: string }
    expect(conflictJson.ok).toBe(false)
    expect(conflictJson.code).toBe('CONFIRM_OVERWRITE_POINTS')

    plannerMocks.persistProjectPlannerUpdate.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: '没有权限修改该项目',
    })
    const forbiddenRes = await plannerPut(
      new Request('http://localhost/mp/v1/planner/p-other', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swap: { deviceType: 'spotlight', productId: 'prod-1' } }),
      }),
      { params: Promise.resolve({ projectId: 'p-other' }) },
    )
    expect(forbiddenRes.status).toBe(403)
  })

  it('install-orders 支持脱敏草稿、创建、列表、单条读取与关闭（零平台抽成或服务商私密泄露）', async () => {
    authState.user = OWNER_USER
    installMocks.getProjectInstallOrderDraft.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        projectId: 'p1',
        projectName: '观云府',
        pointCount: 18,
        suggestedCategories: ['switches', 'lighting'],
      },
    })
    const draftRes = await ordersGet(
      new Request('http://localhost/mp/v1/install-orders?draftProjectId=p1'),
      { params: Promise.resolve({}) },
    )
    expect(draftRes.status).toBe(200)
    expect((await draftRes.json()).data.draft.pointCount).toBe(18)

    installMocks.listOwnerInstallOrders.mockResolvedValueOnce([
      {
        id: 'ord-1',
        projectId: 'p1',
        status: 'open',
        city: '杭州',
        district: '滨江区',
        bids: [
          {
            id: 'bid-1',
            partnerName: '认证服务商 A',
            proposedPriceYuan: 1800,
            message: '可配合油漆完工后上门',
          },
        ],
      },
    ])
    const listRes = await ordersGet(new Request('http://localhost/mp/v1/install-orders'), {
      params: Promise.resolve({}),
    })
    expect(listRes.status).toBe(200)
    const listText = await listRes.text()
    expect(listText).not.toMatch(/platformFeeYuan|partnerPhone|partnerWechat|contactPhone/)

    installMocks.createInstallOrderForOwner.mockResolvedValueOnce({
      ok: true,
      status: 201,
      data: { id: 'ord-2', status: 'open' },
    })
    const createRes = await ordersPost(
      new Request('http://localhost/mp/v1/install-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: 'p1', city: '杭州', district: '滨江区' }),
      }),
      { params: Promise.resolve({}) },
    )
    expect(createRes.status).toBe(201)

    installMocks.updateOwnerInstallOrder.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { id: 'ord-2', status: 'closed' },
    })
    const closeRes = await orderByIdPut(
      new Request('http://localhost/mp/v1/install-orders/ord-2', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'closed' }),
      }),
      { params: Promise.resolve({ id: 'ord-2' }) },
    )
    expect(closeRes.status).toBe(200)
    expect((await closeRes.json()).data.order.status).toBe('closed')

    installMocks.getOwnerInstallOrderById.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: '无权查看他人的安装需求单',
    })
    const idorRes = await orderByIdGet(
      new Request('http://localhost/mp/v1/install-orders/ord-other'),
      { params: Promise.resolve({ id: 'ord-other' }) },
    )
    expect(idorRes.status).toBe(403)
  })
})
