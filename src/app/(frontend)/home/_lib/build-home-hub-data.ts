import { VILLA_PLAN_ID } from '@/components/home-stage/villa-stage-data'
import { computeDemoProjectState } from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'

import type { HomeDemoCardData } from '../_components/home-hub-view'

/**
 * 纯函数组装 `/home` 功能主首页真实数据摘要（Issue #809）：
 * - 严格从真实 `Products` 白名单目录经 `computeDemoProjectState` 计算；
 * - 严禁任何硬编码假数量、假总价或内部敏感字段（仅公开标题、点数、总价与受控图片路径）。
 */
export function buildHomeHubData(catalog: readonly PlannerCatalogItem[]): {
  activeCatalogCount: number
  demos: HomeDemoCardData[]
} {
  const s110 = computeDemoProjectState('110', catalog, 'mijia')
  const s180 = computeDemoProjectState('180', catalog, 'mijia')

  const toCard = (
    slug: '110' | '180',
    state: typeof s110,
    showcaseHref: string,
  ): HomeDemoCardData => {
    const firstFloor = state.floors[0]
    return {
      slug,
      title: slug === '110' ? '110㎡ 平层示例' : '180㎡ 独栋示例',
      metaLine: state.spec.metaLine,
      floorCount: state.floors.length,
      pointCount: state.totalRawPoints,
      categoryCount: state.presentCategories.length,
      totalPriceYuan: state.quote.totalPriceYuan > 0 ? state.quote.totalPriceYuan : null,
      pendingLineCount: state.quote.pendingLineCount,
      ecosystemLabel: state.quote.ecosystemLabel,
      thumbnailUrl: firstFloor?.url ?? '/brand/reference-floorplan-2d.jpg',
      thumbnailWidth: firstFloor?.width ?? 736,
      thumbnailHeight: firstFloor?.height ?? 981,
      detailHref: `/demo/${slug}?from=/home`,
      proposalHref: `/demo/print/proposal?house=${slug}&eco=mijia&from=/demo/${slug}`,
      showcaseHref,
    }
  }

  return {
    activeCatalogCount: catalog.length,
    demos: [toCard('110', s110, '/'), toCard('180', s180, `/?demo=${VILLA_PLAN_ID}`)],
  }
}
