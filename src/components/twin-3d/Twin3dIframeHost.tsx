'use client'

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'

import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import { detectProjectHasGarage } from '@/lib/twin3d-standard-scenes'
import {
  buildTwin3dIframeSrc,
  EEVEE_TWIN3D_PROTOCOL_VERSION,
  isTrustedTwinMessageEvent,
  resolveTwin3dExpectedOrigin,
  type EeveeProjectTwinPayload,
  type Twin3dCinemaCameraPreset,
  type Twin3dDeviceCommand,
  type Twin3dHeroStage,
  type Twin3dInboundMessage,
  type Twin3dOutboundDeviceToggled,
  type Twin3dOutboundLoadingProgress,
  type Twin3dOutboundMessage,
  type Twin3dOutboundOpenQuoteItem,
  type Twin3dOutboundPointSelected,
  type Twin3dOutboundSnapshotReady,
  type Twin3dSceneId,
  type Twin3dStudioTheme,
  type Twin3dTelemetryOverride,
  type Twin3dWeatherType,
} from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { ProjectAutomationPlayer } from './ProjectAutomationPlayer'

export type Twin3dIframeHandle = {
  highlightPoints: (pointIds: string[], focus?: boolean) => void
  setViewMode: (viewMode: '2d' | '3d', animate?: boolean, durationSec?: number) => void
  setWifiCoverage: (visible: boolean) => void
  setTheme: (
    theme: Twin3dStudioTheme,
    opts?: {
      solarHour?: number
      weather?: Twin3dWeatherType
      translucentMode?: boolean
    },
  ) => void
  sendCommands: (commands: Twin3dDeviceCommand[]) => void
  setTelemetryOverride: (telemetry: Twin3dTelemetryOverride) => void
  setMepHighlight: (
    enabled: boolean,
    opts?: { showEdges?: boolean; showAnnotations?: boolean },
  ) => void
  setFloorHeatingXray: (visible: boolean, turnOnAllZones?: boolean) => void
  setScene: (sceneId: Twin3dSceneId) => void
  setHeroProgress: (progress: number) => void
  setHeroStage: (
    stage: Twin3dHeroStage,
    opts?: { animateMorph?: boolean; durationSec?: number },
  ) => void
  focusRoom: (roomId?: string, preset?: 'iso' | 'perspective' | 'top') => void
  setCinemaCamera: (cinemaPreset: Twin3dCinemaCameraPreset) => void
  setViewportActive: (active: boolean) => void
  requestSnapshot: (maxWidth?: number) => Promise<Twin3dOutboundSnapshotReady>
  isReady: () => boolean
}

type SnapshotWaiter = {
  resolve: (result: Twin3dOutboundSnapshotReady) => void
  timer: ReturnType<typeof setTimeout>
}

export const Twin3dIframeHost = forwardRef<
  Twin3dIframeHandle,
  {
    mode: 'design' | 'share' | 'hero'
    payload: EeveeProjectTwinPayload | null
    shareTitle?: string
    plan?: string
    initialViewMode?: '2d' | '3d'
    initialTheme?: Twin3dStudioTheme
    interactive?: boolean
    automation?: boolean
    intro?: boolean
    className?: string
    iframeClassName?: string
    onReady?: () => void
    onPointSelected?: (msg: Twin3dOutboundPointSelected) => void
    onOpenQuoteItem?: (msg: Twin3dOutboundOpenQuoteItem) => void
    onViewModeChanged?: (viewMode: '2d' | '3d') => void
    onRoomSelected?: (roomId: string) => void
    onDeviceToggled?: (msg: Twin3dOutboundDeviceToggled) => void
    onHeroWheel?: (deltaY: number) => void
    onLoadingProgress?: (msg: Twin3dOutboundLoadingProgress) => void
  }
>(function Twin3dIframeHost(
  {
    mode,
    payload,
    shareTitle,
    plan,
    initialViewMode = '3d',
    initialTheme,
    interactive = false,
    automation,
    intro,
    className,
    iframeClassName,
    onReady,
    onPointSelected,
    onOpenQuoteItem,
    onViewModeChanged,
    onRoomSelected,
    onDeviceToggled,
    onHeroWheel,
    onLoadingProgress,
  },
  ref,
) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [hostOrigin, setHostOrigin] = useState('')
  const [ready, setReady] = useState(false)
  const readyRef = useRef(false)
  const payloadRef = useRef(payload)
  const payloadDigest = useMemo(() => (payload ? JSON.stringify(payload) : null), [payload])
  const payloadDigestRef = useRef<string | null>(payloadDigest)
  const sentInitKeyRef = useRef<string | null>(null)
  const [readyProjectKey, setReadyProjectKey] = useState<string | null>(null)
  const enableStandardBar = mode !== 'hero' && Boolean(payload)
  const enableAutomation = (automation ?? mode !== 'hero') && Boolean(payload)
  const hasGarage = useMemo(() => detectProjectHasGarage(payload), [payload])
  const scripts = useMemo(
    () => (enableAutomation && payload ? generateProjectAutomationScripts(payload) : []),
    [enableAutomation, payload],
  )
  const initialViewModeRef = useRef(initialViewMode)
  const modeRef = useRef(mode)
  const onReadyRef = useRef(onReady)
  const onPointSelectedRef = useRef(onPointSelected)
  const onOpenQuoteItemRef = useRef(onOpenQuoteItem)
  const onViewModeChangedRef = useRef(onViewModeChanged)
  const onRoomSelectedRef = useRef(onRoomSelected)
  const onDeviceToggledRef = useRef(onDeviceToggled)
  const onHeroWheelRef = useRef(onHeroWheel)
  const onLoadingProgressRef = useRef(onLoadingProgress)
  const snapshotWaitersRef = useRef<Map<string, SnapshotWaiter>>(new Map())

  useEffect(() => {
    payloadRef.current = payload
    payloadDigestRef.current = payloadDigest
  }, [payload, payloadDigest])

  useEffect(() => {
    initialViewModeRef.current = initialViewMode
    modeRef.current = mode
    onReadyRef.current = onReady
    onPointSelectedRef.current = onPointSelected
    onOpenQuoteItemRef.current = onOpenQuoteItem
    onViewModeChangedRef.current = onViewModeChanged
    onRoomSelectedRef.current = onRoomSelected
    onDeviceToggledRef.current = onDeviceToggled
    onHeroWheelRef.current = onHeroWheel
    onLoadingProgressRef.current = onLoadingProgress
  }, [
    initialViewMode,
    mode,
    onReady,
    onPointSelected,
    onOpenQuoteItem,
    onViewModeChanged,
    onRoomSelected,
    onDeviceToggled,
    onHeroWheel,
    onLoadingProgress,
  ])

  useEffect(() => {
    setHostOrigin(window.location.origin)
  }, [])

  const configuredUrl = process.env.NEXT_PUBLIC_TWIN_3D_URL || undefined

  const iframeSrc = useMemo(() => {
    if (!hostOrigin) return null
    return buildTwin3dIframeSrc({
      mode,
      hostOrigin,
      title: shareTitle,
      plan,
      view: mode === 'hero' ? initialViewMode : undefined,
      theme: initialTheme,
      interactive,
      intro,
      configuredUrl,
    })
  }, [
    hostOrigin,
    mode,
    shareTitle,
    plan,
    initialViewMode,
    initialTheme,
    interactive,
    intro,
    configuredUrl,
  ])

  const expectedOrigin = useMemo(() => {
    if (!hostOrigin || !iframeSrc) return ''
    return resolveTwin3dExpectedOrigin(iframeSrc, hostOrigin)
  }, [hostOrigin, iframeSrc])

  const postToTwin = useCallback(
    (msg: Twin3dInboundMessage) => {
      const win = iframeRef.current?.contentWindow
      if (!win || !expectedOrigin) return false
      win.postMessage(msg, expectedOrigin)
      return true
    },
    [expectedOrigin],
  )

  const sendCommands = useCallback(
    (commands: Twin3dDeviceCommand[]) => {
      if (!commands.length) return
      postToTwin({ protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, kind: 'eevee:state_patch', commands })
    },
    [postToTwin],
  )

  const setViewMode = useCallback(
    (viewMode: '2d' | '3d', animate = true, durationSec?: number) => {
      postToTwin({
        protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
        kind: 'eevee:set_view_mode',
        viewMode,
        animate,
        ...(durationSec !== undefined ? { durationSec } : {}),
      })
    },
    [postToTwin],
  )

  const setScene = useCallback(
    (sceneId: Twin3dSceneId) => {
      postToTwin({
        protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
        kind: 'eevee:set_scene',
        sceneId,
      })
    },
    [postToTwin],
  )

  useImperativeHandle(
    ref,
    () => ({
      highlightPoints: (pointIds, focus = true) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:highlight_points',
          pointIds,
          focus,
        })
      },
      setViewMode,
      setWifiCoverage: (visible) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_wifi_coverage',
          visible,
        })
      },
      setTheme: (theme, opts) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_theme',
          theme,
          ...(opts ?? {}),
        })
      },
      sendCommands,
      setTelemetryOverride: (telemetry) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:telemetry_override',
          ...telemetry,
        })
      },
      setMepHighlight: (enabled, opts) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_mep_highlight',
          enabled,
          ...(opts ?? {}),
        })
      },
      setFloorHeatingXray: (visible, turnOnAllZones) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_floor_heating_xray',
          visible,
          ...(turnOnAllZones !== undefined ? { turnOnAllZones } : {}),
        })
      },
      setScene,
      setHeroProgress: (progress) => {
        const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0))
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_hero_progress',
          progress: clamped,
        })
      },
      setHeroStage: (stage, opts) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_hero_stage',
          stage,
          ...(opts ?? {}),
        })
      },
      focusRoom: (roomId, preset) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:camera_focus',
          ...(roomId !== undefined ? { roomId } : {}),
          ...(preset !== undefined ? { preset } : {}),
        })
      },
      setCinemaCamera: (cinemaPreset) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:camera_focus',
          cinemaPreset,
        })
      },
      setViewportActive: (active) => {
        postToTwin({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'eevee:set_viewport_active',
          active,
        })
      },
      requestSnapshot: (maxWidth = 2048) => {
        const requestId = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
        return new Promise<Twin3dOutboundSnapshotReady>((resolve) => {
          const timer = setTimeout(() => {
            snapshotWaitersRef.current.delete(requestId)
            resolve({
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:snapshot_ready',
              requestId,
              ok: false,
              error: '3D 渲染截图响应超时，请稍后重试',
            })
          }, 15_000)

          snapshotWaitersRef.current.set(requestId, { resolve, timer })
          const sent = postToTwin({
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'eevee:request_snapshot',
            requestId,
            maxWidth,
          })
          if (!sent) {
            clearTimeout(timer)
            snapshotWaitersRef.current.delete(requestId)
            resolve({
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:snapshot_ready',
              requestId,
              ok: false,
              error: '3D 视口尚未就绪',
            })
          }
        })
      },
      isReady: () => readyRef.current,
    }),
    [postToTwin, sendCommands, setScene, setViewMode],
  )

  const sendInitOnce = useCallback(() => {
    const currentPayload = payloadRef.current
    const digest = payloadDigestRef.current
    const win = iframeRef.current?.contentWindow
    if (!readyRef.current || !currentPayload || !digest || !expectedOrigin || !win) return false
    const key = `${modeRef.current}:${digest}`
    if (sentInitKeyRef.current === key) return false
    sentInitKeyRef.current = key
    win.postMessage(
      {
        protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
        kind: 'eevee:init_from_project',
        project: currentPayload,
        embedMode: modeRef.current,
        initialViewMode: initialViewModeRef.current,
      } satisfies Twin3dInboundMessage,
      expectedOrigin,
    )
    return true
  }, [expectedOrigin])

  useEffect(() => {
    if (!expectedOrigin) return
    const waiters = snapshotWaitersRef.current

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedTwinMessageEvent(event, expectedOrigin, iframeRef.current?.contentWindow)) {
        return
      }
      const msg = event.data as Twin3dOutboundMessage | null
      if (!msg || typeof msg !== 'object' || msg.protocol !== EEVEE_TWIN3D_PROTOCOL_VERSION) {
        return
      }

      if (msg.kind === 'twin:ready') {
        // loadEeveeProject/loadFloorPlan 完成后引擎会再次广播 twin:ready，需去重防止死循环与高亮状态被清空
        readyRef.current = true
        setReady(true)
        onReadyRef.current?.()
        const sent = sendInitOnce()
        if (!sent && payloadRef.current && msg.planId === `eevee_${payloadRef.current.projectId}`) {
          setReadyProjectKey(sentInitKeyRef.current)
        }
        return
      }

      if (msg.kind === 'twin:point_selected') {
        onPointSelectedRef.current?.(msg as Twin3dOutboundPointSelected)
        return
      }

      if (msg.kind === 'twin:open_quote_item') {
        onOpenQuoteItemRef.current?.(msg as Twin3dOutboundOpenQuoteItem)
        return
      }

      if (msg.kind === 'twin:view_mode_changed') {
        const vm = (msg as { viewMode?: unknown }).viewMode
        if (vm === '2d' || vm === '3d') {
          onViewModeChangedRef.current?.(vm)
        }
        return
      }

      if (msg.kind === 'twin:room_selected') {
        const rid = (msg as { roomId?: unknown }).roomId
        if (typeof rid === 'string' && rid.length > 0) {
          onRoomSelectedRef.current?.(rid)
        }
        return
      }

      if (msg.kind === 'twin:device_toggled') {
        onDeviceToggledRef.current?.(msg as Twin3dOutboundDeviceToggled)
        return
      }

      if (msg.kind === 'twin:hero_wheel') {
        const dy = (msg as { deltaY?: unknown }).deltaY
        if (typeof dy === 'number' && Number.isFinite(dy)) {
          onHeroWheelRef.current?.(dy)
        }
        return
      }

      if (msg.kind === 'twin:loading_progress') {
        onLoadingProgressRef.current?.(msg as Twin3dOutboundLoadingProgress)
        return
      }

      if (msg.kind === 'twin:snapshot_ready') {
        const snapMsg = msg as Twin3dOutboundSnapshotReady
        const waiter = waiters.get(snapMsg.requestId)
        if (waiter) {
          clearTimeout(waiter.timer)
          waiters.delete(snapMsg.requestId)
          waiter.resolve(snapMsg)
        }
      }
    }

    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [expectedOrigin, sendInitOnce])

  useEffect(() => {
    const waiters = snapshotWaitersRef.current
    return () => {
      for (const w of waiters.values()) clearTimeout(w.timer)
      waiters.clear()
    }
  }, [])

  // 引擎已 ready 后，若项目载荷本身发生实质变化（如刚载入示范壳或更新点位），单次同步新载荷
  useEffect(() => {
    if (!ready) return
    sendInitOnce()
  }, [ready, payloadDigest, expectedOrigin, mode, sendInitOnce])

  return (
    <div
      data-slot="twin3d-iframe-host"
      data-ready={ready ? 'true' : 'false'}
      className={cn(
        'relative w-full overflow-hidden rounded-xl border border-border bg-muted/20',
        enableStandardBar && 'flex flex-col',
        className,
      )}
    >
      {iframeSrc ? (
        <iframe
          ref={iframeRef}
          src={iframeSrc}
          title={shareTitle ? `${shareTitle} · 3D 空间漫游` : 'Eevee 3D 智控空间'}
          className={cn(
            'block h-[560px] w-full border-0 lg:h-[680px]',
            iframeClassName,
            enableStandardBar && mode === 'design' && 'min-h-0 flex-1',
          )}
          allow="fullscreen"
        />
      ) : (
        <div
          className={cn(
            'grid h-[560px] place-items-center text-sm text-muted-foreground lg:h-[680px]',
            iframeClassName,
          )}
        >
          正在准备 3D 空间视口…
        </div>
      )}
      {payloadDigest && enableStandardBar && (
        <ProjectAutomationPlayer
          key={payloadDigest}
          scripts={scripts}
          hasGarage={hasGarage}
          readOnly={mode === 'share'}
          ready={readyProjectKey === `${mode}:${payloadDigest}`}
          setScene={setScene}
          setViewMode={setViewMode}
          sendCommands={sendCommands}
        />
      )}
    </div>
  )
})
