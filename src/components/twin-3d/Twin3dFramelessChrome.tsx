'use client'

import './twin3d-frameless.css'

import { Theme } from '@astryxdesign/core/theme'
import { ChevronDown, Footprints, Smartphone, Video } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'

import { defaultThemeSlug, themes } from '@/astryx-themes'
import { nextWeather, WEATHER, type WeatherOption } from '@/components/home-stage/gallery-controls'
import {
  clampSolarHour,
  DEFAULT_SOLAR_PRESET,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  themeFromSolarHour,
  type SolarTimePreset,
} from '@/components/home-stage/solar-time'
import { SolarTimePopover } from '@/components/home-stage/solar-time-popover'
import type { Twin3dOutboundFirstPersonTourState, Twin3dWeatherType } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import type { Twin3dIframeHandle } from './Twin3dIframeViewport'

const SOLAR_THROTTLE_MS = 48

export type Twin3dFramelessController = {
  ready: boolean
  solarHour: number
  weather: WeatherOption
  viewMode: '2d' | '3d'
  timeOpen: boolean
  smartPanelOpen: boolean
  firstPersonTourActive: boolean
  isDarkChrome: boolean
  handleReady: () => void
  handleViewModeChanged: (next: '2d' | '3d') => void
  handleSmartPanelStateChange: (open: boolean) => void
  handleFirstPersonTourStateChange: (msg: Twin3dOutboundFirstPersonTourState) => void
  handleTimeOpenChange: (next: boolean) => void
  handlePresetTime: (preset: SolarTimePreset) => void
  handleSolarSliderChange: (hour: number) => void
  handleSolarSliderEnd: (hour: number) => void
  handleCycleWeather: () => void
  handleSetViewMode: (next: '2d' | '3d') => void
  handleToggleSmartPanel: () => void
  handleToggleFirstPersonTour: () => void
  closeSmartPanel: () => void
  closeTransientOverlays: () => void
  resetForReload: () => void
}

/**
 * 统一的 3D 无框控台状态与双向通信控制器（工作台 3D / 项目概览 3D / 极速 3D 共用）：
 * - 复用首页/分享页的 24h 日照轨迹（节流 48ms）+ 4 时段 + 天气一键循环；
 * - 双向同步 `smart_panel_state` 与 `first_person_tour_state`，支持 Esc 快速收起与互斥打开。
 */
export function useTwin3dFramelessState(
  hostRef: RefObject<Twin3dIframeHandle | null>,
  opts?: {
    onBeforeOpenOverlay?: () => void
    escDisabled?: boolean
  },
): Twin3dFramelessController {
  const [ready, setReady] = useState(false)
  const [solarHour, setSolarHour] = useState<number>(DEFAULT_SOLAR_PRESET.solarHour)
  const [weather, setWeather] = useState<WeatherOption>(WEATHER[0])
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d')
  const [timeOpen, setTimeOpen] = useState(false)
  const [smartPanelOpen, setSmartPanelOpen] = useState(false)
  const [firstPersonTourActive, setFirstPersonTourActive] = useState(false)

  const readyRef = useRef(false)
  const smartOpenRef = useRef(false)
  const firstPersonTourActiveRef = useRef(false)
  const latestRef = useRef({ solarHour, weather, onBeforeOpenOverlay: opts?.onBeforeOpenOverlay })
  latestRef.current = { solarHour, weather, onBeforeOpenOverlay: opts?.onBeforeOpenOverlay }
  smartOpenRef.current = smartPanelOpen
  firstPersonTourActiveRef.current = firstPersonTourActive

  const lastSolarSendAtRef = useRef(0)
  const solarThrottleTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    return () => {
      if (solarThrottleTimerRef.current !== undefined) {
        window.clearTimeout(solarThrottleTimerRef.current)
      }
    }
  }, [])

  const dispatchSolarTheme = useCallback(
    (hour: number, weatherId: Twin3dWeatherType, immediate: boolean) => {
      if (!readyRef.current && !hostRef.current?.isReady()) return
      const sendNow = () => {
        lastSolarSendAtRef.current = performance.now()
        hostRef.current?.setTheme(themeFromSolarHour(hour), {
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
    [hostRef],
  )

  const closeSmartPanel = useCallback(
    (force = false) => {
      const wasOpen = smartOpenRef.current
      smartOpenRef.current = false
      setSmartPanelOpen(false)
      if ((wasOpen || force) && (readyRef.current || hostRef.current?.isReady?.())) {
        hostRef.current?.setSmartPanelOpen?.(false)
      }
    },
    [hostRef],
  )

  const stopFirstPersonTour = useCallback(() => {
    if (firstPersonTourActiveRef.current) {
      firstPersonTourActiveRef.current = false
      hostRef.current?.controlFirstPersonTour?.('stop')
    }
    setFirstPersonTourActive(false)
  }, [hostRef])

  const closeTransientOverlays = useCallback(() => {
    setTimeOpen(false)
    closeSmartPanel()
    stopFirstPersonTour()
  }, [closeSmartPanel, stopFirstPersonTour])

  const handleReady = useCallback(() => {
    readyRef.current = true
    setReady(true)
    const { solarHour: curHour, weather: curWeather } = latestRef.current
    hostRef.current?.setTheme?.(themeFromSolarHour(curHour), {
      solarHour: curHour,
      weather: curWeather.id,
      translucentMode: true,
    })
  }, [hostRef])

  const handleViewModeChanged = useCallback((next: '2d' | '3d') => {
    setViewMode(next)
    if (next === '2d') {
      smartOpenRef.current = false
      setSmartPanelOpen(false)
      setTimeOpen(false)
    }
  }, [])

  const handleSmartPanelStateChange = useCallback((open: boolean) => {
    if (open) {
      setTimeOpen(false)
      latestRef.current.onBeforeOpenOverlay?.()
    }
    smartOpenRef.current = open
    setSmartPanelOpen(open)
  }, [])

  const handleFirstPersonTourStateChange = useCallback(
    (msg: Twin3dOutboundFirstPersonTourState) => {
      firstPersonTourActiveRef.current = msg.active
      setFirstPersonTourActive(msg.active)
      if (msg.active) {
        setTimeOpen(false)
        smartOpenRef.current = false
        setSmartPanelOpen(false)
        latestRef.current.onBeforeOpenOverlay?.()
      }
    },
    [],
  )

  const handleTimeOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        stopFirstPersonTour()
        closeSmartPanel()
        latestRef.current.onBeforeOpenOverlay?.()
      }
      setTimeOpen(next)
    },
    [closeSmartPanel, stopFirstPersonTour],
  )

  const handlePresetTime = useCallback(
    (preset: SolarTimePreset) => {
      stopFirstPersonTour()
      setSolarHour(preset.solarHour)
      dispatchSolarTheme(preset.solarHour, latestRef.current.weather.id, true)
    },
    [dispatchSolarTheme, stopFirstPersonTour],
  )

  const handleSolarSliderChange = useCallback(
    (nextHour: number) => {
      const clamped = clampSolarHour(nextHour)
      setSolarHour(clamped)
      dispatchSolarTheme(clamped, latestRef.current.weather.id, false)
    },
    [dispatchSolarTheme],
  )

  const handleSolarSliderEnd = useCallback(
    (nextHour: number) => {
      const clamped = clampSolarHour(nextHour)
      setSolarHour(clamped)
      dispatchSolarTheme(clamped, latestRef.current.weather.id, true)
    },
    [dispatchSolarTheme],
  )

  const handleCycleWeather = useCallback(() => {
    stopFirstPersonTour()
    const next = nextWeather(latestRef.current.weather)
    setWeather(next)
    dispatchSolarTheme(latestRef.current.solarHour, next.id, true)
  }, [dispatchSolarTheme, stopFirstPersonTour])

  const handleSetViewMode = useCallback(
    (next: '2d' | '3d') => {
      stopFirstPersonTour()
      setViewMode(next)
      if (next === '2d') {
        setTimeOpen(false)
        closeSmartPanel()
      }
      hostRef.current?.setViewMode(next, true)
    },
    [closeSmartPanel, hostRef, stopFirstPersonTour],
  )

  const handleToggleSmartPanel = useCallback(() => {
    stopFirstPersonTour()
    const nextOpen = !smartOpenRef.current
    if (nextOpen) {
      setTimeOpen(false)
      latestRef.current.onBeforeOpenOverlay?.()
    }
    smartOpenRef.current = nextOpen
    setSmartPanelOpen(nextOpen)
    hostRef.current?.setSmartPanelOpen(nextOpen)
  }, [hostRef, stopFirstPersonTour])

  const handleToggleFirstPersonTour = useCallback(() => {
    if (firstPersonTourActiveRef.current) {
      stopFirstPersonTour()
      return
    }
    setTimeOpen(false)
    closeSmartPanel()
    latestRef.current.onBeforeOpenOverlay?.()
    setViewMode('3d')
    firstPersonTourActiveRef.current = true
    setFirstPersonTourActive(true)
    hostRef.current?.controlFirstPersonTour?.('start')
  }, [closeSmartPanel, hostRef, stopFirstPersonTour])

  const resetForReload = useCallback(() => {
    if (solarThrottleTimerRef.current !== undefined) {
      window.clearTimeout(solarThrottleTimerRef.current)
      solarThrottleTimerRef.current = undefined
    }
    if (smartOpenRef.current && (readyRef.current || hostRef.current?.isReady?.())) {
      hostRef.current?.setSmartPanelOpen?.(false)
    }
    if (firstPersonTourActiveRef.current) {
      hostRef.current?.controlFirstPersonTour?.('stop')
    }
    readyRef.current = false
    smartOpenRef.current = false
    firstPersonTourActiveRef.current = false
    setReady(false)
    setTimeOpen(false)
    setSmartPanelOpen(false)
    setFirstPersonTourActive(false)
    setViewMode('3d')
  }, [hostRef])

  // 展开钛金属 iPhone 或第一人称漫游时，支持按 Esc 收起/退出
  useEffect(() => {
    if (opts?.escDisabled || (!smartPanelOpen && !firstPersonTourActive)) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (firstPersonTourActive) {
        stopFirstPersonTour()
      } else if (smartOpenRef.current) {
        closeSmartPanel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    closeSmartPanel,
    firstPersonTourActive,
    opts?.escDisabled,
    smartPanelOpen,
    stopFirstPersonTour,
  ])

  const isDarkChrome = isDarkSolarTheme(themeFromSolarHour(solarHour))

  return {
    ready,
    solarHour,
    weather,
    viewMode,
    timeOpen,
    smartPanelOpen,
    firstPersonTourActive,
    isDarkChrome,
    handleReady,
    handleViewModeChanged,
    handleSmartPanelStateChange,
    handleFirstPersonTourStateChange,
    handleTimeOpenChange,
    handlePresetTime,
    handleSolarSliderChange,
    handleSolarSliderEnd,
    handleCycleWeather,
    handleSetViewMode,
    handleToggleSmartPanel,
    handleToggleFirstPersonTour,
    closeSmartPanel,
    closeTransientOverlays,
    resetForReload,
  }
}

function FramelessSolarTimePicker({
  solarHour,
  disabled,
  open,
  onOpenChange,
  onPresetSelect,
  onSolarChange,
  onSolarChangeEnd,
}: {
  solarHour: number
  disabled: boolean
  open: boolean
  onOpenChange: (next: boolean) => void
  onPresetSelect: (preset: SolarTimePreset) => void
  onSolarChange: (hour: number) => void
  onSolarChangeEnd: (hour: number) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const period = resolveSolarPeriod(solarHour)
  const timeText = formatSolarHour(solarHour)
  const PeriodIcon = period.icon

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(triggerRef.current!) && !path.includes(panelRef.current!)) {
        onOpenChange(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
        triggerRef.current?.focus()
      }
    }
    const stageEl = triggerRef.current?.closest('.t3d-stage')
    const frameDoc = stageEl?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', handleOutside, true)
    document.addEventListener('focusin', handleOutside, true)
    document.addEventListener('keydown', handleKeyDown)
    frameDoc?.addEventListener('pointerdown', handleOutside, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('focusin', handleOutside, true)
      document.removeEventListener('keydown', handleKeyDown)
      frameDoc?.removeEventListener('pointerdown', handleOutside, true)
    }
  }, [open, onOpenChange])

  useEffect(() => {
    if (open) {
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    }
  }, [open])

  const closeAndFocus = () => {
    onOpenChange(false)
    triggerRef.current?.focus()
  }

  return (
    <section className="t3d-picker" data-picker="time">
      <button
        ref={triggerRef}
        type="button"
        className="t3d-select-btn"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            onOpenChange(true)
          }
        }}
      >
        <small>时间</small>
        <PeriodIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
        <strong className="tabular-nums">
          {timeText}
          <em>{period.label}</em>
        </strong>
        <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
      </button>

      {open && (
        <SolarTimePopover
          solarHour={solarHour}
          listId={listId}
          listRef={listRef}
          panelRef={panelRef}
          panelClassName="t3d-popover t3d-solar-popover"
          spectrumClassName="t3d-solar-spectrum"
          listClassName="t3d-popover-list t3d-solar-presets"
          listAriaLabel="时间时段"
          onPresetSelect={onPresetSelect}
          onSolarChange={onSolarChange}
          onSolarChangeEnd={onSolarChangeEnd}
          onClose={closeAndFocus}
          onPanelKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeAndFocus()
            }
          }}
        />
      )}
    </section>
  )
}

export interface Twin3dFramelessRecordAction {
  disabled?: boolean
  disabledReason?: string | null
  recording?: boolean
  unsupportedReason?: string | null
  onRecord: () => void
}

export interface Twin3dFramelessStageProps {
  controller: Twin3dFramelessController
  density?: 'fullscreen' | 'card'
  dataSlot?: string
  className?: string
  startSlot?: ReactNode
  endSlot?: ReactNode
  recordAction?: Twin3dFramelessRecordAction
  showViewSwitch?: boolean
  showFirstPersonTour?: boolean
  toolsMenuOpen?: boolean
  hideRightRail?: boolean
  hideChromeForRecording?: boolean
  children: ReactNode
}

/**
 * 官网首页 / 分享页同源极简无框 3D 舞台壳：
 * - 顶部居中：日照时间（24h 连续滑块 + 4 时段）+ 天气一键循环 + 可选 3D/2D 切换 + 可选第一人称漫游；
 * - 右侧极简「全屋 智控」入口：展开钛金属 iPhone、进入第一人称漫游、切到 2D 或打开侧边抽屉时自动隐让防叠字；
 * - 主题明暗随日照时段自动翻转（昼间浅底深墨、黄昏/夜晚暗底亮字）。
 */
export function Twin3dFramelessStage({
  controller,
  density = 'fullscreen',
  dataSlot,
  className,
  startSlot,
  endSlot,
  recordAction,
  showViewSwitch = false,
  showFirstPersonTour = false,
  toolsMenuOpen = false,
  hideRightRail = false,
  hideChromeForRecording = false,
  children,
}: Twin3dFramelessStageProps) {
  const {
    ready,
    solarHour,
    weather,
    viewMode,
    timeOpen,
    smartPanelOpen,
    firstPersonTourActive,
    isDarkChrome,
    handleTimeOpenChange,
    handlePresetTime,
    handleSolarSliderChange,
    handleSolarSliderEnd,
    handleCycleWeather,
    handleSetViewMode,
    handleToggleSmartPanel,
    handleToggleFirstPersonTour,
  } = controller

  const period = resolveSolarPeriod(solarHour)
  const WeatherIcon = weather.icon
  const nextWeatherOpt = nextWeather(weather)
  const topbarHidden = firstPersonTourActive || hideChromeForRecording
  const rightRailHidden =
    hideRightRail ||
    toolsMenuOpen ||
    hideChromeForRecording ||
    smartPanelOpen ||
    viewMode === '2d' ||
    firstPersonTourActive
  const viewMode2dReason = viewMode === '2d' ? '请先切回 3D 视图再录视频' : null
  const recordBlockReason =
    recordAction?.unsupportedReason || recordAction?.disabledReason || viewMode2dReason
  const recordDisabled =
    !ready ||
    Boolean(recordAction?.disabled) ||
    Boolean(recordAction?.recording) ||
    Boolean(recordBlockReason)

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={isDarkChrome ? 'dark' : 'light'}>
      <div
        data-slot={dataSlot}
        data-density={density}
        data-dark-stage={isDarkChrome ? 'true' : 'false'}
        data-time-of-day={period.id}
        data-solar-hour={formatSolarHour(solarHour)}
        data-weather={weather.id}
        data-view-mode={viewMode}
        data-time-open={timeOpen ? 'true' : 'false'}
        data-tools-open={toolsMenuOpen ? 'true' : 'false'}
        data-smart-panel-open={smartPanelOpen ? 'true' : 'false'}
        data-first-person-tour={firstPersonTourActive ? 'true' : 'false'}
        data-reel-recording={hideChromeForRecording ? 'true' : 'false'}
        data-drawer-open={hideRightRail ? 'true' : 'false'}
        className={cn('t3d-stage', isDarkChrome && 'dark', className)}
      >
        {children}

        <header
          className="t3d-topbar"
          data-slot="twin3d-frameless-topbar"
          inert={topbarHidden}
          aria-hidden={topbarHidden || undefined}
        >
          <div className="t3d-topbar-start">{startSlot}</div>

          <fieldset
            className="t3d-topbar-controls"
            aria-label="时间、天气与视图控制"
            data-slot="twin3d-frameless-controls"
            disabled={!ready}
          >
            <FramelessSolarTimePicker
              solarHour={solarHour}
              disabled={!ready}
              open={timeOpen}
              onOpenChange={handleTimeOpenChange}
              onPresetSelect={handlePresetTime}
              onSolarChange={handleSolarSliderChange}
              onSolarChangeEnd={handleSolarSliderEnd}
            />

            <button
              type="button"
              className="t3d-weather-btn"
              data-action="cycle-weather"
              data-weather={weather.id}
              disabled={!ready}
              aria-label={`天气：${weather.label}，点击切换为${nextWeatherOpt.label}`}
              title="点击切换天气"
              onClick={handleCycleWeather}
            >
              <small aria-hidden>天气</small>
              <WeatherIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
              <strong aria-hidden>{weather.label}</strong>
            </button>

            {showViewSwitch && (
              <nav
                aria-label="3D 与 2D 视图切换"
                className="t3d-view-switch"
                data-slot="twin3d-view-switch"
              >
                <button
                  type="button"
                  className="t3d-tab-btn"
                  data-view-mode-btn="3d"
                  aria-pressed={viewMode === '3d'}
                  disabled={!ready}
                  onClick={() => handleSetViewMode('3d')}
                >
                  3D
                </button>
                <button
                  type="button"
                  className="t3d-tab-btn"
                  data-view-mode-btn="2d"
                  aria-pressed={viewMode === '2d'}
                  disabled={!ready}
                  onClick={() => handleSetViewMode('2d')}
                >
                  2D
                </button>
              </nav>
            )}

            {showFirstPersonTour && (
              <button
                type="button"
                className="t3d-tour-btn"
                data-action="first-person-tour-toggle"
                disabled={!ready}
                aria-label={firstPersonTourActive ? '退出第一人称漫游' : '第一人称漫游'}
                title={firstPersonTourActive ? '退出第一人称漫游' : '第一人称漫游'}
                aria-pressed={firstPersonTourActive}
                onClick={handleToggleFirstPersonTour}
              >
                {firstPersonTourActive ? (
                  <i aria-hidden className="t3d-tour-pulse" />
                ) : (
                  <Footprints aria-hidden className="size-3.5" strokeWidth={1.6} />
                )}
                <strong aria-hidden>{firstPersonTourActive ? '退出' : '漫游'}</strong>
              </button>
            )}
          </fieldset>

          <div className="t3d-topbar-end">
            {recordAction ? (
              <button
                type="button"
                className="t3d-record-btn"
                data-slot="twin3d-topbar-record-reel"
                data-action="record-reel"
                data-recording={recordAction.recording ? 'true' : 'false'}
                data-unsupported={recordAction.unsupportedReason ? 'true' : 'false'}
                data-disabled-reason={recordBlockReason ?? undefined}
                disabled={recordDisabled}
                aria-label={
                  recordBlockReason
                    ? `录视频不可用：${recordBlockReason}`
                    : recordAction.recording
                      ? '正在录制 10 秒 3D 漫游视频'
                      : '录制 10 秒 3D 漫游视频'
                }
                title={recordBlockReason || '录制 10 秒 3D 漫游视频（10s · MP4）'}
                onClick={recordAction.onRecord}
              >
                <Video aria-hidden className="size-3.5" strokeWidth={1.6} />
                <strong aria-hidden>{recordAction.recording ? '录制中' : '录视频'}</strong>
              </button>
            ) : null}
            {endSlot}
          </div>
        </header>

        <fieldset
          className="t3d-right-rail"
          data-slot="twin3d-right-rail"
          data-hidden={rightRailHidden ? 'true' : 'false'}
          disabled={!ready}
          inert={rightRailHidden}
          aria-hidden={rightRailHidden || undefined}
          aria-label="全屋智控"
        >
          <button
            type="button"
            className="t3d-rail-trigger"
            data-action="smart-control-toggle"
            aria-expanded={smartPanelOpen}
            aria-pressed={smartPanelOpen}
            aria-label={smartPanelOpen ? '收起全屋智控' : '展开全屋智控'}
            onClick={handleToggleSmartPanel}
          >
            <small>全屋</small>
            <Smartphone aria-hidden className="size-3.5" strokeWidth={1.6} data-icon="smartphone" />
            <strong>智控</strong>
            <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
          </button>
        </fieldset>
      </div>
    </Theme>
  )
}
