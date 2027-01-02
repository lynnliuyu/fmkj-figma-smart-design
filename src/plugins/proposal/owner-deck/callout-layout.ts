/**
 * 方案书分系统 2D 专图「画廊极简左右正交外引线」纯数学排布器（Issue #904）：
 * - 100% 确定性纯函数（零 DOM / ResizeObserver），确保 SSR、连续滚读、全屏幻灯片与横版 PDF 打印完全一致；
 * - 复用 `contentCrop` + `sheetCanvasSize` 精确反算每个真实点位在展板内的像素坐标；
 * - 左右两侧按真实 `anchorY` 严格单调排序并分配等距槽位与错层正交走线通道，零重叠、零交叉；
 * - 超过 12 类时保留前 11 类实图图注，余下诚实合并为 1 条汇总行（零截断、零「展开其余」按钮）；
 * - 商品名强制走 `cleanOwnerProductName`，彻底剥离 `YEELIGHT-SCRAPED-*` / `XLSX-CLEAN-*` 等内部 SKU。
 */
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import type { AreaInfo, SheetInfo } from '@/lib/point-scene'

import type { DeckPoint } from '../deck/model'
import { contentCrop, sheetCanvasSize } from '../deck/parts'
import { cleanOwnerProductName } from './label-utils'
import { safeOwnerProductImageUrl, type OwnerDeckPoint, type OwnerDeviceSummaryRow } from './model'

export const MAX_SUBSYSTEM_CALLOUTS_PER_SIDE = 6
export const MAX_SUBSYSTEM_CALLOUT_TOTAL = MAX_SUBSYSTEM_CALLOUTS_PER_SIDE * 2

export type SubsystemCalloutStageGeometry = {
  stageW: number
  stageH: number
  colW: number
  gutterW: number
  planW: number
  planH: number
  planLeft: number
  planTop: number
}

export const DEFAULT_CALLOUT_STAGE: SubsystemCalloutStageGeometry = {
  stageW: 1312,
  stageH: 520,
  colW: 292,
  gutterW: 54,
  planW: 620,
  planH: 488,
  planLeft: 346,
  planTop: 16,
}

export type PlacedCalloutItem = {
  key: string
  side: 'left' | 'right'
  deviceType: string
  typeName: string
  displayName: string
  imageUrl: string | null
  count: number
  unit: string
  color: string
  pending: boolean
  isOverflowSummary: boolean
  /** 展板坐标系下的真实锚点（最左/最右点位中心） */
  anchorX: number
  anchorY: number
  /** 正交折线拐点 X 坐标（落在左右留白通道内，按层单调错开避免叠线/交叉） */
  elbowX: number
  /** 连接至图注内侧的终点 X / Y */
  targetX: number
  targetY: number
  /** 折线圆角半径（<= 8px，近水平时为 0） */
  cornerRadius: number
  /** 图注 HTML 盒位置（absolute 定位，像素精确对齐 leader 终点） */
  boxLeft: number
  boxTop: number
  boxWidth: number
  boxHeight: number
  /** SVG `<path d="..." />` 优雅大圆角正交折线（R<=8px） */
  svgPath: string
}

export type SubsystemCalloutLayout = {
  geometry: SubsystemCalloutStageGeometry
  left: PlacedCalloutItem[]
  right: PlacedCalloutItem[]
  all: PlacedCalloutItem[]
  /** 便于单测核验的槽位总点数（与输入 `points.length` 守恒） */
  totalCount: number
  mergedOverflowCount: number
}

type GroupBucket = {
  key: string
  deviceType: string
  typeName: string
  displayName: string
  imageUrl: string | null
  count: number
  unit: string
  color: string
  pending: boolean
  isOverflowSummary: boolean
  coords: Array<{ x: number; y: number }>
  meanX: number
}

function projectToStage(
  rx: number,
  ry: number,
  sw: number,
  sh: number,
  vx: number,
  vy: number,
  k: number,
  planLeft: number,
  planTop: number,
): { x: number; y: number } {
  return {
    x: planLeft + (rx * sw - vx) * k,
    y: planTop + (ry * sh - vy) * k,
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

function buildDisplayLabel(row: OwnerDeviceSummaryRow): string {
  const isPending = row.pending || !row.modelLabel || row.modelLabel === '待选型'
  if (isPending) return `${row.typeName}（待选型）`
  const cleaned = cleanOwnerProductName({
    name: row.modelLabel,
    brand: row.brand,
    pending: false,
  }).displayName
  return cleaned || row.typeName
}

function buildRoundedOrthoPath(
  ax: number,
  ay: number,
  ex: number,
  ty: number,
  tx: number,
): { svgPath: string; cornerRadius: number } {
  const dy = ty - ay
  const absDy = Math.abs(dy)
  if (absDy <= 2) {
    return { svgPath: `M ${ax} ${ay} H ${tx}`, cornerRadius: 0 }
  }
  const dx1 = ex - ax
  const dx2 = tx - ex
  const r = round1(Math.min(8, absDy / 2, Math.abs(dx1), Math.abs(dx2)))
  if (r < 1) {
    return { svgPath: `M ${ax} ${ay} H ${ex} V ${ty} H ${tx}`, cornerRadius: 0 }
  }
  const sgnX1 = dx1 < 0 ? -1 : 1
  const sgnX2 = dx2 < 0 ? -1 : 1
  const sgnY = dy < 0 ? -1 : 1
  const x1 = round1(ex - sgnX1 * r)
  const y1 = round1(ay + sgnY * r)
  const y2 = round1(ty - sgnY * r)
  const x2 = round1(ex + sgnX2 * r)
  return {
    svgPath: `M ${ax} ${ay} H ${x1} Q ${ex} ${ay} ${ex} ${y1} V ${y2} Q ${ex} ${ty} ${x2} ${ty} H ${tx}`,
    cornerRadius: r,
  }
}

function computeSideSlots(
  items: GroupBucket[],
  side: 'left' | 'right',
  geom: SubsystemCalloutStageGeometry,
): PlacedCalloutItem[] {
  if (items.length === 0) return []

  const planRight = geom.planLeft + geom.planW
  const planBottom = geom.planTop + geom.planH

  // 每个分组取最靠外侧的真实点位作为引线锚点，并钳位至 2D 图框边界内
  const withAnchor = items.map((item) => {
    const sorted = [...item.coords].sort((a, b) =>
      side === 'left' ? a.x - b.x || a.y - b.y : b.x - a.x || a.y - b.y,
    )
    const fallbackX = side === 'left' ? geom.planLeft + 36 : planRight - 36
    const fallbackY = geom.planTop + geom.planH / 2
    const rawAnchor = sorted[0] ?? { x: fallbackX, y: fallbackY }
    const anchorX = clamp(rawAnchor.x, geom.planLeft, planRight)
    const anchorY = clamp(rawAnchor.y, geom.planTop, planBottom)
    return { item, anchorX, anchorY }
  })

  // 严格按锚点 Y 坐标单调升序排列，数学保证同侧折线零交叉
  withAnchor.sort(
    (a, b) =>
      a.anchorY - b.anchorY || a.anchorX - b.anchorX || a.item.key.localeCompare(b.item.key),
  )

  const n = withAnchor.length
  const padY = 26
  const gap = n >= 6 ? 8 : 12
  const usableH = geom.stageH - padY * 2 - gap * (n - 1)
  const boxHeight = Math.max(54, Math.min(76, Math.floor(usableH / n)))
  const totalBlockH = n * boxHeight + (n - 1) * gap
  const startTop = Math.round((geom.stageH - totalBlockH) / 2)

  // 按 dy = targetY - anchorY 为每条引线分配严格互不相同的通道 rank（0..n-1）：
  // - dy >= 0（向下折线）按 idx 升序从外向内（offset 小 → 大），杜绝 T 字结与横竖交叉；
  // - dy < 0（向上折线）按 idx 升序从内向外（offset 大 → 小），杜绝 T 字结与横竖交叉。
  const entries = withAnchor.map((entry, idx) => {
    const boxTop = startTop + idx * (boxHeight + gap)
    const targetY = boxTop + boxHeight / 2
    return { ...entry, idx, boxTop, targetY, dy: targetY - entry.anchorY }
  })
  const downEntries = entries.filter((e) => e.dy >= 0)
  const upEntries = entries.filter((e) => e.dy < 0)
  const laneRankByIdx = new Map<number, number>()
  downEntries.forEach((e, i) => laneRankByIdx.set(e.idx, i))
  upEntries.forEach((e, i) => laneRankByIdx.set(e.idx, n - 1 - i))

  const edgeX = side === 'left' ? geom.colW : geom.stageW - geom.colW
  const gutterPad = 10
  const minGutterOffset = gutterPad
  const maxGutterOffset = Math.max(gutterPad + 8, geom.gutterW - gutterPad)

  return entries.map(({ item, anchorX, anchorY, idx, boxTop, targetY }) => {
    const rank = laneRankByIdx.get(idx) ?? idx
    const frac = n <= 1 ? 0.5 : rank / (n - 1)
    const offset = minGutterOffset + frac * (maxGutterOffset - minGutterOffset)
    const elbowX = side === 'left' ? edgeX + offset : edgeX - offset
    const targetX = edgeX

    const ax = round1(anchorX)
    const ay = round1(anchorY)
    const ex = round1(elbowX)
    const tx = round1(targetX)
    const ty = round1(targetY)

    const { svgPath, cornerRadius } = buildRoundedOrthoPath(ax, ay, ex, ty, tx)

    return {
      key: item.key,
      side,
      deviceType: item.deviceType,
      typeName: item.typeName,
      displayName: item.displayName,
      imageUrl: item.imageUrl,
      count: item.count,
      unit: item.unit,
      color: item.color,
      pending: item.pending,
      isOverflowSummary: item.isOverflowSummary,
      anchorX: ax,
      anchorY: ay,
      elbowX: ex,
      targetX: tx,
      targetY: ty,
      cornerRadius,
      boxLeft: side === 'left' ? 0 : geom.stageW - geom.colW,
      boxTop,
      boxWidth: geom.colW,
      boxHeight,
      svgPath,
    }
  })
}

export function computeSubsystemCalloutLayout({
  sheet,
  points,
  areas = [],
  allPointsForCrop,
  deviceRows,
  geometry = DEFAULT_CALLOUT_STAGE,
}: {
  sheet: SheetInfo
  points: readonly OwnerDeckPoint[]
  areas?: AreaInfo[]
  allPointsForCrop?: readonly DeckPoint[]
  deviceRows: readonly OwnerDeviceSummaryRow[]
  geometry?: SubsystemCalloutStageGeometry
}): SubsystemCalloutLayout {
  const { sw, sh } = sheetCanvasSize(sheet)
  const cropPoints = (allPointsForCrop ?? points) as DeckPoint[]
  const effectiveCrop = contentCrop(sheet, areas, cropPoints)
  const box = effectiveCrop ?? { x: 0, y: 0, w: sw, h: sh }
  const k = Math.min(geometry.planW / box.w, geometry.planH / box.h)
  const vw = geometry.planW / k
  const vh = geometry.planH / k
  const fit = (c: number, len: number, view: number, full: number) =>
    view >= full ? (full - view) / 2 : Math.min(Math.max(0, c + len / 2 - view / 2), full - view)
  const vx = fit(box.x, box.w, vw, sw)
  const vy = fit(box.y, box.h, vh, sh)

  // 建立每个设备分组（deviceType + ref）对应的真实屏幕坐标集合
  const coordsByKey = new Map<string, Array<{ x: number; y: number }>>()
  const coordsByType = new Map<string, Array<{ x: number; y: number }>>()
  for (const p of points) {
    if (p.rx == null || p.ry == null || !Number.isFinite(p.rx) || !Number.isFinite(p.ry)) continue
    const pos = projectToStage(p.rx, p.ry, sw, sh, vx, vy, k, geometry.planLeft, geometry.planTop)
    const bucketKey = `${p.deviceType}\0${p.ref ?? 'unlinked'}`
    const kList = coordsByKey.get(bucketKey) ?? []
    kList.push(pos)
    coordsByKey.set(bucketKey, kList)
    const tList = coordsByType.get(p.deviceType) ?? []
    tList.push(pos)
    coordsByType.set(p.deviceType, tList)
  }

  const centerX = geometry.planLeft + geometry.planW / 2
  const buckets: GroupBucket[] = deviceRows.map((row) => {
    const coords = coordsByKey.get(row.key) ?? coordsByType.get(row.deviceType) ?? []
    const meanX =
      coords.length > 0 ? coords.reduce((acc, c) => acc + c.x, 0) / coords.length : centerX
    const isPending = row.pending || !row.modelLabel || row.modelLabel === '待选型'
    return {
      key: row.key,
      deviceType: row.deviceType,
      typeName: row.typeName || deviceTypeOf(row.deviceType)?.name || '智能设备',
      displayName: buildDisplayLabel(row),
      imageUrl: isPending ? null : safeOwnerProductImageUrl(row.imageUrl),
      count: row.count,
      unit: row.unit || '个',
      color: categoryOfType(row.deviceType)?.color ?? '#5a5f66',
      pending: isPending,
      isOverflowSummary: false,
      coords,
      meanX,
    }
  })

  // 超过 12 类时保留数量最多的前 11 类，剩余合并为 1 条诚实汇总行，零静默丢失
  let finalBuckets = buckets
  let mergedOverflowCount = 0
  if (buckets.length > MAX_SUBSYSTEM_CALLOUT_TOTAL) {
    const sortedByCount = [...buckets].sort(
      (a, b) => b.count - a.count || a.typeName.localeCompare(b.typeName, 'zh-CN'),
    )
    const kept = sortedByCount.slice(0, MAX_SUBSYSTEM_CALLOUT_TOTAL - 1)
    const rest = sortedByCount.slice(MAX_SUBSYSTEM_CALLOUT_TOTAL - 1)
    mergedOverflowCount = rest.length
    const restCoords = rest.flatMap((r) => r.coords)
    const restTotal = rest.reduce((acc, r) => acc + r.count, 0)
    const restMeanX =
      restCoords.length > 0
        ? restCoords.reduce((acc, c) => acc + c.x, 0) / restCoords.length
        : centerX
    kept.push({
      key: 'overflow-summary',
      deviceType: rest[0]?.deviceType ?? 'other',
      typeName: `其余 ${rest.length} 类`,
      displayName: `其余 ${rest.length} 类设备（详见预算清单）`,
      imageUrl: null,
      count: restTotal,
      unit: '处',
      color: '#8c929a',
      pending: false,
      isOverflowSummary: true,
      coords: restCoords,
      meanX: restMeanX,
    })
    finalBuckets = kept
  }

  // 左右半球就近分配：优先取组内离左右边缘最近的真实点位；
  // 绝不把仅在左半边的点位硬拉横穿全屋到右列（仅当单侧 > 6 或跨区组可均衡时才迁移）。
  const leftBuckets: GroupBucket[] = []
  const rightBuckets: GroupBucket[] = []
  const maxXOf = (b: GroupBucket) =>
    b.coords.length > 0 ? Math.max(...b.coords.map((c) => c.x)) : centerX
  const minXOf = (b: GroupBucket) =>
    b.coords.length > 0 ? Math.min(...b.coords.map((c) => c.x)) : centerX

  for (const b of finalBuckets) {
    if (b.meanX <= centerX) leftBuckets.push(b)
    else rightBuckets.push(b)
  }

  // 仅当某侧超过 6 条上限，或另一侧显著空旷且该组最外缘点本来就靠近对侧半区时，才做就近迁移
  while (leftBuckets.length > MAX_SUBSYSTEM_CALLOUTS_PER_SIDE) {
    leftBuckets.sort((a, b) => maxXOf(b) - maxXOf(a))
    const moved = leftBuckets.shift()
    if (moved) rightBuckets.push(moved)
  }
  while (rightBuckets.length > MAX_SUBSYSTEM_CALLOUTS_PER_SIDE) {
    rightBuckets.sort((a, b) => minXOf(a) - minXOf(b))
    const moved = rightBuckets.shift()
    if (moved) leftBuckets.push(moved)
  }
  while (leftBuckets.length > rightBuckets.length + 1) {
    const candidateIdx = leftBuckets.reduce(
      (best, cur, idx) => (maxXOf(cur) > maxXOf(leftBuckets[best]!) ? idx : best),
      0,
    )
    const candidate = leftBuckets[candidateIdx]!
    if (maxXOf(candidate) < centerX - geometry.planW * 0.08) break
    leftBuckets.splice(candidateIdx, 1)
    rightBuckets.push(candidate)
  }
  while (rightBuckets.length > leftBuckets.length + 1) {
    const candidateIdx = rightBuckets.reduce(
      (best, cur, idx) => (minXOf(cur) < minXOf(rightBuckets[best]!) ? idx : best),
      0,
    )
    const candidate = rightBuckets[candidateIdx]!
    if (minXOf(candidate) > centerX + geometry.planW * 0.08) break
    rightBuckets.splice(candidateIdx, 1)
    leftBuckets.push(candidate)
  }

  const left = computeSideSlots(leftBuckets, 'left', geometry)
  const right = computeSideSlots(rightBuckets, 'right', geometry)
  const all = [...left, ...right]
  const totalCount = all.reduce((acc, item) => acc + item.count, 0)

  return {
    geometry,
    left,
    right,
    all,
    totalCount,
    mergedOverflowCount,
  }
}
