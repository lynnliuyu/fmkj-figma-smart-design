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
const GROWTH_MS = 3600
const SCENE_MS = 4800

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
    const advance = () => {
      setScene((current) => SCENES[(SCENES.indexOf(current) + 1) % SCENES.length])
    }
    viewport.setHeroProgress(0)
    const hold = window.setTimeout(
      () => {
        const start = performance.now()
        const grow = (now: number) => {
          const elapsed = Math.max(0, now - start)
          const fraction = reduce ? 1 : Math.min(1, elapsed / GROWTH_MS)
          viewport.setHeroProgress(fraction * fraction * (3 - 2 * fraction))
          if (fraction < 1) {
            frame = requestAnimationFrame(grow)
          } else {
            advance()
            timer = window.setInterval(advance, SCENE_MS)
          }
        }
        frame = requestAnimationFrame(grow)
      },
      reduce ? 650 : PLAN_HOLD_MS,
    )
    return () => {
      window.clearTimeout(hold)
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
