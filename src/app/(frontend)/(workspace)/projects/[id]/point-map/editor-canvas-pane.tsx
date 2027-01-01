import { AlertTriangle, ImagePlus, Info, Wand2, X } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { BoardCanvas, type CanvasContext } from '@/board/canvas/board-canvas'
import { isLightStripSymbol } from '@/board/core/light-strip-path'
import type { useBoardHistory } from '@/board/core/history'
import type {
  BoardFile,
  BoardTool,
  Box,
  SheetObj,
  SymbolTemplate,
  Vec,
  Viewport,
  BoardDoc,
  ViewSettings,
} from '@/board/core/types'
import type { Size, ViewportBounds } from '@/board/core/viewport'
import { decodeScene } from '@/board/packs/smart-home/codec'
import { areaTypeLabel } from '@/lib/area-types'
import type { ProjectDefaults } from '@/lib/point-map-items'
import { DRAG_TYPE, PointMapContextMenu, type CanvasContextMenuTarget } from './editor-panels'
import { smartHomePack as pack } from '@/board/packs/smart-home'
import { useState, type Dispatch, type SetStateAction } from 'react'
import type { ShowToastFn } from '@astryxdesign/core/Toast'
import type { SheetBackdropMeta, SheetBackdropMode } from '@/lib/floorplan-backdrop'
import type { BoardSnapshot, Draft } from './editor-model'
import { deviceTpl, draftKey } from './editor-model'
import { PointMapAuditDrawer, PointMapAuditPulse } from './audit-drawer'
import { PointMapTwin3dNudgeBanner } from './twin3d-nudge-banner'
import type { PointMapAuditController } from './use-point-map-audit'

type Props = {
  doc: BoardDoc
  files: Record<string, BoardFile>
  view: ViewSettings
  viewport: Viewport
  viewportBounds?: ViewportBounds | null
  setViewport: (v: Viewport, user?: boolean) => void
  onSize: (s: Size) => void
  tool: BoardTool
  armed: SymbolTemplate | null
  selection: Set<string>
  setSelection: Dispatch<SetStateAction<Set<string>>>
  setCtxMenu: Dispatch<SetStateAction<CanvasContextMenuTarget | null>>
  hidden: Set<string>
  readOnly: boolean
  isOriginalReferenceView?: boolean
  switchSheetBackdrop?: (mode: SheetBackdropMode) => void
  realigningWall?: boolean
  onRealignWall?: () => void
  mounted: boolean
  resolvedTheme: string | undefined
  ready: boolean
  activeSheetId: string | null
  sheetContentBoxes?: Readonly<Record<string, Box | null>>
  commit: ReturnType<typeof useBoardHistory>['commit']
  placePoint: (tpl: SymbolTemplate, at: Vec) => void
  placeStripPath?: (tpl: SymbolTemplate, path: Vec[]) => void
  createAreaBox: (box: Box, poly?: Vec[]) => void
  onCalibrateLine: (sheet: SheetObj, a: Vec, b: Vec) => void
  startCalibrate: () => void
  onContextMenu: ({ hit, scene, local, wrap }: CanvasContext) => void
  onDrop: (data: string, at: Vec) => void
  productImage: (id: string) => string | null
  defaults: ProjectDefaults
  armedLabel: string
  setArmed: Dispatch<SetStateAction<SymbolTemplate | null>>
  setTool: Dispatch<SetStateAction<BoardTool>>
  standardizeBannerSheet: { sheetId: string; name: string } | null
  activeSheet: SheetObj | null
  activeBackdrop: SheetBackdropMeta | null
  standardizeCost: number
  openStandardizeConfirm: (sheetId: string) => void
  onSkipStandardizeToAutoGen?: () => void
  setStandardizeBannerSheet: Dispatch<SetStateAction<{ sheetId: string; name: string } | null>>
  ctxMenu: CanvasContextMenuTarget | null
  updatePointType: (pointId: string, newType: string) => void
  duplicate: (ids: string[]) => void
  removeIds: (ids: Iterable<string>) => void
  updateArea: (areaId: string, patch: { name?: string; areaType?: string }) => void
  addAreaAt: (cx: number, cy: number, areaType?: string) => void
  fitSheet: (sheetId: string | null, animate?: boolean) => void
  draft: Draft | null
  serverUpdatedAt: string | null
  setFiles: Dispatch<SetStateAction<Record<string, BoardFile>>>
  setDraft: Dispatch<SetStateAction<Draft | null>>
  showToast: ShowToastFn
  projectId: string
  notices: string[]
  missingSheets: number
  setNotices: Dispatch<SetStateAction<string[]>>
  snap: BoardSnapshot
  dwgEnabled: boolean
  aiCopilot: boolean
  canPromptTwin3d?: boolean
  twin3dBusy?: boolean
  onLaunchTwin3d?: () => void
  audit?: PointMapAuditController
  onTriggerUpload?: () => void
}

export function PointMapCanvasPane({
  doc,
  files,
  view,
  viewport,
  viewportBounds,
  setViewport,
  onSize,
  tool,
  armed,
  selection,
  setSelection,
  setCtxMenu,
  hidden,
  readOnly,
  isOriginalReferenceView = false,
  switchSheetBackdrop,
  realigningWall = false,
  onRealignWall,
  mounted,
  resolvedTheme,
  ready,
  activeSheetId,
  sheetContentBoxes,
  commit,
  placePoint,
  placeStripPath,
  createAreaBox,
  onCalibrateLine,
  startCalibrate,
  onContextMenu,
  onDrop,
  productImage,
  defaults,
  armedLabel,
  setArmed,
  setTool,
  standardizeBannerSheet,
  activeSheet,
  activeBackdrop,
  standardizeCost,
  openStandardizeConfirm,
  onSkipStandardizeToAutoGen,
  setStandardizeBannerSheet,
  ctxMenu,
  updatePointType,
  duplicate,
  removeIds,
  updateArea,
  addAreaAt,
  fitSheet,
  draft,
  serverUpdatedAt,
  setFiles,
  setDraft,
  showToast,
  projectId,
  notices,
  missingSheets,
  setNotices,
  snap,
  dwgEnabled,
  aiCopilot,
  canPromptTwin3d = false,
  twin3dBusy = false,
  onLaunchTwin3d,
  audit,
  onTriggerUpload,
}: Props) {
  const [originalBannerDismissed, setOriginalBannerDismissed] = useState(false)
  const [prevOriginalBannerCtx, setPrevOriginalBannerCtx] = useState<{
    active: boolean
    sheetId: string | null
  }>({ active: isOriginalReferenceView, sheetId: activeSheetId })

  if (
    prevOriginalBannerCtx.active !== isOriginalReferenceView ||
    prevOriginalBannerCtx.sheetId !== activeSheetId
  ) {
    setPrevOriginalBannerCtx({ active: isOriginalReferenceView, sheetId: activeSheetId })
    if (originalBannerDismissed) setOriginalBannerDismissed(false)
  }

  return (
    <>
      {/* 中央主视野：户型图画布 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="point-map-canvas relative min-h-0 flex-1">
          <BoardCanvas
            doc={doc}
            files={files}
            pack={pack}
            view={view}
            viewport={viewport}
            viewportBounds={viewportBounds}
            onViewport={setViewport}
            onSize={onSize}
            tool={tool}
            armed={armed}
            selection={selection}
            onSelection={(ids) => {
              if (isOriginalReferenceView) return
              setSelection(ids)
              setCtxMenu(null)
            }}
            hidden={hidden}
            readOnly={readOnly || isOriginalReferenceView}
            dark={mounted && resolvedTheme === 'dark'}
            ready={ready}
            activeSheetId={activeSheetId}
            sheetContentBoxes={sheetContentBoxes}
            onCommit={commit}
            onPlace={(at) => !isOriginalReferenceView && armed && placePoint(armed, at)}
            onPlaceStrip={(path) =>
              !isOriginalReferenceView && armed && placeStripPath?.(armed, path)
            }
            onCreateArea={createAreaBox}
            onCalibrateLine={onCalibrateLine}
            onCalibrateRequest={readOnly || isOriginalReferenceView ? undefined : startCalibrate}
            onContextMenu={onContextMenu}
            dropType={isOriginalReferenceView ? undefined : DRAG_TYPE}
            onDrop={isOriginalReferenceView ? undefined : onDrop}
            productImage={productImage}
            defaults={defaults}
          />
          <PointMapAuditPulse pulse={audit?.pulse ?? null} viewport={viewport} />
          <PointMapAuditDrawer audit={audit} />
          {isOriginalReferenceView ? (
            originalBannerDismissed ? null : (
              <div
                data-slot="point-map-original-backdrop-banner"
                className="liquid-glass absolute top-3 left-1/2 z-10 flex w-max max-w-[min(44rem,calc(100%-1.5rem))] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-primary/25 px-3.5 py-2 text-xs shadow-lg"
              >
                <Info className="size-3.5 shrink-0 text-primary" />
                <span className="text-foreground">
                  当前为原始底图对照视图（点位已按规范图隐藏），点击「切回规范底图」继续编辑
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {!readOnly && onRealignWall ? (
                    <Button
                      data-slot="point-map-banner-realign-wall"
                      size="sm"
                      variant="secondary"
                      isDisabled={realigningWall}
                      isLoading={realigningWall}
                      onClick={onRealignWall}
                      label="免费对齐墙体"
                    />
                  ) : null}
                  {!readOnly && switchSheetBackdrop ? (
                    <Button
                      data-slot="point-map-switch-back-standardized"
                      size="sm"
                      onClick={() => switchSheetBackdrop('standardized')}
                      label="切回规范底图"
                    />
                  ) : null}
                  <IconButton
                    data-slot="point-map-original-backdrop-banner-close"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="关闭提示"
                    tooltip="关闭提示"
                    label="关闭提示"
                    icon={<X />}
                    onClick={() => setOriginalBannerDismissed(true)}
                  />
                </div>
              </div>
            )
          ) : armed || tool === 'area' || tool === 'calibrate' ? (
            <div className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-primary/30 bg-background/95 px-3 py-1.5 text-xs shadow-sm">
              {armed
                ? isLightStripSymbol(armed)
                  ? '逐点点击拉出直线 / L / U 型灯带（自动 0°/45°/90° 吸附），双击 / Enter / Esc 结束；直接拖拽或双击单点可速落直线灯带'
                  : `点击图纸放置「${armedLabel}」，右键或 Esc 结束`
                : tool === 'area'
                  ? '点击房间拐角描出轮廓，点回起点或双击完成；直接拖动画矩形'
                  : '沿已知长度拖一条线（按住 Shift 水平 / 垂直）'}
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2"
                onClick={() => {
                  setArmed(null)
                  setTool('select')
                }}
                label="结束"
              />
            </div>
          ) : !readOnly &&
            standardizeBannerSheet &&
            activeSheet &&
            activeSheet.sheetId === standardizeBannerSheet.sheetId &&
            !activeBackdrop?.standardizedImageUrl ? (
            <div
              data-slot="point-map-standardize-banner"
              className="liquid-glass absolute top-3 left-1/2 z-10 flex w-max max-w-[min(42rem,calc(100%-1.5rem))] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-primary/25 px-3.5 py-2 text-xs shadow-lg"
            >
              <Wand2 className="size-3.5 shrink-0 text-primary" />
              <span className="text-foreground">
                已添加「{standardizeBannerSheet.name}」，建议一键「规范复刻（
                {standardizeCost <= 0 ? '首单免费 · 0 积分' : `${standardizeCost} 积分`}
                ）」转为设计院标准建筑白底图，原图永久保留可随时切回
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  data-slot="point-map-standardize-banner-cta"
                  size="sm"
                  onClick={() => openStandardizeConfirm(standardizeBannerSheet.sheetId)}
                  label={
                    standardizeCost <= 0
                      ? '立即复刻（首单免费 · 0 积分）'
                      : `立即复刻（${standardizeCost} 积分）`
                  }
                />
                {onSkipStandardizeToAutoGen ? (
                  <Button
                    data-slot="point-map-banner-skip-standardize"
                    size="sm"
                    variant="secondary"
                    onClick={onSkipStandardizeToAutoGen}
                    label="跳过，直接用原图布点"
                  />
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStandardizeBannerSheet(null)}
                  label="暂不"
                />
                <IconButton
                  data-slot="point-map-standardize-banner-close"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="关闭提示"
                  tooltip="关闭提示"
                  label="关闭提示"
                  icon={<X />}
                  onClick={() => setStandardizeBannerSheet(null)}
                />
              </div>
            </div>
          ) : null}
          {ctxMenu ? (
            <PointMapContextMenu
              target={ctxMenu}
              onClose={() => setCtxMenu(null)}
              onChangePointType={(pointId, dt) => updatePointType(pointId, dt)}
              onDuplicatePoint={(pointId) => duplicate([pointId])}
              onArmType={(dt) => setArmed(deviceTpl(dt))}
              onDeletePoint={(pointId) => removeIds([pointId])}
              onChangeAreaType={(areaId, areaType) =>
                updateArea(areaId, { areaType, name: areaTypeLabel(areaType) })
              }
              onDeleteArea={(areaId) => removeIds([areaId])}
              onAddAreaAt={(sx, sy) => addAreaAt(sx, sy)}
              onFitSheet={() => fitSheet(activeSheetId)}
            />
          ) : null}
          {draft ? (
            <div className="liquid-glass absolute top-16 left-1/2 z-10 flex max-w-xl -translate-x-1/2 items-center gap-2 rounded-2xl border border-primary/25 px-3.5 py-2 text-xs shadow-md">
              <Info className="size-4 shrink-0 text-primary" />
              <span>
                发现 {new Date(draft.at).toLocaleString('zh-CN')} 未保存的本地草稿
                {draft.base !== serverUpdatedAt ? '。项目已有较新版本，恢复会替换当前画布。' : ''}
              </span>
              <Button
                size="sm"
                onClick={() => {
                  const r = decodeScene(draft.scene)
                  setFiles((f) => ({ ...f, ...draft.scene.files }))
                  commit(r)
                  setDraft(null)
                  showToast({ body: '已恢复本地草稿，确认无误后保存' })
                }}
                label="恢复"
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  localStorage.removeItem(draftKey(projectId))
                  setDraft(null)
                }}
                label="丢弃"
              />
            </div>
          ) : notices.length || missingSheets ? (
            <div className="liquid-glass absolute top-16 left-1/2 z-10 flex max-w-xl -translate-x-1/2 items-start gap-2 rounded-2xl border border-warning/30 px-3.5 py-2 text-xs shadow-md">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="space-y-0.5">
                {(notices.length
                  ? notices
                  : [`有 ${missingSheets} 张图纸的图片丢失，请删除后重新添加`]
                ).map((n) => (
                  <p key={n}>{n}</p>
                ))}
              </div>
              <IconButton
                variant="ghost"

                aria-label="关闭提示"
                onClick={() => setNotices([])}
                label="关闭提示"
                icon={<X />}
                size="sm"
              />
            </div>
          ) : null}
          {ready && !snap.sheets.length && !readOnly ? (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
              <button
                type="button"
                data-slot="point-map-empty-upload-card"
                onClick={() => onTriggerUpload?.()}
                className="pointer-events-auto flex max-w-sm cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong bg-background/95 p-6 text-center shadow-xs transition-[border-color,box-shadow,background-color] hover:border-primary/60 hover:bg-background hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ImagePlus className="size-8 text-primary" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">先添加户型图</p>
                  <p className="text-xs text-muted-foreground">
                    点击此处或顶部「上传户型图」添加 PNG / JPG 户型图
                    {dwgEnabled ? '，或从顶部下拉箭头导入 DWG 图纸' : ''}，会自动裁切适配标准图纸。
                  </p>
                  {aiCopilot && (
                    <p className="text-xs text-muted-foreground">
                      也可以按 ⌘I 打开右下角 AI 助手。
                    </p>
                  )}
                </div>
              </button>
            </div>
          ) : null}
          {onLaunchTwin3d ? (
            <PointMapTwin3dNudgeBanner
              projectId={projectId}
              pointCount={snap.points.length}
              visible={Boolean(canPromptTwin3d && !isOriginalReferenceView)}
              disabled={twin3dBusy}
              onLaunchTwin3d={onLaunchTwin3d}
            />
          ) : null}
        </div>
      </div>
    </>
  )
}
