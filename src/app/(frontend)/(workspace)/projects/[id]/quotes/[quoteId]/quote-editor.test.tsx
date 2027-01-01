// @vitest-environment happy-dom
import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
} from '@/lib/point-scene'
import {
  createDomHarness,
  DEFAULT_LONG_PRODUCT_NAME as LONG_NAME,
  DEFAULT_SHORT_PRODUCT_NAME as SHORT_NAME,
  expectText,
  makeEditorQuote,
  makeProductOption as product,
  makeQuoteLine,
  productOpt,
  setInputValue,
  type EditorQuoteFixture,
} from '@/test-utils/commerce-fixtures'

const quoteMocks = vi.hoisted(() => ({
  saveQuote: vi.fn(async () => ({ ok: true, total: 0 })),
  syncQuoteFromPointMap: vi.fn(async (quoteId = 'q-1', scope = 'all') => ({
    ok: true as const,
    quoteId,
    pending: 0,
    total: 0,
    scope,
  })),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))

vi.mock('../actions', () => ({
  saveQuote: quoteMocks.saveQuote,
  syncQuoteFromPointMap: quoteMocks.syncQuoteFromPointMap,
  setQuoteProjectDefault: vi.fn(async () => ({ ok: true })),
}))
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
import type { QuoteEditorLine } from './quote-items-table'

const dom = createDomHarness()
const DEFAULT_PROJECT = { id: 'p-1', name: '示例项目', customerName: '林先生' }
const NO_CUST_PROJECT = { id: 'p-1', name: '示例项目', customerName: '' }
const SCENE_PROJECT = { id: 'p-564', name: '云境华府', customerName: '林先生' }

const renderEditor = (
  quoteOver: Partial<EditorQuoteFixture> = {},
  propsOver: Partial<React.ComponentProps<typeof QuoteEditor>> = {},
) =>
  dom.render(
    <QuoteEditor
      quote={makeEditorQuote(quoteOver)}
      project={DEFAULT_PROJECT}
      products={[product()]}
      readOnly={false}
      {...propsOver}
    />,
  )

const lineFrom = (p: ProductOption, key: string, id: string, over: Partial<QuoteEditorLine> = {}) =>
  makeQuoteLine({
    key,
    id,
    product: p.id,
    deviceType: p.deviceType,
    image: p.image,
    name: p.name,
    shortName: p.shortName,
    sku: p.sku,
    unit: p.unit,
    price: p.price,
    quantity: 1,
    ...over,
  })

const customLine = (
  key: string,
  id: string,
  name: string,
  sku: string,
  price: number,
  over: Partial<QuoteEditorLine> = {},
) =>
  makeQuoteLine({
    key,
    id,
    product: null,
    deviceType: null,
    name,
    shortName: '',
    sku,
    price,
    quantity: 1,
    ...over,
  })

const findButton = (text: string) =>
  Array.from(dom.container.querySelectorAll('button')).find((b) => b.textContent?.includes(text))

const labelPairs = (label: string) =>
  Array.from(dom.container.querySelectorAll('div, span')).filter((el) => el.textContent === label)

beforeEach(() => {
  dom.mount()
  window.localStorage.clear()
  quoteMocks.saveQuote.mockClear()
  quoteMocks.syncQuoteFromPointMap.mockClear()
  quoteMocks.refresh.mockClear()
})

afterEach(async () => {
  await dom.unmount()
  window.localStorage.clear()
})

describe('报价明细行的名称显示', () => {
  it('有短名时视觉显示短名，读屏器拿到完整名称', async () => {
    await dom.render(<QuoteItemName item={{ name: LONG_NAME, shortName: SHORT_NAME }} />)
    const el = dom.q(`[title="${LONG_NAME}"]`)!
    expect(el).not.toBeNull()
    expect(el.querySelector('[aria-hidden="true"]')?.textContent).toBe(SHORT_NAME)
    expect(el.querySelector('.sr-only')?.textContent).toBe(LONG_NAME)
    expect(el.getAttribute('aria-label')).toBeNull()
    expect(el.className).toContain('truncate')
  })

  it('没有短名时回退显示完整名称，且不做多余的隐藏', async () => {
    await dom.render(<QuoteItemName item={{ name: LONG_NAME, shortName: null }} />)
    const el = dom.q(`[title="${LONG_NAME}"]`)!
    expect(el).not.toBeNull()
    expect(el.textContent).toBe(LONG_NAME)
    expect(el.querySelector('[aria-hidden]')).toBeNull()
    expect(el.querySelector('.sr-only')).toBeNull()
  })

  it('挂载报价台明细列表时，两种行混排都按同一规则显示', async () => {
    await renderEditor({
      items: [
        makeQuoteLine({ key: 'line-with-short' }),
        customLine('line-without-short', 'row-2', '旧型号开关（无短名）', 'OLD-1', 59),
      ],
    })

    const shortRow = dom.q(`[title="${LONG_NAME}"]`)!
    const fullRow = dom.q('[title="旧型号开关（无短名）"]')!
    expect(shortRow.querySelector('[aria-hidden="true"]')?.textContent).toBe(SHORT_NAME)
    expect(shortRow.querySelector('.sr-only')?.textContent).toBe(LONG_NAME)
    expect(fullRow.textContent).toBe('旧型号开关（无短名）')
    expect(shortRow.className).toContain('truncate')
    expect(fullRow.className).toContain('truncate')

    for (const field of ['单价', '数量']) {
      const input = dom.q(`input[aria-label="${LONG_NAME} ${field}"]`)
      expect(input).not.toBeNull()
      expect(input?.closest('[aria-hidden="true"]')).toBeNull()
    }
  })
})

describe('添加 / 更换产品时复制短名', () => {
  it('新增行快照带上产品短名', () => {
    expect(newQuoteLine(product())).toMatchObject({
      product: 'prod-1',
      name: LONG_NAME,
      shortName: SHORT_NAME,
      sku: 'YL-T3',
      quantity: 1,
    })
  })

  it('新增「待查价」在售商品自动标为待定价，绝不按 ¥0.00 计入已定价合计；手填正价后正常计价，正价改 0 保留赠品', async () => {
    const pendingCatalog = productOpt(
      'prod-pending',
      '领普智能开关 T2',
      '领普 T2',
      'LINPTECH-OFFICIAL-T2',
      0,
      {
        marketPrice: null,
      },
    )
    const positiveCatalog = productOpt('prod-paid', '易来 T3 筒灯', '易来 T3', 'YL-T3', 129)

    const addedPending = newQuoteLine(pendingCatalog)
    expect(addedPending).toMatchObject({ product: 'prod-pending', price: 0, pendingPrice: true })
    expect(swapQuoteLine(newQuoteLine(positiveCatalog), pendingCatalog)).toMatchObject({
      product: 'prod-pending',
      price: 0,
      pendingPrice: true,
    })

    await renderEditor(
      {
        id: 'q-catalog-pending',
        title: '含待查价商品报价',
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
      },
      { project: NO_CUST_PROJECT, products: [positiveCatalog, pendingCatalog] },
    )

    const pendingSection = dom.q('section[aria-label="待定价"]')
    expectText(pendingSection?.textContent, ['领普智能开关 T2', 'LINPTECH-OFFICIAL-T2'], ['¥0.00'])
    expectText(dom.q('tbody')?.textContent, ['正价赠品灯', '¥0.00'])
    expect(dom.q('tfoot')?.textContent).toContain('¥129.00')

    const pendingPriceInput = pendingSection?.querySelector<HTMLInputElement>(
      'input[aria-label="领普智能开关 T2 单价"]',
    )
    expect(pendingPriceInput).not.toBeNull()
    await setInputValue(pendingPriceInput!, '199', { blur: true })

    expect(dom.q('section[aria-label="待定价"]')).toBeNull()
    expectText(dom.q('tbody')?.textContent, ['领普 T2', '¥398.00'])
    expect(dom.q('tfoot')?.textContent).toContain('¥527.00')
  })

  it('换型号时短名、名称、型号和单价一起换成新产品，数量不变', () => {
    const before = newQuoteLine(product({ id: 'prod-old', shortName: '旧短名' }))
    before.quantity = 3
    expect(
      swapQuoteLine(before, productOpt('prod-new', '新品全名', '新品短名', 'NEW-1', 88)),
    ).toMatchObject({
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
  const paid = { ...newQuoteLine(product({ price: 129 })), product: null }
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
  await renderEditor(
    { id: 'q-pending', title: '历史报价', items: [paid, gift, pending] },
    { project: NO_CUST_PROJECT, products: [], readOnly: true },
  )

  const pendingText = dom.q('section[aria-label="待定价"]')?.textContent ?? ''
  expectText(pendingText, [pendingName, '3个', '待定价设备未计入已定价合计'], ['¥0.00'])
  expect(dom.container.textContent?.split(pendingName)).toHaveLength(2)
  expect(pendingText.split('OLD-1')).toHaveLength(2)
  expectText(dom.q('tbody')?.textContent, ['配套赠品', '¥0.00'])
  expect(dom.q('tfoot')?.textContent).toContain('¥129.00')

  const totalLabels = labelPairs('已定价合计')
  expect(totalLabels).toHaveLength(2)
  expect(totalLabels.map((l) => l.parentElement?.textContent)).toEqual([
    '已定价合计¥129.00',
    '已定价合计¥129.00',
  ])
  expect(dom.slotText('quote-settlement-pending-note')).toContain(
    '含 1 项待定价设备，未计入已定价合计',
  )
})

it('#378 全部为已删除产品缺快照行时，概览/结算产品小计与总计均显示「待定价」绝不误导成 ¥0.00', async () => {
  await renderEditor(
    {
      id: 'q-all-deleted-pending',
      title: '历史已删品报价',
      items: [
        customLine('del-1', 'row-del-1', '已删除产品（OLD-99）', 'OLD-99', 0, {
          deviceType: 'switch-2',
          quantity: 2,
          pendingPrice: true,
        }),
      ],
    },
    { project: NO_CUST_PROJECT, products: [] },
  )

  for (const s of [
    'quote-overview-product-total',
    'quote-settlement-product-total',
    'quote-summary-total',
    'quote-settlement-total',
  ]) {
    expect(dom.slotText(s)).toBe('待定价')
  }
  expectText(
    dom.q('section[aria-label="待定价"]')?.textContent,
    ['已删除产品（OLD-99）'],
    ['¥0.00'],
  )
})

describe('只保留定价与报价改单价保存（#349）', () => {
  it('界面不展示内部成本、毛利、底线价、让利或防窥开关', async () => {
    await renderEditor({ id: 'q-349', title: '全屋定价方案', items: [makeQuoteLine()] })
    const forbidden = [
      '内部成本',
      '毛利',
      '底线价',
      '让利',
      '隐藏内部成本',
      '显示内部成本与毛利',
      '内部核算',
    ]
    expectText(dom.container.textContent, [], forbidden)
    expectText(dom.container.innerHTML, [], forbidden)
  })

  it('修改商品单价后实时重算总额并点击保存持久化新单价', async () => {
    quoteMocks.saveQuote.mockResolvedValueOnce({ ok: true, total: 359 })
    await renderEditor({
      id: 'q-price-edit',
      items: [makeQuoteLine(), customLine('line-2', 'row-2', '辅材开关', 'OLD-1', 59)],
    })

    const priceInput = dom.q<HTMLInputElement>(`input[aria-label="${LONG_NAME} 单价"]`)
    expect(priceInput).not.toBeNull()
    await setInputValue(priceInput!, '150', { blur: true })
    expectText(dom.container.textContent, ['¥300', '¥359'])

    const saveBtn = findButton('保存报价')
    expect(saveBtn).toBeDefined()
    await dom.clickAsync(saveBtn)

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
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    await renderEditor(
      { id: 'q-share-1', title: '西班牙泳池别墅 智能家居报价' },
      {
        project: { id: 'p-1', name: '西班牙泳池别墅', customerName: '陈先生' },
        products: [],
        ownerShareToken: 'AhvtdCdfF1XoFL6m2rFAvg',
      },
    )

    const printBtn = dom.slot<HTMLButtonElement>('quote-print-button')
    const shareBtn = dom.slot<HTMLButtonElement>('quote-owner-share-button')
    expect(printBtn?.textContent).toContain('打印 / 导出 PDF')
    expect(shareBtn?.textContent).toContain('分享')
    expect(shareBtn?.textContent).not.toContain('分享给家人 / 电工')

    await dom.clickAsync(shareBtn, 1)
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share/AhvtdCdfF1XoFL6m2rFAvg`)

    quoteMocks.push.mockReset()
    dom.click(printBtn)
    expect(quoteMocks.push).toHaveBeenCalledWith('/print/quotes/q-share-1')
  })

  it('P1-5 (#475)：空白草稿报价（无产品、无费用、无优惠）两处「报价总额」显示「—」而非 ¥0.00，有真实金额时恢复正常显示', async () => {
    const emptyProj = { id: 'p-1', name: '空户型项目', customerName: '陈先生' }
    await renderEditor({ id: 'q-empty-draft', title: '空白草稿报价' }, { project: emptyProj })

    expect(dom.slotText('quote-summary-total')).toBe('—')
    expect(dom.slotText('quote-settlement-total')).toBe('—')
    const totalLabels = labelPairs('报价总额')
    expect(totalLabels).toHaveLength(2)
    expect(totalLabels.map((l) => l.parentElement?.textContent)).toEqual(['报价总额—', '报价总额—'])
    expect(dom.container.textContent).not.toContain('¥0.00')

    await renderEditor(
      {
        id: 'q-with-fee',
        title: '含施工费报价',
        fees: [{ key: 'f-1', name: '全屋调试费', amount: 800 }],
      },
      { project: emptyProj },
    )
    expect(dom.slotText('quote-summary-total')).toBe('¥800.00')
    expect(dom.slotText('quote-settlement-total')).toBe('¥800.00')
  })
})

function makeTestScene({ downlightCount = 2, portrait = true } = {}) {
  const sheetEls = buildSheetElements({
    index: 0,
    name: portrait ? '二层竖版点位图' : '一层横版点位图',
    fileId: 'sheet-file-1',
    sheetId: 'sh-test-1',
    width: portrait ? 856 : 1200,
    height: portrait ? 1200 : 800,
  })
  sheetEls[0]!.customData = { ...sheetEls[0]!.customData, mmPerUnit: 16 }
  const { x: sx, y: sy } = sheetEls[0]!
  const areaEls = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: sx + 80,
    y: sy + 80,
    width: 680,
    height: 600,
  })
  const pt = (
    deviceType: 'switch-2' | 'downlight' | 'light-strip',
    dx: number,
    dy: number,
    code: string,
    productId: string,
  ) => buildPointElements({ deviceType, cx: sx + dx, cy: sy + dy, code, productId })
  const strip = pt('light-strip', 380, 500, 'LD1', 'prod-ls')
  strip[0]!.customData = {
    ...strip[0]!.customData,
    path: [
      [sx + 160, sy + 500],
      [sx + 600, sy + 500],
    ],
  }
  const points = [
    ...pt('switch-2', 180, 200, 'K1', 'prod-sw'),
    ...Array.from({ length: downlightCount }, (_, i) =>
      pt('downlight', 260 + i * 110, 320, `D${i + 1}`, 'prod-dl'),
    ).flat(),
    ...strip,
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

const [prodSw, prodSwAlt, prodDl, prodLs] = (
  [
    ['prod-sw', '领普双开开关', '领普双开', 'SW-2', 169, 'switch-2', 'sw.png'],
    ['prod-sw-alt', '绿米双开开关 B', '绿米双开 B', 'AQ-SW-2', 219, 'switch-2', 'sw-b.png'],
    ['prod-dl', '易来深防眩筒灯', '易来筒灯', 'DL-1', 129, 'downlight', 'dl.png'],
    ['prod-ls', 'COB 线性灯带', '线性灯带', 'LS-1', 220, 'light-strip', 'ls.png'],
  ] as const
).map(([id, name, shortName, sku, price, deviceType, img]) =>
  productOpt(id, name, shortName, sku, price, { deviceType, image: `/api/media/file/${img}` }),
)
const sceneProducts: ProductOption[] = [prodSw, prodSwAlt, prodDl, prodLs]

const renderSceneEditor = (
  quoteOver: Partial<EditorQuoteFixture>,
  scene: ReturnType<typeof makeTestScene>,
  propsOver: Partial<React.ComponentProps<typeof QuoteEditor>> = {},
) =>
  renderEditor(
    { title: '云境华府智能报价', ...quoteOver },
    { project: SCENE_PROJECT, projectScene: scene, products: sceneProducts, ...propsOver },
  )

const baseSceneItems = (
  sw: ProductOption,
  swPrice = sw.price,
  dlPrice = prodDl.price,
  extra: QuoteEditorLine[] = [],
) => [
  lineFrom(sw, 'k-sw', 'r-sw', { price: swPrice }),
  lineFrom(prodDl, 'k-dl', 'r-dl', { price: dlPrice, quantity: 2 }),
  lineFrom(prodLs, 'k-ls', 'r-ls', { unit: '套' }),
  ...extra,
]

describe('Issue #564：点位图铺满画布默认产品图、自动同步可选范围、仅按房间展示与附加费默认安装调试费', () => {
  it('项目报价固定按房间展示、默认产品图点位图占满画布（竖版 1712×2400）、无去点位图看本层/切换条/整单汇总/手动同步按钮', async () => {
    await renderSceneEditor(
      { id: 'q-564-room', items: baseSceneItems(prodSw, 150) },
      makeTestScene(),
    )

    expect(dom.slot('quote-floors-view')).not.toBeNull()
    expectText(
      dom.container.textContent,
      [],
      ['整单汇总', '设备图标', '隐藏图纸', '去点位图看本层', '从点位图同步', '立即同步'],
    )
    expect(dom.slotText('quote-sync-scope-trigger')).toContain('同步范围：全部')
    expect(dom.slotText('quote-auto-sync-status')).toContain('已自动同步')
    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()

    const svg = dom.q<SVGSVGElement>('svg[aria-label="点位方案图"]')!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('viewBox')).toBe('0 0 1712 2400')
    expect(svg.parentElement?.className).toContain('w-full')
    expect(svg.parentElement?.className).not.toContain('max-h-80')
    expect(svg.querySelectorAll('[data-plan-product-node="true"]').length).toBe(3)
    expect(svg.querySelectorAll('[data-share-light-strip="true"]').length).toBe(1)

    // #878：房间卡片带空间图标、不重复「客厅 客厅」、不暴露内部 SKU、定位房间为图标按钮
    const roomCard = dom.slot('quote-room-card')!
    expect(
      roomCard.querySelector('[data-slot="quote-room-icon"]')?.getAttribute('data-room-type'),
    ).toBe('living')
    expect(roomCard.querySelector('[data-slot="quote-room-locate-btn"]')).not.toBeNull()
    expect(roomCard.textContent).not.toContain('客厅客厅')
    expect(roomCard.textContent).not.toContain('客厅 客厅')
    expect(roomCard.textContent).toContain('处')
    expect(roomCard.textContent).not.toContain('SW-2')
    expect(roomCard.textContent).not.toContain('DL-1')
    expect(roomCard.textContent).not.toContain('LS-1')
  })

  it('进入报价页检测到点位数量变化时自动静默同步一次（非只读），换过同类型号且无变化或只读时不触发写库', async () => {
    const driftedScene = makeTestScene({ downlightCount: 3, portrait: false })
    await renderSceneEditor(
      {
        id: 'q-564-drift',
        items: baseSceneItems(prodSwAlt),
        fees: [{ key: 'f-1', name: '安装调试费', amount: 1200 }],
      },
      driftedScene,
    )
    expect(quoteMocks.syncQuoteFromPointMap).toHaveBeenCalledTimes(1)
    expect(quoteMocks.syncQuoteFromPointMap).toHaveBeenCalledWith('q-564-drift', 'all')

    quoteMocks.syncQuoteFromPointMap.mockClear()
    await renderSceneEditor(
      {
        id: 'q-564-readonly',
        title: '已锁定报价',
        status: 'accepted',
        items: [lineFrom(prodDl, 'k-dl', 'r-dl')],
      },
      driftedScene,
      { readOnly: true, lockReason: '合同已签订，内容锁定' },
    )
    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()
  })

  it('连续点击 2 次附加费用「+ 添加费用」均默认预填「安装调试费」，可改名并精准计入总价与保存', async () => {
    quoteMocks.saveQuote.mockResolvedValueOnce({ ok: true, total: 2258 })
    await renderEditor({
      id: 'q-564-fees',
      title: '附加费默认测试',
      discount: 100,
      items: [makeQuoteLine()],
    })

    const addFeeBtn = dom.slot<HTMLButtonElement>('quote-add-fee-button')
    expect(addFeeBtn).not.toBeNull()
    dom.click(addFeeBtn)
    dom.click(addFeeBtn)

    const nameInputs = Array.from(
      dom.container.querySelectorAll<HTMLInputElement>('input[aria-label="费用名称"]'),
    )
    expect(nameInputs.map((i) => i.value)).toEqual(['安装调试费', '安装调试费'])

    await setInputValue(nameInputs[1]!, '布线辅材费')
    await setInputValue(dom.q<HTMLInputElement>('input[aria-label="安装调试费 金额"]')!, '1500', {
      blur: true,
    })
    await setInputValue(dom.q<HTMLInputElement>('input[aria-label="布线辅材费 金额"]')!, '600', {
      blur: true,
    })
    expect(dom.slotText('quote-summary-total')).toBe('¥2,258.00')
    expect(dom.slotText('quote-settlement-total')).toBe('¥2,258.00')

    await dom.clickAsync(findButton('保存报价'))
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
    const addonProd = productOpt(
      'prod-addon-155',
      '小爱音箱 Pro（普通目录增项）',
      '小爱音箱 Pro',
      'SPK-155',
      155,
      {
        deviceType: 'speaker',
      },
    )
    await renderSceneEditor(
      {
        id: 'q-564-addon',
        title: '含人工普通目录增项报价',
        items: baseSceneItems(prodSw, 200, 43.25, [lineFrom(addonProd, 'k-addon', 'r-addon')]),
      },
      makeTestScene({ downlightCount: 2, portrait: false }),
      { products: [...sceneProducts, addonProd] },
    )

    expect(quoteMocks.syncQuoteFromPointMap).not.toHaveBeenCalled()
    expect(dom.container.textContent).toContain('小爱音箱 Pro')
    expect(dom.slotText('quote-summary-total')).toBe('¥661.50')
    const stashed = JSON.parse(
      window.localStorage.getItem('eevee:quote-scope-overrides:q-564-addon') ?? '[]',
    ) as { product: string; price: number }[]
    expect(stashed.find((r) => r.product === 'prod-dl')?.price).toBe(43.25)
  })

  it('Issue #755：报价编辑页实时捕捉点位数量差额，顶部展示「2D 点位 X 个 · 报价单 Y 个（差 Z 个）」+「一键同步点位」，点击先保存手工改价再同步且不破坏改价', async () => {
    quoteMocks.saveQuote.mockResolvedValueOnce({ ok: true, total: 500 })
    const scene = makeTestScene({ downlightCount: 3, portrait: false })
    // 初始已锁定/只读或初始同步，先以 3 个筒灯完全同步渲染，再模拟用户删掉或只读滞后场景
    await renderSceneEditor(
      {
        id: 'q-755-drift',
        items: [
          lineFrom(prodSw, 'k-sw', 'r-sw', { price: 150, quantity: 1 }),
          lineFrom(prodDl, 'k-dl', 'r-dl', { price: 129, quantity: 2 }),
          lineFrom(prodLs, 'k-ls', 'r-ls', { unit: '套', quantity: 1 }),
        ],
      },
      scene,
    )

    // 2D 共 5 个点位（1 双开 + 3 筒灯 + 1 灯带），当前报价 4 个 → 顶部立即展示差额提醒条与「一键同步点位」
    const banner = dom.slot('quote-point-drift-banner')
    expect(banner).not.toBeNull()
    expect(dom.slotText('quote-drift-headline')).toContain('2D 点位 5 个 · 报价单 4 个（差 1 个）')
    expect(banner?.textContent).toContain('筒灯少 1 个')
    expect(dom.slotText('quote-auto-sync-status')).toContain('与点位图差 1 个')

    // 修改双开单价为 ¥142 后点击「一键同步点位」→ 先保存 ¥142 再调用同步，且传入 preservedRows 保护改价
    const swPriceInput = dom.q<HTMLInputElement>('input[aria-label="客厅 领普双开开关 单价"]')
    expect(swPriceInput).not.toBeNull()
    await setInputValue(swPriceInput!, '142', { blur: true })
    quoteMocks.syncQuoteFromPointMap.mockClear()

    const syncBtn = dom.slot<HTMLButtonElement>('quote-drift-sync-button')
    expect(syncBtn?.textContent).toContain('一键同步点位')
    await dom.clickAsync(syncBtn, 3)

    expect(quoteMocks.saveQuote).toHaveBeenCalledWith(
      'q-755-drift',
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ product: 'prod-sw', price: 142 }),
        ]),
      }),
    )
    expect(quoteMocks.syncQuoteFromPointMap).toHaveBeenCalledWith(
      'q-755-drift',
      'all',
      expect.arrayContaining([expect.objectContaining({ product: 'prod-sw', price: 142 })]),
    )
  })
})
