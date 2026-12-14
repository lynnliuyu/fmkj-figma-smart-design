import type { ReactNode } from 'react'

import {
  deletedQuoteProductName,
  PENDING_QUOTE_PRICE,
  PENDING_QUOTE_PRICE_BADGE,
  PENDING_QUOTE_PRICE_NOTE,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'

export function PendingQuotePrices({
  lines,
  className,
}: {
  lines: {
    key?: string | null
    name: string
    sku?: string | null
    unit?: string | null
    quantity: number
    controls?: ReactNode
  }[]
  className?: string
}) {
  if (!lines.length) return null
  return (
    <section data-pdf-block aria-label={PENDING_QUOTE_PRICE} className={cn('space-y-1', className)}>
      <h3 className="font-semibold">
        {PENDING_QUOTE_PRICE} · {lines.length} 项
      </h3>
      <p className="opacity-75">{PENDING_QUOTE_PRICE_NOTE}</p>
      <ul className="space-y-1">
        {lines.map((line, index) => {
          const trimmedName = line.name.trim()
          const trimmedSku = line.sku?.trim() || ''
          const displayName = trimmedName || deletedQuoteProductName()
          return (
            <li key={line.key ?? index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1 break-words">
                {displayName}
                {trimmedSku && displayName !== deletedQuoteProductName(trimmedSku)
                  ? ` · ${trimmedSku}`
                  : ''}
              </span>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                {PENDING_QUOTE_PRICE_BADGE}
              </span>
              <span className="tabular-nums">
                {line.quantity}
                {line.unit}
              </span>
              {line.controls}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
