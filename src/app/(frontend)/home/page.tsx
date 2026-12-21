import { headers } from 'next/headers'
import type { Metadata } from 'next'

import { loadPublicDemoCatalog } from '@/app/(frontend)/demo/_components/load-demo-catalog'
import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { APP_NAME, pageTitle } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'

import { HomeHubView } from './_components/home-hub-view'
import { buildHomeHubData } from './_lib/build-home-hub-data'

/**
 * 极简白底苹果编辑风功能主首页（`/home`，Issue #809）：
 * 运行时直读真实在售 `Products` 产品库，严禁构建期写死假商品数或假报价。
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('业主首页 · 户型图生成全屋智能 2D 点位与实时报价'),
  description: `${APP_NAME} 功能主首页：上传户型图免费生成 2D 智能点位图与真实在售产品库报价，浏览 110㎡ 平层与 180㎡ 独栋示例项目，阅读方案制作手册，预约专家审方案或自主出价寻找装调师傅。`,
  alternates: { canonical: '/home' },
}

export default async function HomeHubPage() {
  const [catalog, reqHeaders] = await Promise.all([loadPublicDemoCatalog(), headers()])
  const desktopAllowed = isDesktopClient(reqHeaders.get('user-agent'))
  const { activeCatalogCount, demos } = buildHomeHubData(catalog)

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <HomeHubView
        activeCatalogCount={activeCatalogCount}
        demos={demos}
        desktopAllowed={desktopAllowed}
      />
      <LandingFooter />
    </div>
  )
}
