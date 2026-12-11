'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import type { Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeViewport'

import {
  FREE_EXPLORE_THRESHOLD,
  LIGHTING_ZONE_THRESHOLD,
  mapScrollToEngineProgress,
  resolveHeroMorphLayer,
  resolveHeroMorphStage,
} from './stage-data'
import { AUTOMATION_3D_READY_THRESHOLD } from './use-stage-automation'
import type { HomeDemoId } from './villa-stage-data'

const MAX_FORWARD_RATE = 0.105
const MAX_BACKWARD_RATE = 0.24
const PACEMAKER_DAMPING = 4.2
const FAST_SETTLE_RATE = 1.55
const FAST_SETTLE_DAMPING = 10.0
const AUTOPLAY_SCROLL_SYNC_INTERVAL_MS = 64
const AUTOPLAY_SCROLL_SYNC_MIN_DELTA_PX = 40
const MANUAL_SCROLL_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'PageDown',
  'PageUp',
  'Home',
  'End',
  ' ',
])

export function measureTrackSpan(trackEl: HTMLDivElement | null): number {
  if (typeof window === 'undefined') return 1
  const trackSpan =
    trackEl && trackEl.offsetHeight > window.innerHeight
      ? trackEl.offsetHeight - window.innerHeight
      : Math.max(1, window.innerHeight * 9.8)
  const docMaxScroll = document.documentElement.scrollHeight - window.innerHeight
  return Math.max(1, Math.floor(docMaxScroll > 0 ? Math.min(trackSpan, docMaxScroll) : trackSpan))
}

export function useHeroPacemaker({
  demo,
  isVilla,
  reducedMotion,
  visualProgressRef,
  twinHostRef,
  rootElRef,
  trackRef,
  progressPctRef,
  progressLineRef,
  flushAutomation,
  onResetBeforeReplay,
  onVillaAutoPlayComplete,
}: {
  demo: HomeDemoId
  isVilla: boolean
  reducedMotion: boolean
  visualProgressRef: RefObject<number>
  twinHostRef: RefObject<Twin3dIframeHandle | null>
  rootElRef: RefObject<HTMLDivElement | null>
  trackRef: RefObject<HTMLDivElement | null>
  progressPctRef: RefObject<HTMLSpanElement | null>
  progressLineRef: RefObject<HTMLSpanElement | null>
  flushAutomation: () => void
  onResetBeforeReplay: (isVillaNow: boolean) => void
  onVillaAutoPlayComplete: () => void
}) {
  const [visualProgress, setVisualProgress] = useState(isVilla ? 1 : 0)
  const [isAutoPlaying, setIsAutoPlaying] = useState(false)
  const [villaAutoPlayCompleted, setVillaAutoPlayCompleted] = useState(false)

  const isVillaRef = useRef(isVilla)
  isVillaRef.current = isVilla
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion
  const onVillaCompleteRef = useRef(onVillaAutoPlayComplete)
  onVillaCompleteRef.current = onVillaAutoPlayComplete
  const onResetBeforeReplayRef = useRef(onResetBeforeReplay)
  onResetBeforeReplayRef.current = onResetBeforeReplay

  const scrollTargetRef = useRef(isVilla ? 1 : 0)
  const lastUiVisualRef = useRef(isVilla ? 1 : 0)
  const lastDispatchedProgressRef = useRef(-1)
  const fastSettleTo3dRef = useRef(false)
  const isAutoPlayingRef = useRef(false)
  const pacemakerRafRef = useRef(0)
  const pacemakerLastMsRef = useRef(0)
  const prevProgrammaticScrollYRef = useRef<number | null>(null)
  const lastProgrammaticScrollYRef = useRef<number | null>(null)
  const lastScrollSyncMsRef = useRef(0)
  const autoPlayStartedAtRef = useRef(0)
  const lastProgressPctRef = useRef(isVilla ? 100 : 0)
  const lastVisualAttrRef = useRef(isVilla ? '1.000' : '0.000')
  const lastEngineAttrRef = useRef(isVilla ? '1.000' : '0.000')
  const trackSpanRef = useRef(0)

  const refreshTrackSpan = useCallback(() => {
    const next = measureTrackSpan(trackRef.current)
    trackSpanRef.current = next
    return next
  }, [trackRef])

  const getTrackSpan = useCallback(
    () => (trackSpanRef.current > 0 ? trackSpanRef.current : refreshTrackSpan()),
    [refreshTrackSpan],
  )

  // Observe layout size changes outside the 60fps RAF loop to prevent layout thrashing.
  useEffect(() => {
    refreshTrackSpan()
    if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(refreshTrackSpan)
    if (trackRef.current) observer.observe(trackRef.current)
    if (document.documentElement) observer.observe(document.documentElement)
    return () => observer.disconnect()
  }, [demo, refreshTrackSpan, trackRef])

  const syncProgressDom = useCallback(
    (progress: number, engineP: number, syncRootAttrs: boolean, forcePct = false) => {
      const pct = Math.round(progress * 100)
      const pctChanged = pct !== lastProgressPctRef.current
      if (progressPctRef.current && (forcePct || pctChanged)) {
        lastProgressPctRef.current = pct
        progressPctRef.current.textContent = `${pct}%`
        if (progressLineRef.current) {
          progressLineRef.current.style.transform = `scaleX(${pct / 100})`
        }
      }
      if (rootElRef.current && (syncRootAttrs || pctChanged)) {
        const visualAttr = progress.toFixed(3)
        const engineAttr = engineP.toFixed(3)
        if (lastVisualAttrRef.current !== visualAttr || lastEngineAttrRef.current !== engineAttr) {
          lastVisualAttrRef.current = visualAttr
          lastEngineAttrRef.current = engineAttr
          rootElRef.current.setAttribute('data-visual-progress', visualAttr)
          rootElRef.current.setAttribute('data-engine-progress', engineAttr)
        }
      }
    },
    [progressLineRef, progressPctRef, rootElRef],
  )

  const pushHeroProgress = useCallback(
    (nextP: number, force = false) => {
      const clamped = Math.max(0, Math.min(1, nextP))
      const engineP = mapScrollToEngineProgress(clamped)
      visualProgressRef.current = clamped

      const prevUi = lastUiVisualRef.current
      const crossed =
        clamped >= FREE_EXPLORE_THRESHOLD !== prevUi >= FREE_EXPLORE_THRESHOLD ||
        clamped >= AUTOMATION_3D_READY_THRESHOLD !== prevUi >= AUTOMATION_3D_READY_THRESHOLD ||
        resolveHeroMorphStage(clamped).id !== resolveHeroMorphStage(prevUi).id ||
        resolveHeroMorphLayer(clamped).id !== resolveHeroMorphLayer(prevUi).id ||
        clamped >= LIGHTING_ZONE_THRESHOLD !== prevUi >= LIGHTING_ZONE_THRESHOLD ||
        (clamped === 0 && prevUi !== 0) ||
        (clamped === 1 && prevUi !== 1)

      syncProgressDom(clamped, engineP, force || crossed, force)

      if (
        twinHostRef.current?.isReady() &&
        (force || Math.abs(lastDispatchedProgressRef.current - engineP) >= 0.00025)
      ) {
        lastDispatchedProgressRef.current = engineP
        twinHostRef.current.setHeroProgress(engineP)
      }

      if (clamped >= AUTOMATION_3D_READY_THRESHOLD) flushAutomation()
      if (force || crossed) {
        lastUiVisualRef.current = clamped
        setVisualProgress(clamped)
      }
    },
    [flushAutomation, syncProgressDom, twinHostRef, visualProgressRef],
  )

  const cancelRaf = useCallback(() => {
    if (pacemakerRafRef.current) {
      window.cancelAnimationFrame(pacemakerRafRef.current)
      pacemakerRafRef.current = 0
    }
  }, [])

  const ensurePacemakerRunning = useCallback(() => {
    if (typeof window === 'undefined' || pacemakerRafRef.current) return
    pacemakerLastMsRef.current = performance.now()

    const tick = (now: number) => {
      pacemakerRafRef.current = 0
      const dt = Math.min(0.15, Math.max(0.001, (now - pacemakerLastMsRef.current) / 1000))
      pacemakerLastMsRef.current = now

      if (isAutoPlayingRef.current) {
        const nextTarget = Math.min(1, scrollTargetRef.current + MAX_FORWARD_RATE * dt)
        scrollTargetRef.current = nextTarget
        if (!isVillaRef.current) {
          const targetScrollY = Math.round(nextTarget * getTrackSpan())
          const lastSyncedY = lastProgrammaticScrollYRef.current
          if (
            targetScrollY !== lastSyncedY &&
            (lastSyncedY === null ||
              now - lastScrollSyncMsRef.current >= AUTOPLAY_SCROLL_SYNC_INTERVAL_MS ||
              Math.abs(targetScrollY - lastSyncedY) >= AUTOPLAY_SCROLL_SYNC_MIN_DELTA_PX)
          ) {
            prevProgrammaticScrollYRef.current = lastSyncedY ?? targetScrollY
            lastProgrammaticScrollYRef.current = targetScrollY
            lastScrollSyncMsRef.current = now
            window.scrollTo({ top: targetScrollY, behavior: 'auto' })
          }
        }
      }

      const cur = visualProgressRef.current
      const target = scrollTargetRef.current
      const diff = target - cur
      let next = cur

      if (reducedMotionRef.current || Math.abs(diff) < 0.00025) {
        next = target
        fastSettleTo3dRef.current = false
      } else {
        const fast = fastSettleTo3dRef.current && diff > 0
        const rawStep =
          diff * (1 - Math.exp(-(fast ? FAST_SETTLE_DAMPING : PACEMAKER_DAMPING) * dt))
        const maxRate = fast ? FAST_SETTLE_RATE : diff > 0 ? MAX_FORWARD_RATE : MAX_BACKWARD_RATE
        const clampedStep = Math.sign(rawStep) * Math.min(Math.abs(rawStep), maxRate * dt)
        next = Math.max(0, Math.min(1, cur + clampedStep))
        if (Math.abs(target - next) < 0.0005) fastSettleTo3dRef.current = false
      }

      pushHeroProgress(next)

      if (isAutoPlayingRef.current && next >= 0.999 && target >= 0.999) {
        if (!isVillaRef.current) {
          const finalScrollY = Math.round(getTrackSpan())
          prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? finalScrollY
          lastProgrammaticScrollYRef.current = finalScrollY
          window.scrollTo({ top: finalScrollY, behavior: 'auto' })
        }
        pushHeroProgress(1, true)
        isAutoPlayingRef.current = false
        setIsAutoPlaying(false)
        if (isVillaRef.current) {
          setVillaAutoPlayCompleted(true)
          onVillaCompleteRef.current()
        }
        return
      }

      if (isAutoPlayingRef.current || Math.abs(scrollTargetRef.current - next) >= 0.00025) {
        pacemakerRafRef.current = window.requestAnimationFrame(tick)
      }
    }

    pacemakerRafRef.current = window.requestAnimationFrame(tick)
  }, [getTrackSpan, pushHeroProgress, visualProgressRef])

  const stopAutoPlay = useCallback(() => {
    if (!isAutoPlayingRef.current) return
    isAutoPlayingRef.current = false
    const curProgress = visualProgressRef.current
    syncProgressDom(curProgress, mapScrollToEngineProgress(curProgress), true, true)
    if (isVillaRef.current) {
      scrollTargetRef.current = curProgress
      cancelRaf()
      lastUiVisualRef.current = curProgress
      setVisualProgress(curProgress)
    }
    prevProgrammaticScrollYRef.current = null
    lastProgrammaticScrollYRef.current = null
    setIsAutoPlaying(false)
  }, [cancelRaf, syncProgressDom, visualProgressRef])

  useEffect(() => cancelRaf, [cancelRaf])

  useEffect(() => {
    if (isVilla) return undefined
    const syncScrollTarget = () => {
      const span = getTrackSpan()
      const currentScrollY = window.scrollY
      if (isAutoPlayingRef.current) {
        const expectedY = lastProgrammaticScrollYRef.current
        const prevY = prevProgrammaticScrollYRef.current
        const nearExpected = expectedY !== null && Math.abs(currentScrollY - expectedY) <= 64
        const withinRecentStep =
          expectedY !== null &&
          prevY !== null &&
          currentScrollY >= Math.min(prevY, expectedY) - 64 &&
          currentScrollY <= Math.max(prevY, expectedY) + 64
        if (
          nearExpected ||
          withinRecentStep ||
          performance.now() - autoPlayStartedAtRef.current <= 180
        ) {
          return
        }
        stopAutoPlay()
      }
      scrollTargetRef.current = Math.max(0, Math.min(1, currentScrollY / span))
      ensurePacemakerRunning()
    }

    const onManualInput = () => {
      fastSettleTo3dRef.current = false
      if (isAutoPlayingRef.current) stopAutoPlay()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (MANUAL_SCROLL_KEYS.has(e.key)) onManualInput()
    }
    const onResize = () => {
      refreshTrackSpan()
      syncScrollTarget()
    }

    const initialP = Math.max(0, Math.min(1, window.scrollY / refreshTrackSpan()))
    scrollTargetRef.current = initialP
    pushHeroProgress(initialP, true)

    window.addEventListener('scroll', syncScrollTarget, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('wheel', onManualInput, { passive: true })
    window.addEventListener('touchstart', onManualInput, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      cancelRaf()
      window.removeEventListener('scroll', syncScrollTarget)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('wheel', onManualInput)
      window.removeEventListener('touchstart', onManualInput)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [
    cancelRaf,
    ensurePacemakerRunning,
    getTrackSpan,
    isVilla,
    pushHeroProgress,
    refreshTrackSpan,
    stopAutoPlay,
  ])

  const scrollToProgress = useCallback(
    (targetProgress: number, options?: { fastSettle?: boolean }) => {
      if (typeof window === 'undefined') return
      stopAutoPlay()
      fastSettleTo3dRef.current = Boolean(options?.fastSettle)
      const clamped = Math.max(0, Math.min(1, targetProgress))
      scrollTargetRef.current = clamped
      if (!isVillaRef.current) {
        const targetScrollY = Math.round(clamped * getTrackSpan())
        prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? targetScrollY
        lastProgrammaticScrollYRef.current = targetScrollY
        window.scrollTo({ top: targetScrollY, behavior: 'auto' })
      }
      ensurePacemakerRunning()
    },
    [ensurePacemakerRunning, getTrackSpan, stopAutoPlay],
  )

  const handleToggleAutoPlay = useCallback(() => {
    if (typeof window === 'undefined') return
    if (isAutoPlayingRef.current) {
      stopAutoPlay()
      return
    }
    autoPlayStartedAtRef.current = performance.now()
    lastScrollSyncMsRef.current = autoPlayStartedAtRef.current
    if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD) {
      onResetBeforeReplayRef.current(isVillaRef.current)
      scrollTargetRef.current = 0
      if (!isVillaRef.current) {
        prevProgrammaticScrollYRef.current = 0
        lastProgrammaticScrollYRef.current = 0
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
      pushHeroProgress(0, true)
    } else {
      scrollTargetRef.current = visualProgressRef.current
      if (!isVillaRef.current) {
        const startY = Math.round(window.scrollY)
        prevProgrammaticScrollYRef.current = startY
        lastProgrammaticScrollYRef.current = startY
      }
    }
    isAutoPlayingRef.current = true
    setIsAutoPlaying(true)
    ensurePacemakerRunning()
  }, [ensurePacemakerRunning, pushHeroProgress, stopAutoPlay, visualProgressRef])

  const handleHeroWheel = useCallback(
    (deltaY: number) => {
      if (typeof window === 'undefined' || visualProgressRef.current >= FREE_EXPLORE_THRESHOLD)
        return
      stopAutoPlay()
      window.scrollBy({ top: deltaY, behavior: 'auto' })
    },
    [stopAutoPlay, visualProgressRef],
  )

  const resetForDemo = useCallback(
    (nextVilla: boolean) => {
      stopAutoPlay()
      cancelRaf()
      setVillaAutoPlayCompleted(false)
      lastDispatchedProgressRef.current = -1
      const progress = nextVilla ? 1 : 0
      lastUiVisualRef.current = progress
      visualProgressRef.current = progress
      scrollTargetRef.current = progress
      lastProgressPctRef.current = -1
      lastVisualAttrRef.current = ''
      lastEngineAttrRef.current = ''
      lastScrollSyncMsRef.current = 0
      setVisualProgress(progress)
      window.scrollTo({ top: 0, behavior: 'auto' })
    },
    [cancelRaf, stopAutoPlay, visualProgressRef],
  )

  const dispatchCurrentProgress = useCallback(() => {
    const engineP = mapScrollToEngineProgress(visualProgressRef.current)
    lastDispatchedProgressRef.current = engineP
    twinHostRef.current?.setHeroProgress(engineP)
  }, [twinHostRef, visualProgressRef])

  return {
    visualProgress,
    isAutoPlaying,
    villaAutoPlayCompleted,
    stopAutoPlay,
    scrollToProgress,
    handleToggleAutoPlay,
    handleHeroWheel,
    resetForDemo,
    dispatchCurrentProgress,
  }
}
