import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { readExpressRunMeta } from '@/lib/express-runner'
import { getFloorplanStandardizeCost } from '@/lib/floorplan-standardize'
import { getPayloadClient } from '@/lib/payload'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { ExpressWizard, type RecentExpressSummary } from './_components/express-wizard'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('网页极速出方案'),
  description:
    '无需下载客户端，3 步上传户型图自动完成底图规范复刻、AI 智能布点、双身份报价单与可选 3D 实景空间。',
}

export default async function ExpressWizardPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) {
    redirect('/login?from=/express')
  }

  const [desktopAllowed, payload] = await Promise.all([
    canRequestAccessWorkspace(),
    getPayloadClient(),
  ])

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

  const recentRuns: RecentExpressSummary[] = []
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
      projectName: doc.name || '极速智能家居方案',
      role: meta.role,
      status: meta.status,
      updatedAt: doc.updatedAt || meta.updatedAt,
    })
  }

  const initialBalance =
    typeof user.aiCredits === 'number' && Number.isFinite(user.aiCredits) ? user.aiCredits : 0

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <main>
        <ExpressWizard
          userEmail={user.email || user.name || '已登录用户'}
          initialBalance={initialBalance}
          standardizeCost={getFloorplanStandardizeCost()}
          twin3dCost={getTwin3dGenerateCost()}
          recentRuns={recentRuns}
        />
      </main>
      <LandingFooter />
    </div>
  )
}
