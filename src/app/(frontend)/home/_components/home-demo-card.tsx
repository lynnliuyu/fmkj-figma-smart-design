'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, ArrowUpRight } from 'lucide-react'

import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export type HomeDemoCardData = {
  slug: '110' | '180'
  title: string
  metaLine: string
  floorCount: number
  pointCount: number
  categoryCount: number
  totalPriceYuan: number | null
  pendingLineCount: number
  ecosystemLabel: string
  render3dUrl: string
  thumbnailUrl: string
  thumbnailWidth: number
  thumbnailHeight: number
  detailHref: string
  proposalHref: string
  showcaseHref: string
}

/**
 * 双样板「3D 实景 ⇄ 2D 图纸 ⇄ 实时报价」交互展厅卡（Issue #813）：
 * - 默认呈现真实 3D 实景大片（`object-cover`）；
 * - 丝滑切换为 2D 建筑图纸（从 `state.floors[0].url` 读取，严格 `object-contain` 等比零拉伸）；
 * - 价格与点数全部由服务端直读真实 `Products` 目录实时计算。
 */
export function HomeDemoCard({ demo }: { demo: HomeDemoCardData }) {
  const [view, setView] = useState<'3d' | '2d'>('3d')
  const hasPriced = demo.totalPriceYuan !== null && demo.totalPriceYuan > 0

  return (
    <article
      data-slot={`home-demo-card-${demo.slug}`}
      className="group flex h-full min-w-0 flex-col overflow-hidden rounded-3xl bg-white shadow-[0_1px_3px_rgb(0_0_0/0.04)] ring-1 ring-black/[0.06] transition-shadow duration-300 hover:shadow-[0_14px_40px_rgb(0_0_0/0.08)]"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#ECEAE4]">
        <Link
          href={demo.detailHref}
          aria-label={`打开${demo.title}`}
          className={cn(
            'flex size-full items-center justify-center',
            view === '2d' ? 'bg-[#F8F7F4] p-4 sm:p-5' : 'bg-[#14161B]',
          )}
        >
          {view === '3d' ? (
            <picture className="contents">
              {/\.jpg$/i.test(demo.render3dUrl) ? (
                <source srcSet={demo.render3dUrl.replace(/\.jpg$/i, '.webp')} type="image/webp" />
              ) : null}
              <img
                src={demo.render3dUrl}
                alt={`${demo.title} 3D 实景渲染`}
                width={1440}
                height={900}
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
            </picture>
          ) : (
            <picture className="contents">
              {demo.thumbnailUrl === '/brand/villa-garage-180-2d.png' ? (
                <source srcSet="/brand/villa-garage-180-2d.webp" type="image/webp" />
              ) : null}
              <img
                src={demo.thumbnailUrl}
                alt={`${demo.title} 2D 户型平面图`}
                width={demo.thumbnailWidth}
                height={demo.thumbnailHeight}
                loading="lazy"
                decoding="async"
                className="h-auto max-h-full w-auto max-w-full rounded-lg object-contain shadow-2xs transition-transform duration-500 ease-out group-hover:scale-[1.015]"
              />
            </picture>
          )}
        </Link>

        <div
          role="group"
          aria-label={`${demo.title} 视图切换`}
          data-slot={`home-demo-toggle-${demo.slug}`}
          className="absolute top-3.5 right-3.5 inline-flex items-center rounded-full bg-black/55 p-0.5 text-[11px] font-medium text-white backdrop-blur-md ring-1 ring-white/15"
        >
          <button
            type="button"
            aria-pressed={view === '3d'}
            onClick={() => setView('3d')}
            className={cn(
              'cursor-pointer rounded-full px-3 py-1 transition-colors',
              view === '3d' ? 'bg-white text-[#14151A]' : 'text-white/80 hover:text-white',
            )}
          >
            3D 实景
          </button>
          <button
            type="button"
            aria-pressed={view === '2d'}
            onClick={() => setView('2d')}
            className={cn(
              'cursor-pointer rounded-full px-3 py-1 transition-colors',
              view === '2d' ? 'bg-white text-[#14151A]' : 'text-white/80 hover:text-white',
            )}
          >
            2D 图纸
          </button>
        </div>

        <span className="pointer-events-none absolute bottom-3.5 left-3.5 rounded-full bg-black/52 px-3 py-1 text-[11px] font-medium text-white/95 backdrop-blur-md ring-1 ring-white/15">
          {demo.ecosystemLabel}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-5 p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-xl font-semibold tracking-[-0.02em] text-[#14151A]">
              {demo.title}
            </h3>
            <p className="text-xs text-[#6B6E75]">{demo.metaLine}</p>
          </div>
          <div className="shrink-0 text-right">
            <p
              data-slot={`home-demo-total-${demo.slug}`}
              className="font-mono text-2xl leading-none font-semibold tracking-[-0.025em] text-[#14151A] tabular-nums"
            >
              {hasPriced ? yuan(demo.totalPriceYuan!) : '待选型'}
            </p>
            <p className="mt-1.5 text-[11px] text-[#6B6E75] tabular-nums">
              {demo.pendingLineCount > 0
                ? `含 ${demo.pendingLineCount} 项待选型`
                : '全部设备已定价'}
            </p>
          </div>
        </div>

        <p className="text-xs text-[#6B6E75] tabular-nums">
          {demo.pointCount} 个智能点位 · {demo.categoryCount} 大品类 · {demo.floorCount} 张楼层图纸
        </p>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.06] pt-4">
          <Link
            href={demo.detailHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#14151A] transition-colors hover:opacity-70"
          >
            <span>进入项目详情</span>
            <ArrowRight aria-hidden className="size-3.5" />
          </Link>

          <div className="flex items-center gap-3 text-xs font-medium text-[#6B6E75]">
            <Link
              href={demo.proposalHref}
              prefetch={false}
              className="inline-flex items-center gap-1 transition-colors hover:text-[#14151A]"
            >
              <span>查看 2D 方案书</span>
              <ArrowUpRight aria-hidden className="size-3" />
            </Link>
            <span aria-hidden className="h-3 w-px bg-black/12" />
            <Link
              href={demo.showcaseHref}
              className="inline-flex items-center gap-1 transition-colors hover:text-[#14151A]"
            >
              <span>3D 展厅</span>
              <ArrowUpRight aria-hidden className="size-3" />
            </Link>
          </div>
        </div>
      </div>
    </article>
  )
}
