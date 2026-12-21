import { redirect } from 'next/navigation'

import { appAuth } from '@/lib/app-auth'

export const dynamic = 'force-dynamic'

/**
 * Issue #799 极简两页统一：
 * 旧 `/express/[projectId]` 规划页直接平滑跳转至高颜值项目详情页 `/projects/[projectId]`，
 * 彻底消除两套割裂规划页。
 */
export default async function ExpressProjectResultPage({
  params,
}: {
  params: Promise<{ projectId: string }>
}) {
  const { projectId } = await params
  const safeId = encodeURIComponent(String(projectId ?? '').trim())
  const target = `/projects/${safeId}`
  const user = await appAuth.getCurrentUser()
  if (!user) {
    redirect(`/login?from=${encodeURIComponent(target)}`)
  }
  redirect(target)
}
