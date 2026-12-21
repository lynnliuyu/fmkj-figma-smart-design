import { getCatalog } from '@/lib/cached-data'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import { projectCatalogToPlannerItems } from '@/lib/owner-planner-server'

/**
 * 公开示例页服务端目录加载器：
 * - 复用 `projectCatalogToPlannerItems` 默认拒绝白名单（0 成本底价 / 0 原始外链 / 0 淘口令）；
 * - 数据库未连接或空库时诚实返回空数组（页面全部点位标「待选型」，绝不编造假价）。
 */
export async function loadPublicDemoCatalog(): Promise<PlannerCatalogItem[]> {
  try {
    const raw = await getCatalog()
    return projectCatalogToPlannerItems(raw)
  } catch {
    return []
  }
}
