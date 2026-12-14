import type { BoardDoc, SymbolObj } from '@/board/core/types'
import { DEVICE_GROUPS, type DeviceCategory, type DeviceType } from '@/lib/device-types'
import type { AreaInfo, PointInfo, SheetInfo } from '@/lib/point-scene'

export type IndexedCatalogProduct = {
  id: string
  name: string
  sku: string
  status: string
  deviceType: string | null
  brand: string
}

export type ActiveProductIndex<T extends IndexedCatalogProduct> = {
  byType: Map<string, T[]>
  /** 每种设备类型预拼接好的小写搜索文本集合，避免每次键入重新对 700+ 产品执行模板拼接与 toLowerCase。 */
  searchTextByType: Map<string, string[]>
}

export type PointMapEntityIndex = {
  symbolById: Map<string, SymbolObj>
  pointById: Map<string, PointInfo>
  areaById: Map<string, AreaInfo>
}

export type SheetAreaGroup = {
  key: string
  name: string
  items: AreaInfo[]
}

const NON_LIGHTING_DEVICE_GROUPS: {
  category: DeviceCategory
  types: DeviceType[]
  typeSearchLower: Map<string, string>
}[] = DEVICE_GROUPS.filter((g) => g.category.slug !== 'lighting').map((g) => ({
  ...g,
  typeSearchLower: new Map(
    g.types.map((t) => [t.value, `${g.category.name}${t.name}`.toLowerCase()]),
  ),
}))

/** O(M) 单遍索引在售产品与小写搜索词（替代原 `[...(map.get() ?? []), p]` 二次拷贝）。 */
export function indexActiveProductsByType<T extends IndexedCatalogProduct>(
  products: readonly T[],
): ActiveProductIndex<T> {
  const byType = new Map<string, T[]>()
  const searchTextByType = new Map<string, string[]>()
  for (const p of products) {
    if (p.status !== 'active' || !p.deviceType) continue
    let list = byType.get(p.deviceType)
    let searchList = searchTextByType.get(p.deviceType)
    if (!list || !searchList) {
      list = []
      searchList = []
      byType.set(p.deviceType, list)
      searchTextByType.set(p.deviceType, searchList)
    }
    list.push(p)
    searchList.push(`${p.name} ${p.sku} ${p.brand}`.toLowerCase())
  }
  return { byType, searchTextByType }
}

/** 按关键词过滤非灯具设备分组；空关键词直接返回缓存常量数组，命中预构建小写文本。 */
export function filterNonLightingDeviceGroups<T extends IndexedCatalogProduct>(
  query: string,
  index: ActiveProductIndex<T>,
): { category: DeviceCategory; types: DeviceType[] }[] {
  const q = query.trim().toLowerCase()
  if (!q) return NON_LIGHTING_DEVICE_GROUPS
  const out: { category: DeviceCategory; types: DeviceType[] }[] = []
  for (const g of NON_LIGHTING_DEVICE_GROUPS) {
    const matched: DeviceType[] = []
    for (const t of g.types) {
      if (g.typeSearchLower.get(t.value)?.includes(q)) {
        matched.push(t)
        continue
      }
      const haystacks = index.searchTextByType.get(t.value)
      if (haystacks?.some((text) => text.includes(q))) {
        matched.push(t)
      }
    }
    if (matched.length) out.push({ category: g.category, types: matched })
  }
  return out
}

/** O(N + A) 一次性建立画板对象 / 点位 / 区域 O(1) 哈希索引，供选中检查器与右键菜单复用。 */
export function buildPointMapIndex(
  doc: Pick<BoardDoc, 'objects'>,
  snap: { points: readonly PointInfo[]; areas: readonly AreaInfo[] },
): PointMapEntityIndex {
  const symbolById = new Map<string, SymbolObj>()
  for (const o of doc.objects) {
    if (o.kind === 'symbol') symbolById.set(o.id, o)
  }
  const pointById = new Map<string, PointInfo>()
  for (const p of snap.points) pointById.set(p.id, p)
  const areaById = new Map<string, AreaInfo>()
  for (const a of snap.areas) areaById.set(a.id, a)
  return { symbolById, pointById, areaById }
}

/** O(S + A) 单遍按图纸分组区域（替代每张图纸全表 filter 的 O(S·A)）。 */
export function groupAreasBySheet(
  sheets: readonly SheetInfo[],
  areas: readonly AreaInfo[],
): SheetAreaGroup[] {
  const bySheet = new Map<string, AreaInfo[]>()
  const unattached: AreaInfo[] = []
  for (const a of areas) {
    if (!a.sheetId) {
      unattached.push(a)
      continue
    }
    let list = bySheet.get(a.sheetId)
    if (!list) {
      list = []
      bySheet.set(a.sheetId, list)
    }
    list.push(a)
  }
  const groups: SheetAreaGroup[] = []
  for (const s of sheets) {
    const items = bySheet.get(s.id)
    if (items?.length) groups.push({ key: s.id, name: s.name, items })
  }
  if (unattached.length) groups.push({ key: 'none', name: '图纸外', items: unattached })
  return groups
}
