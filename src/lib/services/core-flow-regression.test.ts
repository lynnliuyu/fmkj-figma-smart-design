import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getPayloadClient: vi.fn(),
  getCatalog: vi.fn(),
  getCompanyInfo: vi.fn(),
  getProjectOwnerOptions: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: mocks.getCatalog,
  getCompanyInfo: mocks.getCompanyInfo,
  resolveMediaUrl: (m: { url?: string } | null) => m?.url ?? null,
}))

import * as fx from '@/test-utils/ui-fixtures'
import { saveProjectInput } from './project-service'
import { createQuoteForProject, saveQuoteInput, syncQuoteWithPointMap } from './quote-service'

const { kv, makeCatalogProduct: product, mockWrite: write } = fx
const user = { id: 'u-1' } as never
const written = (fn: { mock: { calls: any[][] } }) => fn.mock.calls[0]![0].data
const mockPayload = (overrides?: Record<string, unknown>) => {
  const payload = fx.createStubPayload(overrides)
  mocks.getPayloadClient.mockResolvedValue(payload)
  return payload
}
const mockCatalog = (...items: ReturnType<typeof product>[]) =>
  mocks.getCatalog.mockResolvedValue(items)
const pt = (deviceType: string, code = 'K1') => ({
  id: `el-${Math.random().toString(36).slice(2)}`,
  type: 'rectangle',
  isDeleted: false,
  customData: { code, deviceType },
})
const projectWithPoints = (elements: unknown[]) =>
  kv('id=p-1|name=湖山赋别墅|owner=u-owner|platform=米家|defaultProducts={}', {
    pointMap: { elements, appState: {}, files: {} },
  })
const mockMapPayload = (elements: unknown[], title = '湖山赋别墅 智能家居报价') =>
  mockPayload({
    findByID: vi.fn(async () => projectWithPoints(elements)),
    create: write({ id: 'q-1', title }),
  })
const storedQuote = (over?: Record<string, unknown>) =>
  fx.makeQuote({ items: [fx.makeQuoteItem()], ...over })
const mockQuotePayload = (over?: Record<string, unknown>) =>
  mockPayload({ findByID: vi.fn(async () => storedQuote()), ...over })
const saveQuote = (over: Record<string, unknown> = {}) =>
  saveQuoteInput(
    user,
    'q-1',
    kv(
      'title=湖山赋智能家居报价|status=draft|discount=#0|notes=含安装|items=[]|fees=[]',
      over,
    ) as any,
  )
const expectFail = (
  r: { ok: boolean; error?: string; fieldErrors?: Record<string, string> },
  msg: string,
  field?: string,
) => {
  expect(r.ok).toBe(false)
  if (!r.ok) expect(field ? r.fieldErrors?.[field] : r.error).toContain(msg)
}
const reopenDoc = async (collection: string, id: string, doc: unknown) => {
  mockPayload({ findByID: vi.fn(async () => doc) })
  return (await mocks.getPayloadClient()).findByID({ collection, id })
}
const BASE_PROJ = kv(
  'name=湖山赋 1 栋 101|customerName=林先生|community=湖山赋|platform=米家|budget=50000',
)

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
  mocks.getCatalog.mockReset().mockResolvedValue([product()])
  mocks.getCompanyInfo.mockReset().mockResolvedValue({ quoteNotes: '默认备注' })
})

describe('saveProjectInput：项目编辑 → 保存 → 重新打开（字段保留）', () => {
  it('新建项目：写库的 data 只有白名单字段，owner 默认自己', async () => {
    const payload = mockPayload({ create: write({ id: 'p-new' }) })
    const extra = kv('customerPhone=13800000000|address=长沙 1 栋 101|notes=客户要求全屋米家')
    const r = await saveProjectInput(user, null, {
      ...BASE_PROJ,
      ...extra,
      evil: 'drop table users',
    })
    expect(r).toEqual({ ok: true, id: 'p-new' })
    const data = written(payload.create)
    expect(data).toMatchObject({
      ...BASE_PROJ,
      ...extra,
      budget: 50000,
      owner: 'u-1',
      status: 'active',
    })
    expect(data.evil).toBeUndefined()
  })

  it('名称留空时自动生成（由集合处理，服务层传空字符串）', async () => {
    const payload = mockPayload()
    expect(
      (await saveProjectInput(user, null, { customerName: '王女士', community: '万科城' })).ok,
    ).toBe(true)
    expect(written(payload.create)).toMatchObject({ name: '', customerName: '王女士' })
  })

  it('编辑已有项目：id 存在时走 update 而非 create', async () => {
    const payload = mockPayload({
      findByID: vi.fn(async () => ({ id: 'p-1', name: '旧名', owner: 'u-1', collaborators: [] })),
      update: write({ id: 'p-1', name: '新名' }),
    })
    expect(
      (await saveProjectInput(user, 'p-1', kv('name=新名|customerName=林先生|platform=米家'))).ok,
    ).toBe(true)
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.update).toHaveBeenCalledTimes(1)
    expect(written(payload.update)).toMatchObject({ name: '新名', customerName: '林先生' })
  })

  it('保存后重新打开：读取到刚保存的字段（重开路径 = findByID 返回持久化的值）', async () => {
    const payload = mockPayload({ create: write({ id: 'p-1' }) })
    await saveProjectInput(user, null, BASE_PROJ)
    expect(await reopenDoc('projects', 'p-1', written(payload.create))).toMatchObject({
      ...BASE_PROJ,
      budget: 50000,
    })
  })

  it('非法 platform 拒绝并返回字段错误，不写库', async () => {
    const payload = mockPayload()
    expectFail(await saveProjectInput(user, null, { platform: '不是平台' }), '取值无效', 'platform')
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('非负数字校验：负数预算拒绝', async () => {
    const payload = mockPayload()
    expectFail(await saveProjectInput(user, null, { budget: '-100' }), '预算需为非负数字', 'budget')
    expect(payload.create).not.toHaveBeenCalled()
  })

  const ownerPayload = (owner: string, collab: string) =>
    mockPayload({
      findByID: vi.fn(async () => ({
        id: 'p-1',
        name: '项目',
        owner,
        collaborators: [{ user: collab, role: 'edit' }],
      })),
    })

  it('负责人转让：非负责人不能改 owner', async () => {
    const payload = ownerPayload('u-owner', 'u-1')
    expectFail(
      await saveProjectInput(user, 'p-1', { owner: 'u-9' }),
      '只有项目创建者（负责人）可以转让负责人',
    )
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('负责人转让给不在协作者名单里的人被拒绝', async () => {
    const payload = ownerPayload('u-1', 'u-2')
    expectFail(await saveProjectInput(user, 'p-1', { owner: 'u-9' }), '只能将负责人转让给', 'owner')
    expect(payload.update).not.toHaveBeenCalled()
  })
})

describe('createQuoteForProject：点位图 → 报价（生成与待选型）', () => {
  it('从点位图生成草稿报价：按产品计数、快照设备类型与图片', async () => {
    const payload = mockMapPayload([pt('switch-2', 'K1'), pt('switch-2', 'K2')])
    expect(await createQuoteForProject(user, 'p-1', 'all')).toEqual({
      ok: true,
      quoteId: 'q-1',
      pending: 0,
    })
    const data = written(payload.create)
    expect(data).toMatchObject(kv('title=湖山赋别墅 智能家居报价|status=draft|project=p-1'))
    expect(data.items).toHaveLength(1)
    expect(data.items[0]).toMatchObject(
      kv('product=prod-1|deviceType=switch-2|quantity=#2|price=#199'),
    )
  })

  it('点位类型未指定默认型号时记为待选型（pending），不计入报价', async () => {
    mockCatalog(product())
    const payload = mockMapPayload([pt('light-strip')])
    const r = await createQuoteForProject(user, 'p-1', 'all')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.pending).toBeGreaterThan(0)
    expect(written(payload.create).items).toHaveLength(0)
  })

  it('scope 过滤：只统计范围内的点位', async () => {
    const payload = mockMapPayload(
      [pt('switch-2', 'K1'), pt('light-strip', 'L1')],
      '湖山赋别墅 智能家居报价（不含灯具）',
    )
    expect((await createQuoteForProject(user, 'p-1', 'switch')).ok).toBe(true)
    const { items } = written(payload.create)
    expect([items.length, items[0].deviceType]).toEqual([1, 'switch-2'])
  })

  it('项目不存在返回 404', async () => {
    const payload = mockPayload()
    expect(await createQuoteForProject(user, 'p-missing', 'all')).toEqual(
      kv('ok=false|error=项目不存在或已被删除|status=#404'),
    )
    expect(payload.create).not.toHaveBeenCalled()
  })
})

describe('saveQuoteInput：保存报价 → 重新打开（字段保留）', () => {
  it('保存报价：写库的 data 含完整明细与费用，重新打开能读到', async () => {
    const payload = mockQuotePayload({ update: write({ total: 597 }) })
    const r = await saveQuote({
      items: [
        kv('id=row-1|name=双键开关|price=#199|quantity=#2'),
        kv('name=三键开关|price=#199|quantity=#1'),
      ],
      fees: [{ name: '安装费', amount: 100 }],
    })
    expect(r).toEqual({ ok: true, total: 597 })
    const data = written(payload.update)
    expect(data).toMatchObject(
      kv('title=湖山赋智能家居报价|status=draft|discount=#0|notes=含安装', {
        fees: [{ name: '安装费', amount: 100 }],
      }),
    )
    expect(data.items).toHaveLength(2)

    const reopened = await reopenDoc('quotes', 'q-1', { ...storedQuote(), ...data })
    expect([reopened.items.length, reopened.title]).toEqual([2, '湖山赋智能家居报价'])
  })

  it('换型号为已下架产品被拒绝', async () => {
    mockCatalog(
      product(),
      product({ id: 'prod-9', deviceType: 'switch-2', status: 'draft', name: '已下架开关' }),
    )
    const payload = mockQuotePayload()
    expectFail(
      await saveQuote({
        items: [kv('id=row-1|name=已下架开关|price=#199|quantity=#1|product=prod-9')],
      }),
      '已下架',
    )
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('新增行关联不存在产品被拒绝', async () => {
    mockCatalog(product())
    const payload = mockQuotePayload()
    expectFail(
      await saveQuote({
        items: [kv('name=神秘设备|price=#1|quantity=#1|product=no-such-product')],
      }),
      '关联的产品不存在',
    )
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('空标题 / 非法状态 / 负数金额都拒绝', async () => {
    const payload = mockQuotePayload()
    for (const [patch, msg] of [
      [{ title: '  ' }, '报价名称'],
      [{ status: 'nonsense' }, '报价状态无效'],
      [{ items: [kv('name=双键开关|price=#-5|quantity=#1')] }, '单价或数量无效'],
    ] as Array<[Record<string, unknown>, string]>) {
      expectFail(await saveQuote(patch), msg)
    }
    expect(payload.update).not.toHaveBeenCalled()
  })
})

describe('换型号的风险边界：设备类型不一致必须拒绝', () => {
  it('同一行的产品换成不同设备类型 → 拒绝并提示，避免报价与点位图脱节', async () => {
    mockCatalog(
      product({ id: 'prod-1', deviceType: 'switch-2' }),
      product({ id: 'prod-9', deviceType: 'downlight', name: '筒灯', shortName: '筒灯' }),
    )
    const payload = mockQuotePayload({ update: write({ total: 199 }) })
    expectFail(
      await saveQuote({
        title: '客厅报价',
        notes: '',
        items: [kv('id=row-1|product=prod-9|name=筒灯|price=#399|quantity=#1')],
      }),
      '同一设备类型',
    )
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('换成同设备类型的产品则放行（价格/短名跟随新产品）', async () => {
    mockCatalog(
      product({ id: 'prod-1', deviceType: 'switch-2', price: 199 }),
      product({
        id: 'prod-2',
        name: '智能开关（三键）',
        shortName: '三键',
        deviceType: 'switch-2',
        price: 259,
      }),
    )
    const payload = mockQuotePayload({ update: write({ total: 259 }) })
    const r = await saveQuote({
      title: '客厅报价',
      notes: '',
      items: [kv('id=row-1|product=prod-2|name=三键|price=#259|quantity=#1')],
    })
    expect(r).toEqual({ ok: true, total: 259 })
    expect(written(payload.update).items[0]).toMatchObject(
      kv('product=prod-2|deviceType=switch-2|shortName=三键'),
    )
  })
})

describe('syncQuoteWithPointMap：点位更新同步到已有报价', () => {
  it('同步后保留换过的型号与价格，只更新数量', async () => {
    const payload = mockPayload({
      findByID: vi.fn(async (args: { collection: string }) =>
        args.collection === 'quotes'
          ? storedQuote({ title: '湖山赋别墅 智能家居报价', project: 'p-1' })
          : projectWithPoints([pt('switch-2', 'K1'), pt('switch-2', 'K2')]),
      ),
      update: write({ total: 398, id: 'q-1' }),
    })
    expect((await syncQuoteWithPointMap(user, 'q-1')).ok).toBe(true)
    expect(written(payload.update).items[0]).toMatchObject(
      kv('id=row-1|product=prod-1|price=#199|quantity=#2'),
    )
  })
})
