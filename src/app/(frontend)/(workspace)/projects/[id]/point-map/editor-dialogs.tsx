import { FilePlus2, Loader2, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import type { StyleTransferHandoff } from '@/lib/style-templates'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Switch } from '@astryxdesign/core/Switch'
import type { SheetObj } from '@/board/core/types'
import { pointScopeLabel, type PointScope } from '@/lib/point-scopes'
import { yuan } from './editor-panels'
import { AiStyleDialog } from './ai-style-dialog'
import type { Dispatch, SetStateAction } from 'react'
import type { BoardSnapshot, ProjectQuoteSummary } from './editor-model'

type Props = {
  renaming: { id: string; name: string } | null
  setRenaming: Dispatch<SetStateAction<{ id: string; name: string } | null>>
  renameSheet: (sheetId: string, name: string) => void
  confirmDelete: string | null
  setConfirmDelete: Dispatch<SetStateAction<string | null>>
  snap: BoardSnapshot
  deleteSheet: (sheetId: string) => void
  calib: { sheetId: string; units: number; value: string } | null
  setCalib: Dispatch<SetStateAction<{ sheetId: string; units: number; value: string } | null>>
  applyCalibration: () => void
  quotePickerOpen: boolean
  setQuotePickerOpen: Dispatch<SetStateAction<boolean>>
  scope: PointScope
  quotes: ProjectQuoteSummary[]
  activeQuote: ProjectQuoteSummary | null
  syncingQuote: boolean
  syncQuote: (quoteId: string | null) => Promise<unknown>
  autoGenOpen: boolean
  setAutoGenOpen: Dispatch<SetStateAction<boolean>>
  autoGenScope: 'all' | 'current'
  setAutoGenScope: Dispatch<SetStateAction<'all' | 'current'>>
  activeSheet: SheetObj | null
  autoGenIncludeLighting: boolean
  setAutoGenIncludeLighting: Dispatch<SetStateAction<boolean>>
  activeSheetId: string | null
  smartPointsCost: number
  smartGenerating: boolean
  smartGenStage: string | null
  smartGenError: string | null
  runAutoGeneratePoints: () => Promise<void>
  standardizeConfirmSheetId: string | null
  standardizing: boolean
  setStandardizeConfirmSheetId: Dispatch<SetStateAction<string | null>>
  standardizeCost: number
  standardizeError: string | null
  runStandardize: () => Promise<void>
  aiStyleOpen: boolean
  setAiStyleOpen: Dispatch<SetStateAction<boolean>>
  aiStyleSource: StyleTransferHandoff | null
  aiCopilot: boolean
}

export function PointMapDialogs({
  renaming,
  setRenaming,
  renameSheet,
  confirmDelete,
  setConfirmDelete,
  snap,
  deleteSheet,
  calib,
  setCalib,
  applyCalibration,
  quotePickerOpen,
  setQuotePickerOpen,
  scope,
  quotes,
  activeQuote,
  syncingQuote,
  syncQuote,
  autoGenOpen,
  setAutoGenOpen,
  autoGenScope,
  setAutoGenScope,
  activeSheet,
  autoGenIncludeLighting,
  setAutoGenIncludeLighting,
  activeSheetId,
  smartPointsCost,
  smartGenerating,
  smartGenStage,
  smartGenError,
  runAutoGeneratePoints,
  standardizeConfirmSheetId,
  standardizing,
  setStandardizeConfirmSheetId,
  standardizeCost,
  standardizeError,
  runStandardize,
  aiStyleOpen,
  setAiStyleOpen,
  aiStyleSource,
  aiCopilot,
}: Props) {
  return (
    <>
      <Dialog isOpen={!!renaming} onOpenChange={(o) => !o && setRenaming(null)} width={384}>
        <Layout
          header={
            <DialogHeader
              title="重命名图纸"
              subtitle="名称显示在楼层菜单、导出图纸和报价的区域分组里。"
              onOpenChange={(o) => !o && setRenaming(null)}
            />
          }
          content={
            <LayoutContent padding={5}>
              <form
                id="rename-sheet"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (renaming) renameSheet(renaming.id, renaming.name)
                }}
              >
                <TextInput
                  label={'图纸名称'}
                  isLabelHidden
                  hasAutoFocus
                  value={renaming?.name ?? ''}
                  aria-label="图纸名称"
                  onChange={(v) => setRenaming((r) => (r ? { ...r, name: v } : r))}
                />
              </form>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full justify-end gap-2">
                <Button variant="secondary" onClick={() => setRenaming(null)} label="取消" />
                <Button
                  type="submit"
                  form="rename-sheet"
                  isDisabled={!renaming?.name.trim()}
                  label="保存"
                />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={!!confirmDelete}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        width={384}
      >
        <Layout
          header={
            <DialogHeader
              title={`删除图纸「${snap.sheets.find((x) => x.id === confirmDelete)?.name ?? ''}」？`}
              subtitle={`图纸上的 ${
                snap.points.filter((p) => p.sheetId === confirmDelete).length
              } 个点位会一起删除。删除后可以按 Ctrl/⌘ + Z 撤销。`}
              onOpenChange={(o) => !o && setConfirmDelete(null)}
            />
          }
          content={<LayoutContent padding={5} />}
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full justify-end gap-2">
                <Button variant="secondary" onClick={() => setConfirmDelete(null)} label="取消" />
                <Button
                  variant="destructive"
                  onClick={() => confirmDelete && deleteSheet(confirmDelete)}
                  icon={<Trash2 />}
                  label="删除图纸"
                />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog isOpen={!!calib} onOpenChange={(o) => !o && setCalib(null)} width={384}>
        <Layout
          header={
            <DialogHeader
              title="标定图纸比例"
              subtitle={`刚才画的线在图纸上长 ${
                calib ? Math.round(calib.units) : 0
              } 个单位，它实际有多长？标定后网格按 25cm 显示，灯具可按真实尺寸落图。`}
              onOpenChange={(o) => !o && setCalib(null)}
            />
          }
          content={
            <LayoutContent padding={5}>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  applyCalibration()
                }}
                className="flex items-center gap-2"
              >
                <TextInput
                  label={'实际长度（米）'}
                  isLabelHidden
                  hasAutoFocus
                  inputMode="decimal"
                  placeholder="例如 3.6"
                  value={calib?.value ?? ''}
                  onChange={(v) => setCalib((c) => (c ? { ...c, value: v } : c))}
                  aria-label="实际长度（米）"
                />
                <span className="text-sm text-muted-foreground">米</span>
              </form>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full justify-end gap-2">
                <Button variant="secondary" onClick={() => setCalib(null)} label="取消" />
                <Button onClick={applyCalibration} label="确定" />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog isOpen={quotePickerOpen} onOpenChange={setQuotePickerOpen} width={448}>
        <Layout
          header={
            <DialogHeader
              title="同步点位到报价单"
              subtitle={`同步范围：${pointScopeLabel(scope)}`}
              onOpenChange={setQuotePickerOpen}
            />
          }
          content={
            <LayoutContent padding={4}>
              <ul className="grid max-h-64 gap-2 overflow-y-auto">
                {quotes.map((quote) => (
                  <li key={quote.id}>
                    <Button
                      variant={quote.id === activeQuote?.id ? 'primary' : 'secondary'}
                      label={`同步到「${quote.title}」`}
                      endContent={yuan(quote.total)}
                      isDisabled={syncingQuote}
                      onClick={() => void syncQuote(quote.id)}
                      className="w-full justify-between"
                    />
                  </li>
                ))}
              </ul>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <Button
                variant="secondary"
                icon={<FilePlus2 />}
                label="新建一份报价"
                isDisabled={syncingQuote}
                onClick={() => void syncQuote(null)}
              />
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={autoGenOpen}
        onOpenChange={(open) => {
          if (!open && !smartGenerating) setAutoGenOpen(false)
        }}
        width={464}
      >
        <Layout
          header={
            <DialogHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  {smartPointsCost > 0
                    ? `AI 视觉智能生成点位（${smartPointsCost} 积分）`
                    : 'AI 视觉智能生成点位（免费）'}
                </span>
              }
              subtitle={
                <>
                  云端视觉 AI
                  将读取规范复刻后的高清平面图，精准识别真实房间、门窗与家具位置并按规范排布点位。
                  <strong className="font-medium text-foreground">
                    此操作会覆盖目标图纸上的当前点位（生成后可随时点击「撤销」或 Ctrl/⌘ + Z 恢复）。
                  </strong>
                </>
              }
              onOpenChange={(open) => {
                if (!open && !smartGenerating) setAutoGenOpen(false)
              }}
            />
          }
          content={
            <LayoutContent padding={5}>
              <div className="space-y-3 text-xs">
                {snap.sheets.length > 1 ? (
                  <div className="space-y-1.5">
                    <span className="font-medium text-muted-foreground">生成目标图纸</span>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        isDisabled={smartGenerating}
                        variant={autoGenScope === 'current' ? 'primary' : 'secondary'}
                        onClick={() => setAutoGenScope('current')}
                        label={`当前图纸（${activeSheet?.name ?? '当前层'}）`}
                      />
                      <Button
                        type="button"
                        size="sm"
                        isDisabled={smartGenerating}
                        variant={autoGenScope === 'all' ? 'primary' : 'secondary'}
                        onClick={() => setAutoGenScope('all')}
                        label={`全部图纸（${snap.sheets.length} 张）`}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2.5">
                  <div className="space-y-0.5 pr-3">
                    <div className="font-medium text-foreground">同时生成照明灯具点位</div>
                    <div className="text-xs text-muted-foreground">
                      开启后一并生成吸顶灯、筒射灯与灯带；关闭则仅生成智能开关、网关、AP、窗帘与传感器
                    </div>
                  </div>
                  <Switch
                    label={'开关'}
                    isLabelHidden
                    isDisabled={smartGenerating}
                    value={autoGenIncludeLighting}
                    onChange={setAutoGenIncludeLighting}
                  />
                </div>

                <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-muted-foreground">
                  <p className="text-foreground">
                    <strong className="font-medium">费用与兜底承诺：</strong>
                    {smartPointsCost > 0 ? (
                      <>
                        本次消耗 <strong className="text-primary">{smartPointsCost} 积分</strong>
                        ，视觉识别异常或超时将自动全额退还，绝不静默套用假户型模板。
                      </>
                    ) : (
                      <>当前限时免费（0 积分），视觉识别异常将明确提示，绝不静默套用假户型模板。</>
                    )}
                  </p>
                  {(() => {
                    const targetPts =
                      autoGenScope === 'current' && activeSheetId
                        ? snap.points.filter((p) => p.sheetId === activeSheetId).length
                        : snap.points.length
                    const targetAreas =
                      autoGenScope === 'current' && activeSheetId
                        ? snap.areas.filter((a) => a.sheetId === activeSheetId).length
                        : snap.areas.length
                    return (
                      <p>
                        {targetAreas > 0
                          ? `将以已手画的 ${targetAreas} 个房间区域作为锚点（严格保留您的区域划分）精准排布点位`
                          : '当前图纸尚未手画房间区域，视觉 AI 将按图纸真实墙体与功能标注自动识别并划分全部真实房间'}
                        {targetPts > 0 ? `，并覆盖现有的 ${targetPts} 个点位（可撤销）。` : '。'}
                      </p>
                    )
                  })()}
                </div>

                {smartGenerating ? (
                  <div
                    data-slot="point-map-smart-gen-status"
                    className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-foreground"
                  >
                    <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                    <span>
                      {smartGenStage ||
                        '正在调用视觉 AI 识别真实房间与门窗 → 正在按规范排布智能与照明点位…'}
                    </span>
                  </div>
                ) : null}

                {smartGenError ? (
                  <p
                    data-slot="point-map-smart-gen-error"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive"
                  >
                    {smartGenError}
                  </p>
                ) : null}
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full justify-end gap-2">
                <Button
                  variant="secondary"
                  isDisabled={smartGenerating}
                  onClick={() => setAutoGenOpen(false)}
                  label="取消"
                />
                <Button
                  data-slot="point-map-confirm-smart-generate"
                  isDisabled={smartGenerating}
                  isLoading={smartGenerating}
                  onClick={() => void runAutoGeneratePoints()}
                  icon={<Sparkles />}
                  label={
                    smartGenerating
                      ? '视觉 AI 布点中…'
                      : smartPointsCost > 0
                        ? `确认覆盖并生成（扣 ${smartPointsCost} 积分）`
                        : '确认覆盖并生成（可撤销）'
                  }
                />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={Boolean(standardizeConfirmSheetId)}
        onOpenChange={(open) => {
          if (!open && !standardizing) setStandardizeConfirmSheetId(null)
        }}
        width={460}
      >
        <Layout
          header={
            <DialogHeader
              title={
                <span className="flex items-center gap-2">
                  <Wand2 className="size-4 text-primary" />
                  规范复刻户型图（{standardizeCost} 积分）
                </span>
              }
              subtitle="一键重绘为繁梦设计院规范建筑白底图，大幅提升 2D 与 3D 识图质量"
              onOpenChange={(open) => {
                if (!open && !standardizing) setStandardizeConfirmSheetId(null)
              }}
            />
          }
          content={
            <LayoutContent padding={5}>
              <div className="space-y-3 text-xs leading-relaxed text-muted-foreground">
                <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-foreground">
                  <p>
                    <strong className="font-medium">积分与退款保障：</strong>
                    本次将从账户扣除{' '}
                    <strong className="text-primary">{standardizeCost} 积分</strong>
                    ，预计耗时约 20 秒；若生成超时或失败，积分将自动全额退还。
                  </p>
                  <p>
                    <strong className="font-medium">锁墙复刻标准：</strong>
                    转为纯白底（#FFFFFF）、深炭灰实墙、标准门窗弧线与淡灰家具轮廓，清除水印、色偏与施工飞线，严格对齐原画布不偏移已有坐标点位。
                  </p>
                  <p>
                    <strong className="font-medium">原图永久保留：</strong>
                    复刻后可在顶部工具栏随时 <strong className="text-success">0 扣费</strong>{' '}
                    在「规范底图 / 原图」之间自由切换，后续 3D 生成自动使用当前激活底图。
                  </p>
                </div>

                {standardizing ? (
                  <div
                    data-slot="point-map-standardize-status"
                    className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-foreground"
                  >
                    <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                    <span>正在规范复刻为设计院标准白底图，通常需要约 20 秒，请勿关闭页面…</span>
                  </div>
                ) : null}

                {standardizeError ? (
                  <p
                    data-slot="point-map-standardize-error"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive"
                  >
                    {standardizeError}
                  </p>
                ) : null}
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full justify-end gap-2">
                <Button
                  variant="secondary"
                  isDisabled={standardizing}
                  onClick={() => setStandardizeConfirmSheetId(null)}
                  label="取消"
                />
                <Button
                  data-slot="point-map-confirm-standardize"
                  isDisabled={standardizing}
                  isLoading={standardizing}
                  onClick={() => void runStandardize()}
                  icon={<Wand2 />}
                  label={standardizing ? '正在复刻…' : `确认规范复刻（扣 ${standardizeCost} 积分）`}
                />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      {aiStyleOpen ? (
        <AiStyleDialog
          open={aiStyleOpen}
          onOpenChange={setAiStyleOpen}
          source={aiStyleSource}
          enabled={aiCopilot}
        />
      ) : null}
    </>
  )
}
