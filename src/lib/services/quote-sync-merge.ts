import { relId } from '@/lib/access'
import type { CatalogProduct } from '@/lib/cached-data'
import { resolveSyncedEntryQuantity } from '@/lib/light-strip-quote'
import { inPointScope, POINT_SCOPES, type PointScope } from '@/lib/point-scopes'
import {
  hasCatalogPositivePrice,
  isPendingQuotePrice,
  isPositiveQuotePrice,
  requiresManualQuotePrice,
} from '@/lib/quotes'
import type { Quote } from '@/payload-types'

export type StoredQuoteItem = NonNullable<Quote['items']>[number]

/**
 * 切换同步范围（例如 全部 → 不含灯具 → 全部）期间，用于在客户端暂存并回传给服务端的单行人工定价/换型快照。
 * 服务端严格校验产品归属、品类一致与价格合法性，数量始终以服务端点位图真值为准。
 */
export type PreservedQuoteRow = {
  product: string | null
  deviceType: string | null
  name: string
  shortName: string | null
  sku: string | null
  unit: string | null
  price: number
  pricePending: boolean
}

export type SyncEntry = {
  p: CatalogProduct
  row: {
    count: number
    quantity?: number
    meters?: number
    fromDefault: number
    deviceType: string
  }
}

export type MergedQuoteItem = {
  id?: string
  product: string | null
  deviceType: string | null
  image: string | null
  name: string
  shortName: string | null
  sku: string | null
  unit: string | null
  price: number
  pricePending: boolean
  quantity: number
}

export const scopeSuffix = (scope: PointScope) =>
  scope === 'all' ? '' : `（${POINT_SCOPES.find((s) => s.value === scope)!.label}）`

export function formatScopedQuoteTitle(rawTitle: string | null | undefined, scope: PointScope) {
  const baseTitle = (rawTitle ?? '报价').replace(/（(全部|不含灯具|仅开关|开关\+灯光)）/g, '')
  return `${baseTitle}${scopeSuffix(scope)}`
}

function normalizeStoredRow(
  row: StoredQuoteItem,
  byId: Map<string, CatalogProduct>,
): MergedQuoteItem {
  const pid = relId(row.product)
  const live = pid ? byId.get(pid) : undefined
  const pricePending =
    (row as { pricePending?: unknown }).pricePending === true || isPendingQuotePrice(row, live)
  const rawPrice = typeof row.price === 'number' && Number.isFinite(row.price) ? row.price : 0
  return {
    ...(row.id ? { id: row.id } : {}),
    product: pid ?? null,
    deviceType: row.deviceType ?? live?.deviceType ?? null,
    image: relId(row.image) ?? live?.image?.id ?? null,
    name: row.name,
    shortName:
      typeof row.shortName === 'string' && row.shortName.trim() ? row.shortName.trim() : null,
    sku: row.sku ?? null,
    unit: row.unit ?? null,
    price: pricePending ? 0 : rawPrice,
    pricePending,
    quantity: row.quantity,
  }
}

function sanitizePreservedRows(
  preservedRows: readonly PreservedQuoteRow[] | undefined,
): PreservedQuoteRow[] {
  if (!Array.isArray(preservedRows) || !preservedRows.length) return []
  const out: PreservedQuoteRow[] = []
  for (const raw of preservedRows.slice(0, 300)) {
    if (!raw || typeof raw !== 'object') continue
    if (typeof raw.price !== 'number' || !Number.isFinite(raw.price) || raw.price < 0) continue
    out.push({
      product: typeof raw.product === 'string' && raw.product.trim() ? raw.product.trim() : null,
      deviceType:
        typeof raw.deviceType === 'string' && raw.deviceType.trim() ? raw.deviceType.trim() : null,
      name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 200) : '',
      shortName:
        typeof raw.shortName === 'string' && raw.shortName.trim()
          ? raw.shortName.trim().slice(0, 24)
          : null,
      sku: typeof raw.sku === 'string' && raw.sku.trim() ? raw.sku.trim().slice(0, 100) : null,
      unit: typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim().slice(0, 10) : null,
      price: Math.round(raw.price * 100) / 100,
      pricePending: Boolean(raw.pricePending),
    })
  }
  return out
}

function buildRestoredPreservedItem(
  preserved: PreservedQuoteRow,
  entry: SyncEntry,
  byId: Map<string, CatalogProduct>,
): MergedQuoteItem | null {
  const { p, row } = entry
  const expectedType = p.deviceType ?? row.deviceType
  let targetProduct: CatalogProduct | undefined = p
  if (preserved.product) {
    const candidate = byId.get(preserved.product)
    if (!candidate) return null
    if (candidate.id !== p.id) {
      if (candidate.deviceType !== expectedType) return null
      if (candidate.status !== 'active' && !requiresManualQuotePrice(candidate)) return null
    }
    targetProduct = candidate
  }
  const manualPrice = requiresManualQuotePrice(targetProduct)
  if (manualPrice && !isPositiveQuotePrice(preserved.price)) return null

  const pricePending = isPositiveQuotePrice(preserved.price)
    ? false
    : !manualPrice && !hasCatalogPositivePrice(targetProduct)
      ? true
      : preserved.pricePending

  const effectiveUnit = preserved.unit?.trim() || targetProduct.unit?.trim() || null
  return {
    product: targetProduct.id,
    deviceType: targetProduct.deviceType ?? expectedType,
    image: targetProduct.image?.id ?? null,
    name: preserved.name || targetProduct.name,
    shortName: preserved.shortName ?? (targetProduct.shortName?.trim() || null),
    sku: preserved.sku ?? targetProduct.sku ?? null,
    unit: effectiveUnit,
    price: pricePending ? 0 : preserved.price,
    pricePending,
    quantity: resolveSyncedEntryQuantity(row, effectiveUnit),
  }
}

/**
 * 合并点位图同步结果与当前报价快照：
 * 1. 点位图已有条目优先保留库中既有改价、换型 B、待报价（pricePending）与 0 元赠品语义，仅同步数量；
 * 2. 若某设备因先前切换到较窄范围（如「不含灯具」）暂被移除，切回「全部点位」时从受校验的 preservedRows 还原其人工单价/换型；
 * 3. 当 `preserveUnmatchedInScope !== false` 时，保留属于当前同步范围的手工增项，仅移除被范围排除的品类；
 * 4. 服务端同步差量检测：若标题与全部明细逐字段一致则返回 changed=false，调用方可跳过写库。
 */
export function buildMergedSyncQuoteItems({
  storedItems,
  entries,
  summaryProducts,
  byId,
  scope,
  preservedRows,
  preserveUnmatchedInScope = true,
}: {
  storedItems: readonly StoredQuoteItem[]
  entries: readonly SyncEntry[]
  summaryProducts: ReadonlyMap<string, { count: number; fromDefault: number; deviceType: string }>
  byId: Map<string, CatalogProduct>
  scope: PointScope
  preservedRows?: readonly PreservedQuoteRow[]
  preserveUnmatchedInScope?: boolean
}): { items: MergedQuoteItem[]; changed: boolean } {
  const byProductId = new Map<string, StoredQuoteItem>()
  const unmatchedByType = new Map<string, StoredQuoteItem | null>()
  const manualItems: StoredQuoteItem[] = []
  const regularStored: StoredQuoteItem[] = []

  for (const row of storedItems) {
    const pid = relId(row.product)
    if (pid && requiresManualQuotePrice(byId.get(pid))) {
      manualItems.push(row)
      continue
    }
    regularStored.push(row)
    if (pid && !byProductId.has(pid)) byProductId.set(pid, row)
    const type = row.deviceType ?? (pid ? byId.get(pid)?.deviceType : null)
    if (type && (!pid || !summaryProducts.has(pid))) {
      unmatchedByType.set(type, unmatchedByType.has(type) ? null : row)
    }
  }

  const unmatchedProductsPerType = new Map<string, number>()
  for (const [id, row] of summaryProducts) {
    if (byProductId.has(id)) continue
    unmatchedProductsPerType.set(
      row.deviceType,
      (unmatchedProductsPerType.get(row.deviceType) ?? 0) + 1,
    )
  }

  const sanitizedPreserved = sanitizePreservedRows(preservedRows)
  const preservedByProductId = new Map<string, PreservedQuoteRow>()
  const preservedByType = new Map<string, PreservedQuoteRow | null>()
  for (const pRow of sanitizedPreserved) {
    if (pRow.product && !preservedByProductId.has(pRow.product)) {
      preservedByProductId.set(pRow.product, pRow)
    }
    const pType =
      pRow.deviceType ?? (pRow.product ? (byId.get(pRow.product)?.deviceType ?? null) : null)
    if (pType) {
      preservedByType.set(pType, preservedByType.has(pType) ? null : pRow)
    }
  }

  const consumedStored = new Set<StoredQuoteItem>()

  const nextItems: MergedQuoteItem[] = entries.map((entry) => {
    const { p, row } = entry
    const keep =
      byProductId.get(p.id) ??
      (unmatchedProductsPerType.get(row.deviceType) === 1
        ? unmatchedByType.get(row.deviceType)
        : null)
    if (keep) {
      consumedStored.add(keep)
      const keepProductId = relId(keep.product)
      const isSameProduct = keepProductId === p.id
      const keepProduct = keepProductId ? byId.get(keepProductId) : undefined
      // 历史报价行手工换过同类型号 B 或原绑定产品已删时，缺失字段仅回退历史行或其原产品（#282, #373）
      const fallbackProduct = isSameProduct ? (keepProduct ?? p) : keepProduct
      const keepName = typeof keep.name === 'string' && keep.name.trim() ? keep.name : null
      const keepShortName =
        typeof keep.shortName === 'string' && keep.shortName.trim() ? keep.shortName : null
      const keepPrice =
        typeof keep.price === 'number' && Number.isFinite(keep.price) ? keep.price : null
      const skuTag = typeof keep.sku === 'string' && keep.sku.trim() ? keep.sku.trim() : null
      const missingCatalogName = (skuTag ? `已删除产品（${skuTag}）` : '已删除产品').slice(0, 200)
      const keepWasPending =
        (keep as { pricePending?: unknown }).pricePending === true ||
        isPendingQuotePrice(keep, fallbackProduct)
      const fallbackPrice =
        keepPrice ??
        (fallbackProduct && hasCatalogPositivePrice(fallbackProduct)
          ? fallbackProduct.price
          : isSameProduct && hasCatalogPositivePrice(p)
            ? p.price
            : null)
      const pricePending = isPositiveQuotePrice(fallbackPrice)
        ? false
        : keepWasPending || fallbackPrice === null
      const effectiveUnit = keep.unit?.trim() || fallbackProduct?.unit?.trim() || null
      return {
        ...(keep.id ? { id: keep.id } : {}),
        product: keepProductId ?? null,
        deviceType: keep.deviceType ?? fallbackProduct?.deviceType ?? row.deviceType,
        image: relId(keep.image) ?? fallbackProduct?.image?.id ?? null,
        name: keepName ?? fallbackProduct?.name ?? (isSameProduct ? p.name : missingCatalogName),
        shortName: keepShortName ?? (fallbackProduct?.shortName?.trim() || null),
        sku: keep.sku ?? fallbackProduct?.sku ?? null,
        unit: effectiveUnit,
        price: pricePending ? 0 : (fallbackPrice ?? 0),
        pricePending,
        quantity: resolveSyncedEntryQuantity(row, effectiveUnit),
      }
    }

    const preserved =
      preservedByProductId.get(p.id) ??
      (unmatchedProductsPerType.get(row.deviceType) === 1
        ? preservedByType.get(row.deviceType)
        : null)
    if (preserved) {
      const restored = buildRestoredPreservedItem(preserved, entry, byId)
      if (restored) return restored
    }

    const pricePending = !requiresManualQuotePrice(p) && !hasCatalogPositivePrice(p)
    return {
      product: p.id,
      deviceType: p.deviceType ?? row.deviceType,
      image: p.image?.id ?? null,
      name: p.name,
      shortName: p.shortName ?? null,
      sku: p.sku,
      unit: p.unit,
      price: pricePending ? 0 : p.price,
      pricePending,
      quantity: resolveSyncedEntryQuantity(row, p.unit),
    }
  })

  const preservedUnmatchedInScope: MergedQuoteItem[] = []
  if (preserveUnmatchedInScope) {
    for (const row of regularStored) {
      if (consumedStored.has(row)) continue
      const pid = relId(row.product)
      const rowType = row.deviceType ?? (pid ? (byId.get(pid)?.deviceType ?? null) : null)
      if (rowType && !inPointScope(rowType, scope)) continue
      preservedUnmatchedInScope.push(normalizeStoredRow(row, byId))
    }
  }

  const normalizedManual = manualItems.map((row) => normalizeStoredRow(row, byId))
  const finalItems = [...nextItems, ...preservedUnmatchedInScope, ...normalizedManual]
  const currentNormalized = storedItems.map((row) => normalizeStoredRow(row, byId))

  const itemKey = (i: MergedQuoteItem) =>
    JSON.stringify([
      i.product ?? null,
      i.deviceType ?? null,
      i.name,
      i.shortName ?? null,
      i.sku ?? null,
      i.unit ?? null,
      i.image ?? null,
      i.price,
      i.pricePending,
      i.quantity,
    ])

  const changed =
    currentNormalized.length !== finalItems.length ||
    currentNormalized.some((cur, idx) => itemKey(cur) !== itemKey(finalItems[idx]!))

  return { items: finalItems, changed }
}
