// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerPushMock = vi.fn()
const routerBackMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPushMock, back: routerBackMock }),
  usePathname: () => '/projects',
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'dark', resolvedTheme: 'dark' }),
}))

import { DesktopChromeBridge } from './desktop-chrome'
import { registerLeaveGuard } from '@/lib/leave-guard'

describe('DesktopChromeBridge (#528 D6 desktop:navigate SPA 守卫)', () => {
  let container: HTMLDivElement
  let root: Root
  let navHandler: ((pathname: string) => void) | null = null
  let goBackHandler: (() => void) | null = null
  const setThemeMock = vi.fn().mockResolvedValue({ ok: true })
  const unsubMock = vi.fn()
  const unsubGoBackMock = vi.fn()

  beforeEach(() => {
    routerPushMock.mockReset()
    routerBackMock.mockReset()
    setThemeMock.mockClear()
    unsubMock.mockClear()
    unsubGoBackMock.mockClear()
    navHandler = null
    goBackHandler = null
    ;(window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop = {
      isDesktop: true,
      version: '1.5.4',
      platform: 'darwin',
      checkForUpdates: vi.fn().mockResolvedValue(undefined),
      openSettings: vi.fn().mockResolvedValue(undefined),
      openExternal: vi.fn().mockResolvedValue(undefined),
      retry: vi.fn().mockResolvedValue(undefined),
      setTheme: setThemeMock,
      newWindow: vi.fn().mockResolvedValue(undefined),
      clearCache: vi.fn().mockResolvedValue(undefined),
      showAbout: vi.fn().mockResolvedValue(undefined),
      openInBrowser: vi.fn().mockResolvedValue(undefined),
      copyLink: vi.fn().mockResolvedValue(undefined),
      copyDeepLink: vi.fn().mockResolvedValue(undefined),
      onNavigate: (cb: (pathname: string) => void) => {
        navHandler = cb
        return unsubMock
      },
      onGoBack: (cb: () => void) => {
        goBackHandler = cb
        return unsubGoBackMock
      },
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
    delete document.documentElement.dataset.desktopMode
    delete document.documentElement.dataset.desktopPlatform
  })

  it('订阅 onNavigate 并尊重未保存离开守卫，拒绝非相对路径', async () => {
    await act(async () => {
      root.render(<DesktopChromeBridge />)
    })

    expect(document.documentElement.dataset.desktopPlatform).toBe('darwin')
    expect(navHandler).toBeTypeOf('function')

    // 无守卫时直接走 SPA 路由
    await act(async () => {
      navHandler?.('/smart-home')
    })
    expect(routerPushMock).toHaveBeenCalledWith('/smart-home')

    // 拒绝外部 / 协议相对路径
    await act(async () => {
      navHandler?.('//evil.com/x')
      navHandler?.('https://evil.com/x')
    })
    expect(routerPushMock).toHaveBeenCalledTimes(1)

    // 有未保存离开守卫且用户取消时阻止跳转
    const unregisterDeny = registerLeaveGuard(() => false)
    try {
      await act(async () => {
        navHandler?.('/ai')
      })
      expect(routerPushMock).toHaveBeenCalledTimes(1)
    } finally {
      unregisterDeny()
    }

    // 守卫放行时正常跳转
    const unregisterAllow = registerLeaveGuard(() => true)
    try {
      await act(async () => {
        navHandler?.('/ai')
      })
      expect(routerPushMock).toHaveBeenCalledWith('/ai')
    } finally {
      unregisterAllow()
    }
  })

  it('订阅 onGoBack（#849 鼠标侧键 / Alt+←）并尊重未保存离开守卫与并发去重', async () => {
    await act(async () => {
      root.render(<DesktopChromeBridge />)
    })

    expect(goBackHandler).toBeTypeOf('function')

    // 无未保存守卫时直接后退
    await act(async () => {
      goBackHandler?.()
    })
    expect(routerBackMock).toHaveBeenCalledTimes(1)

    // 有守卫且用户取消时阻止后退
    const unregisterDeny = registerLeaveGuard(() => false)
    try {
      await act(async () => {
        goBackHandler?.()
      })
      expect(routerBackMock).toHaveBeenCalledTimes(1)
    } finally {
      unregisterDeny()
    }

    // 异步确认框打开期间重复触发侧键不会叠加调用守卫或后退两次
    let resolveGuard!: (ok: boolean) => void
    const guardSpy = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve
        }),
    )
    const unregisterAsync = registerLeaveGuard(guardSpy)
    try {
      await act(async () => {
        goBackHandler?.()
        goBackHandler?.()
      })
      expect(guardSpy).toHaveBeenCalledTimes(1)
      expect(routerBackMock).toHaveBeenCalledTimes(1)

      await act(async () => {
        resolveGuard(true)
      })
      expect(routerBackMock).toHaveBeenCalledTimes(2)
    } finally {
      unregisterAsync()
    }
  })
})
