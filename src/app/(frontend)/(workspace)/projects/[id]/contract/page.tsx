import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('项目详情'),
  robots: { index: false, follow: false },
}

/**
 * 原「项目合同」旧集成商模块已下线（Issue #845 选项 A），
 * 保留底层数据结构兼容，页面安全重定向回项目详情页。
 */
export default async function ProjectContractRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  redirect(`/projects/${encodeURIComponent(id)}`)
}
