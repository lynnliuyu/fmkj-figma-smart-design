import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { after } from 'next/server'
import sharp from 'sharp'

import {
  buildCadDetectionSummary,
  detectCadSymbolsFromPixels,
  isLightType,
  snapPointToInk,
  type CadDetectionResult,
  type DetectedCadArea,
  type DetectedCadSummary,
} from '@/lib/cad-point-detector'
import {
  fuseDetections,
  isSwitchFamily,
  normalizeVisionAnalysis,
  type FusionStats,
} from '@/lib/cad-point-fusion'
import { parseDxfAndRenderFloorPlan } from '@/lib/dxf-point-extractor'
import type { Pixels } from '@/lib/floor-plan-crop'
import { normalizeFloorPlan } from '@/lib/floor-plan-normalize'
import { chargeAiCredits, isBusinessRejection } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { SHEET } from '@/lib/sheet-spec'
import { recordUploadDiagnostic } from '@/lib/usage-diagnostics'

import { UsageLedger } from './billing'
import type { AiModelConfig } from './templates'
import {
  callVision,
  encodeImageForVision,
  DRAWING_TYPE_RULE,
  normalizeDrawingType,
  pickPreferredVisionModel,
  type DrawingType,
  extractJson,
  getVisionModels,
  isHeavyThinkingVisionModel,
  loadImageBuffer,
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
  stats?: FusionStats
  durationMs?: number
  profile?: RecognitionProfile
  rounds?: number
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
  /** 本地几何识别（视觉复核前）的数量，便于对比与排障 */
  local?: { total: number; switches: number; lights: number }
  profile?: RecognitionProfile
}

const DETECTED_CACHE_FILE = '/tmp/fmkj-ai-detected-points-v2.json'
const detectedMemoryCache = new Map<string, CachedDetectedBundle>()
const visionJobs = new Map<string, Promise<CachedDetectedBundle | null>>()

function toBundle(raw: unknown): CachedDetectedBundle | null {
  if (!raw) return null
  if (Array.isArray(raw)) {
    const pts = raw as DetectedPointItem[]
    return {
      points: pts,
      switchPoints: pts.filter((p) => isSwitchFamily(String(p.type))),
      lightPoints: pts.filter((p) => !isSwitchFamily(String(p.type))),
      areas: [],
    }
  }
  if (typeof raw === 'object' && Array.isArray((raw as CachedDetectedBundle).points)) {
    const b = raw as CachedDetectedBundle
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
      local: b.local,
    }
  }
  return null
}

function saveDetectedBundle(mediaId: string, url: string, bundle: CachedDetectedBundle) {
  if (mediaId) detectedMemoryCache.set(mediaId, bundle)
  if (url) detectedMemoryCache.set(url, bundle)
  try {
    mkdirSync(path.dirname(DETECTED_CACHE_FILE), { recursive: true })
    const existing = existsSync(DETECTED_CACHE_FILE)
      ? (JSON.parse(readFileSync(DETECTED_CACHE_FILE, 'utf8')) as Record<string, unknown>)
      : {}
    if (mediaId) existing[mediaId] = bundle
    if (url) existing[url] = bundle
    const keys = Object.keys(existing)
    if (keys.length > 300) {
      for (const k of keys.slice(0, keys.length - 300)) delete existing[k]
    }
    writeFileSync(DETECTED_CACHE_FILE, JSON.stringify(existing))
  } catch {
    // ignore disk cache write errors
  }
}

export function getCachedDetectedBundle(
  mediaId?: string | null,
  url?: string | null,
): CachedDetectedBundle | null {
  if (mediaId && detectedMemoryCache.has(mediaId)) return detectedMemoryCache.get(mediaId)!
  if (url && detectedMemoryCache.has(url)) return detectedMemoryCache.get(url)!
  try {
    if (existsSync(DETECTED_CACHE_FILE)) {
      const stored = JSON.parse(readFileSync(DETECTED_CACHE_FILE, 'utf8')) as Record<
        string,
        unknown
      >
      for (const key of [mediaId, url]) {
        if (!key || !stored[key]) continue
        const b = toBundle(stored[key])
        if (b) {
          detectedMemoryCache.set(key, b)
          return b
        }
      }
    }
  } catch {
    // ignore disk cache read errors
  }
  return null
}

/** 根据上传返回的 mediaId 或图片 url 读取已识别出的点位 */
export function getCachedDetectedPoints(
  mediaId?: string | null,
  url?: string | null,
): DetectedPointItem[] | null {
  return getCachedDetectedBundle(mediaId, url)?.points ?? null
}

/** 识别进度：视觉复核任务进行中返回 pending */
export function getRecognitionStatus(mediaId?: string | null, url?: string | null) {
  const bundle = getCachedDetectedBundle(mediaId, url)
  const pending = Boolean((mediaId && visionJobs.has(mediaId)) || (url && visionJobs.has(url)))
  return {
    status: pending ? 'pending' : (bundle?.vision?.status ?? (bundle ? 'done' : 'unknown')),
    bundle,
  }
}

/** 等待视觉复核完成（最多 timeoutMs），返回最新识别结果 */
export async function awaitRecognition(
  mediaId?: string | null,
  url?: string | null,
  timeoutMs = 55_000,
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

/** 视觉模型不可用时的兜底：白底占比高按图纸处理（与旧行为一致），否则视为照片 */
async function heuristicKind(buf: Buffer): Promise<UploadImageKind> {
  const { data, info } = await sharp(buf, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(160, 160, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  let white = 0
  const total = info.width * info.height
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] > 232 && data[i + 1] > 232 && data[i + 2] > 232) white++
  }
  return white / Math.max(1, total) >= 0.45 ? 'floor-plan' : 'photo'
}

const CLASSIFY_PROMPT =
  '判断这张图片属于哪一类，只返回 JSON：{"kind":"floor-plan|quote-document|photo|rendering|other","caption":"20字以内的中文描述"}。' +
  'floor-plan=户型图/平面图/CAD图纸/开关灯具点位图/水电图/彩平图；quote-document=报价单/设备清单/表格/合同截图；photo=实拍照片；rendering=效果图/渲染图；other=其他。'

async function classifyUploadImage(
  buf: Buffer,
  models: AiModelConfig[],
  recordUsage: Parameters<typeof callVision>[0]['recordUsage'],
): Promise<{ kind: UploadImageKind; caption?: string; by: 'vision' | 'heuristic' }> {
  const heuristic = await heuristicKind(buf).catch(() => 'floor-plan' as UploadImageKind)
  const model = pickPreferredVisionModel(models)
  if (!model) return { kind: heuristic, by: 'heuristic' }
  const small = await encodeImageForVision(buf, { maxSide: 768, quality: 80 }).catch(() => null)
  if (!small) return { kind: heuristic, by: 'heuristic' }
  const res = await callVision({
    images: [small],
    prompt: CLASSIFY_PROMPT,
    models: [model],
    recordUsage,
    maxTokens: 160,
    timeoutMs: 20_000,
    maxAttempts: 1,
    thinking: false,
    highResolution: false,
  })
  const parsed = extractJson<{ kind?: string; caption?: string }>(res?.text)
  const kind = normalizeKind(parsed?.kind) ?? normalizeKind(res?.text)
  if (!kind) return { kind: heuristic, by: 'heuristic' }
  return {
    kind,
    caption: typeof parsed?.caption === 'string' ? parsed.caption.trim().slice(0, 40) : undefined,
    by: 'vision',
  }
}

/* ---------------- 视觉复核：整图理解 + 候选点放大拼图逐格核对 ---------------- */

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
  '只返回 JSON：{"drawingType":"pure_floor_plan|furniture_plan|switch_plan|lighting_plan|mixed_cad","legend":[],"annotatedCounts":{},"socketCount":0,"points":[{"type":"downlight","x":0.512,"y":0.341,"room":"Kitchen"}],"areas":[{"name":"Kitchen","type":"kitchen","rect":[0.6,0.1,0.3,0.3]}],"summary":"50字内概括","issues":[]}。'

export function normalizeDrawingAnalysis(raw: unknown, knownType?: DrawingType) {
  const analysis = normalizeVisionAnalysis(raw)
  const drawingType = knownType ?? normalizeDrawingType(analysis?.drawingType)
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

const shortModelName = (m: AiModelConfig) =>
  m.name.replace(/（[^）]*）|\([^)]*\)/g, '').trim() || m.name

async function runVisionFusion(args: {
  png: Buffer
  pixels: Pixels
  sheetName?: string
  models: AiModelConfig[]
  profile: RecognitionProfile
  recordUsage?: Parameters<typeof callVision>[0]['recordUsage']
  refine?: boolean
}): Promise<CachedDetectedBundle> {
  const t0 = Date.now()
  const fullImage = args.models.length
    ? await encodeImageForVision(args.png, { maxSide: 2400, quality: 88 }).catch(() => null)
    : null
  const callOpts = {
    images: fullImage ? [fullImage] : [],
    system: FLOORPLAN_SYSTEM,
    models: args.models,
    maxTokens: args.models.some(isHeavyThinkingVisionModel) ? 24_000 : 6000,
    timeoutMs: 150_000,
    thinking: true,
    recordUsage: args.recordUsage,
  }
  const extra = PROFILE_EXTRA[args.profile]
  const first = await callVision({
    ...callOpts,
    prompt: [DRAWING_TYPE_RULE, ...extra, ...POINT_RULES, SCAN_JSON].join('\n'),
  })
  const initial = normalizeDrawingAnalysis(extractJson(first?.text))
  const electrical =
    initial && ['switch_plan', 'lighting_plan', 'mixed_cad'].includes(initial.drawingType)
  const refined =
    electrical && args.refine !== false
      ? await callVision({
          ...callOpts,
          prompt: [
            DRAWING_TYPE_RULE,
            `图纸类型已判定为 ${initial.drawingType}，请对照原图复核以下点位，补漏并删除重复、图例和误报：${JSON.stringify(initial.points).slice(0, 12000)}`,
            ...extra,
            ...POINT_RULES,
            SCAN_JSON,
          ].join('\n'),
        })
      : null
  const analysis =
    normalizeDrawingAnalysis(extractJson(refined?.text), initial?.drawingType) ?? initial
  const model = refined?.model ?? first?.model
  if (!model || !analysis) {
    const fallback = detectCadSymbolsFromPixels(args.pixels, { sheetName: args.sheetName })
    return {
      ...fallback,
      imageKind: 'floor-plan',
      profile: args.profile,
      vision: {
        status: args.models.length ? 'failed' : 'unavailable',
        profile: args.profile,
        durationMs: Date.now() - t0,
      },
    }
  }

  const local: CadDetectionResult = {
    points: [],
    switchPoints: [],
    lightPoints: [],
    areas: [],
    summary: buildCadDetectionSummary([], []),
  }
  const modelLabel = shortModelName(model)
  const fused = fuseDetections({
    local,
    candidates: [],
    verdicts: new Map(),
    vision: analysis,
    strategy: 'vision-only',
    snap: (p) =>
      isLightType(p.type) || p.type.startsWith('switch-')
        ? snapPointToInk(args.pixels, p.x, p.y, isSwitchFamily(p.type))
        : p,
    modelLabel,
  })
  return {
    ...fused.result,
    imageKind: 'floor-plan',
    profile: args.profile,
    vision: {
      status: 'done',
      model: modelLabel,
      profile: args.profile,
      drawingType: analysis.drawingType,
      legend: analysis.legend,
      annotatedCounts: analysis.annotatedCounts,
      socketCount: analysis.socketCount,
      summary: analysis.summary,
      issues: analysis.issues,
      stats: fused.stats,
      durationMs: Date.now() - t0,
      rounds: refined ? 2 : 1,
    },
  }
}

function startVisionFusionJob(args: {
  mediaId: string
  url: string
  fileName: string
  png: Buffer
  pixels: Pixels
  sheetName?: string
  models: AiModelConfig[]
  profile: RecognitionProfile
  recordUsage?: Parameters<typeof callVision>[0]['recordUsage']
  settleUsage: () => Promise<void>
  refine?: boolean
}) {
  const job = runVisionFusion(args)
    .finally(args.settleUsage)
    .then((bundle) => {
      saveDetectedBundle(args.mediaId, args.url, bundle)
      if (bundle.vision?.status === 'done') {
        recordUploadDiagnostic({
          fileName: args.fileName,
          mediaId: args.mediaId,
          url: args.url,
          method: 'vision-fusion',
          totalPoints: bundle.points.length,
          switches: bundle.switchPoints.length,
          lights: bundle.lightPoints.length,
          areas: bundle.areas.length,
          durationMs: bundle.vision.durationMs ?? 0,
        })
      }
      return bundle
    })
    .catch((error) => {
      console.error('[vision-fusion] failed', error)
      const current = getCachedDetectedBundle(args.mediaId, args.url)
      if (current)
        saveDetectedBundle(args.mediaId, args.url, { ...current, vision: { status: 'failed' } })
      return current
    })
    .finally(() => {
      visionJobs.delete(args.mediaId)
      visionJobs.delete(args.url)
    })
  visionJobs.set(args.mediaId, job)
  visionJobs.set(args.url, job)
  return job
}

/** 让平台在响应返回后继续完成视觉复核（自托管 Node 服务直接后台执行） */
function keepAlive(job: Promise<unknown>) {
  try {
    after(job)
  } catch {
    // 不在请求上下文中时，Promise 仍会在后台继续执行
  }
}

/**
 * 对已经在项目或媒体库中的图纸重新执行一次完整识别（本地几何识别 + 视觉复核），
 * 用户说「重新生成 / 重新识别点位」时无需再次上传图片。
 */
export async function redetectFloorPlanFromUrl(opts: {
  mediaId?: string | null
  url: string
  sheetName?: string
  userId?: string | number | null
  profile?: RecognitionProfile
  models?: AiModelConfig[]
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
    const models = opts.models ?? (await getVisionModels({ userId: opts.userId }))
    const bundle = await runVisionFusion({
      png: normalized.png,
      pixels: normalized.pixels,
      recordUsage: opts.recordUsage,
      sheetName: opts.sheetName,
      models,
      profile: opts.profile ?? 'devices',
    })
    if (!opts.authorizedMedia) saveDetectedBundle(opts.mediaId ?? '', cleanUrl, bundle)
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
  }
}

/**
 * 上传图片（AI 对话框、微信小程序共用）：
 * - 先由视觉模型判断图片类型（户型/点位图纸、报价单截图、实景照片、效果图）；
 * - 户型图纸：去掉图框标题栏放进 3:2 标准图纸 → 本地几何识别（秒出）→ 后台视觉复核（整图理解 + 逐点放大核对，工具调用前自动等待完成）；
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
  let settlement: Promise<void> | undefined
  const settleUsage = () =>
    (settlement ??= (async () => {
      if (!ledger.modelIds.length) return
      const payload = await getPayloadClient()
      const user = await payload.findByID({
        collection: 'users',
        id: userId,
        overrideAccess: true,
        depth: 0,
        select: { aiCredits: true },
      })
      const cost = Math.min(ledger.credits(), Math.max(0, user.aiCredits ?? 0))
      if (cost > 0)
        await chargeAiCredits(payload, {
          user: userId,
          delta: -cost,
          reason: `AI 上传识图 · ${ledger.summary()}`,
          ...(ledger.modelIds.length === 1 ? { model: ledger.modelIds[0] } : {}),
        })
    })())
  try {
    try {
      return await prepareUpload(request, userId, opts, ledger.add.bind(ledger), () => {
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

async function prepareUpload(
  request: Request,
  userId: string,
  opts: FloorUploadOptions,
  recordUsage: NonNullable<Parameters<typeof callVision>[0]['recordUsage']>,
  deferSettlement: () => () => Promise<void>,
) {
  const t0 = Date.now()
  const form = await request.formData().catch(() => null)
  const profileField = form?.get('profile')
  const profile: RecognitionProfile =
    opts.profile ?? (profileField === 'smart' ? 'smart' : 'devices')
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
    const media = await payload.create({
      collection: 'media',
      data: { alt: `CAD图纸 · ${baseName}` },
      file: {
        data: dxfParsed.png,
        mimetype: 'image/png',
        name: `dxf-${Date.now().toString(36)}.png`,
        size: dxfParsed.png.length,
      },
      overrideAccess: true,
      depth: 0,
    })
    if (!media.url) return { error: fail(500, 'CAD 图纸保存失败，请稍后重试') }
    const det = dxfParsed.detection
    const bundle: CachedDetectedBundle = {
      points: det.points,
      switchPoints: det.switchPoints,
      lightPoints: det.lightPoints,
      areas: det.areas,
      summary: det.summary,
      imageKind: 'floor-plan',
      vision: { status: 'skipped', summary: 'DXF 矢量图块精确提取' },
    }
    rememberImageBuffer([String(media.id), media.url], dxfParsed.png)
    saveDetectedBundle(String(media.id), media.url, bundle)
    recordUploadDiagnostic({
      fileName: file.name,
      mediaId: String(media.id),
      url: media.url,
      method: 'dxf-vector',
      totalPoints: det.points.length,
      switches: det.switchPoints.length,
      lights: det.lightPoints.length,
      areas: det.areas.length,
      durationMs: Date.now() - t0,
    })
    return {
      upload: {
        mediaId: String(media.id),
        url: media.url,
        name: baseName,
        width: SHEET.pixelWidth,
        height: SHEET.pixelHeight,
        cropped: false,
        imageKind: 'floor-plan' as UploadImageKind,
        visionStatus: 'skipped',
        ...uploadFields(bundle),
      },
    }
  }

  try {
    const meta = await sharp(rawBuffer, { failOn: 'none' }).metadata()
    if (
      !meta.format ||
      !['png', 'jpeg', 'jpg', 'webp', 'gif', 'heif', 'tiff'].includes(meta.format)
    )
      throw new Error('UNSUPPORTED')
  } catch {
    return { error: fail(400, '图片无法读取，支持 PNG、JPG、WebP 或 CAD .dxf 格式') }
  }

  const models = opts.recognize === false ? [] : await getVisionModels({ userId })
  if (models.length) {
    const member = await payload.findByID({
      collection: 'users',
      id: userId,
      overrideAccess: true,
      depth: 0,
      select: { aiCredits: true },
    })
    if ((member.aiCredits ?? 0) < 1) return { error: fail(402, '积分不足') }
  }
  const formKind = normalizeKind(form?.get('kind'))
  const classified = opts.forceKind
    ? { kind: opts.forceKind, by: 'heuristic' as const }
    : formKind && formKind !== 'other'
      ? { kind: formKind, by: 'heuristic' as const }
      : await classifyUploadImage(rawBuffer, models, recordUsage)

  // 非图纸图片：保留原图（等比压缩），只做视觉看图，不进入点位识别
  if (classified.kind !== 'floor-plan') {
    const isPhotoLike = classified.kind === 'photo' || classified.kind === 'rendering'
    const pipeline = sharp(rawBuffer, { failOn: 'none' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
    const out = isPhotoLike
      ? await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer()
      : await pipeline.png({ compressionLevel: 9 }).toBuffer()
    const dims = await sharp(out).metadata()
    const media = await payload.create({
      collection: 'media',
      data: { alt: `${IMAGE_KIND_LABEL[classified.kind]} · ${baseName}` },
      file: {
        data: out,
        mimetype: isPhotoLike ? 'image/jpeg' : 'image/png',
        name: `upload-${Date.now().toString(36)}.${isPhotoLike ? 'jpg' : 'png'}`,
        size: out.length,
      },
      overrideAccess: true,
      depth: 0,
    })
    if (!media.url) return { error: fail(500, '图片保存失败，请稍后重试') }
    const bundle: CachedDetectedBundle = {
      points: [],
      switchPoints: [],
      lightPoints: [],
      areas: [],
      imageKind: classified.kind,
      vision: { status: 'skipped', caption: classified.caption },
    }
    rememberImageBuffer([String(media.id), media.url], out)
    saveDetectedBundle(String(media.id), media.url, bundle)
    recordUploadDiagnostic({
      fileName: file.name,
      mediaId: String(media.id),
      url: media.url,
      method: 'non-plan',
      totalPoints: 0,
      switches: 0,
      lights: 0,
      areas: 0,
      durationMs: Date.now() - t0,
    })
    return {
      upload: {
        mediaId: String(media.id),
        url: media.url,
        name: baseName,
        width: dims.width ?? 0,
        height: dims.height ?? 0,
        cropped: false,
        imageKind: classified.kind,
        caption: classified.caption,
        visionStatus: 'skipped',
        ...uploadFields(bundle),
      },
    }
  }

  let normalized: Awaited<ReturnType<typeof normalizeFloorPlan>>
  try {
    normalized = await normalizeFloorPlan(rawBuffer, { crop: form?.get('crop') !== '0' })
  } catch {
    return { error: fail(400, '图纸无法读取，支持 PNG、JPG、WebP 或 CAD .dxf 格式') }
  }
  const local =
    !models.length && opts.recognize !== false
      ? detectCadSymbolsFromPixels(normalized.pixels, { sheetName: baseName })
      : undefined
  const media = await payload.create({
    collection: 'media',
    data: { alt: `户型图 · ${baseName}` },
    file: {
      data: normalized.png,
      mimetype: 'image/png',
      name: `sheet-${Date.now().toString(36)}.png`,
      size: normalized.png.length,
    },
    overrideAccess: true,
    depth: 0,
  })
  if (!media.url) return { error: fail(500, '图片保存失败，请稍后重试') }
  const mediaId = String(media.id)
  rememberImageBuffer([mediaId, media.url], normalized.png)
  const localCounts = {
    total: local?.points.length ?? 0,
    switches: local?.switchPoints.length ?? 0,
    lights: local?.lightPoints.length ?? 0,
  }
  let bundle: CachedDetectedBundle = {
    points: local?.points ?? [],
    switchPoints: local?.switchPoints ?? [],
    lightPoints: local?.lightPoints ?? [],
    areas: local?.areas ?? [],
    summary: local?.summary,
    imageKind: 'floor-plan',
    local: localCounts,
    vision: {
      status: models.length ? 'pending' : opts.recognize === false ? 'skipped' : 'unavailable',
      caption: classified.caption,
    },
  }
  saveDetectedBundle(mediaId, media.url, bundle)
  recordUploadDiagnostic({
    fileName: file.name,
    mediaId,
    url: media.url,
    method: local?.hasColorSymbols ? 'cad-color' : 'empty',
    totalPoints: localCounts.total,
    switches: localCounts.switches,
    lights: localCounts.lights,
    areas: local?.areas.length ?? 0,
    durationMs: Date.now() - t0,
  })

  if (models.length) {
    const job = startVisionFusionJob({
      mediaId,
      url: media.url,
      fileName: file.name,
      png: normalized.png,
      pixels: normalized.pixels,
      recordUsage,
      settleUsage: deferSettlement(),
      refine: !opts.awaitVision,
      sheetName: baseName,
      models,
      profile,
    })
    if (opts.awaitVision) {
      bundle = (await job) ?? bundle
    } else {
      keepAlive(job)
    }
  }

  const status = getRecognitionStatus(mediaId, media.url).status
  return {
    upload: {
      mediaId,
      url: media.url,
      name: baseName,
      width: SHEET.pixelWidth,
      height: SHEET.pixelHeight,
      cropped: normalized.cropped,
      imageKind: 'floor-plan' as UploadImageKind,
      caption: classified.caption,
      visionStatus: status,
      ...uploadFields(bundle),
    },
  }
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

/** 查询识别进度（前端轮询视觉复核结果）：GET ?mediaId=&url= */
export function recognitionStatusPayload(request: Request) {
  const sp = new URL(request.url).searchParams
  const mediaId = sp.get('mediaId')?.slice(0, 80) || null
  const url = sp.get('url')?.slice(0, 300) || null
  const { status, bundle } = getRecognitionStatus(mediaId, url)
  return {
    status,
    imageKind: bundle?.imageKind ?? null,
    detectedPointCount: bundle?.points.length ?? 0,
    detectedSwitchCount: bundle?.switchPoints.length ?? 0,
    detectedLightCount: bundle?.lightPoints.length ?? 0,
    detectedAreaCount: bundle?.areas.length ?? 0,
    confirmText: bundle?.summary?.confirmText ?? null,
    profile: bundle?.profile ?? null,
    vision: bundle?.vision ?? null,
  }
}
