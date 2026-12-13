'use client'

import Link, { useLinkStatus } from 'next/link'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Loader2, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { ProductSort } from './product-sort'

/** 价格排序方向 → 图标 */
const SORT_ICON: Record<ProductSort, LucideIcon> = {
  'price-asc': ArrowUpNarrowWide,
  'price-desc': ArrowDownWideNarrow,
}

/** 链接跳转还没返回时把图标换成转圈，避免“点了没反应” */
function SortIcon({ icon: Icon }: { icon: LucideIcon }) {
  const { pending } = useLinkStatus()
  return pending ? (
    <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin" />
  ) : (
    <Icon aria-hidden className="size-3.5 shrink-0" />
  )
}

/** 产品库的价格排序切换（仅保留价格升序 / 降序，链接实现以保留 ?sort= 参数与服务端排序） */
export function SortToggle({
  items,
}: {
  items: { value: ProductSort; label: string; href: string; active: boolean }[]
}) {
  return (
    <nav
      aria-label="价格排序"
      data-slot="product-price-sort"
      className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full bg-foreground/[0.06] p-0.5 dark:bg-white/[0.08]"
    >
      {items.map((it) => (
        <Link
          key={it.value}
          href={it.href}
          prefetch={false}
          scroll={false}
          aria-label={it.label}
          aria-current={it.active ? 'true' : undefined}
          className={cn(
            'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 ease-out-quart',
            'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
            it.active
              ? 'bg-background text-foreground shadow-xs dark:bg-white/[0.15] dark:text-white'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <SortIcon icon={SORT_ICON[it.value]} />
          <span>{it.label}</span>
        </Link>
      ))}
    </nav>
  )
}
