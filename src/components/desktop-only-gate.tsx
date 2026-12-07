import Link from 'next/link'
import { ArrowLeft, Download, Eye, Laptop, Monitor, ShieldCheck } from 'lucide-react'

import { BrandLogo } from '@/components/landing/landing-chrome'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'

export type DesktopOnlyGateVariant = 'workspace' | 'login'

/**
 * 网页端拦截引导页：
 * 当普通浏览器访问工作台或 `/login` 时展示（HTTP 200），不渲染侧栏、项目数据或 AI 气泡，
 * 引导设计师前往 `/download` 下载 macOS / Windows 桌面客户端，同时向业主说明分享链接免下载访问。
 */
export function DesktopOnlyGate({ variant = 'workspace' }: { variant?: DesktopOnlyGateVariant }) {
  const isLogin = variant === 'login'
  const heading = isLogin
    ? '工作台仅支持桌面客户端，请下载客户端后登录'
    : `${APP_NAME}工作台已全面升级为桌面客户端专属体验`
  const subtitle = isLogin
    ? '账号登录、项目点位图编辑、报价与交付文档导出均已收口至桌面客户端。下载安装后，一次登录即可长期使用。'
    : '为提供更稳定的 CAD/图纸缩放渲染、3D 智控空间硬件模拟与本地导出体验，网页端工作台已停用，现仅对桌面客户端开放。'

  return (
    <div
      data-slot="desktop-only-gate"
      className="flex min-h-svh flex-col bg-background text-foreground"
    >
      <header className="border-b border-border/70 bg-background">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" aria-label={`${APP_NAME} 首页`} className="rounded-md">
            <BrandLogo className="h-7 w-auto" />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/demo"
              prefetch={false}
              className="hidden text-xs text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
            >
              示例 3D 项目
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft aria-hidden className="size-3.5" />
              返回首页
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="neutral"
              icon={<Monitor className="size-3.5" />}
              label="桌面客户端专属"
            />
            <Badge
              variant="neutral"
              icon={<ShieldCheck className="size-3.5" />}
              label="macOS / Windows"
            />
          </div>

          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {heading}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Button
              size="lg"
              variant="primary"
              className="w-full rounded-xl"
              href="/download"
              icon={<Laptop />}
              label="下载 macOS 客户端"
            />
            <Button
              size="lg"
              variant="secondary"
              className="w-full rounded-xl"
              href="/download"
              icon={<Download />}
              label="下载 Windows 客户端"
            />
          </div>

          <div className="mt-6 rounded-xl border border-border bg-muted/40 p-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-background p-2 text-primary ring-1 ring-border">
                <Eye aria-hidden className="size-4" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">我是业主查看分享方案</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  业主无需下载安装任何客户端：直接打开设计师发送给您的专属{' '}
                  <span className="font-mono text-foreground">/share/...</span> 分享链接，
                  即可在手机或电脑浏览器中查看点位图、3D 智控空间漫游、方案报价与电子确认。
                </p>
                <div className="pt-1">
                  <Link
                    href="/demo"
                    prefetch={false}
                    className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    先体验示例 3D 空间 →
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-xs text-muted-foreground">
            <span>已安装桌面客户端？请在「{APP_NAME}」客户端应用内打开工作台。</span>
            <Link
              href="/express"
              prefetch={false}
              className="font-medium text-foreground hover:underline"
            >
              或先在网页创建项目
            </Link>
          </div>
        </div>
      </main>

      <footer className="px-4 py-5 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} {COMPANY_NAME}
      </footer>
    </div>
  )
}
