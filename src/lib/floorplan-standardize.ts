import sharp from 'sharp'

import { relId } from '@/lib/access'
import { withPrepaidAi } from '@/lib/credit-charge'
import { detectPlanBounds, fitIntoSheet } from '@/lib/floor-plan-crop'
import {
  applyStandardizedSheetToStoredScene,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REASON,
  getFloorplanStandardizeCost,
  readSheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import { getPayloadClient } from '@/lib/payload'
import { pointMapRevision } from '@/lib/point-map-write'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { canEditProject, type CollaboratorItem } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import { SHEET } from '@/lib/sheet-spec'
import { loadProjectFloorplanImage, Twin3dGenerateError } from '@/lib/twin3d-vision'
import type { InspectedFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'
import {
  buildWallMask,
  downloadImage,
  getStyleTransferFallbackImageModel,
  getStyleTransferImageModel,
  normalizeFloorplanEditSource,
  STYLE_TRANSFER_BASE_URL,
  StyleTransferError,
} from '@/plugins/ai-copilot/style-transfer'

export {
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REASON,
  getFloorplanStandardizeCost,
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
  '5. 仅保留干净克制的浅灰极细线建筑家具平面轮廓（#B8BEC8~#D1D5DB：床、沙发、餐桌椅、厨卫台盆、洁具等，不涂大块重彩与纹理）；',
  '6. 使用简洁端正的深灰中文黑体标注各房间功能名称，每个独立房间仅标注 1 个准确名称，严禁在同一卧室内重叠写入「主卫」「主卧」等双标签；外文空间名必须严格按建筑规范译名：LAVANDERÍA→洗衣房（勿译厨房）、DESPENSA→储藏间（勿译阳台）、COCINA→厨房（保持独立厨房，勿并入餐厅）、CHURRASQUERA→户外烧烤区、PARQUEO→车库、VESTIDOR→衣帽间、BAÑO→卫生间、MASTER SUITE→主卧；',
  '7. 彻底清除原图中的电气开关插座符号、灯具布线、红蓝施工飞线（弧形导线）、杂乱尺寸标注链与标高杂字；',
  '8. 完整保留原图四周边距构图比例，不做裁切或局部放大，确保与原画布坐标像素严格重合。',
].join('\n')

/** 将复刻生成图规范化对齐至原 sheet 像素宽高（纯白底、无坐标偏移）。 */
export async function alignStandardizedFloorplanBuffer(
  generated: Buffer,
  targetWidth: number,
  targetHeight: number,
): Promise<Buffer> {
  const safeW = Math.max(64, Math.round(targetWidth))
  const safeH = Math.max(64, Math.round(targetHeight))
  const flat = await sharp(generated, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
  const meta = await flat.metadata()
  const genW = meta.width ?? safeW
  const genH = meta.height ?? safeH
  const targetRatio = safeW / safeH
  const genRatio = genW / Math.max(1, genH)
  const fit: 'fill' | 'contain' = Math.abs(targetRatio - genRatio) <= 0.025 ? 'fill' : 'contain'

  return flat.resize(safeW, safeH, { fit, background: '#ffffff' }).png().toBuffer()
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
const STANDARDIZE_MAX_RETRIES = 2

type ImageEditAttempt = {
  model: string
  includeMask: boolean
}

function createStandardizeBudget(totalMs: number) {
  const startedAt = Date.now()
  const deadlineAt = startedAt + totalMs
  const controller = new AbortController()
  let expired = totalMs <= 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const markExpired = () => {
    expired = true
    clearTimer()
    if (!controller.signal.aborted) {
      controller.abort(new DOMException('Standardize budget exceeded', 'TimeoutError'))
    }
  }

  const armTimer = (delayMs: number) => {
    clearTimer()
    if (delayMs <= 0) {
      markExpired()
      return
    }
    timer = setTimeout(markExpired, delayMs)
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      timer.unref()
    }
  }

  armTimer(totalMs)

  const throwTimeout = (): never => {
    markExpired()
    console.warn('[floorplan-standardize] 上游生图失败', { code: 'UPSTREAM_TIMEOUT' })
    throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
  }

  const assertRemaining = (): number => {
    if (expired || controller.signal.aborted) throwTimeout()
    const left = deadlineAt - Date.now()
    if (left <= 0) throwTimeout()
    return left
  }

  const runWithinBudget = async <T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const left = assertRemaining()
    armTimer(left)

    let onAbort: (() => void) | null = null
    const abortPromise = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(new DOMException('Standardize budget exceeded', 'TimeoutError'))
      if (controller.signal.aborted) {
        onAbort()
      } else {
        controller.signal.addEventListener('abort', onAbort, { once: true })
      }
    })
    const workPromise = work(controller.signal)
    workPromise.catch(() => undefined)
    abortPromise.catch(() => undefined)

    try {
      const value = await Promise.race([workPromise, abortPromise])
      if (expired || controller.signal.aborted || Date.now() >= deadlineAt) {
        throwTimeout()
      }
      return value
    } catch (err) {
      if (err instanceof FloorplanStandardizeError) throw err
      if (expired || controller.signal.aborted || Date.now() >= deadlineAt) {
        throwTimeout()
      }
      throw err
    } finally {
      if (onAbort) controller.signal.removeEventListener('abort', onAbort)
    }
  }

  return {
    startedAt,
    deadlineAt,
    assertRemaining,
    runWithinBudget,
    dispose: clearTimer,
  }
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
}): Promise<{ buffer: Buffer; model: string; durationMs: number }> {
  const key = process.env.AI_APIKEY_FAN_KEY?.trim()
  if (!key) {
    throw new FloorplanStandardizeError(
      '服务器尚未配置生图密钥，暂无法进行规范复刻',
      503,
      'CONFIG_MISSING',
    )
  }

  const totalTimeoutMs = opts.totalTimeoutMs ?? STANDARDIZE_TOTAL_TIMEOUT_MS
  const budget = createStandardizeBudget(totalTimeoutMs)

  try {
    const normalized = await normalizeFloorplanEditSource(opts.sourceBuffer)
    const portrait = await portraitContentOnSheet(
      normalized.image,
      normalized.width,
      normalized.height,
    )
    const source = portrait?.image ?? normalized.image
    const wallMask = await buildWallMask(source)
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
        new Blob([new Uint8Array(source)], { type: 'image/png' }),
        'source-plan.png',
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
        console.warn('[floorplan-standardize] 上游生图失败', { code: 'UPSTREAM_TIMEOUT' })
        throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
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
        console.warn('[floorplan-standardize] 上游生图失败', {
          code: 'UPSTREAM_HTTP_ERROR',
          status: currentRes.status,
        })
        throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
      }
      if (next.switchedToFallback) usedFallbackModel = true
      attempt = next.attempt
    }

    if (!res) {
      console.warn('[floorplan-standardize] 上游生图失败', { code: 'UPSTREAM_HTTP_ERROR' })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
    }

    let parsed: { data?: Array<{ b64_json?: string; url?: string }> } | null
    try {
      parsed = await budget.runWithinBudget(() => res!.json())
    } catch (err) {
      if (err instanceof FloorplanStandardizeError) throw err
      console.warn('[floorplan-standardize] 上游生图失败', { code: 'UPSTREAM_PARSE_ERROR' })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_PARSE_ERROR')
    }

    const item = parsed?.data?.[0]
    let rawBuffer: Buffer | null = null
    if (item?.b64_json) {
      budget.assertRemaining()
      rawBuffer = Buffer.from(item.b64_json, 'base64')
    } else if (item?.url) {
      const imageUrl = item.url
      try {
        rawBuffer = await budget.runWithinBudget((signal) =>
          downloadImage(imageUrl, { signal, fetchFn: fetchImpl }),
        )
      } catch (err) {
        if (err instanceof FloorplanStandardizeError) throw err
        if (err instanceof StyleTransferError && typeof err.status === 'number') {
          console.warn('[floorplan-standardize] 上游生图失败', {
            code: 'UPSTREAM_HTTP_ERROR',
            status: err.status,
          })
          throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_HTTP_ERROR')
        }
        console.warn('[floorplan-standardize] 上游生图失败', { code: 'UPSTREAM_TIMEOUT' })
        throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'UPSTREAM_TIMEOUT')
      }
    }

    if (!rawBuffer?.length) {
      console.warn('[floorplan-standardize] 上游生图失败', { code: 'EMPTY_IMAGE' })
      throw new FloorplanStandardizeError(upstreamUnavailable, 502, 'EMPTY_IMAGE')
    }

    let generated = rawBuffer
    if (portrait) {
      const { page, target, crop } = portrait
      const alignedPage = await alignStandardizedFloorplanBuffer(rawBuffer, page.width, page.height)
      const editedContent = await sharp(alignedPage)
        .extract({ left: target.x, top: target.y, width: target.width, height: target.height })
        .resize(crop.width, crop.height, { fit: 'fill' })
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
    const aligned = await alignStandardizedFloorplanBuffer(
      generated,
      opts.targetWidth,
      opts.targetHeight,
    )
    budget.assertRemaining()
    return {
      buffer: aligned,
      model: succeededModel,
      durationMs: Date.now() - budget.startedAt,
    }
  } finally {
    budget.dispose()
  }
}

const lockGlobal = globalThis as typeof globalThis & {
  __fmkjFloorplanStandardizeProjects?: Set<string>
}
const activeStandardizeProjects = (lockGlobal.__fmkjFloorplanStandardizeProjects ??=
  new Set<string>())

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

  const rawProject = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        status: true,
        owner: true,
        collaborators: true,
        pointMap: true,
      },
    })
    .catch(() => null)

  if (!rawProject) {
    return { status: 404, body: { ok: false, error: '项目不存在或已被删除' } }
  }

  const collabs =
    (rawProject as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const accessTarget = { owner: rawProject.owner, collaborators: collabs }
  const ownerId = relId(rawProject.owner)
  const isMember = ownerId === userId || collabs.some((c) => relId(c.user) === userId)

  if (!isMember) {
    return { status: 403, body: { ok: false, error: '无权操作该项目' } }
  }
  if (!canEditProject(accessTarget, userId)) {
    return { status: 403, body: { ok: false, error: READONLY_COLLAB_MESSAGE } }
  }
  if (rawProject.status === 'archived') {
    return { status: 403, body: { ok: false, error: ARCHIVED_MESSAGE } }
  }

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

  try {
    const { result, balance } = await withPrepaidAi(
      payload,
      {
        user: userId,
        delta: -cost,
        reason: `${FLOORPLAN_STANDARDIZE_REASON} · ${rawProject.name.slice(0, 40)}`,
      },
      async () => {
        enteredRun = true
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
          revision: saved.revision,
          savedAt: saved.savedAt,
        }
      },
    )

    return {
      status: 200,
      body: {
        ok: true,
        charged: cost,
        balanceAfter: balance,
        ...result,
      },
    }
  } catch (error) {
    const errStatus = (error as { status?: unknown } | null | undefined)?.status
    if (errStatus === 402 && !enteredRun) {
      const freshUser = await payload
        .findByID({
          collection: 'users',
          id: userId,
          depth: 0,
          overrideAccess: true,
          select: { aiCredits: true },
        })
        .catch(() => null)
      const currentBalance = Number(
        (freshUser as { aiCredits?: number | null } | null)?.aiCredits ?? opts.user.aiCredits ?? 0,
      )
      return {
        status: 402,
        body: {
          ok: false,
          code: 'INSUFFICIENT_CREDITS',
          requiredCredits: cost,
          currentBalance,
          error: `积分不足：规范复刻户型图需要 ${cost} 积分，当前可用余额 ${currentBalance} 积分`,
        },
      }
    }

    const status =
      typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600 ? errStatus : 500
    const code = error instanceof FloorplanStandardizeError ? error.code : undefined
    const refundedCredits = enteredRun ? cost : undefined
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
          floorplanStandardizeUpstreamMessage(code, refundedCredits) ??
          localMessage + floorplanStandardizeRefundSuffix(refundedCredits),
        ...(enteredRun ? { refunded: true, refundedCredits: cost } : {}),
      },
    }
  } finally {
    activeStandardizeProjects.delete(projectId)
  }
}
