'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  CheckCircle2,
  Coins,
  Eye,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { useToast } from '@astryxdesign/core/Toast'
import { Twin3dFloorSwitcher } from '@/components/twin-3d/Twin3dFloorSwitcher'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { Twin3dEmptyState } from './twin-3d-empty-state'
import { Twin3dPointsDrawer } from './twin-3d-points-drawer'
import {
  REEL_2D_DISABLED_MESSAGE,
  Twin3dReelProgressPill,
  useWorkspaceReelRecorder,
} from './twin-3d-reel-controls'
import { Twin3dWorkspaceToolsMenu } from './twin-3d-tools-menu'
import { AiTaskProgressCard } from '@/components/ai-task-progress'
import { ModalErrorAlert } from '../point-map/auth-expired-alert'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
} from '@/lib/floorplan-backdrop'
import type { EeveeProjectTwinPayload, Twin3dFloorSummary } from '@/lib/twin3d-payload'

export type FloorplanPreviewSummary = {
  hasSheet: boolean
  isStandardized?: boolean
  sheetId?: string | null
  sheetName: string | null
  imageUrl: string | null
  areaCount: number
  pointCount: number
  areaNames: string[]
}

type SavedSnapshotInfo = {
  mediaId: string
  url: string
  width: number | null
  height: number | null
}

const EMPTY_FLOORS: Twin3dFloorSummary[] = []

function previewFromFloor(floor: Twin3dFloorSummary): FloorplanPreviewSummary {
  return {
    hasSheet: true,
    isStandardized: floor.isStandardized,
    sheetId: floor.sheetId,
    sheetName: floor.name,
    imageUrl: floor.imageUrl,
    areaCount: floor.areaCount,
    pointCount: floor.pointCount,
    areaNames: floor.areaNames,
  }
}

export function Twin3dWorkspace({
  projectId,
  projectName,
  readOnly,
  archived,
  pluginEnabled,
  initialPayload,
  sheetPreview,
  floors = EMPTY_FLOORS,
  initialSheetId = null,
  generateCost,
  standardizeCost = FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  initialCredits,
}: {
  projectId: string
  projectName: string
  readOnly: boolean
  archived: boolean
  pluginEnabled: boolean
  initialPayload: EeveeProjectTwinPayload | null
  sheetPreview: FloorplanPreviewSummary
  floors?: Twin3dFloorSummary[]
  initialSheetId?: string | null
  generateCost: number
  standardizeCost?: number
  initialCredits: number
}) {
  const router = useRouter()
  const showToast = useToast()
  const hostRef = useRef<Twin3dIframeHandle>(null)
  const generatingRef = useRef(false)
  const standardizingRef = useRef(false)
  const { setImmersiveFullscreen } = useWorkspaceChrome()

  const resolvedInitSheetId =
    initialSheetId ??
    initialPayload?.sheet?.id ??
    sheetPreview.sheetId ??
    floors[0]?.sheetId ??
    null
  const payloadCacheRef = useRef<Map<string, EeveeProjectTwinPayload>>(
    initialPayload && resolvedInitSheetId
      ? new Map([[resolvedInitSheetId, initialPayload]])
      : new Map(),
  )

  const [floorList, setFloorList] = useState<Twin3dFloorSummary[]>(floors)
  const [activeSheetId, setActiveSheetId] = useState<string | null>(resolvedInitSheetId)
  const [switchingFloor, setSwitchingFloor] = useState(false)
  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(initialPayload)
  const [preview, setPreview] = useState<FloorplanPreviewSummary>(sheetPreview)
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null)
  const [pointsDrawerOpen, setPointsDrawerOpen] = useState(false)
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false)
  const [credits, setCredits] = useState<number>(initialCredits)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMode, setConfirmMode] = useState<'create' | 'regenerate'>('create')
  const [allowOriginalFallback, setAllowOriginalFallback] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generateAuthExpired, setGenerateAuthExpired] = useState(false)
  const [standardizeOpen, setStandardizeOpen] = useState(false)
  const [standardizing, setStandardizing] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
  const [standardizeAuthExpired, setStandardizeAuthExpired] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [lastSnapshot, setLastSnapshot] = useState<SavedSnapshotInfo | null>(null)

  const closeWorkspaceOverlays = useCallback(() => {
    setToolsMenuOpen(false)
    setPointsDrawerOpen(false)
  }, [])

  const closeTransientOverlaysRef = useRef<() => void>(() => {})
  const viewModeRef = useRef<'2d' | '3d'>('3d')

  const reel = useWorkspaceReelRecorder({
    hostRef,
    projectName,
    getBlockedReason: () => (viewModeRef.current === '2d' ? REEL_2D_DISABLED_MESSAGE : null),
    onBeforeStart: () => {
      setToolsMenuOpen(false)
      setPointsDrawerOpen(false)
      setLastSnapshot(null)
      closeTransientOverlaysRef.current()
    },
    showToast,
  })

  const frameless = useTwin3dFramelessState(hostRef, {
    onBeforeOpenOverlay: closeWorkspaceOverlays,
    escDisabled:
      confirmOpen || standardizeOpen || toolsMenuOpen || pointsDrawerOpen || reel.isRecording,
  })
  closeTransientOverlaysRef.current = frameless.closeTransientOverlays
  viewModeRef.current = frameless.viewMode
  const reel2dDisabledReason = frameless.viewMode === '2d' ? REEL_2D_DISABLED_MESSAGE : null

  useEffect(() => {
    setFloorList(floors)
  }, [floors])

  const handleSelectFloor = async (nextSheetId: string) => {
    if (nextSheetId === activeSheetId || generating || standardizing || switchingFloor) return
    const floor = floorList.find((f) => f.sheetId === nextSheetId)
    reel.cancelRecording()
    setToolsMenuOpen(false)
    setPointsDrawerOpen(false)
    frameless.closeTransientOverlays()

    const commitFloorSwitch = (
      nextFloor: Twin3dFloorSummary | undefined,
      nextPayload: EeveeProjectTwinPayload | null,
    ) => {
      setSelectedPointId(null)
      setLastSnapshot(null)
      frameless.resetForReload()
      setActiveSheetId(nextSheetId)
      if (nextFloor) setPreview(previewFromFloor(nextFloor))
      setPayload(nextPayload)
    }

    if (floor && !floor.hasShell) {
      commitFloorSwitch(floor, null)
      return
    }
    const cached = payloadCacheRef.current.get(nextSheetId)
    if (cached) {
      commitFloorSwitch(floor, cached)
      return
    }
    setSwitchingFloor(true)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/twin-3d/data?sheetId=${encodeURIComponent(nextSheetId)}`,
        { cache: 'no-store' },
      )
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        project?: EeveeProjectTwinPayload | null
        floors?: Twin3dFloorSummary[]
        error?: string
      } | null
      if (!res.ok || !json?.ok) {
        showToast({ body: json?.error || '切换楼层 3D 失败，请稍后重试', type: 'error' })
        return
      }
      if (Array.isArray(json.floors)) setFloorList(json.floors)
      const resolvedFloor =
        (Array.isArray(json.floors) ? json.floors : floorList).find(
          (f) => f.sheetId === nextSheetId,
        ) ?? floor
      if (json.project) {
        payloadCacheRef.current.set(nextSheetId, json.project)
        commitFloorSwitch(resolvedFloor, json.project)
      } else {
        commitFloorSwitch(resolvedFloor, null)
      }
    } catch {
      showToast({ body: '网络异常，切换楼层 3D 失败', type: 'error' })
    } finally {
      setSwitchingFloor(false)
    }
  }

  const isStandardized = Boolean(preview.isStandardized)
  const needsStandardize = preview.hasSheet && !isStandardized

  const areaNameById = useMemo(
    () => new Map((payload?.areas ?? []).map((a) => [a.id, a.name])),
    [payload],
  )

  const points = useMemo(() => payload?.points ?? [], [payload])
  const selectedPoint = useMemo(
    () => (selectedPointId ? (points.find((p) => p.id === selectedPointId) ?? null) : null),
    [points, selectedPointId],
  )

  const isFullscreen3d = pluginEnabled && payload !== null
  useEffect(() => {
    setImmersiveFullscreen(isFullscreen3d)
    return () => {
      setImmersiveFullscreen(false)
    }
  }, [isFullscreen3d, setImmersiveFullscreen])

  if (!pluginEnabled) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <EmptyState
          icon={<Box className="size-5" />}
          title="3D 智控空间能力已关闭"
          description="请先在「设置 → 能力开关」中开启 3D 智控空间，或返回 2D 点位图继续作业。"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                href={`/projects/${projectId}/point-map`}
                icon={<ArrowLeft />}
                label="返回点位图"
              />
              <Button
                variant="primary"
                size="sm"
                href="/capabilities/twin-3d"
                label="查看能力说明"
              />
            </div>
          }
        />
      </div>
    )
  }

  const openStandardizeConfirm = () => {
    if (readOnly || generating || standardizing || !preview.hasSheet) return
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    setStandardizeOpen(true)
  }

  const handleConfirmStandardize = async () => {
    if (readOnly || standardizingRef.current || !preview.hasSheet) return
    standardizingRef.current = true
    setStandardizing(true)
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    try {
      const res = await fetch(`/api/projects/${projectId}/point-map/standardize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(preview.sheetId ? { sheetId: preview.sheetId } : {}),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        standardizedImageUrl?: string | null
        url?: string | null
        balanceAfter?: number | null
        currentBalance?: number
        charged?: number
      } | null

      if (!res.ok || !json?.ok || !(json.standardizedImageUrl ?? json.url)) {
        if (typeof json?.currentBalance === 'number') {
          setCredits(json.currentBalance)
        }
        const expired = res.status === 401
        setStandardizeAuthExpired(expired)
        const errMsg =
          json?.error || (expired ? '登录已过期，请重新登录' : '底图规范复刻失败，请稍后重试')
        setStandardizeError(errMsg)
        showToast({ body: errMsg, type: 'error' })
        return
      }

      if (typeof json.balanceAfter === 'number') {
        setCredits(json.balanceAfter)
      } else {
        setCredits((prev) => Math.max(0, prev - (json.charged ?? standardizeCost)))
      }
      const nextUrl = json.standardizedImageUrl ?? json.url ?? preview.imageUrl
      setPreview((prev) => ({
        ...prev,
        isStandardized: true,
        imageUrl: nextUrl,
      }))
      if (preview.sheetId) {
        setFloorList((prev) =>
          prev.map((f) =>
            f.sheetId === preview.sheetId
              ? { ...f, isStandardized: true, imageUrl: nextUrl ?? f.imageUrl }
              : f,
          ),
        )
      }
      setStandardizeOpen(false)
      showToast({
        body: `底图规范复刻完成（已扣 ${json.charged ?? standardizeCost} 积分），现在可以直接生成 3D 空间`,
      })
      router.refresh()
    } catch {
      const errMsg = '网络异常，规范复刻未完成（若已预扣将自动退还）'
      setStandardizeError(errMsg)
      showToast({ body: errMsg, type: 'error' })
    } finally {
      standardizingRef.current = false
      setStandardizing(false)
    }
  }

  const openGenerateConfirm = (mode: 'create' | 'regenerate') => {
    if (readOnly || generating || !preview.hasSheet) return
    if (needsStandardize) {
      showToast({ body: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR, type: 'info' })
      openStandardizeConfirm()
      return
    }
    setAllowOriginalFallback(false)
    setConfirmMode(mode)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    setConfirmOpen(true)
  }

  /** 规范复刻失败或用户显式选择跳过时，直接打开基于原图的 3D 生成确认弹窗（原图保留不覆盖，30 积分扣退契约不变）。 */
  const openGenerateWithOriginalFallback = (mode: 'create' | 'regenerate' = 'create') => {
    if (readOnly || generating || standardizing || !preview.hasSheet) return
    setStandardizeOpen(false)
    setAllowOriginalFallback(true)
    setConfirmMode(mode)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    setConfirmOpen(true)
  }

  const handleConfirmGenerate = async () => {
    if (readOnly || generatingRef.current || !preview.hasSheet) return
    if (needsStandardize && !allowOriginalFallback) {
      setConfirmOpen(false)
      openStandardizeConfirm()
      return
    }
    generatingRef.current = true
    setGenerating(true)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    try {
      const reqPayload: Record<string, unknown> = {}
      if (activeSheetId) reqPayload.sheetId = activeSheetId
      if (allowOriginalFallback && !isStandardized) reqPayload.allowOriginalFallback = true
      const res = await fetch(`/api/projects/${projectId}/twin-3d/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqPayload),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        error?: string
        sheetId?: string
        charged?: number
        balanceAfter?: number | null
        currentBalance?: number
        project?: EeveeProjectTwinPayload | null
        floors?: Twin3dFloorSummary[]
      } | null

      if (!res.ok || !json?.ok || !json.project) {
        if (typeof json?.currentBalance === 'number') {
          setCredits(json.currentBalance)
        }
        const expired = res.status === 401
        setGenerateAuthExpired(expired)
        const errMsg =
          json?.error || (expired ? '登录已过期，请重新登录' : '生成 3D 空间失败，请稍后重试')
        if (json?.code === FLOORPLAN_NOT_STANDARDIZED_CODE) {
          setPreview((prev) => ({ ...prev, isStandardized: false }))
          setConfirmOpen(false)
          setStandardizeError(null)
          setStandardizeAuthExpired(false)
          setStandardizeOpen(true)
        }
        setGenerateError(errMsg)
        showToast({ body: errMsg, type: 'error' })
        return
      }

      if (typeof json.balanceAfter === 'number') {
        setCredits(json.balanceAfter)
      } else {
        setCredits((prev) => Math.max(0, prev - (json.charged ?? generateCost)))
      }
      const generatedSheetId = json.sheetId ?? activeSheetId ?? json.project.sheet?.id ?? null
      if (generatedSheetId) {
        payloadCacheRef.current.set(generatedSheetId, json.project)
        setActiveSheetId(generatedSheetId)
      }
      if (Array.isArray(json.floors)) {
        setFloorList(json.floors)
      } else if (generatedSheetId) {
        setFloorList((prev) =>
          prev.map((f) => (f.sheetId === generatedSheetId ? { ...f, hasShell: true } : f)),
        )
      }
      setPayload(json.project)
      setSelectedPointId(null)
      setConfirmOpen(false)
      showToast({
        body: `已从本项目户型图生成 3D 空间，扣除 ${json.charged ?? generateCost} 积分（后续查看与分享不另扣费）`,
      })
      router.refresh()
    } catch {
      const errMsg = '网络异常，3D 空间生成未完成（若已预扣将自动退还）'
      setGenerateError(errMsg)
      showToast({ body: errMsg, type: 'error' })
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }

  const handleSelectPoint = (pointId: string) => {
    setSelectedPointId(pointId)
    hostRef.current?.highlightPoints([pointId], true)
  }

  const handleCaptureSnapshot = async () => {
    if (readOnly || capturing || !hostRef.current) return
    setCapturing(true)
    try {
      const snap = await hostRef.current.requestSnapshot(2048)
      if (!snap.ok || !snap.dataUrl) {
        throw new Error(snap.error || '未能捕获 3D 渲染画面')
      }
      const floorSuffix = floorList.length > 1 && preview.sheetName ? ` · ${preview.sheetName}` : ''
      const res = await fetch(`/api/projects/${projectId}/twin-3d/data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: snap.dataUrl,
          label: `${projectName}${floorSuffix} · 3D 空间渲染图 (${frameless.viewMode.toUpperCase()})`,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        mediaId?: string
        url?: string
        width?: number | null
        height?: number | null
      } | null
      if (!res.ok || !json?.ok || !json.mediaId || !json.url) {
        throw new Error(json?.error || '保存渲染图到媒体库失败')
      }
      setLastSnapshot({
        mediaId: json.mediaId,
        url: json.url,
        width: json.width ?? null,
        height: json.height ?? null,
      })
      showToast({ body: '2K 渲染快照已存入媒体库（0 扣费）' })
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : '保存 3D 快照失败',
        type: 'error',
      })
    } finally {
      setCapturing(false)
    }
  }

  const generateConfirmModal = (
    <Dialog
      isOpen={confirmOpen}
      onOpenChange={(open) => {
        if (!generating) setConfirmOpen(open)
      }}
      width={480}
    >
      <Layout
        header={
          <DialogHeader
            title={confirmMode === 'regenerate' ? '确认重新生成 3D 空间' : '确认生成本项目 3D 空间'}
            subtitle={`基于「${preview.sheetName || '本项目户型图'}」${allowOriginalFallback && !isStandardized ? '（基于原图直建）' : '（已规范复刻）'}AI 重建真实墙体、门窗与房间布局`}
            onOpenChange={(open) => {
              if (!generating) setConfirmOpen(open)
            }}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  余额 {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div data-slot="twin3d-generate-confirm-dialog" className="space-y-4 text-sm">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground space-y-2">
                <div className="flex items-start gap-2 text-foreground font-medium">
                  <Coins className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    本次操作将消耗 <strong className="tabular-nums">{generateCost} 积分</strong>
                    （从当前账户余额预扣）
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>
                    <strong>失败自动全额退还：</strong>
                    若视觉识别超时、解析异常或几何校验未通过，系统将自动全额退还 {generateCost}{' '}
                    积分，原项目数据保持不变。
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <strong>后续使用 0 扣费：</strong>
                    生成完成后，反复查看 3D 模型、切换 2D/3D、保存 2K
                    渲染图与业主分享漫游均不额外扣费；智能点位与报价始终与 2D 点位图单源同步。
                  </span>
                </div>
              </div>

              {allowOriginalFallback && !isStandardized ? (
                <div
                  data-slot="twin3d-original-fallback-notice"
                  className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-foreground"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span>
                    已选择跳过规范复刻，将直接基于原图重建 3D
                    空间；原图保留不覆盖，生成失败仍将全额退还 {generateCost} 积分。
                  </span>
                </div>
              ) : null}

              {credits < generateCost ? (
                <div
                  data-slot="twin3d-insufficient-credits-warning"
                  className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">
                      当前余额 {credits} 积分，不足本次所需 {generateCost} 积分
                    </p>
                    <p className="text-muted-foreground">
                      可前往「积分与账单」充值兑换码后再生成。
                    </p>
                  </div>
                </div>
              ) : null}

              {generateError ? (
                <ModalErrorAlert
                  dataSlot="twin3d-generate-error"
                  message={generateError}
                  requiresRelogin={generateAuthExpired}
                  fallbackPath={`/projects/${projectId}/twin-3d`}
                  className="rounded-xl px-3.5 py-2.5"
                />
              ) : null}

              <AiTaskProgressCard
                task="twin-3d"
                active={generating}
                dataSlot="twin3d-generating-status"
                detailNote={`大图约需 1–3 分钟；生成完成后将自动进入 3D 空间，失败会全额退还 ${generateCost} 积分。`}
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < generateCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={generating}
                  onClick={() => setConfirmOpen(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-generate"
                  isDisabled={readOnly || generating}
                  onClick={() => void handleConfirmGenerate()}
                  icon={generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={generating ? '正在生成 3D…' : `确认生成（扣 ${generateCost} 积分）`}
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )

  const standardizeConfirmModal = (
    <Dialog
      isOpen={standardizeOpen}
      onOpenChange={(open) => {
        if (!standardizing) setStandardizeOpen(open)
      }}
      width={460}
    >
      <Layout
        header={
          <DialogHeader
            title="请先规范复刻底图"
            subtitle={`对「${preview.sheetName || '本项目户型图'}」重绘繁梦标准建筑白底图（保留原图不覆盖）`}
            onOpenChange={(open) => {
              if (!standardizing) setStandardizeOpen(open)
            }}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  余额 {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div data-slot="twin3d-standardize-confirm-dialog" className="space-y-4 text-sm">
              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <div className="flex items-start gap-2 font-medium text-foreground">
                  <Coins className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    本次规范复刻将消耗{' '}
                    <strong className="tabular-nums">{standardizeCost} 积分</strong>
                    （完成后立即可点击生成 {generateCost} 积分 3D 空间）
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>
                    <strong>失败自动全额退还：</strong>
                    若生成异常系统将自动全额退还 {standardizeCost} 积分；原底图完整保留，可随时在 2D
                    点位图切换查看。
                  </span>
                </div>
              </div>

              {standardizeError ? (
                <div className="space-y-2.5">
                  <ModalErrorAlert
                    dataSlot="twin3d-standardize-error"
                    message={standardizeError}
                    requiresRelogin={standardizeAuthExpired}
                    fallbackPath={`/projects/${projectId}/twin-3d`}
                    showIcon
                    className="border-destructive/40 bg-destructive/10"
                  />
                  {!standardizeAuthExpired && !readOnly ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-foreground">
                      <span>复刻服务暂时波动？也可跳过复刻直接基于原图生成 3D：</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        data-slot="twin3d-modal-skip-standardize-fallback"
                        isDisabled={standardizing || generating}
                        onClick={() =>
                          openGenerateWithOriginalFallback(payload ? 'regenerate' : 'create')
                        }
                        label={`跳过规范复刻，直接基于原图继续`}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <AiTaskProgressCard
                task="standardize"
                active={standardizing}
                dataSlot="twin3d-standardizing-status"
                detailNote="完成后将自动同步为标准建筑白底图，并解锁「生成本项目 3D 空间」。"
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < standardizeCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                {!readOnly && !(standardizeError && !standardizeAuthExpired) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    data-slot="twin3d-modal-footer-skip-standardize"
                    isDisabled={standardizing || generating}
                    onClick={() =>
                      openGenerateWithOriginalFallback(payload ? 'regenerate' : 'create')
                    }
                    label="跳过规范复刻，直接基于原图继续"
                  />
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${projectId}/point-map?action=standardize`}
                  label="去 2D 点位图复刻"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={standardizing}
                  onClick={() => setStandardizeOpen(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-standardize"
                  isDisabled={readOnly || standardizing}
                  onClick={() => void handleConfirmStandardize()}
                  icon={standardizing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={
                    standardizing ? '正在复刻底图…' : `确认规范复刻（扣 ${standardizeCost} 积分）`
                  }
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )

  if (!payload) {
    return (
      <Twin3dEmptyState
        projectId={projectId}
        projectName={projectName}
        preview={preview}
        needsStandardize={needsStandardize}
        isStandardized={isStandardized}
        readOnly={readOnly}
        archived={archived}
        credits={credits}
        standardizeCost={standardizeCost}
        generateCost={generateCost}
        standardizing={standardizing}
        generating={generating}
        onOpenStandardize={openStandardizeConfirm}
        onOpenGenerate={() => openGenerateConfirm('create')}
        onSkipStandardizeGenerate={() => openGenerateWithOriginalFallback('create')}
        floorSwitcher={
          <Twin3dFloorSwitcher
            floors={floorList}
            activeSheetId={activeSheetId}
            variant="inline"
            showStatus
            loading={switchingFloor}
            disabled={generating || standardizing}
            onSelect={(sid) => void handleSelectFloor(sid)}
          />
        }
        modals={
          <>
            {generateConfirmModal}
            {standardizeConfirmModal}
          </>
        }
      />
    )
  }

  return (
    <div
      data-slot="twin3d-fullscreen-shell"
      className="fixed inset-0 z-40 h-dvh w-screen overflow-hidden bg-background"
    >
      {generateConfirmModal}
      {standardizeConfirmModal}

      <Twin3dFramelessStage
        controller={frameless}
        density="fullscreen"
        showViewSwitch
        showFirstPersonTour
        toolsMenuOpen={toolsMenuOpen}
        hideRightRail={pointsDrawerOpen}
        hideChromeForRecording={reel.isRecording}
        recordAction={{
          disabled: capturing,
          disabledReason: reel2dDisabledReason,
          recording: reel.isRecording,
          unsupportedReason: reel.unsupportedReason,
          onRecord: reel.startRecording,
        }}
        startSlot={
          <>
            <Link
              href={`/projects/${projectId}/point-map`}
              data-slot="twin3d-back-point-map"
              className="t3d-back-link"
            >
              <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.6} />
              <span>返回点位图</span>
            </Link>
            <Twin3dFloorSwitcher
              floors={floorList}
              activeSheetId={activeSheetId}
              variant="frameless"
              showStatus
              loading={switchingFloor}
              disabled={generating || standardizing}
              onSelect={(sid) => void handleSelectFloor(sid)}
            />
          </>
        }
        endSlot={
          <Twin3dWorkspaceToolsMenu
            projectId={projectId}
            pointCount={points.length}
            open={toolsMenuOpen}
            onOpenChange={(next) => {
              if (next) frameless.closeTransientOverlays()
              setToolsMenuOpen(next)
            }}
            pointsDrawerOpen={pointsDrawerOpen}
            onTogglePointsDrawer={() => {
              const next = !pointsDrawerOpen
              if (next) frameless.closeTransientOverlays()
              setPointsDrawerOpen(next)
            }}
            readOnly={readOnly}
            iframeReady={frameless.ready}
            capturing={capturing}
            onCaptureSnapshot={() => void handleCaptureSnapshot()}
            recordingReel={reel.isRecording}
            reelUnsupportedReason={reel.unsupportedReason}
            reelDisabledReason={reel2dDisabledReason}
            onRecordReel={reel.startRecording}
            generating={generating}
            canRegenerate={preview.hasSheet}
            onRegenerate={() => openGenerateConfirm('regenerate')}
          />
        }
      >
        <Twin3dIframeHost
          ref={hostRef}
          mode="design"
          hud="frameless"
          payload={payload}
          initialViewMode="3d"
          initialTheme="night"
          intro={false}
          className="h-full w-full rounded-none border-0 bg-transparent"
          iframeClassName="block h-full w-full border-0 lg:h-full"
          onReady={frameless.handleReady}
          onPointSelected={(msg) => {
            const nextId = msg.pointId ?? null
            setSelectedPointId(nextId)
            if (nextId) {
              setToolsMenuOpen(false)
              frameless.closeTransientOverlays()
              setPointsDrawerOpen(true)
            }
          }}
          onOpenQuoteItem={(msg) => {
            const targetQuoteId = msg.quoteId ?? payload.quoteContext?.quoteId
            router.push(
              targetQuoteId
                ? `/projects/${projectId}/quotes/${targetQuoteId}`
                : `/projects/${projectId}/quotes`,
            )
          }}
          onViewModeChanged={frameless.handleViewModeChanged}
          onSmartPanelStateChange={frameless.handleSmartPanelStateChange}
          onFirstPersonTourStateChange={frameless.handleFirstPersonTourStateChange}
          onReelProgress={reel.handleReelProgress}
          onReelReady={reel.handleReelReady}
          onReelError={reel.handleReelError}
        />

        <Twin3dReelProgressPill recording={reel.recording} onCancel={reel.cancelRecording} />

        {lastSnapshot && !reel.isRecording ? (
          <div
            data-slot="twin3d-snapshot-banner"
            className="fixed right-5 bottom-5 z-40 flex items-center gap-2.5 rounded-full border border-white/20 bg-neutral-900/80 px-3.5 py-1.5 text-xs text-white shadow-xl backdrop-blur-xl"
          >
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
            <span className="tabular-nums">
              已存媒体库（{lastSnapshot.width ?? '—'}×{lastSnapshot.height ?? '—'}）
            </span>
            <a
              href={lastSnapshot.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-sky-300 underline underline-offset-4"
            >
              <Eye className="size-3" />
              查看原图
            </a>
            <button
              type="button"
              aria-label="关闭快照提示"
              onClick={() => setLastSnapshot(null)}
              className="inline-flex size-5 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X className="size-3" />
            </button>
          </div>
        ) : null}

        {pointsDrawerOpen ? (
          <Twin3dPointsDrawer
            projectId={projectId}
            floorName={floorList.length > 1 ? (payload.sheet?.name ?? preview.sheetName) : null}
            isFinalized={Boolean(payload.quoteContext?.isFinalized)}
            defaultQuoteId={payload.quoteContext?.quoteId}
            payload={payload}
            points={points}
            areaNameById={areaNameById}
            selectedPointId={selectedPointId}
            selectedPoint={selectedPoint}
            onSelectPoint={handleSelectPoint}
            onClose={() => setPointsDrawerOpen(false)}
          />
        ) : null}
      </Twin3dFramelessStage>
    </div>
  )
}
