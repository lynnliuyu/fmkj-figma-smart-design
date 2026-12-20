import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getPartnerProfileForUser, listPublicInstallOrders } from '@/lib/install-marketplace-server'

import { InstallHallClient } from './install-hall-client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('安装调试接单大厅'),
  description: '业主自主出价的脱敏全屋智能安装调试需求大厅，认证合作服务商可查看 2D 点位图并应标。',
}

export default async function InstallHallPage() {
  const viewer = await appAuth.getCurrentUser().catch(() => null)
  const [orders, partner] = await Promise.all([
    listPublicInstallOrders(),
    viewer ? getPartnerProfileForUser(String(viewer.id)) : Promise.resolve(null),
  ])

  const viewerStatus = !viewer ? 'guest' : (partner?.approvalStatus ?? 'not_applied')

  return (
    <div className="flex min-h-svh flex-col bg-canvas text-foreground">
      <LandingNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
        <InstallHallClient initialOrders={orders} viewerStatus={viewerStatus} />
      </main>
      <LandingFooter />
    </div>
  )
}
