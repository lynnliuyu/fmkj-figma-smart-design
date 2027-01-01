'use client'

import { memo } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  Crosshair,
  FileDown,
  FileText,
  Lock,
  MapPinned,
  Plus,
  Printer,
  Save,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card as AstryxCard } from '@astryxdesign/core/Card'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { Field } from '@astryxdesign/core/Field'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Link } from '@astryxdesign/core/Link'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Selector } from '@astryxdesign/core/Selector'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { GuardedLink } from '@/components/guarded-link'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import { WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { PlanFigure } from '@/components/plan-figure'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { ProductThumb } from '@/components/product-thumb'
import { contractStatusLabel } from '@/lib/contracts'
import type { QuoteFloorView } from './quote-plan-helpers'
import { isPositiveQuotePrice, PENDING_QUOTE_PRICE, QUOTE_STATUSES, yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'
import {
  EditableNumber,
  INLINE_NUM,
  OriginPriceHint,
  QuoteItemName,
  type QuoteCatalogIndex,
  type QuoteEditorLine as Line,
} from './quote-items-table'
import { RoomIconBadge } from './room-badge'

const formatYuanCompact = (n: number) => yuan(n).replace(/\.00$/, '')

export type QuoteFee = { key: string; name: string; amount: number }
export type QuoteViewMode = 'edit' | 'document'

export type QuoteSummaryMeta = {
  totals: { productTotal: number; feeTotal: number; total: number }
  discount: number
  totalLabel: string
  totalDisplay: string
  emptyDraft: boolean
  allItemsPending?: boolean
  pendingCount?: number
}

const CARD_SHELL_CLASS =
  'border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border'
const TOOLBAR_BTN_CLASS = 'h-8 border-border bg-background text-xs font-medium shadow-2xs'
const QUOTE_STATUS_OPTIONS = QUOTE_STATUSES.map((s) => ({ value: s.value, label: s.label }))

/** 顶部标题操作行、锁定提示、报价概览 KPI 条、合同与待匹配点位提示条 */
export const QuoteOverviewCard = memo(function QuoteOverviewCard({
  quote,
  itemCount,
  totalQuantity,
  summary,
  statusFlags,
  viewMode,
  exportingPdf = false,
  lockReason,
  contract,
  projectId,
  projectQuotes,
  ownerShareToken,
  copiedOwnerShare,
  pendingPoints,
  actions,
}: {
  quote: { id: string; title: string; status: string }
  itemCount: number
  totalQuantity: number
  summary: QuoteSummaryMeta
  statusFlags: { dirty: boolean; saving: boolean; syncing: boolean; readOnly: boolean }
  viewMode: QuoteViewMode
  exportingPdf?: boolean
  lockReason: string | null
  contract: { number: string; status: string; usesThisQuote: boolean } | null
  projectId: string
  projectQuotes: { id: string; title: string; total: number }[]
  ownerShareToken: string | null
  copiedOwnerShare: boolean
  pendingPoints: number
  actions: {
    onTitleChange: (title: string) => void
    onStatusChange: (status: string) => void
    onSelectQuote: (id: string) => void
    onViewModeChange: (mode: QuoteViewMode) => void
    onPrint: () => void
    onDocPrint: () => void
    onDocExportPdf: () => void
    onCopyOwnerShare: () => void
    onSwitchToPointMap: () => void
    onSave: () => void
  }
}) {
  const { id: quoteId, title, status } = quote
  const {
    totals,
    discount,
    totalLabel,
    totalDisplay,
    emptyDraft,
    allItemsPending = false,
  } = summary
  const { dirty, saving, syncing, readOnly } = statusFlags
  const {
    onTitleChange,
    onStatusChange,
    onSelectQuote,
    onViewModeChange,
    onPrint,
    onDocPrint,
    onDocExportPdf,
    onCopyOwnerShare,
    onSwitchToPointMap,
    onSave,
  } = actions
  const isDocView = viewMode === 'document'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            as={GuardedLink}
            href={`/projects/${projectId}/quotes`}
            variant="ghost"
            size="sm"
            className="-ml-2 h-8 text-xs font-medium text-muted-foreground hover:text-foreground"
            icon={<ChevronLeft />}
            label="全部报价"
          />
          <h2 className={cn(WORKBENCH_SECTION_HEADING_CLASS, 'truncate')}>报价</h2>
          {projectQuotes.length > 1 ? (
            <DropdownMenu
              alignment="start"
              menuWidth="16rem"
              renderTrigger={(props) => (
                <Button
                  {...props}
                  type="button"
                  variant="secondary"
                  size="sm"
                  className={cn(TOOLBAR_BTN_CLASS, 'text-fg-secondary')}
                  aria-label="切换到项目里的其他报价"
                  icon={<ChevronDown />}
                  label={`切换报价（${projectQuotes.length}）`}
                />
              )}
              items={projectQuotes.map((q) => ({
                id: q.id,
                label: (
                  <span
                    className={cn(
                      'flex-1 truncate',
                      q.id === quoteId && 'font-semibold text-[#0051A8] dark:text-[#66B0FF]',
                    )}
                  >
                    {q.title}
                  </span>
                ),
                endContent: (
                  <span className="ml-3 text-xs text-muted-foreground tabular-nums">
                    {yuan(q.total)}
                  </span>
                ),
                onClick: () => {
                  if (q.id !== quoteId) onSelectQuote(q.id)
                },
              }))}
            />
          ) : null}
          <SegmentedControl
            label="切换报价视图"
            size="sm"
            layout="hug"
            value={viewMode}
            onChange={(v) => onViewModeChange(v as QuoteViewMode)}
            data-slot="quote-view-mode-switch"
          >
            <SegmentedControlItem
              value="edit"
              label="编辑视图"
              icon={<SlidersHorizontal className="size-3.5" />}
            />
            <SegmentedControlItem
              value="document"
              label="报价单视图"
              icon={<FileText className="size-3.5" />}
            />
          </SegmentedControl>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {readOnly ? (
            <Badge variant="neutral" label={'只读'} />
          ) : dirty ? (
            <Badge
              variant="neutral"
              className="border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              label={'未保存修改'}
            />
          ) : null}
          {isDocView ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-slot="quote-doc-print-button"
                className={TOOLBAR_BTN_CLASS}
                isDisabled={exportingPdf}
                onClick={onDocPrint}
                icon={<Printer />}
                label="打印"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-slot="quote-doc-export-pdf-button"
                className="h-8 text-xs font-medium shadow-xs"
                isDisabled={exportingPdf}
                isLoading={exportingPdf}
                onClick={onDocExportPdf}
                icon={<FileDown />}
                label={exportingPdf ? '生成中…' : '导出 PDF'}
              />
              {ownerShareToken ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-slot="quote-owner-share-button"
                  className={TOOLBAR_BTN_CLASS}
                  tooltip="复制只读分享链接"
                  onClick={onCopyOwnerShare}
                  icon={copiedOwnerShare ? <Check className="text-success" /> : <Share2 />}
                  label={copiedOwnerShare ? '已复制分享链接' : '分享'}
                />
              ) : null}
              {!readOnly && dirty ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className={TOOLBAR_BTN_CLASS}
                  isDisabled={saving}
                  isLoading={saving}
                  onClick={onSave}
                  icon={<Save />}
                  label="保存报价"
                />
              ) : null}
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                data-slot="quote-print-button"
                className={TOOLBAR_BTN_CLASS}
                isDisabled={saving || syncing}
                onClick={onPrint}
                icon={<Printer />}
                label="打印 / 导出 PDF"
              />
              {ownerShareToken ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-slot="quote-owner-share-button"
                  className={TOOLBAR_BTN_CLASS}
                  tooltip="复制只读分享链接"
                  onClick={onCopyOwnerShare}
                  icon={copiedOwnerShare ? <Check className="text-success" /> : <Share2 />}
                  label={copiedOwnerShare ? '已复制分享链接' : '分享'}
                />
              ) : null}
              <ExpertReviewEntry
                projectId={projectId}
                projectName={quote.title}
                shareToken={ownerShareToken}
                shareEnabled={Boolean(ownerShareToken)}
                editable={!readOnly}
                variant="button"
                className={TOOLBAR_BTN_CLASS}
              />
              {!readOnly ? (
                <InstallOrderEntry
                  projectId={projectId}
                  variant="button"
                  className={TOOLBAR_BTN_CLASS}
                />
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                className={TOOLBAR_BTN_CLASS}
                isDisabled={saving || syncing}
                onClick={onSwitchToPointMap}
                icon={<MapPinned />}
                label="调整点位图"
              />
              {readOnly ? null : (
                <Button
                  variant="primary"
                  size="sm"
                  className="h-8 text-xs font-medium shadow-xs"
                  isDisabled={saving}
                  isLoading={saving}
                  onClick={onSave}
                  icon={<Save />}
                  label="保存报价"
                />
              )}
            </>
          )}
        </div>
      </div>
      {lockReason ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border bg-muted/50 px-4 py-3 text-sm print:hidden"
        >
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>{lockReason}</span>
        </div>
      ) : null}

      {isDocView ? null : (
        <div className="overflow-hidden rounded-2xl border-0 bg-card shadow-xs ring-1 ring-border">
          <div className="grid gap-4 border-b border-border/60 p-5 sm:p-6 md:grid-cols-[1fr_11rem]">
            <Field label="报价方案名称" inputID="title">
              <TextInput
                label={'title'}
                isLabelHidden
                id="title"
                value={title}
                isDisabled={readOnly}
                onChange={onTitleChange}
                controlClassName="h-9 rounded-[10px] border-border bg-subtle/60 text-base font-semibold text-foreground focus-visible:bg-background"
              />
            </Field>
            <Field label="报价状态" inputID="status">
              <Selector
                id="status"
                label="报价状态"
                isLabelHidden
                size="sm"
                width="100%"
                value={status}
                options={QUOTE_STATUS_OPTIONS}
                isDisabled={readOnly}
                onChange={onStatusChange}
                controlClassName="h-9 rounded-[10px] border-border bg-subtle/60 text-xs font-medium"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 divide-x divide-y divide-border/60 bg-subtle/40 sm:grid-cols-4 sm:divide-y-0">
            <div className="px-4 py-3 sm:px-5">
              <div className="text-xs font-medium text-muted-foreground">设备总件数</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-lg font-semibold text-foreground tabular-nums">
                  {totalQuantity}
                </span>
                <span className="text-xs text-muted-foreground">件 · {itemCount} 项型号</span>
              </div>
            </div>
            <div className="px-4 py-3 sm:px-5">
              <div className="text-xs font-medium text-muted-foreground">设备产品小计</div>
              <div
                data-slot="quote-overview-product-total"
                className="mt-1 text-lg font-semibold text-foreground tabular-nums"
              >
                {emptyDraft
                  ? '—'
                  : allItemsPending
                    ? PENDING_QUOTE_PRICE
                    : yuan(totals.productTotal)}
              </div>
            </div>
            <div className="px-4 py-3 sm:px-5">
              <div className="text-xs font-medium text-muted-foreground">附加费与优惠</div>
              <div className="mt-1 flex items-baseline gap-2 text-sm font-medium tabular-nums">
                {emptyDraft ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <>
                    <span className="text-fg-secondary">+{yuan(totals.feeTotal)}</span>
                    {discount > 0 ? <span className="text-success">-{yuan(discount)}</span> : null}
                  </>
                )}
              </div>
            </div>
            <div className="bg-subtle px-4 py-3 sm:px-5">
              <div className="text-xs font-medium text-muted-foreground">{totalLabel}</div>
              <div
                data-slot="quote-summary-total"
                className="mt-0.5 text-xl font-semibold tracking-tight text-foreground tabular-nums"
              >
                {totalDisplay}
              </div>
            </div>
          </div>
        </div>
      )}

      {!isDocView && pendingPoints ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-warning" />
            <span>点位图中有 {pendingPoints} 个点位尚未匹配型号，未计入本报价</span>
          </span>
          <Link type="inherit" hasUnderline onClick={onSwitchToPointMap}>
            去点位图查看
          </Link>
        </div>
      ) : null}
    </>
  )
})

/** 按楼层 / 房间展示的点位明细与图纸视图（独立 memo 边界，编辑备注/标题/筛选时不重渲染） */
export const QuoteFloorsView = memo(function QuoteFloorsView({
  floorGroups,
  hasProject,
  readOnly,
  catalog,
  onSwitchToPointMap,
  onSwapLine,
  onUpdateLine,
}: {
  floorGroups: QuoteFloorView[]
  hasProject: boolean
  readOnly: boolean
  catalog: QuoteCatalogIndex
  onSwitchToPointMap: (opts?: { sheet?: string; area?: string; point?: string }) => void
  onSwapLine: (key: string) => void
  onUpdateLine: (key: string, patch: Partial<Line>) => void
}) {
  const {
    manualPriceIds,
    pendingCatalogIds,
    jdLinkedIds,
    taobaoUrlIds,
    taobaoTpwdIds,
    catalogPriceOf,
  } = catalog
  return (
    <div className="divide-y" data-slot="quote-floors-view">
      {floorGroups.map((floor) => (
        <div key={floor.sheetId} className="space-y-4 p-4 md:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="text-base font-semibold">{floor.floorName}</h3>
              <span className="text-xs text-muted-foreground">
                {floor.sheetName && floor.sheetName !== floor.floorName
                  ? `${floor.sheetName} · `
                  : ''}
                {floor.rooms.length} 个区域 · {floor.pointCount} 个点位
              </span>
            </div>
            <div className="text-sm font-semibold tabular-nums">
              楼层小计 {formatYuanCompact(floor.subtotal)}
            </div>
          </div>
          {floor.sheetUrl ? (
            <div
              data-slot="quote-floor-plan"
              className="overflow-hidden rounded-xl border border-border bg-white"
            >
              <PlanFigure
                sheetUrl={floor.sheetUrl}
                sheetWidth={floor.sheetWidth}
                sheetHeight={floor.sheetHeight}
                mmPerUnit={floor.mmPerUnit}
                points={floor.planPoints}
                areas={floor.planAreas}
                mode="product"
                dim={0.72}
                className="w-full"
              />
            </div>
          ) : null}
          {/* 瀑布流两列：房间卡片高度差别大，网格会留下大块空白 */}
          <div className="gap-3.5 md:columns-2">
            {floor.rooms.map((room) => {
              const showDistinctType =
                Boolean(room.typeLabel) &&
                room.typeLabel !== room.name &&
                room.typeLabel !== '未分区'
              return (
                <div
                  key={room.id}
                  data-slot="quote-room-card"
                  className="mb-3.5 flex break-inside-avoid flex-col rounded-2xl border border-border/80 bg-background p-4 shadow-2xs"
                >
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <RoomIconBadge name={room.name} typeLabel={room.typeLabel} />
                      <div className="flex min-w-0 flex-wrap items-baseline gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {room.name}
                        </span>
                        {showDistinctType ? (
                          <span className="text-xs text-muted-foreground">{room.typeLabel}</span>
                        ) : null}
                        <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                          {room.pointCount} 处
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-sm font-semibold tabular-nums text-foreground">
                        {formatYuanCompact(room.subtotal)}
                      </span>
                      {hasProject && room.typeLabel !== '未分区' ? (
                        <IconButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-slot="quote-room-locate-btn"
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => onSwitchToPointMap({ area: room.name })}
                          icon={<Crosshair className="size-3.5" />}
                          tooltip="定位房间"
                          label="定位房间"
                        />
                      ) : null}
                    </div>
                  </div>
                  <div className="divide-y divide-border/55">
                    {room.lines.map((line) => (
                      <div
                        key={`${room.id}-${line.deviceType}-${line.productId}`}
                        data-slot="quote-room-device-row"
                        className="flex flex-col gap-2 py-3 first:pt-0.5 last:pb-0.5 sm:flex-row sm:items-center sm:gap-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <ProductThumb
                            src={line.image}
                            alt={line.name}
                            size={96}
                            loading="lazy"
                            className="size-10 shrink-0 rounded-lg ring-1 ring-border/60"
                          />
                          <div className="min-w-0 flex-1">
                            <QuoteItemName
                              item={line}
                              className="text-[13.5px] leading-snug font-medium text-foreground"
                            />
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                              <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                {line.typeName}
                              </span>
                              {line.codes.length ? (
                                <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground">
                                  {line.codes.map((code, idx) => (
                                    <span key={code}>
                                      {hasProject ? (
                                        <Link
                                          type="inherit"
                                          hasUnderline
                                          tooltip={`在点位图中定位并选中 ${code}`}
                                          onClick={() => onSwitchToPointMap({ point: code })}
                                        >
                                          {code}
                                        </Link>
                                      ) : (
                                        code
                                      )}
                                      {idx < line.codes.length - 1 ? '·' : ''}
                                    </span>
                                  ))}
                                </span>
                              ) : null}
                              {!readOnly && line.lineKey ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-auto p-0 text-[11px] text-muted-foreground no-underline hover:text-primary hover:no-underline"
                                  onClick={() => onSwapLine(line.lineKey!)}
                                  icon={<ArrowLeftRight className="size-3" />}
                                  label="换型号"
                                />
                              ) : null}
                              {line.productId ? (
                                <ProductBuyLinks
                                  productId={line.productId}
                                  productName={line.name}
                                  hasJd={jdLinkedIds.has(line.productId)}
                                  hasTaobaoUrl={taobaoUrlIds.has(line.productId)}
                                  hasTaobaoTpwd={taobaoTpwdIds.has(line.productId)}
                                  size="xs"
                                />
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pl-[calc(var(--spacing)*10+var(--spacing)*2.5)] text-xs tabular-nums sm:shrink-0 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5 sm:pl-0 sm:text-right">
                          <div className="text-sm font-semibold text-foreground sm:order-1">
                            {formatYuanCompact(line.subtotal)}
                          </div>
                          <div className="flex items-center gap-0.5 text-[11.5px] text-muted-foreground sm:order-2 sm:justify-end">
                            <span>¥</span>
                            <EditableNumber
                              value={line.price}
                              disabled={readOnly || !line.lineKey}
                              label={`${room.name} ${line.name} 单价`}
                              manualPrice={Boolean(
                                line.productId && manualPriceIds.has(line.productId),
                              )}
                              className={cn(
                                'h-5.5 w-16 px-0.5 text-center text-[11.5px]',
                                INLINE_NUM,
                              )}
                              onChange={(n) =>
                                line.lineKey && onUpdateLine(line.lineKey, { price: n })
                              }
                              onBlurValue={(n) => {
                                if (
                                  line.lineKey &&
                                  line.productId &&
                                  pendingCatalogIds.has(line.productId) &&
                                  !isPositiveQuotePrice(n)
                                ) {
                                  onUpdateLine(line.lineKey, { price: 0, pendingPrice: true })
                                }
                              }}
                            />
                            <span className="whitespace-nowrap">
                              ×{line.quantity}
                              {line.unit || '个'}
                            </span>
                          </div>
                          {line.lineKey ? (
                            <OriginPriceHint
                              originPrice={catalogPriceOf(line.productId)}
                              currentPrice={line.price}
                              readOnly={readOnly}
                              onRestore={(price) => onUpdateLine(line.lineKey!, { price })}
                              className="mt-0.5 w-full sm:order-3 sm:w-auto"
                            />
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
})

/** 附加费用、结算汇总与报价备注底部卡片区 */
export const QuoteSettlementPanels = memo(function QuoteSettlementPanels({
  fees,
  notes,
  summary,
  readOnly,
  onAddFee,
  onUpdateFee,
  onDeleteFee,
  onDiscountChange,
  onNotesChange,
  onRoundDownTotal,
}: {
  fees: QuoteFee[]
  notes: string
  summary: QuoteSummaryMeta
  readOnly: boolean
  onAddFee: (name?: string, amount?: number) => void
  onUpdateFee: (key: string, patch: Partial<QuoteFee>) => void
  onDeleteFee: (key: string) => void
  onDiscountChange: (discount: number) => void
  onNotesChange: (notes: string) => void
  onRoundDownTotal: (unit: 100 | 1000) => void
}) {
  const {
    totals,
    discount,
    totalLabel,
    totalDisplay,
    emptyDraft,
    allItemsPending = false,
    pendingCount = 0,
  } = summary
  const gross = totals.productTotal + totals.feeTotal

  return (
    <>
      <div className="grid items-start gap-5 md:grid-cols-2">
        <AstryxCard padding={0} className={CARD_SHELL_CLASS}>
          <div className="flex flex-row items-center justify-between gap-1.5 px-5 pt-5 pb-1.5">
            <div className="font-heading text-base font-semibold tracking-tight">附加费用</div>
            {readOnly ? null : (
              <Button
                variant="secondary"
                size="sm"
                data-slot="quote-add-fee-button"
                onClick={() => onAddFee()}
                icon={<Plus />}
                label="添加费用"
              />
            )}
          </div>
          <div className="space-y-2.5 px-5 pt-1.5 pb-5">
            {fees.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                点击「+ 添加费用」默认填入安装调试费，如需改名可直接删除填写
              </p>
            ) : null}
            {fees.map((f) => (
              <div key={f.key} className="flex items-center gap-2">
                <TextInput
                  label={'费用名称'}
                  isLabelHidden
                  value={f.name}
                  placeholder="费用名称"
                  aria-label="费用名称"
                  hasClear={!readOnly}
                  controlClassName="h-8"
                  isDisabled={readOnly}
                  onChange={(v) => onUpdateFee(f.key, { name: v })}
                />
                <EditableNumber
                  value={f.amount}
                  onChange={(n) => onUpdateFee(f.key, { amount: n })}
                  label={`${f.name || '费用'} 金额`}
                  disabled={readOnly}
                  className="h-8 w-28"
                />
                {readOnly ? null : (
                  <IconButton
                    variant="ghost"
                    aria-label="删除费用"
                    onClick={() => onDeleteFee(f.key)}
                    label="删除费用"
                    icon={<Trash2 />}
                    size="sm"
                  />
                )}
              </div>
            ))}
          </div>
        </AstryxCard>

        <AstryxCard padding={0} className={CARD_SHELL_CLASS}>
          <div className="flex flex-row items-center justify-between gap-1.5 px-5 pt-5 pb-1.5">
            <div className="font-heading text-base font-semibold tracking-tight">结算汇总</div>
            {!readOnly && gross > 100 ? (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onRoundDownTotal(100)}
                  className="h-6 px-2 text-xs text-[#0051A8] hover:bg-primary/10 hover:text-[#004A99] dark:text-[#66B0FF] dark:hover:text-[#99CCFF]"
                  tooltip="自动计算优惠金额，使报价总额抹去零头至整百"
                  icon={<Sparkles />}
                  label="抹零至百位"
                />
                {gross > 1000 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onRoundDownTotal(1000)}
                    className="h-6 px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    tooltip="自动计算优惠金额，使报价总额抹去零头至整千"
                    label="抹零至千位"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="space-y-2 px-5 pt-1.5 pb-5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">产品小计</span>
              <span data-slot="quote-settlement-product-total" className="tabular-nums">
                {emptyDraft
                  ? '—'
                  : allItemsPending
                    ? PENDING_QUOTE_PRICE
                    : yuan(totals.productTotal)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">附加费用</span>
              <span className="tabular-nums">{emptyDraft ? '—' : yuan(totals.feeTotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">优惠</span>
              <EditableNumber
                value={discount}
                onChange={onDiscountChange}
                label="优惠金额"
                disabled={readOnly}
                className="h-8 w-28"
              />
            </div>
            <div className="flex items-baseline justify-between border-t pt-3">
              <span className="font-medium">{totalLabel}</span>
              <span data-slot="quote-settlement-total" className="text-2xl font-bold tabular-nums">
                {totalDisplay}
              </span>
            </div>
            {pendingCount > 0 ? (
              <p
                data-slot="quote-settlement-pending-note"
                className="text-right text-xs text-muted-foreground"
              >
                含 {pendingCount} 项{PENDING_QUOTE_PRICE}设备，未计入已定价合计
              </p>
            ) : null}
          </div>
        </AstryxCard>
      </div>

      <AstryxCard padding={0} className={CARD_SHELL_CLASS}>
        <div className="px-5 pt-4 pb-5">
          <Field label="报价备注" inputID="notes">
            <TextArea
              id="notes"
              label="报价备注"
              isLabelHidden
              rows={3}
              value={notes}
              isDisabled={readOnly}
              placeholder="例如：报价有效期 30 天；含一年免费上门维护"
              onChange={onNotesChange}
            />
          </Field>
        </div>
      </AstryxCard>
    </>
  )
})
