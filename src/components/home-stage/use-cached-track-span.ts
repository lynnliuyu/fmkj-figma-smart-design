'use client'

import { type RefObject, useCallback, useEffect, useRef } from 'react'

/**
 * 计算 2D→3D 滚动演进轨道可滚动总高度（像素）。
 * 仅允许在挂载、窗口 resize 与 ResizeObserver 回调中读取 DOM 布局属性，
 * 严禁在 60fps requestAnimationFrame 回调中调用，彻底消除逐帧强制回流（Layout Thrashing）。
 */
export function measureTrackSpan(trackEl: HTMLDivElement | null): number {
  if (typeof window === 'undefined') return 1
  const trackSpan =
    trackEl && trackEl.offsetHeight > window.innerHeight
      ? trackEl.offsetHeight - window.innerHeight
      : Math.max(1, window.innerHeight * 9.8)
  const docMaxScroll = document.documentElement.scrollHeight - window.innerHeight
  if (docMaxScroll > 0) {
    return Math.max(1, Math.floor(Math.min(trackSpan, docMaxScroll)))
  }
  return Math.max(1, Math.floor(trackSpan))
}

export interface CachedTrackSpanHandle {
  /** 从 ref 缓存直接读取轨道跨度（零 DOM 布局读取，可供 RAF 与 scroll 监听安全调用） */
  getTrackSpan: () => number
  /** 主动刷新缓存（仅在挂载、demo 切换、resize 或 ResizeObserver 时触发） */
  refreshTrackSpan: () => number
}

export function useCachedTrackSpan(
  trackRef: RefObject<HTMLDivElement | null>,
  resetKey: string,
): CachedTrackSpanHandle {
  const trackSpanRef = useRef<number>(0)

  const refreshTrackSpan = useCallback((): number => {
    const next = measureTrackSpan(trackRef.current)
    trackSpanRef.current = next
    return next
  }, [trackRef])

  useEffect(() => {
    refreshTrackSpan()
    if (typeof window === 'undefined') return undefined

    const onResize = () => {
      refreshTrackSpan()
    }
    window.addEventListener('resize', onResize, { passive: true })

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        refreshTrackSpan()
      })
      if (trackRef.current) {
        observer.observe(trackRef.current)
      }
      if (document.documentElement) {
        observer.observe(document.documentElement)
      }
    }

    return () => {
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [refreshTrackSpan, trackRef, resetKey])

  const getTrackSpan = useCallback((): number => {
    if (trackSpanRef.current > 0) {
      return trackSpanRef.current
    }
    return refreshTrackSpan()
  }, [refreshTrackSpan])

  return { getTrackSpan, refreshTrackSpan }
}
