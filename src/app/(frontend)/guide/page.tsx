import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { pageTitle } from '@/lib/brand'
import { getCatalog } from '@/lib/cached-data'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { GuideInteractive } from './_components/guide-interactive'
import { projectGuideCatalogProducts } from './_lib/guide-products'

/**
 * 运行时渲染，不在构建期直连数据库；
 * 与 `/catalog` 同源策略：确保真实 `Products` 上架后页面实时同步展示，且构建期零阻塞。
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('我应该如何制作我的智能家居方案'),
  description:
    '2026 全屋智能家居方案制作权威手册：小米米家、Apple Home、华为鸿蒙智家 PLC、KNX、Aqara/Home Assistant 五大生态深度对比，七大核心品类参数与真库在售参考选品（京东/淘宝直达），装修布线、木工吊顶与调试四阶段避坑清单及 10 大业主高频 FAQ。',
  alternates: { canonical: '/guide' },
}

export default async function SmartHomeGuidePage({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[] }>
}) {
  const [sp, catalog, desktopAllowed] = await Promise.all([
    searchParams ?? Promise.resolve({} as { from?: string | string[] }),
    getCatalog().catch(() => []),
    canRequestAccessWorkspace(),
  ])
  const rawFrom = Array.isArray(sp?.from) ? sp.from[0] : sp?.from
  const projected = projectGuideCatalogProducts(catalog)

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <GuideInteractive
        from={rawFrom}
        activeProductTotal={projected.activeTotal}
        buyableProductTotal={projected.buyableTotal}
        productsByCategory={projected.byCategory}
      />
      <LandingFooter />
    </div>
  )
}
