import { relId } from '@/lib/access'
import { categoryOfType, deviceTypeOf, isDeviceType, isWifiApAlias } from '@/lib/device-types'
import { moduleKeyOfDeviceType, type PlannerModuleKey } from '@/lib/owner-planner'
import { parseDefaults } from '@/lib/point-map-items'
import { isCompatibleDeviceType } from '@/plugins/smart-select/auto-select'

export const MAX_OVERVIEW_CALLOUTS_PER_SIDE = 6

export type OverviewCalloutProductSource = 'point' | 'quote' | 'default'

/** 严控脱敏后的点位商品展示字段：绝不含成本、底价、单价、明文链接或内部敏感字段（仅纯布尔电商可达标记）。 */
export type OverviewCalloutProduct = {
  id: string
  displayName: string
  model: string | null
  brandName: string | null
  imageUrl: string | null
  source: OverviewCalloutProductSource
  hasJdLink?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
}

export type OverviewPointCalloutItem = {
  /** 稳定分组键：已匹配商品 `prod:${productId}`，否则 `type:${deviceType}` */
  key: string
  side: 'left' | 'right'
  count: number
  pointIds: string[]
  deviceType: string
  moduleKey: PlannerModuleKey
  categoryName: string
  categoryColor: string
  anchorPointId: string
  anchorRx: number
  anchorRy: number
  product: OverviewCalloutProduct | null
}

export type OverviewFloorCallouts = {
  left: OverviewPointCalloutItem[]
  right: OverviewPointCalloutItem[]
  totalGroups: number
}

export type OverviewCatalogProductInput = {
  id: string
  name: string
  shortName?: string | null
  sku?: string | null
  deviceType?: string | null
  status?: string | null
  brandName?: string | null
  imageUrl?: string | null
  hasJdLink?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
}

export type OverviewCalloutQuoteItemInput = {
  id?: string | null
  product?: unknown
  deviceType?: string | null
  name?: string | null
  shortName?: string | null
  sku?: string | null
  price?: number | null
  pricePending?: boolean | null
  image?: unknown
}

export type OverviewCalloutPointInput = {
  id: string
  deviceType: string
  productId?: string | null
  rx: number | null
  ry: number | null
}

export type OverviewProductLookup = {
  catalogById: ReadonlyMap<string, OverviewCatalogProductInput>
  quoteItemByProductId: ReadonlyMap<string, OverviewCalloutQuoteItemInput>
  quoteItemByDeviceType: ReadonlyMap<string, OverviewCalloutQuoteItemInput>
  defaults: Readonly<Record<string, string>>
  sanitizeImageUrl: (rawUrl: string | null | undefined) => string | null
}

function normalizeDeviceTypeKey(raw: unknown): string {
  if (typeof raw !== 'string') return 'other'
  const trimmed = raw.trim()
  if (isDeviceType(trimmed)) return trimmed
  if (isWifiApAlias(trimmed)) return 'ap-node'
  return 'other'
}

function isActiveCompatibleProduct(
  prod: OverviewCatalogProductInput | undefined,
  deviceType: string,
): prod is OverviewCatalogProductInput {
  if (!prod) return false
  if ((prod.status ?? 'active') !== 'active') return false
  return isCompatibleDeviceType(prod.deviceType ?? null, deviceType)
}

function extractRawMediaUrl(media: unknown): string | null {
  if (typeof media === 'string') return media
  if (!media || typeof media !== 'object') return null
  const m = media as { url?: unknown; filename?: unknown }
  if (typeof m.url === 'string' && m.url.trim()) return m.url
  if (typeof m.filename === 'string' && m.filename.trim()) {
    return `/api/media/file/${encodeURIComponent(m.filename.trim())}`
  }
  return null
}

function buildDesensitizedProduct(
  prod: OverviewCatalogProductInput,
  source: OverviewCalloutProductSource,
  sanitizeImageUrl: (rawUrl: string | null | undefined) => string | null,
  override?: {
    displayName?: string | null
    model?: string | null
    imageUrl?: string | null
  },
): OverviewCalloutProduct {
  const displayName =
    override?.displayName?.trim() || prod.shortName?.trim() || prod.name.trim() || '智能设备'
  const model = override?.model?.trim() || prod.sku?.trim() || null
  const brandName = prod.brandName?.trim() || null
  const imageUrl =
    sanitizeImageUrl(override?.imageUrl ?? null) ?? sanitizeImageUrl(prod.imageUrl ?? null)
  return {
    id: String(prod.id),
    displayName,
    model,
    brandName,
    imageUrl,
    source,
    ...(prod.hasJdLink ? { hasJdLink: true } : {}),
    ...(prod.hasTaobaoUrl ? { hasTaobaoUrl: true } : {}),
    ...(prod.hasTaobaoTpwd ? { hasTaobaoTpwd: true } : {}),
  }
}

/** 构造三级商品解析查找表（复用服务端 `getCatalog()` 缓存 + 当前主报价单 + 项目 `defaultProducts`）。 */
export function createOverviewProductLookup(opts: {
  catalog?: readonly OverviewCatalogProductInput[] | null
  primaryQuoteItems?: readonly OverviewCalloutQuoteItemInput[] | null
  defaultProducts?: unknown
  sanitizeImageUrl: (rawUrl: string | null | undefined) => string | null
}): OverviewProductLookup {
  const catalogById = new Map<string, OverviewCatalogProductInput>()
  for (const p of opts.catalog ?? []) {
    if (!p?.id) continue
    catalogById.set(String(p.id), p)
  }

  const quoteItemByProductId = new Map<string, OverviewCalloutQuoteItemInput>()
  const quoteItemByDeviceType = new Map<string, OverviewCalloutQuoteItemInput>()
  for (const qi of opts.primaryQuoteItems ?? []) {
    if (!qi) continue
    const pid = relId(qi.product)
    if (pid && !quoteItemByProductId.has(pid)) {
      quoteItemByProductId.set(pid, qi)
    }
    const rawDt =
      typeof qi.deviceType === 'string' && qi.deviceType.trim()
        ? qi.deviceType
        : pid
          ? catalogById.get(pid)?.deviceType
          : null
    const dt = rawDt ? normalizeDeviceTypeKey(rawDt) : null
    if (dt && dt !== 'other') {
      const existing = quoteItemByDeviceType.get(dt)
      // 同品类多行报价时，优先保留显式关联真实商品 ID 或带型号/实图的行
      const hasLinkedProduct = Boolean(pid && catalogById.has(pid))
      const existingHasLinked = Boolean(
        existing && relId(existing.product) && catalogById.has(relId(existing.product)!),
      )
      if (!existing || (hasLinkedProduct && !existingHasLinked)) {
        quoteItemByDeviceType.set(dt, qi)
      }
    }
  }

  return {
    catalogById,
    quoteItemByProductId,
    quoteItemByDeviceType,
    defaults: parseDefaults(opts.defaultProducts),
    sanitizeImageUrl: opts.sanitizeImageUrl,
  }
}

/**
 * 严格三级商品匹配解析：
 * 1. 点位自身 `productId`（最高优先）；
 * 2. 定稿 / 活跃主报价单中该品类已选商品；
 * 3. 项目 `defaultProducts` 默认型号；
 * 未命中任何显式选型时返回 `null`（绝不盲目兜底任意目录商品，确保未选型点位诚实展示「点位品类 + 待选型」）。
 */
export function resolveOverviewPointProduct(
  point: { deviceType: string; productId?: string | null },
  lookup: OverviewProductLookup,
): OverviewCalloutProduct | null {
  const deviceType = normalizeDeviceTypeKey(point.deviceType)
  const ownId = typeof point.productId === 'string' ? point.productId.trim() : ''

  // Tier 1：点位自身显式绑定的 productId
  if (ownId) {
    const ownProd = lookup.catalogById.get(ownId)
    const ownQuote = lookup.quoteItemByProductId.get(ownId)
    if (ownProd && isActiveCompatibleProduct(ownProd, deviceType)) {
      return buildDesensitizedProduct(ownProd, 'point', lookup.sanitizeImageUrl, {
        displayName: ownQuote?.shortName ?? ownQuote?.name ?? null,
        model: ownQuote?.sku ?? null,
        imageUrl: extractRawMediaUrl(ownQuote?.image),
      })
    }
    if (ownQuote) {
      const label = ownQuote.shortName?.trim() || ownQuote.name?.trim() || ''
      if (label) {
        return {
          id: ownId,
          displayName: label,
          model: ownQuote.sku?.trim() || null,
          brandName: null,
          imageUrl: lookup.sanitizeImageUrl(extractRawMediaUrl(ownQuote.image)),
          source: 'point',
        }
      }
    }
  }

  // Tier 2：定稿 / 活跃主报价单该品类已选商品
  const quoteItem = lookup.quoteItemByDeviceType.get(deviceType)
  if (quoteItem) {
    const quoteProdId = relId(quoteItem.product)
    if (quoteProdId) {
      const quoteProd = lookup.catalogById.get(quoteProdId)
      if (quoteProd) {
        return buildDesensitizedProduct(quoteProd, 'quote', lookup.sanitizeImageUrl, {
          displayName: quoteItem.shortName ?? quoteItem.name ?? null,
          model: quoteItem.sku ?? null,
          imageUrl: extractRawMediaUrl(quoteItem.image),
        })
      }
    }
    // 无商品库外键的报价行：仅当具备明确型号或非待定价选型时视为已匹配商品，避免把空白「待定价占位行」误判为已选型
    const hasExplicitSelection =
      Boolean(quoteItem.sku?.trim()) ||
      Boolean(extractRawMediaUrl(quoteItem.image)) ||
      (quoteItem.pricePending !== true &&
        typeof quoteItem.price === 'number' &&
        Number.isFinite(quoteItem.price) &&
        quoteItem.price > 0)
    const quoteLabel = quoteItem.shortName?.trim() || quoteItem.name?.trim() || ''
    if (hasExplicitSelection && quoteLabel) {
      const syntheticId = quoteProdId || `quote:${quoteItem.id?.trim() || deviceType}`
      return {
        id: syntheticId,
        displayName: quoteLabel,
        model: quoteItem.sku?.trim() || null,
        brandName: null,
        imageUrl: lookup.sanitizeImageUrl(extractRawMediaUrl(quoteItem.image)),
        source: 'quote',
      }
    }
  }

  // Tier 3：项目默认型号 defaultProducts
  const defaultId = lookup.defaults[deviceType]
  if (defaultId) {
    const defProd = lookup.catalogById.get(defaultId)
    if (defProd && isActiveCompatibleProduct(defProd, deviceType)) {
      return buildDesensitizedProduct(defProd, 'default', lookup.sanitizeImageUrl)
    }
  }

  return null
}

/**
 * 将当前楼层有效点位聚合为左右双栏外引线卡片：
 * - 按「已匹配商品优先，否则按设备品类」聚合，杜绝 50–137 个点位画成蜘蛛网；
 * - 按组水平重心分左右栏（`meanRx < 0.5` 左栏，`meanRx >= 0.5` 右栏）；
 * - 代表锚点优先取最靠近外侧边缘的点位（左栏取最小 `rx`，右栏取最大 `rx`），缩短图内穿透距离；
 * - 每侧严格按 `anchorRy` 从上到下单调排序，为同侧零交叉引线奠定数学前置条件。
 */
export function buildFloorCallouts(
  points: readonly (OverviewCalloutPointInput & { product: OverviewCalloutProduct | null })[],
): OverviewFloorCallouts {
  const valid = points.filter(
    (p) =>
      typeof p.rx === 'number' &&
      Number.isFinite(p.rx) &&
      typeof p.ry === 'number' &&
      Number.isFinite(p.ry),
  )
  if (valid.length === 0) {
    return { left: [], right: [], totalGroups: 0 }
  }

  const groups = new Map<
    string,
    {
      key: string
      deviceType: string
      product: OverviewCalloutProduct | null
      members: Array<{ id: string; rx: number; ry: number }>
    }
  >()

  for (const pt of valid) {
    const dt = normalizeDeviceTypeKey(pt.deviceType)
    const key = pt.product ? `prod:${pt.product.id}` : `type:${dt}`
    const rx = Math.max(0.01, Math.min(0.99, pt.rx!))
    const ry = Math.max(0.01, Math.min(0.99, pt.ry!))
    let g = groups.get(key)
    if (!g) {
      g = { key, deviceType: dt, product: pt.product, members: [] }
      groups.set(key, g)
    }
    g.members.push({ id: pt.id, rx, ry })
  }

  const left: OverviewPointCalloutItem[] = []
  const right: OverviewPointCalloutItem[] = []

  for (const g of groups.values()) {
    const meanRx = g.members.reduce((sum, m) => sum + m.rx, 0) / g.members.length
    const sortedRy = [...g.members].map((m) => m.ry).sort((a, b) => a - b)
    const medianRy = sortedRy[Math.floor(sortedRy.length / 2)]!
    const side: 'left' | 'right' = meanRx < 0.5 ? 'left' : 'right'

    // 选最靠近对应外侧边缘的锚点（左栏最小 rx，右栏最大 rx），距离相近时取更贴近纵向中位线的点
    let anchor = g.members[0]!
    for (let i = 1; i < g.members.length; i++) {
      const m = g.members[i]!
      const edgeDiff = side === 'left' ? m.rx - anchor.rx : anchor.rx - m.rx
      if (
        edgeDiff < -0.015 ||
        (Math.abs(edgeDiff) <= 0.015 && Math.abs(m.ry - medianRy) < Math.abs(anchor.ry - medianRy))
      ) {
        anchor = m
      }
    }

    const typeMeta = deviceTypeOf(g.deviceType)
    const catMeta = categoryOfType(g.deviceType)
    const item: OverviewPointCalloutItem = {
      key: g.key,
      side,
      count: g.members.length,
      pointIds: g.members.map((m) => m.id),
      deviceType: g.deviceType,
      moduleKey: moduleKeyOfDeviceType(g.deviceType),
      categoryName: typeMeta?.name ?? '智能设备',
      categoryColor: catMeta?.color ?? '#525252',
      anchorPointId: anchor.id,
      anchorRx: anchor.rx,
      anchorRy: anchor.ry,
      product: g.product,
    }
    if (side === 'left') left.push(item)
    else right.push(item)
  }

  const byMonotonicY = (a: OverviewPointCalloutItem, b: OverviewPointCalloutItem) =>
    a.anchorRy - b.anchorRy || a.anchorRx - b.anchorRx || a.key.localeCompare(b.key)

  left.sort(byMonotonicY)
  right.sort(byMonotonicY)

  return { left, right, totalGroups: left.length + right.length }
}

/**
 * 选取某侧当前可见的代表卡片：
 * - 收起态且超出上限（默认 6 组）时，优先保留已匹配真实商品与数量更多的代表组；
 * - 随后按 `anchorRy` 重新单调排序，确保无论收起还是展开，同侧引线均严格保序、零交叉。
 */
export function selectVisibleSideCallouts(
  items: readonly OverviewPointCalloutItem[],
  expanded: boolean,
  maxPerSide = MAX_OVERVIEW_CALLOUTS_PER_SIDE,
): { visible: OverviewPointCalloutItem[]; hiddenCount: number } {
  if (expanded || items.length <= maxPerSide) {
    return { visible: [...items], hiddenCount: 0 }
  }
  const ranked = [...items]
    .sort((a, b) => {
      const prodDiff = Number(Boolean(b.product)) - Number(Boolean(a.product))
      if (prodDiff !== 0) return prodDiff
      if (b.count !== a.count) return b.count - a.count
      return a.anchorRy - b.anchorRy || a.key.localeCompare(b.key)
    })
    .slice(0, maxPerSide)
    .sort(
      (a, b) => a.anchorRy - b.anchorRy || a.anchorRx - b.anchorRx || a.key.localeCompare(b.key),
    )
  return { visible: ranked, hiddenCount: items.length - ranked.length }
}

export type BoxRect = {
  left: number
  top: number
  width: number
  height: number
}

export type ComputedLeaderLine = {
  key: string
  side: 'left' | 'right'
  color: string
  /** 平面图内代表点位锚点坐标（相对舞台容器） */
  ax: number
  ay: number
  /** 平面图外缘水平出线点 */
  exitX: number
  /** 卡片边缘落点坐标（相对舞台容器） */
  cx: number
  cy: number
  /** 柔和防交叉 SVG 路径：图内水平短出 → 沟槽单调三次贝塞尔平滑连至卡片中点 */
  pathD: string
}

/**
 * 依据真实 DOM 测量盒计算精准零错位 SVG 引线路径：
 * 因每侧锚点 `ay` 与卡片中点 `cy` 严格同向单调递增，两条平行线 `x = exitX` 与 `x = cx` 之间的
 * 水平切线三次贝塞尔曲线 `B(t) = (1-3t²+2t³)ay + (3t²-2t³)cy` 在数学上保证同侧零交叉。
 */
export function computeMonotonicLeaderLines(opts: {
  items: readonly OverviewPointCalloutItem[]
  stageRect: BoxRect
  planRect: BoxRect
  cardRects: ReadonlyMap<string, BoxRect>
  marginPx?: number
}): ComputedLeaderLine[] {
  const { items, stageRect, planRect, cardRects, marginPx = 8 } = opts
  if (planRect.width <= 0 || planRect.height <= 0) return []

  const planLeft = planRect.left - stageRect.left
  const planTop = planRect.top - stageRect.top
  const planRight = planLeft + planRect.width
  const lines: ComputedLeaderLine[] = []

  for (const item of items) {
    const cardRect = cardRects.get(item.key)
    if (!cardRect || cardRect.width <= 0 || cardRect.height <= 0) continue

    const ax = planLeft + item.anchorRx * planRect.width
    const ay = planTop + item.anchorRy * planRect.height
    const cy = cardRect.top - stageRect.top + cardRect.height / 2
    const cx =
      item.side === 'left'
        ? cardRect.left - stageRect.left + cardRect.width
        : cardRect.left - stageRect.left

    const exitX =
      item.side === 'left'
        ? Math.max(cx + 6, planLeft - marginPx)
        : Math.min(cx - 6, planRight + marginPx)
    const midX = (exitX + cx) / 2

    const r = (n: number) => Math.round(n * 10) / 10
    const pathD = `M ${r(ax)} ${r(ay)} L ${r(exitX)} ${r(ay)} C ${r(midX)} ${r(ay)} ${r(midX)} ${r(cy)} ${r(cx)} ${r(cy)}`

    lines.push({
      key: item.key,
      side: item.side,
      color: item.categoryColor,
      ax: r(ax),
      ay: r(ay),
      exitX: r(exitX),
      cx: r(cx),
      cy: r(cy),
      pathD,
    })
  }
  return lines
}
