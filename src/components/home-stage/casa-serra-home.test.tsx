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
    ...rest
  }: {
    src: string
    alt: string
    unoptimized?: boolean
  }) => <span role="img" aria-label={alt} data-image-src={src} {...rest} />,
}))

vi.mock('next/dynamic', () => ({
  default: () => {
    return function MockDynamicCanvas() {
      return <div data-testid="mock-webgl-canvas" />
    }
  },
}))

import { createStaticDemoTwinPayload } from '@/components/demo/demo-fallback-payload'
import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import {
  STAGE_CHAPTERS,
  STAGE_QUOTE_ITEMS,
  computeReferenceQuoteTotal,
  formatCny,
  rangeProgress,
  resolveStageFromProgress,
  smoothstep01,
} from '@/components/home-stage/stage-data'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { normalizeTwin3dShell } from '@/lib/twin3d-payload'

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

describe('stage-data pure helpers', () => {
  it('resolves all 7 stages monotonically across [0, 1]', () => {
    expect(STAGE_CHAPTERS).toHaveLength(7)
    expect(resolveStageFromProgress(-0.1)).toBe(0)
    expect(resolveStageFromProgress(0)).toBe(0)
    expect(resolveStageFromProgress(0.2)).toBe(1)
    expect(resolveStageFromProgress(0.35)).toBe(2)
    expect(resolveStageFromProgress(0.5)).toBe(3)
    expect(resolveStageFromProgress(0.65)).toBe(4)
    expect(resolveStageFromProgress(0.8)).toBe(5)
    expect(resolveStageFromProgress(0.95)).toBe(6)
    expect(resolveStageFromProgress(1.5)).toBe(6)
  })

  it('computes rangeProgress, smoothstep01 and quote totals accurately', () => {
    expect(rangeProgress(0.5, 0.25, 0.75)).toBeCloseTo(0.5, 5)
    expect(rangeProgress(0.1, 0.25, 0.75)).toBe(0)
    expect(rangeProgress(0.9, 0.25, 0.75)).toBe(1)
    expect(smoothstep01(0)).toBe(0)
    expect(smoothstep01(0.5)).toBe(0.5)
    expect(smoothstep01(1)).toBe(1)

    const total = computeReferenceQuoteTotal(STAGE_QUOTE_ITEMS)
    expect(total).toBeGreaterThan(20000)
    expect(formatCny(total)).toMatch(/^¥[\d,]+$/)
  })
})

describe('CasaSerraHome SSR & interactive contracts', () => {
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
    expect(container.textContent).toContain('每一套全屋智能，都始于一张平面图。')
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
      // 严禁走 next/link，避免 App Router 预取大体积安装包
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

  it('opens room dossier drawer and switches owner/integrator quote modes cleanly', () => {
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

    const openQuoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('展开完整 11 项分系统报价清单'),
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

describe('/demo static fallback payload', () => {
  it('produces a valid normalized Twin3dShell with clean rooms and points', () => {
    const payload = createStaticDemoTwinPayload()
    const normalized = normalizeTwin3dShell(payload.shell, { redactForShare: true })
    expect(normalized).not.toBeNull()
    expect(normalized?.walls.length).toBeGreaterThanOrEqual(6)
    expect(payload.points?.length).toBeGreaterThanOrEqual(10)
    expect(payload.areas?.length).toBeGreaterThanOrEqual(3)

    const visibleStrings = (payload.points ?? [])
      .map((p) => `${p.productName ?? ''} ${p.categoryName ?? ''}`)
      .join(' ')
    expect(visibleStrings).not.toMatch(/DEMO-[A-Z]/)
    expect(visibleStrings).not.toMatch(/智能[a-z][a-z0-9-]*设备/i)
  })
})
