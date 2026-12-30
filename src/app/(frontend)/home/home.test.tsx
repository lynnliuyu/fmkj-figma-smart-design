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

const SAMPLE_ECO_COUNTS = {
  mijia: 12,
  aqara: 5,
  'apple-home': 4,
  harmony: 0,
  knx: 0,
}

describe('/home 旗舰主首页（Issue #809 / #813）', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    dom = fx.createDomHarness('div')
  })

  afterEach(() => {
    dom.unmount()
    vi.restoreAllMocks()
  })

  it('NAV 包含 6 项清爽入口（首页 / 3D 演示 / 智能生态 / 方案手册 / 接单大厅 / 专业版）', () => {
    expect(NAV.map((item) => [item.label, item.href])).toEqual([
      ['首页', '/home'],
      ['3D 演示', '/'],
      ['智能生态', '/ecosystems'],
      ['方案手册', '/guide'],
      ['接单大厅', '/install-hall'],
      ['专业版', '/download'],
    ])
    const navHtml = renderToStaticMarkup(<LandingNav desktopAllowed={false} />)
    expect(navHtml).toContain('href="/home"')
    expect(navHtml).toContain('href="/ecosystems"')
    expect(navHtml).toContain('data-action="landing-wechat-toggle"')
    expect(navHtml).toContain('开始创作')
  })

  it('空产品库诚实显示「待上架同步」与「待选型」（零假数据/零假价格）', () => {
    const data = buildHomeHubData([])
    expect(data.activeCatalogCount).toBe(0)
    expect(data.demos.every((d) => d.totalPriceYuan === null && d.pendingLineCount > 0)).toBe(true)

    const html = renderToStaticMarkup(<HomeHubView {...data} desktopAllowed={false} />)
    expect(html).toContain('待上架同步')
    expect(html).toContain('待选型')
    expect(html).toContain('前装定制')
    expect(html).not.toMatch(/29,?535|50,?203|REF-|XLSX-CLEAN|union-click/)
  })

  it('渲染满幅摄影首屏、五大生态 Bento 摄影画廊、3D⇄2D 样板卡与四大光影体验墙', () => {
    const data = buildHomeHubData(REAL_CATALOG, SAMPLE_ECO_COUNTS, 26)
    expect(data.activeCatalogCount).toBe(26)
    expect(data.demos[0]?.render3dUrl).toBe('/editorial/3d/demo-110-3d-night.webp')
    expect(data.demos[1]?.render3dUrl).toBe('/editorial/3d/demo-180-3d-sunset.webp')

    const html = renderToStaticMarkup(<HomeHubView {...data} desktopAllowed={false} />)
    expect(html).toContain('好方案，')
    expect(html).toContain('先看清光影与账单，')
    expect(html).toContain('再动第一锤。')
    expect(html).toContain('26 款在售真品连通')
    expect(html).toContain('/editorial/photos/home-hero-villa.jpg')
    for (const slug of ['mijia', 'aqara', 'apple-home', 'harmony', 'knx']) {
      expect(html).toContain(`href="/ecosystems/${slug}"`)
    }
    expect(html).toContain('12 款在售')
    expect(html).toContain('5 款在售')
    expect(html).toContain('4 款在售')
    expect(html).toContain('href="/demo/110?from=/home"')
    expect(html).toContain('href="/demo/180?from=/home"')
    expect(html).toContain('href="/guide?from=/home"')
    expect(html).toContain('href="/express"')
    expect(html).toContain('href="/install-hall"')
    expect(html).toContain('href="/partners"')
    expect(html).toContain('href="/download"')
    expect(html).toContain('href="/projects"')
    expect(html).toContain('无主灯层次光影')
    expect(html).toContain('归家迎宾与安防')
    expect(html).toContain('餐厨与无感传感')
    expect(html).toContain('静谧茶室与场景联动')
    expect(html).toContain('15.2m × 19.7m · 单层双车位独栋 · 15 间功能区')
    expect(html).not.toContain('三层独栋')
    expect(html).not.toContain('1F / 2F / 3F')
  })

  it('双样板卡支持 3D 实景 ⇄ 2D 建筑图纸等比切换，且 ¥20 专家与微信弹窗展示双二维码', () => {
    const data = buildHomeHubData(REAL_CATALOG, SAMPLE_ECO_COUNTS, 26)
    dom.render(<HomeHubView {...data} desktopAllowed={false} />)

    // 默认 3D 实景，点击切换为 2D 图纸后使用 object-contain 与真实 floor url（110㎡ + 180㎡ 单层双车位）
    expect(dom.q('[data-slot="home-demo-card-110"] img')?.getAttribute('src')).toBe(
      '/editorial/3d/demo-110-3d-night.webp',
    )
    const toggle110_2d = dom
      .qa('[data-slot="home-demo-toggle-110"] button')
      .find((b) => b.textContent?.includes('2D 图纸'))!
    dom.click(toggle110_2d)
    const floorImg110 = dom.q('[data-slot="home-demo-card-110"] img')
    expect(floorImg110?.getAttribute('src')).toBe('/brand/reference-floorplan-2d.jpg')
    expect(floorImg110?.getAttribute('width')).toBe('736')
    expect(floorImg110?.getAttribute('height')).toBe('981')
    expect(floorImg110?.className).toContain('object-contain')

    const toggle180_2d = dom
      .qa('[data-slot="home-demo-toggle-180"] button')
      .find((b) => b.textContent?.includes('2D 图纸'))!
    dom.click(toggle180_2d)
    const floorImg180 = dom.q('[data-slot="home-demo-card-180"] img')
    expect(floorImg180?.getAttribute('src')).toBe('/brand/villa-garage-180-2d.png')
    expect(floorImg180?.getAttribute('width')).toBe('1200')
    expect(floorImg180?.getAttribute('height')).toBe('1498')
    expect(floorImg180?.className).toContain('object-contain')

    // 专家 / 微信双码轻弹窗
    expect(dom.slot('wechat-contact-modal')).toBeNull()
    dom.click('[data-action="home-expert-modal"]')
    const expert = dom.slot('wechat-contact-modal')
    expect(expert?.getAttribute('data-variant')).toBe('expert')
    expect(expert?.querySelector('img[src="/brand/wechat-contact-qr.jpg"]')).not.toBeNull()
    expect(expert?.querySelector('img[src="/brand/dreamstars-miniapp-code.jpg"]')).not.toBeNull()
    dom.click('[aria-label="关闭弹窗"]')
    expect(dom.slot('wechat-contact-modal')).toBeNull()

    dom.click('[data-action="home-wechat-modal"]')
    expect(dom.slot('wechat-contact-modal')?.getAttribute('data-variant')).toBe('contact')
  })
})
