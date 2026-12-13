// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const quoteMocks = vi.hoisted(() => ({
  saveQuote: vi.fn(async () => ({ ok: true, total: 0 })),
  syncQuoteFromPointMap: vi.fn(async (_quoteId?: string, scope?: string) => ({
    ok: true as const,
    quoteId: _quoteId ?? 'q-1',
    pending: 0,
    total: 0,
    scope: scope ?? 'all',
  })),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))

// 报价台是客户端组件，但会 import Server Actions；测试验证渲染与改单价保存参数。
vi.mock('../actions', () => ({
  saveQuote: quoteMocks.saveQuote,
  syncQuoteFromPointMap: quoteMocks.syncQuoteFromPointMap,
  setQuoteProjectDefault: vi.fn(async () => ({ ok: true })),
}))
vi.mock('../../contract/actions', () => ({ createContract: vi.fn(async () => ({ ok: true })) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: quoteMocks.push,
    refresh: quoteMocks.refresh,
    replace: quoteMocks.replace,
  }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src?: string; alt?: string }) => (
    <span data-image-src={src} aria-label={alt || undefined} />
  ),
}))
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => vi.fn() }))

import {
  QuoteEditor,
  QuoteItemName,
  newQuoteLine,
  swapQuoteLine,
  type ProductOption,
} from './quote-editor'

const LONG_NAME = '易来智能LED嵌入式防眩筒灯射灯窄边框过道灯深杯无主灯 T3智能筒灯2.0'
const SHORT_NAME = '易来 T3 筒灯'

const product = (over: Partial<ProductOption> = {}): ProductOption => ({
  id: 'prod-1',
  name: LONG_NAME,
  shortName: SHORT_NAME,
  sku: 'YL-T3',
  unit: '个',
  price: 129,
  status: 'active',
  deviceType: 'downlight',
  brand: null,
  platforms: [],
  image: null,
  ...over,
})

let container: HTMLDivElement
let root: Root

async function mount(ui: React.ReactElement) {
  await act(async () => {
    root.render(ui)
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  window.localStorage.clear()
  quoteMocks.saveQuote.mockClear()
  quoteMocks.syncQuoteFromPointMap.mockClear()
  quoteMocks.refresh.mockClear()
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.localStorage.clear()
})

describe('报价明细行的名称显示', () => {
  it('有短名时视觉显示短名，读屏器拿到完整名称', async () => {
    await mount(<QuoteItemName item={{ name: LONG_NAME, shortName: SHORT_NAME }} />)

    const el = container.querySelector(`[title="${LONG_NAME}"]`) as HTMLElement
    expect(el).not.toBeNull()
    // 可见文字是短名，且对读屏器隐藏（不能把简称当成正式名称）
    const visible = el.querySelector('[aria-hidden="true"]') as HTMLElement
    expect(visible.textContent).toBe(SHORT_NAME)
    // sr-only 完整名称供读屏器读取；不占用视觉排版
    expect(el.querySelector('.sr-only')?.textContent).toBe(LONG_NAME)
    expect(el.getAttribute('aria-label')).toBeNull()
    // 单行渲染：不允许换行撑高行高
    expect(el.className).toContain('truncate')
  })

  it('没有短名时回退显示完整名称，且不做多余的隐藏', async () => {
    await mount(<QuoteItemName item={{ name: LONG_NAME, shortName: null }} />)

    const el = container.querySelector(`[title="${LONG_NAME}"]`) as HTMLElement
    expect(el).not.toBeNull()
    expect(el.textContent).toBe(LONG_NAME)
    expect(el.querySelector('[aria-hidden]')).toBeNull()
    expect(el.querySelector('.sr-only')).toBeNull()
  })

  it('挂载报价台明细列表时，两种行混排都按同一规则显示', async () => {
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-1',
          title: '客厅报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'line-with-short',
              id: 'row-1',
              product: 'prod-1',
              deviceType: 'downlight',
              image: null,
              name: LONG_NAME,
              shortName: SHORT_NAME,
              sku: 'YL-T3',
              unit: '个',
              price: 129,
              quantity: 2,
            },
            {
              key: 'line-without-short',
              id: 'row-2',
              product: null,
              deviceType: null,
              image: null,
              name: '旧型号开关（无短名）',
              shortName: '',
              sku: 'OLD-1',
              unit: '个',
              price: 59,
              quantity: 1,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-1', name: '示例项目', customerName: '林先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )

    const shortRow = container.querySelector(`[title="${LONG_NAME}"]`) as HTMLElement
    const fullRow = container.querySelector('[title="旧型号开关（无短名）"]') as HTMLElement
    expect(shortRow.querySelector('[aria-hidden="true"]')?.textContent).toBe(SHORT_NAME)
    expect(shortRow.querySelector('.sr-only')?.textContent).toBe(LONG_NAME)
    expect(fullRow.textContent).toBe('旧型号开关（无短名）')
    // 两行都只有一行标题文本；行高由同一套 truncate 样式控制
    expect(shortRow.className).toContain('truncate')
    expect(fullRow.className).toContain('truncate')
    // 短名只影响名称列；单价 / 数量控件仍然可被读屏器访问
    const price = container.querySelector(
      `input[aria-label="${LONG_NAME} 单价"]`,
    ) as HTMLElement | null
    const quantity = container.querySelector(
      `input[aria-label="${LONG_NAME} 数量"]`,
    ) as HTMLElement | null
    expect(price).not.toBeNull()
    expect(quantity).not.toBeNull()
    expect(price?.closest('[aria-hidden="true"]')).toBeNull()
    expect(quantity?.closest('[aria-hidden="true"]')).toBeNull()
  })
})

describe('添加 / 更换产品时复制短名', () => {
  it('新增行快照带上产品短名', () => {
    const line = newQuoteLine(product())
    expect(line).toMatchObject({
      product: 'prod-1',
      name: LONG_NAME,
      shortName: SHORT_NAME,
      sku: 'YL-T3',
      quantity: 1,
    })
  })

  it('新增「待查价」在售商品自动标为待定价，绝不按 ¥0.00 计入已定价合计；手填正价后正常计价，正价改 0 保留赠品', async () => {
    const pendingCatalog = product({
      id: 'prod-pending',
      name: '领普智能开关 T2',
      shortName: '领普 T2',
      sku: 'LINPTECH-OFFICIAL-T2',
      price: 0,
      marketPrice: null,
      status: 'active',
    })
    const positiveCatalog = product({
      id: 'prod-paid',
      name: '易来 T3 筒灯',
      shortName: '易来 T3',
      sku: 'YL-T3',
      price: 129,
      status: 'active',
    })

    // newQuoteLine / swapQuoteLine 自动把无正价在售商品标为 pendingPrice: true
    const addedPending = newQuoteLine(pendingCatalog)
    expect(addedPending).toMatchObject({
      product: 'prod-pending',
      price: 0,
      pendingPrice: true,
    })
    const swappedToPending = swapQuoteLine(newQuoteLine(positiveCatalog), pendingCatalog)
    expect(swappedToPending).toMatchObject({
      product: 'prod-pending',
      price: 0,
      pendingPrice: true,
    })

    await mount(
      <QuoteEditor
        quote={{
          id: 'q-catalog-pending',
          title: '含待查价商品报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            { ...newQuoteLine(positiveCatalog), key: 'k-paid', price: 129, quantity: 1 },
            {
              ...newQuoteLine(positiveCatalog),
              key: 'k-gift',
              name: '正价赠品灯',
              shortName: '',
              price: 0,
              quantity: 1,
            },
            { ...addedPending, key: 'k-pending', quantity: 2 },
          ],
          fees: [],
        }}
        project={{ id: 'p-1', name: '示例项目', customerName: '' }}
        products={[positiveCatalog, pendingCatalog]}
        readOnly={false}
      />,
    )

    // 1. 待查价商品归入「待定价」区，不进入已定价 tbody，不出现 ¥0.00
    const pendingSection = container.querySelector('section[aria-label="待定价"]')
    expect(pendingSection?.textContent).toContain('领普智能开关 T2')
    expect(pendingSection?.textContent).toContain('LINPTECH-OFFICIAL-T2')
    expect(pendingSection?.textContent).not.toContain('¥0.00')
    // 2. 正价商品改 0 仍在 tbody 显示真实 0 元赠品
    expect(container.querySelector('tbody')?.textContent).toContain('正价赠品灯')
    expect(container.querySelector('tbody')?.textContent).toContain('¥0.00')
    expect(container.querySelector('tfoot')?.textContent).toContain('¥129.00')

    // 3. 在待定价区为待查价商品手填有效正价 199 并失焦 → 正常按 199 × 2 = 398 计入已定价合计（129 + 398 = 527）
    const pendingPriceInput = pendingSection?.querySelector(
      'input[aria-label="领普智能开关 T2 单价"]',
    ) as HTMLInputElement | null
    expect(pendingPriceInput).not.toBeNull()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      pendingPriceInput!.focus()
      setter?.call(pendingPriceInput!, '199')
      pendingPriceInput!.dispatchEvent(new Event('input', { bubbles: true }))
      pendingPriceInput!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      pendingPriceInput!.blur()
    })
    expect(container.querySelector('section[aria-label="待定价"]')).toBeNull()
    expect(container.querySelector('tbody')?.textContent).toContain('领普 T2')
    expect(container.querySelector('tbody')?.textContent).toContain('¥398.00')
    expect(container.querySelector('tfoot')?.textContent).toContain('¥527.00')
  })

  it('换型号时短名、名称、型号和单价一起换成新产品，数量不变', () => {
    const before = newQuoteLine(product({ id: 'prod-old', shortName: '旧短名' }))
    before.quantity = 3
    const next = swapQuoteLine(
      before,
      product({ id: 'prod-new', name: '新品全名', shortName: '新品短名', sku: 'NEW-1', price: 88 }),
    )

    expect(next).toMatchObject({
      key: before.key,
      product: 'prod-new',
      name: '新品全名',
      shortName: '新品短名',
      sku: 'NEW-1',
      price: 88,
      quantity: 3,
    })
  })
})

it.each([0, 345])('将待定价行单列并排除存储单价 %i，保留零元赠品和有效快照', async (price) => {
  const pendingName = '已删除产品（OLD-1）'
  const paid = newQuoteLine(product({ price: 129 }))
  const gift = {
    ...newQuoteLine(product({ id: 'gift', name: '配套赠品', price: 129 })),
    price: 0,
    product: null,
  }
  const pending = {
    ...newQuoteLine(product({ id: 'deleted', name: pendingName, sku: 'OLD-1', price })),
    quantity: 3,
    product: null,
    pendingPrice: true,
  }
  await mount(
    <QuoteEditor
      quote={{
        id: 'q-pending',
        title: '历史报价',
        status: 'draft',
        discount: 0,
        notes: '',
        items: [{ ...paid, product: null }, gift, pending],
        fees: [],
      }}
      project={{ id: 'p-1', name: '示例项目', customerName: '' }}
      products={[]}
      readOnly
    />,
  )

  const pendingSection = container.querySelector('section[aria-label="待定价"]')
  expect(pendingSection?.textContent).toContain(pendingName)
  expect(pendingSection?.textContent).toContain('3个')
  expect(pendingSection?.textContent).toContain('待定价设备未计入已定价合计')
  expect(pendingSection?.textContent).not.toContain('¥0.00')
  expect(container.textContent?.split(pendingName)).toHaveLength(2)
  expect(pendingSection?.textContent?.split('OLD-1')).toHaveLength(2)
  expect(container.querySelector('tbody')?.textContent).toContain('配套赠品')
  expect(container.querySelector('tbody')?.textContent).toContain('¥0.00')
  expect(container.querySelector('tfoot')?.textContent).toContain('¥129.00')
  const totalLabels = Array.from(container.querySelectorAll('div, span')).filter(
    (element) => element.textContent === '已定价合计',
  )
  expect(totalLabels).toHaveLength(2)
  expect(totalLabels.map((label) => label.parentElement?.textContent)).toEqual([
    '已定价合计¥129.00',
    '已定价合计¥129.00',
  ])
  expect(
    container.querySelector('[data-slot="quote-settlement-pending-note"]')?.textContent,
  ).toContain('含 1 项待定价设备，未计入已定价合计')
})

it('#378 全部为已删除产品缺快照行时，概览/结算产品小计与总计均显示「待定价」绝不误导成 ¥0.00', async () => {
  await mount(
    <QuoteEditor
      quote={{
        id: 'q-all-deleted-pending',
        title: '历史已删品报价',
        status: 'draft',
        discount: 0,
        notes: '',
        items: [
          {
            key: 'del-1',
            id: 'row-del-1',
            product: null,
            deviceType: 'switch-2',
            image: null,
            name: '已删除产品（OLD-99）',
            shortName: '',
            sku: 'OLD-99',
            unit: '个',
            price: 0,
            quantity: 2,
            pendingPrice: true,
          },
        ],
        fees: [],
      }}
      project={{ id: 'p-1', name: '示例项目', customerName: '' }}
      products={[]}
      readOnly={false}
    />,
  )

  expect(container.querySelector('[data-slot="quote-overview-product-total"]')?.textContent).toBe(
    '待定价',
  )
  expect(container.querySelector('[data-slot="quote-settlement-product-total"]')?.textContent).toBe(
    '待定价',
  )
  expect(container.querySelector('[data-slot="quote-summary-total"]')?.textContent).toBe('待定价')
  expect(container.querySelector('[data-slot="quote-settlement-total"]')?.textContent).toBe(
    '待定价',
  )
  const pendingSection = container.querySelector('section[aria-label="待定价"]')
  expect(pendingSection?.textContent).toContain('已删除产品（OLD-99）')
  expect(pendingSection?.textContent).not.toContain('¥0.00')
})

describe('只保留定价与报价改单价保存（#349）', () => {
  it('界面不展示内部成本、毛利、底线价、让利或防窥开关', async () => {
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-349',
          title: '全屋定价方案',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'line-1',
              id: 'row-1',
              product: 'prod-1',
              deviceType: 'downlight',
              image: null,
              name: LONG_NAME,
              shortName: SHORT_NAME,
              sku: 'YL-T3',
              unit: '个',
              price: 129,
              quantity: 2,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-1', name: '示例项目', customerName: '林先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )

    const text = container.textContent ?? ''
    const html = container.innerHTML
    for (const forbidden of [
      '内部成本',
      '毛利',
      '底线价',
      '让利',
      '隐藏内部成本',
      '显示内部成本与毛利',
      '内部核算',
    ]) {
      expect(text).not.toContain(forbidden)
      expect(html).not.toContain(forbidden)
    }
  })

  it('修改商品单价后实时重算总额并点击保存持久化新单价', async () => {
    quoteMocks.saveQuote.mockResolvedValueOnce({ ok: true, total: 359 })
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-price-edit',
          title: '客厅报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'line-1',
              id: 'row-1',
              product: 'prod-1',
              deviceType: 'downlight',
              image: null,
              name: LONG_NAME,
              shortName: SHORT_NAME,
              sku: 'YL-T3',
              unit: '个',
              price: 129,
              quantity: 2,
            },
            {
              key: 'line-2',
              id: 'row-2',
              product: null,
              deviceType: null,
              image: null,
              name: '辅材开关',
              shortName: '',
              sku: 'OLD-1',
              unit: '个',
              price: 59,
              quantity: 1,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-1', name: '示例项目', customerName: '林先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )

    const priceInput = container.querySelector(
      `input[aria-label="${LONG_NAME} 单价"]`,
    ) as HTMLInputElement | null
    expect(priceInput).not.toBeNull()

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      priceInput!.focus()
      setter?.call(priceInput!, '150')
      priceInput!.dispatchEvent(new Event('input', { bubbles: true }))
      priceInput!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      priceInput!.blur()
    })

    // 150 * 2 + 59 * 1 = 359
    expect(container.textContent).toContain('¥300')
    expect(container.textContent).toContain('¥359')

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存报价'),
    ) as HTMLButtonElement | undefined
    expect(saveBtn).toBeDefined()

    await act(async () => {
      saveBtn!.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(quoteMocks.saveQuote).toHaveBeenCalledTimes(1)
    expect(quoteMocks.saveQuote).toHaveBeenCalledWith(
      'q-price-edit',
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ id: 'row-1', product: 'prod-1', price: 150, quantity: 2 }),
          expect.objectContaining({ id: 'row-2', price: 59, quantity: 1 }),
        ]),
      }),
    )
  })

  it('P1-4 (#475)：报价详情页右上角直出「打印 / 导出 PDF」与「复制业主分享链接」按钮，直连 /print/quotes 与 /share/[token]', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    await act(async () => {
      root.render(
        <QuoteEditor
          quote={{
            id: 'q-share-1',
            title: '西班牙泳池别墅 智能家居报价',
            status: 'draft',
            discount: 0,
            notes: '',
            items: [],
            fees: [],
          }}
          project={{ id: 'p-1', name: '西班牙泳池别墅', customerName: '陈先生' }}
          products={[]}
          readOnly={false}
          ownerShareToken="AhvtdCdfF1XoFL6m2rFAvg"
        />,
      )
    })

    const printBtn = container.querySelector<HTMLButtonElement>('[data-slot="quote-print-button"]')
    const shareBtn = container.querySelector<HTMLButtonElement>(
      '[data-slot="quote-owner-share-button"]',
    )
    expect(printBtn).not.toBeNull()
    expect(printBtn?.textContent).toContain('打印 / 导出 PDF')
    expect(shareBtn).not.toBeNull()
    expect(shareBtn?.textContent).toContain('复制业主分享链接')

    await act(async () => {
      shareBtn!.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share/AhvtdCdfF1XoFL6m2rFAvg`)

    quoteMocks.push.mockReset()
    await act(async () => {
      printBtn!.click()
    })
    expect(quoteMocks.push).toHaveBeenCalledWith('/print/quotes/q-share-1')
  })

  it('P1-5 (#475)：空白草稿报价（无产品、无费用、无优惠）两处「报价总额」显示「—」而非 ¥0.00，有真实金额时恢复正常显示', async () => {
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-empty-draft',
          title: '空白草稿报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [],
          fees: [],
        }}
        project={{ id: 'p-1', name: '空户型项目', customerName: '陈先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )

    const summaryTotal = container.querySelector('[data-slot="quote-summary-total"]')
    const settlementTotal = container.querySelector('[data-slot="quote-settlement-total"]')
    expect(summaryTotal?.textContent).toBe('—')
    expect(settlementTotal?.textContent).toBe('—')

    const totalLabels = Array.from(container.querySelectorAll('div, span')).filter(
      (el) => el.textContent === '报价总额',
    )
    expect(totalLabels).toHaveLength(2)
    expect(totalLabels.map((label) => label.parentElement?.textContent)).toEqual([
      '报价总额—',
      '报价总额—',
    ])
    expect(container.textContent).not.toContain('¥0.00')

    // 切到有真实费用或商品的报价时，立即显示真实人民币总额
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-with-fee',
          title: '含施工费报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [],
          fees: [{ key: 'f-1', name: '全屋调试费', amount: 800 }],
        }}
        project={{ id: 'p-1', name: '空户型项目', customerName: '陈先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )
    expect(container.querySelector('[data-slot="quote-summary-total"]')?.textContent).toBe(
      '¥800.00',
    )
    expect(container.querySelector('[data-slot="quote-settlement-total"]')?.textContent).toBe(
      '¥800.00',
    )
  })
})

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
} from '@/lib/point-scene'

function makeTestScene({
  downlightCount = 2,
  portrait = true,
}: { downlightCount?: number; portrait?: boolean } = {}) {
  const sheetEls = buildSheetElements({
    index: 0,
    name: portrait ? '二层竖版点位图' : '一层横版点位图',
    fileId: 'sheet-file-1',
    sheetId: 'sh-test-1',
    width: portrait ? 856 : 1200,
    height: portrait ? 1200 : 800,
  })
  sheetEls[0]!.customData = { ...sheetEls[0]!.customData, mmPerUnit: 16 }
  const sx = sheetEls[0]!.x
  const sy = sheetEls[0]!.y
  const areaEls = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: sx + 80,
    y: sy + 80,
    width: 680,
    height: 600,
  })
  const points = [
    ...buildPointElements({
      deviceType: 'switch-2',
      cx: sx + 180,
      cy: sy + 200,
      code: 'K1',
      productId: 'prod-sw',
    }),
    ...Array.from({ length: downlightCount }, (_, i) =>
      buildPointElements({
        deviceType: 'downlight',
        cx: sx + 260 + i * 110,
        cy: sy + 320,
        code: `D${i + 1}`,
        productId: 'prod-dl',
      }),
    ).flat(),
    ...(() => {
      const strip = buildPointElements({
        deviceType: 'light-strip',
        cx: sx + 380,
        cy: sy + 500,
        code: 'LD1',
        productId: 'prod-ls',
      })
      strip[0]!.customData = {
        ...strip[0]!.customData,
        path: [
          [sx + 160, sy + 500],
          [sx + 600, sy + 500],
        ],
      }
      return strip
    })(),
  ]
  return compactScene([...sheetEls, ...areaEls, ...points], {
    'sheet-file-1': {
      id: 'sheet-file-1',
      dataURL: '/demo-plans/gy-1f-light.png',
      mimeType: 'image/png',
    },
    'mk2-switch-2': markerFile('switch-2'),
    'mk2-downlight': markerFile('downlight'),
    'mk2-light-strip': markerFile('light-strip'),
  })
}

const sceneProducts: ProductOption[] = [
  product({
    id: 'prod-sw',
    name: '领普双开开关',
    shortName: '领普双开',
    sku: 'SW-2',
    price: 169,
    deviceType: 'switch-2',
    image: '/api/media/file/sw.png',
  }),
  product({
    id: 'prod-sw-alt',
    name: '绿米双开开关 B',
    shortName: '绿米双开 B',
    sku: 'AQ-SW-2',
    price: 219,
    deviceType: 'switch-2',
    image: '/api/media/file/sw-b.png',
  }),
  product({
    id: 'prod-dl',
    name: '易来深防眩筒灯',
    shortName: '易来筒灯',
    sku: 'DL-1',
    price: 129,
    deviceType: 'downlight',
    image: '/api/media/file/dl.png',
  }),
  product({
    id: 'prod-ls',
    name: 'COB 线性灯带',
    shortName: '线性灯带',
    sku: 'LS-1',
    price: 220,
    deviceType: 'light-strip',
    image: '/api/media/file/ls.png',
  }),
]

describe('Issue #564：点位图铺满画布默认产品图、自动同步可选范围、仅按房间展示与附加费默认安装调试费', () => {
  it('项目报价固定按房间展示、默认产品图点位图占满画布（竖版 1712×2400）、无去点位图看本层/切换条/整单汇总/手动同步按钮', async () => {
    const scene = makeTestScene({ downlightCount: 2, portrait: true })
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-564-room',
          title: '云境华府智能报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'k-sw',
              id: 'r-sw',
              product: 'prod-sw',
              deviceType: 'switch-2',
              image: '/api/media/file/sw.png',
              name: '领普双开开关',
              shortName: '领普双开',
              sku: 'SW-2',
              unit: '个',
              price: 150, // 手动改过价，不得误触发自动同步
              quantity: 1,
            },
            {
              key: 'k-dl',
              id: 'r-dl',
              product: 'prod-dl',
              deviceType: 'downlight',
              image: '/api/media/file/dl.png',
              name: '易来深防眩筒灯',
              shortName: '易来筒灯',
              sku: 'DL-1',
              unit: '个',
              price: 129,
              quantity: 2,
            },
            {
              key: 'k-ls',
              id: 'r-ls',
              product: 'prod-ls',
              deviceType: 'light-strip',
              image: '/api/media/file/ls.png',
              name: 'COB 线性灯带',
              shortName: '线性灯带',
              sku: 'LS-1',
              unit: '套',
              price: 220,
              quantity: 1,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-564', name: '云境华府', customerName: '林先生' }}
        projectScene={scene}
        products={sceneProducts}
        readOnly={false}
      />,
    )

    // 1. 仅按房间展示，无「整单汇总」tab、无「设备图标/产品图/隐藏图纸」切换条、无「去点位图看本层」按钮、无手动「从点位图同步」按钮
    expect(container.querySelector('[data-slot="quote-floors-view"]')).not.toBeNull()
    expect(container.textContent).not.toContain('整单汇总')
    expect(container.textContent).not.toContain('设备图标')
    expect(container.textContent).not.toContain('隐藏图纸')
    expect(container.textContent).not.toContain('去点位图看本层')
    expect(container.textContent).not.toContain('从点位图同步')
    expect(container.textContent).not.toContain('立即同步')

    // 2. 保留同步范围选择器与自动同步状态提示，且快照一致时 0 次写库
    const scopeTrigger = container.querySelector('[data-slot="quote-sync-scope-trigger"]')
    expect(scopeTrigger?.textContent).toContain('同步范围：全部')
    expect(container.querySelector('[data-slot="quote-auto-sync-status"]')?.textContent).toContain(
      '已自动同步',
    )
    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()

    // 3. 点位图使用竖版真实 viewBox（1712×2400）、取消 max-h-80 占满画布、默认产品图节点 + 折线灯带完整保留
    const svg = container.querySelector('svg[aria-label="点位方案图"]') as SVGSVGElement
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('viewBox')).toBe('0 0 1712 2400')
    expect(svg.parentElement?.className).toContain('w-full')
    expect(svg.parentElement?.className).not.toContain('max-h-80')
    expect(svg.querySelectorAll('[data-plan-product-node="true"]').length).toBe(3)
    expect(svg.querySelectorAll('[data-share-light-strip="true"]').length).toBe(1)
  })

  it('进入报价页检测到点位数量变化时自动静默同步一次（非只读），换过同类型号且无变化或只读时不触发写库', async () => {
    // 1) 点位图新增了 1 个筒灯（点位图 3 个 vs 报价 2 个）→ 自动触发一次同步
    const driftedScene = makeTestScene({ downlightCount: 3, portrait: false })
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-564-drift',
          title: '云境华府智能报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'k-sw',
              id: 'r-sw',
              product: 'prod-sw-alt', // 手动换过的同类型号 B，保留不误判
              deviceType: 'switch-2',
              image: '/api/media/file/sw-b.png',
              name: '绿米双开开关 B',
              shortName: '绿米双开 B',
              sku: 'AQ-SW-2',
              unit: '个',
              price: 219,
              quantity: 1,
            },
            {
              key: 'k-dl',
              id: 'r-dl',
              product: 'prod-dl',
              deviceType: 'downlight',
              image: '/api/media/file/dl.png',
              name: '易来深防眩筒灯',
              shortName: '易来筒灯',
              sku: 'DL-1',
              unit: '个',
              price: 129,
              quantity: 2, // 落后于点位图的 3 个
            },
            {
              key: 'k-ls',
              id: 'r-ls',
              product: 'prod-ls',
              deviceType: 'light-strip',
              image: '/api/media/file/ls.png',
              name: 'COB 线性灯带',
              shortName: '线性灯带',
              sku: 'LS-1',
              unit: '套',
              price: 220,
              quantity: 1,
            },
          ],
          fees: [{ key: 'f-1', name: '安装调试费', amount: 1200 }],
        }}
        project={{ id: 'p-564', name: '云境华府', customerName: '林先生' }}
        projectScene={driftedScene}
        products={sceneProducts}
        readOnly={false}
      />,
    )

    expect(quoteMocks.syncQuoteFromPointMap).toHaveBeenCalledTimes(1)
    expect(quoteMocks.syncQuoteFromPointMap).toHaveBeenCalledWith('q-564-drift', 'all')

    // 2) 只读报价即使点位图有变动，也绝不自动同步写库
    quoteMocks.syncQuoteFromPointMap.mockClear()
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-564-readonly',
          title: '已锁定报价',
          status: 'accepted',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'k-dl',
              id: 'r-dl',
              product: 'prod-dl',
              deviceType: 'downlight',
              image: '/api/media/file/dl.png',
              name: '易来深防眩筒灯',
              shortName: '易来筒灯',
              sku: 'DL-1',
              unit: '个',
              price: 129,
              quantity: 1,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-564', name: '云境华府', customerName: '林先生' }}
        projectScene={driftedScene}
        products={sceneProducts}
        readOnly
        lockReason="合同已签订，内容锁定"
      />,
    )
    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()
  })

  it('连续点击 2 次附加费用「+ 添加费用」均默认预填「安装调试费」，可改名并精准计入总价与保存', async () => {
    quoteMocks.saveQuote.mockResolvedValueOnce({ ok: true, total: 2258 })
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-564-fees',
          title: '附加费默认测试',
          status: 'draft',
          discount: 100,
          notes: '',
          items: [
            {
              key: 'line-1',
              id: 'row-1',
              product: 'prod-1',
              deviceType: 'downlight',
              image: null,
              name: LONG_NAME,
              shortName: SHORT_NAME,
              sku: 'YL-T3',
              unit: '个',
              price: 129,
              quantity: 2,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-1', name: '示例项目', customerName: '林先生' }}
        products={[product()]}
        readOnly={false}
      />,
    )

    const addFeeBtn = container.querySelector(
      '[data-slot="quote-add-fee-button"]',
    ) as HTMLButtonElement | null
    expect(addFeeBtn).not.toBeNull()

    await act(async () => {
      addFeeBtn!.click()
    })
    await act(async () => {
      addFeeBtn!.click()
    })

    const nameInputs = Array.from(
      container.querySelectorAll('input[aria-label="费用名称"]'),
    ) as HTMLInputElement[]
    expect(nameInputs).toHaveLength(2)
    expect(nameInputs.map((i) => i.value)).toEqual(['安装调试费', '安装调试费'])

    // 把第 2 项改名为「布线辅材费」，分别填金额 1500 与 600 → 产品 258 + 附加 2100 - 优惠 100 = 2258
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(nameInputs[1]!, '布线辅材费')
      nameInputs[1]!.dispatchEvent(new Event('input', { bubbles: true }))
      nameInputs[1]!.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const fee1Amt = container.querySelector(
      'input[aria-label="安装调试费 金额"]',
    ) as HTMLInputElement
    const fee2Amt = container.querySelector(
      'input[aria-label="布线辅材费 金额"]',
    ) as HTMLInputElement
    await act(async () => {
      fee1Amt.focus()
      setter?.call(fee1Amt, '1500')
      fee1Amt.dispatchEvent(new Event('input', { bubbles: true }))
      fee1Amt.dispatchEvent(new Event('change', { bubbles: true }))
      fee1Amt.blur()
      fee2Amt.focus()
      setter?.call(fee2Amt, '600')
      fee2Amt.dispatchEvent(new Event('input', { bubbles: true }))
      fee2Amt.dispatchEvent(new Event('change', { bubbles: true }))
      fee2Amt.blur()
    })

    expect(container.querySelector('[data-slot="quote-summary-total"]')?.textContent).toBe(
      '¥2,258.00',
    )
    expect(container.querySelector('[data-slot="quote-settlement-total"]')?.textContent).toBe(
      '¥2,258.00',
    )

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存报价'),
    ) as HTMLButtonElement
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(quoteMocks.saveQuote).toHaveBeenCalledWith(
      'q-564-fees',
      expect.objectContaining({
        discount: 100,
        fees: [
          { name: '安装调试费', amount: 1500 },
          { name: '布线辅材费', amount: 600 },
        ],
      }),
    )
  })

  it('PR #574 红线回归：点位图未变且报价含普通目录增项（¥155）时，进页不触发自动同步且保留增项总额', async () => {
    const addonProd = product({
      id: 'prod-addon-155',
      name: '小爱音箱 Pro（普通目录增项）',
      shortName: '小爱音箱 Pro',
      sku: 'SPK-155',
      price: 155,
      deviceType: 'speaker',
      image: null,
    })
    const scene = makeTestScene({ downlightCount: 2, portrait: false })
    await mount(
      <QuoteEditor
        quote={{
          id: 'q-564-addon',
          title: '含人工普通目录增项报价',
          status: 'draft',
          discount: 0,
          notes: '',
          items: [
            {
              key: 'k-sw',
              id: 'r-sw',
              product: 'prod-sw',
              deviceType: 'switch-2',
              image: '/api/media/file/sw.png',
              name: '领普双开开关',
              shortName: '领普双开',
              sku: 'SW-2',
              unit: '个',
              price: 200,
              quantity: 1,
            },
            {
              key: 'k-dl',
              id: 'r-dl',
              product: 'prod-dl',
              deviceType: 'downlight',
              image: '/api/media/file/dl.png',
              name: '易来深防眩筒灯',
              shortName: '易来筒灯',
              sku: 'DL-1',
              unit: '个',
              price: 43.25,
              quantity: 2,
            },
            {
              key: 'k-ls',
              id: 'r-ls',
              product: 'prod-ls',
              deviceType: 'light-strip',
              image: '/api/media/file/ls.png',
              name: 'COB 线性灯带',
              shortName: '线性灯带',
              sku: 'LS-1',
              unit: '套',
              price: 220,
              quantity: 1,
            },
            {
              key: 'k-addon',
              id: 'r-addon',
              product: 'prod-addon-155',
              deviceType: 'speaker',
              image: null,
              name: '小爱音箱 Pro（普通目录增项）',
              shortName: '小爱音箱 Pro',
              sku: 'SPK-155',
              unit: '个',
              price: 155,
              quantity: 1,
            },
          ],
          fees: [],
        }}
        project={{ id: 'p-564', name: '云境华府', customerName: '林先生' }}
        projectScene={scene}
        products={[...sceneProducts, addonProd]}
        readOnly={false}
      />,
    )

    // 0 次自动同步，保留 ¥155 普通目录增项：200 + 86.50 + 220 + 155 = 661.50
    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()
    expect(container.textContent).toContain('小爱音箱 Pro')
    expect(container.querySelector('[data-slot="quote-summary-total"]')?.textContent).toBe(
      '¥661.50',
    )
    // 同时 localStorage 已缓存当前改价快照（供后续切范围还原 ¥43.25）
    const stashed = JSON.parse(
      window.localStorage.getItem('eevee:quote-scope-overrides:q-564-addon') ?? '[]',
    ) as { product: string; price: number }[]
    expect(stashed.find((r) => r.product === 'prod-dl')?.price).toBe(43.25)
  })
})
