import { FileText, Printer } from 'lucide-react'

import { demoPrintLinks } from '@/lib/demo-print-docs'

import type { QuoteEcosystemId, QuoteViewMode } from './stage-data'

export function DemoPrintLinks({
  ecosystemId,
  mode,
}: {
  ecosystemId: QuoteEcosystemId
  mode: QuoteViewMode
}) {
  const links = demoPrintLinks(ecosystemId, mode)
  return (
    <nav className="flex flex-wrap gap-2" aria-label="正式交付文件">
      <a
        href={links.quote}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-(--ink) px-4 text-xs font-semibold text-(--paper) hover:opacity-90"
      >
        <Printer aria-hidden className="size-3.5" />
        打印报价单
      </a>
      <a
        href={links.proposal}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-(--hairline) px-4 text-xs font-semibold text-(--ink) hover:bg-(--hairline)"
      >
        <FileText aria-hidden className="size-3.5" />
        打印方案书
      </a>
    </nav>
  )
}
