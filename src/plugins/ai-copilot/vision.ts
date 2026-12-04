/** 视觉模型排序、调用与图片读取。 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import sharp from 'sharp'

import { getCompanyInfo } from '@/lib/cached-data'
import { mcpFloorFilenameProject } from '@/lib/mcp-floor-media'
import { getPayloadClient } from '@/lib/payload'

import type { TokenUsage } from './billing'
import { assertModelDestination, resolveModelEndpoint } from './server'
import { enabledAiModels, visionScore, type AiModelConfig } from './templates'

export type VisionCallResult = {
  text: string
  usage: TokenUsage | null
  model: AiModelConfig
  durationMs: number
}

const modelText = (m: AiModelConfig) => `${m.id} ${m.apiModel} ${m.name}`.toLowerCase()

export { visionScore } from './templates'

/** 思考链可能占满输出预算，识图必须留出足够的正文空间。 */
export const isHeavyThinkingVisionModel = (model: AiModelConfig) =>
  Boolean(model.reasoning) || /gemini-?4|\bneon\b/.test(modelText(model))

/**
 * 可用的视觉模型（已启用、可识图、已配置密钥），按能力从高到低。
 * 带图片的任务必须走视觉模型：会员档位允许的优先；档位内没有时仍由平台最强的视觉模型代为看图。
 */
export function rankVisionModels(
  models: AiModelConfig[],
  opts: { canAccessModel?: (m: AiModelConfig) => boolean } = {},
): AiModelConfig[] {
  const usable = enabledAiModels(models, { includeAuto: false }).filter(
    (m) => m.enabled && visionScore(m) > 0 && Boolean(resolveModelEndpoint(m).apiKey),
  )
  const sorted = [...usable].sort((a, b) => visionScore(b) - visionScore(a))
  if (!opts.canAccessModel) return sorted
  const accessible = sorted.filter(opts.canAccessModel)
  return [...accessible, ...sorted.filter((m) => !accessible.includes(m))]
}

export async function getVisionModels(
  opts: { userId?: string | number | null; canAccessModel?: (m: AiModelConfig) => boolean } = {},
) {
  const company = await getCompanyInfo(opts.userId ?? null).catch(() => null)
  return rankVisionModels(company?.aiModels ?? [], { canAccessModel: opts.canAccessModel })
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
export async function callVision(opts: {
  recordUsage?: (
    model: AiModelConfig,
    usage: TokenUsage | null,
    fallback?: { input: string; output: string },
  ) => void
  images: string[]
  prompt: string
  system?: string
  models: AiModelConfig[]
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
  maxAttempts?: number
  signal?: AbortSignal
}): Promise<VisionCallResult | null> {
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
      max_tokens: Math.max(opts.maxTokens ?? 2000, heavy ? 16_384 : 0),
      stream: true,
      stream_options: { include_usage: true },
    }
    if (!heavy) body.temperature = opts.temperature ?? 0.1

    // 首包等待 + 流式分片空闲续期：只要模型仍在持续吐字，就不会因为总时长满 60s 被强制掐断
    const firstByteMs = Math.max(opts.timeoutMs ?? 60_000, heavy ? 120_000 : 0)
    const idleMs = heavy
      ? firstByteMs
      : Math.min(Math.max(Math.round(firstByteMs * 0.6), 20_000), 45_000)
    const hardCapMs = Math.max(firstByteMs * 3, 180_000)
    const abortCtrl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(
      () =>
        abortCtrl.abort(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        ),
      firstByteMs,
    )
    const hardTimer = setTimeout(
      () =>
        abortCtrl.abort(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        ),
      hardCapMs,
    )
    const touchTimer = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(
        () =>
          abortCtrl.abort(
            new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
          ),
        idleMs,
      )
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
        const detail = await res.text().catch(() => '')
        console.warn('[vision] provider status', model.id, res.status, detail.slice(0, 200))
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
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        const handleLine = (line: string) => {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) return
          const data = trimmed.replace(/^data:\s*/, '')
          if (!data || data === '[DONE]') return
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
        }
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          touchTimer()
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) handleLine(line)
        }
        // 最后一个分片（常是 usage）可能不带换行
        buffer += decoder.decode()
        if (buffer.trim()) handleLine(buffer)
      }
      if (!text.trim()) {
        console.warn('[vision] empty response', model.id)
        continue
      }
      return { text: text.trim(), usage, model, durationMs: Date.now() - t0 }
    } catch (error) {
      if (opts.signal?.aborted) return null
      console.warn('[vision] call failed', model.id, (error as Error)?.message)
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

/** 从模型输出中稳健地提取 JSON（兼容 ```json 代码块、前后解释文字与尾逗号）。 */
export function extractJson<T = unknown>(text: string | null | undefined): T | null {
  if (!text) return null
  let s = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s)
  if (fence) s = fence[1].trim()
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  const body = s.slice(start, end + 1)
  try {
    return JSON.parse(body) as T
  } catch {
    try {
      return JSON.parse(body.replace(/,\s*([}\]])/g, '$1')) as T
    } catch {
      return null
    }
  }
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
    const file = path.join(process.env.MEDIA_DIR || '/data/media', name)
    return existsSync(file) ? file : null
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
    const buf = readFileSync(localFile)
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
