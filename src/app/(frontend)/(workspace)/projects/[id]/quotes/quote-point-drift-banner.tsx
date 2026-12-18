'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, MapPinned, RefreshCw } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { useToast } from '@astryxdesign/core/Toast'
import { POINT_SCOPES } from '@/lib/point-scopes'

import { syncQuoteFromPointMap } from './actions'
import { formatCategoryDriftSummary, type QuotePointDriftReport } from './quote-drift'

export interface QuotePointDriftBannerProps {
  report: QuotePointDriftReport
  projectId: string
  quoteId?: string | null
  /** 报价列表页多份报价时标注将同步的目标报价名 */
  quoteTitle?: string
  readOnly?: boolean
  /** 编辑器内传入自定义同步回调（先保存未保存改价再同步）；列表页留空则直接调用 Server Action */
  onSync?: () => void | Promise<void>
  /** 编辑器内传入无损跳转点位图回调；列表页留空则使用直链 href */
  onOpenPointMap?: () => void
  syncing?: boolean
  disabled?: boolean
}

/**
 * 报价列表页与报价编辑页共用的点位差异提示条：
 * - 克制高定极简风（轻量暖琥珀细边 + 清晰等宽数字 + 一键同步按钮），零冗余噪音；
 * - 实时呈现「2D 点位 X 个 · 报价单 Y 个（差 Z 个）」及核心品类差额；
 * - 点击「一键同步点位」后保留手工改价与换型，同步对齐后提示条自动消失。
 */
export function QuotePointDriftBanner({
  report,
  projectId,
  quoteId,
  quoteTitle,
  readOnly = false,
  onSync,
  onOpenPointMap,
  syncing: externalSyncing = false,
  disabled = false,
}: QuotePointDriftBannerProps) {
  const router = useRouter()
  const showToast = useToast()
  const [internalSyncing, startTransition] = useTransition()
  // 绑定当前 quoteId + scope + pointMapSignature：一旦点位图签名或目标报价变化自动复位，避免隐藏新差异
  const syncStateKey = `${quoteId ?? ''}|${report.scope}|${report.pointMapSignature}`
  const [syncedStateKey, setSyncedStateKey] = useState<string | null>(null)
  const syncedLocally = syncedStateKey === syncStateKey

  if (!report.hasDrift || (syncedLocally && !onSync)) return null

  const syncing = externalSyncing || internalSyncing
  const scopeMeta = POINT_SCOPES.find((s) => s.value === report.scope)
  const categorySummary = formatCategoryDriftSummary(report.categoryDiffs)
  const pendingSummary = report.pendingCategories
    .slice(0, 3)
    .map((p) => `${p.label} ×${p.count}`)
    .join('、')
  const pendingOverflow =
    report.pendingCategories.length > 3 ? `等 ${report.pendingCategories.length} 类` : ''

  const pointMapHref = `/projects/${projectId}/point-map${quoteId ? `?quoteId=${quoteId}` : ''}`

  const handleSyncClick = () => {
    if (syncing || disabled || readOnly) return
    if (onSync) {
      void onSync()
      return
    }
    if (!quoteId) return
    const clickedKey = syncStateKey
    startTransition(async () => {
      const res = await syncQuoteFromPointMap(quoteId, report.scope)
      if (!res.ok) {
        showToast({ body: res.error, type: 'error' })
        return
      }
      // 严格依据服务端实际返回值 `res.pending === 0` 置位；仍有未匹配点位时保留提示条不误隐藏
      setSyncedStateKey(res.pending === 0 ? clickedKey : null)
      showToast({
        body:
          res.pending > 0
            ? `已同步点位数量（保留手工改价），另有 ${res.pending} 个点位暂缺匹配型号`
            : '已一键同步点位数量，原有手工改价与型号均已保留',
      })
      router.refresh()
    })
  }

  return (
    <aside
      role="status"
      aria-live="polite"
      data-slot="quote-point-drift-banner"
      data-drift-syncable={report.needsSync ? 'true' : 'false'}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/35 bg-warning/10 px-4 py-3 text-sm text-foreground shadow-2xs"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-medium tabular-nums">
            <span data-slot="quote-drift-headline">
              2D 点位 {report.pointCount} 个 · 报价单 {report.quoteDeviceCount} 个
              {report.diffCount > 0 ? `（差 ${report.diffCount} 个）` : '（品类数量有变动）'}
            </span>
            {report.scope !== 'all' && scopeMeta ? (
              <span className="text-xs font-normal text-muted-foreground">
                范围：{scopeMeta.label}
              </span>
            ) : null}
            {quoteTitle ? (
              <span className="text-xs font-normal text-muted-foreground">
                · 当前对比「{quoteTitle}」
              </span>
            ) : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {categorySummary ? <span>差异明细：{categorySummary}</span> : null}
            {categorySummary && report.pendingPointCount > 0 ? <span> · </span> : null}
            {report.pendingPointCount > 0 ? (
              <span>
                其中 {report.pendingPointCount} 个点位暂缺可匹配在售型号（{pendingSummary}
                {pendingOverflow}），未计入报价
              </span>
            ) : null}
            {!categorySummary && report.pendingPointCount === 0 && report.needsSync ? (
              <span>2D 点位图已更新，同步后将自动对齐数量并保留已修改的单价与型号</span>
            ) : null}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {onOpenPointMap ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
            onClick={onOpenPointMap}
            icon={<MapPinned />}
            label="查看点位图"
          />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
            href={pointMapHref}
            icon={<MapPinned />}
            label="查看点位图"
          />
        )}
        {!readOnly && report.needsSync && (onSync || quoteId) ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-slot="quote-drift-sync-button"
            className="h-8 text-xs font-medium shadow-2xs"
            isDisabled={syncing || disabled}
            isLoading={syncing}
            onClick={handleSyncClick}
            icon={<RefreshCw />}
            label={syncing ? '正在同步…' : '一键同步点位'}
          />
        ) : null}
      </div>
    </aside>
  )
}
