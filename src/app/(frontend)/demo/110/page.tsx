import { buildInitialDemoCatalogPayload, parseDemoEcosystem } from '@/lib/demo-project-overview'

import { DemoProjectOverview } from '../_components/demo-project-overview'
import { loadPublicDemoCatalog } from '../_components/load-demo-catalog'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '110㎡ 平层示例项目 · 繁梦空间',
  description:
    '10.7m × 10.6m 改善三居全屋智能示例项目，含 2D 点位图、3D 空间视图与实时产品库报价预览。',
}

export default async function Demo110Page({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[]; eco?: string | string[] }>
}) {
  const [sp, catalog] = await Promise.all([
    searchParams ?? Promise.resolve({} as { from?: string | string[]; eco?: string | string[] }),
    loadPublicDemoCatalog(),
  ])
  const rawFrom = Array.isArray(sp?.from) ? sp.from[0] : sp?.from
  const rawEco = Array.isArray(sp?.eco) ? sp.eco[0] : sp?.eco
  const initialEcosystem = rawEco ? parseDemoEcosystem(rawEco) : 'mijia'
  const { selectedCatalog, candidateCounts } = buildInitialDemoCatalogPayload(
    '110',
    catalog,
    initialEcosystem,
  )
  return (
    <DemoProjectOverview
      slug="110"
      catalog={selectedCatalog}
      initialCandidateCounts={candidateCounts}
      returnFrom={rawFrom}
      initialEcosystem={initialEcosystem}
    />
  )
}
