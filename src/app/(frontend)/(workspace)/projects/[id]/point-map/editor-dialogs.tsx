import { memo } from 'react'
import { FilePlus2, Loader2, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { AiTaskProgressCard } from '@/components/ai-task-progress'
import type { StyleTransferHandoff } from '@/lib/style-templates'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Switch } from '@astryxdesign/core/Switch'
import type { SheetObj } from '@/board/core/types'
import { pointScopeLabel, type PointScope } from '@/lib/point-scopes'
import type { ConstructionDxfResult } from '@/lib/dxf-construction-export'
import type { SmartPointAnnotationMode } from '@/lib/point-map-smart-vision-core'
import { yuan } from './editor-panels'
import { AiStyleDialog } from './ai-style-dialog'
import { ModalErrorAlert } from './auth-expired-alert'
import { CadPreviewModal } from './cad-preview-modal'
import type { Dispatch, SetStateAction } from 'react'
import type { BoardSnapshot, ProjectQuoteSummary } from './editor-model'

type Props = {
  projectId: string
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
  allowOriginalFallback?: boolean
  autoGenScope: 'all' | 'current'
  setAutoGenScope: Dispatch<SetStateAction<'all' | 'current'>>
  activeSheet: SheetObj | null
  autoGenIncludeLighting: boolean
  setAutoGenIncludeLighting: Dispatch<SetStateAction<boolean>>
  autoGenAnnotationMode: SmartPointAnnotationMode
  setAutoGenAnnotationMode: Dispatch<SetStateAction<SmartPointAnnotationMode>>
  activeSheetId: string | null
  smartPointsCost: number
  smartGenerating: boolean
  smartGenStage: string | null
  smartGenError: string | null
  smartGenAuthExpired?: boolean
  runAutoGeneratePoints: () => Promise<void>
  standardizeConfirmSheetId: string | null
  standardizing: boolean
  setStandardizeConfirmSheetId: Dispatch<SetStateAction<string | null>>
  standardizeCost: number
  standardizeError: string | null
  standardizeAuthExpired?: boolean
  runStandardize: () => Promise<void>
  onSkipStandardizeToAutoGen?: () => void
  aiStyleOpen: boolean
  setAiStyleOpen: Dispatch<SetStateAction<boolean>>
  aiStyleSource: StyleTransferHandoff | null
  aiCopilot: boolean
  cadPreview?: ConstructionDxfResult | null
  onCloseCadPreview?: () => void
  onDownloadCadDxf?: () => void
}

export const PointMapDialogs = memo(function PointMapDialogs({
  projectId,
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
  allowOriginalFallback = false,
  autoGenScope,
  setAutoGenScope,
  activeSheet,
  autoGenIncludeLighting,
  setAutoGenIncludeLighting,
  autoGenAnnotationMode,
  setAutoGenAnnotationMode,
  activeSheetId,
  smartPointsCost,
  smartGenerating,
  smartGenStage,
  smartGenError,
  smartGenAuthExpired = false,
  runAutoGeneratePoints,
  standardizeConfirmSheetId,
  standardizing,
  setStandardizeConfirmSheetId,
  standardizeCost,
  standardizeError,
  standardizeAuthExpired = false,
  runStandardize,
  onSkipStandardizeToAutoGen,
  aiStyleOpen,
  setAiStyleOpen,
  aiStyleSource,
  aiCopilot,
  cadPreview = null,
  onCloseCadPreview,
  onDownloadCadDxf,
}: Props) {
  return (
    <>
      <Dialog isOpen={!!renaming} onOpenChange={(o) => !o && setRenaming(null)} width={384}>
        <Layout
          header={
            <DialogHeader
              title="重命名图纸"
              subtitle="显示在楼层菜单与导出图纸中"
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
              subtitle={`将同时删除图纸上的 ${
                snap.points.filter((p) => p.sheetId === confirmDelete).length
              } 个点位（Ctrl/⌘ + Z 可撤销）`}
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
              subtitle={`所画线段长 ${
                calib ? Math.round(calib.units) : 0
              } 单位，输入实际米数以按真实比例显示灯具`}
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
              subtitle="AI 识别户型房间与门窗排布点位，将覆盖当前点位（可撤销）"
              onOpenChange={(open) => {
                if (!open && !smartGenerating) setAutoGenOpen(false)
              }}
            />
          }
          content={
            <LayoutContent padding={5}>
              <div className="space-y-3 text-xs">
                <AiTaskProgressCard
                  task="smart-points"
                  active={smartGenerating}
                  dataSlot="point-map-smart-gen-status"
                  detailNote={smartGenStage}
                  className="rounded-lg px-3 py-2.5"
                />

                {allowOriginalFallback ? (
                  <div
                    data-slot="point-map-original-fallback-notice"
                    className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-foreground"
                  >
                    直接基于原图布点（原图保留，可随时补充规范复刻）
                  </div>
                ) : null}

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

                <div
                  role="radiogroup"
                  aria-label="原图现有点位处理方式"
                  data-slot="point-map-annotation-mode-group"
                  className="space-y-1.5"
                >
                  <span className="font-medium text-muted-foreground">原图现有点位处理方式</span>
                  <div className="grid gap-2">
                    {(
                      [
                        {
                          value: 'preserve_and_supplement' as const,
                          title: '保留原图点位 + 智能补全缺失设备（推荐）',
                          desc: '保留原图点位，并补齐缺失的智能设备',
                        },
                        {
                          value: 'preserve_only' as const,
                          title: '仅还原原图点位（不额外新增设备）',
                          desc: '纯还原原图点位；无标注时按户型智能布点',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = autoGenAnnotationMode === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-annotation-mode={opt.value}
                          disabled={smartGenerating}
                          onClick={() => setAutoGenAnnotationMode(opt.value)}
                          className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border bg-muted/20 text-foreground hover:bg-muted/40'
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          <div className="flex items-center gap-2 font-medium">
                            <span
                              aria-hidden="true"
                              className={`inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border ${
                                active ? 'border-primary bg-primary' : 'border-muted-foreground/50'
                              }`}
                            >
                              {active ? (
                                <span className="size-1.5 rounded-full bg-primary-foreground" />
                              ) : null}
                            </span>
                            <span>{opt.title}</span>
                          </div>
                          <p className="mt-1 pl-5.5 text-[11px] leading-relaxed text-muted-foreground">
                            {opt.desc}
                          </p>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2.5">
                  <div className="space-y-0.5 pr-3">
                    <div className="font-medium text-foreground">同时生成照明灯具点位</div>
                    <div className="text-xs text-muted-foreground">
                      开启含吸顶灯、筒射灯与灯带；关闭仅含开关与传感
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

                <div className="space-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-muted-foreground">
                  <p className="text-foreground">
                    {smartPointsCost > 0 ? (
                      <>
                        消耗 <strong className="text-primary">{smartPointsCost} 积分</strong> ·
                        失败自动全额退还
                      </>
                    ) : (
                      <>限时免费（0 积分）</>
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
                        {targetAreas > 0 ? `按已有 ${targetAreas} 个区域布点` : '自动识别划分房间'}
                        {targetPts > 0 ? `，覆盖现有 ${targetPts} 个点位（可撤销）` : ''}
                      </p>
                    )
                  })()}
                </div>

                {smartGenError ? (
                  <ModalErrorAlert
                    dataSlot="point-map-smart-gen-error"
                    message={smartGenError}
                    requiresRelogin={smartGenAuthExpired}
                    fallbackPath={`/projects/${projectId}/point-map`}
                  />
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
                  onClick={() => void runAutoGeneratePoints()}
                  icon={smartGenerating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={(() => {
                    if (smartGenerating) return '视觉 AI 布点中…'
                    const targetPts =
                      autoGenScope === 'current' && activeSheetId
                        ? snap.points.filter((p) => p.sheetId === activeSheetId).length
                        : snap.points.length
                    if (targetPts > 0) {
                      return smartPointsCost > 0
                        ? `确认覆盖并生成（扣 ${smartPointsCost} 积分）`
                        : '确认覆盖并生成（可撤销）'
                    }
                    return smartPointsCost > 0
                      ? `开始生成（扣 ${smartPointsCost} 积分）`
                      : '开始生成（可撤销）'
                  })()}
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
                  规范复刻户型图（
                  {standardizeCost <= 0 ? '首单免费 · 0 积分' : `${standardizeCost} 积分`}）
                </span>
              }
              subtitle="重绘标准建筑白底图，原图永久保留"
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
                    {standardizeCost <= 0 ? (
                      <>
                        <strong className="text-primary">首单免费（0 积分）</strong>（第 2 次起 2
                        积分）· 失败不扣次数 · 约 60–120 秒（小户型约 45–120 秒）
                      </>
                    ) : (
                      <>
                        消耗 <strong className="text-primary">{standardizeCost} 积分</strong> ·
                        失败自动全额退还 · 约 60–120 秒（小户型约 45–120 秒）
                      </>
                    )}
                  </p>
                  <p
                    data-slot="point-map-standardize-steps-preview"
                    className="text-muted-foreground"
                  >
                    识别墙体门窗 → 重绘矢量底图 → 校对空间标注 · 原图保留可随时{' '}
                    <strong className="text-success">0 扣费</strong> 切换
                  </p>
                </div>

                <AiTaskProgressCard
                  task="standardize"
                  active={standardizing}
                  dataSlot="point-map-standardize-status"
                  detailNote="约 60–120 秒 · 识别墙体门窗 → 重绘矢量底图 → 校对空间标注 · 失败全额退还"
                  className="rounded-lg px-3 py-2.5"
                />

                {standardizeError ? (
                  <div className="space-y-2.5">
                    <ModalErrorAlert
                      dataSlot="point-map-standardize-error"
                      message={standardizeError}
                      requiresRelogin={standardizeAuthExpired}
                      fallbackPath={`/projects/${projectId}/point-map`}
                    />
                    {onSkipStandardizeToAutoGen && !standardizeAuthExpired ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-foreground">
                        <span>服务波动？也可直接基于原图布点：</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          data-slot="point-map-skip-standardize-fallback"
                          isDisabled={standardizing}
                          onClick={onSkipStandardizeToAutoGen}
                          label="跳过规范复刻，直接基于原图继续"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                {onSkipStandardizeToAutoGen && !(standardizeError && !standardizeAuthExpired) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    data-slot="point-map-footer-skip-standardize"
                    isDisabled={standardizing}
                    onClick={onSkipStandardizeToAutoGen}
                    label="跳过规范复刻，直接基于原图继续"
                  />
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    isDisabled={standardizing}
                    onClick={() => setStandardizeConfirmSheetId(null)}
                    label="取消"
                  />
                  <Button
                    data-slot="point-map-confirm-standardize"
                    isDisabled={standardizing}
                    onClick={() => void runStandardize()}
                    icon={standardizing ? <Loader2 className="animate-spin" /> : <Wand2 />}
                    label={
                      standardizing
                        ? '正在复刻…'
                        : standardizeCost <= 0
                          ? '确认规范复刻（首单免费 · 0 积分）'
                          : `确认规范复刻（扣 ${standardizeCost} 积分）`
                    }
                  />
                </div>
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

      {onCloseCadPreview && onDownloadCadDxf ? (
        <CadPreviewModal
          result={cadPreview}
          onClose={onCloseCadPreview}
          onDownload={onDownloadCadDxf}
        />
      ) : null}
    </>
  )
})
