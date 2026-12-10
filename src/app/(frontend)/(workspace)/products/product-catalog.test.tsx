// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableMainFrameNavigation":true,"disableChildPageNavigation":true,"disableFallbackToSetURL":true}}}
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const setActiveRightPanelMock = vi.fn()
const BANNED_LEAKS = [
  'u.jd.com',
  'union-click',
  'search.jd.com',
  'jingfen',
  'jdSkuId',
  'jdUrl',
  'tbItemId',
  'tbUrl',
  'tbTpwd',
  'tbSyncedAt',
  's.click.taobao.com',
  'uland.taobao.com',
  '返佣',
  '返利',
  '返现',
  '分销',
  '联盟',
  '佣金',
  '推广',
]

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@/components/workspace-chrome', () => ({
  useWorkspaceChrome: () => ({
    activeRightPanel: 'none',
    setActiveRightPanel: setActiveRightPanelMock,
  }),
}))

vi.mock('./product-detail-drawer', () => ({
  ProductDetailDrawer: ({ product }: { product: { id: string; name: string } | null }) =>
    product
      ? React.createElement('div', { 'data-testid': 'mock-detail-drawer' }, product.name)
      : null,
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: vi.fn(),
}))

vi.mock('@/lib/workspace-access-server', () => ({
  canRequestAccessWorkspace: vi.fn(async () => false),
}))

vi.mock('@/components/landing/landing-chrome', () => ({
  LandingFooter: () => React.createElement('footer', null, 'footer'),
}))

vi.mock('@/components/landing/landing-nav', () => ({
  LandingNav: () => React.createElement('nav', null, 'nav'),
}))

import { JdLinkButton } from '@/components/jd-link-button'
import type { CatalogProduct } from '@/lib/cached-data'
import { getCatalog } from '@/lib/cached-data'
import PublicCatalogPage from '@/app/(frontend)/catalog/page'

import { ProductCatalog, ProductGalleryView, ProductListView } from './product-catalog'

const SAMPLE_PRODUCTS: CatalogProduct[] = [
  {
    id: 'prod-jd-1',
    name: 'Aqara 智能墙壁开关 H1',
    shortName: '墙壁开关',
    sku: 'AQ-H1-01',
    price: 199,
    marketPrice: 249,
    stock: 20,
    unit: '个',
    deviceType: 'switch-2',
    brand: { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null },
    category: { id: 'c1', name: '开关面板', slug: 'switch' },
    platforms: ['米家', 'Apple Home'],
    status: 'active',
    image: { id: 'img-1', url: '/media/switch.png', alt: '开关主图' },
    hasJdLink: true,
    hasTaobao: true,
    tags: [],
    description: null,
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    id: 'prod-no-jd-2',
    name: '本地定制网关模块',
    shortName: null,
    sku: 'LOCAL-GW-02',
    price: 599,
    marketPrice: null,
    stock: null,
    unit: '台',
    deviceType: 'gateway',
    brand: { id: 'b2', name: 'Yeelight', slug: 'yeelight', logo: null },
    category: { id: 'c2', name: '网络网关', slug: 'gateway' },
    platforms: ['米家'],
    status: 'active',
    image: null,
    hasJdLink: false,
    tags: [],
    description: null,
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
]

let host: HTMLDivElement
let root: Root
const preventAnchorNavigation = (ev: Event) => {
  if ((ev.target as HTMLElement | null)?.closest('a')) ev.preventDefault()
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  setActiveRightPanelMock.mockReset()
  document.addEventListener('click', preventAnchorNavigation)
})

afterEach(() => {
  document.removeEventListener('click', preventAnchorNavigation)
  act(() => {
    root.unmount()
  })
  host.remove()
  vi.clearAllMocks()
})

function assertAnchorContract(anchor: HTMLAnchorElement, productId: string, productName: string) {
  expect(anchor.textContent?.trim()).toContain('jd.com')
  expect(anchor.getAttribute('href')).toBe(`/go/p/${productId}`)
  expect(anchor.getAttribute('target')).toBe('_blank')
  expect(anchor.getAttribute('rel')).toBe('noopener noreferrer')
  expect(anchor.getAttribute('aria-label')).toBe(`在京东查看 ${productName}`)
  // 严格禁止把 <a> 嵌套在 <button> 里面
  expect(anchor.closest('button')).toBeNull()
}

function assertZeroLeaks(html: string) {
  for (const word of BANNED_LEAKS) {
    expect(html).not.toContain(word)
  }
}

describe('ProductCatalog & /catalog jd.com 直达按钮', () => {
  it('ProductGalleryView：仅 hasJdLink=true 渲染 jd.com 按钮且点击不触发 onOpen，hasJdLink=false 不渲染任何 /go/p/ 链接', () => {
    const onOpen = vi.fn()
    act(() => {
      root.render(
        React.createElement(ProductGalleryView, {
          items: SAMPLE_PRODUCTS,
          showStatus: false,
          onOpen,
        }),
      )
    })

    const cards = Array.from(host.querySelectorAll('[data-slot="product-gallery-card"]'))
    expect(cards).toHaveLength(2)

    const jdLinks = Array.from(host.querySelectorAll('a[data-slot="jd-link-button"]'))
    expect(jdLinks).toHaveLength(1)
    assertAnchorContract(jdLinks[0] as HTMLAnchorElement, 'prod-jd-1', 'Aqara 智能墙壁开关 H1')

    expect(cards[1]?.querySelector('a')).toBeNull()
    expect(cards[1]?.innerHTML).not.toContain('/go/p/')
    expect(cards[1]?.textContent).not.toContain('jd.com')

    // 点击 jd.com 阻止打开抽屉，点击卡片主体正常打开抽屉
    act(() => {
      ;(jdLinks[0] as HTMLAnchorElement).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onOpen).not.toHaveBeenCalled()

    const openBtn = cards[0]?.querySelector('button') as HTMLButtonElement
    act(() => {
      openBtn.click()
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('prod-jd-1')
    assertZeroLeaks(host.innerHTML)
  })

  it('ProductListView：同样分离行按钮与 jd.com 按钮，保留对齐列且点击 jd.com 不触发 onOpen', () => {
    const onOpen = vi.fn()
    act(() => {
      root.render(
        React.createElement(ProductListView, {
          items: SAMPLE_PRODUCTS,
          showStatus: true,
          onOpen,
        }),
      )
    })

    const rows = Array.from(host.querySelectorAll('[data-slot="product-list-row"]'))
    expect(rows).toHaveLength(2)

    const jdLinks = Array.from(host.querySelectorAll('a[data-slot="jd-link-button"]'))
    expect(jdLinks).toHaveLength(1)
    assertAnchorContract(jdLinks[0] as HTMLAnchorElement, 'prod-jd-1', 'Aqara 智能墙壁开关 H1')
    expect(rows[1]?.querySelector('a')).toBeNull()
    expect(rows[1]?.innerHTML).not.toContain('/go/p/')

    act(() => {
      ;(jdLinks[0] as HTMLAnchorElement).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onOpen).not.toHaveBeenCalled()

    const rowBtn = rows[0]?.querySelector('button') as HTMLButtonElement
    act(() => {
      rowBtn.click()
    })
    expect(onOpen).toHaveBeenCalledWith('prod-jd-1')
    assertZeroLeaks(host.innerHTML)
  })

  it('ProductCatalog 集成：点击 jd.com 不弹出详情抽屉，点击卡片才打开', () => {
    act(() => {
      root.render(
        React.createElement(ProductCatalog, {
          products: SAMPLE_PRODUCTS,
          view: 'gallery',
          showStatus: false,
          canEdit: false,
        }),
      )
    })

    const jdBtn = host.querySelector('a[data-slot="jd-link-button"]') as HTMLAnchorElement
    expect(jdBtn).not.toBeNull()
    act(() => {
      jdBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(host.querySelector('[data-testid="mock-detail-drawer"]')).toBeNull()

    const openBtn = host.querySelector(
      '[data-slot="product-gallery-card"] button',
    ) as HTMLButtonElement
    act(() => {
      openBtn.click()
    })
    expect(host.querySelector('[data-testid="mock-detail-drawer"]')?.textContent).toBe(
      'Aqara 智能墙壁开关 H1',
    )
  })

  it('PublicCatalogPage (/catalog)：已配置单品链接显示 jd.com 按钮且无旧「去京东查看」文案与联盟词泄露', async () => {
    vi.mocked(getCatalog).mockResolvedValueOnce(SAMPLE_PRODUCTS)
    const element = await PublicCatalogPage()
    const html = renderToStaticMarkup(element)

    expect(html).toContain('href="/go/p/prod-jd-1"')
    expect(html).toContain('jd.com')
    expect(html).not.toContain('href="/go/p/prod-no-jd-2"')
    expect(html).not.toContain('去京东查看')
    expect(html).not.toContain('复制淘宝同款口令')
    assertZeroLeaks(html)
  })

  it('JdLinkButton 默认属性符合新标签安全外链规范', () => {
    const html = renderToStaticMarkup(
      React.createElement(JdLinkButton, { productId: 'p-xyz', productName: '测试单品' }),
    )
    expect(html).toContain('href="/go/p/p-xyz"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('aria-label="在京东查看 测试单品"')
    expect(html).toContain('jd.com')
  })

  it('工作区列表与公开图录序列化及 HTML 不包含任何京东直连字段或外链', async () => {
    const serializedPayload = JSON.stringify(SAMPLE_PRODUCTS)
    expect(serializedPayload).not.toContain('search.jd.com')
    assertZeroLeaks(serializedPayload)

    const listHtml = renderToStaticMarkup(
      React.createElement(ProductListView, {
        items: SAMPLE_PRODUCTS,
        showStatus: true,
        onOpen: () => {},
      }),
    )
    const galleryHtml = renderToStaticMarkup(
      React.createElement(ProductGalleryView, {
        items: SAMPLE_PRODUCTS,
        showStatus: false,
        onOpen: () => {},
      }),
    )
    assertZeroLeaks(listHtml)
    assertZeroLeaks(galleryHtml)

    vi.mocked(getCatalog).mockResolvedValueOnce(SAMPLE_PRODUCTS)
    const publicHtml = renderToStaticMarkup(await PublicCatalogPage())
    assertZeroLeaks(publicHtml)
  })
})
