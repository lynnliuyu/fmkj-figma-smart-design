/**
 * 同源 CSRF 校验（供登录/协作等需要校验 Browser Same-Origin 的 HTTP 路由共用）。
 *
 * 与 AI 渠道管理端点的其余 HTTP 工具拆开，避免公开协作路由间接拉入 AI 模板配置模块。
 */

export function checkSameOrigin(request: Request): { ok: true } | { ok: false; error: string } {
  const selfHosts = new Set<string>()
  const rawHost = request.headers.get('host')
  if (rawHost) {
    for (const part of rawHost.split(',')) {
      const host = part.trim().toLowerCase()
      if (host) selfHosts.add(host)
    }
  }

  const origin = request.headers.get('origin')
  if (origin) {
    let originHost: string
    try {
      originHost = new URL(origin).host.toLowerCase()
    } catch {
      return { ok: false, error: '请求来源无效' }
    }
    if (selfHosts.size > 0 && !selfHosts.has(originHost)) {
      return { ok: false, error: '跨站请求已被拒绝' }
    }
    return { ok: true }
  }

  const site = request.headers.get('sec-fetch-site')
  if (site && site.toLowerCase() === 'cross-site') {
    return { ok: false, error: '跨站请求已被拒绝' }
  }
  return { ok: true }
}

/** route.ts 统一入口：先过同源 CSRF 校验，不通过直接返回 403。 */
export function rejectCrossOrigin(request: Request): Response | null {
  const result = checkSameOrigin(request)
  return result.ok ? null : Response.json({ ok: false, error: result.error }, { status: 403 })
}
