import { DemoProjectOverview } from '../_components/demo-project-overview'
import { loadPublicDemoCatalog } from '../_components/load-demo-catalog'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '180㎡ 独栋示例项目 · 繁梦空间',
  description:
    '三层独栋全屋智能示例项目，含 1F / 2F / 3F 开关布置图、3D 空间视图与实时产品库报价预览。',
}

export default async function Demo180Page() {
  const catalog = await loadPublicDemoCatalog()
  return <DemoProjectOverview slug="180" catalog={catalog} />
}
