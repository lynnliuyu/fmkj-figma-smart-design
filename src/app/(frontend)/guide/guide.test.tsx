// @vitest-environment happy-dom
import React, { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CatalogProduct } from '@/lib/cached-data'
import { createDomHarness } from '@/test-utils/ui-fixtures'

const mockGetCatalog = vi.hoisted(() => vi.fn<() => Promise<CatalogProduct[]>>())
const mockCanRequestAccessWorkspace = vi.hoisted(() => vi.fn<() => Promise<boolean>>())
const mockToast = vi.hoisted(() => vi.fn())

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt?: string; src?: string }) =>
    React.createElement('img', { alt: alt ?? '', src: src ?? '' }),
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: Record<string, unknown> & { href: string }) =>
    React.createElement('a', { href, ...rest }, children as React.ReactNode),
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/guide',
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => mockToast,
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: mockGetCatalog,
}))

vi.mock('@/lib/workspace-access-server', () => ({
  canRequestAccessWorkspace: mockCanRequestAccessWorkspace,
}))

import { GuideInteractive } from './_components/guide-interactive'
import {
  GUIDE_CATEGORY_GUIDES,
  GUIDE_CONSTRUCTION_PHASES,
  GUIDE_ECOSYSTEMS,
  GUIDE_FAQS,
} from './_data/guide-content'
import { projectGuideCatalogProducts } from './_lib/guide-products'
import SmartHomeGuidePage from './page'

function makeProduct(
  overrides: Partial<CatalogProduct> & Record<string, unknown> = {},
): CatalogProduct {
  return {
    id: 'prod-1',
    name: 'Aqara 妙控开关 S1E',
    price: 299,
    unit: '个',
    status: 'active',
    deviceType: 'switch-2',
    categorySlug: 'switch',
    brand: { id: 'b1', name: 'Aqara', slug: 'aqara' },
    category: { id: 'c1', name: '智能开关', slug: 'switch' },
    platforms: ['Apple Home', '米家'],
    hasJdLink: true,
    hasTaobaoUrl: true,
    hasTaobao: true,
    image: { url: '/media/s1e.jpg', alt: 'S1E' },
    ...overrides,
  } as CatalogProduct
}

describe('Issue #802 · 《我应该如何制作我的智能家居方案》公开交互手册', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCanRequestAccessWorkspace.mockResolvedValue(false)
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('projectGuideCatalogProducts 严守 active 过滤、7 品类分组、空类零假数据与敏感字段差分无干涉', () => {
    const publicAllowlist = [
      'id',
      'name',
      'brandName',
      'deviceTypeName',
      'price',
      'unit',
      'platforms',
      'imageUrl',
      'hasJdLink',
      'hasTaobaoUrl',
      'hasTaobaoTpwd',
    ].sort()

    const baseCatalog: CatalogProduct[] = [
      makeProduct({
        id: 'sw-low',
        name: '基础单键开关',
        price: 0,
        hasJdLink: false,
        hasTaobaoUrl: false,
        hasTaobao: false,
        image: null,
      }),
      makeProduct({
        id: 'sw-high',
        name: '零火双键旗舰开关',
        price: 199,
        hasJdLink: true,
        hasTaobaoUrl: true,
        hasTaobao: true,
      }),
      makeProduct({
        id: 'sw-draft',
        name: '已下架内部测试开关',
        status: 'inactive',
        price: 99,
      }),
      makeProduct({
        id: 'light-1',
        name: '恒流防眩射灯 12W',
        deviceType: 'spotlight',
        categorySlug: 'lighting',
        price: 168,
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobao: false,
      }),
      makeProduct({
        id: 'curtain-1',
        name: '静音窗帘电机',
        deviceType: 'curtain-motor',
        categorySlug: 'curtain',
        price: 499,
      }),
      makeProduct({
        id: 'appliance-1',
        name: '全能基站扫地机器人',
        deviceType: 'other',
        categorySlug: 'other',
        price: 3299,
      }),
      makeProduct({
        id: 'sensor-1',
        name: '24GHz 毫米波人在传感器',
        deviceType: 'presence-sensor',
        categorySlug: 'sensor',
        price: 189,
      }),
      makeProduct({
        id: 'lock-1',
        name: '3D 结构光智能门锁',
        deviceType: 'smart-lock',
        categorySlug: 'lock',
        price: 1999,
      }),
      makeProduct({
        id: 'gw-1',
        name: '中枢网关有线版',
        deviceType: 'hub-gateway',
        categorySlug: 'gateway',
        price: 349,
      }),
    ]

    const canaryCatalog: CatalogProduct[] = baseCatalog.map((item) => ({
      ...item,
      cost: 77.77,
      costPrice: 88.88,
      jdUrl: 'https://union-click.jd.com/secret-affiliate',
      jdSkuId: 'SECRET_JD_999',
      jdAffiliateUrl: 'https://u.jd.com/canary',
      tbUrl: 'https://s.click.taobao.com/secret-affiliate',
      tbItemId: 'SECRET_TB_888',
      tbTpwd: '￥CANARY_SECRET_TPWD￥',
      stock: 42,
      sku: 'INTERNAL-SKU-999',
    })) as CatalogProduct[]

    const resA = projectGuideCatalogProducts(baseCatalog)
    const resB = projectGuideCatalogProducts(canaryCatalog)

    // 差分无干涉：携带内部敏感字段前后输出完全一致
    expect(resB).toStrictEqual(resA)

    // 剔除 inactive 商品：9 条输入中 8 条 active
    expect(resA.activeTotal).toBe(8)
    expect(resA.byCategory.switches.totalCount).toBe(2)
    expect(resA.byCategory.switches.items[0]?.id).toBe('sw-high')
    expect(resA.byCategory.switches.items[1]?.id).toBe('sw-low')
    expect(resA.byCategory.switches.items[1]?.price).toBeNull()

    // 窗帘电机 + 扫地机归入智能大家电与生活设备
    expect(resA.byCategory.appliances.items.map((x) => x.id).sort()).toEqual([
      'appliance-1',
      'curtain-1',
    ])

    // 未上架的拓展品类严守 0 假数据
    expect(resA.byCategory.extension.totalCount).toBe(0)
    expect(resA.byCategory.extension.items).toEqual([])

    // 每个输出对象严格匹配白名单键集合
    for (const guide of GUIDE_CATEGORY_GUIDES) {
      for (const item of resA.byCategory[guide.id].items) {
        expect(Object.keys(item).sort()).toEqual(publicAllowlist)
      }
    }
  })

  it('SmartHomeGuidePage 免登录服务端直出全部 5 大章节、真库跳转入口且零敏感泄露与零假商品', async () => {
    mockGetCatalog.mockResolvedValue([
      makeProduct({
        id: 'real-sw-01',
        name: '米家零火三键开关 Pro',
        price: 129,
        hasJdLink: true,
        hasTaobaoUrl: true,
        hasTaobao: true,
        cost: 51.23,
        costPrice: 51.23,
        jdAffiliateUrl: 'https://u.jd.com/CANARY_DO_NOT_LEAK',
        tbUrl: 'https://s.click.taobao.com/CANARY_TB_DO_NOT_LEAK',
        tbTpwd: '￥CANARY_TPWD_DO_NOT_LEAK￥',
      }),
      makeProduct({
        id: 'off-sw-02',
        name: '绝不应出现的下架商品',
        status: 'archived',
        price: 99,
      }),
    ])

    const element = await SmartHomeGuidePage({
      searchParams: Promise.resolve({ from: '/' }),
    })
    const html = renderToStaticMarkup(element)

    // 1. 头部、5 章节、5 生态、7 品类、4 阶段、10 FAQ、转化闭环齐全（from=/ 精确返回 3D 演示）
    expect(html).toContain('我应该如何制作我的智能家居方案')
    expect(html).toContain('返回 3D 演示')
    expect(GUIDE_ECOSYSTEMS).toHaveLength(5)
    for (const eco of GUIDE_ECOSYSTEMS) {
      expect(html).toContain(eco.name)
    }
    expect(GUIDE_CATEGORY_GUIDES).toHaveLength(7)
    for (const cat of GUIDE_CATEGORY_GUIDES) {
      expect(html).toContain(cat.title)
    }
    expect(GUIDE_CONSTRUCTION_PHASES).toHaveLength(4)
    for (const phase of GUIDE_CONSTRUCTION_PHASES) {
      expect(html).toContain(phase.title)
    }
    expect(GUIDE_FAQS).toHaveLength(10)
    for (const faq of GUIDE_FAQS) {
      expect(html).toContain(faq.question)
    }

    // 2. 底部自然转化闭环入口
    expect(html).toContain('href="/express"')
    expect(html).toContain('href="/demo/110"')
    expect(html).toContain('href="/demo/180"')
    expect(html).toContain('href="/install-hall"')

    // 3. 真库商品复用安全同域购买跳转，下架商品绝不出现，空品类如实展示说明
    expect(html).toContain('米家零火三键开关 Pro')
    expect(html).toContain('href="/go/p/real-sw-01"')
    expect(html).toContain('href="/go/p/real-sw-01/tb"')
    expect(html).toContain('data-slot="buy-tb-tpwd-btn"')
    expect(html).not.toContain('绝不应出现的下架商品')
    expect(html).toContain('暂无匹配在售参考商品（后台上架后自动同步展示）')

    // 4. 严禁泄露任何成本/原始联盟链接/淘口令明文
    expect(html).not.toContain('51.23')
    expect(html).not.toContain('CANARY_DO_NOT_LEAK')
    expect(html).not.toContain('CANARY_TB_DO_NOT_LEAK')
    expect(html).not.toContain('CANARY_TPWD_DO_NOT_LEAK')
    expect(html).not.toContain('costPrice')
    expect(html).not.toContain('union-click.jd.com')
    expect(html).not.toContain('s.click.taobao.com')
  })

  it('GuideInteractive 交互闭环：生态阶段筛选、品类筛选、施工核对勾选、FAQ 折叠与 ¥20 顾问弹窗', async () => {
    const projected = projectGuideCatalogProducts([
      makeProduct({ id: 'sw-1', name: '零火双键开关' }),
      makeProduct({
        id: 'lt-1',
        name: '智能防眩筒灯',
        deviceType: 'downlight',
        categorySlug: 'lighting',
        price: 128,
      }),
    ])

    const dom = createDomHarness()
    dom.render(
      <GuideInteractive
        from="/"
        activeProductTotal={projected.activeTotal}
        buyableProductTotal={projected.buyableTotal}
        productsByCategory={projected.byCategory}
      />,
    )

    // 1. 阶段筛选：精装改造隐藏毛坯专属（华为 PLC / KNX）
    expect(dom.el.querySelectorAll('[data-slot="guide-ecosystem-card"]')).toHaveLength(5)
    await act(async () => {
      dom.q<HTMLButtonElement>('[data-slot="guide-stage-filter-finished"]')?.click()
    })
    const finishedCards = dom.el.querySelectorAll('[data-slot="guide-ecosystem-card"]')
    expect(finishedCards).toHaveLength(3)
    expect(dom.el.textContent).not.toContain('华为鸿蒙智家（PLC 有线）')
    expect(dom.el.textContent).not.toContain('KNX 国际总线标准')

    // 2. 品类筛选
    await act(async () => {
      dom.q<HTMLButtonElement>('[data-slot="guide-category-tab-lighting"]')?.click()
    })
    expect(dom.q('[data-slot="guide-category-section-lighting"]')).not.toBeNull()
    expect(dom.q('[data-slot="guide-category-section-switches"]')).toBeNull()

    // 3. 施工核对清单勾选与重置
    const totalChecks = GUIDE_CONSTRUCTION_PHASES.reduce((s, p) => s + p.items.length, 0)
    expect(dom.q('[data-slot="guide-checklist-progress"]')?.textContent).toContain(
      `已核对 0 / ${totalChecks} 项`,
    )
    const firstCheckId = GUIDE_CONSTRUCTION_PHASES[0].items[0].id
    await act(async () => {
      dom.q<HTMLButtonElement>(`[data-slot="guide-check-${firstCheckId}"]`)?.click()
    })
    expect(dom.q('[data-slot="guide-checklist-progress"]')?.textContent).toContain(
      `已核对 1 / ${totalChecks} 项`,
    )

    // 4. FAQ 展开/收起
    const secondFaqId = GUIDE_FAQS[1].id
    const secondFaqBtn = dom.q<HTMLButtonElement>(`[data-slot="guide-faq-${secondFaqId}"] button`)
    expect(secondFaqBtn?.getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      secondFaqBtn?.click()
    })
    expect(secondFaqBtn?.getAttribute('aria-expanded')).toBe('true')

    // 5. ¥20 专属顾问弹窗
    expect(document.querySelector('[aria-label="¥20 专家 1 对 1 审方案改报价"]')).toBeNull()
    await act(async () => {
      dom.q<HTMLButtonElement>('[data-slot="guide-cta-advisor"]')?.click()
    })
    const dlg = document.querySelector('[aria-label="¥20 专家 1 对 1 审方案改报价"]')
    expect(dlg?.textContent).toContain('¥20 / 次')
    expect(dlg?.textContent).toContain('智能玩家-L宇')
    expect(dlg?.querySelector('img[src="/brand/wechat-contact-qr.jpg"]')).not.toBeNull()
    expect(dlg?.querySelector('img[src="/brand/dreamstars-miniapp-code.jpg"]')).not.toBeNull()

    dom.unmount()
  })
})
