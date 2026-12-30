'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  ArrowUpRight,
  BookOpen,
  Download,
  FileSpreadsheet,
  MoreHorizontal,
  Pencil,
  Printer,
  ReceiptText,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import { SwapProductDialog } from '@/app/(frontend)/express/_components/owner-planner-dialogs'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { ScaledDeckIframe } from '@/components/scaled-deck-iframe'
import {
  buildPlanSvg,
  buildQuoteCsv,
  DEFAULT_PLANNER_MODULES,
  getCatalogCandidates,
  moduleKeyOfDeviceType,
  PLANNER_MODULE_KEYS,
  plannerEnabledCategoriesToInstallOrder,
  type computeModularQuote,
  type LightingMode,
  type PlannerCatalogItem,
  type PlannerModuleKey,
  type PlannerModules,
  type PlannerPoint,
  type PlannerQuoteLine,
  type PlannerRoom,
} from '@/lib/owner-planner'
import { appendReturnTo } from '@/lib/safe-return-to'
import { DEFAULT_PROPOSAL_TEMPLATE, resolveProposalTemplate } from '@/plugins/proposal/templates'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { setProjectArchived } from './archive/actions'
import { ProjectForm, type ProjectFormValues } from '../project-form'
// ⚠️ 仅作 type-only 导入：overview-summary.ts 依赖服务端模块（mcp-floor-media），客户端不得运行时引入。
import type { ProjectVisualOverview } from './overview-summary'
import { OverviewVisualBoard } from './overview-visual-board'

function createFallbackOverview(twin3dEnabled: boolean): ProjectVisualOverview {
  return {
    floors: [],
    floorCount: 0,
    roomCount: 0,
    pointCount: 0,
    rooms: [],
    quotes: {
      count: 0,
      primary: null,
      primarySource: null,
    },
    twin3d: {
      enabled: twin3dEnabled,
      totalFloors: 0,
      readyFloors: 0,
      defaultSheetId: null,
    },
    contract: {
      status: 'none',
      label: '未生成合同',
      number: null,
      amount: null,
    },
    share: {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    },
  }
}

export type ProjectOverviewData = {
  id: string
  displayName: string
  customerName: string | null
  customerPhone: string | null
  community: string | null
  address: string | null
  platform: string | null
  budget: number | null
  notes: string | null
  needSummary: string | null
  proposalTemplate?: string | null
  updated: string
  stage: { label: string; variant: 'neutral' | 'info' | 'warning' | 'success' }
}

/**
 * 项目总览（Apple 极简三块布局）：
 * 1. 单行克制页头：项目名称、轻状态微标、单行元信息与右侧「编辑信息」（收起 ProjectForm 与 DeleteProject）；
 * 2. 首屏主视觉舞台：2D 平面与点位 / 3D 空间视图无缝切换（复用 PlanFigure 与 Twin3dIframeViewport）；
 * 3. 下方双栏极简预览：左卡「报价单预览」+ 右卡「方案预览」，零多余噪音卡。
 */
function triggerFileDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ProjectOverview({
  data,
  summary,
  plannerCatalog = [],
  twinPayloadsBySheetId = {},
  form,
  owners,
  readOnly,
  archived = false,
  canArchive = false,
  twin3dEnabled = false,
  proposalEnabled = true,
  shareToken = null,
  shareEnabled = false,
  danger,
}: {
  data: ProjectOverviewData
  summary?: ProjectVisualOverview
  plannerCatalog?: PlannerCatalogItem[]
  twinPayloadsBySheetId?: Record<string, EeveeProjectTwinPayload>
  form: ProjectFormValues
  owners?: { value: string; label: string }[]
  readOnly: boolean
  archived?: boolean
  canArchive?: boolean
  twin3dEnabled?: boolean
  proposalEnabled?: boolean
  shareToken?: string | null
  shareEnabled?: boolean
  danger?: React.ReactNode
}) {
  const router = useRouter()
  const showToast = useToast()
  const [editing, setEditing] = useState(false)
  const [archiving, startArchive] = useTransition()
  const editButton = useRef<HTMLButtonElement>(null)
  const closeEditor = () => {
    setEditing(false)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  const effectiveSummary = useMemo(
    () => summary ?? createFallbackOverview(twin3dEnabled),
    [summary, twin3dEnabled],
  )

  const initialEnabled =
    effectiveSummary.planner?.enabledCategories ?? effectiveSummary.planner?.presentCategories ?? []
  const [enabledCategories, setEnabledCategories] = useState<PlannerModuleKey[]>(initialEnabled)
  const [lightingMode, setLightingMode] = useState<LightingMode>(
    effectiveSummary.planner?.lightingMode ?? 'no_main_light',
  )
  const [savingPlanner, setSavingPlanner] = useState(false)
  const [swapLine, setSwapLine] = useState<PlannerQuoteLine | null>(null)
  const [confirmOverwriteLighting, setConfirmOverwriteLighting] = useState<LightingMode | null>(
    null,
  )

  const ecosystem = effectiveSummary.planner?.ecosystem ?? DEFAULT_PLANNER_MODULES.ecosystem

  async function patchPlanner(
    payload: {
      enabledCategories?: PlannerModuleKey[]
      modules?: PlannerModules
      swap?: { deviceType: string; productId: string }
      confirmOverwrite?: boolean
    },
    successMsg: string,
    rollback?: () => void,
  ) {
    setSavingPlanner(true)
    try {
      const res = await fetch(`/api/express/planner/${encodeURIComponent(data.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        code?: string
      } | null
      if (res.status === 409 && json?.code === 'CONFIRM_OVERWRITE_POINTS' && payload.modules) {
        rollback?.()
        setConfirmOverwriteLighting(payload.modules.lightingMode)
        return
      }
      if (!res.ok || !json?.ok) {
        rollback?.()
        showToast({ body: json?.error || '同步报价单失败，请稍后重试', type: 'error' })
        return
      }
      showToast({ body: successMsg })
      router.refresh()
    } catch {
      rollback?.()
      showToast({ body: '网络异常，请稍后重试', type: 'error' })
    } finally {
      setSavingPlanner(false)
    }
  }

  function handleToggleCategory(key: PlannerModuleKey) {
    if (readOnly || savingPlanner) return
    const prev = enabledCategories
    const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    setEnabledCategories(next)
    void patchPlanner(
      { enabledCategories: next },
      prev.includes(key) ? '已隐藏该类别并同步更新报价' : '已恢复显示该类别并同步报价',
      () => setEnabledCategories(prev),
    )
  }

  function handleSwitchLighting(nextMode: LightingMode, confirmOverwrite = false) {
    if (readOnly || savingPlanner) return
    const prevMode = lightingMode
    setLightingMode(nextMode)
    const nextModules: PlannerModules = {
      lightingMode: nextMode,
      securityCamera: true,
      wholeHomeWifi: true,
      electricCurtain: true,
      smartLock: true,
      sensors: true,
      ecosystem,
      enabledCategories,
    }
    void patchPlanner(
      { modules: nextModules, ...(confirmOverwrite ? { confirmOverwrite: true } : {}) },
      nextMode === 'no_main_light'
        ? '已切换为无主灯方案并同步报价'
        : '已切换为有主灯方案并同步报价',
      () => setLightingMode(prevMode),
    )
  }

  function handleOpenSwapForQuoteItem(item: {
    deviceType?: string | null
    productId?: string | null
    name: string
    quantity: number
    unit: string
    pendingPrice: boolean
  }) {
    if (!item.deviceType) return
    const moduleKey = moduleKeyOfDeviceType(item.deviceType)
    const candidates = getCatalogCandidates(item.deviceType, plannerCatalog, ecosystem)
    setSwapLine({
      lineKey: item.deviceType,
      deviceType: item.deviceType,
      deviceLabel: item.name,
      moduleKey,
      roomSummary: '',
      quantity: item.quantity,
      unit: item.unit,
      productId: item.productId ?? null,
      productName: item.name,
      sku: '',
      brand: null,
      unitPriceYuan: null,
      subtotalYuan: null,
      pricePending: item.pendingPrice,
      imageUrl: null,
      hasJdLink: false,
      hasTaobaoUrl: false,
      hasTaobaoTpwd: false,
      candidateCount: candidates.length,
    })
  }

  useEffect(() => {
    if (effectiveSummary.planner?.enabledCategories) {
      setEnabledCategories(effectiveSummary.planner.enabledCategories)
    }
    if (effectiveSummary.planner?.lightingMode) {
      setLightingMode(effectiveSummary.planner.lightingMode)
    }
  }, [effectiveSummary.planner])

  async function handleExportEnabledBundle() {
    setSavingPlanner(true)
    try {
      const res = await fetch(`/api/express/planner/${encodeURIComponent(data.id)}`, {
        cache: 'no-store',
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        state?: {
          projectName: string
          sheetWidth: number
          sheetHeight: number
          rooms: PlannerRoom[]
          points: PlannerPoint[]
          enabledCategories: PlannerModuleKey[]
          quote: ReturnType<typeof computeModularQuote>
        }
      } | null
      if (!res.ok || !json?.ok || !json.state) {
        showToast({ body: '获取最新方案数据失败，请稍后重试', type: 'error' })
        return
      }
      const st = json.state
      const enabledSet = new Set(st.enabledCategories)
      const activePoints = st.points.filter((p) => enabledSet.has(p.moduleKey))
      const svg = buildPlanSvg(
        st.rooms,
        activePoints,
        st.projectName || data.displayName,
        st.sheetWidth,
        st.sheetHeight,
      )
      triggerFileDownload(svg, `${data.displayName}-2D点位图.svg`, 'image/svg+xml;charset=utf-8')
      triggerFileDownload(
        buildQuoteCsv(st.quote, st.projectName || data.displayName),
        `${data.displayName}-报价单.csv`,
        'text/csv;charset=utf-8',
      )
      showToast({ body: '已导出当前勾选类别的 2D 点位图（SVG）与报价单（CSV）' })
    } catch {
      showToast({ body: '网络异常，导出失败', type: 'error' })
    } finally {
      setSavingPlanner(false)
    }
  }

  function handleToggleArchive() {
    if (archiving) return
    startArchive(async () => {
      const res = await setProjectArchived(data.id, !archived)
      if (!res.ok) {
        showToast({ body: res.error, type: 'error' })
        return
      }
      showToast({ body: archived ? '项目已恢复为进行中' : '项目已归档' })
      router.refresh()
    })
  }

  if (editing) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <ProjectForm initial={form} owners={owners} onSaved={closeEditor} onCancel={closeEditor} />
        {danger}
      </div>
    )
  }

  const metaLine =
    [data.customerName, data.community, data.platform].filter(Boolean).join(' · ') ||
    `更新于 ${data.updated}`

  const primaryQuote = effectiveSummary.quotes.primary
  const selfOverviewPath = `/projects/${data.id}`
  const quoteEditHref = `/projects/${data.id}/quotes`
  const quotePrintHref = primaryQuote
    ? appendReturnTo(`/print/quotes/${primaryQuote.id}`, selfOverviewPath)
    : quoteEditHref
  const proposalPageHref = `/projects/${data.id}/proposal`
  const proposalTemplate =
    resolveProposalTemplate(data.proposalTemplate)?.value ?? DEFAULT_PROPOSAL_TEMPLATE
  const proposalQuery = new URLSearchParams({ template: proposalTemplate })
  if (primaryQuote) proposalQuery.set('quoteId', primaryQuote.id)
  const proposalPrintHref = appendReturnTo(
    `/print/projects/${data.id}/proposal?${proposalQuery.toString()}`,
    selfOverviewPath,
  )
  const proposalEmbedHref = `/print/projects/${data.id}/proposal?${proposalQuery.toString()}&embed=1`
  const canPreviewProposal = proposalEnabled && effectiveSummary.pointCount > 0

  return (
    <div className={cn(WORKBENCH_PAGE_CLASS, 'flex-1')}>
      {/* 1. 单行极简页头 */}
      <header
        data-slot="overview-minimal-header"
        className="flex flex-wrap items-center justify-between gap-4 pt-1"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className={cn(WORKBENCH_SECTION_HEADING_CLASS, 'truncate')}>{data.displayName}</h1>
            <Badge variant={data.stage.variant} label={data.stage.label} />
          </div>
          <p className="truncate text-sm text-muted-foreground">{metaLine}</p>
        </div>

        {!readOnly || canArchive ? (
          <div className="flex shrink-0 items-center gap-2">
            {readOnly ? null : (
              <Button
                ref={editButton}
                variant="secondary"
                size="sm"
                onClick={() => setEditing(true)}
                icon={<Pencil />}
                label="编辑信息"
              />
            )}
            {canArchive ? (
              <DropdownMenu
                placement="below"
                alignment="end"
                menuWidth="10rem"
                items={[
                  {
                    id: archived ? 'restore-project' : 'archive-project',
                    label: (
                      <span className="flex items-center gap-2">
                        {archived ? (
                          <ArchiveRestore className="size-4 text-muted-foreground" />
                        ) : (
                          <Archive className="size-4 text-muted-foreground" />
                        )}
                        <span>{archived ? '恢复项目' : '归档项目'}</span>
                      </span>
                    ),
                    onClick: handleToggleArchive,
                  },
                ]}
                renderTrigger={(triggerProps) => (
                  <IconButton
                    {...triggerProps}
                    size="sm"
                    variant="secondary"
                    label="更多项目操作"
                    icon={<MoreHorizontal />}
                    data-slot="overview-more-menu"
                  />
                )}
              />
            ) : null}
          </div>
        ) : null}
      </header>

      {/* 2. 首屏主视觉舞台（2D 平面与点位 + 极简类别勾选 / 3D 空间视图） */}
      <OverviewVisualBoard
        projectId={data.id}
        projectName={data.displayName}
        summary={effectiveSummary}
        twinPayloadsBySheetId={twinPayloadsBySheetId}
        enabledCategories={effectiveSummary.planner ? enabledCategories : undefined}
        lightingMode={lightingMode}
        savingCategories={savingPlanner}
        readOnly={readOnly}
        onToggleCategory={handleToggleCategory}
        onSwitchLighting={(next) => handleSwitchLighting(next, false)}
      />

      {/* 3. 下方双栏极简预览区（仅报价单预览 + 方案预览 2 张精致大卡） */}
      <section
        aria-label="报价与方案预览"
        data-slot="overview-dual-preview"
        className="grid gap-6 lg:grid-cols-2"
      >
        {/* 左卡 · 报价单预览 */}
        <Card
          padding={0}
          data-slot="overview-quote-card"
          className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80 transition-colors hover:ring-border-strong"
        >
          <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="text-sm font-medium tracking-[-0.01em] text-foreground">报价单预览</h2>
              {primaryQuote ? (
                <Badge variant={primaryQuote.statusVariant} label={primaryQuote.statusLabel} />
              ) : null}
            </div>
            <Button
              variant="secondary"
              size="sm"
              href={quoteEditHref}
              icon={<Pencil className="size-3.5" />}
              label="编辑"
              data-slot="overview-quote-edit-btn"
            />
          </div>

          {primaryQuote ? (
            <>
              <div className="px-6 pb-5">
                <p className="truncate text-xs text-muted-foreground">{primaryQuote.title}</p>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <p
                    data-slot="overview-quote-total"
                    className="font-mono text-3xl leading-none font-semibold tracking-[-0.03em] text-foreground tabular-nums"
                  >
                    {primaryQuote.totalDisplay}
                  </p>
                  {primaryQuote.pendingPriceCount > 0 ? (
                    <span className="text-xs font-medium text-warning tabular-nums">
                      含 {primaryQuote.pendingPriceCount} 项待定价
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                  {primaryQuote.itemCount > 0
                    ? `${primaryQuote.totalQuantity} 件设备 · ${primaryQuote.itemCount} 项明细`
                    : '空白草稿 · 尚未添加设备'}
                  {effectiveSummary.quotes.count > 1
                    ? ` · 共 ${effectiveSummary.quotes.count} 份报价`
                    : ''}
                </p>
              </div>

              <div className="flex-1 border-t border-border/60 px-6 py-4">
                {primaryQuote.previewItems.length > 0 ? (
                  <ul className="divide-y divide-border/50">
                    {primaryQuote.previewItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-foreground">{item.name}</span>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {!readOnly && item.deviceType && plannerCatalog.length > 0 ? (
                              <button
                                type="button"
                                data-slot={`overview-swap-product-${item.deviceType}`}
                                disabled={savingPlanner}
                                onClick={() => handleOpenSwapForQuoteItem(item)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground ring-1 ring-border/70 transition-colors hover:bg-muted disabled:opacity-50"
                              >
                                <ArrowUpDown className="size-3" />
                                <span>{item.pendingPrice ? '选择在售商品' : '更换商品'}</span>
                              </button>
                            ) : null}
                            {item.productId &&
                            (item.hasJdLink || item.hasTaobaoUrl || item.hasTaobaoTpwd) ? (
                              <ProductBuyLinks
                                productId={item.productId}
                                productName={item.name}
                                hasJd={item.hasJdLink}
                                hasTaobaoUrl={item.hasTaobaoUrl}
                                hasTaobaoTpwd={item.hasTaobaoTpwd}
                                size="xs"
                              />
                            ) : null}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          ×{item.quantity}
                        </span>
                        <span
                          className={cn(
                            'w-24 shrink-0 text-right font-mono text-xs font-medium tabular-nums',
                            item.pendingPrice ? 'text-warning' : 'text-foreground',
                          )}
                        >
                          {item.subtotalDisplay}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-4 text-xs text-muted-foreground">
                    该报价单尚无设备明细，点击下方进入报价单补充型号与价格。
                  </p>
                )}
                {primaryQuote.itemCount > primaryQuote.previewItems.length ? (
                  <p className="mt-3 text-xs text-muted-foreground tabular-nums">
                    另有 {primaryQuote.itemCount - primaryQuote.previewItems.length}{' '}
                    项设备明细，点击查看完整报价单
                  </p>
                ) : null}
              </div>

              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-subtle/35 px-6 py-3">
                <button
                  type="button"
                  data-slot="overview-export-bundle-btn"
                  onClick={handleExportEnabledBundle}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                >
                  <FileSpreadsheet className="size-3.5" />
                  <Download className="size-3" />
                  <span>导出报价与点位图</span>
                </button>
                <Link
                  href={quotePrintHref}
                  data-slot="overview-quote-print-link"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-foreground transition-colors outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <Printer className="size-3.5 text-muted-foreground" />
                  <span>进入打印页</span>
                  <ArrowUpRight className="size-3.5 text-muted-foreground" />
                </Link>
              </div>
            </>
          ) : (
            <div
              data-slot="overview-quote-empty"
              className="flex flex-1 flex-col items-center justify-center border-t border-border/60 px-6 py-12 text-center"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-subtle text-muted-foreground ring-1 ring-border/70">
                <ReceiptText className="size-4" />
              </span>
              <p className="mt-4 text-sm font-medium text-foreground">尚未生成报价单</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                依据当前点位图自动匹配型号与数量，生成清晰可打印的设备报价单。
              </p>
              <div className="mt-5">
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${data.id}/quotes`}
                  label="去生成报价单"
                />
              </div>
            </div>
          )}
        </Card>

        {/* 右卡 · 方案预览（纯净直出本项目真实方案书画册，零无关杂项） */}
        <Card
          padding={0}
          data-slot="overview-proposal-card"
          className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80 transition-colors hover:ring-border-strong"
        >
          <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
            <h2 className="text-sm font-medium tracking-[-0.01em] text-foreground">方案预览</h2>
            <Link
              href={canPreviewProposal ? proposalPrintHref : proposalPageHref}
              data-slot="overview-proposal-full-link"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span>{canPreviewProposal ? '完整方案书' : '方案页'}</span>
              <ArrowUpRight className="size-3.5" />
            </Link>
          </div>

          {canPreviewProposal ? (
            <>
              <div className="flex flex-1 flex-col px-5 pb-5">
                <ScaledDeckIframe
                  src={proposalEmbedHref}
                  nativeWidth={1480}
                  title={`${data.displayName} · 方案书预览`}
                  dataSlot="overview-proposal-iframe-host"
                  className="h-auto min-h-[372px] flex-1 sm:h-auto lg:h-auto"
                  loadingText="正在加载本项目真实方案书…"
                />
              </div>

              <Link
                href={proposalPageHref}
                className="mt-auto flex items-center justify-between border-t border-border/60 bg-subtle/35 px-6 py-3.5 text-xs font-medium text-foreground transition-colors outline-none hover:bg-subtle/75 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
              >
                <span>进入完整方案页</span>
                <ArrowUpRight className="size-3.5 text-muted-foreground" />
              </Link>
            </>
          ) : (
            <div
              data-slot="overview-proposal-empty"
              className="flex flex-1 flex-col items-center justify-center border-t border-border/60 px-6 py-12 text-center"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-subtle text-muted-foreground ring-1 ring-border/70">
                <BookOpen className="size-4" />
              </span>
              <p className="mt-4 text-sm font-medium text-foreground">尚未生成方案书</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                完成设备点位布置后，此处将直接呈现本项目实时方案书画册。
              </p>
              <div className="mt-5">
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${data.id}/point-map`}
                  label="去布置点位"
                />
              </div>
            </div>
          )}
        </Card>
      </section>

      {/* 底部服务横幅组：内容少时沉稳贴底，内容多时自然跟在最下方滚动 */}
      <div data-slot="page-bottom-service-banners" className="mt-auto flex flex-col gap-3 pt-8">
        {/* 克制融入的「¥20 专家 1 对 1 审方案改报价」私域转化入口 */}
        <ExpertReviewEntry
          projectId={data.id}
          projectName={data.displayName}
          shareToken={shareToken}
          shareEnabled={shareEnabled}
          editable={!readOnly}
          variant="banner"
        />

        {/* 克制融入的「自主出价发安装调试单」入口 */}
        {!readOnly ? (
          <InstallOrderEntry
            projectId={data.id}
            cats={plannerEnabledCategoriesToInstallOrder(
              enabledCategories.length > 0 ? enabledCategories : PLANNER_MODULE_KEYS,
            )}
            from={selfOverviewPath}
            variant="banner"
          />
        ) : null}
      </div>

      {swapLine ? (
        <SwapProductDialog
          swapLine={swapLine}
          candidates={getCatalogCandidates(swapLine.deviceType, plannerCatalog, ecosystem)}
          onClose={() => setSwapLine(null)}
          onSelect={(cand) => {
            const targetType = swapLine.deviceType
            setSwapLine(null)
            void patchPlanner(
              { swap: { deviceType: targetType, productId: cand.id } },
              `已更换为「${cand.name}」，点位与报价已同步`,
            )
          }}
        />
      ) : null}

      {confirmOverwriteLighting ? (
        <Dialog
          isOpen
          onOpenChange={(open) => {
            if (!open) setConfirmOverwriteLighting(null)
          }}
          aria-label="确认重新布设点位"
          width="min(92vw, 440px)"
          padding={0}
        >
          <div className="space-y-4 p-5">
            <h3 className="text-sm font-semibold text-foreground">确认重新布设照明点位？</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              当前图纸包含手工或 AI 识别点位。切换为「
              {confirmOverwriteLighting === 'no_main_light' ? '无主灯' : '有主灯'}
              」方案将重新布设点位并同步更新草稿报价单。
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                label="取消"
                onClick={() => setConfirmOverwriteLighting(null)}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                label="确认覆盖"
                onClick={() => {
                  const target = confirmOverwriteLighting
                  setConfirmOverwriteLighting(null)
                  handleSwitchLighting(target, true)
                }}
              />
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
