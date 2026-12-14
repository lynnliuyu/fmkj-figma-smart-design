'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export const HOME_AMBIENT_AUDIO_SRC = '/audio/home-ambient.mp3'
export const HOME_AMBIENT_MUTED_STORAGE_KEY = 'eevee_home_ambient_muted'
export const HOME_AMBIENT_TARGET_VOLUME = 0.26
export const HOME_AMBIENT_UNLOCK_FADE_MS = 1800
export const HOME_AMBIENT_TOGGLE_FADE_MS = 350

export interface HomeAmbientAudioState {
  /** 用户是否已主动静音（与 localStorage 同步持久化） */
  muted: boolean
  /** 音频当前是否正在实际播放中 */
  playing: boolean
  /** 一键柔和切换静音 / 播放状态 */
  toggle: () => void
  /** 供同源 3D iframe 首次交互唤醒因浏览器 Autoplay 策略挂起的背景音乐 */
  notifyUserInteraction: () => void
}

export interface UseHomeAmbientAudioOptions {
  src?: string
  targetVolume?: number
  unlockFadeMs?: number
  toggleFadeMs?: number
  storageKey?: string
  /** 首屏未就绪时延后自动播放与音频拉取（用户主动交互或点击开关仍可立即唤醒） */
  deferAutoplay?: boolean
  /** 可选自定义音频工厂，便于单测注入可控模拟 Audio */
  createAudio?: (src: string) => HTMLAudioElement
}

function readStoredMuted(storageKey: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const raw = window.localStorage.getItem(storageKey)
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

function writeStoredMuted(storageKey: string, muted: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, muted ? '1' : '0')
  } catch {
    // 无痕模式或禁用存储时静默降级
  }
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function isToggleButtonEvent(event: Event): boolean {
  const target = event.target
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false
  return Boolean(target.closest('[data-ambient-audio-toggle="true"]'))
}

/**
 * 首页高定极简建筑氛围背景音乐钩子（Issue #626）：
 * - 首屏不阻塞加载：Audio 元素按需创建（`preload="none"`），卸载时彻底释放；
 * - 记忆用户偏好（`localStorage` 默认未静音），静音态零拉取音频资源；
 * - 优雅适配浏览器 Autoplay Policy：未静音时先轻尝试播放；若被拦截则静默监听首次真实交互
 *   （`pointerdown` / `keydown` 或 3D iframe 交互）并在触发时以 ~1.8s 丝滑淡入至克制音量（0.26）；
 * - 手动切换以 ~0.35s 柔和淡入/淡出；
 * - 切出标签页（`visibilitychange`）或卸载离开首页自动淡出暂停，切回且未静音时平滑恢复。
 */
export function useHomeAmbientAudio(
  options: UseHomeAmbientAudioOptions = {},
): HomeAmbientAudioState {
  const {
    src = HOME_AMBIENT_AUDIO_SRC,
    targetVolume = HOME_AMBIENT_TARGET_VOLUME,
    unlockFadeMs = HOME_AMBIENT_UNLOCK_FADE_MS,
    toggleFadeMs = HOME_AMBIENT_TOGGLE_FADE_MS,
    storageKey = HOME_AMBIENT_MUTED_STORAGE_KEY,
    deferAutoplay = false,
    createAudio,
  } = options

  const [muted, setMuted] = useState(false)
  const [playing, setPlaying] = useState(false)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const mutedRef = useRef(false)
  const playingRef = useRef(false)
  const pausedByVisibilityRef = useRef(false)
  const awaitingGestureRef = useRef(false)
  const disposedRef = useRef(false)
  const fadeCancelRef = useRef<(() => void) | null>(null)
  const gestureCleanupRef = useRef<(() => void) | null>(null)
  const attachGestureRef = useRef<() => void>(() => {})
  const createAudioRef = useRef(createAudio)
  createAudioRef.current = createAudio

  const cancelFade = useCallback(() => {
    fadeCancelRef.current?.()
    fadeCancelRef.current = null
  }, [])

  const removeGestureListeners = useCallback(() => {
    gestureCleanupRef.current?.()
    gestureCleanupRef.current = null
    awaitingGestureRef.current = false
  }, [])

  const ensureAudio = useCallback((): HTMLAudioElement | null => {
    if (audioRef.current) return audioRef.current
    if (typeof window === 'undefined') return null
    const factory = createAudioRef.current
    const audio = factory ? factory(src) : typeof Audio !== 'undefined' ? new Audio(src) : null
    if (!audio) return null
    audio.loop = true
    audio.preload = 'none'
    audio.volume = 0
    audioRef.current = audio
    return audio
  }, [src])

  const fadeVolume = useCallback(
    (audio: HTMLAudioElement, toVolume: number, durationMs: number, onComplete?: () => void) => {
      cancelFade()
      const from = clampVolume(audio.volume)
      const to = clampVolume(toVolume)

      if (durationMs <= 0 || Math.abs(to - from) < 0.001) {
        audio.volume = to
        onComplete?.()
        return
      }

      const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
      let cancelled = false
      let rafId: number | null = null
      let timerId: number | null = null

      const finish = () => {
        if (cancelled) return
        cancelled = true
        fadeCancelRef.current = null
        audio.volume = to
        onComplete?.()
      }

      const step = () => {
        if (cancelled || disposedRef.current) return
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const progress = Math.max(0, Math.min(1, (now - startMs) / durationMs))
        // 柔和正弦缓动曲线，消除突变感
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress)
        audio.volume = clampVolume(from + (to - from) * eased)
        if (progress >= 1) {
          finish()
          return
        }
        // 切后台时浏览器会冻结 rAF，自动切回定时步进确保后台必能淡出并暂停
        if (typeof document !== 'undefined' && document.hidden) {
          timerId = window.setTimeout(step, 24)
        } else if (typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(step)
        } else {
          timerId = window.setTimeout(step, 16)
        }
      }

      fadeCancelRef.current = () => {
        cancelled = true
        if (rafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(rafId)
        }
        if (timerId !== null) {
          window.clearTimeout(timerId)
        }
      }

      if (typeof document !== 'undefined' && document.hidden) {
        timerId = window.setTimeout(step, 24)
      } else if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(step)
      } else {
        timerId = window.setTimeout(step, 16)
      }
    },
    [cancelFade],
  )

  const pauseWithFade = useCallback(
    (durationMs: number, markHiddenPause: boolean) => {
      const audio = audioRef.current
      playingRef.current = false
      setPlaying(false)
      if (!audio) return
      if (markHiddenPause) pausedByVisibilityRef.current = true
      if (audio.paused) {
        cancelFade()
        audio.volume = 0
        return
      }
      fadeVolume(audio, 0, durationMs, () => {
        try {
          audio.pause()
        } catch {
          // 忽略极端宿主环境 pause 异常
        }
      })
    },
    [cancelFade, fadeVolume],
  )

  const attemptPlay = useCallback(
    (fadeMs: number, attachFallbackOnBlock: boolean) => {
      if (disposedRef.current || mutedRef.current) return
      if (typeof document !== 'undefined' && document.hidden) {
        pausedByVisibilityRef.current = true
        return
      }

      const audio = ensureAudio()
      if (!audio) return

      cancelFade()
      if (audio.paused) {
        audio.volume = 0
      }

      let playResult: Promise<void> | undefined
      try {
        playResult = audio.play()
      } catch {
        // 同步抛出视为被浏览器策略拦截
        if (attachFallbackOnBlock && !mutedRef.current) {
          attachGestureRef.current()
        }
        playingRef.current = false
        setPlaying(false)
        return
      }

      const onPlaybackStarted = () => {
        if (disposedRef.current) return
        if (mutedRef.current || (typeof document !== 'undefined' && document.hidden)) {
          try {
            audio.pause()
          } catch {
            // ignore
          }
          audio.volume = 0
          playingRef.current = false
          setPlaying(false)
          if (!mutedRef.current && typeof document !== 'undefined' && document.hidden) {
            pausedByVisibilityRef.current = true
          }
          return
        }
        pausedByVisibilityRef.current = false
        removeGestureListeners()
        playingRef.current = true
        setPlaying(true)
        fadeVolume(audio, targetVolume, fadeMs)
      }

      const onPlaybackBlocked = () => {
        if (disposedRef.current) return
        playingRef.current = false
        setPlaying(false)
        if (attachFallbackOnBlock && !mutedRef.current) {
          attachGestureRef.current()
        }
      }

      if (playResult && typeof playResult.then === 'function') {
        playResult.then(onPlaybackStarted, onPlaybackBlocked)
      } else {
        onPlaybackStarted()
      }
    },
    [cancelFade, ensureAudio, fadeVolume, removeGestureListeners, targetVolume],
  )

  const attachGestureListeners = useCallback(() => {
    if (typeof window === 'undefined' || gestureCleanupRef.current) return
    awaitingGestureRef.current = true

    const onGesture = (event: Event) => {
      if (disposedRef.current || mutedRef.current) {
        removeGestureListeners()
        return
      }
      if (isToggleButtonEvent(event)) return
      if (!awaitingGestureRef.current || playingRef.current) return
      attemptPlay(unlockFadeMs, true)
    }

    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true })
    window.addEventListener('keydown', onGesture, { capture: true, passive: true })

    gestureCleanupRef.current = () => {
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
    }
  }, [attemptPlay, removeGestureListeners, unlockFadeMs])

  attachGestureRef.current = attachGestureListeners

  const notifyUserInteraction = useCallback(() => {
    if (disposedRef.current || mutedRef.current) return
    if (playingRef.current || !awaitingGestureRef.current) return
    attemptPlay(unlockFadeMs, true)
  }, [attemptPlay, unlockFadeMs])

  const toggle = useCallback(() => {
    if (disposedRef.current) return
    if (playingRef.current) {
      mutedRef.current = true
      setMuted(true)
      pausedByVisibilityRef.current = false
      removeGestureListeners()
      writeStoredMuted(storageKey, true)
      pauseWithFade(toggleFadeMs, false)
      return
    }

    mutedRef.current = false
    setMuted(false)
    pausedByVisibilityRef.current = false
    removeGestureListeners()
    writeStoredMuted(storageKey, false)
    attemptPlay(toggleFadeMs, true)
  }, [attemptPlay, pauseWithFade, removeGestureListeners, storageKey, toggleFadeMs])

  useEffect(() => {
    disposedRef.current = false
    const storedMuted = readStoredMuted(storageKey)
    mutedRef.current = storedMuted
    setMuted(storedMuted)

    const onVisibilityChange = () => {
      if (disposedRef.current) return
      if (document.hidden) {
        if (playingRef.current) {
          pauseWithFade(toggleFadeMs, true)
        }
        return
      }
      if (!mutedRef.current && (pausedByVisibilityRef.current || awaitingGestureRef.current)) {
        const resumeMs = pausedByVisibilityRef.current ? toggleFadeMs : unlockFadeMs
        attemptPlay(resumeMs, true)
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    if (!storedMuted) {
      // 始终预先挂载低开销交互监听，用户首屏任意交互可即时唤醒
      attachGestureListeners()
    }

    return () => {
      disposedRef.current = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
      removeGestureListeners()
      cancelFade()
      const audio = audioRef.current
      if (audio) {
        try {
          audio.pause()
        } catch {
          // ignore
        }
        audio.volume = 0
        audioRef.current = null
      }
      playingRef.current = false
      pausedByVisibilityRef.current = false
    }
  }, [
    attachGestureListeners,
    attemptPlay,
    cancelFade,
    pauseWithFade,
    removeGestureListeners,
    storageKey,
    toggleFadeMs,
    unlockFadeMs,
  ])

  useEffect(() => {
    if (deferAutoplay || disposedRef.current || mutedRef.current || playingRef.current) return
    const bootTimer = window.setTimeout(() => {
      if (!disposedRef.current && !mutedRef.current && !playingRef.current) {
        attemptPlay(unlockFadeMs, true)
      }
    }, 0)
    return () => window.clearTimeout(bootTimer)
  }, [deferAutoplay, attemptPlay, unlockFadeMs])

  return {
    muted,
    playing,
    toggle,
    notifyUserInteraction,
  }
}
