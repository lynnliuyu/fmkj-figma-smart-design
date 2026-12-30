'use strict'

// 纯函数工具：不依赖 Electron，scripts/check.mjs 会直接用 Node 测试。

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const PATH_TRAVERSAL_RE = /(?:^|\/)\.\.(?:\/|$)/
const MAX_FROM_PARAM_LEN = 200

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

/**
 * 判断地址是否为同源外部跳转中转页（例如「去京东买 / 去淘宝买」的 `/go/p/[id]`、`/go/p/[id]/tb`）。
 * 这类链接应由系统浏览器直接打开，避免 Electron 先弹出空白同源子窗口再拦 302 留下僵尸窗口。
 */
function isExternalRedirectPath(url, serverOrigin) {
  if (!isSameOrigin(url, serverOrigin)) return false
  try {
    const { pathname } = new URL(url)
    return pathname === '/go' || pathname.startsWith('/go/')
  } catch {
    return false
  }
}

// 桌面端允许导航与深链指向的业务路由白名单及按路由限定的查询参数白名单（#528 r2 / #849）。
// 明确排除 /api、/auth、/admin、/mp、/go、/print/export-file、/login、/join、/downloads 等敏感或中转路径。
const DESKTOP_ROUTE_RULES = Object.freeze([
  // B2C 公开与落地页路由（#849）
  {
    pattern: /^\/$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/home\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/demo(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['from', 'house', 'eco', 'theme', 'view', 'mode', 'plan']),
  },
  {
    pattern: /^\/guide\/?$/,
    queryParams: new Set(['from', 'tab', 'step']),
  },
  {
    pattern: /^\/catalog(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['from', 'q', 'category', 'brand', 'ecosystem', 'page']),
  },
  {
    pattern: /^\/install-hall(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(['from', 'city', 'province', 'status', 'q', 'page']),
  },
  {
    pattern: /^\/install-orders(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(['from', 'status', 'q']),
  },
  {
    pattern: /^\/partners(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(['from', 'tab', 'city']),
  },
  {
    pattern: /^\/download\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/ecosystems(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/showcase\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/brand\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/docs\/?$/,
    queryParams: new Set(['from']),
  },
  // 工作台业务路由
  {
    pattern: /^\/projects(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['tab', 'sheet', 'quoteId', 'context', 'status', 'q', 'view', 'from']),
  },
  {
    pattern: /^\/quotes\/[^/?#]+\/?$/,
    queryParams: new Set(['tab', 'from']),
  },
  {
    pattern: /^\/products(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['q', 'category', 'brand', 'ecosystem', 'page', 'from']),
  },
  {
    pattern: /^\/capabilities(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['tab', 'q', 'project', 'from']),
  },
  {
    pattern: /^\/templates(?:\/[^/?#]+)*\/?$/,
    queryParams: new Set(['q', 'category', 'from']),
  },
  {
    pattern: /^\/membership(?:\/redeem)?\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/settings(?:\/(?:company|mcp\/keys|reports))?\/?$/,
    queryParams: new Set(['tab', 'range', 'from']),
  },
  {
    pattern: /^\/ai(?:\/(?:chat|image(?:\/style)?|conversations(?:\/[^/?#]+)?))?\/?$/,
    queryParams: new Set(['conversation', 'projectId', 'from']),
  },
  {
    pattern: /^\/smart-home\/?$/,
    queryParams: new Set(['from']),
  },
  {
    pattern: /^\/express(?:\/[^/?#]+)?\/?$/,
    queryParams: new Set(['from', 'eco', 'style', 'tab']),
  },
  // 打印预览路由
  {
    pattern: /^\/print\/quotes\/[^/?#]+\/?$/,
    queryParams: new Set(['layout', 'template', 'style', 'markers', 'plans', 'from']),
  },
  {
    pattern: /^\/print\/contracts\/[^/?#]+\/?$/,
    queryParams: new Set(['style', 'layout', 'from']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/proposal\/?$/,
    queryParams: new Set(['template', 'markers', 'scope', 'quoteId', 'embed', 'from']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/(?:plans|checklist)\/?$/,
    queryParams: new Set(['style', 'layout', 'scope', 'quoteId', 'from']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/wiring\/?$/,
    queryParams: new Set(['style', 'layout', 'from']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/(?:handover|procurement|survey)\/?$/,
    queryParams: new Set(['style', 'from']),
  },
  {
    pattern: /^\/print\/projects\/[^/?#]+\/after-sales\/?$/,
    queryParams: new Set(['style', 'backup', 'from']),
  },
])

const SHARE_ROUTE_PATTERN = /^\/share\/[A-Za-z0-9_-]{6,128}\/?$/

function hasUnsafeEncodedPath(raw) {
  let cur = raw.split(/[?#]/, 1)[0]
  for (let i = 0; i < 3; i += 1) {
    if (CONTROL_CHAR_RE.test(cur) || cur.includes('\\')) return true
    if (cur.startsWith('//') || /^\/[a-z][a-z0-9+.-]*:/i.test(cur)) return true
    if (PATH_TRAVERSAL_RE.test(cur)) return true
    let next
    try {
      next = decodeURIComponent(cur)
    } catch {
      return true
    }
    if (next === cur) break
    cur = next
  }
  return CONTROL_CHAR_RE.test(cur) || cur.includes('\\') || cur.startsWith('//') || PATH_TRAVERSAL_RE.test(cur)
}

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

/**
 * 校验并净化 `?from=` 返回来源参数（防开放重定向、协议注入、路径穿越与嵌套膨胀）：
 * 只接受单斜杠同源白名单相对路径，不允许嵌套 `from` 参数，一律剥离 `#fragment`。
 */
function sanitizeFromParam(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_FROM_PARAM_LEN) return null
  return sanitizeDesktopRouteInternal(trimmed, { allowFromParam: false })
}

function filterAllowedQueryParams(searchParams, allowedParams, { allowFromParam = true } = {}) {
  if (!allowedParams || allowedParams.size === 0) return ''
  const filtered = new URLSearchParams()
  for (const [key, value] of searchParams.entries()) {
    if (!allowedParams.has(key) || value.length > 200) continue
    if (key === 'from') {
      if (!allowFromParam) continue
      const safeFrom = sanitizeFromParam(value)
      if (safeFrom) filtered.append('from', safeFrom)
      continue
    }
    filtered.append(key, value)
  }
  const serialized = filtered.toString()
  return serialized ? `?${serialized}` : ''
}

function sanitizeDesktopRouteInternal(input, { allowFromParam = true } = {}) {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return null
  if (CONTROL_CHAR_RE.test(trimmed) || trimmed.includes('\\')) return null
  if (hasUnsafeEncodedPath(trimmed)) return null
  let parsed
  try {
    parsed = new URL(trimmed, 'https://fmkj.local')
  } catch {
    return null
  }
  if (parsed.origin !== 'https://fmkj.local') return null
  const rule = matchDesktopRouteRule(parsed.pathname)
  if (!rule) return null
  const query = filterAllowedQueryParams(parsed.searchParams, rule.queryParams, { allowFromParam })
  return `${parsed.pathname}${query}`
}

/**
 * 校验并规范化桌面导航站内路由：
 * - 必须是单斜杠相对路径且不含控制字符/反斜杠/路径穿越；
 * - 必须命中桌面端业务路由白名单（拒绝 /admin、/api、/auth、/go、/print/export-file 等）；
 * - 仅保留该路由白名单内的查询参数（其中 `from` 经站内安全校验），并一律剥离 #fragment。
 */
function sanitizeDesktopRoute(input) {
  return sanitizeDesktopRouteInternal(input, { allowFromParam: true })
}

/**
 * 深度链接 → 服务器页面地址（协议名忽略大小写）：
 * 仅放行命中桌面业务路由白名单与允许查询参数的同源页面，剥离 #fragment 与非白名单参数。
 *   fanmeng://open/projects/1  → https://服务器/projects/1
 *   FANMENG://projects/1?tab=quote → https://服务器/projects/1?tab=quote
 *   fanmeng://open/home → https://服务器/home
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
  // 拒绝原始路径中的 .. 穿越或双斜杠绕过（防止 fanmeng://open/.. 归一化成 /）
  const rawAfterScheme = raw.trim().slice(`${link.protocol}//`.length).split(/[?#]/, 1)[0]
  if (PATH_TRAVERSAL_RE.test(rawAfterScheme) || /%2e/i.test(rawAfterScheme) || rawAfterScheme.includes('\\')) {
    return null
  }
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

/**
 * 判断页面路径是否允许写入「下次启动恢复页」（#849 防循环白屏）：
 * 排除根路径、登录/注册/后台/接口/外链跳转/打印/下载/客户端提示页/业主分享页，
 * 以及已下线或高危编辑路由（`/capabilities/cad`、`/capabilities/wiring`、`contract` 等）。
 */
function shouldRememberVisitPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname === '/') return false
  if (
    /^\/(login|join|auth|admin|api|mp|go|print|download|downloads|desktop-only|share|contract|contracts)(\/|$)/i.test(
      pathname,
    )
  ) {
    return false
  }
  if (/^\/capabilities\/(cad|wiring)(\/|$)/i.test(pathname)) return false
  if (/^\/projects\/[^/?#]+\/contracts?(\/|$)/i.test(pathname)) return false
  return true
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
  isExternalRedirectPath,
  isAllowedDesktopRoute,
  sanitizeFromParam,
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
