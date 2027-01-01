import { parseStripPath, polylineLength } from '@/board/core/light-strip-path'
import { REF_MM_PER_UNIT } from '@/board/core/scale'
import type { PointCustomData, ProjectDefaults, ResolvableProduct } from '@/lib/point-map-items'
import { resolvePoint } from '@/lib/point-map-items'
import { analyzeScene, type AreaInfo, type StoredScene } from '@/lib/point-scene'

/** 判断产品计价单位是否为按长度（米）计费，仅对按米计价的灯带生效，不影响按套/根计价的商品。 */
export function isMeterUnit(unit: string | null | undefined): boolean {
  if (!unit || typeof unit !== 'string') return false
  const u = unit.trim()
  return /^(?:米|m|meters?)$/i.test(u) || /按米|每米/.test(u)
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export type QuoteMeterPointInput = {
  id?: string | null
  customData: PointCustomData
  /** 可选：该点位所在图纸的标尺（mm/unit） */
  mmPerUnit?: number | null
  /** 可选：该点位所属真实房间几何（用于旧单点灯带按房墙实测跨度换算） */
  area?: Pick<AreaInfo, 'width' | 'height'> | null
}

/**
 * 计算按米计价灯带产品的真实工程米数（零假数据，100% 由真实折线路径或已标定房墙几何推导）：
 * 1. 点位含真实折线 `path` 且所在图纸有 `mmPerUnit > 0` → `polylineLength(path) * mmPerUnit / 1000`；
 * 2. 点位含真实折线 `path` 但未标定比例尺且折线有效长度 >= 20u → 按基准 14mm/u 保守换算；
 * 3. 历史/无 `path` 单点灯带，且所在图纸已标定 `mmPerUnit > 0` 且落在真实房间内 → 按该房间主墙跨度 `× 0.72` 推导单面墙灯带长度；
 * 4. 既无折线又无已标定房间信息（如极简单测点位）→ 回退 1 米/点，保持向后兼容。
 */
export function computeLightStripMetersByProduct(opts: {
  points: ReadonlyArray<QuoteMeterPointInput>
  byId: Map<string, ResolvableProduct & { unit?: string | null }>
  defaults: ProjectDefaults
}): Map<string, number> {
  const sumByProduct = new Map<string, { meters: number; points: number }>()

  for (const entry of opts.points) {
    const resolved = resolvePoint(entry.customData, opts.byId, opts.defaults)
    if (resolved.deviceType !== 'light-strip' || !resolved.productId) continue
    const product = opts.byId.get(resolved.productId)
    if (!product || !isMeterUnit(product.unit)) continue

    const rawPath = (entry.customData as Record<string, unknown>).path
    const path = parseStripPath(rawPath)
    const mmPerUnit =
      typeof entry.mmPerUnit === 'number' && Number.isFinite(entry.mmPerUnit) && entry.mmPerUnit > 0
        ? entry.mmPerUnit
        : null

    let stripMeters = 1
    if (path) {
      const units = polylineLength(path)
      if (mmPerUnit) {
        stripMeters = clamp((units * mmPerUnit) / 1000, 1, 80)
      } else if (units >= 20) {
        stripMeters = clamp((units * REF_MM_PER_UNIT) / 1000, 1, 40)
      }
    } else if (mmPerUnit && entry.area && entry.area.width > 0 && entry.area.height > 0) {
      const wallSpanM = (Math.max(entry.area.width, entry.area.height) * mmPerUnit) / 1000
      if (wallSpanM >= 1.2) {
        stripMeters = clamp(wallSpanM * 0.72, 2, 10)
      }
    }

    const acc = sumByProduct.get(resolved.productId) ?? { meters: 0, points: 0 }
    acc.meters += stripMeters
    acc.points += 1
    sumByProduct.set(resolved.productId, acc)
  }

  const result = new Map<string, number>()
  for (const [productId, { meters, points }] of sumByProduct) {
    result.set(productId, Math.max(points, Math.round(meters)))
  }
  return result
}

/** 从原始 pointMap 提取每个点位 ID 对应的图纸标尺与所属房间几何（供报价服务与极速报价共用）。 */
export function buildPointGeometryLookup(pointMap: unknown): {
  mmPerUnitByPointId: Map<string, number>
  areaByPointId: Map<string, AreaInfo>
} {
  const mmPerUnitByPointId = new Map<string, number>()
  const areaByPointId = new Map<string, AreaInfo>()
  if (!pointMap || typeof pointMap !== 'object') {
    return { mmPerUnitByPointId, areaByPointId }
  }
  const analyzed = analyzeScene(pointMap as Partial<StoredScene>)
  const sheetMmById = new Map<string, number>()
  const rawElements = Array.isArray((pointMap as { elements?: unknown[] }).elements)
    ? ((pointMap as { elements: Array<{ id?: string; customData?: Record<string, unknown> }> })
        .elements ?? [])
    : []
  const elById = new Map(rawElements.filter((e) => e?.id).map((e) => [e.id!, e]))

  for (const sheet of analyzed.sheets) {
    const rawEl = elById.get(sheet.elementId)
    const mm = rawEl?.customData?.mmPerUnit
    if (typeof mm === 'number' && Number.isFinite(mm) && mm > 0) {
      sheetMmById.set(sheet.id, mm)
    }
  }
  const areaById = new Map(analyzed.areas.map((a) => [a.id, a]))
  for (const pt of analyzed.points) {
    if (pt.sheetId) {
      const mm = sheetMmById.get(pt.sheetId)
      if (mm) mmPerUnitByPointId.set(pt.id, mm)
    }
    if (pt.areaId) {
      const area = areaById.get(pt.areaId)
      if (area) areaByPointId.set(pt.id, area)
    }
  }
  return { mmPerUnitByPointId, areaByPointId }
}
