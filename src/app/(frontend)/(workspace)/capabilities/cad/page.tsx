import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('首页'),
  robots: { index: false, follow: false },
}

/**
 * 原「CAD 编辑（预览）」入口已下线（Issue #845 选项 A，同步彻底消除 React #441 崩溃）。
 * 携带 ?project= 时安全重定向回对应项目详情页，否则回首页。
 */
export default async function CadEditorRedirectPage({
  searchParams,
}: {
  searchParams?: Promise<{ project?: string | string[] }>
}) {
  const sp = searchParams ? await searchParams : {}
  const rawProject = Array.isArray(sp?.project) ? sp.project[0] : sp?.project
  const projectId = typeof rawProject === 'string' ? rawProject.trim() : ''
  if (projectId) {
    redirect(`/projects/${encodeURIComponent(projectId)}`)
  }
  redirect('/home')
}
