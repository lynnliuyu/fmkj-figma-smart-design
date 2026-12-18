import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  compactScene,
  markerFile,
} from '@/lib/point-scene'

const listMocks = vi.hoisted(() => ({
  user: { id: 'u-1', name: '测试设计师' },
  quotesFindArgs: null as Record<string, unknown> | null,
  quotesDocs: [] as Array<Record<string, unknown>>,
  projectPointMap: null as unknown,
  finalQuote: null as string | null,
  catalog: [] as Array<Record<string, unknown>>,
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement('a', { href, ...rest }, children),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => listMocks.user) },
}))

vi.mock('@/lib/services/client-feedback-service', () => ({
  loadProjectFeedback: vi.fn(async () => []),
}))

vi.mock('./quote-controls', () => ({
  DeleteQuoteButton: () => null,
  GenerateQuoteForm: () => null,
}))

vi.mock('./set-final-button', () => ({
  SetFinalQuoteButton: () => null,
}))

vi.mock('./client-feedback-list', () => ({
  ClientFeedbackList: () => null,
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(async () => listMocks.catalog),
}))

vi.mock('./quote-point-drift-banner', () => ({
  QuotePointDriftBanner: ({
    report,
    readOnly,
  }: {
    report: { pointCount: number; quoteDeviceCount: number; diffCount: number; needsSync: boolean }
    readOnly?: boolean
  }) =>
    React.createElement(
      'aside',
      {
        'data-slot': 'quote-point-drift-banner',
        'data-readonly': readOnly ? 'true' : 'false',
      },
      `2D 点位 ${report.pointCount} 个 · 报价单 ${report.quoteDeviceCount} 个（差 ${report.diffCount} 个）${report.needsSync && !readOnly ? ' · 一键同步点位' : ''}`,
    ),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection, id }: { collection: string; id?: string }) => {
      if (collection === 'projects') {
        return {
          id: 'p-quotes-list',
          name: '报价列表实测项目',
          owner: 'u-1',
          collaborators: [],
          status: 'active',
          pointCount: 4,
          updatedAt: '2026-12-12T03:00:00.000Z',
          finalQuote: listMocks.finalQuote,
          ...(listMocks.projectPointMap ? { pointMap: listMocks.projectPointMap } : {}),
        }
      }
      if (collection === 'quotes' && id) {
        return listMocks.quotesDocs.find((d) => String(d.id) === String(id)) ?? null
      }
      return null
    }),
    find: vi.fn(async (args: Record<string, unknown>) => {
      if (args.collection === 'quotes') {
        listMocks.quotesFindArgs = args
        // 模拟 Payload select 投影：只返回查询显式请求的字段，确保缺选字段时测试必败
        const select = (args.select ?? {}) as Record<string, unknown>
        const docs = listMocks.quotesDocs.map((doc) => {
          const projected: Record<string, unknown> = { id: doc.id }
          for (const key of Object.keys(select)) {
            if (select[key]) projected[key] = doc[key]
          }
          return projected
        })
        return { docs }
      }
      return { docs: [] }
    }),
  })),
}))

import ProjectQuotesPage from './page'

beforeEach(() => {
  listMocks.quotesFindArgs = null
  listMocks.projectPointMap = null
  listMocks.finalQuote = null
  listMocks.catalog = []
  listMocks.quotesDocs = [
    {
      id: 'q-blank',
      title: '空白草稿',
      status: 'draft',
      total: 0,
      productTotal: 0,
      feeTotal: 0,
      discount: 0,
      items: [],
      fees: [],
      updatedAt: '2026-12-12T03:04:00.000Z',
    },
    {
      id: 'q-product',
      title: '商品草稿',
      status: 'draft',
      total: 246.9,
      productTotal: 246.9,
      feeTotal: 0,
      discount: 0,
      items: [{ id: 'item-1' }],
      fees: [],
      updatedAt: '2026-12-12T03:03:00.000Z',
    },
    {
      id: 'q-fee',
      title: '仅费用草稿',
      status: 'draft',
      total: 68.5,
      productTotal: 0,
      feeTotal: 68.5,
      discount: 0,
      items: [],
      fees: [{ id: 'fee-1' }],
      updatedAt: '2026-12-12T03:02:00.000Z',
    },
    {
      id: 'q-gift',
      title: '#445 零元赠品草稿',
      status: 'draft',
      total: 0,
      productTotal: 0,
      feeTotal: 0,
      discount: 0,
      items: [{ id: 'gift-1' }],
      fees: [],
      updatedAt: '2026-12-12T03:01:00.000Z',
    },
  ]
})

describe('ProjectQuotesPage (/projects/[id]/quotes) 报价列表金额展示 (#475 r3)', () => {
  it('同屏正确区分空白草稿（—）、商品草稿（¥246.90）、仅费用草稿（¥68.50）与 #445 零元赠品非空草稿（¥0.00）', async () => {
    const element = await ProjectQuotesPage({
      params: Promise.resolve({ id: 'p-quotes-list' }),
      searchParams: Promise.resolve({}),
    })
    const html = renderToStaticMarkup(element)

    // 确认 getProjectDeals 投影查询显式选出了 items/fees/discount 轻量字段
    expect(listMocks.quotesFindArgs?.select).toMatchObject({
      title: true,
      status: true,
      total: true,
      discount: true,
      items: { id: true },
      fees: { id: true },
    })

    // 逐行核对每份报价对应的金额文案
    const rows = html.match(/<li[\s\S]*?<\/li>/g) ?? []
    expect(rows).toHaveLength(4)

    const blankRow = rows.find((r) => r.includes('空白草稿'))!
    const productRow = rows.find((r) => r.includes('商品草稿'))!
    const feeRow = rows.find((r) => r.includes('仅费用草稿'))!
    const giftRow = rows.find((r) => r.includes('#445 零元赠品草稿'))!

    expect(blankRow).toContain('>—<')
    expect(blankRow).not.toContain('¥0.00')

    expect(productRow).toContain('¥246.90')
    expect(productRow).not.toContain('>—<')

    expect(feeRow).toContain('¥68.50')
    expect(feeRow).not.toContain('>—<')

    expect(giftRow).toContain('¥0.00')
    expect(giftRow).not.toContain('>—<')
  })

  it('Issue #755：当项目 2D 点位图与主报价设备总数存在真实差额时，列表页顶部展示差额提醒与一键同步入口；同步一致后自动消失', async () => {
    const sheet = buildSheetElements({
      index: 0,
      name: '一层',
      fileId: 'sh-f1',
      sheetId: 'sh-1',
      width: 1200,
      height: 800,
    })
    const sx = sheet[0]!.x
    const sy = sheet[0]!.y
    const area = buildAreaElements({
      name: '客厅',
      areaType: 'living',
      x: sx + 80,
      y: sy + 80,
      width: 600,
      height: 400,
    })
    const points = [
      ...Array.from({ length: 6 }, (_, i) =>
        buildPointElements({
          deviceType: 'downlight',
          cx: sx + 120 + i * 50,
          cy: sy + 180,
          code: `L${i + 1}`,
          productId: 'prod-dl',
        }),
      ).flat(),
      ...Array.from({ length: 4 }, (_, i) =>
        buildPointElements({
          deviceType: 'switch-2',
          cx: sx + 120 + i * 50,
          cy: sy + 280,
          code: `K${i + 1}`,
          productId: 'prod-sw2',
        }),
      ).flat(),
    ]
    listMocks.projectPointMap = compactScene([...sheet, ...area, ...points], {
      'sh-f1': { id: 'sh-f1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
      'mk2-downlight': markerFile('downlight'),
      'mk2-switch-2': markerFile('switch-2'),
    })
    listMocks.catalog = [
      {
        id: 'prod-dl',
        name: '易来深防眩筒灯',
        sku: 'DL-1',
        price: 129,
        status: 'active',
        deviceType: 'downlight',
        platforms: ['米家'],
        brand: { name: '易来' },
        image: null,
      },
      {
        id: 'prod-sw2',
        name: '领普双开开关',
        sku: 'SW-2',
        price: 169,
        status: 'active',
        deviceType: 'switch-2',
        platforms: ['米家'],
        brand: { name: '领普' },
        image: null,
      },
    ]

    // 1. 报价单少算 4 个设备（2D 10 个 vs 报价 6 个）→ 顶部展示醒目提示条与一键同步按钮 + 列表行差额标签
    listMocks.quotesDocs = [
      {
        id: 'q-drift',
        title: '全屋智能家居报价',
        status: 'draft',
        total: 1000,
        productTotal: 1000,
        feeTotal: 0,
        discount: 0,
        items: [
          { id: 'i-1', product: 'prod-dl', deviceType: 'downlight', name: '筒灯', quantity: 4 },
          { id: 'i-2', product: 'prod-sw2', deviceType: 'switch-2', name: '双开', quantity: 2 },
        ],
        fees: [],
        updatedAt: '2026-12-18T03:00:00.000Z',
      },
    ]
    const driftedHtml = renderToStaticMarkup(
      await ProjectQuotesPage({
        params: Promise.resolve({ id: 'p-quotes-list' }),
        searchParams: Promise.resolve({}),
      }),
    )
    expect(driftedHtml).toContain('data-slot="quote-point-drift-banner"')
    expect(driftedHtml).toContain('2D 点位 10 个 · 报价单 6 个（差 4 个）')
    expect(driftedHtml).toContain('一键同步点位')
    expect(driftedHtml).toContain('与点位图差 4 个')

    // 2. 同步完成后（报价单补齐为 10 个）→ 提示条与差额标签自动消失
    listMocks.quotesDocs = [
      {
        id: 'q-synced',
        title: '全屋智能家居报价',
        status: 'draft',
        total: 1450,
        productTotal: 1450,
        feeTotal: 0,
        discount: 0,
        items: [
          { id: 'i-1', product: 'prod-dl', deviceType: 'downlight', name: '筒灯', quantity: 6 },
          { id: 'i-2', product: 'prod-sw2', deviceType: 'switch-2', name: '双开', quantity: 4 },
        ],
        fees: [],
        updatedAt: '2026-12-18T03:05:00.000Z',
      },
    ]
    const syncedHtml = renderToStaticMarkup(
      await ProjectQuotesPage({
        params: Promise.resolve({ id: 'p-quotes-list' }),
        searchParams: Promise.resolve({}),
      }),
    )
    expect(syncedHtml).not.toContain('data-slot="quote-point-drift-banner"')
    expect(syncedHtml).not.toContain('与点位图差')
    expect(syncedHtml).toContain('共 10 件')
  })

  it('Issue #760：项目存在超过 10 份报价且定稿报价位于第 12 位时，仍保底纳入 finalId 差异检查并在顶部呈现提醒条', async () => {
    const sheet = buildSheetElements({
      index: 0,
      name: '一层',
      fileId: 'sh-f1',
      sheetId: 'sh-1',
      width: 1200,
      height: 800,
    })
    const sx = sheet[0]!.x
    const sy = sheet[0]!.y
    const points = Array.from({ length: 6 }, (_, i) =>
      buildPointElements({
        deviceType: 'downlight',
        cx: sx + 120 + i * 50,
        cy: sy + 180,
        code: `L${i + 1}`,
        productId: 'prod-dl',
      }),
    ).flat()
    listMocks.projectPointMap = compactScene([...sheet, ...points], {
      'sh-f1': { id: 'sh-f1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
      'mk2-downlight': markerFile('downlight'),
    })
    listMocks.catalog = [
      {
        id: 'prod-dl',
        name: '易来深防眩筒灯',
        sku: 'DL-1',
        price: 129,
        status: 'active',
        deviceType: 'downlight',
        platforms: ['米家'],
        brand: { name: '易来' },
        image: null,
      },
    ]

    // 前 11 份均为已对齐的草稿，第 12 份（索引 11，超出前 10 切片）为手动定稿且少算 3 个筒灯
    listMocks.finalQuote = 'q-12-final'
    listMocks.quotesDocs = [
      ...Array.from({ length: 11 }, (_, idx) => ({
        id: `q-${idx + 1}`,
        title: `草稿报价 ${idx + 1}`,
        status: 'draft',
        total: 774,
        productTotal: 774,
        feeTotal: 0,
        discount: 0,
        items: [
          {
            id: `i-${idx}`,
            product: 'prod-dl',
            deviceType: 'downlight',
            name: '筒灯',
            quantity: 6,
          },
        ],
        fees: [],
        updatedAt: `2026-12-18T03:${String(20 - idx).padStart(2, '0')}:00.000Z`,
      })),
      {
        id: 'q-12-final',
        title: '定稿主报价',
        status: 'sent',
        total: 387,
        productTotal: 387,
        feeTotal: 0,
        discount: 0,
        items: [
          { id: 'i-final', product: 'prod-dl', deviceType: 'downlight', name: '筒灯', quantity: 3 },
        ],
        fees: [],
        updatedAt: '2026-12-18T02:00:00.000Z',
      },
    ]

    const html = renderToStaticMarkup(
      await ProjectQuotesPage({
        params: Promise.resolve({ id: 'p-quotes-list' }),
        searchParams: Promise.resolve({}),
      }),
    )
    expect(html).toContain('data-slot="quote-point-drift-banner"')
    expect(html).toContain('2D 点位 6 个 · 报价单 3 个（差 3 个）')
  })
})
