import { headers } from 'next/headers'
import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { pageTitle } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { countEcosystemProducts, loadPublicRawCatalog } from '@/lib/ecosystems-catalog'

import { EcosystemsIndexView } from './_components/ecosystems-index-view'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: pageTitle('五大主流全屋智能生态深度对比'),
  description:
    '小米米家、Aqara 绿米、Apple Home、华为鸿蒙智家 PLC、KNX + Home Assistant 五大生态深度拆解：通信协议、断网能力、布线门槛、参考预算带与实时在售真品库直连。',
  alternates: { canonical: '/ecosystems' },
}

export default async function EcosystemsIndexPage() {
  const [rawCatalog, reqHeaders] = await Promise.all([loadPublicRawCatalog(), headers()])
  const desktopAllowed = isDesktopClient(reqHeaders.get('user-agent'))
  const { activeTotal, counts } = countEcosystemProducts(rawCatalog)

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-white text-[#14151A]">
      <LandingNav desktopAllowed={desktopAllowed} />
      <EcosystemsIndexView activeTotal={activeTotal} counts={counts} />
      <LandingFooter />
    </div>
  )
}
