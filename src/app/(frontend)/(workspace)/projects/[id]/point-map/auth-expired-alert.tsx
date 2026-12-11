'use client'

import { AlertTriangle, LogIn } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { safeRedirectPath } from '@/lib/safe-redirect'
import { cn } from '@/lib/utils'

/**
 * 构造 401 登录过期后的重登链接：`/login?from=<当前安全相对路径>`。
 * 复用 `safeRedirectPath` 严格拒绝外部域名、双斜杠、反斜杠及控制字符，防开放重定向，并防止 `/login` 自套娃。
 */
export function buildReloginHref(currentPath: unknown, fallback = '/projects'): string {
  const safeFallback = safeRedirectPath(fallback, '/projects')
  const candidate = safeRedirectPath(currentPath, safeFallback)
  const isLoginPath = (p: string) =>
    p === '/login' || p.startsWith('/login?') || p.startsWith('/login/')
  const target = isLoginPath(candidate)
    ? isLoginPath(safeFallback)
      ? '/projects'
      : safeFallback
    : candidate
  if (!target || target === '/projects') return '/login?from=%2Fprojects'
  return `/login?from=${encodeURIComponent(target)}`
}

export function getCurrentReloginHref(fallback = '/projects'): string {
  if (typeof window === 'undefined') return buildReloginHref(fallback, fallback)
  return buildReloginHref(`${window.location.pathname}${window.location.search}`, fallback)
}

/**
 * 弹窗内统一的错误提示框：
 * - 常规错误展示红字提示；
 * - 遇到 `401`（登录已过期）时，在红字下方直接提供「去重新登录」主按钮，携带当前安全相对路径便于重登后回到原页。
 */
export function ModalErrorAlert({
  message,
  requiresRelogin = false,
  fallbackPath = '/projects',
  dataSlot,
  showIcon = false,
  className,
}: {
  message: string
  requiresRelogin?: boolean
  fallbackPath?: string
  dataSlot?: string
  showIcon?: boolean
  className?: string
}) {
  const reloginHref = requiresRelogin ? getCurrentReloginHref(fallbackPath) : ''
  return (
    <div
      role="alert"
      data-slot={dataSlot}
      className={cn(
        'space-y-2 rounded-lg border border-destructive/35 bg-destructive/5 px-3 py-2 text-xs text-destructive',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        {showIcon ? <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> : null}
        <p className="min-w-0 leading-relaxed">{message}</p>
      </div>
      {requiresRelogin ? (
        <div className="flex items-center justify-start pt-0.5">
          <Button
            variant="primary"
            size="sm"
            data-slot="auth-relogin-button"
            href={reloginHref}
            icon={<LogIn />}
            label="去重新登录"
          />
        </div>
      ) : null}
    </div>
  )
}
