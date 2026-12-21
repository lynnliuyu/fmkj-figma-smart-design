// @vitest-environment happy-dom
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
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

import { HomeHubView } from '@/app/(frontend)/home/_components/home-hub-view'
import { buildHomeHubData } from '@/app/(frontend)/home/_lib/build-home-hub-data'
import { LandingNav } from '@/components/landing/landing-nav'
import { NAV } from '@/lib/landing-nav'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import * as fx from '@/test-utils/ui-fixtures'

const REAL_CATALOG: PlannerCatalogItem[] = [
  {
    id: 'p-dl',
    name: 'Yeelight T3 智能筒灯',
    sku: 'YL-T3',
    deviceType: 'downlight',
    priceYuan: 129,
    unit: '套',
    brand: 'Yeelight',
    imageUrl: '/api/media/file/t3.png',
    hasJdLink: true,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: true,
  },
  {
    id: 'p-sw2',
    name: '米家双键智能开关',
    sku: 'MJ-SW2',
    deviceType: 'switch-2',
    priceYuan: 159,
    unit: '个',
    brand: '小米',
    imageUrl: '/api/media/file/sw2.png',
  },
]

describe('/home 功能主首页（Issue #809）', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    dom = fx.createDomHarness('div')
  })

  afterEach(() => {
    dom.unmount()
    vi.restoreAllMocks()
  })

  it('NAV 统一指向 /home 首页与 / 3D 演示并保留方案手册、接单大厅、专业版', () => {
    expect(NAV.map((item) => [item.label, item.href])).toEqual([
      ['首页', '/home'],
      ['3D 演示', '/'],
      ['方案手册', '/guide'],
      ['接单大厅', '/install-hall'],
      ['专业版', '/download'],
    ])
    const navHtml = renderToStaticMarkup(<LandingNav desktopAllowed={false} />)
    expect(navHtml).toContain('href="/home"')
    expect(navHtml).toContain('data-action="landing-wechat-toggle"')
    expect(navHtml).toContain('开始创作')
  })

  it('空产品库诚实显示「产品库暂未上架在售商品」与「待选型」（零假数据/零假价格）', () => {
    const data = buildHomeHubData([])
    expect(data.activeCatalogCount).toBe(0)
    expect(data.demos.every((d) => d.totalPriceYuan === null && d.pendingLineCount > 0)).toBe(true)

    const html = renderToStaticMarkup(<HomeHubView {...data} desktopAllowed={false} />)
    expect(html).toContain('产品库暂未上架在售商品')
    expect(html).toContain('待选型')
    expect(html).not.toMatch(/29,?535|50,?203|REF-|XLSX-CLEAN|costPrice|union-click/)
  })

  it('实时目录直连计算真品数、样板点数、总价、等比缩略图与 ?from=/home 回流链接', () => {
    const data = buildHomeHubData(REAL_CATALOG)
    expect(data.activeCatalogCount).toBe(2)
    expect(data.demos[0]?.detailHref).toBe('/demo/110?from=/home')
    expect(data.demos[1]?.detailHref).toBe('/demo/180?from=/home')
    expect(data.demos[0]?.totalPriceYuan).toBeGreaterThan(0)
    expect(data.demos[1]?.totalPriceYuan).toBeGreaterThan(0)

    const html = renderToStaticMarkup(<HomeHubView {...data} desktopAllowed={false} />)
    expect(html).toContain('2 款在售真品实时连通')
    expect(html).toContain('href="/demo/110?from=/home"')
    expect(html).toContain('href="/demo/180?from=/home"')
    expect(html).toContain('href="/guide?from=/home"')
    expect(html).toContain('href="/express"')
    expect(html).toContain('href="/install-hall"')
    expect(html).toContain('href="/partners"')
    expect(html).toContain('href="/download"')
    expect(html).toContain('href="/projects"')
    expect(html).toContain('object-contain')
    expect(html).toContain('width="736" height="981"')
    expect(html).toContain('width="1200" height="1500"')
  })

  it('¥20 专家审方案与微信/小程序轻弹窗均真实展示双二维码', () => {
    const data = buildHomeHubData(REAL_CATALOG)
    dom.render(<HomeHubView {...data} desktopAllowed={false} />)
    expect(dom.slot('wechat-contact-modal')).toBeNull()

    dom.click('[data-action="home-expert-modal"]')
    const expert = dom.slot('wechat-contact-modal')
    expect(expert?.getAttribute('data-variant')).toBe('expert')
    expect(expert?.textContent).toContain('¥20 / 次')
    expect(expert?.querySelector('img[src="/brand/wechat-contact-qr.jpg"]')).not.toBeNull()
    expect(expert?.querySelector('img[src="/brand/dreamstars-miniapp-code.jpg"]')).not.toBeNull()

    dom.click('[aria-label="关闭弹窗"]')
    expect(dom.slot('wechat-contact-modal')).toBeNull()

    dom.click('[data-action="home-wechat-modal"]')
    const contact = dom.slot('wechat-contact-modal')
    expect(contact?.getAttribute('data-variant')).toBe('contact')
    expect(contact?.querySelector('img[src="/brand/wechat-contact-qr.jpg"]')).not.toBeNull()
    expect(contact?.querySelector('img[src="/brand/dreamstars-miniapp-code.jpg"]')).not.toBeNull()
  })
})
