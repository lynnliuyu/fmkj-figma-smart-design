// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
} from '@/lib/point-scene'
import { quoteTotals } from '@/lib/quotes'
import {
  createDomHarness,
  makeEditorQuote,
  makeQuoteLine,
  productOpt,
  setInputValue,
} from '@/test-utils/commerce-fixtures'

const mocks = vi.hoisted(() => ({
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
  exportPagesAsPdfBundle: vi.fn(async () => ({
    blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    pageCount: 1,
    previewDataUrls: ['data:image/jpeg;base64,/9j/4AAQ='],
  })),
  waitForPageAssets: vi.fn(async () => {}),
  uploadExportedPdf: vi.fn(async () => ({ downloadUrl: null, previewUrl: null })),
  desktopPrintToPdf: null as null | ReturnType<typeof vi.fn>,
}))

vi.mock('../actions', () => ({
  saveQuote: mocks.saveQuote,
  syncQuoteFromPointMap: mocks.syncQuoteFromPointMap,
  setQuoteProjectDefault: vi.fn(async () => ({ ok: true })),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh, replace: mocks.replace }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src?: string; alt?: string }) => (
    <span data-image-src={src} aria-label={alt || undefined} />
  ),
}))
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => vi.fn() }))
vi.mock('@/components/desktop-chrome', () => ({
  useDesktopBridge: () =>
    mocks.desktopPrintToPdf ? { printToPdf: mocks.desktopPrintToPdf } : null,
}))
vi.mock('@/lib/export-pdf', async (orig) => ({
  ...(await orig<typeof import('@/lib/export-pdf')>()),
  exportPagesAsPdfBundle: mocks.exportPagesAsPdfBundle,
  waitForPageAssets: mocks.waitForPageAssets,
}))
vi.mock('@/components/pdf-export-dialog', async (orig) => ({
  ...(await orig<typeof import('@/components/pdf-export-dialog')>()),
  uploadExportedPdf: mocks.uploadExportedPdf,
}))

import {
  buildQuoteDocumentRoomGroups,
  buildQuoteDocumentSystemGroups,
  cleanQuoteDocumentProductName,
  formatQuoteDocQtyNumber,
  safeQuoteDocImageUrl,
} from './quote-document-helpers'
import { QuoteEditor, type ProductOption } from './quote-editor'
import { buildQuoteFloorViews } from './quote-plan-helpers'

const dom = createDomHarness()

async function setTextAreaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    el.focus()
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function clickSegment(container: HTMLElement, text: string) {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>('[role="radio"], button, label'),
  )
  const target = candidates.find((el) => el.textContent?.includes(text))
  expect(target, `expected segment containing "${text}"`).toBeDefined()
  dom.click(target!)
}

function makeSceneFixture() {
  const sheetEls = buildSheetElements({
    index: 0,
    name: '一层平面图',
    fileId: 'sheet-file-886',
    sheetId: 'sh-886',
    width: 1200,
    height: 800,
  })
  const { x: sx, y: sy } = sheetEls[0]!
  const living = buildAreaElements({
    name: '客厅',
    areaType: 'living',
    x: sx + 40,
    y: sy + 40,
    width: 500,
    height: 500,
  })
  const master = buildAreaElements({
    name: '主卧',
    areaType: 'bedroom',
    x: sx + 580,
    y: sy + 40,
    width: 500,
    height: 500,
  })
  const points = [
    ...buildPointElements({
      deviceType: 'switch-2',
      cx: sx + 120,
      cy: sy + 140,
      code: 'K1',
      productId: 'p-sw',
    }),
    ...buildPointElements({
      deviceType: 'downlight',
      cx: sx + 220,
      cy: sy + 200,
      code: 'L1',
      productId: 'p-dl',
    }),
    ...buildPointElements({
      deviceType: 'downlight',
      cx: sx + 320,
      cy: sy + 200,
      code: 'L2',
      productId: 'p-dl',
    }),
    ...buildPointElements({
      deviceType: 'contact-sensor',
      cx: sx + 700,
      cy: sy + 180,
      code: 'S1',
      productId: 'p-door',
    }),
  ]
  return compactScene([...sheetEls, ...living, ...master, ...points], {
    'sheet-file-886': {
      id: 'sheet-file-886',
      dataURL: '/demo-plans/gy-1f-light.png',
      mimeType: 'image/png',
    },
    'mk2-switch-2': markerFile('switch-2'),
    'mk2-downlight': markerFile('downlight'),
    'mk2-contact-sensor': markerFile('contact-sensor'),
  })
}

const prodSw: ProductOption = {
  ...productOpt(
    'p-sw',
    '【官方旗舰店】Aqara 智能墙壁开关 H1（零火版）（支持米家苹果HomeKit远程控制包邮）',
    '',
    'XLSX-CLEAN-012',
    199,
    { deviceType: 'switch-2', image: '/api/media/file/aq-h1.png' },
  ),
  brand: { slug: 'aqara', name: 'Aqara', logo: null },
}

const prodDl: ProductOption = {
  ...productOpt(
    'p-dl',
    'YEELIGHT-SCRAPED-007 易来深防眩筒灯 P20（官方正品现货速发质保三年）',
    '',
    'YEELIGHT-SCRAPED-007',
    99,
    { deviceType: 'downlight', image: '/api/media/file/yl-dl.png' },
  ),
  brand: { slug: 'yeelight', name: 'Yeelight', logo: null },
}

const prodDoor: ProductOption = {
  ...productOpt(
    'p-door',
    '小米 · 小米门窗传感器 2（支持米家小爱同学智能家居联动免打孔）',
    '',
    'XLSX-CLEAN-999',
    49,
    { deviceType: 'contact-sensor', image: null },
  ),
  brand: { slug: 'xiaomi', name: '小米', logo: null },
}

const catalogList: ProductOption[] = [prodSw, prodDl, prodDoor]

const origAnimate = Element.prototype.animate

beforeEach(() => {
  dom.mount()
  // happy-dom 的 Animation.cancel() 会抛出未捕获的 AbortError 拒绝，测试环境 stub 为即时完成动画
  Element.prototype.animate = (() => ({
    cancel: () => {},
    finish: () => {},
    pause: () => {},
    play: () => {},
    finished: Promise.resolve(),
    onfinish: null,
    oncancel: null,
    currentTime: 0,
    playState: 'finished',
  })) as unknown as typeof Element.prototype.animate
  window.localStorage.clear()
  mocks.saveQuote.mockClear()
  mocks.syncQuoteFromPointMap.mockClear()
  mocks.push.mockClear()
  mocks.exportPagesAsPdfBundle.mockClear()
  mocks.waitForPageAssets.mockClear()
  mocks.uploadExportedPdf.mockClear()
  mocks.desktopPrintToPdf = null
})

afterEach(async () => {
  await dom.unmount()
  Element.prototype.animate = origAnimate
  window.localStorage.clear()
})

describe('Issue #886 · 报价单纸面视图清洗与分组纯函数', () => {
  it('cleanQuoteDocumentProductName 彻底清洗内部 SKU、爬虫括号后缀并自动去重品牌前缀', () => {
    expect(
      cleanQuoteDocumentProductName('小米 · 小米门窗传感器 2（官方旗舰店直发包邮支持米家联动）', {
        brand: '小米',
      }),
    ).toBe('小米门窗传感器 2')

    expect(
      cleanQuoteDocumentProductName(
        '【现货速发】Aqara 智能墙壁开关 H1（零火版）（支持HomeKit远程控制）',
        { brand: 'Aqara' },
      ),
    ).toBe('Aqara 智能墙壁开关 H1（零火版）')

    expect(
      cleanQuoteDocumentProductName('YEELIGHT-SCRAPED-007 易来深防眩筒灯 P20', {
        brand: 'Yeelight',
      }),
    ).toBe('易来深防眩筒灯 P20')

    expect(
      cleanQuoteDocumentProductName('XLSX-CLEAN-108 零火双键开关 H1', {
        brand: 'Aqara',
      }),
    ).toBe('Aqara 零火双键开关 H1')

    expect(
      cleanQuoteDocumentProductName('米家零火双键开关 Pro', {
        brand: '小米',
      }),
    ).toBe('米家零火双键开关 Pro')
  })

  it('safeQuoteDocImageUrl 仅放行同源与安全栅格 data URL，阻断跨域图床、反斜杠绕过与控制字符防 PDF 污染', () => {
    expect(safeQuoteDocImageUrl('/api/media/file/aq-h1.png')).toBe('/api/media/file/aq-h1.png')
    expect(safeQuoteDocImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    )
    expect(safeQuoteDocImageUrl('https://img14.360buyimg.com/n1/prod.jpg')).toBeNull()
    expect(safeQuoteDocImageUrl('//cdn.evil.test/x.png')).toBeNull()
    expect(safeQuoteDocImageUrl('/\\evil.com/x.png')).toBeNull()
    expect(safeQuoteDocImageUrl('/api/media/file/a\nb.png')).toBeNull()
    expect(safeQuoteDocImageUrl('/api/media/file/a\u0000b.png')).toBeNull()
    expect(safeQuoteDocImageUrl('data:image/svg+xml,<svg/>')).toBeNull()
  })

  it('浮点件数格式化规避 JS 尾数且历史空 unit 回退产品目录 unit', () => {
    expect(formatQuoteDocQtyNumber(1.1 + 2.2)).toBe('3.3')
    const stripProd: ProductOption = {
      ...prodDl,
      id: 'p-strip-meter',
      deviceType: 'light-strip',
      unit: '米',
    }
    const items = [
      makeQuoteLine({
        key: 'l-s1',
        product: stripProd.id,
        deviceType: 'light-strip',
        name: '易来低压灯带',
        shortName: '',
        sku: 'LS-M',
        unit: '',
        price: 50,
        quantity: 1.1,
      }),
      makeQuoteLine({
        key: 'l-s2',
        product: stripProd.id,
        deviceType: 'light-strip',
        name: '易来低压灯带',
        shortName: '',
        sku: 'LS-M',
        unit: '',
        price: 50,
        quantity: 2.2,
      }),
    ]
    const sysGroups = buildQuoteDocumentSystemGroups({
      floorGroups: [],
      pricedItems: items,
      productById: new Map([[stripProd.id, stripProd]]),
    })
    expect(sysGroups[0]?.badge).toBe('3.3 件')
    expect(sysGroups[0]?.rows[0]?.unit).toBe('米')
  })

  it('按房间与按系统分组小计之和均严格等于整单设备产品小计（含增项）', () => {
    const scene = makeSceneFixture()
    const items = [
      makeQuoteLine({
        key: 'l-sw',
        id: 'r-sw',
        product: prodSw.id,
        deviceType: 'switch-2',
        image: prodSw.image,
        name: prodSw.name,
        shortName: '',
        sku: prodSw.sku,
        unit: '个',
        price: 185,
        quantity: 1,
      }),
      makeQuoteLine({
        key: 'l-dl',
        id: 'r-dl',
        product: prodDl.id,
        deviceType: 'downlight',
        image: prodDl.image,
        name: prodDl.name,
        shortName: '',
        sku: prodDl.sku,
        unit: '个',
        price: 99,
        quantity: 2,
      }),
      makeQuoteLine({
        key: 'l-door',
        id: 'r-door',
        product: prodDoor.id,
        deviceType: 'contact-sensor',
        image: null,
        name: prodDoor.name,
        shortName: '',
        sku: prodDoor.sku,
        unit: '个',
        price: 49,
        quantity: 2, // 1 个在主卧，1 个作为全屋增项
      }),
    ]
    const floors = buildQuoteFloorViews(scene, null, catalogList, items)
    const byId = new Map(catalogList.map((p) => [p.id, p]))
    const expectedProductTotal = quoteTotals(items, [], 0).productTotal // 185 + 198 + 98 = 481

    const roomGroups = buildQuoteDocumentRoomGroups({
      floorGroups: floors,
      pricedItems: items,
      productById: byId,
    })
    const systemGroups = buildQuoteDocumentSystemGroups({
      floorGroups: floors,
      pricedItems: items,
      productById: byId,
    })

    expect(roomGroups.map((g) => g.title)).toEqual(['客厅', '主卧', '全屋增项与补充配置'])
    expect(roomGroups.reduce((s, g) => s + g.subtotal, 0)).toBe(expectedProductTotal)

    expect(systemGroups.map((g) => g.title)).toEqual(['开关', '灯具', '传感器'])
    expect(systemGroups.reduce((s, g) => s + g.subtotal, 0)).toBe(expectedProductTotal)
    expect(systemGroups.find((g) => g.title === '传感器')?.rows[0]?.locationLabel).toBe('主卧')
  })
})

describe('Issue #886 · 报价页「编辑视图 ⇄ 报价单视图」实时切换与原地导出', () => {
  it('修改单价、附加费、优惠与备注后切到报价单视图实时同步，切回编辑视图不丢未保存状态，且零内部 SKU / 零 iframe', async () => {
    const scene = makeSceneFixture()
    const quote = makeEditorQuote({
      id: 'q-886-live',
      title: '110㎡ 全屋智能报价单',
      discount: 0,
      notes: '',
      items: [
        makeQuoteLine({
          key: 'k-sw',
          id: 'r-sw',
          product: prodSw.id,
          deviceType: 'switch-2',
          image: prodSw.image,
          name: prodSw.name,
          shortName: '',
          sku: prodSw.sku,
          unit: '个',
          price: 199,
          quantity: 1,
        }),
        makeQuoteLine({
          key: 'k-dl',
          id: 'r-dl',
          product: prodDl.id,
          deviceType: 'downlight',
          image: prodDl.image,
          name: prodDl.name,
          shortName: '',
          sku: prodDl.sku,
          unit: '个',
          price: 99,
          quantity: 2,
        }),
        makeQuoteLine({
          key: 'k-door',
          id: 'r-door',
          product: prodDoor.id,
          deviceType: 'contact-sensor',
          image: null,
          name: prodDoor.name,
          shortName: '',
          sku: prodDoor.sku,
          unit: '个',
          price: 49,
          quantity: 1,
        }),
      ],
    })

    await dom.render(
      <QuoteEditor
        quote={quote}
        project={{ id: 'proj-886', name: '云境华府 110㎡', customerName: '林先生' }}
        projectScene={scene}
        projectPlatform="米家"
        products={catalogList}
        readOnly={false}
      />,
    )

    // 1) 在编辑视图中修改客厅双开单价 199 → 180、添加安装调试费 500、填优惠 26、填备注（均不保存）
    const swPriceInput = dom.q<HTMLInputElement>(`input[aria-label="客厅 ${prodSw.name} 单价"]`)
    expect(swPriceInput).not.toBeNull()
    await setInputValue(swPriceInput!, '180', { blur: true })

    dom.click(dom.slot('quote-add-fee-button')!)
    const feeAmountInput = dom.q<HTMLInputElement>('input[aria-label="安装调试费 金额"]')!
    await setInputValue(feeAmountInput, '500', { blur: true })

    const discountInput = dom.q<HTMLInputElement>('input[aria-label="优惠金额"]')!
    await setInputValue(discountInput, '26', { blur: true })

    const notesEl = dom.q<HTMLTextAreaElement>('#notes')!
    await setTextAreaValue(notesEl, '报价有效期 30 天，含全屋一次上门调试。')

    // 设备小计 = 180 + 198 + 49 = 427；总计 = 427 + 500 - 26 = 901
    expect(dom.slotText('quote-summary-total')).toBe('¥901.00')

    // 2) 原地切换至「报价单视图」
    clickSegment(dom.slot('quote-view-mode-switch')!, '报价单视图')
    expect(mocks.push).not.toHaveBeenCalled()
    expect(dom.container.querySelector('iframe')).toBeNull()

    const paper = dom.slot('quote-document-paper')!
    expect(paper).not.toBeNull()
    expect(paper.getAttribute('data-export-page')).toBe('flow')
    expect(paper.className).toContain('print:overflow-visible')
    expect(dom.slot('quote-doc-table-wrap')?.className).toContain('print:overflow-visible')
    const firstGroup = paper.querySelector('[data-slot="quote-doc-group"]')!
    expect(firstGroup.className).not.toContain('break-inside-avoid-page')
    expect(firstGroup.querySelector('[data-pdf-keep-next]')?.className).toContain(
      'break-after-avoid',
    )
    expect(firstGroup.querySelector('[data-slot="quote-doc-row"]')?.className).toContain(
      'break-inside-avoid',
    )
    expect(paper.getAttribute('data-group-mode')).toBe('room')
    expect(dom.slotText('quote-doc-title')).toBe('云境华府 110㎡')
    expect(dom.slotText('quote-doc-header-total')).toBe('¥901.00')
    expect(dom.slotText('quote-doc-product-total')).toBe('¥427.00')
    expect(dom.slotText('quote-doc-grand-total')).toBe('¥901.00')
    expect(dom.slotText('quote-doc-notes')).toContain('报价有效期 30 天，含全屋一次上门调试。')
    expect(dom.slotText('quote-doc-fee-row')).toContain('安装调试费')
    expect(dom.slotText('quote-doc-fee-row')).toContain('¥500.00')
    expect(dom.slotText('quote-doc-discount-row')).toContain('-¥26.00')

    // 零内部 SKU / 零爬虫括号后缀 / 品牌去重生效
    const paperText = paper.textContent ?? ''
    expect(paperText).toContain('Aqara 智能墙壁开关 H1（零火版）')
    expect(paperText).toContain('易来深防眩筒灯 P20')
    expect(paperText).toContain('小米门窗传感器 2')
    expect(paperText).not.toContain('小米 · 小米')
    expect(paperText).not.toContain('XLSX-CLEAN')
    expect(paperText).not.toContain('YEELIGHT-SCRAPED')
    expect(paperText).not.toContain('官方旗舰店')
    expect(paperText).not.toContain('现货速发')

    // 按房间分组显示客厅 & 主卧，且带 32x32 产品实图 <img>
    const imgs = Array.from(paper.querySelectorAll<HTMLImageElement>('img'))
    expect(imgs.some((img) => img.getAttribute('src') === '/api/media/file/aq-h1.png')).toBe(true)
    expect(imgs.some((img) => img.getAttribute('src') === '/api/media/file/yl-dl.png')).toBe(true)
    expect(paperText).toContain('客厅')
    expect(paperText).toContain('主卧')

    // 3) 在纸面外切换「按房间」→「按系统」，分组切换准确且总计不变
    clickSegment(dom.slot('quote-doc-group-switch')!, '按系统')
    expect(paper.getAttribute('data-group-mode')).toBe('system')
    const systemGroups = Array.from(paper.querySelectorAll('[data-slot="quote-doc-group"]')).map(
      (el) => el.getAttribute('data-group-key'),
    )
    expect(systemGroups).toEqual(['switch', 'lighting', 'sensor'])
    expect(dom.slotText('quote-doc-grand-total')).toBe('¥901.00')

    // 4) 切回「编辑视图」，未保存编辑状态完整保留
    clickSegment(dom.slot('quote-view-mode-switch')!, '编辑视图')
    expect(dom.slot('quote-document-paper')).toBeNull()
    expect(dom.slotText('quote-summary-total')).toBe('¥901.00')
    expect(dom.container.textContent).toContain('未保存修改')
    expect(dom.q<HTMLTextAreaElement>('#notes')?.value).toBe(
      '报价有效期 30 天，含全屋一次上门调试。',
    )
  })

  it('报价单视图下点击「导出 PDF」直接原地导出（网页走 exportPagesAsPdfBundle，桌面端走 printToPdf），不跳转 /print/quotes', async () => {
    const quote = makeEditorQuote({
      id: 'q-886-export',
      title: '测试导出报价单',
      items: [
        makeQuoteLine({
          key: 'k-sw',
          product: prodSw.id,
          deviceType: 'switch-2',
          name: prodSw.name,
          shortName: '',
          sku: prodSw.sku,
          price: 199,
          quantity: 1,
        }),
      ],
    })

    await dom.render(
      <QuoteEditor
        quote={quote}
        project={{ id: 'proj-886', name: '云境华府', customerName: '' }}
        products={catalogList}
        readOnly={false}
        initialViewMode="document"
      />,
    )

    // 网页端原地导出 PDF
    const exportBtn = dom.slot<HTMLButtonElement>('quote-doc-export-pdf-button')!
    expect(exportBtn).not.toBeNull()
    await dom.clickAsync(exportBtn, 3)

    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.exportPagesAsPdfBundle).toHaveBeenCalledTimes(1)
    expect(mocks.exportPagesAsPdfBundle).toHaveBeenCalledWith(
      [dom.slot('quote-document-paper')],
      '云境华府-报价单',
    )

    // 桌面端原生矢量 printToPdf（纵向 A4）
    const printToPdf = vi.fn(async () => ({ ok: true }))
    mocks.desktopPrintToPdf = printToPdf
    await dom.render(
      <QuoteEditor
        quote={quote}
        project={{ id: 'proj-886', name: '云境华府', customerName: '' }}
        products={catalogList}
        readOnly={false}
        initialViewMode="document"
      />,
    )
    await dom.clickAsync(dom.slot<HTMLButtonElement>('quote-doc-export-pdf-button')!, 2)
    expect(printToPdf).toHaveBeenCalledWith({
      fileName: '云境华府-报价单.pdf',
      landscape: false,
      printBackground: true,
    })
  })
})
