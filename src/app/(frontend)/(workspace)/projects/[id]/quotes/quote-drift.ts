import { DEVICE_TYPE_ORDER, deviceTypeLabel, deviceTypeOf } from '@/lib/device-types'
import {
  fillDefaultProducts,
  isPointData,
  parseDefaults,
  pointDeviceType,
  summarizePoints,
  type PointCustomData,
} from '@/lib/point-map-items'
import { analyzeScene, type StoredScene } from '@/lib/point-scene'
import { inPointScope, type PointScope } from '@/lib/point-scopes'
import { requiresManualQuotePrice } from '@/lib/quotes'
import {
  isCompatibleDeviceType,
  type RoomContext,
  type SelectableProduct,
} from '@/plugins/smart-select/auto-select'

const NON_POINT_KINDS = new Set(['sheet', 'sheet-title', 'area', 'area-label', 'label'])

export type DriftProductLike = SelectableProduct & {
  tags?: string[] | null
}

export type DriftQuoteItemLike = {
  product?: string | null
  deviceType?: string | null
  name?: string | null
  quantity: number
}

export type QuoteCategoryDrift = {
  deviceType: string
  label: string
  pointCount: number
  quoteCount: number
  /** pointCount - quoteCount（>0 表示报价单少算，<0 表示报价单多算） */
  delta: number
  /** 该品类中因产品库暂缺匹配在售型号而无法自动入单的点位数 */
  pendingCount: number
  outOfScope?: boolean
}

export type QuotePointDriftReport = {
  hasPoints: boolean
  scope: PointScope
  /** 2D 点位图全部有效智能设备点位总数（已剔除底图/区域/文字等非计价辅助标记并按 id 去重） */
  allValidPointCount: number
  /** 当前同步范围内 2D 有效智能设备点位总数 */
  pointCount: number
  /** 当前同步范围内可解析为在售商品的点位总数 */
  resolvablePointCount: number
  /** 当前同步范围内因产品库暂缺合规型号而未能自动入单的点位总数 */
  pendingPointCount: number
  /** 当前报价单常规设备总件数（不含手工报价服务项） */
  quoteDeviceCount: number
  /** 净差额：pointCount - quoteDeviceCount */
  delta: number
  /** 绝对差额：Math.abs(delta) */
  diffCount: number
  /** 是否存在可通过「一键同步点位」立即修齐的真实差额或范围漂移 */
  needsSync: boolean
  /** 是否需要在报价页顶部展示差额提醒条 */
  hasDrift: boolean
  categoryDiffs: QuoteCategoryDrift[]
  pendingCategories: { deviceType: string; label: string; count: number }[]
  pointMapSignature: string
}

type RawSceneElement = {
  id?: unknown
  type?: unknown
  isDeleted?: boolean
  customData?: PointCustomData & { kind?: unknown }
}

/**
 * 与 `countScenePoints` 及服务端 `scopedPoints` 保持 100% 同源的有效点位提取：
 * - 剔除已删除元素、非 image 辅助画布图形（文字/箭头/框线）与 `NON_POINT_KINDS`（底图/区域/编号文字）；
 * - 按 `id` 去重，避免重复粘贴/脏数据导致的虚高点位；
 * - 补齐所属房间上下文（`room`），保证小空间吸顶灯与室内外监控选型口径与服务端同步完全一致。
 */
export function extractValidPointMapPoints(
  scene: Partial<StoredScene> | null | undefined,
): PointCustomData[] {
  const rawElements = (scene?.elements ?? []) as RawSceneElement[]
  if (!Array.isArray(rawElements) || rawElements.length === 0) return []

  const roomByPointId = new Map<string, RoomContext>()
  const analyzed = analyzeScene(scene)
  const areaById = new Map(analyzed.areas.map((a) => [a.id, a]))
  for (const pt of analyzed.points) {
    const area = pt.areaId ? areaById.get(pt.areaId) : undefined
    if (area) roomByPointId.set(pt.id, { areaType: area.areaType, name: area.name })
  }

  const seenIds = new Set<string>()
  const out: PointCustomData[] = []
  for (const el of rawElements) {
    if (!el || typeof el !== 'object' || el.isDeleted) continue
    if (typeof el.type === 'string' && el.type && el.type !== 'image') continue
    if (typeof el.customData?.kind === 'string' && NON_POINT_KINDS.has(el.customData.kind)) {
      continue
    }
    if (!isPointData(el.customData)) continue
    if (typeof el.id === 'string' && el.id) {
      if (seenIds.has(el.id)) continue
      seenIds.add(el.id)
    }
    const room = typeof el.id === 'string' ? roomByPointId.get(el.id) : undefined
    out.push(room ? { ...el.customData!, room } : el.customData!)
  }
  return out
}

function shortTypeName(deviceType: string): string {
  return deviceTypeOf(deviceType)?.name ?? deviceTypeLabel(deviceType)
}

function safeQty(qty: number | null | undefined): number {
  return typeof qty === 'number' && Number.isFinite(qty) && qty > 0 ? qty : 0
}

/**
 * 实时比对项目 2D 点位图有效智能设备点位 vs 当前报价单设备数量与品类差异：
 * - 与服务端 `syncQuoteWithPointMap` 使用同一套解析与匹配口径；
 * - 严格保留手工改价、换过同类型号 B、待报价、0 元赠品与同范围人工目录增项（不误报、不误删）；
 * - 清晰区分「一键同步可立即修齐的数量/品类漂移」与「产品库暂缺型号的待选型点位」。
 */
export function analyzeQuotePointDrift({
  scene,
  defaults,
  platform,
  products,
  items,
  scope,
}: {
  scene: Partial<StoredScene> | null | undefined
  defaults: unknown
  platform?: string | null
  products: readonly DriftProductLike[]
  items: readonly DriftQuoteItemLike[]
  scope: PointScope
}): QuotePointDriftReport {
  const allLivePoints = extractValidPointMapPoints(scene)
  const byId = new Map(products.map((p) => [p.id, p]))

  const currentNonManual: { row: DriftQuoteItemLike; qty: number; type: string | null }[] = []
  let quoteDeviceCount = 0
  for (const row of items) {
    const pid = row.product ?? null
    const prod = pid ? byId.get(pid) : undefined
    if (pid && requiresManualQuotePrice(prod)) continue
    const qty = safeQty(row.quantity)
    const type = row.deviceType ?? prod?.deviceType ?? null
    currentNonManual.push({ row, qty, type })
    quoteDeviceCount += qty
  }

  if (allLivePoints.length === 0) {
    return {
      hasPoints: false,
      scope,
      allValidPointCount: 0,
      pointCount: 0,
      resolvablePointCount: 0,
      pendingPointCount: 0,
      quoteDeviceCount,
      delta: -quoteDeviceCount,
      diffCount: 0,
      needsSync: false,
      hasDrift: false,
      categoryDiffs: [],
      pendingCategories: [],
      pointMapSignature: '',
    }
  }

  const scoped = allLivePoints.filter((cd) => inPointScope(pointDeviceType(cd, byId), scope))
  const roomContextsByType: Partial<Record<string, RoomContext[]>> = {}
  for (const pt of scoped) {
    if (!pt.room) continue
    const dt = pointDeviceType(pt, byId)
    ;(roomContextsByType[dt] ??= []).push(pt.room)
  }

  const resolvedDefaults = fillDefaultProducts(
    parseDefaults(defaults),
    products as SelectableProduct[],
    platform,
    'standard',
    { roomContextsByType },
  )
  const summary = summarizePoints(scoped, byId, resolvedDefaults)
  const entries = [...summary.products.entries()]
    .map(([id, row]) => ({ p: byId.get(id)!, row }))
    .filter((entry) => Boolean(entry.p))
    .sort(
      (a, b) =>
        DEVICE_TYPE_ORDER.indexOf(a.p.deviceType ?? a.row.deviceType) -
        DEVICE_TYPE_ORDER.indexOf(b.p.deviceType ?? b.row.deviceType),
    )

  const pointMapSignature = entries
    .map(({ p, row }) => `${p.id}:${p.deviceType ?? row.deviceType}:${row.count}`)
    .join('|')

  // 与 buildMergedSyncQuoteItems 保持一致的 1:1 行匹配，准确检测是否存在同步差量
  const byProductId = new Map<string, (typeof currentNonManual)[number]>()
  const unmatchedByType = new Map<string, (typeof currentNonManual)[number] | null>()
  for (const entry of currentNonManual) {
    const pid = entry.row.product ?? null
    if (pid && !byProductId.has(pid)) byProductId.set(pid, entry)
    if (entry.type && (!pid || !summary.products.has(pid))) {
      unmatchedByType.set(entry.type, unmatchedByType.has(entry.type) ? null : entry)
    }
  }

  const unmatchedProductsPerType = new Map<string, number>()
  for (const [id, row] of summary.products) {
    if (byProductId.has(id)) continue
    unmatchedProductsPerType.set(
      row.deviceType,
      (unmatchedProductsPerType.get(row.deviceType) ?? 0) + 1,
    )
  }

  const consumed = new Set<(typeof currentNonManual)[number]>()
  const matchedQuoteQtyByPointType = new Map<string, number>()
  let needsSync = false

  for (const { p, row } of entries) {
    const compatibleAltType =
      row.deviceType === 'ceiling-ap' && !unmatchedByType.has('ceiling-ap')
        ? 'ap-node'
        : row.deviceType
    const keep =
      byProductId.get(p.id) ??
      (unmatchedProductsPerType.get(row.deviceType) === 1
        ? (unmatchedByType.get(row.deviceType) ??
          (compatibleAltType !== row.deviceType ? unmatchedByType.get(compatibleAltType) : null))
        : null)
    if (!keep) {
      needsSync = true
      continue
    }
    consumed.add(keep)
    matchedQuoteQtyByPointType.set(
      row.deviceType,
      (matchedQuoteQtyByPointType.get(row.deviceType) ?? 0) + keep.qty,
    )
    if (keep.qty !== row.count) {
      needsSync = true
    }
  }

  // 把报价中未配对但同属该点位品类的额外行计入该品类报价数量（例如同类型分拆了 2 个不同型号），同时检测范围外残留行
  const outOfScopeByType = new Map<string, number>()
  for (const entry of currentNonManual) {
    if (consumed.has(entry)) continue
    const t = entry.type
    if (t && !inPointScope(t, scope)) {
      needsSync = true
      outOfScopeByType.set(t, (outOfScopeByType.get(t) ?? 0) + entry.qty)
      continue
    }
    if (t) {
      // 归并到兼容的点位品类（如 ceiling-ap / 同类型多行）
      let matchedPtType: string | null = summary.byType.has(t) ? t : null
      if (!matchedPtType) {
        for (const ptType of summary.byType.keys()) {
          if (isCompatibleDeviceType(t, ptType)) {
            matchedPtType = ptType
            break
          }
        }
      }
      if (matchedPtType) {
        matchedQuoteQtyByPointType.set(
          matchedPtType,
          (matchedQuoteQtyByPointType.get(matchedPtType) ?? 0) + entry.qty,
        )
      }
    }
  }

  const categoryDiffs: QuoteCategoryDrift[] = []
  const sortedPointTypes = [...summary.byType.keys()].sort(
    (a, b) => DEVICE_TYPE_ORDER.indexOf(a) - DEVICE_TYPE_ORDER.indexOf(b),
  )
  for (const dt of sortedPointTypes) {
    const pCount = summary.byType.get(dt) ?? 0
    const qCount = matchedQuoteQtyByPointType.get(dt) ?? 0
    const pendingCount = summary.pending.get(dt) ?? 0
    if (pCount !== qCount || pendingCount > 0) {
      categoryDiffs.push({
        deviceType: dt,
        label: shortTypeName(dt),
        pointCount: pCount,
        quoteCount: qCount,
        delta: pCount - qCount,
        pendingCount,
      })
    }
  }
  for (const [dt, qCount] of outOfScopeByType) {
    if (qCount <= 0) continue
    categoryDiffs.push({
      deviceType: dt,
      label: shortTypeName(dt),
      pointCount: 0,
      quoteCount: qCount,
      delta: -qCount,
      pendingCount: 0,
      outOfScope: true,
    })
  }

  const pendingCategories = [...summary.pending.entries()]
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => DEVICE_TYPE_ORDER.indexOf(a) - DEVICE_TYPE_ORDER.indexOf(b))
    .map(([deviceType, count]) => ({ deviceType, label: shortTypeName(deviceType), count }))

  const pointCount = scoped.length
  const pendingPointCount = summary.pendingTotal
  const resolvablePointCount = pointCount - pendingPointCount
  const delta = pointCount - quoteDeviceCount
  const diffCount = Math.abs(delta)
  const hasDrift = needsSync || pendingPointCount > 0

  return {
    hasPoints: true,
    scope,
    allValidPointCount: allLivePoints.length,
    pointCount,
    resolvablePointCount,
    pendingPointCount,
    quoteDeviceCount,
    delta,
    diffCount,
    needsSync,
    hasDrift,
    categoryDiffs,
    pendingCategories,
    pointMapSignature,
  }
}

/** 生成紧凑克制的品类差异摘要（例如「筒灯少 5、双开少 3」），最多展示前 maxItems 项。 */
export function formatCategoryDriftSummary(
  diffs: readonly QuoteCategoryDrift[],
  maxItems = 4,
): string {
  const active = diffs.filter((d) => d.delta !== 0)
  if (!active.length) return ''
  const shown = active.slice(0, maxItems).map((d) => {
    if (d.outOfScope) return `${d.label}范围外 ${d.quoteCount} 个`
    return d.delta > 0 ? `${d.label}少 ${d.delta} 个` : `${d.label}多 ${Math.abs(d.delta)} 个`
  })
  const rest = active.length - shown.length
  return rest > 0 ? `${shown.join('、')}等 ${active.length} 类` : shown.join('、')
}
