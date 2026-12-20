'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Box, CheckCircle2, Eye, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { useToast } from '@astryxdesign/core/Toast'
import { Twin3dFloorSwitcher } from '@/components/twin-3d/Twin3dFloorSwitcher'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { FLOORPLAN_STANDARDIZE_DEFAULT_COST } from '@/lib/floorplan-backdrop'
import type { EeveeProjectTwinPayload, Twin3dFloorSummary } from '@/lib/twin3d-payload'

import { Twin3dEmptyState } from './twin-3d-empty-state'
import { Twin3dGenerateConfirmDialog } from './twin-3d-generate-confirm'
import { Twin3dPointsDrawer } from './twin-3d-points-drawer'
import {
  REEL_2D_DISABLED_MESSAGE,
  Twin3dReelProgressPill,
  useWorkspaceReelRecorder,
} from './twin-3d-reel-controls'
import { Twin3dStandardizeConfirmDialog } from './twin-3d-standardize-confirm'
import { Twin3dWorkspaceToolsMenu } from './twin-3d-tools-menu'
import { useTwin3dFloorActions, type FloorplanPreviewSummary } from './use-twin-3d-floor-actions'

export type { FloorplanPreviewSummary }

type SavedSnapshotInfo = {
  mediaId: string
  url: string
  width: number | null
  height: number | null
}

const EMPTY_FLOORS: Twin3dFloorSummary[] = []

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
  accountRemark = '',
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
  accountRemark?: string
}) {
  const router = useRouter()
  const showToast = useToast()
  const hostRef = useRef<Twin3dIframeHandle>(null)
  const { setImmersiveFullscreen } = useWorkspaceChrome()

  const [selectedPointId, setSelectedPointId] = useState<string | null>(null)
  const [pointsDrawerOpen, setPointsDrawerOpen] = useState(false)
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [lastSnapshot, setLastSnapshot] = useState<SavedSnapshotInfo | null>(null)

  const floorActions = useTwin3dFloorActions({
    projectId,
    readOnly,
    initialPayload,
    sheetPreview,
    floors,
    initialSheetId,
    generateCost,
    standardizeCost,
    initialCredits,
    showToast,
    onRefresh: () => router.refresh(),
    onClearSelectedPoint: () => setSelectedPointId(null),
  })

  const {
    floorList,
    activeSheetId,
    switchingFloor,
    payload,
    preview,
    credits,
    effectiveStandardizeCost,
    isStandardized,
    needsStandardize,
    confirmOpen,
    setConfirmOpen,
    confirmMode,
    allowOriginalFallback,
    generating,
    generateError,
    generateAuthExpired,
    standardizeOpen,
    setStandardizeOpen,
    standardizing,
    standardizeError,
    standardizeAuthExpired,
    selectFloor,
    openStandardizeConfirm,
    handleConfirmStandardize,
    openGenerateConfirm,
    openGenerateWithOriginalFallback,
    handleConfirmGenerate,
  } = floorActions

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

  const handleSelectFloor = (nextSheetId: string) =>
    selectFloor(nextSheetId, {
      onBeforeSwitch: () => {
        reel.cancelRecording()
        setToolsMenuOpen(false)
        setPointsDrawerOpen(false)
        frameless.closeTransientOverlays()
      },
      onCommitSwitch: () => {
        setSelectedPointId(null)
        setLastSnapshot(null)
        frameless.resetForReload()
      },
    })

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

  const confirmModals = (
    <>
      <Twin3dGenerateConfirmDialog
        projectId={projectId}
        isOpen={confirmOpen}
        onOpenChange={setConfirmOpen}
        mode={confirmMode}
        sheetName={preview.sheetName}
        isStandardized={isStandardized}
        allowOriginalFallback={allowOriginalFallback}
        credits={credits}
        generateCost={generateCost}
        generating={generating}
        readOnly={readOnly}
        error={generateError}
        authExpired={generateAuthExpired}
        accountRemark={accountRemark}
        onCreditsUpdated={(nextCredits) => {
          floorActions.setCredits(nextCredits)
          router.refresh()
        }}
        onConfirm={() => void handleConfirmGenerate()}
      />
      <Twin3dStandardizeConfirmDialog
        projectId={projectId}
        isOpen={standardizeOpen}
        onOpenChange={setStandardizeOpen}
        sheetName={preview.sheetName}
        credits={credits}
        standardizeCost={effectiveStandardizeCost}
        generateCost={generateCost}
        standardizing={standardizing}
        generating={generating}
        readOnly={readOnly}
        error={standardizeError}
        authExpired={standardizeAuthExpired}
        onConfirm={() => void handleConfirmStandardize()}
        onSkipStandardizeFallback={() =>
          openGenerateWithOriginalFallback(payload ? 'regenerate' : 'create')
        }
      />
    </>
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
        standardizeCost={effectiveStandardizeCost}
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
        modals={confirmModals}
      />
    )
  }

  return (
    <div
      data-slot="twin3d-fullscreen-shell"
      className="fixed inset-0 z-40 h-dvh w-screen overflow-hidden bg-background"
    >
      {confirmModals}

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
