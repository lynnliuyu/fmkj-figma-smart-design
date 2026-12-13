'use client'

import type { AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'
import {
  computeErrorFingerprint,
  extractClientErrorDetail,
  inferDownloadTarget,
  isIgnoredAnalyticsPath,
  normalizeAnalyticsPath,
  redactAnalyticsText,
  sanitizeErrorName,
  type AiActionKey,
  type AnalyticsEventMeta,
  type AnalyticsInputEventType,
  type DownloadTarget,
  type FunnelStep,
} from '@/lib/analytics-schema'

const VISITOR_STORAGE_KEY = 'fmkj_vid_v1'
const ANALYTICS_ENDPOINT = '/api/analytics/event'

export const CLIENT_ERROR_WINDOW_MS = 60_000
export const MAX_SAME_FINGERPRINT_PER_WINDOW = 3
export const MAX_TOTAL_ERRORS_PER_WINDOW = 10
export const BENIGN_CLIENT_ERROR_RE = /ResizeObserver loop|Script error\.?$|AbortError/i

let memoryVisitorHash: string | null = null
let lastDownloadTrackKey = ''
let lastDownloadTrackAt = 0
const fingerprintErrorWindows = new Map<string, number[]>()
let globalErrorWindow: number[] = []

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
  eventType: AnalyticsInputEventType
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
    // 埋点异常一律静默忽略，绝不引发二次报错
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
  return extractClientErrorDetail(raw).errorSummary
}

/**
 * 会话内按错误指纹防风暴限频：
 * - 同一指纹 60 秒内最多上报 3 次；
 * - 全部前端报错 60 秒内最多上报 10 次；
 * - 自动清理过期时间窗口，防止内存增长。
 */
export function shouldReportClientError(fingerprint: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - CLIENT_ERROR_WINDOW_MS
  globalErrorWindow = globalErrorWindow.filter((t) => t > cutoff)
  if (globalErrorWindow.length >= MAX_TOTAL_ERRORS_PER_WINDOW) {
    return false
  }

  // 清理过期指纹键，防止长时间挂起页面积累内存
  if (fingerprintErrorWindows.size > 64) {
    for (const [key, list] of fingerprintErrorWindows.entries()) {
      const fresh = list.filter((t) => t > cutoff)
      if (fresh.length === 0) fingerprintErrorWindows.delete(key)
      else fingerprintErrorWindows.set(key, fresh)
    }
  }

  const prev = (fingerprintErrorWindows.get(fingerprint) ?? []).filter((t) => t > cutoff)
  if (prev.length >= MAX_SAME_FINGERPRINT_PER_WINDOW) {
    fingerprintErrorWindows.set(fingerprint, prev)
    return false
  }

  prev.push(nowMs)
  fingerprintErrorWindows.set(fingerprint, prev)
  globalErrorWindow.push(nowMs)
  return true
}

/** 仅用于测试重置内存限频桶 */
export function resetClientErrorRateLimiter(): void {
  fingerprintErrorWindows.clear()
  globalErrorWindow = []
}

/**
 * 上报脱敏且带稳定指纹的前端/WebGL/AI 异常：
 * - 自动脱敏所有敏感串（邮箱、手机号、token、密码、Authorization、IP、OpenID）；
 * - 按 `errorName + normalizedMessage + route` 计算稳定指纹；
 * - 同一指纹 60s 内最多上报 3 次，失败静默忽略。
 */
export function trackClientError(input: {
  error: unknown
  errorName?: string
  path?: string
  source?: string
  reasonCode?: string
  aiAction?: AiActionKey
  durationMs?: number
  nowMs?: number
}): { sent: boolean; fingerprint?: string; errorSummary?: string } {
  try {
    const rawPath = input.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
    const normalizedPath = normalizeAnalyticsPath(rawPath)
    if (!normalizedPath || isIgnoredAnalyticsPath(normalizedPath)) return { sent: false }

    const fallbackName = input.errorName ? sanitizeErrorName(input.errorName) : 'ClientError'
    const detail = extractClientErrorDetail(input.error, fallbackName)
    const errorName = input.errorName ? sanitizeErrorName(input.errorName) : detail.errorName
    const errorSummary = detail.errorSummary
    if (!errorSummary || BENIGN_CLIENT_ERROR_RE.test(errorSummary)) return { sent: false }

    const fingerprint = computeErrorFingerprint({
      errorName,
      message: errorSummary,
      path: normalizedPath,
    })

    if (!shouldReportClientError(fingerprint, input.nowMs)) {
      return { sent: false, fingerprint, errorSummary }
    }

    const cleanReason =
      input.reasonCode && redactAnalyticsText(input.reasonCode, 48) === input.reasonCode
        ? input.reasonCode
        : undefined

    trackAnalyticsEvent({
      eventType: input.aiAction ? 'ai_step_failed' : 'client_error',
      path: normalizedPath,
      meta: {
        errorName,
        errorSummary,
        fingerprint,
        ...(input.source ? { source: input.source } : {}),
        ...(input.aiAction ? { aiAction: input.aiAction } : {}),
        ...(cleanReason ? { reasonCode: cleanReason } : {}),
        ...(typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
          ? { durationMs: Math.max(0, Math.min(600_000, Math.round(input.durationMs))) }
          : {}),
      },
    })
    return { sent: true, fingerprint, errorSummary }
  } catch {
    return { sent: false }
  }
}

export function trackFunnelStep(input: {
  step: FunnelStep
  path?: string
  durationMs?: number
  source?: string
  aiAction?: AiActionKey
  reasonCode?: string
}): void {
  trackAnalyticsEvent({
    eventType: 'funnel_step',
    path: input.path,
    meta: {
      step: input.step,
      ...(typeof input.durationMs === 'number' ? { durationMs: input.durationMs } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(input.aiAction ? { aiAction: input.aiAction } : {}),
      ...(input.reasonCode ? { reasonCode: input.reasonCode } : {}),
    },
  })
}

export function trackWechatQrOpen(source = 'ui'): void {
  trackAnalyticsEvent({
    eventType: 'wechat_qr_open',
    meta: { source },
  })
}

export function trackCreditsInsufficient(
  input: {
    aiAction?: AiActionKey
    reasonCode?: string
    source?: string
    path?: string
  } = {},
): void {
  trackAnalyticsEvent({
    eventType: 'credits_insufficient',
    path: input.path,
    meta: {
      ...(input.aiAction ? { aiAction: input.aiAction } : {}),
      ...(input.reasonCode ? { reasonCode: input.reasonCode } : {}),
      ...(input.source ? { source: input.source } : {}),
    },
  })
}

export function trackAiStepResult(input: {
  aiAction: AiActionKey
  ok: boolean
  durationMs?: number
  reasonCode?: string
  error?: unknown
  source?: string
  path?: string
}): void {
  if (input.ok) {
    trackAnalyticsEvent({
      eventType: 'ai_step_succeeded',
      path: input.path,
      meta: {
        aiAction: input.aiAction,
        ...(typeof input.durationMs === 'number' ? { durationMs: input.durationMs } : {}),
        ...(input.source ? { source: input.source } : {}),
      },
    })
    return
  }
  trackClientError({
    error: input.error ?? `AI step failed: ${input.aiAction} (${input.reasonCode ?? 'unknown'})`,
    errorName: 'AiStepFailed',
    path: input.path,
    source: input.source ?? 'ai-step',
    aiAction: input.aiAction,
    reasonCode: input.reasonCode,
    durationMs: input.durationMs,
  })
}
