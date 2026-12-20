import { redirect } from 'next/navigation'

/**
 * 历史「归档」路由平滑重定向至全新规范「方案」页（Issue #783），
 * 确保所有历史书签、内部链接与分享回跳零 404。
 */
export default async function ProjectArchiveRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  redirect(`/projects/${encodeURIComponent(id)}/proposal`)
}
