import { describe, expect, it } from 'vitest'

import {
  applyQuoteItemEdits,
  formatCatalogPickerPrice,
  formatQuoteTotalDisplay,
  hasCatalogPositivePrice,
  isAllPendingQuote,
  isEmptyDraftQuote,
  isPendingQuotePrice,
  MANUAL_QUOTE_PRODUCT_TAG,
  PENDING_QUOTE_PRICE,
  quoteTotals,
  yuan,
  quoteStatusLabel,
  quoteStatusVariant,
} from './quotes'

describe('isPendingQuotePrice', () => {
  it.each([
    ['删除兜底与 SKU', { name: '已删除产品（OLD-1）', sku: 'OLD-1', price: 0 }, false, true],
    ['删除兜底但 SKU 为空', { name: '已删除产品（OLD-1）', sku: '', price: 0 }, false, true],
    ['删除兜底且关系为空', { name: '已删除产品', price: 0 }, false, true],
    ['已删除且名称为空白无快照', { name: '   ', price: 0 }, false, true],
    [
      '删除兜底的名称在 200 字截断',
      {
        name: `已删除产品（${'A'.repeat(197)}）`.slice(0, 200),
        sku: 'A'.repeat(197),
        price: 0,
      },
      false,
      true,
    ],
    ['原行还有名称但无快照', { name: '历史设备', price: null }, false, true],
    ['原行的快照无效', { name: '历史设备', price: NaN }, false, true],
    ['保留了正价快照', { name: '已删除产品', price: 99 }, false, false],
    ['保留了零元快照', { name: '历史赠品', price: 0 }, false, false],
    ['正常零元赠品', { name: '配套线材', price: 0 }, true, false],
    ['仍在库的同名产品', { name: '已删除产品', price: 0 }, true, false],
  ] as const)('%s', (_label, row, hasProduct, expected) => {
    expect(isPendingQuotePrice(row, hasProduct)).toBe(expected)
  })

  it('在售「待查价」目录商品（price <= 0 / null）在未填正价时判为待定价，手填正价后正常计价，正价商品改 0 保留为赠品', () => {
    const pendingCatalogProduct = { price: 0, marketPrice: null, status: 'active' }
    const nullPriceCatalogProduct = { price: null, marketPrice: null, status: 'active' }
    const positiveCatalogProduct = { price: 299, marketPrice: 299, status: 'active' }

    // 待查价商品未填正价 → 待定价（绝不按 ¥0.00 计入报价）
    expect(
      isPendingQuotePrice(
        { name: '领普 T2 智能开关', sku: 'LINPTECH-OFFICIAL-T2', price: 0 },
        pendingCatalogProduct,
      ),
    ).toBe(true)
    expect(
      isPendingQuotePrice({ name: '领普 T2 智能开关', price: null }, nullPriceCatalogProduct),
    ).toBe(true)
    expect(
      isPendingQuotePrice({ name: '领普 T2 智能开关', price: 0 }, true, {
        catalogHasPositivePrice: false,
      }),
    ).toBe(true)

    // 待查价商品手填有效正价（如 199）→ 正常计入已定价合计
    expect(
      isPendingQuotePrice({ name: '领普 T2 智能开关', price: 199 }, pendingCatalogProduct),
    ).toBe(false)
    expect(
      isPendingQuotePrice({ name: '领普 T2 智能开关', price: 199 }, true, {
        catalogHasPositivePrice: false,
      }),
    ).toBe(false)

    // 原有正价商品手工改为 0 → 真实 0 元赠品（非待定价）
    expect(isPendingQuotePrice({ name: '配套正价赠品', price: 0 }, positiveCatalogProduct)).toBe(
      false,
    )
    expect(
      isPendingQuotePrice({ name: '配套正价赠品', price: 0 }, true, {
        catalogHasPositivePrice: true,
      }),
    ).toBe(false)
  })

  it('选型器价格文案：待查价在售商品显示「待查价」绝不显示 ¥0.00，正价与手工报价保持原语义', () => {
    expect(hasCatalogPositivePrice({ price: 0, marketPrice: null })).toBe(false)
    expect(hasCatalogPositivePrice({ price: null })).toBe(false)
    expect(hasCatalogPositivePrice({ price: 199 })).toBe(true)

    expect(formatCatalogPickerPrice({ price: 0, status: 'active' })).toBe('待查价')
    expect(formatCatalogPickerPrice({ price: null, status: 'active' })).toBe('待查价')
    expect(formatCatalogPickerPrice({ price: 199, status: 'active' })).toBe('¥199.00')
    expect(
      formatCatalogPickerPrice({
        price: 0,
        status: 'inactive',
        tags: [MANUAL_QUOTE_PRODUCT_TAG],
      }),
    ).toBe('手填单价')
  })
})

describe('quoteTotals', () => {
  it('按行合计：单价 × 数量 + 费用，再减去优惠', () => {
    expect(quoteTotals([{ price: 100, quantity: 2 }], [{ amount: 50 }], 30)).toEqual({
      productTotal: 200,
      feeTotal: 50,
      total: 220,
    })
  })

  it('金额四舍五入到分，避免浮点误差外泄', () => {
    // 0.1 * 3 在二进制浮点里是 0.30000000000000004，必须收敛成 0.3
    expect(quoteTotals([{ price: 0.1, quantity: 3 }])).toEqual({
      productTotal: 0.3,
      feeTotal: 0,
      total: 0.3,
    })
    expect(quoteTotals([{ price: 33.335, quantity: 1 }], [{ amount: 0.005 }])).toEqual({
      productTotal: 33.34,
      feeTotal: 0.01,
      total: 33.35,
    })
  })

  it('不传参数时全为 0', () => {
    expect(quoteTotals()).toEqual({ productTotal: 0, feeTotal: 0, total: 0 })
    expect(quoteTotals([], [])).toEqual({ productTotal: 0, feeTotal: 0, total: 0 })
  })

  it('price / quantity / amount 为 null 或 undefined 时按 0 计', () => {
    expect(quoteTotals([{ price: null, quantity: null }, {}], [{}, { amount: null }])).toEqual({
      productTotal: 0,
      feeTotal: 0,
      total: 0,
    })
    // undefined 数量 → 该项不计金额（不是按 1 计）
    expect(quoteTotals([{ price: 99 }]).productTotal).toBe(0)
  })

  it('总额被夹在 0 以上：优惠大于总额时结果是 0 而不是负数', () => {
    expect(quoteTotals([{ price: 100, quantity: 1 }], [], 500).total).toBe(0)
    expect(quoteTotals([{ price: 100, quantity: 1 }], [], 100).total).toBe(0)
  })

  it('discount 为 NaN / undefined 时按 0 处理，不影响总额', () => {
    // `discount || 0` 把 NaN、undefined、0 一并归零
    expect(quoteTotals([{ price: 100, quantity: 1 }], [], NaN).total).toBe(100)
    expect(quoteTotals([{ price: 100, quantity: 1 }], [], undefined).total).toBe(100)
  })

  it('负数优惠按无优惠处理，不会变相加价', () => {
    expect(quoteTotals([{ price: 100, quantity: 1 }], [], -50).total).toBe(100)
  })
})

describe('yuan', () => {
  it('格式化为带千分位、固定两位小数的金额', () => {
    expect(yuan(1234.5)).toBe('¥1,234.50')
    expect(yuan(0)).toBe('¥0.00')
    expect(yuan(1234567.891)).toBe('¥1,234,567.89')
  })

  it('null / undefined 显示为 ¥0.00', () => {
    expect(yuan(null)).toBe('¥0.00')
    expect(yuan(undefined)).toBe('¥0.00')
  })

  it('负数保留符号', () => {
    expect(yuan(-5)).toBe('¥-5.00')
  })

  it('NaN / Infinity 落 0，不输出脏金额', () => {
    expect(yuan(NaN)).toBe('¥0.00')
    expect(yuan(Infinity)).toBe('¥0.00')
    expect(yuan(-Infinity)).toBe('¥0.00')
  })
})

describe('报价状态取值', () => {
  it('徽章样式：accepted → success，sent → warning，其余 → outline', () => {
    expect(quoteStatusVariant('accepted')).toBe('success')
    expect(quoteStatusVariant('sent')).toBe('warning')
    expect(quoteStatusVariant('draft')).toBe('neutral')
    expect(quoteStatusVariant(undefined)).toBe('neutral')
    expect(quoteStatusVariant(null)).toBe('neutral')
  })

  it('标签未知时回落到「草稿」', () => {
    expect(quoteStatusLabel('accepted')).toBe('已确认')
    expect(quoteStatusLabel('sent')).toBe('已发送')
    expect(quoteStatusLabel('bogus')).toBe('草稿')
    expect(quoteStatusLabel(undefined)).toBe('草稿')
  })
})

// 报价明细的「局部修改」合并：AI 只提交动过的行，其余行必须原样保留。
describe('applyQuoteItemEdits', () => {
  const row = (
    id: string,
    name: string,
    price: number,
    quantity: number,
    product: string | null = null,
  ) => ({ id, name, price, quantity, product, deviceType: 'switch-3' })

  it('改一行的数量：其余行原样保留，合计按明细重算', () => {
    const stored = [row('r1', '客厅灯', 100, 2), row('r2', '卧室灯', 50, 1)]
    const r = applyQuoteItemEdits(stored, [{ id: 'r1', quantity: 3 }])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // 未提到的 r2 一字不改
    expect(r.items).toEqual([row('r1', '客厅灯', 100, 3), row('r2', '卧室灯', 50, 1)])
    // 合计由明细重算：100*3 + 50 = 350
    expect(quoteTotals(r.items).total).toBe(350)
  })

  it('换型号：只覆盖传入字段，其余行不动', () => {
    const stored = [row('r1', '旧灯', 100, 2, 'p1'), row('r2', '卧室灯', 50, 1, null)]
    const r = applyQuoteItemEdits(stored, [{ id: 'r1', productId: 'p2', name: '新灯' }])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.items[0]).toMatchObject({
      id: 'r1',
      product: 'p2',
      name: '新灯',
      price: 100,
      quantity: 2,
    })
    expect(r.items[1]).toEqual(row('r2', '卧室灯', 50, 1, null))
  })

  it('删行只删指定 id，其余行保留', () => {
    const stored = [row('r1', '客厅灯', 100, 2), row('r2', '卧室灯', 50, 1)]
    const r = applyQuoteItemEdits(stored, [], ['r2'])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.items.map((x) => x.id)).toEqual(['r1'])
    expect(quoteTotals(r.items).total).toBe(200)
  })

  it('不带 id 的条目作为新行追加，未提及的行不受影响', () => {
    const stored = [row('r1', '客厅灯', 100, 2)]
    const r = applyQuoteItemEdits(stored, [{ name: '新灯', price: 10, quantity: 3 }])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.items).toHaveLength(2)
    expect(r.items[1]).toMatchObject({ name: '新灯', price: 10, quantity: 3 })
    expect(r.items[0]).toEqual(row('r1', '客厅灯', 100, 2))
    expect(quoteTotals(r.items).total).toBe(230)
  })

  it('空修改等于原样返回（不丢行）', () => {
    const stored = [row('r1', 'a', 1, 1), row('r2', 'b', 2, 2)]
    const r = applyQuoteItemEdits(stored, [])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.items).toEqual(stored)
  })

  it('改不存在的 id 报错，不静默丢行', () => {
    const r = applyQuoteItemEdits([row('r1', 'a', 1, 1)], [{ id: 'nope', quantity: 9 }])
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toContain('nope')
  })
})

describe('isEmptyDraftQuote & formatQuoteTotalDisplay (#475 r2/r3)', () => {
  it('区分空白草稿（—）、商品草稿、仅费用草稿、#445 零元赠品草稿，并对未选出明细的精简投影防误判', () => {
    const blank = { status: 'draft', items: [], fees: [], discount: 0, total: 0 }
    const withItem = { status: 'draft', items: [{ id: 'i1' }], fees: [], discount: 0, total: 246.9 }
    const withFee = { status: 'draft', items: [], fees: [{ id: 'f1' }], discount: 0, total: 68.5 }
    const zeroGift = { status: 'draft', items: [{ id: 'g1' }], fees: [], discount: 0, total: 0 }
    const partialProjectionPositive = { status: 'draft', total: 246.9 }
    const partialProjectionZero = { status: 'draft', total: 0 }

    expect(isEmptyDraftQuote(blank)).toBe(true)
    expect(formatQuoteTotalDisplay(blank.total, blank)).toBe('—')

    expect(isEmptyDraftQuote(withItem)).toBe(false)
    expect(formatQuoteTotalDisplay(withItem.total, withItem)).toBe('¥246.90')

    expect(isEmptyDraftQuote(withFee)).toBe(false)
    expect(formatQuoteTotalDisplay(withFee.total, withFee)).toBe('¥68.50')

    expect(isEmptyDraftQuote(zeroGift)).toBe(false)
    expect(formatQuoteTotalDisplay(zeroGift.total, zeroGift)).toBe('¥0.00')

    // 投影查询未选出 items/fees 时绝不把真实报价误压成 —
    expect(isEmptyDraftQuote(partialProjectionPositive)).toBe(false)
    expect(
      formatQuoteTotalDisplay(partialProjectionPositive.total, partialProjectionPositive),
    ).toBe('¥246.90')
    expect(isEmptyDraftQuote(partialProjectionZero)).toBe(false)
    expect(formatQuoteTotalDisplay(partialProjectionZero.total, partialProjectionZero)).toBe(
      '¥0.00',
    )
  })

  it('#378 全为已删除缺快照/待定价项的报价在列表汇总展示「待定价」，不误导成 ¥0.00，同时保留 0 元赠品', () => {
    const allDeletedFallback = {
      status: 'draft',
      items: [{ product: null, name: '已删除产品（OLD-1）', sku: 'OLD-1', price: 0 }],
      fees: [],
      discount: 0,
      total: 0,
    }
    const allExplicitPending = {
      status: 'draft',
      items: [{ product: 'p1', name: '待定价开关', price: 0, pricePending: true }],
      fees: [],
      discount: 0,
      total: 0,
    }
    const realGift = {
      status: 'draft',
      items: [{ product: 'p1', name: '配套 0 元赠品', price: 0, pricePending: false }],
      fees: [],
      discount: 0,
      total: 0,
    }

    expect(isAllPendingQuote(allDeletedFallback)).toBe(true)
    expect(formatQuoteTotalDisplay(0, allDeletedFallback)).toBe(PENDING_QUOTE_PRICE)

    expect(isAllPendingQuote(allExplicitPending)).toBe(true)
    expect(formatQuoteTotalDisplay(0, allExplicitPending)).toBe(PENDING_QUOTE_PRICE)

    expect(isAllPendingQuote(realGift)).toBe(false)
    expect(formatQuoteTotalDisplay(0, realGift)).toBe('¥0.00')
  })
})
