'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

import { readDesktopBridge } from '@/lib/desktop-bridge'
import { navigateBackWithFallback } from '@/lib/desktop-navigation'
import { cn } from '@/lib/utils'

function detectDesktopMode(): boolean {
  if (typeof window === 'undefined') return false
  if (readDesktopBridge((window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop)) {
    return true
  }
  return document.documentElement.dataset.desktopMode === 'true'
}

/**
 * 监听当前是否运行在 Eevee 桌面客户端（含 `data-desktop-mode="true"` 壳标记）。
 * SSR 与首帧均返回 `false`，避免水合不一致；纯浏览器网页版始终为 `false`。
 */
export function useIsDesktopMode(): boolean {
  const [isDesktop, setIsDesktop] = useState(false)

  useEffect(() => {
    const sync = () => setIsDesktop(detectDesktopMode())
    sync()
    if (typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-desktop-mode'],
    })
    return () => observer.disconnect()
  }, [])

  return isDesktop
}

function DesktopBackButtonInner({
  fallbackHref,
  label,
  tone,
  iconOnly,
  onBack,
  className,
  dataSlot,
}: {
  fallbackHref: string
  label: string
  tone: 'default' | 'warm-blueprint' | 'gallery'
  iconOnly?: boolean
  onBack?: () => void
  className?: string
  dataSlot: string
}) {
  const router = useRouter()
  const pathname = usePathname()

  const handleClick = () => {
    if (onBack) {
      onBack()
      return
    }
    void navigateBackWithFallback(router, pathname, fallbackHref)
  }

  return (
    <button
      type="button"
      data-slot={dataSlot}
      data-no-drag="true"
      data-icon-only={iconOnly ? 'true' : undefined}
      aria-label={label}
      title={iconOnly ? label : undefined}
      onClick={handleClick}
      className={cn(
        'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        iconOnly ? 'w-7 justify-center px-0' : 'gap-1 px-2.5',
        tone === 'warm-blueprint' &&
          'text-[#57534E] ring-1 ring-[#1D1D1F]/14 hover:bg-[#1D1D1F]/6 hover:text-[#1D1D1F]',
        tone === 'gallery' && 'desktop-gallery-back',
        tone === 'default' &&
          'bg-subtle/80 text-muted-foreground ring-1 ring-border/75 hover:bg-subtle hover:text-foreground',
        className,
      )}
    >
      <ArrowLeft aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
      {iconOnly ? null : <span>{label}</span>}
    </button>
  )
}

/**
 * 桌面端全局极简后退按钮（`← 返回`）：
 * - 仅在 Eevee 桌面客户端（`data-desktop-mode="true"` / `window.fanmengDesktop`）渲染，纯浏览器零变化；
 * - 仅在确认处于桌面模式后才挂载内部路由 Hook，纯网页与轻量测试零额外依赖；
 * - 优先 `router.back()` 并尊重编辑器未保存离开守卫，无历史时智能回退 `fallbackHref`；
 * - 可通过 `onBack` 覆写动作（例如全屏高清预览 Lightbox 点击即关闭预览），`iconOnly` 可收敛为紧凑纯图标按钮。
 */
export function DesktopBackButton({
  fallbackHref = '/home',
  label = '返回',
  tone = 'default',
  iconOnly = false,
  onBack,
  className,
  dataSlot = 'desktop-back-button',
}: {
  fallbackHref?: string
  label?: string
  tone?: 'default' | 'warm-blueprint' | 'gallery'
  iconOnly?: boolean
  onBack?: () => void
  className?: string
  dataSlot?: string
}) {
  const isDesktop = useIsDesktopMode()

  if (!isDesktop) return null

  return (
    <DesktopBackButtonInner
      fallbackHref={fallbackHref}
      label={label}
      tone={tone}
      iconOnly={iconOnly}
      onBack={onBack}
      className={className}
      dataSlot={dataSlot}
    />
  )
}
