'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useRef, type FocusEvent, type MouseEvent } from 'react'

import { LinkPending } from '@/components/link-pending'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import { cn } from '@/lib/utils'

const NAV_PREFETCH_INTERVAL_MS = 250

/** 普通链接；当前页面有未保存修改时，先执行保存守卫再跳转。 */
export function GuardedLink({
  href,
  onClick,
  ...props
}: React.ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter()
  return (
    <Link
      href={href}
      {...props}
      onClick={(e) => {
        onClick?.(e)
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          !hasLeaveGuard()
        )
          return
        e.preventDefault()
        void runLeaveGuard(href).then((ok) => {
          if (ok) router.push(href)
        })
      }}
    />
  )
}

/** 常驻导航：关闭视口自动预取以省带宽，仅在指针悬停或键盘聚焦时节流预取目标路由，消除跨页点击等待。 */
export function WorkspaceNavLink({
  children,
  className,
  href,
  onMouseEnter,
  onFocus,
  ...props
}: React.ComponentProps<typeof GuardedLink>) {
  const router = useRouter()
  const prefetched = useRef(new Set<string>())
  const lastPrefetchAt = useRef(0)

  const prefetchOnIntent = useCallback(() => {
    if (!href || prefetched.current.has(href)) return
    const now = Date.now()
    if (now - lastPrefetchAt.current < NAV_PREFETCH_INTERVAL_MS) return
    lastPrefetchAt.current = now
    prefetched.current.add(href)
    router.prefetch?.(href)
  }, [href, router])

  return (
    <GuardedLink
      {...props}
      href={href}
      prefetch={false}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        prefetchOnIntent()
        onMouseEnter?.(event)
      }}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        prefetchOnIntent()
        onFocus?.(event)
      }}
      className={cn('relative', className)}
    >
      {children}
      <LinkPending className="pointer-events-none absolute end-1 top-0.5 size-3 opacity-70" />
    </GuardedLink>
  )
}
