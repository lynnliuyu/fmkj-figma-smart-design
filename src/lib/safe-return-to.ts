/**
 * 全站「从哪儿进、后退就回哪儿」统一安全来源路径工具（Issue #783）。
 *
 * 安全基线（严防开放重定向与协议注入）：
 * - 仅接受同源站内相对路径：必须以单个 `/` 开头；
 * - 拒绝 `//`、反斜杠 `\`、协议前缀（`http:`/`https:`/`javascript:`/`data:`）、ASCII 控制字符与编码绕过；
 * - 拒绝 `/login`、`/auth/`、`/api/` 等非页面路由作为回跳目标。
 */

const SENTINEL_ORIGIN = 'https://fmkj.local'
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const MAX_RETURN_TO_LEN = 512

const DISALLOWED_RETURN_PREFIXES = ['/login', '/auth/', '/api/', '/mp/'] as const

function hasUnsafeEncodedLayer(raw: string): boolean {
  let cur = raw
  for (let i = 0; i < 3; i++) {
    if (CONTROL_CHAR_RE.test(cur) || cur.includes('\\')) return true
    if (cur.startsWith('//') || /^\/[a-z][a-z0-9+.-]*:/i.test(cur)) return true
    let next: string
    try {
      next = decodeURIComponent(cur)
    } catch {
      return true
    }
    if (next === cur) break
    cur = next
  }
  return CONTROL_CHAR_RE.test(cur) || cur.includes('\\') || cur.startsWith('//')
}

/**
 * 校验并规整同源站内返回路径；任何非法、外域或协议注入输入一律安全回退 `fallback`。
 */
export function sanitizeReturnTo(raw: string | null | undefined, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_RETURN_TO_LEN) return fallback
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  if (CONTROL_CHAR_RE.test(trimmed) || trimmed.includes('\\')) return fallback
  if (hasUnsafeEncodedLayer(trimmed)) return fallback

  let parsed: URL
  try {
    parsed = new URL(trimmed, SENTINEL_ORIGIN)
  } catch {
    return fallback
  }

  if (parsed.origin !== SENTINEL_ORIGIN) return fallback
  if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return fallback
  // 防止路径穿越或规整后逃逸为非页面路径
  if (trimmed.split(/[?#]/, 1)[0]?.includes('..')) return fallback
  const lowerPath = parsed.pathname.toLowerCase()
  if (DISALLOWED_RETURN_PREFIXES.some((p) => lowerPath === p || lowerPath.startsWith(p))) {
    return fallback
  }

  return `${parsed.pathname}${parsed.search}`
}

/**
 * 为目标站内链接安全追加 `?from=<currentPath>`，自动保留目标原有查询参数。
 * 若 `fromPath` 未通过站内路径校验，则原样返回 `targetHref`。
 */
export function appendReturnTo(targetHref: string, fromPath: string | null | undefined): string {
  const safeFrom = sanitizeReturnTo(fromPath, '')
  if (!safeFrom) return targetHref
  try {
    const url = new URL(targetHref, SENTINEL_ORIGIN)
    if (url.origin !== SENTINEL_ORIGIN) return targetHref
    url.searchParams.set('from', safeFrom)
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return targetHref
  }
}

/** 根据站内来源路径自动推导自然人话返回文案，杜绝硬编码「返回归档」。 */
export function labelForReturnTo(href: string, fallbackLabel = '返回上级'): string {
  const pathname = (href.split(/[?#]/, 1)[0] ?? '').replace(/\/+$/, '') || '/'

  if (
    /^\/projects\/[^/]+\/point-map$/.test(pathname) ||
    /^\/projects\/[^/]+\/points$/.test(pathname)
  ) {
    return '返回点位图'
  }
  if (/^\/projects\/[^/]+\/twin-3d$/.test(pathname)) return '返回 3D 空间'
  if (/^\/projects\/[^/]+\/quotes\/[^/]+$/.test(pathname)) return '返回报价单'
  if (/^\/projects\/[^/]+\/quotes$/.test(pathname)) return '返回报价列表'
  if (
    /^\/projects\/[^/]+\/proposal$/.test(pathname) ||
    /^\/projects\/[^/]+\/archive$/.test(pathname)
  ) {
    return '返回方案页'
  }
  if (/^\/projects\/[^/]+\/contract$/.test(pathname)) return '返回合同'
  if (/^\/projects\/[^/]+\/after-sales$/.test(pathname)) return '返回售后维保'
  if (/^\/projects\/[^/]+$/.test(pathname)) return '返回项目信息'
  if (pathname === '/home') return '返回首页'
  if (pathname === '/') return '返回 3D 演示'
  if (pathname === '/ecosystems' || pathname.startsWith('/ecosystems/')) return '返回生态专题'
  if (pathname === '/projects') return '返回项目列表'
  if (pathname === '/capabilities/cad') return '返回 CAD 编辑'
  if (pathname === '/capabilities/tools') return '返回实用小工具'
  if (pathname.startsWith('/capabilities')) return '返回能力中心'
  if (pathname.startsWith('/products')) return '返回产品库'
  if (pathname.startsWith('/settings')) return '返回设置'
  if (pathname.startsWith('/quotes/')) return '返回报价单'
  return fallbackLabel
}

export type ContextualBackTarget = {
  href: string
  label: string
}

/**
 * 统一解析当前页面的「返回」落点与文案：
 * - 带有合法同源 `?from=` 时精确回到来源页并匹配对应中文文案；
 * - 新标签直开或 `?from=` 非法时，优雅回退至默认上级页面。
 */
export function resolveContextualBack(opts: {
  from?: string | null
  fallbackHref: string
  fallbackLabel?: string
}): ContextualBackTarget {
  const safeFallback = sanitizeReturnTo(opts.fallbackHref, '/projects')
  const safeFrom = sanitizeReturnTo(opts.from, '')
  if (safeFrom) {
    // 历史 `/projects/[id]/archive` 来源自动归一化为规范方案页，同时显示「返回方案页」
    const normalizedHref = safeFrom.replace(
      /^(\/projects\/[^/]+)\/archive(?=\/|$|\?)/,
      '$1/proposal',
    )
    return {
      href: normalizedHref,
      label: labelForReturnTo(normalizedHref, opts.fallbackLabel ?? '返回上级'),
    }
  }
  return {
    href: safeFallback,
    label: opts.fallbackLabel ?? labelForReturnTo(safeFallback, '返回上级'),
  }
}
