import { ExternalLink } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * 同域隐蔽直达京东单品的 `jd.com` 紧凑外链按钮（仅在 `hasJdLink === true` 时渲染）。
 * 纯 `<a>` 标签实现，不嵌套进卡片 `<button>`，可安全用于服务端与客户端组件。
 */
export function JdLinkButton({
  productId,
  productName,
  className,
}: {
  productId: string
  productName: string
  className?: string
}) {
  return (
    <a
      href={`/go/p/${productId}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`在京东查看 ${productName}`}
      data-slot="jd-link-button"
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-subtle px-2 py-0.5 text-[11px] leading-4 font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
        className,
      )}
    >
      <span>jd.com</span>
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  )
}
