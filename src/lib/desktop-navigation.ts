'use client'

/**
 * 桌面端安全后退导航与站内历史追踪。
 *
 * 背景：无边框桌面客户端隐藏浏览器地址栏与前进/后退栏，用户点进公开子页或深链后容易「回不去」。
 * 这里维护轻量级站内访问栈 + `document.referrer` 同源判断：
 * - 若有可安全回退的站内历史，优先 `router.back()`（真正做到「从哪儿进、后退就回哪儿」）；
 * - 若冷启动或深链直达导致无站内历史，则智能回退到 `fallbackHref`（如 `/home`、`/` 或 `/projects`）；
 * - 所有跳转前均尊重编辑器未保存离开守卫（`hasLeaveGuard` / `runLeaveGuard`）。
 */

import { hasLeaveGuard, runLeaveGuard } from './leave-guard'

export interface BackRouterLike {
  back: () => void
  push: (href: string) => void
}

const visitedStack: string[] = []
const forwardStack: string[] = []
let popStatePending = false
let pendingBack = false

function isSameOriginReferrer(referrer: string, origin: string): boolean {
  if (!referrer || !origin) return false
  try {
    return new URL(referrer).origin === origin
  } catch {
    return false
  }
}

/** 记录一次路由切换（由全局 `DesktopChromeBridge` 在 `pathname` 变化时调用）。 */
export function recordDesktopRouteVisit(pathname: string): void {
  if (!pathname) return
  if (popStatePending || pendingBack) {
    const explicitBack = pendingBack
    popStatePending = false
    pendingBack = false

    // 若非显式后退且恰好命中前一次回退压入的 forward 栈顶，判定为浏览器「前进」
    if (
      !explicitBack &&
      forwardStack.length > 0 &&
      forwardStack[forwardStack.length - 1] === pathname
    ) {
      forwardStack.pop()
      if (visitedStack[visitedStack.length - 1] !== pathname) {
        visitedStack.push(pathname)
        if (visitedStack.length > 64) {
          visitedStack.splice(0, visitedStack.length - 64)
        }
      }
      return
    }

    if (
      explicitBack ||
      (visitedStack.length > 1 && visitedStack[visitedStack.length - 2] === pathname)
    ) {
      if (visitedStack.length > 1) {
        const popped = visitedStack.pop()
        if (popped) {
          forwardStack.push(popped)
          if (forwardStack.length > 64) {
            forwardStack.splice(0, forwardStack.length - 64)
          }
        }
        // 若浏览器实际落点与栈顶不一致，以最新 pathname 为准
        if (visitedStack[visitedStack.length - 1] !== pathname) {
          visitedStack[visitedStack.length - 1] = pathname
        }
        return
      }
    }

    // 跨多跳 popstate（无法确定单步前后方向）：若目标已在访问栈内则对齐，否则压栈而不误弹
    const existingIdx = visitedStack.lastIndexOf(pathname)
    if (existingIdx >= 0) {
      const removed = visitedStack.splice(existingIdx + 1)
      if (removed.length > 0) {
        forwardStack.push(...removed.reverse())
        if (forwardStack.length > 64) {
          forwardStack.splice(0, forwardStack.length - 64)
        }
      }
      return
    }
  }
  if (visitedStack[visitedStack.length - 1] !== pathname) {
    visitedStack.push(pathname)
    forwardStack.length = 0
    // 控制内存上界，避免超长会话无限增长
    if (visitedStack.length > 64) {
      visitedStack.splice(0, visitedStack.length - 64)
    }
  }
}

/** 在 `popstate` 事件发生时标记下一次 pathname 变更为历史切换（后退或前进），避免重复压栈。 */
export function markDesktopPopState(): void {
  popStatePending = true
}

/** 判断当前是否存在可安全回退的站内历史。 */
export function canNavigateBackInHistory(): boolean {
  if (typeof window === 'undefined') return false
  if (visitedStack.length > 1 && window.history.length > 1) return true
  if (
    window.history.length > 1 &&
    isSameOriginReferrer(document.referrer, window.location.origin)
  ) {
    return true
  }
  return false
}

/**
 * 执行带离开守卫的后退导航：
 * 有站内历史时调 `router.back()`；否则在当前路径不等于 `fallbackHref` 时 `router.push(fallbackHref)`。
 */
export async function navigateBackWithFallback(
  router: BackRouterLike,
  currentPathname: string,
  fallbackHref: string,
): Promise<'back' | 'fallback' | 'blocked' | 'noop'> {
  if (hasLeaveGuard()) {
    const confirmed = await runLeaveGuard()
    if (!confirmed) return 'blocked'
  }
  if (canNavigateBackInHistory()) {
    popStatePending = true
    pendingBack = true
    router.back()
    return 'back'
  }
  if (fallbackHref && currentPathname !== fallbackHref) {
    router.push(fallbackHref)
    return 'fallback'
  }
  return 'noop'
}

/** 仅供单元测试重置内部访问栈。 */
export function resetDesktopNavigationForTest(): void {
  visitedStack.length = 0
  forwardStack.length = 0
  popStatePending = false
  pendingBack = false
}

/** 仅供单元测试读取内部访问栈深度。 */
export function getDesktopNavigationStackForTest(): string[] {
  return [...visitedStack]
}
