'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudRain,
  Download,
  FileText,
  Film,
  Flame,
  Home,
  MapPin,
  Moon,
  Move3d,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Sunset,
  X,
  Zap,
} from 'lucide-react'

import { IcpFilingLink } from '@/components/landing/landing-chrome'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import {
  DESKTOP_DOWNLOADS_PATH,
  pickDesktopAsset,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'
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

import {
  HomeDemoSwitcher,
  VillaMobileEvolutionBar,
  VillaMobileStandardScenes,
  VillaQuickControls,
  VillaScriptList,
  VillaStandardScenes,
} from './home-demo-controls'
import { ProposalDrawer } from './proposal-drawer'
import { ReferenceFallbackStage } from './reference-fallback-stage'
import {
  AUTOMATION_SCRIPTS,
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  FREE_EXPLORE_THRESHOLD,
  HERO_MORPH_LAYERS,
  HERO_MORPH_STAGES,
  HOME_CINEMA_CAMERA_PRESETS,
  HOME_MODE_PRESETS,
  HOME_WEATHER_PRESETS,
  LIGHTING_ZONE_THRESHOLD,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_ROOMS,
  TIME_OF_DAY_PRESETS,
  computeEcosystemGrandTotal,
  formatCny,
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
import { AUTOMATION_3D_READY_THRESHOLD, useStageAutomation } from './use-stage-automation'
import {
  VILLA_AUTOMATION_SCRIPTS,
  VILLA_CAMERAS,
  VILLA_METRICS,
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

const STAGE_METRICS = [
  { value: '113.4 m²', label: '建筑格局', activeFromStage: 0 },
  { value: '10 区', label: '功能分区', activeFromStage: 0 },
  { value: '28 件', label: '定制与软装', activeFromStage: 1 },
  { value: '58 处', label: '智能点位', activeFromStage: 3 },
] as const

/** 宿主仪式感节奏控速器参数（#397 项 7）：前向最大 0.105/s（完整 0→100% 约 9.5 秒从容欣赏 6 层演进，随时可暂停），回卷最大 0.24/s */
const MAX_FORWARD_RATE = 0.105
const MAX_BACKWARD_RATE = 0.24
const PACEMAKER_DAMPING = 4.2
/** 点击自动化剧本且进度未到 3D 区时平滑快速切入 3D 态的速率（约 0.65s 从 0 滑到 1.0） */
const FAST_SETTLE_RATE = 1.55
const FAST_SETTLE_DAMPING = 10.0
const TIME_OF_DAY_ICONS: Record<TimeOfDayId, typeof Sun> = {
  day: Sun,
  sunset: Sunset,
  night: Moon,
  dawn: Sun,
}

const SCRIPT_ICONS: Record<string, typeof Home> = {
  'script-welcome-home': Home,
  'script-cinema': Film,
  'script-guest-welcome': Sparkles,
  'script-gentle-night': Moon,
  'script-away-guard': ShieldCheck,
  'script-kitchen-safety': Flame,
}

const WEATHER_ICONS: Record<HomeWeatherId, typeof Sun> = {
  clear: Sun,
  cloudy: Cloud,
  rain: CloudRain,
  snow: Snowflake,
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) return false
    const ext = gl.getExtension('WEBGL_lose_context')
    ext?.loseContext()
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

/**
 * 繁梦空间官网首页 —— 唯一、完整的 Apple 实景 3D 展厅（时段天光 × 天气情境 × 6 套自动化剧本逐条演示 × 空间透视 × 方案抽屉联动）。
 *
 * 核心体验与架构原则：
 * 1. `<main>` 仅保留 2D→3D 滚动演进轨道（桌面 `1080vh` / 移动 `880vh`），滚到 `100%` 即停在全屏 3D 自由探索；
 * 2. 控制台极简聚焦 4 组高频实用模块：时段天光（日间 / 黄昏 / 夜间）、天气情境（晴朗 / 细雨 / 飘雪）、
 *    自动化剧本逐条演示（6 键 2×3）与空间透视（透视墙 / 地暖 / Wi-Fi）；3D 画布内 12 类用电设备直点互动完整保留；
 * 3. 方案抽屉内的每条报价行与 10 间功能区卡片均可点击直达 3D 对应房间聚焦，自动化剧本支持主页顶部毛玻璃实时演播卡逐条同步联动；
 * 4. 严格守住 `e2e/smoke.mjs`、桌面端发布契约、零禁止词与全站公网 ICP 备案号要求。
 */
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
  const trackRef = useRef<HTMLDivElement>(null)
  const hostReactRenderCountRef = useRef<number>(0)

  const [demo, setDemo] = useState(initialDemo)
  const isVilla = demo === VILLA_PLAN_ID
  const isVillaRef = useRef(isVilla)
  isVillaRef.current = isVilla
  const [visualProgress, setVisualProgress] = useState(isVilla ? 1 : 0)
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false)
  const [villaAutoPlayCompleted, setVillaAutoPlayCompleted] = useState<boolean>(false)
  const [activeVillaScene, setActiveVillaScene] = useState<Twin3dSceneId>('home')
  const [proposalOpen, setProposalOpen] = useState<boolean>(false)

  // 极简 4 维解耦控制状态：时段（默认夜间） × 天气（晴朗/细雨/飘雪） × 自动化剧本逐条演示（6 套） × 空间透视（透视墙/地暖/Wi-Fi）
  const [activeTimeOfDay, setActiveTimeOfDay] = useState<TimeOfDayId>('night')
  const [activeMode, setActiveMode] = useState<HomeModeId>('home')
  const [activeWeather, setActiveWeather] = useState<HomeWeatherId>('clear')
  const [translucentWalls, setTranslucentWalls] = useState<boolean>(true)
  const [showFloorHeatingXray, setShowFloorHeatingXray] = useState<boolean>(false)
  const [showWifiCoverage, setShowWifiCoverage] = useState<boolean>(false)
  const [commandSyncSeq, setCommandSyncSeq] = useState<number>(0)

  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(null)
  const [activeCinemaCamera, setActiveCinemaCamera] = useState<Twin3dCinemaCameraPreset>('overview')
  const [selectedPoint, setSelectedPoint] = useState<Twin3dOutboundPointSelected | null>(null)
  const [actionToast, setActionToast] = useState<{ id: number; text: string } | null>(null)
  const [mobileConsoleTab, setMobileConsoleTab] = useState<
    'scene' | 'time' | 'script' | 'weather' | 'overlay' | 'camera' | 'garage'
  >(isVilla ? 'scene' : 'script')

  const [activeEcosystemId, setActiveEcosystemId] = useState<QuoteEcosystemId>(
    DEFAULT_QUOTE_ECOSYSTEM_ID,
  )
  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const [mounted, setMounted] = useState<boolean>(false)
  const [reducedMotion, setReducedMotion] = useState<boolean>(false)
  const [webglSupported, setWebglSupported] = useState<boolean>(false)
  const [engineReady, setEngineReady] = useState<boolean>(false)
  const [viewportActive, setViewportActive] = useState<boolean>(true)
  const [loadingProgress, setLoadingProgress] = useState(INITIAL_LOADING)

  const scrollTargetRef = useRef(isVilla ? 1 : 0)
  const visualProgressRef = useRef(isVilla ? 1 : 0)
  const lastUiVisualRef = useRef(isVilla ? 1 : 0)
  const lastDispatchedProgressRef = useRef<number>(-1)
  const lastAppliedThemeKeyRef = useRef<string | null>(null)
  const lastAppliedOverlayKeyRef = useRef<string | null>(null)
  const lastAppliedCommandSeqRef = useRef<number>(-1)
  const pendingCommandsRef = useRef<readonly Twin3dDeviceCommand[]>([
    ...HOME_MODE_PRESETS[0].commands,
    ...HOME_WEATHER_PRESETS[0].commands,
  ])
  const pendingTelemetryRef = useRef<Twin3dTelemetryOverride>(
    (isVilla ? VILLA_WEATHER_PRESETS : HOME_WEATHER_PRESETS)[0].telemetry,
  )
  const pendingFocusRoomRef = useRef<string | null>(null)
  const pendingCinemaCameraRef = useRef<Twin3dCinemaCameraPreset | null>(null)
  const receivedLoadingProgressRef = useRef<boolean>(false)
  const stageIntersectingRef = useRef<boolean>(true)
  const trackIntersectingRef = useRef<boolean>(true)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fastSettleTo3dRef = useRef<boolean>(false)
  const engineReadyRef = useRef<boolean>(false)
  const pendingVillaCommandsRef = useRef<Twin3dDeviceCommand[]>([])
  const pendingVillaSceneRef = useRef<Twin3dSceneId | null>(null)
  const villaAutoPlaySegueRef = useRef<(() => void) | null>(null)
  const pendingReferencePreview = useRef<
    { roomId: string } | { script: AutomationScriptSpec } | null
  >(null)
  const isAutoPlayingRef = useRef<boolean>(false)
  const reducedMotionRef = useRef<boolean>(false)
  const pacemakerRafRef = useRef<number>(0)
  const pacemakerLastMsRef = useRef<number>(0)
  const prevProgrammaticScrollYRef = useRef<number | null>(null)
  const lastProgrammaticScrollYRef = useRef<number | null>(null)
  const autoPlayStartedAtRef = useRef<number>(0)

  reducedMotionRef.current = reducedMotion
  engineReadyRef.current = engineReady
  const {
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

  const showToast = useCallback((text: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }
    const id = Date.now()
    setActionToast({ id, text })
    toastTimerRef.current = setTimeout(() => {
      setActionToast((cur) => (cur?.id === id ? null : cur))
    }, 3200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const getTrackSpan = useCallback((): number => {
    if (typeof window === 'undefined') return 1
    const trackEl = trackRef.current
    const trackSpan =
      trackEl && trackEl.offsetHeight > window.innerHeight
        ? trackEl.offsetHeight - window.innerHeight
        : Math.max(1, window.innerHeight * 9.8)
    const docMaxScroll = document.documentElement.scrollHeight - window.innerHeight
    if (docMaxScroll > 0) {
      return Math.max(1, Math.floor(Math.min(trackSpan, docMaxScroll)))
    }
    return Math.max(1, Math.floor(trackSpan))
  }, [])

  useEffect(() => {
    hostReactRenderCountRef.current += 1
    if (typeof window !== 'undefined') {
      ;(window as unknown as Record<string, unknown>).__HOST_REACT_RENDERS__ =
        hostReactRenderCountRef.current
    }
  })

  const pushHeroProgress = useCallback(
    (nextP: number, force = false) => {
      const clamped = Math.max(0, Math.min(1, nextP))
      const engineP = mapScrollToEngineProgress(clamped)
      visualProgressRef.current = clamped

      // 百分比文本与 data-visual-progress / data-engine-progress 直接走 DOM ref 写入，彻底消除 0→100% 滚动期间 300+ 次 React 全量重渲染
      if (progressPctRef.current) {
        progressPctRef.current.textContent = `${Math.round(clamped * 100)}%`
      }
      if (rootElRef.current) {
        rootElRef.current.setAttribute('data-visual-progress', clamped.toFixed(3))
        rootElRef.current.setAttribute('data-engine-progress', engineP.toFixed(3))
      }

      if (twinHostRef.current?.isReady()) {
        if (force || Math.abs(lastDispatchedProgressRef.current - engineP) >= 0.00025) {
          lastDispatchedProgressRef.current = engineP
          twinHostRef.current.setHeroProgress(engineP)
        }
      }

      const prevUi = lastUiVisualRef.current
      const crossedFreeExplore =
        clamped >= FREE_EXPLORE_THRESHOLD !== prevUi >= FREE_EXPLORE_THRESHOLD
      const crossedAutomationReady =
        clamped >= AUTOMATION_3D_READY_THRESHOLD !== prevUi >= AUTOMATION_3D_READY_THRESHOLD
      const crossedStage = resolveHeroMorphStage(clamped).id !== resolveHeroMorphStage(prevUi).id
      const crossedLayer = resolveHeroMorphLayer(clamped).id !== resolveHeroMorphLayer(prevUi).id
      const crossedLightingZone =
        clamped >= LIGHTING_ZONE_THRESHOLD !== prevUi >= LIGHTING_ZONE_THRESHOLD
      const hitEndpoints = (clamped === 0 && prevUi !== 0) || (clamped === 1 && prevUi !== 1)

      if (clamped >= AUTOMATION_3D_READY_THRESHOLD) flushAutomation()

      if (
        force ||
        crossedFreeExplore ||
        crossedAutomationReady ||
        crossedStage ||
        crossedLayer ||
        crossedLightingZone ||
        hitEndpoints
      ) {
        lastUiVisualRef.current = clamped
        setVisualProgress(clamped)
      }
    },
    [flushAutomation],
  )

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
          const span = getTrackSpan()
          const targetScrollY = Math.round(nextTarget * span)
          prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? targetScrollY
          lastProgrammaticScrollYRef.current = targetScrollY
          window.scrollTo({ top: targetScrollY, behavior: 'auto' })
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
        const useFastSettle = fastSettleTo3dRef.current && diff > 0
        const damping = useFastSettle ? FAST_SETTLE_DAMPING : PACEMAKER_DAMPING
        const rawStep = diff * (1 - Math.exp(-damping * dt))
        const maxRate = useFastSettle
          ? FAST_SETTLE_RATE
          : diff > 0
            ? MAX_FORWARD_RATE
            : MAX_BACKWARD_RATE
        const maxStep = maxRate * dt
        const clampedStep = Math.sign(rawStep) * Math.min(Math.abs(rawStep), maxStep)
        next = Math.max(0, Math.min(1, cur + clampedStep))
        if (Math.abs(target - next) < 0.0005) {
          fastSettleTo3dRef.current = false
        }
      }

      pushHeroProgress(next)

      if (isAutoPlayingRef.current && next >= 0.999 && target >= 0.999) {
        if (!isVillaRef.current) {
          const span = getTrackSpan()
          const finalScrollY = Math.round(span)
          prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? finalScrollY
          lastProgrammaticScrollYRef.current = finalScrollY
          window.scrollTo({ top: finalScrollY, behavior: 'auto' })
        }
        pushHeroProgress(1, true)
        isAutoPlayingRef.current = false
        setIsAutoPlaying(false)
        if (isVillaRef.current) {
          setVillaAutoPlayCompleted(true)
          villaAutoPlaySegueRef.current?.()
        }
        return
      }

      if (isAutoPlayingRef.current || Math.abs(scrollTargetRef.current - next) >= 0.00025) {
        pacemakerRafRef.current = window.requestAnimationFrame(tick)
      }
    }

    pacemakerRafRef.current = window.requestAnimationFrame(tick)
  }, [getTrackSpan, pushHeroProgress])

  const stopAutoPlay = useCallback(() => {
    if (!isAutoPlayingRef.current) return
    isAutoPlayingRef.current = false
    if (isVillaRef.current) {
      scrollTargetRef.current = visualProgressRef.current
      if (pacemakerRafRef.current) {
        window.cancelAnimationFrame(pacemakerRafRef.current)
        pacemakerRafRef.current = 0
      }
      lastUiVisualRef.current = visualProgressRef.current
      setVisualProgress(visualProgressRef.current)
    }
    prevProgrammaticScrollYRef.current = null
    lastProgrammaticScrollYRef.current = null
    setIsAutoPlaying(false)
  }, [])

  useEffect(() => {
    return () => {
      if (pacemakerRafRef.current) {
        window.cancelAnimationFrame(pacemakerRafRef.current)
        pacemakerRafRef.current = 0
      }
    }
  }, [])

  // 客户端初始化：检测 WebGL 与 prefers-reduced-motion
  useEffect(() => {
    setMounted(true)
    setWebglSupported(detectWebGLSupport())
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    if (mq) {
      setReducedMotion(mq.matches)
      const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
      mq.addEventListener?.('change', onChange)
      return () => mq.removeEventListener?.('change', onChange)
    }
    return undefined
  }, [])

  // 滚动进度监听 → 驱动宿主控速器平滑逼近目标进度；手动交互随时接管自动演进
  useEffect(() => {
    if (isVilla) return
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
        const inStartupGrace = performance.now() - autoPlayStartedAtRef.current <= 180
        if (nearExpected || withinRecentStep || inStartupGrace) {
          return
        }
        stopAutoPlay()
      }
      const nextTarget = Math.max(0, Math.min(1, currentScrollY / span))
      scrollTargetRef.current = nextTarget
      ensurePacemakerRunning()
    }

    const onManualInput = () => {
      fastSettleTo3dRef.current = false
      if (isAutoPlayingRef.current) {
        stopAutoPlay()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        onManualInput()
      }
    }

    const initialSpan = getTrackSpan()
    const initialP = Math.max(0, Math.min(1, window.scrollY / initialSpan))
    scrollTargetRef.current = initialP
    pushHeroProgress(initialP, true)

    window.addEventListener('scroll', syncScrollTarget, { passive: true })
    window.addEventListener('resize', syncScrollTarget, { passive: true })
    window.addEventListener('wheel', onManualInput, { passive: true })
    window.addEventListener('touchstart', onManualInput, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      if (pacemakerRafRef.current) {
        window.cancelAnimationFrame(pacemakerRafRef.current)
        pacemakerRafRef.current = 0
      }
      window.removeEventListener('scroll', syncScrollTarget)
      window.removeEventListener('resize', syncScrollTarget)
      window.removeEventListener('wheel', onManualInput)
      window.removeEventListener('touchstart', onManualInput)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [ensurePacemakerRunning, getTrackSpan, isVilla, pushHeroProgress, stopAutoPlay])

  // 方案抽屉打开时支持 Esc 关闭
  useEffect(() => {
    if (!proposalOpen) return undefined
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProposalOpen(false)
      }
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [proposalOpen])

  // 引擎就绪后立即同步当前重映射后的引擎进度与视口活跃状态；若无外部精模上报则毫秒收口加载进度条（绝不人为假等）
  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const engineP = mapScrollToEngineProgress(visualProgressRef.current)
    lastDispatchedProgressRef.current = engineP
    twinHostRef.current.setHeroProgress(engineP)
    twinHostRef.current.setViewportActive(viewportActive)

    if (receivedLoadingProgressRef.current) return undefined
    const fallbackTimer = setTimeout(() => {
      if (!receivedLoadingProgressRef.current) {
        setLoadingProgress((prev) =>
          prev.done
            ? prev
            : {
                ...prev,
                percent: 100,
                stage: '正在点亮暗夜无主灯',
                done: true,
              },
        )
      }
    }, 120)
    return () => clearTimeout(fallbackTimer)
  }, [engineReady, viewportActive])

  // 视口外自动暂停渲染：监听 3D 舞台容器与滚动轨道相交状态 + 页面可见性，滚离 3D 区域即通知 twin-3d 休眠 RAF
  useEffect(() => {
    if (!mounted || typeof window === 'undefined') return undefined

    const syncViewportActive = () => {
      const next = stageIntersectingRef.current && trackIntersectingRef.current && !document.hidden
      setViewportActive((prev) => {
        if (prev === next) return prev
        if (twinHostRef.current?.isReady()) {
          twinHostRef.current.setViewportActive(next)
        }
        return next
      })
    }

    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.target === stageContainerRef.current) {
              stageIntersectingRef.current = entry.isIntersecting
            }
            if (entry.target === trackRef.current) {
              trackIntersectingRef.current = entry.isIntersecting
            }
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

  // 严格解耦与默认黑夜透明墙铁律（#397 项 5）：
  // - 首次进入与 2D→3D 全程保持默认黑夜 + 墙面透明，绝不闪白昼；
  // - effectiveTheme / effectiveSolarHour 仅由第一行「时段（日间/黄昏/夜间）」决定，模式与天气绝不改写；
  // - effectiveWeather 仅由第三行「天气（晴朗/细雨/飘雪）」决定；
  const effectiveTheme: Twin3dStudioTheme = timePreset.theme
  const effectiveSolarHour: number = timePreset.solarHour
  const effectiveWeather: Twin3dWeatherType = weatherPreset.weather
  const effectiveTranslucent: boolean = translucentWalls

  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const themeKey = `${effectiveTheme}:${effectiveSolarHour}:${effectiveWeather}:${effectiveTranslucent ? 1 : 0}`
    if (lastAppliedThemeKeyRef.current === themeKey) return
    lastAppliedThemeKeyRef.current = themeKey

    twinHostRef.current.setTheme(effectiveTheme, {
      solarHour: effectiveSolarHour,
      weather: effectiveWeather,
      translucentMode: effectiveTranslucent,
    })
  }, [engineReady, effectiveTheme, effectiveSolarHour, effectiveWeather, effectiveTranslucent])

  // 季节与场景设备指令 + 部屋温湿度遥测覆盖同步
  useEffect(() => {
    // 场景/天气/剧本指令在任意滚动进度下立即下发生效，绝不为此强行改写滚动位置或相机
    if (!engineReady || !twinHostRef.current) return
    if (lastAppliedCommandSeqRef.current === commandSyncSeq) return
    lastAppliedCommandSeqRef.current = commandSyncSeq

    // 剧本步骤在 executeAutomationStep 内即时直发，这里只负责天气/模式等非剧本指令；
    // 因此无需按 pendingAutomationRef 拦截，否则 waiting_3d 期间切换的天气指令会被吞掉。
    if (pendingCommandsRef.current.length > 0) {
      twinHostRef.current.sendCommands([...pendingCommandsRef.current])
    }
    if (pendingTelemetryRef.current) {
      twinHostRef.current.setTelemetryOverride(pendingTelemetryRef.current)
    }
  }, [engineReady, commandSyncSeq])

  // 冷启动排队剧本：严格等待 3D 引擎就绪且进入 3D 自由探索区后，从第 1 步按原节奏逐条派发，零丢失、绝不提前置完成
  useEffect(() => {
    if (!engineReady || !twinHostRef.current?.isReady()) return
    if (visualProgressRef.current < AUTOMATION_3D_READY_THRESHOLD) return
    if (pendingVillaSceneRef.current) {
      const queuedScene = pendingVillaSceneRef.current
      pendingVillaSceneRef.current = null
      twinHostRef.current.setScene(queuedScene)
    }
    const queuedCommands = pendingVillaCommandsRef.current.splice(0)
    if (queuedCommands.length) twinHostRef.current.sendCommands(queuedCommands)
    flushAutomation()
  }, [engineReady, visualProgress, flushAutomation])

  // 独立空间透视叠加层同步：地暖盘管透视 + Wi-Fi 覆盖热力
  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const fhActive = inStage4LightingZone && showFloorHeatingXray
    const wifiActive = inStage4LightingZone && showWifiCoverage
    const overlayKey = `${fhActive ? 1 : 0}:${wifiActive ? 1 : 0}`
    if (lastAppliedOverlayKeyRef.current === overlayKey) return
    lastAppliedOverlayKeyRef.current = overlayKey

    twinHostRef.current.setFloorHeatingXray(fhActive, fhActive)
    twinHostRef.current.setWifiCoverage(wifiActive)
  }, [engineReady, inStage4LightingZone, showFloorHeatingXray, showWifiCoverage])

  // 滚动回退非自由探索区时清空聚焦与点位浮窗；抵达 100% 自动执行待聚焦房间
  useEffect(() => {
    if (!isFreeExplore) {
      if (focusedRoomId && !pendingFocusRoomRef.current) {
        setFocusedRoomId(null)
      }
      setSelectedPoint(null)
      return
    }
    if (engineReady && pendingFocusRoomRef.current && twinHostRef.current) {
      const targetRoomId = pendingFocusRoomRef.current
      pendingFocusRoomRef.current = null
      twinHostRef.current.focusRoom(targetRoomId)
    }
    if (engineReady && pendingCinemaCameraRef.current && twinHostRef.current) {
      const targetPreset = pendingCinemaCameraRef.current
      pendingCinemaCameraRef.current = null
      twinHostRef.current.setCinemaCamera(targetPreset)
    }
  }, [engineReady, focusedRoomId, isFreeExplore])

  const scrollToProgress = useCallback(
    (targetProgress: number, options?: { fastSettle?: boolean }) => {
      if (typeof window === 'undefined') return
      stopAutoPlay()
      fastSettleTo3dRef.current = Boolean(options?.fastSettle)
      const clamped = Math.max(0, Math.min(1, targetProgress))
      scrollTargetRef.current = clamped
      if (!isVillaRef.current) {
        const span = getTrackSpan()
        const targetScrollY = Math.round(clamped * span)
        prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? targetScrollY
        lastProgrammaticScrollYRef.current = targetScrollY
        window.scrollTo({
          top: targetScrollY,
          behavior: 'auto',
        })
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
    if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD) {
      if (isVillaRef.current) {
        handleCloseAutomationPlayer()
        setActiveAutomationScriptId(null)
      }
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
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
  }, [
    ensurePacemakerRunning,
    handleCloseAutomationPlayer,
    pushHeroProgress,
    setActiveAutomationScriptId,
    stopAutoPlay,
  ])

  const handleSelectTimeOfDay = useCallback(
    (timeId: TimeOfDayId) => {
      const target = timePresets.find(({ id }) => id === timeId)
      if (!target) return
      setActiveTimeOfDay(timeId)
      showToast(target.toastMessage)
      // 时段切换同样不再强行滚到结尾：仅切换天光，保持当前滚动与相机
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
      // #397 项 3：切换天气情境仅更新气象特效与温控联动，绝不滚到结尾，也不重置或跳动当前滚动与 3D 相机视角
    },
    [showToast, weatherPresets],
  )

  const handleToggleTranslucentWalls = useCallback(() => {
    setTranslucentWalls((prev) => {
      const next = !prev
      showToast(
        next ? '透视墙已开启 · 穿墙查看全屋结构与设备运行' : '透视墙已关闭 · 恢复建筑实体墙面',
      )
      if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
      return next
    })
  }, [scrollToProgress, showToast])

  const handleToggleFloorHeatingXray = useCallback(() => {
    setShowFloorHeatingXray((prev) => {
      const next = !prev
      if (!next && activeWeather !== 'snow') {
        twinHostRef.current?.sendCommands([{ type: 'floor_heating_all', on: false }])
      }
      showToast(next ? '水地暖透视已开启 · 全屋暖橙盘管与地面热辐射点亮' : '水地暖透视已关闭')
      if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
      return next
    })
  }, [activeWeather, scrollToProgress, showToast])

  const handleToggleWifiCoverage = useCallback(() => {
    setShowWifiCoverage((prev) => {
      const next = !prev
      showToast(
        next
          ? isVilla
            ? 'Wi-Fi 覆盖已开启'
            : 'Wi-Fi 覆盖已开启 · 7 节点外墙实裁柔和信号光域（0 越界）'
          : 'Wi-Fi 覆盖已关闭',
      )
      if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
      return next
    })
  }, [isVilla, scrollToProgress, showToast])

  const handleDeviceToggledFrom3d = useCallback(
    (msg: Twin3dOutboundDeviceToggled) => {
      onVehicleCommandFeedback(msg)
      showToast(msg.actionText)
    },
    [onVehicleCommandFeedback, showToast],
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
        if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
          scrollToProgress(1.0, { fastSettle: true })
        }
      }
    },
    [scrollToProgress],
  )

  const handleSelectDemo = useCallback(
    (next: HomeDemoId) => {
      if (next === demo) return
      const nextVilla = next === VILLA_PLAN_ID
      stopAutoPlay()
      if (pacemakerRafRef.current) {
        window.cancelAnimationFrame(pacemakerRafRef.current)
        pacemakerRafRef.current = 0
      }
      handleCloseAutomationPlayer()
      setActiveAutomationScriptId(null)
      setVillaAutoPlayCompleted(false)
      setActiveVillaScene('home')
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
      lastDispatchedProgressRef.current = -1
      receivedLoadingProgressRef.current = false
      engineReadyRef.current = false
      setEngineReady(false)
      setLoadingProgress(INITIAL_LOADING)
      const progress = nextVilla ? 1 : 0
      lastUiVisualRef.current = progress
      visualProgressRef.current = progress
      scrollTargetRef.current = progress
      setVisualProgress(progress)
      window.scrollTo({ top: 0, behavior: 'auto' })
      const url = new URL(window.location.href)
      url.searchParams.delete('plan')
      if (nextVilla) url.searchParams.set('demo', next)
      else url.searchParams.delete('demo')
      window.history.replaceState(null, '', url)
      setDemo(next)
    },
    [demo, handleCloseAutomationPlayer, setActiveAutomationScriptId, stopAutoPlay],
  )

  const handlePreviewAutomationScript = useCallback(
    (script: AutomationScriptSpec, options?: { preserveExpanded?: boolean }) => {
      setProposalOpen(false)
      setSelectedPoint(null)
      setActionToast(null)
      if (script.previewMode) {
        setActiveMode(script.previewMode)
      }
      if (script.id === 'script-away-guard') {
        setShowFloorHeatingXray(false)
      }

      if (isVilla) handleFocusRoom(script.focusRoomId)
      playAutomation(script, options?.preserveExpanded)
      if (visualProgressRef.current < AUTOMATION_3D_READY_THRESHOLD) {
        scrollToProgress(1.0, { fastSettle: true })
      }
    },
    [handleFocusRoom, isVilla, playAutomation, scrollToProgress],
  )

  useEffect(() => {
    if (isVilla || !pendingReferencePreview.current) return
    const preview = pendingReferencePreview.current
    pendingReferencePreview.current = null
    if ('roomId' in preview) handleFocusRoom(preview.roomId)
    else handlePreviewAutomationScript(preview.script)
  }, [handleFocusRoom, handlePreviewAutomationScript, isVilla])

  const handleVillaCommand = (command: Twin3dDeviceCommand) => {
    stopAutoPlay()
    handleCloseAutomationPlayer()
    setActiveAutomationScriptId(null)
    handleFocusRoom('villa_garage')
    if (twinHostRef.current?.isReady()) twinHostRef.current.sendCommands([command])
    else pendingVillaCommandsRef.current.push(command)
  }

  const handleSelectVillaScene = useCallback(
    (scene: StandardTwin3dSceneSpec) => {
      stopAutoPlay()
      handleCloseAutomationPlayer()
      setActiveAutomationScriptId(null)
      setSelectedPoint(null)
      setActiveVillaScene(scene.sceneId)
      if (scene.turnsOffFloorHeating) {
        setShowFloorHeatingXray(false)
      }
      showToast(`${scene.label} · ${scene.summary}`)
      if (twinHostRef.current?.isReady()) {
        pendingVillaSceneRef.current = null
        twinHostRef.current.setScene(scene.sceneId)
      } else {
        pendingVillaSceneRef.current = scene.sceneId
      }
      if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0, { fastSettle: true })
      }
    },
    [
      handleCloseAutomationPlayer,
      scrollToProgress,
      setActiveAutomationScriptId,
      showToast,
      stopAutoPlay,
    ],
  )

  villaAutoPlaySegueRef.current = () => {
    setActiveVillaScene('home')
    if (twinHostRef.current?.isReady()) {
      twinHostRef.current.setScene('home')
    }
    const welcomeCarScript = VILLA_AUTOMATION_SCRIPTS[0]
    if (welcomeCarScript) {
      handlePreviewAutomationScript(welcomeCarScript)
    }
  }

  const handleReplayAutomation = useCallback(() => {
    if (!automationPlayback) return
    const script = AUTOMATION_SCRIPT_MAP.get(automationPlayback.scriptId)
    if (script) {
      handlePreviewAutomationScript(script, { preserveExpanded: true })
    }
  }, [automationPlayback, handlePreviewAutomationScript])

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

  const handleSelectCinemaCamera = useCallback(
    (preset: (typeof cameraPresets)[number]['id']) => {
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
      if (meta) {
        showToast(meta.toastMessage)
      }
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD && twinHostRef.current?.isReady()) {
        pendingCinemaCameraRef.current = null
        twinHostRef.current.setCinemaCamera(preset)
      } else {
        pendingCinemaCameraRef.current = preset
        if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
          scrollToProgress(1.0, { fastSettle: true })
        }
      }
    },
    [handleFocusRoom, scrollToProgress, showToast],
  )

  const handleResetPanoramic = useCallback(() => {
    pendingFocusRoomRef.current = null
    pendingCinemaCameraRef.current = null
    setFocusedRoomId(null)
    setActiveCinemaCamera('overview')
    setSelectedPoint(null)
    twinHostRef.current?.setCinemaCamera('overview')
  }, [])

  const handleRoomSelectedFrom3d = useCallback((roomId: string) => {
    if (roomId === 'all') {
      setFocusedRoomId(null)
    } else {
      setFocusedRoomId(roomId)
    }
  }, [])

  const handlePointSelectedFrom3d = useCallback((msg: Twin3dOutboundPointSelected) => {
    if (!msg.pointId) {
      setSelectedPoint(null)
      return
    }
    setSelectedPoint(msg)
  }, [])

  const handleHeroWheel = useCallback(
    (deltaY: number) => {
      if (typeof window === 'undefined') return
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD) return
      stopAutoPlay()
      window.scrollBy({ top: deltaY, behavior: 'auto' })
    },
    [stopAutoPlay],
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
  /** 仅在客户端完成环境检测且明确无 WebGL 或启用 reduced-motion 时才显示降级版式卡；SSR 与首屏水合前绝不闪现降级卡 */
  const isConfirmedFallback = mounted && !mountRealEngine
  const allowDirect3dInteract = mountRealEngine && engineReady && isFreeExplore && !proposalOpen
  const progressPct = Math.round(visualProgress * 100)
  const activeAutomationScript = activeAutomationScriptId
    ? (AUTOMATION_SCRIPT_MAP.get(activeAutomationScriptId) ?? null)
    : null
  const activePlayerScript = automationPlayback
    ? (AUTOMATION_SCRIPT_MAP.get(automationPlayback.scriptId) ?? null)
    : null
  const activeDeviceSummary = activeAutomationScript?.previewSummary ?? modePreset.deviceSummary

  // 桌面端发布包解析（与 /download 页和 e2e/smoke.mjs 契约保持 100% 一致）
  const winRelease = desktopReleases.windows
  const macRelease = desktopReleases.mac
  const winAsset = pickDesktopAsset(winRelease, 'x64')
  const macArmAsset = pickDesktopAsset(macRelease, 'arm64', true)
  const macX64Asset = pickDesktopAsset(macRelease, 'x64', true)
  const macFallbackAsset =
    macRelease && !macArmAsset && !macX64Asset ? pickDesktopAsset(macRelease, 'arm64') : null
  const hasDesktopRelease = Boolean(winAsset || macArmAsset || macX64Asset || macFallbackAsset)
  const desktopVersion = winRelease?.version || macRelease?.version || null

  const outerBgClass =
    effectiveTheme === 'mist'
      ? 'bg-[#151D29] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#98958E]'
      : effectiveTheme === 'sunset'
        ? 'bg-[#1C1519] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#A49A93]'
        : effectiveTheme === 'night'
          ? 'bg-[#0A0A0C] text-[#F4F1EA] [--color-text-primary:#F5F5F7] [--color-text-secondary:#98958E]'
          : 'bg-[#F5F4F0] text-[#18181B] [--color-text-primary:#18181B] [--color-text-secondary:#52504A]'

  const floatingGlass = isDarkChrome
    ? 'border border-white/[0.10] bg-[#0C0D11]/78 text-[#F4F1EA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl'
    : 'border border-black/[0.08] bg-white/84 text-[#18181B] shadow-[0_8px_24px_rgba(24,24,27,0.08)] backdrop-blur-2xl'
  const segmentedTrack = isDarkChrome
    ? 'rounded-lg border border-white/[0.07] bg-white/[0.04] p-0.5'
    : 'rounded-lg border border-black/[0.07] bg-black/[0.035] p-0.5'
  const segmentedActive = isDarkChrome
    ? 'bg-white/[0.12] text-[#F4F1EA] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
    : 'bg-white text-[#18181B] shadow-[0_1px_2px_rgba(24,24,27,0.08)]'
  const segmentedIdle = isDarkChrome
    ? 'text-[#98958E] hover:text-[#F4F1EA]'
    : 'text-[#52504A] hover:text-[#18181B]'
  const textPrimary = isDarkChrome ? 'text-[#F4F1EA]' : 'text-[#18181B]'
  const textSecondary = isDarkChrome ? 'text-[#98958E]' : 'text-[#52504A]'
  const textMuted = isVilla
    ? textSecondary
    : isDarkChrome
      ? 'text-[#6E6B64] lg:text-[#928F87]'
      : 'text-[#8E8B84] lg:text-[#52504A]'
  const hairlineBorder = isDarkChrome ? 'border-white/[0.08]' : 'border-black/[0.08]'
  const accentText = isDarkChrome
    ? 'text-[#DFC293]'
    : isVilla
      ? 'text-[#6D502E]'
      : 'text-[#8B6B43] lg:text-[#765735]'
  const accentDotBg = isDarkChrome ? 'bg-[#DFC293]' : 'bg-[#8B6B43]'
  const primaryCtaClass = isDarkChrome
    ? 'bg-[#F4F1EA] text-[#0A0A0C] hover:bg-white shadow-[0_8px_24px_rgba(0,0,0,0.34)]'
    : 'bg-[#18181B] text-[#F5F4F0] hover:bg-[#27272A] shadow-xs'
  const secondaryCtaClass = isDarkChrome
    ? 'border border-white/[0.14] bg-white/[0.02] text-[#F4F1EA] hover:border-white/[0.26] hover:bg-white/[0.06]'
    : 'border border-black/[0.14] bg-black/[0.015] text-[#18181B] hover:border-black/[0.26] hover:bg-black/[0.05]'

  const showReplayIcon = isFreeExplore && (!isVilla || villaAutoPlayCompleted)
  const autoPlayLabel = isAutoPlaying ? '暂停' : showReplayIcon ? '重播' : '自动演进'
  const demoSwitcher = (
    <HomeDemoSwitcher
      selected={demo}
      onSelect={handleSelectDemo}
      track={segmentedTrack}
      active={segmentedActive}
      idle={segmentedIdle}
    />
  )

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
      data-standard-scene={isVilla ? activeVillaScene : ''}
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
      className={`apple-home-font relative min-h-screen transition-colors duration-500 selection:bg-[#DFC293]/30 selection:text-[#F4F1EA] ${outerBgClass}`}
    >
      {/* ── 1. 全屏真实 twin-3d 舞台（100% 纵高呈现 10.7m×10.6m 改善三居；引擎就绪后卸载暗夜无缝底防透底与省合成层） ── */}
      {!isVilla && !(mountRealEngine && engineReady) && (
        <ReferenceFallbackStage
          isDark={isDarkChrome}
          visualMode3d={showFloorHeatingXray ? 'heating' : isDarkChrome ? 'night' : 'day'}
          isFallback={isConfirmedFallback}
        />
      )}
      {isVilla && isConfirmedFallback && (
        <p role="status" className={`fixed inset-x-0 top-1/2 text-center text-sm ${textPrimary}`}>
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
          <Twin3dIframeHost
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
            onRoomSelected={handleRoomSelectedFrom3d}
            onPointSelected={handlePointSelectedFrom3d}
            onDeviceToggled={handleDeviceToggledFrom3d}
            onLoadingProgress={handleLoadingProgress}
            onHeroWheel={handleHeroWheel}
          />
        </div>
      )}

      {/* ── 1a. 首页暗夜毛玻璃真实加载进度条（首帧即现，实时 0%→100% + 阶段提示，完成即刻平滑淡出、永不遮挡交互） ── */}
      {!isConfirmedFallback && (
        <div
          data-slot="home-3d-loading-bar"
          role="status"
          aria-live="polite"
          aria-hidden={loadingProgress.done}
          className={`pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 transition-opacity duration-300 lg:bottom-24 ${
            loadingProgress.done ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="w-full max-w-[300px] rounded-2xl border border-white/[0.10] bg-[#0C0D11]/84 px-4 py-3 text-[#F4F1EA] shadow-[0_14px_40px_rgba(0,0,0,0.48)] backdrop-blur-2xl">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                <span
                  className="inline-flex size-1.5 shrink-0 animate-pulse rounded-full bg-[#DFC293]"
                  aria-hidden="true"
                />
                <span className="truncate">{loadingProgress.stage}</span>
              </span>
              <span className="shrink-0 font-medium text-[#DFC293] tabular-nums">
                {loadingProgress.percent}%
              </span>
            </div>
            <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.10]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#DFC293]/55 via-[#DFC293] to-[#F4F1EA] transition-[width] duration-200 ease-out"
                style={{ width: `${loadingProgress.percent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── 1b. 画布顶部居中轻盈浮标：房间聚焦返回全景 + 灵动岛级超薄自动化单行顶栏 + 动态联动反馈 + 手机微温湿度条 ── */}
      {!proposalOpen && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-30 flex flex-col items-center gap-2 px-3 lg:top-4 lg:px-4">
          {focusedRoom && !isVilla && (
            <div data-slot="focused-room-pill">
              <button
                type="button"
                data-action="reset-panoramic"
                onClick={handleResetPanoramic}
                className={`pointer-events-auto inline-flex min-h-[34px] items-center gap-2 rounded-full px-4 py-1.5 text-[12px] font-medium transition-colors ${floatingGlass}`}
              >
                <MapPin className={`size-3.5 shrink-0 ${accentText}`} />
                <span>当前聚焦：{focusedRoom.name}</span>
                <span className="text-[11px] opacity-35" aria-hidden="true">
                  ·
                </span>
                <span className={`font-medium ${accentText}`}>返回全景</span>
              </button>
            </div>
          )}

          {activePlayerScript &&
            automationPlayback &&
            (() => {
              const totalSteps = activePlayerScript.steps.length
              const activeStepIdx = Math.min(
                Math.max(0, automationPlayback.currentStepIndex),
                Math.max(0, totalSteps - 1),
              )
              const currentStep = activePlayerScript.steps[activeStepIdx]
              const displayStepNum =
                automationPlayback.status === 'waiting_3d'
                  ? 0
                  : automationPlayback.status === 'done'
                    ? totalSteps
                    : Math.min(activeStepIdx + 1, totalSteps)
              const progressBarPct =
                automationPlayback.status === 'done'
                  ? 100
                  : automationPlayback.status === 'waiting_3d'
                    ? 6
                    : Math.round(((activeStepIdx + 1) / Math.max(1, totalSteps)) * 100)
              const centerHeadline =
                automationPlayback.status === 'rejected'
                  ? automationPlayback.rejection
                  : automationPlayback.status === 'done'
                    ? '全部联动已就绪'
                    : automationPlayback.status === 'waiting_3d'
                      ? engineReady
                        ? '正在切入 3D 舞台…'
                        : '等待 3D 引擎就绪…'
                      : (currentStep?.label ?? activePlayerScript.title)

              return (
                <div
                  data-slot="automation-player-card"
                  data-script-id={activePlayerScript.id}
                  data-playback-status={automationPlayback.status}
                  data-expanded={automationPlayerExpanded ? 'true' : 'false'}
                  data-current-step={
                    automationPlayback.status === 'waiting_3d'
                      ? '0'
                      : String(automationPlayback.currentStepIndex + 1)
                  }
                  role="region"
                  aria-label={`自动化实时演示：${activePlayerScript.title}`}
                  className={`pointer-events-auto relative overflow-hidden transition-all duration-200 ${floatingGlass} ${
                    automationPlayerExpanded
                      ? 'w-[min(460px,calc(100vw-24px))] rounded-2xl'
                      : 'w-fit max-w-[min(680px,calc(100vw-24px))] rounded-[22px]'
                  }`}
                >
                  {/* 默认单行超薄灵动条（实测高度 <= 44px，零遮挡中央 3D 建筑主体） */}
                  <div className="flex min-h-[40px] items-center justify-between gap-2.5 px-3.5 py-2 sm:gap-3">
                    {/* 左段：呼吸微光点 + 剧本名 + 极细步骤微点 + 细体等宽计数 */}
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`inline-flex size-1.5 shrink-0 rounded-full ${
                          automationPlayback.status === 'done'
                            ? isDarkChrome
                              ? 'bg-[#6EE7B7] shadow-[0_0_8px_rgba(110,231,183,0.6)]'
                              : 'bg-emerald-600'
                            : isDarkChrome
                              ? 'animate-pulse bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.65)]'
                              : 'animate-pulse bg-[#8B6B43]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-[12px] font-medium tracking-[0.01em] whitespace-nowrap">
                        {activePlayerScript.shortTitle}
                      </span>

                      <span
                        className="inline-flex items-center gap-1"
                        aria-label={`执行进度 ${displayStepNum}/${totalSteps}`}
                      >
                        {activePlayerScript.steps.map((step, idx) => {
                          const stepStatus: 'pending' | 'running' | 'done' =
                            automationPlayback.status === 'done'
                              ? 'done'
                              : automationPlayback.status === 'waiting_3d'
                                ? 'pending'
                                : idx < automationPlayback.currentStepIndex
                                  ? 'done'
                                  : idx === automationPlayback.currentStepIndex
                                    ? 'running'
                                    : 'pending'

                          return (
                            <span
                              key={step.id}
                              {...(!automationPlayerExpanded
                                ? {
                                    'data-automation-step-id': step.id,
                                    'data-automation-step-status': stepStatus,
                                  }
                                : {})}
                              className={`h-[2px] rounded-full transition-all duration-300 ${
                                stepStatus === 'running'
                                  ? isDarkChrome
                                    ? 'w-3.5 bg-[#E5CCA3] shadow-[0_0_6px_rgba(223,194,147,0.55)]'
                                    : 'w-3.5 bg-[#8B6B43]'
                                  : stepStatus === 'done'
                                    ? isDarkChrome
                                      ? 'w-2 bg-[#DFC293]/85'
                                      : 'w-2 bg-[#8B6B43]/80'
                                    : isDarkChrome
                                      ? 'w-1.5 bg-white/[0.16]'
                                      : 'w-1.5 bg-black/[0.14]'
                              }`}
                            />
                          )
                        })}
                      </span>

                      <span
                        className={`hidden font-mono text-[10.5px] font-normal tracking-wider tabular-nums sm:inline ${textSecondary}`}
                      >
                        {String(displayStepNum).padStart(2, '0')}/
                        {String(totalSteps).padStart(2, '0')}
                      </span>
                    </div>

                    <span
                      className={`hidden h-3 w-px shrink-0 sm:block ${
                        isDarkChrome ? 'bg-white/[0.12]' : 'bg-black/[0.10]'
                      }`}
                      aria-hidden="true"
                    />

                    {/* 中段：当前执行动作标题（视觉焦点） */}
                    <span
                      key={`${activePlayerScript.id}-${automationPlayback.status}-${activeStepIdx}`}
                      title={automationPlayback.rejection}
                      className={`min-w-0 flex-1 truncate text-[12px] tracking-[-0.005em] transition-opacity duration-200 ${
                        automationPlayback.status === 'done'
                          ? isDarkChrome
                            ? 'text-[#6EE7B7]'
                            : 'text-emerald-800'
                          : textPrimary
                      }`}
                    >
                      {centerHeadline}
                    </span>

                    {/* 右段：三个极克制无边框纯图标按钮（展开/收起、重播、关闭） */}
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        data-action="toggle-automation-details"
                        aria-expanded={automationPlayerExpanded}
                        aria-label={automationPlayerExpanded ? '收起步骤详情' : '展开步骤详情'}
                        title={automationPlayerExpanded ? '收起详情' : '展开详情'}
                        onClick={() => setAutomationPlayerExpanded((prev) => !prev)}
                        className={`inline-flex size-6 items-center justify-center rounded-full transition-colors ${
                          isDarkChrome
                            ? 'text-[#98958E] hover:bg-white/[0.08] hover:text-[#F4F1EA]'
                            : 'text-[#52504A] hover:bg-black/[0.06] hover:text-[#18181B]'
                        }`}
                      >
                        {automationPlayerExpanded ? (
                          <ChevronUp className="size-3.5" />
                        ) : (
                          <ChevronDown className="size-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        data-action="replay-automation"
                        aria-label="重播自动化剧本"
                        title="重播"
                        onClick={handleReplayAutomation}
                        className={`inline-flex size-6 items-center justify-center rounded-full transition-colors ${
                          isDarkChrome
                            ? 'text-[#98958E] hover:bg-white/[0.08] hover:text-[#F4F1EA]'
                            : 'text-[#52504A] hover:bg-black/[0.06] hover:text-[#18181B]'
                        }`}
                      >
                        <RotateCcw className="size-3" />
                      </button>
                      <button
                        type="button"
                        data-action="close-automation-player"
                        aria-label="关闭演播条"
                        title="关闭"
                        onClick={handleCloseAutomationPlayer}
                        className={`inline-flex size-6 items-center justify-center rounded-full transition-colors ${
                          isDarkChrome
                            ? 'text-[#98958E] hover:bg-white/[0.08] hover:text-[#F4F1EA]'
                            : 'text-[#52504A] hover:bg-black/[0.06] hover:text-[#18181B]'
                        }`}
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* 按需展开的轻量步骤清单（默认收起，绝不主动遮挡 3D 视野） */}
                  {automationPlayerExpanded && (
                    <div
                      data-slot="automation-player-details"
                      className={`border-t px-3.5 pt-2.5 pb-3 ${hairlineBorder}`}
                    >
                      <div className={`flex items-center gap-1.5 text-[11px] ${textSecondary}`}>
                        <Zap className={`size-3 shrink-0 ${accentText}`} aria-hidden="true" />
                        <span className="truncate">触发条件：{activePlayerScript.trigger}</span>
                      </div>

                      <ol className="mt-2 space-y-1">
                        {activePlayerScript.steps.map((step, idx) => {
                          const stepStatus: 'pending' | 'running' | 'done' =
                            automationPlayback.status === 'done'
                              ? 'done'
                              : automationPlayback.status === 'waiting_3d'
                                ? 'pending'
                                : idx < automationPlayback.currentStepIndex
                                  ? 'done'
                                  : idx === automationPlayback.currentStepIndex
                                    ? 'running'
                                    : 'pending'

                          return (
                            <li
                              key={step.id}
                              data-automation-step-id={step.id}
                              data-automation-step-status={stepStatus}
                              className={`rounded-xl px-2.5 py-1.5 transition-colors ${
                                stepStatus === 'running'
                                  ? isDarkChrome
                                    ? 'border border-[#DFC293]/30 bg-[#DFC293]/[0.09]'
                                    : 'border border-[#8B6B43]/30 bg-[#8B6B43]/[0.07]'
                                  : stepStatus === 'done'
                                    ? isDarkChrome
                                      ? 'bg-white/[0.025]'
                                      : 'bg-black/[0.025]'
                                    : 'opacity-50 lg:opacity-100'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  {stepStatus === 'done' ? (
                                    <span
                                      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${
                                        isDarkChrome
                                          ? 'bg-[#6EE7B7]/15 text-[#6EE7B7]'
                                          : 'bg-emerald-600/12 text-emerald-800'
                                      }`}
                                      aria-label="已完成"
                                    >
                                      <Check className="size-2.5 stroke-[2.75]" />
                                    </span>
                                  ) : stepStatus === 'running' ? (
                                    <span
                                      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${
                                        isDarkChrome ? 'bg-[#DFC293]/18' : 'bg-[#8B6B43]/15'
                                      }`}
                                      aria-hidden="true"
                                    >
                                      <span
                                        className={`size-1.5 animate-pulse rounded-full ${accentDotBg}`}
                                      />
                                    </span>
                                  ) : (
                                    <span
                                      className={`inline-flex size-4 shrink-0 items-center justify-center font-mono text-[10px] tabular-nums ${textMuted}`}
                                    >
                                      0{idx + 1}
                                    </span>
                                  )}
                                  <span
                                    className={`truncate text-[12px] ${
                                      stepStatus === 'running'
                                        ? `font-medium ${textPrimary}`
                                        : stepStatus === 'done'
                                          ? textPrimary
                                          : textSecondary
                                    }`}
                                  >
                                    {step.label}
                                  </span>
                                </div>
                                {stepStatus === 'running' && (
                                  <span
                                    className={`shrink-0 text-[10px] font-medium tracking-wider ${accentText}`}
                                  >
                                    执行中
                                  </span>
                                )}
                              </div>
                              <p
                                className={`mt-0.5 pl-6 text-[11px] leading-snug ${textSecondary}`}
                              >
                                {step.detail}
                              </p>
                            </li>
                          )
                        })}
                      </ol>
                    </div>
                  )}

                  {/* 底边发丝进度光带（1.5px 暖香槟微光随步骤平滑推进） */}
                  <div
                    className={`pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${
                      isDarkChrome ? 'bg-white/[0.04]' : 'bg-black/[0.05]'
                    }`}
                    aria-hidden="true"
                  >
                    <div
                      className={`h-full transition-[width] duration-500 ease-out ${
                        automationPlayback.status === 'done'
                          ? isDarkChrome
                            ? 'bg-gradient-to-r from-[#6EE7B7]/60 to-[#6EE7B7]'
                            : 'bg-emerald-600'
                          : isDarkChrome
                            ? 'bg-gradient-to-r from-[#DFC293]/45 via-[#DFC293] to-[#E5CCA3]'
                            : 'bg-gradient-to-r from-[#8B6B43]/50 to-[#8B6B43]'
                      }`}
                      style={{ width: `${progressBarPct}%` }}
                    />
                  </div>
                </div>
              )
            })()}

          {actionToast && (
            <div
              data-slot="spatial-action-toast"
              role="status"
              aria-live="polite"
              className={`max-w-[90vw] truncate rounded-full px-4 py-1.5 text-[12px] font-medium lg:max-w-[540px] ${floatingGlass}`}
            >
              <span className={`mr-1.5 ${accentText}`} aria-hidden="true">
                ✦
              </span>
              <span>{actionToast.text}</span>
            </div>
          )}

          {inStage4LightingZone && !focusedRoom && !actionToast && !activePlayerScript && (
            <div
              data-slot="mobile-climate-strip"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium tabular-nums lg:hidden ${floatingGlass}`}
            >
              <span>
                {timePreset.label} · {weatherPreset.label} {weatherPreset.outdoorTempC}°C
              </span>
              <span className="opacity-35" aria-hidden="true">
                →
              </span>
              <span className={accentText}>室内 {weatherPreset.indoorTempC.toFixed(1)}°C</span>
              <span className="opacity-35" aria-hidden="true">
                ·
              </span>
              <span className={textSecondary}>{weatherPreset.humidityPct}%</span>
            </div>
          )}
        </div>
      )}

      {/* ── 1c. 点击 3D 智能点位时弹出的轻量信息卡片（可一键打开方案抽屉） ── */}
      {selectedPoint && !proposalOpen && (
        <div
          data-slot="selected-point-card"
          className="pointer-events-none fixed inset-x-0 bottom-36 z-30 flex justify-center px-4 lg:bottom-11"
        >
          <div
            className={`pointer-events-auto flex max-w-[360px] items-center gap-3 rounded-2xl px-4 py-2.5 ${floatingGlass}`}
          >
            <div className="min-w-0 flex-1">
              <p className={`truncate text-[13px] font-medium ${textPrimary}`}>
                {selectedPoint.productName || selectedPoint.deviceLabel || '智能设备点位'}
              </p>
              <p className={`truncate text-[11.5px] ${textSecondary}`}>
                {selectedPoint.roomName ||
                  (selectedPoint.roomId ? ROOM_MAP.get(selectedPoint.roomId)?.name : null) ||
                  (isVilla ? '独栋别墅空间' : '改善三居空间')}
                {selectedPoint.categoryName ? ` · ${selectedPoint.categoryName}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setProposalOpen(true)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors ${primaryCtaClass}`}
            >
              <span>查看方案</span>
              <ArrowRight className="size-3" />
            </button>
            <button
              type="button"
              aria-label="关闭点位卡片"
              onClick={() => setSelectedPoint(null)}
              className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors ${textSecondary} ${
                isDarkChrome ? 'hover:bg-white/[0.08]' : 'hover:bg-black/[0.06]'
              }`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── 1d. 桌面端底部居中超薄发丝电影级机位栏（去刺眼白块，与底部备案号保持留白） ── */}
      {!proposalOpen && !selectedPoint && (
        <div
          data-slot="home-cinema-cameras"
          className="pointer-events-none fixed inset-x-0 bottom-9 z-30 hidden justify-center px-4 lg:flex"
        >
          <div
            role="group"
            aria-label="电影级机位切换"
            className={`pointer-events-auto inline-flex items-center gap-0.5 rounded-full p-1 backdrop-blur-xl ${
              isDarkChrome
                ? 'border border-white/[0.08] bg-[#0C0D11]/68 shadow-[0_8px_24px_rgba(0,0,0,0.36)]'
                : 'border border-black/[0.08] bg-white/80 shadow-[0_6px_20px_rgba(24,24,27,0.06)]'
            }`}
          >
            {cameraPresets.map((preset) => {
              const active = (focusedRoomId ?? activeCinemaCamera) === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-cinema-preset={preset.id}
                  aria-pressed={active}
                  onClick={() => handleSelectCinemaCamera(preset.id)}
                  className={`min-h-[28px] rounded-full px-3 py-1 text-[11.5px] font-medium tracking-[0.01em] transition-colors ${
                    active
                      ? isDarkChrome
                        ? 'bg-white/[0.12] text-[#E5CCA3] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'bg-[#18181B]/[0.08] text-[#18181B]'
                      : isDarkChrome
                        ? 'text-[#98958E] hover:bg-white/[0.05] hover:text-[#F4F1EA]'
                        : 'text-[#52504A] hover:bg-black/[0.04] hover:text-[#18181B]'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 2. 桌面端左侧建筑画廊留白栏（与右侧控台严格等宽对称） ── */}
      <aside
        aria-label="品牌与空间演进解说"
        data-slot="desktop-left-rail"
        className="pointer-events-none fixed inset-y-0 left-0 z-30 hidden w-[228px] flex-col justify-between px-5 pt-6 pb-10 [contain:layout_style] lg:flex xl:w-[244px] xl:px-6"
      >
        {/* 左上：极简建筑展厅品牌标识（暖香槟微光点，去亮蓝） */}
        <div className="pointer-events-auto">
          <Link
            href="/"
            className={`inline-flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.015em] ${textPrimary}`}
          >
            <span
              className={`inline-flex size-1.5 rounded-full ${
                isDarkChrome
                  ? 'bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.65)]'
                  : 'bg-[#8B6B43]'
              }`}
              aria-hidden="true"
            />
            <span>{APP_NAME}</span>
          </Link>
          {!isVilla && (
            <p className={`mt-1 text-[11.5px] tracking-tight tabular-nums ${textSecondary}`}>
              {REFERENCE_RESIDENCE_META.name}
            </p>
          )}
          <section className="mt-3">{demoSwitcher}</section>
        </div>

        {/* 左中：标题 + 随滚动柔切解说 + 2×2 指标 + 实时气候与设备摘要 */}
        <div className="my-auto py-3">
          <h1
            className={`text-[19px] leading-[1.3] font-semibold tracking-[-0.025em] xl:text-[21px] ${textPrimary}`}
          >
            {isVilla ? (
              <>
                人·车·家
                <br />
                双车位独栋别墅
              </>
            ) : (
              <>
                每一套全屋智能，
                <br />
                都始于一张平面图。
              </>
            )}
          </h1>

          {(!isVilla || !isFreeExplore) && (
            <div className={`mt-3.5 border-t pt-3 ${hairlineBorder}`}>
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-[11.5px] font-medium tracking-tight tabular-nums ${accentText}`}
                >
                  {currentLayer.code} · {currentLayer.shortLabel}
                </p>
                <span className={`font-mono text-[10.5px] tabular-nums ${textMuted}`}>
                  {currentStage.code} / 04
                </span>
              </div>
              <p className={`mt-1 min-h-[40px] text-[12px] leading-[1.58] ${textSecondary}`}>
                {currentLayer.caption}
              </p>
              {/* 6 层 2D→3D 分步演进发丝微轨 */}
              <div
                data-slot="morph-layer-rail"
                aria-label="2D 到 3D 分层演进进度"
                className="mt-2.5 grid grid-cols-6 gap-1.5"
              >
                {HERO_MORPH_LAYERS.map((layer) => {
                  const isActive = layer.index === currentLayer.index
                  const isPassed = layer.index < currentLayer.index
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      data-layer-btn={layer.id}
                      title={`${layer.code} ${layer.shortLabel}`}
                      aria-current={isActive ? 'step' : undefined}
                      onClick={() =>
                        scrollToProgress(
                          layer.index === HERO_MORPH_LAYERS.length - 1
                            ? 1.0
                            : (layer.scrollRange[0] + layer.scrollRange[1]) * 0.5,
                        )
                      }
                      className={`pointer-events-auto h-[3px] rounded-full transition-all ${
                        isActive
                          ? accentDotBg
                          : isPassed
                            ? isDarkChrome
                              ? 'bg-[#F4F1EA]/40'
                              : 'bg-[#18181B]/40'
                            : isDarkChrome
                              ? 'bg-white/[0.10]'
                              : 'bg-black/[0.10]'
                      }`}
                    />
                  )
                })}
              </div>
            </div>
          )}

          <dl
            className={`mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t pt-3 ${hairlineBorder}`}
          >
            {(isVilla ? VILLA_METRICS : STAGE_METRICS).map((metric) => {
              const lit = currentStage.index >= metric.activeFromStage
              return (
                <div key={metric.label}>
                  <dt
                    className={`text-[10.5px] tracking-[0.02em] transition-colors duration-300 ${
                      lit ? textSecondary : textMuted
                    }`}
                  >
                    {metric.label}
                  </dt>
                  <dd
                    className={`mt-0.5 text-[14.5px] font-medium tracking-tight tabular-nums transition-colors duration-300 ${
                      lit ? textPrimary : textMuted
                    }`}
                  >
                    {metric.value}
                  </dd>
                </div>
              )
            })}
          </dl>

          {/* 实时气候与设备运行摘要 */}
          {isVilla ? (
            <VillaScriptList
              selected={activeAutomationScriptId}
              onSelect={handlePreviewAutomationScript}
              accent={accentText}
              idle={textSecondary}
              border={hairlineBorder}
            />
          ) : (
            <div
              data-slot="climate-summary-card"
              className={`mt-3.5 border-t pt-3 ${hairlineBorder}`}
            >
              <p
                className={`text-[11.5px] leading-[1.48] font-medium tabular-nums transition-colors duration-300 ${
                  inStage4LightingZone ? textPrimary : textSecondary
                }`}
              >
                {timePreset.label} · {weatherPreset.climateTitle} · 室外{' '}
                {weatherPreset.outdoorTempC}
                °C →{' '}
                <span className="whitespace-nowrap">
                  室内 <span className={accentText}>{weatherPreset.indoorTempC.toFixed(1)}°C</span>
                </span>
              </p>
              <p
                className={`mt-1 text-[11px] leading-[1.5] transition-colors duration-300 ${
                  inStage4LightingZone ? textSecondary : textMuted
                }`}
              >
                湿度 {weatherPreset.humidityPct}% · {activeDeviceSummary}
              </p>
            </div>
          )}
        </div>

        {/* 左下：象牙暖白主按钮 + 发丝透明描边副按钮 + 真实 #desktop 发布契约 */}
        <div className="pointer-events-auto space-y-2.5">
          <div className="flex flex-col gap-2">
            <Link
              href="/express"
              className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-medium tracking-[0.01em] transition-colors ${primaryCtaClass}`}
            >
              <span>上传平面图</span>
              <ArrowRight className="size-3.5" />
            </Link>
            <button
              type="button"
              data-action="open-proposal-drawer"
              onClick={() => setProposalOpen(true)}
              className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-medium tracking-[0.01em] transition-colors ${secondaryCtaClass}`}
            >
              <FileText className={`size-3.5 ${accentText}`} />
              <span>查看方案</span>
            </button>
          </div>

          <div
            id="desktop"
            className={`space-y-1.5 border-t pt-2.5 text-[11.5px] ${hairlineBorder} ${textSecondary}`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link
                href="/download"
                className={`inline-flex items-center gap-1 transition-colors hover:underline underline-offset-4 ${textSecondary}`}
              >
                <Download className="size-3" />
                <span>下载专业版</span>
              </Link>
              {desktopAllowed && (
                <Link
                  href="/projects"
                  className={`inline-flex items-center gap-0.5 font-medium hover:underline underline-offset-4 ${textPrimary}`}
                >
                  <span>进入工作台</span>
                  <ArrowUpRight className="size-3" />
                </Link>
              )}
            </div>

            {hasDesktopRelease && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                {winAsset && (
                  <a
                    href={`${DESKTOP_DOWNLOADS_PATH}/latest/windows`}
                    className={`hover:underline underline-offset-2 ${accentText}`}
                  >
                    Windows
                  </a>
                )}
                {macArmAsset && (
                  <a
                    href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`}
                    className={`hover:underline underline-offset-2 ${accentText}`}
                  >
                    Mac (Apple)
                  </a>
                )}
                {macX64Asset && (
                  <a
                    href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-x64`}
                    className={`hover:underline underline-offset-2 ${accentText}`}
                  >
                    Mac (Intel)
                  </a>
                )}
                {macFallbackAsset && (
                  <a
                    href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`}
                    className={`hover:underline underline-offset-2 ${accentText}`}
                  >
                    macOS
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* ── 3. 桌面端另一侧建筑目录级极简空间控台（与左栏严格对称：无厚重外框、发丝水平分隔、零亮蓝） ── */}
      <aside
        aria-label="演进进度与空间互动控制台"
        data-slot="desktop-right-rail"
        className="pointer-events-none fixed inset-y-0 right-0 z-30 hidden w-[228px] flex-col justify-between px-5 pt-6 pb-10 [contain:layout_style] lg:flex xl:w-[244px] xl:px-6"
      >
        {/* 顶部：极简横向细体数字标尺（01 02 03 04）+ 轻量文字演进按钮（示例 01 与示例 02 统一体验） */}
        <div className="pointer-events-auto">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-medium tracking-[0.02em] ${
                isFreeExplore ? accentText : textSecondary
              }`}
            >
              {isFreeExplore
                ? '自由探索中'
                : isVilla
                  ? isAutoPlaying
                    ? '激光演进中'
                    : '别墅演进中'
                  : '向下滚动演进'}
            </span>
            <div className="flex items-center gap-2">
              <span
                ref={progressPctRef}
                className={`font-mono text-[11px] font-normal tabular-nums ${textSecondary}`}
              >
                {progressPct}%
              </span>
              <button
                type="button"
                data-action="toggle-autoplay"
                onClick={handleToggleAutoPlay}
                className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  isDarkChrome
                    ? 'text-[#F4F1EA]/90 hover:text-[#DFC293]'
                    : 'text-[#18181B]/90 hover:text-[#6D502E]'
                }`}
              >
                {isAutoPlaying ? (
                  <Pause className="size-2.5" />
                ) : showReplayIcon ? (
                  <RotateCcw className="size-2.5" />
                ) : (
                  <Play className="size-2.5" />
                )}
                <span>{autoPlayLabel}</span>
              </button>
            </div>
          </div>

          <nav aria-label="空间演进阶段" className="mt-2.5">
            <div className={`grid grid-cols-4 border-b ${hairlineBorder}`}>
              {HERO_MORPH_STAGES.map((stage) => {
                const isCurrent = currentStage.id === stage.id
                const isPassed = currentStage.index > stage.index
                return (
                  <button
                    key={stage.id}
                    type="button"
                    title={`${stage.code} ${stage.shortLabel}`}
                    onClick={() => scrollToProgress(stage.anchorProgress)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`relative flex h-7 items-center justify-center font-mono text-[11.5px] tracking-[0.06em] tabular-nums transition-colors ${
                      isCurrent
                        ? `${textPrimary} font-medium after:absolute after:inset-x-1.5 after:-bottom-px after:h-[1.5px] ${
                            isDarkChrome ? 'after:bg-[#DFC293]' : 'after:bg-[#8B6B43]'
                          }`
                        : isPassed
                          ? isDarkChrome
                            ? 'text-[#C7A97C] hover:text-[#F4F1EA]'
                            : `${accentText} hover:text-[#18181B]`
                          : `${textMuted} ${isDarkChrome ? 'hover:text-[#F4F1EA]' : 'hover:text-[#18181B]'}`
                    }`}
                  >
                    {stage.code}
                  </button>
                )
              })}
            </div>
          </nav>
        </div>

        {/* 中部：无重框建筑目录级控台（发丝水平分隔 + 极简分段轨道 + 标准全屋场景/剧本矩阵 + 发丝透视行） */}
        <div
          className={`pointer-events-auto my-auto ${isVilla ? 'space-y-2.5 py-2' : 'space-y-3.5 py-3'}`}
        >
          {/* 第 1 组 · 时段天光（超薄发丝分段轨道） */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                时段天光
              </span>
              <span className={`font-mono text-[10.5px] tabular-nums ${accentText}`}>
                {timePreset.timeLabel}
              </span>
            </div>
            <div
              role="group"
              aria-label="时段天光切换"
              className={`mt-1.5 grid ${isVilla ? 'grid-cols-4' : 'grid-cols-3'} gap-0.5 ${segmentedTrack}`}
            >
              {timePresets.map((t) => {
                const Icon = TIME_OF_DAY_ICONS[t.id]
                const active = activeTimeOfDay === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-time-btn={t.id}
                    aria-pressed={active}
                    onClick={() => handleSelectTimeOfDay(t.id)}
                    className={`flex min-h-[26px] items-center justify-center gap-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors ${
                      active ? segmentedActive : segmentedIdle
                    }`}
                  >
                    {!isVilla && <Icon className="size-3 shrink-0 opacity-80" />}
                    <span>{t.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 第 2 组 · 天气情境（同款超薄发丝分段轨道 + 极细等宽温差） */}
          <div className={`border-t pt-3 ${hairlineBorder}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                天气情境
              </span>
              <span className={`font-mono text-[10.5px] tabular-nums ${accentText}`}>
                {weatherPreset.outdoorTempC}° → {weatherPreset.indoorTempC.toFixed(1)}°
              </span>
            </div>
            <div
              role="group"
              aria-label="独立天气情境切换"
              className={`mt-1.5 grid ${isVilla ? 'grid-cols-4' : 'grid-cols-3'} gap-0.5 ${segmentedTrack}`}
            >
              {weatherPresets.map((w) => {
                const Icon = WEATHER_ICONS[w.id]
                const active = activeWeather === w.id
                return (
                  <button
                    key={w.id}
                    type="button"
                    data-weather-btn={w.id}
                    aria-pressed={active}
                    onClick={() => handleSelectWeather(w.id)}
                    className={`flex min-h-[26px] items-center justify-center gap-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors ${
                      active ? segmentedActive : segmentedIdle
                    }`}
                  >
                    {!isVilla && <Icon className="size-3 shrink-0 opacity-80" />}
                    <span>{w.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 第 3 组 · 全屋标准场景 / 场景剧本 */}
          {isVilla ? (
            <>
              <div className={`border-t pt-2.5 ${hairlineBorder}`}>
                <VillaStandardScenes
                  selectedSceneId={activeVillaScene}
                  onSelectScene={handleSelectVillaScene}
                  isDarkChrome={isDarkChrome}
                  textSecondary={textSecondary}
                  accentDotBg={accentDotBg}
                />
              </div>
              <section className={`border-t pt-2.5 ${hairlineBorder}`}>
                <VillaQuickControls
                  onCommand={handleVillaCommand}
                  accent={accentText}
                  idle={textSecondary}
                  track={segmentedTrack}
                />
              </section>
            </>
          ) : (
            <div className={`border-t pt-3 ${hairlineBorder}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
                  场景剧本
                </span>
                <span className={`text-[10px] tracking-[0.02em] ${textMuted}`}>6 套联动</span>
              </div>
              <div
                role="group"
                aria-label="自动化剧本逐条演示"
                className="mt-1.5 grid grid-cols-2 gap-1"
              >
                {AUTOMATION_SCRIPTS.map((script) => {
                  const Icon = SCRIPT_ICONS[script.id] ?? Sparkles
                  const active = activeAutomationScriptId === script.id
                  return (
                    <button
                      key={script.id}
                      type="button"
                      data-script-btn={script.id}
                      aria-pressed={active}
                      onClick={() => handlePreviewAutomationScript(script)}
                      className={`flex min-h-[30px] items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[11.5px] font-medium transition-colors ${
                        active
                          ? isDarkChrome
                            ? 'border-[#DFC293]/35 bg-[#DFC293]/[0.12] text-[#E5CCA3]'
                            : 'border-[#8B6B43]/35 bg-[#8B6B43]/[0.10] text-[#6D502E]'
                          : isDarkChrome
                            ? 'border-transparent bg-transparent text-[#C7C4BC] hover:bg-white/[0.05] hover:text-[#F4F1EA]'
                            : 'border-transparent bg-transparent text-[#3F3E3B] hover:bg-black/[0.04] hover:text-[#18181B]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Icon
                          className={`size-3 shrink-0 ${active ? 'opacity-100' : 'opacity-60'}`}
                        />
                        <span className="truncate">{script.shortTitle}</span>
                      </span>
                      {active && (
                        <span
                          className={`inline-flex size-1.5 shrink-0 rounded-full ${accentDotBg}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* 第 4 组 · 空间透视（极简 3 列发丝文字切换行，暖香槟微点标识开启态） */}
          <div className={`border-t pt-3 ${hairlineBorder}`}>
            <p className={`text-[10.5px] font-medium tracking-[0.04em] ${textSecondary}`}>
              空间透视
            </p>
            <div
              role="group"
              aria-label="空间透视叠加开关"
              className="mt-1.5 grid grid-cols-3 gap-1"
            >
              {(
                [
                  {
                    action: 'toggle-translucent-walls',
                    label: '透视墙',
                    active: translucentWalls,
                    onClick: handleToggleTranslucentWalls,
                  },
                  {
                    action: 'toggle-floor-heating',
                    label: '地暖',
                    active: showFloorHeatingXray,
                    onClick: handleToggleFloorHeatingXray,
                  },
                  {
                    action: 'toggle-wifi-coverage',
                    label: 'Wi-Fi',
                    active: showWifiCoverage,
                    onClick: handleToggleWifiCoverage,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.action}
                  type="button"
                  data-action={item.action}
                  aria-pressed={item.active}
                  onClick={item.onClick}
                  className={`flex min-h-[28px] items-center justify-center gap-1.5 rounded-md px-1 py-1 text-[11px] font-medium transition-colors ${
                    item.active
                      ? isDarkChrome
                        ? 'bg-white/[0.06] text-[#F4F1EA]'
                        : 'bg-black/[0.05] text-[#18181B]'
                      : `${textMuted} ${isDarkChrome ? 'hover:text-[#F4F1EA]' : 'hover:text-[#18181B]'}`
                  }`}
                >
                  <span
                    className={`inline-flex size-1.5 shrink-0 rounded-full transition-colors ${
                      item.active
                        ? isDarkChrome
                          ? 'bg-[#DFC293] shadow-[0_0_6px_rgba(223,194,147,0.6)]'
                          : 'bg-[#8B6B43]'
                        : isDarkChrome
                          ? 'bg-white/[0.18]'
                          : 'bg-black/[0.16]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <p
              className={`mt-2.5 flex items-center gap-1.5 text-[10.5px] leading-snug ${textMuted}`}
            >
              <Move3d className={`size-3 shrink-0 ${isFreeExplore ? accentText : 'opacity-70'}`} />
              <span>点画面设备亦可直控</span>
            </p>
          </div>
        </div>

        {/* 底部：与右栏等宽的极简发丝方案书入口（示例 01 展示生态参考预算；示例 02 仅展示中性交付方案入口，不显示 110㎡ 金额） */}
        <div className="pointer-events-auto">
          <button
            type="button"
            data-action="open-proposal-drawer"
            data-slot="home-budget-pill"
            onClick={() => setProposalOpen(true)}
            className={`group flex w-full flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
              isDarkChrome
                ? 'border-white/[0.08] bg-white/[0.03] hover:border-[#DFC293]/30 hover:bg-white/[0.05]'
                : 'border-black/[0.08] bg-black/[0.02] hover:border-[#8B6B43]/30 hover:bg-black/[0.04]'
            }`}
          >
            {isVilla ? (
              <span className={`text-[11px] font-medium ${textSecondary}`}>
                全屋交付样板 · 按户型定制
              </span>
            ) : (
              <span className={`text-[11px] font-medium ${textSecondary}`}>
                {activeEcosystemPlan.shortName} · 参考预算{' '}
                <strong className={`font-mono font-medium tabular-nums ${textPrimary}`}>
                  {formatCny(referenceTotal)}
                </strong>
              </span>
            )}
            <span
              className={`mt-1 inline-flex items-center gap-1 text-[12px] font-medium tracking-[0.01em] ${accentText}`}
            >
              <span>查看全屋交付方案书</span>
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        </div>
      </aside>

      {/* ── 4. 移动端轻盈浮标（<1024px：曜石黑 + 暖香槟 + 发丝线体系，零遮挡、零横滚） ── */}
      <div
        data-slot="mobile-top-mark"
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3.5 lg:hidden"
      >
        <Link
          href="/"
          className={`pointer-events-auto inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] ${textPrimary}`}
        >
          <span
            className={`inline-flex size-1.5 rounded-full ${
              isDarkChrome ? 'bg-[#DFC293] shadow-[0_0_8px_rgba(223,194,147,0.65)]' : 'bg-[#8B6B43]'
            }`}
            aria-hidden="true"
          />
          <span>{APP_NAME}</span>
        </Link>
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            data-action="open-proposal-drawer"
            onClick={() => setProposalOpen(true)}
            className={`rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors ${floatingGlass}`}
          >
            查看方案
          </button>
          <Link
            href="/express"
            className={`rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors ${primaryCtaClass}`}
          >
            上传平面图
          </Link>
        </div>
      </div>

      <section className="pointer-events-none fixed inset-x-0 top-12 z-30 flex justify-center px-3 lg:hidden">
        {demoSwitcher}
      </section>

      <div
        data-slot="mobile-bottom-pill"
        className="pointer-events-none fixed inset-x-0 bottom-8 z-30 flex justify-center px-3 lg:hidden"
      >
        {!inStage4LightingZone ? (
          <div
            className={`pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-full px-3.5 py-2 text-[12px] ${floatingGlass}`}
          >
            <span className={`shrink-0 font-medium tabular-nums ${accentText}`}>
              {currentLayer.code} · {currentLayer.shortLabel}
            </span>
            <span className={`truncate font-medium ${textPrimary}`}>{currentLayer.caption}</span>
            <button
              type="button"
              onClick={handleToggleAutoPlay}
              className={`ml-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                isDarkChrome ? 'bg-white/[0.12] text-[#F4F1EA]' : 'bg-black/[0.06] text-[#18181B]'
              }`}
            >
              {isAutoPlaying ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
              <span>{isAutoPlaying ? '暂停' : '演进'}</span>
            </button>
          </div>
        ) : (
          <div
            className={`pointer-events-auto flex w-full max-w-[366px] flex-col gap-2 rounded-2xl px-2.5 py-2 ${floatingGlass}`}
          >
            {isVilla && (
              <VillaMobileEvolutionBar
                currentStage={currentStage}
                isAutoPlaying={isAutoPlaying}
                showReplayIcon={showReplayIcon}
                autoPlayLabel={autoPlayLabel}
                isDarkChrome={isDarkChrome}
                hairlineBorder={hairlineBorder}
                textSecondary={textSecondary}
                accentText={accentText}
                onJumpStage={(anchorProgress) => scrollToProgress(anchorProgress)}
                onToggleAutoPlay={handleToggleAutoPlay}
                onOpenProposal={() => setProposalOpen(true)}
              />
            )}
            <div className="flex items-center justify-between gap-1">
              <div
                role="tablist"
                aria-label="移动端空间控制分类"
                className={`${isVilla ? 'grid w-full grid-cols-7' : 'inline-flex items-center'} rounded-lg p-0.5 ${
                  isDarkChrome
                    ? 'border border-white/[0.07] bg-white/[0.04]'
                    : 'border border-black/[0.07] bg-black/[0.035]'
                }`}
              >
                {(isVilla
                  ? ([
                      { id: 'scene', label: '场景' },
                      { id: 'script', label: '剧本' },
                      { id: 'garage', label: '车家' },
                      { id: 'time', label: '时段' },
                      { id: 'weather', label: '天气' },
                      { id: 'overlay', label: '透视' },
                      { id: 'camera', label: '机位' },
                    ] as const)
                  : ([
                      { id: 'script', label: '剧本' },
                      { id: 'time', label: '时段' },
                      { id: 'weather', label: '天气' },
                      { id: 'overlay', label: '透视' },
                      { id: 'camera', label: '机位' },
                    ] as const)
                ).map((tab) => {
                  const active = mobileConsoleTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMobileConsoleTab(tab.id)}
                      className={`min-h-[26px] rounded-md ${isVilla ? 'px-1' : 'px-2'} py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? isDarkChrome
                            ? 'bg-white/[0.12] text-[#E5CCA3]'
                            : 'bg-white text-[#18181B] shadow-xs'
                          : isDarkChrome
                            ? 'text-[#98958E]'
                            : 'text-[#52504A]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
              {!isVilla && (
                <button
                  type="button"
                  data-action="open-proposal-drawer"
                  onClick={() => setProposalOpen(true)}
                  className={`inline-flex min-h-[26px] shrink-0 items-center gap-0.5 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    isDarkChrome
                      ? 'border-[#DFC293]/35 bg-[#DFC293]/[0.14] text-[#E5CCA3]'
                      : 'border-[#8B6B43]/30 bg-[#8B6B43]/[0.10] text-[#6D502E]'
                  }`}
                >
                  <span>方案</span>
                  <ArrowRight className="size-3" />
                </button>
              )}
            </div>

            {mobileConsoleTab === 'scene' && isVilla && (
              <VillaMobileStandardScenes
                selectedSceneId={activeVillaScene}
                onSelectScene={handleSelectVillaScene}
                isDarkChrome={isDarkChrome}
              />
            )}

            {mobileConsoleTab === 'script' && (
              <div className={`grid gap-1 ${isVilla ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {scripts.map((script) => {
                  const active = activeAutomationScriptId === script.id
                  return (
                    <button
                      key={script.id}
                      type="button"
                      data-mobile-script-btn={script.id}
                      aria-pressed={active}
                      onClick={() => handlePreviewAutomationScript(script)}
                      className={`flex min-h-[28px] items-center justify-center rounded-lg border px-1 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? isDarkChrome
                            ? 'border-[#DFC293]/35 bg-[#DFC293]/[0.14] text-[#E5CCA3]'
                            : 'border-[#8B6B43]/35 bg-[#8B6B43]/[0.10] text-[#6D502E]'
                          : isDarkChrome
                            ? 'border-white/[0.06] bg-white/[0.03] text-[#C7C4BC]'
                            : 'border-black/[0.06] bg-black/[0.025] text-[#3F3E3B]'
                      }`}
                    >
                      {isVilla ? script.title : script.shortTitle}
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'time' && (
              <div className={`grid gap-1 ${isVilla ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {timePresets.map((t) => {
                  const active = activeTimeOfDay === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectTimeOfDay(t.id)}
                      className={`flex min-h-[28px] items-center justify-center rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? segmentedActive
                          : isDarkChrome
                            ? 'bg-white/[0.04] text-[#98958E]'
                            : 'bg-black/[0.035] text-[#52504A]'
                      }`}
                    >
                      {t.label}
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'weather' && (
              <div className={`grid gap-1 ${isVilla ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {weatherPresets.map((w) => {
                  const active = activeWeather === w.id
                  return (
                    <button
                      key={w.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectWeather(w.id)}
                      className={`flex min-h-[28px] items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                        active
                          ? segmentedActive
                          : isDarkChrome
                            ? 'bg-white/[0.04] text-[#98958E]'
                            : 'bg-black/[0.035] text-[#52504A]'
                      }`}
                    >
                      <span>{w.label}</span>
                      <span className="opacity-70">{w.outdoorTempC}°</span>
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'overlay' && (
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    {
                      label: '透视墙',
                      active: translucentWalls,
                      onClick: handleToggleTranslucentWalls,
                    },
                    {
                      label: '地暖',
                      active: showFloorHeatingXray,
                      onClick: handleToggleFloorHeatingXray,
                    },
                    {
                      label: 'Wi-Fi',
                      active: showWifiCoverage,
                      onClick: handleToggleWifiCoverage,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={item.active}
                    onClick={item.onClick}
                    className={`flex min-h-[28px] items-center justify-center gap-1.5 rounded-lg border px-1 py-1 text-[11px] font-medium transition-colors ${
                      item.active
                        ? isDarkChrome
                          ? 'border-[#DFC293]/35 bg-[#DFC293]/[0.12] text-[#E5CCA3]'
                          : 'border-[#8B6B43]/35 bg-[#8B6B43]/[0.10] text-[#6D502E]'
                        : isDarkChrome
                          ? `border-white/[0.06] bg-white/[0.03] ${isVilla ? textSecondary : 'text-[#84817A]'}`
                          : 'border-black/[0.06] bg-black/[0.025] text-[#52504A]'
                    }`}
                  >
                    <span
                      className={`inline-flex size-1.5 rounded-full ${
                        item.active ? accentDotBg : isDarkChrome ? 'bg-white/20' : 'bg-black/20'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            {mobileConsoleTab === 'camera' && (
              <div className="grid grid-cols-4 gap-1">
                {cameraPresets.map((preset) => {
                  const active = (focusedRoomId ?? activeCinemaCamera) === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-cinema-preset={preset.id}
                      aria-pressed={active}
                      onClick={() => handleSelectCinemaCamera(preset.id)}
                      className={`flex min-h-[28px] items-center justify-center rounded-lg px-1 py-1 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? isDarkChrome
                            ? 'bg-white/[0.12] text-[#E5CCA3]'
                            : 'bg-[#18181B]/[0.08] text-[#18181B]'
                          : isDarkChrome
                            ? 'bg-white/[0.04] text-[#98958E]'
                            : 'bg-black/[0.035] text-[#52504A]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            )}
            {mobileConsoleTab === 'garage' && isVilla && (
              <VillaQuickControls
                compact
                onCommand={handleVillaCommand}
                accent={accentText}
                idle={textSecondary}
                track={segmentedTrack}
              />
            )}
          </div>
        )}
      </div>

      {/* ── 5. 单轨 2D→3D 滚动演进轨道（滚到 100% 即停在 3D 自由探索） ── */}
      <main>
        <div
          ref={trackRef}
          data-slot="hero-scroll-track"
          className={`pointer-events-none relative z-0 ${isVilla ? 'h-dvh' : 'h-[880vh] lg:h-[1080vh]'}`}
          aria-hidden="true"
        />
      </main>

      {/* ── 6. 极简单行底部备案栏（工信部 ICP 备案链接，贴底零重叠） ── */}
      <footer
        data-slot="home-icp-footer"
        className="pointer-events-none fixed inset-x-0 bottom-1.5 z-20 flex justify-center px-4 lg:bottom-2.5"
      >
        <p
          className={`pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 text-[11px] leading-tight ${textSecondary}`}
        >
          <span>
            © {new Date().getFullYear()} {COMPANY_NAME}
          </span>
          <span aria-hidden="true">·</span>
          <IcpFilingLink className={`hover:underline underline-offset-2 ${textSecondary}`} />
        </p>
      </footer>

      {/* ── 7. Apple 滑出式《全屋智能交付方案书》4 标签抽屉（双真实生态 × 系统/房间双视角 × 业主/留白双版 × 3D 联动） ── */}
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
            if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
              scrollToProgress(1.0)
            }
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
          hasDesktopRelease={hasDesktopRelease}
          winAsset={winAsset}
          macArmAsset={macArmAsset}
          wechatQrUrl={wechatQrUrl}
          wechatQrCaption={wechatQrCaption}
        />
      )}
    </div>
  )
}
