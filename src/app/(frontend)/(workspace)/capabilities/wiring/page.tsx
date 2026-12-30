import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('实用小工具'),
  robots: { index: false, follow: false },
}

/**
 * 原「水电布线图」工具入口已下线（Issue #845），
 * 安全重定向回「实用小工具」列表，避免历史链接 404 或暴露未收口视图。
 */
export default function WiringPlannerRedirectPage() {
  redirect('/capabilities/tools')
}
