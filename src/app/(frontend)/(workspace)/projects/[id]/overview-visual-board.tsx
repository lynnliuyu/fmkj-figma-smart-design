'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlignCenter, ArrowUpRight, Box, Loader2, MapPinned, Sparkles, Upload } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import {
  moduleKeyOfDeviceType,
  type LightingMode,
  type PlannerModuleKey,
} from '@/lib/owner-planner'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { Overview2dLightbox } from './overview-2d-lightbox'
import { Overview2dStage } from './overview-2d-stage'
import { OverviewCategoryFilterBar } from './overview-planner-bar'
import type { OverviewFloorSheet, ProjectVisualOverview } from './overview-summary'

export type OverviewStageMode = '2d' | '3d'

/**
 * 首屏主视觉大舞台：
 * - 顶部极简分段切换：「2D 平面与点位」｜「3D 空间视图」，多楼层附轻盈楼层小胶囊，右上角留「进入编辑 ↗」；
 * - 2D 视图：大留白画廊装裱呈现 PlanFigure（showAreas={false} 不叠生硬框线，聚焦户型底图与全部点位）；
 * - 3D 视图：已生成时直接内嵌实时交互 Twin3dIframeViewport；未生成时展示克制优雅的空态提示卡与「去生成 3D 视图」主按钮。
 */
export function OverviewVisualBoard({
  projectId,
  projectName,
  summary,
  twinPayloadsBySheetId = {},
  enabledCategories,
  lightingMode,
  savingCategories = false,
  readOnly = false,
  onToggleCategory,
  onSwitchLighting,
}: {
  projectId: string
  projectName: string
  summary: ProjectVisualOverview
  twinPayloadsBySheetId?: Record<string, EeveeProjectTwinPayload>
  enabledCategories?: readonly PlannerModuleKey[]
  lightingMode?: LightingMode
  savingCategories?: boolean
  readOnly?: boolean
  onToggleCategory?: (key: PlannerModuleKey) => void
  onSwitchLighting?: (next: LightingMode) => void
}) {
  const router = useRouter()
  const showToast = useToast()
  const [mode, setMode] = useState<OverviewStageMode>('2d')
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [backdropMode, setBackdropMode] = useState<'standardized' | 'original'>('standardized')
  const [realigningSheetId, setRealigningSheetId] = useState<string | null>(null)
  const [realignedSheetIds, setRealignedSheetIds] = useState<Set<string>>(() => new Set())
  const [selectedFloorId, setSelectedFloorId] = useState<string>(
    summary.twin3d.defaultSheetId ?? summary.floors[0]?.id ?? '',
  )
  const twinViewportRef = useRef<Twin3dIframeHandle>(null)
  const frameless = useTwin3dFramelessState(twinViewportRef)

  const filteredFloors = useMemo<OverviewFloorSheet[]>(() => {
    if (!enabledCategories) return summary.floors
    const enabledSet = new Set(enabledCategories)
    return summary.floors.map((floor) => {
      const points = floor.points.filter((pt) =>
        enabledSet.has(moduleKeyOfDeviceType(pt.deviceType)),
      )
      const left = floor.callouts.left.filter((item) => enabledSet.has(item.moduleKey))
      const right = floor.callouts.right.filter((item) => enabledSet.has(item.moduleKey))
      return {
        ...floor,
        pointCount: points.length,
        points,
        callouts: { left, right, totalGroups: left.length + right.length },
      }
    })
  }, [summary.floors, enabledCategories])

  const activeFloor =
    filteredFloors.find((f) => f.id === selectedFloorId) ?? filteredFloors[0] ?? null
  const activeRawFloor =
    summary.floors.find((f) => f.id === selectedFloorId) ?? summary.floors[0] ?? null

  const activeTwinPayload = activeFloor
    ? (twinPayloadsBySheetId[activeFloor.id] ?? null)
    : (twinPayloadsBySheetId[''] ?? Object.values(twinPayloadsBySheetId)[0] ?? null)

  const hasAnyTwin3d =
    summary.twin3d.readyFloors > 0 || Object.keys(twinPayloadsBySheetId).length > 0
  const effectiveMode: OverviewStageMode = summary.twin3d.enabled ? mode : '2d'
  const canHighlight3dUpgrade = Boolean(
    summary.twin3d.enabled &&
    !activeTwinPayload &&
    activeRawFloor?.url &&
    activeRawFloor.pointCount > 0,
  )

  const { resetForReload } = frameless
  useEffect(() => {
    resetForReload()
  }, [activeFloor?.id, effectiveMode, resetForReload])

  useEffect(() => {
    setBackdropMode('standardized')
  }, [activeFloor?.id, activeFloor?.standardizedUrl])

  const canSwitchBackdrop = Boolean(
    activeFloor?.hasStandardizedBackdrop && activeFloor?.originalUrl,
  )
  const showRealignButton = Boolean(
    !readOnly &&
    effectiveMode === '2d' &&
    canSwitchBackdrop &&
    activeFloor &&
    activeFloor.wallAligned !== true &&
    !realignedSheetIds.has(activeFloor.id),
  )

  async function handleRealignWall() {
    if (!activeFloor || realigningSheetId) return
    const targetSheetId = activeFloor.id
    setRealigningSheetId(targetSheetId)
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/point-map/realign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: targetSheetId }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        aligned?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        showToast({ body: json.error || '实墙对齐失败，请稍后重试', type: 'error' })
        return
      }
      setRealignedSheetIds((prev) => {
        const next = new Set(prev)
        next.add(targetSheetId)
        return next
      })
      showToast({
        body: json.message || '已完成实墙 1:1 像素对齐（免费）',
      })
      setBackdropMode('standardized')
      router.refresh()
    } catch {
      showToast({ body: '网络异常，实墙对齐未完成', type: 'error' })
    } finally {
      setRealigningSheetId(null)
    }
  }

  const edit2dHref = activeFloor
    ? `/projects/${projectId}/point-map?sheet=${encodeURIComponent(activeFloor.id)}`
    : `/projects/${projectId}/point-map`
  const twin3dHref = activeFloor
    ? `/projects/${projectId}/twin-3d?sheetId=${encodeURIComponent(activeFloor.id)}`
    : `/projects/${projectId}/twin-3d`

  return (
    <section aria-label="项目空间主视图" data-slot="overview-visual-board" className="min-w-0">
      <Card
        padding={0}
        className="overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
      >
        {/* 舞台顶栏：极简分段切换 + 多楼层微胶囊 + 右上轻入口 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {summary.twin3d.enabled ? (
              <div data-slot="overview-stage-mode-switcher">
                <SegmentedControl
                  label="切换 2D 与 3D 视图"
                  size="sm"
                  layout="hug"
                  value={effectiveMode}
                  onChange={(next) => setMode(next === '3d' ? '3d' : '2d')}
                >
                  <SegmentedControlItem value="2d" label="2D 平面与点位" />
                  <SegmentedControlItem
                    value="3d"
                    label="3D 空间视图"
                    icon={
                      canHighlight3dUpgrade ? (
                        <span
                          data-slot="overview-3d-ready-dot"
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-primary"
                        />
                      ) : undefined
                    }
                  />
                </SegmentedControl>
              </div>
            ) : (
              <span className="text-sm font-medium tracking-[-0.01em] text-foreground">
                2D 平面与点位
              </span>
            )}

            {summary.floors.length > 1 ? (
              <>
                <span aria-hidden="true" className="hidden h-4 w-px bg-border/70 sm:inline-block" />
                <div
                  role="radiogroup"
                  aria-label="切换楼层"
                  data-slot="overview-floor-switcher"
                  className="flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none]"
                >
                  {summary.floors.slice(0, 6).map((floor) => {
                    const selected = activeFloor?.id === floor.id
                    return (
                      <button
                        key={floor.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setSelectedFloorId(floor.id)}
                        className={cn(
                          'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                          selected
                            ? 'bg-foreground text-background'
                            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                        )}
                      >
                        <span>{floor.floorTag}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {effectiveMode === '2d' && canSwitchBackdrop ? (
              <div data-slot="overview-backdrop-switcher">
                <SegmentedControl
                  label="切换标准复刻图与原图"
                  size="sm"
                  layout="hug"
                  value={backdropMode}
                  onChange={(next) =>
                    setBackdropMode(next === 'original' ? 'original' : 'standardized')
                  }
                >
                  <SegmentedControlItem value="standardized" label="标准图" />
                  <SegmentedControlItem value="original" label="原图" />
                </SegmentedControl>
              </div>
            ) : null}
            {showRealignButton ? (
              <button
                type="button"
                data-slot="overview-realign-wall-btn"
                disabled={Boolean(realigningSheetId)}
                onClick={handleRealignWall}
                title="免费（0 积分）将存量标准图实墙与原图 1:1 自动配准，保留原图与旧标准图"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-subtle/85 px-2.5 text-xs font-medium text-foreground ring-1 ring-border/75 transition-colors outline-none hover:bg-subtle hover:ring-border-strong focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-wait disabled:opacity-60"
              >
                {realigningSheetId === activeFloor?.id ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <AlignCenter className="size-3 text-muted-foreground" />
                )}
                <span>对齐墙体</span>
              </button>
            ) : null}
            {effectiveMode === '2d' && activeFloor ? (
              <span className="hidden text-xs text-muted-foreground tabular-nums md:inline">
                {activeFloor.pointCount > 0 ? `${activeFloor.pointCount} 个点位` : '待布点'}
              </span>
            ) : null}
            <Link
              href={effectiveMode === '3d' ? twin3dHref : edit2dHref}
              data-slot={
                effectiveMode === '3d' ? 'overview-enter-3d-link' : 'overview-enter-2d-link'
              }
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span>
                {effectiveMode === '3d'
                  ? activeTwinPayload
                    ? '全屏进入 3D 空间'
                    : '进入 3D 空间'
                  : '进入编辑'}
              </span>
              <ArrowUpRight className="size-3.5" />
            </Link>
          </div>
        </div>

        {/* 2D 舞台顶部极简「类别勾选 / 取消勾选」工具条（无损显示隐藏 + 同步草稿报价） */}
        {effectiveMode === '2d' &&
        summary.planner &&
        summary.planner.presentCategories.length > 0 &&
        onToggleCategory ? (
          <OverviewCategoryFilterBar
            presentCategories={summary.planner.presentCategories}
            enabledCategories={enabledCategories ?? summary.planner.enabledCategories}
            countsByCategory={summary.planner.countsByCategory}
            lightingMode={lightingMode ?? summary.planner.lightingMode}
            saving={savingCategories}
            readOnly={readOnly}
            onToggleCategory={onToggleCategory}
            onSwitchLighting={onSwitchLighting}
          />
        ) : null}

        {/* 舞台内容区 */}
        {effectiveMode === '2d' ? (
          activeFloor && activeFloor.url ? (
            <Overview2dStage
              floor={activeFloor}
              backdropMode={canSwitchBackdrop ? backdropMode : 'standardized'}
              standardizeHref={!readOnly ? edit2dHref : undefined}
              allowZoomTrigger
              onOpenLightbox={() => setLightboxOpen(true)}
            />
          ) : (
            <div
              data-slot="overview-floorplan-empty"
              className="flex min-h-90 flex-col items-center justify-center bg-subtle/35 px-6 py-14 text-center"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl bg-background text-muted-foreground shadow-2xs ring-1 ring-border/70">
                <MapPinned className="size-5" />
              </span>
              <p className="mt-5 text-base font-medium tracking-[-0.01em] text-foreground">
                尚未上传户型底图
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                前往点位图工作台上传户型图并放置设备，此处将自动呈现清爽的平面与点位视图。
              </p>
              <div className="mt-6">
                <Button
                  variant="primary"
                  size="sm"
                  href={`/projects/${projectId}/point-map`}
                  icon={<Upload />}
                  label="去上传户型图并布点"
                />
              </div>
            </div>
          )
        ) : activeTwinPayload ? (
          <Twin3dFramelessStage
            controller={frameless}
            density="card"
            dataSlot="overview-stage-3d"
            className="h-115 w-full lg:h-135"
          >
            <Twin3dIframeViewport
              ref={twinViewportRef}
              key={activeFloor?.id || 'default-3d'}
              mode="design"
              hud="frameless"
              payload={activeTwinPayload}
              shareTitle={projectName}
              initialViewMode="3d"
              initialTheme="night"
              intro={false}
              className="h-full w-full rounded-none border-0 bg-transparent"
              iframeClassName="block h-full w-full border-0 lg:h-full"
              onReady={frameless.handleReady}
              onViewModeChanged={frameless.handleViewModeChanged}
              onSmartPanelStateChange={frameless.handleSmartPanelStateChange}
              onFirstPersonTourStateChange={frameless.handleFirstPersonTourStateChange}
            />
          </Twin3dFramelessStage>
        ) : (
          <div
            data-slot="overview-3d-empty"
            className="flex min-h-96 flex-col items-center justify-center bg-subtle/35 px-6 py-16 text-center sm:min-h-110"
          >
            <span className="flex size-12 items-center justify-center rounded-2xl bg-background text-muted-foreground shadow-2xs ring-1 ring-border/70">
              <Box className="size-5" />
            </span>
            <p className="mt-5 text-base font-medium tracking-[-0.01em] text-foreground">
              {hasAnyTwin3d && activeFloor
                ? `当前楼层（${activeFloor.floorTag}）尚未生成 3D 视图`
                : '当前项目尚未生成 3D 视图'}
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
              {activeFloor && activeFloor.pointCount > 0
                ? `自动继承当前 ${activeFloor.pointCount} 个 2D 点位与户型，一键生成可交互 3D 展厅，支持录 10 秒 3D 视频给业主看。`
                : activeFloor
                  ? '自动继承当前户型底图，一键生成可交互 3D 展厅，支持实时预览灯光氛围与录 10 秒 3D 视频给业主看。'
                  : '上传户型底图并布点后，可自动继承 2D 点位一键生成可交互 3D 展厅，支持录 10 秒 3D 视频给业主看。'}
            </p>
            <div className="mt-6">
              <Button
                variant="primary"
                size="sm"
                href={twin3dHref}
                icon={<Sparkles />}
                label="去生成 3D 视图"
              />
            </div>
          </div>
        )}
      </Card>

      <Overview2dLightbox
        open={lightboxOpen}
        projectName={projectName}
        floors={filteredFloors}
        selectedFloorId={activeFloor?.id ?? ''}
        onSelectFloor={setSelectedFloorId}
        onClose={() => setLightboxOpen(false)}
        backdropMode={canSwitchBackdrop ? backdropMode : 'standardized'}
        onBackdropModeChange={setBackdropMode}
      />
    </section>
  )
}
