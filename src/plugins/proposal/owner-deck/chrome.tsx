/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 现代画廊 × Apple Keynote 4:3 精装业主画册基础组件（Issue #898 / #910 / #912）：
 * - 画廊纯白 `#ffffff` · 冷调雪花石膏展板 `#f6f7f8` · 深石墨 `#141414` · 副文 `#5a5f66` · 静谧注脚 `#8c929a` · 极细发丝线 `#e6e8eb` · 矿石松绿 `#2c3d39`；
 * - 固定 1440×1080（4:3 精装画册黄金比例）尺寸，兼顾连续滚读、全屏「幻灯片演示」与无白边横向 PDF 输出。
 */
import { legendGroups } from '@/components/plan-legend'
import { PointMarker } from '@/components/point-marker'
import { categoryOfType } from '@/lib/device-types'
import { markerSrc } from '@/lib/point-marker-data'
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import { switchGangBadge } from './label-utils'
import type { OwnerDeckModel, OwnerDeckPoint } from './model'

/** 精确 4:3 精装画册打印尺寸（15in × 11.25in = 1440px × 1080px @ 96dpi，零缩放误差、零白边） */
export function DeckWidescreenPrintStyle() {
  return <style>{'@media print { @page { size: 15in 11.25in; margin: 0; } }'}</style>
}

export function OwnerSlide({
  anchorId,
  model,
  chapterLabel,
  no,
  total,
  name,
  cover = false,
  className,
  children,
}: {
  anchorId?: string
  model: OwnerDeckModel
  chapterLabel?: string
  no: number
  total: number
  name: string
  cover?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      id={anchorId}
      data-export-page="slide"
      data-export-height="1080"
      data-figma-frame={name}
      data-owner-slide={anchorId ?? `page-${pad(no)}`}
      className={cn(
        'relative mx-auto flex h-[1080px] w-[1440px] shrink-0 scroll-mt-24 flex-col overflow-hidden bg-[#ffffff] text-[#141414] antialiased shadow-[0_1px_2px_rgba(20,20,20,0.04),0_24px_60px_-28px_rgba(20,20,20,0.14)] ring-1 ring-[#e6e8eb] md:scroll-mt-16 print:scroll-mt-0 print:shadow-none print:ring-0 print:[zoom:1]',
        no >= total ? 'break-after-auto' : 'break-after-page',
        !cover && 'px-[64px] pt-[44px] pb-[56px]',
        className,
      )}
    >
      {children}

      {/* 右下极静谧画廊页码（不遮挡主体内容） */}
      <div
        data-slot="owner-deck-footer"
        className="pointer-events-none absolute right-[64px] bottom-[22px] flex items-center gap-[12px]"
      >
        <OwnerPageNumber no={no} total={total} />
      </div>

      {/* 非封面左下极轻章节注脚 */}
      {!cover ? (
        <p
          data-slot="owner-deck-header"
          className="pointer-events-none absolute bottom-[22px] left-[64px] max-w-[640px] truncate text-[11px] leading-none tracking-[0.06em] text-[#8c929a]"
        >
          <span>{model.projectName}</span>
          <span className="mx-[8px] text-[#d2d6dc]" aria-hidden>
            ·
          </span>
          <span>{chapterLabel ?? name}</span>
        </p>
      ) : null}
    </section>
  )
}

export function OwnerPageNumber({ no, total }: { no: number; total: number }) {
  return (
    <div
      data-page-number
      className="doc-latin flex shrink-0 items-center gap-[5px] text-[11px] tracking-[0.14em] whitespace-nowrap text-[#8c929a] tabular-nums"
    >
      <span className="font-medium text-[#141414]">{pad(no)}</span>
      <span className="text-[#d2d6dc]">/</span>
      <span>{pad(total)}</span>
    </div>
  )
}

/** 极简画廊章节标题（无编号、无边框、纯靠轻字重与留白建立秩序） */
export function OwnerChapterHeader({
  title,
  subtitle,
  meta,
}: {
  no?: number
  title: string
  subtitle?: string
  meta?: string
}) {
  return (
    <div className="flex w-full shrink-0 items-end justify-between gap-[24px] pb-[16px]">
      <div className="min-w-0 flex-1 space-y-[5px]">
        <h2 className="doc-display truncate text-[28px] leading-[1.12] font-light tracking-[-0.02em] text-[#141414]">
          {title}
        </h2>
        {subtitle ? (
          <p className="doc-body truncate text-[12.5px] font-light leading-none text-[#5a5f66]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {meta ? (
        <p className="doc-latin shrink-0 pb-[3px] text-[11.5px] font-light tracking-[0.08em] text-[#8c929a] tabular-nums">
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
  const ringColor = categoryOfType(deviceType)?.color ?? '#5a5f66'
  const gang = showGang ? switchGangBadge(deviceType) : null

  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {imageUrl ? (
        <span
          data-slot="owner-product-thumb"
          className={cn(
            'inline-flex items-center justify-center overflow-hidden rounded-full bg-[#f1f5f9] p-[1.5px]',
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
            'inline-flex items-center justify-center rounded-full bg-[#f1f5f9]',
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
          className="absolute -top-[2px] -right-[2px] inline-flex size-[10.5px] items-center justify-center rounded-full bg-[#141414] text-[6.5px] leading-none font-bold text-[#ffffff] ring-1 ring-[#ffffff]"
        >
          {gang}
        </span>
      ) : null}
    </span>
  )
}

/** 展板底侧极简图例（圆点 + 品类名 + 数量，紧凑排布零截断） */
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
        'flex flex-wrap items-center gap-x-[12px] gap-y-[4px] text-[10px] leading-none text-[#5a5f66]',
        className,
      )}
    >
      {groups.flatMap((g) =>
        g.rows.map((r) => {
          const imgUrl = imageByType[r.type] ?? null
          const gang = switchGangBadge(r.type)
          return (
            <span key={r.type} className="inline-flex items-center gap-[4px]">
              <span className="relative inline-flex shrink-0">
                {imgUrl ? (
                  <span
                    className="inline-flex size-[14px] items-center justify-center overflow-hidden rounded-full bg-[#f1f5f9] p-[1px]"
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
                    className="inline-flex size-[14px] items-center justify-center rounded-full bg-[#f1f5f9]"
                    style={{ boxShadow: `inset 0 0 0 1px ${g.color}66` }}
                  >
                    <img src={markerSrc(r.type)} alt="" className="size-[9.5px]" />
                  </span>
                )}
                {gang ? (
                  <span
                    aria-hidden
                    className="absolute -top-[2px] -right-[2px] inline-flex size-[8.5px] items-center justify-center rounded-full bg-[#141414] text-[5.5px] leading-none font-bold text-[#ffffff]"
                  >
                    {gang}
                  </span>
                ) : null}
              </span>
              <span className="text-[#141414]">{r.name}</span>
              <span className="doc-latin text-[#8c929a] tabular-nums">×{r.count}</span>
            </span>
          )
        }),
      )}
    </div>
  )
}
