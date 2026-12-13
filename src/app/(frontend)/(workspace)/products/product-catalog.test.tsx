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

import {
  DEFAULT_PRODUCT_CARD_SIZE,
  PRODUCT_CARD_SIZE_STORAGE_KEY,
  ProductCardSizeToggle,
  resetProductCardSizeForTest,
} from './product-card-size'
import {
  PRODUCT_GALLERY_GRID_CLASSES,
  ProductCatalog,
  ProductGalleryView,
  ProductListView,
} from './product-catalog'
import { PRODUCT_SORTS, compareProductsByPrice, productSortOf } from './product-sort'
import { SortToggle } from './sort-toggle'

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
  localStorage.clear()
  resetProductCardSizeForTest()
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
        onOpen: () => {},
      }),
    )
    const galleryHtml = renderToStaticMarkup(
      React.createElement(ProductGalleryView, {
        items: SAMPLE_PRODUCTS,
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

describe('ProductCatalog 卡片尺寸切换（小 / 中 / 大，默认小卡）与待查价护栏 (#469)', () => {
  const PENDING_PRICE_PRODUCT: CatalogProduct = {
    ...SAMPLE_PRODUCTS[1]!,
    id: 'prod-pending-3',
    name: '智能毫米波雷达传感器 Pro',
    sku: 'RADAR-PRO-03',
    price: 0,
    marketPrice: null,
  }

  it('无本地存储与 SSR 首屏默认渲染「小」(sm) 高密度网格，并保留待查价不退化为 ¥0.00', () => {
    const ssrHtml = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ProductCardSizeToggle, { view: 'gallery' }),
        React.createElement(ProductCatalog, {
          products: [...SAMPLE_PRODUCTS, PENDING_PRICE_PRODUCT],
          view: 'gallery',
          canEdit: false,
        }),
      ),
    )

    expect(ssrHtml).toContain(`data-card-size="${DEFAULT_PRODUCT_CARD_SIZE}"`)
    expect(ssrHtml).toContain('xl:grid-cols-6')
    expect(ssrHtml).toContain('待查价')
    expect(ssrHtml).not.toContain('¥0')
    expect(ssrHtml).not.toContain('¥0.00')
  })

  it('点击 小 / 中 / 大 实时切换网格密度与 aria-pressed，持久化至 localStorage 且抽屉交互零破坏', () => {
    act(() => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(ProductCardSizeToggle, { view: 'gallery' }),
          React.createElement(ProductCatalog, {
            products: [...SAMPLE_PRODUCTS, PENDING_PRICE_PRODUCT],
            view: 'gallery',
            canEdit: false,
          }),
        ),
      )
    })

    const toggle = host.querySelector('[data-slot="product-card-size-toggle"]')!
    const smBtn = toggle.querySelector<HTMLButtonElement>('button[data-card-size="sm"]')!
    const mdBtn = toggle.querySelector<HTMLButtonElement>('button[data-card-size="md"]')!
    const lgBtn = toggle.querySelector<HTMLButtonElement>('button[data-card-size="lg"]')!
    const grid = () => host.querySelector<HTMLUListElement>('ul[data-slot="product-gallery-grid"]')!

    // 默认小卡（绝不挂接旧 .product-gallery-grid 避免 styles.css 未分层 4 列覆盖）
    expect(smBtn.getAttribute('aria-pressed')).toBe('true')
    expect(mdBtn.getAttribute('aria-pressed')).toBe('false')
    expect(lgBtn.getAttribute('aria-pressed')).toBe('false')
    expect(grid().getAttribute('data-card-size')).toBe('sm')
    expect(grid().className).not.toContain('product-gallery-grid')
    expect(grid().className).toContain(PRODUCT_GALLERY_GRID_CLASSES.sm)

    // 切「中」
    act(() => mdBtn.click())
    expect(mdBtn.getAttribute('aria-pressed')).toBe('true')
    expect(smBtn.getAttribute('aria-pressed')).toBe('false')
    expect(grid().getAttribute('data-card-size')).toBe('md')
    expect(grid().className).toContain(PRODUCT_GALLERY_GRID_CLASSES.md)
    expect(localStorage.getItem(PRODUCT_CARD_SIZE_STORAGE_KEY)).toBe('md')

    // 切「大」
    act(() => lgBtn.click())
    expect(lgBtn.getAttribute('aria-pressed')).toBe('true')
    expect(grid().getAttribute('data-card-size')).toBe('lg')
    expect(grid().className).toContain(PRODUCT_GALLERY_GRID_CLASSES.lg)
    expect(localStorage.getItem(PRODUCT_CARD_SIZE_STORAGE_KEY)).toBe('lg')
    expect(grid().textContent).toContain('待查价')
    expect(grid().textContent).not.toContain('¥0')

    // 任意尺寸点击卡片都能正常打开详情抽屉
    const openBtn = grid().querySelector<HTMLButtonElement>(
      '[data-slot="product-gallery-card"] button',
    )!
    act(() => openBtn.click())
    expect(host.querySelector('[data-testid="mock-detail-drawer"]')?.textContent).toBe(
      'Aqara 智能墙壁开关 H1',
    )

    // 重新挂载时自动从 localStorage 恢复 'lg'
    act(() => root.unmount())
    resetProductCardSizeForTest()
    root = createRoot(host)
    act(() => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(ProductCardSizeToggle, { view: 'gallery' }),
          React.createElement(ProductCatalog, {
            products: SAMPLE_PRODUCTS,
            view: 'gallery',
            canEdit: false,
          }),
        ),
      )
    })
    expect(grid().getAttribute('data-card-size')).toBe('lg')
  })

  it('列表视图自动隐藏卡片尺寸控件且列表渲染零破坏', () => {
    act(() => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(ProductCardSizeToggle, { view: 'list' }),
          React.createElement(ProductCatalog, {
            products: [...SAMPLE_PRODUCTS, PENDING_PRICE_PRODUCT],
            view: 'list',
            canEdit: false,
          }),
        ),
      )
    })

    expect(host.querySelector('[data-slot="product-card-size-toggle"]')).toBeNull()
    expect(host.querySelectorAll('[data-slot="product-list-row"]')).toHaveLength(3)
    expect(host.textContent).toContain('待查价')
    expect(host.textContent).not.toContain('¥0')
  })

  it('P1-6 (#475)：缺主图提供精致设备符号兜底占位，卡片标题固定 2 行截断并预留双行高度对齐价格底边', () => {
    act(() => {
      root.render(
        React.createElement(ProductGalleryView, {
          items: SAMPLE_PRODUCTS,
          onOpen: vi.fn(),
          cardSize: 'sm',
        }),
      )
    })

    const fallback = host.querySelector('[data-slot="product-thumb-fallback"]')
    expect(fallback).not.toBeNull()
    expect(fallback?.textContent).toContain('暂无主图')

    const titles = [...host.querySelectorAll('[data-slot="product-card-title"]')]
    expect(titles).toHaveLength(2)
    for (const title of titles) {
      expect(title.className).toContain('line-clamp-2')
      expect(title.className).toContain('min-h-[2.75em]')
    }
  })
})

describe('产品库极简清理：移除状态徽章且仅保留价格排序 (#570)', () => {
  const MIXED_STATUS_PRODUCTS: CatalogProduct[] = [
    ...SAMPLE_PRODUCTS,
    {
      ...SAMPLE_PRODUCTS[1]!,
      id: 'prod-inactive-3',
      name: '历史面板灯 Pro',
      sku: 'OLD-PANEL-03',
      price: 299,
      status: 'inactive',
      hasJdLink: true,
    },
    {
      ...SAMPLE_PRODUCTS[1]!,
      id: 'prod-pending-a',
      name: '甲待查价控制器',
      sku: 'PEND-A-04',
      price: 0,
      status: 'inactive',
    },
    {
      ...SAMPLE_PRODUCTS[1]!,
      id: 'prod-pending-b',
      name: '乙待查价面板',
      sku: 'PEND-B-05',
      price: 0,
      status: 'active',
    },
  ]

  it('画廊与列表视图绝不渲染「在售 / 已下架」状态徽章或状态列', () => {
    const galleryHtml = renderToStaticMarkup(
      React.createElement(ProductGalleryView, {
        items: MIXED_STATUS_PRODUCTS,
        onOpen: () => {},
      }),
    )
    const listHtml = renderToStaticMarkup(
      React.createElement(ProductListView, {
        items: MIXED_STATUS_PRODUCTS,
        onOpen: () => {},
      }),
    )

    for (const html of [galleryHtml, listHtml]) {
      expect(html).toContain('历史面板灯 Pro')
      expect(html).not.toContain('在售')
      expect(html).not.toContain('已下架')
      expect(html).not.toContain('>状态<')
    }
  })

  it('SortToggle 仅渲染「价格从低到高」与「价格从高到低」，无默认/名称/最近更新项', () => {
    const html = renderToStaticMarkup(
      React.createElement(SortToggle, {
        items: PRODUCT_SORTS.map((it) => ({
          value: it.value,
          label: it.label,
          href: `/products?sort=${it.value}`,
          active: it.value === 'price-asc',
        })),
      }),
    )
    expect(html).toContain('价格从低到高')
    expect(html).toContain('价格从高到低')
    expect(html).toContain('aria-current="true"')
    expect(html).not.toContain('按名称排序')
    expect(html).not.toContain('最近更新')
    expect(html).not.toContain('默认排序')
  })

  it('价格排序：默认与历史参数回落 price-asc，升/降序均可把待查价（0/无效价格）稳定排在末尾', () => {
    expect(productSortOf('')).toBe('price-asc')
    expect(productSortOf(undefined)).toBe('price-asc')
    expect(productSortOf('updated')).toBe('price-asc')
    expect(productSortOf('name')).toBe('price-asc')
    expect(productSortOf('price-asc')).toBe('price-asc')
    expect(productSortOf('price-desc')).toBe('price-desc')

    const asc = [...MIXED_STATUS_PRODUCTS].sort((a, b) => compareProductsByPrice(a, b, 'price-asc'))
    expect(asc.map((p) => p.id)).toEqual([
      'prod-jd-1', // 199
      'prod-inactive-3', // 299
      'prod-no-jd-2', // 599
      'prod-pending-a', // 0 (zh-CN: 甲 before 乙)
      'prod-pending-b', // 0
    ])

    const desc = [...MIXED_STATUS_PRODUCTS].sort((a, b) =>
      compareProductsByPrice(a, b, 'price-desc'),
    )
    expect(desc.map((p) => p.id)).toEqual([
      'prod-no-jd-2', // 599
      'prod-inactive-3', // 299
      'prod-jd-1', // 199
      'prod-pending-a', // 0 (still stably at tail!)
      'prod-pending-b', // 0
    ])
  })
})
