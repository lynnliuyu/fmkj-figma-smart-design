import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = {
  title: '首页',
  robots: { index: false, follow: false },
}

/**
 * 原「合同打印」页已下线（Issue #845 选项 A），
 * 安全重定向回首页，确保历史链接零 404 / 500。
 */
export default function PrintContractRedirectPage() {
  redirect('/home')
}
