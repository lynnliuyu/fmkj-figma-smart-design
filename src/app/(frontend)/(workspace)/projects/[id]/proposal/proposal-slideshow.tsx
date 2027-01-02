'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

const pad = (n: number) => String(n).padStart(2, '0')
const SLIDE_W = 1440
const SLIDE_H = 1080

/**
 * 全屏 4:3 「幻灯片演示」叠加层（Issue #898 / #910 / #912）：
 * - 按视口尺寸等比居中缩放 1440×1080 画册，零变形、零折行、零截断；
 * - 支持 `←` / `→` / `Space` / `PageUp` / `PageDown` / `Home` / `End` 翻页及 `ESC` 退出；
 * - 关闭时不挂载子树，零额外 DOM 与 ID 重复负担，且始终 `print:hidden` 不干扰打印导出。
 */
export function ProposalSlideshowOverlay({
  isOpen,
  slides,
  onClose,
}: {
  isOpen: boolean
  slides: readonly React.ReactNode[]
  onClose: () => void
}) {
  const [index, setIndex] = useState(0)
  const [stageTransform, setStageTransform] = useState<{
    scale: number
    tx: number
    ty: number
  } | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const prevActiveElRef = useRef<HTMLElement | null>(null)
  const total = slides.length

  const goTo = useCallback(
    (next: number) => {
      if (total === 0) return
      setIndex(((next % total) + total) % total)
    },
    [total],
  )

  const step = useCallback((delta: number) => goTo(index + delta), [goTo, index])

  useEffect(() => {
    if (!isOpen) return
    prevActiveElRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setIndex(0)
    overlayRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const updateScale = () => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      // 保留克制画廊边距，保证四周投影呼吸感与底部翻页控件不压画布
      const padX = Math.min(56, vw * 0.04)
      const padY = Math.min(52, vh * 0.05)
      const availW = Math.max(320, vw - padX * 2)
      const availH = Math.max(180, vh - padY * 2)
      const scale = Math.min(availW / SLIDE_W, availH / SLIDE_H)
      const tx = (vw - SLIDE_W * scale) / 2
      const ty = (vh - SLIDE_H * scale) / 2
      setStageTransform({ scale, tx, ty })
    }

    updateScale()
    window.addEventListener('resize', updateScale)
    return () => {
      window.removeEventListener('resize', updateScale)
      document.body.style.overflow = prevOverflow
      prevActiveElRef.current?.focus?.({ preventScroll: true })
      prevActiveElRef.current = null
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      const isInteractiveTarget =
        e.target instanceof Element &&
        Boolean(e.target.closest('button, a, input, textarea, select'))
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'PageDown' ||
        (e.key === ' ' && !isInteractiveTarget)
      ) {
        e.preventDefault()
        goTo(index + 1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        goTo(index - 1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        goTo(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        goTo(total - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, index, total, goTo, onClose])

  if (!isOpen || total === 0) return null

  const activeSlide = slides[Math.min(index, total - 1)]

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label="方案幻灯片演示"
      tabIndex={-1}
      data-slot="proposal-slideshow-overlay"
      className="fixed inset-0 z-50 overflow-hidden bg-[#eceef0] outline-none select-none print:hidden"
    >
      {/* 居中 4:3 等比画布 */}
      {stageTransform ? (
        <div
          data-slot="proposal-slideshow-stage"
          className="absolute top-0 left-0 origin-top-left bg-[#ffffff] shadow-[0_32px_90px_-24px_rgba(20,20,20,0.28)]"
          style={{
            width: SLIDE_W,
            height: SLIDE_H,
            transform: `translate(${stageTransform.tx}px, ${stageTransform.ty}px) scale(${stageTransform.scale})`,
          }}
        >
          {activeSlide}
        </div>
      ) : null}

      {/* 右上极简退出按钮 */}
      <button
        type="button"
        onClick={onClose}
        aria-label="退出演示"
        data-slot="proposal-slideshow-close"
        className="fixed top-4 right-4 z-10 inline-flex h-9 items-center gap-1.5 rounded-full bg-white/85 px-3 text-xs font-medium whitespace-nowrap text-[#141414] shadow-sm ring-1 ring-[#e6e8eb] backdrop-blur-xs transition hover:bg-white cursor-pointer"
      >
        <X className="size-3.5" aria-hidden />
        <span>退出</span>
      </button>

      {/* 左右边缘翻页按钮 */}
      {total > 1 ? (
        <>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="上一页"
            data-slot="proposal-slideshow-prev"
            className="fixed top-1/2 left-4 z-10 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[#141414] shadow-sm ring-1 ring-[#e6e8eb] backdrop-blur-xs transition hover:bg-white"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="下一页"
            data-slot="proposal-slideshow-next"
            className="fixed top-1/2 right-4 z-10 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[#141414] shadow-sm ring-1 ring-[#e6e8eb] backdrop-blur-xs transition hover:bg-white"
          >
            <ChevronRight className="size-5" aria-hidden />
          </button>
        </>
      ) : null}

      {/* 底部居中静谧页码与快捷键提示 */}
      <div
        data-slot="proposal-slideshow-pager"
        className="fixed bottom-4 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-3 rounded-full bg-white/85 px-4 py-1.5 text-[11.5px] whitespace-nowrap text-[#5a5f66] shadow-sm ring-1 ring-[#e6e8eb] backdrop-blur-xs tabular-nums"
      >
        <span className="font-medium text-[#141414]">{pad(index + 1)}</span>
        <span className="text-[#cbd0d6]">/</span>
        <span>{pad(total)}</span>
        <span className="h-3 w-px bg-[#e6e8eb]" aria-hidden />
        <span className="text-[11px] text-[#8c929a]">← → 翻页 · ESC 退出</span>
      </div>
    </div>
  )
}
