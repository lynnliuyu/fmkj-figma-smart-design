import { DEVICE_TYPE_ORDER } from '@/lib/device-types'
import {
  fillDefaultProducts,
  isPointData,
  parseDefaults,
  pointDeviceType,
  summarizePoints,
  type PointCustomData,
} from '@/lib/point-map-items'
import { analyzeScene, normalizeScene, type StoredScene } from '@/lib/point-scene'
import { inPointScope, type PointScope } from '@/lib/point-scopes'
import { buildQuoteFloorGroups, type QuoteFloorGroup, type QuoteLineRef } from '@/lib/quote-areas'
import { requiresManualQuotePrice } from '@/lib/quotes'

import type { PreservedQuoteRow } from '../sync-merge'
import type { ProductOption, QuoteEditorLine } from './quote-items-table'

export type QuoteFloorView = QuoteFloorGroup & {
  sheetWidth?: number
  sheetHeight?: number
  mmPerUnit?: number | null
}

/**
 * 构建报价页按楼层 / 房间视图数据：
 * - 先归一化点位图场景（映射内置示例底图路径，修复 404 白底）；
 * - 补全每张图纸的真实场景尺寸（sheetWidth / sheetHeight，修复竖版户型被硬塞 3:2 框导致点位漂移）与标尺 mmPerUnit；
 * - 补全折线灯带（stripPath / stripLengthMm）与点位朝向（angle），确保产品图模式下折线灯带与房间轮廓 1:1 完整呈现。
 */
export function buildQuoteFloorViews(
  projectScene: Partial<StoredScene> | null | undefined,
  projectDefaults: unknown,
  products: ProductOption[],
  pricedItems: QuoteLineRef[],
): QuoteFloorView[] {
  if (!projectScene) return []
  const normalized = normalizeScene(projectScene)
  const floors = buildQuoteFloorGroups(normalized, projectDefaults, products, pricedItems)
  if (!floors.length) return []

  const { sheets, points } = analyzeScene(normalized)
  const sheetById = new Map(sheets.map((s) => [s.id, s]))
  const pointById = new Map(points.map((p) => [p.id, p]))

  return floors.map((floor) => {
    const sheet = sheetById.get(floor.sheetId)
    return {
      ...floor,
      sheetWidth: sheet?.width,
      sheetHeight: sheet?.height,
      mmPerUnit: sheet?.mmPerUnit ?? null,
      planPoints: floor.planPoints.map((pt) => {
        const scenePt = pointById.get(pt.id)
        if (!scenePt) return pt
        return {
          ...pt,
          ...(typeof scenePt.angle === 'number' ? { angle: scenePt.angle } : {}),
          ...(scenePt.stripPath ? { stripPath: scenePt.stripPath } : {}),
          ...(scenePt.stripLengthMm !== undefined ? { stripLengthMm: scenePt.stripLengthMm } : {}),
        }
      }),
    }
  })
}

export type QuotePointMapSyncCheck = {
  /** 项目点位图中是否存在有效点位（空点位图绝不自动覆盖手工空白报价） */
  hasPoints: boolean
  /** 点位图当前范围与报价明细是否存在需要同步的数量/新增点位或越界范围差异 */
  needsSync: boolean
  /** 点位图在当前范围下的稳定指纹（用于会话内防重入/防死循环锁存） */
  pointMapSignature: string
}

/**
 * 与服务端 `syncQuoteFromPointMap` 采用同一套点位解析与换型匹配算法，
 * 精确判断当前报价是否落后于点位图：
 * - 手工改价、换过同类型号 B、`pricePending` 待报价标记、0 元赠品、附加费用、优惠均不会误触发同步；
 * - 人工通过「+ 添加产品」加入的同范围普通目录增项（图纸无对应点位）视为保留增项，绝不误触发同步或误删；
 * - 只有点位图出现新增设备、点位数量变化，或报价中存在明确超出当前同步范围的品类时才返回 `needsSync: true`；
 * - 空白点位图返回 `hasPoints: false, needsSync: false`，保护手工新建报价。
 */
export function evaluateQuotePointMapSync({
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
  products: ProductOption[]
  items: QuoteEditorLine[]
  scope: PointScope
}): QuotePointMapSyncCheck {
  const rawElements = (scene?.elements ?? []) as {
    isDeleted?: boolean
    customData?: PointCustomData
  }[]
  const allLivePoints = rawElements
    .filter((el) => !el?.isDeleted && isPointData(el?.customData))
    .map((el) => el.customData!)

  if (allLivePoints.length === 0) {
    return { hasPoints: false, needsSync: false, pointMapSignature: '' }
  }

  const byId = new Map(products.map((p) => [p.id, p]))
  const scoped = allLivePoints.filter((cd) => inPointScope(pointDeviceType(cd, byId), scope))
  const resolvedDefaults = fillDefaultProducts(parseDefaults(defaults), products, platform)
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

  const byProductId = new Map<string, QuoteEditorLine>()
  const unmatchedByType = new Map<string, QuoteEditorLine | null>()
  const currentNonManual: QuoteEditorLine[] = []

  for (const row of items) {
    const pid = row.product
    if (pid && requiresManualQuotePrice(byId.get(pid))) continue
    currentNonManual.push(row)
    if (pid && !byProductId.has(pid)) byProductId.set(pid, row)
    const type = row.deviceType ?? (pid ? byId.get(pid)?.deviceType : null)
    if (type && (!pid || !summary.products.has(pid))) {
      unmatchedByType.set(type, unmatchedByType.has(type) ? null : row)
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

  const consumed = new Set<QuoteEditorLine>()
  let needsSync = false

  for (const { p, row } of entries) {
    const keep =
      byProductId.get(p.id) ??
      (unmatchedProductsPerType.get(row.deviceType) === 1
        ? unmatchedByType.get(row.deviceType)
        : null)
    if (!keep) {
      needsSync = true
      break
    }
    consumed.add(keep)
    if (keep.quantity !== row.count) {
      needsSync = true
      break
    }
  }

  if (!needsSync) {
    // 仅当未匹配行明确不属于当前同步范围（例如切到「不含灯具」后仍残留灯具）才需要同步；
    // 属于当前范围的手工目录增项（如通过「+ 添加产品」加入的普通目录商品）原样保留，绝不触发误删。
    for (const row of currentNonManual) {
      if (consumed.has(row)) continue
      const rowType =
        row.deviceType ?? (row.product ? (byId.get(row.product)?.deviceType ?? null) : null)
      if (rowType && !inPointScope(rowType, scope)) {
        needsSync = true
        break
      }
    }
  }

  return {
    hasPoints: true,
    needsSync,
    pointMapSignature,
  }
}

const SCOPE_OVERRIDE_PREFIX = 'eevee:quote-scope-overrides:'

const overrideKeyOf = (row: Pick<PreservedQuoteRow, 'product' | 'deviceType'>): string | null => {
  if (row.product) return `p:${row.product}`
  if (row.deviceType) return `t:${row.deviceType}`
  return null
}

export function toPreservedQuoteRow(line: QuoteEditorLine): PreservedQuoteRow {
  return {
    product: line.product,
    deviceType: line.deviceType,
    name: line.name,
    shortName: line.shortName || null,
    sku: line.sku || null,
    unit: line.unit || null,
    price: line.price,
    pricePending: Boolean(line.pendingPrice),
  }
}

export function mergePreservedRows(
  existing: readonly PreservedQuoteRow[],
  incoming: readonly QuoteEditorLine[],
): PreservedQuoteRow[] {
  const incomingTypes = new Set(
    incoming.map((line) => line.deviceType).filter((t): t is string => Boolean(t)),
  )
  const map = new Map<string, PreservedQuoteRow>()
  for (const row of existing) {
    // 同一设备类型在当前明细中出现时，以最新明细为准（换型 A→B 时自动淘汰旧快照 A）；
    // 当前范围被暂时过滤掉的设备类型（如「不含灯具」隐藏的灯具）则完整保留其先前改价/换型快照。
    if (row.deviceType && incomingTypes.has(row.deviceType)) continue
    const k = overrideKeyOf(row)
    if (k) map.set(k, row)
  }
  for (const line of incoming) {
    const row = toPreservedQuoteRow(line)
    const k = overrideKeyOf(row)
    if (k) map.set(k, row)
  }
  return [...map.values()]
}

export function removePreservedRow(
  existing: readonly PreservedQuoteRow[],
  removed: Pick<QuoteEditorLine, 'product' | 'deviceType'>,
): PreservedQuoteRow[] {
  const targetKey = overrideKeyOf(removed)
  if (!targetKey) return [...existing]
  return existing.filter((row) => overrideKeyOf(row) !== targetKey)
}

export function readQuoteOverrideStash(quoteId: string): PreservedQuoteRow[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(`${SCOPE_OVERRIDE_PREFIX}${quoteId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PreservedQuoteRow[]) : []
  } catch {
    return []
  }
}

export function writeQuoteOverrideStash(quoteId: string, rows: readonly PreservedQuoteRow[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${SCOPE_OVERRIDE_PREFIX}${quoteId}`, JSON.stringify(rows))
  } catch {
    // 隐私模式或配额受限时静默退回内存缓存
  }
}
