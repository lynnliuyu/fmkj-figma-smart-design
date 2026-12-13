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
  'visit',
  'wechat_qr_open',
  'download_click',
  'register',
  'create_project',
  'credits_insufficient',
  'ai_step_succeeded',
  'ai_step_failed',
] as const
export type FunnelStep = (typeof FUNNEL_STEPS)[number]

export const AI_ACTION_KEYS = [
  'standardize',
  'smart_points',
  'twin3d',
  'quote',
  'upload_detect',
  'ai_chat',
  'floorplan_import',
  'other',
] as const
export type AiActionKey = (typeof AI_ACTION_KEYS)[number]

export const ANALYTICS_SEMANTIC_ACTIONS = [
  'wechat_qr_open',
  'credits_insufficient',
  'ai_step_failed',
  'ai_step_succeeded',
  'funnel_step',
] as const
export type AnalyticsSemanticAction = (typeof ANALYTICS_SEMANTIC_ACTIONS)[number]

export const ANALYTICS_INPUT_EVENT_TYPES = [
  'pageview',
  'heartbeat',
  'download',
  'funnel',
  'client_error',
  'funnel_step',
  'wechat_qr_open',
  'credits_insufficient',
  'ai_step_failed',
  'ai_step_succeeded',
] as const
export type AnalyticsInputEventType = (typeof ANALYTICS_INPUT_EVENT_TYPES)[number]

export type AnalyticsEventMeta = {
  target?: DownloadTarget
  file?: string
  version?: string
  step?: FunnelStep
  durationMs?: number
  errorSummary?: string
  errorName?: string
  fingerprint?: string
  source?: string
  action?: AnalyticsSemanticAction
  aiAction?: AiActionKey
  reasonCode?: string
}

export type ValidatedAnalyticsEvent = {
  eventType: AnalyticsEventType
  path: string
  platform: AnalyticsPlatform
  appVersion?: string
  visitorHash: string
  meta?: AnalyticsEventMeta
}

const VALID_INPUT_EVENT_TYPES = new Set<string>(ANALYTICS_INPUT_EVENT_TYPES)
const VALID_PLATFORMS = new Set<string>(['web', 'desktop-win', 'desktop-mac', 'mobile'])
const VALID_DOWNLOAD_TARGETS = new Set<string>(DOWNLOAD_TARGETS)
const VALID_FUNNEL_STEPS = new Set<string>(FUNNEL_STEPS)
const VALID_AI_ACTIONS = new Set<string>(AI_ACTION_KEYS)
const VALID_SEMANTIC_ACTIONS = new Set<string>(ANALYTICS_SEMANTIC_ACTIONS)

/** 仅允许匿名随机哈希字符（禁止夹带邮箱/手机号/明文身份） */
const VISITOR_HASH_RE = /^(?:v1_)?[a-fA-F0-9]{16,56}$/
const APP_VERSION_RE = /^[0-9A-Za-z._-]{1,32}$/
const SAFE_FILE_RE = /^[0-9A-Za-z._-]{1,120}$/
const SAFE_SOURCE_RE = /^[0-9A-Za-z._:-]{1,40}$/
const SAFE_ERROR_NAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,47}$/
const SAFE_REASON_CODE_RE = /^[A-Za-z0-9._:-]{1,48}$/
const FINGERPRINT_RE = /^fp_[a-f0-9]{12,16}$/

const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LONG_TOKEN_SEG_RE = /^[A-Za-z0-9_-]{18,}$/

const SEARCH_CRAWLER_RE =
  /Googlebot|Baiduspider|Bingbot|YandexBot|Sogou|360Spider|Bytespider|AhrefsBot|SemrushBot|PetalBot|DuckDuckBot|Slurp|Applebot|MJ12bot|DotBot/i

export function isKnownCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false
  return SEARCH_CRAWLER_RE.test(userAgent)
}

/**
 * 脱敏错误摘要/文本：移除邮箱、中国大陆手机号、微信 OpenID/UnionID、密码/密钥/Cookie/JWT/Bearer、
 * 带参敏感 query、明文 IPv4 与 IPv6（含压缩/回环/IPv4 映射/方括号/ZoneID），
 * 并截断到 240 字符以内，保证落库与排障复制零明文隐私留存。
 */
export function redactAnalyticsText(raw: string, maxLen = MAX_ERROR_SUMMARY_LEN): string {
  const cleaned = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    // 1) HTTP Authorization / JWT / Bearer / Basic 凭据
    .replace(/\b(?:Bearer|Basic|JWT)\s+[A-Za-z0-9._~+/-]+=*/gi, (m) => {
      const scheme = m.split(/\s+/)[0] ?? 'Auth'
      return `${scheme} [REDACTED]`
    })
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, '[JWT_REDACTED]')
    // 2) URL 查询参数中的敏感字段（含 password / openid / unionid / token / secret / session / email / phone）
    .replace(
      /([?&](?:[a-z0-9_-]*(?:password|passwd|pwd|passcode|token|secret|key|auth|open[_-]?id|union[_-]?id|session|cookie|credential|signature|ticket|nonce|email|phone|mobile)|code|sig)=)[^&\s#]+/gi,
      '$1[REDACTED]',
    )
    // 3) JSON / 转义 JSON / 日志 / 表单键值形式的密码、密钥、Cookie 与微信 OpenID/UnionID（支持 \"、引号、=、:、：；跳过已脱敏占位符避免双重替换）
    .replace(
      /((?:\\?["'])?(?:\b[a-z0-9_-]*(?:password|passwd|pwd|passcode|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|session(?:[_-]?id)?|auth(?:orization)?|set-cookie|cookie|token|open[_-]?id|union[_-]?id)\b|密码|口令|密钥)(?:\\?["'])?\s*(?:=|:|：)\s*)(?!\[[A-Z_]+\])(?:(?:Bearer|Basic|JWT)\s+\[REDACTED\]|\\"(?:\\\\(?:\\\\|\\"|[^\\"])|[^\\"])*\\"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,&;'"}\])，。；]+)/gi,
      '$1[REDACTED]',
    )
    // 3b) 空格分隔但带引号的密码字面量（如 password "My\"Secret123"）
    .replace(
      /((?:\b(?:password|passwd|pwd)\b|密码)\s+)(?:\\"(?:\\\\(?:\\\\|\\"|[^\\"])|[^\\"])*\\"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gi,
      '$1"[REDACTED]"',
    )
    // 4) 带常见前缀的密钥与微信 OpenID/UnionID 标识（如 sk_...、wx_openid_...、openid-...）
    .replace(/\b(?:sk|pk|ak|token|secret|key)[_-][A-Za-z0-9_-]{10,}\b/gi, '[KEY_REDACTED]')
    .replace(
      /\b(?:wx[_-]?openid|wx[_-]?unionid|openid|unionid|wx)[_-][A-Za-z0-9_-]{6,}\b/gi,
      '[OPENID]',
    )
    // 5) 裸微信 OpenID / UnionID（25–36 位 o 开头含数字的 base64url，避开普通英文单词）
    .replace(/\bo(?=[A-Za-z0-9_-]{24,35}\b)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]+\b/g, '[OPENID]')
    // 6) 邮箱与手机号
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[PHONE]')
    // 7) IPv6（含方括号 [2001:db8::1] / 外置与内置 %en0/%25en0 ZoneID、IPv4 映射 ::ffff:1.2.3.4、完整 8 段、压缩 ::、混合尾段，兼容中文标点与端口紧邻）
    .replace(
      /\[(?:::ffff:(?:\d{1,3}\.){3}\d{1,3}|(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:){1,7}:(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?(?::(?:\d{1,3}\.){3}\d{1,3})?|::(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?(?::(?:\d{1,3}\.){3}\d{1,3})?)(?:%(?:25)?[A-Za-z0-9._-]+)?\](?:%(?:25)?[A-Za-z0-9._-]+)?/gi,
      '[IP]',
    )
    .replace(
      /(?<![0-9a-fA-F:])::ffff:(?:\d{1,3}\.){3}\d{1,3}(?![0-9.])(?:%(?:25)?[A-Za-z0-9._-]+)?/gi,
      '[IP]',
    )
    .replace(
      /(?<![0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}(?![0-9a-fA-F:])(?:%(?:25)?[A-Za-z0-9._-]+)?/gi,
      '[IP]',
    )
    .replace(
      /(?<![0-9a-fA-F:])(?:(?:[0-9a-fA-F]{1,4}:){2,7}:(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?|[0-9a-fA-F]{1,4}::(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?|::(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*))(?::(?:\d{1,3}\.){3}\d{1,3})?(?![0-9a-fA-F:])(?:%(?:25)?[A-Za-z0-9._-]+)?/gi,
      '[IP]',
    )
    // 8) IPv4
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
    // 兜底屏蔽路径段中误带的邮箱、手机号、OpenID 或 IP
    const redactedSeg = redactAnalyticsText(seg, 80)
    if (redactedSeg !== seg) return '[redacted]'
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

/** 规范化错误类名（如 TypeError / WebGLContextLost），拒绝任意文本或敏感串 */
export function sanitizeErrorName(raw: unknown, fallback = 'ClientError'): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^A-Za-z0-9._-]/g, '')
    if (cleaned && SAFE_ERROR_NAME_RE.test(cleaned)) return cleaned
  }
  return fallback
}

/** 提取结构化 errorName 与脱敏 errorSummary（兼容 Error / 对象 / 字符串） */
export function extractClientErrorDetail(
  raw: unknown,
  fallbackName = 'ClientError',
): { errorName: string; errorSummary: string } {
  if (raw instanceof Error) {
    const errorName = sanitizeErrorName(raw.name || fallbackName, fallbackName)
    const msg = raw.message ? `${errorName}: ${raw.message}` : errorName
    return { errorName, errorSummary: redactAnalyticsText(msg) }
  }
  if (typeof raw === 'string') {
    const summary = redactAnalyticsText(raw)
    if (!summary) return { errorName: fallbackName, errorSummary: '' }
    const prefixMatch = /^([A-Za-z][A-Za-z0-9._-]{1,47})\s*[:：]/.exec(summary)
    const errorName = prefixMatch ? sanitizeErrorName(prefixMatch[1], fallbackName) : fallbackName
    return { errorName, errorSummary: summary }
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as {
      name?: unknown
      message?: unknown
      statusMessage?: unknown
      code?: unknown
    }
    const rawMsg =
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message
        : typeof obj.statusMessage === 'string' && obj.statusMessage.trim()
          ? obj.statusMessage
          : typeof obj.code === 'string' && obj.code.trim()
            ? obj.code
            : ''
    const errorName = sanitizeErrorName(obj.name ?? fallbackName, fallbackName)
    const combined = rawMsg
      ? rawMsg.startsWith(`${errorName}:`)
        ? rawMsg
        : `${errorName}: ${rawMsg}`
      : ''
    return { errorName, errorSummary: redactAnalyticsText(combined) }
  }
  return { errorName: fallbackName, errorSummary: '' }
}

/** 对错误消息做稳定归一化，剥离动态 ID/UUID/长数字/行列号，保证同类报错聚合到同一指纹 */
export function normalizeErrorMessageForFingerprint(raw: string): string {
  return redactAnalyticsText(raw, MAX_ERROR_SUMMARY_LEN)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b0x[0-9a-f]{4,}\b/gi, '<hex>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<hex>')
    .replace(/:\d+:\d+/g, ':<line>:<col>')
    .replace(/\b\d{4,}\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function fnv1a32(input: string, seed: number): string {
  let h = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/**
 * 计算稳定的无依赖错误指纹（Browser / Node 跨端一致）：
 * 基于 `errorName + normalizedMessage + normalizedRoute`，用于客户端防风暴限频与后台 Top 10 聚合。
 */
export function computeErrorFingerprint(input: {
  errorName?: string | null
  message: string
  path?: string | null
}): string {
  const errorName = sanitizeErrorName(input.errorName ?? 'ClientError', 'ClientError')
  const normalizedMsg = normalizeErrorMessageForFingerprint(input.message || errorName)
  const route = normalizeAnalyticsPath(input.path ?? '/') ?? '/'
  const basis = `${errorName}|${route}|${normalizedMsg}`
  const h1 = fnv1a32(basis, 0x811c9dc5)
  const h2 = fnv1a32(`${route}|${basis}`, 0x9e3779b1)
  return `fp_${h1}${h2}`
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
    const cleanFile = src.file.trim()
    if (redactAnalyticsText(cleanFile, 120) !== cleanFile) {
      return { ok: false, error: '文件名包含敏感字段' }
    }
    out.file = cleanFile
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

  if (src.errorName !== undefined) {
    if (typeof src.errorName !== 'string' || !SAFE_ERROR_NAME_RE.test(src.errorName.trim())) {
      return { ok: false, error: '非法的错误类型名 errorName' }
    }
    out.errorName = src.errorName.trim()
  }

  if (src.fingerprint !== undefined) {
    if (typeof src.fingerprint !== 'string' || !FINGERPRINT_RE.test(src.fingerprint.trim())) {
      return { ok: false, error: '非法的错误指纹 fingerprint' }
    }
    out.fingerprint = src.fingerprint.trim().toLowerCase()
  }

  if (src.action !== undefined) {
    if (typeof src.action !== 'string' || !VALID_SEMANTIC_ACTIONS.has(src.action)) {
      return { ok: false, error: '非法的业务动作 action' }
    }
    out.action = src.action as AnalyticsSemanticAction
  }

  if (src.aiAction !== undefined) {
    if (typeof src.aiAction !== 'string' || !VALID_AI_ACTIONS.has(src.aiAction)) {
      return { ok: false, error: '非法的 AI 动作类型 aiAction' }
    }
    out.aiAction = src.aiAction as AiActionKey
  }

  if (src.reasonCode !== undefined) {
    if (typeof src.reasonCode !== 'string' || !SAFE_REASON_CODE_RE.test(src.reasonCode.trim())) {
      return { ok: false, error: '非法的原因码 reasonCode' }
    }
    const cleanReason = src.reasonCode.trim()
    if (redactAnalyticsText(cleanReason, 48) !== cleanReason) {
      return { ok: false, error: '原因码包含敏感字段' }
    }
    out.reasonCode = cleanReason
  }

  if (src.source !== undefined) {
    if (typeof src.source !== 'string' || !SAFE_SOURCE_RE.test(src.source.trim())) {
      return { ok: false, error: '非法的来源标记 source' }
    }
    const cleanSource = src.source.trim()
    if (redactAnalyticsText(cleanSource, 40) !== cleanSource) {
      return { ok: false, error: '来源标记包含敏感字段' }
    }
    out.source = cleanSource
  }

  return { ok: true, value: Object.keys(out).length > 0 ? out : undefined }
}

function inferStepFromAiAction(aiAction?: AiActionKey): FunnelStep {
  if (aiAction === 'standardize') return 'standardize'
  if (aiAction === 'smart_points') return 'smart_points'
  if (aiAction === 'twin3d') return 'twin3d'
  if (aiAction === 'quote') return 'quote'
  if (aiAction === 'upload_detect' || aiAction === 'floorplan_import') return 'upload'
  return 'ai_step_succeeded'
}

/** 严格白名单解析单条分析事件（零外部依赖，拒绝非法枚举/畸形字段/敏感信息，向后兼容存储枚举） */
export function parseAnalyticsEventPayload(
  raw: unknown,
): { ok: true; event: ValidatedAnalyticsEvent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const obj = raw as Record<string, unknown>

  if (typeof obj.eventType !== 'string' || !VALID_INPUT_EVENT_TYPES.has(obj.eventType)) {
    return { ok: false, error: '不支持的 eventType' }
  }
  const inputEventType = obj.eventType as AnalyticsInputEventType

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

  // 将宣传期语义事件安全映射到既有的 5 个落库枚举，保证历史数据与 Postgres 枚举 100% 兼容
  let storageEventType: AnalyticsEventType
  if (
    inputEventType === 'funnel_step' ||
    inputEventType === 'wechat_qr_open' ||
    inputEventType === 'credits_insufficient' ||
    inputEventType === 'ai_step_succeeded'
  ) {
    storageEventType = 'funnel'
  } else if (inputEventType === 'ai_step_failed') {
    storageEventType = 'client_error'
  } else {
    storageEventType = inputEventType
  }

  // 按事件类型二次收口 meta 允许字段，避免非相关字段夹带冗余内容
  const rawMeta = metaRes.value
  let scopedMeta: AnalyticsEventMeta | undefined

  if (storageEventType === 'download') {
    if (rawMeta) {
      scopedMeta = {
        ...(rawMeta.target ? { target: rawMeta.target } : {}),
        ...(rawMeta.file ? { file: rawMeta.file } : {}),
        ...(rawMeta.version ? { version: rawMeta.version } : {}),
        ...(rawMeta.source ? { source: rawMeta.source } : {}),
      }
    }
  } else if (storageEventType === 'funnel') {
    const inferredStep: FunnelStep | undefined =
      inputEventType === 'wechat_qr_open'
        ? 'wechat_qr_open'
        : inputEventType === 'credits_insufficient'
          ? 'credits_insufficient'
          : inputEventType === 'ai_step_succeeded'
            ? (rawMeta?.step ?? inferStepFromAiAction(rawMeta?.aiAction))
            : rawMeta?.step
    const semanticAction: AnalyticsSemanticAction | undefined =
      inputEventType === 'wechat_qr_open' ||
      inputEventType === 'credits_insufficient' ||
      inputEventType === 'ai_step_succeeded' ||
      inputEventType === 'funnel_step'
        ? inputEventType
        : rawMeta?.action
    scopedMeta = {
      ...(inferredStep ? { step: inferredStep } : {}),
      ...(semanticAction ? { action: semanticAction } : {}),
      ...(rawMeta?.aiAction ? { aiAction: rawMeta.aiAction } : {}),
      ...(rawMeta?.reasonCode ? { reasonCode: rawMeta.reasonCode } : {}),
      ...(rawMeta?.durationMs !== undefined ? { durationMs: rawMeta.durationMs } : {}),
      ...(rawMeta?.source ? { source: rawMeta.source } : {}),
    }
  } else if (storageEventType === 'client_error') {
    const isAiStepFailed =
      inputEventType === 'ai_step_failed' || rawMeta?.action === 'ai_step_failed'
    const fallbackSummary =
      isAiStepFailed && (rawMeta?.aiAction || rawMeta?.reasonCode)
        ? redactAnalyticsText(
            `AiStepFailed: ${rawMeta.aiAction ?? 'other'}${rawMeta.reasonCode ? ` (${rawMeta.reasonCode})` : ''}`,
          )
        : undefined
    const errorSummary = rawMeta?.errorSummary ?? fallbackSummary
    const inferredName =
      rawMeta?.errorName ??
      (isAiStepFailed
        ? 'AiStepFailed'
        : errorSummary
          ? extractClientErrorDetail(errorSummary).errorName
          : undefined)
    const fingerprint =
      rawMeta?.fingerprint ??
      (errorSummary
        ? computeErrorFingerprint({
            errorName: inferredName,
            message: errorSummary,
            path: normalizedPath,
          })
        : undefined)
    scopedMeta = {
      ...(errorSummary ? { errorSummary } : {}),
      ...(inferredName ? { errorName: inferredName } : {}),
      ...(fingerprint ? { fingerprint } : {}),
      ...(isAiStepFailed ? { action: 'ai_step_failed' as const } : {}),
      ...(rawMeta?.aiAction ? { aiAction: rawMeta.aiAction } : {}),
      ...(rawMeta?.reasonCode ? { reasonCode: rawMeta.reasonCode } : {}),
      ...(rawMeta?.durationMs !== undefined ? { durationMs: rawMeta.durationMs } : {}),
      ...(rawMeta?.source ? { source: rawMeta.source } : {}),
    }
  }

  if (scopedMeta && Object.keys(scopedMeta).length === 0) scopedMeta = undefined

  // 事件级约束：download 必须带 target；funnel 必须带 step；client_error 必须带 errorSummary
  if (storageEventType === 'download' && !scopedMeta?.target) {
    return { ok: false, error: 'download 事件缺少 meta.target' }
  }
  if (storageEventType === 'funnel' && !scopedMeta?.step) {
    return { ok: false, error: 'funnel 事件缺少 meta.step' }
  }
  if (storageEventType === 'client_error' && !scopedMeta?.errorSummary) {
    return { ok: false, error: 'client_error 事件缺少 meta.errorSummary' }
  }

  return {
    ok: true,
    event: {
      eventType: storageEventType,
      path: normalizedPath,
      platform: rawPlatform as AnalyticsPlatform,
      ...(appVersion ? { appVersion } : {}),
      visitorHash: obj.visitorHash.trim().toLowerCase(),
      ...(scopedMeta ? { meta: scopedMeta } : {}),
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
