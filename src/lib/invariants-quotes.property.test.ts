/**
 * 核心域 2：报价金额核算与房间分区汇总隐含不变量 · 确定性对抗性质测试（#649）
 *
 * 覆盖模块：
 * - `src/lib/quotes.ts`（quoteTotals / isPendingQuotePrice / isAllPendingQuote / formatQuoteTotalDisplay / applyQuoteItemEdits / yuan）
 * - `src/lib/quote-areas.ts`（buildQuoteFloorGroups / floorNameFromSheet）
 *
 * 每项核心性质使用确定性随机种子执行 ≥ 250 组对抗输入，
 * 证明：
 * 1. 总价 = 所有已定价行之和 + 费用 - 优惠（无浮点漂移、永不为 NaN/Infinity/负数）；
 * 2. 负数/NaN/Infinity/超大值绝不倒扣钱或毒化整单；
 * 3. 严格区分「待定价（pricePending / null / undefined / NaN / 空白行名）」与「¥0.00 赠品」；
 * 4. 房间/楼层小计之和严格守恒（含仅含手动增项/无底图点位的极端边界）。
 */
import { describe, expect, it } from 'vitest'

import { buildQuoteFloorGroups, type QuoteLineRef } from '@/lib/quote-areas'
import {
  applyQuoteItemEdits,
  formatQuoteTotalDisplay,
  isAllPendingQuote,
  isPendingQuotePrice,
  PENDING_QUOTE_PRICE,
  quoteTotals,
  yuan,
  type QuoteFee,
  type QuoteLine,
} from '@/lib/quotes'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

const TRIALS = 250

describe('Quotes 性质测试：金额守恒、防 NaN/负值倒扣、待定价 vs ¥0.00 赠品、分区小计守恒 (#649)', () => {
  it('性质 1（≥250 组）：精确分币算术守恒 —— 任意合法已定价行、费用与优惠组合下零浮点漂移（含 0.1+0.2 / 1.005 / 33.335）', () => {
    // 经典 IEEE-754 半入位漂移反例：1.005 * 100 === 100.49999999999999
    expect(quoteTotals([{ price: 1.005, quantity: 1 }]).productTotal).toBe(1.01)
    expect(
      quoteTotals([
        { price: 0.1, quantity: 1 },
        { price: 0.2, quantity: 1 },
      ]).total,
    ).toBe(0.3)

    const rng = mulberry32(0x6492_0001)
    for (let i = 0; i < TRIALS; i++) {
      const lineCount = randInt(rng, 1, 15)
      const items: QuoteLine[] = []
      let expectedProductCents = 0

      for (let j = 0; j < lineCount; j++) {
        const priceCents = randInt(rng, 0, 500_000)
        const qty = randInt(rng, 0, 50)
        const pending = rng() < 0.2
        const price = priceCents / 100
        items.push({ price, quantity: qty, pricePending: pending })
        if (!pending) expectedProductCents += priceCents * qty
      }

      const feeCount = randInt(rng, 0, 5)
      const fees: QuoteFee[] = []
      let expectedFeeCents = 0
      for (let k = 0; k < feeCount; k++) {
        const feeCents = randInt(rng, 0, 100_000)
        fees.push({ amount: feeCents / 100 })
        expectedFeeCents += feeCents
      }

      const discountCents = randInt(rng, 0, 800_000)
      const res = quoteTotals(items, fees, discountCents / 100)

      expect(res.productTotal).toBe(expectedProductCents / 100)
      expect(res.feeTotal).toBe(expectedFeeCents / 100)
      const expectedTotalCents = Math.max(
        0,
        expectedProductCents + expectedFeeCents - discountCents,
      )
      expect(res.total).toBe(expectedTotalCents / 100)
      expect(Number.isFinite(res.total)).toBe(true)
      expect(res.total).toBeGreaterThanOrEqual(0)
    }
  })

  it('性质 2（≥250 组）：对抗畸形输入（负数单价/数量/费用、NaN、Infinity、超大溢出值）绝不毒化整单或倒扣有效行金额', () => {
    const rng = mulberry32(0x6492_0002)
    const toxicNumbers = [NaN, Infinity, -Infinity, -1, -999.99, -0, 1e308, -1e308]

    for (let i = 0; i < TRIALS; i++) {
      const validPriceCents = randInt(rng, 100, 100_000)
      const validQty = randInt(rng, 1, 20)
      const validItem: QuoteLine = { price: validPriceCents / 100, quantity: validQty }

      const badPrice = toxicNumbers[randInt(rng, 0, toxicNumbers.length - 1)]!
      const badQty = toxicNumbers[randInt(rng, 0, toxicNumbers.length - 1)]!
      const badFee = toxicNumbers[randInt(rng, 0, toxicNumbers.length - 1)]!
      const badDiscount = toxicNumbers[randInt(rng, 0, toxicNumbers.length - 1)]!

      const res = quoteTotals(
        [validItem, { price: badPrice, quantity: 3 }, { price: 200, quantity: badQty }],
        [{ amount: badFee }],
        badDiscount,
      )

      // 永不产生 NaN / Infinity / 负数
      expect(Number.isFinite(res.productTotal)).toBe(true)
      expect(Number.isFinite(res.feeTotal)).toBe(true)
      expect(Number.isFinite(res.total)).toBe(true)
      expect(res.productTotal).toBeGreaterThanOrEqual(0)
      expect(res.feeTotal).toBeGreaterThanOrEqual(0)
      expect(res.total).toBeGreaterThanOrEqual(0)

      // 坏行（负数/NaN/Infinity）绝不能倒扣有效商品金额！
      const expectedValid = (validPriceCents * validQty) / 100
      expect(res.productTotal).toBeGreaterThanOrEqual(expectedValid)

      // Infinity 折扣不能把整单清零；负数/NaN 折扣视为 0
      if (!Number.isFinite(badDiscount) || badDiscount <= 0) {
        expect(res.total).toBe(Math.round((res.productTotal + res.feeTotal) * 100) / 100)
      }

      // yuan 格式化永不输出 NaN / Infinity
      expect(yuan(badPrice)).not.toMatch(/NaN|Infinity/)
    }
  })

  it('性质 3（≥250 组）：严格区分「待定价（缺单价 null/undefined/NaN/负价/pricePending/纯空白行名）」与「¥0.00 赠品」', () => {
    const rng = mulberry32(0x6492_0003)
    const whitespaceNames = ['', ' ', '   ', '\t\n', '\u3000']
    const missingPrices: unknown[] = [null, undefined, NaN, -1, -0.01, Infinity, -Infinity]

    for (let i = 0; i < TRIALS; i++) {
      // 3a. 显式缺失/无效单价的报价单必须判为「待定价」，绝不显示 ¥0.00
      const badPrice = missingPrices[i % missingPrices.length]
      const missingPriceQuote = {
        status: 'draft',
        items: [{ product: i % 2 === 0 ? 'p-1' : null, name: `智能开关-${i}`, price: badPrice }],
        fees: [],
        discount: 0,
        total: 0,
      }
      expect(isPendingQuotePrice({ name: `智能开关-${i}`, price: badPrice }, i % 2 === 0)).toBe(
        true,
      )
      expect(isAllPendingQuote(missingPriceQuote)).toBe(true)
      expect(formatQuoteTotalDisplay(0, missingPriceQuote)).toBe(PENDING_QUOTE_PRICE)

      // 3b. 无产品关联 + 纯空白行名 + price: 0 → 待定价（与 isPendingQuotePrice 保持严格一致）
      const blankName = whitespaceNames[i % whitespaceNames.length]!
      const blankNameQuote = {
        status: 'draft',
        items: [{ product: null, name: blankName, price: 0 }],
        fees: [],
        discount: 0,
        total: 0,
      }
      expect(isPendingQuotePrice({ name: blankName, price: 0 }, false)).toBe(true)
      expect(isAllPendingQuote(blankNameQuote)).toBe(true)
      expect(formatQuoteTotalDisplay(0, blankNameQuote)).toBe(PENDING_QUOTE_PRICE)

      // 3c. 真实 ¥0.00 赠品（有非空名称且非待定价）必须展示 ¥0.00，绝不误判成「待定价」
      const giftQuote = {
        status: 'draft',
        items: [
          {
            product: rng() < 0.5 ? `prod-${i}` : null,
            name: `配套线材赠品-${i}`,
            price: 0,
            pricePending: false,
          },
        ],
        fees: [],
        discount: 0,
        total: 0,
      }
      expect(isPendingQuotePrice(giftQuote.items[0]!, Boolean(giftQuote.items[0]!.product))).toBe(
        false,
      )
      expect(isAllPendingQuote(giftQuote)).toBe(false)
      expect(formatQuoteTotalDisplay(0, giftQuote)).toBe('¥0.00')
    }
  })

  it('性质 4（≥250 组）：applyQuoteItemEdits 局部修改保序、不丢未提及行，且填入正价自动清除 pricePending', () => {
    const rng = mulberry32(0x6492_0004)
    for (let i = 0; i < TRIALS; i++) {
      const n = randInt(rng, 2, 10)
      const stored = Array.from({ length: n }, (_, k) => ({
        id: `row-${k}`,
        name: `设备-${k}`,
        price: k === 0 ? 0 : randInt(rng, 10, 500),
        quantity: randInt(rng, 1, 5),
        pricePending: k === 0,
      }))
      const newPrice = randInt(rng, 1, 999)
      const res = applyQuoteItemEdits(stored, [{ id: 'row-0', price: newPrice }])
      expect(res.ok).toBe(true)
      if (!res.ok) continue
      expect(res.items).toHaveLength(n)
      expect(res.items[0]?.price).toBe(newPrice)
      expect(res.items[0]?.pricePending).toBe(false)
      // 其余行毫发无损
      expect(res.items.slice(1)).toEqual(stored.slice(1))
    }
  })

  it('性质 5（≥250 组）：buildQuoteFloorGroups 有匹配点位楼层时小计与件数严格守恒；无匹配点位或损坏 pointMap 时安全返回 [] 保留标准表格编辑契约', () => {
    const rng = mulberry32(0x6492_0005)
    const deviceTypes = ['downlight', 'switch-2', 'curtain-track', 'ceiling-ap', 'gateway'] as const

    for (let i = 0; i < TRIALS; i++) {
      const hasSheet = rng() < 0.7
      const itemCount = randInt(rng, 1, 6)
      const quoteItems: QuoteLineRef[] = Array.from({ length: itemCount }, (_, k) => {
        const dt = deviceTypes[k % deviceTypes.length]!
        return {
          key: `k-${k}`,
          product: `p-${k}`,
          deviceType: dt,
          image: null,
          name: `产品-${k}`,
          sku: `SKU-${k}`,
          unit: '个',
          price: randInt(rng, 1, 20000) / 100,
          quantity: randInt(rng, 1, 6),
        }
      })

      const catalog = quoteItems.map((q) => ({
        id: q.product!,
        deviceType: q.deviceType,
        name: q.name,
        sku: q.sku,
        status: 'active',
        price: q.price,
      }))

      // 随机生成带图纸与点位、无点位、甚至结构损坏的 pointMap
      const pointCountOnSheet = hasSheet ? randInt(rng, 0, 8) : 0
      const pointMap = !hasSheet
        ? i % 3 === 0
          ? null
          : ({ elements: 'corrupted-not-array', files: null } as never)
        : {
            elements: [
              {
                id: 'sh-1',
                type: 'image',
                x: 0,
                y: 0,
                width: 1200,
                height: 800,
                fileId: 'f-1',
                customData: { kind: 'sheet', sheetId: 'sh-1', name: '一层平面图' },
              },
              {
                id: 'a-living',
                type: 'rectangle',
                x: 50,
                y: 50,
                width: 500,
                height: 400,
                customData: { kind: 'area', name: '客厅', areaType: 'living' },
              },
              {
                id: 'a-bed',
                type: 'rectangle',
                x: 600,
                y: 50,
                width: 500,
                height: 400,
                customData: { kind: 'area', name: '主卧', areaType: 'bedroom' },
              },
              ...Array.from({ length: pointCountOnSheet }, (_, pIdx) => {
                const chosen = quoteItems[pIdx % quoteItems.length]!
                const inLiving = pIdx % 2 === 0
                return {
                  id: `pt-${pIdx}`,
                  type: 'image',
                  x: inLiving ? 150 + pIdx * 10 : 700 + pIdx * 10,
                  y: 150,
                  width: 32,
                  height: 32,
                  customData: {
                    deviceType: chosen.deviceType,
                    productId: chosen.product,
                    pointCode: `P${pIdx + 1}`,
                  },
                }
              }),
            ],
            files: {
              'f-1': { id: 'f-1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
            },
          }

      const floors = buildQuoteFloorGroups(pointMap, {}, catalog, quoteItems)

      if (pointCountOnSheet === 0) {
        // 调用方契约（quote-editor / print）：无匹配点位楼层时必须返回 []（不强造只读楼层视图，且畸形 pointMap 绝不崩溃）
        expect(floors).toEqual([])
        continue
      }

      expect(floors.length).toBeGreaterThan(0)
      const floorSumCents = floors.reduce((s, f) => s + Math.round(f.subtotal * 100), 0)
      const roomSumCents = floors.reduce(
        (s, f) => s + f.rooms.reduce((rs, r) => rs + Math.round(r.subtotal * 100), 0),
        0,
      )
      const expectedTotalCents = Math.round(quoteTotals(quoteItems).productTotal * 100)

      expect(floorSumCents).toBe(roomSumCents)
      // 有匹配点位楼层时，所有房间 + 全屋增项小计之和与件数之和严格守恒！
      expect(floorSumCents).toBe(expectedTotalCents)

      const totalQtyAllocated = floors.reduce((s, f) => s + f.pointCount, 0)
      const expectedQty = quoteItems.reduce((s, q) => s + q.quantity, 0)
      expect(totalQtyAllocated).toBe(expectedQty)
    }

    // 畸形价格行（NaN / 负价）在有匹配楼层时绝不能毒化楼层与房间小计
    const simpleScene = {
      elements: [
        {
          id: 'sh-t',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: 'ft',
          customData: { kind: 'sheet', sheetId: 'sh-t', name: '一层' },
        },
        {
          id: 'pt-t',
          type: 'image',
          x: 200,
          y: 200,
          width: 32,
          height: 32,
          customData: { deviceType: 'downlight', pointCode: 'L1' },
        },
      ],
      files: { ft: { id: 'ft', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' } },
    }
    const toxicFloors = buildQuoteFloorGroups(
      simpleScene,
      {},
      [],
      [
        {
          key: 'ok',
          product: null,
          deviceType: 'downlight',
          image: null,
          name: '智能筒灯',
          sku: 'S1',
          unit: '个',
          price: 500,
          quantity: 1,
        },
        {
          key: 'bad-nan',
          product: null,
          deviceType: 'other',
          image: null,
          name: '异常行',
          sku: 'S2',
          unit: '项',
          price: NaN,
          quantity: 2,
        },
        {
          key: 'bad-neg',
          product: null,
          deviceType: 'other',
          image: null,
          name: '负价行',
          sku: 'S3',
          unit: '项',
          price: -300,
          quantity: 1,
        },
      ],
    )
    expect(toxicFloors).toHaveLength(1)
    expect(toxicFloors[0]!.subtotal).toBe(500)
    expect(Number.isFinite(toxicFloors[0]!.subtotal)).toBe(true)

    // 边界（#652 R2）：图纸有非空点位（downlight），但报价单设备类型与图纸点位零交集时严格返回 []
    const disjointFloors = buildQuoteFloorGroups(
      simpleScene,
      {},
      [],
      [
        {
          key: 'disjoint-1',
          product: null,
          deviceType: 'curtain-track',
          image: null,
          name: '电动窗帘轨道',
          sku: 'CT-1',
          unit: '米',
          price: 180,
          quantity: 3,
        },
        {
          key: 'disjoint-2',
          product: null,
          deviceType: 'gateway',
          image: null,
          name: '中控网关',
          sku: 'GW-1',
          unit: '台',
          price: 599,
          quantity: 1,
        },
      ],
    )
    expect(disjointFloors).toEqual([])
  })
})
