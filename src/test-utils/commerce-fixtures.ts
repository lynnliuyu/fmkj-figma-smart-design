import type * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { expect } from 'vitest'

import type { QuoteEditor } from '@/app/(frontend)/(workspace)/projects/[id]/quotes/[quoteId]/quote-editor'
import type {
  ProductOption,
  QuoteEditorLine,
} from '@/app/(frontend)/(workspace)/projects/[id]/quotes/[quoteId]/quote-items-table'
import type {
  FloorplanPreviewSummary,
  Twin3dWorkspace,
} from '@/app/(frontend)/(workspace)/projects/[id]/twin-3d/twin-3d-workspace'
import type { CatalogProduct, CompanyInfo } from '@/lib/cached-data'
import type {
  LandingShowcase,
  ShowcaseArea,
  ShowcaseLine,
  ShowcasePoint,
  ShowcaseQuote,
  ShowcaseSheet,
} from '@/lib/landing-showcase'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { rectPoly, wallSpec } from '@/test-utils/twin3d-fixtures'

export const DEFAULT_LONG_PRODUCT_NAME =
  '易来智能LED嵌入式防眩筒灯射灯窄边框过道灯深杯无主灯 T3智能筒灯2.0'
export const DEFAULT_SHORT_PRODUCT_NAME = '易来 T3 筒灯'

export function expectText(
  text: string | null | undefined,
  present: readonly string[] = [],
  absent: readonly string[] = [],
) {
  for (const s of present) expect(text).toContain(s)
  for (const s of absent) expect(text).not.toContain(s)
}

export function expectSlots(
  root: ParentNode,
  present: readonly string[] = [],
  absent: readonly string[] = [],
  prefix = '',
) {
  for (const s of present) expect(root.querySelector(`${prefix}[data-slot="${s}"]`)).not.toBeNull()
  for (const s of absent) expect(root.querySelector(`${prefix}[data-slot="${s}"]`)).toBeNull()
}

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const makeStubAnimation = () =>
  ({
    cancel() {},
    finish() {},
    pause() {},
    play() {},
    finished: Promise.resolve(),
  }) as unknown as Animation

export const flushMicrotasks = (turns = 2) =>
  act(async () => {
    for (let i = 0; i < turns; i++) await Promise.resolve()
  })

export async function setInputValue(
  input: HTMLInputElement,
  value: string,
  opts: { blur?: boolean } = {},
) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    input.focus()
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  if (opts.blur) await act(async () => input.blur())
}

export const bodySlot = <T extends Element = HTMLElement>(name: string, inOpenDialog = false) =>
  document.body.querySelector<T>(`${inOpenDialog ? 'dialog[open] ' : ''}[data-slot="${name}"]`)

export function createDomHarness() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  let container!: HTMLDivElement
  let root!: Root
  const click = (el: HTMLElement | null | undefined) => act(() => el?.click())
  const unmountSync = () => {
    act(() => root.unmount())
    container.remove()
  }
  return {
    get container() {
      return container
    },
    mount() {
      container = document.createElement('div')
      document.body.appendChild(container)
      root = createRoot(container)
    },
    remount() {
      act(() => root.unmount())
      root = createRoot(container)
    },
    render: (ui: React.ReactElement, flush = 3) =>
      act(async () => {
        root.render(ui)
        for (let i = 0; i < flush; i++) await Promise.resolve()
      }),
    renderSync: (ui: React.ReactElement) => act(() => root.render(ui)),
    unmount: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
    unmountSync,
    q: <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel),
    slot: <T extends Element = HTMLElement>(name: string) =>
      container.querySelector<T>(`[data-slot="${name}"]`),
    slotText: (name: string) => container.querySelector(`[data-slot="${name}"]`)?.textContent,
    click,
    clickSlot: (name: string) => click(container.querySelector(`[data-slot="${name}"]`)),
    clickAsync: (el: HTMLElement | null | undefined, flush = 2) =>
      act(async () => {
        el?.click()
        for (let i = 0; i < flush; i++) await Promise.resolve()
      }),
  }
}

export const makeCompanyInfo = (over: Partial<CompanyInfo> = {}): CompanyInfo => ({
  name: '繁梦空间',
  slogan: '全屋智能方案 · 设计 · 安装 · 售后',
  phone: '18874232381',
  email: 'hi@fmkj.top',
  address: '杭州市滨江区',
  qrCaption: '扫码添加微信',
  quoteNotes: null,
  contractTerms: null,
  printProductImages: true,
  documentDefaults: {},
  disabledPlugins: [],
  logo: null,
  qrCode: null,
  ...over,
})

const BASE_CATALOG: CatalogProduct = {
  id: 'prod-1',
  name: '智能开关（双键）',
  shortName: '双键开关',
  sku: 'SW-2',
  price: 199,
  marketPrice: null,
  priceCheckedAt: null,
  unit: '只',
  stock: null,
  description: null,
  platforms: ['米家'],
  status: 'active',
  deviceType: 'switch-2',
  jdPriceSyncedAt: null,
  hasJdLink: false,
  tags: [],
  updatedAt: '2026-01-01',
  brand: null,
  category: null,
  image: null,
}

export const makeCatalogProduct = (over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  ...BASE_CATALOG,
  ...over,
})

export const catalogItem = (
  id: string,
  name: string,
  sku: string,
  price: number,
  over: Partial<CatalogProduct> = {},
): CatalogProduct => ({ ...BASE_CATALOG, id, name, sku, price, ...over })

const BASE_OPT: ProductOption = {
  id: 'prod-1',
  name: DEFAULT_LONG_PRODUCT_NAME,
  shortName: DEFAULT_SHORT_PRODUCT_NAME,
  sku: 'YL-T3',
  unit: '个',
  price: 129,
  status: 'active',
  deviceType: 'downlight',
  brand: null,
  platforms: [],
  image: null,
}

export const makeProductOption = (over: Partial<ProductOption> = {}): ProductOption => ({
  ...BASE_OPT,
  ...over,
})

export const productOpt = (
  id: string,
  name: string,
  shortName: string,
  sku: string,
  price: number,
  over: Partial<ProductOption> = {},
): ProductOption => ({ ...BASE_OPT, id, name, shortName, sku, price, ...over })

export const makeQuoteLine = (over: Partial<QuoteEditorLine> = {}): QuoteEditorLine => ({
  key: 'line-1',
  id: 'row-1',
  product: 'prod-1',
  deviceType: 'downlight',
  image: null,
  name: DEFAULT_LONG_PRODUCT_NAME,
  shortName: DEFAULT_SHORT_PRODUCT_NAME,
  sku: 'YL-T3',
  unit: '个',
  price: 129,
  quantity: 2,
  ...over,
})

export type EditorQuoteFixture = React.ComponentProps<typeof QuoteEditor>['quote']

export const makeEditorQuote = (over: Partial<EditorQuoteFixture> = {}): EditorQuoteFixture => ({
  id: 'q-1',
  title: '客厅报价',
  status: 'draft',
  discount: 0,
  notes: '',
  items: [],
  fees: [],
  ...over,
})

type PtArgs = [string, string, string, number, number, string | null, (string | null)?]
export const showcasePt = (
  ...[id, type, code, rx, ry, room, productId]: PtArgs
): ShowcasePoint => ({
  id,
  type,
  code,
  rx,
  ry,
  room,
  ...(productId !== undefined ? { productId } : {}),
})

type AreaArgs = [string, string, number, number, number, number]
export const showcaseArea = (...[id, name, x0, y0, x1, y1]: AreaArgs): ShowcaseArea => ({
  id,
  name,
  x0,
  y0,
  x1,
  y1,
})

export const showcaseLine = (
  type: string,
  name: string,
  sku: string,
  price: number,
  over: Partial<ShowcaseLine> = {},
): ShowcaseLine => ({ type, name, sku, price, unit: '个', qty: 1, image: null, ...over })

const makeShowcaseSheet = (over: Partial<ShowcaseSheet> = {}): ShowcaseSheet => ({
  id: 'sh-1',
  name: '一层',
  floor: '一层',
  url: '/demo-plans/gy-1f-light.png',
  points: [],
  areas: [],
  ...over,
})

export const makeShowcaseQuote = (over: Partial<ShowcaseQuote> = {}): ShowcaseQuote => ({
  title: '西班牙泳池别墅 智能家居报价',
  status: 'draft',
  isFinalized: false,
  lines: [
    showcaseLine('switch-2', '领普墙壁开关 双开', 'LINP-S2', 128, { qty: 2, brandName: '领普' }),
    showcaseLine('ev-charger', '智能家充桩 7kW', 'EV-7KW', 2999, { unit: '台', brandName: '米家' }),
  ],
  fees: [{ name: '安装调试费', amount: 800 }],
  discount: 200,
  productTotal: 3255,
  total: 3855,
  quoteCount: 1,
  ...over,
})

export const makeLandingShowcase = (over: Partial<LandingShowcase> = {}): LandingShowcase => ({
  isDemo: false,
  project: {
    name: '西班牙泳池别墅-客户全流程实测',
    customer: '陈先生',
    community: '海湾独栋',
    address: '滨海路 88 号',
    platform: '米家',
  },
  sheets: [
    makeShowcaseSheet({
      name: '一层平面图',
      points: [
        showcasePt('p-1', 'switch-2', 'K1', 0.3, 0.4, '客厅'),
        showcasePt('p-2', 'ev-charger', 'EV1', 0.7, 0.2, '车库'),
        showcasePt('p-3', 'garage-door-ctrl', 'Q1', 0.75, 0.25, '车库'),
      ],
      areas: [
        showcaseArea('a-1', '客厅', 0.1, 0.1, 0.5, 0.5),
        showcaseArea('a-2', '车库', 0.6, 0.1, 0.9, 0.5),
      ],
    }),
  ],
  pointCount: 3,
  roomCount: 2,
  quote: makeShowcaseQuote(),
  library: { products: 728, brands: 27 },
  ...over,
})

export function makeSingleFloorShowcase(opts: {
  title: string
  sheet?: Partial<ShowcaseSheet>
  points: ShowcasePoint[]
  areas?: ShowcaseArea[]
  lines: ShowcaseLine[]
  pendingPriceLines?: ShowcaseQuote['pendingPriceLines']
  roomCount?: number
  over?: Partial<LandingShowcase>
}): LandingShowcase {
  const productTotal = opts.lines.reduce((s, l) => s + l.price * l.qty, 0)
  return makeLandingShowcase({
    sheets: [makeShowcaseSheet({ points: opts.points, areas: opts.areas ?? [], ...opts.sheet })],
    pointCount: opts.points.length,
    roomCount: opts.roomCount ?? (opts.areas?.length || 1),
    quote: makeShowcaseQuote({
      title: opts.title,
      lines: opts.lines,
      ...(opts.pendingPriceLines ? { pendingPriceLines: opts.pendingPriceLines } : {}),
      fees: [],
      discount: 0,
      productTotal,
      total: productTotal,
    }),
    ...opts.over,
  })
}

export const makeTwinPayload = (
  sheetId = 'sh-1',
  over: Partial<EeveeProjectTwinPayload> = {},
): EeveeProjectTwinPayload => ({
  projectId: 'proj-villa-1',
  projectName: '西班牙泳池别墅-客户全流程实测',
  sheet: {
    id: sheetId,
    name: sheetId === 'sh-2' ? '二层平面图' : '一层平面图',
    width: 1200,
    height: 800,
  },
  areas: [],
  points: [],
  shell: { walls: [], openings: [] },
  ...over,
})

export const makeSampleTwinShellPayload = (
  over: Partial<EeveeProjectTwinPayload> = {},
): EeveeProjectTwinPayload => ({
  projectId: 'proj-1',
  projectName: '汤臣一品 1201',
  areas: [{ id: 'a1', name: '客厅', areaType: 'living', x: 0, y: 0, width: 600, height: 400 }],
  points: [],
  shell: {
    walls: [
      wallSpec('W1', 0, 0, 6000, 0),
      wallSpec('W2', 6000, 0, 6000, 4000),
      wallSpec('W3', 6000, 4000, 0, 4000),
    ],
    openings: [],
    rooms: [{ id: 'a1', name: '客厅', type: 'living', polygon: rectPoly(0, 0, 6000, 4000) }],
  },
  ...over,
})

export const makeSheetPreview = (
  over: Partial<FloorplanPreviewSummary> = {},
): FloorplanPreviewSummary => ({
  hasSheet: true,
  isStandardized: true,
  sheetId: 'sh-1',
  sheetName: '一层户型图',
  imageUrl: '/demo-plans/gy-1f-light.png',
  areaCount: 5,
  pointCount: 12,
  areaNames: ['客厅', '主卧'],
  ...over,
})

export const makeTwin3dWorkspaceProps = (
  over: Partial<React.ComponentProps<typeof Twin3dWorkspace>> = {},
): React.ComponentProps<typeof Twin3dWorkspace> => ({
  projectId: 'proj-1',
  projectName: '汤臣一品 1201',
  readOnly: false,
  archived: false,
  pluginEnabled: true,
  initialPayload: null,
  sheetPreview: makeSheetPreview(),
  generateCost: 30,
  standardizeCost: 2,
  initialCredits: 200,
  ...over,
})

export const makeContractInput = (over: Record<string, unknown> = {}) => ({
  number: 'HT20261030-01',
  quoteId: 'q-1',
  amount: 10000,
  customerName: '张三',
  customerPhone: '',
  address: '',
  durationDays: 15,
  warrantyMonths: 12,
  terms: '',
  payments: [
    { name: '首付款', percent: 50, received: false },
    { name: '尾款', percent: 50, received: false },
  ],
  ...over,
})
