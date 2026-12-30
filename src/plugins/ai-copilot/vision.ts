/** 视觉模型排序、调用与图片读取。 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import sharp from 'sharp'

import { getVisionAiModels } from '@/lib/ai-vision-models'
import { mcpFloorFilenameProject } from '@/lib/mcp-floor-media'
import { getPayloadClient } from '@/lib/payload'
import { extractJson } from '@/lib/vision-json'

import type { TokenUsage } from './billing'
import {
  DEFAULT_VISION_MODELS,
  filterEnabledModels,
  visionScore,
  type VisionCapableModelEntry,
} from './channels'
import { assertModelDestination, resolveModelEndpoint } from './model-endpoints'

export { extractJson }
export { visionScore } from './channels'

/** 逐行读取 OpenAI 兼容 SSE 响应流，提取非空非 [DONE] 的 data 负载。 */
export async function readSseData(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void,
  opts: { signal?: AbortSignal; onChunk?: () => void } = {},
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const emitLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    const data = trimmed.replace(/^data:\s*/, '')
    if (data && data !== '[DONE]') onData(data)
  }
  const onAbort = () => {
    void reader.cancel().catch(() => null)
  }
  if (opts.signal?.aborted) {
    await reader.cancel().catch(() => null)
    return
  }
  opts.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    while (true) {
      if (opts.signal?.aborted) {
        await reader.cancel().catch(() => null)
        break
      }
      const { done, value } = await reader.read()
      if (done || opts.signal?.aborted) break
      opts.onChunk?.()
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) emitLine(line)
    }
    if (!opts.signal?.aborted) {
      buffer += decoder.decode()
      if (buffer.trim()) emitLine(buffer)
    }
  } finally {
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

export type VisionCallResult<T extends VisionCapableModelEntry = VisionCapableModelEntry> = {
  text: string
  usage: TokenUsage | null
  model: T
  durationMs: number
}

const modelText = (m: VisionCapableModelEntry) => `${m.id} ${m.apiModel} ${m.name}`.toLowerCase()

/** 思考链可能占满输出预算，识图必须留出足够的正文空间。 */
export const isHeavyThinkingVisionModel = (model: VisionCapableModelEntry) =>
  Boolean(model.reasoning) ||
  /gemini-?4|\bneon\b|gpt-?[56]|(?:^|[^a-z])(?:astra|sol)(?:$|[^a-z])/.test(modelText(model))

/**
 * 可用的视觉模型（已启用、可识图、已配置密钥），按能力从高到低。
 * 带图片的任务必须走视觉模型：会员档位允许的优先；档位内没有时仍由平台最强的视觉模型代为看图。
 */
export function rankVisionModels<T extends VisionCapableModelEntry>(
  models: readonly T[],
  opts: { canAccessModel?: (m: T) => boolean } = {},
): T[] {
  const usable = filterEnabledModels(models).filter(
    (m) => m.enabled && visionScore(m) > 0 && Boolean(resolveModelEndpoint(m).apiKey),
  )
  const sorted = [...usable].sort((a, b) => visionScore(b) - visionScore(a))
  if (!opts.canAccessModel) return sorted
  const accessible = sorted.filter(opts.canAccessModel)
  return [...accessible, ...sorted.filter((m) => !accessible.includes(m))]
}

export async function getVisionModels(
  opts: {
    userId?: string | number | null
    canAccessModel?: (m: VisionCapableModelEntry) => boolean
  } = {},
) {
  const models = await getVisionAiModels().catch(() => DEFAULT_VISION_MODELS)
  return rankVisionModels(models, { canAccessModel: opts.canAccessModel })
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((p) =>
        p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string'
          ? (p as { text: string }).text
          : '',
      )
      .join('')
  }
  return ''
}

/**
 * 调用视觉模型（流式聚合，兼容只支持流式输出的视觉推理模型）。
 * 依次尝试候选模型，任何一个成功即返回；全部失败返回 null，由调用方降级处理。
 */
export async function callVision<
  T extends VisionCapableModelEntry = VisionCapableModelEntry,
>(opts: {
  recordUsage?: (
    model: T,
    usage: TokenUsage | null,
    fallback?: { input: string; output: string },
  ) => void
  images: string[]
  prompt: string
  system?: string
  models: T[]
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
  hardCapMs?: number
  maxAttempts?: number
  signal?: AbortSignal
}): Promise<VisionCallResult<T> | null> {
  if (!opts.images.length) return null
  const attempts = opts.models.slice(0, Math.max(1, opts.maxAttempts ?? 3))
  for (const model of attempts) {
    const { url, apiKey } = resolveModelEndpoint(model)
    if (!url || !apiKey) continue
    const t0 = Date.now()
    const content = [
      ...opts.images.map((img) => ({
        type: 'image_url',
        image_url: { url: img },
      })),
      { type: 'text', text: opts.prompt },
    ]
    const heavy = isHeavyThinkingVisionModel(model)
    const body: Record<string, unknown> = {
      model: model.apiModel || model.id,
      messages: [
        ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
        { role: 'user', content },
      ],
      max_tokens: Math.max(opts.maxTokens ?? 2000, heavy ? 32_768 : 0),
      stream: true,
      stream_options: { include_usage: true },
    }
    if (!heavy) body.temperature = opts.temperature ?? 0.1

    // 首包等待 + 流式分片空闲续期：只要模型仍在持续吐字，就不会因为总时长满 60s 被强制掐断；
    // 调用方可传入更紧的 hardCapMs（例如同步上传识图避免前端/代理挂死）。
    const rawFirstByteMs = Math.max(opts.timeoutMs ?? 60_000, heavy ? 120_000 : 0)
    const hardCapMs = opts.hardCapMs ?? Math.max(rawFirstByteMs * 3, 180_000)
    const firstByteMs = Math.min(rawFirstByteMs, hardCapMs)
    const rawIdleMs = heavy
      ? firstByteMs
      : Math.min(Math.max(Math.round(firstByteMs * 0.6), 20_000), 45_000)
    const idleMs = Math.min(rawIdleMs, hardCapMs)
    const abortCtrl = new AbortController()
    const abortTimeout = () =>
      abortCtrl.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(abortTimeout, firstByteMs)
    const hardTimer = setTimeout(abortTimeout, hardCapMs)
    const touchTimer = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(abortTimeout, idleMs)
    }
    const clearTimers = () => {
      if (timer) clearTimeout(timer)
      timer = null
      clearTimeout(hardTimer)
    }
    const signal = opts.signal ? AbortSignal.any([abortCtrl.signal, opts.signal]) : abortCtrl.signal
    let text = ''
    let usage: TokenUsage | null = null
    try {
      await assertModelDestination(model, url)
      const res = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      })
      touchTimer()
      if (!res.ok || !res.body) {
        void res.body?.cancel().catch(() => undefined)
        console.warn('[vision] provider status', model.id, res.status, '')
        continue
      }
      const ctype = res.headers.get('content-type') ?? ''
      if (ctype.includes('application/json')) {
        // 个别网关忽略 stream 参数直接返回整段 JSON
        const json = (await res.json().catch(() => null)) as {
          choices?: { message?: { content?: unknown } }[]
          usage?: TokenUsage
        } | null
        text = messageText(json?.choices?.[0]?.message?.content)
        usage = json?.usage ?? null
      } else {
        await readSseData(
          res.body,
          (data) => {
            try {
              const chunk = JSON.parse(data) as {
                choices?: { delta?: { content?: unknown } }[]
                usage?: TokenUsage | null
              }
              if (chunk.usage) usage = chunk.usage
              const piece = messageText(chunk.choices?.[0]?.delta?.content)
              if (piece) text += piece
            } catch {
              // 忽略不完整的行
            }
          },
          { signal, onChunk: touchTimer },
        )
      }
      if (signal.aborted) {
        if (opts.signal?.aborted) return null
        console.warn('[vision] aborted mid-stream', model.id)
        continue
      }
      if (!text.trim()) {
        console.warn('[vision] empty response', model.id)
        continue
      }
      return { text: text.trim(), usage, model, durationMs: Date.now() - t0 }
    } catch (error) {
      if (opts.signal?.aborted) return null
      console.warn('[vision] call failed', {
        modelId: model.id,
        name: error instanceof Error ? error.name : 'Error',
      })
    } finally {
      clearTimers()
      if (usage || text.trim())
        opts.recordUsage?.(model, usage, {
          input: [opts.system, opts.prompt].filter(Boolean).join('\n'),
          output: text,
        })
    }
  }
  return null
}

export const DRAWING_TYPE_RULE =
  '先依据标题、图例、引线和符号把图纸分为 pure_floor_plan（纯户型）、furniture_plan（家具平面布置）、switch_plan（开关插座布置）、lighting_plan（天花灯光布置）或 mixed_cad（确实同时有多类电气符号）。家具尺寸和普通建筑线不能作为电气图的依据。'

const DRAWING_TYPES = [
  'pure_floor_plan',
  'furniture_plan',
  'switch_plan',
  'lighting_plan',
  'mixed_cad',
] as const
export type DrawingType = (typeof DRAWING_TYPES)[number]

export function normalizeDrawingType(value: unknown): DrawingType | undefined {
  return DRAWING_TYPES.find((type) => type === value)
}

/** 压成视觉模型友好的 JPEG data URL（自动旋正、透明底转白、等比限制最长边）。 */
export async function encodeImageForVision(
  input: Buffer,
  opts: { maxSide?: number; quality?: number } = {},
): Promise<string> {
  const maxSide = opts.maxSide ?? 2400
  const out = await sharp(input, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: opts.quality ?? 86, mozjpeg: true })
    .toBuffer()
  return `data:image/jpeg;base64,${out.toString('base64')}`
}

/* ---------------- 图片读取（内存缓存 + 媒体库地址） ---------------- */

const IMAGE_CACHE_LIMIT = 40
const imageBufferCache = new Map<string, Buffer>()

export function rememberImageBuffer(keys: (string | null | undefined)[], buf: Buffer) {
  for (const key of keys) {
    if (!key) continue
    imageBufferCache.delete(key)
    imageBufferCache.set(key, buf)
  }
  while (imageBufferCache.size > IMAGE_CACHE_LIMIT) {
    const oldest = imageBufferCache.keys().next().value
    if (oldest === undefined) break
    imageBufferCache.delete(oldest)
  }
}

const SAFE_RELATIVE = /^\/(api\/media\/file|demo-plans|proposal|board)\//

function siteOrigins(): string[] {
  const out: string[] = [`http://127.0.0.1:${process.env.PORT || '3000'}`]
  for (const raw of [
    process.env.PUBLIC_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.FIGMA_PUBLIC_URL,
  ]) {
    if (!raw) continue
    try {
      out.push(new URL(raw).origin)
    } catch {
      // ignore invalid env value
    }
  }
  return [...new Set(out)]
}

/** 自托管媒体库原图直读：/api/media/file 会按需转 WebP 缩图，识别必须用原始文件。 */
function localMediaFile(url: string): string | null {
  try {
    const pathname = url.startsWith('/') ? url.split('?')[0] : new URL(url).pathname
    const match = /^\/api\/media\/file\/([^/]+)$/.exec(pathname)
    if (!match) return null
    const name = decodeURIComponent(match[1])
    if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\'))
      return null
    const file = path.join(/* turbopackIgnore: true */ process.env.MEDIA_DIR || '/data/media', name)
    return existsSync(/* turbopackIgnore: true */ file) ? file : null
  } catch {
    return null
  }
}
/**
 * 读取图片原始字节：内存缓存 → data URL → 自托管媒体库原图 → 本站媒体库地址（只允许站内路径，杜绝 SSRF）→ 按 mediaId 查媒体库地址。
 */
export async function loadImageBuffer(ref: {
  mediaId?: string | null
  url?: string | null
  authorizedMedia?: boolean
  mediaAuthorization?: string
}): Promise<Buffer | null> {
  if (ref.authorizedMedia && !/^\/api\/media\/file\/[^/?#]+$/.test(ref.url ?? '')) return null
  const keys = [ref.mediaId, ref.url]
    .filter((key): key is string => Boolean(key))
    .map((key) => (ref.authorizedMedia ? `authorized-media:${key}` : key))
  for (const key of keys) {
    const hit = imageBufferCache.get(key)
    if (hit) return hit
  }
  let url = ref.url?.trim() || ''
  if (url.startsWith('data:image/')) {
    const b64 = url.slice(url.indexOf(',') + 1)
    const buf = b64 ? Buffer.from(b64, 'base64') : null
    if (buf?.length) rememberImageBuffer(keys, buf)
    return buf?.length ? buf : null
  }
  if (!url && ref.mediaId) {
    const payload = await getPayloadClient()
    const media = await payload
      .findByID({ collection: 'media', id: ref.mediaId, depth: 0, overrideAccess: true })
      .catch(() => null)
    url =
      (media?.url as string | undefined) ||
      (media?.filename ? `/api/media/file/${media.filename}` : '')
  }
  if (!url) return null
  if (!ref.authorizedMedia) {
    try {
      const filename = decodeURIComponent(
        new URL(url, 'https://local.invalid').pathname.split('/').pop() ?? '',
      )
      if (mcpFloorFilenameProject(filename)) return null
    } catch {
      return null
    }
  }
  const localFile = localMediaFile(url)
  if (localFile) {
    const buf = readFileSync(/* turbopackIgnore: true */ localFile)
    if (buf.length) {
      rememberImageBuffer(keys, buf)
      return buf
    }
  }
  const origins = siteOrigins()
  let targets: string[] = []
  if (url.startsWith('/')) {
    if (!SAFE_RELATIVE.test(url)) return null
    targets = (ref.authorizedMedia ? origins.slice(0, 1) : origins).map((o) => `${o}${url}`)
  } else {
    try {
      const parsed = new URL(url)
      if (!origins.includes(parsed.origin) || !SAFE_RELATIVE.test(parsed.pathname)) return null
      targets = [`${origins[0]}${parsed.pathname}${parsed.search}`, url]
    } catch {
      return null
    }
  }
  for (const target of targets) {
    try {
      const res = await fetch(target, {
        signal: AbortSignal.timeout(12_000),
        ...(ref.authorizedMedia
          ? {
              redirect: 'error' as const,
              cache: 'no-store' as const,
              headers: ref.mediaAuthorization
                ? { Authorization: ref.mediaAuthorization }
                : undefined,
            }
          : {}),
      })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (!buf.length) continue
      rememberImageBuffer(keys, buf)
      return buf
    } catch {
      // 尝试下一个地址
    }
  }
  return null
}

export async function loadImageDataUrlForVision(
  ref: Parameters<typeof loadImageBuffer>[0],
  maxSide = 2048,
): Promise<string | null> {
  const buf = await loadImageBuffer(ref)
  if (!buf) return null
  try {
    return await encodeImageForVision(buf, { maxSide })
  } catch {
    return null
  }
}
