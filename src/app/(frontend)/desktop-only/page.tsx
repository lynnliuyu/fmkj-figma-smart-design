import type { Metadata } from 'next'

import { DesktopOnlyGate } from '@/components/desktop-only-gate'
import { pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('请使用桌面客户端打开工作台'),
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

export default function DesktopOnlyPage() {
  return <DesktopOnlyGate variant="workspace" />
}
