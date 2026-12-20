import type { PayloadRequest } from 'payload'
import { getCatalog, type CatalogProduct } from '@/lib/cached-data'
import { DEVICE_TYPE_ORDER } from '@/lib/device-types'
import {
  buildModularPlanPoints,
  computeModularQuote,
  DEFAULT_PLANNER_MODULES,
  getCatalogCandidates,
  inferPlannerRoomType,
  PLANNER_ECOSYSTEM_OPTIONS,
  plannerModulesToSummary,
  validatePlannerModulesInput,
  type PlannerCatalogItem,
  type PlannerModules,
  type PlannerPoint,
  type PlannerQuoteSummary,
  type PlannerRoom,
} from '@/lib/owner-planner'
import { getPayloadClient } from '@/lib/payload'
import { parseDefaults, type ProjectDefaults } from '@/lib/point-map-items'
import {
  compactScene,
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type SceneEl,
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
  defaults: ProjectDefaults
  quoteId: string | null
  quoteTitle: string | null
  quoteTotal: number
  quote: PlannerQuoteSummary
  updatedAt: string
}

export type PlannerServiceOutcome<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string }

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
    const dt = (p.deviceType || 'other').toLowerCase()
    const moduleKey =
      dt.includes('camera') || dt.includes('ipc')
        ? 'camera'
        : dt.includes('ap') || dt.includes('router') || dt.includes('wifi')
          ? 'wifi'
          : dt.includes('curtain') || dt.includes('blind')
            ? 'curtain'
            : dt.includes('lock')
              ? 'lock'
              : dt.includes('sensor') ||
                  dt.includes('pir') ||
                  dt.includes('leak') ||
                  dt.includes('smoke')
                ? 'sensor'
                : dt.includes('gateway') || dt.includes('hub') || dt.includes('touch-panel')
                  ? 'gateway'
                  : dt.includes('switch')
                    ? 'switch'
                    : 'lighting'
    const rx = Math.min(0.98, Math.max(0.02, (p.cx - originX) / width))
    const ry = Math.min(0.98, Math.max(0.02, (p.cy - originY) / height))
    const r = p.areaId ? roomById.get(p.areaId) : undefined
    return {
      id: p.id || `pt-${idx + 1}`,
      code: p.code || `P${idx + 1}`,
      roomId: r?.id ?? '',
      roomName: r?.name ?? '全屋',
      deviceType: p.deviceType || 'other',
      label: p.deviceType || '智能设备',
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

  const quote = computeModularQuote(points, catalog, defaults, modules)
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
 * 持久化更新真实项目规划状态：
 * - `modules`：基于项目真实房间集合重算 2D 点位并写回 `projects.pointMap` / `platform` / `needSummary`；
 * - `swap`：校验真实在售 `Products` 记录并写回 `projects.defaultProducts`；
 * - 每次更新同步写回项目关联的真实 `quotes` 文档（由服务端 hook 重算总价，锁定已签约合同）。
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
    const status = (err as { status?: number })?.status
    if (status === 404) return { ok: false, status: 404, error: '项目不存在或无权访问' }
    if (status === 403) return { ok: false, status: 403, error: '没有权限修改该项目' }
    throw err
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
    return { ok: false, status: 400, error: '请求参数格式不正确' }
  }
  const body = rawBody as Record<string, unknown>

  const nextModulesInput =
    body.modules !== undefined ? validatePlannerModulesInput(body.modules) : undefined
  if (body.modules !== undefined && !nextModulesInput) {
    return { ok: false, status: 400, error: '方案模块参数无效' }
  }

  let swapReq: { deviceType: string; productId: string } | null = null
  if (body.swap !== undefined && body.swap !== null) {
    const s = body.swap as Record<string, unknown>
    if (
      typeof s.deviceType !== 'string' ||
      !s.deviceType.trim() ||
      typeof s.productId !== 'string' ||
      !s.productId.trim()
    ) {
      return { ok: false, status: 400, error: '更换商品参数无效' }
    }
    swapReq = { deviceType: s.deviceType.trim(), productId: s.productId.trim() }
  }

  if (!nextModulesInput && !swapReq) {
    return { ok: false, status: 400, error: '请提供要更新的方案模块或更换的商品' }
  }

  const project = await payload
    .findByID({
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
        updatedAt: true,
      },
    })
    .catch((err: unknown) => {
      const status = (err as { status?: number })?.status
      if (status === 403) return 'FORBIDDEN' as const
      return null
    })

  if (project === 'FORBIDDEN') return { ok: false, status: 403, error: '没有权限修改该项目' }
  if (!project) return { ok: false, status: 404, error: '项目不存在或无权访问' }

  const rawCatalog = await getCatalog().catch(() => [])
  const rawCatalogById = new Map(rawCatalog.map((p) => [p.id, p]))
  const catalog = projectCatalogToPlannerItems(rawCatalog)

  const defaults = parseDefaults(project.defaultProducts)
  const modules = nextModulesInput ?? readPersistedModules(project.pointMap, project.platform)

  if (swapReq) {
    const targetProduct = rawCatalogById.get(swapReq.productId)
    if (!targetProduct || targetProduct.status !== 'active') {
      return { ok: false, status: 400, error: '所选商品不存在或已下架' }
    }
    const candidates = getCatalogCandidates(swapReq.deviceType, catalog, modules.ecosystem)
    if (!candidates.some((c) => c.id === swapReq!.productId)) {
      return { ok: false, status: 400, error: '所选商品与该设备品类不匹配' }
    }
    defaults[swapReq.deviceType] = swapReq.productId
  }

  const frame = extractSheetFrame(project.pointMap)
  const scene = normalizeScene(project.pointMap as never)
  const nextAppState = {
    ...(scene.appState ?? {}),
    ownerPlannerModules: modules,
  }

  let nextElements: SceneEl[] = scene.elements
  let finalPoints: PlannerPoint[]

  if (nextModulesInput && frame.rooms.length > 0) {
    finalPoints = buildModularPlanPoints(frame.rooms, modules, frame.width, frame.height)
    const nonPointElements = scene.elements.filter((el) => {
      const kind = (el as { customData?: { kind?: string } })?.customData?.kind
      const sid = (el as { customData?: { sheetId?: string } })?.customData?.sheetId
      if (kind !== 'point') return true
      if (frame.sheetId && sid && sid !== frame.sheetId) return true
      return false
    })
    const addedPointEls: SceneEl[] = finalPoints.map((pt) => {
      const x = Math.round((frame.originX + pt.rx * frame.width - 12) * 10) / 10
      const y = Math.round((frame.originY + pt.ry * frame.height - 12) * 10) / 10
      return {
        id: `planner-${pt.id}-${Date.now().toString(36)}`,
        type: 'ellipse',
        x,
        y,
        width: 24,
        height: 24,
        customData: {
          kind: 'point',
          ...(frame.sheetId ? { sheetId: frame.sheetId } : {}),
          deviceType: pt.deviceType,
          code: pt.code,
          pointCode: pt.code,
          areaId: pt.roomId || undefined,
        },
      } as unknown as SceneEl
    })
    nextElements = [...nonPointElements, ...addedPointEls]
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
  }

  const nextPointMap = compactScene(nextElements, scene.files, nextAppState)
  const ecoPlatform =
    PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === modules.ecosystem)?.platformName ??
    project.platform ??
    undefined

  const quoteSummary = computeModularQuote(finalPoints, catalog, defaults, modules)
  const quoteItems = buildQuoteItemsFromPlanner(quoteSummary, rawCatalogById)

  try {
    await payload.update({
      collection: 'projects',
      id: String(project.id),
      user,
      overrideAccess: false,
      depth: 0,
      req,
      data: {
        pointMap: nextPointMap as never,
        defaultProducts: defaults as never,
        ...(ecoPlatform ? { platform: ecoPlatform as never } : {}),
        needSummary: plannerModulesToSummary(modules),
      },
    })

    const existingQuotes = await payload.find({
      collection: 'quotes',
      where: { project: { equals: String(project.id) } },
      sort: '-updatedAt',
      limit: 1,
      depth: 0,
      user,
      overrideAccess: false,
      req,
      select: { id: true, title: true },
    })

    let syncedQuote: { id: string; title?: string | null; total?: number | null } | null = null
    if (existingQuotes.docs[0]) {
      syncedQuote = (await payload.update({
        collection: 'quotes',
        id: String(existingQuotes.docs[0].id),
        user,
        overrideAccess: false,
        depth: 0,
        req,
        data: {
          items: quoteItems as never,
          notes: `由 5 步规划台实时同步（${quoteSummary.lightingLabel} · ${quoteSummary.ecosystemLabel}）；${quoteSummary.pendingLineCount > 0 ? `另有 ${quoteSummary.pendingLineCount} 项待选型。` : '全部已匹配在售商品。'}`,
        },
      })) as { id: string; title?: string | null; total?: number | null }
    } else if (quoteItems.length > 0) {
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
          notes: `由 5 步规划台生成（${quoteSummary.lightingLabel} · ${quoteSummary.ecosystemLabel}）`,
        },
      })) as { id: string; title?: string | null; total?: number | null }
    }

    const state = buildStateFromDocs({
      project: {
        id: String(project.id),
        name: project.name,
        platform: ecoPlatform ?? project.platform,
        pointMap: nextPointMap,
        defaultProducts: defaults,
        updatedAt: new Date().toISOString(),
      },
      quoteDoc: syncedQuote,
      catalog,
      forceGeneratedPoints: finalPoints,
    })

    return { ok: true, status: 200, data: { state, catalog } }
  } catch (error) {
    const status = (error as { status?: number })?.status
    if (status === 403) {
      return { ok: false, status: 403, error: readableError(error, '该项目或报价已锁定，无权修改') }
    }
    console.error('[owner-planner] persist failed', error)
    return { ok: false, status: 500, error: readableError(error, '保存到数据库失败，请稍后重试') }
  }
}
