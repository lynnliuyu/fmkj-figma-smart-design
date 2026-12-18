/**
 * 户型图风格化：原图锁定布局，风格模板只做参考。
 * 使用 api.apikey.fan 的 OpenAI 兼容 images/edits（多图 + mask）。
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'

import { getPayloadClient } from '@/lib/payload'
import { styleTemplateById } from '@/lib/style-templates'

import {
  ALLOWED_SYSTEM_ERRNO_CODES,
  DOWNLOAD_SOCKET_RETRY_BACKOFF_MS,
  MAX_DOWNLOAD_IMAGE_BYTES,
  PUBLIC_DNS_SERVERS,
  StyleTransferError,
  assertPublicIpv4Records,
  directHttpsGet,
  directHttpsPost,
  downloadImage,
  extractSanitizedErrno,
  postStyleEditsWithFallback,
  resolvePublicIpv4ViaDns,
  resolveSystemIpv4ViaDns,
  type DirectHttpsGetFn,
  type DirectHttpsPostFn,
  type PublicDnsResolve4Fn,
  type StyleTransferErrorKind,
} from './style-transfer-http'

export {
  ALLOWED_SYSTEM_ERRNO_CODES,
  DOWNLOAD_SOCKET_RETRY_BACKOFF_MS,
  MAX_DOWNLOAD_IMAGE_BYTES,
  PUBLIC_DNS_SERVERS,
  StyleTransferError,
  assertPublicIpv4Records,
  directHttpsGet,
  directHttpsPost,
  downloadImage,
  extractSanitizedErrno,
  postStyleEditsWithFallback,
  resolvePublicIpv4ViaDns,
  resolveSystemIpv4ViaDns,
  type DirectHttpsGetFn,
  type DirectHttpsPostFn,
  type PublicDnsResolve4Fn,
  type StyleTransferErrorKind,
}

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

function decodeDataUrl(image: string): Buffer {
  const match = /^data:image\/(?:png|jpe?g|webp);base64,([\s\S]+)$/i.exec(image.trim())
  if (!match) throw new StyleTransferError('源户型图格式不支持，请上传 PNG/JPG/WebP', 400, 'client')
  const buffer = Buffer.from(match[1], 'base64')
  if (buffer.length < 1024) throw new StyleTransferError('源户型图内容为空', 400, 'client')
  if (buffer.length > 12 * 1024 * 1024)
    throw new StyleTransferError('源户型图不能超过 12MB', 400, 'client')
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

export async function generateStyledFloorPlan(opts: {
  sourceImage: string
  styleId: string
  note?: string
  userId: string | number
  signal?: AbortSignal
  timeoutMs?: number
  fetchFn?: typeof fetch
  systemResolve4Fn?: PublicDnsResolve4Fn
  resolve4Fn?: PublicDnsResolve4Fn
  httpsPostFn?: DirectHttpsPostFn
  httpsGetFn?: DirectHttpsGetFn
  retryBackoffMs?: number
}): Promise<{
  mediaId: string
  url: string
  width: number
  height: number
  model: string
  usedStyle: string
}> {
  const key = process.env.AI_APIKEY_FAN_KEY?.trim()
  if (!key) throw new StyleTransferError('服务器尚未配置 AI_APIKEY_FAN_KEY', 503, 'upstream')
  const template = styleTemplateById(opts.styleId)
  if (!template) throw new StyleTransferError('风格模板不存在', 400, 'client')

  const rawSourceBuffer = decodeDataUrl(opts.sourceImage)
  let source: Buffer
  let size: string
  try {
    const normalized = await normalizeFloorplanEditSource(rawSourceBuffer)
    source = normalized.image
    size = normalized.size
  } catch (err) {
    if (err instanceof StyleTransferError) throw err
    throw new StyleTransferError('源户型图无法解码，请上传有效的 PNG/JPG/WebP 图片', 400, 'client')
  }
  const stylePath = path.join(process.cwd(), 'public', template.file.replace(/^\//, ''))
  const style = await readFile(stylePath).catch(() => null)
  if (!style) throw new StyleTransferError('风格模板图片缺失', 503, 'upstream')

  const wallMask = await buildWallMask(source)
  const model = getStyleTransferImageModel()
  const baseUrl = (process.env.AI_APIKEY_FAN_BASE_URL?.trim() || BASE_URL).replace(/\/+$/, '')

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

  const buildForm = () => {
    const form = new FormData()
    form.append('model', model)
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
      new Blob([new Uint8Array(wallMask)], { type: 'image/png' }),
      'wall-mask.png',
    )
    return form
  }

  const startedAt = Date.now()
  const totalBudgetMs = Math.max(1, opts.timeoutMs ?? 300_000)
  const budgetSignal = opts.signal ?? AbortSignal.timeout(totalBudgetMs)

  const raw = await postStyleEditsWithFallback({
    url: `${baseUrl}/images/edits`,
    apiKey: key,
    buildForm,
    signal: budgetSignal,
    fetchFn: opts.fetchFn,
    systemResolve4Fn: opts.systemResolve4Fn,
    resolve4Fn: opts.resolve4Fn,
    httpsPostFn: opts.httpsPostFn,
    retryBackoffMs: opts.retryBackoffMs,
  })

  let parsedRaw: unknown
  try {
    parsedRaw = JSON.parse(raw)
  } catch {
    console.warn('[style-transfer]', { stage: 'edits_parse', reason: 'invalid_json' })
    throw new StyleTransferError('风格化接口返回无法解析', 502, 'upstream')
  }
  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    console.warn('[style-transfer]', { stage: 'edits_parse', reason: 'invalid_payload' })
    throw new StyleTransferError('风格化接口返回无法解析', 502, 'upstream')
  }
  const rawData = (parsedRaw as { data?: unknown }).data
  const firstEntry = Array.isArray(rawData) ? rawData[0] : undefined
  const item =
    firstEntry && typeof firstEntry === 'object' && !Array.isArray(firstEntry)
      ? (firstEntry as { b64_json?: unknown; url?: unknown })
      : null
  const b64Json = typeof item?.b64_json === 'string' ? item.b64_json.trim() : ''
  const imageUrl = typeof item?.url === 'string' ? item.url.trim() : ''
  let buffer: Buffer | null = null
  if (b64Json) {
    buffer = Buffer.from(b64Json, 'base64')
  } else if (imageUrl) {
    const remainingMs = totalBudgetMs - (Date.now() - startedAt)
    if (budgetSignal.aborted || remainingMs <= 0) {
      throw new StyleTransferError('风格化请求超时', 504, 'upstream')
    }
    try {
      buffer = await downloadImage(imageUrl, {
        signal: budgetSignal,
        timeoutMs: remainingMs,
        fetchFn: opts.fetchFn,
        systemResolve4Fn: opts.systemResolve4Fn,
        resolve4Fn: opts.resolve4Fn,
        httpsGetFn: opts.httpsGetFn,
        retryBackoffMs: opts.retryBackoffMs,
      })
    } catch (error) {
      if (error instanceof StyleTransferError) {
        console.warn('[style-transfer]', {
          stage: 'download_http',
          ...(typeof error.status === 'number' ? { status: error.status } : {}),
        })
        throw error
      }
      const errno = extractSanitizedErrno(error)
      console.warn('[style-transfer]', {
        stage: 'download_fetch',
        ...(errno ? { errno } : {}),
        ...(budgetSignal.aborted ? { aborted: true } : {}),
      })
      if (budgetSignal.aborted) {
        throw new StyleTransferError('风格化请求超时', 504, 'upstream')
      }
      throw new StyleTransferError('下载生成图失败，请稍后重试', 502, 'upstream')
    }
  }
  if (!buffer?.length) {
    console.warn('[style-transfer]', { stage: 'edits_parse', empty: true })
    throw new StyleTransferError('风格化接口没有返回图片', 502, 'upstream')
  }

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
    model: model || MODEL,
    usedStyle: template.id,
  }
}
