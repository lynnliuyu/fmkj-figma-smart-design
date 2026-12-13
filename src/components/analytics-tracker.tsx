'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

import {
  trackAnalyticsEvent,
  trackClientError,
  trackDesktopDownload,
  trackWechatQrOpen,
} from '@/lib/analytics-client'
import {
  isIgnoredAnalyticsPath,
  type AnalyticsEventMeta,
  type AnalyticsInputEventType,
} from '@/lib/analytics-schema'

const HEARTBEAT_INTERVAL_MS = 120_000
const VISIBILITY_HEARTBEAT_GAP_MS = 60_000

const WECHAT_QR_LABEL_RE = /(微信客服|企业微信|企微|扫码咨询|添加微信|联系客服)/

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

  // 3. 被动监听：安装包直链 / 微信客服弹窗 + 3D 视口耗时与 WebGL 异常 + 自定义事件 + 全局报错（带指纹与限频）
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      try {
        const target = event.target as HTMLElement | null
        if (!target?.closest) return

        const trackedEl = target.closest<HTMLElement>('[data-analytics-event]')
        if (trackedEl) {
          const evType = trackedEl.dataset.analyticsEvent
          const evSource = trackedEl.dataset.analyticsSource || 'dom-attr'
          if (evType === 'wechat_qr_open') {
            trackWechatQrOpen(evSource)
            return
          }
        }

        const anchor = target.closest<HTMLAnchorElement>('a[href]')
        if (anchor) {
          const href = anchor.getAttribute('href') ?? ''
          if (
            href.includes('/downloads/desktop/') &&
            !href.endsWith('/manifest') &&
            !href.endsWith('.yml') &&
            !href.endsWith('.blockmap')
          ) {
            trackDesktopDownload({ href, source: 'anchor' })
            return
          }
        }

        const trigger = target.closest<HTMLElement>('button, a')
        if (trigger) {
          const ariaLabel = trigger.getAttribute('aria-label') ?? ''
          const title = trigger.getAttribute('title') ?? ''
          if (WECHAT_QR_LABEL_RE.test(ariaLabel) || WECHAT_QR_LABEL_RE.test(title)) {
            trackWechatQrOpen('ui-trigger')
          }
        }
      } catch {
        // 被动点击采集绝不影响正常交互
      }
    }

    const onMessage = (event: MessageEvent) => {
      try {
        if (event.origin !== window.location.origin) return
        const data = event.data as {
          protocol?: string
          kind?: string
          message?: string
          reasonCode?: string
        } | null
        if (!data || data.protocol !== 'fmkj-twin3d-v1') return
        const curPath = window.location.pathname

        if (data.kind === 'twin:ready') {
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
            meta: { step: 'twin3d', aiAction: 'twin3d', durationMs, source: 'twin3d-ready' },
          })
          return
        }

        if (
          data.kind === 'twin:error' ||
          data.kind === 'twin:webgl-error' ||
          data.kind === 'twin:webgl-lost'
        ) {
          trackClientError({
            error: data.message || `3D WebGL 异常 (${data.kind})`,
            errorName: data.kind === 'twin:webgl-lost' ? 'WebGLContextLost' : 'WebGLError',
            path: curPath,
            source: 'twin3d-webgl',
            aiAction: 'twin3d',
            reasonCode: data.reasonCode || data.kind.replace(':', '_'),
          })
        }
      } catch {
        // 静默忽略
      }
    }

    const onCustomAnalytics = (event: Event) => {
      try {
        const detail = (
          event as CustomEvent<{
            eventType?: AnalyticsInputEventType
            path?: string
            meta?: AnalyticsEventMeta
          }>
        ).detail
        if (!detail) return
        if (detail.eventType) {
          if (detail.eventType === 'client_error' || detail.eventType === 'ai_step_failed') {
            trackClientError({
              error: detail.meta?.errorSummary || detail.meta?.reasonCode || 'ClientError',
              errorName: detail.meta?.errorName,
              path: detail.path ?? window.location.pathname,
              source: detail.meta?.source ?? 'custom-event',
              aiAction: detail.meta?.aiAction,
              reasonCode: detail.meta?.reasonCode,
              durationMs: detail.meta?.durationMs,
            })
            return
          }
          trackAnalyticsEvent({
            eventType: detail.eventType,
            path: detail.path ?? window.location.pathname,
            meta: detail.meta,
          })
          return
        }
        if (detail.meta?.step) {
          trackAnalyticsEvent({
            eventType: 'funnel',
            path: detail.path ?? window.location.pathname,
            meta: detail.meta,
          })
        }
      } catch {
        // 静默忽略
      }
    }

    const onError = (event: ErrorEvent) => {
      const target = event.error ?? event.message
      const fallbackName =
        typeof event.message === 'string' && /webgl/i.test(event.message)
          ? 'WebGLError'
          : 'WindowError'
      trackClientError({
        error: target,
        errorName: event.error instanceof Error ? event.error.name : fallbackName,
        path: window.location.pathname,
        source: 'window-error',
      })
    }

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      trackClientError({
        error: event.reason,
        errorName: event.reason instanceof Error ? event.reason.name : 'UnhandledRejection',
        path: window.location.pathname,
        source: 'unhandledrejection',
      })
    }

    const onWebglContextLost = (event: Event) => {
      const statusMsg =
        'statusMessage' in event &&
        typeof (event as { statusMessage?: unknown }).statusMessage === 'string'
          ? (event as { statusMessage: string }).statusMessage
          : ''
      trackClientError({
        error: statusMsg ? `WebGL context lost: ${statusMsg}` : 'WebGL context lost',
        errorName: 'WebGLContextLost',
        path: window.location.pathname,
        source: 'webgl-context-lost',
        aiAction: 'twin3d',
        reasonCode: 'webgl_context_lost',
      })
    }

    const onWebglCreationError = (event: Event) => {
      const statusMsg =
        'statusMessage' in event &&
        typeof (event as { statusMessage?: unknown }).statusMessage === 'string'
          ? (event as { statusMessage: string }).statusMessage
          : ''
      trackClientError({
        error: statusMsg
          ? `WebGL context creation error: ${statusMsg}`
          : 'WebGL context creation error',
        errorName: 'WebGLContextCreationError',
        path: window.location.pathname,
        source: 'webgl-creation-error',
        aiAction: 'twin3d',
        reasonCode: 'webgl_creation_error',
      })
    }

    document.addEventListener('click', onClick, { capture: true, passive: true })
    document.addEventListener('webglcontextlost', onWebglContextLost, { capture: true })
    document.addEventListener('webglcontextcreationerror', onWebglCreationError, { capture: true })
    window.addEventListener('message', onMessage)
    window.addEventListener('fmkj:analytics', onCustomAnalytics)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)

    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('webglcontextlost', onWebglContextLost, { capture: true })
      document.removeEventListener('webglcontextcreationerror', onWebglCreationError, {
        capture: true,
      })
      window.removeEventListener('message', onMessage)
      window.removeEventListener('fmkj:analytics', onCustomAnalytics)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
    }
  }, [])

  return null
}
