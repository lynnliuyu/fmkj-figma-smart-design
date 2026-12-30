import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

import { DesktopOnlyGate } from '@/components/desktop-only-gate'
import { BrandLogo } from '@/components/landing/landing-chrome'
import { appAuth, previewDemoEnabled } from '@/lib/app-auth'
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE, COMPANY_NAME, pageTitle } from '@/lib/brand'
import { emailOtpConfigured } from '@/lib/email-otp'
import { qrLoginAvailable } from '@/lib/mp/auth'
import { safeRedirectPath } from '@/lib/safe-redirect'
import { isPublicWebLoginPath } from '@/lib/workspace-access'
import { canRequestAccessWorkspace } from '@/lib/workspace-access-server'

import { LoginForm } from './login-form'

export const metadata = { title: pageTitle('登录') }

/**
 * 登录页：Linear 极简居中单列登录视图。
 * 桌面客户端正常展示登录表单；普通网页访问返回 HTTP 200 与桌面端引导页。
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string
    /** 历史链接用过的参数名；与 `from` 等价（#291 统一为 from） */
    next?: string
    switch?: string
    mode?: string
    code?: string
  }>
}) {
  const { from, next, switch: switchAccount, mode, code } = await searchParams
  // 2026-12-05（#291）：站内曾同时存在 `?next=` 与 `?from=`，而本页只读 `from`，
  // 用 `?next=` 的入口登录后会被丢到默认页。这里把 `next` 当 `from` 的别名兼容。
  const redirectTo = safeRedirectPath(from ?? next, '/projects')
  const needsWorkspaceGate = !isPublicWebLoginPath(redirectTo)
  const shouldCheckCurrentUser = !switchAccount && mode !== 'register'
  const [workspaceAllowed, currentUser] = await Promise.all([
    needsWorkspaceGate ? canRequestAccessWorkspace() : Promise.resolve(true),
    shouldCheckCurrentUser ? appAuth.getCurrentUser() : Promise.resolve(null),
  ])
  if (!workspaceAllowed) {
    return <DesktopOnlyGate variant="login" />
  }
  if (currentUser) redirect(redirectTo)
  const previewDemo = previewDemoEnabled()
  const initialMode = mode === 'register' ? 'register' : 'login'
  const initialCode = typeof code === 'string' ? code.trim().toUpperCase().slice(0, 40) : ''

  return (
    <div className="flex min-h-svh flex-col bg-canvas text-foreground">
      <header className="desktop-login-header desktop-drag-region flex h-14 shrink-0 items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label={`${APP_NAME} 首页`} className="rounded-lg">
          <BrandLogo className="h-7 w-auto" />
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          返回首页
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="flex w-full max-w-[400px] flex-col gap-5">
          <div className="w-full rounded-[20px] bg-card p-6 shadow-md ring-1 ring-border sm:p-8 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_16px_40px_rgb(0_0_0/0.45)]">
            <LoginForm
              redirectTo={redirectTo}
              qrAvailable={qrLoginAvailable()}
              otpRequired={emailOtpConfigured()}
              previewDemo={previewDemo}
              initialMode={initialMode}
              initialCode={initialCode}
            />
          </div>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground/80">{APP_TAGLINE}</span> ·{' '}
            {APP_DESCRIPTION}
          </p>
        </div>
      </main>

      <footer className="px-4 py-5 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} {COMPANY_NAME}
      </footer>
    </div>
  )
}
