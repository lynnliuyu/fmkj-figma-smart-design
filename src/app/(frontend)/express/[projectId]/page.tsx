import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getExpressRunByProject } from '@/lib/express-runner'
import { loadProjectPlannerState } from '@/lib/owner-planner-server'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { ExpressResultView } from '../_components/express-result-view'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('业主 5 步规划项目'),
  robots: { index: false, follow: false },
}

export default async function ExpressProjectResultPage({
  params,
}: {
  params: Promise<{ projectId: string }>
}) {
  const { projectId } = await params
  const user = await appAuth.getCurrentUser()
  if (!user) {
    redirect(`/login?from=${encodeURIComponent(`/express/${projectId}`)}`)
  }

  const [runRes, plannerRes, desktopAllowed] = await Promise.all([
    getExpressRunByProject({ projectId, user }),
    loadProjectPlannerState(user, projectId),
    canRequestAccessWorkspace(),
  ])

  if (runRes.status === 404 || (!runRes.body.ok && !runRes.body.snapshot)) {
    notFound()
  }

  const snapshot = runRes.body.ok ? runRes.body.snapshot : runRes.body.snapshot!

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <main>
        <ExpressResultView
          initialSnapshot={snapshot}
          twin3dCost={getTwin3dGenerateCost()}
          desktopAllowed={desktopAllowed}
          plannerState={plannerRes.ok ? plannerRes.data.state : null}
          plannerCatalog={plannerRes.ok ? plannerRes.data.catalog : []}
        />
      </main>
      <LandingFooter />
    </div>
  )
}
