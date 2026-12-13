import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { coverageOverrides } from '@/lib/device-coverage'
import { categoryOfType, deviceTypeOf, isDeviceType } from '@/lib/device-types'
import { resolvePoint, parseDefaults, type ResolvableProduct } from '@/lib/point-map-items'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { projectDisplayName } from '@/lib/project-name'
import { resolveTwin3dStripFields } from '@/lib/twin3d-strip-path'
import type {
  EeveeAreaPayload,
  EeveePointPayload,
  EeveeProjectTwinPayload,
  EeveeSheetPayload,
  Twin3dQuoteContext,
  Twin3dShell,
  Twin3dStudioTheme,
  Twin3dVec2Mm,
} from '@/lib/twin3d-types'

export * from '@/lib/twin3d-types'

const FORBIDDEN_TOP_KEYS = new Set([
  'points',
  'pointMap',
  'quotes',
  'quote',
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'smartDevices',
  'products',
  'mep',
  'circuit',
])

const FORBIDDEN_FURNITURE_KEYS = new Set([
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'deviceType',
  'mep',
  'circuit',
])

function isVec2(v: unknown): v is Twin3dVec2Mm {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    Number.isFinite(v[0]) &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[1])
  )
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
const isFinNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPosNum = (v: unknown): v is number => isFinNum(v) && v > 0
const isNonNegNum = (v: unknown): v is number => isFinNum(v) && v >= 0

const WALL_TYPES = new Set(['exterior', 'interior', 'partition', 'half'])
const CUTAWAY_PRIORITIES = new Set(['auto', 'always_cut', 'never_cut'])
const OPENING_TYPES = new Set([
  'entry_door',
  'interior_door',
  'sliding_door',
  'garage_door',
  'archway',
  'standard_window',
  'bay_window',
  'floor_window',
])
const OPENING_TYPE_ALIASES: Record<string, Twin3dShell['openings'][number]['type']> = {
  door: 'interior_door',
  entry: 'entry_door',
  main_door: 'entry_door',
  front_door: 'entry_door',
  balcony_door: 'sliding_door',
  patio_door: 'sliding_door',
  window: 'standard_window',
  floor_to_ceiling_window: 'floor_window',
}
const ROOM_TYPES = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kitchen',
  'bathroom',
  'entry',
  'balcony',
  'hallway',
  'garage',
  'terrace',
  'porch',
  'laundry',
  'utility',
  'closet',
  'pool',
])
const ROOM_TYPE_ALIASES: Record<string, NonNullable<Twin3dShell['rooms']>[number]['type']> = {
  living_room: 'living',
  livingroom: 'living',
  master: 'master_bedroom',
  bath: 'bathroom',
  toilet: 'bathroom',
  restroom: 'bathroom',
  foyer: 'entry',
  entrance: 'entry',
  corridor: 'hallway',
  aisle: 'hallway',
  storage: 'closet',
  cloakroom: 'closet',
}

function normalizeOpeningType(raw: unknown): Twin3dShell['openings'][number]['type'] {
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase()
    if (OPENING_TYPES.has(key)) return key as Twin3dShell['openings'][number]['type']
    if (key in OPENING_TYPE_ALIASES) return OPENING_TYPE_ALIASES[key]
  }
  return 'interior_door'
}

function normalizeRoomType(raw: unknown): NonNullable<Twin3dShell['rooms']>[number]['type'] {
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase()
    if (ROOM_TYPES.has(key)) return key as NonNullable<Twin3dShell['rooms']>[number]['type']
    if (key in ROOM_TYPE_ALIASES) return ROOM_TYPE_ALIASES[key]
  }
  return 'living'
}

function normalizeBackdrop2d(
  raw: unknown,
  fallbackSize?: { width?: number; height?: number },
): Twin3dShell['backdrop2d'] | undefined {
  if (!isPlainRecord(raw) || !isNonEmptyStr(raw.imageUrl)) return undefined
  const imageUrl = raw.imageUrl.trim()
  const sourceWidth = isPosNum(raw.sourceWidth)
    ? raw.sourceWidth
    : isPosNum(raw.widthPx)
      ? raw.widthPx
      : isPosNum(raw.width)
        ? raw.width
        : isPosNum(fallbackSize?.width)
          ? fallbackSize.width
          : 1200
  const sourceHeight = isPosNum(raw.sourceHeight)
    ? raw.sourceHeight
    : isPosNum(raw.heightPx)
      ? raw.heightPx
      : isPosNum(raw.height)
        ? raw.height
        : isPosNum(fallbackSize?.height)
          ? fallbackSize.height
          : 800
  const out: NonNullable<Twin3dShell['backdrop2d']> = { imageUrl, sourceWidth, sourceHeight }
  if (
    isPlainRecord(raw.cropPx) &&
    isNonNegNum(raw.cropPx.left) &&
    isNonNegNum(raw.cropPx.top) &&
    isPosNum(raw.cropPx.right) &&
    isPosNum(raw.cropPx.bottom)
  ) {
    out.cropPx = {
      left: raw.cropPx.left,
      top: raw.cropPx.top,
      right: raw.cropPx.right,
      bottom: raw.cropPx.bottom,
    }
  }
  if (
    isPlainRecord(raw.wallBoundsPx) &&
    isFinNum(raw.wallBoundsPx.west) &&
    isFinNum(raw.wallBoundsPx.east) &&
    isFinNum(raw.wallBoundsPx.north) &&
    isFinNum(raw.wallBoundsPx.south)
  ) {
    out.wallBoundsPx = {
      west: raw.wallBoundsPx.west,
      east: raw.wallBoundsPx.east,
      north: raw.wallBoundsPx.north,
      south: raw.wallBoundsPx.south,
    }
  }
  if (
    isPlainRecord(raw.wallBoundsMm) &&
    isFinNum(raw.wallBoundsMm.minX) &&
    isFinNum(raw.wallBoundsMm.maxX) &&
    isFinNum(raw.wallBoundsMm.minY) &&
    isFinNum(raw.wallBoundsMm.maxY)
  ) {
    out.wallBoundsMm = {
      minX: raw.wallBoundsMm.minX,
      maxX: raw.wallBoundsMm.maxX,
      minY: raw.wallBoundsMm.minY,
      maxY: raw.wallBoundsMm.maxY,
    }
  }
  return out
}

function cleanStringRecord(raw: unknown): Record<string, string> | undefined {
  if (!isPlainRecord(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) out[k] = v.trim()
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** 禁止把 SKU、单价、成本或点位集合塞进 Projects.twin3d 纯空间白模壳 */
export function hasForbiddenShellCommerceData(raw: unknown): boolean {
  if (!isPlainRecord(raw)) return false
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_TOP_KEYS.has(key)) return true
  }
  if (Array.isArray(raw.furniture)) {
    for (const item of raw.furniture) {
      if (!isPlainRecord(item)) return true
      for (const k of Object.keys(item)) {
        if (FORBIDDEN_FURNITURE_KEYS.has(k)) return true
      }
    }
  }
  return false
}

export function isValidTwin3dShell(raw: unknown): raw is Twin3dShell {
  if (
    !isPlainRecord(raw) ||
    hasForbiddenShellCommerceData(raw) ||
    !Array.isArray(raw.walls) ||
    !raw.walls.length ||
    !Array.isArray(raw.openings)
  ) {
    return false
  }
  if (
    !raw.walls.every(
      (w) => isPlainRecord(w) && isNonEmptyStr(w.id) && isVec2(w.start) && isVec2(w.end),
    )
  ) {
    return false
  }
  if (
    !raw.openings.every(
      (o) =>
        isPlainRecord(o) &&
        isNonEmptyStr(o.id) &&
        isNonEmptyStr(o.wallId) &&
        isNonEmptyStr(o.type) &&
        typeof o.offsetAlongWall === 'number' &&
        Number.isFinite(o.offsetAlongWall),
    )
  ) {
    return false
  }
  if (
    raw.rooms !== undefined &&
    (!Array.isArray(raw.rooms) ||
      !raw.rooms.every(
        (r) =>
          isPlainRecord(r) &&
          isNonEmptyStr(r.id) &&
          isNonEmptyStr(r.name) &&
          isNonEmptyStr(r.type) &&
          Array.isArray(r.polygon) &&
          r.polygon.length >= 3 &&
          r.polygon.every(isVec2),
      ))
  ) {
    return false
  }
  if (
    raw.furniture !== undefined &&
    (!Array.isArray(raw.furniture) ||
      !raw.furniture.every(
        (item) =>
          isPlainRecord(item) &&
          isNonEmptyStr(item.id) &&
          isNonEmptyStr(item.assetId) &&
          isPlainRecord(item.placement) &&
          typeof item.placement.mode === 'string',
      ))
  ) {
    return false
  }
  return true
}

/**
 * 清洗并规范化存入 / 读出的纯空间 3D 壳：
 * - 白名单抽取建筑与白模软装字段；
 * - 分享模式下额外剥离 entityBindings（HA 内部实体绑定）。
 */
export function normalizeTwin3dShell(
  raw: unknown,
  opts?: { redactForShare?: boolean; fallbackBackdropSize?: { width?: number; height?: number } },
): Twin3dShell | null {
  if (!isValidTwin3dShell(raw)) return null
  const r = raw as Twin3dShell
  const shell: Twin3dShell = {
    walls: r.walls.map((w) => ({
      id: w.id,
      start: [w.start[0], w.start[1]],
      end: [w.end[0], w.end[1]],
      ...(typeof w.type === 'string' && WALL_TYPES.has(w.type) ? { type: w.type } : {}),
      ...(isPosNum(w.thickness) ? { thickness: w.thickness } : {}),
      ...(isPosNum(w.height) ? { height: w.height } : {}),
      ...(typeof w.cutawayPriority === 'string' && CUTAWAY_PRIORITIES.has(w.cutawayPriority)
        ? { cutawayPriority: w.cutawayPriority }
        : {}),
    })),
    openings: r.openings.map((o) => ({
      id: o.id,
      wallId: o.wallId,
      type: normalizeOpeningType(o.type),
      offsetAlongWall: o.offsetAlongWall,
      ...(isPosNum(o.width) ? { width: o.width } : {}),
      ...(isPosNum(o.height) ? { height: o.height } : {}),
      ...(isNonNegNum(o.sillHeight) ? { sillHeight: o.sillHeight } : {}),
      ...(o.swingSide === 'left' || o.swingSide === 'right' ? { swingSide: o.swingSide } : {}),
      ...(o.hingeAt === 'start' || o.hingeAt === 'end' ? { hingeAt: o.hingeAt } : {}),
      ...(isFinNum(o.openAngleDeg) && o.openAngleDeg >= 0 && o.openAngleDeg <= 160
        ? { openAngleDeg: o.openAngleDeg }
        : {}),
    })),
  }

  const normalizedBackdrop = normalizeBackdrop2d(r.backdrop2d, opts?.fallbackBackdropSize)
  if (normalizedBackdrop) {
    shell.backdrop2d = normalizedBackdrop
  }
  if (Array.isArray(r.rooms) && r.rooms.length > 0) {
    shell.rooms = r.rooms.map((rm) => ({
      id: rm.id,
      name: rm.name.trim() || rm.id,
      type: normalizeRoomType(rm.type),
      polygon: rm.polygon.map(([px, py]) => [px, py]),
      ...(isPosNum(rm.ceilingHeight) ? { ceilingHeight: rm.ceilingHeight } : {}),
      ...(isNonNegNum(rm.floorElevationMm) ? { floorElevationMm: rm.floorElevationMm } : {}),
      ...(typeof rm.isWetArea === 'boolean' ? { isWetArea: rm.isWetArea } : {}),
    }))
  }
  if (Array.isArray(r.furniture) && r.furniture.length > 0) {
    shell.furniture = r.furniture.map((item) => ({
      id: item.id,
      assetId: item.assetId,
      ...(typeof item.label === 'string' && item.label ? { label: item.label } : {}),
      ...(typeof item.roomId === 'string' && item.roomId ? { roomId: item.roomId } : {}),
      placement: { ...item.placement },
      ...(item.size && isPlainRecord(item.size) ? { size: { ...item.size } } : {}),
      ...(item.params && isPlainRecord(item.params) ? { params: { ...item.params } } : {}),
      ...(typeof item.sourceZoneId === 'string' && item.sourceZoneId
        ? { sourceZoneId: item.sourceZoneId }
        : {}),
    }))
  }
  if (Array.isArray(r.zones) && r.zones.length > 0) shell.zones = r.zones.map((z) => ({ ...z }))
  if (r.lightingDesignMode === 'main_light' || r.lightingDesignMode === 'no_main_light') {
    shell.lightingDesignMode = r.lightingDesignMode
  }
  if (r.acDesignMode === 'central' || r.acDesignMode === 'wall_split') {
    shell.acDesignMode = r.acDesignMode
  }
  if (r.standards && isPlainRecord(r.standards)) shell.standards = { ...r.standards }
  const cleanColors = cleanStringRecord(r.itemColorOverrides)
  if (cleanColors) shell.itemColorOverrides = cleanColors
  if (!opts?.redactForShare) {
    const cleanBindings = cleanStringRecord(r.entityBindings)
    if (cleanBindings) shell.entityBindings = cleanBindings
  }
  return shell
}

export function resolveTwin3dEmbedBase(configuredUrl?: string | null): string {
  const trimmed = configuredUrl?.trim()
  return trimmed ? trimmed : '/twin-3d/index.html'
}

export function buildTwin3dIframeSrc(opts: {
  mode: 'design' | 'share' | 'hero'
  hostOrigin: string
  title?: string
  plan?: string
  view?: '2d' | '3d'
  theme?: Twin3dStudioTheme
  interactive?: boolean
  intro?: boolean
  sharePermission?: 'sandbox' | 'view'
  readonly?: boolean
  configuredUrl?: string | null
}): string {
  const base = resolveTwin3dEmbedBase(opts.configuredUrl)
  const params = new URLSearchParams()
  params.set('embed', opts.mode)
  if (opts.plan?.trim()) {
    params.set('plan', opts.plan.trim())
  }
  if (opts.view) {
    params.set('view', opts.view)
  }
  if (opts.theme) {
    params.set('theme', opts.theme)
  }
  if (opts.intro === false) {
    params.set('intro', '0')
  }
  if (opts.hostOrigin) {
    params.set('origin', opts.hostOrigin)
  }
  if (opts.mode === 'share') {
    if (!opts.interactive) {
      params.set('share', '1')
      const perm = opts.readonly ? 'view' : (opts.sharePermission ?? 'sandbox')
      params.set('perm', perm)
      if (opts.readonly) {
        params.set('readonly', '1')
      }
    }
    if (opts.title?.trim()) {
      params.set('title', opts.title.trim())
    }
  }
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}${params.toString()}`
}

export function resolveTwin3dExpectedOrigin(iframeSrc: string, hostOrigin: string): string {
  return new URL(iframeSrc, hostOrigin).origin
}

/** 严格校验证件：仅接受 origin 精确匹配（且非 'null'）并与 iframe contentWindow 一致的消息 */
export function isTrustedTwinMessageEvent(
  event: { origin: string; source?: unknown },
  expectedOrigin: string,
  iframeWindow?: unknown,
): boolean {
  if (!expectedOrigin || expectedOrigin === 'null') return false
  if (!event.origin || event.origin === 'null') return false
  if (event.origin !== expectedOrigin) return false
  if (iframeWindow != null && event.source !== iframeWindow) return false
  return true
}

export type Twin3dProjectSource = {
  id: string | number
  name: string
  community?: string | null
  platform?: string | null
  pointMap?: unknown
  defaultProducts?: unknown
  finalQuote?: unknown
  twin3d?: unknown
}

export type Twin3dCatalogProduct = ResolvableProduct & {
  sku?: string | null
  brand?: { name?: string | null } | null
}

export type Twin3dQuoteItemSource = {
  id?: string | null
  product?: unknown
  deviceType?: string | null
  image?: unknown
  name?: string | null
  shortName?: string | null
  sku?: string | null
  price?: number | null
  pricePending?: boolean | null
  quantity?: number | null
}

export type Twin3dQuoteSource = {
  id: string | number
  title?: string | null
  status?: string | null
  updatedAt?: string | null
  items?: Twin3dQuoteItemSource[] | null
}

function safePublicImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  return null
}

function resolvePublicMediaUrl(
  m: { url?: string | null; filename?: string | null } | null | undefined,
): string | null {
  if (!m || typeof m !== 'object') return null
  if (typeof m.url === 'string' && m.url) return safePublicImageUrl(m.url)
  if (typeof m.filename === 'string' && m.filename) {
    return `/api/media/file/${encodeURIComponent(m.filename)}`
  }
  return null
}

function catalogProductImageUrl(prod: Twin3dCatalogProduct | undefined): string | null {
  if (!prod?.image || typeof prod.image !== 'object') return null
  return resolvePublicMediaUrl(prod.image as { url?: string | null; filename?: string | null })
}

/**
 * 黄金单源映射：
 * 将 Eevee `Projects.pointMap` + `Products` + `Quotes` + `Projects.twin3d` 实时组装为 `EeveeProjectTwinPayload`。
 * - 所有智能设备点位与报价单规格/零售单价均来自 `pointMap`、`Products` 与有效报价单；
 * - 分享视图严格脱敏：屏蔽 `cost`/`costPrice`/`customerPhone`/`notes`/`needSummary`/`shareConfig`/`entityBindings`。
 */
export function buildEeveeProjectTwinPayload(opts: {
  project: Twin3dProjectSource
  products: readonly Twin3dCatalogProduct[]
  quotes?: readonly Twin3dQuoteSource[]
  contractQuoteId?: string | null
  redactForShare?: boolean
}): EeveeProjectTwinPayload | null {
  const redact = opts.redactForShare === true
  const rawScene = opts.project.pointMap as Partial<StoredScene> | null | undefined
  const scene = normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = scenePoints(scene.elements, sheets, areas)
  const elById = new Map(scene.elements.map((e) => [e.id, e]))

  const primarySheet = sheets.find((s) => s.url) ?? sheets[0] ?? null
  const baseShell = normalizeTwin3dShell(opts.project.twin3d, {
    redactForShare: redact,
    fallbackBackdropSize: primarySheet
      ? {
          width: primarySheet.sourceWidth || primarySheet.width,
          height: primarySheet.sourceHeight || primarySheet.height,
        }
      : undefined,
  })
  if (!baseShell) return null

  let sheetPayload: EeveeSheetPayload | null = null
  if (primarySheet) {
    const rawSheetEl = elById.get(primarySheet.elementId)
    const rawMmPerUnit = rawSheetEl?.customData?.mmPerUnit
    const mmPerUnit =
      typeof rawMmPerUnit === 'number' && Number.isFinite(rawMmPerUnit) && rawMmPerUnit > 0
        ? rawMmPerUnit
        : null
    const safeUrl = safePublicImageUrl(primarySheet.url)
    const cb = primarySheet.contentBox
    const validContentBox =
      cb && isNonNegNum(cb.x) && isNonNegNum(cb.y) && isPosNum(cb.width) && isPosNum(cb.height)
        ? { x: cb.x, y: cb.y, width: cb.width, height: cb.height }
        : undefined

    sheetPayload = {
      id: primarySheet.id.trim() || 'sheet-1',
      name: primarySheet.name?.trim() || '一层平面图',
      imageUrl: safeUrl,
      width: isPosNum(primarySheet.width) ? primarySheet.width : 1200,
      height: isPosNum(primarySheet.height) ? primarySheet.height : 800,
      x: isFinNum(primarySheet.x) ? primarySheet.x : 0,
      y: isFinNum(primarySheet.y) ? primarySheet.y : 0,
      mmPerUnit,
      ...(isPosNum(primarySheet.sourceWidth) ? { sourceWidth: primarySheet.sourceWidth } : {}),
      ...(isPosNum(primarySheet.sourceHeight) ? { sourceHeight: primarySheet.sourceHeight } : {}),
      ...(validContentBox ? { contentBox: validContentBox } : {}),
    }
  }

  const sheetAreas = primarySheet
    ? areas.filter((a) => !a.sheetId || a.sheetId === primarySheet.id)
    : areas
  const sheetPoints = primarySheet
    ? points.filter((p) => !p.sheetId || p.sheetId === primarySheet.id)
    : points

  const areasPayload: EeveeAreaPayload[] = sheetAreas.map((a, idx) => ({
    id: a.id.trim() || `area-${idx + 1}`,
    name: a.name?.trim() || '未命名空间',
    areaType: a.areaType?.trim() || 'other',
    x: isFinNum(a.x) ? a.x : 0,
    y: isFinNum(a.y) ? a.y : 0,
    width: isPosNum(a.width) ? a.width : 1,
    height: isPosNum(a.height) ? a.height : 1,
    ...(a.poly && a.poly.length >= 3 && a.poly.every(isVec2) ? { poly: a.poly } : {}),
  }))

  const byId = new Map<string, Twin3dCatalogProduct>(opts.products.map((p) => [String(p.id), p]))
  const defaults = parseDefaults(opts.project.defaultProducts)

  const quoteList = opts.quotes ?? []
  const finalQuoteId = relId(opts.project.finalQuote)
  const finalResolved = resolveFinalQuote([...quoteList], {
    contractQuoteId: opts.contractQuoteId ?? null,
    finalQuoteId,
  })
  const activeQuote = finalResolved.quote ?? null
  const activeQuoteId = activeQuote ? String(activeQuote.id) : null
  const isFinalized = Boolean(
    activeQuote &&
    (finalResolved.source === 'contract' ||
      finalResolved.source === 'chosen' ||
      finalResolved.source === 'accepted' ||
      activeQuote.status === 'accepted'),
  )

  const quoteItems = activeQuote?.items ?? []
  const quoteItemByProductId = new Map<string, Twin3dQuoteItemSource>()
  const quoteItemByDeviceType = new Map<string, Twin3dQuoteItemSource>()
  const quoteQtyByProductId = new Map<string, number>()
  const quoteQtyByDeviceType = new Map<string, number>()

  for (const qi of quoteItems) {
    const qty = typeof qi.quantity === 'number' && Number.isFinite(qi.quantity) ? qi.quantity : 0
    const pid = relId(qi.product)
    if (pid) {
      if (!quoteItemByProductId.has(pid)) quoteItemByProductId.set(pid, qi)
      quoteQtyByProductId.set(pid, (quoteQtyByProductId.get(pid) ?? 0) + qty)
    }
    const dt =
      typeof qi.deviceType === 'string' && isDeviceType(qi.deviceType) ? qi.deviceType : null
    if (dt) {
      if (!quoteItemByDeviceType.has(dt)) quoteItemByDeviceType.set(dt, qi)
      quoteQtyByDeviceType.set(dt, (quoteQtyByDeviceType.get(dt) ?? 0) + qty)
    }
  }

  const pointsPayload: EeveePointPayload[] = sheetPoints.map((pt) => {
    const resolved = resolvePoint(
      {
        deviceType: isDeviceType(pt.deviceType) ? pt.deviceType : undefined,
        productId: pt.productId ?? undefined,
        pointCode: pt.code,
      },
      byId,
      defaults,
    )
    const matchedQuoteItem =
      (resolved.productId ? quoteItemByProductId.get(resolved.productId) : undefined) ??
      quoteItemByDeviceType.get(resolved.deviceType)
    const quoteProdId = relId(matchedQuoteItem?.product)
    // 命中报价行时以报价行实际关联的商品为主（避免项目未存 defaultProducts 时，
    // resolvePoint 的字典序兜底商品把 Aqara/易来 等品牌名错误挂到鹿客/领普/苏米商品上）。
    const effectiveProductId = matchedQuoteItem ? quoteProdId : (resolved.productId ?? null)
    const prod = effectiveProductId ? byId.get(effectiveProductId) : undefined

    const quoteImageUrl =
      matchedQuoteItem?.image && typeof matchedQuoteItem.image === 'object'
        ? resolvePublicMediaUrl(
            matchedQuoteItem.image as { url?: string | null; filename?: string | null },
          )
        : null
    const productImageUrl = quoteImageUrl ?? catalogProductImageUrl(prod)

    const hasPositiveMatchedPrice =
      typeof matchedQuoteItem?.price === 'number' &&
      Number.isFinite(matchedQuoteItem.price) &&
      matchedQuoteItem.price > 0
    const retailPrice =
      matchedQuoteItem?.pricePending === true && !hasPositiveMatchedPrice
        ? null
        : typeof matchedQuoteItem?.price === 'number' && Number.isFinite(matchedQuoteItem.price)
          ? matchedQuoteItem.price
          : prod && typeof prod.price === 'number' && Number.isFinite(prod.price)
            ? prod.price
            : null

    const totalQty = effectiveProductId
      ? (quoteQtyByProductId.get(effectiveProductId) ??
        quoteQtyByDeviceType.get(resolved.deviceType) ??
        null)
      : (quoteQtyByDeviceType.get(resolved.deviceType) ?? null)

    const rawEl = elById.get(pt.id)
    const cov =
      rawEl?.customData && typeof rawEl.customData === 'object'
        ? coverageOverrides(rawEl.customData as Record<string, unknown>)
        : { coverageRadiusM: undefined, coverageAngleDeg: undefined }

    const categoryName =
      categoryOfType(resolved.deviceType)?.name ?? deviceTypeOf(resolved.deviceType)?.name ?? null

    return {
      id: pt.id,
      code: pt.code,
      deviceType: resolved.deviceType,
      productId: effectiveProductId,
      productName: matchedQuoteItem?.name?.trim() || prod?.name || null,
      productModel: matchedQuoteItem?.sku?.trim() || prod?.sku?.trim() || null,
      brandName: prod?.brand?.name ?? null,
      productImageUrl,
      categoryName,
      unitPrice: retailPrice,
      quoteId: activeQuoteId,
      quoteItemId: matchedQuoteItem?.id ? String(matchedQuoteItem.id) : null,
      quoteQty: totalQty,
      ...(isPosNum(cov.coverageRadiusM)
        ? { coverageRadiusMm: Math.max(1, Math.round(cov.coverageRadiusM * 1000)) }
        : {}),
      ...(isFinNum(cov.coverageAngleDeg) &&
      cov.coverageAngleDeg >= 10 &&
      cov.coverageAngleDeg <= 350
        ? { coverageAngleDeg: cov.coverageAngleDeg }
        : {}),
      areaId: pt.areaId ?? null,
      cx: pt.cx,
      cy: pt.cy,
      rx: pt.rx,
      ry: pt.ry,
      ...(typeof pt.angle === 'number' && Number.isFinite(pt.angle) ? { angle: pt.angle } : {}),
      ...resolveTwin3dStripFields({
        deviceType: resolved.deviceType,
        point: pt,
        rawEl,
        primarySheet,
      }),
    }
  })

  const hasNoMainLights =
    pointsPayload.some(
      (p) =>
        p.deviceType === 'downlight' ||
        p.deviceType === 'spotlight' ||
        p.deviceType === 'track-light',
    ) ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'downlight' ||
        qi.deviceType === 'spotlight' ||
        qi.deviceType === 'track-light',
    )
  const hasMainCeilingLights =
    pointsPayload.some((p) => p.deviceType === 'ceiling-light' || p.deviceType === 'panel-light') ||
    quoteItems.some((qi) => qi.deviceType === 'ceiling-light' || qi.deviceType === 'panel-light')
  const hasVrf =
    pointsPayload.some((p) => p.deviceType === 'vrf-controller') ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'vrf-controller' ||
        /vrf|中央空调|多联机|风管机/i.test(String(qi.name ?? '')),
    )

  const derivedLightingMode: 'main_light' | 'no_main_light' =
    hasNoMainLights && !hasMainCeilingLights
      ? 'no_main_light'
      : hasMainCeilingLights
        ? 'main_light'
        : (baseShell.lightingDesignMode ?? 'main_light')
  const derivedAcMode: 'central' | 'wall_split' = hasVrf
    ? 'central'
    : (baseShell.acDesignMode ?? 'central')

  const lockDesignModes = Boolean(isFinalized || redact)
  const lockReason = isFinalized
    ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : redact
      ? '当前方案为只读分享模式'
      : null

  const shell: Twin3dShell = isFinalized
    ? {
        ...baseShell,
        lightingDesignMode: derivedLightingMode,
        acDesignMode: derivedAcMode,
      }
    : baseShell

  const quoteContext: Twin3dQuoteContext = {
    hasQuote: Boolean(activeQuote),
    quoteId: activeQuoteId,
    quoteName: activeQuote?.title?.trim() || null,
    isFinalized,
    lockDesignModes,
    lockReason,
    derivedLightingMode,
    derivedAcMode,
  }

  const community = opts.project.community?.trim()
  const platform = opts.project.platform?.trim()

  return {
    projectId: String(opts.project.id),
    projectName: projectDisplayName(opts.project.name) || '智能家居项目',
    ...(community ? { community } : {}),
    ...(platform ? { platform } : {}),
    sheet: sheetPayload,
    areas: areasPayload,
    points: pointsPayload,
    quoteContext,
    shell,
  }
}
