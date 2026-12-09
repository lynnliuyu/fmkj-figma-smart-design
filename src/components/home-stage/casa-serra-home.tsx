'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  Blinds,
  CloudRain,
  Crosshair,
  DoorOpen,
  Download,
  Fan,
  FileText,
  Film,
  Flame,
  Home,
  KeyRound,
  Layers,
  MapPin,
  Moon,
  Move3d,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Sunset,
  Thermometer,
  Wifi,
  Wind,
  X,
} from 'lucide-react'

import { IcpFilingLink } from '@/components/landing/landing-chrome'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import {
  DESKTOP_DOWNLOADS_PATH,
  formatBytes,
  pickDesktopAsset,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'
import type {
  Twin3dCinemaCameraPreset,
  Twin3dDeviceCommand,
  Twin3dOutboundDeviceToggled,
  Twin3dOutboundLoadingProgress,
  Twin3dOutboundPointSelected,
  Twin3dStudioTheme,
  Twin3dTelemetryOverride,
  Twin3dWeatherType,
} from '@/lib/twin3d-payload'

import { ReferenceFallbackStage } from './reference-fallback-stage'
import {
  HERO_MORPH_STAGES,
  HOME_CINEMA_CAMERA_PRESETS,
  HOME_MODE_PRESETS,
  HOME_WEATHER_PRESETS,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  SMART_SUBSYSTEMS,
  TIME_OF_DAY_PRESETS,
  computeReferenceQuoteTotal,
  formatCny,
  resolveHeroMorphStage,
  type HomeModeId,
  type HomeWeatherId,
  type QuoteViewMode,
  type TimeOfDayId,
} from './stage-data'

const SUBSYSTEM_MAP = new Map(SMART_SUBSYSTEMS.map((s) => [s.id, s]))
const ROOM_MAP = new Map(REFERENCE_RESIDENCE_ROOMS.map((r) => [r.id, r]))
const TIME_MAP = new Map(TIME_OF_DAY_PRESETS.map((t) => [t.id, t]))
const MODE_MAP = new Map(HOME_MODE_PRESETS.map((m) => [m.id, m]))
const WEATHER_MAP = new Map(HOME_WEATHER_PRESETS.map((w) => [w.id, w]))
const CINEMA_CAMERA_MAP = new Map(HOME_CINEMA_CAMERA_PRESETS.map((c) => [c.id, c]))

const WORKFLOW_PILLARS = [
  { code: '01', title: '2D 平面图输入', detail: '支持手机翻拍、物业纸质图与 CAD 截图' },
  { code: '02', title: '规范化重建', detail: '自动对齐外墙、门窗洞口与十区尺标' },
  { code: '03', title: '智能点位布局', detail: '灯、窗、风、暖、网、锁十区精准落位' },
  { code: '04', title: '实时 3D 生长', detail: '家居先于墙面升起，光影与水地暖实时可控' },
  { code: '05', title: '单源智能报价', detail: '业主参考价与集成商留白报价一键切换' },
  { code: '06', title: '整套交付方案', detail: '3D 漫游、报价单、施工点位图同步输出' },
] as const

const STAGE_METRICS = [
  { value: '113.4 m²', label: '建筑格局', activeFromStage: 0 },
  { value: '10 区', label: '功能分区', activeFromStage: 0 },
  { value: '28 件', label: '定制与软装', activeFromStage: 1 },
  { value: '58 处', label: '智能点位', activeFromStage: 3 },
] as const

/** 宿主仪式感节奏控速器参数：前向最大 0.172/s（完整 0→100% 约 5.8 秒利落灵动），回卷最大 0.28/s */
const MAX_FORWARD_RATE = 0.172
const MAX_BACKWARD_RATE = 0.28
const PACEMAKER_DAMPING = 4.6
const FREE_EXPLORE_THRESHOLD = 0.96

const TIME_OF_DAY_ICONS: Record<TimeOfDayId, typeof Sun> = {
  day: Sun,
  sunset: Sunset,
  night: Moon,
}

const MODE_ICONS: Record<HomeModeId, typeof Home> = {
  home: Home,
  cinema: Film,
  guest: Sparkles,
  away: ShieldCheck,
}

const WEATHER_ICONS: Record<HomeWeatherId, typeof Sun> = {
  clear: Sun,
  rain: CloudRain,
  snow: Snowflake,
}

type QuickDeviceId =
  | 'lock'
  | 'window'
  | 'curtain'
  | 'ac'
  | 'washer'
  | 'hood'
  | 'purifier'
  | 'switch_panel'

interface QuickDeviceState {
  lock: boolean
  window: boolean
  curtain: boolean
  ac: boolean
  washer: boolean
  hood: boolean
  purifier: boolean
  switch_panel: boolean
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
  desktopAllowed: boolean
  desktopReleases: DesktopReleaseManifest
  wechatQrUrl: string
  wechatQrCaption: string
}

/**
 * 繁梦空间官网首页 —— 唯一、完整的 Apple 实景 3D 展厅（四季天气温度联动 + 6 大设备特效场景 + 4 维空间透视 + 方案抽屉联动）。
 *
 * 核心体验与架构原则：
 * 1. `<main>` 仅保留 2D→3D 滚动演进轨道（桌面 `1080vh` / 移动 `880vh`），滚到 `100%` 即停在全屏 3D 自由探索；
 * 2. 控制台集齐时段天光（日间 / 黄昏 / 夜间）、全屋模式（回家 / 影院 / 会客 / 离家）、独立天气（晴朗 / 细雨 / 飘雪）、
 *    空间透视（墙面透明 / 地暖透视 / Wi-Fi 覆盖 / 智能点位）与全屋 7 类设备门窗实时互动；
 * 3. 方案抽屉内的每条报价行与 10 间功能区卡片均可点击直达 3D 对应房间聚焦，顶部轻浮「当前聚焦 · 返回全景」与实时联动反馈胶囊；
 * 4. 严格守住 `e2e/smoke.mjs`、桌面端发布契约、零禁止词与全站公网 ICP 备案号要求。
 */
export function CasaSerraHome({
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

  const [visualProgress, setVisualProgress] = useState<number>(0)
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false)
  const [proposalOpen, setProposalOpen] = useState<boolean>(false)

  // 四维彻底解耦控制状态：时段（默认夜间 + 日间/黄昏/夜间） × 模式（回家/影院/会客/离家） × 天气（晴朗/细雨/飘雪） × 空间透视（默认墙面透明）
  const [activeTimeOfDay, setActiveTimeOfDay] = useState<TimeOfDayId>('night')
  const [activeMode, setActiveMode] = useState<HomeModeId>('home')
  const [activeWeather, setActiveWeather] = useState<HomeWeatherId>('clear')
  const [translucentWalls, setTranslucentWalls] = useState<boolean>(true)
  const [showFloorHeatingXray, setShowFloorHeatingXray] = useState<boolean>(false)
  const [showWifiCoverage, setShowWifiCoverage] = useState<boolean>(false)
  const [showMepPoints, setShowMepPoints] = useState<boolean>(false)
  const [quickDevices, setQuickDevices] = useState<QuickDeviceState>({
    lock: false,
    window: false,
    curtain: true,
    ac: true,
    washer: false,
    hood: false,
    purifier: true,
    switch_panel: true,
  })
  const [commandSyncSeq, setCommandSyncSeq] = useState<number>(0)

  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(null)
  const [activeCinemaCamera, setActiveCinemaCamera] = useState<Twin3dCinemaCameraPreset>('overview')
  const [selectedPoint, setSelectedPoint] = useState<Twin3dOutboundPointSelected | null>(null)
  const [actionToast, setActionToast] = useState<{ id: number; text: string } | null>(null)
  const [mobileConsoleTab, setMobileConsoleTab] = useState<
    'time' | 'mode' | 'weather' | 'overlay' | 'camera' | 'device'
  >('time')

  const [quoteMode, setQuoteMode] = useState<QuoteViewMode>('owner')
  const [mounted, setMounted] = useState<boolean>(false)
  const [reducedMotion, setReducedMotion] = useState<boolean>(false)
  const [webglSupported, setWebglSupported] = useState<boolean>(false)
  const [engineReady, setEngineReady] = useState<boolean>(false)
  const [viewportActive, setViewportActive] = useState<boolean>(true)
  const [loadingProgress, setLoadingProgress] = useState<{
    percent: number
    stage: string
    loadedCount: number
    totalCount: number
    done: boolean
  }>({
    percent: 8,
    stage: '正在启动 3D 引擎',
    loadedCount: 0,
    totalCount: 0,
    done: false,
  })

  const scrollTargetRef = useRef<number>(0)
  const visualProgressRef = useRef<number>(0)
  const lastUiVisualRef = useRef<number>(0)
  const lastDispatchedProgressRef = useRef<number>(-1)
  const lastAppliedThemeKeyRef = useRef<string | null>(null)
  const lastAppliedOverlayKeyRef = useRef<string | null>(null)
  const lastAppliedCommandSeqRef = useRef<number>(-1)
  const pendingCommandsRef = useRef<readonly Twin3dDeviceCommand[]>([
    ...HOME_MODE_PRESETS[0].commands,
    ...HOME_WEATHER_PRESETS[0].commands,
  ])
  const pendingTelemetryRef = useRef<Twin3dTelemetryOverride>(HOME_WEATHER_PRESETS[0].telemetry)
  const pendingFocusRoomRef = useRef<string | null>(null)
  const pendingCinemaCameraRef = useRef<Twin3dCinemaCameraPreset | null>(null)
  const receivedLoadingProgressRef = useRef<boolean>(false)
  const stageIntersectingRef = useRef<boolean>(true)
  const trackIntersectingRef = useRef<boolean>(true)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isAutoPlayingRef = useRef<boolean>(false)
  const reducedMotionRef = useRef<boolean>(false)
  const pacemakerRafRef = useRef<number>(0)
  const pacemakerLastMsRef = useRef<number>(0)
  const prevProgrammaticScrollYRef = useRef<number | null>(null)
  const lastProgrammaticScrollYRef = useRef<number | null>(null)
  const autoPlayStartedAtRef = useRef<number>(0)

  reducedMotionRef.current = reducedMotion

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

  const pushHeroProgress = useCallback((nextP: number, force = false) => {
    const clamped = Math.max(0, Math.min(1, nextP))
    visualProgressRef.current = clamped

    // 百分比文本与 data-visual-progress 直接走 DOM ref 写入，彻底消除 0→100% 滚动期间 300+ 次 React 全量重渲染
    if (progressPctRef.current) {
      progressPctRef.current.textContent = `${Math.round(clamped * 100)}%`
    }
    if (rootElRef.current) {
      rootElRef.current.setAttribute('data-visual-progress', clamped.toFixed(3))
    }

    if (twinHostRef.current?.isReady()) {
      if (force || Math.abs(lastDispatchedProgressRef.current - clamped) >= 0.00025) {
        lastDispatchedProgressRef.current = clamped
        twinHostRef.current.setHeroProgress(clamped)
      }
    }

    const prevUi = lastUiVisualRef.current
    const crossedFreeExplore =
      clamped >= FREE_EXPLORE_THRESHOLD !== prevUi >= FREE_EXPLORE_THRESHOLD
    const crossedStage = resolveHeroMorphStage(clamped).id !== resolveHeroMorphStage(prevUi).id
    const crossedLightingZone = clamped >= 0.8 !== prevUi >= 0.8
    const hitEndpoints = (clamped === 0 && prevUi !== 0) || (clamped === 1 && prevUi !== 1)

    if (force || crossedFreeExplore || crossedStage || crossedLightingZone || hitEndpoints) {
      lastUiVisualRef.current = clamped
      setVisualProgress(clamped)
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
        const span = getTrackSpan()
        const targetScrollY = Math.round(nextTarget * span)
        prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? targetScrollY
        lastProgrammaticScrollYRef.current = targetScrollY
        window.scrollTo({ top: targetScrollY, behavior: 'auto' })
      }

      const cur = visualProgressRef.current
      const target = scrollTargetRef.current
      const diff = target - cur
      let next = cur

      if (reducedMotionRef.current || Math.abs(diff) < 0.00025) {
        next = target
      } else {
        const rawStep = diff * (1 - Math.exp(-PACEMAKER_DAMPING * dt))
        const maxRate = diff > 0 ? MAX_FORWARD_RATE : MAX_BACKWARD_RATE
        const maxStep = maxRate * dt
        const clampedStep = Math.sign(rawStep) * Math.min(Math.abs(rawStep), maxStep)
        next = Math.max(0, Math.min(1, cur + clampedStep))
      }

      pushHeroProgress(next)

      if (isAutoPlayingRef.current && next >= 0.999 && target >= 0.999) {
        const span = getTrackSpan()
        const finalScrollY = Math.round(span)
        prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? finalScrollY
        lastProgrammaticScrollYRef.current = finalScrollY
        window.scrollTo({ top: finalScrollY, behavior: 'auto' })
        pushHeroProgress(1, true)
        isAutoPlayingRef.current = false
        setIsAutoPlaying(false)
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
    prevProgrammaticScrollYRef.current = null
    lastProgrammaticScrollYRef.current = null
    setIsAutoPlaying(false)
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
  }, [ensurePacemakerRunning, getTrackSpan, pushHeroProgress, stopAutoPlay])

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

  // 引擎就绪后立即同步当前视觉进度与视口活跃状态；若无外部精模上报则毫秒收口加载进度条（绝不人为假等）
  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const p = visualProgressRef.current
    lastDispatchedProgressRef.current = p
    twinHostRef.current.setHeroProgress(p)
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

  const timePreset = TIME_MAP.get(activeTimeOfDay) ?? TIME_OF_DAY_PRESETS[0]
  const modePreset = MODE_MAP.get(activeMode) ?? HOME_MODE_PRESETS[0]
  const weatherPreset = WEATHER_MAP.get(activeWeather) ?? HOME_WEATHER_PRESETS[0]
  const inStage4LightingZone = visualProgress >= 0.8
  const isFreeExplore = visualProgress >= FREE_EXPLORE_THRESHOLD

  // 严格解耦铁律：
  // - effectiveTheme / effectiveSolarHour 仅由第一行「时段（日间/黄昏/夜间）」决定，模式与天气绝不改写！
  // - effectiveWeather 仅由第三行「天气（晴朗/细雨/飘雪）」决定；
  // - effectiveTranslucent 默认开启，在 Stage 4 呈现通透晶体墙面。
  const effectiveTheme: Twin3dStudioTheme = inStage4LightingZone ? timePreset.theme : 'sunny'
  const effectiveSolarHour: number = inStage4LightingZone ? timePreset.solarHour : 11.2
  const effectiveWeather: Twin3dWeatherType = inStage4LightingZone ? weatherPreset.weather : 'clear'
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
    if (!engineReady || !inStage4LightingZone || !twinHostRef.current) return
    if (lastAppliedCommandSeqRef.current === commandSyncSeq) return
    lastAppliedCommandSeqRef.current = commandSyncSeq

    if (pendingCommandsRef.current.length > 0) {
      twinHostRef.current.sendCommands([...pendingCommandsRef.current])
    }
    if (pendingTelemetryRef.current) {
      twinHostRef.current.setTelemetryOverride(pendingTelemetryRef.current)
    }
  }, [engineReady, inStage4LightingZone, commandSyncSeq])

  // 独立空间透视叠加层同步：地暖盘管透视 + Wi-Fi 覆盖热力 + 智能点位高亮
  useEffect(() => {
    if (!engineReady || !twinHostRef.current) return
    const fhActive = inStage4LightingZone && showFloorHeatingXray
    const wifiActive = inStage4LightingZone && showWifiCoverage
    const mepActive = inStage4LightingZone && showMepPoints
    const overlayKey = `${fhActive ? 1 : 0}:${wifiActive ? 1 : 0}:${mepActive ? 1 : 0}`
    if (lastAppliedOverlayKeyRef.current === overlayKey) return
    lastAppliedOverlayKeyRef.current = overlayKey

    twinHostRef.current.setFloorHeatingXray(fhActive, fhActive)
    twinHostRef.current.setWifiCoverage(wifiActive)
    twinHostRef.current.setMepHighlight(mepActive, {
      showEdges: mepActive,
      showAnnotations: true,
    })
  }, [engineReady, inStage4LightingZone, showFloorHeatingXray, showWifiCoverage, showMepPoints])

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
    (targetProgress: number) => {
      if (typeof window === 'undefined') return
      stopAutoPlay()
      const clamped = Math.max(0, Math.min(1, targetProgress))
      const span = getTrackSpan()
      const targetScrollY = Math.round(clamped * span)
      scrollTargetRef.current = clamped
      prevProgrammaticScrollYRef.current = lastProgrammaticScrollYRef.current ?? targetScrollY
      lastProgrammaticScrollYRef.current = targetScrollY
      window.scrollTo({
        top: targetScrollY,
        behavior: 'auto',
      })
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
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
      scrollTargetRef.current = 0
      prevProgrammaticScrollYRef.current = 0
      lastProgrammaticScrollYRef.current = 0
      window.scrollTo({ top: 0, behavior: 'auto' })
      pushHeroProgress(0, true)
    } else {
      scrollTargetRef.current = visualProgressRef.current
      const startY = Math.round(window.scrollY)
      prevProgrammaticScrollYRef.current = startY
      lastProgrammaticScrollYRef.current = startY
    }
    isAutoPlayingRef.current = true
    setIsAutoPlaying(true)
    ensurePacemakerRunning()
  }, [ensurePacemakerRunning, pushHeroProgress, stopAutoPlay])

  const handleSelectTimeOfDay = useCallback(
    (timeId: TimeOfDayId) => {
      const target = TIME_MAP.get(timeId)
      if (!target) return
      setActiveTimeOfDay(timeId)
      showToast(target.toastMessage)
      if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
    },
    [scrollToProgress, showToast],
  )

  const handleSelectMode = useCallback(
    (modeId: HomeModeId) => {
      const target = MODE_MAP.get(modeId)
      if (!target) return
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
      setActiveMode(modeId)
      if (target.turnsOffFloorHeating) {
        setShowFloorHeatingXray(false)
      }
      setQuickDevices((prev) => ({
        ...prev,
        lock: modeId === 'home' ? false : modeId === 'away' ? false : prev.lock,
        curtain: modeId === 'home' || modeId === 'guest',
        ac: modeId === 'home' || modeId === 'guest',
        washer: modeId === 'away' ? false : prev.washer,
        hood: modeId === 'away' ? false : prev.hood,
        purifier: modeId === 'away' ? false : modeId === 'home' ? true : prev.purifier,
        switch_panel: modeId !== 'away',
      }))
      const nextCommands: Twin3dDeviceCommand[] = [...target.commands]
      // 若当前正处于飘雪/地暖开启状态且新模式非离家节能，保留水地暖供暖连续性
      if (!target.turnsOffFloorHeating && showFloorHeatingXray) {
        nextCommands.push({ type: 'floor_heating_all', on: true, targetTemp: 23 })
      }
      pendingCommandsRef.current = nextCommands
      pendingTelemetryRef.current = weatherPreset.telemetry
      setCommandSyncSeq((v) => v + 1)
      showToast(target.toastMessage)
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD) {
        twinHostRef.current?.focusRoom('all', 'iso')
      } else {
        scrollToProgress(1.0)
      }
    },
    [scrollToProgress, showFloorHeatingXray, showToast, weatherPreset.telemetry],
  )

  const handleSelectWeather = useCallback(
    (weatherId: HomeWeatherId) => {
      const target = WEATHER_MAP.get(weatherId)
      if (!target) return
      pendingFocusRoomRef.current = null
      setFocusedRoomId(null)
      setSelectedPoint(null)
      setActiveWeather(weatherId)
      setShowFloorHeatingXray(target.autoFloorHeatingXray)
      setQuickDevices((prev) => ({
        ...prev,
        ac: weatherId === 'rain' ? true : weatherId === 'snow' ? false : prev.ac,
      }))
      pendingCommandsRef.current = [...target.commands]
      pendingTelemetryRef.current = target.telemetry
      setCommandSyncSeq((v) => v + 1)
      showToast(target.toastMessage)
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD) {
        twinHostRef.current?.focusRoom('all', 'iso')
      } else {
        scrollToProgress(1.0)
      }
    },
    [scrollToProgress, showToast],
  )

  const handleToggleTranslucentWalls = useCallback(() => {
    setTranslucentWalls((prev) => {
      const next = !prev
      showToast(
        next ? '墙面透明已开启 · 穿墙查看全屋结构与设备运行' : '墙面透明已关闭 · 恢复建筑实体白墙',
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
        next ? 'Wi-Fi 覆盖已开启 · 7 节点外墙实裁柔和信号光域（0 越界）' : 'Wi-Fi 覆盖已关闭',
      )
      if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
      return next
    })
  }, [scrollToProgress, showToast])

  const handleToggleMepPoints = useCallback(() => {
    setShowMepPoints((prev) => {
      const next = !prev
      showToast(
        next ? '智能点位高亮已开启 · 标注全屋智能开关、中控屏与设备标高' : '智能点位高亮已关闭',
      )
      if (next && visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
        scrollToProgress(1.0)
      }
      return next
    })
  }, [scrollToProgress, showToast])

  const handleQuickDeviceToggle = useCallback(
    (deviceId: QuickDeviceId) => {
      const nextOn = !quickDevices[deviceId]
      setQuickDevices((prev) => ({ ...prev, [deviceId]: nextOn }))

      let commands: Twin3dDeviceCommand[] = []
      let toast = ''

      switch (deviceId) {
        case 'lock':
          commands = [{ type: 'security.lock', id: 'lock_D_ENTRY', locked: !nextOn }]
          toast = nextOn
            ? '入户智能门锁已开锁 · 入户门平滑开启并点亮玄关迎宾灯'
            : '入户智能门锁已反锁 · 入户门关闭归位'
          break
        case 'window':
          commands = [
            { type: 'security.contact', id: 'contact_WIN_LIVING', open: nextOn },
            { type: 'security.contact', id: 'contact_WIN_MASTER', open: nextOn },
            { type: 'security.contact', id: 'contact_D_MASTER', open: nextOn },
          ]
          toast = nextOn
            ? '门窗已开启透气 · 客厅落地窗、主卧飘窗与室内门扇同步平开'
            : '门窗已关闭归位'
          break
        case 'curtain':
          commands = [
            { type: 'curtain', id: 'curtain_WIN_LIVING', openPercent: nextOn ? 100 : 0 },
            { type: 'curtain', id: 'curtain_WIN_MASTER', openPercent: nextOn ? 100 : 0 },
            { type: 'curtain', id: 'curtain_WIN_MULTI', openPercent: nextOn ? 100 : 0 },
          ]
          toast = nextOn ? '全屋电动窗帘已展开 · 客厅与主卧窗纱平滑拉开' : '全屋电动窗帘已合拢'
          break
        case 'ac':
          commands = [
            {
              type: 'ac',
              id: 'ac_central_living_room',
              on: nextOn,
              mode: activeWeather === 'snow' ? 'heat' : 'cool',
              targetTemp: activeWeather === 'snow' ? 24 : 23.5,
            },
            {
              type: 'ac',
              id: 'ac_mep_master_ac',
              on: nextOn,
              mode: activeWeather === 'snow' ? 'heat' : 'cool',
              targetTemp: 24,
            },
          ]
          toast = nextOn
            ? activeWeather === 'snow'
              ? '中央空调制热已开启 · 客卧暖风气流循环启动'
              : '中央空调制冷已开启 · 客卧冷风气流动画启动'
            : '中央空调已关闭待机'
          break
        case 'washer':
          commands = [{ type: 'appliance', id: 'appliance_home_washer', on: nextOn, mode: 'auto' }]
          toast = nextOn
            ? '家政间洗烘一体机已启动 · 滚筒旋转与面板呼吸灯亮起'
            : '家政间洗烘一体机已暂停'
          break
        case 'hood':
          commands = [{ type: 'appliance', id: 'appliance_kit_hood', on: nextOn, mode: 'boost' }]
          toast = nextOn ? '厨房抽油烟机已启动 · 灶台照明与上升抽排气流开启' : '厨房抽油烟机已关闭'
          break
        case 'purifier':
          commands = [
            {
              type: 'appliance',
              id: 'appliance_living_air_purifier',
              on: nextOn,
              mode: nextOn ? 'boost' : 'auto',
            },
          ]
          toast = nextOn
            ? '客厅智能空气净化器已启动 · AQI 指示环变绿，顶部层流净化气流开启'
            : '客厅智能空气净化器已待机'
          break
        case 'switch_panel':
          commands = [
            {
              type: 'scene',
              sceneId: nextOn ? 'home' : 'cinema',
            },
          ]
          toast = nextOn
            ? '智能开关与中控屏已联动点亮全屋无主灯氛围光'
            : '智能开关已切换至低亮暗藏灯带氛围'
          break
      }

      pendingCommandsRef.current = commands
      if (visualProgressRef.current >= FREE_EXPLORE_THRESHOLD && twinHostRef.current?.isReady()) {
        twinHostRef.current.sendCommands(commands)
      } else {
        setCommandSyncSeq((v) => v + 1)
        scrollToProgress(1.0)
      }
      showToast(toast)
    },
    [activeWeather, quickDevices, scrollToProgress, showToast],
  )

  const handleDeviceToggledFrom3d = useCallback(
    (msg: Twin3dOutboundDeviceToggled) => {
      setQuickDevices((prev) => {
        switch (msg.category) {
          case 'lock_door_window':
            if (msg.entityId.includes('lock') || msg.entityId.includes('D_ENTRY')) {
              return { ...prev, lock: msg.active }
            }
            return { ...prev, window: msg.active }
          case 'curtain':
            return { ...prev, curtain: msg.active }
          case 'ac':
            return { ...prev, ac: msg.active }
          case 'washer':
            return { ...prev, washer: msg.active }
          case 'hood':
            return { ...prev, hood: msg.active }
          case 'purifier':
            return { ...prev, purifier: msg.active }
          case 'switch_panel':
            return { ...prev, switch_panel: msg.active }
          default:
            return prev
        }
      })
      showToast(msg.actionText)
    },
    [showToast],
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
        scrollToProgress(1.0)
      }
    },
    [scrollToProgress],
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

  const handleSelectCinemaCamera = useCallback(
    (preset: Twin3dCinemaCameraPreset) => {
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
        scrollToProgress(1.0)
      }
    },
    [scrollToProgress, showToast],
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
  const referenceTotal = useMemo(
    () => computeReferenceQuoteTotal(REFERENCE_RESIDENCE_QUOTE_ITEMS),
    [],
  )
  const focusedRoom = focusedRoomId ? (ROOM_MAP.get(focusedRoomId) ?? null) : null

  const isDarkChrome = inStage4LightingZone && timePreset.darkChrome
  const mountRealEngine = mounted && !reducedMotion && webglSupported
  const allowDirect3dInteract = mountRealEngine && engineReady && isFreeExplore && !proposalOpen
  const progressPct = Math.round(visualProgress * 100)
  const activeDeviceSummary = modePreset.deviceSummary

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

  const outerBgClass = !inStage4LightingZone
    ? 'bg-[#F5F5F7] text-[#1D1D1F]'
    : effectiveTheme === 'mist'
      ? 'bg-[#1A2535] text-[#F5F5F7]'
      : effectiveTheme === 'sunset'
        ? 'bg-[#231920] text-[#F5F5F7]'
        : effectiveTheme === 'night'
          ? 'bg-[#0A0A0C] text-[#F5F5F7]'
          : 'bg-[#F5F5F7] text-[#1D1D1F]'

  const glassSurface = isDarkChrome ? 'apple-liquid-glass-dark' : 'apple-liquid-glass'
  const panelSurface = isDarkChrome ? 'apple-glass-panel-dark' : 'apple-glass-panel'
  const chipSurface = isDarkChrome ? 'apple-glass-chip-dark' : 'apple-glass-chip'
  const textPrimary = isDarkChrome ? 'text-[#F5F5F7]' : 'text-[#1D1D1F]'
  const textSecondary = isDarkChrome ? 'text-[#C7C7CC]' : 'text-[#6E6E73]'
  const hairlineBorder = isDarkChrome ? 'border-white/[0.14]' : 'border-black/[0.08]'
  const accentText = isDarkChrome ? 'text-[#5AC8FA]' : 'text-[#0071E3]'

  const autoPlayLabel = isAutoPlaying ? '暂停' : isFreeExplore ? '重播' : '自动演进'

  return (
    <div
      ref={rootElRef}
      data-slot="apple-home-studio"
      data-stage={currentStage.id}
      data-dark-stage={isDarkChrome ? 'true' : 'false'}
      data-visual-progress={visualProgress.toFixed(3)}
      data-free-explore={isFreeExplore ? 'true' : 'false'}
      data-time-of-day={activeTimeOfDay}
      data-mode={activeMode}
      data-weather={activeWeather}
      data-translucent={translucentWalls ? 'true' : 'false'}
      data-floor-heating={showFloorHeatingXray ? 'true' : 'false'}
      data-wifi-coverage={showWifiCoverage ? 'true' : 'false'}
      data-mep-points={showMepPoints ? 'true' : 'false'}
      data-focused-room={focusedRoomId ?? ''}
      data-cinema-camera={activeCinemaCamera}
      data-viewport-active={viewportActive ? 'true' : 'false'}
      data-loading-percent={String(loadingProgress.percent)}
      data-loading-done={loadingProgress.done ? 'true' : 'false'}
      className={`apple-home-font relative min-h-screen transition-colors duration-500 selection:bg-[#0071E3] selection:text-white ${outerBgClass}`}
    >
      {/* ── 1. 全屏真实 twin-3d 舞台（100% 纵高呈现 10.7m×10.6m 改善三居；引擎就绪后卸载静态 2D 兜底图防透底与省合成层） ── */}
      {!(mountRealEngine && engineReady) && (
        <ReferenceFallbackStage
          isDark={isDarkChrome}
          visualMode3d={showFloorHeatingXray ? 'heating' : isDarkChrome ? 'night' : 'day'}
          isFallback={!mountRealEngine}
        />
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
            ref={twinHostRef}
            mode="hero"
            payload={null}
            plan={REFERENCE_RESIDENCE_PLAN_ID}
            initialViewMode="2d"
            initialTheme="sunny"
            interactive={true}
            intro={false}
            className="h-full w-full rounded-none border-0 bg-transparent"
            iframeClassName="h-full min-h-full lg:h-full"
            onReady={() => setEngineReady(true)}
            onRoomSelected={handleRoomSelectedFrom3d}
            onPointSelected={handlePointSelectedFrom3d}
            onDeviceToggled={handleDeviceToggledFrom3d}
            onLoadingProgress={handleLoadingProgress}
            onHeroWheel={handleHeroWheel}
          />
        </div>
      )}

      {/* ── 1a. 首页暗夜毛玻璃真实加载进度条（实时 0%→100% + 阶段提示，完成即刻平滑淡出、永不遮挡交互） ── */}
      {mountRealEngine && (
        <div
          data-slot="home-3d-loading-bar"
          role="status"
          aria-live="polite"
          aria-hidden={loadingProgress.done}
          className={`pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 transition-opacity duration-300 lg:bottom-24 ${
            loadingProgress.done ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="w-full max-w-[320px] rounded-2xl border border-white/15 bg-[#111216]/82 px-4 py-3 text-[#F5F5F7] shadow-[0_14px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                <span
                  className="inline-flex size-2 shrink-0 animate-pulse rounded-full bg-[#F6D39C]"
                  aria-hidden="true"
                />
                <span className="truncate">{loadingProgress.stage}</span>
              </span>
              <span className="shrink-0 font-semibold text-[#F6D39C] tabular-nums">
                {loadingProgress.percent}%
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#5AC8FA] via-[#F6D39C] to-[#FDE68A] transition-[width] duration-200 ease-out"
                style={{ width: `${loadingProgress.percent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── 1b. 画布顶部居中轻盈浮标：房间聚焦返回全景 + 动态联动反馈胶囊 + 手机微温湿度条 ── */}
      {!proposalOpen && (
        <div className="pointer-events-none fixed inset-x-0 top-14 z-30 flex flex-col items-center gap-2 px-4 lg:top-5">
          {focusedRoom && (
            <div data-slot="focused-room-pill">
              <button
                type="button"
                data-action="reset-panoramic"
                onClick={handleResetPanoramic}
                className={`pointer-events-auto inline-flex min-h-[34px] items-center gap-2 rounded-full px-4 py-1.5 text-[12.5px] font-medium shadow-xs ${glassSurface} ${textPrimary}`}
              >
                <MapPin className={`size-3.5 shrink-0 ${accentText}`} />
                <span>当前聚焦：{focusedRoom.name}</span>
                <span className="text-[11px] opacity-40" aria-hidden="true">
                  ·
                </span>
                <span className={`font-semibold ${accentText}`}>返回全景</span>
              </button>
            </div>
          )}

          {actionToast && (
            <div
              data-slot="spatial-action-toast"
              role="status"
              aria-live="polite"
              className={`max-w-[90vw] truncate rounded-full px-4 py-1.5 text-[12px] font-medium shadow-xs lg:max-w-[540px] ${glassSurface} ${textPrimary}`}
            >
              <span className={`mr-1.5 ${accentText}`} aria-hidden="true">
                ✦
              </span>
              <span>{actionToast.text}</span>
            </div>
          )}

          {inStage4LightingZone && !focusedRoom && !actionToast && (
            <div
              data-slot="mobile-climate-strip"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium tabular-nums lg:hidden ${glassSurface} ${textPrimary}`}
            >
              <span>
                {timePreset.label} · {weatherPreset.label} {weatherPreset.outdoorTempC}°C
              </span>
              <span className="opacity-40" aria-hidden="true">
                →
              </span>
              <span className={accentText}>室内 {weatherPreset.indoorTempC.toFixed(1)}°C</span>
              <span className="opacity-40" aria-hidden="true">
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
            className={`pointer-events-auto flex max-w-[360px] items-center gap-3 rounded-2xl px-4 py-2.5 shadow-sm ${glassSurface}`}
          >
            <div className="min-w-0 flex-1">
              <p className={`truncate text-[13px] font-semibold ${textPrimary}`}>
                {selectedPoint.productName || selectedPoint.deviceLabel || '智能设备点位'}
              </p>
              <p className={`truncate text-[11.5px] ${textSecondary}`}>
                {selectedPoint.roomName ||
                  (selectedPoint.roomId ? ROOM_MAP.get(selectedPoint.roomId)?.name : null) ||
                  '改善三居空间'}
                {selectedPoint.categoryName ? ` · ${selectedPoint.categoryName}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setProposalOpen(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0071E3] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ED]"
            >
              <span>查看方案</span>
              <ArrowRight className="size-3" />
            </button>
            <button
              type="button"
              aria-label="关闭点位卡片"
              onClick={() => setSelectedPoint(null)}
              className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full ${textSecondary}`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── 1d. 桌面端底部居中电影级一键机位胶囊（不遮挡 3D 主体与底部备案号） ── */}
      {!proposalOpen && !selectedPoint && (
        <div
          data-slot="home-cinema-cameras"
          className="pointer-events-none fixed inset-x-0 bottom-9 z-30 hidden justify-center px-4 lg:flex"
        >
          <div
            role="group"
            aria-label="电影级机位切换"
            className={`pointer-events-auto inline-flex items-center gap-1 rounded-full p-1 shadow-xs ${glassSurface}`}
          >
            {HOME_CINEMA_CAMERA_PRESETS.map((preset) => {
              const active = activeCinemaCamera === preset.id && !focusedRoomId
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-cinema-preset={preset.id}
                  aria-pressed={active}
                  onClick={() => handleSelectCinemaCamera(preset.id)}
                  className={`min-h-[28px] rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    active
                      ? isDarkChrome
                        ? 'bg-white text-[#1D1D1F] shadow-xs'
                        : 'bg-[#1D1D1F] text-white shadow-xs'
                      : `${textPrimary} hover:bg-white/10`
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 2. 桌面端左侧留白栏（品牌 + 标题解说 + 2×2 指标 + 实时气候与设备运行摘要 + CTA & #desktop） ── */}
      <aside
        aria-label="品牌与空间演进解说"
        data-slot="desktop-left-rail"
        className="pointer-events-none fixed inset-y-0 left-0 z-30 hidden w-[224px] flex-col justify-between px-5 pt-6 pb-10 [contain:layout_style] lg:flex xl:w-[242px] xl:px-6"
      >
        {/* 左上：极简品牌标识 */}
        <div className="pointer-events-auto">
          <Link
            href="/"
            className={`inline-flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em] ${textPrimary}`}
          >
            <span className="inline-flex size-2 rounded-full bg-[#0071E3]" aria-hidden="true" />
            <span>{APP_NAME}</span>
          </Link>
          <p className={`mt-1 text-[12px] tracking-tight tabular-nums ${textSecondary}`}>
            {REFERENCE_RESIDENCE_META.name}
          </p>
        </div>

        {/* 左中：标题 + 随滚动柔切解说 + 2×2 指标 + 100% 实时气候与设备摘要卡 */}
        <div className="my-auto py-3">
          <h1
            className={`text-[19px] leading-[1.28] font-semibold tracking-[-0.025em] xl:text-[21px] ${textPrimary}`}
          >
            每一套全屋智能，
            <br />
            都始于一张平面图。
          </h1>

          <div className={`mt-3.5 border-t pt-3 ${hairlineBorder}`}>
            <p className={`text-[12px] font-semibold tracking-tight tabular-nums ${accentText}`}>
              {currentStage.code} · {currentStage.shortLabel}
            </p>
            <p className={`mt-1 min-h-[40px] text-[12px] leading-[1.55] ${textSecondary}`}>
              {currentStage.caption}
            </p>
          </div>

          <dl
            className={`mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t pt-3 ${hairlineBorder}`}
          >
            {STAGE_METRICS.map((metric) => {
              const lit = currentStage.index >= metric.activeFromStage
              return (
                <div
                  key={metric.label}
                  className={`transition-opacity duration-300 ${lit ? 'opacity-100' : 'opacity-45'}`}
                >
                  <dt className={`text-[11px] font-medium ${textSecondary}`}>{metric.label}</dt>
                  <dd
                    className={`mt-0.5 text-[14.5px] font-semibold tracking-tight tabular-nums ${
                      lit ? textPrimary : textSecondary
                    }`}
                  >
                    {metric.value}
                  </dd>
                </div>
              )
            })}
          </dl>

          {/* 实时气候与设备运行摘要卡（3D 成型后以高对比度点亮呈现） */}
          <div
            data-slot="climate-summary-card"
            className={`mt-3.5 border-t pt-3 transition-opacity duration-300 ${hairlineBorder} ${
              inStage4LightingZone ? 'opacity-100' : 'opacity-55'
            }`}
          >
            <p className={`text-[11.5px] leading-[1.45] font-semibold tabular-nums ${textPrimary}`}>
              {timePreset.label} · {weatherPreset.climateTitle} · 室外 {weatherPreset.outdoorTempC}
              °C →{' '}
              <span className="whitespace-nowrap">
                室内 <span className={accentText}>{weatherPreset.indoorTempC.toFixed(1)}°C</span>
              </span>
            </p>
            <p className={`mt-1 text-[11px] leading-[1.5] ${textSecondary}`}>
              湿度 {weatherPreset.humidityPct}% · {activeDeviceSummary}
            </p>
          </div>
        </div>

        {/* 左下：主按钮（上传平面图 + 查看方案）+ 真实 #desktop 发布契约 */}
        <div className="pointer-events-auto space-y-2.5">
          <div className="flex flex-col gap-2">
            <Link
              href="/express"
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full bg-[#0071E3] px-4 py-2 text-[13px] font-medium text-white shadow-xs hover:bg-[#0077ED]"
            >
              <span>上传平面图</span>
              <ArrowRight className="size-3.5" />
            </Link>
            <button
              type="button"
              data-action="open-proposal-drawer"
              onClick={() => setProposalOpen(true)}
              className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium ${chipSurface} ${textPrimary}`}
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
                className={`inline-flex items-center gap-1 hover:underline underline-offset-4 ${textSecondary}`}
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

      {/* ── 3. 桌面端另一侧三段式 Apple 空间控制台（聚合单层玻璃外框，内部按钮 0 backdrop-filter） ── */}
      <aside
        aria-label="演进进度与空间互动控制台"
        data-slot="desktop-right-rail"
        className="pointer-events-none fixed inset-y-0 right-0 z-30 hidden w-[252px] flex-col justify-between px-4 pt-6 pb-10 [contain:layout_style] lg:flex xl:w-[268px] xl:px-5"
      >
        {/* 顶部：单行紧凑 4 阶段胶囊 + 百分比（DOM ref 零重渲染更新）+ 自动演进/重播 */}
        <div className="pointer-events-auto">
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`text-[11px] font-medium ${isFreeExplore ? accentText : textSecondary}`}
            >
              {isFreeExplore ? '自由探索中' : '向下滚动演进'}
            </span>
            <div className="flex items-center gap-1.5">
              <span
                ref={progressPctRef}
                className={`text-[11px] font-semibold tabular-nums ${textPrimary}`}
              >
                {progressPct}%
              </span>
              <button
                type="button"
                data-action="toggle-autoplay"
                onClick={handleToggleAutoPlay}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${chipSurface} ${textPrimary}`}
              >
                {isAutoPlaying ? (
                  <Pause className="size-2.5" />
                ) : isFreeExplore ? (
                  <RotateCcw className="size-2.5" />
                ) : (
                  <Play className="size-2.5" />
                )}
                <span>{autoPlayLabel}</span>
              </button>
            </div>
          </div>

          <nav aria-label="空间演进阶段" className="mt-2.5">
            <div className={`grid grid-cols-4 gap-1 rounded-full p-1 ${chipSurface}`}>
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
                    className={`flex h-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                      isCurrent
                        ? isDarkChrome
                          ? 'bg-white text-[#1D1D1F] shadow-xs'
                          : 'bg-[#1D1D1F] text-white shadow-xs'
                        : isPassed
                          ? accentText
                          : textSecondary
                    }`}
                  >
                    {stage.code}
                  </button>
                )
              })}
            </div>
          </nav>
        </div>

        {/* 中部：单一聚合 Apple 玻璃控制台外框（时段 × 模式 × 天气 × 透视 × 7类设备直控，内层按钮零独立模糊层） */}
        <div className={`pointer-events-auto my-auto space-y-2 rounded-2xl p-2.5 ${panelSurface}`}>
          {/* 第 1 行 · 时段（默认夜间，唯一决定天光时间，绝不被模式或天气改写） */}
          <div>
            <div className="flex items-baseline justify-between gap-1">
              <span className={`text-[10.5px] font-medium ${textSecondary}`}>时段天光</span>
              <span className={`text-[10px] font-medium tabular-nums ${accentText}`}>
                {timePreset.timeLabel}
              </span>
            </div>
            <div role="group" aria-label="时段天光切换" className="mt-1 grid grid-cols-3 gap-1">
              {TIME_OF_DAY_PRESETS.map((t) => {
                const Icon = TIME_OF_DAY_ICONS[t.id]
                const active = activeTimeOfDay === t.id && inStage4LightingZone
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-time-btn={t.id}
                    aria-pressed={activeTimeOfDay === t.id}
                    onClick={() => handleSelectTimeOfDay(t.id)}
                    className={`flex min-h-[28px] items-center justify-center gap-1 rounded-xl px-1.5 py-1 text-[11px] font-medium ${
                      active
                        ? isDarkChrome
                          ? 'bg-white text-[#1D1D1F] shadow-xs'
                          : 'bg-[#1D1D1F] text-white shadow-xs'
                        : `${chipSurface} ${textPrimary}`
                    }`}
                  >
                    <Icon className="size-3 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 第 2 行 · 模式（回家 / 影院 / 会客 / 离家，单行紧凑，不改时段） */}
          <div className={`border-t pt-2 ${hairlineBorder}`}>
            <p className={`text-[10.5px] font-medium ${textSecondary}`}>全屋模式</p>
            <div
              role="group"
              aria-label="全屋模式与设备特效"
              className="mt-1 grid grid-cols-4 gap-1"
            >
              {HOME_MODE_PRESETS.map((mode) => {
                const Icon = MODE_ICONS[mode.id]
                const active = activeMode === mode.id && inStage4LightingZone
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-mode-btn={mode.id}
                    aria-pressed={activeMode === mode.id}
                    onClick={() => handleSelectMode(mode.id)}
                    className={`flex min-h-[28px] items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium ${
                      active ? 'bg-[#0071E3] text-white shadow-xs' : `${chipSurface} ${textPrimary}`
                    }`}
                  >
                    <Icon className="size-2.5 shrink-0" />
                    <span>{mode.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 第 3 行 · 天气（晴朗 / 细雨 / 飘雪，独立气象与温控联动，绝不改时段） */}
          <div className={`border-t pt-2 ${hairlineBorder}`}>
            <div className="flex items-baseline justify-between gap-1">
              <span className={`text-[10.5px] font-medium ${textSecondary}`}>天气情境</span>
              <span className={`text-[10px] font-medium tabular-nums ${accentText}`}>
                外 {weatherPreset.outdoorTempC}° · 内 {weatherPreset.indoorTempC.toFixed(1)}°
              </span>
            </div>
            <div role="group" aria-label="独立天气情境切换" className="mt-1 grid grid-cols-3 gap-1">
              {HOME_WEATHER_PRESETS.map((w) => {
                const Icon = WEATHER_ICONS[w.id]
                const active = activeWeather === w.id && inStage4LightingZone
                return (
                  <button
                    key={w.id}
                    type="button"
                    data-weather-btn={w.id}
                    aria-pressed={activeWeather === w.id}
                    onClick={() => handleSelectWeather(w.id)}
                    className={`flex min-h-[28px] items-center justify-center gap-1 rounded-xl px-1.5 py-1 text-[11px] font-medium ${
                      active
                        ? isDarkChrome
                          ? 'bg-white text-[#1D1D1F] shadow-xs'
                          : 'bg-[#1D1D1F] text-white shadow-xs'
                        : `${chipSurface} ${textPrimary}`
                    }`}
                  >
                    <Icon className="size-3 shrink-0" />
                    <span>{w.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 第 4 行 · 空间透视（墙面默认透明，可自由叠加，切换不重置视角） */}
          <div className={`border-t pt-2 ${hairlineBorder}`}>
            <p className={`text-[10.5px] font-medium ${textSecondary}`}>空间透视</p>
            <div role="group" aria-label="空间透视叠加开关" className="mt-1 grid grid-cols-2 gap-1">
              <button
                type="button"
                data-action="toggle-translucent-walls"
                aria-pressed={translucentWalls}
                onClick={handleToggleTranslucentWalls}
                className={`flex min-h-[27px] items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium ${
                  translucentWalls
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : `${chipSurface} ${textPrimary}`
                }`}
              >
                <Layers className="size-3 shrink-0" />
                <span>墙面透明</span>
              </button>
              <button
                type="button"
                data-action="toggle-floor-heating"
                aria-pressed={showFloorHeatingXray}
                onClick={handleToggleFloorHeatingXray}
                className={`flex min-h-[27px] items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium ${
                  showFloorHeatingXray
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : `${chipSurface} ${textPrimary}`
                }`}
              >
                <Thermometer className="size-3 shrink-0" />
                <span>地暖透视</span>
              </button>
              <button
                type="button"
                data-action="toggle-wifi-coverage"
                aria-pressed={showWifiCoverage}
                onClick={handleToggleWifiCoverage}
                className={`flex min-h-[27px] items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium ${
                  showWifiCoverage
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : `${chipSurface} ${textPrimary}`
                }`}
              >
                <Wifi className="size-3 shrink-0" />
                <span>Wi-Fi 覆盖</span>
              </button>
              <button
                type="button"
                data-action="toggle-mep-points"
                aria-pressed={showMepPoints}
                onClick={handleToggleMepPoints}
                className={`flex min-h-[27px] items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium ${
                  showMepPoints
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : `${chipSurface} ${textPrimary}`
                }`}
              >
                <Crosshair className="size-3 shrink-0" />
                <span>智能点位</span>
              </button>
            </div>
          </div>

          {/* 第 5 行 · 7 类高频设备与门窗实时互动（点击 3D 画布设备或此处均立即触发真实动画） */}
          <div className={`border-t pt-2 ${hairlineBorder}`}>
            <div className="flex items-baseline justify-between gap-1">
              <span className={`text-[10.5px] font-medium ${textSecondary}`}>设备互动</span>
              <span className={`text-[9.5px] ${textSecondary}`}>亦可直点 3D 设备</span>
            </div>
            <div
              role="group"
              aria-label="全屋设备与门窗实时互动"
              className="mt-1 grid grid-cols-2 gap-1"
            >
              {(
                [
                  { id: 'lock', label: '门锁入户', Icon: KeyRound },
                  { id: 'window', label: '门窗透气', Icon: DoorOpen },
                  { id: 'curtain', label: '电动窗帘', Icon: Blinds },
                  { id: 'ac', label: '中央空调', Icon: Wind },
                  { id: 'washer', label: '洗烘一体', Icon: RefreshCw },
                  { id: 'hood', label: '抽油烟机', Icon: Flame },
                  { id: 'purifier', label: '空气净化', Icon: Fan },
                  { id: 'switch_panel', label: '智屏开关', Icon: SlidersHorizontal },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = quickDevices[id] && inStage4LightingZone
                return (
                  <button
                    key={id}
                    type="button"
                    data-device-btn={id}
                    aria-pressed={quickDevices[id]}
                    onClick={() => handleQuickDeviceToggle(id)}
                    className={`flex min-h-[26px] items-center justify-center gap-1 rounded-xl px-1.5 py-0.5 text-[10.5px] font-medium ${
                      active ? 'bg-[#0071E3] text-white shadow-xs' : `${chipSurface} ${textPrimary}`
                    }`}
                  >
                    <Icon className="size-2.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <p
            className={`flex items-center gap-1.5 pt-0.5 text-[10.5px] leading-snug ${
              isFreeExplore ? textPrimary : textSecondary
            }`}
          >
            <Move3d className={`size-3 shrink-0 ${isFreeExplore ? accentText : ''}`} />
            <span>
              {isFreeExplore
                ? '自由探索中 · 可拖拽旋转、缩放或点设备'
                : '演进完成后可拖拽旋转与直点设备互动'}
            </span>
          </p>
        </div>

        {/* 底部：醒目「查看方案 · 参考预算 ¥35,636 →」抽屉触发器 */}
        <div className="pointer-events-auto">
          <button
            type="button"
            data-action="open-proposal-drawer"
            onClick={() => setProposalOpen(true)}
            className={`group flex w-full flex-col items-start rounded-2xl px-3.5 py-2.5 text-left ${chipSurface}`}
          >
            <span className={`text-[11px] font-medium ${textSecondary}`}>
              参考预算{' '}
              <strong className={`font-semibold tabular-nums ${textPrimary}`}>
                {formatCny(referenceTotal)}
              </strong>
            </span>
            <span
              className={`mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold ${accentText}`}
            >
              <span>查看方案与十区清单</span>
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        </div>
      </aside>

      {/* ── 4. 移动端轻盈浮标（<1024px：顶栏 + 3 栏紧凑空间控台底舱） ── */}
      <div
        data-slot="mobile-top-mark"
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3.5 lg:hidden"
      >
        <Link
          href="/"
          className={`pointer-events-auto inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] ${textPrimary}`}
        >
          <span className="inline-flex size-2 rounded-full bg-[#0071E3]" aria-hidden="true" />
          <span>{APP_NAME}</span>
        </Link>
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            data-action="open-proposal-drawer"
            onClick={() => setProposalOpen(true)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-medium ${glassSurface} ${textPrimary}`}
          >
            查看方案
          </button>
          <Link
            href="/express"
            className="rounded-full bg-[#0071E3] px-3 py-1.5 text-[12px] font-medium text-white"
          >
            上传平面图
          </Link>
        </div>
      </div>

      <div
        data-slot="mobile-bottom-pill"
        className="pointer-events-none fixed inset-x-0 bottom-8 z-30 flex justify-center px-3 lg:hidden"
      >
        {!inStage4LightingZone ? (
          <div
            className={`pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-full px-3.5 py-2 text-[12px] ${glassSurface}`}
          >
            <span className={`shrink-0 font-semibold tabular-nums ${accentText}`}>
              {currentStage.code} · {currentStage.shortLabel}
            </span>
            <span className={`truncate font-medium ${textPrimary}`}>{currentStage.caption}</span>
            <button
              type="button"
              onClick={handleToggleAutoPlay}
              className={`ml-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                isDarkChrome ? 'bg-white/15 text-white' : 'bg-black/[0.07] text-[#1D1D1F]'
              }`}
            >
              {isAutoPlaying ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
              <span>{isAutoPlaying ? '暂停' : '演进'}</span>
            </button>
          </div>
        ) : (
          <div
            className={`pointer-events-auto flex w-full max-w-[366px] flex-col gap-2 rounded-2xl px-2.5 py-2 ${glassSurface}`}
          >
            <div className="flex items-center justify-between gap-1">
              <div
                role="tablist"
                aria-label="移动端空间控制分类"
                className={`inline-flex items-center rounded-full p-0.5 ${
                  isDarkChrome ? 'bg-white/12' : 'bg-black/[0.06]'
                }`}
              >
                {(
                  [
                    { id: 'time', label: '时段' },
                    { id: 'mode', label: '模式' },
                    { id: 'weather', label: '天气' },
                    { id: 'overlay', label: '透视' },
                    { id: 'camera', label: '机位' },
                    { id: 'device', label: '设备' },
                  ] as const
                ).map((tab) => {
                  const active = mobileConsoleTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMobileConsoleTab(tab.id)}
                      className={`min-h-[26px] rounded-full px-1.5 py-0.5 text-[11px] font-medium ${
                        active
                          ? 'bg-white text-[#1D1D1F] shadow-xs'
                          : isDarkChrome
                            ? 'text-[#F5F5F7]'
                            : 'text-[#424245]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
              <button
                type="button"
                data-action="open-proposal-drawer"
                onClick={() => setProposalOpen(true)}
                className="inline-flex min-h-[26px] shrink-0 items-center gap-0.5 rounded-full bg-[#0071E3] px-2 py-0.5 text-[11px] font-medium text-white"
              >
                <span>方案</span>
                <ArrowRight className="size-3" />
              </button>
            </div>

            {mobileConsoleTab === 'time' && (
              <div className="grid grid-cols-3 gap-1">
                {TIME_OF_DAY_PRESETS.map((t) => {
                  const active = activeTimeOfDay === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectTimeOfDay(t.id)}
                      className={`flex min-h-[28px] items-center justify-center rounded-xl px-1.5 py-1 text-[11px] font-medium ${
                        active
                          ? isDarkChrome
                            ? 'bg-white text-[#1D1D1F]'
                            : 'bg-[#1D1D1F] text-white'
                          : isDarkChrome
                            ? 'bg-white/10 text-[#F5F5F7]'
                            : 'bg-black/[0.05] text-[#1D1D1F]'
                      }`}
                    >
                      {t.label}
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'mode' && (
              <div className="grid grid-cols-4 gap-1">
                {HOME_MODE_PRESETS.map((mode) => {
                  const active = activeMode === mode.id
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectMode(mode.id)}
                      className={`flex min-h-[28px] items-center justify-center rounded-xl px-1 py-1 text-[11px] font-medium ${
                        active
                          ? 'bg-[#0071E3] text-white'
                          : isDarkChrome
                            ? 'bg-white/10 text-[#F5F5F7]'
                            : 'bg-black/[0.05] text-[#1D1D1F]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'weather' && (
              <div className="grid grid-cols-3 gap-1">
                {HOME_WEATHER_PRESETS.map((w) => {
                  const active = activeWeather === w.id
                  return (
                    <button
                      key={w.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectWeather(w.id)}
                      className={`flex min-h-[28px] items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium tabular-nums ${
                        active
                          ? isDarkChrome
                            ? 'bg-white text-[#1D1D1F]'
                            : 'bg-[#1D1D1F] text-white'
                          : isDarkChrome
                            ? 'bg-white/10 text-[#F5F5F7]'
                            : 'bg-black/[0.05] text-[#1D1D1F]'
                      }`}
                    >
                      <span>{w.label}</span>
                      <span className="opacity-75">{w.outdoorTempC}°</span>
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'overlay' && (
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    {
                      label: '墙面透明',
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
                    {
                      label: '点位',
                      active: showMepPoints,
                      onClick: handleToggleMepPoints,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={item.active}
                    onClick={item.onClick}
                    className={`flex min-h-[28px] items-center justify-center rounded-xl px-1 py-1 text-[11px] font-medium ${
                      item.active
                        ? 'bg-[#0071E3] text-white'
                        : isDarkChrome
                          ? 'bg-white/10 text-[#F5F5F7]'
                          : 'bg-black/[0.05] text-[#1D1D1F]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {mobileConsoleTab === 'camera' && (
              <div className="grid grid-cols-4 gap-1">
                {HOME_CINEMA_CAMERA_PRESETS.map((preset) => {
                  const active = activeCinemaCamera === preset.id && !focusedRoomId
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-cinema-preset={preset.id}
                      aria-pressed={active}
                      onClick={() => handleSelectCinemaCamera(preset.id)}
                      className={`flex min-h-[28px] items-center justify-center rounded-xl px-1 py-1 text-[10.5px] font-medium whitespace-nowrap ${
                        active
                          ? isDarkChrome
                            ? 'bg-white text-[#1D1D1F]'
                            : 'bg-[#1D1D1F] text-white'
                          : isDarkChrome
                            ? 'bg-white/10 text-[#F5F5F7]'
                            : 'bg-black/[0.05] text-[#1D1D1F]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            )}

            {mobileConsoleTab === 'device' && (
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'lock', label: '门锁' },
                    { id: 'window', label: '门窗' },
                    { id: 'curtain', label: '窗帘' },
                    { id: 'ac', label: '空调' },
                    { id: 'washer', label: '洗烘' },
                    { id: 'hood', label: '烟机' },
                    { id: 'purifier', label: '净化' },
                    { id: 'switch_panel', label: '智屏' },
                  ] as const
                ).map((dev) => {
                  const active = quickDevices[dev.id]
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleQuickDeviceToggle(dev.id)}
                      className={`flex min-h-[26px] items-center justify-center rounded-xl px-1 py-0.5 text-[11px] font-medium ${
                        active
                          ? 'bg-[#0071E3] text-white'
                          : isDarkChrome
                            ? 'bg-white/10 text-[#F5F5F7]'
                            : 'bg-black/[0.05] text-[#1D1D1F]'
                      }`}
                    >
                      {dev.label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 5. 单轨 2D→3D 滚动演进轨道（滚到 100% 即停在 3D 自由探索） ── */}
      <main>
        <div
          ref={trackRef}
          data-slot="hero-scroll-track"
          className="pointer-events-none relative z-0 h-[880vh] lg:h-[1080vh]"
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

      {/* ── 7. Apple 滑出式交付方案抽屉（报价行与十区卡片均可点击直达 3D 房间聚焦） ── */}
      {proposalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="proposal-drawer-title"
          data-slot="proposal-drawer"
          className="fixed inset-0 z-50 flex items-end justify-end lg:items-stretch"
        >
          {/* 半透明深色遮罩：点击即关 */}
          <div
            data-slot="proposal-drawer-backdrop"
            onClick={() => setProposalOpen(false)}
            className="fixed inset-0 bg-black/40 backdrop-blur-[4px]"
            aria-hidden="true"
          />

          {/* 不透明纯净 Apple 抽屉面板 */}
          <div
            className={`relative z-10 flex max-h-[86svh] w-full flex-col overflow-hidden rounded-t-[24px] shadow-[0_24px_80px_rgba(0,0,0,0.28)] lg:h-full lg:max-h-none lg:max-w-[680px] lg:rounded-none lg:rounded-l-[24px] ${
              isDarkChrome
                ? 'border-t border-white/[0.12] bg-[#1C1C1E] text-[#F5F5F7] lg:border-t-0 lg:border-l'
                : 'border-t border-black/[0.08] bg-white text-[#1D1D1F] lg:border-t-0 lg:border-l'
            }`}
          >
            {/* 抽屉吸顶标题栏 */}
            <div
              className={`flex items-start justify-between gap-4 border-b px-5 py-4 sm:px-7 sm:py-5 ${
                isDarkChrome ? 'border-white/[0.1]' : 'border-black/[0.08]'
              }`}
            >
              <div>
                <p className={`text-[12px] font-semibold tracking-tight ${accentText}`}>
                  {REFERENCE_RESIDENCE_META.name} · {REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m²
                  · {REFERENCE_RESIDENCE_META.roomCount} 间功能区
                </p>
                <h2
                  id="proposal-drawer-title"
                  className="mt-1 text-[20px] leading-snug font-semibold tracking-[-0.02em] sm:text-[22px]"
                >
                  全屋智能交付方案
                </h2>
              </div>
              <button
                type="button"
                aria-label="关闭方案抽屉"
                onClick={() => setProposalOpen(false)}
                className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full ${
                  isDarkChrome
                    ? 'bg-white/10 text-[#F5F5F7] hover:bg-white/20'
                    : 'bg-black/[0.06] text-[#1D1D1F] hover:bg-black/[0.12]'
                }`}
              >
                <X className="size-4" />
              </button>
            </div>

            {/* 抽屉主体可滚动区域 */}
            <div className="flex-1 space-y-8 overflow-y-auto overscroll-contain px-5 py-6 sm:px-7">
              {/* 7a. 顶部行动按钮 */}
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href="/express"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0071E3] px-5 py-2 text-[13.5px] font-medium text-white shadow-xs hover:bg-[#0077ED]"
                >
                  <Sparkles className="size-4" />
                  <span>用我的平面图做一套</span>
                  <ArrowRight className="size-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setProposalOpen(false)
                    if (visualProgressRef.current < FREE_EXPLORE_THRESHOLD) {
                      scrollToProgress(1.0)
                    }
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-4 py-2 text-[13.5px] font-medium ${
                    isDarkChrome
                      ? 'border-white/15 bg-white/8 text-[#F5F5F7] hover:bg-white/14'
                      : 'border-black/10 bg-[#F5F5F7] text-[#1D1D1F] hover:bg-black/[0.08]'
                  }`}
                >
                  <Move3d className={`size-4 ${accentText}`} />
                  <span>返回 3D 自由探索</span>
                </button>
              </div>

              {/* 7b. 单源实时智能报价表（点击任意行自动聚焦对应 3D 房间） */}
              <section aria-labelledby="drawer-quote-heading">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3
                      id="drawer-quote-heading"
                      className="text-[17px] font-semibold tracking-[-0.015em]"
                    >
                      分系统智能报价清单
                    </h3>
                    <p className={`mt-0.5 text-[12.5px] ${textSecondary}`}>
                      点击任意配置行即可在 3D 空间定位对应房间；集成商版一键切为留白「待定价」。
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="报价模式切换"
                    className={`inline-flex shrink-0 self-start rounded-full p-1 ${
                      isDarkChrome ? 'bg-white/10' : 'bg-[#F5F5F7]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={quoteMode === 'owner'}
                      onClick={() => setQuoteMode('owner')}
                      className={`min-h-[32px] rounded-full px-3.5 py-1 text-[12.5px] font-medium ${
                        quoteMode === 'owner' ? 'bg-white text-[#1D1D1F] shadow-xs' : textSecondary
                      }`}
                    >
                      业主参考价{' '}
                      <span className="ml-0.5 font-semibold text-[#0071E3] tabular-nums">
                        {formatCny(referenceTotal)}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={quoteMode === 'integrator'}
                      onClick={() => setQuoteMode('integrator')}
                      className={`min-h-[32px] rounded-full px-3.5 py-1 text-[12.5px] font-medium ${
                        quoteMode === 'integrator'
                          ? 'bg-white text-[#1D1D1F] shadow-xs'
                          : textSecondary
                      }`}
                    >
                      集成商留白报价
                    </button>
                  </div>
                </div>

                <div
                  className={`mt-4 overflow-hidden rounded-2xl border ${
                    isDarkChrome ? 'border-white/[0.1]' : 'border-black/[0.08]'
                  }`}
                >
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-left">
                      <thead>
                        <tr
                          className={`border-b text-[11.5px] font-medium ${
                            isDarkChrome
                              ? 'border-white/[0.1] bg-white/[0.04] text-[#C7C7CC]'
                              : 'border-black/[0.06] bg-[#FAFAFC] text-[#6E6E73]'
                          }`}
                        >
                          <th className="py-2.5 pr-2 pl-4">子系统</th>
                          <th className="px-2 py-2.5">配置名称与规格</th>
                          <th className="px-2 py-2.5 text-right">数量</th>
                          <th className="py-2.5 pr-4 pl-2 text-right">
                            {quoteMode === 'owner' ? '参考小计' : '留白报价'}
                          </th>
                        </tr>
                      </thead>
                      <tbody
                        className={`divide-y text-[13px] ${
                          isDarkChrome ? 'divide-white/[0.08]' : 'divide-black/[0.06]'
                        }`}
                      >
                        {REFERENCE_RESIDENCE_QUOTE_ITEMS.map((row) => {
                          const sub = SUBSYSTEM_MAP.get(row.subsystem)
                          const roomName = ROOM_MAP.get(row.primaryRoomId)?.name
                          const subtotal = row.qty * row.referenceUnitPrice
                          return (
                            <tr
                              key={row.id}
                              data-focus-room={row.primaryRoomId}
                              onClick={() => handleFocusRoom(row.primaryRoomId)}
                              className={`group cursor-pointer transition-colors ${
                                isDarkChrome ? 'hover:bg-white/[0.06]' : 'hover:bg-[#0071E3]/[0.04]'
                              }`}
                            >
                              <td className="py-2.5 pr-2 pl-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium">
                                  <span
                                    className="size-2 rounded-full"
                                    style={{ backgroundColor: sub?.colorHex ?? '#0071E3' }}
                                    aria-hidden="true"
                                  />
                                  {row.systemName}
                                </span>
                              </td>
                              <td className="px-2 py-2.5">
                                <div className="flex items-center gap-1.5 font-medium">
                                  <span>{row.productName}</span>
                                  <span
                                    className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium opacity-75 group-hover:opacity-100 ${accentText} ${
                                      isDarkChrome ? 'bg-white/[0.08]' : 'bg-[#0071E3]/[0.08]'
                                    }`}
                                  >
                                    <MapPin className="size-2.5" />
                                    <span>{roomName ? `定位${roomName}` : '定位房间'}</span>
                                  </span>
                                </div>
                                <div className={`mt-0.5 text-[11.5px] ${textSecondary}`}>
                                  {row.spec}
                                </div>
                              </td>
                              <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                                {row.qty} {row.unit}
                              </td>
                              <td className="py-2.5 pr-4 pl-2 text-right font-semibold whitespace-nowrap tabular-nums">
                                {quoteMode === 'owner' ? (
                                  formatCny(subtotal)
                                ) : (
                                  <span
                                    className={`inline-block rounded-md px-2 py-0.5 text-[11.5px] font-medium ${
                                      isDarkChrome
                                        ? 'bg-white/10 text-[#C7C7CC]'
                                        : 'bg-[#F5F5F7] text-[#6E6E73]'
                                    }`}
                                  >
                                    待定价
                                  </span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                      <tfoot>
                        <tr
                          className={`border-t ${
                            isDarkChrome
                              ? 'border-white/[0.1] bg-white/[0.04]'
                              : 'border-black/[0.08] bg-[#FAFAFC]'
                          }`}
                        >
                          <td colSpan={3} className="py-3 pr-2 pl-4 text-[13px] font-semibold">
                            {quoteMode === 'owner'
                              ? '全屋 10 区参考预算合计（不含主材施工费）'
                              : '集成商留白报价合计（可直接填入渠道价发给业主）'}
                          </td>
                          <td
                            className={`py-3 pr-4 pl-2 text-right text-[16px] font-semibold tabular-nums ${accentText}`}
                          >
                            {quoteMode === 'owner' ? formatCny(referenceTotal) : '待填入报价'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </section>

              {/* 7c. 全屋 10 间功能区点位与场景档案（点击任意房间卡片平滑飞向 3D 对应房间） */}
              <section aria-labelledby="drawer-rooms-heading">
                <h3
                  id="drawer-rooms-heading"
                  className="text-[17px] font-semibold tracking-[-0.015em]"
                >
                  十区空间与智能点位档案
                </h3>
                <p className={`mt-0.5 text-[12.5px] ${textSecondary}`}>
                  点击任意功能区卡片，自动收起抽屉并在 3D 空间中平滑聚焦至该房间。
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {REFERENCE_RESIDENCE_ROOMS.map((room) => {
                    const isFocused = focusedRoomId === room.id
                    return (
                      <button
                        key={room.id}
                        type="button"
                        data-focus-room={room.id}
                        onClick={() => handleFocusRoom(room.id)}
                        className={`group rounded-2xl border p-4 text-left transition-colors ${
                          isFocused
                            ? 'border-[#0071E3] bg-[#0071E3]/[0.06]'
                            : isDarkChrome
                              ? 'border-white/[0.1] bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]'
                              : 'border-black/[0.07] bg-[#FAFAFC] hover:border-[#0071E3]/40 hover:bg-[#0071E3]/[0.03]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <h4 className="text-[14px] font-semibold">{room.name}</h4>
                            <span
                              className={`text-[11.5px] font-medium tabular-nums ${textSecondary}`}
                            >
                              {room.areaSqm.toFixed(1)} m²
                            </span>
                          </div>
                          <span
                            className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${accentText}`}
                          >
                            <MapPin className="size-3" />
                            <span>定位房间</span>
                          </span>
                        </div>
                        <p className={`mt-0.5 text-[11.5px] font-medium ${accentText}`}>
                          {room.sceneLabel}
                        </p>
                        <p className={`mt-1.5 text-[12px] leading-relaxed ${textSecondary}`}>
                          {room.sceneSummary}
                        </p>
                        <ul className="mt-2.5 flex flex-wrap gap-1.5">
                          {room.devices.map((dev) => (
                            <li
                              key={`${room.id}-${dev.label}`}
                              className={`rounded-full px-2 py-0.5 text-[11px] ${
                                isDarkChrome
                                  ? 'bg-white/[0.08] text-[#E5E5EA]'
                                  : 'bg-white text-[#424245] ring-1 ring-black/[0.06]'
                              }`}
                            >
                              {dev.label} ×{dev.qty}
                            </li>
                          ))}
                        </ul>
                      </button>
                    )
                  })}
                </div>
              </section>

              {/* 7d. 6 步全流程语义概览 */}
              <section aria-labelledby="drawer-pillars-heading">
                <h3
                  id="drawer-pillars-heading"
                  className="text-[17px] font-semibold tracking-[-0.015em]"
                >
                  从一张平面图到整套交付
                </h3>
                <ol className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {WORKFLOW_PILLARS.map((step) => (
                    <li
                      key={step.code}
                      className={`rounded-xl border p-3.5 ${
                        isDarkChrome
                          ? 'border-white/[0.1] bg-white/[0.03]'
                          : 'border-black/[0.07] bg-[#FAFAFC]'
                      }`}
                    >
                      <span className={`text-[11px] font-semibold tabular-nums ${accentText}`}>
                        {step.code}
                      </span>
                      <div className="mt-1 text-[13px] font-semibold">{step.title}</div>
                      <p className={`mt-0.5 text-[11.5px] leading-relaxed ${textSecondary}`}>
                        {step.detail}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>

              {/* 7e. 专业桌面端与微信咨询 */}
              <section
                aria-labelledby="drawer-desktop-heading"
                className={`grid gap-5 rounded-2xl border p-5 sm:grid-cols-[minmax(0,1fr)_168px] sm:items-center ${
                  isDarkChrome
                    ? 'border-white/[0.1] bg-white/[0.03]'
                    : 'border-black/[0.08] bg-[#F5F5F7]'
                }`}
              >
                <div>
                  <p className={`text-[11.5px] font-semibold ${accentText}`}>
                    PRO WORKSTATION{desktopVersion ? ` · v${desktopVersion}` : ''}
                  </p>
                  <h3 id="drawer-desktop-heading" className="mt-1 text-[16px] font-semibold">
                    {APP_NAME} 专业桌面端
                  </h3>
                  <p className={`mt-1.5 text-[12.5px] leading-relaxed ${textSecondary}`}>
                    面向全屋智能设计师与系统集成商：本地离线 3D 工作台、自定义渠道价格库、多版式 PDF
                    交付书与施工点位 CAD 一键导出。
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <Link
                      href="/download"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0071E3] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#0077ED]"
                    >
                      <Download className="size-3.5" />
                      <span>下载专业版</span>
                    </Link>
                    {hasDesktopRelease && winAsset && (
                      <a
                        href={`${DESKTOP_DOWNLOADS_PATH}/latest/windows`}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3.5 py-1.5 text-[12px] font-medium ${
                          isDarkChrome
                            ? 'border-white/15 bg-white/8 text-[#F5F5F7]'
                            : 'border-black/10 bg-white text-[#1D1D1F]'
                        }`}
                      >
                        <span>Windows</span>
                        <span className={`text-[11px] ${textSecondary}`}>
                          {formatBytes(winAsset.size)}
                        </span>
                      </a>
                    )}
                    {hasDesktopRelease && macArmAsset && (
                      <a
                        href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3.5 py-1.5 text-[12px] font-medium ${
                          isDarkChrome
                            ? 'border-white/15 bg-white/8 text-[#F5F5F7]'
                            : 'border-black/10 bg-white text-[#1D1D1F]'
                        }`}
                      >
                        <span>macOS (Apple)</span>
                      </a>
                    )}
                  </div>
                </div>

                <div
                  className={`flex flex-col items-center rounded-xl border p-3.5 text-center ${
                    isDarkChrome
                      ? 'border-white/[0.1] bg-[#2C2C2E]'
                      : 'border-black/[0.06] bg-white'
                  }`}
                >
                  <div className="relative size-28 overflow-hidden rounded-lg bg-white p-1">
                    <Image
                      src={wechatQrUrl}
                      alt={wechatQrCaption}
                      fill
                      sizes="112px"
                      className="object-contain"
                      unoptimized
                    />
                  </div>
                  <p className={`mt-2 text-[11.5px] leading-snug ${textSecondary}`}>
                    {wechatQrCaption}
                  </p>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
