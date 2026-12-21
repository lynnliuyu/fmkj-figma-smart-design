import type { PayloadRequest } from 'payload'
import { relId } from '@/lib/access'
import { getCatalog, type CatalogProduct } from '@/lib/cached-data'
import { DEVICE_TYPE_ORDER, deviceTypeOf, isDeviceType } from '@/lib/device-types'
import {
  buildModularPlanPoints,
  computeModularQuote,
  DEFAULT_PLANNER_MODULES,
  fillMissingPlannerDefaults,
  getCatalogCandidates,
  getEnabledCategoriesFromModules,
  inferPlannerRoomType,
  moduleKeyOfDeviceType,
  normalizeEnabledCategories,
  PLANNER_ECOSYSTEM_OPTIONS,
  PLANNER_MODULE_KEYS,
  plannerModulesToSummary,
  validatePlannerModulesInput,
  type PlannerCatalogItem,
  type PlannerModuleKey,
  type PlannerModules,
  type PlannerPoint,
  type PlannerQuoteSummary,
  type PlannerRoom,
} from '@/lib/owner-planner'
import { getPayloadClient } from '@/lib/payload'
import { markerFileId } from '@/lib/point-markers'
import { parseDefaults, type ProjectDefaults } from '@/lib/point-map-items'
import {
  buildPointElements,
  compactScene,
  isPointElement,
  markerFile,
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type SceneEl,
  type SceneFile,
} from '@/lib/point-scene'
import { pickOwnerCatalogUnitPrice } from '@/lib/express-plan'
import { readableError } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import type { User } from '@/payload-types'

export type ProjectPlannerState = {
  projectId: string
  projectName: string
  platform: string | null
  sheetWidth: number
  sheetHeight: number
  hasRealRooms: boolean
  rooms: PlannerRoom[]
  points: PlannerPoint[]
  modules: PlannerModules
  /** 无损启用类别集合（Issue #799）：仅启用类别展示于 2D 图并计入草稿报价单 */
  enabledCategories: PlannerModuleKey[]
  /** 当前项目 `pointMap` 中实际包含的全部点位类别集合 */
  presentCategories: PlannerModuleKey[]
  defaults: ProjectDefaults
  quoteId: string | null
  quoteTitle: string | null
  quoteTotal: number
  quote: PlannerQuoteSummary
  updatedAt: string
}

export type PlannerServiceOutcome<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string }

/** 在事务回调内抛出以触发 Postgres `withProjectLock` 完整原子回滚。 */
class PlannerHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message)
    this.name = 'PlannerHttpError'
  }
}

/** `buildModularPlanPoints` 会直接生成并管理的规范设备类型集合；其余设备行在合并草稿报价时予以保留。 */
export const PLANNER_MANAGED_DEVICE_TYPES = new Set<string>([
  'spotlight',
  'downlight',
  'track-light',
  'light-strip',
  'ceiling-light',
  'switch-3',
  'switch-2',
  'camera',
  'ap-node',
  'ac-router',
  'curtain-track',
  'smart-lock',
  'motion-sensor',
  'water-sensor',
  'smoke-sensor',
  'gateway',
])

/** 将真实 `Products` 目录投影为严格默认拒绝的白名单列表（绝不下发成本、原链接或口令原文）。 */
export function projectCatalogToPlannerItems(raw: CatalogProduct[]): PlannerCatalogItem[] {
  return raw
    .filter((p) => p.status === 'active' && Boolean(p.deviceType) && typeof p.price === 'number')
    .map((p) => {
      const unitPrice = pickOwnerCatalogUnitPrice(p)
      return {
        id: p.id,
        name: p.shortName || p.name,
        sku: p.sku || '',
        deviceType: p.deviceType!,
        priceYuan: unitPrice > 0 ? Math.round(unitPrice) : 0,
        unit: p.unit || '个',
        brand: p.brand?.name ?? null,
        imageUrl: p.image?.url ?? null,
        hasJdLink: Boolean(p.hasJdLink),
        hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
        hasTaobaoTpwd: Boolean(p.hasTaobao),
      }
    })
}

export async function loadPlannerCatalog(): Promise<PlannerCatalogItem[]> {
  const raw = await getCatalog().catch(() => [])
  return projectCatalogToPlannerItems(raw)
}

function extractSheetFrame(pointMap: unknown): {
  sheetId: string | null
  originX: number
  originY: number
  width: number
  height: number
  rooms: PlannerRoom[]
} {
  const scene = normalizeScene(pointMap as never)
  const sheets = sceneSheets(scene.elements, scene.files)
  const primary = sheets[0] ?? null
  const areas = sceneAreas(scene.elements, sheets)
  const sheetAreas = primary ? areas.filter((a) => !a.sheetId || a.sheetId === primary.id) : areas

  const originX = primary?.x ?? 0
  const originY = primary?.y ?? 0
  let width = primary && primary.width > 0 ? primary.width : 1000
  let height = primary && primary.height > 0 ? primary.height : 680

  if (!primary && sheetAreas.length > 0) {
    width = Math.max(400, ...sheetAreas.map((a) => a.x + a.width + 40))
    height = Math.max(300, ...sheetAreas.map((a) => a.y + a.height + 40))
  }

  const rooms: PlannerRoom[] = sheetAreas.slice(0, 60).map((a, idx) => ({
    id: a.id || `area-${idx}`,
    name: a.name || `空间${idx + 1}`,
    roomType: inferPlannerRoomType(a.name || '', a.areaType),
    x: Math.round((a.x - originX) * 10) / 10,
    y: Math.round((a.y - originY) * 10) / 10,
    width: Math.max(40, Math.round(a.width * 10) / 10),
    height: Math.max(40, Math.round(a.height * 10) / 10),
  }))

  return {
    sheetId: primary?.id ?? null,
    originX,
    originY,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
    rooms,
  }
}

function hasPersistedPlannerModules(pointMap: unknown): boolean {
  const appState =
    pointMap && typeof pointMap === 'object'
      ? ((pointMap as { appState?: Record<string, unknown> }).appState ?? {})
      : {}
  return Boolean(validatePlannerModulesInput(appState.ownerPlannerModules))
}

function readPersistedModules(pointMap: unknown, platform?: string | null): PlannerModules {
  const appState =
    pointMap && typeof pointMap === 'object'
      ? ((pointMap as { appState?: Record<string, unknown> }).appState ?? {})
      : {}
  const validated = validatePlannerModulesInput(appState.ownerPlannerModules)
  if (validated) return validated

  const ecosystem =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.platformName === platform)?.key ??
    DEFAULT_PLANNER_MODULES.ecosystem
  return { ...DEFAULT_PLANNER_MODULES, ecosystem }
}

function pointsFromExistingScene(
  pointMap: unknown,
  sheetId: string | null,
  originX: number,
  originY: number,
  width: number,
  height: number,
  rooms: PlannerRoom[],
): PlannerPoint[] {
  const scene = normalizeScene(pointMap as never)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const pts = scenePoints(scene.elements, sheets, areas).filter(
    (p) => !sheetId || !p.sheetId || p.sheetId === sheetId,
  )
  const roomById = new Map(rooms.map((r) => [r.id, r]))
  return pts.slice(0, 400).map((p, idx) => {
    const moduleKey = moduleKeyOfDeviceType(p.deviceType)
    const rx = Math.min(0.98, Math.max(0.02, (p.cx - originX) / width))
    const ry = Math.min(0.98, Math.max(0.02, (p.cy - originY) / height))
    const r = p.areaId ? roomById.get(p.areaId) : undefined
    return {
      id: p.id || `pt-${idx + 1}`,
      code: p.code || `P${idx + 1}`,
      roomId: r?.id ?? '',
      roomName: r?.name ?? '全屋',
      deviceType: p.deviceType || 'other',
      label: deviceTypeOf(p.deviceType)?.name ?? (p.deviceType || '智能设备'),
      moduleKey,
      rx: Math.round(rx * 10000) / 10000,
      ry: Math.round(ry * 10000) / 10000,
    }
  })
}

function buildStateFromDocs(params: {
  project: {
    id: string
    name?: string | null
    platform?: string | null
    pointMap?: unknown
    defaultProducts?: unknown
    updatedAt?: string | null
  }
  quoteDoc: {
    id: string
    title?: string | null
    total?: number | null
  } | null
  catalog: PlannerCatalogItem[]
  forceGeneratedPoints?: PlannerPoint[]
}): ProjectPlannerState {
  const { project, quoteDoc, catalog } = params
  const frame = extractSheetFrame(project.pointMap)
  const modules = readPersistedModules(project.pointMap, project.platform)
  const defaults = parseDefaults(project.defaultProducts)
  const rawPoints =
    params.forceGeneratedPoints ??
    (frame.rooms.length > 0
      ? pointsFromExistingScene(
          project.pointMap,
          frame.sheetId,
          frame.originX,
          frame.originY,
          frame.width,
          frame.height,
          frame.rooms,
        )
      : [])
  const points =
    rawPoints.length > 0
      ? rawPoints
      : frame.rooms.length > 0
        ? buildModularPlanPoints(frame.rooms, modules, frame.width, frame.height)
        : []

  const presentSet = new Set(points.map((p) => p.moduleKey))
  const presentCategories = PLANNER_MODULE_KEYS.filter((k) => presentSet.has(k))
  const enabledCategories = Array.isArray(modules.enabledCategories)
    ? modules.enabledCategories
    : presentCategories.length > 0
      ? presentCategories
      : getEnabledCategoriesFromModules(modules)
  const enabledSet = new Set(enabledCategories)
  const activePoints = points.filter((p) => enabledSet.has(p.moduleKey))

  const quote = computeModularQuote(activePoints, catalog, defaults, modules)
  return {
    projectId: String(project.id),
    projectName: project.name || '我的智能家居方案',
    platform: project.platform ?? null,
    sheetWidth: frame.width,
    sheetHeight: frame.height,
    hasRealRooms: frame.rooms.length > 0,
    rooms: frame.rooms,
    points,
    modules,
    enabledCategories,
    presentCategories,
    defaults,
    quoteId: quoteDoc ? String(quoteDoc.id) : null,
    quoteTitle: quoteDoc?.title ?? null,
    quoteTotal:
      quoteDoc && typeof quoteDoc.total === 'number' && Number.isFinite(quoteDoc.total)
        ? Math.round(quoteDoc.total)
        : quote.totalPriceYuan,
    quote,
    updatedAt: project.updatedAt || new Date().toISOString(),
  }
}

export async function loadProjectPlannerState(
  user: User,
  projectId: string,
): Promise<PlannerServiceOutcome<{ state: ProjectPlannerState; catalog: PlannerCatalogItem[] }>> {
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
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
        updatedAt: true,
      },
    })
    .catch((err: unknown) => {
      const status = (err as { status?: number })?.status
      if (status === 403) return 'FORBIDDEN' as const
      return null
    })

  if (project === 'FORBIDDEN') return { ok: false, status: 403, error: '无权访问该项目' }
  if (!project) return { ok: false, status: 404, error: '项目不存在或无权访问' }

  const [quotesRes, catalog] = await Promise.all([
    payload
      .find({
        collection: 'quotes',
        where: { project: { equals: String(project.id) } },
        sort: '-updatedAt',
        limit: 1,
        depth: 0,
        user,
        overrideAccess: false,
        select: { title: true, total: true },
      })
      .catch(() => ({ docs: [] })),
    loadPlannerCatalog(),
  ])

  const quoteDoc = (quotesRes.docs[0] ?? null) as {
    id: string
    title?: string | null
    total?: number | null
  } | null

  return {
    ok: true,
    status: 200,
    data: {
      state: buildStateFromDocs({ project, quoteDoc, catalog }),
      catalog,
    },
  }
}

function buildQuoteItemsFromPlanner(
  quote: PlannerQuoteSummary,
  rawCatalogById: Map<string, CatalogProduct>,
) {
  return quote.lines
    .filter((line) => line.productId && rawCatalogById.has(line.productId))
    .sort(
      (a, b) => DEVICE_TYPE_ORDER.indexOf(a.deviceType) - DEVICE_TYPE_ORDER.indexOf(b.deviceType),
    )
    .map((line) => {
      const prod = rawCatalogById.get(line.productId!)!
      const price = line.unitPriceYuan !== null && line.unitPriceYuan > 0 ? line.unitPriceYuan : 0
      return {
        product: prod.id,
        deviceType: prod.deviceType ?? line.deviceType,
        image: prod.image?.id ?? null,
        name: prod.name,
        shortName: prod.shortName ?? null,
        sku: prod.sku,
        unit: prod.unit,
        price,
        pricePending: line.pricePending || !(price > 0),
        quantity: line.quantity,
      }
    })
}

/**
 * 将规划台新计算的报价明细合并到已有草稿报价单：
 * - 完整保留所有手工自定义行（无 `product` 关联）；
 * - 完整保留非规划台托管设备类型的已关联商品行（如插座、充电桩、VRF 控制器等）；
 * - 规划台托管设备类型按最新方案整体更新。
 */
export function mergePlannerQuoteItems(
  existingItems: unknown,
  plannerItems: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const existing = Array.isArray(existingItems)
    ? (existingItems as Array<Record<string, unknown>>)
    : []
  const preserved: Array<Record<string, unknown>> = []
  for (const row of existing) {
    if (!row || typeof row !== 'object') continue
    const hasProduct = Boolean(relId(row.product))
    if (!hasProduct) {
      preserved.push(row)
      continue
    }
    const dt = typeof row.deviceType === 'string' ? row.deviceType : ''
    if (!dt || !PLANNER_MANAGED_DEVICE_TYPES.has(dt)) {
      preserved.push(row)
    }
  }
  return [...plannerItems, ...preserved]
}

function hasPlannerLayoutChange(prev: PlannerModules, next: PlannerModules): boolean {
  return (
    prev.lightingMode !== next.lightingMode ||
    prev.securityCamera !== next.securityCamera ||
    prev.wholeHomeWifi !== next.wholeHomeWifi ||
    prev.electricCurtain !== next.electricCurtain ||
    prev.smartLock !== next.smartLock ||
    prev.sensors !== next.sensors
  )
}

function isPlannerManagedElement(el: SceneEl): boolean {
  const cd = (el.customData ?? {}) as Record<string, unknown>
  return cd.plannerManaged === true || String(el.id ?? '').startsWith('planner-')
}

/**
 * 持久化更新真实项目规划状态：
 * - `modules`：基于项目真实房间集合重算规范 `type: 'image'` 2D 点位并写回 `projects.pointMap` / `platform` / `needSummary`；
 *   若主图纸含非规划台托管的手工/AI 点位且未传 `confirmOverwrite: true`，返回 `409`；
 * - `swap`：校验 `isDeviceType()` 白名单与真实在售 `Products` 记录并写回 `projects.defaultProducts`；
 * - 每次更新同步写回项目关联的草稿 `quotes` 文档（保留手工行与已有备注，由服务端 hook 重算总价）；
 *   若最新报价非草稿或已关联已签合同，事务内抛错并完整回滚 `projects` 与 `quotes`。
 */
export async function persistProjectPlannerUpdate(
  user: User,
  projectId: string,
  rawBody: unknown,
): Promise<PlannerServiceOutcome<{ state: ProjectPlannerState; catalog: PlannerCatalogItem[] }>> {
  const payload = await getPayloadClient()
  try {
    return await withProjectLock(payload, projectId, (req) =>
      persistProjectPlannerUpdateUnlocked(payload, user, projectId, rawBody, req),
    )
  } catch (err) {
    if (err instanceof PlannerHttpError) {
      return {
        ok: false,
        status: err.status,
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
      }
    }
    const status = (err as { status?: number })?.status
    if (status === 404) return { ok: false, status: 404, error: '项目不存在或无权访问' }
    if (status === 403) {
      return { ok: false, status: 403, error: readableError(err, '没有权限修改该项目或报价已锁定') }
    }
    if (status === 400 || status === 409) {
      return { ok: false, status, error: readableError(err, '请求参数无效或数据已冲突') }
    }
    console.error('[owner-planner] persist failed', err)
    return { ok: false, status: 500, error: readableError(err, '保存到数据库失败，请稍后重试') }
  }
}

async function persistProjectPlannerUpdateUnlocked(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  user: User,
  projectId: string,
  rawBody: unknown,
  req: Pick<PayloadRequest, 'transactionID'>,
): Promise<PlannerServiceOutcome<{ state: ProjectPlannerState; catalog: PlannerCatalogItem[] }>> {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new PlannerHttpError(400, '请求参数格式不正确')
  }
  const body = rawBody as Record<string, unknown>

  const nextModulesInput =
    body.modules !== undefined ? validatePlannerModulesInput(body.modules) : undefined
  if (body.modules !== undefined && !nextModulesInput) {
    throw new PlannerHttpError(400, '方案模块参数无效')
  }

  let swapReq: { deviceType: string; productId: string } | null = null
  if (body.swap !== undefined && body.swap !== null) {
    const s = body.swap as Record<string, unknown>
    const dt = typeof s.deviceType === 'string' ? s.deviceType.trim() : ''
    const pid = typeof s.productId === 'string' ? s.productId.trim() : ''
    if (!dt || !pid) {
      throw new PlannerHttpError(400, '更换商品参数无效')
    }
    if (!isDeviceType(dt)) {
      throw new PlannerHttpError(400, '设备类型不在支持范围内')
    }
    swapReq = { deviceType: dt, productId: pid }
  }

  const nextEnabledCategoriesInput =
    body.enabledCategories !== undefined
      ? normalizeEnabledCategories(body.enabledCategories)
      : undefined
  if (body.enabledCategories !== undefined && nextEnabledCategoriesInput === undefined) {
    throw new PlannerHttpError(400, '启用类别参数无效')
  }

  const confirmOverwrite = body.confirmOverwrite === true

  if (!nextModulesInput && !swapReq && nextEnabledCategoriesInput === undefined) {
    throw new PlannerHttpError(400, '请提供要更新的方案模块、启用类别或更换的商品')
  }

  const project = await payload.findByID({
    collection: 'projects',
    id: projectId,
    depth: 0,
    user,
    overrideAccess: false,
    req,
    select: {
      name: true,
      platform: true,
      pointMap: true,
      defaultProducts: true,
      needSummary: true,
      updatedAt: true,
    },
  })

  if (!project) {
    throw new PlannerHttpError(404, '项目不存在或无权访问')
  }

  const existingQuotes = await payload.find({
    collection: 'quotes',
    where: { project: { equals: String(project.id) } },
    sort: '-updatedAt',
    limit: 1,
    depth: 0,
    user,
    overrideAccess: false,
    req,
    select: { id: true, title: true, status: true, items: true, notes: true, total: true },
  })
  const existingQuote = (existingQuotes.docs[0] ?? null) as {
    id: string
    title?: string | null
    status?: string | null
    items?: unknown
    notes?: string | null
    total?: number | null
  } | null

  if (existingQuote && existingQuote.status && existingQuote.status !== 'draft') {
    throw new PlannerHttpError(
      409,
      '当前项目最新报价已不是草稿状态，已锁定保护；如需修改请先退回草稿或新建报价单',
      'QUOTE_LOCKED',
    )
  }

  const rawCatalog = await getCatalog().catch(() => [])
  const rawCatalogById = new Map(rawCatalog.map((p) => [p.id, p]))
  const catalog = projectCatalogToPlannerItems(rawCatalog)

  const defaults = parseDefaults(project.defaultProducts)
  const prevModules = readPersistedModules(project.pointMap, project.platform)
  const baseModules = nextModulesInput ?? prevModules
  const effectiveEnabledCategories =
    nextEnabledCategoriesInput !== undefined
      ? nextEnabledCategoriesInput
      : nextModulesInput?.enabledCategories !== undefined
        ? nextModulesInput.enabledCategories
        : prevModules.enabledCategories
  const modules: PlannerModules =
    effectiveEnabledCategories !== undefined
      ? {
          ...baseModules,
          enabledCategories: effectiveEnabledCategories,
          ...(nextEnabledCategoriesInput !== undefined
            ? {
                securityCamera: effectiveEnabledCategories.includes('camera'),
                wholeHomeWifi: effectiveEnabledCategories.includes('wifi'),
                electricCurtain: effectiveEnabledCategories.includes('curtain'),
                smartLock: effectiveEnabledCategories.includes('lock'),
                sensors: effectiveEnabledCategories.includes('sensor'),
              }
            : {}),
        }
      : baseModules

  if (swapReq) {
    const targetProduct = rawCatalogById.get(swapReq.productId)
    if (!targetProduct || targetProduct.status !== 'active') {
      throw new PlannerHttpError(400, '所选商品不存在或已下架')
    }
    const candidates = getCatalogCandidates(swapReq.deviceType, catalog, modules.ecosystem)
    if (!candidates.some((c) => c.id === swapReq!.productId)) {
      throw new PlannerHttpError(400, '所选商品与该设备品类不匹配')
    }
    defaults[swapReq.deviceType] = swapReq.productId
  }

  const frame = extractSheetFrame(project.pointMap)
  const scene = normalizeScene(project.pointMap as never)
  const nextAppState = {
    ...(scene.appState ?? {}),
    ownerPlannerModules: modules,
  }

  const hasPersisted = hasPersistedPlannerModules(project.pointMap)
  const existingPrimaryPoints = pointsFromExistingScene(
    project.pointMap,
    frame.sheetId,
    frame.originX,
    frame.originY,
    frame.width,
    frame.height,
    frame.rooms,
  )
  const isFirstSaveWithoutPoints = Boolean(
    nextModulesInput && !hasPersisted && existingPrimaryPoints.length === 0,
  )
  const shouldReplacePoints = Boolean(
    nextModulesInput &&
    frame.rooms.length > 0 &&
    (hasPlannerLayoutChange(prevModules, modules) || isFirstSaveWithoutPoints),
  )

  let nextElements: SceneEl[] = scene.elements
  const nextFiles: Record<string, SceneFile> = { ...scene.files }
  let finalPoints: PlannerPoint[]

  if (shouldReplacePoints) {
    const sheets = sceneSheets(scene.elements, scene.files)
    const areas = sceneAreas(scene.elements, sheets)
    const primaryPoints = scenePoints(scene.elements, sheets, areas).filter(
      (p) => !frame.sheetId || !p.sheetId || p.sheetId === frame.sheetId,
    )
    // Issue #799 r2 (🔴-R2)：若启用了无损 enabledCategories 且仅切换照明模式（无主灯 ↔ 有主灯），
    // 仅重排 lighting / switch 点位，100% 无损保留 camera / wifi / curtain / lock / sensor / gateway 原坐标与 productId。
    const onlyLightingChanged = Boolean(
      effectiveEnabledCategories !== undefined &&
      prevModules.lightingMode !== modules.lightingMode &&
      existingPrimaryPoints.length > 0,
    )
    const shouldReplacePoint = (deviceType: string | null | undefined) => {
      if (!onlyLightingChanged) return true
      const mk = moduleKeyOfDeviceType(deviceType)
      return mk === 'lighting' || mk === 'switch'
    }
    const targetPrimaryPoints = primaryPoints.filter((p) => shouldReplacePoint(p.deviceType))
    const primaryPointIdSet = new Set(targetPrimaryPoints.map((p) => p.id))
    const hasManualOrAiPoints = scene.elements.some(
      (el) => primaryPointIdSet.has(el.id) && !isPlannerManagedElement(el),
    )
    if (hasManualOrAiPoints && !confirmOverwrite) {
      throw new PlannerHttpError(
        409,
        '当前图纸包含手工或 AI 点位，切换方案将重新布设这些点位，请确认是否覆盖',
        'CONFIRM_OVERWRITE_POINTS',
      )
    }

    const generatedAll = buildModularPlanPoints(
      frame.rooms,
      onlyLightingChanged
        ? {
            ...modules,
            securityCamera: true,
            wholeHomeWifi: true,
            electricCurtain: true,
            smartLock: true,
            sensors: true,
          }
        : modules,
      frame.width,
      frame.height,
    )
    const generatedToInsert = onlyLightingChanged
      ? generatedAll.filter((pt) => pt.moduleKey === 'lighting' || pt.moduleKey === 'switch')
      : generatedAll
    const preservedExistingPoints = onlyLightingChanged
      ? existingPrimaryPoints.filter((pt) => !shouldReplacePoint(pt.deviceType))
      : []
    finalPoints = [...preservedExistingPoints, ...generatedToInsert]
    const previewQuote = computeModularQuote(generatedToInsert, catalog, defaults, modules)
    const resolvedProductByType = new Map<string, string>()
    for (const line of previewQuote.lines) {
      if (line.productId) resolvedProductByType.set(line.deviceType, line.productId)
    }

    const replacedGroupIds = new Set<string>()
    for (const el of scene.elements) {
      if (primaryPointIdSet.has(el.id) && Array.isArray(el.groupIds)) {
        for (const gid of el.groupIds) if (gid) replacedGroupIds.add(gid)
      }
    }
    const keptElements = scene.elements.filter((el) => {
      if (primaryPointIdSet.has(el.id)) return false
      if (
        el.type === 'text' &&
        (el.customData as { kind?: string } | undefined)?.kind === 'label' &&
        Array.isArray(el.groupIds) &&
        el.groupIds.some((gid) => replacedGroupIds.has(gid))
      ) {
        return false
      }
      return true
    })

    const addedPointEls: SceneEl[] = []
    const stamp = Date.now().toString(36)
    for (const pt of generatedToInsert) {
      const deviceType = isDeviceType(pt.deviceType) ? pt.deviceType : 'other'
      const mId = markerFileId(deviceType)
      if (!nextFiles[mId]) nextFiles[mId] = markerFile(deviceType)
      const cx = Math.round((frame.originX + pt.rx * frame.width) * 10) / 10
      const cy = Math.round((frame.originY + pt.ry * frame.height) * 10) / 10
      const productId = defaults[deviceType] ?? resolvedProductByType.get(deviceType) ?? null
      const [markerEl, labelEl] = buildPointElements({
        deviceType,
        cx,
        cy,
        code: pt.code,
        productId,
      })
      const plannerSuffix = `${pt.id}-${stamp}`
      addedPointEls.push({
        ...markerEl,
        id: `planner-${plannerSuffix}`,
        customData: {
          ...markerEl.customData,
          kind: 'point',
          plannerManaged: true,
          ...(frame.sheetId ? { sheetId: frame.sheetId } : {}),
          ...(pt.roomId ? { areaId: pt.roomId } : {}),
        },
      })
      if (labelEl) {
        addedPointEls.push({
          ...labelEl,
          id: `planner-lbl-${plannerSuffix}`,
        })
      }
    }
    nextElements = [...keptElements, ...addedPointEls]
  } else {
    finalPoints = pointsFromExistingScene(
      project.pointMap,
      frame.sheetId,
      frame.originX,
      frame.originY,
      frame.width,
      frame.height,
      frame.rooms,
    )
    const ecosystemChanged = Boolean(
      nextModulesInput && nextModulesInput.ecosystem !== prevModules.ecosystem,
    )
    if (swapReq || ecosystemChanged) {
      const resolvedByType = new Map<string, string | null>()
      if (ecosystemChanged) {
        const previewQuote = computeModularQuote(finalPoints, catalog, defaults, modules)
        for (const line of previewQuote.lines) {
          resolvedByType.set(line.deviceType, line.productId)
        }
      }
      if (swapReq) {
        resolvedByType.set(swapReq.deviceType, swapReq.productId)
      }

      nextElements = scene.elements.map((el) => {
        if (!isPointElement(el)) return el
        const dt = typeof el.customData?.deviceType === 'string' ? el.customData.deviceType : ''
        if (!dt) return el
        if (swapReq && dt === swapReq.deviceType) {
          return {
            ...el,
            customData: { ...(el.customData ?? {}), productId: swapReq.productId },
          }
        }
        if (ecosystemChanged && (PLANNER_MANAGED_DEVICE_TYPES.has(dt) || resolvedByType.has(dt))) {
          const nextProductId = resolvedByType.has(dt)
            ? (resolvedByType.get(dt) ?? null)
            : (defaults[dt] ?? null)
          const nextCustomData: Record<string, unknown> = { ...(el.customData ?? {}) }
          if (nextProductId) {
            nextCustomData.productId = nextProductId
          } else {
            delete nextCustomData.productId
          }
          return { ...el, customData: nextCustomData }
        }
        return el
      })
    }
  }

  const nextPointMap = compactScene(nextElements, nextFiles, nextAppState)
  const ecoPlatform =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === modules.ecosystem)?.platformName ??
    project.platform ??
    undefined

  // Issue #805：为项目中已存在但尚未绑定的设备品类自动配齐 1 款真实正价在售默认产品（尊重用户已有选型不覆盖）。
  const resolvedDefaults = fillMissingPlannerDefaults(
    defaults,
    finalPoints.map((pt) => pt.deviceType),
    catalog,
    modules.ecosystem,
  )

  const quoteSummary = computeModularQuote(
    Array.isArray(modules.enabledCategories)
      ? finalPoints.filter((pt) => modules.enabledCategories!.includes(pt.moduleKey))
      : finalPoints,
    catalog,
    resolvedDefaults,
    modules,
  )
  const quoteItems = buildQuoteItemsFromPlanner(quoteSummary, rawCatalogById)

  const existingSummary = typeof project.needSummary === 'string' ? project.needSummary.trim() : ''
  const shouldUpdateSummary = !existingSummary || existingSummary.startsWith('规划配置：')

  await payload.update({
    collection: 'projects',
    id: String(project.id),
    user,
    overrideAccess: false,
    depth: 0,
    req,
    data: {
      pointMap: nextPointMap as never,
      defaultProducts: resolvedDefaults as never,
      ...(ecoPlatform ? { platform: ecoPlatform as never } : {}),
      ...(shouldUpdateSummary ? { needSummary: plannerModulesToSummary(modules) } : {}),
    },
  })

  let syncedQuote: { id: string; title?: string | null; total?: number | null } | null = null
  if (existingQuote) {
    const mergedItems = mergePlannerQuoteItems(existingQuote.items, quoteItems)
    const existingNotes = typeof existingQuote.notes === 'string' ? existingQuote.notes.trim() : ''
    const nextNotes = existingNotes
      ? existingNotes
      : `由智能规划实时同步（${quoteSummary.lightingLabel} · ${quoteSummary.ecosystemLabel}）；${quoteSummary.pendingLineCount > 0 ? `另有 ${quoteSummary.pendingLineCount} 项待选型。` : '全部已匹配在售商品。'}`
    syncedQuote = (await payload.update({
      collection: 'quotes',
      id: String(existingQuote.id),
      user,
      overrideAccess: false,
      depth: 0,
      req,
      data: {
        items: mergedItems as never,
        notes: nextNotes,
      },
    })) as { id: string; title?: string | null; total?: number | null }
  } else if (existingQuote === null && quoteItems.length > 0) {
    const cleanName = (project.name || '智能家居方案').replace(/^【[^】]*】/, '').trim()
    syncedQuote = (await payload.create({
      collection: 'quotes',
      user,
      overrideAccess: false,
      depth: 0,
      req,
      data: {
        title: `${cleanName} 智能家居报价`,
        project: String(project.id),
        status: 'draft',
        items: quoteItems as never,
        fees: [],
        discount: 0,
        notes: `由智能规划生成（${quoteSummary.lightingLabel} · ${quoteSummary.ecosystemLabel}）`,
      },
    })) as { id: string; title?: string | null; total?: number | null }
  }

  const state = buildStateFromDocs({
    project: {
      id: String(project.id),
      name: project.name,
      platform: ecoPlatform ?? project.platform,
      pointMap: nextPointMap,
      defaultProducts: resolvedDefaults,
      updatedAt: new Date().toISOString(),
    },
    quoteDoc: syncedQuote,
    catalog,
    forceGeneratedPoints: finalPoints,
  })

  return { ok: true, status: 200, data: { state, catalog } }
}
