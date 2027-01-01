import { revalidatePath } from 'next/cache'
import sharp from 'sharp'

import {
  buildInsufficientCreditsResponse,
  createWallClockBudget,
  getProjectPipelineLock,
  loadEditableProjectForAi,
} from '@/lib/ai-pipeline-guard'
import { withPrepaidAi } from '@/lib/credit-charge'
import { detectPlanBounds, fitIntoSheet } from '@/lib/floor-plan-crop'
import {
  computeStandardizeOutputDimensions,
  registerStandardizedToOriginal,
  WALL_ALIGN_VERSION,
} from '@/lib/floorplan-align'
import {
  applyStandardizedSheetToStoredScene,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON,
  FLOORPLAN_STANDARDIZE_REASON,
  getFloorplanStandardizeCost,
  readSheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import {
  commitFirstFreeOrChargeStandardize,
  getEffectiveFloorplanStandardizeCost,
  isFirstStandardizeFreeForUser,
  reserveFirstFreeStandardizeSlot,
} from '@/lib/floorplan-standardize-credits'
import { getPayloadClient } from '@/lib/payload'
import { pointMapRevision } from '@/lib/point-map-write'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { withProjectLock } from '@/lib/project-lock'
import { SHEET } from '@/lib/sheet-spec'
import { loadProjectFloorplanImage, Twin3dGenerateError } from '@/lib/twin3d-vision'
import type { InspectedFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'
import {
  buildWallMask,
  downloadImage,
  extractSanitizedErrno,
  getStyleTransferFallbackImageModel,
  getStyleTransferImageModel,
  normalizeFloorplanEditSource,
  STYLE_TRANSFER_BASE_URL,
  StyleTransferError,
  type DirectHttpsGetFn,
  type PublicDnsResolve4Fn,
} from '@/plugins/ai-copilot/style-transfer'

export {
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON,
  FLOORPLAN_STANDARDIZE_REASON,
  getEffectiveFloorplanStandardizeCost,
  getFloorplanStandardizeCost,
  isFirstStandardizeFreeForUser,
}

export const floorplanStandardizeConfigured = (): boolean =>
  Boolean(process.env.AI_APIKEY_FAN_KEY?.trim())

export class FloorplanStandardizeError extends Error {
  status: number
  code?: string
  constructor(message: string, status = 502, code?: string) {
    super(message)
    this.name = 'FloorplanStandardizeError'
    this.status = status
    this.code = code
  }
}

const upstreamUnavailable = '规范复刻服务暂时不可用，请稍后重试'

export function floorplanStandardizeUpstreamMessage(
  code: string | undefined,
  refundedCredits?: number,
): string | undefined {
  if (!code?.startsWith('UPSTREAM_') && code !== 'EMPTY_IMAGE') return
  return upstreamUnavailable + floorplanStandardizeRefundSuffix(refundedCredits)
}

function floorplanStandardizeRefundSuffix(credits?: number): string {
  return credits === undefined ? '' : `（本次扣除的 ${credits} 积分已全额退还）`
}

export const STANDARDIZE_FLOORPLAN_PROMPT = [
  '请将第一张客户户型图重绘复刻为「繁梦设计院规范建筑白底图」正交俯视平面图（严格配合 mask 锁定原图全部墙体轮廓、墙厚比例、房间数量与分隔、门窗位置与开启方向，绝对不要重新设计户型或平移缩放画面）。',
  '画风与视觉规范要求：',
  '1. 背景必须为纯净均匀的纯白底（#FFFFFF），彻底清除扫描纸纹、拍照阴影、透视色偏、角标水印、网址与图片边框；',
  '2. 必须识别并整块擦除为纯白底（#FFFFFF）图纸右侧/底部/边缘的一切图例栏、标题栏、图签与电气符号说明表（如 INSTALACIONES ELECTRICAS / LEGEND / ELECTRICAL SYMBOLS / SYMBOL TABLE / 图例 / 符号说明），严禁将图例框重绘成独立房间墙体或标注为「机电设备间」「设备间」；',
  '3. 主承重外墙与内隔墙统一使用锐利均匀的深炭灰实墙填充（#2B2E33），半墙/阳台矮墙用清晰轮廓线表现；',
  '4. 所有房门与窗户保持原位，统一使用标准建筑 CAD 细线门扇开启弧线与双线窗台轮廓；',
  '5. 必须彻底擦除原图中一切人物插画、卡通人物、人体剪影（如沙发上躺卧的人物、餐桌旁或过道里的人像）与非建筑装饰涂鸦，仅保留干净克制的浅灰极细线建筑家具平面轮廓（#B8BEC8~#D1D5DB：床、沙发、餐桌椅、厨卫台盆、洁具等，不涂大块重彩与纹理）；',
  '6. 使用简洁端正的深灰中文黑体标注各房间功能名称，每个独立房间仅标注 1 个准确名称，严禁在同一卧室内重叠写入「主卫」「主卧」等双标签；原图已有清晰中文房名及关键厨卫家电/高柜标注时必须逐字忠实保留、严禁错别字或漏擦（如「冰箱」绝不可误写为「冰房」，原图标注的「洗烘套装」「洗衣机」「电器高柜」「蒸烤箱」「壁挂炉」等须清晰准确保留，便于后续 3D 识别精准匹配精模），严禁擅自同义改写、替换或臆造房名（严禁将「电梯 / 电梯井」改写为「储藏间」，严禁将「杂物设备间 / 设备间」改写为「客房 / 备用房」，严禁在主卧或儿童房床位区域错误添加「卫生间」字样）；原图清晰标注的楼梯间、电梯井、储藏间、杂物设备间等辅助空间须完整保留原墙体隔断与准确中文标签；外文空间名必须严格按建筑规范译名：LAVANDERÍA→洗衣房（勿译厨房）、DESPENSA→储藏间（勿译阳台）、COCINA→厨房（保持独立厨房，勿并入餐厅）、CHURRASQUERA→户外烧烤区、PARQUEO→车库、VESTIDOR→衣帽间、BAÑO→卫生间、MASTER SUITE→主卧；',
  '7. 无文字手绘图/彩平图语义防错铁律（严禁乱标房名）：必须综合家具轮廓、墙体围合关系与室外/泳池毗邻特征准确判定空间功能后再标中文名——① 紧邻泳池或室外草坪庭院、一侧或多侧敞开（无封闭实墙、带立柱/拱廊）或摆放户外餐桌椅/遮阳伞/躺椅的半室外空间，必须标为「露台」或「庭院露台」，严禁错标成「客厅」；② 室内有完整墙体围合并摆放沙发、茶几、电视柜的主会客空间，必须标为「客厅」，严禁错标成「主卧」；③ 仅室内摆放床与床头柜的封闭睡眠空间才标为「主卧」「次卧」；④ 停放车辆且带宽外门的空间标为「车库」；⑤ 入户大门外带顶踏步区标为「门廊」，泳池水体保留干净水池轮廓标为「泳池」切勿重绘成室内封闭房间；',
  '8. 彻底清除原图中的电气开关插座符号、灯具布线、红蓝施工飞线（弧形导线）、杂乱尺寸标注链与标高杂字；',
  '9. 完整保留原图四周边距构图比例，不做裁切或局部放大，确保与原画布坐标像素严格重合。',
].join('\n')

/** 将复刻生成图规范化对齐至原 sheet 像素宽高（纯白底、无损高压缩 PNG；传入 originalBuffer 时自动执行实墙 1:1 像素配准）。 */
export async function alignStandardizedFloorplanBuffer(
  generated: Buffer,
  targetWidth: number,
  targetHeight: number,
  opts?: { originalBuffer?: Buffer },
): Promise<Buffer> {
  const safeW = Math.max(64, Math.round(targetWidth))
  const safeH = Math.max(64, Math.round(targetHeight))
  if (opts?.originalBuffer) {
    const result = await registerStandardizedToOriginal(
      generated,
      opts.originalBuffer,
      safeW,
      safeH,
    )
    return result.buffer
  }
  const flat = await sharp(generated, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
  const meta = await flat.metadata()
  const genW = meta.width ?? safeW
  const genH = meta.height ?? safeH
  const targetRatio = safeW / safeH
  const genRatio = genW / Math.max(1, genH)
  const fit: 'fill' | 'contain' = Math.abs(targetRatio - genRatio) <= 0.025 ? 'fill' : 'contain'

  return flat
    .resize(safeW, safeH, { fit, background: '#ffffff', kernel: 'lanczos3' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer()
}

async function portraitContentOnSheet(image: Buffer, width: number, height: number) {
  if (width !== SHEET.pixelWidth || height !== SHEET.pixelHeight) return null
  const { data, info } = await sharp(image)
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const crop = detectPlanBounds({ data, ...info })
  if (crop.width >= crop.height) return null
  const page = { width: 1024, height: 1536 }
  const { target } = fitIntoSheet(crop, page.width, page.height, 0)
  const content = await sharp(image)
    .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
    .resize(target.width, target.height, { fit: 'fill' })
    .png()
    .toBuffer()
  const portrait = await sharp({ create: { ...page, channels: 3, background: '#ffffff' } })
    .composite([{ input: content, left: target.x, top: target.y }])
    .png()
    .toBuffer()
  return { image: portrait, crop, page, target }
}

/**
 * 规范复刻全链路（预处理 + 上游生图及重试 + 响应解析 + 图片下载 + 像素对齐）
 * 共用的单一总墙钟预算上限（280s）。
 * 图片下载严格复用同一份剩余预算与中止信号，不再另起独立 60s 预算。
 */
export const STANDARDIZE_TOTAL_TIMEOUT_MS = 280_000
/** 上传给上游 `/v1/images/edits` 的最长边上限（px），控制任意长宽比（含竖幅 2348×2400）包体体积，避免大包超时。 */
export const STANDARDIZE_MAX_UPLOAD_EDGE = 1536
const STANDARDIZE_MAX_RETRIES = 2
const STANDARDIZE_RETRY_BACKOFF_MS = 800

async function prepareStandardizeUploadAsset(sourcePng: Buffer): Promise<{
  wallMaskSource: Buffer
  uploadBuffer: Buffer
  uploadMimeType: 'image/png' | 'image/jpeg'
  uploadFilename: 'source-plan.png' | 'source-plan.jpg'
}> {
  const meta = await sharp(sourcePng, { failOn: 'none' }).metadata()
  const w = meta.width ?? 0
  const h = meta.height ?? 0
  const wallMaskSource =
    w > STANDARDIZE_MAX_UPLOAD_EDGE || h > STANDARDIZE_MAX_UPLOAD_EDGE
      ? await sharp(sourcePng, { failOn: 'none' })
          .resize({
            width: STANDARDIZE_MAX_UPLOAD_EDGE,
            height: STANDARDIZE_MAX_UPLOAD_EDGE,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .png({ compressionLevel: 9 })
          .toBuffer()
      : sourcePng

  // 实拍/彩平图用高质量 JPEG 可把 ~4MB PNG 压至 ~300KB；纯线稿/小图 PNG 更小时保留无损 PNG
  const jpegCandidate = await sharp(wallMaskSource, { failOn: 'none' })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer()
  if (jpegCandidate.length < wallMaskSource.length) {
    return {
      wallMaskSource,
      uploadBuffer: jpegCandidate,
      uploadMimeType: 'image/jpeg',
      uploadFilename: 'source-plan.jpg',
    }
  }
  return {
    wallMaskSource,
    uploadBuffer: wallMaskSource,
    uploadMimeType: 'image/png',
    uploadFilename: 'source-plan.png',
  }
}

async function sleepWithinBudget(
  delayMs: number,
  budget: ReturnType<typeof createStandardizeBudget>,
): Promise<void> {
  const safeDelay = Math.min(delayMs, Math.max(0, budget.remainingMs() - 500))
  if (safeDelay <= 0) return
  await budget.runWithinBudget(
    (signal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', onAbort)
          resolve()
        }, safeDelay)
        const onAbort = () => {
          clearTimeout(timer)
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        }
        if (signal.aborted) {
          onAbort()
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }),
  )
}

type ImageEditAttempt = {
  model: string
  includeMask: boolean
}

type StandardizeStage = 'edit' | 'download'

function warnStandardizeUpstreamFailure(meta: {
  code: string
  stage: StandardizeStage
  status?: number
  errno?: string
}) {
  console.warn('[floorplan-standardize] 上游生图失败', {
    code: meta.code,
    stage: meta.stage,
    ...(typeof meta.status === 'number' ? { status: meta.status } : {}),
    ...(meta.errno ? { errno: meta.errno } : {}),
  })
}

function createStandardizeBudget(totalMs: number, getStage: () => StandardizeStage) {
  return createWallClockBudget({
    totalMs,
    timeoutLabel: 'Standardize budget exceeded',
    onTimeout: () => {
      warnStandardizeUpstreamFailure({ code: 'UPSTREAM_TIMEOUT', stage: getStage() })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
    },
    isPassthroughError: (err) => err instanceof FloorplanStandardizeError,
  })
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 400 || status === 429 || status >= 500
}

function nextImageEditAttempt(
  current: ImageEditAttempt,
  status: number,
  fallbackModel: string,
  usedFallbackModel: boolean,
): { attempt: ImageEditAttempt; switchedToFallback: boolean } | null {
  if (!isRetryableHttpStatus(status)) return null
  // 400 优先降级去掉 mask 重试同模型；再次 400 或遇 429/5xx 切换到备用模型再试一次
  if (status === 400 && current.includeMask) {
    return { attempt: { model: current.model, includeMask: false }, switchedToFallback: false }
  }
  if (!usedFallbackModel && fallbackModel && fallbackModel !== current.model) {
    return {
      attempt: { model: fallbackModel, includeMask: status === 400 ? false : current.includeMask },
      switchedToFallback: true,
    }
  }
  return null
}

export async function runStandardizeFloorplanImageEdit(opts: {
  sourceBuffer: Buffer
  targetWidth: number
  targetHeight: number
  fetchFn?: typeof fetch
  totalTimeoutMs?: number
  retryBackoffMs?: number
  downloadImageDeps?: {
    resolve4Fn?: PublicDnsResolve4Fn
    httpsGetFn?: DirectHttpsGetFn
    retryBackoffMs?: number
  }
}): Promise<{ buffer: Buffer; model: string; durationMs: number; wallAligned?: boolean }> {
  const key = process.env.AI_APIKEY_FAN_KEY?.trim()
  if (!key) {
    throw new FloorplanStandardizeError(
      '服务器尚未配置生图密钥，暂无法进行规范复刻',
      503,
      'CONFIG_MISSING',
    )
  }

  const totalTimeoutMs = opts.totalTimeoutMs ?? STANDARDIZE_TOTAL_TIMEOUT_MS
  const retryBackoffMs = Math.max(0, opts.retryBackoffMs ?? STANDARDIZE_RETRY_BACKOFF_MS)
  let stage: StandardizeStage = 'edit'
  const budget = createStandardizeBudget(totalTimeoutMs, () => stage)

  try {
    const normalized = await normalizeFloorplanEditSource(opts.sourceBuffer)
    const portrait = await portraitContentOnSheet(
      normalized.image,
      normalized.width,
      normalized.height,
    )
    const rawSource = portrait?.image ?? normalized.image
    const { wallMaskSource, uploadBuffer, uploadMimeType, uploadFilename } =
      await prepareStandardizeUploadAsset(rawSource)
    const wallMask = await buildWallMask(wallMaskSource)
    const requestSize = portrait ? '1024x1536' : normalized.size
    const primaryModel = getStyleTransferImageModel()
    const fallbackModel = getStyleTransferFallbackImageModel()
    const fetchImpl = opts.fetchFn ?? fetch

    const buildForm = (attempt: ImageEditAttempt) => {
      const form = new FormData()
      form.append('model', attempt.model)
      form.append('prompt', STANDARDIZE_FLOORPLAN_PROMPT)
      form.append('size', requestSize)
      form.append(
        'image[]',
        new Blob([new Uint8Array(uploadBuffer)], { type: uploadMimeType }),
        uploadFilename,
      )
      if (attempt.includeMask) {
        form.append(
          'mask',
          new Blob([new Uint8Array(wallMask)], { type: 'image/png' }),
          'wall-mask.png',
        )
      }
      return form
    }

    let attempt: ImageEditAttempt = { model: primaryModel, includeMask: true }
    let usedFallbackModel = false
    let res: Response | null = null
    let succeededModel = primaryModel

    for (let round = 0; round <= STANDARDIZE_MAX_RETRIES; round++) {
      let currentRes: Response
      try {
        currentRes = await budget.runWithinBudget((signal) =>
          fetchImpl(`${STYLE_TRANSFER_BASE_URL}/images/edits`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}` },
            body: buildForm(attempt),
            signal,
          }),
        )
      } catch (err) {
        if (err instanceof FloorplanStandardizeError) throw err
        const errno = extractSanitizedErrno(err)
        if (budget.signal.aborted) {
          warnStandardizeUpstreamFailure({ code: 'UPSTREAM_TIMEOUT', stage: 'edit', errno })
          throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
        }
        const next =
          round < STANDARDIZE_MAX_RETRIES
            ? nextImageEditAttempt(attempt, 504, fallbackModel, usedFallbackModel)
            : null
        if (!next) {
          warnStandardizeUpstreamFailure({ code: 'UPSTREAM_TIMEOUT', stage: 'edit', errno })
          throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
        }
        console.info('[floorplan-standardize] 上游网络/超时异常，退避后切换备用模型重试', {
          fromModel: attempt.model,
          toModel: next.attempt.model,
          round: round + 1,
          stage: 'edit',
          ...(errno ? { errno } : {}),
        })
        if (next.switchedToFallback) usedFallbackModel = true
        attempt = next.attempt
        await sleepWithinBudget(retryBackoffMs * (round + 1), budget)
        continue
      }

      if (currentRes.ok) {
        res = currentRes
        succeededModel = attempt.model
        break
      }

      // 严格遵守 #422 脱敏铁律：不读取也不透传任何上游响应体
      void currentRes.body?.cancel().catch(() => undefined)

      const next =
        round < STANDARDIZE_MAX_RETRIES
          ? nextImageEditAttempt(attempt, currentRes.status, fallbackModel, usedFallbackModel)
          : null
      if (!next) {
        warnStandardizeUpstreamFailure({
          code: 'UPSTREAM_HTTP_ERROR',
          stage: 'edit',
          status: currentRes.status,
        })
        throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
      }
      if (next.switchedToFallback) usedFallbackModel = true
      attempt = next.attempt
      if (currentRes.status === 429 || currentRes.status >= 500) {
        await sleepWithinBudget(retryBackoffMs * (round + 1), budget)
      }
    }

    if (!res) {
      warnStandardizeUpstreamFailure({ code: 'UPSTREAM_HTTP_ERROR', stage: 'edit' })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
    }

    let parsed: { data?: Array<{ b64_json?: string; url?: string }> } | null
    try {
      parsed = await budget.runWithinBudget(() => res!.json())
    } catch (err) {
      if (err instanceof FloorplanStandardizeError) throw err
      warnStandardizeUpstreamFailure({ code: 'UPSTREAM_PARSE_ERROR', stage: 'edit' })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_PARSE_ERROR')
    }

    const item = parsed?.data?.[0]
    let rawBuffer: Buffer | null = null
    if (item?.b64_json) {
      budget.assertRemaining()
      rawBuffer = Buffer.from(item.b64_json, 'base64')
    } else if (item?.url) {
      stage = 'download'
      const imageUrl = item.url
      try {
        rawBuffer = await budget.runWithinBudget((signal) =>
          downloadImage(imageUrl, {
            signal,
            fetchFn: fetchImpl,
            ...opts.downloadImageDeps,
          }),
        )
      } catch (err) {
        if (err instanceof FloorplanStandardizeError) throw err
        if (err instanceof StyleTransferError && typeof err.status === 'number') {
          warnStandardizeUpstreamFailure({
            code: 'UPSTREAM_HTTP_ERROR',
            stage: 'download',
            status: err.status,
          })
          throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
        }
        const errno = extractSanitizedErrno(err)
        if (budget.signal.aborted) {
          warnStandardizeUpstreamFailure({ code: 'UPSTREAM_TIMEOUT', stage: 'download', errno })
          throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
        }
        warnStandardizeUpstreamFailure({
          code: 'UPSTREAM_DOWNLOAD_FAILED',
          stage: 'download',
          errno,
        })
        throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_DOWNLOAD_FAILED')
      }
    }

    if (!rawBuffer?.length) {
      warnStandardizeUpstreamFailure({
        code: 'EMPTY_IMAGE',
        stage: item?.url ? 'download' : 'edit',
      })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'EMPTY_IMAGE')
    }

    let generated = rawBuffer
    if (portrait) {
      const { page, target, crop } = portrait
      const alignedPage = await alignStandardizedFloorplanBuffer(
        rawBuffer,
        page.width,
        page.height,
        { originalBuffer: portrait.image },
      )
      const editedContent = await sharp(alignedPage)
        .extract({ left: target.x, top: target.y, width: target.width, height: target.height })
        .resize(crop.width, crop.height, { fit: 'fill', kernel: 'lanczos3' })
        .png()
        .toBuffer()
      generated = await sharp({
        create: {
          width: normalized.width,
          height: normalized.height,
          channels: 3,
          background: '#ffffff',
        },
      })
        .composite([{ input: editedContent, left: crop.x, top: crop.y }])
        .png()
        .toBuffer()
    }
    const outDims = computeStandardizeOutputDimensions(opts.targetWidth, opts.targetHeight)
    const alignedResult = await registerStandardizedToOriginal(
      generated,
      opts.sourceBuffer,
      outDims.width,
      outDims.height,
    )
    budget.assertRemaining()
    return {
      buffer: alignedResult.buffer,
      model: succeededModel,
      durationMs: Date.now() - budget.startedAt,
      wallAligned: alignedResult.aligned || alignedResult.reason === 'already-aligned',
    }
  } finally {
    budget.dispose()
  }
}

const activeStandardizeProjects = getProjectPipelineLock('__fmkjFloorplanStandardizeProjects')

export type StandardizeProjectDeps = {
  loadImage?: typeof loadProjectFloorplanImage
  runImageEdit?: typeof runStandardizeFloorplanImageEdit
}

export type StandardizeProjectResponse =
  | {
      status: 200
      body: {
        ok: true
        charged: number
        balanceAfter: number | null
        usedFirstFree?: boolean
        nextStandardizeCost?: number
        model: string
        durationMs: number
        sheetId: string
        fileId: string
        mediaId: string
        url: string
        width: number
        height: number
        originalImageUrl: string
        originalMediaId: string | null
        standardizedImageUrl: string
        standardizedMediaId: string
        activeBackdrop: SheetBackdropMode
        wallAligned?: boolean
        wallAlignVersion?: number
        revision: string
        savedAt: string | null
      }
    }
  | {
      status: number
      body: {
        ok: false
        error: string
        code?: string
        requiredCredits?: number
        currentBalance?: number
        refunded?: boolean
        refundedCredits?: number
      }
    }

function findTargetSheetForStandardize(pointMap: unknown, requestedSheetId?: string | null) {
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const sheets = sceneSheets(scene.elements, scene.files)
  const candidate = requestedSheetId
    ? (sheets.find((s) => s.id === requestedSheetId) ?? null)
    : (sheets.find((s) => s.url && s.url !== BLANK_SHEET_URL && s.fileId !== BLANK_SHEET_FILE_ID) ??
      sheets[0] ??
      null)

  if (
    !candidate ||
    candidate.missing ||
    !candidate.url ||
    candidate.url === BLANK_SHEET_URL ||
    candidate.fileId === BLANK_SHEET_FILE_ID
  ) {
    return null
  }

  const rawEl = scene.elements.find((e) => e.id === candidate.elementId)
  const rawMediaId =
    typeof rawEl?.customData?.mediaId === 'string' ? rawEl.customData.mediaId : null
  const backdrop = readSheetBackdropMeta(rawEl?.customData, {
    url: candidate.url,
    mediaId: rawMediaId,
  })
  const sourceImageUrl = backdrop.originalImageUrl || candidate.url
  const sourceMediaId = backdrop.originalMediaId ?? rawMediaId

  const sheetPayload: NonNullable<InspectedFloorplan['sheet']> = {
    id: candidate.id,
    name: candidate.name || '一层平面图',
    imageUrl: sourceImageUrl,
    fileId: candidate.fileId,
    mediaId: sourceMediaId,
    width: candidate.width,
    height: candidate.height,
    x: candidate.x,
    y: candidate.y,
    mmPerUnit:
      typeof rawEl?.customData?.mmPerUnit === 'number' && rawEl.customData.mmPerUnit > 0
        ? rawEl.customData.mmPerUnit
        : null,
    sourceWidth: candidate.sourceWidth ?? null,
    sourceHeight: candidate.sourceHeight ?? null,
    contentBox: candidate.contentBox ?? null,
  }

  return {
    candidate,
    sheetPayload,
    originalImageUrl: sourceImageUrl,
    originalMediaId: sourceMediaId,
  }
}

/**
 * 将项目当前户型图一键规范复刻为繁梦标准建筑白底图：
 * - 严格鉴权（403 非成员/只读/归档）、无图拦截（400）、余额不足（402 不扣费）、同项目并发锁（409）；
 * - 使用 `withPrepaidAi` 原子预扣 2 积分（失败全额自动退还 `+2` 并在文案中明示）；
 * - 将原图路径保留在 `sheet.customData` 永不丢失，同时将当前激活底图切换为规范白底图并落库。
 */
export async function standardizeProjectFloorplan(opts: {
  projectId: string
  user: User
  sheetId?: string | null
  mediaAuthorization?: string
  deps?: StandardizeProjectDeps
}): Promise<StandardizeProjectResponse> {
  const payload = await getPayloadClient()
  const projectId = String(opts.projectId).trim()
  const userId = String(opts.user.id)

  const guard = await loadEditableProjectForAi({ payload, projectId, userId })
  if (!guard.ok) return { status: guard.status, body: { ok: false, error: guard.error } }
  const rawProject = guard.project

  const target = findTargetSheetForStandardize(rawProject.pointMap, opts.sheetId)
  if (!target) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'FLOORPLAN_MISSING',
        error: '项目尚未上传真实户型图，请先上传户型图后再进行规范复刻（本次未扣费）',
      },
    }
  }

  const loadImage = opts.deps?.loadImage ?? loadProjectFloorplanImage
  let loadedImage: Awaited<ReturnType<typeof loadProjectFloorplanImage>>
  try {
    loadedImage = await loadImage({
      projectId: String(rawProject.id),
      sheet: target.sheetPayload,
      mediaAuthorization: opts.mediaAuthorization,
    })
  } catch (err) {
    if (err instanceof Twin3dGenerateError) {
      return { status: err.status, body: { ok: false, error: err.message, code: err.code } }
    }
    return {
      status: 400,
      body: {
        ok: false,
        error: '无法读取项目户型图纸文件，请先重新上传后再试（本次未扣费）',
      },
    }
  }

  if (!opts.deps?.runImageEdit && !floorplanStandardizeConfigured()) {
    return {
      status: 503,
      body: {
        ok: false,
        code: 'CONFIG_MISSING',
        error: '服务器尚未配置规范复刻生图能力（本次未扣费）',
      },
    }
  }

  if (activeStandardizeProjects.has(projectId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'STANDARDIZE_IN_PROGRESS',
        error: '当前项目正在进行户型图规范复刻，请等待完成后再试',
      },
    }
  }
  activeStandardizeProjects.add(projectId)

  const cost = getFloorplanStandardizeCost()
  const runImageEdit = opts.deps?.runImageEdit ?? runStandardizeFloorplanImageEdit
  let enteredRun = false

  const executeEditAndUpload = async () => {
    const edited = await runImageEdit({
      sourceBuffer: loadedImage.buffer,
      targetWidth: loadedImage.sourceWidth,
      targetHeight: loadedImage.sourceHeight,
    })

    const media = await payload.create({
      collection: 'media',
      data: { alt: `${rawProject.name} · ${target.sheetPayload.name}（规范白底图）` },
      file: {
        data: edited.buffer,
        mimetype: 'image/png',
        name: `std-sheet-${Date.now().toString(36)}.png`,
        size: edited.buffer.length,
      },
      overrideAccess: true,
      depth: 0,
    })
    const standardizedMediaId = String(media.id)
    const standardizedUrl =
      (typeof media.url === 'string' && media.url) ||
      (media.filename ? `/api/media/file/${encodeURIComponent(String(media.filename))}` : '')
    if (!standardizedUrl) {
      throw new FloorplanStandardizeError('规范白底图存储失败', 500, 'MEDIA_SAVE_FAILED')
    }
    return { edited, standardizedMediaId, standardizedUrl }
  }

  const persistStandardizedSheet = async (
    edited: { model: string; durationMs: number; wallAligned?: boolean },
    standardizedMediaId: string,
    standardizedUrl: string,
  ) => {
    const saved = await withProjectLock(payload, projectId, async (req) => {
      const latest = await payload.findByID({
        collection: 'projects',
        id: projectId,
        depth: 0,
        user: opts.user,
        overrideAccess: false,
        req,
        select: { pointMap: true },
      })
      const applied = applyStandardizedSheetToStoredScene({
        stored: latest.pointMap,
        sheetId: target.sheetPayload.id,
        standardizedUrl,
        standardizedMediaId,
        originalImageUrl: target.originalImageUrl,
        originalMediaId: target.originalMediaId,
        wallAligned: edited.wallAligned === true,
        wallAlignVersion: WALL_ALIGN_VERSION,
      })
      if (!applied) {
        throw new FloorplanStandardizeError(
          '未找到目标户型图纸，无法保存规范白底图',
          400,
          'FLOORPLAN_MISSING',
        )
      }

      const updated = await payload.update({
        collection: 'projects',
        id: projectId,
        data: { pointMap: applied.pointMap as never },
        user: opts.user,
        overrideAccess: false,
        depth: 0,
        req,
      })
      return {
        fileId: applied.fileId,
        revision: pointMapRevision(updated.pointMap),
        savedAt: typeof updated.updatedAt === 'string' ? updated.updatedAt : null,
      }
    })

    // 规范复刻写入完成后立刻失效项目概览 / 点位图 / 方案书服务端缓存，避免返回概览仍命中旧原图快照
    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/point-map`)
      revalidatePath(`/projects/${projectId}/proposal`)
      revalidatePath(`/print/projects/${projectId}/proposal`)
    } catch {
      // 单测或非请求上下文中忽略 revalidatePath
    }

    return {
      model: edited.model,
      durationMs: edited.durationMs,
      sheetId: target.sheetPayload.id,
      fileId: saved.fileId,
      mediaId: standardizedMediaId,
      url: standardizedUrl,
      width: loadedImage.sourceWidth,
      height: loadedImage.sourceHeight,
      originalImageUrl: target.originalImageUrl,
      originalMediaId: target.originalMediaId,
      standardizedImageUrl: standardizedUrl,
      standardizedMediaId,
      activeBackdrop: 'standardized' as const,
      wallAligned: edited.wallAligned === true,
      wallAlignVersion: WALL_ALIGN_VERSION,
      revision: saved.revision,
      savedAt: saved.savedAt,
    }
  }

  const freeSlot = await reserveFirstFreeStandardizeSlot(payload, userId)

  try {
    if (freeSlot.reservedFree) {
      const { edited, standardizedMediaId, standardizedUrl } = await executeEditAndUpload()
      const result = await persistStandardizedSheet(edited, standardizedMediaId, standardizedUrl)
      let settlement: { charged: number; balanceAfter: number | null; usedFirstFree: boolean } = {
        charged: 0,
        balanceAfter: typeof opts.user.aiCredits === 'number' ? opts.user.aiCredits : null,
        usedFirstFree: true,
      }
      try {
        settlement = await commitFirstFreeOrChargeStandardize({
          payload,
          userId,
          projectName: rawProject.name,
          baseCost: cost,
        })
      } catch (ledgerErr) {
        console.error('[floorplan-standardize] 首单免费落账异常（成果已保存）', {
          projectId,
          userId,
          error: ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr),
        })
      }
      return {
        status: 200,
        body: {
          ok: true,
          charged: settlement.charged,
          balanceAfter: settlement.balanceAfter,
          usedFirstFree: settlement.usedFirstFree,
          nextStandardizeCost: cost,
          ...result,
        },
      }
    }

    const { result, balance } = await withPrepaidAi(
      payload,
      {
        user: userId,
        delta: -cost,
        reason: `${FLOORPLAN_STANDARDIZE_REASON} · ${rawProject.name.slice(0, 40)}`,
      },
      async () => {
        enteredRun = true
        const { edited, standardizedMediaId, standardizedUrl } = await executeEditAndUpload()
        return persistStandardizedSheet(edited, standardizedMediaId, standardizedUrl)
      },
    )

    return {
      status: 200,
      body: {
        ok: true,
        charged: cost,
        balanceAfter: balance,
        usedFirstFree: false,
        nextStandardizeCost: cost,
        ...result,
      },
    }
  } catch (error) {
    const errStatus = (error as { status?: unknown } | null | undefined)?.status
    if (errStatus === 402 && !enteredRun) {
      return buildInsufficientCreditsResponse({
        payload,
        userId,
        fallbackBalance: opts.user.aiCredits,
        requiredCredits: cost,
        actionLabel: '规范复刻户型图',
      })
    }

    const status =
      typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600 ? errStatus : 500
    const code = error instanceof FloorplanStandardizeError ? error.code : undefined
    const refundedCredits = enteredRun ? cost : undefined
    const freePreserveSuffix =
      freeSlot.reservedFree && !enteredRun ? '（本次首单免费体验未扣费，免费资格已保留）' : ''
    const localMessage =
      code === 'MEDIA_SAVE_FAILED'
        ? '规范白底图存储失败'
        : code === 'FLOORPLAN_MISSING'
          ? '未找到目标户型图纸，无法保存规范白底图'
          : '户型图规范复刻失败'
    return {
      status,
      body: {
        ok: false,
        code,
        error:
          (floorplanStandardizeUpstreamMessage(code, refundedCredits) ??
            localMessage + floorplanStandardizeRefundSuffix(refundedCredits)) + freePreserveSuffix,
        ...(enteredRun ? { refunded: true, refundedCredits: cost } : {}),
      },
    }
  } finally {
    freeSlot.release()
    activeStandardizeProjects.delete(projectId)
  }
}
