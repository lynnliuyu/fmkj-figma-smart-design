import { VILLA_PLAN_ID } from '@/components/home-stage/villa-stage-data'
import { computeDemoProjectState } from '@/lib/demo-project-overview'
import type { EcosystemSlug } from '@/lib/ecosystems-data'
import type { PlannerCatalogItem } from '@/lib/owner-planner'

import type { HomeDemoCardData } from '../_components/home-demo-card'

const EMPTY_ECO_COUNTS: Record<EcosystemSlug, number> = {
  mijia: 0,
  aqara: 0,
  'apple-home': 0,
  harmony: 0,
  knx: 0,
}

/**
 * 纯函数组装 `/home` 旗舰主首页真实数据摘要（Issue #809 / #813）：
 * - 严格从真实 `Products` 白名单目录经 `computeDemoProjectState` 计算；
 * - 2D 底图地址直接从 `state.floors[0].url` 读取（自动兼容后续 #812 更新 `180㎡` 底图）；
 * - 严禁任何硬编码假数量、假总价或内部敏感字段。
 */
export function buildHomeHubData(
  catalog: readonly PlannerCatalogItem[],
  ecosystemCounts: Record<EcosystemSlug, number> = EMPTY_ECO_COUNTS,
  activeTotalOverride?: number,
): {
  activeCatalogCount: number
  ecosystemCounts: Record<EcosystemSlug, number>
  demos: HomeDemoCardData[]
} {
  const s110 = computeDemoProjectState('110', catalog, 'mijia')
  const s180 = computeDemoProjectState('180', catalog, 'mijia')

  const toCard = (
    slug: '110' | '180',
    state: typeof s110,
    render3dUrl: string,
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
      render3dUrl,
      thumbnailUrl: firstFloor?.url ?? '/brand/reference-floorplan-2d.jpg',
      thumbnailWidth: firstFloor?.width ?? 736,
      thumbnailHeight: firstFloor?.height ?? 981,
      detailHref: `/demo/${slug}?from=/home`,
      proposalHref: `/demo/print/proposal?house=${slug}&eco=mijia&from=/demo/${slug}`,
      showcaseHref,
    }
  }

  return {
    activeCatalogCount:
      typeof activeTotalOverride === 'number' ? activeTotalOverride : catalog.length,
    ecosystemCounts,
    demos: [
      toCard('110', s110, '/editorial/3d/demo-110-3d-night.webp', '/'),
      toCard('180', s180, '/editorial/3d/demo-180-3d-sunset.webp', `/?demo=${VILLA_PLAN_ID}`),
    ],
  }
}
