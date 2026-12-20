import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getCatalog } from '@/lib/cached-data'
import { readExpressRunMeta } from '@/lib/express-runner'
import { getFloorplanStandardizeCost } from '@/lib/floorplan-backdrop'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import { getPayloadClient } from '@/lib/payload'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { OwnerPlannerClient, type RecentPlannerRun } from './_components/owner-planner-client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('业主 5 步一站式全屋智能规划台'),
  description:
    '无需下载客户端：微信扫码登录、上传户型图、切换无主灯/有主灯/监控/Wi-Fi、2D 点位图与实时报价联动换品、导出并匹配安装调试服务商。',
}

export default async function ExpressWizardPage() {
  const [user, desktopAllowed, rawCatalog] = await Promise.all([
    appAuth.getCurrentUser(),
    canRequestAccessWorkspace(),
    getCatalog().catch(() => []),
  ])

  // 严格显式白名单投影：绝不下发任何成本/联盟原链接/淘口令原文或私有字段
  const catalog: PlannerCatalogItem[] = rawCatalog
    .filter(
      (p) => p.status === 'active' && p.deviceType && typeof p.price === 'number' && p.price > 0,
    )
    .slice(0, 300)
    .map((p) => ({
      id: p.id,
      name: p.shortName || p.name,
      sku: p.sku || 'STANDARD',
      deviceType: p.deviceType!,
      priceYuan: Math.round(p.price),
      unit: p.unit || '个',
      brand: p.brand?.name ?? null,
      imageUrl: p.image?.url ?? null,
      hasJdLink: Boolean(p.hasJdLink),
      hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(p.hasTaobao),
    }))

  const recentRuns: RecentPlannerRun[] = []
  if (user) {
    const payload = await getPayloadClient()
    const projectsRes = await payload
      .find({
        collection: 'projects',
        where: { owner: { equals: String(user.id) } },
        sort: '-updatedAt',
        limit: 12,
        depth: 0,
        user,
        overrideAccess: false,
        select: { name: true, pointMap: true, updatedAt: true },
      })
      .catch(() => ({ docs: [] }))

    for (const doc of projectsRes.docs as Array<{
      id: string
      name?: string | null
      pointMap?: unknown
      updatedAt?: string | null
    }>) {
      const meta = readExpressRunMeta(doc.pointMap)
      if (!meta) continue
      recentRuns.push({
        projectId: String(doc.id),
        projectName: doc.name || '智能家居规划方案',
        status: meta.status,
        updatedAt: doc.updatedAt || meta.updatedAt,
      })
    }
  }

  const initialBalance =
    user && typeof user.aiCredits === 'number' && Number.isFinite(user.aiCredits)
      ? user.aiCredits
      : 0

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <main>
        <OwnerPlannerClient
          isLoggedIn={Boolean(user)}
          userLabel={user ? user.name || user.email || '已登录业主' : null}
          creditBalance={initialBalance}
          standardizeCost={getFloorplanStandardizeCost()}
          twin3dCost={getTwin3dGenerateCost()}
          catalog={catalog}
          recentRuns={recentRuns}
        />
      </main>
      <LandingFooter />
    </div>
  )
}
