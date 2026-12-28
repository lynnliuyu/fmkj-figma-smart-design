import { memo } from 'react'
import {
  AlertTriangle,
  AlignCenter,
  Box as BoxIcon,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FilePlus2,
  FileUp,
  ImageDown,
  ImagePlus,
  Layers,
  Loader2,
  MapPinned,
  Maximize2,
  Minimize2,
  MapPinPlus,
  Minus,
  PencilLine,
  Plus,
  Presentation,
  Redo2,
  Ruler,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  Wrench,
} from 'lucide-react'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Kbd } from '@astryxdesign/core/Kbd'
import { Tooltip } from '@astryxdesign/core/Tooltip'
import type { useBoardHistory } from '@/board/core/history'
import type { BoardTool, SheetObj, SymbolTemplate, ViewSettings } from '@/board/core/types'
import {
  formatStandardizeCostLabel,
  formatStandardizeTooltip,
  type SheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import { inPointScope, POINT_SCOPES, type PointScope } from '@/lib/point-scopes'
import { formatReadableSheetName } from '@/lib/point-scene'
import { appendReturnTo } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'
import { PointMapAuditBadge } from './audit-badge'
import { BOARD_TOOLS, BoardViewPopover } from './board-toolbar'
import type { PointMapAuditController } from './use-point-map-audit'
import { smartHomePack as pack } from '@/board/packs/smart-home'
import type { Dispatch, SetStateAction, RefObject } from 'react'
import type { PointInfo } from '@/lib/point-scene'
import type { BoardSnapshot, PointMapPlugins, ProjectQuoteSummary } from './editor-model'

/** 工具栏图标按钮：幽灵样式 + 悬停提示 */
function ToolbarIconButton({
  label,
  pressed,
  className,
  children,
  ...props
}: {
  label: string
  pressed?: boolean
  className?: string
  children: React.ReactNode
  onClick?: () => void
  isDisabled?: boolean
}) {
  return (
    <Tooltip content={label} placement="below" focusTrigger="never">
      <IconButton
        variant="ghost"
        aria-pressed={pressed}
        className={cn('text-muted-foreground', pressed && 'bg-muted text-foreground', className)}
        onClick={props.onClick}
        isDisabled={props.isDisabled}
        label={label}
        icon={children as never}
        size="md"
      />
    </Tooltip>
  )
}

/** 上传户型图 / 添加楼层按钮（含可选 CAD 导入下拉） */
function SheetUploadButton({
  mode,
  cropFile,
  fileInput,
  uploadMenuEnabled,
  converting,
  dwgEnabled,
  dwgInput,
}: {
  mode: 'add-floor' | 'first-sheet'
  cropFile: File | null
  fileInput: RefObject<HTMLInputElement | null>
  uploadMenuEnabled: boolean
  converting: boolean
  dwgEnabled: boolean
  dwgInput: RefObject<HTMLInputElement | null>
}) {
  const isFirst = mode === 'first-sheet'
  const variant = isFirst ? 'primary' : 'secondary'
  return (
    <div
      data-slot={isFirst ? 'point-map-upload-first-sheet' : 'point-map-add-floor'}
      className="flex shrink-0 items-center"
    >
      <Tooltip
        placement="below"
        focusTrigger="never"
        content={isFirst ? '上传 PNG / JPG 户型图，自动裁切' : '上传户型图，新增一个楼层'}
      >
        <Button
          variant={variant}
          size="sm"
          isDisabled={!!cropFile}
          onClick={() => fileInput.current?.click()}
          label={isFirst ? '上传户型图' : '添加楼层'}
          className={cn(
            'h-8 whitespace-nowrap',
            !isFirst && 'gap-1 px-2 text-xs',
            uploadMenuEnabled && 'rounded-r-none',
          )}
          icon={<ImagePlus className={isFirst ? undefined : 'size-3.5'} />}
        />
      </Tooltip>
      {uploadMenuEnabled ? (
        <DropdownMenu
          placement="below"
          alignment={isFirst ? 'end' : 'start'}
          renderTrigger={(triggerProps) => (
            <IconButton
              {...triggerProps}
              variant={variant}
              isDisabled={converting || !!cropFile}
              isLoading={converting}
              label="更多图纸导入方式"
              className={cn(
                'h-8 w-7 rounded-l-none',
                isFirst ? 'border-l-primary-foreground/20' : '-ml-px',
              )}
              icon={<ChevronDown />}
              size="sm"
            />
          )}
          items={[
            {
              id: 'image',
              label: (
                <span className="flex items-center gap-2">
                  <ImagePlus className="size-4" />
                  上传图片户型图（PNG / JPG）
                </span>
              ),
              onClick: () => fileInput.current?.click(),
            },
            ...(dwgEnabled
              ? [
                  {
                    id: 'dwg',
                    label: (
                      <span className="flex items-center gap-2">
                        <FileUp className="size-4" />
                        导入 CAD 图纸（.dwg）
                      </span>
                    ),
                    onClick: () => dwgInput.current?.click(),
                  },
                ]
              : []),
          ]}
        />
      ) : null}
    </div>
  )
}

type Props = {
  snap: BoardSnapshot
  activeSheet: SheetObj | null
  sheetObjs: SheetObj[]
  activeSheetId: string | null
  scopedPoints: PointInfo[]
  fitSheet: (sheetId: string | null, animate?: boolean) => void
  readOnly: boolean
  setRenaming: Dispatch<SetStateAction<{ id: string; name: string } | null>>
  setConfirmDelete: Dispatch<SetStateAction<string | null>>
  activeSheetIsBlank: boolean
  activeBackdrop: SheetBackdropMeta | null
  switchSheetBackdrop: (mode: SheetBackdropMode) => void
  standardizeCost: number
  standardizing: boolean
  realigningWall?: boolean
  onRealignWall?: () => void
  openStandardizeConfirm: (sheetId: string) => void
  openAutoGeneratePoints: () => void
  tool: BoardTool
  armed: SymbolTemplate | null
  setArmed: Dispatch<SetStateAction<SymbolTemplate | null>>
  startCalibrate: () => void
  startAreaTool: () => void
  onToggleAreaLayer: () => void
  isOriginalReferenceView?: boolean
  setTool: Dispatch<SetStateAction<BoardTool>>
  board: Pick<ReturnType<typeof useBoardHistory>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
  zoomBy: (factor: number) => void
  zoomPct: number
  view: ViewSettings
  setView: (patch: Partial<ViewSettings>) => void
  scope: PointScope
  setScope: Dispatch<SetStateAction<PointScope>>
  setSelection: Dispatch<SetStateAction<Set<string>>>
  exportPng: () => Promise<unknown>
  exportJson: () => void
  exportDxf?: () => void
  openCadPreview?: () => void
  plugins: PointMapPlugins
  canPromptTwin3d?: boolean
  twin3dHref?: string
  audit?: PointMapAuditController
  openLinkedPage: (href: string) => Promise<void>
  projectId: string
  jsonInput: RefObject<HTMLInputElement | null>
  isFullscreen: boolean
  toggleFullscreen: () => Promise<void>
  mobilePlaceOpen: boolean
  setMobilePlaceOpen: Dispatch<SetStateAction<boolean>>
  cropFile: File | null
  fileInput: RefObject<HTMLInputElement | null>
  uploadMenuEnabled: boolean
  converting: boolean
  dwgEnabled: boolean
  dwgInput: RefObject<HTMLInputElement | null>
  activeQuote: ProjectQuoteSummary | null
  dirty: boolean
  saving: boolean
  syncingQuote: boolean
  syncQuote: (quoteId: string | null) => Promise<unknown>
  save: (automatic?: boolean) => Promise<boolean>
}

export const PointMapToolbar = memo(function PointMapToolbar({
  snap,
  activeSheet,
  sheetObjs,
  activeSheetId,
  scopedPoints,
  fitSheet,
  readOnly,
  setRenaming,
  setConfirmDelete,
  activeSheetIsBlank,
  activeBackdrop,
  switchSheetBackdrop,
  standardizeCost,
  standardizing,
  realigningWall = false,
  onRealignWall,
  openStandardizeConfirm,
  openAutoGeneratePoints,
  tool,
  armed,
  setArmed,
  startCalibrate,
  startAreaTool,
  onToggleAreaLayer,
  isOriginalReferenceView = false,
  setTool,
  board,
  zoomBy,
  zoomPct,
  view,
  setView,
  scope,
  setScope,
  setSelection,
  exportPng,
  exportJson,
  exportDxf,
  openCadPreview,
  plugins,
  canPromptTwin3d = false,
  twin3dHref,
  audit,
  openLinkedPage,
  projectId,
  jsonInput,
  isFullscreen,
  toggleFullscreen,
  mobilePlaceOpen,
  setMobilePlaceOpen,
  cropFile,
  fileInput,
  uploadMenuEnabled,
  converting,
  dwgEnabled,
  dwgInput,
  activeQuote,
  dirty,
  saving,
  syncingQuote,
  syncQuote,
  save,
}: Props) {
  return (
    <>
      {/*
      顶栏压薄（#291）：原来 min-h-12 + py-1 + 两层 gap 在 390 宽时会折成 3 行，
      画布可用高度被吃掉一截。现在统一 44px 高、gap 收到 1/1.5，
      窄屏时次要动作（全屏 / 导出导入）收进「更多」菜单，不再挤成第三行。
    */}
      <header
        data-slot="point-map-toolbar"
        className={cn(
          'liquid-glass flex min-h-11 shrink-0 flex-nowrap items-center justify-between gap-x-2 border-b border-glass-border px-2.5 py-1',
          isFullscreen && 'desktop-drag-region desktop-point-map-fullscreen-toolbar',
        )}
      >
        {/* 左侧画布工具组：楼层 · 工具 · 历史 · 缩放 · 显示 · 导入导出 · 全屏 */}
        <div
          data-slot="point-map-canvas-tools"
          className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {/* 楼层切换：切换 / 总览 / 当前图纸的重命名与删除及底部「+ 添加楼层」都在这一个菜单里，紧邻放置「添加楼层」按钮 */}
          {snap.sheets.length ? (
            <>
              <DropdownMenu
                placement="below"
                alignment="start"
                menuWidth="14.4rem"
                menuMaxHeight={Math.min(520, Math.max(360, 264 + snap.sheets.length * 40))}
                renderTrigger={(triggerProps) => (
                  <Tooltip content="楼层图纸" placement="below" focusTrigger="never">
                    <Button
                      {...triggerProps}
                      data-slot="point-map-floor-trigger"
                      variant="ghost"
                      className="h-8 max-w-44 shrink-0 gap-1.5 px-2 text-xs font-medium aria-expanded:bg-muted"
                      label={
                        activeSheet
                          ? formatReadableSheetName(
                              activeSheet.name,
                              Math.max(
                                0,
                                snap.sheets.findIndex((s) => s.id === activeSheet.sheetId),
                              ),
                            )
                          : '全部楼层'
                      }
                      icon={<Layers />}
                      endContent={<ChevronDown />}
                    />
                  </Tooltip>
                )}
                items={(() => {
                  const items: DropdownMenuOption[] = [
                    {
                      type: 'section',
                      id: 'floors',
                      title: `楼层图纸 · ${snap.sheets.length} 张`,
                      items: snap.sheets.map((s, idx) => {
                        const obj = sheetObjs.find((o) => o.sheetId === s.id)
                        const active = s.id === activeSheetId
                        return {
                          id: s.id,
                          label: (
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className={cn(
                                  'inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded px-1 text-xs font-semibold tabular-nums',
                                  active
                                    ? 'bg-primary text-primary-foreground'
                                    : 'bg-muted text-muted-foreground',
                                )}
                              >
                                {idx + 1}F
                              </span>
                              <span className={cn('min-w-0 truncate', active && 'font-semibold')}>
                                {formatReadableSheetName(s.name, idx)}
                              </span>
                            </span>
                          ),
                          endContent: (
                            <span className="flex items-center gap-1">
                              {s.missing ? (
                                <AlertTriangle
                                  className="size-3.5 text-warning"
                                  aria-label="图片丢失"
                                />
                              ) : null}
                              {obj?.mmPerUnit ? (
                                <Ruler
                                  className="size-3 text-muted-foreground"
                                  aria-label="已标定比例"
                                />
                              ) : null}
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {scopedPoints.filter((p) => p.sheetId === s.id).length}
                              </span>
                            </span>
                          ),
                          onClick: () => fitSheet(s.id),
                        }
                      }),
                    },
                  ]
                  if (snap.sheets.length > 1) {
                    items.push({
                      id: 'all',
                      label: (
                        <span className="flex items-center gap-2">
                          <Maximize2 className="size-4" />
                          查看全部楼层总览
                        </span>
                      ),
                      onClick: () => fitSheet(null),
                    })
                  }
                  if (!readOnly && activeSheet) {
                    items.push({ type: 'divider' })
                    items.push({
                      type: 'section',
                      id: 'current',
                      title: `当前图纸「${activeSheet.name}」`,
                      items: [
                        {
                          id: 'rename',
                          label: (
                            <span className="flex items-center gap-2">
                              <PencilLine className="size-4" />
                              重命名
                            </span>
                          ),
                          onClick: () =>
                            setRenaming({ id: activeSheet.sheetId, name: activeSheet.name }),
                        },
                        {
                          id: 'delete',
                          variant: 'destructive',
                          label: (
                            <span className="flex items-center gap-2">
                              <Trash2 className="size-4" />
                              删除图纸
                            </span>
                          ),
                          onClick: () => setConfirmDelete(activeSheet.sheetId),
                        },
                      ],
                    })
                  }
                  if (!readOnly) {
                    items.push({ type: 'divider' })
                    items.push({
                      id: 'add-floor',
                      isDisabled: !!cropFile,
                      label: (
                        <span className="flex items-center gap-2">
                          <Plus className="size-4" />
                          添加楼层
                        </span>
                      ),
                      onClick: () => fileInput.current?.click(),
                    })
                  }
                  return items
                })()}
              />
              {!readOnly ? (
                <SheetUploadButton
                  mode="add-floor"
                  cropFile={cropFile}
                  fileInput={fileInput}
                  uploadMenuEnabled={uploadMenuEnabled}
                  converting={converting}
                  dwgEnabled={dwgEnabled}
                  dwgInput={dwgInput}
                />
              ) : null}
              {!readOnly && activeSheet && !activeSheetIsBlank ? (
                <div className="flex shrink-0 items-center gap-1">
                  {activeBackdrop?.standardizedImageUrl ? (
                    <div
                      data-slot="point-map-backdrop-toggle"
                      role="group"
                      aria-label="底图版本"
                      className="flex shrink-0 items-center rounded-lg bg-muted p-0.5"
                    >
                      {(['standardized', 'original'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-slot={`point-map-backdrop-${mode}`}
                          aria-pressed={activeBackdrop.activeBackdrop === mode}
                          onClick={() => switchSheetBackdrop(mode)}
                          className={cn(
                            'h-7 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors',
                            activeBackdrop.activeBackdrop === mode
                              ? 'bg-background text-foreground shadow-xs dark:bg-accent'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {mode === 'standardized' ? '规范底图' : '原图'}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {activeBackdrop?.standardizedImageUrl &&
                  activeBackdrop.wallAligned !== true &&
                  onRealignWall ? (
                    <Tooltip
                      placement="below"
                      focusTrigger="never"
                      content="免费（0 积分）将存量规范底图实墙与原图 1:1 自动配准，点位切图零漂移"
                    >
                      <Button
                        data-slot="point-map-realign-wall-button"
                        variant="ghost"
                        size="sm"
                        isDisabled={realigningWall}
                        isLoading={realigningWall}
                        onClick={(e) => {
                          e.currentTarget.blur()
                          onRealignWall()
                        }}
                        className="h-8 shrink-0 gap-1 px-2 text-xs font-medium whitespace-nowrap text-foreground"
                        icon={<AlignCenter className="size-3.5 text-muted-foreground" />}
                        label="对齐墙体"
                      />
                    </Tooltip>
                  ) : null}
                  <Tooltip
                    placement="below"
                    focusTrigger="never"
                    content={formatStandardizeTooltip(standardizeCost)}
                  >
                    <Button
                      data-slot="point-map-standardize-button"
                      variant="ghost"
                      size="sm"
                      isDisabled={standardizing}
                      onClick={(e) => {
                        e.currentTarget.blur()
                        openStandardizeConfirm(activeSheet.sheetId)
                      }}
                      className="h-8 shrink-0 gap-1 px-2 text-xs font-medium whitespace-nowrap text-foreground"
                      icon={<Wand2 className="size-3.5 text-primary" />}
                      label={
                        activeBackdrop?.standardizedImageUrl
                          ? '重新复刻'
                          : `规范复刻（${formatStandardizeCostLabel(standardizeCost)}）`
                      }
                    />
                  </Tooltip>
                </div>
              ) : null}
              {!readOnly ? (
                <Tooltip
                  placement="below"
                  focusTrigger="never"
                  content={
                    activeSheet && !activeSheetIsBlank && !activeBackdrop?.standardizedImageUrl
                      ? `请先规范复刻底图（${formatStandardizeCostLabel(standardizeCost)}）再使用 AI 点位生成`
                      : snap.points.length > 0
                        ? '根据房间区域一键智能生成点位（覆盖当前点位，支持撤销）'
                        : '根据房间区域一键智能生成点位（支持撤销）'
                  }
                >
                  <Button
                    data-slot="point-map-auto-generate-button"
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.currentTarget.blur()
                      openAutoGeneratePoints()
                    }}
                    className="h-8 shrink-0 gap-1 px-2 text-xs font-medium whitespace-nowrap text-foreground"
                    icon={<Sparkles className="size-3.5 text-primary" />}
                    label="智能生成点位"
                  />
                </Tooltip>
              ) : null}
              <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-border" />
            </>
          ) : null}
          <div
            className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
            role="toolbar"
            aria-label="画布编辑工具"
          >
            {BOARD_TOOLS.filter((t) => !t.edit || !readOnly).map((t) => {
              const active = tool === t.id && !armed
              return (
                <Tooltip
                  key={t.id}
                  placement="below"
                  focusTrigger="never"
                  content={
                    <span className="inline-flex items-center gap-1.5">
                      {t.label}
                      <Kbd keys={t.key} />
                    </span>
                  }
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={t.label}
                    onClick={() => {
                      setArmed(null)
                      if (t.id === 'calibrate') startCalibrate()
                      else if (t.id === 'area') startAreaTool()
                      else setTool(t.id)
                    }}
                    className={cn(
                      'inline-flex size-7 items-center justify-center rounded-md transition-[color,background-color,box-shadow] duration-150 ease-out-quart focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
                      active
                        ? 'bg-background text-foreground shadow-xs dark:bg-accent'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <t.icon className="size-4" />
                  </button>
                </Tooltip>
              )
            })}
          </div>
          {readOnly ? null : (
            <div className="flex shrink-0 items-center gap-0.5">
              <ToolbarIconButton
                label="撤销（Ctrl/⌘ + Z）"
                isDisabled={!board.canUndo}
                onClick={board.undo}
              >
                <Undo2 />
              </ToolbarIconButton>
              <ToolbarIconButton
                label="重做（Ctrl/⌘ + Shift + Z）"
                isDisabled={!board.canRedo}
                onClick={board.redo}
              >
                <Redo2 />
              </ToolbarIconButton>
            </div>
          )}
          <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-border" />
          {/* 缩放控制并入左侧画布工具组 */}
          <div className="hidden shrink-0 items-center rounded-lg bg-muted p-0.5 sm:flex">
            <IconButton
              variant="ghost"
              className="size-7 text-muted-foreground hover:bg-background"
              aria-label="缩小"
              onClick={() => zoomBy(1 / 1.2)}
              label="缩小"
              icon={<Minus />}
              size="sm"
            />
            <Tooltip content="适配当前图纸（Ctrl/⌘ + 0）" placement="below" focusTrigger="never">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => fitSheet(activeSheetId)}
                label={`${zoomPct}%`}
                className="h-7 min-w-11 px-1 text-xs font-medium text-fg-secondary tabular-nums"
              />
            </Tooltip>
            <IconButton
              variant="ghost"
              className="size-7 text-muted-foreground hover:bg-background"
              aria-label="放大"
              onClick={() => zoomBy(1.2)}
              label="放大"
              icon={<Plus />}
              size="sm"
            />
          </div>
          <span aria-hidden className="mx-0.5 hidden h-5 w-px shrink-0 bg-border sm:inline-block" />
          {/* 一键切换画布区域框显隐（仅影响视觉显示，完整保留房间归属与报价分组） */}
          <Tooltip
            placement="below"
            focusTrigger="never"
            content={
              isOriginalReferenceView
                ? '原图对照视图下暂不显示区域框，切回规范底图后恢复'
                : view.layers.area
                  ? '点击隐藏画布区域框（仅隐藏轮廓，完整保留房间归属与报价分组）'
                  : '当前已隐藏区域框（房间归属与报价分组仍生效），点击显示'
            }
          >
            <Button
              data-slot="point-map-area-layer-toggle"
              variant="ghost"
              size="sm"
              aria-pressed={view.layers.area}
              aria-label={view.layers.area ? '隐藏区域框' : '显示区域框'}
              isDisabled={isOriginalReferenceView}
              onClick={(e) => {
                e.currentTarget.blur()
                onToggleAreaLayer()
              }}
              className={cn(
                'h-8 shrink-0 gap-1.5 border px-2 text-xs font-medium whitespace-nowrap',
                view.layers.area
                  ? 'border-primary/25 bg-primary/8 text-primary hover:bg-primary/12'
                  : 'border-dashed border-border bg-muted/40 text-muted-foreground hover:text-foreground',
              )}
              icon={
                view.layers.area ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />
              }
              label={view.layers.area ? '区域框' : '区域框已隐藏'}
            />
          </Tooltip>
          <PointMapAuditBadge audit={audit} />
          {/* 显示设置与显示范围（移除不生效的「显示方案」，2x2 清晰网格） */}
          <BoardViewPopover
            view={view}
            onView={setView}
            pack={pack}
            highlighted={scope !== 'all'}
            alignment="start"
          >
            <section className="space-y-2 border-b border-border px-3 py-3 text-xs">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  显示范围
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  当前 {scopedPoints.length} 个点位
                </span>
              </div>
              <div role="radiogroup" aria-label="显示范围" className="grid grid-cols-2 gap-1.5">
                {POINT_SCOPES.map(({ value: v, label }) => {
                  const active = scope === v
                  const count = snap.points.filter((p) => inPointScope(p.deviceType, v)).length
                  return (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setScope(v as PointScope)
                        setSelection(new Set())
                      }}
                      className={cn(
                        'flex items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                        active
                          ? 'border-primary bg-primary/10 font-medium text-foreground'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      <span className="whitespace-nowrap">{label}</span>
                      <span className="shrink-0 text-[11px] tabular-nums opacity-75">{count}</span>
                    </button>
                  )
                })}
              </div>
              <p className="px-0.5 text-[11px] text-muted-foreground">只显示所选专业的点位。</p>
            </section>
          </BoardViewPopover>
          {/* 导出 / 导入并入左侧画布工具组 */}
          <DropdownMenu
            placement="below"
            alignment="start"
            menuWidth="15rem"
            renderTrigger={(triggerProps) => (
              <Tooltip content="导出 / 导入" placement="below" focusTrigger="never">
                <IconButton
                  {...triggerProps}
                  data-slot="point-map-export-menu-trigger"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground aria-expanded:bg-muted aria-expanded:text-foreground"
                  label="导出 / 导入"
                  icon={<Download />}
                  size="md"
                />
              </Tooltip>
            )}
            items={[
              {
                id: 'dxf',
                label: (
                  <span data-slot="point-map-export-dxf" className="flex items-center gap-2">
                    <FileCode2 className="size-4" />
                    导出施工 CAD（.dxf）
                  </span>
                ),
                onClick: () => exportDxf?.(),
              },
              {
                id: 'dxf-preview',
                label: (
                  <span data-slot="point-map-preview-dxf" className="flex items-center gap-2">
                    <Layers className="size-4" />
                    在线预览施工 CAD 图层
                  </span>
                ),
                onClick: () => openCadPreview?.(),
              },
              {
                id: 'wiring',
                label: (
                  <span data-slot="point-map-open-wiring" className="flex items-center gap-2">
                    <Wrench className="size-4" />
                    水电交底单（含 BOM）
                  </span>
                ),
                onClick: () =>
                  void openLinkedPage(
                    appendReturnTo(
                      `/print/projects/${projectId}/wiring`,
                      `/projects/${projectId}/point-map`,
                    ),
                  ),
              },
              { type: 'divider' as const },
              {
                id: 'png',
                label: (
                  <span className="flex items-center gap-2">
                    <ImageDown className="size-4" />
                    导出当前图纸 PNG（{pack.paper}，含图例）
                  </span>
                ),
                onClick: () => void exportPng(),
              },
              {
                id: 'json',
                label: (
                  <span className="flex items-center gap-2">
                    <FileJson className="size-4" />
                    导出画板 JSON
                  </span>
                ),
                onClick: exportJson,
              },
              ...(plugins.proposal
                ? [
                    {
                      id: 'proposal',
                      label: (
                        <span className="flex items-center gap-2">
                          <Presentation className="size-4" />
                          生成方案演示（业主版）
                        </span>
                      ),
                      onClick: () =>
                        void openLinkedPage(
                          appendReturnTo(
                            `/print/projects/${projectId}/proposal?scope=${scope}`,
                            `/projects/${projectId}/point-map`,
                          ),
                        ),
                    },
                  ]
                : []),
              ...(readOnly
                ? []
                : [
                    {
                      id: 'import',
                      label: (
                        <span className="flex items-center gap-2">
                          <FileUp className="size-4" />
                          导入画板 JSON
                        </span>
                      ),
                      onClick: () => jsonInput.current?.click(),
                    },
                  ]),
            ]}
          />
          <ToolbarIconButton
            label={isFullscreen ? '退出全屏' : '全屏画布'}
            className="hidden shrink-0 sm:inline-flex"
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? <Minimize2 /> : <Maximize2 />}
          </ToolbarIconButton>
        </div>

        {/* 右侧流程动作组：空画布首次上传引导 · 首次生成报价 · 保存 · 3D 空间（与移动端放置面板开关） */}
        {readOnly ? (
          <div
            data-slot="point-map-workflow-actions"
            className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground"
          >
            <MapPinned className="size-3.5" />
            <span className="hidden font-medium text-fg-secondary sm:inline">
              {activeSheet?.name ?? '点位图'}
            </span>
            {plugins.twin3d ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs whitespace-nowrap"
                onClick={() => void openLinkedPage(`/projects/${projectId}/twin-3d`)}
                icon={<BoxIcon className="size-3.5" />}
                label="3D 空间"
              />
            ) : null}
            <Badge variant="neutral" label={'只读'} />
          </div>
        ) : (
          <div
            data-slot="point-map-workflow-actions"
            className="flex shrink-0 flex-nowrap items-center gap-1.5"
          >
            <ToolbarIconButton
              label={mobilePlaceOpen ? '收起设备面板' : '放置设备'}
              pressed={mobilePlaceOpen}
              className="lg:hidden"
              onClick={() => setMobilePlaceOpen((v) => !v)}
            >
              <MapPinPlus />
            </ToolbarIconButton>
            {!snap.sheets.length ? (
              <SheetUploadButton
                mode="first-sheet"
                cropFile={cropFile}
                fileInput={fileInput}
                uploadMenuEnabled={uploadMenuEnabled}
                converting={converting}
                dwgEnabled={dwgEnabled}
                dwgInput={dwgInput}
              />
            ) : null}

            {!activeQuote ? (
              <Tooltip
                placement="below"
                focusTrigger="never"
                content={`自动保存并按「${POINT_SCOPES.find((s) => s.value === scope)?.label ?? '全部'}」生成报价`}
              >
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 shrink-0 gap-1.5 px-2.5 text-xs whitespace-nowrap"
                  isDisabled={saving || syncingQuote}
                  isLoading={syncingQuote}
                  onClick={() => void syncQuote(null)}
                  icon={<FilePlus2 className="size-3.5" />}
                  label="生成报价"
                />
              </Tooltip>
            ) : null}

            <Button
              variant={dirty ? 'secondary' : 'ghost'}
              size="sm"
              isDisabled={saving || (!dirty && !saving)}
              onClick={() => void save()}
              className={cn(
                'h-8 shrink-0 whitespace-nowrap',
                !dirty && 'text-muted-foreground disabled:opacity-100',
              )}
              tooltip={dirty ? '保存点位图（Ctrl/⌘ + S）' : '所有修改已保存'}
              icon={
                saving ? (
                  <Loader2 className="animate-spin" />
                ) : dirty ? (
                  <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                ) : (
                  <Check className="text-success" />
                )
              }
              label={saving ? '保存中' : dirty ? '保存' : '已保存'}
            />
            {plugins.twin3d ? (
              <Tooltip
                placement="below"
                focusTrigger="never"
                content={
                  canPromptTwin3d
                    ? '一键基于当前户型与 2D 点位生成可交互 3D 展厅'
                    : '进入 3D 智控空间联动预览'
                }
              >
                <Button
                  data-slot="point-map-twin3d-btn"
                  variant={canPromptTwin3d ? 'primary' : 'secondary'}
                  size="sm"
                  className="h-8 shrink-0 gap-1.5 px-2.5 text-xs whitespace-nowrap"
                  isDisabled={saving || syncingQuote}
                  onClick={() =>
                    void openLinkedPage(twin3dHref ?? `/projects/${projectId}/twin-3d`)
                  }
                  icon={
                    canPromptTwin3d ? (
                      <Sparkles className="size-3.5" />
                    ) : (
                      <BoxIcon className="size-3.5" />
                    )
                  }
                  label={canPromptTwin3d ? '生成 3D 展厅' : '3D 空间'}
                />
              </Tooltip>
            ) : null}
          </div>
        )}
      </header>
    </>
  )
})
