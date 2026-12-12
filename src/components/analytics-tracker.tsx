'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

import {
  formatClientErrorSummary,
  trackAnalyticsEvent,
  trackDesktopDownload,
} from '@/lib/analytics-client'
import { isIgnoredAnalyticsPath, type AnalyticsEventMeta } from '@/lib/analytics-schema'

const HEARTBEAT_INTERVAL_MS = 120_000
const VISIBILITY_HEARTBEAT_GAP_MS = 60_000
const MAX_ERRORS_PER_MINUTE = 5

const BENIGN_ERROR_RE = /ResizeObserver loop|Script error\.?$|AbortError/i

/**
 * 全站轻量无隐私泄露埋点组件（挂载于前台根布局）：
 * 1. 路由切换自动上报 pageview（自动过滤 /admin 与 /api）；
 * 2. 页面可见时每 2 分钟上报一次 heartbeat，用于统计 5 分钟实时在线人数；
 * 3. 被动捕获安装包直链点击、3D 视口 twin:ready 加载耗时与未捕获前端异常。
 * 所有上报均走 sendBeacon / keepalive，绝不阻断或拖慢前台页面。
 */
export function AnalyticsTracker() {
  const pathname = usePathname()
  const routeEnteredAtRef = useRef<number>(0)
  const lastPageviewRef = useRef<{ path: string; at: number }>({ path: '', at: 0 })
  const lastHeartbeatAtRef = useRef<number>(0)
  const twin3dTrackedPathRef = useRef<string>('')
  const errorTimestampsRef = useRef<number[]>([])

  // 1. 路由切换 pageview + 分享页漏斗
  useEffect(() => {
    if (!pathname || isIgnoredAnalyticsPath(pathname)) return
    const now = Date.now()
    routeEnteredAtRef.current = typeof performance !== 'undefined' ? performance.now() : now
    twin3dTrackedPathRef.current = ''

    if (lastPageviewRef.current.path === pathname && now - lastPageviewRef.current.at < 1000) {
      return
    }
    lastPageviewRef.current = { path: pathname, at: now }
    trackAnalyticsEvent({ eventType: 'pageview', path: pathname })

    if (pathname.startsWith('/share/')) {
      trackAnalyticsEvent({
        eventType: 'funnel',
        path: pathname,
        meta: { step: 'share', source: 'route' },
      })
    }
  }, [pathname])

  // 2. 可见性心跳（2 分钟一次，用于后台 5 分钟在线人数统计）
  useEffect(() => {
    if (!pathname || isIgnoredAnalyticsPath(pathname)) return

    const sendHeartbeat = (force = false) => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (!force && now - lastHeartbeatAtRef.current < VISIBILITY_HEARTBEAT_GAP_MS) return
      lastHeartbeatAtRef.current = now
      trackAnalyticsEvent({ eventType: 'heartbeat', path: window.location.pathname })
    }

    // 首次进入页面时尽快登记一次在线心跳，确保实时在线人数立即可见
    const initialTimer = window.setTimeout(() => sendHeartbeat(true), 800)
    const interval = window.setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sendHeartbeat(false)
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [pathname])

  // 3. 被动监听：安装包直链点击兜底 + 3D 视口首屏加载耗时 + 自定义漏斗事件 + 未捕获异常
  useEffect(() => {
    const canReportError = () => {
      const now = Date.now()
      const recent = errorTimestampsRef.current.filter((t) => now - t < 60_000)
      if (recent.length >= MAX_ERRORS_PER_MINUTE) {
        errorTimestampsRef.current = recent
        return false
      }
      recent.push(now)
      errorTimestampsRef.current = recent
      return true
    }

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor) return
      const href = anchor.getAttribute('href') ?? ''
      if (!href.includes('/downloads/desktop/')) return
      if (href.endsWith('/manifest') || href.endsWith('.yml') || href.endsWith('.blockmap')) return
      trackDesktopDownload({ href, source: 'anchor' })
    }

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as { protocol?: string; kind?: string } | null
      if (!data || data.protocol !== 'fmkj-twin3d-v1' || data.kind !== 'twin:ready') return
      const curPath = window.location.pathname
      if (twin3dTrackedPathRef.current === curPath) return
      twin3dTrackedPathRef.current = curPath
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const durationMs = Math.max(
        0,
        Math.min(120_000, Math.round(nowPerf - (routeEnteredAtRef.current || nowPerf))),
      )
      trackAnalyticsEvent({
        eventType: 'funnel',
        path: curPath,
        meta: { step: 'twin3d', durationMs, source: 'twin3d-ready' },
      })
    }

    const onCustomFunnel = (event: Event) => {
      const detail = (event as CustomEvent<{ meta?: AnalyticsEventMeta }>).detail
      if (!detail?.meta?.step) return
      trackAnalyticsEvent({
        eventType: 'funnel',
        path: window.location.pathname,
        meta: detail.meta,
      })
    }

    const onError = (event: ErrorEvent) => {
      const summary = formatClientErrorSummary(event.error ?? event.message)
      if (!summary || BENIGN_ERROR_RE.test(summary) || !canReportError()) return
      trackAnalyticsEvent({
        eventType: 'client_error',
        path: window.location.pathname,
        meta: { errorSummary: summary, source: 'window-error' },
      })
    }

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const summary = formatClientErrorSummary(event.reason)
      if (!summary || BENIGN_ERROR_RE.test(summary) || !canReportError()) return
      trackAnalyticsEvent({
        eventType: 'client_error',
        path: window.location.pathname,
        meta: { errorSummary: summary, source: 'unhandledrejection' },
      })
    }

    document.addEventListener('click', onClick, { capture: true, passive: true })
    window.addEventListener('message', onMessage)
    window.addEventListener('fmkj:analytics', onCustomFunnel)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)

    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      window.removeEventListener('message', onMessage)
      window.removeEventListener('fmkj:analytics', onCustomFunnel)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
    }
  }, [])

  return null
}
