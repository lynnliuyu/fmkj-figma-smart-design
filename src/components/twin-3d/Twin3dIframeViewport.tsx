'use client'

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  buildTwin3dIframeSrc,
  EEVEE_TWIN3D_PROTOCOL_VERSION,
  isTrustedTwinMessageEvent,
  resolveTwin3dExpectedOrigin,
  type EeveeProjectTwinPayload,
  type Twin3dCinemaCameraPreset,
  type Twin3dDeviceCommand,
  type Twin3dFirstPersonTourAction,
  type Twin3dHeroStage,
  type Twin3dHudMode,
  type Twin3dInboundMessage,
  type Twin3dOutboundDeviceToggled,
  type Twin3dOutboundFirstPersonTourState,
  type Twin3dOutboundLoadingProgress,
  type Twin3dOutboundMessage,
  type Twin3dOutboundOpenQuoteItem,
  type Twin3dOutboundPointSelected,
  type Twin3dOutboundReelError,
  type Twin3dOutboundReelProgress,
  type Twin3dOutboundReelReady,
  type Twin3dOutboundSnapshotReady,
  type Twin3dSceneId,
  type Twin3dStudioTheme,
  type Twin3dTelemetryOverride,
  type Twin3dWeatherType,
} from '@/lib/twin3d-payload'
import { TWIN3D_PREHYDRATION_KEY, type Twin3dPrehydrationBuffer } from '@/lib/twin3d-prehydration'
import { cn } from '@/lib/utils'

export type Twin3dIframeHandle = {
  highlightPoints: (pointIds: string[], focus?: boolean) => void
  setViewMode: (viewMode: '2d' | '3d', animate?: boolean, durationSec?: number) => void
  setWifiCoverage: (visible: boolean) => void
  setTheme: (
    theme: Twin3dStudioTheme,
    opts?: { solarHour?: number; weather?: Twin3dWeatherType },
  ) => void
  sendCommands: (commands: Twin3dDeviceCommand[]) => void
  setTelemetryOverride: (telemetry: Twin3dTelemetryOverride) => void
  setMepHighlight: (
    enabled: boolean,
    opts?: { showEdges?: boolean; showAnnotations?: boolean },
  ) => void
  setFloorHeatingXray: (visible: boolean, turnOnAllZones?: boolean) => void
  setScene: (sceneId: Twin3dSceneId) => void
  setSmartPanelOpen: (open: boolean) => void
  setHeroProgress: (progress: number) => void
  setHeroStage: (
    stage: Twin3dHeroStage,
    opts?: { animateMorph?: boolean; durationSec?: number },
  ) => void
  focusRoom: (roomId?: string, preset?: 'iso' | 'perspective' | 'top') => void
  setCinemaCamera: (cinemaPreset: Twin3dCinemaCameraPreset) => void
  controlFirstPersonTour: (
    action: Twin3dFirstPersonTourAction,
    opts?: { actIndex?: number; timeSec?: number },
  ) => void
  setViewportActive: (active: boolean) => void
  requestSnapshot: (maxWidth?: number) => Promise<Twin3dOutboundSnapshotReady>
  startReelRecording: (opts?: { durationSec?: number; fps?: number }) => string | null
  cancelReelRecording: (requestId?: string) => boolean
  isReady: () => boolean
}

export type Twin3dIframeViewportProps = {
  mode: 'design' | 'share' | 'hero'
  payload: EeveeProjectTwinPayload | null
  payloadDigest?: string | null
  /** 服务端已验证的同源 origin（如 https://fmkj.top），避免 SSR 阶段 iframeSrc 为空造成水合瀑布且始终保留严格 origin 校验 */
  initialHostOrigin?: string
  shareTitle?: string
  plan?: string
  initialViewMode?: '2d' | '3d'
  initialTheme?: Twin3dStudioTheme
  hud?: Twin3dHudMode
  interactive?: boolean
  intro?: boolean
  sharePermission?: 'sandbox' | 'view'
  readonly?: boolean
  className?: string
  iframeClassName?: string
  hasFooter?: boolean
  renderFooter?: (ctx: {
    readyProjectKey: string | null
    setScene: (sceneId: Twin3dSceneId) => void
    setViewMode: (viewMode: '2d' | '3d', animate?: boolean, durationSec?: number) => void
    sendCommands: (commands: Twin3dDeviceCommand[]) => void
  }) => ReactNode
  onReady?: () => void
  onPointSelected?: (msg: Twin3dOutboundPointSelected) => void
  onOpenQuoteItem?: (msg: Twin3dOutboundOpenQuoteItem) => void
  onViewModeChanged?: (viewMode: '2d' | '3d') => void
  onSmartPanelStateChange?: (open: boolean) => void
  onRoomSelected?: (roomId: string) => void
  onDeviceToggled?: (msg: Twin3dOutboundDeviceToggled) => void
  onHeroWheel?: (deltaY: number) => void
  onLoadingProgress?: (msg: Twin3dOutboundLoadingProgress) => void
  onFirstPersonTourStateChange?: (msg: Twin3dOutboundFirstPersonTourState) => void
  onReelProgress?: (msg: Twin3dOutboundReelProgress) => void
  onReelReady?: (msg: Twin3dOutboundReelReady) => void
  onReelError?: (msg: Twin3dOutboundReelError) => void
}

type SnapshotWaiter = {
  resolve: (result: Twin3dOutboundSnapshotReady) => void
  timer: ReturnType<typeof setTimeout>
}

const PROTOCOL = EEVEE_TWIN3D_PROTOCOL_VERSION
const VALID_REEL_EXTENSIONS = new Set(['mp4', 'webm'])

export const Twin3dIframeViewport = forwardRef<Twin3dIframeHandle, Twin3dIframeViewportProps>(
  function Twin3dIframeViewport(props, ref) {
    const {
      mode,
      payload,
      initialHostOrigin,
      shareTitle,
      plan,
      initialViewMode = '3d',
      initialTheme,
      hud,
      interactive = false,
      intro,
      sharePermission,
      readonly = false,
      className,
      iframeClassName,
      hasFooter = false,
      renderFooter,
    } = props

    const iframeRef = useRef<HTMLIFrameElement>(null)
    const [hostOrigin, setHostOrigin] = useState(initialHostOrigin ?? '')
    const [ready, setReady] = useState(false)
    const readyRef = useRef(false)
    const internalDigest = useMemo(
      () =>
        props.payloadDigest !== undefined
          ? props.payloadDigest
          : payload
            ? JSON.stringify(payload)
            : null,
      [payload, props.payloadDigest],
    )
    const sentInitKeyRef = useRef<string | null>(null)
    const [readyProjectKey, setReadyProjectKey] = useState<string | null>(null)
    const snapshotWaitersRef = useRef<Map<string, SnapshotWaiter>>(new Map())

    // Single ref mirror avoids 10 separate callback refs + sync effects.
    const latestRef = useRef({ props, payloadDigest: internalDigest })
    latestRef.current = { props, payloadDigest: internalDigest }

    useEffect(() => {
      setHostOrigin(window.location.origin)
    }, [])

    const configuredUrl = process.env.NEXT_PUBLIC_TWIN_3D_URL || undefined
    const iframeSrc = useMemo(
      () =>
        hostOrigin
          ? buildTwin3dIframeSrc({
              mode,
              hostOrigin,
              title: shareTitle,
              plan,
              view: mode === 'hero' ? initialViewMode : undefined,
              theme: initialTheme,
              hud,
              interactive,
              intro,
              sharePermission,
              readonly,
              configuredUrl,
            })
          : null,
      [
        hostOrigin,
        mode,
        shareTitle,
        plan,
        initialViewMode,
        initialTheme,
        hud,
        interactive,
        intro,
        sharePermission,
        readonly,
        configuredUrl,
      ],
    )

    const expectedOrigin = useMemo(
      () => (hostOrigin && iframeSrc ? resolveTwin3dExpectedOrigin(iframeSrc, hostOrigin) : ''),
      [hostOrigin, iframeSrc],
    )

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
        if (commands.length) postToTwin({ protocol: PROTOCOL, kind: 'eevee:state_patch', commands })
      },
      [postToTwin],
    )

    const setViewMode = useCallback(
      (viewMode: '2d' | '3d', animate = true, durationSec?: number) => {
        postToTwin({
          protocol: PROTOCOL,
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
        postToTwin({ protocol: PROTOCOL, kind: 'eevee:set_scene', sceneId })
      },
      [postToTwin],
    )

    useImperativeHandle(ref, () => {
      const send = (msg: Record<string, unknown>) =>
        void postToTwin({ protocol: PROTOCOL, ...msg } as Twin3dInboundMessage)
      return {
        highlightPoints: (pointIds, focus = true) =>
          send({ kind: 'eevee:highlight_points', pointIds, focus }),
        setViewMode,
        setWifiCoverage: (visible) => send({ kind: 'eevee:set_wifi_coverage', visible }),
        setTheme: (theme, opts) => send({ kind: 'eevee:set_theme', theme, ...opts }),
        sendCommands,
        setTelemetryOverride: (telemetry) =>
          send({ kind: 'eevee:telemetry_override', ...telemetry }),
        setMepHighlight: (enabled, opts) =>
          send({ kind: 'eevee:set_mep_highlight', enabled, ...opts }),
        setFloorHeatingXray: (visible, turnOnAllZones) =>
          send({
            kind: 'eevee:set_floor_heating_xray',
            visible,
            ...(turnOnAllZones !== undefined ? { turnOnAllZones } : {}),
          }),
        setScene,
        setSmartPanelOpen: (open) => send({ kind: 'eevee:set_smart_panel_open', open }),
        setHeroProgress: (progress) =>
          send({
            kind: 'eevee:set_hero_progress',
            progress: Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)),
          }),
        setHeroStage: (stage, opts) => send({ kind: 'eevee:set_hero_stage', stage, ...opts }),
        focusRoom: (roomId, preset) =>
          send({
            kind: 'eevee:camera_focus',
            ...(roomId !== undefined ? { roomId } : {}),
            ...(preset !== undefined ? { preset } : {}),
          }),
        setCinemaCamera: (cinemaPreset) => send({ kind: 'eevee:camera_focus', cinemaPreset }),
        controlFirstPersonTour: (action, opts) =>
          send({ kind: 'eevee:first_person_tour', action, ...opts }),
        setViewportActive: (active) => send({ kind: 'eevee:set_viewport_active', active }),
        requestSnapshot: (maxWidth = 2048) => {
          const requestId = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
          const failResult = (error: string): Twin3dOutboundSnapshotReady => ({
            protocol: PROTOCOL,
            kind: 'twin:snapshot_ready',
            requestId,
            ok: false,
            error,
          })
          return new Promise<Twin3dOutboundSnapshotReady>((resolve) => {
            const timer = setTimeout(() => {
              snapshotWaitersRef.current.delete(requestId)
              resolve(failResult('3D 渲染截图响应超时，请稍后重试'))
            }, 15_000)
            snapshotWaitersRef.current.set(requestId, { resolve, timer })
            if (
              !postToTwin({
                protocol: PROTOCOL,
                kind: 'eevee:request_snapshot',
                requestId,
                maxWidth,
              })
            ) {
              clearTimeout(timer)
              snapshotWaitersRef.current.delete(requestId)
              resolve(failResult('3D 视口尚未就绪'))
            }
          })
        },
        startReelRecording: (opts?: { durationSec?: number; fps?: number }) => {
          const requestId = `reel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
          const sent = postToTwin({
            protocol: PROTOCOL,
            kind: 'eevee:record_reel',
            requestId,
            ...(opts?.durationSec !== undefined ? { durationSec: opts.durationSec } : {}),
            ...(opts?.fps !== undefined ? { fps: opts.fps } : {}),
          })
          return sent ? requestId : null
        },
        cancelReelRecording: (requestId?: string) =>
          postToTwin({
            protocol: PROTOCOL,
            kind: 'eevee:cancel_reel',
            ...(requestId ? { requestId } : {}),
          }),
        isReady: () => readyRef.current,
      }
    }, [postToTwin, sendCommands, setScene, setViewMode])

    const sendInitOnce = useCallback(
      (opts?: { force?: boolean; allowBeforeReady?: boolean }) => {
        const { props: cur, payloadDigest } = latestRef.current
        const win = iframeRef.current?.contentWindow
        if (
          (!readyRef.current && !opts?.allowBeforeReady) ||
          !cur.payload ||
          !payloadDigest ||
          !expectedOrigin ||
          !win
        )
          return false
        const key = `${cur.mode}:${payloadDigest}`
        if (!opts?.force && sentInitKeyRef.current === key) return false
        sentInitKeyRef.current = key
        win.postMessage(
          {
            protocol: PROTOCOL,
            kind: 'eevee:init_from_project',
            project: cur.payload,
            embedMode: cur.mode,
            initialViewMode: cur.initialViewMode ?? '3d',
          } satisfies Twin3dInboundMessage,
          expectedOrigin,
        )
        return true
      },
      [expectedOrigin],
    )

    const prevIframeSrcRef = useRef(iframeSrc)

    useEffect(() => {
      if (prevIframeSrcRef.current === iframeSrc) return
      prevIframeSrcRef.current = iframeSrc
      readyRef.current = false
      setReady(false)
      sentInitKeyRef.current = null
      setReadyProjectKey(null)
    }, [iframeSrc])

    const probeMountedEngine = useCallback(() => {
      if (readyRef.current || !expectedOrigin) return false
      try {
        const win = iframeRef.current?.contentWindow as
          | (Window & { __EEVEE_3D__?: { engine?: unknown } })
          | null
          | undefined
        if (win && win.location?.origin === expectedOrigin && win.__EEVEE_3D__?.engine) {
          const cur = latestRef.current.props
          readyRef.current = true
          setReady(true)
          cur.onReady?.()
          sendInitOnce({ force: true })
          return true
        }
      } catch {
        // 跨域 iframe 访问 contentWindow 会抛 SecurityError，静默忽略
      }
      return false
    }, [expectedOrigin, sendInitOnce])

    useEffect(() => {
      if (!expectedOrigin) return
      const waiters = snapshotWaitersRef.current
      const handleMessage = (event: MessageEvent) => {
        if (!isTrustedTwinMessageEvent(event, expectedOrigin, iframeRef.current?.contentWindow))
          return
        const msg = event.data as Twin3dOutboundMessage | null
        if (!msg || typeof msg !== 'object' || msg.protocol !== PROTOCOL) return
        const cur = latestRef.current.props

        switch (msg.kind) {
          case 'twin:ready': {
            const wasReady = readyRef.current
            readyRef.current = true
            setReady(true)
            if (!wasReady) cur.onReady?.()
            const expectedPlanId = cur.payload ? `eevee_${cur.payload.projectId}` : null
            if (expectedPlanId && msg.planId === expectedPlanId) {
              const key = `${cur.mode}:${latestRef.current.payloadDigest}`
              sentInitKeyRef.current = key
              setReadyProjectKey(key)
              return
            }
            const awaitingProject = msg.planId === '__eevee_client_standby__'
            sendInitOnce({ force: !wasReady || awaitingProject })
            return
          }
          case 'twin:point_selected':
            cur.onPointSelected?.(msg as Twin3dOutboundPointSelected)
            return
          case 'twin:open_quote_item':
            cur.onOpenQuoteItem?.(msg as Twin3dOutboundOpenQuoteItem)
            return
          case 'twin:view_mode_changed':
            if (msg.viewMode === '2d' || msg.viewMode === '3d')
              cur.onViewModeChanged?.(msg.viewMode)
            return
          case 'eevee:smart_panel_state':
            if (typeof msg.open === 'boolean') cur.onSmartPanelStateChange?.(msg.open)
            return
          case 'twin:room_selected':
            if (typeof msg.roomId === 'string' && msg.roomId.length > 0)
              cur.onRoomSelected?.(msg.roomId)
            return
          case 'twin:device_toggled':
            cur.onDeviceToggled?.(msg as Twin3dOutboundDeviceToggled)
            return
          case 'twin:hero_wheel':
            if (typeof msg.deltaY === 'number' && Number.isFinite(msg.deltaY))
              cur.onHeroWheel?.(msg.deltaY)
            return
          case 'twin:loading_progress':
            if (!readyRef.current) {
              readyRef.current = true
              setReady(true)
              cur.onReady?.()
              sendInitOnce({ force: true })
            }
            cur.onLoadingProgress?.(msg as Twin3dOutboundLoadingProgress)
            return
          case 'twin:first_person_tour_state':
            cur.onFirstPersonTourStateChange?.(msg as Twin3dOutboundFirstPersonTourState)
            return
          case 'eevee:reel_progress':
            cur.onReelProgress?.(msg as Twin3dOutboundReelProgress)
            return
          case 'eevee:reel_ready': {
            const readyMsg = msg as Partial<Twin3dOutboundReelReady>
            const hasValidRequestId =
              typeof readyMsg.requestId === 'string' && readyMsg.requestId.length > 0
            const hasValidBuffer =
              readyMsg.buffer instanceof ArrayBuffer && readyMsg.buffer.byteLength > 0
            const hasValidExtension =
              typeof readyMsg.extension === 'string' &&
              VALID_REEL_EXTENSIONS.has(readyMsg.extension)
            if (!hasValidRequestId || !hasValidBuffer || !hasValidExtension) {
              if (hasValidRequestId) {
                cur.onReelError?.({
                  protocol: PROTOCOL,
                  kind: 'eevee:reel_error',
                  requestId: readyMsg.requestId!,
                  code: 'failed',
                  error: '收到的视频数据格式异常或为空，请重新录制',
                })
              }
              return
            }
            cur.onReelReady?.(readyMsg as Twin3dOutboundReelReady)
            return
          }
          case 'eevee:reel_error':
            cur.onReelError?.(msg as Twin3dOutboundReelError)
            return
          case 'twin:snapshot_ready': {
            const snap = msg as Twin3dOutboundSnapshotReady
            const waiter = typeof snap.requestId === 'string' ? waiters.get(snap.requestId) : null
            if (waiter) {
              clearTimeout(waiter.timer)
              waiters.delete(snap.requestId)
              waiter.resolve(snap)
            }
          }
        }
      }
      window.addEventListener('message', handleMessage)
      // 消费并清理 SSR 预水合消息缓冲队列（严格按 origin + event.source 复验）
      const hostWin = window as Window & {
        [TWIN3D_PREHYDRATION_KEY]?: Twin3dPrehydrationBuffer
      }
      const prehydration = hostWin[TWIN3D_PREHYDRATION_KEY]
      if (prehydration) {
        const queued = Array.isArray(prehydration.queue) ? [...prehydration.queue] : []
        prehydration.stop?.()
        for (const entry of queued) {
          handleMessage(entry as MessageEvent)
        }
      }
      // 若同源 iframe 引擎已提前挂载（如缓存命中），立即升格 ready 而不苦等 15s 超时
      if (!readyRef.current) {
        probeMountedEngine()
      }
      return () => window.removeEventListener('message', handleMessage)
    }, [expectedOrigin, sendInitOnce, probeMountedEngine])

    useEffect(() => {
      const waiters = snapshotWaitersRef.current
      return () => {
        for (const w of waiters.values()) clearTimeout(w.timer)
        waiters.clear()
      }
    }, [])

    useEffect(() => {
      if (ready) sendInitOnce()
    }, [ready, internalDigest, expectedOrigin, mode, sendInitOnce])

    return (
      <div
        data-slot="twin3d-iframe-host"
        data-ready={ready ? 'true' : 'false'}
        className={cn(
          'relative w-full overflow-hidden rounded-xl border border-border bg-muted/20',
          hasFooter && 'flex flex-col',
          className,
        )}
      >
        {iframeSrc ? (
          <iframe
            ref={iframeRef}
            src={iframeSrc}
            onLoad={() => {
              if (!readyRef.current) {
                sendInitOnce({ allowBeforeReady: true })
                probeMountedEngine()
              }
            }}
            title={shareTitle ? `${shareTitle} · 3D 空间漫游` : 'Eevee 3D 智控空间'}
            className={cn(
              'block h-[560px] w-full border-0 lg:h-[680px]',
              iframeClassName,
              hasFooter && mode === 'design' && 'min-h-0 flex-1',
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
        {renderFooter?.({ readyProjectKey, setScene, setViewMode, sendCommands })}
      </div>
    )
  },
)
