'use client'

import { deviceTypeOf } from '@/lib/device-types'
import type { ShowcaseLine } from '@/lib/landing-showcase'
import { isCeilingApProduct, isCompatibleDeviceType } from '@/plugins/smart-select/auto-select'

/** 展示组件共用：设备类型中文名 */
export const deviceTypeName = (type: string) => deviceTypeOf(type)?.name ?? '设备'

/** 展示组件共用：按设备类型索引首条报价行 */
export function buildLineByType<T extends { type: string }>(
  lines: readonly T[] | undefined,
): Map<string, T> {
  const map = new Map<string, T>()
  for (const line of lines ?? []) {
    if (!map.has(line.type)) map.set(line.type, line)
  }
  return map
}

/** 展示组件共用：按产品 ID 索引首条报价行 */
export function buildLineByProductId<T extends { productId?: string | null }>(
  lines: readonly T[] | undefined,
): Map<string, T> {
  const map = new Map<string, T>()
  for (const line of lines ?? []) {
    if (line.productId && !map.has(line.productId)) map.set(line.productId, line)
  }
  return map
}

/**
 * 为点位图上的单个点位匹配对应的报价行：
 * 1. 优先按点位解析出的 `productId` 精确匹配（解决同设备类型多型号不同价与跨类型映射）；
 * 2. 其次按 `point.type === line.type` 精确匹配；
 * 3. 最后兜底兼容设备类型（例如 `ceiling-ap` 点位匹配 `ap-node` 吸顶 AP 报价行，避免漏算本层小计）。
 */
export function resolveShowcaseLineForPoint<
  T extends Pick<ShowcaseLine, 'type' | 'name' | 'sku'> & { productId?: string | null },
>(
  point: { type: string; productId?: string | null },
  lines: readonly T[] | undefined,
  lineByProductId: ReadonlyMap<string, T>,
  lineByType: ReadonlyMap<string, T>,
): T | null {
  if (point.productId) {
    const exactProduct = lineByProductId.get(point.productId)
    if (exactProduct) return exactProduct
  }
  const exactType = lineByType.get(point.type)
  if (exactType) return exactType
  if (!lines?.length) return null
  const compatible = lines.filter((line) => isCompatibleDeviceType(line.type, point.type))
  if (!compatible.length) return null
  if (point.type === 'ceiling-ap') {
    const ceilingPreferred = compatible.find((line) =>
      isCeilingApProduct({ name: line.name, deviceType: line.type, sku: line.sku }),
    )
    if (ceilingPreferred) return ceilingPreferred
  }
  return compatible[0] ?? null
}

/**
 * 成对解析点位的已定价行 / 待定价行（`rows` 聚合与悬浮价签共用）：
 * 1. 先按 `point.productId` 依次精确查 `lineByProductId` → `pendingByProductId`（防止同类型待定价点位被已定价行兜底截胡导致小计虚增与价签串台）；
 * 2. 两张 `productId` 表均未命中时，再按 `lines` → `pendingLines` 走类型与兼容类型兜底。
 */
export function resolveShowcasePointQuote<
  TLine extends Pick<ShowcaseLine, 'type' | 'name' | 'sku'> & { productId?: string | null },
  TPending extends Pick<ShowcaseLine, 'type' | 'name' | 'sku'> & { productId?: string | null },
>(
  point: { type: string; productId?: string | null },
  opts: {
    lines: readonly TLine[] | undefined
    lineByProductId: ReadonlyMap<string, TLine>
    lineByType: ReadonlyMap<string, TLine>
    pendingLines: readonly TPending[] | undefined
    pendingByProductId: ReadonlyMap<string, TPending>
    pendingByType: ReadonlyMap<string, TPending>
  },
): { line: TLine | null; pendingLine: TPending | null } {
  if (point.productId) {
    const exactPriced = opts.lineByProductId.get(point.productId)
    if (exactPriced) return { line: exactPriced, pendingLine: null }
    const exactPending = opts.pendingByProductId.get(point.productId)
    if (exactPending) return { line: null, pendingLine: exactPending }
  }
  const priced = resolveShowcaseLineForPoint(
    point,
    opts.lines,
    opts.lineByProductId,
    opts.lineByType,
  )
  if (priced) return { line: priced, pendingLine: null }
  const pending = resolveShowcaseLineForPoint(
    point,
    opts.pendingLines,
    opts.pendingByProductId,
    opts.pendingByType,
  )
  return { line: null, pendingLine: pending }
}
