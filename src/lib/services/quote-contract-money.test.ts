/**
 * 报价 / 合同服务层的「算钱」与「锁定」回归。
 *
 * 这些函数是网页 Server Action 和小程序共用的入口。这里用内存假 Payload 驱动真实实现，
 * 断言的是最终写进数据库的 data，而不是「调用了一下没抛错」。
 */
import { APIError } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CatalogProduct } from '@/lib/cached-data'
import { MANUAL_QUOTE_PRODUCT_TAG } from '@/lib/quotes'
import { catalogItem, makeCatalogProduct, makeContractInput } from '@/test-utils/commerce-fixtures'

const mocks = vi.hoisted(() => ({
  getPayloadClient: vi.fn(),
  getCatalog: vi.fn(),
  getCompanyInfo: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: mocks.getCatalog,
  getCompanyInfo: mocks.getCompanyInfo,
  resolveMediaUrl: (m: { url?: string } | null) => m?.url ?? null,
}))

import { countScenePoints } from '@/lib/point-count'
import { saveContractInput } from './contract-service'
import { saveQuoteInput, summarizePointMapForQuote, syncQuoteWithPointMap } from './quote-service'

const IMG = { id: 'm-1', url: '/img/sw.jpg', alt: 'switch' }
const product = (over: Partial<CatalogProduct> = {}) => makeCatalogProduct({ image: IMG, ...over })
const manualProduct = () =>
  product({
    id: 'manual-1',
    sku: 'MANUAL-1',
    price: 0,
    status: 'inactive',
    tags: [MANUAL_QUOTE_PRODUCT_TAG],
  })

const A_NAME = '三开智能开关（点位A）'
const B_NAME = '三开智能开关（报价B）'
const sw3A = () =>
  catalogItem('prod-a', A_NAME, 'SW-3-A', 259, {
    shortName: '点位开关 A',
    deviceType: 'switch-3',
    image: IMG,
  })
const sw3B = (shortName: string | null = '三开短名 B') =>
  catalogItem('prod-b', B_NAME, 'SW-3-B', 299, { shortName, deviceType: 'switch-3', image: IMG })

const user = { id: 'u-1' } as never
type WriteArgs = { data: Record<string, any>; id?: string }
const write = <T>(result: T) => vi.fn(async (_args: WriteArgs) => result)
const firstWriteData = (update: ReturnType<typeof write>) => update.mock.calls[0]![0].data

function setupPayload(doc: unknown, updateResult: unknown = { total: 0 }) {
  const update = write(updateResult)
  mocks.getPayloadClient.mockResolvedValue({ findByID: vi.fn(async () => doc), update })
  return update
}

const ptEl = (deviceType: string, productId?: string) => ({
  customData: { deviceType, ...(productId ? { productId } : {}) },
})
const repeatPt = (n: number, deviceType: string, productId?: string) =>
  Array.from({ length: n }, () => ptEl(deviceType, productId))

function syncSetup(
  items: unknown[],
  elements: unknown[],
  opts: {
    title?: string
    fees?: { name: string; amount: number }[]
    total?: number
    defaultProducts?: Record<string, string>
  } = {},
) {
  const quote = {
    id: 'q-1',
    title: opts.title ?? '项目报价',
    project: 'p-1',
    items,
    ...(opts.fees ? { fees: opts.fees } : {}),
  }
  const project = {
    id: 'p-1',
    name: '某项目',
    platform: '米家',
    defaultProducts: opts.defaultProducts ?? {},
    pointMap: { elements },
  }
  const update = write({ total: opts.total ?? 0 })
  mocks.getPayloadClient.mockResolvedValue({
    findByID: vi.fn(async ({ collection }: { collection: string }) =>
      collection === 'quotes' ? quote : project,
    ),
    update,
  })
  return update
}

const pay = (name: string, percent: number, received = false, id?: string) => ({
  ...(id ? { id } : {}),
  name,
  percent,
  received,
})
const storedContract = (signed = false) => ({
  status: signed ? 'signed' : 'draft',
  quote: 'q-1',
  payments: signed
    ? [pay('首付款', 50, false, 'pay-1'), pay('尾款', 50, false, 'pay-2')]
    : [pay('首付款', 100, false, 'pay-1')],
})

function expectRejected(
  r: { ok: boolean; error?: string },
  substr: string,
  update?: ReturnType<typeof write>,
) {
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.error).toContain(substr)
  if (update) expect(update).not.toHaveBeenCalled()
}

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
  mocks.getCatalog.mockReset()
  mocks.getCompanyInfo.mockReset()
  mocks.getCatalog.mockResolvedValue([product()])
  mocks.getCompanyInfo.mockResolvedValue({ quoteNotes: '默认备注' })
})

describe('saveQuoteInput：写进库的金额由服务端决定', () => {
  const stored = () => ({
    items: [
      {
        id: 'row-1',
        product: 'prod-1',
        deviceType: 'switch-2',
        image: 'm-1',
        name: '旧名称',
        shortName: '旧短名',
        sku: 'SW-2',
        unit: '只',
        price: 100,
        quantity: 1,
      },
    ],
  })
  const base = { title: '客厅报价', status: 'draft', discount: 0, notes: '', items: [], fees: [] }
  const save = (patch: Record<string, unknown>, doc: unknown = stored(), total = 0) => {
    const update = setupPayload(doc, { total })
    return { promise: saveQuoteInput(user, 'q-1', { ...base, ...patch }), update }
  }

  it('单价 × 数量由集合 hook 重算，返回的 total 来自服务端', async () => {
    const { promise, update } = save(
      { items: [{ id: 'row-1', name: '开关', price: 199, quantity: 2 }] },
      stored(),
      398,
    )
    expect(await promise).toEqual({ ok: true, total: 398 })
    const data = firstWriteData(update)
    expect(data.total).toBeUndefined()
    expect(data.items[0]).toMatchObject({ price: 199, quantity: 2 })
  })

  it('拒绝负数单价 / 数量（防止负金额混入明细）', async () => {
    const { promise, update } = save({ items: [{ name: '开关', price: -1, quantity: 2 }] })
    expectRejected(await promise, '单价或数量无效', update)
  })

  it('拒绝负数优惠（优惠只允许抵扣，不能加价）', async () => {
    const { promise, update } = save({ discount: -5 })
    expectRejected(await promise, '优惠金额需为非负数字', update)
  })

  it('明细超过 300 行直接拒绝（防止一次提交撑爆文档）', async () => {
    const items = Array.from({ length: 301 }, (_, i) => ({ name: `行${i}`, price: 1, quantity: 1 }))
    const { promise, update } = save({ items })
    expectRejected(await promise, '明细条数过多', update)
  })

  it('已下架产品不能加入报价', async () => {
    mocks.getCatalog.mockResolvedValue([product({ status: 'inactive', tags: ['Aqara 批次'] })])
    const { promise } = save({
      items: [{ product: 'prod-1', name: '开关', price: 1, quantity: 1 }],
    })
    expectRejected(await promise, '已下架')
  })

  it.each([undefined, 0, -1])('拒绝手工报价商品的无效单价 %s（新增及再次编辑）', async (price) => {
    const manual = manualProduct()
    mocks.getCatalog.mockResolvedValue([manual])
    const update = setupPayload({ items: [{ id: 'saved', product: manual.id }] })
    for (const id of [undefined, 'saved']) {
      const r = await saveQuoteInput(user, 'q-1', {
        ...base,
        items: [{ id, product: manual.id, name: manual.name, price: price as number, quantity: 1 }],
      })
      expect(r.ok).toBe(false)
    }
    expect(update).not.toHaveBeenCalled()
  })

  it('手填单价和数量只写当前报价，保留型号图片及零价赠品', async () => {
    const manual = manualProduct()
    const gift = product({ price: 0 })
    mocks.getCatalog.mockResolvedValue([manual, gift])
    const quotes = new Map<string, { items: Record<string, unknown>[] }>([
      ['q-1', { items: [] }],
      ['q-2', { items: [{ id: 'other', product: manual.id, price: 347, quantity: 1 }] }],
    ])
    const update = vi.fn(
      async ({
        id,
        collection,
        data,
      }: {
        id: string
        collection: string
        data: { items: Record<string, unknown>[] }
      }) => {
        expect(collection).toBe('quotes')
        quotes.set(id, { items: data.items.map((r, i) => ({ ...r, id: `row-${i}` })) })
        return { total: 0 }
      },
    )
    mocks.getPayloadClient.mockResolvedValue({
      findByID: vi.fn(async ({ id }: { id: string }) => quotes.get(id)),
      update,
    })

    const line = { product: manual.id, name: manual.name, price: 159, quantity: 1 }
    const giftLine = { product: gift.id, name: '零价赠品', price: 0, quantity: 1 }
    expect((await saveQuoteInput(user, 'q-1', { ...base, items: [line, giftLine] })).ok).toBe(true)
    expect(quotes.get('q-1')?.items[0]).toMatchObject({
      sku: manual.sku,
      image: manual.image?.id,
      price: 159,
    })

    expect(
      (
        await saveQuoteInput(user, 'q-1', {
          ...base,
          items: [
            { ...line, id: 'row-0', price: 169, quantity: 3 },
            { ...giftLine, id: 'row-1' },
          ],
        })
      ).ok,
    ).toBe(true)
    expect(quotes.get('q-1')?.items).toMatchObject([
      { sku: manual.sku, image: manual.image?.id, price: 169, quantity: 3 },
      { price: 0 },
    ])
    expect(quotes.get('q-2')?.items[0]).toMatchObject({ price: 347, quantity: 1 })
    expect(manual.price).toBe(0)
    expect(update.mock.calls.every(([args]) => args.id === 'q-1')).toBe(true)
  })

  it('换型号只能换成同一设备类型', async () => {
    mocks.getCatalog.mockResolvedValue([
      product(),
      product({ id: 'prod-2', deviceType: 'camera', name: '摄像头' }),
    ])
    const { promise } = save({
      items: [{ id: 'row-1', product: 'prod-2', name: '摄像头', price: 1, quantity: 1 }],
    })
    expectRejected(await promise, '同一设备类型')
  })

  it('未知报价状态被拒绝，不会写进非法状态', async () => {
    const { promise } = save({ status: 'signed' })
    expectRejected(await promise, '报价状态无效')
  })

  it('新增明细行时复制产品库短名', async () => {
    const { promise, update } = save({
      items: [{ product: 'prod-1', name: '双键开关', price: 199, quantity: 1 }],
    })
    expect((await promise).ok).toBe(true)
    expect(firstWriteData(update).items[0]).toMatchObject({
      product: 'prod-1',
      shortName: '双键开关',
    })
  })

  it('只改价格 / 数量时保留原短名快照，不因客户端漏传而清空', async () => {
    const { promise, update } = save({
      items: [{ id: 'row-1', product: 'prod-1', name: '旧名称', price: 120, quantity: 2 }],
    })
    expect((await promise).ok).toBe(true)
    expect(firstWriteData(update).items[0]).toMatchObject({
      shortName: '旧短名',
      price: 120,
      quantity: 2,
    })
  })

  it('换型号时不传短名也会换成新产品短名，不会留下旧短名', async () => {
    mocks.getCatalog.mockResolvedValue([
      product(),
      product({ id: 'prod-2', name: '智能开关（单键）', shortName: '单键开关', sku: 'SW-1' }),
    ])
    const { promise, update } = save({
      items: [{ id: 'row-1', product: 'prod-2', name: '智能开关（单键）', price: 88, quantity: 1 }],
    })
    expect((await promise).ok).toBe(true)
    expect(firstWriteData(update).items[0]).toMatchObject({
      product: 'prod-2',
      shortName: '单键开关',
    })
  })

  it('不存在的产品关联被拒绝，不会留下悬空引用', async () => {
    const { promise } = save({ items: [{ product: 'ghost', name: '幽灵', price: 1, quantity: 1 }] })
    expectRejected(await promise, '关联的产品不存在')
  })
})

describe('syncQuoteWithPointMap：同步后保留人工改过的价格', () => {
  const sw3Row = (
    id: string,
    prod: string,
    name: string,
    price: number,
    quantity: number,
    sku?: string,
  ) => ({
    id,
    product: prod,
    deviceType: 'switch-3',
    name,
    ...(sku ? { sku } : {}),
    price,
    quantity,
  })

  it('同型号保留临时单价，数量跟随点位', async () => {
    const update = syncSetup(
      [
        {
          id: 'row-1',
          product: 'prod-1',
          deviceType: 'switch-2',
          name: '人工改名',
          shortName: '人工短名',
          sku: 'SW-2',
          unit: '只',
          price: 188.88,
          quantity: 1,
        },
      ],
      repeatPt(3, 'switch-2'),
      { total: 566.64 },
    )

    const r = await syncQuoteWithPointMap(user, 'q-1')
    expect(r.ok).toBe(true)
    expect(firstWriteData(update).items[0]).toMatchObject({
      id: 'row-1',
      price: 188.88,
      quantity: 3,
      name: '人工改名',
      shortName: '人工短名',
    })
    if (r.ok) expect(r.total).toBe(566.64)
  })

  it('同步不从点位选待价商品，也不覆盖已存手工行的数量或单价', async () => {
    const manual = manualProduct()
    mocks.getCatalog.mockResolvedValue([manual, product()])
    const manualLine = {
      id: 'manual-line',
      product: manual.id,
      deviceType: 'switch-2',
      name: manual.name,
      price: 168,
      quantity: 4,
    }
    const update = syncSetup([manualLine], [ptEl('switch-2', manual.id)], {
      total: 871,
      defaultProducts: { 'switch-2': manual.id },
    })
    expect((await syncQuoteWithPointMap(user, 'q-1')).ok).toBe(true)
    expect(firstWriteData(update).items).toMatchObject([
      { product: 'prod-1', price: 199, quantity: 1 },
      manualLine,
    ])
  })

  it('点位显式关联产品时，按仅开关范围同步仍保留手工换过的型号与单价', async () => {
    const manual = manualProduct()
    mocks.getCatalog.mockResolvedValue([
      sw3A(),
      catalogItem('prod-b', '三开开关 B', 'SW-3-B', 260, { deviceType: 'switch-3', image: IMG }),
      catalogItem('prod-light', '主灯', 'L-1', 430, { deviceType: 'ceiling-light', image: IMG }),
      manual,
    ])
    const update = syncSetup(
      [
        sw3Row('row-b', 'prod-b', '三开开关 B', 260, 7, 'SW-3-B'),
        sw3Row('row-fee', manual.id, '定制面板加工费', 168, 4),
      ],
      [...repeatPt(9, 'switch-3', 'prod-a'), ptEl('ceiling-light', 'prod-light')],
      {
        title: '项目报价（仅开关）',
        fees: [{ name: '强弱电布线技术交底', amount: 600 }],
        total: 3612,
      },
    )

    const r = await syncQuoteWithPointMap(user, 'q-1', 'switch')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.scope).toBe('switch')
    const data = firstWriteData(update)
    expect(data.items).toHaveLength(2)
    expect(data.items[0]).toMatchObject({
      id: 'row-b',
      product: 'prod-b',
      name: '三开开关 B',
      sku: 'SW-3-B',
      price: 260,
      quantity: 9,
    })
    expect(data.items[1]).toMatchObject({
      id: 'row-fee',
      name: '定制面板加工费',
      price: 168,
      quantity: 4,
    })
    expect(data).not.toHaveProperty('fees')
    expect(update.mock.calls[0]![0].id).toBe('q-1')
  })

  it.each([false, true])(
    '同类型有多个型号时分别同步，存在唯一的换型对应关系：%s',
    async (swapped) => {
      mocks.getCatalog.mockResolvedValue([
        sw3A(),
        catalogItem('prod-b', '三开开关 B', 'SW-3-B', 260, { deviceType: 'switch-3', image: IMG }),
        product({ id: 'prod-c', price: 299, deviceType: 'switch-3' }),
      ])
      const update = syncSetup(
        [
          sw3Row('row-a', 'prod-a', '三开开关 A', 275, 4, 'SW-3-A'),
          ...(swapped
            ? [{ id: 'row-c', product: 'prod-c', deviceType: 'switch-3', price: 285, quantity: 1 }]
            : []),
        ],
        [ptEl('switch-3', 'prod-a'), ...repeatPt(2, 'switch-3', 'prod-b')],
        { total: 779 },
      )
      expect((await syncQuoteWithPointMap(user, 'q-1')).ok).toBe(true)
      expect(firstWriteData(update).items).toEqual([
        expect.objectContaining({ id: 'row-a', product: 'prod-a', price: 275, quantity: 1 }),
        swapped
          ? expect.objectContaining({ id: 'row-c', product: 'prod-c', price: 285, quantity: 2 })
          : expect.objectContaining({ product: 'prod-b', price: 260, quantity: 2 }),
      ])
    },
  )

  it('点位全部消失时明细随之清空（不留下幽灵条目）', async () => {
    const update = syncSetup(
      [{ id: 'row-1', product: 'prod-1', name: '开关', price: 199, quantity: 5 }],
      [],
    )
    await syncQuoteWithPointMap(user, 'q-1')
    expect(firstWriteData(update).items).toEqual([])
  })

  // #282：历史报价缺 shortName 快照但保留手工改选型号 B 时，不得回退到点位型号 A 的 shortName
  it.each([
    [
      '无 shortName 快照、型号 B 目录含短名 → 回退到 B 的短名而非点位 A 的短名',
      undefined,
      'SW-3-B',
      '三开短名 B',
      '三开短名 B',
    ],
    [
      '无 shortName 与 sku 快照、型号 B 目录含完整信息 → 全部回退到 B 而非点位 A',
      undefined,
      undefined,
      '三开短名 B',
      '三开短名 B',
    ],
    [
      '无 shortName 快照、型号 B 目录无短名 → 保持 shortName=null（展示 B 全称），不借用 A 的短名',
      null,
      'SW-3-B',
      null,
      null,
    ],
    [
      '有 shortName 快照 → 原样保留历史短名快照',
      '手工快照 B',
      'SW-3-B',
      '三开短名 B',
      '手工快照 B',
    ],
  ] as const)('%s', async (_label, rowShortName, rowSku, bCatalogShortName, expectedShortName) => {
    mocks.getCatalog.mockResolvedValue([sw3A(), sw3B(bCatalogShortName)])
    const update = syncSetup(
      [
        {
          ...sw3Row('row-b', 'prod-b', B_NAME, 245, 4, rowSku),
          unit: '只',
          ...(rowShortName !== undefined ? { shortName: rowShortName } : {}),
        },
      ],
      repeatPt(9, 'switch-3', 'prod-a'),
      { title: '湖山赋报价', fees: [{ name: '人工调试费', amount: 800 }], total: 3005 },
    )

    expect((await syncQuoteWithPointMap(user, 'q-1')).ok).toBe(true)
    const data = firstWriteData(update)
    expect(data.items).toHaveLength(1)
    expect(data.items[0]).toMatchObject({
      id: 'row-b',
      product: 'prod-b',
      name: B_NAME,
      shortName: expectedShortName,
      sku: 'SW-3-B',
      price: 245,
      quantity: 9,
    })
    expect(data.items[0].shortName).not.toBe('点位开关 A')
    expect(data).not.toHaveProperty('fees')
  })

  // #373：历史报价行绑定的手工型号 B 已从产品库彻底删除时，保留 B 行自身信息，绝不混用点位型号 A 的字段
  const B_ROW = { product: 'prod-b', name: B_NAME, shortName: null, sku: 'SW-3-B', price: 245 }
  it.each([
    [
      '产品 B 在库（正对照）：正常同步数量并保留 B 信息',
      true,
      B_ROW,
      { ...B_ROW, shortName: '三开短名 B' },
    ],
    [
      '产品 B 已从目录删除且历史行有 name/price 快照：保留 B 自身 name/price 与 shortName=null',
      false,
      B_ROW,
      B_ROW,
    ],
    [
      '产品 B 已从目录删除且历史行缺 name/price 快照：绝不回退成点位 A 的 name/price',
      false,
      { product: 'prod-b', name: '', sku: 'SW-3-B', price: null },
      { product: 'prod-b', name: '已删除产品（SW-3-B）', shortName: null, sku: 'SW-3-B', price: 0 },
    ],
    [
      '产品 B 删库触发外键 SET NULL（product=null）且无 shortName：保留 null 与 B 快照，不回落成点位 A',
      false,
      { ...B_ROW, product: null },
      { ...B_ROW, product: null },
    ],
    [
      '产品 B 删库触发外键 SET NULL（product=null）且缺 name/price：不回退成 A 的 name/price/shortName',
      false,
      { product: null, name: '' },
      { product: null, name: '已删除产品', shortName: null, sku: null, price: 0 },
    ],
  ] as const)('%s', async (_label, bInCatalog, rowPatch, expected) => {
    mocks.getCatalog.mockResolvedValue(bInCatalog ? [sw3A(), sw3B()] : [sw3A()])
    const update = syncSetup(
      [{ id: 'row-b', deviceType: 'switch-3', unit: '只', quantity: 4, ...rowPatch }],
      repeatPt(9, 'switch-3', 'prod-a'),
      { title: '湖山赋报价' },
    )

    expect((await syncQuoteWithPointMap(user, 'q-1')).ok).toBe(true)
    const synced = firstWriteData(update).items[0]
    expect(synced).toMatchObject({ id: 'row-b', quantity: 9, ...expected })
    expect(synced.name).not.toBe(A_NAME)
    expect(synced.shortName).not.toBe('点位开关 A')
    expect(synced.sku).not.toBe('SW-3-A')
    expect(synced.price).not.toBe(259)
  })
})

describe('saveContractInput：合同金额与付款比例', () => {
  const save = (over: Record<string, unknown> = {}, doc: unknown = storedContract()) => {
    const update = setupPayload(doc, {})
    return { promise: saveContractInput(user, 'c-1', makeContractInput(over)), update }
  }

  it('金额四舍五入到分后写库（10000.016 → 10000.02）', async () => {
    const { promise, update } = save({ amount: 10000.016 })
    expect(await promise).toEqual({ ok: true })
    expect(firstWriteData(update).amount).toBe(10000.02)
  })

  it('金额为负数 / 非数字：拒绝，不写库', async () => {
    const update = setupPayload(storedContract(), {})
    for (const amount of [-1, NaN]) {
      expectRejected(
        await saveContractInput(user, 'c-1', makeContractInput({ amount })),
        '合同金额需为非负数字',
      )
    }
    expect(update).not.toHaveBeenCalled()
  })

  it('付款比例合计不是 100：拒绝，不写库', async () => {
    const { promise, update } = save({ payments: [pay('首付款', 50), pay('尾款', 45)] })
    expectRejected(await promise, '100', update)
  })

  it('付款比例越界（>100 / <0）：拒绝', async () => {
    const update = setupPayload(storedContract(), {})
    for (const percent of [101, -1]) {
      expectRejected(
        await saveContractInput(
          user,
          'c-1',
          makeContractInput({ payments: [pay('首付款', percent)] }),
        ),
        '0–100',
      )
    }
    expect(update).not.toHaveBeenCalled()
  })

  it('已签订合同：只写收款标记，金额 / 条款等字段不进 update', async () => {
    const { promise, update } = save(
      {
        amount: 1,
        number: '被篡改的编号',
        payments: [pay('任意改名', 10, true), pay('任意改名2', 10, false)],
      },
      storedContract(true),
    )
    expect(await promise).toEqual({ ok: true })
    const data = firstWriteData(update)
    expect(data).not.toHaveProperty('amount')
    expect(data).not.toHaveProperty('number')
    expect(data.payments).toEqual([
      pay('首付款', 50, true, 'pay-1'),
      pay('尾款', 50, false, 'pay-2'),
    ])
  })

  it('工期 / 质保月数超出范围时写 null（不写非法值）', async () => {
    const { promise, update } = save({ durationDays: 999, warrantyMonths: -3 })
    await promise
    expect(firstWriteData(update)).toMatchObject({ durationDays: null, warrantyMonths: null })
  })

  it('合同不存在时提前返回，不发起 update', async () => {
    const { promise, update } = save({}, null)
    expect(await promise).toEqual({ ok: false, error: '合同不存在或已被删除' })
    expect(update).not.toHaveBeenCalled()
  })

  it('付款期数超过 6：拒绝', async () => {
    const { promise, update } = save({
      payments: Array.from({ length: 7 }, (_, i) => pay(`第${i + 1}期`, 100 / 7)),
    })
    expectRejected(await promise, '最多 6 期', update)
  })
})

describe('serviceFailure 的 4xx 透传', () => {
  it('保存时业务错误（4xx）把服务端中文提示原样交给用户', async () => {
    mocks.getPayloadClient.mockResolvedValue({
      findByID: vi.fn(async () => storedContract()),
      update: vi.fn(async () => {
        throw new APIError('这份报价已用于已签订的合同，撤销签订后才能修改', 403)
      }),
    })
    const r = await saveContractInput(
      user,
      'c-1',
      makeContractInput({
        amount: 1,
        customerName: '',
        durationDays: null,
        warrantyMonths: null,
        payments: [pay('首付款', 100)],
      }),
    )
    expectRejected(r, '撤销签订')
  })
})

describe('Issue #760 · quote-service scopedPoints 与前端有效点位口径完全同源', () => {
  it('剔除非 image 辅助图元、NON_POINT_KINDS（底图/区域/标注）、已删除元素与重复 id，与 countScenePoints 完全一致', () => {
    const dl = catalogItem('prod-dl', '易来筒灯', 'DL-1', 129, {
      deviceType: 'downlight',
      image: IMG,
    })
    const pointMap = {
      elements: [
        // 合法点位 1 & 2
        {
          id: 'pt-1',
          type: 'image',
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        {
          id: 'pt-2',
          type: 'image',
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        // 重复 id -> 去重
        {
          id: 'pt-2',
          type: 'image',
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        // 已删除 -> 剔除
        {
          id: 'pt-del',
          type: 'image',
          isDeleted: true,
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        // 非 image 辅助画布图元（即使历史误带 customData.deviceType）-> 剔除
        {
          id: 'aux-text',
          type: 'text',
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        {
          id: 'aux-rect',
          type: 'rectangle',
          customData: { deviceType: 'downlight', productId: 'prod-dl' },
        },
        // NON_POINT_KINDS（底图/区域/文字标号即使 type='image' 且误带 deviceType）-> 剔除
        {
          id: 'sh-bg',
          type: 'image',
          customData: { kind: 'sheet', deviceType: 'downlight', productId: 'prod-dl' },
        },
        {
          id: 'area-box',
          type: 'image',
          customData: { kind: 'area', deviceType: 'downlight', productId: 'prod-dl' },
        },
        {
          id: 'lbl-1',
          type: 'image',
          customData: { kind: 'label', deviceType: 'downlight', productId: 'prod-dl' },
        },
      ],
    }

    expect(countScenePoints(pointMap)).toBe(2)
    const { summary, entries } = summarizePointMapForQuote(pointMap, null, '米家', [dl], 'all')
    expect(summary.pendingTotal).toBe(0)
    expect(entries).toHaveLength(1)
    expect(entries[0]!.row.count).toBe(2)
  })
})
