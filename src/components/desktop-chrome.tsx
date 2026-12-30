'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'

import {
  desktopPlatformOf,
  readDesktopBridge,
  type DesktopBridge,
  type DesktopTheme,
} from '@/lib/desktop-bridge'
import { markDesktopPopState, recordDesktopRouteVisit } from '@/lib/desktop-navigation'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'

type WindowWithDesktop = { fanmengDesktop?: unknown }

function bridgeFromWindow(): DesktopBridge | null {
  if (typeof window === 'undefined') return null
  return readDesktopBridge((window as unknown as WindowWithDesktop).fanmengDesktop)
}

/**
 * 桌面壳融合开关（#296 / LYN-57 / #528 D6）。
 *
 * 仅在 Eevee 桌面端里给 `<html>` 写 `data-desktop-platform`：
 * CSS 的所有顶栏拖动条 / 安全边距 / 去硬边样式都挂在这个属性下，
 * 纯浏览器网页版没有它，渲染与现在完全一致。
 *
 * 同时把网页当前浅色 / 深色同步给主进程，Windows 的窗口按钮覆盖层
 * （titleBarOverlay）随之换色，不会在深色模式下发白；
 * 并订阅主进程 `desktop:navigate` 事件走 SPA 路由，尊重编辑器未保存离开守卫。
 */
export function DesktopChromeBridge() {
  const { theme, resolvedTheme } = useTheme()
  const router = useRouter()
  const pathname = usePathname()

  React.useEffect(() => {
    recordDesktopRouteVisit(pathname)
  }, [pathname])

  React.useEffect(() => {
    const onPopState = () => markDesktopPopState()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  React.useEffect(() => {
    const bridge = bridgeFromWindow()
    const platform = desktopPlatformOf(bridge?.platform)
    const root = document.documentElement
    if (!bridge || !platform) return
    root.dataset.desktopMode = 'true'
    root.dataset.desktopPlatform = platform
    return () => {
      delete root.dataset.desktopMode
      delete root.dataset.desktopPlatform
    }
  }, [])

  React.useEffect(() => {
    const bridge = bridgeFromWindow()
    if (!bridge?.onNavigate) return
    return bridge.onNavigate((targetPath) => {
      if (
        typeof targetPath !== 'string' ||
        !targetPath.startsWith('/') ||
        targetPath.startsWith('//')
      ) {
        return
      }
      if (!hasLeaveGuard()) {
        router.push(targetPath)
        return
      }
      void runLeaveGuard(targetPath).then((confirmed) => {
        if (confirmed) router.push(targetPath)
      })
    })
  }, [router])

  React.useEffect(() => {
    const bridge = bridgeFromWindow()
    if (!bridge?.onGoBack) return
    let inFlight = false
    return bridge.onGoBack(() => {
      if (inFlight) return
      if (!hasLeaveGuard()) {
        markDesktopPopState()
        router.back()
        return
      }
      inFlight = true
      void runLeaveGuard()
        .then((confirmed) => {
          if (confirmed) {
            markDesktopPopState()
            router.back()
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false
        })
    })
  }, [router])

  React.useEffect(() => {
    if (resolvedTheme !== 'light' && resolvedTheme !== 'dark') return
    const bridge = bridgeFromWindow()
    if (!bridge) return
    // 第二个参数告诉主进程这是「跟随系统」还是显式选择，避免把系统主题锁死。
    const preference = theme === 'light' || theme === 'dark' ? theme : 'system'
    void bridge.setTheme(resolvedTheme as DesktopTheme, preference).catch(() => {})
  }, [resolvedTheme, theme])

  return null
}

/**
 * 组件里读取桌面桥（侧栏「桌面客户端菜单」用）。
 * 首帧返回 null（SSR 没有 window），挂载后再给出真实值，避免水合不一致。
 */
export function useDesktopBridge(): DesktopBridge | null {
  const [bridge, setBridge] = React.useState<DesktopBridge | null>(null)
  React.useEffect(() => {
    setBridge(bridgeFromWindow())
  }, [])
  return bridge
}
