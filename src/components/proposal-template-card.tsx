import { ArrowUpRight } from 'lucide-react'

import { HoverPrefetchLink } from '@/components/hover-prefetch-link'
import type { PickerTemplate } from '@/plugins/proposal/picker-data'
import { cn } from '@/lib/utils'

/** 轻量服务端色板组件：避免把客户端 template-picker 模块拖入模板中心首屏包体。 */
export function TemplateSwatches({ colors, className }: { colors: string[]; className?: string }) {
  const counts = new Map<string, number>()
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 overflow-hidden rounded-sm ring-1 ring-foreground/10',
        className,
      )}
    >
      {colors.map((c) => {
        const nth = counts.get(c) ?? 0
        counts.set(c, nth + 1)
        return <span key={`${c}:${nth}`} className="size-3" style={{ backgroundColor: c }} />
      })}
    </span>
  )
}

/** 模板库卡片：真实封面缩略图 + 适合客户 / 使用时机 / 外观特点，点进去看整套样张 */
export function TemplateCard({
  t,
  thumb,
  compact = false,
  className,
}: {
  t: PickerTemplate
  thumb: React.ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <HoverPrefetchLink
      href={`/templates/${t.value}/slides`}
      target="_blank"
      rel="noreferrer"
      className={cn(
        'group flex flex-col overflow-hidden rounded-2xl border-0 bg-card shadow-xs ring-1 ring-border transition-[box-shadow,transform] duration-200 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-safe:hover:-translate-y-0.5',
        className,
      )}
    >
      <div className="relative border-b border-border/50 bg-muted/35">{thumb}</div>
      <div className={cn('flex flex-1 flex-col', compact ? 'gap-1.5 p-3.5' : 'gap-2 p-5')}>
        <div className="flex items-center justify-between gap-2">
          <h3
            className={cn(
              'truncate font-semibold tracking-tight',
              compact ? 'text-sm' : 'text-base',
            )}
          >
            {t.label}
          </h3>
          <span className="flex shrink-0 items-center gap-2">
            <TemplateSwatches colors={t.swatches} />
          </span>
        </div>
        <p className="line-clamp-1 text-xs text-muted-foreground">{t.audience}</p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
          <span className="truncate">
            {t.frameworkLabel}
            {t.sections.length ? ` · ${t.sections.length} 章` : ''}
          </span>
          <span className="flex shrink-0 items-center gap-0.5 font-medium transition-colors group-hover:text-foreground">
            样张
            <ArrowUpRight className="size-3.5" />
          </span>
        </div>
      </div>
    </HoverPrefetchLink>
  )
}
