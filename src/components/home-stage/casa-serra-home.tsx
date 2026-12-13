'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { IcpFilingLink } from '@/components/landing/landing-chrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'

import {
  GalleryHeader,
  GallerySelect,
  PlaybackButton,
  SCENES,
  TIMES,
  WEATHER,
} from './gallery-controls'
import { ProposalDrawer } from './proposal-drawer'
import {
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  REFERENCE_RESIDENCE_PLAN_ID,
  type AutomationScriptSpec,
  type QuoteEcosystemId,
  type QuoteViewMode,
} from './stage-data'
import { VILLA_PLAN_ID, type HomeDemoId } from './villa-stage-data'

const PLAN_HOLD_MS = 1000
const SCENE_MS = 4800

/** 点播时从完整 3D 丝滑回落到俯视 2D 图纸的时长 */
export const RETURN_TO_PLAN_MS = 720
/**
 * 电影级升维五个高光时刻（时间 ms → heroProgress），对齐 twin-3d `applyHeroProgress` 的阶段边界：
 * 光学扫光 → 承重墙/隔墙错落拔起 → 门窗玻璃落位 → 定制柜与软装波浪浮现 → 全屋暖光依次点亮。
 */
export const GROWTH_KEYFRAMES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [900, 0.17],
  [2300, 0.38],
  [3200, 0.5],
  [4700, 0.72],
  [6200, 1],
]
export const GROWTH_MS = GROWTH_KEYFRAMES[GROWTH_KEYFRAMES.length - 1][0]

const GROWTH_TANGENTS = (() => {
  const n = GROWTH_KEYFRAMES.length
  const slopes = GROWTH_KEYFRAMES.slice(1).map(
    ([t, p], i) => (p - GROWTH_KEYFRAMES[i][1]) / (t - GROWTH_KEYFRAMES[i][0]),
  )
  // 单调三次 Hermite（相邻斜率调和平均，满足 Fritsch–Carlson 单调条件）：中段连续不停顿，首尾缓入缓出
  return GROWTH_KEYFRAMES.map((_, i) => {
    if (i === 0 || i === n - 1) return 0
    const a = slopes[i - 1]
    const b = slopes[i]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
})()

/** 升维第 `elapsedMs` 毫秒的 heroProgress（单调、分段电影缓动） */
export function growthProgressAt(elapsedMs: number): number {
  if (!(elapsedMs > 0)) return 0
  if (elapsedMs >= GROWTH_MS) return 1
  let i = 0
  while (elapsedMs > GROWTH_KEYFRAMES[i + 1][0]) i++
  const [t0, p0] = GROWTH_KEYFRAMES[i]
  const [t1, p1] = GROWTH_KEYFRAMES[i + 1]
  const h = t1 - t0
  const s = (elapsedMs - t0) / h
  const s2 = s * s
  const s3 = s2 * s
  const value =
    (2 * s3 - 3 * s2 + 1) * p0 +
    (s3 - 2 * s2 + s) * h * GROWTH_TANGENTS[i] +
    (-2 * s3 + 3 * s2) * p1 +
    (s3 - s2) * h * GROWTH_TANGENTS[i + 1]
  return Math.min(1, Math.max(0, value))
}

/** 点播回落：从完整 3D（1）以 easeInOutCubic 优雅回到俯视 2D（0） */
export function returnProgressAt(elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / RETURN_TO_PLAN_MS))
  const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  return 1 - eased
}

export interface CasaSerraHomeProps {
  initialDemo?: HomeDemoId
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
}

function supportsWebGL() {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  } catch {
    return false
  }
}

export function CasaSerraHome({
  initialDemo = REFERENCE_RESIDENCE_PLAN_ID,
  desktopAllowed,
  desktopReleases,
}: CasaSerraHomeProps) {
  const engine = useRef<Twin3dIframeHandle>(null)
  const gallery = useRef<HTMLElement>(null)
  const [demo, setDemo] = useState(initialDemo)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unsupported' | 'timeout'>('loading')
  const [visible, setVisible] = useState(true)
  const [time, setTime] = useState<(typeof TIMES)[number]>(TIMES[2])
  const [weather, setWeather] = useState<(typeof WEATHER)[number]>(WEATHER[0])
  const [scene, setScene] = useState(SCENES[0])
  const [playing, setPlaying] = useState(false)
  const [preview, setPreview] = useState<AutomationScriptSpec | null>(null)
  const [proposalOpen, setProposalOpen] = useState(false)
  const [ecosystem, setEcosystem] = useState<QuoteEcosystemId>(DEFAULT_QUOTE_ECOSYSTEM_ID)
  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const ready = status === 'ready'
  const active = visible && !proposalOpen
  const failed = status === 'unsupported' || status === 'timeout'

  const stopPlayback = useCallback(() => {
    setPlaying(false)
    setPreview(null)
  }, [])

  useEffect(() => {
    if (!supportsWebGL()) setStatus('unsupported')
    const sync = () => {
      setVisible(!document.hidden)
      if (document.hidden) setPlaying(false)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  useEffect(() => {
    if (status !== 'loading') return
    const timer = window.setTimeout(() => setStatus('timeout'), 15000)
    return () => window.clearTimeout(timer)
  }, [demo, status])

  useEffect(() => {
    if (ready) engine.current?.setViewportActive(active)
  }, [ready, active])

  useEffect(() => {
    const host = gallery.current
    if (!ready || !host) return
    const frame = host.querySelector('iframe')?.contentDocument
    if (!frame) return
    const shell = frame.querySelector('.embed-hero') ?? frame
    frame.addEventListener('pointerdown', stopPlayback, true)
    frame.addEventListener('wheel', stopPlayback, { capture: true, passive: true })
    const syncShowcase = () => {
      const open = Boolean(shell.querySelector('[data-slot="device-showcase-modal"]'))
      host.toggleAttribute('data-showcase-open', open)
      if (open) stopPlayback()
    }
    const observer = new MutationObserver(syncShowcase)
    observer.observe(shell, { childList: true })
    syncShowcase()
    return () => {
      observer.disconnect()
      frame.removeEventListener('pointerdown', stopPlayback, true)
      frame.removeEventListener('wheel', stopPlayback, true)
      host.removeAttribute('data-showcase-open')
    }
  }, [ready, demo, stopPlayback])

  useEffect(() => {
    if (!ready) return
    engine.current?.setTheme(time.theme, {
      solarHour: time.solarHour,
      weather: weather.id,
      translucentMode: true,
    })
  }, [ready, time, weather])

  useEffect(() => {
    if (ready) engine.current?.setScene(scene.sceneId)
  }, [ready, scene])

  useEffect(() => {
    const viewport = engine.current
    if (!ready || !playing || !viewport) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame: number | undefined
    let timer: number | undefined
    let hold: number | undefined
    const advance = () => {
      setScene((current) => SCENES[(SCENES.indexOf(current) + 1) % SCENES.length])
    }
    const grow = (start: number) => (now: number) => {
      const elapsed = Math.max(0, now - start)
      viewport.setHeroProgress(reduce ? 1 : growthProgressAt(elapsed))
      if (!reduce && elapsed < GROWTH_MS) {
        frame = requestAnimationFrame(grow(start))
      } else {
        frame = undefined
        advance()
        timer = window.setInterval(advance, SCENE_MS)
      }
    }
    const holdPlan = () => {
      hold = window.setTimeout(
        () => {
          const start = performance.now()
          frame = requestAnimationFrame(grow(start))
        },
        reduce ? 650 : PLAN_HOLD_MS,
      )
    }
    if (reduce) {
      viewport.setHeroProgress(0)
      holdPlan()
    } else {
      const start = performance.now()
      const back = (now: number) => {
        const elapsed = Math.max(0, now - start)
        viewport.setHeroProgress(returnProgressAt(elapsed))
        if (elapsed < RETURN_TO_PLAN_MS) {
          frame = requestAnimationFrame(back)
        } else {
          frame = undefined
          holdPlan()
        }
      }
      frame = requestAnimationFrame(back)
    }
    return () => {
      if (hold !== undefined) window.clearTimeout(hold)
      if (frame !== undefined) cancelAnimationFrame(frame)
      if (timer !== undefined) window.clearInterval(timer)
      else viewport.setHeroProgress(1)
    }
  }, [playing, ready])

  useEffect(() => {
    if (!ready || !preview || demo === VILLA_PLAN_ID) return
    let delay = 0
    const timers = preview.steps.map((step) => {
      const timer = window.setTimeout(() => engine.current?.sendCommands([...step.commands]), delay)
      delay += step.durationMs
      return timer
    })
    timers.push(window.setTimeout(() => setPreview(null), delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [ready, demo, preview])

  function selectDemo(next: HomeDemoId) {
    if (next === demo) return
    stopPlayback()
    setDemo(next)
    if (status !== 'unsupported') setStatus('loading')
    const url = new URL(window.location.href)
    url.searchParams.delete('plan')
    if (next === VILLA_PLAN_ID) url.searchParams.set('demo', next)
    else url.searchParams.delete('demo')
    window.history.replaceState(null, '', url)
  }

  return (
    <main
      ref={gallery}
      className="home-gallery"
      data-slot="apple-home-studio"
      data-demo={demo}
      data-dark-stage={time.theme !== 'sunny'}
      data-time-of-day={time.id}
      data-weather={weather.id}
      data-standard-scene={scene.sceneId}
      data-auto-playing={playing}
    >
      {!failed && (
        <Twin3dIframeViewport
          ref={engine}
          key={demo}
          mode="hero"
          payload={null}
          plan={demo}
          initialViewMode="3d"
          initialTheme="night"
          interactive
          intro={false}
          className="h-full rounded-none border-0 bg-transparent"
          iframeClassName="h-full min-h-full lg:h-full"
          onReady={() => {
            engine.current?.setHeroProgress(1)
            engine.current?.setMepHighlight(false, { showAnnotations: false })
            setStatus('ready')
          }}
          onDeviceToggled={stopPlayback}
        />
      )}
      {!ready && (
        <section role="status" className="gallery-status">
          {failed ? (
            <>
              <p>
                {status === 'unsupported'
                  ? '当前浏览器无法显示 3D 空间，请开启硬件加速。'
                  : '3D 空间加载超时，请检查网络。'}
              </p>
              <button type="button" onClick={() => window.location.reload()}>
                重新加载
              </button>
            </>
          ) : (
            '正在加载 3D 空间…'
          )}
        </section>
      )}
      <GalleryHeader
        demo={demo}
        onDemo={selectDemo}
        onProposal={() => {
          stopPlayback()
          setProposalOpen(true)
        }}
        desktopAllowed={desktopAllowed}
        desktopReleases={desktopReleases}
      />
      {!failed && (
        <section className="gallery-console" aria-label="空间演示">
          <fieldset disabled={!ready} aria-label="时间、天气与场景">
            <GallerySelect
              label="时间"
              options={TIMES}
              value={time}
              onSelect={(next) => {
                stopPlayback()
                setTime(next)
              }}
            />
            <GallerySelect
              label="天气"
              options={WEATHER}
              value={weather}
              onSelect={(next) => {
                stopPlayback()
                setWeather(next)
              }}
            />
            <GallerySelect
              label="场景"
              options={SCENES}
              value={scene}
              onSelect={(next) => {
                stopPlayback()
                setScene(next)
              }}
            />
            <PlaybackButton
              playing={playing || Boolean(preview)}
              onToggle={() => {
                if (playing || preview) stopPlayback()
                else setPlaying(true)
              }}
            />
          </fieldset>
          <p className="gallery-hint">拖拽旋转 · 滚轮缩放 · 点击设备查看 3D</p>
          <p className="gallery-touch-hint">单指旋转 · 双指缩放 · 轻触设备查看 3D</p>
          <p className="sr-only" role="status">
            {preview ? preview.title : `${scene.label}，${scene.summary}`}
            {playing && '。自动播放从户型图生成 3D 空间，随后约每五秒切换场景。'}
          </p>
        </section>
      )}
      <footer data-slot="home-icp-footer">
        <IcpFilingLink />
      </footer>
      {proposalOpen && (
        <ProposalDrawer
          isDarkChrome={time.theme !== 'sunny'}
          referenceSample={demo === VILLA_PLAN_ID}
          ecosystemId={ecosystem}
          onEcosystemChange={setEcosystem}
          quoteMode={quoteMode}
          onQuoteModeChange={setQuoteMode}
          onClose={() => setProposalOpen(false)}
          onPreviewAutomationScript={(script) => {
            setProposalOpen(false)
            selectDemo(REFERENCE_RESIDENCE_PLAN_ID)
            setScene(SCENES.find((option) => option.sceneId === script.sceneId) ?? SCENES[0])
            setPreview(script)
          }}
        />
      )}
    </main>
  )
}
