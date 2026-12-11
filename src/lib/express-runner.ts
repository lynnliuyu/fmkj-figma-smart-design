import { randomUUID } from 'node:crypto'

import sharp from 'sharp'
import { APIError, type Payload, type PayloadRequest } from 'payload'

import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import type { autoGenerateSheetPoints } from '@/board/packs/smart-home/ops'
import { relId } from '@/lib/access'
import { getCatalog, resolveMediaUrl, type CatalogProduct } from '@/lib/cached-data'
import {
  buildExpressQuoteDraft,
  computeExpressCreditEstimate,
  expressSubsystemForDeviceType,
  extractExpressFloorplanSummary,
  isDeviceTypeInExpressSubsystems,
  resolveExpressPlanConfig,
  serializeExpressQuoteView,
  type ExpressPreset,
  type ExpressQuoteView,
  type ExpressRole,
  type ExpressSubsystem,
  type SerializableQuoteSource,
} from '@/lib/express-plan'
import { detectPlanBounds, fitIntoSheet } from '@/lib/floor-plan-crop'
import { readSheetBackdropMeta } from '@/lib/floorplan-backdrop'
import {
  getFloorplanStandardizeCost,
  standardizeProjectFloorplan,
  type StandardizeProjectResponse,
} from '@/lib/floorplan-standardize'
import { getPayloadClient } from '@/lib/payload'
import { canEditProject } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import {
  buildSheetElements,
  compactScene,
  normalizeScene,
  planAreaOf,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type PlanAreaShape,
  type SceneEl,
  type SheetSourceGeometry,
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
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
import { SHEET } from '@/lib/sheet-spec'
import type { User } from '@/payload-types'

export type ExpressStepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped'
export type ExpressStepName = 'standardize' | 'pointsAndQuote' | 'twin3d'

export type ExpressRunSteps = {
  standardize: ExpressStepStatus
  pointsAndQuote: ExpressStepStatus
  twin3d: ExpressStepStatus
}

export type PersistedExpressRun = {
  runId: string
  role: ExpressRole
  preset: ExpressPreset
  subsystems: ExpressSubsystem[]
  include3d: boolean
  status: 'running' | 'completed' | 'partial_failed' | 'failed'
  currentStep: ExpressStepName | 'done'
  steps: ExpressRunSteps
  quoteId: string | null
  pendingSelectionCount: number
  chargedCredits: number
  refundedCredits: number
  retryable: boolean
  failedStep: ExpressStepName | null
  error: string | null
  startedAt: string
  updatedAt: string
  completedAt: string | null
}

export type ExpressFloorplanAreaView = PlanAreaShape & {
  areaType: string
}

export type ExpressFloorplanPointView = {
  id: string
  type: string
  code: string | null
  subsystem: ExpressSubsystem | null
  rx: number
  ry: number
  room: string | null
}

export type ExpressRunSnapshot = {
  projectId: string
  projectName: string
  platform: string | null
  needSummary: string | null
  run: PersistedExpressRun | null
  floorplan: {
    hasSheet: boolean
    isStandardized: boolean
    sheetId: string | null
    sheetName: string | null
    previewImageUrl: string | null
    standardizedImageUrl: string | null
    areaCount: number
    pointCount: number
    countsBySubsystem: Record<ExpressSubsystem, number>
    areas: ExpressFloorplanAreaView[]
    points: ExpressFloorplanPointView[]
  }
  quote: ExpressQuoteView | null
  twin3d: EeveeProjectTwinPayload | null
  credits: {
    estimate: ReturnType<typeof computeExpressCreditEstimate>
    chargedCredits: number
    refundedCredits: number
    currentBalance: number | null
  }
}

export type ExpressRunnerDeps = {
  standardize?: typeof standardizeProjectFloorplan
  generateTwin3d?: typeof generateProjectTwin3d
  getCatalog?: () => Promise<CatalogProduct[]>
  /** 仅单测兼容注入；默认走真云端视觉 AI 识图布点（绝不回退假 7 房模板） */
  autoGeneratePoints?: typeof autoGenerateSheetPoints
  generateVisionPoints?: typeof runVisionSmartPointsForSheet
  assembleTwin3d?: typeof assembleProjectTwinPayload
}

export type ExpressImageInput =
  | { kind: 'buffer'; buffer: Buffer; mimeType: string; fileName?: string }
  | { kind: 'media'; mediaId: string }

export type StartExpressRunInput = {
  user: User
  projectName?: string
  role?: unknown
  preset?: unknown
  subsystems?: unknown
  include3d?: unknown
  platform?: unknown
  needAnswers?: unknown
  image: ExpressImageInput
  mediaAuthorization?: string
  deps?: ExpressRunnerDeps
}

export type ExpressRunResponse = {
  status: number
  body:
    | { ok: true; snapshot: ExpressRunSnapshot }
    | {
        ok: false
        code?: string
        error: string
        requiredCredits?: number
        currentBalance?: number
        snapshot?: ExpressRunSnapshot
      }
}

const MIME_FORMATS: Record<string, 'png' | 'jpeg' | 'webp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
}
const MAX_INPUT_PIXELS = 24_000_000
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

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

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
  if (
    candidate.refunded === true &&
    typeof candidate.refundedCredits === 'number' &&
    Number.isFinite(candidate.refundedCredits) &&
    candidate.refundedCredits > 0
  ) {
    return candidate.refundedCredits
  }
  return 0
}

function toAccessErrorResponse(error: unknown): ExpressRunResponse | null {
  if (error instanceof APIError && error.status >= 400 && error.status < 500) {
    return {
      status: error.status,
      body: { ok: false, error: error.message || '无权操作该项目' },
    }
  }
  return null
}

function inspectExpressFloorplanState(pointMap: unknown) {
  const inspected = inspectProjectFloorplan(pointMap)
  if (!inspected.hasSheet || !inspected.sheet) {
    return {
      inspected,
      isStandardized: false,
      previewImageUrl: null as string | null,
      standardizedImageUrl: null as string | null,
    }
  }
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null)
  const rawEl = scene.elements.find((e) => {
    if (!e || e.isDeleted || e.type !== 'image') return false
    const sid = str(e.customData?.sheetId) || e.id
    return sid === inspected.sheet?.id
  })
  const backdrop = readSheetBackdropMeta(rawEl?.customData, {
    url: inspected.sheet.imageUrl,
    mediaId: inspected.sheet.mediaId,
  })
  return {
    inspected,
    isStandardized: Boolean(backdrop.standardizedImageUrl),
    previewImageUrl: backdrop.standardizedImageUrl ?? inspected.sheet.imageUrl ?? null,
    standardizedImageUrl: backdrop.standardizedImageUrl,
  }
}

function extractExpressFloorplanGeometry(
  pointMap: unknown,
  sheetId: string | null,
): { areas: ExpressFloorplanAreaView[]; points: ExpressFloorplanPointView[] } {
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null)
  const sheets = sceneSheets(scene.elements, scene.files)
  const targetSheet =
    (sheetId ? sheets.find((s) => s.id === sheetId) : undefined) ??
    sheets.find((s) => s.url) ??
    sheets[0] ??
    null
  if (!targetSheet || targetSheet.width <= 0 || targetSheet.height <= 0) {
    return { areas: [], points: [] }
  }
  const areas = sceneAreas(scene.elements, sheets).filter(
    (a) => !a.sheetId || a.sheetId === targetSheet.id,
  )
  const areaNameById = new Map(areas.map((a) => [a.id, a.name]))
  const points = scenePoints(scene.elements, sheets, areas).filter(
    (p) => (!p.sheetId || p.sheetId === targetSheet.id) && p.rx != null && p.ry != null,
  )

  return {
    areas: areas.map((a) => ({
      ...planAreaOf(a, targetSheet),
      areaType: a.areaType,
    })),
    points: points.map((p) => ({
      id: p.id,
      type: p.deviceType,
      code: p.code ?? null,
      subsystem: expressSubsystemForDeviceType(p.deviceType),
      rx: p.rx!,
      ry: p.ry!,
      room: p.areaId ? (areaNameById.get(p.areaId) ?? null) : null,
    })),
  }
}

/** 从主户型图纸元素 `customData.expressRun` 读取持久化的流水线状态 */
export function readExpressRunMeta(pointMap: unknown): PersistedExpressRun | null {
  const elements = ((pointMap as { elements?: unknown[] } | null)?.elements ?? []) as SceneEl[]
  for (const el of elements) {
    if (!el || el.isDeleted || el.type !== 'image') continue
    const raw = el.customData?.expressRun
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const candidate = raw as Partial<PersistedExpressRun>
      if (typeof candidate.runId === 'string' && candidate.steps) {
        return candidate as PersistedExpressRun
      }
    }
  }
  return null
}

/** 将 `expressRun` 元数据写入目标主图纸的 `customData`（随 `compactScene` 持久保存） */
export function writeExpressRunMetaToScene(
  pointMap: unknown,
  meta: PersistedExpressRun,
): StoredScene {
  const norm = normalizeScene(pointMap as Partial<StoredScene> | null)
  let updated = false
  const nextElements = norm.elements.map((el) => {
    if (updated || !el || el.isDeleted || el.type !== 'image') return el
    const cd = (el.customData ?? {}) as Record<string, unknown>
    const isSheetEl =
      cd.kind === 'sheet' ||
      (!cd.kind &&
        typeof el.width === 'number' &&
        el.width >= 400 &&
        !cd.deviceType &&
        !cd.productId)
    if (!isSheetEl) return el
    updated = true
    return {
      ...el,
      customData: {
        ...cd,
        expressRun: meta,
      },
    }
  })
  return compactScene(nextElements, norm.files, norm.appState)
}

async function persistExpressRunMeta(
  payload: Payload,
  projectId: string,
  user: User,
  meta: PersistedExpressRun,
) {
  const latest = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      user,
      overrideAccess: false,
      select: { pointMap: true },
    })
    .catch(() => null)
  if (!latest) return
  const nextPointMap = writeExpressRunMetaToScene(latest.pointMap, meta)
  await payload.update({
    collection: 'projects',
    id: projectId,
    data: { pointMap: nextPointMap as never },
    user,
    overrideAccess: false,
    depth: 0,
  })
}

async function fetchUserBalance(payload: Payload, userId: string): Promise<number | null> {
  const doc = await payload
    .findByID({
      collection: 'users',
      id: userId,
      depth: 0,
      overrideAccess: true,
      select: { aiCredits: true, status: true },
    })
    .catch(() => null)
  const raw = (doc as { aiCredits?: unknown } | null)?.aiCredits
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null
}

async function refundCredits(payload: Payload, userId: string, amount: number, reason: string) {
  if (!(amount > 0)) return null
  const entry = await payload.create({
    collection: 'ai-credit-ledger',
    data: {
      user: userId,
      delta: amount,
      reason: `失败退款 · ${reason}`.slice(0, 120),
    },
    overrideAccess: true,
    depth: 0,
  })
  return (entry as { balanceAfter?: number | null }).balanceAfter ?? null
}

async function normalizeAndUploadFloorplan(opts: {
  payload: Payload
  projectName: string
  image: ExpressImageInput
  user: User
}): Promise<
  | {
      ok: true
      mediaId: string
      url: string
      sourceGeometry?: SheetSourceGeometry
    }
  | { ok: false; status: number; error: string }
> {
  if (opts.image.kind === 'media') {
    const media = await opts.payload
      .findByID({
        collection: 'media',
        id: opts.image.mediaId,
        depth: 0,
        user: opts.user,
        overrideAccess: false,
        select: { filename: true, url: true, width: true, height: true },
      })
      .catch(() => null)
    const url = media ? resolveMediaUrl(media as never) : null
    if (!media || !url) {
      return { ok: false, status: 400, error: '所选户型图片不可用或无访问权限，请重新上传' }
    }
    return { ok: true, mediaId: String(media.id), url }
  }

  const { buffer, mimeType } = opts.image
  if (!buffer.length) {
    return { ok: false, status: 400, error: '请先上传有效的户型图片文件' }
  }
  if (buffer.length > SHEET.maxUploadBytes) {
    return {
      ok: false,
      status: 413,
      error: `图片超过 ${Math.round(SHEET.maxUploadBytes / 1024 / 1024)}MB 限制`,
    }
  }
  if (!Object.hasOwn(MIME_FORMATS, mimeType)) {
    return { ok: false, status: 400, error: '只支持 PNG、JPG 或 WebP 格式的户型图片' }
  }

  let normalizedPng: Buffer
  let sourceGeometry: SheetSourceGeometry | undefined
  try {
    const oriented = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .autoOrient()
      .flatten({ background: '#ffffff' })
    const rawResult = await oriented.raw().toBuffer({ resolveWithObject: true })
    const sourceWidth = rawResult.info.width
    const sourceHeight = rawResult.info.height
    if (!sourceWidth || !sourceHeight) {
      return { ok: false, status: 400, error: '无法读取图片尺寸，请换一张清晰户型图' }
    }
    const bounds = detectPlanBounds({
      data: rawResult.data,
      width: sourceWidth,
      height: sourceHeight,
      channels: rawResult.info.channels,
    })
    const sw = SHEET.pixelWidth
    const sh = SHEET.pixelHeight
    const { target } = fitIntoSheet(bounds, sw, sh, 0.035)
    const width = Math.max(1, target.width)
    const height = Math.max(1, target.height)
    const left = Math.max(0, Math.floor((sw - width) / 2))
    const top = Math.max(0, Math.floor((sh - height) / 2))
    sourceGeometry = {
      sourceWidth,
      sourceHeight,
      contentBox: { x: left / sw, y: top / sh, width: width / sw, height: height / sh },
    }
    normalizedPng = await sharp(rawResult.data, {
      raw: {
        width: sourceWidth,
        height: sourceHeight,
        channels: rawResult.info.channels,
      },
    })
      .extract({ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height })
      .resize(width, height, { fit: 'fill' })
      .extend({
        left,
        top,
        right: Math.max(0, sw - left - width),
        bottom: Math.max(0, sh - top - height),
        background: '#ffffff',
      })
      .png()
      .toBuffer()
  } catch {
    return { ok: false, status: 400, error: '图片无法解析或像素过大，请重新上传 PNG/JPG 户型图' }
  }

  const media = await opts.payload.create({
    collection: 'media',
    data: { alt: `${opts.projectName} · 极速方案原始户型图` },
    file: {
      data: normalizedPng,
      mimetype: 'image/png',
      name: `express-${Date.now().toString(36)}.png`,
      size: normalizedPng.length,
    },
    overrideAccess: true,
    depth: 0,
  })
  const url = resolveMediaUrl(media as never)
  if (!url) {
    return { ok: false, status: 500, error: '户型图保存失败，请稍后重试' }
  }
  return { ok: true, mediaId: String(media.id), url, sourceGeometry }
}

/** 构造对外只读极速方案完整快照（含 2D 规范底图+点位统计、身份定制报价单与 3D 壳） */
export async function buildExpressRunSnapshot(opts: {
  payload: Payload
  project: Record<string, unknown>
  user: User
  deps?: ExpressRunnerDeps
}): Promise<ExpressRunSnapshot> {
  const projectId = String(opts.project.id)
  const { inspected, isStandardized, previewImageUrl, standardizedImageUrl } =
    inspectExpressFloorplanState(opts.project.pointMap)
  const meta = readExpressRunMeta(opts.project.pointMap)
  const role: ExpressRole = meta?.role ?? 'owner'
  const summary = extractExpressFloorplanSummary(opts.project.pointMap)

  let quoteDoc: SerializableQuoteSource | null = null
  if (meta?.quoteId) {
    quoteDoc = (await opts.payload
      .findByID({
        collection: 'quotes',
        id: meta.quoteId,
        depth: 0,
        user: opts.user,
        overrideAccess: false,
      })
      .catch(() => null)) as SerializableQuoteSource | null
  }
  if (!quoteDoc) {
    const foundQuotes = await opts.payload
      .find({
        collection: 'quotes',
        where: { project: { equals: projectId } },
        sort: '-updatedAt',
        limit: 1,
        depth: 0,
        user: opts.user,
        overrideAccess: false,
      })
      .catch(() => ({ docs: [] }))
    quoteDoc = (foundQuotes.docs[0] as SerializableQuoteSource | undefined) ?? null
  }

  let quote: ExpressQuoteView | null = null
  if (quoteDoc) {
    const getCatalogFn = opts.deps?.getCatalog ?? getCatalog
    const catalog = await getCatalogFn().catch(() => [] as CatalogProduct[])
    const catalogById = new Map(catalog.map((p) => [p.id, p]))
    quote = serializeExpressQuoteView({
      role,
      quote: quoteDoc,
      catalogById,
      pendingSelectionCount: meta?.pendingSelectionCount ?? 0,
    })
  }

  const assembleTwin = opts.deps?.assembleTwin3d ?? assembleProjectTwinPayload
  const rawTwin3d =
    opts.project.twin3d && typeof opts.project.twin3d === 'object'
      ? await assembleTwin({
          project: {
            id: projectId,
            name: String(opts.project.name || '极速方案'),
            pointMap: opts.project.pointMap,
            twin3d: opts.project.twin3d,
            defaultProducts: opts.project.defaultProducts,
          },
          redactForShare: true,
        }).catch(() => null)
      : null
  const twin3d =
    rawTwin3d && role === 'integrator'
      ? {
          ...rawTwin3d,
          points: Array.isArray(rawTwin3d.points)
            ? rawTwin3d.points.map((pt) => ({ ...pt, unitPrice: null }))
            : [],
        }
      : rawTwin3d

  const geometry = extractExpressFloorplanGeometry(
    opts.project.pointMap,
    inspected.sheet?.id ?? null,
  )
  const currentBalance = await fetchUserBalance(opts.payload, String(opts.user.id))
  const estimate = computeExpressCreditEstimate({
    include3d: Boolean(meta?.include3d),
    standardizeCost: getFloorplanStandardizeCost(),
    twin3dGenerateCost: getTwin3dGenerateCost(),
  })

  return {
    projectId,
    projectName: String(opts.project.name || '极速方案'),
    platform: str(opts.project.platform),
    needSummary: str(opts.project.needSummary),
    run: meta,
    floorplan: {
      hasSheet: inspected.hasSheet,
      isStandardized,
      sheetId: inspected.sheet?.id ?? null,
      sheetName: inspected.sheet?.name ?? null,
      previewImageUrl,
      standardizedImageUrl,
      areaCount: summary.areaCount || inspected.areaCount,
      pointCount: summary.pointCount || inspected.pointCount,
      countsBySubsystem: summary.countsBySubsystem,
      areas: geometry.areas,
      points: geometry.points,
    },
    quote,
    twin3d,
    credits: {
      estimate,
      chargedCredits: meta?.chargedCredits ?? 0,
      refundedCredits: meta?.refundedCredits ?? 0,
      currentBalance,
    },
  }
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
    const projectDoc = (await payload
      .findByID({
        collection: 'projects',
        id: projectId,
        depth: 0,
        user,
        overrideAccess: false,
      })
      .catch(() => null)) as Record<string, unknown> | null
    if (!projectDoc) return undefined
    return buildExpressRunSnapshot({ payload, project: projectDoc, user, deps: opts.deps })
  }

  let currentMeta: PersistedExpressRun = { ...meta, steps: { ...meta.steps } }
  const touch = async (patch: Partial<PersistedExpressRun>) => {
    currentMeta = {
      ...currentMeta,
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    await persistExpressRunMeta(payload, projectId, user, currentMeta)
  }

  const loadLatestProjectState = async () =>
    (await payload
      .findByID({
        collection: 'projects',
        id: projectId,
        depth: 0,
        user,
        overrideAccess: false,
        select: { pointMap: true, twin3d: true },
      })
      .catch(() => null)) as { pointMap?: unknown; twin3d?: unknown } | null

  try {
    // ───────── Step 1: 强制底图规范复刻 ─────────
    if (opts.startAt === 'standardize') {
      const latestForStd = await loadLatestProjectState()
      const alreadyStandardized =
        currentMeta.steps.standardize === 'completed' &&
        inspectExpressFloorplanState(latestForStd?.pointMap).isStandardized

      if (!alreadyStandardized) {
        await touch({
          status: 'running',
          currentStep: 'standardize',
          failedStep: null,
          error: null,
          retryable: false,
          steps: { ...currentMeta.steps, standardize: 'running' },
        })

        let stdRes: StandardizeProjectResponse
        try {
          stdRes = await standardizeFn({
            projectId,
            user,
            mediaAuthorization: opts.mediaAuthorization,
          })
        } catch (error) {
          stdRes = {
            status: 500,
            body: { ok: false, error: (error as Error).message || '底图规范复刻异常' },
          }
        }

        if (stdRes.status !== 200 || !stdRes.body.ok) {
          const stdRefunded = extractActualRefundedCredits(stdRes.body)
          const stdErr =
            (!stdRes.body.ok && stdRes.body.error) ||
            (stdRefunded > 0
              ? '底图规范复刻失败（已自动退还预扣积分）'
              : '底图规范复刻失败（本次未扣费）')
          await touch({
            status: 'failed',
            failedStep: 'standardize',
            retryable: true,
            error: stdErr,
            chargedCredits: currentMeta.chargedCredits + stdRefunded,
            refundedCredits: currentMeta.refundedCredits + stdRefunded,
            steps: { ...currentMeta.steps, standardize: 'failed' },
          })
          return {
            status: stdRes.status >= 400 ? stdRes.status : 500,
            body: {
              ok: false,
              code: !stdRes.body.ok && 'code' in stdRes.body ? stdRes.body.code : undefined,
              error: stdErr,
              snapshot: await loadSnapshot(),
            },
          }
        }

        currentMeta = {
          ...currentMeta,
          chargedCredits: currentMeta.chargedCredits + (stdRes.body.charged ?? standardizeCost),
          steps: { ...currentMeta.steps, standardize: 'completed' },
        }
      }
    }

    // ───────── Step 2: AI 点位生成（按所选子系统）+ 身份定制报价单 ─────────
    if (
      (opts.startAt === 'standardize' || opts.startAt === 'pointsAndQuote') &&
      currentMeta.steps.pointsAndQuote !== 'completed'
    ) {
      await touch({
        status: 'running',
        currentStep: 'pointsAndQuote',
        failedStep: null,
        error: null,
        retryable: false,
        steps: {
          ...currentMeta.steps,
          standardize: 'completed',
          pointsAndQuote: 'running',
        },
      })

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
        const { inspected, isStandardized } = inspectExpressFloorplanState(projectDoc.pointMap)
        if (!inspected.hasSheet || !isStandardized || !inspected.sheet) {
          throw new APIError('底图尚未完成规范复刻，禁止执行 AI 点位生成与报价', 400)
        }

        const normScene = normalizeScene(projectDoc.pointMap as Partial<StoredScene> | null)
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
          platform: plan.platform ?? projectDoc.platform ?? null,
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
            .delete({
              collection: 'quotes',
              id: createdQuoteId,
              overrideAccess: true,
              depth: 0,
            })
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
        return {
          status,
          body: {
            ok: false,
            code: status === 400 ? EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE : 'EXPRESS_STEP2_FAILED',
            error: currentMeta.error || '智能布点或生成报价失败',
            snapshot: await loadSnapshot(),
          },
        }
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
        await touch({
          status: 'running',
          currentStep: 'twin3d',
          failedStep: null,
          error: null,
          retryable: false,
          include3d: true,
          steps: { ...currentMeta.steps, twin3d: 'running' },
        })

        let twinRes: Awaited<ReturnType<typeof generateProjectTwin3d>>
        try {
          twinRes = await generateTwinFn({
            projectId,
            user,
            mediaAuthorization: opts.mediaAuthorization,
          })
        } catch (error) {
          twinRes = {
            status: 500,
            body: { ok: false, error: (error as Error).message || '3D 空间生成异常' },
          }
        }

        if (twinRes.status !== 200 || !twinRes.body.ok) {
          const twinRefunded = extractActualRefundedCredits(twinRes.body)
          const twinErr =
            (!twinRes.body.ok && twinRes.body.error) ||
            '3D 空间生成失败（已保留 2D 方案与报价，可随时重试补生 3D）'
          await touch({
            status: 'partial_failed',
            failedStep: 'twin3d',
            retryable: true,
            chargedCredits: currentMeta.chargedCredits + twinRefunded,
            refundedCredits: currentMeta.refundedCredits + twinRefunded,
            error: twinErr,
            steps: { ...currentMeta.steps, twin3d: 'failed' },
          })
          return {
            status: twinRes.status >= 400 ? twinRes.status : 500,
            body: {
              ok: false,
              code:
                !twinRes.body.ok && 'code' in twinRes.body
                  ? twinRes.body.code
                  : 'EXPRESS_STEP3_FAILED',
              error: currentMeta.error || twinErr,
              snapshot: await loadSnapshot(),
            },
          }
        }

        currentMeta = {
          ...currentMeta,
          chargedCredits: currentMeta.chargedCredits + (twinRes.body.charged ?? twin3dCost),
          steps: { ...currentMeta.steps, twin3d: 'completed' },
        }
      }
    } else {
      currentMeta = {
        ...currentMeta,
        steps: { ...currentMeta.steps, twin3d: 'skipped' },
      }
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
    if (!snapshot) {
      return {
        status: 500,
        body: { ok: false, error: '极速方案已完成但读取结果失败，请刷新页面查看' },
      }
    }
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
  if (expressUserLocks.has(userId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'USER_GENERATION_IN_PROGRESS',
        error: '你有极速方案正在生成中，请等待当前方案完成后再提交',
      },
    }
  }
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

    if (!plan.subsystems.length) {
      return {
        status: 400,
        body: { ok: false, error: '请至少勾选 1 个智能化子系统后再生成方案' },
      }
    }

    if (plan.include3d && getActiveTwin3dUsers()?.has(userId)) {
      return {
        status: 429,
        body: {
          ok: false,
          code: 'USER_GENERATION_IN_PROGRESS',
          error: '你有其他 3D 空间正在生成中，请稍后再试',
        },
      }
    }

    const estimate = computeExpressCreditEstimate({
      include3d: plan.include3d,
      standardizeCost: getFloorplanStandardizeCost(),
      twin3dGenerateCost: getTwin3dGenerateCost(),
    })
    const freshBalance = await fetchUserBalance(payload, userId)
    if (freshBalance === null || freshBalance < estimate.totalCost) {
      return {
        status: 402,
        body: {
          ok: false,
          code: 'INSUFFICIENT_CREDITS',
          error: `当前账户余额 ${freshBalance ?? 0} 积分，本次极速出方案需要 ${estimate.totalCost} 积分（本次未扣费）`,
          requiredCredits: estimate.totalCost,
          currentBalance: freshBalance ?? 0,
        },
      }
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
    if (!uploaded.ok) {
      return { status: uploaded.status, body: { ok: false, error: uploaded.error } }
    }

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
        ...(plan.platform ? { platform: plan.platform } : {}),
        ...(plan.needSummary ? { needSummary: plan.needSummary } : {}),
        pointMap: initialScene as never,
        displayProfile: plan.role === 'owner' ? 'owner' : 'construction',
      } as never,
      user: input.user,
      overrideAccess: false,
      depth: 0,
    })) as { id: string }

    const projectId = String(project.id)
    if (expressLocks.has(projectId)) {
      return { status: 409, body: { ok: false, error: '当前极速方案正在执行，请勿重复提交' } }
    }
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
  const project = (await payload
    .findByID({
      collection: 'projects',
      id: opts.projectId,
      depth: 0,
      user: opts.user,
      overrideAccess: false,
    })
    .catch(() => null)) as Record<string, unknown> | null

  if (!project) {
    return { status: 404, body: { ok: false, error: '未找到该项目或你无权查看' } }
  }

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
  const project = (await payload
    .findByID({
      collection: 'projects',
      id: opts.projectId,
      depth: 0,
      user: opts.user,
      overrideAccess: false,
    })
    .catch(() => null)) as Record<string, unknown> | null

  if (!project) {
    return { status: 404, body: { ok: false, error: '未找到该项目或你无权操作' } }
  }
  if (!canEditProject(project as never, opts.user.id)) {
    return { status: 403, body: { ok: false, error: READONLY_COLLAB_MESSAGE } }
  }
  if (project.status === 'archived') {
    return { status: 403, body: { ok: false, error: ARCHIVED_MESSAGE } }
  }

  const meta = readExpressRunMeta(project.pointMap)
  if (!meta) {
    return { status: 400, body: { ok: false, error: '该项目不是极速方案流水线项目' } }
  }

  const projectId = String(project.id)
  const userId = String(opts.user.id)
  if (expressLocks.has(projectId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'GENERATION_IN_PROGRESS',
        error: '该项目正在执行极速生成，请稍候',
      },
    }
  }
  if (expressUserLocks.has(userId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'USER_GENERATION_IN_PROGRESS',
        error: '你有其他极速方案正在生成中，请稍后再试',
      },
    }
  }

  // 在任何后续 await 前同步占位项目锁与用户锁，彻底消除并发 TOCTOU 窗口
  expressLocks.add(projectId)
  expressUserLocks.add(userId)
  try {
    const buildCurrentSnapshot = () =>
      buildExpressRunSnapshot({
        payload,
        project,
        user: opts.user,
        deps: opts.deps,
      })

    let startAt: ExpressStepName
    let include3d: boolean

    if (opts.action === 'generate3d') {
      const { inspected, isStandardized } = inspectExpressFloorplanState(project.pointMap)
      if (!inspected.hasSheet || !isStandardized) {
        return {
          status: 400,
          body: {
            ok: false,
            code: EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE,
            error: '底图尚未完成规范复刻，不能补生 3D 空间',
          },
        }
      }
      if (meta.steps.pointsAndQuote !== 'completed') {
        return {
          status: 400,
          body: {
            ok: false,
            code: 'EXPRESS_2D_NOT_COMPLETED',
            error: '请先完成 2D 点位布局与报价，再补生 3D 空间',
          },
        }
      }
      if (meta.steps.twin3d === 'completed' || hasPersistedTwin3dShell(project.twin3d)) {
        return {
          status: 409,
          body: {
            ok: false,
            code: 'TWIN3D_ALREADY_COMPLETED',
            error: '本项目已完成 3D 空间生成，无需重复生成或扣费',
            snapshot: await buildCurrentSnapshot(),
          },
        }
      }
      startAt = 'twin3d'
      include3d = true
    } else {
      // `retry` 明确只重试实际失败且在原方案勾选范围内的步骤；绝不为 2D-only 项目触发未勾选的 3D 或重跑已完成步骤
      const retryStep = resolveRetryStartStep(meta)
      if (!retryStep) {
        return {
          status: 409,
          body: {
            ok: false,
            code: 'NO_FAILED_STEP',
            error: '当前方案没有待重试的失败步骤；如 2D 方案需补充 3D 空间请使用「补生 3D」',
            snapshot: await buildCurrentSnapshot(),
          },
        }
      }
      startAt = retryStep
      include3d = meta.include3d
    }

    if (startAt === 'twin3d') {
      const { inspected, isStandardized } = inspectExpressFloorplanState(project.pointMap)
      if (!inspected.hasSheet || !isStandardized) {
        return {
          status: 400,
          body: {
            ok: false,
            code: EXPRESS_FLOORPLAN_NOT_STANDARDIZED_CODE,
            error: '底图尚未完成规范复刻，不能补生 3D 空间',
          },
        }
      }
      if (getActiveTwin3dUsers()?.has(userId)) {
        return {
          status: 429,
          body: {
            ok: false,
            code: 'USER_GENERATION_IN_PROGRESS',
            error: '你有其他 3D 空间正在生成中，请稍后再试',
          },
        }
      }
      const cost = getTwin3dGenerateCost()
      const bal = await fetchUserBalance(payload, userId)
      if (bal === null || bal < cost) {
        return {
          status: 402,
          body: {
            ok: false,
            code: 'INSUFFICIENT_CREDITS',
            error: `当前余额 ${bal ?? 0} 积分，补生 3D 空间需要 ${cost} 积分（本次未扣费）`,
            requiredCredits: cost,
            currentBalance: bal ?? 0,
          },
        }
      }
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
