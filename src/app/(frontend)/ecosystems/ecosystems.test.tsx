// @vitest-environment happy-dom
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { notFoundMock } = vi.hoisted(() => ({
  notFoundMock: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
  usePathname: () => '/ecosystems',
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: async () => [],
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _p,
    ...rest
  }: Record<string, unknown> & { href: string }) => (
    <a data-next-link="" href={href} {...rest}>
      {children as React.ReactNode}
    </a>
  ),
}))

import { EcosystemDetailView } from '@/app/(frontend)/ecosystems/_components/ecosystem-detail-view'
import { EcosystemsIndexView } from '@/app/(frontend)/ecosystems/_components/ecosystems-index-view'
import EcosystemDetailPage from '@/app/(frontend)/ecosystems/[slug]/page'
import type { CatalogProduct } from '@/lib/cached-data'
import { countEcosystemProducts, selectEcosystemProducts } from '@/lib/ecosystems-catalog'
import { ECOSYSTEMS } from '@/lib/ecosystems-data'
import { resolveDemoOverviewBack } from '@/lib/demo-project-overview'
import { labelForReturnTo } from '@/lib/safe-return-to'
import * as fx from '@/test-utils/ui-fixtures'

const FAKE_COST_CANARY = 999888
const MOCK_CATALOG: CatalogProduct[] = [
  {
    id: 'prod-mi-1',
    name: '小米智能开关（三键）',
    sku: 'MI-SW3',
    price: 159,
    unit: '个',
    stock: 10,
    description: null,
    platforms: ['米家'],
    status: 'active',
    deviceType: 'switch-3',
    hasJdLink: true,
    hasTaobao: false,
    hasTaobaoUrl: false,
    tags: [],
    updatedAt: '2026-12-21T00:00:00.000Z',
    brand: { id: 'b1', name: '小米', slug: 'xiaomi', logo: null },
    category: null,
    image: { id: 'm1', url: '/api/media/file/mi-sw3.png', alt: '小米三键开关' },
    // 故意挂载敏感字段校验白名单投影彻底剔除
    cost: FAKE_COST_CANARY,
    jdAffiliateUrl: 'https://union-click.jd.example/secret',
  } as unknown as CatalogProduct,
  {
    id: 'prod-aq-1',
    name: 'Aqara 方舟智慧中枢 M3',
    sku: 'AQ-M3',
    price: 1699,
    unit: '台',
    stock: 5,
    description: null,
    platforms: ['Apple Home', 'Matter', '米家'],
    status: 'active',
    deviceType: 'gateway',
    hasJdLink: true,
    hasTaobao: true,
    hasTaobaoUrl: false,
    tags: [],
    updatedAt: '2026-12-21T00:00:00.000Z',
    brand: { id: 'b2', name: 'Aqara', slug: 'aqara', logo: null },
    category: null,
    image: null,
  },
  {
    id: 'prod-off',
    name: '已下架商品绝不展示',
    sku: 'OFF-1',
    price: 99,
    unit: '个',
    stock: 0,
    description: null,
    platforms: ['米家'],
    status: 'archived',
    deviceType: 'switch-1',
    hasJdLink: false,
    hasTaobao: false,
    hasTaobaoUrl: false,
    tags: [],
    updatedAt: '2026-12-21T00:00:00.000Z',
    brand: { id: 'b1', name: '小米', slug: 'xiaomi', logo: null },
    category: null,
    image: null,
  },
]

describe('/ecosystems 与五大生态专题页（Issue #814）', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    dom = fx.createDomHarness('div')
    notFoundMock.mockClear()
  })

  afterEach(() => {
    dom.unmount()
    vi.restoreAllMocks()
  })

  it('真库匹配严格过滤下架商品且默认拒绝剥离敏感底价与原始外链', () => {
    const { activeTotal, counts } = countEcosystemProducts(MOCK_CATALOG)
    expect(activeTotal).toBe(2)
    expect(counts.mijia).toBe(2)
    expect(counts.aqara).toBe(1)
    expect(counts['apple-home']).toBe(1)
    expect(counts.harmony).toBe(0)
    expect(counts.knx).toBe(0)

    const mijia = selectEcosystemProducts('mijia', MOCK_CATALOG, 8)
    expect(mijia.items.every((p) => p.id !== 'prod-off')).toBe(true)
    const serialized = JSON.stringify(mijia)
    expect(serialized).not.toContain(String(FAKE_COST_CANARY))
    expect(serialized).not.toContain('union-click')
    expect(serialized).not.toContain('jdAffiliateUrl')
    expect(serialized).not.toContain('"cost"')
  })

  it('总览页支持场景筛选（毛坯前装 / 精装改造 / 大平层高定）与横向对比表', () => {
    const { activeTotal, counts } = countEcosystemProducts(MOCK_CATALOG)
    dom.render(<EcosystemsIndexView activeTotal={activeTotal} counts={counts} />)

    expect(dom.qa('[data-slot^="ecosystem-index-card-"]')).toHaveLength(5)
    expect(dom.slot('ecosystems-comparison-table')?.textContent).toContain('KNX + Home Assistant')

    const retrofitTab = dom
      .qa('[data-slot="ecosystems-filter-bar"] [role="tab"]')
      .find((b) => b.textContent?.includes('精装与旧房改造'))!
    dom.click(retrofitTab)
    const slugs = dom
      .qa('[data-slot^="ecosystem-index-card-"]')
      .map((el) => el.getAttribute('data-slot'))
    expect(slugs).toEqual([
      'ecosystem-index-card-mijia',
      'ecosystem-index-card-aqara',
      'ecosystem-index-card-apple-home',
    ])
  })

  it('全部 5 个生态深度页均完整渲染 6 大模块、官方标识与诚实空态/真品橱窗', () => {
    for (const eco of ECOSYSTEMS) {
      const { totalMatched, items } = selectEcosystemProducts(eco.slug, MOCK_CATALOG, 8)
      const html = renderToStaticMarkup(
        <EcosystemDetailView ecosystem={eco} totalMatched={totalMatched} products={items} />,
      )
      expect(html).toContain(eco.name)
      expect(html).toContain(eco.heroPhoto)
      expect(html).toContain(eco.secondaryPhoto)
      expect(html).toContain('data-slot="eco-spec-grid"')
      expect(html).toContain('data-slot="eco-pillars"')
      expect(html).toContain('data-slot="eco-products-showcase"')
      expect(html).toContain('data-slot="eco-pros-cons"')
      expect(html).toContain(`from=/ecosystems/${eco.slug}`)
      expect(html).not.toContain('已下架商品绝不展示')
      expect(html).not.toContain(String(FAKE_COST_CANARY))
      expect(html).not.toContain('union-click')
      if (items.length === 0) {
        expect(html).toContain('暂无零售标准 SKU 展示')
        expect(html).toContain(eco.catalogEmptyNote)
      } else {
        expect(html).toContain('href="/go/p/')
      }
    }
  })

  it('未知 slug 触发 notFound()，且返回来源文案识别 /ecosystems/*', async () => {
    await expect(
      EcosystemDetailPage({ params: Promise.resolve({ slug: 'unknown-eco' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFoundMock).toHaveBeenCalledTimes(1)

    expect(labelForReturnTo('/ecosystems')).toBe('返回生态专题')
    expect(labelForReturnTo('/ecosystems/mijia')).toBe('返回生态专题')
    expect(resolveDemoOverviewBack('110', '/ecosystems/aqara')).toEqual({
      href: '/ecosystems/aqara',
      label: '返回生态专题',
    })
  })
})
