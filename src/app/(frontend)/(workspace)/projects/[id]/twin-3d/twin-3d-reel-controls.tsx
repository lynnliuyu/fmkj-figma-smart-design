'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { X } from 'lucide-react'

import type { Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeViewport'
import type {
  Twin3dOutboundReelError,
  Twin3dOutboundReelProgress,
  Twin3dOutboundReelReady,
  Twin3dReelExtension,
  Twin3dReelStageId,
} from '@/lib/twin3d-payload'

export const REEL_DEFAULT_DURATION_SEC = 10
const REEL_SAFETY_TIMEOUT_EXTRA_MS = 8_000
export const REEL_2D_DISABLED_MESSAGE = '请先切回 3D 视图再录视频'
export const REEL_UNSUPPORTED_FALLBACK_MESSAGE =
  '当前浏览器暂不支持本地视频录制，建议使用 Eevee 桌面客户端或新版 Chrome / Edge'

const VALID_REEL_EXTENSIONS = new Set<Twin3dReelExtension>(['mp4', 'webm'])

export function isValidReelExtension(ext: unknown): ext is Twin3dReelExtension {
  return typeof ext === 'string' && VALID_REEL_EXTENSIONS.has(ext as Twin3dReelExtension)
}

/** 探测真实浏览器是否支持离屏画布视频录制；SSR 与非浏览器测试环境返回 null（交由运行时回传判定）。 */
export function getBrowserReelUnsupportedReason(): string | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null
  const ua = navigator.userAgent ?? ''
  if (!ua || /HappyDOM|jsdom/i.test(ua)) return null
  const hasMediaRecorder = typeof window.MediaRecorder !== 'undefined'
  const hasCaptureStream =
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  if (!hasMediaRecorder || !hasCaptureStream) return REEL_UNSUPPORTED_FALLBACK_MESSAGE
  return null
}

export interface WorkspaceReelProgressState {
  requestId: string
  elapsedSec: number
  durationSec: number
  progress: number
  stage: Twin3dReelStageId
}

export function buildReelFilename(projectName: string, extension: Twin3dReelExtension): string {
  const cleaned = projectName
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  const base = cleaned || '全屋智能方案'
  return `${base}-3D智控漫游-10s.${extension}`
}

export function triggerReelBlobDownload(
  buffer: ArrayBuffer,
  mimeType: string,
  filename: string,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const blob = new Blob([buffer], { type: mimeType || 'video/mp4' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.className = 'sr-only'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url)
    } catch {
      /* ignore revoke error */
    }
  }, 10_000)
}

export function useWorkspaceReelRecorder(opts: {
  hostRef: RefObject<Twin3dIframeHandle | null>
  projectName: string
  getBlockedReason?: () => string | null
  onBeforeStart: () => void
  showToast: (toast: { body: string; type?: 'info' | 'error' }) => void
}) {
  const [recording, setRecording] = useState<WorkspaceReelProgressState | null>(null)
  const [unsupportedReason, setUnsupportedReason] = useState<string | null>(null)
  const activeReqIdRef = useRef<string | null>(null)
  const safetyTimerRef = useRef<number | null>(null)
  const latestRef = useRef(opts)
  latestRef.current = opts

  useEffect(() => {
    const reason = getBrowserReelUnsupportedReason()
    if (reason) setUnsupportedReason(reason)
  }, [])

  const clearSafetyTimer = useCallback(() => {
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current)
      safetyTimerRef.current = null
    }
  }, [])

  const clearRecordingState = useCallback(() => {
    clearSafetyTimer()
    activeReqIdRef.current = null
    setRecording(null)
  }, [clearSafetyTimer])

  const cancelRecording = useCallback(() => {
    const reqId = activeReqIdRef.current
    if (!reqId) return
    clearRecordingState()
    latestRef.current.hostRef.current?.cancelReelRecording?.(reqId)
  }, [clearRecordingState])

  const startRecording = useCallback(() => {
    if (activeReqIdRef.current) return
    const cur = latestRef.current
    if (unsupportedReason) {
      cur.showToast({ body: unsupportedReason, type: 'error' })
      return
    }
    const blockedReason = cur.getBlockedReason?.()
    if (blockedReason) {
      cur.showToast({ body: blockedReason, type: 'info' })
      return
    }
    cur.onBeforeStart()
    const reqId = cur.hostRef.current?.startReelRecording?.({
      durationSec: REEL_DEFAULT_DURATION_SEC,
      fps: 30,
    })
    if (!reqId) {
      cur.showToast({ body: '3D 视口尚未就绪，请稍后再试', type: 'error' })
      return
    }
    activeReqIdRef.current = reqId
    setRecording({
      requestId: reqId,
      elapsedSec: 0,
      durationSec: REEL_DEFAULT_DURATION_SEC,
      progress: 0,
      stage: 'orbit',
    })
    clearSafetyTimer()
    safetyTimerRef.current = window.setTimeout(
      () => {
        if (activeReqIdRef.current !== reqId) return
        clearRecordingState()
        latestRef.current.hostRef.current?.cancelReelRecording?.(reqId)
        latestRef.current.showToast({
          body: '视频录制响应超时，请稍后重试',
          type: 'error',
        })
      },
      REEL_DEFAULT_DURATION_SEC * 1000 + REEL_SAFETY_TIMEOUT_EXTRA_MS,
    )
  }, [clearRecordingState, clearSafetyTimer, unsupportedReason])

  const handleReelProgress = useCallback((msg: Twin3dOutboundReelProgress) => {
    if (activeReqIdRef.current !== msg.requestId) return
    setRecording({
      requestId: msg.requestId,
      elapsedSec: msg.elapsedSec,
      durationSec: msg.durationSec,
      progress: msg.progress,
      stage: msg.stage,
    })
  }, [])

  const handleReelReady = useCallback(
    (msg: Twin3dOutboundReelReady) => {
      if (activeReqIdRef.current !== msg.requestId) return
      clearRecordingState()
      if (
        !(msg.buffer instanceof ArrayBuffer) ||
        msg.buffer.byteLength <= 0 ||
        !isValidReelExtension(msg.extension)
      ) {
        latestRef.current.showToast({
          body: '收到的视频数据格式异常或为空，请重新录制',
          type: 'error',
        })
        return
      }
      const filename = buildReelFilename(latestRef.current.projectName, msg.extension)
      triggerReelBlobDownload(msg.buffer, msg.mimeType, filename)
      latestRef.current.showToast({
        body: '已保存 10 秒 3D 漫游视频，可直接发微信给业主',
      })
    },
    [clearRecordingState],
  )

  const handleReelError = useCallback(
    (msg: Twin3dOutboundReelError) => {
      if (activeReqIdRef.current !== msg.requestId) return
      clearRecordingState()
      if (msg.code === 'unsupported') {
        const reason = msg.error || REEL_UNSUPPORTED_FALLBACK_MESSAGE
        setUnsupportedReason(reason)
        latestRef.current.showToast({ body: reason, type: 'error' })
        return
      }
      if (msg.code !== 'cancelled') {
        latestRef.current.showToast({
          body: msg.error || '录制 3D 漫游视频失败，请稍后重试',
          type: 'error',
        })
      }
    },
    [clearRecordingState],
  )

  useEffect(() => {
    if (!recording) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      cancelRecording()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [cancelRecording, recording])

  useEffect(() => {
    const hostRef = latestRef.current.hostRef
    return () => {
      clearSafetyTimer()
      const reqId = activeReqIdRef.current
      if (reqId) {
        activeReqIdRef.current = null
        hostRef.current?.cancelReelRecording?.(reqId)
      }
    }
  }, [clearSafetyTimer])

  return {
    recording,
    isRecording: recording !== null,
    unsupportedReason,
    startRecording,
    cancelRecording,
    handleReelProgress,
    handleReelReady,
    handleReelError,
  }
}

export function Twin3dReelProgressPill({
  recording,
  onCancel,
}: {
  recording: WorkspaceReelProgressState | null
  onCancel: () => void
}) {
  if (!recording) return null
  const elapsedLabel = recording.elapsedSec.toFixed(1)
  const durationLabel = Number.isInteger(recording.durationSec)
    ? String(recording.durationSec)
    : recording.durationSec.toFixed(1)

  return (
    <aside
      role="status"
      aria-live="polite"
      data-slot="twin3d-reel-progress-pill"
      data-reel-stage={recording.stage}
      className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-neutral-950/82 px-4 py-2 text-xs text-white shadow-2xl backdrop-blur-2xl"
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 animate-pulse rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]"
      />
      <span className="font-medium tracking-[0.01em] whitespace-nowrap tabular-nums">
        正在录制 3D 漫游视频 {elapsedLabel}s / {durationLabel}s
      </span>
      <progress
        aria-label="录制进度"
        value={recording.progress}
        max={1}
        className="h-1 w-20 overflow-hidden rounded-full bg-white/15 accent-white [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-white [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-white/15 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-white"
      />
      <button
        type="button"
        data-slot="twin3d-reel-cancel-button"
        onClick={onCancel}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/90 transition-colors hover:bg-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <X aria-hidden className="size-3" strokeWidth={1.8} />
        <span>取消</span>
      </button>
    </aside>
  )
}
