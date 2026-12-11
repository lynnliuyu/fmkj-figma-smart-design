import sharp from 'sharp'

import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import type { BoardDoc, SheetObj } from '@/board/core/types'
import { sheetsOf } from '@/board/core/ops'
import { relId } from '@/lib/access'
import { withPrepaidAi } from '@/lib/credit-charge'
import { detectPlanBounds } from '@/lib/floor-plan-crop'
import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
  isSheetBackdropStandardized,
  readSheetBackdropMeta,
} from '@/lib/floorplan-backdrop'
import { getPayloadClient } from '@/lib/payload'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { pointMapRevision } from '@/lib/point-map-write'
import { compactScene, normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  extractExistingSheetAreaAnchors,
  FLOORPLAN_SMART_POINTS_DEFAULT_COST,
  FLOORPLAN_SMART_POINTS_REASON,
  getFloorplanSmartPointsCost,
  parseAndValidateSmartPointsVisionResult,
  PointMapSmartGenerateError,
  SMART_POINTS_UNAVAILABLE_MESSAGE,
  smartPointsRefundSuffix,
  smartPointsUpstreamMessage,
  type ValidatedSmartPointsPlan,
} from '@/lib/point-map-smart-vision-core'
import { canEditProject, type CollaboratorItem } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import { SHEET } from '@/lib/sheet-spec'
import { loadProjectFloorplanImage, Twin3dGenerateError } from '@/lib/twin3d-vision'
import type { InspectedFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'
import type { VisionCapableModelEntry } from '@/plugins/ai-copilot/channels'
import {
  callVision,
  encodeImageForVision,
  getVisionModels,
  isHeavyThinkingVisionModel,
} from '@/plugins/ai-copilot/vision'

export {
  FLOORPLAN_SMART_POINTS_DEFAULT_COST,
  FLOORPLAN_SMART_POINTS_REASON,
  getFloorplanSmartPointsCost,
  PointMapSmartGenerateError,
  SMART_POINTS_UNAVAILABLE_MESSAGE,
  smartPointsUpstreamMessage,
}

/**
 * 视觉 AI 智能布点全链路（读图编码 + 主/备视觉模型识图 + 解析校验 + 落库）
 * 共用的单一总墙钟超时上限（280s，低于路由 maxDuration=300s）。
 */
export const SMART_POINTS_TOTAL_TIMEOUT_MS = 280_000

const SMART_POINTS_VISION_SYSTEM =
  '你是资深住宅全屋智能与无主灯深化设计师。请严格依据真实户型平面图的墙体、门洞、窗户、家具与文字标注识别全部真实房间并排布语义合理、坐标准确的智能与照明点位；严禁编造图上不存在的房间，严格只输出一个合法 JSON 对象，不附带任何解释性文字。'

export function createSmartPointsBudget(totalMs: number) {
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
      controller.abort(new DOMException('Smart points vision budget exceeded', 'TimeoutError'))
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
    console.warn('[point-map-smart-vision] 视觉布点失败', { code: 'UPSTREAM_TIMEOUT' })
    throw new PointMapSmartGenerateError(SMART_POINTS_UNAVAILABLE_MESSAGE, 502, 'UPSTREAM_TIMEOUT')
  }

  const remainingMs = () => {
    const left = deadlineAt - Date.now()
    if (left <= 0) {
      markExpired()
      return 0
    }
    return left
  }

  const assertRemaining = (): number => {
    if (expired || controller.signal.aborted) throwTimeout()
    const left = remainingMs()
    if (left <= 0) throwTimeout()
    return left
  }

  const runWithinBudget = async <T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const left = assertRemaining()
    armTimer(left)

    let onAbort: (() => void) | null = null
    const abortPromise = new Promise<never>((_resolve, reject) => {
      onAbort = () =>
        reject(new DOMException('Smart points vision budget exceeded', 'TimeoutError'))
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
      if (err instanceof PointMapSmartGenerateError) throw err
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
    signal: controller.signal,
    remainingMs,
    assertRemaining,
    runWithinBudget,
    dispose: clearTimer,
  }
}

export type SmartPointsVisionBudget = ReturnType<typeof createSmartPointsBudget>

export type SmartPointSheetTarget = {
  sheetId: string
  name: string
  sheetObj: SheetObj
  standardized: boolean
  sheetPayload: NonNullable<InspectedFloorplan['sheet']>
}

export function resolveSmartPointTargetSheets(
  pointMap: unknown,
  requestedSheetId?: string | null,
): {
  scene: ReturnType<typeof normalizeScene>
  boardDoc: BoardDoc
  targets: SmartPointSheetTarget[]
  unstandardized: SmartPointSheetTarget[]
} {
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const boardDoc = decodeScene(scene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const boardSheetsById = new Map(sheetsOf(boardDoc).map((s) => [s.sheetId, s]))

  const rawTargets = requestedSheetId
    ? sheets.filter((s) => s.id === requestedSheetId)
    : sheets.filter(
        (s) =>
          !s.missing &&
          Boolean(s.url) &&
          s.url !== BLANK_SHEET_URL &&
          s.fileId !== BLANK_SHEET_FILE_ID,
      )

  const targets: SmartPointSheetTarget[] = []
  for (const s of rawTargets) {
    if (s.missing || !s.url || s.url === BLANK_SHEET_URL || s.fileId === BLANK_SHEET_FILE_ID) {
      continue
    }
    const sheetObj = boardSheetsById.get(s.id)
    if (!sheetObj) continue
    const rawEl = scene.elements.find((e) => e.id === s.elementId)
    const rawMediaId =
      typeof rawEl?.customData?.mediaId === 'string' ? rawEl.customData.mediaId : null
    const rawStandardizedFileId =
      typeof rawEl?.customData?.standardizedFileId === 'string' &&
      rawEl.customData.standardizedFileId.trim()
        ? rawEl.customData.standardizedFileId.trim()
        : null
    const standardizedFileUrl =
      rawStandardizedFileId &&
      typeof scene.files?.[rawStandardizedFileId]?.dataURL === 'string' &&
      scene.files[rawStandardizedFileId]!.dataURL.trim()
        ? scene.files[rawStandardizedFileId]!.dataURL.trim()
        : null
    const backdrop = readSheetBackdropMeta(rawEl?.customData, { url: s.url, mediaId: rawMediaId })
    const standardizedImageUrl = backdrop.standardizedImageUrl ?? standardizedFileUrl
    const standardized = isSheetBackdropStandardized(
      { standardizedImageUrl },
      rawStandardizedFileId,
    )
    // 强制读取规范复刻后的高清白底图，绝不回落到带噪原始底图
    const resolvedImageUrl = standardizedImageUrl || s.url
    const resolvedMediaId = standardizedImageUrl
      ? (backdrop.standardizedMediaId ?? rawMediaId)
      : rawMediaId

    const sheetPayload: NonNullable<InspectedFloorplan['sheet']> = {
      id: s.id,
      name: s.name || '一层平面图',
      imageUrl: resolvedImageUrl,
      fileId: s.fileId,
      mediaId: resolvedMediaId,
      width: s.width > 0 ? s.width : SHEET.width,
      height: s.height > 0 ? s.height : SHEET.height,
      x: s.x,
      y: s.y,
      mmPerUnit:
        typeof rawEl?.customData?.mmPerUnit === 'number' && rawEl.customData.mmPerUnit > 0
          ? rawEl.customData.mmPerUnit
          : null,
      sourceWidth: s.sourceWidth ?? null,
      sourceHeight: s.sourceHeight ?? null,
      contentBox: s.contentBox ?? null,
    }
    targets.push({
      sheetId: s.id,
      name: sheetPayload.name,
      sheetObj,
      standardized,
      sheetPayload,
    })
  }

  return {
    scene,
    boardDoc,
    targets,
    unstandardized: targets.filter((t) => !t.standardized),
  }
}

export type VisionSmartPointsDeps = {
  loadImage?: typeof loadProjectFloorplanImage
  getModels?: (opts: { userId: string }) => Promise<VisionCapableModelEntry[]>
  callVisionFn?: typeof callVision
  encodeImage?: typeof encodeImageForVision
}

export type RunVisionSmartPointsForSheetResult = {
  plan: ValidatedSmartPointsPlan
  modelId: string
  durationMs: number
}

/**
 * 调用云端视觉大模型（Gemini 4 Neon 主 + 通义千问 3.7 Plus 备）对单张规范底图做真识别与智能布点：
 * - 共用外部传入或新建的单一 280s 总墙钟预算；
 * - 绝不静默回退到硬编码 7 房模板；
 * - 所有错误与日志均严格遵循 #422 零敏感信息泄露规范。
 */
export async function runVisionSmartPointsForSheet(opts: {
  projectId: string
  projectName: string
  userId: string
  sheet: SmartPointSheetTarget
  boardDoc: BoardDoc
  includeLighting: boolean
  allowedDeviceTypes?: string[]
  filterDeviceType?: (deviceType: string) => boolean
  mediaAuthorization?: string
  totalTimeoutMs?: number
  budget?: SmartPointsVisionBudget
  models?: VisionCapableModelEntry[]
  deps?: VisionSmartPointsDeps
}): Promise<RunVisionSmartPointsForSheetResult> {
  const ownsBudget = !opts.budget
  const budget =
    opts.budget ?? createSmartPointsBudget(opts.totalTimeoutMs ?? SMART_POINTS_TOTAL_TIMEOUT_MS)

  try {
    const loadImage = opts.deps?.loadImage ?? loadProjectFloorplanImage
    const encodeImage = opts.deps?.encodeImage ?? encodeImageForVision
    const callVisionFn = opts.deps?.callVisionFn ?? callVision
    const getModelsFn =
      opts.deps?.getModels ??
      (async ({ userId }: { userId: string }) => getVisionModels({ userId }))

    const models = opts.models ?? (await getModelsFn({ userId: opts.userId }))
    if (!models.length) {
      throw new PointMapSmartGenerateError(
        '视觉识图模型暂不可用，请先在后台「AI 设置」启用支持识图的模型并配置密钥',
        503,
        'VISION_UNAVAILABLE',
      )
    }

    const loaded = await budget.runWithinBudget(() =>
      loadImage({
        projectId: opts.projectId,
        sheet: opts.sheet.sheetPayload,
        mediaAuthorization: opts.mediaAuthorization,
      }),
    )

    const encoded = await budget.runWithinBudget(() =>
      encodeImage(loaded.buffer, { maxSide: 2048, quality: 90 }).catch(() => null),
    )
    if (!encoded) {
      throw new PointMapSmartGenerateError(
        '户型图编码失败，请确认图纸格式清晰有效',
        400,
        'IMAGE_ENCODE_FAILED',
      )
    }

    const existingAreas = extractExistingSheetAreaAnchors(opts.boardDoc, opts.sheet.sheetObj)
    const contentBounds = await sharp(loaded.buffer, { failOn: 'none' })
      .rotate()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => {
        if (info.width < 64 || info.height < 64) return null
        const bounds = detectPlanBounds({
          data,
          width: info.width,
          height: info.height,
          channels: info.channels,
        })
        if (bounds.width <= 0 || bounds.height <= 0) return null
        // 仅当图纸存在明显白边（有效区占整图 < 92%）时给视觉模型提供精确有效区提示
        const coverage = (bounds.width * bounds.height) / (info.width * info.height)
        if (coverage >= 0.92) return null
        return [
          Math.max(0, bounds.x / info.width),
          Math.max(0, bounds.y / info.height),
          Math.min(1, (bounds.x + bounds.width) / info.width),
          Math.min(1, (bounds.y + bounds.height) / info.height),
        ] as [number, number, number, number]
      })
      .catch(() => null)
    const prompt = buildSmartPointsVisionPrompt({
      projectName: opts.projectName,
      sheetName: opts.sheet.name,
      includeLighting: opts.includeLighting,
      existingAreas,
      allowedDeviceTypes: opts.allowedDeviceTypes,
      contentBounds,
    })

    // 主模型（Gemini 4 Neon）+ 备模型（通义千问 3.7 Plus），共用同一份剩余总预算
    const candidates = models.slice(0, 2)
    let lastErrorCode = 'VISION_FAILED'

    for (let i = 0; i < candidates.length; i++) {
      const remaining = budget.assertRemaining()
      if (i > 0 && remaining < 10_000) break
      const candidate = candidates[i]

      let visionRes: Awaited<ReturnType<typeof callVision>> = null
      try {
        visionRes = await budget.runWithinBudget((signal) =>
          callVisionFn({
            images: [encoded],
            system: SMART_POINTS_VISION_SYSTEM,
            prompt,
            models: [candidate],
            maxTokens: isHeavyThinkingVisionModel(candidate) ? 20_000 : 8192,
            temperature: 0.1,
            timeoutMs: remaining,
            maxAttempts: 1,
            signal,
          }),
        )
      } catch (err) {
        if (err instanceof PointMapSmartGenerateError && err.code === 'UPSTREAM_TIMEOUT') {
          throw err
        }
        lastErrorCode = 'VISION_FAILED'
        continue
      }

      if (!visionRes?.text) {
        lastErrorCode = 'VISION_FAILED'
        continue
      }

      try {
        const plan = parseAndValidateSmartPointsVisionResult(visionRes.text, {
          sheetX: opts.sheet.sheetObj.x,
          sheetY: opts.sheet.sheetObj.y,
          sheetWidth: opts.sheet.sheetObj.w,
          sheetHeight: opts.sheet.sheetObj.h,
          includeLighting: opts.includeLighting,
          existingAreas,
          filterDeviceType: opts.filterDeviceType,
        })
        budget.assertRemaining()
        console.info('[point-map-smart-vision] ok', {
          modelId: visionRes.model.id,
          durationMs: Date.now() - budget.startedAt,
          roomsCount: plan.rooms.length,
          pointsCount: plan.placements.length,
          preservedExistingAreas: plan.preservedExistingAreas,
        })
        return {
          plan,
          modelId: visionRes.model.id,
          durationMs: Date.now() - budget.startedAt,
        }
      } catch (err) {
        if (err instanceof PointMapSmartGenerateError && err.code === 'UPSTREAM_TIMEOUT') {
          throw err
        }
        lastErrorCode =
          err instanceof PointMapSmartGenerateError && err.code ? err.code : 'VISION_INVALID_RESULT'
      }
    }

    // 严禁静默回退到硬编码 7 房模板：所有候选模型均未产出有效结果时明确报错
    console.warn('[point-map-smart-vision] 视觉布点失败', { code: lastErrorCode })
    throw new PointMapSmartGenerateError(SMART_POINTS_UNAVAILABLE_MESSAGE, 502, lastErrorCode)
  } catch (err) {
    if (err instanceof PointMapSmartGenerateError) throw err
    if (err instanceof Twin3dGenerateError) {
      throw new PointMapSmartGenerateError(err.message, err.status, err.code)
    }
    console.warn('[point-map-smart-vision] 视觉布点失败', { code: 'VISION_FAILED' })
    throw new PointMapSmartGenerateError(SMART_POINTS_UNAVAILABLE_MESSAGE, 502, 'VISION_FAILED')
  } finally {
    if (ownsBudget) budget.dispose()
  }
}

const lockGlobal = globalThis as typeof globalThis & {
  __fmkjSmartPointProjects?: Set<string>
}
const activeSmartPointProjects = (lockGlobal.__fmkjSmartPointProjects ??= new Set<string>())

export type SmartGenerateProjectPointsDeps = VisionSmartPointsDeps & {
  runVisionForSheet?: typeof runVisionSmartPointsForSheet
  totalTimeoutMs?: number
}

export type SmartGenerateProjectPointsResponse =
  | {
      status: 200
      body: {
        ok: true
        charged: number
        balanceAfter: number | null
        modelId: string
        durationMs: number
        addedPoints: number
        removedPoints: number
        addedAreas: number
        roomsCount: number
        preservedExistingAreas: boolean
        pointMap: StoredScene
        revision: string
        savedAt: string | null
        notes: string | null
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

/**
 * 服务端真视觉 AI 智能布点入口：
 * - 校验项目成员/可编辑/非归档 (403)、真实规范底图存在 (400)、视觉模型已配置 (503)、项目并发互斥 (409)；
 * - 按 `FLOORPLAN_SMART_POINTS_CREDITS`（默认 2，0 即免费）执行原子预扣，失败全额退还且仅退一次；
 * - 共用单一 280s 总墙钟预算调用云端视觉 AI（Gemini 4 Neon 主 + 通义千问 3.7 Plus 备）；
 * - 严格保留用户手画房间区域或写入真实识别房间多边形，落库并返回最新 `pointMap` 供前端推入撤销栈。
 */
export async function smartGenerateProjectPoints(opts: {
  projectId: string
  user: User
  sheetId?: string | null
  includeLighting?: boolean
  allowedDeviceTypes?: string[]
  filterDeviceType?: (deviceType: string) => boolean
  mediaAuthorization?: string
  deps?: SmartGenerateProjectPointsDeps
}): Promise<SmartGenerateProjectPointsResponse> {
  const payload = await getPayloadClient()
  const projectId = String(opts.projectId).trim()
  const userId = String(opts.user.id)
  const includeLighting = opts.includeLighting !== false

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

  const resolved = resolveSmartPointTargetSheets(rawProject.pointMap, opts.sheetId)
  if (!resolved.targets.length) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'FLOORPLAN_MISSING',
        error: '项目尚未上传真实户型图，请先上传户型图并完成规范复刻后再智能生成点位（本次未扣费）',
      },
    }
  }
  if (resolved.unstandardized.length) {
    return {
      status: 400,
      body: {
        ok: false,
        code: FLOORPLAN_NOT_STANDARDIZED_CODE,
        error: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
      },
    }
  }

  const getModelsFn =
    opts.deps?.getModels ??
    (async ({ userId: uid }: { userId: string }) => getVisionModels({ userId: uid }))
  let precheckedModels: VisionCapableModelEntry[] | undefined
  if (!opts.deps?.runVisionForSheet) {
    const foundModels = await getModelsFn({ userId })
    precheckedModels = foundModels
    if (!foundModels.length) {
      return {
        status: 503,
        body: {
          ok: false,
          code: 'VISION_UNAVAILABLE',
          error: '视觉识图模型暂不可用，请先在后台「AI 设置」配置识图模型密钥（本次未扣费）',
        },
      }
    }
  }

  if (activeSmartPointProjects.has(projectId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'SMART_POINTS_IN_PROGRESS',
        error: '当前项目正在进行 AI 视觉智能布点，请等待完成后再试',
      },
    }
  }
  activeSmartPointProjects.add(projectId)

  const cost = getFloorplanSmartPointsCost()
  const runVision = opts.deps?.runVisionForSheet ?? runVisionSmartPointsForSheet
  let enteredRun = false

  const executePipeline = async () => {
    enteredRun = true
    const totalTimeoutMs = opts.deps?.totalTimeoutMs ?? SMART_POINTS_TOTAL_TIMEOUT_MS
    const budget = createSmartPointsBudget(totalTimeoutMs)
    try {
      const sheetPlans: Array<{
        sheetId: string
        plan: ValidatedSmartPointsPlan
        modelId: string
      }> = []

      for (const target of resolved.targets) {
        const visionOut = await runVision({
          projectId: String(rawProject.id),
          projectName: rawProject.name,
          userId,
          sheet: target,
          boardDoc: resolved.boardDoc,
          includeLighting,
          allowedDeviceTypes: opts.allowedDeviceTypes,
          filterDeviceType: opts.filterDeviceType,
          mediaAuthorization: opts.mediaAuthorization,
          budget,
          models: precheckedModels,
          deps: opts.deps,
        })
        sheetPlans.push({
          sheetId: target.sheetId,
          plan: visionOut.plan,
          modelId: visionOut.modelId,
        })
      }

      budget.assertRemaining()

      const saved = await withProjectLock(payload, projectId, async (req) => {
        // 拿到等待式行锁后立即复查共享 280s 总预算，避免取锁等待穿透超时上限
        budget.assertRemaining()
        const latest = await payload.findByID({
          collection: 'projects',
          id: projectId,
          depth: 0,
          user: opts.user,
          overrideAccess: false,
          req,
          select: { pointMap: true },
        })
        budget.assertRemaining()
        const latestScene = normalizeScene(latest.pointMap as Partial<StoredScene> | null)
        let workingDoc = decodeScene(latestScene)
        let addedPoints = 0
        let removedPoints = 0
        let addedAreas = 0
        let roomsCount = 0
        let preservedExistingAreas = true
        const notesList: string[] = []

        for (const item of sheetPlans) {
          const applied = applyVisionSmartPlanToDoc(workingDoc, item.sheetId, item.plan)
          workingDoc = applied.doc
          addedPoints += applied.addedPoints
          removedPoints += applied.removedPoints
          addedAreas += applied.addedAreas
          roomsCount += item.plan.rooms.length
          if (!item.plan.preservedExistingAreas) preservedExistingAreas = false
          if (item.plan.notes) notesList.push(item.plan.notes)
        }

        const compacted = compactScene(
          encodeDoc(workingDoc),
          latestScene.files,
          latestScene.appState,
        )
        // 持久化写入前再次复查共享总预算，确保超时后绝不覆盖原点位
        budget.assertRemaining()
        const updated = await payload.update({
          collection: 'projects',
          id: projectId,
          data: { pointMap: compacted as never },
          user: opts.user,
          overrideAccess: false,
          depth: 0,
          req,
        })
        // 事务提交前最终复查：若写入本身跨越上限则抛错回滚事务并触发单次退款
        budget.assertRemaining()
        return {
          pointMap: compacted,
          revision: pointMapRevision(updated.pointMap),
          savedAt: typeof updated.updatedAt === 'string' ? updated.updatedAt : null,
          addedPoints,
          removedPoints,
          addedAreas,
          roomsCount,
          preservedExistingAreas,
          notes: notesList.length ? notesList.join('；').slice(0, 180) : null,
        }
      })

      return {
        modelId: sheetPlans[sheetPlans.length - 1]?.modelId ?? 'vision',
        durationMs: Date.now() - budget.startedAt,
        ...saved,
      }
    } finally {
      budget.dispose()
    }
  }

  try {
    if (cost > 0) {
      const { result, balance } = await withPrepaidAi(
        payload,
        {
          user: userId,
          delta: -cost,
          reason: `${FLOORPLAN_SMART_POINTS_REASON} · ${rawProject.name.slice(0, 40)}`,
        },
        executePipeline,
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
    }

    const result = await executePipeline()
    return {
      status: 200,
      body: {
        ok: true,
        charged: 0,
        balanceAfter: null,
        ...result,
      },
    }
  } catch (error) {
    const errStatus = (error as { status?: unknown } | null | undefined)?.status
    if (errStatus === 402 && !enteredRun && cost > 0) {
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
          error: `积分不足：AI 视觉智能布点需要 ${cost} 积分，当前可用余额 ${currentBalance} 积分`,
        },
      }
    }

    const status =
      typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600 ? errStatus : 500
    const code = error instanceof PointMapSmartGenerateError ? error.code : undefined
    const refundedCredits = enteredRun && cost > 0 ? cost : undefined
    const localMessage =
      code === 'VISION_UNAVAILABLE'
        ? '视觉识图模型暂不可用，请先检查 AI 设置'
        : code === 'IMAGE_ENCODE_FAILED'
          ? '户型图编码失败，请确认图纸格式清晰有效'
          : 'AI 视觉智能布点失败'

    return {
      status,
      body: {
        ok: false,
        code,
        error:
          smartPointsUpstreamMessage(code, refundedCredits) ??
          localMessage + smartPointsRefundSuffix(refundedCredits),
        ...(refundedCredits ? { refunded: true, refundedCredits } : {}),
      },
    }
  } finally {
    activeSmartPointProjects.delete(projectId)
  }
}
