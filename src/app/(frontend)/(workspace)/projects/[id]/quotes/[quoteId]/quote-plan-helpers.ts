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
  /** 点位图当前范围与报价明细是否存在数量/型号增删差异 */
  needsSync: boolean
  /** 点位图在当前范围下的稳定指纹（用于会话内防重入/防死循环锁存） */
  pointMapSignature: string
}

/**
 * 与服务端 `syncQuoteWithPointMap` 采用同一套点位解析与换型匹配算法，
 * 精确判断当前报价是否落后于点位图：
 * - 手工改价、换过同类型号 B、`pricePending` 待报价标记、附加费用、优惠均不会误触发同步；
 * - 只有点位增删、设备类型变动或点位数量变化时返回 `needsSync: true`；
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

  const expectedLines = entries.map(({ p, row }) => {
    const keep =
      byProductId.get(p.id) ??
      (unmatchedProductsPerType.get(row.deviceType) === 1
        ? unmatchedByType.get(row.deviceType)
        : null)
    if (keep) {
      const keepProductId = keep.product
      const keepProduct = keepProductId ? byId.get(keepProductId) : undefined
      const fallbackProduct = keepProductId === p.id ? (keepProduct ?? p) : keepProduct
      return {
        product: keepProductId ?? '',
        deviceType: keep.deviceType ?? fallbackProduct?.deviceType ?? row.deviceType,
        quantity: row.count,
      }
    }
    return {
      product: p.id,
      deviceType: p.deviceType ?? row.deviceType,
      quantity: row.count,
    }
  })

  const serialize = (
    list: ReadonlyArray<{ product: string | null; deviceType: string | null; quantity: number }>,
  ) =>
    list
      .map((l) => `${l.product ?? ''}:${l.deviceType ?? ''}:${l.quantity}`)
      .sort()
      .join(';')

  const currentLines = currentNonManual.map((l) => ({
    product: l.product ?? '',
    deviceType: l.deviceType ?? (l.product ? (byId.get(l.product)?.deviceType ?? '') : ''),
    quantity: l.quantity,
  }))

  return {
    hasPoints: true,
    needsSync: serialize(expectedLines) !== serialize(currentLines),
    pointMapSignature,
  }
}
