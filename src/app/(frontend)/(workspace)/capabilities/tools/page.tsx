import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('首页'),
  robots: { index: false, follow: false },
}

/**
 * 原「实用小工具」集合页已下线（Issue #845 选项 A），
 * 安全重定向回首页，避免历史链接 404 或出现已下线工具入口。
 */
export default function PluginToolsRedirectPage() {
  redirect('/home')
}
