// @vitest-environment happy-dom
import * as fs from 'node:fs'
import * as path from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AmbientAudioButton } from './gallery-controls'
import {
  HOME_AMBIENT_AUDIO_SRC,
  HOME_AMBIENT_MUTED_STORAGE_KEY,
  HOME_AMBIENT_TARGET_VOLUME,
  HOME_AMBIENT_TOGGLE_FADE_MS,
  HOME_AMBIENT_UNLOCK_FADE_MS,
  useHomeAmbientAudio,
  type HomeAmbientAudioState,
  type UseHomeAmbientAudioOptions,
} from './use-home-ambient-audio'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface MockAudioHandle {
  element: HTMLAudioElement
  playMock: ReturnType<typeof vi.fn>
  pauseMock: ReturnType<typeof vi.fn>
  setRejectPlay: (reject: boolean) => void
  setSyncThrowPlay: (shouldThrow: boolean) => void
  volumeHistory: number[]
}

function createMockAudio(initialReject = false): MockAudioHandle {
  let rejectPlay = initialReject
  let syncThrowPlay = false
  let paused = true
  let volume = 0
  const volumeHistory: number[] = []

  const pauseMock = vi.fn(() => {
    paused = true
  })

  const playMock = vi.fn(() => {
    if (syncThrowPlay) {
      throw new Error('Sync play blocked')
    }
    if (rejectPlay) {
      return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'))
    }
    paused = false
    return Promise.resolve()
  })

  const element = {
    src: '',
    loop: false,
    preload: 'auto',
    get paused() {
      return paused
    },
    get volume() {
      return volume
    },
    set volume(next: number) {
      volume = next
      volumeHistory.push(next)
    },
    play: playMock,
    pause: pauseMock,
  } as unknown as HTMLAudioElement

  return {
    element,
    playMock,
    pauseMock,
    setRejectPlay(next) {
      rejectPlay = next
    },
    setSyncThrowPlay(next) {
      syncThrowPlay = next
    },
    volumeHistory,
  }
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  })
}

async function flushMicrotasks(rounds = 4) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve()
  }
}

describe('useHomeAmbientAudio & AmbientAudioButton (#626)', () => {
  let container: HTMLElement
  let root: Root
  let latestState: HomeAmbientAudioState | null = null
  const unhandledErrors: unknown[] = []
  const onUnhandled = (reason: unknown) => {
    unhandledErrors.push(reason)
  }

  function Harness({ options }: { options: UseHomeAmbientAudioOptions }) {
    const state = useHomeAmbientAudio(options)
    latestState = state
    return (
      <AmbientAudioButton playing={state.playing} muted={state.muted} onToggle={state.toggle} />
    )
  }

  beforeEach(() => {
    vi.useFakeTimers()
    unhandledErrors.length = 0
    process.on('unhandledRejection', onUnhandled)
    window.localStorage.clear()
    setDocumentHidden(false)
    container = document.createElement('section')
    document.body.append(container)
    root = createRoot(container)
    latestState = null
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    process.off('unhandledRejection', onUnhandled)
    window.localStorage.clear()
    setDocumentHidden(false)
    vi.useRealTimers()
    vi.restoreAllMocks()
    expect(unhandledErrors).toHaveLength(0)
  })

  it('keeps original public/audio/home-ambient.mp3 present and strictly <= 1.2 MB', () => {
    const filePath = path.resolve(process.cwd(), 'public/audio/home-ambient.mp3')
    expect(fs.existsSync(filePath)).toBe(true)
    const sizeBytes = fs.statSync(filePath).size
    expect(sizeBytes).toBeGreaterThan(100_000)
    expect(sizeBytes).toBeLessThanOrEqual(1.2 * 1024 * 1024)
  })

  it('unlocks silently on first pointerdown/keydown with ~1.8s fade-in when browser blocks autoplay (0 unhandled rejections)', async () => {
    const mock = createMockAudio(true)
    const createdSrcs: string[] = []

    await act(async () => {
      root.render(
        <Harness
          options={{
            createAudio: (src) => {
              createdSrcs.push(src)
              mock.element.src = src
              return mock.element
            },
          }}
        />,
      )
    })

    // 非阻塞首屏：同步挂载期尚未创建 Audio，异步 tick 后才触发
    expect(createdSrcs).toHaveLength(0)

    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })

    expect(createdSrcs).toEqual([HOME_AMBIENT_AUDIO_SRC])
    expect(mock.element.preload).toBe('none')
    expect(mock.element.loop).toBe(true)
    expect(mock.playMock).toHaveBeenCalledTimes(1)
    expect(latestState?.playing).toBe(false)
    expect(latestState?.muted).toBe(false)

    // 首次交互唤醒（浏览器放行 play）→ ~1.8s 平滑淡入至目标音量 0.26
    mock.setRejectPlay(false)
    await act(async () => {
      window.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await flushMicrotasks()
    })

    expect(mock.playMock).toHaveBeenCalledTimes(2)
    expect(latestState?.playing).toBe(true)

    // 中途音量严格位于 (0, targetVolume)，未瞬间炸耳
    await act(async () => {
      vi.advanceTimersByTime(HOME_AMBIENT_UNLOCK_FADE_MS / 2)
    })
    expect(mock.element.volume).toBeGreaterThan(0.05)
    expect(mock.element.volume).toBeLessThan(HOME_AMBIENT_TARGET_VOLUME)

    // 1.8s 后到达柔和目标音量
    await act(async () => {
      vi.advanceTimersByTime(HOME_AMBIENT_UNLOCK_FADE_MS)
    })
    expect(mock.element.volume).toBeCloseTo(HOME_AMBIENT_TARGET_VOLUME, 3)

    // 渲染 3 条声波条而非静音图标
    expect(container.querySelectorAll('.gallery-audio-bar')).toHaveLength(3)
    expect(container.querySelector('button')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('defers audio creation while deferAutoplay is true, then fades in smoothly once ready', async () => {
    const mock = createMockAudio(false)
    const factory = vi.fn(() => mock.element)

    await act(async () => {
      root.render(<Harness options={{ deferAutoplay: true, createAudio: factory }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(100)
      await flushMicrotasks()
    })
    expect(factory).not.toHaveBeenCalled()
    expect(latestState?.playing).toBe(false)

    await act(async () => {
      root.render(<Harness options={{ deferAutoplay: false, createAudio: factory }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })
    expect(factory).toHaveBeenCalledTimes(1)
    expect(latestState?.playing).toBe(true)
  })

  it('unlocks on keydown and ignores toggle-button pointerdown so manual click does not double-toggle', async () => {
    const mock = createMockAudio(true)

    await act(async () => {
      root.render(<Harness options={{ createAudio: () => mock.element }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })

    expect(mock.playMock).toHaveBeenCalledTimes(1)

    // pointerdown 落在开关按钮本身时，全局唤醒监听不抢先触发
    const btn = container.querySelector<HTMLButtonElement>('[data-ambient-audio-toggle="true"]')!
    mock.setRejectPlay(false)
    await act(async () => {
      btn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await flushMicrotasks()
    })
    expect(mock.playMock).toHaveBeenCalledTimes(1)

    // 按任意键唤醒播放
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      await flushMicrotasks()
    })
    expect(mock.playMock).toHaveBeenCalledTimes(2)
    expect(latestState?.playing).toBe(true)
  })

  it('fades out/in (~0.35s) on manual toggle, persists preference to localStorage, and skips audio creation when pre-muted', async () => {
    const mock = createMockAudio(false)

    await act(async () => {
      root.render(<Harness options={{ createAudio: () => mock.element }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })
    await act(async () => {
      vi.advanceTimersByTime(HOME_AMBIENT_UNLOCK_FADE_MS + 50)
      await flushMicrotasks()
    })

    expect(latestState?.playing).toBe(true)
    expect(mock.element.volume).toBeCloseTo(HOME_AMBIENT_TARGET_VOLUME, 3)

    // 手动静音：~0.35s 淡出并暂停，持久化 localStorage='1'
    const btn = container.querySelector<HTMLButtonElement>('[data-ambient-audio-toggle="true"]')!
    await act(async () => {
      btn.click()
      await flushMicrotasks()
    })
    expect(latestState?.muted).toBe(true)
    expect(latestState?.playing).toBe(false)
    expect(window.localStorage.getItem(HOME_AMBIENT_MUTED_STORAGE_KEY)).toBe('1')
    expect(container.querySelectorAll('.gallery-audio-bar')).toHaveLength(0)

    await act(async () => {
      vi.advanceTimersByTime(HOME_AMBIENT_TOGGLE_FADE_MS + 50)
    })
    expect(mock.element.volume).toBe(0)
    expect(mock.pauseMock).toHaveBeenCalledTimes(1)

    // 重新挂载时记住已静音：零创建 Audio、零拉取资源
    const freshFactory = vi.fn(() => createMockAudio(false).element)
    await act(async () => {
      root.unmount()
    })
    root = createRoot(container)
    await act(async () => {
      root.render(<Harness options={{ createAudio: freshFactory }} />)
      vi.advanceTimersByTime(100)
      await flushMicrotasks()
    })
    expect(latestState?.muted).toBe(true)
    expect(latestState?.playing).toBe(false)
    expect(freshFactory).not.toHaveBeenCalled()

    // 手动点击恢复开启：拉起 Audio、~0.35s 淡入，持久化 localStorage='0'
    const btnAfterReload = container.querySelector<HTMLButtonElement>(
      '[data-ambient-audio-toggle="true"]',
    )!
    await act(async () => {
      btnAfterReload.click()
      await flushMicrotasks()
    })
    expect(freshFactory).toHaveBeenCalledTimes(1)
    expect(window.localStorage.getItem(HOME_AMBIENT_MUTED_STORAGE_KEY)).toBe('0')
    expect(latestState?.muted).toBe(false)
    expect(latestState?.playing).toBe(true)
  })

  it('pauses with fade when tab goes hidden and resumes smoothly on return only when unmuted', async () => {
    const mock = createMockAudio(false)

    await act(async () => {
      root.render(<Harness options={{ createAudio: () => mock.element }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })
    await act(async () => {
      vi.advanceTimersByTime(HOME_AMBIENT_UNLOCK_FADE_MS + 50)
      await flushMicrotasks()
    })
    expect(latestState?.playing).toBe(true)

    // 切到后台标签页 → 即使 rAF 节流也能通过定时器淡出并 pause
    setDocumentHidden(true)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(HOME_AMBIENT_TOGGLE_FADE_MS + 100)
      await flushMicrotasks()
    })
    expect(latestState?.playing).toBe(false)
    expect(mock.element.volume).toBe(0)
    expect(mock.pauseMock).toHaveBeenCalled()

    // 切回前台且未手动静音 → 平滑恢复播放
    setDocumentHidden(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await flushMicrotasks()
      vi.advanceTimersByTime(HOME_AMBIENT_TOGGLE_FADE_MS + 50)
    })
    expect(latestState?.playing).toBe(true)
    expect(mock.element.volume).toBeCloseTo(HOME_AMBIENT_TARGET_VOLUME, 3)

    // 若用户手动静音后再切后台/切回，绝不自动响起
    const playsBeforeMute = mock.playMock.mock.calls.length
    await act(async () => {
      latestState?.toggle()
      vi.advanceTimersByTime(HOME_AMBIENT_TOGGLE_FADE_MS + 50)
    })
    setDocumentHidden(true)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    setDocumentHidden(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await flushMicrotasks()
    })
    expect(mock.playMock).toHaveBeenCalledTimes(playsBeforeMute)
    expect(latestState?.playing).toBe(false)
  })

  it('cleans up all listeners, pauses audio on unmount, and handles synchronous play() throws safely', async () => {
    const mock = createMockAudio(false)
    mock.setSyncThrowPlay(true)

    const removeWinSpy = vi.spyOn(window, 'removeEventListener')
    const removeDocSpy = vi.spyOn(document, 'removeEventListener')

    await act(async () => {
      root.render(<Harness options={{ createAudio: () => mock.element }} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })
    expect(latestState?.playing).toBe(false)

    // 放开 play，切到播放态后再卸载验证停止与清理
    mock.setSyncThrowPlay(false)
    await act(async () => {
      latestState?.notifyUserInteraction()
      await flushMicrotasks()
    })
    expect(latestState?.playing).toBe(true)

    await act(async () => {
      root.unmount()
    })

    expect(mock.pauseMock).toHaveBeenCalled()
    expect(mock.element.volume).toBe(0)
    expect(removeDocSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(removeWinSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function), true)
    expect(removeWinSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true)
  })
})
