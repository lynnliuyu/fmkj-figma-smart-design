'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'

import { cn } from '@/lib/utils'

const DEFAULT_TICK_COUNT = 21
const MIN_TICK_COUNT = 16
const MAX_TICK_COUNT = 28
const GAUSSIAN_SIGMA = 1.45
const BASE_TICK_WIDTH_PX = 6
const ACTIVE_GROWTH_PX = 10
const IDLE_GROWTH_PX = 5
const DEFAULT_IDLE_DELAY_MS = 900
const OVERFLOW_TOLERANCE_PX = 1

export type TickMetric = {
  /** 0..1 归一化高斯波浪强度（靠近当前滚动进度或悬停位置的刻度趋近 1） */
  intensity: number
  /** 桌面端目标刻度长度（px），静止 6→11px，活跃 6→16px */
  widthPx: number
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function normalizeTickCount(tickCount?: number): number {
  if (typeof tickCount !== 'number' || !Number.isFinite(tickCount)) {
    return DEFAULT_TICK_COUNT
  }
  return Math.round(Math.min(MAX_TICK_COUNT, Math.max(MIN_TICK_COUNT, tickCount)))
}

/**
 * 计算单条横杠刻度的高斯波浪强度与目标长度（纯函数，便于单测）。
 * 距离当前进度 0–2 格内的 3–5 条横杠呈平滑钟形波浪伸长并提亮。
 */
export function computeTickMetrics(
  index: number,
  tickCount: number,
  progress: number,
  active: boolean,
  hoverProgress: number | null = null,
): TickMetric {
  const count = Math.max(1, tickCount)
  const clampedProgress = clamp01(progress)
  const denom = 2 * GAUSSIAN_SIGMA * GAUSSIAN_SIGMA

  const scrollPos = count <= 1 ? 0 : clampedProgress * (count - 1)
  const scrollDist = index - scrollPos
  const scrollWave = Math.exp(-(scrollDist * scrollDist) / denom)

  let hoverWave = 0
  if (hoverProgress !== null) {
    const hoverPos = count <= 1 ? 0 : clamp01(hoverProgress) * (count - 1)
    const hoverDist = index - hoverPos
    hoverWave = 0.65 * Math.exp(-(hoverDist * hoverDist) / denom)
  }

  const raw = Math.max(scrollWave, hoverWave)
  const intensity = raw < 0.04 ? 0 : raw
  const growth = active ? ACTIVE_GROWTH_PX : IDLE_GROWTH_PX
  const widthPx = Number((BASE_TICK_WIDTH_PX + intensity * growth).toFixed(2))

  return { intensity, widthPx }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function scrollElementTo(el: HTMLElement, targetTop: number, smooth: boolean) {
  const clamped = Math.max(0, Math.min(Math.max(0, el.scrollHeight - el.clientHeight), targetTop))
  if (smooth && !prefersReducedMotion() && typeof el.scrollTo === 'function') {
    el.scrollTo({ top: clamped, behavior: 'smooth' })
  } else {
    el.scrollTop = clamped
  }
}

export type TickScrollbarProps = {
  /** 被追踪的原生滚动容器 ref */
  scrollContainerRef: RefObject<HTMLElement | null>
  /** 横杠刻度数量（16–28，默认 21） */
  tickCount?: number
  /** 关联的滚动容器 id（用于 aria-controls） */
  controlsId?: string
  /** 无障碍标签 */
  label?: string
  /** 停止滚动后退隐到柔和静止态的延迟（ms） */
  idleDelayMs?: number
  className?: string
}

/**
 * 现代极简「一条条横杠」刻度式滚动条（零外部重依赖）。
 * - 紧贴容器右侧边缘，仅在内容纵向溢出（scrollHeight > clientHeight）时渲染；
 * - 滚动或悬停时当前进度附近 3–5 条横杠呈高斯波浪伸长（6px → 16px）并提亮；
 * - 支持直接点击平滑定位、按住拖动 1:1 跟手滚动与键盘方向键导航。
 */
export function TickScrollbar({
  scrollContainerRef,
  tickCount,
  controlsId,
  label = '滚动刻度',
  idleDelayMs = DEFAULT_IDLE_DELAY_MS,
  className,
}: TickScrollbarProps) {
  const count = normalizeTickCount(tickCount)
  const trackRef = useRef<HTMLDivElement>(null)
  const idleTimerRef = useRef<number | null>(null)
  const measureRafRef = useRef<number | null>(null)
  const dragRef = useRef<{
    active: boolean
    pointerId: number
    startY: number
    moved: boolean
  }>({ active: false, pointerId: -1, startY: 0, moved: false })

  const [overflowing, setOverflowing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [scrolling, setScrolling] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [hoverProgress, setHoverProgress] = useState<number | null>(null)

  const measure = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) {
      setOverflowing(false)
      setProgress(0)
      return
    }
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    const nextOverflow = maxScroll > OVERFLOW_TOLERANCE_PX
    setOverflowing(nextOverflow)
    const nextProgress = nextOverflow ? clamp01(el.scrollTop / maxScroll) : 0
    setProgress((prev) => (Math.abs(prev - nextProgress) > 0.0005 ? nextProgress : prev))
  }, [scrollContainerRef])

  const scheduleMeasure = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      measure()
      return
    }
    if (measureRafRef.current !== null) return
    measureRafRef.current = window.requestAnimationFrame(() => {
      measureRafRef.current = null
      measure()
    })
  }, [measure])

  const bumpScrolling = useCallback(() => {
    setScrolling(true)
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current)
    }
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null
      setScrolling(false)
    }, idleDelayMs)
  }, [idleDelayMs])

  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return

    measure()

    const onScroll = () => {
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
      const nextOverflow = maxScroll > OVERFLOW_TOLERANCE_PX
      setOverflowing(nextOverflow)
      if (nextOverflow) {
        const nextProgress = clamp01(el.scrollTop / maxScroll)
        setProgress((prev) => (Math.abs(prev - nextProgress) > 0.0005 ? nextProgress : prev))
        bumpScrolling()
      }
    }

    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', scheduleMeasure, { passive: true })

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleMeasure)
      resizeObserver.observe(el)
      if (el.firstElementChild) {
        resizeObserver.observe(el.firstElementChild)
      }
    }

    let mutationObserver: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        if (resizeObserver && el.firstElementChild) {
          resizeObserver.observe(el.firstElementChild)
        }
        scheduleMeasure()
      })
      mutationObserver.observe(el, { childList: true, subtree: true })
    }

    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', scheduleMeasure)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current)
        idleTimerRef.current = null
      }
      if (measureRafRef.current !== null) {
        window.cancelAnimationFrame(measureRafRef.current)
        measureRafRef.current = null
      }
    }
  }, [bumpScrolling, measure, scheduleMeasure, scrollContainerRef])

  const ratioFromClientY = useCallback(
    (clientY: number) => {
      const track = trackRef.current
      if (!track) return progress
      const rect = track.getBoundingClientRect()
      if (rect.height <= 0) return progress
      return clamp01((clientY - rect.top) / rect.height)
    },
    [progress],
  )

  const handlePointerEnter = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      setHovered(true)
      setHoverProgress(ratioFromClientY(event.clientY))
    },
    [ratioFromClientY],
  )

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // 合成事件或无原生 pointerId 时跳过 capture
      }
      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        startY: event.clientY,
        moved: false,
      }
      setDragging(true)
      setHoverProgress(ratioFromClientY(event.clientY))
    },
    [ratioFromClientY],
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const ratio = ratioFromClientY(event.clientY)
      if (dragRef.current.active) {
        if (Math.abs(event.clientY - dragRef.current.startY) > 2) {
          dragRef.current.moved = true
        }
        const el = scrollContainerRef.current
        if (el) {
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
          scrollElementTo(el, ratio * maxScroll, false)
        }
        setProgress(ratio)
        setHoverProgress(ratio)
        return
      }
      if (hovered) {
        setHoverProgress(ratio)
      }
    },
    [hovered, ratioFromClientY, scrollContainerRef],
  )

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, commitClick: boolean) => {
      if (!dragRef.current.active) return
      const wasMoved = dragRef.current.moved
      const pointerId = dragRef.current.pointerId
      dragRef.current.active = false
      dragRef.current.moved = false
      dragRef.current.pointerId = -1
      try {
        if (event.currentTarget.hasPointerCapture?.(pointerId)) {
          event.currentTarget.releasePointerCapture(pointerId)
        }
      } catch {
        // 忽略释放失败
      }
      setDragging(false)
      if (commitClick && !wasMoved) {
        const ratio = ratioFromClientY(event.clientY)
        const el = scrollContainerRef.current
        if (el) {
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
          scrollElementTo(el, ratio * maxScroll, true)
        }
        setProgress(ratio)
        bumpScrolling()
      }
    },
    [bumpScrolling, ratioFromClientY, scrollContainerRef],
  )

  const handlePointerLeave = useCallback(() => {
    setHovered(false)
    if (!dragRef.current.active) {
      setHoverProgress(null)
    }
  }, [])

  const handleLostPointerCapture = useCallback(() => {
    dragRef.current.active = false
    dragRef.current.moved = false
    dragRef.current.pointerId = -1
    setDragging(false)
  }, [])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const el = scrollContainerRef.current
      if (!el) return
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
      if (maxScroll <= OVERFLOW_TOLERANCE_PX) return

      const step = Math.max(48, Math.round(el.clientHeight * 0.12))
      const pageStep = Math.max(120, Math.round(el.clientHeight * 0.85))
      let target: number | null = null

      if (event.key === 'ArrowDown') target = el.scrollTop + step
      else if (event.key === 'ArrowUp') target = el.scrollTop - step
      else if (event.key === 'PageDown') target = el.scrollTop + pageStep
      else if (event.key === 'PageUp') target = el.scrollTop - pageStep
      else if (event.key === 'Home') target = 0
      else if (event.key === 'End') target = maxScroll

      if (target === null) return
      event.preventDefault()
      const clamped = Math.max(0, Math.min(maxScroll, target))
      scrollElementTo(el, clamped, true)
      setProgress(clamp01(clamped / maxScroll))
      bumpScrolling()
    },
    [bumpScrolling, scrollContainerRef],
  )

  if (!overflowing) return null

  const active = scrolling || hovered || dragging
  const percent = Math.round(progress * 100)

  return (
    <div
      ref={trackRef}
      role="scrollbar"
      aria-label={label}
      aria-orientation="vertical"
      aria-controls={controlsId}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      tabIndex={-1}
      data-slot="tick-scrollbar"
      data-active={active ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      onPointerEnter={handlePointerEnter}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, true)}
      onPointerCancel={(e) => finishDrag(e, false)}
      onLostPointerCapture={handleLostPointerCapture}
      onPointerLeave={handlePointerLeave}
      onKeyDown={handleKeyDown}
      className={cn('tick-scrollbar', className)}
    >
      {Array.from({ length: count }, (_, index) => {
        const { intensity, widthPx } = computeTickMetrics(
          index,
          count,
          progress,
          active,
          hovered && !dragging ? hoverProgress : null,
        )
        const tickStyle = { '--tick-level': intensity.toFixed(3) } as CSSProperties
        return (
          <span
            key={index}
            aria-hidden
            data-slot="tick-scrollbar-mark"
            data-peak={intensity >= 0.7 ? 'true' : 'false'}
            data-width-px={widthPx}
            style={tickStyle}
            className="tick-scrollbar-mark"
          />
        )
      })}
    </div>
  )
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return
  if (typeof ref === 'function') {
    ref(value)
  } else {
    ref.current = value
  }
}

export type TickScrollAreaProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  children: ReactNode
  /** 内部滚动视口类名（如 padding） */
  viewportClassName?: string
  /** 内部滚动视口 id */
  viewportId?: string
  /** 外部访问内部滚动容器的 ref */
  viewportRef?: Ref<HTMLDivElement>
  /** 横杠刻度数量（默认 21） */
  tickCount?: number
  /** 刻度条无障碍标签 */
  label?: string
  /** 刻度条附加类名 */
  scrollbarClassName?: string
}

/**
 * 带「一条条横杠」刻度式滚动条的通用滚动容器。
 * 隐藏原生系统滚动条同时保留 100% 原生滚轮/触控板/键盘滚动体验。
 */
export function TickScrollArea({
  children,
  className,
  viewportClassName,
  viewportId,
  viewportRef,
  tickCount,
  label,
  scrollbarClassName,
  ...rest
}: TickScrollAreaProps) {
  const innerRef = useRef<HTMLDivElement>(null)

  const setViewportNode = useCallback(
    (node: HTMLDivElement | null) => {
      innerRef.current = node
      assignRef(viewportRef, node)
    },
    [viewportRef],
  )

  return (
    <div
      data-slot="tick-scroll-area"
      className={cn('relative flex min-h-0 flex-col overflow-hidden', className)}
      {...rest}
    >
      <div
        id={viewportId}
        ref={setViewportNode}
        data-slot="tick-scroll-viewport"
        className={cn(
          'tick-scroll-native-hidden min-h-0 flex-1 overflow-x-hidden overflow-y-auto',
          viewportClassName,
        )}
      >
        {children}
      </div>
      <TickScrollbar
        scrollContainerRef={innerRef}
        controlsId={viewportId}
        tickCount={tickCount}
        label={label}
        className={scrollbarClassName}
      />
    </div>
  )
}
