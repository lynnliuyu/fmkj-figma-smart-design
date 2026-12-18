/**
 * 户型图风格化与标准化共用的安全 HTTP 传输层：
 * - 复用 #724 公共 DNS（223.5.5.5 / 223.6.6.6）IPv4 兜底与 fail-closed SSRF 守卫；
 * - 统一流式 50MB 体积上限（fetch 与直连 HTTPS 一致）；
 * - 统一可中止短退避重试（ECONNRESET / UND_ERR_SOCKET / HTTP 502 / 503 / 504）；
 * - 所有诊断日志严格仅含 stage + 白名单 errno + 数字 HTTP status（0 URL / 密钥 / IP 泄露）。
 */
import dnsPromises, { Resolver } from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'

import { isBlockedIPv4 } from '@/lib/ai-channels-url-guard'

const DEFAULT_GLOBAL_FETCH = globalThis.fetch

export type StyleTransferErrorKind = 'client' | 'upstream'

export class StyleTransferError extends Error {
  status?: number
  kind: StyleTransferErrorKind
  constructor(message: string, status?: number, kind?: StyleTransferErrorKind) {
    super(message)
    this.name = 'StyleTransferError'
    this.status = status
    this.kind = kind ?? (typeof status === 'number' && status >= 500 ? 'upstream' : 'client')
  }
}

export const PUBLIC_DNS_SERVERS = ['223.5.5.5', '223.6.6.6'] as const
export const DOWNLOAD_SOCKET_RETRY_BACKOFF_MS = 300
export const MAX_DOWNLOAD_IMAGE_BYTES = 50 * 1024 * 1024

export const DNS_FALLBACK_ERRNO_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN'])
export const SOCKET_RETRY_ERRNO_CODES = new Set(['ECONNRESET', 'UND_ERR_SOCKET'])
export const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504])

/** 仅允许输出的标准网络/系统错误码白名单（禁止任何 URL、密钥、响应体或供应商名进入日志）。 */
export const ALLOWED_SYSTEM_ERRNO_CODES = new Set<string>([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENODATA',
  'ESERVFAIL',
  'ETIMEOUT',
  'EREFUSED',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_ABORTED',
  'ABORT_ERR',
])

const BLOCKED_FALLBACK_HOSTNAMES = new Set([
  'localhost',
  '0.0.0.0',
  '127.0.0.1',
  '::1',
  '::',
  'metadata',
  'metadata.google.internal',
  'instance-data',
])

const PRIVATE_FALLBACK_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.home.arpa']
const PUBLIC_FQDN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

/** 从异常链（err / cause / AggregateError.errors）中仅提取白名单标准 errno，未命中返回 undefined。 */
export function extractSanitizedErrno(err: unknown): string | undefined {
  const queue: unknown[] = [err]
  const seen = new WeakSet<object>()
  for (let steps = 0; queue.length > 0 && steps < 12; steps++) {
    const cur = queue.shift()
    if (!cur || typeof cur !== 'object') continue
    if (seen.has(cur)) continue
    seen.add(cur)
    const rec = cur as { code?: unknown; cause?: unknown; errors?: unknown }
    if (typeof rec.code === 'string') {
      const normalized = rec.code.trim().toUpperCase()
      if (ALLOWED_SYSTEM_ERRNO_CODES.has(normalized)) return normalized
    }
    if (rec.cause !== undefined) queue.push(rec.cause)
    if (Array.isArray(rec.errors)) {
      for (const nested of rec.errors.slice(0, 4)) queue.push(nested)
    }
  }
  return undefined
}

/** 静态校验公共 DNS 兜底的目标 URL：仅允许默认 443 端口的公网 HTTPS 域名，绝不放行私网/IP/凭据。 */
export function parsePublicHttpsUrlForDnsFallback(rawUrl: string): URL | null {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  if (parsed.port && parsed.port !== '443') return null
  const host = parsed.hostname.toLowerCase()
  if (!host || BLOCKED_FALLBACK_HOSTNAMES.has(host)) return null
  if (PRIVATE_FALLBACK_HOST_SUFFIXES.some((s) => host.endsWith(s))) return null
  if (isIP(host) !== 0) return null
  if (!PUBLIC_FQDN_RE.test(host)) return null
  return parsed
}

/** 严格 fail-closed 校验公共 DNS 返回的全部 IPv4 A 记录（任意一条命中私网/保留段即整批拒绝）。 */
export function assertPublicIpv4Records(addresses: readonly string[]): string[] {
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new StyleTransferError('公共 DNS 未返回可用的 IPv4 地址', undefined, 'upstream')
  }
  const validated: string[] = []
  for (const rawIp of addresses) {
    const ip = typeof rawIp === 'string' ? rawIp.trim() : ''
    if (isIP(ip) !== 4 || isBlockedIPv4(ip)) {
      throw new StyleTransferError(
        '图片下载目标解析到受限内网地址，已拒绝连接',
        undefined,
        'upstream',
      )
    }
    validated.push(ip)
  }
  return validated
}

export type PublicDnsResolve4Fn = (hostname: string, signal: AbortSignal) => Promise<string[]>

export type DirectHttpsGetFn = (opts: {
  ip: string
  url: URL
  signal: AbortSignal
}) => Promise<{ status: number; buffer: Buffer }>

export type DirectHttpsPostFn = (opts: {
  ip: string
  url: URL
  headers: Record<string, string>
  body: Buffer
  signal: AbortSignal
}) => Promise<{ status: number; buffer: Buffer }>

export async function resolveSystemIpv4ViaDns(
  hostname: string,
  signal: AbortSignal,
): Promise<string[]> {
  if (signal.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  let onAbort: (() => void) | null = null
  const abortPromise = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
  })
  const lookupPromise = dnsPromises
    .lookup(hostname, { family: 4, all: true })
    .then((entries) => entries.map((entry) => entry.address))
  lookupPromise.catch(() => undefined)
  abortPromise.catch(() => undefined)
  try {
    return await Promise.race([lookupPromise, abortPromise])
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}

export async function resolvePublicIpv4ViaDns(
  hostname: string,
  signal: AbortSignal,
): Promise<string[]> {
  if (signal.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  const resolver = new Resolver()
  resolver.setServers([...PUBLIC_DNS_SERVERS])

  let onAbort: (() => void) | null = null
  const abortPromise = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      resolver.cancel()
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
  const resolvePromise = resolver.resolve4(hostname)
  resolvePromise.catch(() => undefined)
  abortPromise.catch(() => undefined)

  try {
    return await Promise.race([resolvePromise, abortPromise])
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}

async function directHttpsRequest(opts: {
  method: 'GET' | 'POST'
  ip: string
  url: URL
  headers?: Record<string, string>
  body?: Buffer
  signal: AbortSignal
  maxBytes?: number
  oversizeMessage: string
}): Promise<{ status: number; buffer: Buffer }> {
  const { method, ip, url, signal, body, oversizeMessage } = opts
  const maxBytes = opts.maxBytes ?? MAX_DOWNLOAD_IMAGE_BYTES
  if (signal.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  return new Promise<{ status: number; buffer: Buffer }>((resolve, reject) => {
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      fn()
    }
    const onAbort = () => {
      const reason = signal.reason ?? new DOMException('Aborted', 'AbortError')
      finish(() => reject(reason))
      req.destroy(reason instanceof Error ? reason : undefined)
    }

    const headers: Record<string, string> = {
      ...(opts.headers ?? {}),
      Host: url.host,
      ...(body ? { 'Content-Length': String(body.length) } : {}),
    }

    const req = https.request(
      {
        host: ip,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method,
        servername: url.hostname,
        rejectUnauthorized: true,
        headers,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status < 200 || status >= 300) {
          finish(() => resolve({ status, buffer: Buffer.alloc(0) }))
          res.destroy()
          req.destroy()
          return
        }
        const rawCl = res.headers['content-length']
        const clHeader = Array.isArray(rawCl) ? rawCl[0] : rawCl
        const contentLength = clHeader ? Number(clHeader) : Number.NaN
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          finish(() => reject(new StyleTransferError(oversizeMessage, undefined, 'upstream')))
          res.destroy()
          req.destroy()
          return
        }
        const chunks: Buffer[] = []
        let totalBytes = 0
        res.on('data', (chunk: Buffer | string) => {
          if (settled) return
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          totalBytes += buf.length
          if (totalBytes > maxBytes) {
            finish(() => reject(new StyleTransferError(oversizeMessage, undefined, 'upstream')))
            res.destroy()
            req.destroy()
            return
          }
          chunks.push(buf)
        })
        res.on('end', () => {
          if (signal.aborted) {
            finish(() => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')))
            return
          }
          finish(() => resolve({ status, buffer: Buffer.concat(chunks, totalBytes) }))
        })
        res.on('aborted', () => {
          finish(() =>
            reject(
              signal.aborted
                ? (signal.reason ?? new DOMException('Aborted', 'AbortError'))
                : Object.assign(new Error('Response aborted'), { code: 'ECONNRESET' }),
            ),
          )
        })
        res.on('close', () => {
          if (!res.complete) {
            finish(() =>
              reject(
                signal.aborted
                  ? (signal.reason ?? new DOMException('Aborted', 'AbortError'))
                  : Object.assign(new Error('Response closed prematurely'), { code: 'ECONNRESET' }),
              ),
            )
          }
        })
        res.on('error', (err) => finish(() => reject(err)))
      },
    )

    req.on('error', (err) => {
      finish(() =>
        reject(signal.aborted ? (signal.reason ?? new DOMException('Aborted', 'AbortError')) : err),
      )
    })

    signal.addEventListener('abort', onAbort, { once: true })
    if (body) {
      req.end(body)
    } else {
      req.end()
    }
  })
}

export async function directHttpsGet(opts: {
  ip: string
  url: URL
  signal: AbortSignal
}): Promise<{ status: number; buffer: Buffer }> {
  return directHttpsRequest({
    method: 'GET',
    ip: opts.ip,
    url: opts.url,
    signal: opts.signal,
    oversizeMessage: '下载生成图体积超限',
  })
}

export async function directHttpsPost(opts: {
  ip: string
  url: URL
  headers: Record<string, string>
  body: Buffer
  signal: AbortSignal
}): Promise<{ status: number; buffer: Buffer }> {
  return directHttpsRequest({
    method: 'POST',
    ip: opts.ip,
    url: opts.url,
    headers: opts.headers,
    body: opts.body,
    signal: opts.signal,
    oversizeMessage: '风格化接口响应体积超限',
  })
}

export async function sleepWithAbort(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  if (delayMs <= 0) return
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, delayMs)
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) timer.unref()
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function readBoundedResponseBuffer(
  res: Response,
  signal: AbortSignal,
  opts?: { maxBytes?: number; oversizeMessage?: string },
): Promise<Buffer> {
  const maxBytes = opts?.maxBytes ?? MAX_DOWNLOAD_IMAGE_BYTES
  const oversizeMessage = opts?.oversizeMessage ?? '下载生成图体积超限'
  const contentLengthHeader = res.headers?.get('content-length')
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    void res.body?.cancel().catch(() => undefined)
    throw new StyleTransferError(oversizeMessage, undefined, 'upstream')
  }
  if (signal.aborted) {
    void res.body?.cancel().catch(() => undefined)
    throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) {
      throw new StyleTransferError(oversizeMessage, undefined, 'upstream')
    }
    return buf
  }
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let totalBytes = 0
  try {
    for (;;) {
      if (signal.aborted) {
        await reader.cancel().catch(() => undefined)
        throw signal.reason ?? new DOMException('Aborted', 'AbortError')
      }
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.byteLength > 0) {
        totalBytes += value.byteLength
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined)
          throw new StyleTransferError(oversizeMessage, undefined, 'upstream')
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
      }
    }
  } finally {
    reader.releaseLock()
  }
  if (signal.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  return Buffer.concat(chunks, totalBytes)
}

export async function downloadImage(
  url: string,
  opts?: {
    signal?: AbortSignal
    timeoutMs?: number
    fetchFn?: typeof fetch
    systemResolve4Fn?: PublicDnsResolve4Fn
    resolve4Fn?: PublicDnsResolve4Fn
    httpsGetFn?: DirectHttpsGetFn
    retryBackoffMs?: number
  },
): Promise<Buffer> {
  const backoffMs = Math.max(0, opts?.retryBackoffMs ?? DOWNLOAD_SOCKET_RETRY_BACKOFF_MS)
  const signal =
    opts?.signal ??
    (typeof opts?.timeoutMs === 'number'
      ? AbortSignal.timeout(Math.max(1, opts.timeoutMs))
      : AbortSignal.timeout(60_000))

  // 前置静态校验：任何网络/DNS 请求之前拒绝非公网 HTTPS / 非 443 / IP 字面量 / 凭据 / 内网域名
  const parsed = parsePublicHttpsUrlForDnsFallback(url)
  if (!parsed) {
    throw new StyleTransferError('图片下载目标地址不合法，已拒绝连接', undefined, 'upstream')
  }

  const httpsGet = opts?.httpsGetFn ?? directHttpsGet
  const publicResolve4 = opts?.resolve4Fn ?? resolvePublicIpv4ViaDns
  const systemResolve4 = opts?.systemResolve4Fn ?? resolveSystemIpv4ViaDns
  const useCustomFetch = Boolean(
    opts?.fetchFn && opts.fetchFn !== DEFAULT_GLOBAL_FETCH && !opts?.systemResolve4Fn,
  )

  const directDownloadByResolver = async (
    resolver: PublicDnsResolve4Fn,
    origErr?: unknown,
  ): Promise<Buffer> => {
    let rawAddresses: string[]
    try {
      rawAddresses = await resolver(parsed.hostname, signal)
    } catch (dnsErr) {
      if (signal.aborted || dnsErr instanceof StyleTransferError) throw dnsErr
      if (extractSanitizedErrno(dnsErr)) throw dnsErr
      throw origErr ?? dnsErr
    }
    const publicIps = assertPublicIpv4Records(rawAddresses)
    const directRes = await httpsGet({ ip: publicIps[0]!, url: parsed, signal })
    if (directRes.status < 200 || directRes.status >= 300) {
      throw new StyleTransferError(
        `下载生成图失败：HTTP ${directRes.status}`,
        directRes.status,
        'upstream',
      )
    }
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    }
    return directRes.buffer
  }

  const shouldRetryDirect = async (
    err: unknown,
    stage: 'download_fetch' | 'download_dns_fallback',
    attempt: number,
    canRetry: boolean,
  ): Promise<boolean> => {
    if (signal.aborted) throw err
    const errno = extractSanitizedErrno(err)
    const retryableHttp =
      err instanceof StyleTransferError &&
      typeof err.status === 'number' &&
      TRANSIENT_HTTP_STATUSES.has(err.status)
    const retryableSocket = Boolean(errno && SOCKET_RETRY_ERRNO_CODES.has(errno))
    if (canRetry && (retryableHttp || retryableSocket)) {
      console.warn('[style-transfer]', {
        stage,
        ...(errno ? { errno } : {}),
        ...(err instanceof StyleTransferError && typeof err.status === 'number'
          ? { status: err.status }
          : {}),
        attempt: attempt + 1,
        retrying: true,
      })
      await sleepWithAbort(backoffMs, signal)
      return true
    }
    return false
  }

  // 生产主路径：先解析并校验全部 IPv4，再直连固定公网 IP（防 DNS 重绑定、禁 3xx 重定向、50MB 上限）
  if (!useCustomFetch) {
    let usePublicDns = false
    let lastOrigErr: unknown = null
    for (let attempt = 0; attempt < 2; attempt++) {
      const canRetry = attempt === 0 && !signal.aborted
      if (usePublicDns) {
        try {
          return await directDownloadByResolver(publicResolve4, lastOrigErr)
        } catch (dnsErr) {
          if (await shouldRetryDirect(dnsErr, 'download_dns_fallback', attempt, canRetry)) continue
          throw dnsErr
        }
      }
      try {
        return await directDownloadByResolver(systemResolve4)
      } catch (err) {
        if (signal.aborted) throw err
        const errno = extractSanitizedErrno(err)
        if (errno && DNS_FALLBACK_ERRNO_CODES.has(errno)) {
          usePublicDns = true
          lastOrigErr = err
          try {
            return await directDownloadByResolver(publicResolve4, err)
          } catch (dnsErr) {
            if (await shouldRetryDirect(dnsErr, 'download_dns_fallback', attempt, canRetry)) {
              continue
            }
            throw dnsErr
          }
        }
        if (await shouldRetryDirect(err, 'download_fetch', attempt, canRetry)) continue
        throw err
      }
    }
    throw new StyleTransferError('下载生成图失败，请稍后重试', 502, 'upstream')
  }

  // 注入自定义 fetchFn（测试或自定义适配层）：同样已通过前置 URL 校验且严格 redirect: 'manual' 禁止 3xx 跟随
  const fetchImpl = opts!.fetchFn!
  const fetchOnce = async (): Promise<Buffer> => {
    const res = await fetchImpl(url, { signal, redirect: 'manual' })
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      void res.body?.cancel().catch(() => undefined)
      const status = res.status >= 300 && res.status < 400 ? res.status : 302
      throw new StyleTransferError(`下载生成图失败：HTTP ${status}`, status, 'upstream')
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      throw new StyleTransferError(`下载生成图失败：HTTP ${res.status}`, res.status, 'upstream')
    }
    return readBoundedResponseBuffer(res, signal, {
      maxBytes: MAX_DOWNLOAD_IMAGE_BYTES,
      oversizeMessage: '下载生成图体积超限',
    })
  }

  let useDnsFallback = false
  let lastDnsOrigErr: unknown = null

  for (let attempt = 0; attempt < 2; attempt++) {
    const canRetry = attempt === 0 && !signal.aborted
    if (useDnsFallback) {
      try {
        return await directDownloadByResolver(publicResolve4, lastDnsOrigErr)
      } catch (dnsErr) {
        if (await shouldRetryDirect(dnsErr, 'download_dns_fallback', attempt, canRetry)) continue
        throw dnsErr
      }
    }
    try {
      return await fetchOnce()
    } catch (err) {
      if (signal.aborted) throw err
      if (err instanceof StyleTransferError) {
        if (canRetry && typeof err.status === 'number' && TRANSIENT_HTTP_STATUSES.has(err.status)) {
          console.warn('[style-transfer]', {
            stage: 'download_http',
            status: err.status,
            attempt: attempt + 1,
            retrying: true,
          })
          await sleepWithAbort(backoffMs, signal)
          continue
        }
        throw err
      }

      const errno = extractSanitizedErrno(err)
      if (errno && DNS_FALLBACK_ERRNO_CODES.has(errno)) {
        useDnsFallback = true
        lastDnsOrigErr = err
        try {
          return await directDownloadByResolver(publicResolve4, err)
        } catch (dnsErr) {
          if (await shouldRetryDirect(dnsErr, 'download_dns_fallback', attempt, canRetry)) continue
          throw dnsErr
        }
      }

      if (canRetry && errno && SOCKET_RETRY_ERRNO_CODES.has(errno)) {
        console.warn('[style-transfer]', {
          stage: 'download_fetch',
          errno,
          attempt: attempt + 1,
          retrying: true,
        })
        await sleepWithAbort(backoffMs, signal)
        continue
      }

      throw err
    }
  }

  throw new StyleTransferError('下载生成图失败，请稍后重试', 502, 'upstream')
}

export async function postStyleEditsWithFallback(opts: {
  url: string
  apiKey: string
  buildForm: () => FormData
  signal: AbortSignal
  fetchFn?: typeof fetch
  systemResolve4Fn?: PublicDnsResolve4Fn
  resolve4Fn?: PublicDnsResolve4Fn
  httpsPostFn?: DirectHttpsPostFn
  retryBackoffMs?: number
}): Promise<string> {
  const backoffMs = Math.max(0, opts.retryBackoffMs ?? DOWNLOAD_SOCKET_RETRY_BACKOFF_MS)
  const { url, apiKey, buildForm, signal } = opts

  // 前置校验目标 URL，防止被配置或跳转为非公网 HTTPS / 凭据 / 内网目标
  const parsed = parsePublicHttpsUrlForDnsFallback(url)
  if (!parsed) {
    throw new StyleTransferError('风格化服务目标地址不合法，已拒绝连接', undefined, 'upstream')
  }

  const publicResolve4 = opts.resolve4Fn ?? resolvePublicIpv4ViaDns
  const systemResolve4 = opts.systemResolve4Fn ?? resolveSystemIpv4ViaDns
  const httpsPost = opts.httpsPostFn ?? directHttpsPost
  const useCustomFetch = Boolean(
    opts.fetchFn && opts.fetchFn !== DEFAULT_GLOBAL_FETCH && !opts.systemResolve4Fn,
  )

  const sleepBackoff = async (stage: 'edits_http' | 'edits_fetch' | 'edits_dns_fallback') => {
    try {
      await sleepWithAbort(backoffMs, signal)
    } catch (sleepErr) {
      if (signal.aborted) {
        console.warn('[style-transfer]', {
          stage,
          errno: extractSanitizedErrno(sleepErr) ?? 'ABORT_ERR',
          aborted: true,
        })
        throw new StyleTransferError('风格化请求超时', 504, 'upstream')
      }
      throw sleepErr
    }
  }

  const serializeMultipart = async (): Promise<{ contentType: string; body: Buffer }> => {
    const formRes = new Response(buildForm())
    const contentType = formRes.headers.get('content-type') || 'multipart/form-data'
    const body = Buffer.from(await formRes.arrayBuffer())
    return { contentType, body }
  }

  const directPostByResolver = async (
    resolver: PublicDnsResolve4Fn,
    origErr?: unknown,
  ): Promise<string> => {
    let rawAddresses: string[]
    try {
      rawAddresses = await resolver(parsed.hostname, signal)
    } catch (dnsErr) {
      if (signal.aborted || dnsErr instanceof StyleTransferError) throw dnsErr
      if (extractSanitizedErrno(dnsErr)) throw dnsErr
      throw origErr ?? dnsErr
    }
    const publicIps = assertPublicIpv4Records(rawAddresses)
    const { contentType, body } = await serializeMultipart()
    const directRes = await httpsPost({
      ip: publicIps[0]!,
      url: parsed,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': contentType,
      },
      body,
      signal,
    })
    if (directRes.status < 200 || directRes.status >= 300) {
      throw new StyleTransferError(
        `风格化服务返回异常（HTTP ${directRes.status}），请稍后重试`,
        directRes.status,
        'upstream',
      )
    }
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    }
    return directRes.buffer.toString('utf8')
  }

  let useDnsFallback = false
  let lastDnsOrigErr: unknown = null
  let lastDnsOrigErrno: string | undefined

  const handleDirectPostError = async (
    err: unknown,
    stage: 'edits_fetch' | 'edits_dns_fallback',
    attempt: number,
    canRetry: boolean,
  ): Promise<'retry'> => {
    if (signal.aborted) {
      console.warn('[style-transfer]', {
        stage,
        errno: extractSanitizedErrno(err) ?? 'ABORT_ERR',
        attempt: attempt + 1,
        aborted: true,
      })
      throw new StyleTransferError('风格化请求超时', 504, 'upstream')
    }
    const errErrno = extractSanitizedErrno(err)
    const retryableHttp =
      err instanceof StyleTransferError &&
      typeof err.status === 'number' &&
      TRANSIENT_HTTP_STATUSES.has(err.status)
    const retryableSocket = Boolean(errErrno && SOCKET_RETRY_ERRNO_CODES.has(errErrno))
    if (canRetry && (retryableHttp || retryableSocket)) {
      console.warn('[style-transfer]', {
        stage: retryableHttp && stage === 'edits_fetch' ? 'edits_http' : stage,
        ...(errErrno ? { errno: errErrno } : {}),
        ...(err instanceof StyleTransferError && typeof err.status === 'number'
          ? { status: err.status }
          : {}),
        attempt: attempt + 1,
        retrying: true,
      })
      await sleepBackoff(retryableHttp && stage === 'edits_fetch' ? 'edits_http' : stage)
      return 'retry'
    }
    if (err instanceof StyleTransferError) {
      console.warn('[style-transfer]', {
        stage: stage === 'edits_fetch' && typeof err.status === 'number' ? 'edits_http' : stage,
        ...(typeof err.status === 'number' ? { status: err.status } : {}),
        attempt: attempt + 1,
        retrying: false,
      })
      throw err
    }
    console.warn('[style-transfer]', {
      stage,
      errno: errErrno ?? (stage === 'edits_dns_fallback' ? lastDnsOrigErrno : undefined),
      attempt: attempt + 1,
      retrying: false,
    })
    throw new StyleTransferError('风格化服务暂时不可用，请稍后重试', 503, 'upstream')
  }

  // 生产主路径：先解析并校验全部公网 IPv4，再直连固定公网 IP 发送 POST（防 DNS 重绑定、禁 3xx 重定向、50MB 上限）
  if (!useCustomFetch) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const canRetry = attempt === 0 && !signal.aborted
      if (useDnsFallback) {
        try {
          return await directPostByResolver(publicResolve4, lastDnsOrigErr)
        } catch (dnsErr) {
          await handleDirectPostError(dnsErr, 'edits_dns_fallback', attempt, canRetry)
          continue
        }
      }
      try {
        return await directPostByResolver(systemResolve4)
      } catch (err) {
        if (signal.aborted) {
          await handleDirectPostError(err, 'edits_fetch', attempt, false)
        }
        const errno = extractSanitizedErrno(err)
        if (errno && DNS_FALLBACK_ERRNO_CODES.has(errno)) {
          useDnsFallback = true
          lastDnsOrigErr = err
          lastDnsOrigErrno = errno
          console.warn('[style-transfer]', {
            stage: 'edits_dns_fallback',
            errno,
            attempt: attempt + 1,
          })
          try {
            return await directPostByResolver(publicResolve4, err)
          } catch (dnsErr) {
            await handleDirectPostError(dnsErr, 'edits_dns_fallback', attempt, canRetry)
            continue
          }
        }
        await handleDirectPostError(err, 'edits_fetch', attempt, canRetry)
        continue
      }
    }
    throw new StyleTransferError('风格化服务暂时不可用，请稍后重试', 503, 'upstream')
  }

  // 注入自定义 fetchFn（测试或自定义适配层）：前置 URL 校验 + redirect: 'manual' 禁 3xx + 公共 DNS 兜底
  const fetchImpl = opts.fetchFn!
  const fetchOnce = async (): Promise<string> => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: buildForm(),
      signal,
      redirect: 'manual',
    })
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      void res.body?.cancel().catch(() => undefined)
      const status = res.status >= 300 && res.status < 400 ? res.status : 302
      throw new StyleTransferError(
        `风格化服务返回异常（HTTP ${status}），请稍后重试`,
        status,
        'upstream',
      )
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      throw new StyleTransferError(
        `风格化服务返回异常（HTTP ${res.status}），请稍后重试`,
        res.status,
        'upstream',
      )
    }
    const buf = await readBoundedResponseBuffer(res, signal, {
      maxBytes: MAX_DOWNLOAD_IMAGE_BYTES,
      oversizeMessage: '风格化接口响应体积超限',
    })
    return buf.toString('utf8')
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const canRetry = attempt === 0 && !signal.aborted
    if (useDnsFallback) {
      try {
        return await directPostByResolver(publicResolve4, lastDnsOrigErr)
      } catch (dnsErr) {
        await handleDirectPostError(dnsErr, 'edits_dns_fallback', attempt, canRetry)
        continue
      }
    }
    try {
      return await fetchOnce()
    } catch (err) {
      if (signal.aborted) {
        await handleDirectPostError(err, 'edits_fetch', attempt, false)
      }
      const errno = extractSanitizedErrno(err)
      if (errno && DNS_FALLBACK_ERRNO_CODES.has(errno)) {
        useDnsFallback = true
        lastDnsOrigErr = err
        lastDnsOrigErrno = errno
        console.warn('[style-transfer]', {
          stage: 'edits_dns_fallback',
          errno,
          attempt: attempt + 1,
        })
        try {
          return await directPostByResolver(publicResolve4, err)
        } catch (dnsErr) {
          await handleDirectPostError(dnsErr, 'edits_dns_fallback', attempt, canRetry)
          continue
        }
      }
      await handleDirectPostError(err, 'edits_fetch', attempt, canRetry)
      continue
    }
  }

  throw new StyleTransferError('风格化服务暂时不可用，请稍后重试', 503, 'upstream')
}
