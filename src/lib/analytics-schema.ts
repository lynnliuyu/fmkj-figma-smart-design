import type { AnalyticsEventType, AnalyticsPlatform } from '@/collections/SiteAnalyticsEvents'

export const MAX_ANALYTICS_BODY_BYTES = 4096
export const MAX_ERROR_SUMMARY_LEN = 240
export const MAX_PATH_LEN = 240

export const DOWNLOAD_TARGETS = ['win-nsis', 'mac-arm64', 'mac-x64', 'other'] as const
export type DownloadTarget = (typeof DOWNLOAD_TARGETS)[number]

export const FUNNEL_STEPS = [
  'upload',
  'standardize',
  'smart_points',
  'twin3d',
  'quote',
  'share',
] as const
export type FunnelStep = (typeof FUNNEL_STEPS)[number]

export type AnalyticsEventMeta = {
  target?: DownloadTarget
  file?: string
  version?: string
  step?: FunnelStep
  durationMs?: number
  errorSummary?: string
  source?: string
}

export type ValidatedAnalyticsEvent = {
  eventType: AnalyticsEventType
  path: string
  platform: AnalyticsPlatform
  appVersion?: string
  visitorHash: string
  meta?: AnalyticsEventMeta
}

const VALID_EVENT_TYPES = new Set<string>([
  'pageview',
  'heartbeat',
  'download',
  'funnel',
  'client_error',
])

const VALID_PLATFORMS = new Set<string>(['web', 'desktop-win', 'desktop-mac', 'mobile'])
const VALID_DOWNLOAD_TARGETS = new Set<string>(DOWNLOAD_TARGETS)
const VALID_FUNNEL_STEPS = new Set<string>(FUNNEL_STEPS)

/** 仅允许匿名随机哈希字符（禁止夹带邮箱/手机号/明文身份） */
const VISITOR_HASH_RE = /^(?:v1_)?[a-fA-F0-9]{16,56}$/
const APP_VERSION_RE = /^[0-9A-Za-z._-]{1,32}$/
const SAFE_FILE_RE = /^[0-9A-Za-z._-]{1,120}$/
const SAFE_SOURCE_RE = /^[0-9A-Za-z._:-]{1,40}$/

const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LONG_TOKEN_SEG_RE = /^[A-Za-z0-9_-]{18,}$/

const SEARCH_CRAWLER_RE =
  /Googlebot|Baiduspider|Bingbot|YandexBot|Sogou|360Spider|Bytespider|AhrefsBot|SemrushBot|PetalBot|DuckDuckBot|Slurp|Applebot|MJ12bot|DotBot/i

export function isKnownCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false
  return SEARCH_CRAWLER_RE.test(userAgent)
}

/**
 * 脱敏错误摘要/文本：移除邮箱、中国大陆手机号、JWT/Bearer/API Key、带参 token 与明文 IPv4，
 * 并截断到 240 字符以内，保证落库与排障复制零隐私泄露。
 */
export function redactAnalyticsText(raw: string, maxLen = MAX_ERROR_SUMMARY_LEN): string {
  const cleaned = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, '[JWT_REDACTED]')
    .replace(/\b(?:sk|pk|ak|token|secret|key)[_-][A-Za-z0-9_-]{10,}\b/gi, '[KEY_REDACTED]')
    .replace(/([?&](?:token|key|secret|password|auth|code)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[PHONE]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
    .trim()
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned
}

/**
 * 规范化前端上报路径：
 * - 仅保留 pathname，丢弃 query/hash（避免携带 token/邀请码等敏感参数）；
 * - 将 `/share/<token>` 归并为 `/share/[token]`，避免落库私密分享口令；
 * - 将 UUID/长随机段归并为 `[id]`，方便热门页面聚合排行。
 */
export function normalizeAnalyticsPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null

  let pathname = trimmed
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname
    } catch {
      return null
    }
  } else {
    const cut = trimmed.search(/[?#]/)
    pathname = cut >= 0 ? trimmed.slice(0, cut) : trimmed
  }

  if (!pathname.startsWith('/')) return null
  // 拒绝控制字符或回退遍历
  if (/[\x00-\x1f\x7f]/.test(pathname) || pathname.includes('..')) return null

  const collapsed = pathname.replace(/\/{2,}/g, '/')
  const segments = collapsed.split('/').map((seg, idx, arr) => {
    if (!seg) return ''
    const prev = idx > 0 ? arr[idx - 1] : ''
    if (prev === 'share' && seg !== '[token]') return '[token]'
    if (UUID_SEG_RE.test(seg)) return '[id]'
    if (prev === 'projects' && seg !== 'new' && LONG_TOKEN_SEG_RE.test(seg)) return '[id]'
    if (LONG_TOKEN_SEG_RE.test(seg) && prev !== 'desktop') return '[token]'
    return seg
  })

  const normalized = segments.join('/') || '/'
  const finalPath =
    normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized
  return finalPath.slice(0, MAX_PATH_LEN)
}

export function isIgnoredAnalyticsPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/')
  )
}

/** 从安装包文件名或目标路由推断下载目标分类 */
export function inferDownloadTarget(hrefOrFile: string): DownloadTarget {
  const lower = hrefOrFile.toLowerCase()
  if (lower.includes('win') || lower.endsWith('.exe') || lower.includes('setup')) return 'win-nsis'
  if (lower.includes('arm64')) return 'mac-arm64'
  if (lower.includes('mac') || lower.endsWith('.dmg') || lower.includes('x64')) return 'mac-x64'
  return 'other'
}

function parseMeta(
  raw: unknown,
): { ok: true; value?: AnalyticsEventMeta } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'meta 必须是 JSON 对象' }
  }
  const src = raw as Record<string, unknown>
  const out: AnalyticsEventMeta = {}

  if (src.target !== undefined) {
    if (typeof src.target !== 'string' || !VALID_DOWNLOAD_TARGETS.has(src.target)) {
      return { ok: false, error: '非法的下载目标 target' }
    }
    out.target = src.target as DownloadTarget
  }

  if (src.file !== undefined) {
    if (typeof src.file !== 'string' || !SAFE_FILE_RE.test(src.file.trim())) {
      return { ok: false, error: '非法的文件名 file' }
    }
    out.file = src.file.trim()
  }

  if (src.version !== undefined) {
    if (typeof src.version !== 'string' || !APP_VERSION_RE.test(src.version.trim())) {
      return { ok: false, error: '非法的版本号 version' }
    }
    out.version = src.version.trim()
  }

  if (src.step !== undefined) {
    if (typeof src.step !== 'string' || !VALID_FUNNEL_STEPS.has(src.step)) {
      return { ok: false, error: '非法的漏斗步骤 step' }
    }
    out.step = src.step as FunnelStep
  }

  if (src.durationMs !== undefined) {
    if (typeof src.durationMs !== 'number' || !Number.isFinite(src.durationMs)) {
      return { ok: false, error: '非法的耗时 durationMs' }
    }
    out.durationMs = Math.max(0, Math.min(600_000, Math.round(src.durationMs)))
  }

  if (src.errorSummary !== undefined) {
    if (typeof src.errorSummary !== 'string') {
      return { ok: false, error: '非法的错误摘要 errorSummary' }
    }
    const sanitized = redactAnalyticsText(src.errorSummary, MAX_ERROR_SUMMARY_LEN)
    if (sanitized) out.errorSummary = sanitized
  }

  if (src.source !== undefined) {
    if (typeof src.source !== 'string' || !SAFE_SOURCE_RE.test(src.source.trim())) {
      return { ok: false, error: '非法的来源标记 source' }
    }
    out.source = src.source.trim()
  }

  return { ok: true, value: Object.keys(out).length > 0 ? out : undefined }
}

/** 严格白名单解析单条分析事件（零外部依赖，拒绝非法枚举/畸形字段/敏感信息） */
export function parseAnalyticsEventPayload(
  raw: unknown,
): { ok: true; event: ValidatedAnalyticsEvent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const obj = raw as Record<string, unknown>

  if (typeof obj.eventType !== 'string' || !VALID_EVENT_TYPES.has(obj.eventType)) {
    return { ok: false, error: '不支持的 eventType' }
  }

  const normalizedPath = normalizeAnalyticsPath(obj.path)
  if (!normalizedPath) {
    return { ok: false, error: '非法的页面路径 path' }
  }

  const rawPlatform = obj.platform ?? 'web'
  if (typeof rawPlatform !== 'string' || !VALID_PLATFORMS.has(rawPlatform)) {
    return { ok: false, error: '不支持的平台 platform' }
  }

  if (typeof obj.visitorHash !== 'string' || !VISITOR_HASH_RE.test(obj.visitorHash.trim())) {
    return { ok: false, error: '非法的匿名访客标识 visitorHash' }
  }

  let appVersion: string | undefined
  if (obj.appVersion !== undefined && obj.appVersion !== null && obj.appVersion !== '') {
    if (typeof obj.appVersion !== 'string' || !APP_VERSION_RE.test(obj.appVersion.trim())) {
      return { ok: false, error: '非法的客户端版本号 appVersion' }
    }
    appVersion = obj.appVersion.trim()
  }

  const metaRes = parseMeta(obj.meta)
  if (!metaRes.ok) return metaRes

  // 事件级约束：download 必须带 target；funnel 必须带 step；client_error 必须带 errorSummary
  if (obj.eventType === 'download' && !metaRes.value?.target) {
    return { ok: false, error: 'download 事件缺少 meta.target' }
  }
  if (obj.eventType === 'funnel' && !metaRes.value?.step) {
    return { ok: false, error: 'funnel 事件缺少 meta.step' }
  }
  if (obj.eventType === 'client_error' && !metaRes.value?.errorSummary) {
    return { ok: false, error: 'client_error 事件缺少 meta.errorSummary' }
  }

  return {
    ok: true,
    event: {
      eventType: obj.eventType as AnalyticsEventType,
      path: normalizedPath,
      platform: rawPlatform as AnalyticsPlatform,
      ...(appVersion ? { appVersion } : {}),
      visitorHash: obj.visitorHash.trim().toLowerCase(),
      ...(metaRes.value ? { meta: metaRes.value } : {}),
    },
  }
}

/** 人类可读的页面分组名称（用于后台热门页面排行） */
export function analyticsPathLabel(path: string): string {
  if (path === '/') return '官网首页 / 3D 展厅'
  if (path === '/asset-lab') return '3D 展台 / 资产实验室'
  if (path === '/download') return '桌面客户端下载页'
  if (path === '/express') return '极速建项目向导'
  if (path === '/catalog') return '公开产品图库'
  if (path === '/login') return '登录页'
  if (path === '/desktop-only') return '桌面端引导页'
  if (path.startsWith('/share/')) return '业主方案分享页'
  if (path === '/projects') return '项目列表'
  if (path.includes('/point-map')) return '点位图编辑器'
  if (path.includes('/3d')) return '3D 智控空间'
  if (path.includes('/quotes')) return '项目报价单'
  if (path.startsWith('/projects/')) return '项目工作台'
  if (path.startsWith('/capabilities')) return '能力中心'
  if (path.startsWith('/products')) return '工作台产品库'
  if (path.startsWith('/settings')) return '系统与个人设置'
  return path
}
