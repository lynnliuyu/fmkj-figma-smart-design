import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getPartnerProfileForUser } from '@/lib/install-marketplace-server'

import { PartnerApplyClient } from './partner-apply-client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('合作服务商招募与入驻'),
  description:
    '免量房、自带清晰 2D 点位图与设备清单、业主自主出价、平台撮合。欢迎全国智能家居安装调试师傅与团队入驻。',
}

export default async function PartnersPage() {
  const user = await appAuth.getCurrentUser().catch(() => null)
  const initialPartner = user ? await getPartnerProfileForUser(String(user.id)) : null

  return (
    <div className="flex min-h-svh flex-col bg-canvas text-foreground">
      <LandingNav />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <PartnerApplyClient
          loggedIn={Boolean(user)}
          userName={user?.name ?? null}
          initialPartner={initialPartner}
        />
      </main>
      <LandingFooter />
    </div>
  )
}
