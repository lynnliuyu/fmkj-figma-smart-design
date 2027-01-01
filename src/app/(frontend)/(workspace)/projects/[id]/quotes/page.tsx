import Link from 'next/link'
import { AlertCircle, FileText, MapPinned } from 'lucide-react'

import { Panel } from '@/components/panel'
import { EmptyState } from '@/components/empty-state'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import { resolveFinalQuote } from '@/lib/deliverables'
import { parseShareConfig } from '@/lib/project-access'
import type { StoredScene } from '@/lib/point-scene'
import { inferScopeFromTitle } from '@/lib/point-scopes'
import { fmtDate } from '@/lib/projects'
import { formatQuoteTotalDisplay, quoteStatusLabel, quoteStatusVariant } from '@/lib/quotes'
import { loadProjectFeedback } from '@/lib/services/client-feedback-service'

import { getProject, getProjectDeals } from '../project-data'
import { ClientFeedbackList, type FeedbackItem } from './client-feedback-list'
import { DeleteQuoteButton, GenerateQuoteForm } from './quote-controls'
import { analyzeQuotePointDrift, type QuotePointDriftReport } from './quote-drift'
import { QuotePointDriftBanner } from './quote-point-drift-banner'
import { SetFinalQuoteButton } from './set-final-button'
import { quoteShortTitle } from '@/lib/project-name'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { cn } from '@/lib/utils'

/** 报价：项目里的全部报价。从点位图生成，逐行换型号、改价后打印给客户。 */
export default async function ProjectQuotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const { id } = await params
  const { error } = await searchParams
  const [{ user, payload, project, readOnly, role }, { quotes, contract }] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
  ])
  const pid = String(project.id)
  const shareDoc = await payload
    .findByID({
      collection: 'projects',
      id: pid,
      depth: 0,
      overrideAccess: true,
      select: { shareConfig: true } as never,
    })
    .catch(() => null)
  const rawShare = (shareDoc as { shareConfig?: unknown } | null)?.shareConfig
  const shareCfg = parseShareConfig(rawShare)
  const hasPersistedShare =
    Boolean(rawShare) && typeof (rawShare as { token?: unknown })?.token === 'string'
  const shareToken = hasPersistedShare ? shareCfg.token : null
  const shareEnabled = hasPersistedShare && shareCfg.enabled !== false
  // 业主在分享页提交的意向反馈（归档后仍可查看；仅查看的协作者不能处理）
  const feedback: FeedbackItem[] = (await loadProjectFeedback(user, pid)).map((f) => ({
    ...f,
    createdLabel: new Date(f.createdAt).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  }))
  const points = project.pointCount ?? 0
  const contractQuoteId = relId(contract?.quote)
  // 定稿：合同依据 → 手动设为定稿 → 已接受 → 最新；交付资料包与方案默认用它
  const final = resolveFinalQuote(quotes, {
    contractQuoteId,
    finalQuoteId: relId(project.finalQuote),
  })
  const finalId = final.quote ? String(final.quote.id) : null
  const finalLocked =
    readOnly || (Boolean(finalId) && finalId === contractQuoteId && contract?.status === 'signed')

  // 实时比对项目点位图有效设备点位 vs 当前报价单设备总数，暴露漏算/多算差额并支持一键同步
  const quoteDriftById = new Map<string, QuotePointDriftReport>()
  let finalDrift: QuotePointDriftReport | null = null
  if (quotes.length > 0 && finalId && points > 0) {
    const projectPointDoc = (await payload
      .findByID({
        collection: 'projects',
        id: pid,
        depth: 0,
        user,
        overrideAccess: false,
        select: { pointMap: true, defaultProducts: true },
      })
      .catch(() => null)) as { pointMap?: unknown; defaultProducts?: unknown } | null
    if (projectPointDoc?.pointMap) {
      // 最多并行核对最近 10 份报价，同时保底纳入定稿/合同报价 `finalId`，避免多报价项目漏检顶部差异
      const targetQuotes = quotes.slice(0, 10)
      if (!targetQuotes.some((q) => String(q.id) === finalId)) {
        const finalDoc = quotes.find((q) => String(q.id) === finalId)
        if (finalDoc) targetQuotes.push(finalDoc)
      }
      const [catalog, quoteDocs] = await Promise.all([
        getCatalog().catch(() => []),
        Promise.all(
          targetQuotes.map((q) =>
            payload
              .findByID({
                collection: 'quotes',
                id: String(q.id),
                depth: 0,
                user,
                overrideAccess: false,
                select: {
                  title: true,
                  items: {
                    product: true,
                    deviceType: true,
                    name: true,
                    unit: true,
                    quantity: true,
                  },
                },
              })
              .catch(() => null),
          ),
        ),
      ])
      for (const doc of quoteDocs) {
        if (!doc) continue
        const qid = String(doc.id)
        const rawItems = Array.isArray(doc.items) ? doc.items : []
        const items = rawItems.map((row) => ({
          product: relId(row.product),
          deviceType: row.deviceType ?? null,
          name: row.name,
          unit: row.unit ?? null,
          quantity: row.quantity,
        }))
        quoteDriftById.set(
          qid,
          analyzeQuotePointDrift({
            scene: projectPointDoc.pointMap as Partial<StoredScene>,
            defaults: projectPointDoc.defaultProducts,
            platform: project.platform ?? null,
            products: catalog,
            items,
            scope: inferScopeFromTitle(doc.title),
          }),
        )
      }
      finalDrift = quoteDriftById.get(finalId) ?? null
    }
  }
  const effectivePoints = finalDrift?.hasPoints ? finalDrift.allValidPointCount : points

  return (
    <div className={cn(WORKBENCH_PAGE_CLASS, 'flex-1')}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className={WORKBENCH_SECTION_HEADING_CLASS}>预算清单</h2>
          <p className="text-sm text-muted-foreground">
            {effectivePoints
              ? `已关联点位图 ${effectivePoints} 个点位`
              : '未布置点位，可新建空白预算'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* 无论项目是否已有报价，都在页头保留直达「编辑点位图」入口 */}
          <Button
            variant="secondary"
            size="sm"
            className="h-8"
            href={`/projects/${pid}/point-map${finalId ? `?quoteId=${finalId}` : ''}`}
            icon={<MapPinned />}
            label="编辑点位图"
          />
          {readOnly ? null : <GenerateQuoteForm projectId={pid} hasPoints={points > 0} />}
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive-strong"
        >
          <AlertCircle className="size-4 shrink-0" />
          {error}
        </div>
      ) : null}

      {finalDrift?.hasDrift && final.quote && finalId ? (
        <QuotePointDriftBanner
          report={finalDrift}
          projectId={pid}
          quoteId={finalId}
          quoteTitle={
            quotes.length > 1 ? quoteShortTitle(final.quote.title, project.name) : undefined
          }
          readOnly={finalLocked}
        />
      ) : null}

      {feedback.length ? (
        <ClientFeedbackList
          projectId={pid}
          items={feedback}
          readOnly={role === 'read'}
          canCreateQuote={!readOnly}
        />
      ) : null}

      {quotes.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-5" />}
          title="还没有报价"
          description={
            points ? '按点位图自动生成设备清单与金额' : '布置点位后可自动汇总设备数量与型号'
          }
          action={
            points ? null : (
              <Button
                variant="secondary"
                size="sm"
                href={`/projects/${pid}/point-map`}
                icon={<MapPinned />}
                label="去布置点位"
              />
            )
          }
        />
      ) : (
        <Panel flush>
          <ul className="divide-y divide-border/70">
            {quotes.map((q) => {
              const qid = String(q.id)
              const usedByContract = qid === contractQuoteId
              const isFinal = qid === finalId
              const rowDrift = quoteDriftById.get(qid) ?? null
              return (
                <li
                  key={qid}
                  className="group relative flex items-center gap-3 px-4 py-4 transition-colors hover:bg-subtle/80 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/projects/${pid}/quotes/${qid}`}
                      className="block truncate text-sm font-semibold text-foreground after:absolute after:inset-0 group-hover:text-primary"
                    >
                      {quoteShortTitle(q.title, project.name)}
                    </Link>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {isFinal && quotes.length > 1 ? (
                        <Badge className="bg-primary text-primary-foreground" label={'定稿'} />
                      ) : null}
                      <Badge
                        variant={quoteStatusVariant(q.status)}
                        label={quoteStatusLabel(q.status)}
                      />
                      {rowDrift ? (
                        <span className="tabular-nums">共 {rowDrift.quoteDeviceCount} 件</span>
                      ) : null}
                      {rowDrift?.hasDrift ? (
                        <span
                          data-slot="quote-row-drift-tag"
                          className="font-medium text-warning tabular-nums"
                        >
                          {rowDrift.diffCount > 0
                            ? `与点位图差 ${rowDrift.diffCount} 个`
                            : '与点位图品类有差异'}
                        </span>
                      ) : null}
                      <span className="tabular-nums">更新于 {fmtDate(q.updatedAt)}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-right text-lg font-bold text-foreground tabular-nums">
                    {formatQuoteTotalDisplay(q.total, q)}
                  </span>
                  {readOnly ? null : (
                    <div className="relative z-10 flex w-20 shrink-0 items-center justify-end gap-1 sm:w-28">
                      {!usedByContract && !isFinal && !contractQuoteId ? (
                        <SetFinalQuoteButton projectId={pid} quoteId={qid} />
                      ) : null}
                      {usedByContract ? null : <DeleteQuoteButton quoteId={qid} title={q.title} />}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Panel>
      )}

      <div data-slot="page-bottom-service-banners" className="mt-auto flex flex-col gap-3 pt-8">
        <ExpertReviewEntry
          projectId={pid}
          projectName={project.name}
          shareToken={shareToken}
          shareEnabled={shareEnabled}
          editable={!readOnly}
          variant="banner"
        />

        {!readOnly ? <InstallOrderEntry projectId={pid} variant="banner" /> : null}
      </div>
    </div>
  )
}
