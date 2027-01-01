import { randomUUID } from 'node:crypto'

import { APIError, type Payload, type PayloadRequest } from 'payload'

import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import {
  buildExpressQuoteDraft,
  computeExpressCreditEstimate,
  isDeviceTypeInExpressSubsystems,
  resolveExpressPlanConfig,
} from '@/lib/express-plan'
import {
  buildExpressRunSnapshot,
  creditsLowRes,
  failRes,
  fetchUserBalance,
  findProject,
  inspectExpressFloorplanState,
  normalizeAndUploadFloorplan,
  persistExpressRunMeta,
  readExpressRunMeta,
  refundCredits,
  toAccessErrorResponse,
  userGenBusy,
  writeExpressRunMetaToScene,
  type ExpressFloorplanAreaView,
  type ExpressFloorplanPointView,
  type ExpressImageInput,
  type ExpressRunnerDeps,
  type ExpressRunResponse,
  type ExpressRunSnapshot,
  type ExpressRunSteps,
  type ExpressStepName,
  type ExpressStepStatus,
  type PersistedExpressRun,
  type StartExpressRunInput,
} from '@/lib/express-snapshot'
import {
  getFloorplanStandardizeCost,
  standardizeProjectFloorplan,
  type StandardizeProjectResponse,
} from '@/lib/floorplan-standardize'
import { getPayloadClient } from '@/lib/payload'
import { canEditProject } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import { DEFAULT_PLATFORM } from '@/lib/projects'
import {
  buildSheetElements,
  compactScene,
  normalizeScene,
  type StoredScene,
} from '@/lib/point-scene'
import {
  applyVisionSmartPlanToDoc,
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  PointMapSmartGenerateError,
  SMART_POINTS_LIGHTING_TYPES,
  SMART_POINTS_NON_LIGHTING_TYPES,
  SMART_POINTS_UNAVAILABLE_MESSAGE,
} from '@/lib/point-map-smart-vision-core'
import {
  createSmartPointsBudget,
  resolveSmartPointTargetSheets,
  runVisionSmartPointsForSheet,
  SMART_POINTS_TOTAL_TIMEOUT_MS,
  type SmartPointsVisionBudget,
} from '@/lib/point-map-smart-vision'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'
import type { User } from '@/payload-types'

export {
  buildExpressRunSnapshot,
  readExpressRunMeta,
  writeExpressRunMetaToScene,
  type ExpressFloorplanAreaView,
  type ExpressFloorplanPointView,
  type ExpressImageInput,
  type ExpressRunnerDeps,
  type ExpressRunResponse,
  type ExpressRunSnapshot,
  type ExpressRunSteps,
  type ExpressStepName,
  type ExpressStepStatus,
  type PersistedExpressRun,
  type StartExpressRunInput,
}

const EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE = 'FLOORPLAN_NOT_STANDARDIZED'
const expressLocks = ((
  globalThis as typeof globalThis & { __fmkjExpressLocks?: Set<string> }
).__fmkjExpressLocks ??= new Set<string>())
const expressUserLocks = ((
  globalThis as typeof globalThis & { __fmkjExpressUserLocks?: Set<string> }
).__fmkjExpressUserLocks ??= new Set<string>())

const getActiveTwin3dUsers = () =>
  (globalThis as typeof globalThis & { __fmkjTwin3dGenerateUsers?: Set<string> })
    .__fmkjTwin3dGenerateUsers

function hasPersistedTwin3dShell(twin3d: unknown): boolean {
  return Boolean(
    twin3d &&
    typeof twin3d === 'object' &&
    !Array.isArray(twin3d) &&
    Object.keys(twin3d as Record<string, unknown>).length > 0,
  )
}

function resolveRetryStartStep(meta: PersistedExpressRun): ExpressStepName | null {
  if (meta.status === 'completed') return null
  if (meta.steps.standardize !== 'completed') return 'standardize'
  if (meta.steps.pointsAndQuote !== 'completed') return 'pointsAndQuote'
  if (meta.include3d && meta.steps.twin3d !== 'completed') return 'twin3d'
  return null
}

function extractActualRefundedCredits(body: unknown): number {
  if (!body || typeof body !== 'object') return 0
  const candidate = body as { refunded?: unknown; refundedCredits?: unknown }
  return candidate.refunded === true &&
    typeof candidate.refundedCredits === 'number' &&
    Number.isFinite(candidate.refundedCredits) &&
    candidate.refundedCredits > 0
    ? candidate.refundedCredits
    : 0
}

async function runPipelineFromStep(opts: {
  payload: Payload
  projectId: string
  user: User
  startAt: ExpressStepName
  plan: ReturnType<typeof resolveExpressPlanConfig>
  meta: PersistedExpressRun
  mediaAuthorization?: string
  deps?: ExpressRunnerDeps
}): Promise<ExpressRunResponse> {
  const { payload, projectId, user, plan, meta } = opts
  const userId = String(user.id)
  const standardizeFn = opts.deps?.standardize ?? standardizeProjectFloorplan
  const generateTwinFn = opts.deps?.generateTwin3d ?? generateProjectTwin3d
  const getCatalogFn = opts.deps?.getCatalog ?? getCatalog
  const customAutoGenFn = opts.deps?.autoGeneratePoints
  const generateVisionPointsFn = opts.deps?.generateVisionPoints ?? runVisionSmartPointsForSheet
  const standardizeCost = getFloorplanStandardizeCost()
  const twin3dCost = getTwin3dGenerateCost()

  const loadSnapshot = async () => {
    const projectDoc = await findProject(payload, projectId, user)
    return projectDoc
      ? buildExpressRunSnapshot({ payload, project: projectDoc, user, deps: opts.deps })
      : undefined
  }

  let currentMeta: PersistedExpressRun = { ...meta, steps: { ...meta.steps } }
  const touch = async (patch: Partial<PersistedExpressRun>) => {
    currentMeta = { ...currentMeta, ...patch, updatedAt: new Date().toISOString() }
    await persistExpressRunMeta(payload, projectId, user, currentMeta)
  }
  const touchRunning = (
    step: ExpressStepName,
    extraSteps?: Partial<ExpressRunSteps>,
    extra?: Partial<PersistedExpressRun>,
  ) =>
    touch({
      status: 'running',
      currentStep: step,
      failedStep: null,
      error: null,
      retryable: false,
      ...extra,
      steps: { ...currentMeta.steps, ...extraSteps, [step]: 'running' },
    })

  const loadLatestProjectState = () =>
    findProject(payload, projectId, user, { pointMap: true, twin3d: true }) as Promise<{
      pointMap?: unknown
      twin3d?: unknown
    } | null>

  type PaidSubstepResponse = {
    status: number
    body: { ok: true; charged?: number } | { ok: false; error?: string; code?: string }
  }
  const runPaidSubstep = async (cfg: {
    step: 'standardize' | 'twin3d'
    run: () => Promise<PaidSubstepResponse>
    catchMsg: string
    defaultCost: number
    failStatus: 'failed' | 'partial_failed'
    fallbackErr: (refunded: number) => string
    fallbackCode?: string
    runningExtra?: Partial<PersistedExpressRun>
  }): Promise<ExpressRunResponse | null> => {
    await touchRunning(cfg.step, undefined, cfg.runningExtra)

    let res: PaidSubstepResponse
    try {
      res = await cfg.run()
    } catch (error) {
      res = { status: 500, body: { ok: false, error: (error as Error).message || cfg.catchMsg } }
    }

    if (res.status !== 200 || !res.body.ok) {
      const refunded = extractActualRefundedCredits(res.body)
      const errMsg = (!res.body.ok && res.body.error) || cfg.fallbackErr(refunded)
      await touch({
        status: cfg.failStatus,
        failedStep: cfg.step,
        retryable: true,
        chargedCredits: currentMeta.chargedCredits + refunded,
        refundedCredits: currentMeta.refundedCredits + refunded,
        error: errMsg,
        steps: { ...currentMeta.steps, [cfg.step]: 'failed' },
      })
      const code =
        !res.body.ok && 'code' in res.body && res.body.code ? res.body.code : cfg.fallbackCode
      return failRes(res.status >= 400 ? res.status : 500, errMsg, {
        ...(code ? { code } : {}),
        snapshot: await loadSnapshot(),
      })
    }

    currentMeta = {
      ...currentMeta,
      chargedCredits: currentMeta.chargedCredits + (res.body.charged ?? cfg.defaultCost),
      steps: { ...currentMeta.steps, [cfg.step]: 'completed' },
    }
    return null
  }

  try {
    // ───────── Step 1: 强制底图规范复刻 ─────────
    if (opts.startAt === 'standardize') {
      const latestForStd = await loadLatestProjectState()
      const alreadyStandardized =
        currentMeta.steps.standardize === 'completed' &&
        inspectExpressFloorplanState(latestForStd?.pointMap).isStandardized

      if (!alreadyStandardized) {
        const failed = await runPaidSubstep({
          step: 'standardize',
          run: () =>
            standardizeFn({
              projectId,
              user,
              mediaAuthorization: opts.mediaAuthorization,
            }) as Promise<StandardizeProjectResponse>,
          catchMsg: '底图规范复刻异常',
          defaultCost: standardizeCost,
          failStatus: 'failed',
          fallbackErr: (refunded) =>
            refunded > 0
              ? '底图规范复刻失败（已自动退还预扣积分）'
              : '底图规范复刻失败（本次未扣费）',
        })
        if (failed) return failed
      }
    }

    // ───────── Step 2: AI 点位生成（按所选子系统）+ 身份定制报价单 ─────────
    if (
      (opts.startAt === 'standardize' || opts.startAt === 'pointsAndQuote') &&
      currentMeta.steps.pointsAndQuote !== 'completed'
    ) {
      await touchRunning('pointsAndQuote', { standardize: 'completed' })

      let step2Budget: SmartPointsVisionBudget | null = null
      let createdQuoteId: string | null = null
      let projectUpdatedWithoutTx = false
      let originalProjectSnapshot: {
        pointMap: unknown
        defaultProducts: unknown
        finalQuote: unknown
      } | null = null
      try {
        const projectDoc = (await payload.findByID({
          collection: 'projects',
          id: projectId,
          depth: 0,
          user,
          overrideAccess: false,
          select: {
            name: true,
            platform: true,
            pointMap: true,
            defaultProducts: true,
            finalQuote: true,
          },
        })) as {
          id: string
          name: string
          platform?: string | null
          pointMap?: unknown
          defaultProducts?: unknown
          finalQuote?: unknown
        }
        originalProjectSnapshot = {
          pointMap: projectDoc.pointMap,
          defaultProducts: projectDoc.defaultProducts,
          finalQuote: projectDoc.finalQuote ?? null,
        }
        const normScene = normalizeScene(projectDoc.pointMap as Partial<StoredScene> | null)
        const { inspected, isStandardized } = inspectExpressFloorplanState(
          projectDoc.pointMap,
          normScene,
        )
        if (!inspected.hasSheet || !isStandardized || !inspected.sheet) {
          throw new APIError('底图尚未完成规范复刻，禁止执行 AI 点位生成与报价', 400)
        }

        const boardDoc = decodeScene(normScene)
        const includeLighting = plan.subsystems.includes('lighting')
        const filterDeviceType = (dt: string) =>
          isDeviceTypeInExpressSubsystems(dt, plan.subsystems)

        let genResult: { doc: ReturnType<typeof decodeScene>; addedPoints: number }
        if (customAutoGenFn) {
          genResult = customAutoGenFn(boardDoc, {
            sheetId: inspected.sheet.id,
            includeLighting,
            filterDeviceType,
          })
        } else {
          const resolvedSheets = resolveSmartPointTargetSheets(
            projectDoc.pointMap,
            inspected.sheet.id,
          )
          const targetSheet = resolvedSheets.targets[0]
          if (!targetSheet || !targetSheet.standardized) {
            throw new APIError('底图尚未完成规范复刻，禁止执行 AI 点位生成与报价', 400)
          }
          const allowedDeviceTypes = (
            includeLighting
              ? [...SMART_POINTS_NON_LIGHTING_TYPES, ...SMART_POINTS_LIGHTING_TYPES]
              : [...SMART_POINTS_NON_LIGHTING_TYPES]
          ).filter(filterDeviceType)
          if (!allowedDeviceTypes.length) {
            throw new APIError('未能生成任何设备点位，请至少勾选 1 个智能化子系统后重试', 400)
          }
          step2Budget = createSmartPointsBudget(SMART_POINTS_TOTAL_TIMEOUT_MS)
          const visionOut = await generateVisionPointsFn({
            projectId,
            projectName: projectDoc.name,
            userId,
            sheet: targetSheet,
            boardDoc,
            includeLighting,
            annotationMode: DEFAULT_SMART_POINT_ANNOTATION_MODE,
            allowedDeviceTypes,
            filterDeviceType,
            mediaAuthorization: opts.mediaAuthorization,
            budget: step2Budget,
          })
          step2Budget.assertRemaining()
          genResult = applyVisionSmartPlanToDoc(boardDoc, targetSheet.sheetId, visionOut.plan)
        }
        if (!genResult.addedPoints) {
          throw new APIError('未能生成任何设备点位，请至少勾选 1 个智能化子系统后重试', 400)
        }

        const nextPointMapRaw = compactScene(
          encodeDoc(genResult.doc),
          normScene.files,
          normScene.appState,
        )
        const catalog = await getCatalogFn()
        step2Budget?.assertRemaining()
        const { draft, defaults } = buildExpressQuoteDraft({
          role: plan.role,
          projectName: projectDoc.name,
          pointMap: nextPointMapRaw,
          defaultProducts: projectDoc.defaultProducts,
          platform: plan.platform ?? projectDoc.platform ?? DEFAULT_PLATFORM,
          catalog,
          selectionTier: plan.selectionTier,
        })

        const persistStep2 = async (req?: Pick<PayloadRequest, 'transactionID'>) => {
          step2Budget?.assertRemaining()
          const createdQuote = (await payload.create({
            collection: 'quotes',
            data: {
              title: draft.title,
              project: projectId,
              status: 'draft',
              items: draft.items as never,
              fees: [],
              discount: 0,
              notes: draft.notes,
            },
            user,
            overrideAccess: false,
            depth: 0,
            ...(req ? { req } : {}),
          })) as { id: string }

          const quoteId = String(createdQuote.id)
          if (!req) createdQuoteId = quoteId
          // 创建草稿报价后立即复查总预算，超时则由事务回滚或无事务兜底删除草稿
          step2Budget?.assertRemaining()

          const nextMeta: PersistedExpressRun = {
            ...currentMeta,
            quoteId,
            pendingSelectionCount: draft.pendingSelectionCount,
            steps: { ...currentMeta.steps, pointsAndQuote: 'completed' },
            updatedAt: new Date().toISOString(),
          }
          const persistedPointMap = writeExpressRunMetaToScene(nextPointMapRaw, nextMeta)
          step2Budget?.assertRemaining()

          await payload.update({
            collection: 'projects',
            id: projectId,
            data: {
              pointMap: persistedPointMap as never,
              defaultProducts: defaults as never,
              finalQuote: quoteId,
            } as never,
            user,
            overrideAccess: false,
            depth: 0,
            ...(req ? { req } : {}),
          })
          if (!req) projectUpdatedWithoutTx = true
          // 事务提交前最终复查总预算，确保最后一步写超同样完整回滚
          step2Budget?.assertRemaining()
          return nextMeta
        }

        const hasTransaction = typeof payload.db?.beginTransaction === 'function'
        currentMeta = hasTransaction
          ? await withProjectLock(payload, projectId, (req) => persistStep2(req))
          : await persistStep2()
      } catch (error) {
        // 无事务/内存替身兜底：若草稿报价或项目在超时/失败前已落盘，立即撤回确保 0 残留
        if (projectUpdatedWithoutTx && originalProjectSnapshot) {
          await payload
            .update({
              collection: 'projects',
              id: projectId,
              data: {
                pointMap: originalProjectSnapshot.pointMap as never,
                defaultProducts: originalProjectSnapshot.defaultProducts as never,
                finalQuote: originalProjectSnapshot.finalQuote as never,
              } as never,
              user,
              overrideAccess: false,
              depth: 0,
            })
            .catch(() => undefined)
        }
        if (createdQuoteId && typeof payload.delete === 'function') {
          await payload
            .delete({ collection: 'quotes', id: createdQuoteId, overrideAccess: true, depth: 0 })
            .catch(() => undefined)
        }
        const accessErr = toAccessErrorResponse(error)
        if (accessErr) return accessErr
        const stepRefund =
          currentMeta.chargedCredits > currentMeta.refundedCredits ? standardizeCost : 0
        if (stepRefund > 0) {
          await refundCredits(payload, userId, stepRefund, '极速方案自动布点报价失败')
        }
        const safeStepErr =
          error instanceof PointMapSmartGenerateError
            ? SMART_POINTS_UNAVAILABLE_MESSAGE
            : error instanceof APIError
              ? error.message
              : '智能布点或生成报价失败'
        await touch({
          status: 'failed',
          failedStep: 'pointsAndQuote',
          retryable: true,
          refundedCredits: currentMeta.refundedCredits + stepRefund,
          error: safeStepErr + (stepRefund > 0 ? `（已自动退还 ${stepRefund} 积分）` : ''),
          steps: { ...currentMeta.steps, pointsAndQuote: 'failed' },
        })
        const status =
          error instanceof PointMapSmartGenerateError
            ? error.status
            : error instanceof APIError && error.status < 500
              ? error.status
              : 500
        return failRes(status, currentMeta.error || '智能布点或生成报价失败', {
          code: status === 400 ? EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE : 'EXPRESS_STEP2_FAILED',
          snapshot: await loadSnapshot(),
        })
      } finally {
        step2Budget?.dispose()
      }
    }

    // ───────── Step 3: 可选 3D 实景空间生成 ─────────
    if (plan.include3d || opts.startAt === 'twin3d') {
      const latestForTwin = await loadLatestProjectState()
      const alreadyHasTwin3d =
        currentMeta.steps.twin3d === 'completed' && hasPersistedTwin3dShell(latestForTwin?.twin3d)

      if (alreadyHasTwin3d) {
        currentMeta = {
          ...currentMeta,
          include3d: true,
          steps: { ...currentMeta.steps, twin3d: 'completed' },
        }
      } else {
        const failed = await runPaidSubstep({
          step: 'twin3d',
          run: () =>
            generateTwinFn({
              projectId,
              user,
              mediaAuthorization: opts.mediaAuthorization,
            }),
          catchMsg: '3D 空间生成异常',
          defaultCost: twin3dCost,
          failStatus: 'partial_failed',
          fallbackErr: () => '3D 空间生成失败（已保留 2D 方案与报价，可随时重试补生 3D）',
          fallbackCode: 'EXPRESS_STEP3_FAILED',
          runningExtra: { include3d: true },
        })
        if (failed) return failed
      }
    } else {
      currentMeta = { ...currentMeta, steps: { ...currentMeta.steps, twin3d: 'skipped' } }
    }

    await touch({
      status: 'completed',
      currentStep: 'done',
      failedStep: null,
      retryable: false,
      error: null,
      completedAt: new Date().toISOString(),
    })

    const snapshot = await loadSnapshot()
    if (!snapshot) return failRes(500, '极速方案已完成但读取结果失败，请刷新页面查看')
    return { status: 200, body: { ok: true, snapshot } }
  } catch (error) {
    const accessErr = toAccessErrorResponse(error)
    if (accessErr) return accessErr
    throw error
  }
}

/**
 * 网页极速全自动出方案全流程编排：
 * - 前置校验登录用户余额（选项 A：2D+报价默认 2 积分；叠加 3D 再加 `getTwin3dGenerateCost()`），不足返回 402（0 扣费、0 建空项目）；
 * - 自动建项目并保存规范裁切后的原始户型图；
 * - Step 1 强制调用 `standardizeProjectFloorplan`；
 * - Step 2 按所选子系统自动 AI 布点并按身份定制报价单（业主含公开参考价 + `hasJdLink`；集成商单价留空）；
 * - Step 3 仅当勾选 `include3d: true` 调用 `generateProjectTwin3d`。
 */
export async function createAndRunExpressPlan(
  input: StartExpressRunInput,
): Promise<ExpressRunResponse> {
  const userId = String(input.user.id)
  if (expressUserLocks.has(userId))
    return userGenBusy(409, '你有极速方案正在生成中，请等待当前方案完成后再提交')
  expressUserLocks.add(userId)
  let lockedProjectId: string | null = null

  try {
    const payload = await getPayloadClient()
    const plan = resolveExpressPlanConfig({
      role: input.role,
      preset: input.preset,
      subsystems: input.subsystems,
      include3d: input.include3d,
      platform: input.platform,
      needAnswers: input.needAnswers,
    })

    if (!plan.subsystems.length) return failRes(400, '请至少勾选 1 个智能化子系统后再生成方案')

    if (plan.include3d && getActiveTwin3dUsers()?.has(userId))
      return userGenBusy(429, '你有其他 3D 空间正在生成中，请稍后再试')

    const estimate = computeExpressCreditEstimate({
      include3d: plan.include3d,
      standardizeCost: getFloorplanStandardizeCost(),
      twin3dGenerateCost: getTwin3dGenerateCost(),
    })
    const freshBalance = await fetchUserBalance(payload, userId)
    if (freshBalance === null || freshBalance < estimate.totalCost) {
      return creditsLowRes(
        freshBalance,
        estimate.totalCost,
        `当前账户余额 ${freshBalance ?? 0} 积分，本次极速出方案需要 ${estimate.totalCost} 积分（本次未扣费）`,
      )
    }

    const rawName =
      typeof input.projectName === 'string' ? input.projectName.trim().slice(0, 80) : ''
    const projectName =
      rawName ||
      `${plan.role === 'owner' ? '极速智能家居方案' : '集成商极速方案'} · ${new Date().toLocaleDateString('zh-CN')}`

    const uploaded = await normalizeAndUploadFloorplan({
      payload,
      projectName,
      image: input.image,
      user: input.user,
    })
    if (!uploaded.ok) return failRes(uploaded.status, uploaded.error)

    const now = new Date().toISOString()
    const sheetId = `sh-${randomUUID().slice(0, 8)}`
    const fileId = `sheet-${uploaded.mediaId}`
    const initialMeta: PersistedExpressRun = {
      runId: randomUUID(),
      role: plan.role,
      preset: plan.preset,
      subsystems: plan.subsystems,
      include3d: plan.include3d,
      status: 'running',
      currentStep: 'standardize',
      steps: {
        standardize: 'running',
        pointsAndQuote: 'pending',
        twin3d: plan.include3d ? 'pending' : 'skipped',
      },
      quoteId: null,
      pendingSelectionCount: 0,
      chargedCredits: 0,
      refundedCredits: 0,
      retryable: false,
      failedStep: null,
      error: null,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
    }

    const sheetElements = buildSheetElements({
      index: 0,
      name: '一层平面图',
      fileId,
      mediaId: uploaded.mediaId,
      sheetId,
      sourceGeometry: uploaded.sourceGeometry,
      ...(uploaded.sceneWidth && uploaded.sceneHeight
        ? { width: uploaded.sceneWidth, height: uploaded.sceneHeight }
        : {}),
    })
    sheetElements[0] = {
      ...sheetElements[0]!,
      customData: {
        ...(sheetElements[0]!.customData ?? {}),
        originalImageUrl: uploaded.url,
        originalMediaId: uploaded.mediaId,
        activeBackdrop: 'original',
        expressRun: initialMeta,
      },
    }
    const initialScene = compactScene(sheetElements, {
      [fileId]: { id: fileId, dataURL: uploaded.url, mimeType: 'image/png' },
    })

    const project = (await payload.create({
      collection: 'projects',
      data: {
        name: projectName,
        status: 'active',
        owner: userId,
        platform: plan.platform ?? DEFAULT_PLATFORM,
        ...(plan.needSummary ? { needSummary: plan.needSummary } : {}),
        pointMap: initialScene as never,
        displayProfile: plan.role === 'owner' ? 'owner' : 'construction',
      } as never,
      user: input.user,
      overrideAccess: false,
      depth: 0,
    })) as { id: string }

    const projectId = String(project.id)
    if (expressLocks.has(projectId)) return failRes(409, '当前极速方案正在执行，请勿重复提交')
    lockedProjectId = projectId
    expressLocks.add(projectId)

    return await runPipelineFromStep({
      payload,
      projectId,
      user: input.user,
      startAt: 'standardize',
      plan,
      meta: initialMeta,
      mediaAuthorization: input.mediaAuthorization,
      deps: input.deps,
    })
  } catch (error) {
    const accessErr = toAccessErrorResponse(error)
    if (accessErr) return accessErr
    throw error
  } finally {
    if (lockedProjectId) expressLocks.delete(lockedProjectId)
    expressUserLocks.delete(userId)
  }
}

/** 只读查询某项目的极速方案进度与结果（严格校验成员归属权，刷新页面可续看） */
export async function getExpressRunByProject(opts: {
  projectId: string
  user: User
  deps?: ExpressRunnerDeps
}): Promise<ExpressRunResponse> {
  const payload = await getPayloadClient()
  const project = await findProject(payload, opts.projectId, opts.user)
  if (!project) return failRes(404, '未找到该项目或你无权查看')

  const snapshot = await buildExpressRunSnapshot({
    payload,
    project,
    user: opts.user,
    deps: opts.deps,
  })
  return { status: 200, body: { ok: true, snapshot } }
}

/** 对已存在的极速方案项目执行断点重试（`retry`）或结果页一键补生 3D（`generate3d`） */
export async function continueExpressRun(opts: {
  projectId: string
  user: User
  action: 'retry' | 'generate3d'
  mediaAuthorization?: string
  deps?: ExpressRunnerDeps
}): Promise<ExpressRunResponse> {
  const payload = await getPayloadClient()
  const project = await findProject(payload, opts.projectId, opts.user)
  if (!project) return failRes(404, '未找到该项目或你无权操作')
  if (!canEditProject(project as never, opts.user.id)) return failRes(403, READONLY_COLLAB_MESSAGE)
  if (project.status === 'archived') return failRes(403, ARCHIVED_MESSAGE)

  const meta = readExpressRunMeta(project.pointMap)
  if (!meta) return failRes(400, '该项目不是极速方案流水线项目')

  const projectId = String(project.id)
  const userId = String(opts.user.id)
  if (expressLocks.has(projectId)) {
    return failRes(409, '该项目正在执行极速生成，请稍候', { code: 'GENERATION_IN_PROGRESS' })
  }
  if (expressUserLocks.has(userId))
    return userGenBusy(409, '你有其他极速方案正在生成中，请稍后再试')

  // 在任何后续 await 前同步占位项目锁与用户锁，彻底消除并发 TOCTOU 窗口
  expressLocks.add(projectId)
  expressUserLocks.add(userId)
  try {
    const buildCurrentSnapshot = () =>
      buildExpressRunSnapshot({ payload, project, user: opts.user, deps: opts.deps })
    const notStandardizedRes = () => {
      const { inspected, isStandardized } = inspectExpressFloorplanState(project.pointMap)
      return !inspected.hasSheet || !isStandardized
        ? failRes(400, '底图尚未完成规范复刻，不能补生 3D 空间', {
            code: EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE,
          })
        : null
    }

    let startAt: ExpressStepName
    let include3d: boolean
    let floorplanVerified = false

    if (opts.action === 'generate3d') {
      const notStd = notStandardizedRes()
      if (notStd) return notStd
      floorplanVerified = true
      if (meta.steps.pointsAndQuote !== 'completed') {
        return failRes(400, '请先完成 2D 点位布局与报价，再补生 3D 空间', {
          code: 'EXPRESS_2D_NOT_COMPLETED',
        })
      }
      if (meta.steps.twin3d === 'completed' || hasPersistedTwin3dShell(project.twin3d)) {
        return failRes(409, '本项目已完成 3D 空间生成，无需重复生成或扣费', {
          code: 'TWIN3D_ALREADY_COMPLETED',
          snapshot: await buildCurrentSnapshot(),
        })
      }
      startAt = 'twin3d'
      include3d = true
    } else {
      // `retry` 明确只重试实际失败且在原方案勾选范围内的步骤；绝不为 2D-only 项目触发未勾选的 3D 或重跑已完成步骤
      const retryStep = resolveRetryStartStep(meta)
      if (!retryStep) {
        return failRes(
          409,
          '当前方案没有待重试的失败步骤；如 2D 方案需补充 3D 空间请使用「补生 3D」',
          { code: 'NO_FAILED_STEP', snapshot: await buildCurrentSnapshot() },
        )
      }
      startAt = retryStep
      include3d = meta.include3d
    }

    if (startAt === 'twin3d') {
      if (!floorplanVerified) {
        const notStd = notStandardizedRes()
        if (notStd) return notStd
      }
      if (getActiveTwin3dUsers()?.has(userId))
        return userGenBusy(429, '你有其他 3D 空间正在生成中，请稍后再试')
      const cost = getTwin3dGenerateCost()
      const bal = await fetchUserBalance(payload, userId)
      if (bal === null || bal < cost)
        return creditsLowRes(
          bal,
          cost,
          `当前余额 ${bal ?? 0} 积分，补生 3D 空间需要 ${cost} 积分（本次未扣费）`,
        )
    }

    const plan = resolveExpressPlanConfig({
      role: meta.role,
      preset: meta.preset,
      subsystems: meta.subsystems,
      include3d,
      platform: relId(project.platform) ?? (project.platform as string | null) ?? undefined,
    })

    return await runPipelineFromStep({
      payload,
      projectId,
      user: opts.user,
      startAt,
      plan,
      meta: { ...meta, include3d },
      mediaAuthorization: opts.mediaAuthorization,
      deps: opts.deps,
    })
  } finally {
    expressLocks.delete(projectId)
    expressUserLocks.delete(userId)
  }
}
