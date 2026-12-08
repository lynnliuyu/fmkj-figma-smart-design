// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    prefetch?: boolean
  }) => (
    <a data-next-link="" href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized: _unoptimized,
    fill: _fill,
    priority: _priority,
    ...rest
  }: {
    src: string
    alt: string
    unoptimized?: boolean
    fill?: boolean
    priority?: boolean
  }) => <span role="img" aria-label={alt} data-image-src={src} {...rest} />,
}))

import { DemoStudioClient } from '@/components/demo/demo-studio-client'
import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import {
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  STAGE_CHAPTERS,
  computeReferenceQuoteTotal,
  formatCny,
  resolveHeroStageForChapter,
  resolveStageFromProgress,
} from '@/components/home-stage/stage-data'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { buildTwin3dIframeSrc } from '@/lib/twin3d-payload'

const UNRELEASED_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: null,
  mac: null,
}

const RELEASED_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: {
    version: '1.2.3',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'fanmeng-space-setup-1.2.3.exe',
        url: '/downloads/desktop/fanmeng-space-setup-1.2.3.exe',
        size: 98 * 1024 * 1024,
        arch: 'x64',
        format: 'exe',
      },
    ],
  },
  mac: {
    version: '1.2.3',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'fanmeng-space-1.2.3-arm64.dmg',
        url: '/downloads/desktop/fanmeng-space-1.2.3-arm64.dmg',
        size: 112 * 1024 * 1024,
        arch: 'arm64',
        format: 'dmg',
      },
      {
        file: 'fanmeng-space-1.2.3-x64.dmg',
        url: '/downloads/desktop/fanmeng-space-1.2.3-x64.dmg',
        size: 118 * 1024 * 1024,
        arch: 'x64',
        format: 'dmg',
      },
    ],
  },
}

describe('stage-data & twin-3d hero URL builder', () => {
  it('resolves all 7 stages and maps hero chapters + 3D visual modes accurately', () => {
    expect(STAGE_CHAPTERS).toHaveLength(7)
    expect(REFERENCE_RESIDENCE_ROOMS).toHaveLength(10)
    expect(REFERENCE_RESIDENCE_META.id).toBe('reference_residence_110')

    expect(resolveStageFromProgress(-0.1)).toBe(0)
    expect(resolveStageFromProgress(0)).toBe(0)
    expect(resolveStageFromProgress(0.2)).toBe(1)
    expect(resolveStageFromProgress(0.35)).toBe(2)
    expect(resolveStageFromProgress(0.5)).toBe(3)
    expect(resolveStageFromProgress(0.65)).toBe(4)
    expect(resolveStageFromProgress(0.8)).toBe(5)
    expect(resolveStageFromProgress(0.95)).toBe(6)
    expect(resolveStageFromProgress(1.5)).toBe(6)

    expect(resolveHeroStageForChapter(0, 'day')).toBe('plan_2d')
    expect(resolveHeroStageForChapter(1, 'day')).toBe('plan_2d')
    expect(resolveHeroStageForChapter(2, 'day')).toBe('normalize')
    expect(resolveHeroStageForChapter(3, 'day')).toBe('points')
    expect(resolveHeroStageForChapter(4, 'day')).toBe('3d_day')
    expect(resolveHeroStageForChapter(4, 'night')).toBe('3d_night')
    expect(resolveHeroStageForChapter(4, 'heating')).toBe('3d_heating')
    expect(resolveHeroStageForChapter(5, 'day')).toBe('quote')
    expect(resolveHeroStageForChapter(6, 'day')).toBe('closing')
  })

  it('builds clean embed=hero and interactive /demo iframe URLs for reference_residence_110', () => {
    const heroUrl = buildTwin3dIframeSrc({
      mode: 'hero',
      plan: REFERENCE_RESIDENCE_PLAN_ID,
      view: '2d',
      theme: 'sunny',
      intro: false,
      hostOrigin: 'https://fmkj.example.com',
    })
    expect(heroUrl).toContain('embed=hero')
    expect(heroUrl).toContain('plan=reference_residence_110')
    expect(heroUrl).toContain('view=2d')
    expect(heroUrl).toContain('theme=sunny')
    expect(heroUrl).toContain('intro=0')
    expect(heroUrl).toContain('origin=https%3A%2F%2Ffmkj.example.com')

    const demoUrl = buildTwin3dIframeSrc({
      mode: 'share',
      plan: REFERENCE_RESIDENCE_PLAN_ID,
      interactive: true,
      hostOrigin: 'https://fmkj.example.com',
      title: REFERENCE_RESIDENCE_META.fullTitle,
    })
    expect(demoUrl).toContain('embed=share')
    expect(demoUrl).toContain('plan=reference_residence_110')
    expect(demoUrl).not.toContain('perm=view')
  })

  it('keeps 10.7m×10.6m quote items free of internal model codes and commerce leaks', () => {
    const total = computeReferenceQuoteTotal(REFERENCE_RESIDENCE_QUOTE_ITEMS)
    expect(total).toBeGreaterThan(25000)
    expect(formatCny(total)).toMatch(/^¥[\d,]+$/)

    const joined = REFERENCE_RESIDENCE_QUOTE_ITEMS.map(
      (i) => `${i.systemName} ${i.productName} ${i.spec}`,
    ).join(' ')
    expect(joined).not.toMatch(/DEMO-[A-Z]/)
    expect(joined).not.toMatch(/智能[a-z][a-z0-9-]*设备/i)
    expect(joined).not.toMatch(/\bswitch-\d\b|\bdownlight\b|\bmotion-sensor\b|\btouch-panel\b/i)
  })
})

describe('CasaSerraHome SSR, twin-3d hero integration & smoke contracts', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('renders semantic brand, 6 workflow steps, /demo and /express CTAs, and web-mode /download contract', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    expect(container.textContent).toContain('繁梦空间')
    expect(container.textContent).toContain('10.7m×10.6m 改善三居')
    expect(container.textContent).toContain('进入示例项目（3D 空间）')
    expect(container.textContent).toContain('开始创建我的项目（上传平面图）')
    for (const step of STAGE_CHAPTERS.slice(1)) {
      expect(container.textContent).toContain(step.shortLabel)
    }

    // 普通浏览器：必须含 /download，且 section 内不得含指向 /projects 的「进入工作台」
    expect(container.querySelector('a[href="/download"]')).not.toBeNull()
    expect(container.querySelector('a[href="/demo"]')).not.toBeNull()
    expect(container.querySelector('a[href="/express"]')).not.toBeNull()
    const sectionProjectLinks = Array.from(
      container.querySelectorAll('section a[href="/projects"]'),
    )
    expect(sectionProjectLinks.filter((el) => el.textContent?.includes('进入工作台'))).toHaveLength(
      0,
    )

    // 未发布桌面端时 #desktop 不得出现 /downloads/desktop/ 直链
    const desktopSection = container.querySelector('#desktop')
    expect(desktopSection).not.toBeNull()
    expect(desktopSection?.querySelectorAll('a[href*="/downloads/desktop/"]')).toHaveLength(0)
    expect(desktopSection?.querySelector('a[href="/download"]')).not.toBeNull()
  })

  it('renders native direct download links (not next/link) and never shows 即将上线 when released', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={RELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const desktopSection = container.querySelector('#desktop')
    expect(desktopSection).not.toBeNull()
    expect(desktopSection?.textContent).not.toContain('即将上线')

    for (const path of [
      '/downloads/desktop/latest/windows',
      '/downloads/desktop/latest/mac-arm64',
      '/downloads/desktop/latest/mac-x64',
    ]) {
      const anchor = desktopSection?.querySelector(`a[href="${path}"]`)
      expect(anchor, path).not.toBeNull()
      expect(anchor?.hasAttribute('data-next-link')).toBe(false)
    }
  })

  it('shows 进入工作台 linking to /projects when desktopAllowed is true', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={true}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const projectLinks = Array.from(container.querySelectorAll('a[href="/projects"]'))
    expect(projectLinks.some((el) => el.textContent?.includes('进入工作台'))).toBe(true)
  })

  it('opens room dossier, switches 3D day/night/heating visual modes and owner/integrator quotes', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    // 房间档案抽屉
    const livingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('[ + ] 客厅'),
    )
    expect(livingBtn).toBeTruthy()
    act(() => {
      livingBtn!.click()
    })
    expect(container.querySelector('[aria-label="客厅全屋智能配置档案"]')).not.toBeNull()

    const closeRoomBtn = container.querySelector(
      'button[aria-label="关闭房间配置面板"]',
    ) as HTMLButtonElement | null
    act(() => {
      closeRoomBtn?.click()
    })
    expect(container.querySelector('[aria-label="客厅全屋智能配置档案"]')).toBeNull()

    // 3D 三态切换：白天 / 夜间 / 地暖透视
    const heatingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('地暖透视'),
    )
    expect(heatingBtn).toBeTruthy()
    act(() => {
      heatingBtn!.click()
    })
    expect(
      container.querySelector('[data-casa-serra-home]')?.getAttribute('data-visual-mode'),
    ).toBe('heating')

    // 报价清单双模式切换
    const openQuoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('展开 10.7m×10.6m 改善三居完整报价清单'),
    )
    expect(openQuoteBtn).toBeTruthy()
    act(() => {
      openQuoteBtn!.click()
    })

    const quoteDialog = container.querySelector('[data-slot="casa-serra-quote-drawer"]')
    expect(quoteDialog).not.toBeNull()
    expect(quoteDialog?.textContent).toContain(formatCny(computeReferenceQuoteTotal()))

    const integratorBtn = Array.from(quoteDialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('集成商留白报价'),
    )
    expect(integratorBtn).toBeTruthy()
    act(() => {
      integratorBtn!.click()
    })
    expect(quoteDialog?.textContent).toContain('待定价')
    expect(quoteDialog?.textContent).toContain('待填入报价')
  })
})

describe('/demo studio with native reference_residence_110 (10.7m×10.6m 改善三居)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('runs twin-3d reference_residence_110 natively when livePayload is null and renders aligned quote drawer', () => {
    act(() => {
      root.render(<DemoStudioClient livePayload={null} />)
    })

    const pageEl = container.querySelector('[data-slot="demo-studio-page"]')
    expect(pageEl?.getAttribute('data-source')).toBe('reference_residence_110')
    expect(pageEl?.textContent).toContain('10.7m×10.6m 改善三居')

    const iframe = container.querySelector('iframe')
    expect(iframe).not.toBeNull()
    expect(iframe?.getAttribute('src')).toContain('plan=reference_residence_110')
    expect(iframe?.getAttribute('src')).not.toContain('perm=view')

    const quoteTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('报价清单'),
    ) as HTMLButtonElement | undefined
    expect(quoteTab).toBeTruthy()
    act(() => {
      quoteTab!.click()
    })

    const quoteDrawer = container.querySelector('[data-slot="demo-quote-drawer"]')
    expect(quoteDrawer).not.toBeNull()
    expect(quoteDrawer?.textContent).toContain('113.4 m²')
    expect(quoteDrawer?.textContent).toContain('分室水地暖智能温控器与电热执行器套装')
  })
})
