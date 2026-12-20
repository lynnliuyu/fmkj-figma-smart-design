import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { resolveContextualBack } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'

/**
 * 全站统一智能来源返回按钮：
 * 优先按安全 `?from=` 回到真实进入页面并显示对应人话文案，新标签直开时优雅回退 `fallbackHref`。
 */
export function ContextualBackLink({
  from,
  fallbackHref,
  fallbackLabel,
  className,
}: {
  from?: string | null
  fallbackHref: string
  fallbackLabel?: string
  className?: string
}) {
  const target = resolveContextualBack({ from, fallbackHref, fallbackLabel })
  return (
    <Button
      variant="ghost"
      size="sm"
      data-slot="contextual-back-link"
      className={cn('-ml-2 shrink-0 text-muted-foreground', className)}
      href={target.href}
      as={Link}
      icon={<ChevronLeft />}
      label={target.label}
    />
  )
}
