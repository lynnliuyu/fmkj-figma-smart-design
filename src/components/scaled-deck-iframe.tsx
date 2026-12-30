'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * 响应式按容器宽度等比缩放 1480px / A4 横版方案书画册实时预览：
 * 供项目总览「方案预览」卡与「方案与交付」主舞台共用。
 */
export function ScaledDeckIframe({
  src,
  nativeWidth,
  title,
  dataSlot = 'archive-proposal-iframe-host',
  className,
  loadingText = '正在加载方案画册实时预览…',
}: {
  src: string
  nativeWidth: number
  title: string
  dataSlot?: string
  className?: string
  loadingText?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [inView, setInView] = useState(false)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true)
          io.disconnect()
        }
      },
      { rootMargin: '250px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = size.w > 0 ? size.w / nativeWidth : 0
  const loaded = loadedSrc === src

  return (
    <div
      ref={hostRef}
      data-slot={dataSlot}
      data-iframe-src={src}
      data-iframe-title={title}
      className={cn(
        'relative h-[460px] w-full overflow-hidden rounded-xl bg-neutral-100 ring-1 ring-border/75 sm:h-[540px] lg:h-[580px] dark:bg-neutral-900',
        className,
      )}
    >
      {inView && scale > 0 ? (
        <iframe
          key={src}
          title={title}
          src={src}
          onLoad={() => setLoadedSrc(src)}
          className={cn(
            'absolute top-0 left-0 border-0 bg-transparent transition-opacity duration-300',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
          style={{
            width: nativeWidth,
            height: size.h / scale,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        />
      ) : null}
      {!loaded ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" />
          <span>{loadingText}</span>
        </div>
      ) : null}
    </div>
  )
}
