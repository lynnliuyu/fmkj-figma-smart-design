// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableMainFrameNavigation":true,"disableChildPageNavigation":true,"disableFallbackToSetURL":true}}}
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const setActiveRightPanelMock = vi.fn()
const BANNED_LEAKS =
  'u.jd.com|union-click|search.jd.com|jingfen|jdSkuId|jdUrl|tbItemId|tbUrl|tbTpwd|tbSyncedAt|s.click.taobao.com|uland.taobao.com|返佣|返利|返现|分销|联盟|佣金|推广'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))
vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    createElement('img', { src, alt, className }),
}))
vi.mock('@/components/workspace-chrome', () => ({
  useWorkspaceChrome: () => ({
    activeRightPanel: 'none',
    setActiveRightPanel: setActiveRightPanelMock,
  }),
}))
vi.mock('./product-detail-drawer', () => ({
  ProductDetailDrawer: ({ product }: { product: { id: string; name: string } | null }) =>
    product ? <div data-testid="mock-detail-drawer">{product.name}</div> : null,
}))
vi.mock('@/lib/cached-data', () => ({ getPublicCatalogViewData: vi.fn() }))
vi.mock('@/lib/workspace-access-server', () => ({
  canRequestAccessWorkspace: vi.fn(async () => false),
}))
vi.mock('@/components/landing/landing-chrome', () => ({
  LandingFooter: () => <footer>footer</footer>,
}))
vi.mock('@/components/landing/landing-nav', () => ({ LandingNav: () => <nav>nav</nav> }))

import PublicCatalogPage from '@/app/(frontend)/catalog/page'
import { JdLinkButton } from '@/components/jd-link-button'
import {
  getPublicCatalogViewData,
  type CatalogProduct,
  type PublicCatalogViewData,
} from '@/lib/cached-data'
import { categoryOfType } from '@/lib/device-types'
import * as fx from '@/test-utils/ui-fixtures'
import * as cs from './product-card-size'
import * as cat from './product-catalog'
import { PRODUCT_SORTS, compareProductsByPrice, productSortOf } from './product-sort'
import { SortToggle } from './sort-toggle'

const SAMPLE_PRODUCTS: CatalogProduct[] = [
  fx.makeCatalogProduct(
    fx.kv(
      'id=prod-jd-1|name=Aqara 智能墙壁开关 H1|shortName=墙壁开关|sku=AQ-H1-01|marketPrice=#249|stock=#20|unit=个|hasJdLink=true|hasTaobao=true|updatedAt=2026-12-07T00:00:00.000Z',
      {
        brand: fx.kv('id=b1|name=Aqara|slug=aqara|logo=null'),
        category: fx.kv('id=c1|name=开关面板|slug=switch'),
        platforms: ['米家', 'Apple Home'],
        image: fx.kv('id=img-1|url=/media/switch.png|alt=开关主图'),
      },
    ) as Partial<CatalogProduct>,
  ),
  fx.makeCatalogProduct(
    fx.kv(
      'id=prod-no-jd-2|name=本地定制网关模块|shortName=null|sku=LOCAL-GW-02|price=#599|marketPrice=null|unit=台|deviceType=gateway|image=null|hasJdLink=false|updatedAt=2026-12-07T00:00:00.000Z',
      {
        brand: fx.kv('id=b2|name=Yeelight|slug=yeelight|logo=null'),
        category: fx.kv('id=c2|name=网络网关|slug=gateway'),
      },
    ) as Partial<CatalogProduct>,
  ),
]
const noJd = (spec: string): CatalogProduct => ({ ...SAMPLE_PRODUCTS[1]!, ...fx.kv(spec) })
const toPublicCatalogViewData = (items: CatalogProduct[]): PublicCatalogViewData => {
  let activeCount = 0
  const brandNames = new Set<string>()
  const groupsBySlug: PublicCatalogViewData['groupsBySlug'] = {}
  for (const p of items) {
    if (p.status !== 'active') continue
    activeCount += 1
    if (p.brand?.name) brandNames.add(p.brand.name)
    const slug = categoryOfType(p.deviceType)?.slug
    if (!slug) continue
    const bucket = (groupsBySlug[slug] ??= { total: 0, shown: [] })
    bucket.total += 1
    if (bucket.shown.length < 8) bucket.shown.push(p)
  }
  return { activeCount, brandCount: brandNames.size, groupsBySlug }
}

let dom: ReturnType<typeof fx.createDomHarness>
const preventAnchorNav = (ev: Event) => {
  if ((ev.target as HTMLElement | null)?.closest('a')) ev.preventDefault()
}
const assertZeroLeaks = (html: string) => fx.expectTexts(html, '', BANNED_LEAKS)
const clickBubble = (el: Element) =>
  act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })))

beforeEach(() => {
  dom = fx.createDomHarness()
  setActiveRightPanelMock.mockReset()
  localStorage.clear()
  cs.resetProductCardSizeForTest()
  document.addEventListener('click', preventAnchorNav)
})
afterEach(() => {
  document.removeEventListener('click', preventAnchorNav)
  dom.unmount()
  vi.clearAllMocks()
})

describe('ProductCatalog & /catalog jd.com 直达按钮', () => {
  function assertViewJdContract(itemSel: string, checkNoJdText = false) {
    const onOpen = vi.fn()
    dom.render(
      itemSel.includes('gallery') ? (
        <cat.ProductGalleryView items={SAMPLE_PRODUCTS} onOpen={onOpen} />
      ) : (
        <cat.ProductListView items={SAMPLE_PRODUCTS} onOpen={onOpen} />
      ),
    )

    const [items, jdLinks] = [
      dom.qa(itemSel),
      dom.qa<HTMLAnchorElement>('a[data-slot="jd-link-button"]'),
    ]
    expect([items.length, jdLinks.length]).toEqual([2, 1])
    expect(jdLinks[0]!.textContent?.trim()).toContain('jd.com')
    fx.expectAttrs(jdLinks[0], {
      href: '/go/p/prod-jd-1',
      target: '_blank',
      rel: 'noopener noreferrer',
      'aria-label': '在京东查看 Aqara 智能墙壁开关 H1',
    })
    expect([jdLinks[0]!.closest('button'), items[1]?.querySelector('a')]).toEqual([null, null])
    expect(items[1]?.innerHTML).not.toContain('/go/p/')
    if (checkNoJdText) expect(items[1]?.textContent).not.toContain('jd.com')

    clickBubble(jdLinks[0]!)
    expect(onOpen).not.toHaveBeenCalled()
    dom.click(items[0]!.querySelector('button')!)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('prod-jd-1')
    assertZeroLeaks(dom.el.innerHTML)
  }

  it('ProductGalleryView：仅 hasJdLink=true 渲染 jd.com 按钮且点击不触发 onOpen，hasJdLink=false 不渲染任何 /go/p/ 链接', () => {
    assertViewJdContract('[data-slot="product-gallery-card"]', true)
  })

  it('ProductListView：同样分离行按钮与 jd.com 按钮，保留对齐列且点击 jd.com 不触发 onOpen', () => {
    assertViewJdContract('[data-slot="product-list-row"]')
  })

  it('ProductCatalog 集成：点击 jd.com 不弹出详情抽屉，点击卡片才打开', () => {
    dom.render(<cat.ProductCatalog products={SAMPLE_PRODUCTS} view="gallery" canEdit={false} />)
    const jdBtn = dom.q<HTMLAnchorElement>('a[data-slot="jd-link-button"]')!
    expect(jdBtn).not.toBeNull()
    clickBubble(jdBtn)
    expect(dom.q('[data-testid="mock-detail-drawer"]')).toBeNull()

    dom.click('[data-slot="product-gallery-card"] button')
    expect(dom.q('[data-testid="mock-detail-drawer"]')?.textContent).toBe('Aqara 智能墙壁开关 H1')
  })

  it('PublicCatalogPage (/catalog)：已配置单品链接显示 jd.com 按钮且无旧「去京东查看」文案与联盟词泄露', async () => {
    vi.mocked(getPublicCatalogViewData).mockResolvedValueOnce(
      toPublicCatalogViewData(SAMPLE_PRODUCTS),
    )
    const html = renderToStaticMarkup(await PublicCatalogPage())
    fx.expectTexts(
      html,
      'href="/go/p/prod-jd-1"|jd.com',
      'href="/go/p/prod-no-jd-2"|去京东查看|复制淘宝同款口令',
    )
    assertZeroLeaks(html)
  })

  it('JdLinkButton 默认属性符合新标签安全外链规范', () => {
    fx.expectTexts(
      renderToStaticMarkup(<JdLinkButton productId="p-xyz" productName="测试单品" />),
      'href="/go/p/p-xyz"|target="_blank"|rel="noopener noreferrer"|aria-label="在京东查看 测试单品"|jd.com',
    )
  })

  it('工作区列表与公开图录序列化及 HTML 不包含任何京东直连字段或外链', async () => {
    const serialized = JSON.stringify(SAMPLE_PRODUCTS)
    expect(serialized).not.toContain('search.jd.com')
    vi.mocked(getPublicCatalogViewData).mockResolvedValueOnce(
      toPublicCatalogViewData(SAMPLE_PRODUCTS),
    )
    for (const html of [
      serialized,
      renderToStaticMarkup(<cat.ProductListView items={SAMPLE_PRODUCTS} onOpen={() => {}} />),
      renderToStaticMarkup(<cat.ProductGalleryView items={SAMPLE_PRODUCTS} onOpen={() => {}} />),
      renderToStaticMarkup(await PublicCatalogPage()),
    ])
      assertZeroLeaks(html)
  })
})

describe('ProductCatalog 卡片尺寸切换（小 / 中 / 大，默认小卡）与待查价护栏 (#469)', () => {
  const PENDING = noJd('id=prod-pending-3|name=智能毫米波雷达传感器 Pro|sku=RADAR-PRO-03|price=#0')
  const sizeView = (view: 'gallery' | 'list', products = [...SAMPLE_PRODUCTS, PENDING]) => (
    <>
      <cs.ProductCardSizeToggle view={view} />
      <cat.ProductCatalog products={products} view={view} canEdit={false} />
    </>
  )

  it('无本地存储与 SSR 首屏默认渲染「小」(sm) 高密度网格，并保留待查价不退化为 ¥0.00', () => {
    fx.expectTexts(
      renderToStaticMarkup(sizeView('gallery')),
      `data-card-size="${cs.DEFAULT_PRODUCT_CARD_SIZE}"|xl:grid-cols-6|待查价`,
      '¥0|¥0.00',
    )
  })

  it('点击 小 / 中 / 大 实时切换网格密度与 aria-pressed，持久化至 localStorage 且抽屉交互零破坏', () => {
    dom.render(sizeView('gallery'))
    const toggle = dom.slot('product-card-size-toggle')!
    const btn = (s: 'sm' | 'md' | 'lg') =>
      toggle.querySelector<HTMLButtonElement>(`button[data-card-size="${s}"]`)!
    const grid = () => dom.q<HTMLUListElement>('ul[data-slot="product-gallery-grid"]')!

    expect((['sm', 'md', 'lg'] as const).map((s) => btn(s).getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ])
    expect(grid().getAttribute('data-card-size')).toBe('sm')
    expect(grid().className).not.toContain('product-gallery-grid')
    expect(grid().className).toContain(cat.PRODUCT_GALLERY_GRID_CLASSES.sm)

    for (const s of ['md', 'lg'] as const) {
      dom.click(btn(s))
      expect(btn(s).getAttribute('aria-pressed')).toBe('true')
      expect(btn('sm').getAttribute('aria-pressed')).toBe('false')
      expect(grid().getAttribute('data-card-size')).toBe(s)
      expect(localStorage.getItem(cs.PRODUCT_CARD_SIZE_STORAGE_KEY)).toBe(s)
      expect(grid().className).toContain(cat.PRODUCT_GALLERY_GRID_CLASSES[s])
    }
    fx.expectTexts(grid().textContent, '待查价', '¥0')

    dom.click(grid().querySelector('[data-slot="product-gallery-card"] button')!)
    expect(dom.q('[data-testid="mock-detail-drawer"]')?.textContent).toBe('Aqara 智能墙壁开关 H1')

    cs.resetProductCardSizeForTest()
    dom.remount(sizeView('gallery', SAMPLE_PRODUCTS))
    expect(grid().getAttribute('data-card-size')).toBe('lg')
  })

  it('列表视图自动隐藏卡片尺寸控件且列表渲染零破坏', () => {
    dom.render(sizeView('list'))
    expect(dom.slot('product-card-size-toggle')).toBeNull()
    expect(dom.qa('[data-slot="product-list-row"]')).toHaveLength(3)
    fx.expectTexts(dom.el.textContent, '待查价', '¥0')
  })

  it('P1-6 (#475)：缺主图提供精致设备符号兜底占位，卡片标题固定 2 行截断并预留双行高度对齐价格底边', () => {
    dom.render(<cat.ProductGalleryView items={SAMPLE_PRODUCTS} onOpen={vi.fn()} cardSize="sm" />)
    expect(dom.slot('product-thumb-fallback')?.textContent).toContain('暂无主图')
    const titles = dom.qa('[data-slot="product-card-title"]')
    expect(titles).toHaveLength(2)
    for (const title of titles) fx.expectTexts(title.className, 'line-clamp-2|min-h-[2.75em]')
  })
})

describe('产品库极简清理：移除状态徽章且仅保留价格排序 (#570)', () => {
  const MIXED: CatalogProduct[] = [
    ...SAMPLE_PRODUCTS,
    noJd(
      'id=prod-inactive-3|name=历史面板灯 Pro|sku=OLD-PANEL-03|price=#299|status=inactive|hasJdLink=true',
    ),
    noJd('id=prod-pending-a|name=甲待查价控制器|sku=PEND-A-04|price=#0|status=inactive'),
    noJd('id=prod-pending-b|name=乙待查价面板|sku=PEND-B-05|price=#0|status=active'),
  ]

  it('画廊与列表视图绝不渲染「在售 / 已下架」状态徽章或状态列', () => {
    for (const html of [
      renderToStaticMarkup(<cat.ProductGalleryView items={MIXED} onOpen={() => {}} />),
      renderToStaticMarkup(<cat.ProductListView items={MIXED} onOpen={() => {}} />),
    ])
      fx.expectTexts(html, '历史面板灯 Pro', '在售|已下架|>状态<')
  })

  it('SortToggle 仅渲染「价格从低到高」与「价格从高到低」，无默认/名称/最近更新项', () => {
    const items = PRODUCT_SORTS.map((s) => ({
      ...s,
      href: `/products?sort=${s.value}`,
      active: s.value === 'price-asc',
    }))
    fx.expectTexts(
      renderToStaticMarkup(<SortToggle items={items} />),
      '价格从低到高|价格从高到低|aria-current="true"',
      '按名称排序|最近更新|默认排序',
    )
  })

  it('价格排序：默认与历史参数回落 price-asc，升/降序均可把待查价（0/无效价格）稳定排在末尾', () => {
    expect(
      ['', undefined, 'updated', 'name', 'price-asc', 'price-desc'].map(productSortOf),
    ).toEqual('price-asc|price-asc|price-asc|price-asc|price-asc|price-desc'.split('|'))
    const ids = (dir: 'price-asc' | 'price-desc') =>
      [...MIXED].sort((a, b) => compareProductsByPrice(a, b, dir)).map((p) => p.id)
    expect(ids('price-asc')).toEqual(
      'prod-jd-1|prod-inactive-3|prod-no-jd-2|prod-pending-a|prod-pending-b'.split('|'),
    )
    expect(ids('price-desc')).toEqual(
      'prod-no-jd-2|prod-inactive-3|prod-jd-1|prod-pending-a|prod-pending-b'.split('|'),
    )
  })
})
