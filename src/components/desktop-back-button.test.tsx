// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerBackMock = vi.fn()
const routerPushMock = vi.fn()
let currentPathname = '/guide'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: routerBackMock, push: routerPushMock }),
  usePathname: () => currentPathname,
}))

import { DesktopBackButton } from './desktop-back-button'
import {
  getDesktopNavigationStackForTest,
  markDesktopPopState,
  recordDesktopRouteVisit,
  resetDesktopNavigationForTest,
} from '@/lib/desktop-navigation'
import { registerLeaveGuard } from '@/lib/leave-guard'

describe('DesktopBackButton & 桌面端后退导航 (#817)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    routerBackMock.mockReset()
    routerPushMock.mockReset()
    resetDesktopNavigationForTest()
    currentPathname = '/guide'
    delete document.documentElement.dataset.desktopMode
    delete document.documentElement.dataset.desktopPlatform
    delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
    Object.defineProperty(window.history, 'length', {
      configurable: true,
      value: 1,
    })
    Object.defineProperty(document, 'referrer', {
      configurable: true,
      value: '',
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    delete document.documentElement.dataset.desktopMode
    delete document.documentElement.dataset.desktopPlatform
    delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
  })

  it('纯浏览器网页端不渲染桌面后退按钮', async () => {
    await act(async () => {
      root.render(<DesktopBackButton fallbackHref="/home" />)
    })
    expect(container.querySelector('[data-slot="desktop-back-button"]')).toBeNull()
  })

  it('桌面端冷启动无历史时智能回退到 fallbackHref', async () => {
    document.documentElement.dataset.desktopMode = 'true'
    await act(async () => {
      root.render(<DesktopBackButton fallbackHref="/home" />)
    })

    const btn = container.querySelector<HTMLButtonElement>('[data-slot="desktop-back-button"]')
    expect(btn).not.toBeNull()
    expect(btn?.getAttribute('data-no-drag')).toBe('true')

    await act(async () => {
      btn?.click()
    })
    expect(routerBackMock).not.toHaveBeenCalled()
    expect(routerPushMock).toHaveBeenCalledWith('/home')
  })

  it('站内连续导航后优先 router.back()，实现从哪儿进回哪儿', async () => {
    document.documentElement.dataset.desktopMode = 'true'
    Object.defineProperty(window.history, 'length', { configurable: true, value: 3 })
    recordDesktopRouteVisit('/ecosystems/mijia')
    recordDesktopRouteVisit('/guide')

    await act(async () => {
      root.render(<DesktopBackButton fallbackHref="/home" />)
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-slot="desktop-back-button"]')?.click()
    })
    expect(routerBackMock).toHaveBeenCalledTimes(1)
    expect(routerPushMock).not.toHaveBeenCalled()
  })

  it('尊重编辑器未保存离开守卫：取消时阻止后退，确认时放行', async () => {
    document.documentElement.dataset.desktopMode = 'true'
    let allowLeave = false
    const unregister = registerLeaveGuard(async () => allowLeave)

    try {
      await act(async () => {
        root.render(<DesktopBackButton fallbackHref="/home" />)
      })

      await act(async () => {
        container.querySelector<HTMLButtonElement>('[data-slot="desktop-back-button"]')?.click()
      })
      expect(routerBackMock).not.toHaveBeenCalled()
      expect(routerPushMock).not.toHaveBeenCalled()

      allowLeave = true
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[data-slot="desktop-back-button"]')?.click()
      })
      expect(routerPushMock).toHaveBeenCalledWith('/home')
    } finally {
      unregister()
    }
  })

  it('传入 onBack 时直接执行自定义关闭动作（Lightbox 高清预览场景）', async () => {
    document.documentElement.dataset.desktopMode = 'true'
    const onBack = vi.fn()
    await act(async () => {
      root.render(<DesktopBackButton onBack={onBack} dataSlot="lightbox-back" />)
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-slot="lightbox-back"]')?.click()
    })
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(routerBackMock).not.toHaveBeenCalled()
    expect(routerPushMock).not.toHaveBeenCalled()
  })

  it('iconOnly 模式仅渲染纯图标与 title/data-icon-only 属性，不渲染文字 <span>（#819）', async () => {
    document.documentElement.dataset.desktopMode = 'true'
    await act(async () => {
      root.render(
        <DesktopBackButton
          fallbackHref="/home"
          label="返回首页"
          tone="gallery"
          iconOnly
          dataSlot="gallery-icon-back"
        />,
      )
    })

    const btn = container.querySelector<HTMLButtonElement>('[data-slot="gallery-icon-back"]')
    expect(btn).not.toBeNull()
    expect(btn?.getAttribute('data-icon-only')).toBe('true')
    expect(btn?.getAttribute('title')).toBe('返回首页')
    expect(btn?.getAttribute('aria-label')).toBe('返回首页')
    expect(btn?.querySelector('span')).toBeNull()
    expect(btn?.className).toContain('desktop-gallery-back')
  })

  it('3 跳以上连续后退再浏览器前进时 visitedStack 精确恢复，不误弹一层（#819）', () => {
    recordDesktopRouteVisit('/home')
    recordDesktopRouteVisit('/guide')
    recordDesktopRouteVisit('/catalog')
    recordDesktopRouteVisit('/demo/110')
    expect(getDesktopNavigationStackForTest()).toEqual(['/home', '/guide', '/catalog', '/demo/110'])

    // 连续两次后退：/demo/110 -> /catalog -> /guide
    markDesktopPopState()
    recordDesktopRouteVisit('/catalog')
    expect(getDesktopNavigationStackForTest()).toEqual(['/home', '/guide', '/catalog'])

    markDesktopPopState()
    recordDesktopRouteVisit('/guide')
    expect(getDesktopNavigationStackForTest()).toEqual(['/home', '/guide'])

    // 浏览器前进：/guide -> /catalog
    markDesktopPopState()
    recordDesktopRouteVisit('/catalog')
    expect(getDesktopNavigationStackForTest()).toEqual(['/home', '/guide', '/catalog'])

    // 继续前进：/catalog -> /demo/110
    markDesktopPopState()
    recordDesktopRouteVisit('/demo/110')
    expect(getDesktopNavigationStackForTest()).toEqual(['/home', '/guide', '/catalog', '/demo/110'])
  })
})
