import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('首页'),
  robots: { index: false, follow: false },
}

/**
 * 原「名片工作室」旧 B2B 工具已下线（Issue #845 选项 A），
 * 安全重定向回首页，避免历史链接 404。
 */
export default function BusinessCardRedirectPage() {
  redirect('/home')
}
