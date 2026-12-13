'use client'

import { Button } from '@astryxdesign/core/Button'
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
    <Button
      variant="primary"
      size="md"
      href={links[document]}
      target="_blank"
      rel="noopener noreferrer"
      icon={<Printer aria-hidden className="size-4" />}
      label={document === 'quote' ? '打印报价单' : '打印方案书'}
    />
  )
}
