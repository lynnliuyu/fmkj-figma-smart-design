import { Printer } from 'lucide-react'

import { demoPrintLinks } from '@/lib/demo-print-docs'

import type { QuoteEcosystemId, QuoteViewMode } from './stage-data'

export function DemoPrintLinks({
  ecosystemId,
  mode,
  document,
}: {
  ecosystemId: QuoteEcosystemId
  mode: QuoteViewMode
  document: 'quote' | 'proposal'
}) {
  const links = demoPrintLinks(ecosystemId, mode)
  return (
    <a
      href={links[document]}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-10 shrink-0 items-center gap-2 text-sm text-(--accent) hover:underline"
    >
      <Printer aria-hidden className="size-4" />
      {document === 'quote' ? '打印报价单' : '打印方案书'}
    </a>
  )
}
