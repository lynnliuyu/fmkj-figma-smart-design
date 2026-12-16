/**
 * 户型图风格化：原图锁定布局，风格模板只做参考。
 * 使用 api.apikey.fan 的 OpenAI 兼容 images/edits（多图 + mask）。
 */
import { Resolver } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import https from 'node:https'
import { isIP } from 'node:net'
import path from 'node:path'

import sharp from 'sharp'

import { isBlockedIPv4 } from '@/lib/ai-channels-url-guard'
import { getPayloadClient } from '@/lib/payload'
import { styleTemplateById } from '@/lib/style-templates'

export const STYLE_TRANSFER_BASE_URL =
  process.env.AI_APIKEY_FAN_BASE_URL || 'https://api.apikey.fan/v1'
export const STYLE_TRANSFER_IMAGE_MODEL =
  process.env.AI_APIKEY_FAN_IMAGE_MODEL || 'gpt-image-2.5-flare'
export const STYLE_TRANSFER_FALLBACK_IMAGE_MODEL = 'gpt-image-2.6-flare'

export function getStyleTransferImageModel(): string {
  return process.env.AI_APIKEY_FAN_IMAGE_MODEL?.trim() || STYLE_TRANSFER_IMAGE_MODEL
}

export function getStyleTransferFallbackImageModel(): string {
  return (
    process.env.AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL?.trim() || STYLE_TRANSFER_FALLBACK_IMAGE_MODEL
  )
}

const BASE_URL = STYLE_TRANSFER_BASE_URL
const MODEL = STYLE_TRANSFER_IMAGE_MODEL

export const STYLE_TRANSFER_COST = 8

export const styleTransferConfigured = () => Boolean(process.env.AI_APIKEY_FAN_KEY?.trim())

export class StyleTransferError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'StyleTransferError'
    this.status = status
  }
}

function decodeDataUrl(image: string): Buffer {
  const match = /^data:image\/(?:png|jpe?g|webp);base64,([\s\S]+)$/i.exec(image.trim())
  if (!match) throw new StyleTransferError('源户型图格式不支持，请上传 PNG/JPG/WebP')
  const buffer = Buffer.from(match[1], 'base64')
  if (buffer.length < 1024) throw new StyleTransferError('源户型图内容为空')
  if (buffer.length > 12 * 1024 * 1024) throw new StyleTransferError('源户型图不能超过 12MB')
  return buffer
}

export async function normalizeFloorplanEditSource(source: Buffer) {
  const { data: image, info } = await sharp(source, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true })
  return {
    image,
    width: info.width,
    height: info.height,
    size: info.height > info.width ? '1024x1536' : '1536x1024',
  }
}

function removeOutlinedFills(
  rgba: Buffer,
  width: number,
  height: number,
  dark: Uint32Array,
  queue: Int32Array,
  side: number,
) {
  const stride = width + 1
  const count = (x0: number, y0: number, x1: number, y1: number) =>
    dark[y1 * stride + x1] -
    dark[y1 * stride + x0] -
    dark[y0 * stride + x1] +
    dark[y0 * stride + x0]
  for (let start = 0; start < width * height; start++) {
    if (rgba[start * 4 + 3] !== 255) continue
    let length = 1
    queue[0] = start
    rgba[start * 4 + 3] = 254
    let left = width
    let right = 0
    let top = height
    let bottom = 0
    for (let index = 0; index < length; index++) {
      const pixel = queue[index]
      const x = pixel % width
      const y = Math.floor(pixel / width)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      for (const neighbor of [
        y ? pixel - width : -1,
        y + 1 < height ? pixel + width : -1,
        x ? pixel - 1 : -1,
        x + 1 < width ? pixel + 1 : -1,
      ]) {
        if (rgba[neighbor * 4 + 3] !== 255) continue
        rgba[neighbor * 4 + 3] = 254
        queue[length++] = neighbor
      }
    }
    const vertical = bottom - top > right - left
    const [near, far, first, last, crossLimit] = vertical
      ? [left, right, top, bottom, width]
      : [top, bottom, left, right, height]
    const across = far - near + 1
    const along = last - first + 1
    const filled = length >= across * along * 0.9
    const pixels = (a0: number, b0: number, a1: number, b1: number) =>
      vertical ? count(a0, b0, a1, b1) : count(b0, a0, b1, a1)
    if (!filled || along < 3 * across) continue
    const findBorder = (edge: number, direction: number) => {
      for (let step = side; step <= across * 2; step++) {
        const at = edge + direction * step
        if (at < 0 || at >= crossLimit) break
        if (pixels(at, first, at + 1, last + 1) >= along * 0.95) return at
      }
      return null
    }
    const low = findBorder(near, -1)
    const high = findBorder(far, 1)
    if (low === null || high === null) continue
    const hasCap = (at: number, direction: number) => {
      for (let step = 0; step < side; step++) {
        const row = at + direction * step
        if (pixels(low, row, high + 1, row + 1) >= (high - low + 1) * 0.95) return true
      }
      return false
    }
    if (hasCap(first, 1) && hasCap(last, -1)) {
      for (let index = 0; index < length; index++) rgba[queue[index] * 4 + 3] = 0
    }
  }
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] === 254) rgba[i] = 255
}

/** 保留有连续宽度的深色墙体，滤掉文字笔画、尺寸线和家具线框。 */
export async function buildWallMask(source: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(source, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const stride = width + 1
  const dark = new Uint32Array(stride * (height + 1))
  const walls = new Int32Array(dark.length)
  const side = Math.min(width, height, Math.max(3, Math.round(Math.min(width, height) * 0.0075)))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      const pixel = (y * width + x) * channels
      if (data[pixel] + data[pixel + 1] + data[pixel + 2] < 75 * 3) row++
      dark[(y + 1) * stride + x + 1] = dark[y * stride + x + 1] + row
    }
  }
  for (let y = 0; y + side <= height; y++) {
    for (let x = 0; x + side <= width; x++) {
      const start = y * stride + x
      const below = start + side * stride
      if (dark[below + side] - dark[below] - dark[start + side] + dark[start] !== side ** 2) {
        continue
      }
      walls[start]++
      walls[start + side]--
      walls[below]--
      walls[below + side]++
    }
  }
  const rgba = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      const index = y * stride + x
      row += walls[index]
      walls[index] = row + (y ? walls[index - stride] : 0)
      rgba[(y * width + x) * 4 + 3] = walls[index] > 0 ? 255 : 0
    }
  }
  removeOutlinedFills(rgba, width, height, dark, walls, side)
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
}

export const PUBLIC_DNS_SERVERS = ['223.5.5.5', '223.6.6.6'] as const

const DOWNLOAD_SOCKET_RETRY_BACKOFF_MS = 300
export const MAX_DOWNLOAD_IMAGE_BYTES = 50 * 1024 * 1024

const DNS_FALLBACK_ERRNO_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN'])
const SOCKET_RETRY_ERRNO_CODES = new Set(['ECONNRESET', 'UND_ERR_SOCKET'])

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

/** 静态校验公共 DNS 兜底下载的 URL：仅允许默认 443 端口的公网 HTTPS 域名，绝不放行私网/IP/凭据。 */
function parsePublicHttpsUrlForDnsFallback(rawUrl: string): URL | null {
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
    throw new StyleTransferError('公共 DNS 未返回可用的 IPv4 地址')
  }
  const validated: string[] = []
  for (const rawIp of addresses) {
    const ip = typeof rawIp === 'string' ? rawIp.trim() : ''
    if (isIP(ip) !== 4 || isBlockedIPv4(ip)) {
      throw new StyleTransferError('图片下载目标解析到受限内网地址，已拒绝连接')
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

export async function directHttpsGet(opts: {
  ip: string
  url: URL
  signal: AbortSignal
}): Promise<{ status: number; buffer: Buffer }> {
  const { ip, url, signal } = opts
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
      req.destroy(reason instanceof Error ? reason : undefined)
      finish(() => reject(reason))
    }

    const req = https.request(
      {
        host: ip,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        servername: url.hostname,
        rejectUnauthorized: true,
        headers: { Host: url.host },
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status < 200 || status >= 300) {
          res.destroy()
          req.destroy()
          finish(() => resolve({ status, buffer: Buffer.alloc(0) }))
          return
        }
        const chunks: Buffer[] = []
        let totalBytes = 0
        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          totalBytes += buf.length
          if (totalBytes > MAX_DOWNLOAD_IMAGE_BYTES) {
            res.destroy()
            req.destroy()
            finish(() => reject(new StyleTransferError('下载生成图体积超限')))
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
    req.end()
  })
}

async function sleepWithAbort(delayMs: number, signal: AbortSignal): Promise<void> {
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

export async function downloadImage(
  url: string,
  opts?: {
    signal?: AbortSignal
    timeoutMs?: number
    fetchFn?: typeof fetch
    resolve4Fn?: PublicDnsResolve4Fn
    httpsGetFn?: DirectHttpsGetFn
    retryBackoffMs?: number
  },
): Promise<Buffer> {
  const fetchImpl = opts?.fetchFn ?? fetch
  const signal =
    opts?.signal ??
    (typeof opts?.timeoutMs === 'number'
      ? AbortSignal.timeout(Math.max(1, opts.timeoutMs))
      : AbortSignal.timeout(60_000))

  const fetchOnce = async (): Promise<Buffer> => {
    const res = await fetchImpl(url, { signal })
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      throw new StyleTransferError(`下载生成图失败：HTTP ${res.status}`, res.status)
    }
    const contentLengthHeader = res.headers?.get('content-length')
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN
    if (Number.isFinite(contentLength) && contentLength > MAX_DOWNLOAD_IMAGE_BYTES) {
      void res.body?.cancel().catch(() => undefined)
      throw new StyleTransferError('下载生成图体积超限')
    }
    if (signal.aborted) {
      void res.body?.cancel().catch(() => undefined)
      throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    }
    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > MAX_DOWNLOAD_IMAGE_BYTES) {
        throw new StyleTransferError('下载生成图体积超限')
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
          if (totalBytes > MAX_DOWNLOAD_IMAGE_BYTES) {
            await reader.cancel().catch(() => undefined)
            throw new StyleTransferError('下载生成图体积超限')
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

  try {
    return await fetchOnce()
  } catch (err) {
    if (err instanceof StyleTransferError || signal.aborted) throw err
    const errno = extractSanitizedErrno(err)

    if (errno && DNS_FALLBACK_ERRNO_CODES.has(errno)) {
      const parsed = parsePublicHttpsUrlForDnsFallback(url)
      if (!parsed) {
        throw new StyleTransferError('图片下载目标地址不合法，已拒绝公共 DNS 兜底')
      }
      const resolve4 = opts?.resolve4Fn ?? resolvePublicIpv4ViaDns
      const httpsGet = opts?.httpsGetFn ?? directHttpsGet
      let rawAddresses: string[]
      try {
        rawAddresses = await resolve4(parsed.hostname, signal)
      } catch (dnsErr) {
        if (signal.aborted || dnsErr instanceof StyleTransferError) throw dnsErr
        // 若公共 DNS 自身也解析失败，保留标准 errno 便于上游记录脱敏诊断日志
        if (extractSanitizedErrno(dnsErr)) throw dnsErr
        throw err
      }
      const publicIps = assertPublicIpv4Records(rawAddresses)
      const fallbackRes = await httpsGet({ ip: publicIps[0]!, url: parsed, signal })
      if (fallbackRes.status < 200 || fallbackRes.status >= 300) {
        throw new StyleTransferError(
          `下载生成图失败：HTTP ${fallbackRes.status}`,
          fallbackRes.status,
        )
      }
      if (signal.aborted) {
        throw signal.reason ?? new DOMException('Aborted', 'AbortError')
      }
      return fallbackRes.buffer
    }

    if (errno && SOCKET_RETRY_ERRNO_CODES.has(errno)) {
      const backoffMs = Math.max(0, opts?.retryBackoffMs ?? DOWNLOAD_SOCKET_RETRY_BACKOFF_MS)
      await sleepWithAbort(backoffMs, signal)
      return await fetchOnce()
    }

    throw err
  }
}

export async function generateStyledFloorPlan(opts: {
  sourceImage: string
  styleId: string
  note?: string
  userId: string | number
}): Promise<{
  mediaId: string
  url: string
  width: number
  height: number
  model: string
  usedStyle: string
}> {
  const key = process.env.AI_APIKEY_FAN_KEY?.trim()
  if (!key) throw new StyleTransferError('服务器尚未配置 AI_APIKEY_FAN_KEY')
  const template = styleTemplateById(opts.styleId)
  if (!template) throw new StyleTransferError('风格模板不存在')

  const { image: source, size } = await normalizeFloorplanEditSource(
    decodeDataUrl(opts.sourceImage),
  )
  const stylePath = path.join(process.cwd(), 'public', template.file.replace(/^\//, ''))
  const style = await readFile(stylePath).catch(() => null)
  if (!style) throw new StyleTransferError('风格模板图片缺失')

  const prompt = [
    '第一张是客户户型平面图，必须严格保持墙体、房间数量、门窗位置和比例不变；',
    `第二张是风格参考：${template.prompt}。`,
    '请把第一张重绘成第二张那种精装修家具彩平图：保留户型结构，去掉电气符号、开关插座、尺寸标注和施工文字；',
    '补齐床、衣柜、沙发、餐桌椅、橱柜、洁具、地毯、绿植；房间名称可保留中英文小字。',
    '不要重新设计户型，不要改变墙线。',
    opts.note?.trim() ? `补充要求：${opts.note.trim().slice(0, 400)}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const form = new FormData()
  form.append('model', MODEL)
  form.append('prompt', prompt)
  form.append('size', size)
  form.append(
    'image[]',
    new Blob([new Uint8Array(source)], { type: 'image/png' }),
    'source-plan.png',
  )
  form.append(
    'image[]',
    new Blob([new Uint8Array(style)], { type: 'image/jpeg' }),
    'style-reference.jpg',
  )
  form.append(
    'mask',
    new Blob([new Uint8Array(await buildWallMask(source))], { type: 'image/png' }),
    'wall-mask.png',
  )

  const startedAt = Date.now()
  const totalBudgetMs = 300_000
  let res: Response
  try {
    res = await fetch(`${BASE_URL}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(totalBudgetMs),
    })
  } catch (error) {
    console.warn('[style-transfer] edits fetch failed', { errno: extractSanitizedErrno(error) })
    throw new StyleTransferError('风格化服务暂时不可用，请稍后重试')
  }
  const raw = await res.text()
  if (!res.ok) {
    console.warn('[style-transfer] edits upstream non-2xx', { status: res.status })
    throw new StyleTransferError(`风格化服务返回异常（HTTP ${res.status}），请稍后重试`, res.status)
  }
  let parsed: { data?: Array<{ b64_json?: string; url?: string }> }
  try {
    parsed = JSON.parse(raw) as { data?: Array<{ b64_json?: string; url?: string }> }
  } catch {
    throw new StyleTransferError('风格化接口返回无法解析')
  }
  const item = parsed.data?.[0]
  let buffer: Buffer | null = null
  if (item?.b64_json) {
    buffer = Buffer.from(item.b64_json, 'base64')
  } else if (item?.url) {
    const remainingMs = totalBudgetMs - (Date.now() - startedAt)
    if (remainingMs <= 0) throw new StyleTransferError('风格化请求超时')
    try {
      buffer = await downloadImage(item.url, { timeoutMs: remainingMs })
    } catch (error) {
      if (error instanceof StyleTransferError) throw error
      console.warn('[style-transfer] image download failed', {
        errno: extractSanitizedErrno(error),
      })
      throw new StyleTransferError('下载生成图失败，请稍后重试')
    }
  }
  if (!buffer?.length) throw new StyleTransferError('风格化接口没有返回图片')

  const meta = await sharp(buffer)
    .metadata()
    .catch(() => null)
  const payload = await getPayloadClient()
  const media = await payload.create({
    collection: 'media',
    data: { alt: `AI 户型风格化 · ${template.name}` },
    file: {
      data: buffer,
      mimetype: 'image/png',
      name: `style-plan-${Date.now().toString(36)}.png`,
      size: buffer.length,
    },
    overrideAccess: true,
    depth: 0,
  })
  return {
    mediaId: String(media.id),
    url: media.url || `/api/media/file/${media.filename}`,
    width: meta?.width ?? 0,
    height: meta?.height ?? 0,
    model: MODEL,
    usedStyle: template.id,
  }
}
