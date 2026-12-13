'use client'

import { Button } from '@astryxdesign/core/Button'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { useCallback, useEffect, useRef, useState } from 'react'

import { defaultThemeSlug, themes } from '@/astryx-themes'
import { IcpFilingLink } from '@/components/landing/landing-chrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import type { Twin3dOutboundDeviceToggled, Twin3dOutboundPointSelected } from '@/lib/twin3d-payload'

import {
  GalleryHeader,
  PlaybackButton,
  SCENES,
  SceneRailList,
  SmartControlRailButton,
  SolarTimePicker,
  WEATHER,
  WeatherCycleButton,
  nextWeather,
} from './gallery-controls'
import { ProposalDrawer } from './proposal-drawer'
import {
  DEFAULT_SOLAR_PRESET,
  clampSolarHour,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  themeFromSolarHour,
  type SolarTimePreset,
} from './solar-time'
import {
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  REFERENCE_RESIDENCE_PLAN_ID,
  type AutomationScriptSpec,
  type QuoteEcosystemId,
  type QuoteViewMode,
} from './stage-data'
import {
  GROWTH_STAGE_LOGS,
  appendTriggerLog,
  formatDeviceToggledLog,
  formatPointSelectedLog,
  type TriggerLogDraft,
  type TriggerLogEntry,
} from './trigger-log'
import { TriggerLogFeed } from './trigger-log-feed'
import { HOME_DEMOS, VILLA_PLAN_ID, type HomeDemoId } from './villa-stage-data'

const PLAN_HOLD_MS = 1000
const SCENE_MS = 4800
const SOLAR_THROTTLE_MS = 48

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

function demoLabelFor(demo: HomeDemoId): string {
  return HOME_DEMOS.find((item) => item.id === demo)?.label ?? '110㎡ 平层'
}

export function CasaSerraHome({
  initialDemo = REFERENCE_RESIDENCE_PLAN_ID,
  desktopAllowed,
  desktopReleases,
}: CasaSerraHomeProps) {
  const engine = useRef<Twin3dIframeHandle>(null)
  const gallery = useRef<HTMLElement>(null)
  const logIdRef = useRef(0)
  const lastDeviceLogAtRef = useRef(0)
  const lastSolarSendAtRef = useRef(0)
  const solarThrottleTimerRef = useRef<number | undefined>(undefined)

  const [demo, setDemo] = useState(initialDemo)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unsupported' | 'timeout'>('loading')
  const [visible, setVisible] = useState(true)
  const [solarHour, setSolarHour] = useState<number>(DEFAULT_SOLAR_PRESET.solarHour)
  const [weather, setWeather] = useState<(typeof WEATHER)[number]>(WEATHER[0])
  const [scene, setScene] = useState(SCENES[0])
  const [playing, setPlaying] = useState(false)
  const [preview, setPreview] = useState<AutomationScriptSpec | null>(null)
  const [proposalOpen, setProposalOpen] = useState(false)
  const [wechatOpen, setWechatOpen] = useState(false)
  const [activeRailPanel, setActiveRailPanel] = useState<'smart' | 'time' | null>(null)
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d')
  const [ecosystem, setEcosystem] = useState<QuoteEcosystemId>(DEFAULT_QUOTE_ECOSYSTEM_ID)
  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const [triggerLogs, setTriggerLogs] = useState<TriggerLogEntry[]>([])

  const smartPanelOpen = activeRailPanel === 'smart'

  const ready = status === 'ready'
  const active = visible && !proposalOpen
  const failed = status === 'unsupported' || status === 'timeout'
  const period = resolveSolarPeriod(solarHour)
  const activeTheme = themeFromSolarHour(solarHour)
  const isDarkStage = isDarkSolarTheme(activeTheme)

  const pushLog = useCallback((draft: TriggerLogDraft) => {
    logIdRef.current += 1
    const nextId = logIdRef.current
    setTriggerLogs((prev) => appendTriggerLog(prev, draft, nextId))
  }, [])

  const stopPlayback = useCallback(() => {
    setPlaying(false)
    setPreview(null)
  }, [])

  const closeSmartPanel = useCallback(() => {
    setActiveRailPanel((prev) => (prev === 'smart' ? null : prev))
    engine.current?.setSmartPanelOpen(false)
  }, [])

  const closeAllRailPanels = useCallback(() => {
    setActiveRailPanel(null)
    engine.current?.setSmartPanelOpen(false)
  }, [])

  const toggleSmartPanel = useCallback(() => {
    stopPlayback()
    setWechatOpen(false)
    setActiveRailPanel((prev) => {
      const nextOpen = prev !== 'smart'
      engine.current?.setSmartPanelOpen(nextOpen)
      return nextOpen ? 'smart' : null
    })
  }, [stopPlayback])

  const handleWechatOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        stopPlayback()
        closeAllRailPanels()
        setProposalOpen(false)
      }
      setWechatOpen(next)
    },
    [closeAllRailPanels, stopPlayback],
  )

  useEffect(() => {
    if (!smartPanelOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSmartPanel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [smartPanelOpen, closeSmartPanel])

  const dispatchSolarTheme = useCallback(
    (hour: number, weatherId: (typeof WEATHER)[number]['id'], immediate: boolean) => {
      if (!engine.current?.isReady()) return
      const sendNow = () => {
        lastSolarSendAtRef.current = performance.now()
        engine.current?.setTheme(themeFromSolarHour(hour), {
          solarHour: hour,
          weather: weatherId,
          translucentMode: true,
        })
      }
      if (solarThrottleTimerRef.current !== undefined) {
        window.clearTimeout(solarThrottleTimerRef.current)
        solarThrottleTimerRef.current = undefined
      }
      if (immediate) {
        sendNow()
        return
      }
      const elapsed = performance.now() - lastSolarSendAtRef.current
      if (elapsed >= SOLAR_THROTTLE_MS) {
        sendNow()
      } else {
        solarThrottleTimerRef.current = window.setTimeout(sendNow, SOLAR_THROTTLE_MS - elapsed)
      }
    },
    [],
  )

  useEffect(() => {
    return () => {
      if (solarThrottleTimerRef.current !== undefined) {
        window.clearTimeout(solarThrottleTimerRef.current)
      }
    }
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
    let wasShowcaseOpen = false
    const syncShowcase = () => {
      const modal = shell.querySelector('[data-slot="device-showcase-modal"]')
      const open = Boolean(modal)
      host.toggleAttribute('data-showcase-open', open)
      if (open) {
        stopPlayback()
        if (!wasShowcaseOpen && Date.now() - lastDeviceLogAtRef.current > 240) {
          const title = modal?.querySelector('[data-role="showcase-title"]')?.textContent?.trim()
          const room = modal?.querySelector('[data-role="showcase-room"]')?.textContent?.trim()
          if (title) {
            lastDeviceLogAtRef.current = Date.now()
            pushLog({
              category: '单体特写',
              title: room ? `${room} · ${title}` : title,
              detail: '已打开设备单体 3D 特写',
              tone: 'device',
            })
          }
        }
      }
      wasShowcaseOpen = open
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
  }, [ready, demo, pushLog, stopPlayback])

  useEffect(() => {
    if (!ready) return
    engine.current?.setTheme(activeTheme, {
      solarHour,
      weather: weather.id,
      translucentMode: true,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, weather])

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
    let loggedStageIdx = -1

    pushLog({
      category: '蓝图校准',
      title: `2D 建筑蓝图校准 · ${demoLabelFor(demo)}`,
      detail: '俯视比例复位 · 准备 2D→3D 光学升维',
      tone: 'blueprint',
    })

    const advance = () => {
      setScene((current) => {
        const next = SCENES[(SCENES.indexOf(current) + 1) % SCENES.length]
        pushLog({
          category: '场景触发',
          title: `场景触发 · ${next.label}`,
          detail: next.summary,
          tone: 'scene',
        })
        return next
      })
    }
    const grow = (start: number) => (now: number) => {
      const elapsed = Math.max(0, now - start)
      const progress = reduce ? 1 : growthProgressAt(elapsed)
      viewport.setHeroProgress(progress)

      while (
        loggedStageIdx + 1 < GROWTH_STAGE_LOGS.length &&
        progress >= GROWTH_STAGE_LOGS[loggedStageIdx + 1].threshold
      ) {
        loggedStageIdx += 1
        const stage = GROWTH_STAGE_LOGS[loggedStageIdx]
        pushLog({
          category: stage.category,
          title: stage.title,
          detail: stage.detail,
          tone: stage.tone,
        })
      }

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
  }, [playing, ready, demo, pushLog])

  useEffect(() => {
    if (!ready || !preview || demo === VILLA_PLAN_ID) return
    let delay = 0
    const timers = preview.steps.map((step) => {
      const timer = window.setTimeout(() => {
        engine.current?.sendCommands([...step.commands])
        pushLog({
          category: '方案联动',
          title: `${preview.shortTitle} · ${step.label}`,
          detail: step.detail,
          tone: 'scene',
        })
      }, delay)
      delay += step.durationMs
      return timer
    })
    timers.push(window.setTimeout(() => setPreview(null), delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [ready, demo, preview, pushLog])

  function selectDemo(next: HomeDemoId) {
    if (next === demo) return
    stopPlayback()
    closeAllRailPanels()
    setWechatOpen(false)
    setViewMode('3d')
    setDemo(next)
    if (status !== 'unsupported') setStatus('loading')
    pushLog({
      category: '户型切换',
      title: `户型切换 · ${demoLabelFor(next)}`,
      detail: '载入全屋建筑模型与智能场景',
      tone: 'blueprint',
    })
    const url = new URL(window.location.href)
    url.searchParams.delete('plan')
    if (next === VILLA_PLAN_ID) url.searchParams.set('demo', next)
    else url.searchParams.delete('demo')
    window.history.replaceState(null, '', url)
  }

  function cycleWeather() {
    stopPlayback()
    const next = nextWeather(weather)
    setWeather(next)
    pushLog({
      category: '气候切换',
      title: `气候切换 · ${next.label}`,
      detail: next.detail,
      tone: 'environment',
    })
  }

  function handlePresetTime(preset: SolarTimePreset) {
    stopPlayback()
    setSolarHour(preset.solarHour)
    dispatchSolarTheme(preset.solarHour, weather.id, true)
    pushLog({
      category: '日照时段',
      title: `日照切换 · ${preset.label} ${formatSolarHour(preset.solarHour)}`,
      detail: preset.logDetail,
      tone: 'environment',
    })
  }

  function handleSolarSliderChange(nextHour: number) {
    stopPlayback()
    const clamped = clampSolarHour(nextHour)
    setSolarHour(clamped)
    dispatchSolarTheme(clamped, weather.id, false)
  }

  function handleSolarSliderEnd(nextHour: number) {
    const clamped = clampSolarHour(nextHour)
    setSolarHour(clamped)
    dispatchSolarTheme(clamped, weather.id, true)
    const nextPeriod = resolveSolarPeriod(clamped)
    pushLog({
      category: '日照轨迹',
      title: `日照调至 ${formatSolarHour(clamped)} · ${nextPeriod.label}`,
      detail: nextPeriod.logDetail,
      tone: 'environment',
    })
  }

  const handlePointSelected = useCallback(
    (msg: Twin3dOutboundPointSelected) => {
      const draft = formatPointSelectedLog(msg)
      if (!draft) return
      lastDeviceLogAtRef.current = Date.now()
      pushLog(draft)
    },
    [pushLog],
  )

  const handleDeviceToggled = useCallback(
    (msg: Twin3dOutboundDeviceToggled) => {
      stopPlayback()
      lastDeviceLogAtRef.current = Date.now()
      pushLog(formatDeviceToggledLog(msg))
    },
    [pushLog, stopPlayback],
  )

  const handleSmartPanelStateChange = useCallback((open: boolean) => {
    if (open) setWechatOpen(false)
    setActiveRailPanel((prev) => (open ? 'smart' : prev === 'smart' ? null : prev))
  }, [])

  const handleViewModeChanged = useCallback((nextMode: '2d' | '3d') => {
    setViewMode(nextMode)
    if (nextMode === '2d') {
      setActiveRailPanel(null)
      engine.current?.setSmartPanelOpen(false)
    }
  }, [])

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={isDarkStage ? 'dark' : 'light'}>
      <main
        ref={gallery}
        className="home-gallery"
        data-slot="apple-home-studio"
        data-demo={demo}
        data-dark-stage={isDarkStage}
        data-time-of-day={period.id}
        data-solar-hour={formatSolarHour(solarHour)}
        data-weather={weather.id}
        data-standard-scene={scene.sceneId}
        data-auto-playing={playing}
        data-proposal-open={proposalOpen}
        data-wechat-open={wechatOpen}
        data-smart-panel-open={smartPanelOpen}
        data-view-mode={viewMode}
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
              pushLog({
                category: '引擎就绪',
                title: `空间就绪 · ${demoLabelFor(demo)}`,
                detail: `${period.label} ${formatSolarHour(solarHour)} · ${scene.label}场景已加载`,
                tone: 'blueprint',
              })
            }}
            onPointSelected={handlePointSelected}
            onDeviceToggled={handleDeviceToggled}
            onSmartPanelStateChange={handleSmartPanelStateChange}
            onViewModeChanged={handleViewModeChanged}
          />
        )}
        {!ready && (
          <section role="status" className="gallery-status">
            {failed ? (
              <>
                <Text type="body" color="secondary" as="p">
                  {status === 'unsupported'
                    ? '当前浏览器无法显示 3D 空间，请开启硬件加速。'
                    : '3D 空间加载超时，请检查网络。'}
                </Text>
                <Button
                  variant="secondary"
                  size="sm"
                  label="重新加载"
                  onClick={() => window.location.reload()}
                />
              </>
            ) : (
              <Text type="supporting" color="secondary">
                正在加载 3D 空间…
              </Text>
            )}
          </section>
        )}
        <GalleryHeader
          demo={demo}
          onDemo={selectDemo}
          onProposal={() => {
            stopPlayback()
            closeAllRailPanels()
            setWechatOpen(false)
            setProposalOpen(true)
          }}
          wechatOpen={wechatOpen}
          onWechatOpenChange={handleWechatOpenChange}
          desktopAllowed={desktopAllowed}
          desktopReleases={desktopReleases}
        >
          {!failed && (
            <fieldset className="gallery-controls" disabled={!ready} aria-label="天气与演示">
              <WeatherCycleButton weather={weather} onCycle={cycleWeather} />
              <PlaybackButton
                playing={playing || Boolean(preview)}
                onToggle={() => {
                  if (playing || preview) stopPlayback()
                  else {
                    closeAllRailPanels()
                    setWechatOpen(false)
                    setPlaying(true)
                  }
                }}
              />
            </fieldset>
          )}
        </GalleryHeader>
        {!failed && (
          <fieldset
            className="gallery-rail"
            data-slot="gallery-rail"
            disabled={!ready}
            aria-label="智控、时间与场景"
            inert={proposalOpen || viewMode === '2d'}
          >
            <section className="gallery-rail-actions">
              <SmartControlRailButton open={smartPanelOpen} onToggle={toggleSmartPanel} />
              <SolarTimePicker
                solarHour={solarHour}
                open={activeRailPanel === 'time'}
                onOpenChange={(next) => {
                  if (next) {
                    setWechatOpen(false)
                    if (smartPanelOpen) engine.current?.setSmartPanelOpen(false)
                    setActiveRailPanel('time')
                  } else {
                    setActiveRailPanel((prev) => (prev === 'time' ? null : prev))
                  }
                }}
                onPresetSelect={handlePresetTime}
                onSolarChange={handleSolarSliderChange}
                onSolarChangeEnd={handleSolarSliderEnd}
              />
            </section>
            <SceneRailList
              options={SCENES}
              value={scene}
              onSelect={(next) => {
                stopPlayback()
                setActiveRailPanel((prev) => (prev === 'time' ? null : prev))
                setScene(next)
                pushLog({
                  category: '场景触发',
                  title: `场景触发 · ${next.label}`,
                  detail: next.summary,
                  tone: 'scene',
                })
              }}
            />
          </fieldset>
        )}
        {!failed && <TriggerLogFeed entries={triggerLogs} playing={playing || Boolean(preview)} />}
        {!failed && (
          <section className="sr-only" aria-label="空间演示">
            <p>拖拽旋转 · 滚轮缩放 · 点击设备查看 3D</p>
            <p role="status">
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
            isDarkChrome={isDarkStage}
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
    </Theme>
  )
}
