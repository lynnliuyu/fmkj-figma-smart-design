'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, MessageCircle, X } from 'lucide-react'

import { DesktopBackButton } from '@/components/desktop-back-button'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { APP_NAME } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { NAV } from '@/lib/landing-nav'
import { cn } from '@/lib/utils'

import { BrandLogo, type LandingSurfaceTone } from './landing-chrome'
import { WechatContactModal } from './wechat-contact-modal'

/**
 * 公开页顶部导航：
 * - `tone="default"`（默认）：跟随系统浅/深色主题令牌，不串染未 opt-in 页面；
 * - `tone="warm-blueprint"`：用于显式采用暖白建筑图纸美学的公开页（`/catalog`、`/download`）。
 *
 * 精简核心闭环入口：首页 (`/home`) · 3D 演示 (`/`) · 智能生态 (`/ecosystems`) · 方案手册 (`/guide`) · 接单大厅 (`/install-hall`) · 专业版 (`/download`)。
 * 右侧提供轻量「微信」码轻弹窗触发器与登录/开始创作；`<768px` 时导航链接折进可展开移动端抽屉。
 */
export function LandingNav({
  desktopAllowed,
  tone = 'default',
  className,
}: {
  desktopAllowed?: boolean
  tone?: LandingSurfaceTone
  className?: string
} = {}) {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  const [wechatOpen, setWechatOpen] = useState(false)
  const [isDesktop, setIsDesktop] = useState(Boolean(desktopAllowed))
  const isWarm = tone === 'warm-blueprint'

  useEffect(() => {
    if (desktopAllowed !== undefined) {
      setIsDesktop(desktopAllowed)
      return
    }
    setIsDesktop(isDesktopClient(navigator.userAgent))
  }, [desktopAllowed])

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)

  return (
    <header
      data-warm-blueprint-chrome={isWarm ? '' : undefined}
      className={cn(
        'desktop-drag-region desktop-landing-header sticky top-0 z-40 border-b',
        isWarm
          ? 'border-[#1D1D1F]/12 bg-[#EFEBE2]/95 text-[#1D1D1F] backdrop-blur-md'
          : 'border-border/70 bg-background text-foreground',
        className,
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-5 sm:px-6 lg:px-8">
        <DesktopBackButton
          tone={isWarm ? 'warm-blueprint' : 'default'}
          fallbackHref={pathname === '/home' ? '/' : '/home'}
        />
        <Link href="/home" aria-label={`${APP_NAME} 首页`} className="shrink-0 rounded-md">
          <BrandLogo tone={isWarm ? 'light-surface' : 'auto'} className="h-8 w-auto" />
        </Link>

        <nav aria-label="首页导航" className="hidden items-center gap-0.5 md:flex lg:gap-1">
          {NAV.map((item) => {
            const active = isActive(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm whitespace-nowrap transition-colors lg:px-3',
                  isWarm
                    ? active
                      ? 'bg-[#1D1D1F]/7 font-medium text-[#1D1D1F]'
                      : 'text-[#57534E] hover:bg-[#1D1D1F]/5 hover:text-[#1D1D1F]'
                    : active
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                {active && isWarm ? (
                  <span aria-hidden className="size-1.5 rounded-full bg-[#B8452A]" />
                ) : null}
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            data-action="landing-wechat-toggle"
            aria-label="微信咨询与小程序"
            onClick={() => setWechatOpen(true)}
            className={cn(
              'hidden h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap transition-colors sm:inline-flex',
              isWarm
                ? 'text-[#57534E] hover:bg-[#1D1D1F]/6 hover:text-[#1D1D1F]'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <MessageCircle aria-hidden className="size-3.5" strokeWidth={1.6} />
            <span>微信</span>
          </button>
          {!isDesktop ? (
            <Button
              variant="ghost"
              className={cn(
                'hidden rounded-full px-3 font-normal whitespace-nowrap sm:inline-flex',
                isWarm
                  ? 'text-[#57534E] hover:bg-[#1D1D1F]/6 hover:text-[#1D1D1F]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              href="/login"
              label="登录"
            />
          ) : null}
          {isDesktop ? (
            <Button
              className={cn(
                'rounded-full px-4',
                isWarm
                  ? 'bg-[#1D1D1F] text-[#EFEBE2] hover:bg-[#9E3820] hover:text-[#FAF8F4]'
                  : 'bg-foreground text-background hover:bg-foreground/85',
              )}
              href="/projects"
              label="进入工作台"
            />
          ) : (
            <Button
              className={cn(
                'rounded-full px-4',
                isWarm
                  ? 'bg-[#1D1D1F] text-[#EFEBE2] hover:bg-[#9E3820] hover:text-[#FAF8F4]'
                  : 'bg-foreground text-background hover:bg-foreground/85',
              )}
              href="/express"
              label="开始创作"
            />
          )}
          <IconButton
            variant="ghost"
            className={cn(
              'md:hidden',
              isWarm
                ? 'text-[#57534E] hover:bg-[#1D1D1F]/6 hover:text-[#1D1D1F]'
                : 'text-muted-foreground hover:text-foreground',
            )}
            label={menuOpen ? '关闭菜单' : '打开菜单'}
            aria-expanded={menuOpen}
            aria-controls="landing-mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
            icon={menuOpen ? <X /> : <Menu />}
            size="sm"
          />
        </div>
      </div>

      {/* 手机菜单：点任意链接后关闭，避免跳转后还挂着一层浮层 */}
      {menuOpen ? (
        <nav
          id="landing-mobile-nav"
          aria-label="首页导航（移动端）"
          className={cn(
            'border-t md:hidden',
            isWarm ? 'border-[#1D1D1F]/12 bg-[#EFEBE2]' : 'border-border/70 bg-background',
          )}
        >
          <ul className="mx-auto flex max-w-6xl flex-col px-2 py-2 sm:px-4">
            {NAV.map((item) => {
              const active = isActive(item.href)
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      'flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm transition-colors',
                      isWarm
                        ? cn(
                            'hover:bg-[#1D1D1F]/5',
                            active ? 'font-medium text-[#1D1D1F]' : 'text-[#57534E]',
                          )
                        : cn(
                            'hover:bg-muted',
                            active ? 'font-medium text-foreground' : 'text-muted-foreground',
                          ),
                    )}
                  >
                    {isWarm ? (
                      <span
                        aria-hidden
                        className={cn(
                          'size-1.5 rounded-full',
                          active ? 'bg-[#9E3820]' : 'bg-transparent',
                        )}
                      />
                    ) : null}
                    {item.label}
                  </Link>
                </li>
              )
            })}
            <li
              className={cn(
                'mt-1 border-t pt-1',
                isWarm ? 'border-[#1D1D1F]/12' : 'border-border/70',
              )}
            >
              <Link
                href={isDesktop ? '/projects' : '/login'}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  'flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors',
                  isWarm ? 'text-[#9E3820] hover:bg-[#1D1D1F]/5' : 'text-foreground hover:bg-muted',
                )}
              >
                {isDesktop ? '我的方案 / 工作台' : '登录 / 我的方案'}
              </Link>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  setWechatOpen(true)
                }}
                className={cn(
                  'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left text-sm transition-colors',
                  isWarm
                    ? 'text-[#57534E] hover:bg-[#1D1D1F]/5'
                    : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <MessageCircle aria-hidden className="size-4" strokeWidth={1.6} />
                <span>微信咨询 / 小程序</span>
              </button>
            </li>
            {!isDesktop ? (
              <li>
                <Link
                  href="/download"
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    'flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors',
                    isWarm
                      ? 'text-[#57534E] hover:bg-[#1D1D1F]/5'
                      : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  专业版（桌面端）
                </Link>
              </li>
            ) : null}
          </ul>
        </nav>
      ) : null}
      <WechatContactModal open={wechatOpen} onOpenChange={setWechatOpen} variant="contact" />
    </header>
  )
}
