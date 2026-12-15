// @vitest-environment happy-dom
import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MINIMAL_STYLE } from '@/documents/minimal'
import {
  catalogItem,
  createDomHarness,
  expectText,
  makeCompanyInfo,
} from '@/test-utils/commerce-fixtures'
import { buildBoardSceneFixture } from '@/test-utils/twin3d-fixtures'

const printMocks = vi.hoisted(() => ({
  user: { id: 'u-1', name: '测试设计师', phone: '13800138000' },
  quote: null as Record<string, unknown> | null,
  catalog: [] as Array<Record<string, unknown>>,
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`)
  },
}))
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src?: string; alt?: string }) => (
    <span data-image-src={src} aria-label={alt || undefined} />
  ),
}))
vi.mock('@/components/print-toolbar', () => ({
  PrintToolbar: ({ back }: { back?: { href: string; label: string } }) => (
    <div data-testid="print-toolbar">{back ? <a href={back.href}>{back.label}</a> : null}</div>
  ),
}))
vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => printMocks.user) },
}))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(async () => printMocks.catalog),
  resolveMediaUrl: () => null,
}))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection }: { collection: string }) =>
      collection === 'quotes' ? printMocks.quote : collection === 'users' ? printMocks.user : null,
    ),
    find: vi.fn(async () => ({ docs: [] })),
  })),
}))
vi.mock('@/documents/registry', () => ({
  docToolbarGroups: () => [],
  resolveDocSetup: vi.fn(async (_kind: string, opts: { layout?: string }) => ({
    layout: opts.layout ?? 'standard',
    layouts: [
      ['standard', '标准版'],
      ['compact', '精简版'],
      ['system', '按系统'],
      ['budget', '预算概览'],
      ['detailed', '图文版'],
      ['area', '分区版'],
    ].map(([value, label]) => ({ value, label })),
    style: MINIMAL_STYLE,
    styles: [],
    company: makeCompanyInfo({
      slogan: null,
      phone: null,
      email: null,
      address: null,
      qrCaption: null,
      printProductImages: false,
    }),
  })),
}))

import PrintQuotePage from './page'

const dom = createDomHarness()
const PROD_PAID = catalogItem('prod-paid', '易来 T3 智能筒灯', 'YL-T3', 129, {
  marketPrice: 129,
  unit: '个',
  deviceType: 'downlight',
})
const PROD_GIFT = catalogItem('prod-gift', '配套智能遥控器', 'RC-01', 89, {
  marketPrice: 89,
  unit: '个',
})
const PROD_PENDING = catalogItem('prod-pending', '领普智能开关 T2', 'LINPTECH-OFFICIAL-T2', 0, {
  unit: '个',
})

const qRow = (id: string, p: typeof PROD_PAID, price: number, quantity: number) => ({
  id,
  product: p.id,
  deviceType: p.deviceType,
  name: p.name,
  sku: p.sku,
  unit: p.unit,
  price,
  quantity,
})
const PAID_ROW = qRow('r-paid', PROD_PAID, 129, 2)

async function renderPrintQuote(
  layout: string,
  over: Record<string, unknown> = {},
  projectOver: Record<string, unknown> = {},
) {
  printMocks.quote = {
    id: 'q-print-1',
    title: '全屋智能方案报价',
    updatedAt: '2026-12-11T08:00:00.000Z',
    productTotal: 258,
    feeTotal: 0,
    discount: 0,
    total: 258,
    notes: '',
    fees: [],
    items: [],
    ...over,
    project: {
      id: 'p-1',
      name: '滨江豪庭',
      customerName: '林先生',
      owner: 'u-1',
      pointMap: null,
      defaultProducts: null,
      ...projectOver,
    },
  }
  const element = await PrintQuotePage({
    params: Promise.resolve({ id: String(printMocks.quote.id) }),
    searchParams: Promise.resolve({ layout }),
  })
  await dom.render(element, 0)
}

beforeEach(() => {
  dom.mount()
  printMocks.catalog = [PROD_PAID, PROD_GIFT, PROD_PENDING]
})

afterEach(() => dom.unmount())

describe('PrintQuotePage 6 种版式：待查价在售商品禁印 ¥0.00，正价赠品与手填正价均正常', () => {
  it.each(['standard', 'compact', 'system', 'budget', 'detailed', 'area'])(
    '版式 %s：待查价商品归入「待定价」区不印 ¥0.00，正价 0 元赠品保留，已定价合计排除待定价项',
    async (layout) => {
      await renderPrintQuote(layout, {
        items: [PAID_ROW, qRow('r-gift', PROD_GIFT, 0, 1), qRow('r-pending', PROD_PENDING, 0, 3)],
      })

      const pendingSection = dom.q('section[aria-label="待定价"]')
      expect(pendingSection).not.toBeNull()
      expectText(
        pendingSection?.textContent,
        ['领普智能开关 T2', 'LINPTECH-OFFICIAL-T2', '3个'],
        ['¥0.00'],
      )

      const bodyWithoutPending = (dom.container.textContent ?? '').replace(
        pendingSection?.textContent ?? '',
        '',
      )
      expect(bodyWithoutPending).not.toContain('LINPTECH-OFFICIAL-T2')
      expectText(dom.container.textContent, ['已定价合计', '¥258.00'])
      if (layout !== 'budget') expect(bodyWithoutPending).toContain('配套智能遥控器')
    },
  )

  it('待查价商品手工输入有效正价（199）后正常计入打印报价单与合计', async () => {
    await renderPrintQuote('standard', {
      id: 'q-print-2',
      title: '已手工补价报价',
      productTotal: 656,
      total: 656,
      items: [PAID_ROW, qRow('r-pending-priced', PROD_PENDING, 199, 2)],
    })
    expect(dom.q('section[aria-label="待定价"]')).toBeNull()
    expectText(dom.container.textContent, ['领普智能开关 T2', '¥199.00', '¥398.00', '¥656.00'])
  })

  it('P1-4 (#475)：打印报价单左上角返回「返回报价」指向报价详情页，且楼层名与图纸名相同时绝不重复拼接两次', async () => {
    const pointMap = buildBoardSceneFixture({
      sheetName: 'source-villa-electrical',
      imageUrl: '/demo-plans/gy-1f-light.png',
      areas: [{ x: 100, y: 100, w: 400, h: 300, type: 'living', name: '客厅' }],
      points: [
        {
          symbolId: 'downlight',
          x: 200,
          y: 200,
          data: { productId: 'prod-paid', pointCode: 'L1' },
        },
      ],
    })
    await renderPrintQuote(
      'area',
      {
        id: 'q-print-3',
        title: '西班牙泳池别墅 智能家居报价',
        status: 'draft',
        updatedAt: '2026-12-12T01:14:00.000Z',
        items: [PAID_ROW],
      },
      { id: 'p-villa', name: '西班牙泳池别墅', customerName: '陈先生', pointMap },
    )

    const backLink = dom.q<HTMLAnchorElement>('[data-testid="print-toolbar"] a')
    expectText(backLink?.textContent, ['返回报价'], ['返回归档'])
    expect(backLink?.getAttribute('href')).toBe('/projects/p-villa/quotes/q-print-3')

    const text = dom.container.textContent ?? ''
    expectText(
      text,
      [],
      [
        'source-villa-electricalsource-villa-electrical',
        'source-villa-electrical · source-villa-electrical',
      ],
    )
    expect(text).not.toMatch(/source-villa-electrical\s+source-villa-electrical/)
  })

  it.each(['standard', 'budget'])(
    'P1-5 (#475) 版式 %s：空白草稿报价打印页总额显示「—」而非 ¥0.00',
    async (layout) => {
      await renderPrintQuote(
        layout,
        {
          id: 'q-print-empty',
          title: '空白草稿报价',
          status: 'draft',
          updatedAt: '2026-12-12T01:00:00.000Z',
          productTotal: 0,
          total: 0,
        },
        { id: 'p-empty', name: '空户型项目', customerName: '林女士' },
      )
      expectText(dom.container.textContent, ['—'], ['¥0.00', '零元整'])
    },
  )
})
