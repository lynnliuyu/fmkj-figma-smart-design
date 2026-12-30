import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'

import { after } from 'next/server'
import sharp from 'sharp'

import {
  isLightType,
  type DetectedCadArea,
  type DetectedCadSummary,
} from '@/lib/cad-point-detector'
import {
  buildVisionDetection,
  isSwitchFamily,
  normalizeVisionAnalysis,
} from '@/lib/cad-point-fusion'
import { parseDxfAndRenderFloorPlan } from '@/lib/dxf-point-extractor'
import { normalizeFloorPlan } from '@/lib/floor-plan-normalize'
import { getWorkspaceAiModels } from '@/lib/ai-models-cache'
import { isBusinessRejection, reserveAiUsage, type SettleAiUsage } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { SHEET } from '@/lib/sheet-spec'
import { recordUploadDiagnostic } from '@/lib/usage-diagnostics'

import { UsageLedger } from './billing'
import type { VisionCapableModelEntry } from './channels'
import {
  callVision,
  encodeImageForVision,
  DRAWING_TYPE_RULE,
  normalizeDrawingType,
  extractJson,
  isHeavyThinkingVisionModel,
  loadImageBuffer,
  rankVisionModels,
  rememberImageBuffer,
} from './vision'

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

export type UploadImageKind = 'floor-plan' | 'quote-document' | 'photo' | 'rendering' | 'other'
export const IMAGE_KIND_LABEL: Record<UploadImageKind, string> = {
  'floor-plan': '户型/点位图纸',
  'quote-document': '报价单/清单截图',
  photo: '实景照片',
  rendering: '效果图',
  other: '其他图片',
}

export type VisionRecognitionMeta = {
  status: 'pending' | 'done' | 'failed' | 'unavailable' | 'skipped'
  model?: string
  drawingType?: string
  legend?: string[]
  annotatedCounts?: Record<string, number>
  socketCount?: number
  summary?: string
  issues?: string[]
  caption?: string
  brief?: string
  error?: string
  durationMs?: number
  profile?: RecognitionProfile
}

export type DetectedPointItem = { type: string; x: number; y: number; room?: string }
export type CachedDetectedBundle = {
  points: DetectedPointItem[]
  switchPoints: DetectedPointItem[]
  lightPoints: DetectedPointItem[]
  areas: DetectedCadArea[]
  summary?: DetectedCadSummary
  imageKind?: UploadImageKind
  vision?: VisionRecognitionMeta
  profile?: RecognitionProfile
}

const DETECTED_CACHE_FILE = '/tmp/fmkj-ai-detected-points-v2.json'
// Upload, status and chat can be bundled as separate route modules in the same Node process.
const recognition = globalThis as typeof globalThis & {
  __fmkjDetectedBundles?: Map<string, CachedDetectedBundle>
  __fmkjRecognitionJobs?: Map<string, Promise<CachedDetectedBundle>>
  __fmkjDetectedCacheReady?: Promise<void>
  __fmkjDetectedCacheWrite?: Promise<void>
}
const detectedMemoryCache = (recognition.__fmkjDetectedBundles ??= new Map())
const visionJobs = (recognition.__fmkjRecognitionJobs ??= new Map())

function toBundle(raw: unknown): CachedDetectedBundle | null {
  if (!raw) return null
  const b: Partial<CachedDetectedBundle> = Array.isArray(raw)
    ? { points: raw as DetectedPointItem[] }
    : (raw as Partial<CachedDetectedBundle>)
  if (typeof b !== 'object' || !Array.isArray(b.points)) return null
  return {
    points: b.points,
    switchPoints: Array.isArray(b.switchPoints)
      ? b.switchPoints
      : b.points.filter((p) => isSwitchFamily(String(p.type))),
    lightPoints: Array.isArray(b.lightPoints)
      ? b.lightPoints
      : b.points.filter((p) => !isSwitchFamily(String(p.type))),
    areas: Array.isArray(b.areas) ? b.areas : [],
    summary: b.summary,
    imageKind: b.imageKind,
    vision: b.vision,
    profile: b.profile,
  }
}

const MAX_DETECTED_ENTRIES = 300

function cacheDetected(key: string, bundle: CachedDetectedBundle) {
  detectedMemoryCache.delete(key)
  detectedMemoryCache.set(key, bundle)
  if (detectedMemoryCache.size > MAX_DETECTED_ENTRIES)
    detectedMemoryCache.delete(detectedMemoryCache.keys().next().value!)
}

const loadDetectedCache = () =>
  (recognition.__fmkjDetectedCacheReady ??= readFile(DETECTED_CACHE_FILE, 'utf8')
    .then((data) => {
      for (const [key, raw] of Object.entries(JSON.parse(data) as Record<string, unknown>)) {
        const bundle = toBundle(raw)
        if (bundle) cacheDetected(key, bundle)
      }
    })
    .catch(() => undefined))

function saveDetectedBundle(mediaId: string, url: string, bundle: CachedDetectedBundle) {
  const job = (recognition.__fmkjDetectedCacheWrite ?? Promise.resolve()).then(async () => {
    await loadDetectedCache()
    if (mediaId) cacheDetected(mediaId, bundle)
    if (url) cacheDetected(url, bundle)
    const temp = DETECTED_CACHE_FILE + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, JSON.stringify(Object.fromEntries(detectedMemoryCache)), {
        mode: 0o600,
        flag: 'wx',
      })
      await rename(temp, DETECTED_CACHE_FILE)
    } catch {
      await unlink(temp).catch(() => undefined)
    }
  })
  recognition.__fmkjDetectedCacheWrite = job
  return job
}

export async function getCachedDetectedBundle(
  mediaId?: string | null,
  url?: string | null,
): Promise<CachedDetectedBundle | null> {
  await (recognition.__fmkjDetectedCacheWrite ?? loadDetectedCache())
  for (const key of [mediaId, url]) {
    const hit = key && detectedMemoryCache.get(key)
    if (!key || !hit) continue
    cacheDetected(key, hit)
    return hit
  }
  return null
}

/** 识别进度：视觉识别任务进行中返回 pending */
export async function getRecognitionStatus(mediaId?: string | null, url?: string | null) {
  const bundle = await getCachedDetectedBundle(mediaId, url)
  const pending = Boolean((mediaId && visionJobs.has(mediaId)) || (url && visionJobs.has(url)))
  return {
    status: pending ? 'pending' : (bundle?.vision?.status ?? (bundle ? 'done' : 'unknown')),
    bundle,
  }
}

/** 等待视觉识别完成（最多 timeoutMs），返回最新识别结果 */
export async function awaitRecognition(
  mediaId?: string | null,
  url?: string | null,
  timeoutMs = 150_000,
): Promise<CachedDetectedBundle | null> {
  const job = (mediaId && visionJobs.get(mediaId)) || (url && visionJobs.get(url)) || null
  if (job) {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        job,
        new Promise((resolve) => {
          timer = setTimeout(resolve, timeoutMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  return getCachedDetectedBundle(mediaId, url)
}

/* ---------------- 图片分类（带图任务第一步就交给视觉模型判断） ---------------- */

const KIND_VALUES: UploadImageKind[] = [
  'floor-plan',
  'quote-document',
  'photo',
  'rendering',
  'other',
]

function normalizeKind(raw: unknown): UploadImageKind | null {
  if (typeof raw !== 'string') return null
  const s = raw.toLowerCase()
  for (const k of KIND_VALUES) if (s.includes(k)) return k
  if (/户型|平面|cad|图纸|点位|水电|彩平/.test(s)) return 'floor-plan'
  if (/报价|清单|表格|合同|quote|document/.test(s)) return 'quote-document'
  if (/效果图|渲染|render/.test(s)) return 'rendering'
  if (/照片|实景|实拍|photo/.test(s)) return 'photo'
  return null
}

/** 视觉模型不可用时，以白底或灰阶纸面与深色线条的组合识别图纸。 */
export async function heuristicKind(buf: Buffer): Promise<UploadImageKind> {
  const { data, info } = await sharp(buf, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(160, 160, { fit: 'inside' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  let white = 0
  let paper = 0
  let neutral = 0
  let ink = 0
  const total = info.width * info.height
  for (let i = 0; i < data.length; i += info.channels) {
    const min = Math.min(data[i], data[i + 1], data[i + 2])
    const max = Math.max(data[i], data[i + 1], data[i + 2])
    if (min > 232) white++
    if (max - min > 14) continue
    neutral++
    if (min >= 210) paper++
    if (max <= 75) ink++
  }
  const grayscalePlan = neutral >= 0.9 * total && paper >= 0.25 * total && ink >= 0.04 * total
  return white >= 0.45 * total || grayscalePlan ? 'floor-plan' : 'photo'
}

const IMAGE_KIND_RULE =
  '先判断图片 kind：floor-plan=户型图/平面图/CAD图纸/点位图/水电图/彩平图；quote-document=报价单/设备清单/合同表格截图；photo=实拍照片；rendering=效果图；other=其他。非图纸只返回 kind 与 brief。图纸再按以下规则识别。'

const FLOORPLAN_SYSTEM =
  '你是资深的全屋智能与建筑电气审图工程师，只陈述图中能确认的内容，看不清的不要编造。严格按要求只输出 JSON。'

export type RecognitionProfile = 'devices' | 'smart'

/** 识别提示词按需求分档：提示词就是 skill 的可执行版本。 */
const PROFILE_EXTRA: Record<RecognitionProfile, string[]> = {
  devices: [],
  smart: [
    '6. 智能设备布点：图中已画的按图识别；图中没有的按全屋智能常规规范补充建议点位——AP ap-node（客厅/过道吸顶 1~2 个）、摄像头 camera（入户/客厅/庭院墙角）、智能屏 touch-panel（玄关/客厅）、人体传感器 motion-sensor（过道/卫生间）、门磁 contact-sensor（入户门/窗）、水浸 water-sensor（厨房/卫生间）、烟感 smoke-sensor（厨房/卧室）、窗帘 curtain-track（有窗帘的窗）、网关 gateway（弱电箱/客厅）、风管机温控 vrf-controller（空调位）。',
    '补充的建议点位也要给 room 与坐标，并在 issues 里说明哪些是图纸原有、哪些是按规范补充。',
  ],
}

const CORE_PLAN_TYPES = new Set([
  'smart-lock',
  'touch-panel',
  'gateway',
  'ap-node',
  'curtain-track',
  'camera',
  'motion-sensor',
  'contact-sensor',
  'water-sensor',
  'smoke-sensor',
])
const POINT_RULES = [
  'pure_floor_plan / furniture_plan：按房间功能和家具位置建议智能门锁、中控屏、网关、AP、窗帘和安防传感器，禁止输出开关、插座和灯具。',
  'switch_plan：根据引线末端与标识逐个定位开关，按单开/双开/三开/四开分别用 switch-1/2/3/4 表示，只写能确认的极数；在合适位置补充 touch-panel / gateway。插座只计 socketCount。',
  'lighting_plan：逐房间对照图例识别 ceiling-light、pendant-light、downlight、spotlight、light-strip、wall-light，纳入阳台与平面边缘；图例符号、家具、标高和尺寸线本身不是灯。',
  'mixed_cad：按图分别识别开关与灯具，插座只计数量。低分辨率无法辨认的点位写进 issues。',
  '坐标用整图 0~1（左上角为原点），每个点给 room。用 issues 区分原有点位与建议点位。',
]

const SCAN_JSON =
  '只返回 JSON：{"kind":"floor-plan","brief":"120字内概述图纸用途、主要空间与可确认的信息","drawingType":"pure_floor_plan|furniture_plan|switch_plan|lighting_plan|mixed_cad","legend":[],"annotatedCounts":{},"socketCount":0,"points":[{"type":"downlight","x":0.512,"y":0.341,"room":"Kitchen"}],"areas":[{"name":"Kitchen","type":"kitchen","rect":[0.6,0.1,0.3,0.3]}],"summary":"50字内概括","issues":[]}。'

export function normalizeDrawingAnalysis(raw: unknown) {
  const analysis = normalizeVisionAnalysis(raw)
  const drawingType = normalizeDrawingType(analysis?.drawingType)
  if (!analysis || !drawingType) return null
  const allowed = (type: string) => {
    if (drawingType === 'pure_floor_plan' || drawingType === 'furniture_plan')
      return CORE_PLAN_TYPES.has(type)
    if (drawingType === 'switch_plan')
      return /^switch-[1-4]$/.test(type) || type === 'touch-panel' || type === 'gateway'
    if (drawingType === 'lighting_plan') return isLightType(type)
    return true
  }
  return {
    ...analysis,
    drawingType,
    points: analysis.points.filter(({ type }) => allowed(type)),
    annotatedCounts: Object.fromEntries(
      Object.entries(analysis.annotatedCounts).filter(([type]) => allowed(type)),
    ),
    socketCount:
      drawingType === 'switch_plan' || drawingType === 'mixed_cad'
        ? analysis.socketCount
        : undefined,
  }
}

const shortModelName = (m: VisionCapableModelEntry) =>
  m.name.replace(/（[^）]*）|\([^)]*\)/g, '').trim() || m.name

function emptyBundle(
  imageKind: UploadImageKind,
  vision: VisionRecognitionMeta,
): CachedDetectedBundle {
  return { points: [], switchPoints: [], lightPoints: [], areas: [], imageKind, vision }
}

export const VISION_UNAVAILABLE = '图纸视觉识别暂不可用，请稍后重试或仅添加底图。'
const VISION_FAILED = '图纸视觉识别失败，请稍后重试或仅添加底图。'

async function recognizeImage(args: {
  png: Buffer
  models: VisionCapableModelEntry[]
  profile: RecognitionProfile
  classify?: boolean
  timeoutMs?: number
  hardCapMs?: number
  signal?: AbortSignal
  recordUsage?: Parameters<typeof callVision>[0]['recordUsage']
}): Promise<CachedDetectedBundle> {
  if (!args.models.length)
    return emptyBundle('floor-plan', { status: 'unavailable', error: VISION_UNAVAILABLE })
  const t0 = Date.now()
  const fullImage = await encodeImageForVision(args.png, {
    maxSide: args.classify ? 2048 : 2400,
    quality: args.classify ? 84 : 88,
  }).catch(() => null)
  const response = await callVision({
    images: fullImage ? [fullImage] : [],
    system: FLOORPLAN_SYSTEM,
    models: args.models,
    maxTokens: args.models.some(isHeavyThinkingVisionModel) ? 24_000 : 6000,
    timeoutMs: args.timeoutMs ?? 150_000,
    hardCapMs: args.hardCapMs,
    maxAttempts: 1,
    signal: args.signal,
    recordUsage: args.recordUsage,
    prompt: [
      args.classify ? IMAGE_KIND_RULE : '这张上传图片是户型/点位图纸，kind 返回 floor-plan。',
      DRAWING_TYPE_RULE,
      ...PROFILE_EXTRA[args.profile],
      ...POINT_RULES,
      SCAN_JSON,
    ].join('\n'),
  })
  const raw = extractJson<{ kind?: unknown; brief?: unknown; points?: unknown }>(response?.text)
  const kind = args.classify ? normalizeKind(raw?.kind) : 'floor-plan'
  if (!response) return emptyBundle('floor-plan', { status: 'failed', error: VISION_FAILED })

  const model = shortModelName(response.model)
  const durationMs = Date.now() - t0
  if (kind && kind !== 'floor-plan') {
    const brief = typeof raw?.brief === 'string' ? raw.brief.trim().slice(0, 320) : undefined
    return emptyBundle(kind, { status: 'skipped', model, brief, durationMs })
  }
  const analysis = Array.isArray(raw?.points) ? normalizeDrawingAnalysis(raw) : null
  if (!analysis) return emptyBundle('floor-plan', { status: 'failed', error: VISION_FAILED })
  return {
    ...buildVisionDetection(analysis, model),
    imageKind: 'floor-plan',
    profile: args.profile,
    vision: {
      status: 'done',
      model,
      profile: args.profile,
      drawingType: analysis.drawingType,
      legend: analysis.legend,
      annotatedCounts: analysis.annotatedCounts,
      socketCount: analysis.socketCount,
      summary: analysis.summary,
      brief: analysis.brief,
      issues: analysis.issues,
      durationMs,
    },
  }
}

function startRecognitionJob(
  args: Parameters<typeof recognizeImage>[0] & {
    mediaId: string
    url: string
    fileName: string
    settleUsage: () => Promise<void>
  },
) {
  const job = recognizeImage(args)
    .finally(args.settleUsage)
    .catch((error) => {
      console.error('[floor-plan-recognition] failed', error)
      return emptyBundle('floor-plan', { status: 'failed', error: VISION_FAILED })
    })
    .then(async (bundle) => {
      await saveDetectedBundle(args.mediaId, args.url, bundle)
      recordBundleDiagnostic(args.fileName, args.mediaId, args.url, bundle)
      return bundle
    })
    .finally(() => {
      visionJobs.delete(args.mediaId)
      visionJobs.delete(args.url)
    })
  visionJobs.set(args.mediaId, job)
  visionJobs.set(args.url, job)
  return job
}

function recordBundleDiagnostic(
  fileName: string,
  mediaId: string,
  url: string,
  bundle: CachedDetectedBundle,
  method: 'dxf-vector' | 'non-plan' | 'vision' | 'empty' = bundle.vision?.status === 'done'
    ? 'vision'
    : 'empty',
  durationMs = bundle.vision?.durationMs ?? 0,
) {
  recordUploadDiagnostic({
    fileName,
    mediaId,
    url,
    method,
    totalPoints: bundle.points.length,
    switches: bundle.switchPoints.length,
    lights: bundle.lightPoints.length,
    areas: bundle.areas.length,
    durationMs,
  })
}

/** 让平台在响应返回后继续完成视觉识别（自托管 Node 服务直接后台执行） */
function keepAlive(job: Promise<unknown>) {
  try {
    after(job)
  } catch {
    // 不在请求上下文中时，Promise 仍会在后台继续执行
  }
}

/**
 * 对已经在项目或媒体库中的图纸重新执行一次视觉识别，
 * 用户说「重新生成 / 重新识别点位」时无需再次上传图片。
 */
export async function redetectFloorPlanFromUrl(opts: {
  mediaId?: string | null
  url: string
  userId?: string | number | null
  profile?: RecognitionProfile
  models?: VisionCapableModelEntry[]
  authorizedMedia?: boolean
  mediaAuthorization?: string
  recordUsage?: Parameters<typeof callVision>[0]['recordUsage']
}): Promise<CachedDetectedBundle | null> {
  try {
    const cleanUrl = opts.url.trim()
    const rawBuf = await loadImageBuffer({
      mediaId: opts.mediaId,
      url: cleanUrl,
      authorizedMedia: opts.authorizedMedia,
      mediaAuthorization: opts.mediaAuthorization,
    })
    if (!rawBuf?.length) return null
    const normalized = await normalizeFloorPlan(rawBuf, {
      crop: false,
      padding: opts.authorizedMedia ? 0 : undefined,
    })
    const models = opts.models ?? rankVisionModels(await getWorkspaceAiModels().catch(() => []))
    const bundle = await recognizeImage({
      png: normalized.png,
      recordUsage: opts.recordUsage,
      models,
      profile: opts.profile ?? 'devices',
    })
    if (!opts.authorizedMedia) await saveDetectedBundle(opts.mediaId ?? '', cleanUrl, bundle)
    return bundle
  } catch (error) {
    console.error('[redetect] failed', error)
    return null
  }
}

function uploadFields(bundle: CachedDetectedBundle) {
  return {
    profile: bundle.profile,
    detectedPointCount: bundle.points.length,
    detectedPoints: bundle.points,
    detectedSwitchCount: bundle.switchPoints.length,
    detectedLightCount: bundle.lightPoints.length,
    detectedAreaCount: bundle.areas.length,
    detectedAreas: bundle.areas,
    detectedSummary: bundle.summary,
    visionError: bundle.vision?.error,
  }
}

/**
 * 上传图片（AI 对话框、微信小程序共用）：
 * - 通用附件一次看图判断类型并识别图纸点位。
 * - 已明确是图纸的入口可先返回标准图纸，再在后台识别点位。
 * - 其他图片：原图等比压缩后存入媒体库，供对话中的视觉模型看图，不进入点位识别；
 * - 支持 CAD .dxf 矢量文件（图块坐标 100% 精确）。
 */
type FloorUploadOptions = {
  awaitVision?: boolean
  forceKind?: UploadImageKind
  profile?: RecognitionProfile
  recognize?: boolean
}

export async function prepareFloorPlanUpload(
  request: Request,
  userId: string,
  opts: FloorUploadOptions = {},
) {
  const ledger = new UsageLedger()
  let deferred = false
  let reservation: SettleAiUsage | undefined
  const reserve = async () => {
    reservation = await reserveAiUsage(await getPayloadClient(), userId, 'AI 上传识图')
  }
  const settleUsage = async () => {
    if (reservation)
      await reservation(ledger.modelIds.length ? ledger.credits() : 0, {
        model: ledger.modelIds.length === 1 ? ledger.modelIds[0] : undefined,
      })
  }
  try {
    try {
      return await prepareUpload(request, userId, opts, ledger.add.bind(ledger), reserve, () => {
        deferred = true
        return settleUsage
      })
    } finally {
      if (!deferred) await settleUsage()
    }
  } catch (error) {
    if (isBusinessRejection(error)) return { error: fail(error.status, error.message) }
    throw error
  }
}

async function persistUploadMedia(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  alt: string,
  data: Buffer,
  mimetype: string,
  prefix: string,
  ext: string,
  bundle: CachedDetectedBundle,
  failMsg = '图片保存失败，请稍后重试',
): Promise<{ ok: false; error: Response } | { ok: true; mediaId: string; url: string }> {
  const media = await payload.create({
    collection: 'media',
    data: { alt },
    file: {
      data,
      mimetype,
      name: `${prefix}-${Date.now().toString(36)}.${ext}`,
      size: data.length,
    },
    overrideAccess: true,
    depth: 0,
  })
  if (!media.url) return { ok: false, error: fail(500, failMsg) }
  const mediaId = String(media.id)
  rememberImageBuffer([mediaId, media.url], data)
  await saveDetectedBundle(mediaId, media.url, bundle)
  return { ok: true, mediaId, url: media.url }
}

const buildUploadResult = (
  mediaId: string,
  url: string,
  name: string,
  bundle: CachedDetectedBundle,
  meta: {
    width: number
    height: number
    cropped: boolean
    imageKind: UploadImageKind
    visionStatus: string
    caption?: string
  },
) => ({
  upload: { mediaId, url, name, ...meta, ...uploadFields(bundle) },
  error: undefined as Response | undefined,
})

type UploadResult = ReturnType<typeof buildUploadResult> | { error: Response; upload?: undefined }

async function prepareUpload(
  request: Request,
  userId: string,
  opts: FloorUploadOptions,
  recordUsage: NonNullable<Parameters<typeof callVision>[0]['recordUsage']>,
  reserve: () => Promise<void>,
  deferSettlement: () => () => Promise<void>,
): Promise<UploadResult> {
  const t0 = Date.now()
  const form = await request.formData().catch(() => null)
  const profile: RecognitionProfile =
    opts.profile ?? (form?.get('profile') === 'smart' ? 'smart' : 'devices')
  const file = form?.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: fail(400, '请选择要上传的图片') }
  if (file.size > SHEET.maxUploadBytes)
    return { error: fail(413, `图片超过 ${Math.round(SHEET.maxUploadBytes / 1024 / 1024)}MB 限制`) }
  const nameField = form?.get('name')
  const baseName =
    (typeof nameField === 'string' && nameField.trim() ? nameField : file.name)
      .replace(/\.[^.]+$/, '')
      .trim()
      .slice(0, 40) || '户型图'
  const rawBuffer = Buffer.from(await file.arrayBuffer())
  const payload = await getPayloadClient()

  // CAD .dxf 矢量图纸：直接提取 INSERT 图块坐标与房间文字（精确，无需视觉复核）
  const isDxfFile =
    /\.dxf$/i.test(file.name) ||
    (rawBuffer.length > 32 && rawBuffer.subarray(0, 256).toString('utf8').includes('SECTION'))
  if (isDxfFile) {
    const dxfParsed = await parseDxfAndRenderFloorPlan(rawBuffer.toString('utf8'), {
      sheetName: baseName,
    }).catch(() => null)
    if (!dxfParsed)
      return { error: fail(400, 'CAD 文件无法解析，请另存为 DXF（R2013 及以下）或导出图片后上传') }
    const bundle: CachedDetectedBundle = {
      ...dxfParsed.detection,
      imageKind: 'floor-plan',
      vision: { status: 'skipped', summary: 'DXF 矢量图块精确提取' },
    }
    const saved = await persistUploadMedia(
      payload,
      `CAD图纸 · ${baseName}`,
      dxfParsed.png,
      'image/png',
      'dxf',
      'png',
      bundle,
      'CAD 图纸保存失败，请稍后重试',
    )
    if (!saved.ok) return { error: saved.error }
    recordBundleDiagnostic(
      file.name,
      saved.mediaId,
      saved.url,
      bundle,
      'dxf-vector',
      Date.now() - t0,
    )
    return buildUploadResult(saved.mediaId, saved.url, baseName, bundle, {
      width: SHEET.pixelWidth,
      height: SHEET.pixelHeight,
      cropped: false,
      imageKind: 'floor-plan',
      visionStatus: 'skipped',
    })
  }

  const isHeicExt = /\.(heic|heif)$/i.test(file.name)
  try {
    const meta = await sharp(rawBuffer, { failOn: 'none' }).metadata()
    if (meta.format === 'heif' && (meta.compression === 'hevc' || isHeicExt)) {
      return { error: fail(400, '暂不支持 HEIC 原图格式，请先另存为 JPG 或 PNG 后再上传') }
    }
    if (
      !meta.format ||
      !['png', 'jpeg', 'jpg', 'webp', 'gif', 'heif', 'tiff'].includes(meta.format)
    )
      throw new Error('UNSUPPORTED')
  } catch {
    return {
      error: fail(
        400,
        isHeicExt
          ? '暂不支持 HEIC 原图格式，请先另存为 JPG 或 PNG 后再上传'
          : '图片无法读取，支持 PNG、JPG、WebP 或 CAD .dxf 格式',
      ),
    }
  }

  const models =
    opts.recognize === false ? [] : rankVisionModels(await getWorkspaceAiModels().catch(() => []))
  if (models.length) await reserve()
  const formKind = normalizeKind(form?.get('kind'))
  const kindHint = opts.forceKind ?? (formKind !== 'other' ? formKind : null)
  let normalized: Awaited<ReturnType<typeof normalizeFloorPlan>> | undefined
  if (!kindHint || kindHint === 'floor-plan') {
    try {
      normalized = await normalizeFloorPlan(rawBuffer, { crop: form?.get('crop') !== '0' })
    } catch {
      return { error: fail(400, '图纸无法读取，支持 PNG、JPG、WebP 或 CAD .dxf 格式') }
    }
  }
  const classified =
    !kindHint && normalized && models.length
      ? await recognizeImage({
          png: normalized.png,
          models,
          profile,
          classify: true,
          timeoutMs: 60_000,
          hardCapMs: 75_000,
          signal: request.signal,
          recordUsage,
        })
      : null
  if (request.signal.aborted) {
    return { error: fail(499, '上传已取消') }
  }
  const kind =
    kindHint ??
    (classified?.vision?.status !== 'failed' ? classified?.imageKind : null) ??
    (await heuristicKind(rawBuffer).catch(() => 'floor-plan' as const))

  if (kind !== 'floor-plan') {
    const isPhotoLike = kind === 'photo' || kind === 'rendering'
    const pipeline = sharp(rawBuffer, { failOn: 'none' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
    const out = isPhotoLike
      ? await pipeline.jpeg({ quality: 84 }).toBuffer()
      : await pipeline.png({ compressionLevel: 6 }).toBuffer()
    const dims = await sharp(out).metadata()
    const bundle = emptyBundle(kind, { ...classified?.vision, status: 'skipped', error: undefined })
    const saved = await persistUploadMedia(
      payload,
      `${IMAGE_KIND_LABEL[kind]} · ${baseName}`,
      out,
      isPhotoLike ? 'image/jpeg' : 'image/png',
      'upload',
      isPhotoLike ? 'jpg' : 'png',
      bundle,
    )
    if (!saved.ok) return { error: saved.error }
    recordBundleDiagnostic(file.name, saved.mediaId, saved.url, bundle, 'non-plan', Date.now() - t0)
    return buildUploadResult(saved.mediaId, saved.url, baseName, bundle, {
      width: dims.width ?? 0,
      height: dims.height ?? 0,
      cropped: false,
      imageKind: kind,
      caption: bundle.vision?.brief,
      visionStatus: 'skipped',
    })
  }

  if (!normalized) return { error: fail(400, '图纸无法读取') }
  const scan = { png: normalized.png, models, profile, recordUsage }
  const bundle =
    classified ??
    (opts.awaitVision && opts.recognize !== false
      ? await recognizeImage(scan)
      : emptyBundle('floor-plan', {
          status: opts.recognize === false ? 'skipped' : models.length ? 'pending' : 'unavailable',
          ...(opts.recognize !== false && !models.length ? { error: VISION_UNAVAILABLE } : {}),
        }))
  if (opts.awaitVision && bundle.vision?.error)
    return { error: fail(bundle.vision.status === 'unavailable' ? 503 : 502, bundle.vision.error) }

  const saved = await persistUploadMedia(
    payload,
    `户型图 · ${baseName}`,
    normalized.png,
    'image/png',
    'sheet',
    'png',
    bundle,
  )
  if (!saved.ok) return { error: saved.error }
  const { mediaId, url } = saved

  if (bundle.vision?.status === 'pending') {
    keepAlive(
      startRecognitionJob({
        ...scan,
        mediaId,
        url,
        fileName: file.name,
        settleUsage: deferSettlement(),
      }),
    )
  } else {
    recordBundleDiagnostic(file.name, mediaId, url, bundle)
  }

  const { status } = await getRecognitionStatus(mediaId, url)
  return buildUploadResult(mediaId, url, baseName, bundle, {
    width: SHEET.pixelWidth,
    height: SHEET.pixelHeight,
    cropped: normalized.cropped,
    imageKind: 'floor-plan',
    caption: bundle.vision?.brief,
    visionStatus: status,
  })
}

export async function handleAiUpload(request: Request, userId: string): Promise<Response> {
  try {
    const result = await prepareFloorPlanUpload(request, userId)
    if (result.error) return result.error
    return Response.json({ ok: true, ...result.upload })
  } catch (error) {
    console.error('[ai-upload] failed', error)
    return fail(500, '图片保存失败，请稍后重试')
  }
}

/** 查询识别进度（前端轮询视觉识别结果）：GET ?mediaId=&url= */
export async function recognitionStatusPayload(request: Request) {
  const sp = new URL(request.url).searchParams
  const mediaId = sp.get('mediaId')?.slice(0, 80) || null
  const url = sp.get('url')?.slice(0, 300) || null
  const { status, bundle } = await getRecognitionStatus(mediaId, url)
  return {
    status,
    imageKind: bundle?.imageKind ?? null,
    detectedPointCount: bundle?.points.length ?? 0,
    detectedSwitchCount: bundle?.switchPoints.length ?? 0,
    detectedLightCount: bundle?.lightPoints.length ?? 0,
    detectedAreaCount: bundle?.areas.length ?? 0,
    confirmText: bundle?.summary?.confirmText ?? null,
    visionError: bundle?.vision?.error ?? null,
    profile: bundle?.profile ?? null,
    vision: bundle?.vision ?? null,
  }
}
