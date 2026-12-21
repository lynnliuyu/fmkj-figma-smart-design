import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getFloorplanStandardizeCost } from '@/lib/floorplan-backdrop'
import { loadPlannerCatalog } from '@/lib/owner-planner-server'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { ExpressMinimalUpload } from './_components/express-minimal-upload'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('上传户型图 · 一键生成全屋智能点位'),
  description:
    '极简上传户型图，先一次性生成全屋所有智能点位，再到项目详情页按需勾选类别、实时联动报价。',
}

export default async function ExpressWizardPage() {
  const [user, catalog, desktopAllowed] = await Promise.all([
    appAuth.getCurrentUser(),
    loadPlannerCatalog(),
    canRequestAccessWorkspace(),
  ])

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-background text-foreground">
      <LandingNav desktopAllowed={desktopAllowed} />
      <main>
        <ExpressMinimalUpload
          isLoggedIn={Boolean(user)}
          standardizeCost={getFloorplanStandardizeCost()}
          twin3dCost={getTwin3dGenerateCost()}
          catalog={catalog}
        />
      </main>
      <LandingFooter />
    </div>
  )
}
