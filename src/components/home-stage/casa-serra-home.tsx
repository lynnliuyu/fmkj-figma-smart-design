'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { IcpFilingLink } from '@/components/landing/landing-chrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import { COMPANY_NAME } from '@/lib/brand'
import { pickDesktopAsset, type DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import type {
  Twin3dCinemaCameraPreset,
  Twin3dDeviceCommand,
  Twin3dOutboundDeviceToggled,
  Twin3dOutboundLoadingProgress,
  Twin3dOutboundPointSelected,
  Twin3dSceneId,
  Twin3dStudioTheme,
  Twin3dTelemetryOverride,
  Twin3dWeatherType,
} from '@/lib/twin3d-payload'
import type { StandardTwin3dSceneSpec } from '@/lib/twin3d-standard-scenes'

import { SelectedPointCard, TopStageBanners } from './home-automation-player'
import { HomeDemoSwitcher } from './home-demo-controls'
import { resolveHomeChrome } from './home-hud-tokens'
import {
  HomeStageChrome,
  buildDesktopDownloadLinks,
  type HomeStageHudModel,
  type MobileConsoleTab,
} from './home-stage-overlays'
import { HomeLuxuryPreloader } from './HomeLuxuryPreloader'
import { ProposalDrawer } from './proposal-drawer'
import { ReferenceFallbackStage } from './reference-fallback-stage'
import {
  AUTOMATION_SCRIPTS,
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  FREE_EXPLORE_THRESHOLD,
  HOME_CINEMA_CAMERA_PRESETS,
  HOME_MODE_PRESETS,
  HOME_WEATHER_PRESETS,
  LIGHTING_ZONE_THRESHOLD,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_ROOMS,
  TIME_OF_DAY_PRESETS,
  computeEcosystemGrandTotal,
  getQuoteEcosystemPlan,
  mapScrollToEngineProgress,
  resolveHeroMorphLayer,
  resolveHeroMorphStage,
  type AutomationScriptSpec,
  type HomeModeId,
  type HomeWeatherId,
  type QuoteEcosystemId,
  type QuoteViewMode,
  type TimeOfDayId,
} from './stage-data'
import { useHeroPacemaker } from './use-hero-pacemaker'
import { AUTOMATION_3D_READY_THRESHOLD, useStageAutomation } from './use-stage-automation'
import {
  VILLA_AUTOMATION_SCRIPTS,
  VILLA_CAMERAS,
  VILLA_PLAN_ID,
  VILLA_TIME_PRESETS,
  VILLA_WEATHER_PRESETS,
  type HomeDemoId,
} from './villa-stage-data'

const ROOM_MAP = new Map(REFERENCE_RESIDENCE_ROOMS.map((r) => [r.id, r]))
const MODE_MAP = new Map(HOME_MODE_PRESETS.map((m) => [m.id, m]))
const CINEMA_CAMERA_MAP = new Map(HOME_CINEMA_CAMERA_PRESETS.map((c) => [c.id, c]))
const AUTOMATION_SCRIPT_MAP = new Map(
  [...AUTOMATION_SCRIPTS, ...VILLA_AUTOMATION_SCRIPTS].map((s) => [s.id, s]),
)
const INITIAL_LOADING = {
  percent: 8,
  stage: '正在启动 3D 引擎',
  loadedCount: 0,
  totalCount: 0,
  done: false,
}
const OUTER_BG_BY_THEME: Record<Twin3dStudioTheme, string> = {
  mist: 'bg-[#151D29] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#98958E]',
  sunset:
    'bg-[#1C1519] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#A49A93]',
  night:
    'bg-[#0A0A0C] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#98958E]',
  sunny:
    'bg-[#F5F4F0] text-[#18181B] [--color-text-primary:#18181B] [--color-text-secondary:#52504A]',
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const gl =
      document.createElement('canvas').getContext('webgl2') ||
      document.createElement('canvas').getContext('webgl')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

export interface CasaSerraHomeProps {
  initialDemo?: HomeDemoId
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
  wechatQrUrl: string
  wechatQrCaption: string
}

/** 繁梦空间官网首页 —— Apple 实景 3D 展厅（2D→3D 滚动演进 × 时段天光 × 天气情境 × 自动化剧本 × 空间透视 × 方案抽屉）。 */
export function CasaSerraHome({
  initialDemo = REFERENCE_RESIDENCE_PLAN_ID,
  desktopAllowed,
  desktopReleases,
  wechatQrUrl,
  wechatQrCaption,
}: CasaSerraHomeProps) {
  const twinHostRef = useRef<Twin3dIframeHandle>(null)
  const stageContainerRef = useRef<HTMLDivElement>(null)
  const rootElRef = useRef<HTMLDivElement>(null)
  const progressPctRef = useRef<HTMLSpanElement>(null)
  const progressLineRef = useRef<HTMLSpanElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const hostReactRenderCountRef = useRef(0)

  const [demo, setDemo] = useState(initialDemo)
  const isVilla = demo === VILLA_PLAN_ID
  const [proposalOpen, setProposalOpen] = useState(false)
  const [activeTimeOfDay, setActiveTimeOfDay] = useState<TimeOfDayId>('night')
  const [activeMode, setActiveMode] = useState<HomeModeId>('home')
  const [activeWeather, setActiveWeather] = useState<HomeWeatherId>('clear')
  const [translucentWalls, setTranslucentWalls] = useState(true)
  const [showFloorHeatingXray, setShowFloorHeatingXray] = useState(false)
  const [showWifiCoverage, setShowWifiCoverage] = useState(false)
  const [commandSyncSeq, setCommandSyncSeq] = useState(0)
  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(null)
  const [activeCinemaCamera, setActiveCinemaCamera] = useState<Twin3dCinemaCameraPreset>('overview')
  const [selectedPoint, setSelectedPoint] = useState<Twin3dOutboundPointSelected | null>(null)
  const [actionToast, setActionToast] = useState<{
    id: number
    text: string
    scene?: StandardTwin3dSceneSpec
  } | null>(null)
  const [mobileConsoleTab, setMobileConsoleTab] = useState<MobileConsoleTab>(
    isVilla ? 'scene' : 'script',
  )
  const [activeEcosystemId, setActiveEcosystemId] = useState<QuoteEcosystemId>(
    DEFAULT_QUOTE_ECOSYSTEM_ID,
  )
  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const [mounted, setMounted] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [webglSupported, setWebglSupported] = useState(false)
  const [engineReady, setEngineReady] = useState(false)
  const [viewportActive, setViewportActive] = useState(true)
  const [loadingProgress, setLoadingProgress] = useState(INITIAL_LOADING)

  const lastAppliedThemeKeyRef = useRef<string | null>(null)
  const lastAppliedOverlayKeyRef = useRef<string | null>(null)
  const lastAppliedCommandSeqRef = useRef(-1)
  const pendingCommandsRef = useRef<readonly Twin3dDeviceCommand[]>([
    ...HOME_MODE_PRESETS[0].commands,
    ...HOME_WEATHER_PRESETS[0].commands,
  ])
  const pendingTelemetryRef = useRef<Twin3dTelemetryOverride>(
    (isVilla ? VILLA_WEATHER_PRESETS : HOME_WEATHER_PRESETS)[0].telemetry,
  )
  const pendingFocusRoomRef = useRef<string | null>(null)
  const pendingCinemaCameraRef = useRef<Twin3dCinemaCameraPreset | null>(null)
  const receivedLoadingProgressRef = useRef(false)
  const stageIntersectingRef = useRef(true)
  const trackIntersectingRef = useRef(true)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const engineReadyRef = useRef(false)
  const pendingVillaCommandsRef = useRef<Twin3dDeviceCommand[]>([])
  const pendingVillaSceneRef = useRef<Twin3dSceneId | null>(null)
  const villaAutoPlaySegueRef = useRef<(() => void) | null>(null)
  const pendingReferencePreview = useRef<
    { roomId: string } | { script: AutomationScriptSpec } | null
  >(null)
  const visualProgressRef = useRef(isVilla ? 1 : 0)
  engineReadyRef.current = engineReady

  const {
    villaControls,
    recordVillaCommand,
    resetVillaControls,
    automationPlayback,
    activeAutomationScriptId,
    setActiveAutomationScriptId,
    automationPlayerExpanded,
    setAutomationPlayerExpanded,
    flush: flushAutomation,
    play: playAutomation,
    close: handleCloseAutomationPlayer,
    onVehicleCommandFeedback,
  } = useStageAutomation(twinHostRef, engineReadyRef, visualProgressRef)

  const {
    visualProgress,
    isAutoPlaying,
    villaAutoPlayCompleted,
    stopAutoPlay,
    scrollToProgress,
    handleToggleAutoPlay,
    handleHeroWheel,
    resetForDemo,
    dispatchCurrentProgress,
  } = useHeroPacemaker({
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
    onResetBeforeReplay: (villaNow) => {
      if (villaNow) {
        handleCloseAutomationPlayer()
        setActiveAutomationScriptId(null)
      }
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
    },
    onVillaAutoPlayComplete: () => villaAutoPlaySegueRef.current?.(),
  })

  const showToast = useCallback((text: string, scene?: StandardTwin3dSceneSpec) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    const id = Date.now()
    setActionToast({ id, text, scene })
    toastTimerRef.current = setTimeout(() => {
      setActionToast((cur) => (cur?.id === id ? null : cur))
    }, 3200)
  }, [])

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    hostReactRenderCountRef.current += 1
    if (typeof window !== 'undefined') {
      ;(window as unknown as Record<string, unknown>).__HOST_REACT_RENDERS__ =
        hostReactRenderCountRef.current
    }
  })

  useEffect(() => {
    setMounted(true)
    setWebglSupported(detectWebGLSupport())
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    if (!mq) return undefined
    setReducedMotion(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    if (!proposalOpen) return undefined
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProposalOpen(false)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [proposalOpen])

  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    dispatchCurrentProgress()
    twinHostRef.current.setViewportActive(viewportActive)
    if (receivedLoadingProgressRef.current) return undefined
    const timer = setTimeout(() => {
      if (!receivedLoadingProgressRef.current) {
        setLoadingProgress((p) =>
          p.done ? p : { ...p, percent: 100, stage: '正在点亮暗夜无主灯', done: true },
        )
      }
    }, 1500)
    return () => clearTimeout(timer)
  }, [dispatchCurrentProgress, engineReady, viewportActive])

  useEffect(() => {
    if (!mounted || typeof window === 'undefined') return undefined
    const syncViewportActive = () => {
      const next = stageIntersectingRef.current && trackIntersectingRef.current && !document.hidden
      setViewportActive((prev) => {
        if (prev === next) return prev
        if (twinHostRef.current?.isReady()) twinHostRef.current.setViewportActive(next)
        return next
      })
    }
    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.target === stageContainerRef.current)
              stageIntersectingRef.current = e.isIntersecting
            if (e.target === trackRef.current) trackIntersectingRef.current = e.isIntersecting
          }
          syncViewportActive()
        },
        { threshold: 0.01 },
      )
      if (stageContainerRef.current) observer.observe(stageContainerRef.current)
      if (trackRef.current) observer.observe(trackRef.current)
    }
    document.addEventListener('visibilitychange', syncViewportActive)
    return () => {
      observer?.disconnect()
      document.removeEventListener('visibilitychange', syncViewportActive)
    }
  }, [mounted, webglSupported, reducedMotion])

  const timePresets = isVilla ? VILLA_TIME_PRESETS : TIME_OF_DAY_PRESETS
  const weatherPresets = isVilla ? VILLA_WEATHER_PRESETS : HOME_WEATHER_PRESETS
  const scripts = isVilla ? VILLA_AUTOMATION_SCRIPTS : AUTOMATION_SCRIPTS
  const cameraPresets = isVilla ? VILLA_CAMERAS : HOME_CINEMA_CAMERA_PRESETS
  const timePreset = timePresets.find(({ id }) => id === activeTimeOfDay) ?? timePresets[0]
  const modePreset = MODE_MAP.get(activeMode) ?? HOME_MODE_PRESETS[0]
  const weatherPreset = weatherPresets.find(({ id }) => id === activeWeather) ?? weatherPresets[0]
  const inStage4LightingZone = visualProgress >= LIGHTING_ZONE_THRESHOLD
  const isFreeExplore = visualProgress >= FREE_EXPLORE_THRESHOLD
  const effectiveTheme: Twin3dStudioTheme = timePreset.theme
  const effectiveSolarHour = timePreset.solarHour
  const effectiveWeather: Twin3dWeatherType = weatherPreset.weather

  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const key = `${effectiveTheme}:${effectiveSolarHour}:${effectiveWeather}:${translucentWalls ? 1 : 0}`
    if (lastAppliedThemeKeyRef.current === key) return
    lastAppliedThemeKeyRef.current = key
    twinHostRef.current.setTheme(effectiveTheme, {
      solarHour: effectiveSolarHour,
      weather: effectiveWeather,
      translucentMode: translucentWalls,
    })
  }, [engineReady, effectiveTheme, effectiveSolarHour, effectiveWeather, translucentWalls])

  useEffect(() => {
    if (!engineReady || !twinHostRef.current || lastAppliedCommandSeqRef.current === commandSyncSeq)
      return
    lastAppliedCommandSeqRef.current = commandSyncSeq
    if (pendingCommandsRef.current.length)
      twinHostRef.current.sendCommands([...pendingCommandsRef.current])
    if (pendingTelemetryRef.current)
      twinHostRef.current.setTelemetryOverride(pendingTelemetryRef.current)
  }, [engineReady, commandSyncSeq])

  useEffect(() => {
    if (
      !engineReady ||
      !twinHostRef.current?.isReady() ||
      visualProgressRef.current < AUTOMATION_3D_READY_THRESHOLD
    )
      return
    if (pendingVillaSceneRef.current) {
      const queued = pendingVillaSceneRef.current
      pendingVillaSceneRef.current = null
      twinHostRef.current.setScene(queued)
    }
    const queuedCommands = pendingVillaCommandsRef.current.splice(0)
    if (queuedCommands.length) twinHostRef.current.sendCommands(queuedCommands)
    flushAutomation()
  }, [engineReady, visualProgress, flushAutomation])

  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const fh = inStage4LightingZone && showFloorHeatingXray
    const wifi = inStage4LightingZone && showWifiCoverage
    const key = `${fh ? 1 : 0}:${wifi ? 1 : 0}`
    if (lastAppliedOverlayKeyRef.current === key) return
    lastAppliedOverlayKeyRef.current = key
    twinHostRef.current.setFloorHeatingXray(fh, fh)
    twinHostRef.current.setWifiCoverage(wifi)
  }, [engineReady, inStage4LightingZone, showFloorHeatingXray, showWifiCoverage])

  useEffect(() => {
    if (!isFreeExplore) {
      if (focusedRoomId && !pendingFocusRoomRef.current) setFocusedRoomId(null)
      setSelectedPoint(null)
      return
    }
    if (engineReady && pendingFocusRoomRef.current && twinHostRef.current) {
      const target = pendingFocusRoomRef.current
      pendingFocusRoomRef.current = null
      twinHostRef.current.focusRoom(target)
    }
    if (engineReady && pendingCinemaCameraRef.current && twinHostRef.current) {
      const target = pendingCinemaCameraRef.current
      pendingCinemaCameraRef.current = null
      twinHostRef.current.setCinemaCamera(target)
    }
  }, [engineReady, focusedRoomId, isFreeExplore])

  const handleSelectTimeOfDay = useCallback(
    (timeId: TimeOfDayId) => {
      const target = timePresets.find(({ id }) => id === timeId)
      if (!target) return
      setActiveTimeOfDay(timeId)
      showToast(target.toastMessage)
    },
    [showToast, timePresets],
  )

  const handleSelectWeather = useCallback(
    (weatherId: HomeWeatherId) => {
      const target = weatherPresets.find(({ id }) => id === weatherId)
      if (!target) return
      setSelectedPoint(null)
      setActiveWeather(weatherId)
      setShowFloorHeatingXray(target.autoFloorHeatingXray)
      pendingCommandsRef.current = [...target.commands]
      pendingTelemetryRef.current = target.telemetry
      setCommandSyncSeq((v) => v + 1)
      showToast(target.toastMessage)
    },
    [showToast, weatherPresets],
  )

  const toggleSpatialOverlay = useCallback(
    (
      setter: React.Dispatch<React.SetStateAction<boolean>>,
      msg: (next: boolean) => string,
      onOff?: () => void,
    ) => {
      setter((prev) => {
        const next = !prev
        if (!next) onOff?.()
        showToast(msg(next))
        if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) scrollToProgress(1.0)
        return next
      })
    },
    [scrollToProgress, showToast],
  )

  const handleFocusRoom = useCallback(
    (roomId: string) => {
      setProposalOpen(false)
      setSelectedPoint(null)
      setFocusedRoomId(roomId)
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD && twinHostRef.current?.isReady()) {
        pendingFocusRoomRef.current = null
        twinHostRef.current.focusRoom(roomId)
      } else {
        pendingFocusRoomRef.current = roomId
        if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD)
          scrollToProgress(1.0, { fastSettle: true })
      }
    },
    [scrollToProgress],
  )

  const handleSelectDemo = useCallback(
    (next: HomeDemoId) => {
      if (next === demo) return
      const nextVilla = next === VILLA_PLAN_ID
      resetForDemo(nextVilla)
      handleCloseAutomationPlayer()
      resetVillaControls()
      setActiveAutomationScriptId(null)
      setActionToast(null)
      setProposalOpen(false)
      setSelectedPoint(null)
      setFocusedRoomId(null)
      setActiveCinemaCamera('overview')
      setMobileConsoleTab(nextVilla ? 'scene' : 'script')
      setActiveMode('home')
      setActiveTimeOfDay('night')
      setActiveWeather('clear')
      setTranslucentWalls(true)
      setShowFloorHeatingXray(false)
      setShowWifiCoverage(false)
      pendingFocusRoomRef.current = null
      pendingCinemaCameraRef.current = null
      pendingVillaCommandsRef.current = []
      pendingVillaSceneRef.current = null
      pendingReferencePreview.current = null
      const weather = nextVilla ? VILLA_WEATHER_PRESETS[0] : HOME_WEATHER_PRESETS[0]
      pendingCommandsRef.current = [...HOME_MODE_PRESETS[0].commands, ...weather.commands]
      pendingTelemetryRef.current = weather.telemetry
      lastAppliedCommandSeqRef.current = -1
      lastAppliedThemeKeyRef.current = null
      lastAppliedOverlayKeyRef.current = null
      receivedLoadingProgressRef.current = false
      engineReadyRef.current = false
      setEngineReady(false)
      setLoadingProgress(INITIAL_LOADING)
      const url = new URL(window.location.href)
      url.searchParams.delete('plan')
      if (nextVilla) url.searchParams.set('demo', next)
      else url.searchParams.delete('demo')
      window.history.replaceState(null, '', url)
      setDemo(next)
    },
    [
      demo,
      handleCloseAutomationPlayer,
      resetForDemo,
      resetVillaControls,
      setActiveAutomationScriptId,
    ],
  )

  const handlePreviewAutomationScript = useCallback(
    (script: AutomationScriptSpec, options?: { preserveExpanded?: boolean }) => {
      setProposalOpen(false)
      setSelectedPoint(null)
      setActionToast(null)
      if (script.previewMode) setActiveMode(script.previewMode)
      if (script.id === 'script-away-guard') setShowFloorHeatingXray(false)
      // #468：人·车·家剧本在全景大视野下直接演示，绝不强制 focusRoom 飞入近景
      playAutomation(script, options?.preserveExpanded)
      if (visualProgressRef.current < AUTOMATION_3D_READY_THRESHOLD)
        scrollToProgress(1.0, { fastSettle: true })
    },
    [playAutomation, scrollToProgress],
  )

  useEffect(() => {
    if (isVilla || !pendingReferencePreview.current) return
    const preview = pendingReferencePreview.current
    pendingReferencePreview.current = null
    if ('roomId' in preview) handleFocusRoom(preview.roomId)
    else handlePreviewAutomationScript(preview.script)
  }, [handleFocusRoom, handlePreviewAutomationScript, isVilla])

  const handleVillaCommand = useCallback(
    (command: Twin3dDeviceCommand, label: string) => {
      stopAutoPlay()
      handleCloseAutomationPlayer()
      setActiveAutomationScriptId(null)
      setProposalOpen(false)
      setSelectedPoint(null)
      recordVillaCommand(command)
      showToast(`${label} · ${twinHostRef.current?.isReady() ? '已发送指令' : '等待 3D 引擎就绪'}`)
      if (twinHostRef.current?.isReady()) twinHostRef.current.sendCommands([command])
      else pendingVillaCommandsRef.current.push(command)
      if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD)
        scrollToProgress(1.0, { fastSettle: true })
    },
    [
      handleCloseAutomationPlayer,
      recordVillaCommand,
      scrollToProgress,
      setActiveAutomationScriptId,
      showToast,
      stopAutoPlay,
    ],
  )

  const handleSelectVillaScene = useCallback(
    (scene: StandardTwin3dSceneSpec) => {
      stopAutoPlay()
      handleCloseAutomationPlayer()
      setActiveAutomationScriptId(null)
      setSelectedPoint(null)
      recordVillaCommand({ type: 'scene', sceneId: scene.sceneId })
      if (scene.turnsOffFloorHeating) setShowFloorHeatingXray(false)
      showToast(scene.summary, scene)
      if (twinHostRef.current?.isReady()) {
        pendingVillaSceneRef.current = null
        twinHostRef.current.setScene(scene.sceneId)
      } else {
        pendingVillaSceneRef.current = scene.sceneId
      }
      if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD)
        scrollToProgress(1.0, { fastSettle: true })
    },
    [
      handleCloseAutomationPlayer,
      recordVillaCommand,
      scrollToProgress,
      setActiveAutomationScriptId,
      showToast,
      stopAutoPlay,
    ],
  )

  villaAutoPlaySegueRef.current = () => {
    recordVillaCommand({ type: 'scene', sceneId: 'home' })
    if (twinHostRef.current?.isReady()) twinHostRef.current.setScene('home')
    if (VILLA_AUTOMATION_SCRIPTS[0]) handlePreviewAutomationScript(VILLA_AUTOMATION_SCRIPTS[0])
  }

  const handleSelectCinemaCamera = useCallback(
    (preset: string) => {
      if (preset !== 'overview' && VILLA_CAMERAS.some(({ id }) => id === preset)) {
        pendingCinemaCameraRef.current = null
        handleFocusRoom(preset)
        return
      }
      if (
        preset !== 'overview' &&
        preset !== 'living_golden' &&
        preset !== 'master_mood' &&
        preset !== 'kitchen_bath'
      )
        return
      const meta = CINEMA_CAMERA_MAP.get(preset)
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
      setActiveCinemaCamera(preset)
      if (meta) showToast(meta.toastMessage)
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD && twinHostRef.current?.isReady()) {
        pendingCinemaCameraRef.current = null
        twinHostRef.current.setCinemaCamera(preset)
      } else {
        pendingCinemaCameraRef.current = preset
        if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD)
          scrollToProgress(1.0, { fastSettle: true })
      }
    },
    [handleFocusRoom, scrollToProgress, showToast],
  )

  const handleLoadingProgress = useCallback((msg: Twin3dOutboundLoadingProgress) => {
    receivedLoadingProgressRef.current = true
    setLoadingProgress({
      percent: Math.max(0, Math.min(100, Math.round(msg.percent))),
      stage: msg.stage || (msg.done ? '正在点亮暗夜无主灯' : '正在加载精选家居模型'),
      loadedCount: msg.loadedCount,
      totalCount: msg.totalCount,
      done: msg.done,
    })
  }, [])

  const handleDeviceToggled = useCallback(
    (msg: Twin3dOutboundDeviceToggled) => {
      onVehicleCommandFeedback(msg)
      showToast(msg.actionText)
    },
    [onVehicleCommandFeedback, showToast],
  )

  const currentStage = useMemo(() => resolveHeroMorphStage(visualProgress), [visualProgress])
  const currentLayer = useMemo(() => resolveHeroMorphLayer(visualProgress), [visualProgress])
  const engineProgress = useMemo(() => mapScrollToEngineProgress(visualProgress), [visualProgress])
  const activeEcosystemPlan = useMemo(
    () => getQuoteEcosystemPlan(activeEcosystemId),
    [activeEcosystemId],
  )
  const referenceTotal = useMemo(
    () => computeEcosystemGrandTotal(activeEcosystemPlan),
    [activeEcosystemPlan],
  )
  const focusedRoom = focusedRoomId ? (ROOM_MAP.get(focusedRoomId) ?? null) : null
  const effectiveCinemaCamera =
    isVilla && focusedRoomId && VILLA_CAMERAS.some(({ id }) => id === focusedRoomId)
      ? focusedRoomId
      : activeCinemaCamera

  const isDarkChrome = timePreset.darkChrome
  const mountRealEngine = mounted && (!reducedMotion || isVilla) && webglSupported
  const isConfirmedFallback = mounted && !mountRealEngine
  const allowDirect3dInteract = mountRealEngine && engineReady && isFreeExplore && !proposalOpen

  useEffect(() => {
    if (!mountRealEngine || loadingProgress.done) return undefined
    const timer = setTimeout(() => {
      setLoadingProgress((p) =>
        p.done ? p : { ...p, percent: 100, stage: '已切入实时展厅', done: true },
      )
    }, 15_000)
    return () => clearTimeout(timer)
  }, [demo, loadingProgress.done, mountRealEngine])

  const activePlayerScript = automationPlayback
    ? (AUTOMATION_SCRIPT_MAP.get(automationPlayback.scriptId) ?? null)
    : null
  const activeDeviceSummary =
    (activeAutomationScriptId
      ? AUTOMATION_SCRIPT_MAP.get(activeAutomationScriptId)?.previewSummary
      : undefined) ?? modePreset.deviceSummary

  const winAsset = pickDesktopAsset(desktopReleases.windows, 'x64')
  const macArmAsset = pickDesktopAsset(desktopReleases.mac, 'arm64', true)
  const macX64Asset = pickDesktopAsset(desktopReleases.mac, 'x64', true)
  const macFallbackAsset =
    desktopReleases.mac && !macArmAsset && !macX64Asset
      ? pickDesktopAsset(desktopReleases.mac, 'arm64')
      : null
  const desktopLinks = buildDesktopDownloadLinks({
    winAsset,
    macArmAsset,
    macX64Asset,
    macFallbackAsset,
  })
  const desktopVersion = desktopReleases.windows?.version || desktopReleases.mac?.version || null

  const chrome = resolveHomeChrome(isDarkChrome)
  const showReplayIcon = isFreeExplore && (!isVilla || villaAutoPlayCompleted)
  const hudModel: HomeStageHudModel = {
    isVilla,
    isFreeExplore,
    inStage4LightingZone,
    currentStage,
    currentLayer,
    progressPct: Math.round(visualProgress * 100),
    progressPctRef,
    progressLineRef,
    isAutoPlaying,
    showReplayIcon,
    autoPlayLabel: isAutoPlaying ? '暂停' : showReplayIcon ? '重播' : '自动演进',
    timePresets,
    weatherPresets,
    scripts,
    cameraPresets,
    timePreset,
    weatherPreset,
    activeDeviceSummary,
    activeTimeOfDay,
    activeWeather,
    activeVillaScene: villaControls.scene,
    villaControls,
    activeAutomationScriptId,
    focusedRoomId,
    activeCinemaCamera,
    overlayItems: [
      {
        action: 'toggle-translucent-walls',
        label: '透视墙',
        active: translucentWalls,
        onClick: () =>
          toggleSpatialOverlay(setTranslucentWalls, (next) =>
            next ? '透视墙已开启 · 穿墙查看全屋结构与设备运行' : '透视墙已关闭 · 恢复建筑实体墙面',
          ),
      },
      {
        action: 'toggle-floor-heating',
        label: '地暖',
        active: showFloorHeatingXray,
        onClick: () =>
          toggleSpatialOverlay(
            setShowFloorHeatingXray,
            (next) =>
              next ? '水地暖透视已开启 · 全屋暖橙盘管与地面热辐射点亮' : '水地暖透视已关闭',
            () => {
              if (activeWeather !== 'snow')
                twinHostRef.current?.sendCommands([{ type: 'floor_heating_all', on: false }])
            },
          ),
      },
      {
        action: 'toggle-wifi-coverage',
        label: 'Wi-Fi',
        active: showWifiCoverage,
        onClick: () =>
          toggleSpatialOverlay(setShowWifiCoverage, (next) =>
            next
              ? isVilla
                ? 'Wi-Fi 覆盖已开启'
                : 'Wi-Fi 覆盖已开启 · 7 节点外墙实裁柔和信号光域（0 越界）'
              : 'Wi-Fi 覆盖已关闭',
          ),
      },
    ],
    activeEcosystemPlan,
    referenceTotal,
    desktopAllowed,
    desktopLinks,
    mobileConsoleTab,
    demoSwitcher: <HomeDemoSwitcher selected={demo} onSelect={handleSelectDemo} chrome={chrome} />,
    chrome,
    onSelectMobileTab: setMobileConsoleTab,
    onJumpProgress: (p) => scrollToProgress(p),
    onToggleAutoPlay: handleToggleAutoPlay,
    onSelectTime: handleSelectTimeOfDay,
    onSelectWeather: handleSelectWeather,
    onSelectVillaScene: handleSelectVillaScene,
    onVillaCommand: handleVillaCommand,
    onPreviewScript: handlePreviewAutomationScript,
    onSelectCamera: handleSelectCinemaCamera,
    onOpenProposal: () => setProposalOpen(true),
  }

  return (
    <div
      ref={rootElRef}
      data-slot="apple-home-studio"
      data-demo={demo}
      data-stage={currentStage.id}
      data-morph-layer={currentLayer.id}
      data-dark-stage={isDarkChrome ? 'true' : 'false'}
      data-visual-progress={visualProgress.toFixed(3)}
      data-engine-progress={engineProgress.toFixed(3)}
      data-free-explore={isFreeExplore ? 'true' : 'false'}
      data-time-of-day={activeTimeOfDay}
      data-mode={activeMode}
      data-standard-scene={isVilla ? villaControls.scene : ''}
      data-auto-playing={isAutoPlaying ? 'true' : 'false'}
      data-active-script={activeAutomationScriptId ?? ''}
      data-weather={activeWeather}
      data-translucent={translucentWalls ? 'true' : 'false'}
      data-floor-heating={showFloorHeatingXray ? 'true' : 'false'}
      data-wifi-coverage={showWifiCoverage ? 'true' : 'false'}
      data-focused-room={focusedRoomId ?? ''}
      data-cinema-camera={effectiveCinemaCamera}
      data-viewport-active={viewportActive ? 'true' : 'false'}
      data-loading-percent={String(loadingProgress.percent)}
      data-loading-done={loadingProgress.done ? 'true' : 'false'}
      data-ecosystem={activeEcosystemId}
      data-liquid-refraction="gpu-css"
      className={`apple-home-font fm-hud-stage relative min-h-screen transition-colors duration-500 selection:bg-[#DFC293]/30 selection:text-[#F4F1EA] ${OUTER_BG_BY_THEME[effectiveTheme]}`}
    >
      {!isVilla && !(mountRealEngine && engineReady) && (
        <ReferenceFallbackStage
          isDark={isDarkChrome}
          visualMode3d={showFloorHeatingXray ? 'heating' : isDarkChrome ? 'night' : 'day'}
          isFallback={isConfirmedFallback}
        />
      )}
      {isVilla && isConfirmedFallback && (
        <p
          role="status"
          className={`fixed inset-x-0 top-1/2 text-center text-sm ${chrome.textPrimary}`}
        >
          当前环境无法加载交互式 3D 别墅。
        </p>
      )}

      {mountRealEngine && (
        <div
          ref={stageContainerRef}
          data-slot="hero-twin3d-stage"
          className={`fixed inset-0 z-10 transition-opacity duration-500 ${
            engineReady ? 'opacity-100' : 'opacity-0'
          } ${allowDirect3dInteract ? 'pointer-events-auto' : 'pointer-events-none'}`}
        >
          <Twin3dIframeViewport
            key={demo}
            ref={twinHostRef}
            mode="hero"
            payload={null}
            plan={demo}
            initialViewMode={isVilla ? '3d' : '2d'}
            initialTheme="night"
            interactive={true}
            intro={false}
            className="h-full w-full rounded-none border-0 bg-transparent"
            iframeClassName="h-full min-h-full lg:h-full"
            onReady={() => {
              engineReadyRef.current = true
              setEngineReady(true)
            }}
            onRoomSelected={(roomId) => setFocusedRoomId(roomId === 'all' ? null : roomId)}
            onPointSelected={(msg) => setSelectedPoint(msg.pointId ? msg : null)}
            onDeviceToggled={handleDeviceToggled}
            onLoadingProgress={handleLoadingProgress}
            onHeroWheel={handleHeroWheel}
          />
        </div>
      )}

      {!isConfirmedFallback && (
        <HomeLuxuryPreloader
          key={demo}
          percent={loadingProgress.percent}
          stage={loadingProgress.stage}
          done={loadingProgress.done}
          isVilla={isVilla}
          loadedCount={loadingProgress.loadedCount}
          totalCount={loadingProgress.totalCount}
          reducedMotion={reducedMotion}
        />
      )}

      {!proposalOpen && (
        <TopStageBanners
          isVilla={isVilla}
          inStage4LightingZone={inStage4LightingZone}
          focusedRoomName={focusedRoom?.name ?? null}
          activePlayerScript={activePlayerScript}
          automationPlayback={automationPlayback}
          automationPlayerExpanded={automationPlayerExpanded}
          engineReady={engineReady}
          actionToast={actionToast}
          timePreset={timePreset}
          weatherPreset={weatherPreset}
          chrome={chrome}
          onResetPanoramic={() => {
            pendingFocusRoomRef.current = null
            pendingCinemaCameraRef.current = null
            setFocusedRoomId(null)
            setActiveCinemaCamera('overview')
            setSelectedPoint(null)
            twinHostRef.current?.setCinemaCamera('overview')
          }}
          onToggleExpand={() => setAutomationPlayerExpanded((prev) => !prev)}
          onReplay={() => {
            const script = automationPlayback
              ? AUTOMATION_SCRIPT_MAP.get(automationPlayback.scriptId)
              : null
            if (script) handlePreviewAutomationScript(script, { preserveExpanded: true })
          }}
          onClosePlayer={handleCloseAutomationPlayer}
        />
      )}

      {selectedPoint && !proposalOpen && (
        <SelectedPointCard
          point={selectedPoint}
          roomName={
            selectedPoint.roomId ? (ROOM_MAP.get(selectedPoint.roomId)?.name ?? null) : null
          }
          isVilla={isVilla}
          chrome={chrome}
          onOpenProposal={() => setProposalOpen(true)}
          onClose={() => setSelectedPoint(null)}
        />
      )}

      <HomeStageChrome s={hudModel} showCameraDock={!proposalOpen && !selectedPoint} />

      <main>
        <div
          ref={trackRef}
          data-slot="hero-scroll-track"
          className={`pointer-events-none relative z-0 ${isVilla ? 'h-dvh' : 'h-[880vh] lg:h-[1080vh]'}`}
          aria-hidden="true"
        />
      </main>

      <footer
        data-slot="home-icp-footer"
        className="pointer-events-none fixed inset-x-0 bottom-1.5 z-20 flex justify-center px-4 lg:bottom-2.5"
      >
        <p
          className={`pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 text-[11px] leading-tight ${chrome.textSecondary}`}
        >
          <span>
            © {new Date().getFullYear()} {COMPANY_NAME}
          </span>
          <span aria-hidden="true">·</span>
          <IcpFilingLink className={`hover:underline underline-offset-2 ${chrome.textSecondary}`} />
        </p>
      </footer>

      {proposalOpen && (
        <ProposalDrawer
          isDarkChrome={isDarkChrome}
          referenceSample={isVilla}
          ecosystemId={activeEcosystemId}
          onEcosystemChange={setActiveEcosystemId}
          quoteMode={quoteMode}
          onQuoteModeChange={setQuoteMode}
          focusedRoomId={focusedRoomId}
          onClose={() => setProposalOpen(false)}
          onReturnTo3D={() => {
            setProposalOpen(false)
            if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) scrollToProgress(1.0)
          }}
          onFocusRoom={(roomId) => {
            if (isVilla) {
              handleSelectDemo(REFERENCE_RESIDENCE_PLAN_ID)
              pendingReferencePreview.current = { roomId }
            } else handleFocusRoom(roomId)
          }}
          onPreviewAutomationScript={(script) => {
            if (isVilla) {
              handleSelectDemo(REFERENCE_RESIDENCE_PLAN_ID)
              pendingReferencePreview.current = { script }
            } else handlePreviewAutomationScript(script)
          }}
          desktopVersion={desktopVersion}
          hasDesktopRelease={desktopLinks.length > 0}
          winAsset={winAsset}
          macArmAsset={macArmAsset}
          wechatQrUrl={wechatQrUrl}
          wechatQrCaption={wechatQrCaption}
        />
      )}
    </div>
  )
}
