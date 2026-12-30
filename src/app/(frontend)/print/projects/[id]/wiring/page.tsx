import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = {
  title: '项目详情',
  robots: { index: false, follow: false },
}

/**
 * 原「水电交底单」打印页已下线（Issue #845），
 * 安全重定向回项目详情页，确保历史链接零 404 / 500。
 */
export default async function WiringScheduleRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  redirect(`/projects/${encodeURIComponent(id)}`)
}
