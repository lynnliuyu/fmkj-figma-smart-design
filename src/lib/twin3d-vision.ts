import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'

import { mcpFloorFilenameProject } from '@/lib/mcp-floor-media'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { type Twin3dShell } from '@/lib/twin3d-payload'
import {
  buildTwin3dVisionPrompt,
  inspectProjectFloorplan,
  listProjectTwin3dFloors,
  mapEeveeAreaTypeToTwinRoomType,
  parseAndAlignTwin3dVisionResult,
  Twin3dGenerateError,
  type InspectedFloorplan,
  type InspectedSheetArea,
} from '@/lib/twin3d-vision-core'
import { extractJson } from '@/lib/vision-json'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'
import {
  callVision,
  encodeImageForVision,
  getVisionModels,
  isHeavyThinkingVisionModel,
  loadImageBuffer,
} from '@/plugins/ai-copilot/vision'

export {
  buildTwin3dVisionPrompt,
  inspectProjectFloorplan,
  listProjectTwin3dFloors,
  mapEeveeAreaTypeToTwinRoomType,
  parseAndAlignTwin3dVisionResult,
  Twin3dGenerateError,
  type InspectedFloorplan,
  type InspectedSheetArea,
}

const PUBLIC_SAFE_DIR_RE = /^\/(demo-plans|proposal|board)\//

async function readLocalPublicAsset(url: string): Promise<Buffer | null> {
  if (!PUBLIC_SAFE_DIR_RE.test(url)) return null
  const cleanRel = url.split('?')[0].slice(1)
  if (!cleanRel || cleanRel.includes('..') || cleanRel.includes('\\')) return null
  const publicDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'public')
  const candidate = path.resolve(/*turbopackIgnore: true*/ publicDir, cleanRel)
  if (
    !candidate.startsWith(publicDir + path.sep) ||
    !existsSync(/*turbopackIgnore: true*/ candidate)
  ) {
    return null
  }
  return readFile(/*turbopackIgnore: true*/ candidate).catch(() => null)
}

async function readLocalMediaAsset(filename: string): Promise<Buffer | null> {
  if (
    !filename ||
    filename === '.' ||
    filename === '..' ||
    filename.includes('/') ||
    filename.includes('\\')
  ) {
    return null
  }
  const mediaRoot = path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR || 'media')
  const candidate = path.resolve(/*turbopackIgnore: true*/ mediaRoot, filename)
  if (
    !candidate.startsWith(mediaRoot + path.sep) ||
    !existsSync(/*turbopackIgnore: true*/ candidate)
  ) {
    return null
  }
  return readFile(/*turbopackIgnore: true*/ candidate).catch(() => null)
}

/** Loads the floorplan bytes safely for a verified editable project and reads its dimensions. */
export async function loadProjectFloorplanImage(opts: {
  projectId: string
  sheet: NonNullable<InspectedFloorplan['sheet']>
  mediaAuthorization?: string
}): Promise<{ buffer: Buffer; sourceWidth: number; sourceHeight: number }> {
  const url = opts.sheet.imageUrl.trim()
  let buffer: Buffer | null = await readLocalPublicAsset(url)

  if (!buffer) {
    let authorizedMedia = false
    let filename = ''
    if (url.startsWith('/api/media/file/')) {
      filename = decodeURIComponent(url.split('?')[0].split('/').pop() ?? '')
      const ownerProjectId = mcpFloorFilenameProject(filename)
      if (ownerProjectId) {
        if (ownerProjectId !== opts.projectId) {
          throw new Twin3dGenerateError('无权访问其他项目的受保护户型图纸', 403)
        }
        authorizedMedia = true
      }
    }
    buffer = await loadImageBuffer({
      mediaId: opts.sheet.mediaId,
      url,
      ...(authorizedMedia
        ? { authorizedMedia: true, mediaAuthorization: opts.mediaAuthorization }
        : {}),
    })
    if (!buffer && filename) {
      buffer = await readLocalMediaAsset(filename)
    }
  }

  if (!buffer || buffer.length === 0) {
    throw new Twin3dGenerateError('无法读取本项目户型图文件，请先在 2D 点位图重新上传图纸', 400)
  }

  let width = 0
  let height = 0
  try {
    const meta = await sharp(buffer, { failOn: 'none' }).rotate().metadata()
    width = meta.width ?? 0
    height = meta.height ?? 0
  } catch {
    throw new Twin3dGenerateError('项目户型图文件格式损坏或不受支持', 400)
  }

  if (width < 64 || height < 64) {
    throw new Twin3dGenerateError('项目户型图尺寸过小，请上传清晰的户型平面图', 400)
  }

  return { buffer, sourceWidth: width, sourceHeight: height }
}

const TWIN3D_VISION_SYSTEM =
  '你是资深住宅建筑 CAD 空间建模工程师与全屋智能设计师。请严格根据真实户型图纸抽取与原图几何一致的建筑墙体、门窗洞口、房间轮廓与纯白模家具，严格只输出一个 JSON 对象，不附带 Markdown 说明，不编造图上不存在的商品价格、SKU 或智能开关点位。'

/** 单次 3D 识图总超时上限（320s，低于路由 maxDuration=360s，保证主候选 75s + 备选 245s 充裕预算）。 */
export const TWIN3D_VISION_TIMEOUT_MS = 320_000
/** 多候选时主模型（候选 0）单次硬超时上限（75s），避免主模型慢/卡死白等 100s，同时为备选保留 ~245s 充裕空间。 */
export const TWIN3D_VISION_PRIMARY_TIMEOUT_MS = 75_000
/** 切换备用候选模型所需的最小剩余总预算（20s），不足时不再发起注定超时的回退调用。 */
export const TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS = 20_000
/** 3D 识图送图最长边上限（px）：结合 `withoutEnlargement: true` 绝不无意义放大原图，并压减 2K+ 复刻图传输与首字耗时。 */
export const TWIN3D_VISION_IMAGE_MAX_SIDE = 1440

function twin3dVisionPriority(m: Pick<AiModelConfig, 'id' | 'apiModel' | 'name'>): number {
  const s = `${m.id} ${m.apiModel ?? ''} ${m.name ?? ''}`.toLowerCase()
  if (/gpt-?6\.?3.*astra|gpt-?6.*astra/.test(s)) return 0
  if (/gpt-?6|(?:^|[^a-z])astra(?:$|[^a-z])/.test(s)) return 1
  if (/gemini-?4.*neon|\bneon\b/.test(s)) return 2
  if (/gemini/.test(s)) return 3
  return 4
}

/**
 * 3D 空间几何识图专用模型优先级（Issue #877）：
 * 线上实测 `gpt-6.3-astra` 稳定 ~50-60s 一次出图，而 `gemini-4-neon` 偶发挂满主超时；
 * 因此将 `gpt-6.3-astra` 排为主选、`gemini-4-neon` 留作备选，砍掉 100s 超时白等。
 */
export function prioritizeTwin3dVisionModels<
  T extends Pick<AiModelConfig, 'id' | 'apiModel' | 'name'>,
>(models: readonly T[]): T[] {
  return models
    .map((m, idx) => ({ m, idx, rank: twin3dVisionPriority(m) }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((entry) => entry.m)
}

export type Twin3dVisionAttemptRecord = {
  modelId: string
  durationMs: number
  ok: boolean
  parseError?: string
}

export type ExtractTwin3dResult = {
  shell: Twin3dShell
  modelId: string
  durationMs: number
  usedFallback: boolean
  attempts: Twin3dVisionAttemptRecord[]
}

/** Runs the configured vision model on the project floorplan and returns a normalized `Twin3dShell`. */
export async function extractTwin3dShellFromFloorplan(opts: {
  userId: string
  projectName?: string | null
  sheet: NonNullable<InspectedFloorplan['sheet']>
  areas: InspectedSheetArea[]
  imageBuffer: Buffer
  sourceWidth: number
  sourceHeight: number
  backdropImageUrl: string
  models?: AiModelConfig[]
  timeoutMs?: number
  primaryTimeoutMs?: number
  minFallbackBudgetMs?: number
}): Promise<ExtractTwin3dResult> {
  const models = opts.models
    ? [...opts.models]
    : prioritizeTwin3dVisionModels(await getVisionModels({ userId: opts.userId }))
  if (!models.length) {
    throw new Twin3dGenerateError(
      '视觉识图模型暂不可用，请先在后台「AI 设置」启用支持识图的模型并配置密钥，本次消耗已自动退还',
      503,
      'VISION_UNAVAILABLE',
    )
  }

  const encoded = await encodeImageForVision(opts.imageBuffer, {
    maxSide: TWIN3D_VISION_IMAGE_MAX_SIDE,
    quality: 82,
  }).catch(() => null)
  if (!encoded) {
    throw new Twin3dGenerateError('户型图编码失败，请确认图纸格式清晰有效', 400)
  }

  const prompt = buildTwin3dVisionPrompt({
    sheet: opts.sheet,
    areas: opts.areas,
    sourceWidth: opts.sourceWidth,
    sourceHeight: opts.sourceHeight,
    projectName: opts.projectName ?? null,
  })

  const totalTimeoutMs = Math.max(1, opts.timeoutMs ?? TWIN3D_VISION_TIMEOUT_MS)
  const primaryTimeoutMs = Math.max(1, opts.primaryTimeoutMs ?? TWIN3D_VISION_PRIMARY_TIMEOUT_MS)
  const minFallbackBudgetMs = Math.max(
    0,
    opts.minFallbackBudgetMs ?? TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS,
  )
  const candidates = models.slice(0, 2)
  const startedAt = Date.now()
  const totalAbortCtrl = new AbortController()
  const totalTimer = setTimeout(
    () =>
      totalAbortCtrl.abort(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      ),
    totalTimeoutMs,
  )

  const attempts: Twin3dVisionAttemptRecord[] = []
  let winningResponse: Awaited<ReturnType<typeof callVision>> = null
  let winningShell: Twin3dShell | null = null
  let lastParseError: unknown = null
  let usedFallback = false
  try {
    for (let i = 0; i < candidates.length; i++) {
      const elapsedMs = i === 0 ? 0 : Date.now() - startedAt
      const remainingMs = totalTimeoutMs - elapsedMs
      const candidate = candidates[i]
      if (i > 0) {
        if (totalAbortCtrl.signal.aborted || remainingMs < minFallbackBudgetMs) {
          console.warn('[twin3d-vision] skip fallback', {
            modelId: candidate.id,
            remainingMs: Math.max(0, remainingMs),
            minFallbackBudgetMs,
            usedFallback: false,
          })
          break
        }
        usedFallback = true
        console.info('[twin3d-vision] fallback switch', {
          fromModelId: candidates[i - 1]?.id ?? null,
          toModelId: candidate.id,
          attempt: i + 1,
          remainingMs,
          usedFallback: true,
        })
      }

      const isPrimaryWithFallback = candidates.length > 1 && i === 0
      const attemptTimeoutMs = isPrimaryWithFallback
        ? Math.min(primaryTimeoutMs, Math.max(1, remainingMs))
        : Math.max(1, remainingMs)

      let attemptAbortCtrl: AbortController | null = null
      let attemptTimer: ReturnType<typeof setTimeout> | null = null
      let attemptSignal: AbortSignal = totalAbortCtrl.signal
      if (isPrimaryWithFallback) {
        attemptAbortCtrl = new AbortController()
        const ctrl = attemptAbortCtrl
        attemptTimer = setTimeout(
          () => ctrl.abort(new DOMException('Primary vision candidate timed out', 'TimeoutError')),
          attemptTimeoutMs,
        )
        attemptSignal = AbortSignal.any([totalAbortCtrl.signal, ctrl.signal])
      }

      const attemptStartedAt = Date.now()
      let response: Awaited<ReturnType<typeof callVision>> = null
      let callErrorName: string | undefined
      try {
        response = await callVision({
          images: [encoded],
          system: TWIN3D_VISION_SYSTEM,
          prompt,
          models: [candidate],
          maxTokens: isHeavyThinkingVisionModel(candidate) ? 32_768 : 8192,
          temperature: 0.1,
          timeoutMs: attemptTimeoutMs,
          maxAttempts: 1,
          signal: attemptSignal,
        })
      } catch (err) {
        response = null
        callErrorName = err instanceof Error ? err.name : 'Error'
      } finally {
        if (attemptTimer) clearTimeout(attemptTimer)
      }

      const attemptDurationMs = Math.max(0, response?.durationMs ?? Date.now() - attemptStartedAt)
      const nextRemainingMs = totalTimeoutMs - (Date.now() - startedAt)
      const willFallback =
        i + 1 < candidates.length &&
        !totalAbortCtrl.signal.aborted &&
        nextRemainingMs >= minFallbackBudgetMs

      if (!response?.text) {
        attempts.push({
          modelId: response?.model.id ?? candidate.id,
          durationMs: attemptDurationMs,
          ok: false,
        })
        console.warn('[twin3d-vision] candidate failed', {
          attempt: i + 1,
          totalCandidates: candidates.length,
          modelId: candidate.id,
          durationMs: attemptDurationMs,
          primaryTimedOut: Boolean(attemptAbortCtrl?.signal.aborted),
          ...(callErrorName ? { errorName: callErrorName } : {}),
          willFallback,
        })
        continue
      }

      try {
        const shell = parseAndAlignTwin3dVisionResult(response.text, {
          imageUrl: opts.backdropImageUrl,
          sourceWidth: opts.sourceWidth,
          sourceHeight: opts.sourceHeight,
          areas: opts.areas,
          scaleSource: opts.sheet.scaleSource ?? null,
          sheetMmPerUnit: opts.sheet.mmPerUnit ?? null,
          sheetWidth: opts.sheet.width,
          sheetHeight: opts.sheet.height,
          projectName: opts.projectName ?? null,
        })
        attempts.push({
          modelId: response.model.id,
          durationMs: attemptDurationMs,
          ok: true,
        })
        winningResponse = response
        winningShell = shell
        break
      } catch (err) {
        lastParseError = err
        const reason = err instanceof Error ? err.message : String(err)
        attempts.push({
          modelId: response.model.id,
          durationMs: attemptDurationMs,
          ok: false,
          parseError: reason,
        })
        const parsedTop = extractJson<Record<string, unknown>>(response.text)
        const topLevelKeys =
          parsedTop && typeof parsedTop === 'object' && !Array.isArray(parsedTop)
            ? Object.keys(parsedTop).slice(0, 20)
            : []
        console.warn('[twin3d-vision] parse failed', {
          modelId: response.model.id,
          durationMs: attemptDurationMs,
          reason,
          responseChars: response.text.length,
          topLevelKeys,
          willFallback,
        })
      }
    }
  } finally {
    clearTimeout(totalTimer)
  }

  if (!winningShell || !winningResponse) {
    if (lastParseError) throw lastParseError
    console.warn('[twin3d-vision] empty response', {
      models: candidates.map((m) => m.id),
      durationMs: Date.now() - startedAt,
      usedFallback,
      attempts,
    })
    throw new Twin3dGenerateError(
      `视觉模型识别超时或暂不可用，本次扣除的 ${getTwin3dGenerateCost()} 积分已全额退还，请稍后重试`,
      502,
      'VISION_FAILED',
    )
  }

  console.info('[twin3d-vision] ok', {
    modelId: winningResponse.model.id,
    durationMs: winningResponse.durationMs,
    usedFallback,
    attempts,
    walls: winningShell.walls.length,
    openings: winningShell.openings.length,
    rooms: winningShell.rooms?.length ?? 0,
    furniture: winningShell.furniture?.length ?? 0,
    sourceWidth: opts.sourceWidth,
    sourceHeight: opts.sourceHeight,
  })

  return {
    shell: winningShell,
    modelId: winningResponse.model.id,
    durationMs: winningResponse.durationMs,
    usedFallback,
    attempts,
  }
}
