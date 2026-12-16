'use client'

import './share-stage.css'

import { Button } from '@astryxdesign/core/Button'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { ArrowUpRight } from 'lucide-react'
import Image from 'next/image'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { defaultThemeSlug, themes } from '@/astryx-themes'
import {
  DEFAULT_SOLAR_PRESET,
  clampSolarHour,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  themeFromSolarHour,
  type SolarTimePreset,
} from '@/components/home-stage/solar-time'
import { PlanDemo } from '@/components/landing/plan-demo'
import { TickScrollArea } from '@/components/tick-scrollbar'
import type { CompanyInfo } from '@/lib/cached-data'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { STANDARD_TWIN3D_SCENES } from '@/lib/twin3d-standard-scenes'
import {
  EEVEE_TWIN3D_PROTOCOL_VERSION,
  isTrustedTwinMessageEvent,
  resolveTwin3dExpectedOrigin,
  type EeveeProjectTwinPayload,
  type ShareTwin3dFloorSummary,
  type Twin3dInboundMessage,
  type Twin3dOutboundMessage,
  type Twin3dWeatherType,
} from '@/lib/twin3d-payload'

import type { CompareQuote } from './client-decision-panel'
import { ShareDrawer, type ShareDrawerTab } from './share-drawer'
import {
  buildShareTwin3dIframeSrc,
  nextShareWeather,
  SHARE_WEATHER_CYCLE,
  type ShareWeatherOption,
} from './share-quote-rooms'
import { ShareRightControls, ShareSolarTimePicker } from './share-right-controls'

const PROTOCOL = EEVEE_TWIN3D_PROTOCOL_VERSION
const SOLAR_THROTTLE_MS = 48
const DEFAULT_SCENE_ID = STANDARD_TWIN3D_SCENES[0].sceneId
const EMPTY_FLOORS: ShareTwin3dFloorSummary[] = []

type ShareSmartPanelInboundMessage =
  | {
      protocol: typeof PROTOCOL
      kind: 'eevee:set_smart_panel_open'
      open: boolean
    }
  | {
      protocol: typeof PROTOCOL
      kind: 'eevee:toggle_smart_panel'
      collapsed?: boolean
    }

function supportsWebGL(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  } catch {
    return false
  }
}

export interface ShareImmersiveStageProps {
  shareToken: string
  projectId: string
  data: LandingShowcase
  company: CompanyInfo
  compare: CompareQuote[]
  canSubmit: boolean
  hasTwin3d: boolean
  floors?: ShareTwin3dFloorSummary[]
  readonly3d?: boolean
  footerSlot?: ReactNode
}

/**
 * 业主免登录分享页全屏 `100svh` 沉浸式统一舞台（与新版无框极简官网首页官方显示 100% 对齐）：
 * - 有 3D 空间的项目默认全屏无框展示交互式 3D（追加 `hud=frameless`）；
 * - 无 3D 空间的项目全屏清爽展示交互式 2D 点位图（复用 `PlanDemo`）；
 * - 顶部一线全无框栏居中展示时间 / 天气 / 3D|2D；右上仅留极简「全屋 智控」（展开钛金属 iPhone 时自动隐藏防叠字）+ 右侧极简两栏抽屉（报价/方案）。
 */
export function ShareImmersiveStage({
  shareToken,
  projectId,
  data,
  company,
  compare,
  canSubmit,
  hasTwin3d,
  floors = EMPTY_FLOORS,
  readonly3d = false,
  footerSlot,
}: ShareImmersiveStageProps) {
  const has2d = data.sheets.length > 0
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(hasTwin3d ? '3d' : '2d')
  const [floorList, setFloorList] = useState<ShareTwin3dFloorSummary[]>(floors)
  const [activeSheetId, setActiveSheetId] = useState<string | null>(floors[0]?.sheetId ?? null)
  const [hostOrigin, setHostOrigin] = useState('')
  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(null)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [fetchRetryKey, setFetchRetryKey] = useState(0)
  const [webglUnsupported, setWebglUnsupported] = useState(false)
  const [ready3d, setReady3d] = useState(false)
  const [visible, setVisible] = useState(true)

  const [solarHour, setSolarHour] = useState<number>(DEFAULT_SOLAR_PRESET.solarHour)
  const [weather, setWeather] = useState<ShareWeatherOption>(SHARE_WEATHER_CYCLE[0])
  const [timeOpen, setTimeOpen] = useState(false)
  const [smartOpen, setSmartOpen] = useState(false)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerTab, setDrawerTab] = useState<ShareDrawerTab>('quote')
  const [focusDecisionNonce, setFocusDecisionNonce] = useState(0)

  const iframeRef = useRef<HTMLIFrameElement>(null)
  const readyRef = useRef(false)
  const smartOpenRef = useRef(false)
  const sentInitKeyRef = useRef<string | null>(null)
  const payloadCacheRef = useRef<Map<string, EeveeProjectTwinPayload>>(new Map())
  const lastSolarSendAtRef = useRef(0)
  const solarThrottleTimerRef = useRef<number | undefined>(undefined)

  const is3dView = hasTwin3d && viewMode === '3d'
  const period = resolveSolarPeriod(solarHour)
  const activeTheme = themeFromSolarHour(solarHour)
  const isDarkChrome = is3dView ? isDarkSolarTheme(activeTheme) : false
  const canShowDecision = canSubmit && compare.length > 0
  const WeatherIcon = weather.icon
  const nextWeatherOption = nextShareWeather(weather)

  // 同步外部楼层摘要变化
  useEffect(() => {
    setFloorList(floors)
    setActiveSheetId((prev) =>
      prev && floors.some((f) => f.sheetId === prev) ? prev : (floors[0]?.sheetId ?? null),
    )
  }, [floors])

  // 客户端初始化 origin、WebGL 检测与页面可见性
  useEffect(() => {
    setHostOrigin(window.location.origin)
    if (hasTwin3d && !supportsWebGL()) {
      setWebglUnsupported(true)
    }
    const syncVisibility = () => setVisible(!document.hidden)
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [hasTwin3d])

  // 清理日照节流定时器
  useEffect(() => {
    return () => {
      if (solarThrottleTimerRef.current !== undefined) {
        window.clearTimeout(solarThrottleTimerRef.current)
      }
    }
  }, [])

  // 按需拉取当前楼层的脱敏 3D 载荷（本地按 token + sheetId 缓存）
  useEffect(() => {
    if (!is3dView || webglUnsupported) return
    const cacheKey = `${shareToken}:${activeSheetId ?? '__default__'}`
    const cached = payloadCacheRef.current.get(cacheKey)
    if (cached) {
      setFetchError(null)
      setPayload(cached)
      return
    }
    const ctrl = new AbortController()
    setPayload(null)
    setFetchError(null)
    const query = activeSheetId ? `?sheetId=${encodeURIComponent(activeSheetId)}` : ''
    fetch(`/api/share/${encodeURIComponent(shareToken)}/twin-3d/data${query}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean
          error?: string
          activeSheetId?: string | null
          floors?: ShareTwin3dFloorSummary[]
          project?: EeveeProjectTwinPayload
        } | null
        if (!res.ok || !json?.ok || !json.project) {
          throw new Error(json?.error || '3D 空间模型加载失败')
        }
        return json
      })
      .then((json) => {
        if (ctrl.signal.aborted || !json.project) return
        const resolvedSheetId = json.activeSheetId ?? json.project.sheet?.id ?? activeSheetId
        payloadCacheRef.current.set(cacheKey, json.project)
        if (resolvedSheetId) {
          payloadCacheRef.current.set(`${shareToken}:${resolvedSheetId}`, json.project)
          if (!activeSheetId) setActiveSheetId(resolvedSheetId)
        }
        if (Array.isArray(json.floors) && json.floors.length > 0) {
          setFloorList(json.floors)
        }
        setPayload(json.project)
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) {
          setFetchError(err instanceof Error ? err.message : '3D 空间模型加载失败')
        }
      })
    return () => ctrl.abort()
  }, [is3dView, webglUnsupported, shareToken, activeSheetId, fetchRetryKey])

  const payloadDigest = useMemo(() => (payload ? JSON.stringify(payload) : null), [payload])
  const configuredUrl = process.env.NEXT_PUBLIC_TWIN_3D_URL || undefined

  const iframeSrc = useMemo(() => {
    if (!is3dView || !hostOrigin || webglUnsupported) return null
    return buildShareTwin3dIframeSrc({
      hostOrigin,
      shareToken,
      shareTitle: data.project.name,
      sheetId: activeSheetId,
      theme: 'night',
      readonly: readonly3d,
      configuredUrl,
    })
  }, [
    is3dView,
    hostOrigin,
    webglUnsupported,
    shareToken,
    data.project.name,
    activeSheetId,
    readonly3d,
    configuredUrl,
  ])

  const expectedOrigin = useMemo(
    () => (hostOrigin && iframeSrc ? resolveTwin3dExpectedOrigin(iframeSrc, hostOrigin) : ''),
    [hostOrigin, iframeSrc],
  )

  const postToTwin = useCallback(
    (msg: Twin3dInboundMessage | ShareSmartPanelInboundMessage) => {
      const win = iframeRef.current?.contentWindow
      if (!win || !expectedOrigin) return false
      win.postMessage(msg, expectedOrigin)
      return true
    },
    [expectedOrigin],
  )

  const latestRef = useRef({ payload, payloadDigest, solarHour, weather })
  latestRef.current = { payload, payloadDigest, solarHour, weather }
  smartOpenRef.current = smartOpen

  const sendInitOnce = useCallback(
    (opts?: { force?: boolean; allowBeforeReady?: boolean }) => {
      const { payload: curPayload, payloadDigest: curDigest } = latestRef.current
      if ((!readyRef.current && !opts?.allowBeforeReady) || !curPayload || !curDigest) return false
      const key = `share:${curDigest}`
      if (!opts?.force && sentInitKeyRef.current === key) return false
      const sent = postToTwin({
        protocol: PROTOCOL,
        kind: 'eevee:init_from_project',
        project: curPayload,
        embedMode: 'share',
        initialViewMode: '3d',
      })
      if (sent) sentInitKeyRef.current = key
      return sent
    },
    [postToTwin],
  )

  const dispatchSolarTheme = useCallback(
    (hour: number, weatherId: Twin3dWeatherType, immediate: boolean) => {
      if (!readyRef.current) return
      const sendNow = () => {
        lastSolarSendAtRef.current = performance.now()
        postToTwin({
          protocol: PROTOCOL,
          kind: 'eevee:set_theme',
          theme: themeFromSolarHour(hour),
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
    [postToTwin],
  )

  // iframe 地址变更（含楼层切换）时重置就绪标记、时间浮层与智控面板状态
  useEffect(() => {
    readyRef.current = false
    smartOpenRef.current = false
    setReady3d(false)
    setTimeOpen(false)
    setSmartOpen(false)
    sentInitKeyRef.current = null
  }, [iframeSrc])

  // 监听来自 twin-3d iframe 的受信任 postMessage 事件
  useEffect(() => {
    if (!expectedOrigin) return
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedTwinMessageEvent(event, expectedOrigin, iframeRef.current?.contentWindow)) {
        return
      }
      const msg = event.data as Twin3dOutboundMessage | null
      if (!msg || typeof msg !== 'object' || msg.protocol !== PROTOCOL) return

      switch (msg.kind) {
        case 'twin:ready': {
          const wasReady = readyRef.current
          readyRef.current = true
          setReady3d(true)
          const {
            payload: curPayload,
            payloadDigest: curDigest,
            solarHour: curHour,
            weather: curWeather,
          } = latestRef.current
          const expectedPlanId = curPayload ? `eevee_${curPayload.projectId}` : null
          const awaitingProject = msg.planId === '__eevee_client_standby__'
          if (expectedPlanId && msg.planId === expectedPlanId && curDigest) {
            sentInitKeyRef.current = `share:${curDigest}`
          } else {
            sendInitOnce({ force: !wasReady || awaitingProject })
          }
          postToTwin({
            protocol: PROTOCOL,
            kind: 'eevee:set_theme',
            theme: themeFromSolarHour(curHour),
            solarHour: curHour,
            weather: curWeather.id,
            translucentMode: true,
          })
          postToTwin({
            protocol: PROTOCOL,
            kind: 'eevee:set_scene',
            sceneId: DEFAULT_SCENE_ID,
          })
          return
        }
        case 'twin:open_quote_item': {
          smartOpenRef.current = false
          setTimeOpen(false)
          setSmartOpen(false)
          setDrawerTab('quote')
          setDrawerOpen(true)
          return
        }
        case 'eevee:smart_panel_state': {
          const openState = (msg as { open?: unknown }).open
          if (typeof openState === 'boolean') {
            if (openState) setTimeOpen(false)
            smartOpenRef.current = openState
            setSmartOpen(openState)
          }
          return
        }
      }
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [expectedOrigin, postToTwin, sendInitOnce])

  // 载荷晚于 twin:ready 到达时自动下发
  useEffect(() => {
    if (ready3d && payloadDigest) {
      sendInitOnce()
    }
  }, [ready3d, payloadDigest, sendInitOnce])

  // 视口休眠控制（抽屉打开或切后台时暂停 3D 渲染以省电）
  useEffect(() => {
    if (!ready3d) return
    postToTwin({
      protocol: PROTOCOL,
      kind: 'eevee:set_viewport_active',
      active: visible && !drawerOpen && is3dView,
    })
  }, [ready3d, visible, drawerOpen, is3dView, postToTwin])

  function handleCycleWeather() {
    const next = nextShareWeather(weather)
    setWeather(next)
    dispatchSolarTheme(solarHour, next.id, true)
  }

  function handlePresetTime(preset: SolarTimePreset) {
    setSolarHour(preset.solarHour)
    dispatchSolarTheme(preset.solarHour, weather.id, true)
  }

  function handleSolarSliderChange(nextHour: number) {
    const clamped = clampSolarHour(nextHour)
    setSolarHour(clamped)
    dispatchSolarTheme(clamped, weather.id, false)
  }

  function handleSolarSliderEnd(nextHour: number) {
    const clamped = clampSolarHour(nextHour)
    setSolarHour(clamped)
    dispatchSolarTheme(clamped, weather.id, true)
  }

  const closeSmartPanel = useCallback(() => {
    const wasOpen = smartOpenRef.current
    smartOpenRef.current = false
    setSmartOpen(false)
    if (readyRef.current) {
      postToTwin({
        protocol: PROTOCOL,
        kind: 'eevee:set_smart_panel_open',
        open: false,
      })
      if (wasOpen) {
        postToTwin({
          protocol: PROTOCOL,
          kind: 'eevee:toggle_smart_panel',
          collapsed: true,
        })
      }
    }
  }, [postToTwin])

  // 展开钛金属 iPhone 后右侧入口隐退，支持按 Esc 收起（与官网首页一致）
  useEffect(() => {
    if (!smartOpen || drawerOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSmartPanel()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [smartOpen, drawerOpen, closeSmartPanel])

  const handleTimeOpenChange = useCallback(
    (next: boolean) => {
      if (next) closeSmartPanel()
      setTimeOpen(next)
    },
    [closeSmartPanel],
  )

  function handleToggleSmartPanel() {
    const nextOpen = !smartOpenRef.current
    if (nextOpen) setTimeOpen(false)
    smartOpenRef.current = nextOpen
    setSmartOpen(nextOpen)
    if (readyRef.current) {
      postToTwin({
        protocol: PROTOCOL,
        kind: 'eevee:set_smart_panel_open',
        open: nextOpen,
      })
      postToTwin({
        protocol: PROTOCOL,
        kind: 'eevee:toggle_smart_panel',
        collapsed: !nextOpen,
      })
    }
  }

  function handleSwitchTo2d() {
    setTimeOpen(false)
    closeSmartPanel()
    setViewMode('2d')
  }

  function openQuoteDrawer() {
    setTimeOpen(false)
    closeSmartPanel()
    setDrawerTab('quote')
    setDrawerOpen(true)
  }

  function openDecisionDrawer() {
    setTimeOpen(false)
    closeSmartPanel()
    setDrawerTab('proposal')
    setDrawerOpen(true)
    setFocusDecisionNonce((n) => n + 1)
  }

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={isDarkChrome ? 'dark' : 'light'}>
      <main
        className={isDarkChrome ? 'share-stage dark' : 'share-stage'}
        data-slot="share-immersive-stage"
        data-view-mode={is3dView ? '3d' : '2d'}
        data-dark-stage={isDarkChrome ? 'true' : 'false'}
        data-time-of-day={period.id}
        data-solar-hour={formatSolarHour(solarHour)}
        data-weather={weather.id}
        data-time-open={timeOpen ? 'true' : 'false'}
        data-smart-panel-open={smartOpen ? 'true' : 'false'}
      >
        {/* 主舞台内容区：有 3D 默认全屏无框 3D 空间，否则或切到 2D 时全屏清爽展示交互式 2D 点位图 */}
        {is3dView ? (
          <section className="share-viewport-3d" data-slot="share-3d-viewport">
            {webglUnsupported ? (
              <section role="status" className="share-viewport-status">
                <Text type="body" color="secondary" as="p">
                  当前浏览器无法显示 3D 空间，请开启硬件加速或切换至 2D 点位图。
                </Text>
                {has2d && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    label="切换至 2D 点位图"
                    onClick={handleSwitchTo2d}
                  />
                )}
              </section>
            ) : fetchError ? (
              <section role="status" className="share-viewport-status">
                <Text type="body" color="secondary" as="p">
                  {fetchError}
                </Text>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  label="重新加载 3D 空间"
                  onClick={() => setFetchRetryKey((k) => k + 1)}
                />
              </section>
            ) : (
              <>
                {iframeSrc && (
                  <iframe
                    ref={iframeRef}
                    src={iframeSrc}
                    onLoad={() => {
                      if (!readyRef.current) {
                        sendInitOnce({ allowBeforeReady: true })
                      }
                    }}
                    title={`${data.project.name} · 3D 智控空间`}
                    className="share-viewport-iframe"
                    allow="fullscreen"
                  />
                )}
                {!ready3d && (
                  <section role="status" className="share-viewport-status">
                    <Text type="supporting" color="secondary">
                      {readonly3d ? '正在载入只读 3D 智控空间…' : '正在载入 3D 智控空间…'}
                    </Text>
                  </section>
                )}
              </>
            )}
          </section>
        ) : has2d ? (
          <section className="share-viewport-2d" data-slot="share-2d-viewport">
            <TickScrollArea className="h-full min-h-0 flex-1" label="点位图滚动刻度">
              <section className="share-viewport-2d-inner">
                <PlanDemo data={data} />
              </section>
            </TickScrollArea>
          </section>
        ) : (
          <section role="status" className="share-viewport-status" data-slot="share-empty-stage">
            <Text type="body" color="secondary" as="p">
              当前方案暂无 2D/3D 可视化模型，请打开右侧查看完整方案与报价。
            </Text>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              label="打开报价 / 方案"
              onClick={openQuoteDrawer}
            />
          </section>
        )}

        {/* 顶部一线全无框栏（ZERO 边框 / ZERO 底色胶囊 / ZERO 实心按钮盒） */}
        <header className="share-topbar" data-slot="share-topbar">
          {/* 左段：简洁公司标识/名称 + 项目名称 + 仅多楼层时显示无框下划线楼层切换 */}
          <section className="share-topbar-start">
            <section className="share-brand-block">
              {company.logo?.url && (
                <Image
                  src={company.logo.url}
                  alt={company.name}
                  width={company.logo.width ?? 64}
                  height={company.logo.height ?? 64}
                  unoptimized
                  className="share-brand-logo"
                />
              )}
              <span className="share-brand-name">{company.name}</span>
              <span aria-hidden className="share-brand-sep">
                ·
              </span>
              <h1 className="share-project-title">{data.project.name}</h1>
            </section>

            {is3dView && floorList.length > 1 && (
              <nav aria-label="切换楼层" className="share-floors" data-slot="share-floor-switcher">
                {floorList.map((floor) => {
                  const active = floor.sheetId === activeSheetId
                  return (
                    <button
                      key={floor.sheetId}
                      type="button"
                      className="share-tab-btn"
                      aria-pressed={active}
                      data-floor-select={floor.sheetId}
                      onClick={() => {
                        if (floor.sheetId !== activeSheetId) {
                          setActiveSheetId(floor.sheetId)
                        }
                      }}
                    >
                      {floor.floorTag || floor.name}
                    </button>
                  )
                })}
              </nav>
            )}
          </section>

          {/* 中段：3D 态时间（24h 日照轨迹 + 4 时段）+ 天气一键循环 + 2D/3D 视图切换（与官网首页 100% 对齐） */}
          {(is3dView || (hasTwin3d && has2d)) && (
            <fieldset
              className="share-topbar-controls"
              aria-label="时间、天气与视图切换"
              data-slot="share-topbar-controls"
              data-has-floors={is3dView && floorList.length > 1 ? 'true' : 'false'}
            >
              {is3dView && !webglUnsupported && !fetchError && (
                <>
                  <ShareSolarTimePicker
                    solarHour={solarHour}
                    disabled={!ready3d}
                    open={timeOpen}
                    onOpenChange={handleTimeOpenChange}
                    onPresetSelect={handlePresetTime}
                    onSolarChange={handleSolarSliderChange}
                    onSolarChangeEnd={handleSolarSliderEnd}
                  />
                  <button
                    type="button"
                    className="share-weather-btn"
                    data-action="cycle-weather"
                    data-weather={weather.id}
                    disabled={!ready3d}
                    aria-label={`天气：${weather.label}，点击切换为${nextWeatherOption.label}`}
                    title="点击切换天气"
                    onClick={handleCycleWeather}
                  >
                    <small aria-hidden>天气</small>
                    <WeatherIcon aria-hidden className="size-3.5" strokeWidth={1.5} />
                    <strong aria-hidden>{weather.label}</strong>
                  </button>
                </>
              )}

              {hasTwin3d && has2d && (
                <nav
                  aria-label="2D 与 3D 视图切换"
                  className="share-view-switch"
                  data-slot="share-view-switch"
                  data-has-divider={is3dView && !webglUnsupported && !fetchError ? 'true' : 'false'}
                >
                  <button
                    type="button"
                    className="share-tab-btn"
                    data-view-mode-btn="3d"
                    aria-pressed={viewMode === '3d'}
                    onClick={() => setViewMode('3d')}
                  >
                    3D
                  </button>
                  <button
                    type="button"
                    className="share-tab-btn"
                    data-view-mode-btn="2d"
                    aria-pressed={viewMode === '2d'}
                    onClick={handleSwitchTo2d}
                  >
                    2D
                  </button>
                </nav>
              )}
            </fieldset>
          )}

          {/* 右段：报价/方案 ↗ + 仅可提交真实分享链接显示「确认意向」 */}
          <section className="share-topbar-end">
            <button
              type="button"
              className="share-action-btn"
              data-action="open-drawer"
              aria-haspopup="dialog"
              onClick={openQuoteDrawer}
            >
              报价 / 方案
              <ArrowUpRight aria-hidden className="size-3.5" strokeWidth={1.5} />
            </button>

            {canShowDecision && (
              <button
                type="button"
                className="share-action-btn"
                data-tone="accent"
                data-action="open-decision"
                aria-haspopup="dialog"
                onClick={openDecisionDrawer}
              >
                确认意向
              </button>
            )}
          </section>
        </header>

        {/* 右上极简无框「全屋 智控」入口（仅 3D 态显示；展开钛金属 iPhone 或打开抽屉时自动隐退防叠字） */}
        {is3dView && !webglUnsupported && !fetchError && (
          <ShareRightControls
            disabled={!ready3d}
            hidden={drawerOpen || smartOpen}
            smartOpen={smartOpen}
            onToggleSmartPanel={handleToggleSmartPanel}
          />
        )}

        {/* 右下角极克制无框公司名 + 联系电话 + 备案信息 */}
        {footerSlot && (
          <footer className="share-corner-footer" data-slot="share-corner-footer">
            {footerSlot}
          </footer>
        )}

        {/* 右侧极简两栏抽屉（报价 / 方案） */}
        <ShareDrawer
          isOpen={drawerOpen}
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          isDarkChrome={isDarkChrome}
          data={data}
          company={company}
          compare={compare}
          shareToken={shareToken}
          projectId={projectId}
          canSubmit={canSubmit}
          focusDecisionNonce={focusDecisionNonce}
          onSwitchTo2d={has2d ? handleSwitchTo2d : undefined}
        />
      </main>
    </Theme>
  )
}
