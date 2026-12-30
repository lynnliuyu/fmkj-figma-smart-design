'use client'

import '../demo-detail.css'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Pencil,
  Printer,
  Sparkles,
  X,
} from 'lucide-react'
import Image from 'next/image'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Overview2dLightbox } from '@/app/(frontend)/(workspace)/projects/[id]/overview-2d-lightbox'
import { Overview2dStage } from '@/app/(frontend)/(workspace)/projects/[id]/overview-2d-stage'
import { OverviewCategoryFilterBar } from '@/app/(frontend)/(workspace)/projects/[id]/overview-planner-bar'
import { SwapProductDialog } from '@/app/(frontend)/express/_components/owner-planner-dialogs'
import { WECHAT_CONTACT_QR_URL } from '@/components/wechat-contact-dialog'
import { IcpFilingLink } from '@/components/landing/landing-chrome'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { ScaledDeckIframe } from '@/components/scaled-deck-iframe'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import {
  buildDemoPrintHref,
  computeDemoProjectState,
  resolveDemoOverviewBack,
  type DemoBackPath,
  type DemoHouseSlug,
} from '@/lib/demo-project-overview'
import {
  buildPlanSvg,
  buildQuoteCsv,
  getCatalogCandidates,
  type PlannerCatalogItem,
  type PlannerEcosystem,
  type PlannerModuleKey,
  type PlannerQuoteLine,
} from '@/lib/owner-planner'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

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

/**
 * 官网示例项目详情页（110㎡ 平层 / 180㎡ 独栋，Issue #801）：
 * 100% 复用 #799 极简项目详情页视觉骨架与交互：
 * 1. 单行克制页头 + 精确「从哪儿进、后退就回哪儿」返回入口；
 * 2. 首屏大舞台：2D 平面与点位（零交叉外引线 + 商品实图 + 高清放大 Lightbox）｜ 3D 空间视图 + 类别勾选实时联动；
 * 3. 下方双栏极简预览：左卡「报价单预览」（真实在售产品库公开零售价）+ 右卡「方案预览」；
 * 4. 底部极克制「¥20 专家审方案」与「开始创作我家方案」。
 */
export function DemoProjectOverview({
  slug,
  catalog,
  initialCandidateCounts,
  returnFrom,
  initialEcosystem = 'mijia',
}: {
  slug: DemoHouseSlug
  catalog: PlannerCatalogItem[]
  /** 精简 SSR 模式下各设备类型的真实候选总数；按需拉取全量候选后自动以真实列表长度为准 */
  initialCandidateCounts?: Record<string, number>
  returnFrom?: string | null
  initialEcosystem?: PlannerEcosystem
}) {
  const backLink = resolveDemoOverviewBack(slug, returnFrom)
  const [ecosystem, setEcosystem] = useState<PlannerEcosystem>(initialEcosystem)
  const [mode, setMode] = useState<'2d' | '3d'>('2d')
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [expertOpen, setExpertOpen] = useState(false)
  const [editingQuote, setEditingQuote] = useState(false)
  const [selectedOverrides, setSelectedOverrides] = useState<Record<string, string>>({})
  const [swapLine, setSwapLine] = useState<PlannerQuoteLine | null>(null)
  const [enabledCategories, setEnabledCategories] = useState<PlannerModuleKey[] | undefined>(
    undefined,
  )
  const [fullCatalog, setFullCatalog] = useState<PlannerCatalogItem[] | null>(
    initialCandidateCounts ? null : catalog,
  )
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const inFlightRef = useRef<Promise<PlannerCatalogItem[] | null> | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const activeCatalog = fullCatalog ?? catalog

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      inFlightRef.current = null
    }
  }, [])

  const fetchHouseCatalog = (force = false): Promise<PlannerCatalogItem[] | null> => {
    if (fullCatalog) {
      setCatalogError(null)
      return Promise.resolve(fullCatalog)
    }
    if (!force && inFlightRef.current) {
      return inFlightRef.current
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller
    setCatalogLoading(true)
    setCatalogError(null)

    const promise = (async (): Promise<PlannerCatalogItem[] | null> => {
      try {
        const qs = new URLSearchParams({ house: slug })
        const res = await fetch(`/api/demo/catalog?${qs.toString()}`, {
          signal: controller.signal,
        })
        if (controller.signal.aborted || seq !== requestSeqRef.current) return null
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as { items?: unknown } | null
        if (controller.signal.aborted || seq !== requestSeqRef.current) return null
        if (!data || !Array.isArray(data.items)) {
          throw new Error('Invalid catalog payload')
        }
        const items = data.items as PlannerCatalogItem[]
        if (items.length === 0 && catalog.length > 0) {
          throw new Error('Empty catalog response')
        }
        setFullCatalog(items)
        setCatalogError(null)
        return items
      } catch {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return null
        setCatalogError('产品候选加载失败，请点击重试')
        return null
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightRef.current = null
          abortControllerRef.current = null
          setCatalogLoading(false)
        }
      }
    })()

    inFlightRef.current = promise
    return promise
  }

  const state = useMemo(
    () =>
      computeDemoProjectState(
        slug,
        activeCatalog,
        ecosystem,
        enabledCategories,
        selectedOverrides,
        fullCatalog ? undefined : initialCandidateCounts,
      ),
    [
      slug,
      activeCatalog,
      ecosystem,
      enabledCategories,
      selectedOverrides,
      fullCatalog,
      initialCandidateCounts,
    ],
  )
  const [selectedFloorId, setSelectedFloorId] = useState<string>(state.floors[0]?.id ?? '')
  const activeFloor = state.floors.find((f) => f.id === selectedFloorId) ?? state.floors[0] ?? null

  const twinViewportRef = useRef<Twin3dIframeHandle>(null)
  const frameless = useTwin3dFramelessState(twinViewportRef)
  const { resetForReload } = frameless

  useEffect(() => {
    resetForReload()
  }, [mode, slug, resetForReload])

  function handleToggleCategory(key: PlannerModuleKey) {
    setEnabledCategories((prev) => {
      const base = prev ?? state.presentCategories
      return base.includes(key) ? base.filter((k) => k !== key) : [...base, key]
    })
  }

  function handleExportBundle() {
    const svg = buildPlanSvg(
      state.exportRooms,
      state.exportPoints,
      state.spec.title,
      state.floors[0]?.width ?? 1000,
      state.floors[0]?.height ?? 680,
    )
    triggerFileDownload(svg, `${state.spec.title}-2D点位图.svg`, 'image/svg+xml;charset=utf-8')
    triggerFileDownload(
      buildQuoteCsv(state.quote, state.spec.title),
      `${state.spec.title}-报价单.csv`,
      'text/csv;charset=utf-8',
    )
  }

  const fromParam: DemoBackPath = slug === '180' ? '/demo/180' : '/demo/110'
  const printQuoteHref = buildDemoPrintHref('quote', {
    house: slug,
    eco: ecosystem,
    mode: 'owner',
    from: fromParam,
    enabledCategories: state.enabledCategories,
    presentCategories: state.presentCategories,
    overrides: selectedOverrides,
  })
  const printProposalHref = buildDemoPrintHref('proposal', {
    house: slug,
    eco: ecosystem,
    from: fromParam,
    enabledCategories: state.enabledCategories,
    presentCategories: state.presentCategories,
    overrides: selectedOverrides,
  })
  const embedProposalHref = buildDemoPrintHref('proposal', {
    house: slug,
    eco: ecosystem,
    from: fromParam,
    enabledCategories: state.enabledCategories,
    presentCategories: state.presentCategories,
    overrides: selectedOverrides,
    embed: true,
  })
  const hasAnyPricedItem = state.quote.totalPriceYuan > 0
  const pricedLines = state.quote.lines.filter((l) => !l.pricePending)
  const visiblePreviewLines = state.quote.lines.slice(0, 7)

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* 顶部极简返回与主行动条 */}
      <div className="desktop-demo-header desktop-drag-region">
        <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 lg:px-8">
          <nav
            aria-label="示例项目导航"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <Link
              href={backLink.href}
              data-slot="demo-back-link"
              className="inline-flex items-center gap-1.5 rounded-full bg-subtle/70 px-3 py-1.5 text-xs font-medium text-foreground ring-1 ring-border/75 transition-colors hover:bg-subtle"
            >
              <ArrowLeft className="size-3.5" />
              <span>{backLink.label}</span>
            </Link>

            <Link
              href="/express"
              className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3.5 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
            >
              <Sparkles className="size-3.5" />
              <span>开始创作我家方案</span>
            </Link>
          </nav>
        </div>
      </div>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-12 sm:px-6 lg:px-8">
        {/* 1. 单行极简页头 */}
        <header
          data-slot="overview-minimal-header"
          className="flex flex-wrap items-center justify-between gap-4"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-2xl font-semibold tracking-[-0.025em] text-foreground">
                {state.spec.title}
              </h1>
              <Badge variant="info" label="示例项目" />
            </div>
            <p className="truncate text-sm text-muted-foreground">{state.spec.metaLine}</p>
          </div>

          <div data-slot="demo-ecosystem-switcher" className="shrink-0">
            <SegmentedControl
              label="切换生态产品库"
              size="sm"
              layout="hug"
              value={ecosystem}
              onChange={(next) => {
                const nextEco = next === 'aqara' ? 'aqara' : 'mijia'
                setEcosystem(nextEco)
                setSelectedOverrides({})
                if (!fullCatalog) void fetchHouseCatalog()
              }}
            >
              <SegmentedControlItem value="mijia" label="米家实战版" />
              <SegmentedControlItem value="aqara" label="Aqara 旗舰版" />
            </SegmentedControl>
          </div>
        </header>

        {/* 2. 首屏主视觉大舞台（2D 平面与点位 + 极简类别勾选 / 3D 空间视图） */}
        <section
          aria-label="示例项目空间主视图"
          data-slot="overview-visual-board"
          className="min-w-0"
        >
          <Card
            padding={0}
            className="overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5 sm:px-6">
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <div data-slot="overview-stage-mode-switcher">
                  <SegmentedControl
                    label="切换 2D 与 3D 视图"
                    size="sm"
                    layout="hug"
                    value={mode}
                    onChange={(next) => setMode(next === '3d' ? '3d' : '2d')}
                  >
                    <SegmentedControlItem value="2d" label="2D 平面与点位" />
                    <SegmentedControlItem value="3d" label="3D 空间视图" />
                  </SegmentedControl>
                </div>

                {state.floors.length > 1 ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="hidden h-4 w-px bg-border/70 sm:inline-block"
                    />
                    <div
                      role="radiogroup"
                      aria-label="切换楼层"
                      data-slot="overview-floor-switcher"
                      className="flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none]"
                    >
                      {state.floors.map((floor) => {
                        const selected = activeFloor?.id === floor.id
                        return (
                          <button
                            key={floor.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setSelectedFloorId(floor.id)}
                            className={cn(
                              'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                              selected
                                ? 'bg-foreground text-background'
                                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                            )}
                          >
                            {floor.floorTag}
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {mode === '2d' && activeFloor ? (
                  <span className="hidden text-xs text-muted-foreground tabular-nums md:inline">
                    {activeFloor.pointCount} /{' '}
                    {state.floorSummaries.find((s) => s.id === activeFloor.id)?.totalPoints ??
                      activeFloor.pointCount}{' '}
                    个点位
                  </span>
                ) : null}
                <Link
                  href={state.spec.backHref}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                >
                  <span>{mode === '3d' ? '在首页全屏体验' : '查看 3D 展厅'}</span>
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </div>

            {mode === '2d' && state.presentCategories.length > 0 ? (
              <OverviewCategoryFilterBar
                presentCategories={state.presentCategories}
                enabledCategories={state.enabledCategories}
                countsByCategory={state.countsByCategory}
                lightingMode="no_main_light"
                saving={false}
                readOnly={false}
                onToggleCategory={handleToggleCategory}
              />
            ) : null}

            {mode === '2d' && activeFloor ? (
              <Overview2dStage
                floor={activeFloor}
                allowZoomTrigger
                onOpenLightbox={() => setLightboxOpen(true)}
              />
            ) : (
              <Twin3dFramelessStage
                controller={frameless}
                density="card"
                dataSlot="overview-stage-3d"
                className="h-115 w-full lg:h-135"
              >
                <Twin3dIframeViewport
                  ref={twinViewportRef}
                  key={state.spec.planId}
                  mode="hero"
                  hud="frameless"
                  payload={null}
                  plan={state.spec.planId}
                  shareTitle={state.spec.title}
                  initialViewMode="3d"
                  initialTheme="night"
                  interactive
                  intro={false}
                  className="h-full w-full rounded-none border-0 bg-transparent"
                  iframeClassName="block h-full w-full border-0 lg:h-full"
                  onReady={frameless.handleReady}
                  onViewModeChanged={frameless.handleViewModeChanged}
                  onSmartPanelStateChange={frameless.handleSmartPanelStateChange}
                  onFirstPersonTourStateChange={frameless.handleFirstPersonTourStateChange}
                />
              </Twin3dFramelessStage>
            )}
          </Card>
        </section>

        {/* 3. 下方双栏极简预览（左卡：报价单预览 ｜ 右卡：方案预览） */}
        <section
          aria-label="报价与方案预览"
          data-slot="overview-dual-preview"
          className="grid gap-6 lg:grid-cols-2"
        >
          {/* 左卡 · 报价单预览 */}
          <Card
            padding={0}
            data-slot="overview-quote-card"
            className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
          >
            <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="text-sm font-medium tracking-[-0.01em] text-foreground">
                  报价单预览
                </h2>
                <Badge variant="neutral" label="实时在售目录价" />
              </div>
              <Button
                type="button"
                variant={editingQuote ? 'primary' : 'secondary'}
                size="sm"
                data-slot="demo-quote-edit-btn"
                aria-pressed={editingQuote}
                icon={
                  editingQuote ? <Check className="size-3.5" /> : <Pencil className="size-3.5" />
                }
                label={editingQuote ? '完成编辑' : '编辑'}
                onClick={() => setEditingQuote((prev) => !prev)}
              />
            </div>

            <div className="px-6 pb-5">
              <p className="truncate text-xs text-muted-foreground">
                {state.spec.title} · {state.quote.ecosystemLabel}
              </p>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <p
                  data-slot="overview-quote-total"
                  className="font-mono text-3xl leading-none font-semibold tracking-[-0.03em] text-foreground tabular-nums"
                >
                  {hasAnyPricedItem ? yuan(state.quote.totalPriceYuan) : '待选型'}
                </p>
                {state.quote.pendingLineCount > 0 ? (
                  <span className="text-xs font-medium text-warning tabular-nums">
                    含 {state.quote.pendingLineCount} 项待选型
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                当前勾选 {state.quote.totalDevices} 个点位 · {state.quote.lines.length} 类设备
                {pricedLines.length > 0 ? ` · 仅汇总已定价在售型号` : ' · 产品库暂未上架匹配型号'}
              </p>
              {catalogLoading ? (
                <p role="status" className="mt-1.5 text-xs text-muted-foreground">
                  正在加载实时在售候选商品…
                </p>
              ) : null}
              {catalogError ? (
                <p role="alert" className="mt-1.5 flex items-center gap-2 text-xs text-destructive">
                  <span>{catalogError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchHouseCatalog(true)}
                    className="cursor-pointer font-medium underline underline-offset-2"
                  >
                    重试
                  </button>
                </p>
              ) : null}
            </div>

            <div className="flex-1 border-t border-border/60 px-6 py-4">
              {visiblePreviewLines.length > 0 ? (
                <ul className="divide-y divide-border/50">
                  {visiblePreviewLines.map((line) => (
                    <li
                      key={line.lineKey}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-foreground">{line.deviceLabel}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {line.brand ? `${line.brand} · ` : ''}
                          {line.productName}
                        </span>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {editingQuote ? (
                            <button
                              type="button"
                              data-slot={`demo-swap-product-${line.deviceType}`}
                              onClick={() => {
                                setSwapLine(line)
                                if (!fullCatalog) void fetchHouseCatalog()
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground ring-1 ring-border/70 transition-colors hover:bg-muted"
                            >
                              <ArrowUpDown className="size-3" />
                              <span>{line.pricePending ? '选择在售商品' : '更换商品'}</span>
                            </button>
                          ) : null}
                          {line.productId &&
                          (line.hasJdLink || line.hasTaobaoUrl || line.hasTaobaoTpwd) ? (
                            <ProductBuyLinks
                              productId={line.productId}
                              productName={line.productName}
                              hasJd={line.hasJdLink}
                              hasTaobaoUrl={line.hasTaobaoUrl}
                              hasTaobaoTpwd={line.hasTaobaoTpwd}
                              size="xs"
                            />
                          ) : null}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        ×{line.quantity}
                      </span>
                      <span
                        className={cn(
                          'w-24 shrink-0 text-right font-mono text-xs font-medium tabular-nums',
                          line.pricePending ? 'text-warning' : 'text-foreground',
                        )}
                      >
                        {line.pricePending || line.subtotalYuan === null
                          ? '待选型'
                          : yuan(line.subtotalYuan)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  当前未勾选任何设备类别，点击上方类别标签即可实时恢复点位与报价。
                </p>
              )}
              {state.quote.lines.length > visiblePreviewLines.length ? (
                <p className="mt-3 text-xs text-muted-foreground tabular-nums">
                  另有 {state.quote.lines.length - visiblePreviewLines.length} 类设备，可导出 CSV
                  查看完整明细
                </p>
              ) : null}
            </div>

            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-subtle/35 px-6 py-3">
              <button
                type="button"
                data-slot="demo-export-bundle-btn"
                onClick={handleExportBundle}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
              >
                <FileSpreadsheet className="size-3.5" />
                <Download className="size-3" />
                <span>导出当前勾选清单与 2D 图</span>
              </button>
              <Link
                href={printQuoteHref}
                data-slot="demo-print-quote-link"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
              >
                <Printer className="size-3.5 text-muted-foreground" />
                <span>进入打印页</span>
                <ArrowUpRight className="size-3.5 text-muted-foreground" />
              </Link>
            </div>
          </Card>

          {/* 右卡 · 方案预览 */}
          <Card
            padding={0}
            data-slot="overview-proposal-card"
            className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
          >
            <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
              <h2 className="text-sm font-medium tracking-[-0.01em] text-foreground">方案预览</h2>
              <Link
                href={printProposalHref}
                data-slot="demo-print-proposal-link"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <span>完整方案书</span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>

            <div className="flex flex-1 flex-col px-5 pb-5">
              <ScaledDeckIframe
                src={embedProposalHref}
                nativeWidth={1480}
                title={`${state.spec.title} · 方案书预览`}
                dataSlot="overview-proposal-iframe-host"
                className="demo-detail-deck-host"
                loadingText={`正在加载 ${state.spec.title} 方案书…`}
              />
            </div>

            <Link
              href={printProposalHref}
              className="mt-auto flex items-center justify-between border-t border-border/60 bg-subtle/35 px-6 py-3.5 text-xs font-medium text-foreground transition-colors hover:bg-subtle/75"
            >
              <span>打开完整可打印方案书</span>
              <ArrowUpRight className="size-3.5 text-muted-foreground" />
            </Link>
          </Card>
        </section>

        {/* 底部极克制转化条 */}
        <section
          aria-label="专属咨询与开始创作"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-subtle/45 px-6 py-4 ring-1 ring-border/70"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-foreground">
              喜欢这套方案？为自己家也免费画一份
            </p>
            <p className="text-xs text-muted-foreground">
              上传户型图即可自动布置 2D 点位并生成清单，如需人工把关可预约专家 1 对 1 审方案。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<MessageCircle className="size-3.5" />}
              label="¥20 专家审方案"
              onClick={() => setExpertOpen(true)}
            />
            <Button
              variant="primary"
              size="sm"
              href="/express"
              icon={<Sparkles className="size-3.5" />}
              label="开始创作我家方案"
            />
          </div>
        </section>

        <footer className="pt-2 text-center text-xs text-muted-foreground">
          <IcpFilingLink />
        </footer>
      </main>

      <Overview2dLightbox
        open={lightboxOpen}
        projectName={state.spec.title}
        floors={state.floors}
        selectedFloorId={activeFloor?.id ?? ''}
        onSelectFloor={setSelectedFloorId}
        onClose={() => setLightboxOpen(false)}
      />

      {swapLine ? (
        <SwapProductDialog
          swapLine={swapLine}
          candidates={getCatalogCandidates(swapLine.deviceType, activeCatalog, ecosystem)}
          loading={!fullCatalog && catalogLoading}
          error={!fullCatalog ? catalogError : null}
          onRetry={
            !fullCatalog
              ? () => {
                  void fetchHouseCatalog(true)
                }
              : undefined
          }
          onClose={() => setSwapLine(null)}
          onSelect={(cand) => {
            setSelectedOverrides((prev) => ({ ...prev, [swapLine.deviceType]: cand.id }))
            setSwapLine(null)
          }}
        />
      ) : null}

      {expertOpen ? (
        <Dialog
          isOpen
          onOpenChange={(open) => {
            if (!open) setExpertOpen(false)
          }}
          aria-label="¥20 专家 1 对 1 审方案改报价"
          width="min(92vw, 420px)"
          padding={0}
        >
          <div className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground">¥20 专家 1 对 1 审方案</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  扫码添加「智能玩家-L宇」，发送你的户型图或方案链接，获取点位复核与配单建议。
                </p>
              </div>
              <IconButton
                size="sm"
                variant="ghost"
                label="关闭弹窗"
                icon={<X className="size-4" />}
                onClick={() => setExpertOpen(false)}
              />
            </div>
            <div className="mx-auto w-56 overflow-hidden rounded-xl bg-white p-2 ring-1 ring-border/70">
              <Image
                src={WECHAT_CONTACT_QR_URL}
                alt="微信咨询 · 智能玩家-L宇"
                width={888}
                height={1131}
                unoptimized
                className="h-auto w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
