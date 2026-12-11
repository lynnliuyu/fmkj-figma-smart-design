'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { LinkPending } from '@/components/link-pending'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import { cn } from '@/lib/utils'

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

/** 常驻导航只在点击后请求目标路由。 */
export function WorkspaceNavLink({
  children,
  className,
  ...props
}: React.ComponentProps<typeof GuardedLink>) {
  return (
    <GuardedLink {...props} prefetch={false} className={cn('relative', className)}>
      {children}
      <LinkPending className="pointer-events-none absolute end-1 top-0.5 size-3 opacity-70" />
    </GuardedLink>
  )
}
