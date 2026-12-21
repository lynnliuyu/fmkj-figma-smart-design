import { DemoProjectOverview } from '../_components/demo-project-overview'
import { loadPublicDemoCatalog } from '../_components/load-demo-catalog'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '180㎡ 独栋示例项目 · 繁梦空间',
  description:
    '15.2m × 19.7m 单层双车位人车家独栋别墅示例项目，含 15 间功能区 2D 智能点位图、3D 空间视图与实时产品库报价预览。',
}

export default async function Demo180Page({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[] }>
}) {
  const [sp, catalog] = await Promise.all([
    searchParams ?? Promise.resolve({} as { from?: string | string[] }),
    loadPublicDemoCatalog(),
  ])
  const rawFrom = Array.isArray(sp?.from) ? sp.from[0] : sp?.from
  return <DemoProjectOverview slug="180" catalog={catalog} returnFrom={rawFrom} />
}
