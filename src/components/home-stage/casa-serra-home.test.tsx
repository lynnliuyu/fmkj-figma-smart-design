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

import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import {
  HERO_MORPH_STAGES,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  STAGE_CHAPTERS,
  computeReferenceQuoteTotal,
  formatCny,
  resolveHeroMorphStage,
  resolveHeroStageForChapter,
  resolveStageFromProgress,
} from '@/components/home-stage/stage-data'
import { ICP_FILING_NUMBER, ICP_FILING_URL } from '@/lib/brand'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { buildTwin3dIframeSrc, EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'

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

    // Continuous 4-stage Apple hero morph resolution
    expect(HERO_MORPH_STAGES).toHaveLength(4)
    expect(resolveHeroMorphStage(0).id).toBe('normalize')
    expect(resolveHeroMorphStage(0.2).id).toBe('normalize')
    expect(resolveHeroMorphStage(0.45).id).toBe('furniture')
    expect(resolveHeroMorphStage(0.7).id).toBe('walls')
    expect(resolveHeroMorphStage(0.95).id).toBe('devices')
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

    expect(joined).toContain('10 寸')
    expect(joined).toContain('4 寸')
    expect(joined).toContain('单开×4 + 双开×3')
    expect(joined).toContain('三开×3 + 四开×2')
    const singleDoubleItem = REFERENCE_RESIDENCE_QUOTE_ITEMS.find((i) => i.id === 'rr-q3')
    const tripleQuadItem = REFERENCE_RESIDENCE_QUOTE_ITEMS.find((i) => i.id === 'rr-q4')
    expect(singleDoubleItem?.qty).toBe(7)
    expect(tripleQuadItem?.qty).toBe(5)
    const roomSwitchQty = REFERENCE_RESIDENCE_ROOMS.reduce(
      (sum, room) =>
        sum +
        room.devices.filter((d) => d.subsystem === 'switch').reduce((acc, d) => acc + d.qty, 0),
      0,
    )
    const quoteSwitchQty = REFERENCE_RESIDENCE_QUOTE_ITEMS.filter(
      (i) => i.subsystem === 'switch',
    ).reduce((sum, i) => sum + i.qty, 0)
    expect(roomSwitchQty).toBe(15)
    expect(quoteSwitchQty).toBe(roomSwitchQty)
    const wifiItem = REFERENCE_RESIDENCE_QUOTE_ITEMS.find((i) => i.subsystem === 'wifi')
    expect(wifiItem?.qty).toBeGreaterThanOrEqual(7)
    const purifierItem = REFERENCE_RESIDENCE_QUOTE_ITEMS.find((i) => i.id === 'rr-q13')
    expect(purifierItem).toBeDefined()
    expect(purifierItem?.qty).toBe(1)
    expect(purifierItem?.referenceUnitPrice).toBe(1699)
    expect(total).toBe(44080)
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

  it('renders single-track 3D homepage with no #closing-section, autoplay trigger, ICP filing, and web-mode #desktop contract', () => {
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

    const text = container.textContent ?? ''
    expect(text).toContain('繁梦空间')
    expect(text).toContain('10.7m × 10.6m 改善三居')
    expect(text).toContain('每一套全屋智能')
    expect(text).toContain('查看方案')
    expect(text).toContain('自动演进')
    expect(text).toContain('28 件')
    expect(text).toContain('58 处')

    // Round 3 硬门禁：不再下拉到 #closing-section，首页停在 3D 自由探索；无顶栏，零「右侧」「鼠标」
    expect(container.querySelector('#closing-section')).toBeNull()
    expect(container.querySelector('[data-slot="hero-scroll-track"]')).not.toBeNull()
    expect(container.querySelector('header')).toBeNull()
    expect(container.querySelector('[data-slot="desktop-left-rail"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="desktop-right-rail"]')).not.toBeNull()
    expect(container.querySelector('[data-action="toggle-autoplay"]')).not.toBeNull()
    expect(text).not.toContain('右侧')
    expect(text).not.toContain('鼠标')
    expect(text).not.toContain('DWG · FMKJ-A10')

    // 工信部 ICP 备案链接合规校验
    const icpAnchor = container.querySelector(`a[href="${ICP_FILING_URL}"]`)
    expect(icpAnchor).not.toBeNull()
    expect(icpAnchor?.textContent).toContain(ICP_FILING_NUMBER)
    expect(icpAnchor?.getAttribute('target')).toBe('_blank')
    expect(icpAnchor?.getAttribute('rel')).toContain('noopener')

    // 普通浏览器：必须含 /download、/express，零 /demo 入口，且不得含指向 /projects 的「进入工作台」
    expect(container.querySelector('a[href="/download"]')).not.toBeNull()
    expect(container.querySelector('a[href="/express"]')).not.toBeNull()
    expect(container.querySelector('a[href="/demo"]')).toBeNull()
    const projectLinks = Array.from(container.querySelectorAll('a[href="/projects"]'))
    expect(projectLinks.filter((el) => el.textContent?.includes('进入工作台'))).toHaveLength(0)

    // 四维解耦默认态：默认夜间 + 回家 + 晴朗（无薄雾） + 墙面默认透明开启（其余透视开关默认关闭）
    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-mode')).toBe('home')
    expect(rootEl?.getAttribute('data-weather')).toBe('clear')
    expect(rootEl?.getAttribute('data-translucent')).toBe('true')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('false')
    expect(rootEl?.getAttribute('data-wifi-coverage')).toBe('false')
    expect(rootEl?.getAttribute('data-mep-points')).toBe('false')
    expect(container.querySelector('button[data-weather-btn="fog"]')).toBeNull()
    expect(container.querySelectorAll('button[data-weather-btn]')).toHaveLength(3)

    // 全屋 7 类高频设备与门窗互动快捷入口齐备
    for (const devId of [
      'lock',
      'window',
      'curtain',
      'ac',
      'washer',
      'hood',
      'purifier',
      'switch_panel',
    ]) {
      expect(container.querySelector(`button[data-device-btn="${devId}"]`)).not.toBeNull()
    }
    const lockBtn = container.querySelector(
      'button[data-device-btn="lock"]',
    ) as HTMLButtonElement | null
    act(() => {
      lockBtn!.click()
    })
    expect(container.querySelector('[data-slot="spatial-action-toast"]')?.textContent).toContain(
      '入户智能门锁已开锁',
    )

    const translucentBtn = container.querySelector(
      'button[data-action="toggle-translucent-walls"]',
    ) as HTMLButtonElement | null
    const heatingBtn = container.querySelector(
      'button[data-action="toggle-floor-heating"]',
    ) as HTMLButtonElement | null
    const wifiBtn = container.querySelector(
      'button[data-action="toggle-wifi-coverage"]',
    ) as HTMLButtonElement | null
    const mepBtn = container.querySelector(
      'button[data-action="toggle-mep-points"]',
    ) as HTMLButtonElement | null
    expect(translucentBtn).not.toBeNull()
    expect(heatingBtn).not.toBeNull()
    expect(wifiBtn).not.toBeNull()
    expect(mepBtn).not.toBeNull()
    act(() => {
      translucentBtn!.click()
      heatingBtn!.click()
      wifiBtn!.click()
      mepBtn!.click()
    })
    expect(rootEl?.getAttribute('data-translucent')).toBe('false')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('true')
    expect(rootEl?.getAttribute('data-wifi-coverage')).toBe('true')
    expect(rootEl?.getAttribute('data-mep-points')).toBe('true')

    // 独立天气切换（飘雪）绝不改写上方「夜间」时段，仅更新天气、温度气泡与自动开启地暖透视
    const snowBtn = container.querySelector(
      'button[data-weather-btn="snow"]',
    ) as HTMLButtonElement | null
    expect(snowBtn).not.toBeNull()
    act(() => {
      snowBtn!.click()
    })
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('true')
    const climateCard = container.querySelector('[data-slot="climate-summary-card"]')
    expect(climateCard?.textContent).toContain('夜间')
    expect(climateCard?.textContent).toContain('漫天飘雪')
    expect(climateCard?.textContent).toContain('-2°C')
    expect(climateCard?.textContent).toContain('22.8°C')

    // 全屋模式切换（影院 / 离家）绝不改写时段与天气
    const cinemaBtn = container.querySelector(
      'button[data-mode-btn="cinema"]',
    ) as HTMLButtonElement | null
    expect(cinemaBtn).not.toBeNull()
    act(() => {
      cinemaBtn!.click()
    })
    expect(rootEl?.getAttribute('data-mode')).toBe('cinema')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')
    const toast = container.querySelector('[data-slot="spatial-action-toast"]')
    expect(toast?.textContent).toContain('影院模式已启动')

    // 时段独立切换（日间）仅改写时段，保留当前模式与天气
    const dayBtn = container.querySelector(
      'button[data-time-btn="day"]',
    ) as HTMLButtonElement | null
    expect(dayBtn).not.toBeNull()
    act(() => {
      dayBtn!.click()
    })
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('day')
    expect(rootEl?.getAttribute('data-mode')).toBe('cinema')
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')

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

  it('opens the Apple slide-over proposal drawer with 10 rooms, switches Owner/Integrator quote, and closes via Escape', () => {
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

    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()

    const openBtn = container.querySelector(
      'button[data-action="open-proposal-drawer"]',
    ) as HTMLButtonElement | null
    expect(openBtn).not.toBeNull()
    act(() => {
      openBtn!.click()
    })

    const drawer = container.querySelector('[data-slot="proposal-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain('全屋智能交付方案')
    expect(drawer?.textContent).toContain(formatCny(computeReferenceQuoteTotal()))
    expect(drawer?.textContent).toContain('主卧套房')
    expect(drawer?.textContent).toContain('玄关 · 时光一隅')
    expect(drawer?.textContent).toContain('2D 平面图输入')
    expect(drawer?.textContent).toContain('整套交付方案')
    expect(drawer?.textContent).not.toContain('右侧')
    expect(drawer?.textContent).not.toContain('鼠标')

    const integratorBtn = Array.from(drawer!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('集成商留白报价'),
    )
    expect(integratorBtn).toBeTruthy()
    act(() => {
      integratorBtn!.click()
    })
    expect(drawer?.textContent).toContain('待定价')
    expect(drawer?.textContent).toContain('待填入报价')

    const ownerBtn = Array.from(drawer!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('业主参考价'),
    )
    expect(ownerBtn).toBeTruthy()
    act(() => {
      ownerBtn!.click()
    })
    expect(drawer?.textContent).toContain(formatCny(computeReferenceQuoteTotal()))

    // Escape closes the drawer cleanly
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
  })

  it('focuses 3D room from proposal drawer quote/room click and resets via top panoramic pill', () => {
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

    const openBtn = container.querySelector(
      'button[data-action="open-proposal-drawer"]',
    ) as HTMLButtonElement | null
    expect(openBtn).not.toBeNull()
    act(() => {
      openBtn!.click()
    })

    // 抽屉内同样不含 /demo 链接
    const drawer = container.querySelector('[data-slot="proposal-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.querySelector('a[href="/demo"]')).toBeNull()

    // 点击客厅卡片或客厅报价行：收起抽屉、设置聚焦房间并显示顶部「当前聚焦：客厅 · 返回全景」胶囊
    const livingRoomBtn = drawer?.querySelector(
      'button[data-focus-room="living_room"]',
    ) as HTMLButtonElement | null
    expect(livingRoomBtn).not.toBeNull()
    act(() => {
      livingRoomBtn!.click()
    })

    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
    expect(rootEl?.getAttribute('data-focused-room')).toBe('living_room')

    const pill = container.querySelector('[data-slot="focused-room-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.textContent).toContain('当前聚焦：客厅')
    expect(pill?.textContent).toContain('返回全景')

    const resetBtn = pill?.querySelector(
      'button[data-action="reset-panoramic"]',
    ) as HTMLButtonElement | null
    expect(resetBtn).not.toBeNull()
    act(() => {
      resetBtn!.click()
    })
    expect(rootEl?.getAttribute('data-focused-room')).toBe('')
    expect(container.querySelector('[data-slot="focused-room-pill"]')).toBeNull()
  })

  it('completes autoplay to 100% despite >150ms frame stall before delayed scroll event, while honoring manual wheel and scrollbar drag interrupts', () => {
    let fakeNow = 1000
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow)

    let currentScrollY = 0
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'scrollHeight',
    )

    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => currentScrollY,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 900,
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 9000,
    })

    const maxScrollable = 9000 - 900
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg?: unknown) => {
      const top =
        typeof arg === 'object' && arg !== null && 'top' in arg
          ? Number((arg as { top?: number }).top ?? 0)
          : 0
      currentScrollY = Math.max(0, Math.min(maxScrollable, top))
    })

    const rafQueue = new Map<number, FrameRequestCallback>()
    let nextRafId = 1
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++
        rafQueue.set(id, cb)
        return id
      })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id)
    })

    const stepFrame = (deltaMs: number) => {
      fakeNow += deltaMs
      const callbacks = Array.from(rafQueue.values())
      rafQueue.clear()
      act(() => {
        for (const cb of callbacks) {
          cb(fakeNow)
        }
      })
    }

    try {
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

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      const autoPlayBtn = container.querySelector(
        'button[data-action="toggle-autoplay"]',
      ) as HTMLButtonElement | null
      expect(autoPlayBtn).not.toBeNull()
      expect(autoPlayBtn?.textContent).toContain('自动演进')

      // 启动自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')

      // 正常推进至跨过 80%（Stage 4 灯光/着色器首次预热区）
      for (let i = 0; i < 65; i++) {
        stepFrame(80)
        if (Number(rootEl?.getAttribute('data-visual-progress') ?? '0') >= 0.82) break
      }
      expect(Number(rootEl?.getAttribute('data-visual-progress') ?? '0')).toBeGreaterThanOrEqual(
        0.8,
      )

      // 模拟单帧 >150ms 卡顿（220ms）后，浏览器异步派发与上次 scrollTo 一致的 scroll 事件
      fakeNow += 220
      act(() => {
        window.dispatchEvent(new Event('scroll'))
      })
      // 不得被误判为用户手动打断，仍处于自动演进中
      expect(autoPlayBtn?.textContent).toContain('暂停')

      // 继续推进至演进完毕：必须 100% 稳定到达 1.000 + 自由探索中 + 按钮变为「重播」
      for (let i = 0; i < 80; i++) {
        if (autoPlayBtn?.textContent?.includes('重播')) break
        stepFrame(80)
      }
      expect(rootEl?.getAttribute('data-visual-progress')).toBe('1.000')
      expect(container.textContent).toContain('自由探索中')
      expect(autoPlayBtn?.textContent).toContain('重播')
      expect(currentScrollY).toBeLessThanOrEqual(maxScrollable)

      // 点击「重播」重新开始，过启动宽限期后模拟真实拖动滚动条滑块离开程序位置 >64px → 应立即停止自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')
      stepFrame(100)
      stepFrame(120)
      currentScrollY = Math.min(maxScrollable, currentScrollY + 420)
      act(() => {
        window.dispatchEvent(new Event('scroll'))
      })
      expect(autoPlayBtn?.textContent).not.toContain('暂停')

      // 再次开启自动演进并触发真实 wheel 事件 → 应立即停止自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')
      act(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
      })
      expect(autoPlayBtn?.textContent).not.toContain('暂停')
    } finally {
      nowSpy.mockRestore()
      scrollToSpy.mockRestore()
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
      if (origScrollY) Object.defineProperty(window, 'scrollY', origScrollY)
      if (origInnerHeight) Object.defineProperty(window, 'innerHeight', origInnerHeight)
      if (origScrollHeight)
        Object.defineProperty(document.documentElement, 'scrollHeight', origScrollHeight)
    }
  })

  it('renders frosted-glass loading bar, pauses via IntersectionObserver, and switches 4 cinema camera presets (Issue #392)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origIO = globalThis.IntersectionObserver
    const ioCallbacks: IntersectionObserverCallback[] = []
    const observedTargets: Element[] = []
    const postedMessages: unknown[] = []

    // 模拟支持 WebGL2 以挂载真实 Twin3dIframeHost 与毛玻璃加载进度条
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null
      readonly rootMargin = '0px'
      readonly scrollMargin = '0px'
      readonly thresholds = [0.01]
      constructor(cb: IntersectionObserverCallback) {
        ioCallbacks.push(cb)
      }
      observe(target: Element) {
        observedTargets.push(target)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver

    try {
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

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      const loadingBar = container.querySelector('[data-slot="home-3d-loading-bar"]')
      expect(loadingBar).not.toBeNull()
      expect(loadingBar?.textContent).toContain('正在启动 3D 引擎')
      expect(loadingBar?.className).toContain('pointer-events-none')
      expect(rootEl?.getAttribute('data-loading-done')).toBe('false')

      const iframe = container.querySelector('iframe') as HTMLIFrameElement | null
      expect(iframe).not.toBeNull()
      const iframeWin = iframe!.contentWindow
      expect(iframeWin).not.toBeNull()
      vi.spyOn(iframeWin!, 'postMessage').mockImplementation((msg: unknown) => {
        postedMessages.push(msg)
      })

      const dispatchFromIframe = (data: unknown) => {
        const evt = new MessageEvent('message', {
          origin: window.location.origin,
          source: iframeWin,
          data,
        })
        window.dispatchEvent(evt)
      }

      // 模拟 iframe 回传 twin:ready 与实时加载进度 58% -> 100%
      act(() => {
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:ready',
          planId: 'reference_residence_110',
          entityCount: 58,
        })
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:loading_progress',
          percent: 58,
          stage: '正在加载精选家居模型 (10/17)',
          loadedCount: 10,
          totalCount: 17,
          loadedBytes: 420_000,
          totalBytes: 795_000,
          done: false,
        })
      })
      expect(rootEl?.getAttribute('data-loading-percent')).toBe('58')
      expect(loadingBar?.textContent).toContain('58%')
      expect(loadingBar?.textContent).toContain('正在加载精选家居模型')

      act(() => {
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:loading_progress',
          percent: 100,
          stage: '正在点亮暗夜无主灯',
          loadedCount: 17,
          totalCount: 17,
          loadedBytes: 795_000,
          totalBytes: 795_000,
          done: true,
        })
      })
      expect(rootEl?.getAttribute('data-loading-done')).toBe('true')
      expect(loadingBar?.className).toContain('opacity-0')

      // 触发 IntersectionObserver 离开视口 -> 自动向 twin-3d 发送 eevee:set_viewport_active(false)
      const stageTarget = container.querySelector('[data-slot="hero-twin3d-stage"]')!
      expect(observedTargets).toContain(stageTarget)
      act(() => {
        for (const cb of ioCallbacks) {
          cb(
            [{ target: stageTarget, isIntersecting: false } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          )
        }
      })
      expect(rootEl?.getAttribute('data-viewport-active')).toBe('false')
      expect(
        postedMessages.some(
          (m) =>
            typeof m === 'object' &&
            m !== null &&
            (m as { kind?: string; active?: boolean }).kind === 'eevee:set_viewport_active' &&
            (m as { active?: boolean }).active === false,
        ),
      ).toBe(true)

      // 滚回视口 -> 毫秒恢复
      act(() => {
        for (const cb of ioCallbacks) {
          cb(
            [{ target: stageTarget, isIntersecting: true } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          )
        }
      })
      expect(rootEl?.getAttribute('data-viewport-active')).toBe('true')

      // 校验四个电影级机位胶囊渲染与点击交互
      const cinemaBar = container.querySelector('[data-slot="home-cinema-cameras"]')
      expect(cinemaBar).not.toBeNull()
      for (const label of ['全景沙盘', '客厅黄金角', '主卧氛围', '厨卫特写']) {
        expect(cinemaBar?.textContent).toContain(label)
      }
      const livingBtn = cinemaBar?.querySelector(
        'button[data-cinema-preset="living_golden"]',
      ) as HTMLButtonElement | null
      expect(livingBtn).not.toBeNull()
      act(() => {
        livingBtn!.click()
      })
      expect(rootEl?.getAttribute('data-cinema-camera')).toBe('living_golden')
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      globalThis.IntersectionObserver = origIO
    }
  })
})
