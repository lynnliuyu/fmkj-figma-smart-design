import { isPointData, type PointCustomData } from '@/lib/point-map-items'

const NON_POINT_KINDS = new Set(['sheet', 'sheet-title', 'area', 'area-label', 'label'])

/** 点位图里的点位数量（未删除、非标签/区域/底图元素、按 ID 去重且带有效设备类型或产品 ID）。 */
export function countScenePoints(pointMap: unknown) {
  const elements = (pointMap as { elements?: unknown[] } | null)?.elements
  if (!Array.isArray(elements)) return 0
  const seenIds = new Set<string>()
  let count = 0
  for (const el of elements) {
    if (!el || typeof el !== 'object') continue
    const e = el as {
      id?: unknown
      type?: unknown
      isDeleted?: boolean
      customData?: PointCustomData & { kind?: unknown }
    }
    if (e.isDeleted) continue
    if (typeof e.type === 'string' && e.type && e.type !== 'image') continue
    if (typeof e.customData?.kind === 'string' && NON_POINT_KINDS.has(e.customData.kind)) continue
    if (!isPointData(e.customData)) continue
    if (typeof e.id === 'string' && e.id) {
      if (seenIds.has(e.id)) continue
      seenIds.add(e.id)
    }
    count++
  }
  return count
}
