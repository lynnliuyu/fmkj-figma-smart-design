'use server'

import type { PlannerCatalogItem } from '@/lib/owner-planner'
import { loadPlannerCatalog } from '@/lib/owner-planner-server'

/**
 * `/express` 118㎡ 示范户型预览弹窗按需加载真实商品白名单目录：
 * - 避免在 `/express` 首屏上传页 SSR 阶段无条件查询与序列化全量产品库；
 * - 底层复用 `loadPlannerCatalog()`（默认拒绝白名单 DTO：0 成本底价 / 0 原始外链 / 0 口令）。
 */
export async function loadExpressSampleCatalogAction(): Promise<PlannerCatalogItem[]> {
  return loadPlannerCatalog()
}
