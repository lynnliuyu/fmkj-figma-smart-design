import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { pageTitle } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { loadPublicRawCatalog, selectEcosystemProducts } from '@/lib/ecosystems-catalog'
import { getEcosystemBySlug } from '@/lib/ecosystems-data'

import { EcosystemDetailView } from '../_components/ecosystem-detail-view'

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const eco = getEcosystemBySlug(slug)
  if (!eco) return { title: pageTitle('生态不存在') }
  return {
    title: pageTitle(`${eco.name} · 全屋智能生态深度解析`),
    description: `${eco.tagline}。${eco.summary}`,
    alternates: { canonical: `/ecosystems/${eco.slug}` },
  }
}

export default async function EcosystemDetailPage({ params }: Props) {
  const { slug } = await params
  const ecosystem = getEcosystemBySlug(slug)
  if (!ecosystem) notFound()

  const [rawCatalog, reqHeaders] = await Promise.all([loadPublicRawCatalog(), headers()])
  const desktopAllowed = isDesktopClient(reqHeaders.get('user-agent'))
  const { totalMatched, items } = selectEcosystemProducts(ecosystem.slug, rawCatalog, 8)

  return (
    <div data-landing className="min-h-svh overflow-x-clip bg-white text-[#14151A]">
      <LandingNav desktopAllowed={desktopAllowed} />
      <EcosystemDetailView ecosystem={ecosystem} totalMatched={totalMatched} products={items} />
      <LandingFooter />
    </div>
  )
}
