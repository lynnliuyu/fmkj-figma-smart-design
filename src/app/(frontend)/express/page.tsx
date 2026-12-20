import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { readExpressRunMeta } from '@/lib/express-runner'
import { getFloorplanStandardizeCost } from '@/lib/floorplan-backdrop'
import { loadPlannerCatalog } from '@/lib/owner-planner-server'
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
  const [user, catalog, desktopAllowed] = await Promise.all([
    appAuth.getCurrentUser(),
    loadPlannerCatalog(),
    canRequestAccessWorkspace(),
  ])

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

    const docs = projectsRes.docs as Array<{
      id: string
      name?: string | null
      pointMap?: unknown
      updatedAt?: string | null
    }>
    for (const doc of docs) {
      const meta = readExpressRunMeta(doc.pointMap)
      if (!meta) continue
      recentRuns.push({
        projectId: String(doc.id),
        projectName: doc.name || '智能家居规划方案',
        status: meta.status,
        updatedAt: doc.updatedAt || meta.updatedAt,
      })
    }
    // 兜底：若尚无 expressRun 标记，列出用户最近可编辑项目，确保 Step 5 可直通 #787 发单页
    if (recentRuns.length === 0) {
      for (const doc of docs.slice(0, 5)) {
        recentRuns.push({
          projectId: String(doc.id),
          projectName: doc.name || '我的智能家居项目',
          status: 'active',
          updatedAt: doc.updatedAt || new Date().toISOString(),
        })
      }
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
