import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCatalog: vi.fn(),
  loadCatalog: vi.fn(),
  getCurrentUser: vi.fn(),
  loadProjectDocs: vi.fn(),
  getCompanyInfo: vi.fn(),
  getPluginFlags: vi.fn(),
  isPlatformOperator: vi.fn(),
  getPayloadClient: vi.fn(),
  listMcpKeys: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND')
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`)
  }),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: Record<string, unknown> & { href: string }) =>
    React.createElement('a', { href, ...rest }, children as React.ReactNode),
}))

vi.mock('@/lib/cached-data', async () => {
  const actual = await vi.importActual<typeof import('./cached-data')>('./cached-data')
  return {
    ...actual,
    getCatalog: mocks.getCatalog,
    loadCatalog: mocks.loadCatalog,
    getCompanyInfo: mocks.getCompanyInfo,
  }
})

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: mocks.getCurrentUser,
  },
}))

vi.mock('@/lib/project-docs', () => ({
  loadProjectDocs: mocks.loadProjectDocs,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: mocks.getPayloadClient,
}))

vi.mock('@/lib/platform-operator', () => ({
  isPlatformOperator: mocks.isPlatformOperator,
}))

vi.mock('@/lib/mcp-keys', () => ({
  listMcpKeys: mocks.listMcpKeys,
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: mocks.getPluginFlags,
}))

vi.mock('@/components/print-toolbar', () => ({
  PrintToolbar: ({ groups }: { groups?: Array<{ label: string }> }) =>
    React.createElement('div', { 'data-testid': 'print-toolbar' }, JSON.stringify(groups ?? [])),
}))

vi.mock('@/app/(frontend)/(workspace)/settings/appearance-settings', () => ({
  AppearanceSettings: () => React.createElement('div', null, 'appearance'),
}))

vi.mock('@/app/(frontend)/(workspace)/settings/company-form', () => ({
  CompanyForm: () => React.createElement('div', null, 'company-form'),
}))

vi.mock('@/app/(frontend)/(workspace)/settings/mcp-access', () => ({
  McpAccess: () => React.createElement('div', null, 'mcp-access'),
}))

vi.mock('@/app/(frontend)/(workspace)/settings/settings-tabs', () => ({
  SettingsTabs: ({
    tabs,
  }: {
    tabs: Array<{ id: string; label: string; panel: React.ReactNode }>
  }) =>
    React.createElement(
      'div',
      { 'data-testid': 'settings-tabs' },
      tabs.map((t) =>
        React.createElement(
          'section',
          { key: t.id, id: t.id, 'data-tab-label': t.label },
          t.label,
          t.panel,
        ),
      ),
    ),
}))

import ProcurementPage from '@/app/(frontend)/print/projects/[id]/procurement/page'
import SettingsPage from '@/app/(frontend)/(workspace)/settings/page'
import { Products } from '@/collections/Products'
import type { Product } from '@/payload-types'
import { coreToolHandlers } from '@/plugins/ai-copilot/tools/core-handlers'

import { aiPageSuggestions } from './ai-page-context'
import { toCatalogProduct } from './cached-data'
import { presentProduct } from './mp/present'
import { CORE_WORKFLOW_GUIDES } from './user-manual'

function findField(fields: unknown[], targetName: string): Record<string, unknown> | null {
  for (const field of fields) {
    if (!field || typeof field !== 'object') continue
    const f = field as Record<string, unknown>
    if (f.name === targetName) return f
    if (Array.isArray(f.fields)) {
      const nested = findField(f.fields, targetName)
      if (nested) return nested
    }
  }
  return null
}

describe('取消成本价与毛利体系（#349）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('Products.cost 字段限制仅 admins 可读写，普通 member 返回 false', () => {
    const costField = findField(Products.fields, 'cost')
    expect(costField).not.toBeNull()
    const access = costField?.access as
      | Record<'read' | 'create' | 'update', (args: { req: unknown }) => boolean>
      | undefined
    expect(access).toBeDefined()

    const memberReq = { user: { id: 'u1', collection: 'users', status: 'active' } }
    const adminReq = { user: { id: 'a1', collection: 'admins' } }

    for (const op of ['read', 'create', 'update'] as const) {
      expect(access![op]({ req: memberReq })).toBe(false)
      expect(access![op]({ req: adminReq })).toBe(true)
    }
  })

  it('toCatalogProduct、presentProduct 与 search_products 工具绝不返回成本价 cost', async () => {
    const rawDoc = {
      id: 'prod-349',
      name: '示例智能射灯',
      sku: 'SPOT-349',
      price: 299,
      cost: 88,
      unit: '盏',
      status: 'active',
      deviceType: 'spotlight',
      updatedAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2026-12-07T00:00:00.000Z',
    } as unknown as Product

    const catalogItem = toCatalogProduct(rawDoc)
    expect('cost' in catalogItem).toBe(false)
    expect(JSON.stringify(catalogItem)).not.toContain('88')

    const mpItem = presentProduct(catalogItem, true)
    expect('cost' in mpItem).toBe(false)
    expect(JSON.stringify(mpItem)).not.toContain('88')

    mocks.getCatalog.mockResolvedValueOnce([catalogItem])
    const toolRes = await coreToolHandlers.search_products(
      { query: '射灯' },
      {
        user: { id: 'u1', collection: 'users', status: 'active' } as never,
        projectId: null,
        project: null,
        mcp: false,
      },
    )
    const products = (toolRes.result as { products: Array<Record<string, unknown>> }).products
    expect(products).toHaveLength(1)
    expect(products[0]).toMatchObject({ id: 'prod-349', price: 299 })
    expect('cost' in products[0]!).toBe(false)
    expect(JSON.stringify(toolRes)).not.toContain('88')
  })

  it('设置页不再渲染「成本与毛利」Tab 与设置项', async () => {
    mocks.getCurrentUser.mockResolvedValue({
      id: 'u1',
      name: '设计师',
      collection: 'users',
      status: 'active',
    })
    mocks.getCompanyInfo.mockResolvedValue({
      name: '繁梦智能',
      slogan: '',
      phone: '',
      email: '',
      address: '',
      qrCaption: '',
      quoteNotes: '',
      contractTerms: '',
      printProductImages: true,
      logo: null,
      qrCode: null,
      documentDefaults: {},
    })
    mocks.getPluginFlags.mockResolvedValue({})
    mocks.isPlatformOperator.mockResolvedValue(false)
    mocks.getPayloadClient.mockResolvedValue({})
    mocks.listMcpKeys.mockResolvedValue([])

    const html = renderToStaticMarkup(await SettingsPage())
    for (const forbidden of ['成本与毛利', 'settings-cost', '毛利率', '拿货折扣']) {
      expect(html).not.toContain(forbidden)
    }
    expect(html).toContain('settings-appearance')
    expect(html).toContain('settings-brand')
  })

  it('采购与备货核验单即使带 ?cost=1 也绝不输出任何成本或毛利字段与数值', async () => {
    mocks.getCurrentUser.mockResolvedValueOnce({
      id: 'u1',
      name: '设计师',
      collection: 'users',
      status: 'active',
    })
    mocks.loadProjectDocs.mockResolvedValueOnce({
      project: {
        id: 'proj-1',
        name: '云栖湾示例项目',
        customerName: '王女士',
        community: '云栖湾',
        address: '8 号院',
      },
      owner: { id: 'u1', name: '设计师' },
      pending: 0,
      total: 299,
      products: [
        {
          count: 3,
          deviceType: 'spotlight',
          rooms: ['客厅', '主卧'],
          product: {
            id: 'prod-349',
            name: '示例智能射灯',
            sku: 'SPOT-349',
            price: 299,
            unit: '盏',
            stock: 15,
            brand: { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null },
            image: null,
          },
        },
      ],
    })

    const element = await ProcurementPage({
      params: Promise.resolve({ id: 'proj-1' }),
      searchParams: Promise.resolve({ style: 'slate', cost: '1' } as { style?: string }),
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain('采购与备货核验单')
    expect(html).toContain('示例智能射灯')
    expect(html).toContain('备货与到场状态')
    for (const forbidden of [
      '成本',
      '毛利',
      '含内部成本',
      '成本单价',
      '成本小计',
      '预估采购总成本',
      '预估设备毛利',
    ]) {
      expect(html).not.toContain(forbidden)
    }
  })

  it('用户手册与 AI 页面快捷提示不含过时毛利与内部成本话术', () => {
    const manualText = JSON.stringify(CORE_WORKFLOW_GUIDES)
    expect(manualText).not.toContain('内部毛利核算')
    expect(manualText).not.toContain('报价成本与毛利')
    expect(manualText).not.toContain('拿货折扣')

    const quoteActionsText = JSON.stringify(aiPageSuggestions('/projects/p1/quotes/q1'))
    expect(quoteActionsText).not.toContain('实际成本')
    expect(quoteActionsText).not.toContain('利润与让利')
  })
})
