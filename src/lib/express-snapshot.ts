import sharp from 'sharp'
import { APIError, type Payload } from 'payload'

import type { autoGenerateSheetPoints } from '@/board/packs/smart-home/ops'
import { getCatalog, resolveMediaUrl, type CatalogProduct } from '@/lib/cached-data'
import {
  computeExpressCreditEstimate,
  expressSubsystemForDeviceType,
  extractExpressFloorplanSummary,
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
  type standardizeProjectFloorplan,
} from '@/lib/floorplan-standardize'
import {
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
import type { runVisionSmartPointsForSheet } from '@/lib/point-map-smart-vision'
import { sceneDimensionsFromPixels, SHEET } from '@/lib/sheet-spec'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import type { generateProjectTwin3d } from '@/lib/twin3d-generate'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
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

export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

type FailBodyExtra = Omit<Extract<ExpressRunResponse['body'], { ok: false }>, 'ok' | 'error'>
export const failRes = (
  status: number,
  error: string,
  extra?: FailBodyExtra,
): ExpressRunResponse => ({
  status,
  body: { ok: false, error, ...extra },
})
export const userGenBusy = (status: number, msg: string) =>
  failRes(status, msg, { code: 'USER_GENERATION_IN_PROGRESS' })
export const creditsLowRes = (balance: number | null, required: number, msg: string) =>
  failRes(402, msg, {
    code: 'INSUFFICIENT_CREDITS',
    requiredCredits: required,
    currentBalance: balance ?? 0,
  })

export const findProject = (
  payload: Payload,
  id: string,
  user: User,
  select?: Record<string, boolean>,
): Promise<Record<string, unknown> | null> =>
  payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      ...(select ? { select } : {}),
    })
    .catch(() => null) as Promise<Record<string, unknown> | null>

export function toAccessErrorResponse(error: unknown): ExpressRunResponse | null {
  return error instanceof APIError && error.status >= 400 && error.status < 500
    ? failRes(error.status, error.message || '无权操作该项目')
    : null
}

export function inspectExpressFloorplanState(
  pointMap: unknown,
  preNorm?: ReturnType<typeof normalizeScene>,
) {
  const scene = preNorm ?? normalizeScene(pointMap as Partial<StoredScene> | null)
  const inspected = inspectProjectFloorplan(pointMap, scene)
  if (!inspected.hasSheet || !inspected.sheet) {
    return {
      inspected,
      isStandardized: false,
      previewImageUrl: null as string | null,
      standardizedImageUrl: null as string | null,
    }
  }
  const rawEl = scene.elements.find((e) => {
    if (!e || e.isDeleted || e.type !== 'image') return false
    return (str(e.customData?.sheetId) || e.id) === inspected.sheet?.id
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
  scene: ReturnType<typeof normalizeScene>,
  sheetId: string | null,
): { areas: ExpressFloorplanAreaView[]; points: ExpressFloorplanPointView[] } {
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
    areas: areas.map((a) => ({ ...planAreaOf(a, targetSheet), areaType: a.areaType })),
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
    return { ...el, customData: { ...cd, expressRun: meta } }
  })
  return compactScene(nextElements, norm.files, norm.appState)
}

export async function persistExpressRunMeta(
  payload: Payload,
  projectId: string,
  user: User,
  meta: PersistedExpressRun,
) {
  const latest = await findProject(payload, projectId, user, { pointMap: true })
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

export async function fetchUserBalance(payload: Payload, userId: string): Promise<number | null> {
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

export async function refundCredits(
  payload: Payload,
  userId: string,
  amount: number,
  reason: string,
) {
  if (!(amount > 0)) return null
  const entry = await payload.create({
    collection: 'ai-credit-ledger',
    data: { user: userId, delta: amount, reason: `失败退款 · ${reason}`.slice(0, 120) },
    overrideAccess: true,
    depth: 0,
  })
  return (entry as { balanceAfter?: number | null }).balanceAfter ?? null
}

export async function normalizeAndUploadFloorplan(opts: {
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
      sceneWidth?: number
      sceneHeight?: number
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
    const mw = typeof (media as { width?: unknown }).width === 'number' ? media.width : null
    const mh = typeof (media as { height?: unknown }).height === 'number' ? media.height : null
    const dims = mw && mh && mw > 0 && mh > 0 ? sceneDimensionsFromPixels(mw, mh) : null
    return {
      ok: true,
      mediaId: String(media.id),
      url,
      ...(dims ? { sceneWidth: dims.w, sceneHeight: dims.h } : {}),
    }
  }

  const { buffer, mimeType } = opts.image
  if (!buffer.length) return { ok: false, status: 400, error: '请先上传有效的户型图片文件' }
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
    const rawResult = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true })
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
      raw: { width: sourceWidth, height: sourceHeight, channels: rawResult.info.channels },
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
  if (!url) return { ok: false, status: 500, error: '户型图保存失败，请稍后重试' }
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
  const normScene = normalizeScene(opts.project.pointMap as Partial<StoredScene> | null)
  const { inspected, isStandardized, previewImageUrl, standardizedImageUrl } =
    inspectExpressFloorplanState(opts.project.pointMap, normScene)
  const meta = readExpressRunMeta(opts.project.pointMap)
  const role: ExpressRole = meta?.role ?? 'owner'
  const summary = extractExpressFloorplanSummary(normScene)
  const geometry = extractExpressFloorplanGeometry(normScene, inspected.sheet?.id ?? null)

  const loadQuoteView = async (): Promise<ExpressQuoteView | null> => {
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
    if (!quoteDoc) return null
    const getCatalogFn = opts.deps?.getCatalog ?? getCatalog
    const catalog = await getCatalogFn().catch(() => [] as CatalogProduct[])
    return serializeExpressQuoteView({
      role,
      quote: quoteDoc,
      catalogById: new Map(catalog.map((p) => [p.id, p])),
      pendingSelectionCount: meta?.pendingSelectionCount ?? 0,
    })
  }

  const assembleTwin = opts.deps?.assembleTwin3d ?? assembleProjectTwinPayload
  const [quote, rawTwin3d, currentBalance] = await Promise.all([
    loadQuoteView(),
    opts.project.twin3d && typeof opts.project.twin3d === 'object'
      ? assembleTwin({
          project: {
            id: projectId,
            name: String(opts.project.name || '极速方案'),
            pointMap: opts.project.pointMap,
            twin3d: opts.project.twin3d,
            defaultProducts: opts.project.defaultProducts,
          },
          redactForShare: true,
        }).catch(() => null)
      : Promise.resolve(null),
    fetchUserBalance(opts.payload, String(opts.user.id)),
  ])

  const twin3d =
    rawTwin3d && role === 'integrator'
      ? {
          ...rawTwin3d,
          points: Array.isArray(rawTwin3d.points)
            ? rawTwin3d.points.map((pt) => ({ ...pt, unitPrice: null }))
            : [],
        }
      : rawTwin3d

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
