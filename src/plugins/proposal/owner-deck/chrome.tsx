/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 业主高定画册方案书专属极简页眉/页脚与产品缩略标（Issue #885）：
 * - 彻底撤掉旧版糊 Logo、绿圆小程序小图标与无意义的 `ESSENTIAL` 英文；
 * - 页眉对称克制：左 `项目名 · 章节名`，右纯文字 `繁梦空间 · EEVEE`；
 * - 页脚对称干净：左户型生态摘要 · 中日期 · 右 `02 / 10`；
 * - 产品圆标与 32×32 方标统一采用柔和浅灰底衬 `#f1f5f9` + `mix-blend-multiply`，白底商品绝不隐身。
 */
import { legendGroups } from '@/components/plan-legend'
import { PointMarker } from '@/components/point-marker'
import { categoryOfType } from '@/lib/device-types'
import { markerSrc } from '@/lib/point-marker-data'
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import type { DeckCtx } from '../deck/parts'
import { switchGangBadge } from './label-utils'
import type { OwnerDeckModel, OwnerDeckPoint } from './model'

/** 1440 × 960 高定建筑画册页框（带章节锚点 id，打印自动保持 A4 横版缩放） */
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
        !cover && 'gap-[20px] px-[56px] pt-[34px] pb-[66px]',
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

/** 极简建筑画册页眉：左 `项目名 · 章节名`，右纯文字 `繁梦空间 · EEVEE` */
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

/** 清爽对称页码 */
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

/** 对称干净页脚：左户型生态摘要 · 中日期 · 右 `02 / 10` */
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
      className="absolute inset-x-[56px] bottom-[22px] flex flex-col gap-[8px]"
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

/** 极简章节标题头（细字重数字 + 锐利主标题 + 克制副标题） */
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
    <div className="flex h-[68px] w-full shrink-0 items-end justify-between gap-[24px] pb-[2px]">
      <div className="flex min-w-0 flex-1 items-end gap-[18px]">
        <span className="doc-numeral text-[48px] leading-[0.82] font-light tracking-[-0.04em] text-[#111318]/22 tabular-nums">
          {pad(no)}
        </span>
        <div className="min-w-0 flex-1 space-y-[5px]">
          <h2 className="doc-display truncate text-[28px] leading-[1.12] font-semibold tracking-[-0.025em] text-[#111318]">
            {title}
          </h2>
          <p className="doc-body truncate text-[12.5px] leading-none text-[#64748b]">{subtitle}</p>
        </div>
      </div>
      {meta ? (
        <span className="doc-latin shrink-0 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-[12px] py-[5px] text-[11px] font-medium text-[#475569] tabular-nums">
          {meta}
        </span>
      ) : null}
    </div>
  )
}

/** 圆形产品实图徽标：浅灰底 `#f1f5f9` + 品类细边 + `mix-blend-multiply` + 可选开关 1/2/3/4 键数微角标 */
export function OwnerProductBadge({
  imageUrl,
  deviceType,
  alt,
  sizeClass = 'size-[26px]',
  markerClass = 'size-[18px]',
  showGang = true,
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
            'inline-flex items-center justify-center overflow-hidden rounded-full border-[1.25px] bg-[#f1f5f9] p-[1.5px]',
            sizeClass,
          )}
          style={{ borderColor: ringColor }}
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
          style={{ borderColor: `${ringColor}88` }}
        >
          <PointMarker type={deviceType} className={cn(markerClass, 'shrink-0')} />
        </span>
      )}
      {gang ? (
        <span
          aria-hidden
          data-switch-gang-badge={gang}
          className="absolute -top-[3px] -right-[3px] inline-flex size-[13px] items-center justify-center rounded-full bg-[#0f172a] text-[8px] leading-none font-bold text-white ring-[1.25px] ring-white"
        >
          {gang}
        </span>
      ) : null}
    </span>
  )
}

/** 预算清单专用的 32×32 圆角浅灰底商品实图缩略图 */
export function OwnerProductThumb({
  imageUrl,
  deviceType,
  alt,
}: {
  imageUrl: string | null | undefined
  deviceType: string
  alt: string
}) {
  const gang = switchGangBadge(deviceType)
  return (
    <span
      data-slot="owner-budget-thumb"
      className="relative inline-flex size-[32px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-[#e2e8f0] bg-[#f1f5f9]"
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={alt}
          loading="eager"
          decoding="sync"
          className="size-[28px] object-contain mix-blend-multiply"
        />
      ) : (
        <PointMarker type={deviceType} className="size-[20px]" />
      )}
      {gang ? (
        <span
          aria-hidden
          className="absolute top-[1px] right-[1px] inline-flex size-[11px] items-center justify-center rounded-full bg-[#0f172a] text-[7px] leading-none font-bold text-white"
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

/** 保持引用兼容，部分页面无需 theme 但签名统一 */
export type OwnerPageBaseProps = {
  ctx: DeckCtx
  model: OwnerDeckModel
  no: number
  total: number
}
