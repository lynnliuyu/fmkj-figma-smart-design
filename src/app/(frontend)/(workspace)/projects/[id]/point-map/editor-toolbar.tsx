import { memo, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import {
  AlertTriangle,
  AlignCenter,
  Box as BoxIcon,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FilePlus2,
  FileUp,
  ImageDown,
  ImagePlus,
  Layers,
  Loader2,
  MapPinned,
  MapPinPlus,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  PencilLine,
  Plus,
  Presentation,
  Redo2,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Kbd } from '@astryxdesign/core/Kbd'
import { Popover } from '@astryxdesign/core/Popover'
import { Tooltip } from '@astryxdesign/core/Tooltip'
import type { useBoardHistory } from '@/board/core/history'
import type { BoardTool, SheetObj, SymbolTemplate, ViewSettings } from '@/board/core/types'
import { smartHomePack as pack } from '@/board/packs/smart-home'
import {
  formatStandardizeCostLabel,
  formatStandardizeTooltip,
  type SheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import { inPointScope, POINT_SCOPES, type PointScope } from '@/lib/point-scopes'
import { formatReadableSheetName, type PointInfo } from '@/lib/point-scene'
import { appendReturnTo } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'
import { PointMapAuditBadge } from './audit-badge'
import { BOARD_TOOLS, BoardLayersPanel, LAYER_ROWS } from './board-toolbar'
import type { BoardSnapshot, PointMapPlugins, ProjectQuoteSummary } from './editor-model'
import type { PointMapAuditController } from './use-point-map-audit'

/** 工具栏图标按钮：幽灵样式 + 悬停提示 */
function ToolbarIconButton({
  label,
  pressed,
  className,
  children,
  onClick,
  isDisabled,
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
        onClick={onClick}
        isDisabled={isDisabled}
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

const MENU_ROW_CLS =
  'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-45'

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

/**
 * 极简点位图顶栏（#861）：
 * - 顶栏仅保留 6 组核心操作：楼层切换/上传加图 · 撤销/重做 · 适配/轻缩放 · 保存 · 生成报价 · 3D 空间；
 * - 其余低频能力统一收进「更多 ⋯」浮层（对齐墙体、规范复刻、底图版本、智能生成点位、
 *   画区域/标比例、区域框开关、视图设置、导出/导入、全屏），全部真实功能 100% 可达。
 */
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
  const [showViewSettings, setShowViewSettings] = useState(false)
  const hiddenLayerCount =
    LAYER_ROWS.filter((l) => !view.layers[l.id]).length + (view.labels ? 0 : 1)
  const hasActiveMoreDot =
    hiddenLayerCount > 0 || scope !== 'all' || tool === 'area' || tool === 'calibrate'

  return (
    <header
      data-slot="point-map-toolbar"
      className={cn(
        'liquid-glass flex min-h-11 shrink-0 flex-nowrap items-center justify-between gap-x-2 border-b border-glass-border px-2.5 py-1',
        isFullscreen && 'desktop-drag-region desktop-point-map-fullscreen-toolbar',
      )}
    >
      {/* 左侧核心组：楼层切换/上传加图 · 撤销/重做 · 适配/轻缩放 */}
      <div
        data-slot="point-map-canvas-tools"
        className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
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
            <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-border" />
          </>
        ) : null}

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

        <div className="hidden shrink-0 items-center rounded-lg bg-muted p-0.5 sm:flex">
          <IconButton
            variant="ghost"
            className="size-7 text-muted-foreground hover:bg-background"
            aria-label="缩小"
            isDisabled={zoomPct <= 100 && snap.sheets.length <= 1}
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
            isDisabled={zoomPct >= 300}
            onClick={() => zoomBy(1.2)}
            label="放大"
            icon={<Plus />}
            size="sm"
          />
        </div>

        <PointMapAuditBadge audit={audit} />
      </div>

      {/* 右侧核心动作组：生成报价 · 保存 · 3D 空间 · 更多 ⋯ */}
      <div
        data-slot="point-map-workflow-actions"
        className="flex shrink-0 flex-nowrap items-center gap-1.5"
      >
        {readOnly ? (
          <>
            <MapPinned className="size-3.5 text-muted-foreground" />
            <span className="hidden text-xs font-medium text-fg-secondary sm:inline">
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
            <Badge variant="neutral" label="只读" />
          </>
        ) : (
          <>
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
          </>
        )}

        {/* 「更多 ⋯」菜单：收纳全部低频功能，顶栏保持极简 */}
        <Popover
          label="更多画布工具"
          placement="below"
          alignment="end"
          width={312}
          padding={0}
          hasLightDismiss
          hasEscapeDismiss
          content={
            <div
              data-slot="point-map-more-menu"
              className="max-h-[min(46rem,calc(100svh-5rem))] divide-y divide-border overflow-y-auto text-xs"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* 底图与 AI */}
              {!readOnly && snap.sheets.length > 0 ? (
                <section className="space-y-2 p-2.5">
                  <p className="px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    底图与智能
                  </p>
                  {activeSheet && !activeSheetIsBlank && activeBackdrop?.standardizedImageUrl ? (
                    <div
                      data-slot="point-map-backdrop-toggle"
                      role="group"
                      aria-label="底图版本"
                      className="flex items-center rounded-lg bg-muted p-0.5"
                    >
                      {(['standardized', 'original'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-slot={`point-map-backdrop-${mode}`}
                          aria-pressed={activeBackdrop.activeBackdrop === mode}
                          onClick={() => switchSheetBackdrop(mode)}
                          className={cn(
                            'h-7 flex-1 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors',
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
                  {activeSheet &&
                  !activeSheetIsBlank &&
                  activeBackdrop?.standardizedImageUrl &&
                  activeBackdrop.wallAligned !== true &&
                  onRealignWall ? (
                    <button
                      type="button"
                      data-slot="point-map-realign-wall-button"
                      disabled={realigningWall}
                      onClick={onRealignWall}
                      className={MENU_ROW_CLS}
                    >
                      <AlignCenter className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="flex-1">对齐墙体（免费）</span>
                    </button>
                  ) : null}
                  {activeSheet && !activeSheetIsBlank ? (
                    <button
                      type="button"
                      data-slot="point-map-standardize-button"
                      disabled={standardizing}
                      title={formatStandardizeTooltip(standardizeCost)}
                      onClick={() => openStandardizeConfirm(activeSheet.sheetId)}
                      className={MENU_ROW_CLS}
                    >
                      <Wand2 className="size-3.5 shrink-0 text-primary" />
                      <span className="flex-1">
                        {activeBackdrop?.standardizedImageUrl
                          ? '重新复刻底图'
                          : `规范复刻（${formatStandardizeCostLabel(standardizeCost)}）`}
                      </span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-slot="point-map-auto-generate-button"
                    onClick={openAutoGeneratePoints}
                    className={MENU_ROW_CLS}
                  >
                    <Sparkles className="size-3.5 shrink-0 text-primary" />
                    <span className="flex-1">智能生成点位</span>
                  </button>
                </section>
              ) : null}

              {/* 工具（选择 / 平移 / 画区域 / 标比例） */}
              <section className="space-y-1.5 p-2.5">
                <p className="px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  画布工具
                </p>
                <div className="grid grid-cols-2 gap-1">
                  {BOARD_TOOLS.filter((t) => !t.edit || !readOnly).map((t) => {
                    const active = tool === t.id && !armed
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setArmed(null)
                          if (t.id === 'calibrate') startCalibrate()
                          else if (t.id === 'area') startAreaTool()
                          else setTool(t.id)
                        }}
                        className={cn(
                          'flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors',
                          active
                            ? 'border-primary bg-primary/10 font-medium text-foreground'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <t.icon className="size-3.5 shrink-0" />
                          <span className="truncate">{t.shortLabel}</span>
                        </span>
                        <Kbd keys={t.key} />
                      </button>
                    )
                  })}
                </div>
              </section>

              {/* 区域框开关 & 视图设置 */}
              <section className="space-y-2 p-2.5">
                <p className="px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  显示与范围
                </p>
                <button
                  type="button"
                  data-slot="point-map-area-layer-toggle"
                  aria-pressed={view.layers.area}
                  disabled={isOriginalReferenceView}
                  onClick={onToggleAreaLayer}
                  className={MENU_ROW_CLS}
                >
                  {view.layers.area ? (
                    <Eye className="size-3.5 shrink-0 text-primary" />
                  ) : (
                    <EyeOff className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1">
                    {view.layers.area ? '隐藏画布区域框' : '显示画布区域框'}
                  </span>
                </button>
                <div role="radiogroup" aria-label="显示范围" className="grid grid-cols-2 gap-1">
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
                          'flex items-center justify-between gap-1 rounded-md border px-2 py-1 text-xs transition-colors',
                          active
                            ? 'border-primary bg-primary/10 font-medium text-foreground'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        <span className="truncate">{label}</span>
                        <span className="shrink-0 text-[11px] tabular-nums opacity-75">
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <button
                  type="button"
                  aria-expanded={showViewSettings}
                  onClick={() => setShowViewSettings((v) => !v)}
                  className={MENU_ROW_CLS}
                >
                  <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="flex-1">
                    视图设置{hiddenLayerCount ? `（${hiddenLayerCount} 项隐藏）` : ''}
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 transition-transform',
                      showViewSettings && 'rotate-180',
                    )}
                  />
                </button>
                {showViewSettings ? (
                  <div className="rounded-lg border border-border bg-subtle/40">
                    <BoardLayersPanel view={view} onView={setView} pack={pack} />
                  </div>
                ) : null}
              </section>

              {/* 导出 / 导入 & 全屏 */}
              <section className="space-y-0.5 p-2.5" data-slot="point-map-export-menu-trigger">
                <p className="px-1 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  导出与视图
                </p>
                <button type="button" onClick={() => void exportPng()} className={MENU_ROW_CLS}>
                  <ImageDown className="size-3.5 shrink-0 text-muted-foreground" />
                  <span>导出当前图纸 PNG（含图例）</span>
                </button>
                <button type="button" onClick={exportJson} className={MENU_ROW_CLS}>
                  <FileJson className="size-3.5 shrink-0 text-muted-foreground" />
                  <span>导出画板 JSON</span>
                </button>
                {plugins.proposal ? (
                  <button
                    type="button"
                    onClick={() =>
                      void openLinkedPage(
                        appendReturnTo(
                          `/print/projects/${projectId}/proposal?scope=${scope}`,
                          `/projects/${projectId}/point-map`,
                        ),
                      )
                    }
                    className={MENU_ROW_CLS}
                  >
                    <Presentation className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>查看方案演示</span>
                  </button>
                ) : null}
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => jsonInput.current?.click()}
                    className={MENU_ROW_CLS}
                  >
                    <FileUp className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>导入画板 JSON</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className={MENU_ROW_CLS}
                >
                  {isFullscreen ? (
                    <Minimize2 className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <Maximize2 className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span>{isFullscreen ? '退出全屏' : '全屏画布'}</span>
                </button>
                <div className="flex items-center justify-between px-2 pt-1 text-[11px] text-muted-foreground sm:hidden">
                  <span className="inline-flex items-center gap-1">
                    <Download className="size-3" />
                    缩放
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => zoomBy(1 / 1.2)}
                      className="rounded border border-border px-2 py-0.5"
                    >
                      -
                    </button>
                    <button
                      type="button"
                      onClick={() => fitSheet(activeSheetId)}
                      className="rounded border border-border px-2 py-0.5 tabular-nums"
                    >
                      {zoomPct}%
                    </button>
                    <button
                      type="button"
                      onClick={() => zoomBy(1.2)}
                      className="rounded border border-border px-2 py-0.5"
                    >
                      +
                    </button>
                  </div>
                </div>
              </section>
            </div>
          }
        >
          <Tooltip content="更多工具与视图设置" placement="below" focusTrigger="never">
            <IconButton
              data-slot="point-map-more-menu-trigger"
              variant="ghost"
              size="sm"
              className="relative h-8 w-8 shrink-0 text-muted-foreground aria-expanded:bg-muted aria-expanded:text-foreground"
              label="更多"
              icon={
                <span className="relative">
                  <MoreHorizontal />
                  {hasActiveMoreDot ? (
                    <span
                      aria-hidden
                      className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary"
                    />
                  ) : null}
                </span>
              }
            />
          </Tooltip>
        </Popover>
      </div>
    </header>
  )
})
