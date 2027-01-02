import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { redirectToLogin } from '@/lib/login-redirect'
import { getPayloadClient } from '@/lib/payload'
import { hasAnyTwin3dShell } from '@/lib/twin3d-store'

import { SmartHomeDashboard, type SmartHomeProjectSummary } from './smart-home-dashboard'

export const metadata = { title: pageTitle('HomeAssistant') }

/**
 * 校验工作台登录并仅拉取当前用户拥有的项目摘要（不向 RSC HTML 下发 raw pointMap / twin3d / haSyncConfig）。
 * HA 实体状态与推送全部在本地客户端直连完成。
 */
export default async function SmartHomePage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const payload = await getPayloadClient()
  const res = await payload
    .find({
      collection: 'projects',
      where: {
        owner: { equals: user.id },
      },
      sort: '-updatedAt',
      limit: 50,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        status: true,
        pointCount: true,
        twin3d: true,
      },
    })
    .catch(() => ({ docs: [] }))

  const projects: SmartHomeProjectSummary[] = res.docs.map((doc) => ({
    id: String(doc.id),
    name: doc.name,
    status: String(doc.status ?? 'active'),
    pointCount: typeof doc.pointCount === 'number' ? doc.pointCount : 0,
    hasTwin3d: hasAnyTwin3dShell((doc as { twin3d?: unknown }).twin3d),
  }))

  return <SmartHomeDashboard projects={projects} />
}
