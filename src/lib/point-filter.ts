/**
 * 点位图有效点位过滤与图纸作用域收窄唯一共享模块（Issue #773 Stage 4 收敛）。
 *
 * 设计红线：
 * - 严格零 DOM / React / Three / Next 依赖；
 * - 统一收口 `NON_POINT_KINDS`、`iterateValidPointElements` 与 `scopeSceneToSheet`，
 *   消除 `point-count` / `quote-drift` / `quote-service` / `point-map-audit` / `dxf-construction-bom`
 *   五处拷贝漂移与多楼层 `primarySheetId` 收窄串层缺陷（R1）。
 */
import { isPointData, type PointCustomData } from '@/lib/point-map-items'
import type { AreaInfo, PointInfo, SheetInfo } from '@/lib/point-scene'

export const NON_POINT_KINDS: ReadonlySet<string> = new Set([
  'sheet',
  'sheet-title',
  'area',
  'area-label',
  'label',
])

export function isNonPointKind(kind: unknown): boolean {
  return typeof kind === 'string' && NON_POINT_KINDS.has(kind)
}

export type RawPointElement = {
  id?: unknown
  type?: unknown
  isDeleted?: boolean
  customData?: PointCustomData & { kind?: unknown }
  [key: string]: unknown
}

export type ValidPointElementEntry = {
  el: RawPointElement
  id: string | null
  customData: PointCustomData
}

/**
 * 遍历场景中全部有效智能设备点位图元：
 * - 剔除已删除元素、非 image 辅助画布图元（文字/框线/箭头）与 `NON_POINT_KINDS`（底图/区域/标注）；
 * - 校验 `isPointData(customData)`；
 * - 按非空 `el.id` 去重，保证前后端点数、报价同步、避坑体检与施工 CAD/BOM 口径 100% 同源。
 */
export function iterateValidPointElements(pointMap: unknown): ValidPointElementEntry[] {
  const elements = (pointMap as { elements?: unknown[] } | null | undefined)?.elements
  if (!Array.isArray(elements) || elements.length === 0) return []
  const seenIds = new Set<string>()
  const out: ValidPointElementEntry[] = []
  for (const raw of elements) {
    if (!raw || typeof raw !== 'object') continue
    const el = raw as RawPointElement
    if (el.isDeleted) continue
    if (typeof el.type === 'string' && el.type && el.type !== 'image') continue
    if (isNonPointKind(el.customData?.kind)) {
      continue
    }
    if (!isPointData(el.customData)) continue
    const id = typeof el.id === 'string' && el.id ? el.id : null
    if (id) {
      if (seenIds.has(id)) continue
      seenIds.add(id)
    }
    out.push({ el, id, customData: el.customData! })
  }
  return out
}

export type ScopedSceneResult = {
  /** 全项目未收窄的全部楼层图纸 ID（供 3D 壳体解析防串层，绝不可用收窄后的 sheets 替代） */
  availableSheetIds: string[]
  /** 全项目未收窄的主楼层图纸 ID（即第一张图纸，供 v1 legacy 壳体锚定防串层） */
  primarySheetId: string | null
  /** 命中的目标单层图纸（未传或未命中时为 null） */
  scopedSheet: SheetInfo | null
  /** 当前作用范围内的图纸列表 */
  sheets: SheetInfo[]
  /** 当前作用范围内的区域列表 */
  areas: AreaInfo[]
  /** 当前作用范围内的有效点位列表 */
  points: PointInfo[]
}

/**
 * 按可选 `sheetId` 收窄已解析场景的图纸、区域与有效点位，同时完整保留未收窄的
 * `availableSheetIds` 与 `primarySheetId`（防止老项目 v1 3D 壳体串层套用到 2F）。
 */
export function scopeSceneToSheet(
  analyzed: { sheets: SheetInfo[]; areas: AreaInfo[] },
  validPoints: readonly PointInfo[],
  targetSheetId?: string | null,
): ScopedSceneResult {
  const availableSheetIds = analyzed.sheets.map((s) => s.id)
  const primarySheet = analyzed.sheets[0] ?? null
  const primarySheetId = primarySheet?.id ?? null
  const trimmedTarget =
    typeof targetSheetId === 'string' && targetSheetId.trim() ? targetSheetId.trim() : null
  const scopedSheet = trimmedTarget
    ? (analyzed.sheets.find((s) => s.id === trimmedTarget) ?? null)
    : null
  const isPrimaryTarget = !scopedSheet || !primarySheet || scopedSheet.id === primarySheet.id

  const sheets = scopedSheet ? [scopedSheet] : analyzed.sheets
  const areas = scopedSheet
    ? analyzed.areas.filter((a) => a.sheetId === scopedSheet.id || (isPrimaryTarget && !a.sheetId))
    : analyzed.areas
  const points = scopedSheet
    ? validPoints.filter((p) => p.sheetId === scopedSheet.id || (isPrimaryTarget && !p.sheetId))
    : [...validPoints]

  return {
    availableSheetIds,
    primarySheetId,
    scopedSheet,
    sheets,
    areas,
    points,
  }
}
