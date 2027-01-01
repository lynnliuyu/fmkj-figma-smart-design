/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 高定建筑设计院精装画册页眉 / 页脚 / 图例 / 极简圆标（Issue #894）：
 * - 画廊暖白 `#fdfcfa` · 深炭墨 `#18181b` · 暖石炭灰 `#6b6b68` · 极细建筑发丝线 `#e4e2dc` · 低饱和古铜金 `#8f744b`；
 * - 零网页胶囊、零方框卡片、零阴影堆叠，靠留白与印刷字号建立出版物秩序。
 */
import { legendGroups } from '@/components/plan-legend'
import { PointMarker } from '@/components/point-marker'
import { categoryOfType } from '@/lib/device-types'
import { markerSrc } from '@/lib/point-marker-data'
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import { switchGangBadge } from './label-utils'
import type { OwnerDeckModel, OwnerDeckPoint } from './model'

export function OwnerSlide({
  anchorId,
  model,
  chapterLabel,
  no,
  total,
  name,
  cover = false,
  children,
}: {
  anchorId?: string
  model: OwnerDeckModel
  chapterLabel?: string
  no: number
  total: number
  name: string
  cover?: boolean
  children: React.ReactNode
}) {
  return (
    <section
      id={anchorId}
      data-export-page
      data-figma-frame={name}
      data-owner-slide={anchorId ?? `page-${pad(no)}`}
      className={cn(
        'relative mx-auto flex h-[960px] w-[1440px] shrink-0 scroll-mt-24 flex-col overflow-hidden bg-[#fdfcfa] text-[#18181b] antialiased shadow-[0_1px_2px_rgba(24,24,27,0.04),0_22px_50px_-24px_rgba(24,24,27,0.16)] ring-1 ring-[#e4e2dc] md:scroll-mt-16 print:scroll-mt-0 print:shadow-none print:ring-0 print:[zoom:0.7795]',
        no >= total ? 'break-after-auto' : 'break-after-page',
        !cover && 'gap-[20px] px-[64px] pt-[36px] pb-[58px]',
      )}
    >
      {cover ? (
        children
      ) : (
        <>
          <OwnerDeckHeader projectName={model.projectName} chapterLabel={chapterLabel ?? name} />
          {children}
          <OwnerDeckFooter model={model} no={no} total={total} />
        </>
      )}
    </section>
  )
}

export function OwnerDeckHeader({
  projectName,
  chapterLabel,
}: {
  projectName: string
  chapterLabel: string
}) {
  return (
    <header
      data-slot="owner-deck-header"
      className="flex h-[26px] w-full shrink-0 items-center justify-between gap-[24px] border-b border-[#e4e2dc] pb-[8px]"
    >
      <div className="flex min-w-0 items-center gap-[10px] text-[11px] leading-none">
        <span className="truncate font-medium tracking-[0.02em] text-[#18181b]">{projectName}</span>
        <span className="text-[#c8c5bc]" aria-hidden>
          —
        </span>
        <span className="truncate tracking-[0.04em] text-[#6b6b68]">{chapterLabel}</span>
      </div>
      <p className="doc-latin shrink-0 text-[9.5px] font-medium tracking-[0.28em] text-[#6b6b68]">
        繁梦空间 · EEVEE
      </p>
    </header>
  )
}

export function OwnerPageNumber({ no, total }: { no: number; total: number }) {
  return (
    <div
      data-page-number
      className="doc-latin flex shrink-0 items-center gap-[5px] text-[10.5px] tracking-[0.1em] whitespace-nowrap text-[#9a9892] tabular-nums"
    >
      <span className="font-semibold text-[#18181b]">{pad(no)}</span>
      <span className="text-[#d4d0c7]">/</span>
      <span>{pad(total)}</span>
    </div>
  )
}

export function OwnerDeckFooter({
  model,
  no,
  total,
}: {
  model: OwnerDeckModel
  no: number
  total: number
}) {
  const leftParts = [model.layoutSummary, model.platformText].filter(Boolean)
  const leftText = leftParts.join(' · ') || model.projectName

  return (
    <footer
      data-slot="owner-deck-footer"
      className="absolute inset-x-[64px] bottom-[20px] flex flex-col gap-[8px]"
    >
      <div className="h-px w-full bg-[#e4e2dc]" />
      <div className="grid h-[20px] grid-cols-3 items-center gap-[16px] text-[10px] leading-none tracking-[0.04em] text-[#6b6b68]">
        <p className="truncate">{leftText}</p>
        <p className="doc-latin text-center tracking-[0.08em] text-[#9a9892] tabular-nums">
          {model.deck.date}
        </p>
        <div className="flex justify-end">
          <OwnerPageNumber no={no} total={total} />
        </div>
      </div>
    </footer>
  )
}

/** 出版物级章节页题：古铜金细号 + 深炭墨标题 + 安静无框右对齐印刷体副注（零药丸徽章！） */
export function OwnerChapterHeader({
  no,
  title,
  subtitle,
  meta,
}: {
  no: number
  title: string
  subtitle?: string
  meta?: string
}) {
  return (
    <div className="flex h-[60px] w-full shrink-0 items-end justify-between gap-[24px]">
      <div className="flex min-w-0 flex-1 items-end gap-[18px]">
        <span className="doc-numeral text-[42px] leading-[0.82] font-light tracking-[-0.03em] text-[#8f744b] tabular-nums">
          {pad(no)}
        </span>
        <div className="min-w-0 flex-1 space-y-[5px]">
          <h2 className="doc-display truncate text-[27px] leading-[1.08] font-medium tracking-[-0.02em] text-[#18181b]">
            {title}
          </h2>
          {subtitle ? (
            <p className="doc-body truncate text-[12px] leading-none text-[#6b6b68]">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {meta ? (
        <p className="doc-latin shrink-0 pb-[2px] text-[11px] tracking-[0.08em] text-[#6b6b68] tabular-nums">
          {meta}
        </p>
      ) : null}
    </div>
  )
}

export function OwnerProductBadge({
  imageUrl,
  deviceType,
  alt,
  sizeClass = 'size-[20px]',
  markerClass = 'size-[13px]',
  showGang = false,
  className,
}: {
  imageUrl: string | null | undefined
  deviceType: string
  alt: string
  sizeClass?: string
  markerClass?: string
  showGang?: boolean
  className?: string
}) {
  const ringColor = categoryOfType(deviceType)?.color ?? '#6b6b68'
  const gang = showGang ? switchGangBadge(deviceType) : null

  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {imageUrl ? (
        <span
          data-slot="owner-product-thumb"
          className={cn(
            'inline-flex items-center justify-center overflow-hidden rounded-full bg-[#f1f0ec] p-[1.5px]',
            sizeClass,
          )}
          style={{ boxShadow: `inset 0 0 0 1px ${ringColor}66` }}
        >
          <img
            src={imageUrl}
            alt={alt}
            loading="eager"
            decoding="sync"
            className="size-full rounded-full object-contain mix-blend-multiply"
          />
        </span>
      ) : (
        <span
          className={cn(
            'inline-flex items-center justify-center rounded-full bg-[#f1f0ec]',
            sizeClass,
          )}
          style={{ boxShadow: `inset 0 0 0 1px ${ringColor}55` }}
        >
          <PointMarker type={deviceType} className={cn(markerClass, 'shrink-0')} />
        </span>
      )}
      {gang ? (
        <span
          aria-hidden
          data-switch-gang-badge={gang}
          className="absolute -top-[2px] -right-[2px] inline-flex size-[10.5px] items-center justify-center rounded-full bg-[#18181b] text-[6.5px] leading-none font-bold text-[#fdfcfa] ring-1 ring-[#fdfcfa]"
        >
          {gang}
        </span>
      ) : null}
    </span>
  )
}

/** 方案书页底印刷体横向图例（无框，细圆标 + 名称 + 数量） */
export function OwnerPlanLegend({
  points,
  imageByType,
  className,
}: {
  points: readonly OwnerDeckPoint[]
  imageByType: Readonly<Record<string, string>>
  className?: string
}) {
  const groups = legendGroups([...points])
  if (!groups.length) return null
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-[13px] gap-y-[5px] text-[10px] leading-none text-[#6b6b68]',
        className,
      )}
    >
      <span className="font-medium tracking-[0.18em] text-[#9a9892]">图例</span>
      {groups.flatMap((g) =>
        g.rows.map((r) => {
          const imgUrl = imageByType[r.type] ?? null
          const gang = switchGangBadge(r.type)
          return (
            <span key={r.type} className="inline-flex items-center gap-[4.5px]">
              <span className="relative inline-flex shrink-0">
                {imgUrl ? (
                  <span
                    className="inline-flex size-[16px] items-center justify-center overflow-hidden rounded-full bg-[#f1f0ec] p-[1px]"
                    style={{ boxShadow: `inset 0 0 0 1px ${g.color}88` }}
                  >
                    <img
                      src={imgUrl}
                      alt=""
                      loading="eager"
                      decoding="sync"
                      className="size-full rounded-full object-contain mix-blend-multiply"
                    />
                  </span>
                ) : (
                  <span
                    className="inline-flex size-[16px] items-center justify-center rounded-full bg-[#f1f0ec]"
                    style={{ boxShadow: `inset 0 0 0 1px ${g.color}66` }}
                  >
                    <img src={markerSrc(r.type)} alt="" className="size-[11px]" />
                  </span>
                )}
                {gang ? (
                  <span
                    aria-hidden
                    className="absolute -top-[2px] -right-[2px] inline-flex size-[9px] items-center justify-center rounded-full bg-[#18181b] text-[6px] leading-none font-bold text-[#fdfcfa]"
                  >
                    {gang}
                  </span>
                ) : null}
              </span>
              <span className="text-[#18181b]">{r.name}</span>
              <span className="doc-latin text-[#9a9892] tabular-nums">×{r.count}</span>
            </span>
          )
        }),
      )}
    </div>
  )
}
