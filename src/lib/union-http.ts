/**
 * 电商联盟（京东 / 淘宝 TOP）服务端客户端共享底层工具：
 * - 北京时间（UTC+8）标准时间戳格式化；
 * - 标准 MD5 签名（过滤 `sign` 与空值、ASCII 升序拼接、首尾夹密钥）；
 * - 网关 HTTPS 主机白名单校验；
 * - 防 SSRF 逐跳重定向白名单主图抓取。
 */
import crypto from 'node:crypto'

export type UnionFetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** 校验网关 URL 为纯 HTTPS 且主机名在允许集合内（防环境变量或代理注入 SSRF）。 */
export function isSafeHttpsHostUrl(rawUrl: string, allowedHosts: ReadonlySet<string>): boolean {
  try {
    const url = new URL(rawUrl)
    const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
    return url.protocol === 'https:' && !url.username && !url.password && allowedHosts.has(host)
  } catch {
    return false
  }
}

/** 按北京时间（UTC+8）格式化网关要求的 `YYYY-MM-DD HH:mm:ss`。 */
export function formatCstTimestamp(date: Date = new Date()): string {
  const d = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/** 标准联盟网关 MD5 签名：`secret + sorted(key + value) + secret` 转 32 位大写。 */
export function signUnionMd5Params(
  params: Record<string, string | undefined | null>,
  secret: string,
): string {
  const joined = Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] != null && params[k] !== '')
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join('')
  return crypto
    .createHash('md5')
    .update(`${secret}${joined}${secret}`, 'utf8')
    .digest('hex')
    .toUpperCase()
}

/** 逐跳校验 CDN 白名单并安全拉取主图响应（最多 4 跳，禁用自动跟随重定向，防 SSRF）。 */
export async function fetchWhitelistedImageResponse(opts: {
  rawImageUrl: string
  normalizeUrl: (raw: unknown) => string | null
  timeoutMs: number
  fetchFn?: UnionFetchLike
  errors: {
    invalidUrl: string
    networkFailed: string
    invalidRedirectTarget: string
  }
}): Promise<{ ok: true; res: Response; finalUrl: string } | { ok: false; error: string }> {
  const fetchImpl = opts.fetchFn ?? fetch
  let currentUrl = opts.normalizeUrl(opts.rawImageUrl)
  if (!currentUrl) return { ok: false, error: opts.errors.invalidUrl }

  let res: Response | null = null
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(opts.timeoutMs),
      })
    } catch {
      return { ok: false, error: opts.errors.networkFailed }
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      void res.body?.cancel().catch(() => undefined)
      if (!location) return { ok: false, error: '主图重定向缺少目标地址' }
      let nextUrl: string
      try {
        nextUrl = new URL(location, currentUrl).toString()
      } catch {
        return { ok: false, error: '主图重定向地址无效' }
      }
      const checked = opts.normalizeUrl(nextUrl)
      if (!checked) return { ok: false, error: opts.errors.invalidRedirectTarget }
      currentUrl = checked
      continue
    }
    break
  }

  if (!res || !res.ok) {
    return { ok: false, error: `下载主图失败（HTTP ${res?.status ?? 0}）` }
  }
  return { ok: true, res, finalUrl: currentUrl }
}
