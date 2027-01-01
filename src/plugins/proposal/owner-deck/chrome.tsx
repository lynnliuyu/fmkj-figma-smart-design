/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 《未来智能家蓝图》精装设计画册页眉 / 页脚 / 产品圆标（Issue #890）：
 * - 极简建筑画册风：左 `项目名 · 章节名`，右纯文字 `繁梦空间 · EEVEE`；
 * - 对称页脚：左户型生态摘要 · 中日期 · 右 `02 / 06`；
 * - 浅灰底 `#f1f5f9` + `mix-blend-multiply` 产品实图圆标 + 可选开关 `1/2/3/4` 键数微角标。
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
        'relative mx-auto flex h-[960px] w-[1440px] shrink-0 scroll-mt-24 flex-col overflow-hidden bg-white text-[#111318] antialiased shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-18px_rgba(15,23,42,0.12)] ring-1 ring-black/6 md:scroll-mt-16 print:scroll-mt-0 print:shadow-none print:ring-0 print:[zoom:0.7795]',
        no >= total ? 'break-after-auto' : 'break-after-page',
        !cover && 'gap-[22px] px-[60px] pt-[36px] pb-[64px]',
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
      className="flex h-[28px] w-full shrink-0 items-center justify-between gap-[24px] border-b border-[#e5e7eb] pb-[8px]"
    >
      <div className="flex min-w-0 items-center gap-[10px] text-[11.5px] leading-none">
        <span className="truncate font-medium tracking-[0.01em] text-[#111318]">{projectName}</span>
        <span className="text-[#cbd5e1]" aria-hidden>
          ·
        </span>
        <span className="truncate text-[#64748b]">{chapterLabel}</span>
      </div>
      <p className="doc-latin shrink-0 text-[10px] font-medium tracking-[0.26em] text-[#475569]">
        繁梦空间 · EEVEE
      </p>
    </header>
  )
}

export function OwnerPageNumber({ no, total }: { no: number; total: number }) {
  return (
    <div
      data-page-number
      className="doc-latin flex shrink-0 items-center gap-[6px] text-[11px] tracking-[0.08em] whitespace-nowrap text-[#64748b] tabular-nums"
    >
      <span className="font-semibold text-[#111318]">{pad(no)}</span>
      <span className="text-[#cbd5e1]">/</span>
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
      className="absolute inset-x-[60px] bottom-[22px] flex flex-col gap-[8px]"
    >
      <div className="h-px w-full bg-[#e5e7eb]" />
      <div className="grid h-[24px] grid-cols-3 items-center gap-[16px] text-[10.5px] leading-none text-[#64748b]">
        <p className="truncate">{leftText}</p>
        <p className="doc-latin text-center tracking-[0.05em] tabular-nums">{model.deck.date}</p>
        <div className="flex justify-end">
          <OwnerPageNumber no={no} total={total} />
        </div>
      </div>
    </footer>
  )
}

export function OwnerChapterHeader({
  no,
  title,
  subtitle,
  meta,
}: {
  no: number
  title: string
  subtitle: string
  meta?: string
}) {
  return (
    <div className="flex h-[70px] w-full shrink-0 items-end justify-between gap-[24px]">
      <div className="flex min-w-0 flex-1 items-end gap-[18px]">
        <span className="doc-numeral text-[50px] leading-[0.82] font-light tracking-[-0.04em] text-[#111318]/20 tabular-nums">
          {pad(no)}
        </span>
        <div className="min-w-0 flex-1 space-y-[6px]">
          <h2 className="doc-display truncate text-[29px] leading-[1.1] font-semibold tracking-[-0.025em] text-[#111318]">
            {title}
          </h2>
          <p className="doc-body truncate text-[13px] leading-none text-[#64748b]">{subtitle}</p>
        </div>
      </div>
      {meta ? (
        <span className="doc-latin shrink-0 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-[13px] py-[6px] text-[11px] font-medium text-[#475569] tabular-nums">
          {meta}
        </span>
      ) : null}
    </div>
  )
}

export function OwnerProductBadge({
  imageUrl,
  deviceType,
  alt,
  sizeClass = 'size-[22px]',
  markerClass = 'size-[14px]',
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
  const ringColor = categoryOfType(deviceType)?.color ?? '#64748b'
  const gang = showGang ? switchGangBadge(deviceType) : null

  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {imageUrl ? (
        <span
          data-slot="owner-product-thumb"
          className={cn(
            'inline-flex items-center justify-center overflow-hidden rounded-full border bg-[#f1f5f9] p-[1.5px]',
            sizeClass,
          )}
          style={{ borderColor: `${ringColor}aa` }}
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
            'inline-flex items-center justify-center rounded-full border bg-[#f1f5f9]',
            sizeClass,
          )}
          style={{ borderColor: `${ringColor}66` }}
        >
          <PointMarker type={deviceType} className={cn(markerClass, 'shrink-0')} />
        </span>
      )}
      {gang ? (
        <span
          aria-hidden
          data-switch-gang-badge={gang}
          className="absolute -top-[3px] -right-[3px] inline-flex size-[12px] items-center justify-center rounded-full bg-[#0f172a] text-[7.5px] leading-none font-bold text-white ring-1 ring-white"
        >
          {gang}
        </span>
      ) : null}
    </span>
  )
}

/** 方案书页底横向图例：浅灰圆底产品实图 + 开关 1/2/3/4 键数微角标 + 计数 */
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
        'flex flex-wrap items-center gap-x-[12px] gap-y-[6px] text-[10.5px] leading-none text-[#334155]',
        className,
      )}
    >
      <span className="font-semibold tracking-[0.14em] text-[#64748b]">图例</span>
      {groups.flatMap((g) =>
        g.rows.map((r) => {
          const imgUrl = imageByType[r.type] ?? null
          const gang = switchGangBadge(r.type)
          return (
            <span key={r.type} className="inline-flex items-center gap-[5px]">
              <span className="relative inline-flex shrink-0">
                {imgUrl ? (
                  <span
                    className="inline-flex size-[18px] items-center justify-center overflow-hidden rounded-full border bg-[#f1f5f9] p-[1px]"
                    style={{ borderColor: g.color }}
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
                    className="inline-flex size-[18px] items-center justify-center rounded-full border bg-[#f1f5f9]"
                    style={{ borderColor: `${g.color}88` }}
                  >
                    <img src={markerSrc(r.type)} alt="" className="size-[13px]" />
                  </span>
                )}
                {gang ? (
                  <span
                    aria-hidden
                    className="absolute -top-[2px] -right-[2px] inline-flex size-[10px] items-center justify-center rounded-full bg-[#0f172a] text-[6.5px] leading-none font-bold text-white ring-1 ring-white"
                  >
                    {gang}
                  </span>
                ) : null}
              </span>
              <span className="text-[#1e293b]">{r.name}</span>
              <span className="doc-latin text-[#64748b] tabular-nums">×{r.count}</span>
            </span>
          )
        }),
      )}
    </div>
  )
}
