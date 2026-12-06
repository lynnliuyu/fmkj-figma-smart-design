'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { APP_NAME } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { NAV } from '@/lib/landing-nav'

import { BrandLogo } from './landing-chrome'

// 带上首页路径，品牌页、下载页也能直接跳到首页对应分区
/**
 * 公开页顶部导航：实色底 + 发丝线，吸顶。
 *
 * `<768px` 时导航链接折进一个可展开的面板（#291）：原来这些链接直接 `hidden md:flex`，
 * 手机上既看不到「方案模板库 / 文档 / 下载」，也没有任何替代入口。
 * 非桌面客户端默认展示「下载客户端」入口（#323），避免将普通网页访客导向桌面端专属门禁。
 */
export function LandingNav({ desktopAllowed }: { desktopAllowed?: boolean } = {}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [isDesktop, setIsDesktop] = useState(Boolean(desktopAllowed))

  useEffect(() => {
    if (desktopAllowed !== undefined) {
      setIsDesktop(desktopAllowed)
      return
    }
    setIsDesktop(isDesktopClient(navigator.userAgent))
  }, [desktopAllowed])

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:gap-8 sm:px-6 lg:px-8">
        <Link href="/" aria-label={`${APP_NAME} 首页`} className="shrink-0 rounded-md">
          <BrandLogo className="h-8 w-auto" />
        </Link>
        <nav aria-label="首页导航" className="hidden items-center gap-0.5 md:flex">
          {NAV.map((item) => (
            <Button
              key={item.href}
              variant="ghost"
              className="rounded-full px-3 font-normal text-muted-foreground hover:text-foreground"
              href={item.href}
              label={item.label}
            />
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          {isDesktop ? (
            <>
              <Button
                variant="ghost"
                className="hidden rounded-full px-3 font-normal sm:inline-flex"
                href="/login"
                label="登录"
              />
              <Button
                className="rounded-full bg-foreground px-4 text-background hover:bg-foreground/85"
                href="/projects"
                label="进入工作台"
              />
            </>
          ) : (
            <Button
              className="rounded-full bg-foreground px-4 text-background hover:bg-foreground/85"
              href="/download"
              label="下载客户端"
            />
          )}
          <IconButton
            variant="ghost"
            className="text-muted-foreground hover:text-foreground md:hidden"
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
          className="border-t border-border/70 bg-background md:hidden"
        >
          <ul className="mx-auto flex max-w-6xl flex-col px-2 py-2 sm:px-4">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li className="mt-1 border-t border-border/70 pt-1">
              <Link
                href={isDesktop ? '/login' : '/download'}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {isDesktop ? '登录' : '下载桌面客户端'}
              </Link>
            </li>
          </ul>
        </nav>
      ) : null}
    </header>
  )
}
