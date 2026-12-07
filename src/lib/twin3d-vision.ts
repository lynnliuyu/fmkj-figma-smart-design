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

export type ExtractTwin3dResult = {
  shell: Twin3dShell
  modelId: string
  durationMs: number
}

/** Runs the configured vision model on the project floorplan and returns a normalized `Twin3dShell`. */
export async function extractTwin3dShellFromFloorplan(opts: {
  userId: string
  sheet: NonNullable<InspectedFloorplan['sheet']>
  areas: InspectedSheetArea[]
  imageBuffer: Buffer
  sourceWidth: number
  sourceHeight: number
  backdropImageUrl: string
  models?: AiModelConfig[]
}): Promise<ExtractTwin3dResult> {
  const models = opts.models ?? (await getVisionModels({ userId: opts.userId }))
  if (!models.length) {
    throw new Twin3dGenerateError(
      '视觉识图模型暂不可用，请先在后台「AI 设置」启用支持识图的模型并配置密钥，本次消耗已自动退还',
      503,
      'VISION_UNAVAILABLE',
    )
  }

  const encoded = await encodeImageForVision(opts.imageBuffer, {
    maxSide: 2400,
    quality: 88,
  }).catch(() => null)
  if (!encoded) {
    throw new Twin3dGenerateError('户型图编码失败，请确认图纸格式清晰有效', 400)
  }

  const prompt = buildTwin3dVisionPrompt({
    sheet: opts.sheet,
    areas: opts.areas,
    sourceWidth: opts.sourceWidth,
    sourceHeight: opts.sourceHeight,
  })

  const response = await callVision({
    images: [encoded],
    system: TWIN3D_VISION_SYSTEM,
    prompt,
    models,
    maxTokens: models.some(isHeavyThinkingVisionModel) ? 24_000 : 8192,
    temperature: 0.1,
    timeoutMs: 210_000,
    maxAttempts: 2,
  })

  if (!response?.text) {
    console.warn('[twin3d-vision] empty response', {
      models: models.map((m) => m.id),
      durationMs: response?.durationMs ?? null,
    })
    throw new Twin3dGenerateError(
      `视觉模型识别超时或暂不可用，本次扣除的 ${getTwin3dGenerateCost()} 积分已全额退还，请稍后重试`,
      502,
      'VISION_FAILED',
    )
  }

  let shell: Twin3dShell
  try {
    shell = parseAndAlignTwin3dVisionResult(response.text, {
      imageUrl: opts.backdropImageUrl,
      sourceWidth: opts.sourceWidth,
      sourceHeight: opts.sourceHeight,
      areas: opts.areas,
    })
  } catch (err) {
    const parsedTop = extractJson<Record<string, unknown>>(response.text)
    const topLevelKeys =
      parsedTop && typeof parsedTop === 'object' && !Array.isArray(parsedTop)
        ? Object.keys(parsedTop).slice(0, 20)
        : []
    console.warn('[twin3d-vision] parse failed', {
      modelId: response.model.id,
      durationMs: response.durationMs,
      reason: err instanceof Error ? err.message : String(err),
      responseChars: response.text.length,
      topLevelKeys,
    })
    throw err
  }

  return {
    shell,
    modelId: response.model.id,
    durationMs: response.durationMs,
  }
}
