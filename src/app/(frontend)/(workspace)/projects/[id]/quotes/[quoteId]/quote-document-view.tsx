/* eslint-disable @next/next/no-img-element -- 纸面报价单需原地导出 PDF/打印，同源普通 <img> 保证完整内嵌 */
'use client'

import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { FileText, ImageIcon, Layers, LayoutGrid } from 'lucide-react'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'
import { useDesktopBridge } from '@/components/desktop-chrome'
import { DeviceSymbol } from '@/components/device-symbol'
import {
  PdfExportResultDialog,
  savePdfBlobWithPicker,
  uploadExportedPdf,
  type PdfExportResultState,
} from '@/components/pdf-export-dialog'
import { exportPagesAsPdfBundle, waitForPageAssets } from '@/lib/export-pdf'
import { PENDING_QUOTE_PRICE, yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'
import {
  buildQuoteDocumentPendingRows,
  buildQuoteDocumentRoomGroups,
  buildQuoteDocumentSystemGroups,
  formatQuoteDocQtyNumber,
  formatQuoteDocumentDate,
  type QuoteDocumentGroup,
  type QuoteDocumentGroupMode,
  type QuoteDocumentRow,
} from './quote-document-helpers'
import type { ProductOption, QuoteEditorLine } from './quote-items-table'
import type { QuoteFloorView } from './quote-plan-helpers'
import type { QuoteFee, QuoteSummaryMeta } from './quote-sections'

const formatSeq = (n: number) => String(n).padStart(2, '0')
const formatQty = (qty: number, unit: string) =>
  `${formatQuoteDocQtyNumber(qty)} ${unit.trim() || '个'}`

/** 纸面报价单原地打印与 PDF 导出控制器（桌面端优先原生矢量 PDF，网页端走 exportPagesAsPdfBundle + 结果弹窗） */
export function useQuoteDocumentExport(exportName: string) {
  const paperRef = useRef<HTMLDivElement | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState<PdfExportResultState | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const desktopBridge = useDesktopBridge()
  const showToast = useToast()

  const exportWebPdf = useCallback(async () => {
    setExporting(true)
    try {
      const target =
        paperRef.current ?? document.querySelector<HTMLElement>('[data-quote-document-paper]')
      if (!target) {
        showToast({ body: '未找到可导出的报价单页面', type: 'error' })
        return
      }
      const bundle = await exportPagesAsPdfBundle([target], exportName)
      const fullFileName = `${exportName}.pdf`
      const { downloadUrl, previewUrl } = await uploadExportedPdf(bundle.blob, fullFileName)
      setCopiedLink(false)
      setExportResult({
        kind: 'pdf',
        fileName: fullFileName,
        pageCount: bundle.pageCount,
        sizeKb: Math.max(1, Math.round(bundle.blob.size / 1024)),
        blob: bundle.blob,
        downloadUrl,
        previewUrl,
        previewImages: bundle.previewDataUrls,
      })
      showToast({ body: `已生成报价单 PDF（共 ${bundle.pageCount} 页）` })
    } catch {
      showToast({ body: 'PDF 导出失败，请稍后重试', type: 'error' })
    } finally {
      setExporting(false)
    }
  }, [exportName, showToast])

  const handleExportPdf = useCallback(async () => {
    if (desktopBridge?.printToPdf) {
      setExporting(true)
      try {
        await waitForPageAssets()
        const res = await desktopBridge.printToPdf({
          fileName: `${exportName}.pdf`,
          landscape: false,
          printBackground: true,
        })
        if (res?.canceled) return
        if (res?.ok) {
          showToast({ body: '已保存原生矢量报价单 PDF' })
          return
        }
        showToast({ body: res?.error || '矢量 PDF 保存失败，请重试', type: 'error' })
      } catch {
        showToast({ body: '矢量 PDF 保存失败，请重试', type: 'error' })
      } finally {
        setExporting(false)
      }
      return
    }
    await exportWebPdf()
  }, [desktopBridge, exportName, exportWebPdf, showToast])

  const handlePrint = useCallback(() => {
    window.setTimeout(() => window.print(), 0)
  }, [])

  const handleSaveWithPicker = useCallback(async () => {
    if (!exportResult?.blob) return
    await savePdfBlobWithPicker(exportResult, () => showToast({ body: '已保存到您选择的文件夹' }))
  }, [exportResult, showToast])

  const handleCopyLink = useCallback(async () => {
    if (!exportResult?.downloadUrl) return
    try {
      await navigator.clipboard.writeText(exportResult.downloadUrl)
      setCopiedLink(true)
      showToast({ body: '已复制 PDF 下载链接，可直接发到微信打开保存' })
    } catch {
      showToast({ body: '复制失败，请手动复制链接', type: 'error' })
    }
  }, [exportResult, showToast])

  const closeDialog = useCallback(() => setExportResult(null), [])

  return {
    paperRef,
    exporting,
    handlePrint,
    handleExportPdf,
    dialogProps: {
      result: exportResult,
      copied: copiedLink,
      onClose: closeDialog,
      onSaveWithPicker: () => void handleSaveWithPicker(),
      onCopyLink: () => void handleCopyLink(),
    },
  }
}

/** 纸面明细行 32×32 浅灰底圆角产品实图缩略图（无图回退清晰设备符号） */
function DocProductThumb({
  imageUrl,
  deviceType,
  alt,
}: {
  imageUrl: string | null
  deviceType: string | null
  alt: string
}) {
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-neutral-100/90 p-0.5 ring-1 ring-neutral-200/80">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={alt}
          loading="eager"
          decoding="sync"
          className="size-full rounded-[4px] bg-white object-contain"
        />
      ) : deviceType ? (
        <span className="size-5">
          <DeviceSymbol type={deviceType} />
        </span>
      ) : (
        <ImageIcon className="size-4 text-neutral-400" />
      )}
    </span>
  )
}

function DocumentGroupDesktopSection({
  group,
  locationHeader,
}: {
  group: QuoteDocumentGroup
  locationHeader: string
}) {
  return (
    <div data-slot="quote-doc-group" data-group-key={group.key}>
      <div
        data-pdf-keep-next
        className="flex break-after-avoid items-center justify-between border-y border-neutral-200/90 bg-neutral-50/95 px-3 py-2"
      >
        <div className="flex min-w-0 items-center gap-2">
          {group.accentColor ? (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: group.accentColor }}
            />
          ) : null}
          <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-neutral-900">
            {group.title}
          </span>
          {group.badge ? (
            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-500 ring-1 ring-neutral-200/80 tabular-nums">
              {group.badge}
            </span>
          ) : null}
        </div>
        <div className="shrink-0 text-[12px] font-semibold text-neutral-700 tabular-nums">
          小计 {yuan(group.subtotal)}
        </div>
      </div>

      <table className="w-full table-fixed border-collapse text-left">
        <colgroup>
          <col className="w-[46px]" />
          <col className="w-[82px]" />
          <col />
          <col className="w-[116px]" />
          <col className="w-[68px]" />
          <col className="w-[88px]" />
          <col className="w-[98px]" />
        </colgroup>
        <thead className="sr-only">
          <tr>
            <th>序号</th>
            <th>品类</th>
            <th>产品型号</th>
            <th>{locationHeader}</th>
            <th>数量</th>
            <th>单价</th>
            <th>小计</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {group.rows.map((row) => (
            <tr key={row.key} data-slot="quote-doc-row" className="break-inside-avoid align-middle">
              <td className="py-2.5 pl-3 font-mono text-[11px] text-neutral-400 tabular-nums">
                {formatSeq(row.index)}
              </td>
              <td className="truncate py-2.5 pr-2 text-[12px] text-neutral-500 whitespace-nowrap">
                {row.typeName}
              </td>
              <td className="py-2.5 pr-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <DocProductThumb
                    imageUrl={row.imageUrl}
                    deviceType={row.deviceType}
                    alt={row.displayName}
                  />
                  <span
                    className="min-w-0 flex-1 text-[13px] leading-snug font-medium text-neutral-900"
                    title={row.fullName}
                  >
                    {row.displayName}
                  </span>
                </div>
              </td>
              <td className="py-2.5 pr-2 text-[11.5px] text-neutral-500">
                <span className="block truncate" title={row.locationLabel}>
                  {row.locationLabel}
                </span>
              </td>
              <td className="py-2.5 pr-2 text-right text-[12px] text-neutral-700 whitespace-nowrap tabular-nums">
                {formatQty(row.quantity, row.unit)}
              </td>
              <td className="py-2.5 pr-2 text-right text-[12px] text-neutral-600 whitespace-nowrap tabular-nums">
                {yuan(row.unitPrice)}
              </td>
              <td className="py-2.5 pr-3 text-right text-[12.5px] font-semibold text-neutral-900 whitespace-nowrap tabular-nums">
                {yuan(row.subtotal)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DocumentGroupMobileSection({ group }: { group: QuoteDocumentGroup }) {
  return (
    <div data-slot="quote-doc-group-mobile" data-group-key={group.key} className="space-y-1.5">
      <div className="flex items-center justify-between border-y border-neutral-200/90 bg-neutral-50/95 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {group.accentColor ? (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: group.accentColor }}
            />
          ) : null}
          <span className="truncate text-[13px] font-semibold text-neutral-900">{group.title}</span>
          {group.badge ? (
            <span className="text-[11px] text-neutral-500 tabular-nums">· {group.badge}</span>
          ) : null}
        </div>
        <span className="shrink-0 text-[12px] font-semibold text-neutral-700 tabular-nums">
          {yuan(group.subtotal)}
        </span>
      </div>
      <div className="divide-y divide-neutral-100 px-3">
        {group.rows.map((row) => (
          <div key={row.key} className="flex items-start justify-between gap-2.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <DocProductThumb
                imageUrl={row.imageUrl}
                deviceType={row.deviceType}
                alt={row.displayName}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-snug font-medium text-neutral-900">
                  <span className="mr-1.5 font-mono text-[11px] text-neutral-400">
                    {formatSeq(row.index)}
                  </span>
                  {row.displayName}
                </p>
                <p className="mt-0.5 text-[11px] text-neutral-500">
                  {row.typeName}
                  {row.locationLabel ? ` · ${row.locationLabel}` : ''}
                </p>
              </div>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-[13px] font-semibold text-neutral-900">{yuan(row.subtotal)}</p>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                {yuan(row.unitPrice)} × {formatQty(row.quantity, row.unit)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** 真实纸面 A4 报价单（PDF 预览感，100% 实时读取当前编辑 state，零 iframe、零假数据） */
export const QuoteDocumentView = memo(function QuoteDocumentView({
  paperRef,
  projectName,
  quoteTitle,
  updatedAt,
  platform,
  scopeLabel,
  dirty,
  itemCount,
  totalQuantity,
  roomCount,
  pricedItems,
  pendingPriceItems,
  floorGroups,
  products,
  fees,
  notes,
  summary,
  groupMode,
  onGroupModeChange,
  dialogProps,
}: {
  paperRef: React.RefObject<HTMLDivElement | null>
  projectName: string
  quoteTitle: string
  updatedAt?: string | null
  platform?: string | null
  scopeLabel?: string | null
  dirty: boolean
  itemCount: number
  totalQuantity: number
  roomCount: number
  pricedItems: readonly QuoteEditorLine[]
  pendingPriceItems: readonly QuoteEditorLine[]
  floorGroups: readonly QuoteFloorView[]
  products: readonly ProductOption[]
  fees: readonly QuoteFee[]
  notes: string
  summary: QuoteSummaryMeta
  groupMode: QuoteDocumentGroupMode
  onGroupModeChange: (mode: QuoteDocumentGroupMode) => void
  dialogProps: React.ComponentProps<typeof PdfExportResultDialog>
}) {
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const roomGroups = useMemo(
    () => buildQuoteDocumentRoomGroups({ floorGroups, pricedItems, productById }),
    [floorGroups, pricedItems, productById],
  )
  const systemGroups = useMemo(
    () => buildQuoteDocumentSystemGroups({ floorGroups, pricedItems, productById }),
    [floorGroups, pricedItems, productById],
  )
  const pendingRows = useMemo(
    () => buildQuoteDocumentPendingRows(pendingPriceItems, productById),
    [pendingPriceItems, productById],
  )

  const activeGroups = groupMode === 'room' ? roomGroups : systemGroups
  const locationHeader = groupMode === 'room' ? '点位编号' : '分布空间'
  const dateLabel = useMemo(() => formatQuoteDocumentDate(updatedAt), [updatedAt])
  const trimmedProjectName = projectName.trim()
  const trimmedQuoteTitle = quoteTitle.trim()
  const showSubTitle = Boolean(
    trimmedQuoteTitle && trimmedProjectName && trimmedQuoteTitle !== trimmedProjectName,
  )
  const hasRealRooms = floorGroups.length > 0
  const formattedTotalQty = formatQuoteDocQtyNumber(totalQuantity)
  const metaFacts = [
    platform ? `${platform}生态` : null,
    roomCount > 0 ? `${roomCount} 个空间` : null,
    `${formattedTotalQty} 件设备 · ${itemCount} 项型号`,
    scopeLabel && scopeLabel !== '全部' ? `范围：${scopeLabel}` : null,
  ].filter((v): v is string => Boolean(v))

  const {
    totals,
    discount,
    totalLabel,
    totalDisplay,
    emptyDraft,
    allItemsPending = false,
    pendingCount = 0,
  } = summary

  return (
    <div data-slot="quote-document-stage" className="space-y-4">
      <style>{'@media print { @page { size: A4 portrait; margin: 10mm; } }'}</style>

      {/* 纸面外柔和预览舞台：居中展示真实 A4 纸面报价单 */}
      <div className="rounded-2xl border border-border/75 bg-neutral-100/90 px-3 py-4 sm:px-6 sm:py-7 dark:bg-neutral-900/65 print:rounded-none print:border-0 print:bg-white print:p-0">
        {/* 纸面外轻控制条：切换按房间 / 按系统分组（打印与 PDF 自动隐藏） */}
        <div className="mx-auto mb-4 flex max-w-[840px] flex-wrap items-center justify-between gap-2.5 print:hidden">
          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              label="报价单明细分组视角"
              size="sm"
              layout="hug"
              value={groupMode}
              onChange={(v) => onGroupModeChange(v as QuoteDocumentGroupMode)}
              data-slot="quote-doc-group-switch"
            >
              <SegmentedControlItem
                value="room"
                label={hasRealRooms ? `按房间（${roomGroups.length}）` : '全屋明细'}
                icon={<LayoutGrid className="size-3.5" />}
              />
              <SegmentedControlItem
                value="system"
                label={`按系统（${systemGroups.length}）`}
                icon={<Layers className="size-3.5" />}
              />
            </SegmentedControl>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <FileText className="size-3.5 shrink-0" />
            <span>
              {dirty
                ? '实时同步当前编辑内容（含未保存修改）'
                : 'A4 纸面实时预览 · 可直接打印或导出 PDF'}
            </span>
          </div>
        </div>

        {/* 高定 A4 白纸面报价单卡片（纯白纸面，深色模式下亦保持真实纸张观感） */}
        <article
          ref={paperRef}
          data-export-page="flow"
          data-quote-document-paper
          data-slot="quote-document-paper"
          data-group-mode={groupMode}
          className="mx-auto w-full max-w-[840px] overflow-hidden rounded-[6px] bg-white text-neutral-900 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_18px_46px_-18px_rgba(15,23,42,0.18)] ring-1 ring-neutral-200/95 [print-color-adjust:exact] print:max-w-none print:overflow-visible print:rounded-none print:shadow-none print:ring-0"
        >
          {/* 顶沿极细墨线 */}
          <div className="h-[3px] w-full bg-neutral-900" aria-hidden />

          <div className="px-4 py-6 sm:px-9 sm:py-8 print:px-6 print:py-6">
            {/* 1. 高定纯业主抬头（无 B2B 强推销、无糊 Logo） */}
            <header className="flex flex-col justify-between gap-4 border-b border-neutral-200 pb-6 sm:flex-row sm:items-end">
              <div className="min-w-0 space-y-2">
                <p className="font-mono text-[10.5px] font-medium tracking-[0.22em] text-neutral-400 uppercase">
                  SMART HOME QUOTATION · 全屋智能设备报价单
                </p>
                <div className="space-y-1">
                  <h1
                    data-slot="quote-doc-title"
                    className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-neutral-950 sm:text-[25px]"
                  >
                    {trimmedProjectName || trimmedQuoteTitle || '全屋智能设备报价单'}
                  </h1>
                  {showSubTitle ? (
                    <p className="text-[13px] text-neutral-500">{trimmedQuoteTitle}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-[12px] text-neutral-500 tabular-nums">
                  {metaFacts.map((fact, idx) => (
                    <span key={fact} className="inline-flex items-center gap-2.5">
                      {idx > 0 ? (
                        <span aria-hidden className="text-neutral-300">
                          /
                        </span>
                      ) : null}
                      <span>{fact}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 flex-row items-baseline justify-between gap-4 border-t border-neutral-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0 sm:text-right">
                <div className="text-[11.5px] text-neutral-500 tabular-nums">
                  报价日期 <span className="ml-1 font-mono text-neutral-700">{dateLabel}</span>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium tracking-[0.06em] text-neutral-500">
                    {pendingCount > 0 ? totalLabel : '参考总价'}
                  </p>
                  <p
                    data-slot="quote-doc-header-total"
                    className="mt-0.5 text-[26px] leading-none font-bold tracking-[-0.02em] text-neutral-950 tabular-nums sm:text-[30px]"
                  >
                    {totalDisplay}
                  </p>
                  {pendingCount > 0 && !allItemsPending ? (
                    <p className="mt-1 text-[11px] text-neutral-500 tabular-nums">
                      另含 {pendingCount} 项待定价设备
                    </p>
                  ) : null}
                </div>
              </div>
            </header>

            {/* 2. 清晰分组明细表 */}
            <div className="mt-6">
              {activeGroups.length === 0 ? (
                <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50/70 px-6 py-10 text-center text-[13px] text-neutral-500">
                  {pendingRows.length > 0
                    ? '当前报价全部设备处于「待定价」状态，待补充单价后即可计入参考总价。'
                    : '当前报价暂未添加设备，请切回「编辑视图」同步点位图或添加产品。'}
                </div>
              ) : (
                <>
                  {/* 桌面端与打印态：正式 7 列 A4 表格 */}
                  <div
                    data-slot="quote-doc-table-wrap"
                    className="hidden overflow-hidden rounded-[6px] border border-neutral-200/90 sm:block print:block print:overflow-visible"
                  >
                    <div className="flex items-center bg-neutral-900 py-2 text-[11px] font-medium tracking-[0.04em] text-white">
                      <span className="w-[46px] shrink-0 pl-3">序号</span>
                      <span className="w-[82px] shrink-0 pr-2">品类</span>
                      <span className="min-w-0 flex-1 pr-3">产品型号</span>
                      <span className="w-[116px] shrink-0 pr-2">{locationHeader}</span>
                      <span className="w-[68px] shrink-0 pr-2 text-right">数量</span>
                      <span className="w-[88px] shrink-0 pr-2 text-right">单价</span>
                      <span className="w-[98px] shrink-0 pr-3 text-right">小计</span>
                    </div>
                    <div>
                      {activeGroups.map((group) => (
                        <DocumentGroupDesktopSection
                          key={group.key}
                          group={group}
                          locationHeader={locationHeader}
                        />
                      ))}
                    </div>
                  </div>

                  {/* 移动端窄屏：干净分块纸面列表（零横向挤压） */}
                  <div className="overflow-hidden rounded-[6px] border border-neutral-200/90 sm:hidden print:hidden">
                    {activeGroups.map((group) => (
                      <DocumentGroupMobileSection key={group.key} group={group} />
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* 3. 待定价设备诚实单列（如有，绝不标 ¥0.00，绝不泄露内部 SKU） */}
            {pendingRows.length > 0 ? (
              <section
                aria-label="纸面待定价设备"
                data-slot="quote-doc-pending"
                className="mt-5 rounded-[6px] border border-amber-200/90 bg-amber-50/45 px-4 py-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-amber-900">
                    待定价 / 待选型设备（{pendingRows.length} 项）
                  </span>
                  <span className="text-[11px] text-amber-800/85">未计入参考总价</span>
                </div>
                <div className="divide-y divide-amber-200/60">
                  {pendingRows.map((row) => (
                    <div
                      key={row.key}
                      className="flex items-center justify-between gap-3 py-2 text-[12.5px]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <DocProductThumb
                          imageUrl={row.imageUrl}
                          deviceType={row.deviceType}
                          alt={row.displayName}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-neutral-900">{row.displayName}</p>
                          <p className="text-[11px] text-neutral-500">{row.typeName}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="text-[12px] text-neutral-600">
                          {formatQty(row.quantity, row.unit)}
                        </span>
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                          {PENDING_QUOTE_PRICE}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 4. 表底正式汇总区 + 克制备注与不含项说明 */}
            <div className="mt-7 grid gap-6 border-t border-neutral-200 pt-6 sm:grid-cols-[minmax(0,1fr)_272px]">
              <div className="space-y-4">
                {notes.trim() ? (
                  <div data-slot="quote-doc-notes" className="space-y-1">
                    <h3 className="text-[12px] font-semibold tracking-[0.04em] text-neutral-800">
                      报价备注
                    </h3>
                    <p className="text-[12px] leading-[1.65] whitespace-pre-wrap text-neutral-600">
                      {notes.trim()}
                    </p>
                  </div>
                ) : null}
                <div className="space-y-1 rounded-[6px] bg-neutral-50/90 px-3.5 py-3 ring-1 ring-neutral-200/70">
                  <h3 className="text-[11.5px] font-semibold tracking-[0.04em] text-neutral-700">
                    不含项与价格说明
                  </h3>
                  <ul className="space-y-1 text-[11.5px] leading-[1.6] text-neutral-500">
                    <li>
                      ·
                      本报价包含清单所列智能设备及已填附加服务，不含水电开槽布线、木工吊顶、窗帘布艺及第三方土建施工。
                    </li>
                    <li>
                      · 单价按在售参考零售价实时核算，最终数量与型号以现场复核及实际下单为准。
                    </li>
                  </ul>
                </div>
              </div>

              <div
                data-slot="quote-doc-settlement"
                className="flex flex-col justify-between rounded-[6px] border border-neutral-200/90 bg-neutral-50/60 p-4"
              >
                <div className="space-y-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-500">设备产品小计</span>
                    <span
                      data-slot="quote-doc-product-total"
                      className="font-medium text-neutral-900 tabular-nums"
                    >
                      {emptyDraft
                        ? '—'
                        : allItemsPending
                          ? PENDING_QUOTE_PRICE
                          : yuan(totals.productTotal)}
                    </span>
                  </div>

                  {fees.map((fee) => (
                    <div
                      key={fee.key}
                      data-slot="quote-doc-fee-row"
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-neutral-500">{fee.name || '附加费用'}</span>
                      <span className="shrink-0 font-medium text-neutral-800 tabular-nums">
                        {yuan(fee.amount)}
                      </span>
                    </div>
                  ))}

                  {discount > 0 ? (
                    <div
                      data-slot="quote-doc-discount-row"
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-neutral-500">优惠减免</span>
                      <span className="font-medium text-emerald-700 tabular-nums">
                        -{yuan(discount)}
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex items-baseline justify-between gap-2 border-t-2 border-neutral-900 pt-3">
                  <span className="text-[13px] font-semibold text-neutral-900">
                    {pendingCount > 0 ? totalLabel : '合计参考总价'}
                  </span>
                  <span
                    data-slot="quote-doc-grand-total"
                    className="text-[22px] leading-none font-bold tracking-[-0.02em] text-neutral-950 tabular-nums"
                  >
                    {totalDisplay}
                  </span>
                </div>
              </div>
            </div>

            {/* 5. 极简纸底页脚 */}
            <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-[11px] text-neutral-400">
              <span>由真实 2D 点位与在售产品库实时生成 · 仅供业主预算核对，不含内部底价</span>
              <span className="font-mono tabular-nums">
                {itemCount} 项型号 · 共 {formattedTotalQty} 件
              </span>
            </footer>
          </div>
        </article>
      </div>

      <PdfExportResultDialog {...dialogProps} titleOverride="报价单 PDF 已生成" />
    </div>
  )
})
