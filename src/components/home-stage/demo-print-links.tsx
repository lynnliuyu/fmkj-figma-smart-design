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
    <div className="flex flex-wrap gap-2" role="group" aria-label="正式交付文件">
      <a
        href={links.quote}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#0071E3] px-3 text-[12px] font-semibold text-white hover:bg-[#0067CD]"
      >
        <Printer aria-hidden className="size-3.5" />
        打印正式报价单（A4）
      </a>
      <a
        href={links.proposal}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-current px-3 text-[12px] font-semibold text-[#0064C8] hover:bg-[#0071E3]/10 dark:text-[#74B9FF]"
      >
        <FileText aria-hidden className="size-3.5" />
        打印全屋方案书（多套模板）
      </a>
    </div>
  )
}
