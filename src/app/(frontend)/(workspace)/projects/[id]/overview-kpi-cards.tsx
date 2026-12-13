'use client'

import Link from 'next/link'
import {
  ArrowUpRight,
  Box,
  FileCheck2,
  Globe,
  Lock,
  MapPinned,
  ReceiptText,
  Share2,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Card } from '@astryxdesign/core/Card'
import { FINAL_QUOTE_SOURCE_LABEL } from '@/lib/deliverables'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

import type { ProjectVisualOverview } from './overview-summary'

const KPI_CARD_CLASS =
  'flex h-full flex-col justify-between rounded-2xl border-0 bg-card p-5 text-card-foreground shadow-xs ring-1 ring-border transition-all duration-150 group-hover:ring-border-strong group-hover:shadow-sm'

/** 顶部 4 项核心指标概览卡（`twin3dEnabled=false` 时自动收敛为 3 列）。 */
export function OverviewKpiCards({
  projectId,
  summary,
}: {
  projectId: string
  summary: ProjectVisualOverview
}) {
  const { twin3d, quotes, contract, share } = summary
  const primaryQuote = quotes.primary
  const quoteHref = primaryQuote
    ? `/projects/${projectId}/quotes/${primaryQuote.id}`
    : `/projects/${projectId}/quotes`
  const quoteSourceLabel = quotes.primarySource
    ? FINAL_QUOTE_SOURCE_LABEL[quotes.primarySource]
    : null

  const twin3dMetric =
    twin3d.totalFloors === 0
      ? '待上传底图'
      : twin3d.readyFloors > 0
        ? `${twin3d.readyFloors}/${twin3d.totalFloors} 层就绪`
        : '待生成'

  const twin3dSub =
    twin3d.totalFloors === 0
      ? '上传户型图后即可生成 3D 空间'
      : twin3d.readyFloors === twin3d.totalFloors
        ? '全部楼层已建 3D 模型，点击进入漫游'
        : twin3d.readyFloors > 0
          ? `剩余 ${twin3d.totalFloors - twin3d.readyFloors} 层可继续补全`
          : `已有 ${twin3d.totalFloors} 层底图，点击一键生成`

  const ShareIcon = share.status === 'password' ? Lock : share.status === 'public' ? Globe : Share2

  return (
    <section
      aria-label="项目核心指标"
      data-slot="overview-kpi-grid"
      className={cn(
        'grid gap-4',
        twin3d.enabled ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3',
      )}
    >
      {/* 1. 户型与点位 */}
      <Link
        href={`/projects/${projectId}/point-map`}
        data-slot="kpi-card-point-map"
        className="group block min-w-0 rounded-2xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Card padding={0} className={KPI_CARD_CLASS}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <MapPinned className="size-3.5" />
              </span>
              户型与点位
            </span>
            <ArrowUpRight className="size-4 text-muted-foreground/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
          </div>
          <div className="mt-4">
            <p className="truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {summary.pointCount > 0
                ? `${summary.pointCount} 点位`
                : summary.floorCount > 0
                  ? '待布点'
                  : '未上传底图'}
            </p>
            <p className="mt-1.5 truncate text-xs text-muted-foreground tabular-nums">
              {summary.floorCount > 0 || summary.roomCount > 0
                ? `${summary.floorCount} 张图纸 · ${summary.roomCount} 个房间`
                : '点击进入点位图上传底图与布点'}
            </p>
          </div>
        </Card>
      </Link>

      {/* 2. 报价方案（遵循 #526 pricePending 口径） */}
      <Link
        href={quoteHref}
        data-slot="kpi-card-quote"
        className="group block min-w-0 rounded-2xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Card padding={0} className={KPI_CARD_CLASS}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="flex size-7 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
                <ReceiptText className="size-3.5" />
              </span>
              报价方案
            </span>
            <ArrowUpRight className="size-4 text-muted-foreground/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
          </div>
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <p className="truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                {primaryQuote ? primaryQuote.totalDisplay : '尚未生成'}
              </p>
              {primaryQuote && primaryQuote.pendingPriceCount > 0 ? (
                <Badge variant="warning" label={`含 ${primaryQuote.pendingPriceCount} 项待报价`} />
              ) : null}
            </div>
            <p className="mt-1.5 truncate text-xs text-muted-foreground tabular-nums">
              {primaryQuote
                ? [
                    quoteSourceLabel,
                    primaryQuote.statusLabel,
                    quotes.count > 1 ? `共 ${quotes.count} 份` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : '点击一键生成设备报价单'}
            </p>
          </div>
        </Card>
      </Link>

      {/* 3. 3D 智控空间（twin3dEnabled=false 时隐藏） */}
      {twin3d.enabled ? (
        <Link
          href={`/projects/${projectId}/twin-3d`}
          data-slot="kpi-card-twin3d"
          className="group block min-w-0 rounded-2xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Card padding={0} className={KPI_CARD_CLASS}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="flex size-7 items-center justify-center rounded-lg bg-violet-500/12 text-violet-600 dark:text-violet-400">
                  <Box className="size-3.5" />
                </span>
                3D 智控空间
              </span>
              <ArrowUpRight className="size-4 text-muted-foreground/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
            </div>
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                  {twin3dMetric}
                </p>
                {twin3d.totalFloors > 0 && twin3d.readyFloors === twin3d.totalFloors ? (
                  <Badge variant="success" label="已就绪" />
                ) : null}
              </div>
              <p className="mt-1.5 truncate text-xs text-muted-foreground">{twin3dSub}</p>
            </div>
          </Card>
        </Link>
      ) : null}

      {/* 4. 合同与业主分享（双直达入口，避免嵌套 <a>） */}
      <Card
        padding={0}
        data-slot="kpi-card-contract-share"
        className="flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-xs ring-1 ring-border transition-all duration-150 hover:ring-border-strong hover:shadow-sm"
      >
        <Link
          href={`/projects/${projectId}/contract`}
          className="group block p-5 pb-3.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="size-3.5" />
              </span>
              合同与业主分享
            </span>
            <ArrowUpRight className="size-4 text-muted-foreground/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
          </div>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
            <p className="truncate text-2xl font-semibold tracking-tight text-foreground">
              {contract.label}
            </p>
            {contract.status === 'signed' && contract.amount != null ? (
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {yuan(contract.amount)}
              </span>
            ) : contract.number ? (
              <span className="truncate text-xs text-muted-foreground tabular-nums">
                {contract.number}
              </span>
            ) : null}
          </div>
        </Link>
        <Link
          href={`/projects/${projectId}/archive`}
          className="flex items-center justify-between gap-2 border-t border-border/60 bg-subtle/55 px-5 py-2.5 text-xs transition-colors hover:bg-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <ShareIcon
              className={cn(
                'size-3.5 shrink-0',
                share.active
                  ? 'text-success'
                  : share.expired
                    ? 'text-warning'
                    : 'text-muted-foreground',
              )}
            />
            <span className="truncate">
              业主分享：
              <strong
                className={cn(
                  'font-medium',
                  share.active
                    ? 'text-foreground'
                    : share.expired
                      ? 'text-warning'
                      : 'text-muted-foreground',
                )}
              >
                {share.label}
              </strong>
            </span>
          </span>
          <span className="shrink-0 font-medium text-primary">管理</span>
        </Link>
      </Card>
    </section>
  )
}
