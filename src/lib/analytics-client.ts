'use client'

import type { AnalyticsEventType, AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'
import {
  inferDownloadTarget,
  isIgnoredAnalyticsPath,
  normalizeAnalyticsPath,
  redactAnalyticsText,
  type AnalyticsEventMeta,
  type DownloadTarget,
} from '@/lib/analytics-schema'

const VISITOR_STORAGE_KEY = 'fmkj_vid_v1'
const ANALYTICS_ENDPOINT = '/api/analytics/event'

let memoryVisitorHash: string | null = null
let lastDownloadTrackKey = ''
let lastDownloadTrackAt = 0

function randomHex(bytes: number): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(bytes)
      crypto.getRandomValues(buf)
      return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
    }
  } catch {
    // fallback below
  }
  let out = ''
  while (out.length < bytes * 2) {
    out += Math.floor(Math.random() * 16).toString(16)
  }
  return out.slice(0, bytes * 2)
}

/** 生成或读取当前浏览器的纯随机匿名会话标识（不关联 IP / 邮箱 / 手机号） */
export function getOrCreateVisitorHash(): string {
  if (memoryVisitorHash) return memoryVisitorHash
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY)
    if (existing && /^v1_[a-f0-9]{32}$/.test(existing)) {
      memoryVisitorHash = existing
      return existing
    }
    const created = `v1_${randomHex(16)}`
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created)
    memoryVisitorHash = created
    return created
  } catch {
    memoryVisitorHash = `v1_${randomHex(16)}`
    return memoryVisitorHash
  }
}

type DesktopGlobal = { isDesktop?: boolean; version?: string }

export function detectClientEnvironment(): {
  platform: AnalyticsPlatform
  appVersion?: string
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { platform: 'web' }
  }
  const desktop = (window as unknown as { fanmengDesktop?: DesktopGlobal }).fanmengDesktop
  const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
  if (desktop?.isDesktop) {
    const platform: AnalyticsPlatform = /mac/i.test(ua) ? 'desktop-mac' : 'desktop-win'
    const appVersion =
      typeof desktop.version === 'string' && /^[0-9A-Za-z._-]{1,32}$/.test(desktop.version)
        ? desktop.version
        : undefined
    return { platform, appVersion }
  }
  if (/iphone|ipad|ipod|android|mobile|micromessenger/i.test(ua)) {
    return { platform: 'mobile' }
  }
  return { platform: 'web' }
}

/**
 * 静默上报单条脱敏事件：
 * - 优先使用 sendBeacon（退出页面/点击下载不丢失），退化为 keepalive fetch；
 * - 全程 try/catch 吞掉网络失败，永不阻塞或打断前台主流程。
 */
export function trackAnalyticsEvent(input: {
  eventType: AnalyticsEventType
  path?: string
  meta?: AnalyticsEventMeta
}): void {
  if (typeof window === 'undefined') return
  try {
    const rawPath = input.path ?? window.location.pathname
    const path = normalizeAnalyticsPath(rawPath)
    if (!path || isIgnoredAnalyticsPath(path)) return

    const { platform, appVersion } = detectClientEnvironment()
    const payload = JSON.stringify({
      eventType: input.eventType,
      path,
      platform,
      ...(appVersion ? { appVersion } : {}),
      visitorHash: getOrCreateVisitorHash(),
      ...(input.meta ? { meta: input.meta } : {}),
    })

    if (payload.length > 4096) return

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon(ANALYTICS_ENDPOINT, blob)) return
    }

    if (typeof fetch === 'function') {
      void fetch(ANALYTICS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        credentials: 'same-origin',
      }).catch(() => undefined)
    }
  } catch {
    // 埋点异常一律静默忽略
  }
}

export function trackDesktopDownload(input: {
  target?: DownloadTarget
  href?: string
  file?: string
  version?: string
  source?: string
}): void {
  const target = input.target ?? inferDownloadTarget(input.file ?? input.href ?? '')
  const file =
    input.file ??
    (input.href ? input.href.split('/').filter(Boolean).at(-1)?.split('?')[0] : undefined)
  const dedupeKey = `${target}:${file ?? ''}`
  const now = Date.now()
  if (dedupeKey === lastDownloadTrackKey && now - lastDownloadTrackAt < 600) return
  lastDownloadTrackKey = dedupeKey
  lastDownloadTrackAt = now

  trackAnalyticsEvent({
    eventType: 'download',
    meta: {
      target,
      ...(file && /^[0-9A-Za-z._-]{1,120}$/.test(file) ? { file } : {}),
      ...(input.version && /^[0-9A-Za-z._-]{1,32}$/.test(input.version)
        ? { version: input.version }
        : {}),
      ...(input.source ? { source: input.source } : {}),
    },
  })
}

export function formatClientErrorSummary(raw: unknown): string {
  if (raw instanceof Error) {
    return redactAnalyticsText(`${raw.name}: ${raw.message}`)
  }
  if (typeof raw === 'string') {
    return redactAnalyticsText(raw)
  }
  if (raw && typeof raw === 'object' && 'message' in raw) {
    return redactAnalyticsText(String((raw as { message?: unknown }).message ?? ''))
  }
  return ''
}
