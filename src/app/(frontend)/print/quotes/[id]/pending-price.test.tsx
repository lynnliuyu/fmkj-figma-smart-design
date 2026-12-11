// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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
  PrintToolbar: () => <div data-testid="print-toolbar" />,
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
    findByID: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'quotes') return printMocks.quote
      if (collection === 'users') return printMocks.user
      return null
    }),
    find: vi.fn(async () => ({ docs: [] })),
  })),
}))
vi.mock('@/documents/registry', () => ({
  docToolbarGroups: () => [],
  resolveDocSetup: vi.fn(async (_kind: string, opts: { layout?: string }) => ({
    layout: opts.layout ?? 'standard',
    layouts: [
      { value: 'standard', label: '标准版' },
      { value: 'compact', label: '精简版' },
      { value: 'system', label: '按系统' },
      { value: 'budget', label: '预算概览' },
      { value: 'detailed', label: '图文版' },
      { value: 'area', label: '分区版' },
    ],
    style: MINIMAL_STYLE,
    styles: [],
    company: {
      name: '繁梦空间',
      slogan: null,
      phone: null,
      email: null,
      address: null,
      qrCaption: null,
      quoteNotes: null,
      contractTerms: null,
      printProductImages: false,
      documentDefaults: {},
      disabledPlugins: [],
      logo: null,
      qrCode: null,
    },
  })),
}))

import { MINIMAL_STYLE } from '@/documents/minimal'
import PrintQuotePage from './page'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  printMocks.catalog = [
    {
      id: 'prod-paid',
      name: '易来 T3 智能筒灯',
      sku: 'YL-T3',
      price: 129,
      marketPrice: 129,
      unit: '个',
      status: 'active',
      deviceType: 'downlight',
      brand: null,
      image: null,
      tags: [],
    },
    {
      id: 'prod-gift',
      name: '配套智能遥控器',
      sku: 'RC-01',
      price: 89,
      marketPrice: 89,
      unit: '个',
      status: 'active',
      deviceType: 'switch-2',
      brand: null,
      image: null,
      tags: [],
    },
    {
      id: 'prod-pending',
      name: '领普智能开关 T2',
      sku: 'LINPTECH-OFFICIAL-T2',
      price: 0,
      marketPrice: null,
      unit: '个',
      status: 'active',
      deviceType: 'switch-2',
      brand: null,
      image: null,
      tags: [],
    },
  ]
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('PrintQuotePage 6 种版式：待查价在售商品禁印 ¥0.00，正价赠品与手填正价均正常', () => {
  it.each(['standard', 'compact', 'system', 'budget', 'detailed', 'area'])(
    '版式 %s：待查价商品归入「待定价」区不印 ¥0.00，正价 0 元赠品保留，已定价合计排除待定价项',
    async (layout) => {
      printMocks.quote = {
        id: 'q-print-1',
        title: '全屋智能方案报价',
        updatedAt: '2026-12-11T08:00:00.000Z',
        productTotal: 258,
        feeTotal: 0,
        discount: 0,
        total: 258,
        notes: '',
        project: {
          id: 'p-1',
          name: '滨江豪庭',
          customerName: '林先生',
          owner: 'u-1',
          pointMap: null,
          defaultProducts: null,
        },
        fees: [],
        items: [
          {
            id: 'r-paid',
            product: 'prod-paid',
            deviceType: 'downlight',
            name: '易来 T3 智能筒灯',
            sku: 'YL-T3',
            unit: '个',
            price: 129,
            quantity: 2,
          },
          {
            id: 'r-gift',
            product: 'prod-gift',
            deviceType: 'switch-2',
            name: '配套智能遥控器',
            sku: 'RC-01',
            unit: '个',
            price: 0,
            quantity: 1,
          },
          {
            id: 'r-pending',
            product: 'prod-pending',
            deviceType: 'switch-2',
            name: '领普智能开关 T2',
            sku: 'LINPTECH-OFFICIAL-T2',
            unit: '个',
            price: 0,
            quantity: 3,
          },
        ],
      }

      const element = await PrintQuotePage({
        params: Promise.resolve({ id: 'q-print-1' }),
        searchParams: Promise.resolve({ layout }),
      })
      await act(async () => {
        root.render(element)
      })

      const pendingSection = container.querySelector('section[aria-label="待定价"]')
      expect(pendingSection).not.toBeNull()
      expect(pendingSection?.textContent).toContain('领普智能开关 T2')
      expect(pendingSection?.textContent).toContain('LINPTECH-OFFICIAL-T2')
      expect(pendingSection?.textContent).toContain('3个')
      expect(pendingSection?.textContent).not.toContain('¥0.00')

      // 主表格/卡片中不得出现待查价商品按 ¥0.00 计价
      const bodyTextWithoutPending = (container.textContent ?? '').replace(
        pendingSection?.textContent ?? '',
        '',
      )
      expect(bodyTextWithoutPending).not.toContain('LINPTECH-OFFICIAL-T2')
      expect(container.textContent).toContain('已定价合计')
      expect(container.textContent).toContain('¥258.00')

      // 非预算概览版式保留真实 0 元赠品（原目录有正价 ¥89）
      if (layout !== 'budget') {
        expect(bodyTextWithoutPending).toContain('配套智能遥控器')
      }
    },
  )

  it('待查价商品手工输入有效正价（199）后正常计入打印报价单与合计', async () => {
    printMocks.quote = {
      id: 'q-print-2',
      title: '已手工补价报价',
      updatedAt: '2026-12-11T08:00:00.000Z',
      productTotal: 656,
      feeTotal: 0,
      discount: 0,
      total: 656,
      notes: '',
      project: {
        id: 'p-1',
        name: '滨江豪庭',
        customerName: '林先生',
        owner: 'u-1',
        pointMap: null,
        defaultProducts: null,
      },
      fees: [],
      items: [
        {
          id: 'r-paid',
          product: 'prod-paid',
          deviceType: 'downlight',
          name: '易来 T3 智能筒灯',
          sku: 'YL-T3',
          unit: '个',
          price: 129,
          quantity: 2,
        },
        {
          id: 'r-pending-priced',
          product: 'prod-pending',
          deviceType: 'switch-2',
          name: '领普智能开关 T2',
          sku: 'LINPTECH-OFFICIAL-T2',
          unit: '个',
          price: 199,
          quantity: 2,
        },
      ],
    }

    const element = await PrintQuotePage({
      params: Promise.resolve({ id: 'q-print-2' }),
      searchParams: Promise.resolve({ layout: 'standard' }),
    })
    await act(async () => {
      root.render(element)
    })

    expect(container.querySelector('section[aria-label="待定价"]')).toBeNull()
    expect(container.textContent).toContain('领普智能开关 T2')
    expect(container.textContent).toContain('¥199.00')
    expect(container.textContent).toContain('¥398.00')
    expect(container.textContent).toContain('¥656.00')
  })
})
