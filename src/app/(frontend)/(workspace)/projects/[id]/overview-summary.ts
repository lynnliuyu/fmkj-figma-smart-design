import type { PlanArea, PlanPoint } from '@/components/plan-figure'
import { relId } from '@/lib/access'
import { resolveFinalQuote, type FinalQuoteSource } from '@/lib/deliverables'
import { readSheetBackdropMeta } from '@/lib/floorplan-backdrop'
import {
  extractSingleSafeFilename,
  isMcpFloorMediaOwnedByProject,
  MCP_FLOOR_PREFIX,
} from '@/lib/mcp-floor-media'
import {
  moduleKeyOfDeviceType,
  PLANNER_ECOSYSTEM_OPTIONS,
  PLANNER_MODULE_KEYS,
  validatePlannerModulesInput,
  type LightingMode,
  type PlannerEcosystem,
  type PlannerModuleKey,
} from '@/lib/owner-planner'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  normalizeScene,
  planAreaOf,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { projectDisplayName, quoteShortTitle } from '@/lib/project-name'
import { fmtDate } from '@/lib/projects'
import {
  formatQuoteTotalDisplay,
  isEmptyDraftQuote,
  isPendingQuotePrice,
  PENDING_QUOTE_PRICE,
  quoteStatusLabel,
  quoteStatusVariant,
  yuan,
} from '@/lib/quotes'
import { SHEET } from '@/lib/sheet-spec'
import { resolveTwin3dShellForSheet } from '@/lib/twin3d-store'

import {
  buildFloorCallouts,
  createOverviewProductLookup,
  resolveOverviewPointProduct,
  type OverviewCatalogProductInput,
  type OverviewFloorCallouts,
} from './overview-callouts'

export type {
  OverviewCalloutProduct,
  OverviewCatalogProductInput,
  OverviewFloorCallouts,
  OverviewPointCalloutItem,
} from './overview-callouts'

const MEDIA_FILE_PREFIX = '/api/media/file/'
const DEMO_PLANS_PREFIX = '/demo-plans/'
const STATIC_ASSET_PREFIXES = [
  DEMO_PLANS_PREFIX,
  '/brands/',
  '/ecosystem/',
  '/doc-styles/',
  '/style-templates/',
] as const

function getTrustedSameSiteHostnames(): Set<string> {
  const hosts = new Set<string>(['fmkj.top', 'localhost', '127.0.0.1', '::1', '[::1]'])
  for (const envUrl of [
    process.env.PUBLIC_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.FIGMA_PUBLIC_URL,
  ]) {
    if (!envUrl) continue
    try {
      const parsed = new URL(envUrl)
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase())
    } catch {
      // 忽略无效环境变量
    }
  }
  return hosts
}

function normalizeTrustedOverviewPath(
  rawUrl: string,
  allowedStaticPrefixes: readonly string[] = [DEMO_PLANS_PREFIX],
): string | null {
  const matchesAllowed = (p: string) =>
    p.startsWith(MEDIA_FILE_PREFIX) || allowedStaticPrefixes.some((pre) => p.startsWith(pre))
  if (matchesAllowed(rawUrl)) {
    return rawUrl
  }
  if (!/^https?:\/\//i.test(rawUrl)) return null
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const host = parsed.hostname.toLowerCase()
    const trustedHosts = getTrustedSameSiteHostnames()
    const isTrustedHost = trustedHosts.has(host) || host.endsWith('.fmkj.top')
    if (!isTrustedHost) return null
    const normalizedPath = parsed.pathname.replace(/\/{2,}/g, '/')
    if (matchesAllowed(normalizedPath)) {
      return normalizedPath
    }
    return null
  } catch {
    return null
  }
}

function extractSafeStaticAssetPath(rawUrl: string, prefix: string): string | null {
  const pathname = rawUrl.split(/[?#]/, 1)[0] ?? ''
  if (!pathname.startsWith(prefix)) return null
  const rel = pathname.slice(prefix.length)
  if (!rel) return null
  const rawSegments = rel.split('/')
  const safeSegments: string[] = []
  for (const seg of rawSegments) {
    if (!seg) return null
    let decoded: string
    try {
      decoded = decodeURIComponent(seg)
    } catch {
      return null
    }
    if (
      !decoded ||
      decoded.includes('%') ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      /[\u0000-\u001f\u007f]/.test(decoded) ||
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('..')
    ) {
      return null
    }
    safeSegments.push(seg)
  }
  return `${prefix}${safeSegments.join('/')}`
}

function isShareExpiredAt(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  const t = Date.parse(expiresAt)
  return !Number.isFinite(t) || t <= Date.now()
}

export type OverviewShareStatus = 'off' | 'public' | 'password' | 'expired'

export type OverviewShareState = {
  status: OverviewShareStatus
  active: boolean
  hasPassword: boolean
  expired: boolean
  label: string
  detail: string
}

export type OverviewFloorSheet = {
  id: string
  name: string
  floorTag: string
  url: string | null
  /** 标准复刻底图 URL（合法通过安全校验时存在；概览与弹层默认优先展示） */
  standardizedUrl?: string | null
  /** 原始户型底图 URL（与标准复刻图不同时存在，供「标准图 / 原图」轻量切换） */
  originalUrl?: string | null
  /** 是否存在合法的标准复刻底图 */
  hasStandardizedBackdrop?: boolean
  /** 标准复刻底图是否已完成实墙 1:1 像素配准（旧存量未配准图返回 null，可供免费一键重对齐） */
  wallAligned?: boolean | null
  width: number
  height: number
  mmPerUnit: number | null
  hasTwin3d: boolean
  pointCount: number
  areaCount: number
  points: PlanPoint[]
  areas: PlanArea[]
  callouts: OverviewFloorCallouts
}

export type OverviewRoomStat = {
  id: string
  name: string
  floorTag: string | null
  sheetId: string | null
  pointCount: number
}

export type OverviewQuotePreviewItem = {
  id: string
  productId?: string | null
  deviceType?: string | null
  moduleKey?: PlannerModuleKey
  name: string
  quantity: number
  unit: string
  pendingPrice: boolean
  subtotalDisplay: string
  hasJdLink?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
}

export type OverviewQuoteRow = {
  id: string
  title: string
  status: string
  statusLabel: string
  statusVariant: 'neutral' | 'warning' | 'success'
  isFinal: boolean
  isEmptyDraft: boolean
  total: number
  totalDisplay: string
  pendingPriceCount: number
  itemCount: number
  totalQuantity: number
  previewItems: OverviewQuotePreviewItem[]
  updatedLabel: string
}

export type ProjectVisualOverview = {
  floors: OverviewFloorSheet[]
  floorCount: number
  roomCount: number
  pointCount: number
  rooms: OverviewRoomStat[]
  quotes: {
    count: number
    primary: OverviewQuoteRow | null
    primarySource: FinalQuoteSource | null
  }
  twin3d: {
    enabled: boolean
    totalFloors: number
    readyFloors: number
    defaultSheetId: string | null
  }
  contract: {
    status: 'none' | 'draft' | 'signed'
    label: string
    number: string | null
    amount: number | null
  }
  share: OverviewShareState
  /** Issue #799：无损启用类别、项目实际拥有类别、灯光模式与生态 */
  planner?: {
    enabledCategories: PlannerModuleKey[]
    presentCategories: PlannerModuleKey[]
    countsByCategory: Record<PlannerModuleKey, number>
    lightingMode: LightingMode
    ecosystem: PlannerEcosystem
    platform: string | null
  }
}

export type OverviewQuoteItemInput = {
  id?: string | null
  product?: unknown
  deviceType?: string | null
  image?: unknown
  name?: string | null
  shortName?: string | null
  sku?: string | null
  unit?: string | null
  price?: number | null
  quantity?: number | null
  pricePending?: boolean | null
}

export type OverviewQuoteInput = {
  id: string | number
  title?: string | null
  status?: string | null
  total?: number | null
  productTotal?: number | null
  feeTotal?: number | null
  discount?: number | null
  items?: readonly OverviewQuoteItemInput[] | null
  fees?: readonly unknown[] | null
  updatedAt?: string | null
}

export type OverviewContractInput = {
  id: string | number
  status?: string | null
  number?: string | null
  amount?: number | null
  quote?: unknown
} | null

function floorTagFromSheetName(name: string, index: number): string {
  const trimmed = name.trim()
  const floorNum = /(?:^|\s)([B]?\d+[F层])(?:\s|$)/i.exec(trimmed)
  if (floorNum?.[1]) return floorNum[1].toUpperCase()
  if (/地下|负一|B1/i.test(trimmed)) return 'B1'
  if (/一层|一楼|首层|1F/i.test(trimmed)) return '1F'
  if (/二层|二楼|2F/i.test(trimmed)) return '2F'
  if (/三层|三楼|3F/i.test(trimmed)) return '3F'
  if (/四层|四楼|4F/i.test(trimmed)) return '4F'
  if (/阁楼|顶层|屋顶/i.test(trimmed)) return '顶层'
  if (trimmed.length <= 6) return trimmed || `${index + 1}F`
  return `${index + 1}F`
}

/**
 * 严格校验概览底图预览 URL，杜绝跨项目私有 `mcp-floor-*` 越权与非法协议：
 * - 允许内置 `/demo-plans/...` 与受权同源 `/api/media/file/...`（兼容生产 `PUBLIC_URL` 绝对地址，自动规整为相对同源路径；私有 `mcp-floor-*` 必须归属当前项目）；
 * - 允许合法光栅 `data:image/...` 历史内联图（拦截 `svg+xml`）；其余一律阻断返回 `null`。
 */
export function sanitizeOverviewSheetUrl(
  rawUrl: string | null | undefined,
  projectId: string,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed === BLANK_SHEET_URL) return null
  const safePath = normalizeTrustedOverviewPath(trimmed, [DEMO_PLANS_PREFIX])
  if (safePath) {
    if (safePath.startsWith(DEMO_PLANS_PREFIX)) {
      return extractSafeStaticAssetPath(safePath, DEMO_PLANS_PREFIX)
    }
    if (safePath.startsWith(MEDIA_FILE_PREFIX)) {
      const filename = extractSingleSafeFilename(safePath, MEDIA_FILE_PREFIX)
      if (!filename) return null
      if (
        filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX) &&
        !isMcpFloorMediaOwnedByProject(filename, projectId)
      ) {
        return null
      }
      return safePath
    }
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed
  }
  return null
}

/**
 * 严格白名单校验点位外引线商品实图 URL，阻断非法协议、未授权外域、SVG 注入与跨项目 `mcp-floor-*` 私有文件。
 */
export function sanitizeOverviewProductImageUrl(
  rawUrl: string | null | undefined,
  projectId: string,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed === BLANK_SHEET_URL) return null
  const safePath = normalizeTrustedOverviewPath(trimmed, STATIC_ASSET_PREFIXES)
  if (safePath) {
    if (safePath.startsWith(MEDIA_FILE_PREFIX)) {
      const filename = extractSingleSafeFilename(safePath, MEDIA_FILE_PREFIX)
      if (!filename) return null
      if (
        filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX) &&
        !isMcpFloorMediaOwnedByProject(filename, projectId)
      ) {
        return null
      }
      return safePath
    }
    for (const prefix of STATIC_ASSET_PREFIXES) {
      if (safePath.startsWith(prefix)) {
        return extractSafeStaticAssetPath(safePath, prefix)
      }
    }
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed
  }
  return null
}

/** 严格遵循 #526 `pricePending` 口径：显式待报价且未填正价记为待定价；0 元赠品（pricePending=false）不误标。 */
export function countPendingQuoteItems(
  items: readonly OverviewQuoteItemInput[] | null | undefined,
): number {
  if (!Array.isArray(items) || items.length === 0) return 0
  let count = 0
  for (const row of items) {
    if (isPendingQuotePrice(row, false)) count++
  }
  return count
}

/**
 * 将原始 `shareConfig` 脱敏为纯展示状态：绝不透出 `token` 或 `passwordHash`。
 * 未初始化（null / 无有效 token）或 `enabled === false` 均视为「未开启」。
 */
export function buildShareOverviewState(rawShare: unknown): OverviewShareState {
  if (!rawShare || typeof rawShare !== 'object' || Array.isArray(rawShare)) {
    return {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    }
  }
  const r = rawShare as Record<string, unknown>
  const token = typeof r.token === 'string' ? r.token.trim() : ''
  const enabled = r.enabled !== false && token.length >= 12
  if (!enabled) {
    return {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    }
  }
  const expiresAt =
    typeof r.expiresAt === 'string' && r.expiresAt.trim() ? r.expiresAt.trim() : null
  const hasPassword = typeof r.passwordHash === 'string' && r.passwordHash.trim().length > 0
  const expired = isShareExpiredAt(expiresAt)
  if (expired) {
    return {
      status: 'expired',
      active: false,
      hasPassword,
      expired: true,
      label: '已过期',
      detail: '业主分享链接已过期',
    }
  }
  if (hasPassword) {
    return {
      status: 'password',
      active: true,
      hasPassword: true,
      expired: false,
      label: '已开启 · 密码锁',
      detail: '免登录业主预览已开启（含访问密码）',
    }
  }
  return {
    status: 'public',
    active: true,
    hasPassword: false,
    expired: false,
    label: '已开启 · 公开',
    detail: '免登录业主预览已开启（公开只读）',
  }
}

function buildOverviewQuoteRow(
  quote: OverviewQuoteInput,
  projectName: string,
  finalQuoteId: string | null,
  itemsOverride?: readonly OverviewQuoteItemInput[] | null,
  catalogById?: ReadonlyMap<string, OverviewCatalogProductInput>,
): OverviewQuoteRow {
  const id = String(quote.id)
  const items = itemsOverride ?? quote.items ?? []
  const pendingPriceCount = countPendingQuoteItems(items)
  const emptyDraft = isEmptyDraftQuote({
    ...quote,
    items,
  })
  const rawShortTitle = quoteShortTitle(quote.title ?? '报价单', projectName)
  const cleanTitle = rawShortTitle.replace(/^[\s·\-—:：]+/, '').trim() || (quote.title ?? '报价单')

  let totalQuantity = 0
  const previewItems: OverviewQuotePreviewItem[] = []
  items.forEach((row, index) => {
    const qty =
      typeof row.quantity === 'number' && Number.isFinite(row.quantity) && row.quantity >= 0
        ? row.quantity
        : 1
    totalQuantity += qty
    if (previewItems.length < 5) {
      const pending = isPendingQuotePrice(row, false)
      const unitPrice = typeof row.price === 'number' && Number.isFinite(row.price) ? row.price : 0
      const label = row.shortName?.trim() || row.name?.trim() || '未命名设备'
      const productId = relId(row.product)
      const cat = productId ? catalogById?.get(productId) : undefined
      const rowDeviceType =
        (typeof row.deviceType === 'string' && row.deviceType.trim()) || cat?.deviceType || null
      previewItems.push({
        id: row.id?.trim() || `item-${index}`,
        productId,
        deviceType: rowDeviceType,
        ...(rowDeviceType ? { moduleKey: moduleKeyOfDeviceType(rowDeviceType) } : {}),
        name: label,
        quantity: qty,
        unit: row.unit?.trim() || '个',
        pendingPrice: pending,
        subtotalDisplay: pending ? PENDING_QUOTE_PRICE : yuan(unitPrice * qty),
        ...(cat?.hasJdLink ? { hasJdLink: true } : {}),
        ...(cat?.hasTaobaoUrl ? { hasTaobaoUrl: true } : {}),
        ...(cat?.hasTaobaoTpwd ? { hasTaobaoTpwd: true } : {}),
      })
    }
  })

  return {
    id,
    title: cleanTitle,
    status: quote.status ?? 'draft',
    statusLabel: quoteStatusLabel(quote.status),
    statusVariant: quoteStatusVariant(quote.status),
    isFinal: finalQuoteId === id,
    isEmptyDraft: emptyDraft,
    total: typeof quote.total === 'number' && Number.isFinite(quote.total) ? quote.total : 0,
    totalDisplay: formatQuoteTotalDisplay(quote.total, { ...quote, items }),
    pendingPriceCount,
    itemCount: items.length,
    totalQuantity,
    previewItems,
    updatedLabel: fmtDate(quote.updatedAt),
  }
}

export function buildProjectVisualOverview(input: {
  projectId: string
  projectName: string
  fallbackPointCount?: number | null
  pointMap?: unknown
  twin3d?: unknown
  twin3dEnabled: boolean
  quotes: readonly OverviewQuoteInput[]
  quoteItemsById?: ReadonlyMap<string, readonly OverviewQuoteItemInput[]>
  finalQuoteId?: string | null
  contract?: OverviewContractInput
  contractQuoteId?: string | null
  catalog?: readonly OverviewCatalogProductInput[] | null
  defaultProducts?: unknown
  share: OverviewShareState
  /** Issue #799：无损启用类别、项目实际拥有类别、灯光模式与生态 */
  planner?: {
    enabledCategories: PlannerModuleKey[]
    presentCategories: PlannerModuleKey[]
    countsByCategory: Record<PlannerModuleKey, number>
    lightingMode: LightingMode
    ecosystem: PlannerEcosystem
    platform: string | null
  }
}): ProjectVisualOverview {
  const {
    projectId,
    projectName,
    pointMap,
    twin3d,
    twin3dEnabled,
    quotes,
    quoteItemsById,
    finalQuoteId,
    contract,
    contractQuoteId,
    catalog,
    defaultProducts,
    share,
  } = input

  const displayName = projectDisplayName(projectName)
  const resolvedFinal = resolveFinalQuote([...quotes], {
    contractQuoteId,
    finalQuoteId,
  })
  const finalId = resolvedFinal.quote ? String(resolvedFinal.quote.id) : null
  const primaryQuoteItems = resolvedFinal.quote
    ? (quoteItemsById?.get(String(resolvedFinal.quote.id)) ?? resolvedFinal.quote.items ?? [])
    : []
  const productLookup = createOverviewProductLookup({
    catalog,
    primaryQuoteItems,
    defaultProducts,
    sanitizeImageUrl: (raw) => sanitizeOverviewProductImageUrl(raw, projectId),
  })
  const primaryQuoteRow = resolvedFinal.quote
    ? buildOverviewQuoteRow(
        resolvedFinal.quote,
        displayName,
        finalId,
        primaryQuoteItems,
        productLookup.catalogById,
      )
    : null

  const normalized = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const rawSheets = sceneSheets(normalized.elements, normalized.files)
  const realSheets = rawSheets.filter(
    (s) =>
      !s.missing && Boolean(s.url) && s.url !== BLANK_SHEET_URL && s.fileId !== BLANK_SHEET_FILE_ID,
  )
  const allAreas = sceneAreas(normalized.elements, rawSheets)
  const allPoints = scenePoints(normalized.elements, rawSheets, allAreas)

  const primarySheetId = realSheets[0]?.id ?? null
  const availableSheetIds = realSheets.map((s) => s.id)
  const resolved3d = resolveTwin3dShellForSheet(twin3d, {
    availableSheetIds,
    primarySheetId,
  })
  const generated3dSet = new Set(resolved3d.generatedSheetIds)
  const elById = new Map(normalized.elements.map((e) => [e.id, e]))

  const rawFiles =
    pointMap &&
    typeof pointMap === 'object' &&
    'files' in pointMap &&
    pointMap.files &&
    typeof pointMap.files === 'object'
      ? (pointMap.files as Record<string, { dataURL?: unknown } | undefined>)
      : {}
  const floors: OverviewFloorSheet[] = realSheets.map((sheet, idx) => {
    const rawEl = elById.get(sheet.elementId)
    const backdrop = readSheetBackdropMeta(rawEl?.customData, { url: sheet.url })
    const standardizedFileId =
      typeof rawEl?.customData?.standardizedFileId === 'string'
        ? rawEl.customData.standardizedFileId.trim()
        : ''
    const rawStdDataUrl =
      standardizedFileId && Object.hasOwn(rawFiles, standardizedFileId)
        ? rawFiles[standardizedFileId]?.dataURL
        : undefined
    const standardizedFileUrl = standardizedFileId
      ? ((Object.hasOwn(normalized.files, standardizedFileId)
          ? normalized.files[standardizedFileId]?.dataURL
          : undefined) ?? (typeof rawStdDataUrl === 'string' ? rawStdDataUrl : null))
      : null
    const safeStandardizedUrl =
      sanitizeOverviewSheetUrl(backdrop.standardizedImageUrl, projectId) ??
      sanitizeOverviewSheetUrl(standardizedFileUrl, projectId)
    const rawOriginalCandidate =
      backdrop.originalImageUrl ?? (safeStandardizedUrl ? sheet.url : null)
    const safeOriginalCandidate = sanitizeOverviewSheetUrl(rawOriginalCandidate, projectId)
    // 只要存在合法的标准复刻图，项目详情概览页与高清放大弹层默认一律优先展示标准复刻图
    // （不受点位图编辑器内临时切换原图对比状态 activeBackdrop === 'original' 的影响）。
    const safeUrl =
      safeStandardizedUrl ??
      sanitizeOverviewSheetUrl(backdrop.originalImageUrl, projectId) ??
      sanitizeOverviewSheetUrl(sheet.url, projectId)
    const hasStandardizedBackdrop = Boolean(safeStandardizedUrl)
    const switchableOriginalUrl =
      safeStandardizedUrl && safeOriginalCandidate && safeOriginalCandidate !== safeStandardizedUrl
        ? safeOriginalCandidate
        : null
    const sheetAreas = allAreas.filter((a) => a.sheetId === sheet.id)
    const sheetPoints = allPoints.filter((p) => p.sheetId === sheet.id)

    const resolvedSheetPoints = sheetPoints
      .filter((p) => p.rx !== null && p.ry !== null)
      .map((p) => {
        const matchedProduct = resolveOverviewPointProduct(
          { deviceType: p.deviceType, productId: p.productId },
          productLookup,
        )
        return { point: p, product: matchedProduct }
      })

    const planPoints: PlanPoint[] = resolvedSheetPoints.map(({ point: p, product }) => ({
      id: p.id,
      deviceType: p.deviceType,
      code: p.code,
      rx: p.rx,
      ry: p.ry,
      image: product?.imageUrl ?? null,
      angle: p.angle,
      stripPath: p.stripPath,
      stripLengthMm: p.stripLengthMm,
    }))

    const callouts = buildFloorCallouts(
      resolvedSheetPoints.map(({ point: p, product }) => ({
        id: p.id,
        deviceType: p.deviceType,
        productId: p.productId,
        rx: p.rx,
        ry: p.ry,
        product,
      })),
    )

    const planAreas: PlanArea[] = sheetAreas.map((a) => planAreaOf(a, sheet))

    return {
      id: sheet.id,
      name: sheet.name || `图纸 ${idx + 1}`,
      floorTag: floorTagFromSheetName(sheet.name, idx),
      url: safeUrl,
      standardizedUrl: safeStandardizedUrl,
      originalUrl: switchableOriginalUrl,
      hasStandardizedBackdrop,
      wallAligned: hasStandardizedBackdrop ? (backdrop.wallAligned ?? null) : null,
      width: sheet.width > 0 ? sheet.width : SHEET.width,
      height: sheet.height > 0 ? sheet.height : SHEET.height,
      mmPerUnit: sheet.mmPerUnit ?? null,
      hasTwin3d: generated3dSet.has(sheet.id),
      pointCount: sheetPoints.length,
      areaCount: sheetAreas.length,
      points: planPoints,
      areas: planAreas,
      callouts,
    }
  })

  const pointCount =
    allPoints.length > 0 ? allPoints.length : Math.max(0, input.fallbackPointCount ?? 0)
  const floorTagBySheetId = new Map(floors.map((f) => [f.id, f.floorTag]))

  const roomPointCounts = new Map<string, number>()
  for (const pt of allPoints) {
    if (pt.areaId) {
      roomPointCounts.set(pt.areaId, (roomPointCounts.get(pt.areaId) ?? 0) + 1)
    }
  }
  const areaNameFreq = new Map<string, number>()
  for (const area of allAreas) {
    areaNameFreq.set(area.name, (areaNameFreq.get(area.name) ?? 0) + 1)
  }
  const rooms: OverviewRoomStat[] = allAreas
    .map((area) => {
      const cnt = roomPointCounts.get(area.id) ?? 0
      const duplicateName = (areaNameFreq.get(area.name) ?? 0) > 1
      const floorTag =
        floors.length > 1 && duplicateName && area.sheetId
          ? (floorTagBySheetId.get(area.sheetId) ?? null)
          : null
      return {
        id: area.id,
        name: area.name,
        floorTag,
        sheetId: area.sheetId,
        pointCount: cnt,
      }
    })
    .sort((a, b) => b.pointCount - a.pointCount)

  const totalFloors = floors.length
  const readyFloors = floors.filter((f) => f.hasTwin3d).length

  const contractStatus: 'none' | 'draft' | 'signed' = !contract
    ? 'none'
    : contract.status === 'signed'
      ? 'signed'
      : 'draft'
  const contractLabel =
    contractStatus === 'signed' ? '已签订' : contractStatus === 'draft' ? '合同草稿' : '未起草'

  const countsByCategory: Record<PlannerModuleKey, number> = {
    lighting: 0,
    switch: 0,
    camera: 0,
    wifi: 0,
    curtain: 0,
    lock: 0,
    sensor: 0,
    gateway: 0,
  }
  for (const pt of allPoints) {
    countsByCategory[moduleKeyOfDeviceType(pt.deviceType)] += 1
  }
  const presentCategories = PLANNER_MODULE_KEYS.filter((k) => countsByCategory[k] > 0)
  const rawAppState =
    pointMap && typeof pointMap === 'object'
      ? ((pointMap as { appState?: Record<string, unknown> }).appState ?? {})
      : {}
  const persistedModules = validatePlannerModulesInput(rawAppState.ownerPlannerModules)
  const enabledCategories = persistedModules?.enabledCategories ?? presentCategories
  const lightingMode: LightingMode = persistedModules?.lightingMode ?? 'no_main_light'
  const ecosystem: PlannerEcosystem =
    persistedModules?.ecosystem ?? PLANNER_ECOSYSTEM_OPTIONS[0]!.key

  return {
    floors,
    floorCount: totalFloors,
    roomCount: allAreas.length,
    pointCount,
    rooms,
    quotes: {
      count: quotes.length,
      primary: primaryQuoteRow,
      primarySource: resolvedFinal.source,
    },
    twin3d: {
      enabled: twin3dEnabled,
      totalFloors,
      readyFloors,
      defaultSheetId: resolved3d.defaultSheetId,
    },
    contract: {
      status: contractStatus,
      label: contractLabel,
      number: contract?.number ?? null,
      amount:
        typeof contract?.amount === 'number' && Number.isFinite(contract.amount)
          ? contract.amount
          : null,
    },
    share,
    planner: {
      enabledCategories,
      presentCategories,
      countsByCategory,
      lightingMode,
      ecosystem,
      platform: null,
    },
  }
}
