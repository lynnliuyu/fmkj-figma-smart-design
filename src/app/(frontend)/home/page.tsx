import { headers } from 'next/headers'
import type { Metadata } from 'next'

import { loadPublicDemoCatalog } from '@/app/(frontend)/demo/_components/load-demo-catalog'
import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { APP_NAME, pageTitle } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { countEcosystemProducts, loadPublicRawCatalog } from '@/lib/ecosystems-catalog'

import { HomeHubView } from './_components/home-hub-view'
import { buildHomeHubData } from './_lib/build-home-hub-data'

/**
 * 旗舰高定杂志风主首页（`/home`，Issue #813）：
 * 运行时直读真实在售 `Products` 产品库，严禁构建期写死假商品数或假报价。
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('业主首页 · 好方案，先看清光影与账单，再动第一锤'),
  description: `${APP_NAME} 旗舰主首页：五大主流全屋智能生态深度拆解、110㎡ 平层与 180㎡ 独栋 3D/2D 实时样板展厅、免费生成自家 2D 点位图与真实在售商品报价。`,
  alternates: { canonical: '/home' },
}

export default async function HomeHubPage() {
  const [plannerCatalog, rawCatalog, reqHeaders] = await Promise.all([
    loadPublicDemoCatalog(),
    loadPublicRawCatalog(),
    headers(),
  ])
  const desktopAllowed = isDesktopClient(reqHeaders.get('user-agent'))
  const { activeTotal, counts } = countEcosystemProducts(rawCatalog)
  const { activeCatalogCount, ecosystemCounts, demos } = buildHomeHubData(
    plannerCatalog,
    counts,
    activeTotal > 0 ? activeTotal : plannerCatalog.length,
  )

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-white text-[#14151A]">
      <LandingNav desktopAllowed={desktopAllowed} />
      <HomeHubView
        activeCatalogCount={activeCatalogCount}
        ecosystemCounts={ecosystemCounts}
        demos={demos}
        desktopAllowed={desktopAllowed}
      />
      <LandingFooter />
    </div>
  )
}
