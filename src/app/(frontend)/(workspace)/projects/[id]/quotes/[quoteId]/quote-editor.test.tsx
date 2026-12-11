// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const quoteMocks = vi.hoisted(() => ({
  saveQuote: vi.fn(async () => ({ ok: true, total: 0 })),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))

// 报价台是客户端组件，但会 import Server Actions；测试验证渲染与改单价保存参数。
vi.mock('../actions', () => ({
  saveQuote: quoteMocks.saveQuote,
  syncQuoteFromPointMap: vi.fn(async () => ({ ok: true })),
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
