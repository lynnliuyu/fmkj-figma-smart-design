'use strict'

// 纯函数工具：不依赖 Electron，scripts/check.mjs 会直接用 Node 测试。

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/**
 * 规范化服务器地址：只接受 http(s)，去掉路径、查询和账号信息，返回 origin。
 * 省略协议时按 https 处理。无效时返回 null。
 */
function normalizeServerUrl(input) {
  if (typeof input !== 'string') return null
  let value = input.trim()
  if (!value) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`
  let url
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password || !url.hostname) return null
  return url.origin
}

/** url 与 origin 是否同源；blob: 地址按其创建页面的来源判断。 */
function isSameOrigin(url, origin) {
  if (!url || !origin) return false
  try {
    const target = new URL(url).origin
    return target !== 'null' && target === new URL(origin).origin
  } catch {
    return false
  }
}

/** 只允许交给系统打开的外部地址类型 */
function isSafeExternalUrl(url) {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}

// 桌面端允许导航与深链指向的业务路由白名单及按路由限定的查询参数白名单（#528 r2 安全收敛）。
// 明确排除 /api、/auth、/admin、/mp、/print/export-file、/login、/join、/downloads 等敏感或非工作台路径。
const DESKTOP_ROUTE_RULES = Object.freeze([
  {
    pattern: /^\/projects(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['tab', 'sheet', 'quoteId', 'context', 'status', 'q', 'view']),
  },
  {
    pattern: /^\/quotes\/[^/?#]+\/?$/,
    queryParams: new Set(['tab']),
  },
  {
    pattern: /^\/products(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['q', 'category', 'brand', 'ecosystem', 'page']),
  },
  {
    pattern: /^\/capabilities(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['tab', 'q']),
  },
  {
    pattern: /^\/templates(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['q', 'category']),
  },
  {
    pattern: /^\/membership(?:\/redeem)?\/?$/,
    queryParams: new Set(),
  },
  {
    pattern: /^\/settings(?:\/(?:company|mcp\/keys|reports))?\/?$/,
    queryParams: new Set(['tab']),
  },
  {
    pattern: /^\/ai(?:\/(?:chat|conversations(?:\/[^/?#]+)?))?\/?$/,
    queryParams: new Set(['conversation', 'projectId']),
  },
  {
    pattern: /^\/smart-home\/?$/,
    queryParams: new Set(),
  },
  {
    pattern: /^\/express(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(),
  },
  {
    pattern: /^\/print\/quotes\/[^/?#]+\/?$/,
    queryParams: new Set(['layout', 'template', 'style', 'markers', 'plans']),
  },
  {
    pattern: /^\/print\/contracts\/[^/?#]+\/?$/,
    queryParams: new Set(['style', 'layout']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/proposal\/?$/,
    queryParams: new Set(['template', 'markers', 'scope', 'quoteId', 'embed']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/(?:plans|checklist)\/?$/,
    queryParams: new Set(['style', 'layout', 'scope', 'quoteId']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/wiring\/?$/,
    queryParams: new Set(['style', 'layout']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/(?:handover|procurement|survey)\/?$/,
    queryParams: new Set(['style']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/after-sales\/?$/,
    queryParams: new Set(['style', 'backup']),
  },
])

const SHARE_ROUTE_PATTERN = /^\/share\/[A-Za-z0-9_-]{6,128}\/?$/

function matchDesktopRouteRule(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return null
  for (const rule of DESKTOP_ROUTE_RULES) {
    if (rule.pattern.test(pathname)) return rule
  }
  return null
}

/** 校验路径是否命中桌面端业务路由白名单。 */
function isAllowedDesktopRoute(pathname) {
  return Boolean(matchDesktopRouteRule(pathname))
}

function filterAllowedQueryParams(searchParams, allowedParams) {
  if (!allowedParams || allowedParams.size === 0) return ''
  const filtered = new URLSearchParams()
  for (const [key, value] of searchParams.entries()) {
    if (allowedParams.has(key) && value.length <= 200) {
      filtered.append(key, value)
    }
  }
  const serialized = filtered.toString()
  return serialized ? `?${serialized}` : ''
}

/**
 * 校验并规范化桌面导航站内路由：
 * - 必须是单斜杠相对路径且不含控制字符/反斜杠；
 * - 必须命中桌面端业务路由白名单（拒绝 /admin、/api、/auth、/print/export-file 等）；
 * - 仅保留该路由白名单内的查询参数，并一律剥离 #fragment。
 */
function sanitizeDesktopRoute(input) {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return null
  if (/[\r\n\0\\]/.test(trimmed)) return null
  let parsed
  try {
    parsed = new URL(trimmed, 'https://fmkj.local')
  } catch {
    return null
  }
  if (parsed.origin !== 'https://fmkj.local') return null
  const rule = matchDesktopRouteRule(parsed.pathname)
  if (!rule) return null
  const query = filterAllowedQueryParams(parsed.searchParams, rule.queryParams)
  return `${parsed.pathname}${query}`
}

/**
 * 深度链接 → 服务器页面地址（协议名忽略大小写）：
 * 仅放行命中桌面业务路由白名单与允许查询参数的同源页面，剥离 #fragment 与非白名单参数。
 *   fanmeng://open/projects/1  → https://服务器/projects/1
 *   FANMENG://projects/1?tab=quote → https://服务器/projects/1?tab=quote
 */
function deepLinkToUrl(raw, protocol, serverOrigin) {
  if (typeof raw !== 'string' || !protocol) return null
  let link
  try {
    link = new URL(raw.trim())
  } catch {
    return null
  }
  if (link.protocol.toLowerCase() !== `${String(protocol).toLowerCase()}:`) return null
  const host = link.hostname.toLowerCase() === 'open' ? '' : link.hostname
  const segments = `${host}/${link.pathname}`.split('/').filter(Boolean)
  const rawRoute = `/${segments.join('/')}${link.search}`
  const safeRoute = sanitizeDesktopRoute(rawRoute)
  if (!safeRoute) return null
  let target
  try {
    target = new URL(safeRoute, serverOrigin)
  } catch {
    return null
  }
  return isSameOrigin(target.href, serverOrigin) && sanitizeDesktopRoute(`${target.pathname}${target.search}`) === safeRoute
    ? target.href
    : null
}

/** 从进程参数列表中查找深度链接（忽略协议名大小写，如 FANMENG:// 或 fanmeng://）。 */
function findDeepLinkArg(argv, protocol) {
  if (!Array.isArray(argv) || !protocol) return null
  const prefix = `${String(protocol).toLowerCase()}://`
  return argv.find((arg) => typeof arg === 'string' && arg.trim().toLowerCase().startsWith(prefix)) || null
}

/**
 * 服务器页面地址 → 客户端深度链接（fanmeng://open/...）：
 * 仅保留桌面路由白名单与该路由允许的查询参数，剥离所有无关查询参数与 #fragment；
 * 非同源或非白名单路由回退到 fanmeng://open/projects。
 */
function urlToDeepLink(rawUrl, protocol, serverOrigin) {
  const scheme = String(protocol || 'fanmeng').toLowerCase()
  if (!isSameOrigin(rawUrl, serverOrigin)) return `${scheme}://open/projects`
  try {
    const parsed = new URL(rawUrl)
    const safeRoute = sanitizeDesktopRoute(`${parsed.pathname}${parsed.search}`)
    if (!safeRoute) return `${scheme}://open/projects`
    return `${scheme}://open/${safeRoute.replace(/^\/+/, '')}`
  } catch {
    return `${scheme}://open/projects`
  }
}

/**
 * 校验并净化「复制分享链接」输出的同源链接：
 * - 允许 /share/:token（剥离查询参数与 fragment）；
 * - 允许桌面业务路由白名单（仅保留允许查询参数，剥离 fragment）；
 * - 其余敏感/非白名单路径（如 /login、/admin、/auth）安全回退到 /projects。
 */
function sanitizeCopyableLink(rawUrl, serverOrigin) {
  const fallback = new URL('/projects', serverOrigin).href
  if (!isSameOrigin(rawUrl, serverOrigin)) return fallback
  try {
    const parsed = new URL(rawUrl)
    if (SHARE_ROUTE_PATTERN.test(parsed.pathname)) {
      const shareTarget = new URL(parsed.pathname, serverOrigin)
      return isSameOrigin(shareTarget.href, serverOrigin) ? shareTarget.href : fallback
    }
    const safeRoute = sanitizeDesktopRoute(`${parsed.pathname}${parsed.search}`)
    if (!safeRoute) return fallback
    const target = new URL(safeRoute, serverOrigin)
    return isSameOrigin(target.href, serverOrigin) ? target.href : fallback
  } catch {
    return fallback
  }
}

/** 校验并规范化站内相对路由（统一走桌面业务路由与查询参数白名单）。 */
function normalizeRelativeRoute(input) {
  return sanitizeDesktopRoute(input)
}

/** 判断页面路径是否允许写入「下次启动恢复页」：排除登录/注册/后台/打印/下载/提示页/业主分享页。 */
function shouldRememberVisitPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname === '/') return false
  return !/^\/(login|join|auth|admin|print|download|desktop-only|share)(\/|$)/i.test(pathname)
}

/** 比较版本号：a > b 返回 1，a < b 返回 -1，相等返回 0（忽略预发布后缀）。 */
function compareVersions(a, b) {
  const parse = (v) =>
    String(v ?? '')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff) return diff > 0 ? 1 : -1
  }
  return 0
}

/** 解析 electron-builder 生成的 latest.yml / latest-mac.yml（只取需要的字段）。 */
function parseUpdateFeed(text) {
  const field = (name) => {
    const match = new RegExp(`^${name}:\\s*['"]?([^'"\\r\\n]+?)['"]?\\s*$`, 'm').exec(String(text))
    return match ? match[1] : null
  }
  const files = []
  for (const line of String(text).split(/\r?\n/)) {
    const url = /^\s*-\s*url:\s*['"]?([^'"]+?)['"]?\s*$/.exec(line)
    if (url) {
      files.push({ url: url[1], size: null })
      continue
    }
    const size = /^\s+size:\s*(\d+)\s*$/.exec(line)
    if (size && files.length) files[files.length - 1].size = Number(size[1])
  }
  return { version: field('version'), path: field('path'), releaseDate: field('releaseDate'), files }
}

module.exports = {
  normalizeServerUrl,
  isSameOrigin,
  isSafeExternalUrl,
  isAllowedDesktopRoute,
  sanitizeDesktopRoute,
  sanitizeCopyableLink,
  deepLinkToUrl,
  findDeepLinkArg,
  urlToDeepLink,
  normalizeRelativeRoute,
  shouldRememberVisitPath,
  compareVersions,
  parseUpdateFeed,
}
