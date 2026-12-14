/* eslint-disable @next/next/no-img-element -- 方案页导出 PDF / 图片时，图片须是同源普通 <img> 才能被完整内嵌 */
/**
 * 8 章提案的公共部件（尺寸来自 Figma 设计稿 1440 × 960 画布，节点 8:6729 等）。
 * 颜色字体来自风格变量（bg-doc-* / doc-display / --deck-*），版式差异由主题的 cover / chapter / table 字段决定。
 */
import { PointDisplayEffects } from '@/components/point-display-effects'
import { MiniAppCode } from '@/components/mini-app-code'
import { brandLatin } from '@/documents/parts'
import { brandInitials } from '@/lib/brand'
import type { DisplayProfile } from '@/lib/display-profile'
import { markerSrc } from '@/lib/point-marker-data'
import { buildPointDisplayEffects, type PointDisplayEffect } from '@/lib/point-display-effects'
import { gridPath, gridSpec } from '@/board/core/paper'
import { areaLabelAnchor, areaOutline, type AreaInfo, type SheetInfo } from '@/lib/point-scene'
import { MARKER } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'

import type { ProposalMarkers } from '../templates'
import { pad, type DeckModel, type DeckPoint } from './model'
import type { DeckTheme } from './themes'

/**
 * lazy：缩略图与模板库里图片延迟加载（打印 / 导出时必须立即加载，默认 false）
 * profile：项目选定的显示方案，所有画平面图的页都从这里取网格 / 覆盖圈 / 光晕 / 底图透明度，
 * 保证同一份方案里各页的平面图视觉一致（在 deckPageRenders 里统一解析一次）。
 */
export type DeckCtx = {
  m: DeckModel
  theme: DeckTheme
  markers: ProposalMarkers
  lazy?: boolean
  profile: DisplayProfile
}

/** 方案图片的加载方式：导出需要同步加载；缩略图延迟加载，避免一次拉取多张大图 */
export const imgLoading = (ctx: DeckCtx) =>
  ctx.lazy
    ? ({ loading: 'lazy', decoding: 'async' } as const)
    : ({ loading: 'eager', decoding: 'sync' } as const)

/** 金额数字：栖序用 Inter，衬线风格用衬线数字 */
export const amountFont = (ctx: DeckCtx) =>
  ctx.theme.amount === 'latin' ? 'doc-latin' : 'doc-numeral'

/** 1440 × 960 方案页：页眉、内容、页脚（封面自己排版） */
export function Slide({
  ctx,
  no,
  total,
  name,
  cover = false,
  children,
}: {
  ctx: DeckCtx
  no: number
  total: number
  name: string
  cover?: boolean
  children: React.ReactNode
}) {
  return (
    <section
      data-export-page
      data-figma-frame={name}
      className={cn(
        'relative mx-auto flex h-[960px] w-[1440px] shrink-0 flex-col overflow-hidden bg-doc-paper text-doc-ink antialiased shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.08)] ring-1 ring-black/6 print:shadow-none print:ring-0 print:[zoom:0.7795]',
        no >= total ? 'break-after-auto' : 'break-after-page',
        !cover && 'gap-[22px] px-[56px] pt-[36px] pb-[72px]',
      )}
    >
      {cover ? (
        children
      ) : (
        <>
          <DeckHeader ctx={ctx} />
          {children}
          <DeckFooter ctx={ctx} no={no} total={total} />
        </>
      )}
    </section>
  )
}

/** 服务商品牌：有 Logo 用 Logo，否则用公司名称缩写。 */
export function Brand({
  ctx,
  large = false,
  className,
}: {
  ctx: DeckCtx
  large?: boolean
  className?: string
}) {
  const c = ctx.m.d.company
  return (
    <div className={cn('flex shrink-0 items-center gap-[10px] overflow-hidden', className)}>
      {c.logo ? (
        <img
          src={c.logo.url}
          alt={c.logo.alt || c.name}
          className={cn('w-auto object-contain', large ? 'h-[28px]' : 'h-[22px]')}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-sm border border-doc-rule text-[10px] font-semibold text-doc-accent',
            large ? 'size-[26px]' : 'size-[22px]',
          )}
        >
          {brandInitials(c.name)}
        </span>
      )}
      <p
        className={cn(
          'doc-display leading-normal whitespace-nowrap',
          large ? 'text-[21px]' : 'text-[17px]',
        )}
      >
        {c.name}
      </p>
      <MiniAppCode companyName={c.name} size={large ? 32 : 28} dark={ctx.theme.mood === 'dark'} />
    </div>
  )
}

export const headerTagline = (ctx: DeckCtx, tagline = ctx.theme.tagline) =>
  [brandLatin(ctx.m.d.company.name), tagline].filter(Boolean).join('  /  ')

/** 页眉（节点 8:6730）：品牌 + 英文副标 */
export function DeckHeader({ ctx }: { ctx: DeckCtx }) {
  return (
    <div className="flex h-[34px] w-full shrink-0 items-center justify-between overflow-hidden border-b border-doc-rule/55 pb-[6px]">
      <Brand ctx={ctx} />
      <p
        className={cn(
          'doc-latin text-[10.5px] leading-normal tracking-[0.22em] whitespace-pre text-doc-muted/85',
          ctx.theme.trackedTagline && 'tracking-[0.24em]',
        )}
      >
        {headerTagline(ctx)}
      </p>
    </div>
  )
}

/** 页码保持简洁，小程序入口统一位于左上品牌旁。 */
export function PageNumber({ ctx, no, total }: { ctx: DeckCtx; no: number; total: number }) {
  return (
    <div
      data-page-number
      className="doc-latin flex shrink-0 items-center gap-[8px] text-[11.5px] tracking-[0.06em] whitespace-nowrap text-doc-muted tabular-nums"
    >
      <span className="text-doc-ink">{pad(no)}</span>
      <span className="opacity-45">/</span>
      <span>{pad(total)}</span>
    </div>
  )
}

/** 页脚：分隔线 + 项目 / 客户 · 方案类型 | 日期 | 页码 */
export function DeckFooter({ ctx, no, total }: { ctx: DeckCtx; no: number; total: number }) {
  const { m } = ctx
  const left = `${m.place} / ${m.customer}　 ·　 ${m.platform ? `${m.platform} · ` : ''}${m.scopeText}`
  return (
    <div
      data-deck-footer
      className="absolute inset-x-[56px] top-[906px] flex flex-col gap-[4px] overflow-hidden"
    >
      <div className="h-px w-full bg-doc-rule/75" />
      <div className="flex h-[42px] w-full items-center justify-between gap-6 leading-normal">
        <p className="doc-body max-w-[640px] overflow-hidden text-[11px] text-ellipsis whitespace-pre text-doc-muted/85">
          {left}
        </p>
        <p className="doc-latin text-[11px] tracking-[0.04em] whitespace-pre text-doc-muted/85 tabular-nums">
          {m.date}
        </p>
        <PageNumber ctx={ctx} no={no} total={total} />
      </div>
    </div>
  )
}

/** 章节标题：克制有力的瑞士画册层级（细体大编号 / 眉标 / 极细圆标），保持三类主题风貌。 */
export function Chapter({
  ctx,
  no,
  title,
  subtitle,
  tag,
}: {
  ctx: DeckCtx
  no: number
  title: string
  subtitle?: string
  tag: string
}) {
  const style = ctx.theme.chapter
  const num = pad(no)
  const sub = subtitle ? (
    <p className="doc-body w-full truncate text-[13.5px] leading-relaxed text-doc-muted/90">
      {subtitle}
    </p>
  ) : null
  if (style === 'eyebrow') {
    return (
      <div className="flex h-[88px] w-full shrink-0 items-end gap-[24px] overflow-hidden">
        <div className="flex min-w-px flex-1 flex-col gap-[4px] overflow-hidden">
          <p className="doc-latin text-[10.5px] leading-normal tracking-[0.3em] whitespace-nowrap text-doc-accent/90 tabular-nums">{`CHAPTER ${num}  ·  ${tag}`}</p>
          <p className="doc-display w-full truncate text-[34px] leading-[1.22] tracking-[-0.02em]">
            {title}
          </p>
          {sub}
        </div>
        <p className="doc-numeral text-[86px] leading-[0.8] whitespace-nowrap text-doc-accent/18 tabular-nums">
          {num}
        </p>
      </div>
    )
  }
  const badge = style === 'badge'
  return (
    <div
      className={cn(
        'flex h-[88px] w-full shrink-0 items-end overflow-hidden',
        badge ? 'gap-[20px]' : 'gap-[22px]',
      )}
    >
      {badge ? (
        <span className="doc-numeral mb-[2px] flex size-[64px] shrink-0 items-center justify-center rounded-full border border-doc-accent/65 text-[24px] text-doc-accent tabular-nums">
          {num}
        </span>
      ) : (
        <p className="doc-numeral text-[60px] leading-[0.95] tracking-[-0.03em] whitespace-nowrap text-doc-accent/85 tabular-nums">
          {num}
        </p>
      )}
      <div className="flex min-w-px flex-1 flex-col gap-[5px] overflow-hidden">
        <p
          className={cn(
            'doc-display w-full truncate leading-[1.2] tracking-[-0.02em]',
            badge ? 'text-[34px]' : 'text-[36px]',
          )}
        >
          {title}
        </p>
        {sub}
      </div>
      <p
        className={cn(
          'doc-latin mb-[4px] text-[10.5px] leading-normal tracking-[0.22em] whitespace-nowrap',
          badge ? 'text-doc-accent/85' : 'text-doc-muted/80',
        )}
      >
        {tag}
      </p>
    </div>
  )
}

/** 分节标题：克制排版标题 + 轻量旁注 */
export function SectionTitle({
  title,
  note,
  className,
}: {
  title: React.ReactNode
  note?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex w-full shrink-0 items-baseline justify-between gap-4 overflow-hidden leading-normal whitespace-nowrap',
        className,
      )}
    >
      <p className="doc-display truncate text-[20px] tracking-[-0.015em]">{title}</p>
      {note ? (
        <p className="doc-body shrink-0 text-[12px] tracking-[0.02em] text-doc-muted tabular-nums">
          {note}
        </p>
      ) : null}
    </div>
  )
}

export type DeckColumn = { label: string; className: string }

/** Apple / 瑞士画册极简明细表：去掉厚重实色表头与斑马纹，以 1px 柔和细线与清晰对齐呈现专业数据。 */
export function DeckTable({
  ctx,
  columns,
  rows,
  rowClassName = 'h-[48px] text-[13.5px]',
  tinted,
}: {
  ctx: DeckCtx
  columns: DeckColumn[]
  rows: React.ReactNode[][]
  rowClassName?: string
  tinted?: boolean[]
}) {
  const t = ctx.theme.table
  return (
    <div className="flex w-full shrink-0 flex-col overflow-hidden">
      <div
        className={cn(
          'doc-strong flex h-[36px] w-full shrink-0 items-center border-b text-[11.5px] leading-normal tracking-[0.06em]',
          t === 'gold'
            ? 'border-doc-accent/55 text-doc-accent'
            : 'border-doc-ink/20 text-doc-muted',
        )}
      >
        {columns.map((c) => (
          <p key={c.label} className={cn('shrink-0 truncate px-[10px] first:pl-0', c.className)}>
            {c.label}
          </p>
        ))}
      </div>
      {rows.map((cells, i) => (
        <div
          key={i}
          className={cn(
            'flex w-full shrink-0 items-center overflow-hidden border-b border-doc-rule/75 leading-[1.45]',
            rowClassName,
            tinted?.[i] && 'bg-(--deck-service-row)/55',
            i === rows.length - 1 && 'border-doc-rule/90',
          )}
        >
          {cells.map((cell, j) => (
            <div
              key={j}
              className={cn('min-w-0 shrink-0 truncate px-[10px] first:pl-0', columns[j].className)}
            >
              {cell}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** 极简提示卡：去掉重描边盒子，采用低饱和底色与极细左侧强调线，克制承载交付边界说明。 */
export function Panel({
  title,
  children,
  className,
}: {
  title?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex w-full shrink-0 flex-col gap-[6px] overflow-hidden rounded-[6px] border-l-2 border-doc-accent/65 bg-(--deck-panel)/55 px-[18px] py-[14px]',
        className,
      )}
    >
      {title ? (
        <p className="doc-display text-[15px] leading-[1.5] tracking-[-0.01em]">{title}</p>
      ) : null}
      <div className="doc-body text-[13px] leading-[1.7] text-doc-muted">{children}</div>
    </div>
  )
}

/** 氛围照片：极简画廊装裱 + 通透磨砂角标 */
export function Photo({
  src,
  width,
  height,
  note,
}: {
  src: string
  width: number
  height: number
  note?: string
}) {
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-(--deck-radius) bg-doc-stripe ring-1 ring-black/6"
      style={{ width, height }}
    >
      <img
        src={src}
        alt=""
        loading="eager"
        decoding="sync"
        className="absolute inset-0 size-full object-cover"
      />
      {note ? (
        <span className="doc-body absolute bottom-[14px] left-[16px] rounded-full bg-black/48 px-[11px] py-[4px] text-[10.5px] tracking-[0.02em] !text-white/92 backdrop-blur-[4px]">
          {note}
        </span>
      ) : null}
    </div>
  )
}

/** 标准图纸的场景单位（见 sheet-spec：1200 × 800） */
const SW = 1200
const SH = 800
const COVERAGE_SCALE: Partial<Record<PointDisplayEffect['kind'], number>> = {
  wireless: 2.5,
  motion: 1.8,
  smoke: 1.4,
  water: 1.1,
}
export type Crop = { x: number; y: number; w: number; h: number }

/** 房间在图纸上的范围（场景单位），四周留一点边，用于房间小平面 */
export function roomCrop(sheet: SheetInfo, areas: AreaInfo[]): Crop | null {
  if (!areas.length) return null
  const fx = (v: number) => ((v - sheet.x) / sheet.width) * SW
  const fy = (v: number) => ((v - sheet.y) / sheet.height) * SH
  const x0 = Math.min(...areas.map((a) => fx(a.x)))
  const y0 = Math.min(...areas.map((a) => fy(a.y)))
  const x1 = Math.max(...areas.map((a) => fx(a.x + a.width)))
  const y1 = Math.max(...areas.map((a) => fy(a.y + a.height)))
  const m = Math.max(x1 - x0, y1 - y0) * 0.1 + 12
  return clampCrop({ x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m })
}

/** 显示范围平移回图纸内（不超出图纸边缘，避免出现空白） */
function clampCrop(c: Crop): Crop {
  const w = Math.min(c.w, SW)
  const h = Math.min(c.h, SH)
  return { x: Math.min(Math.max(0, c.x), SW - w), y: Math.min(Math.max(0, c.y), SH - h), w, h }
}

/** 整层平面的显示范围：图纸四周留白较多时，放大到房间与点位所在的范围 */
export function contentCrop(sheet: SheetInfo, areas: AreaInfo[], points: DeckPoint[]): Crop | null {
  const xs: number[] = []
  const ys: number[] = []
  for (const a of areas) {
    xs.push(((a.x - sheet.x) / sheet.width) * SW, ((a.x + a.width - sheet.x) / sheet.width) * SW)
    ys.push(((a.y - sheet.y) / sheet.height) * SH, ((a.y + a.height - sheet.y) / sheet.height) * SH)
  }
  for (const p of points) {
    if (p.rx == null || p.ry == null) continue
    xs.push(p.rx * SW)
    ys.push(p.ry * SH)
  }
  if (xs.length < 2) return null
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  // 已经占满大半张图纸时不裁切
  if ((x1 - x0) * (y1 - y0) > SW * SH * 0.62) return null
  const m = 48
  return clampCrop({ x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m })
}

/**
 * 户型平面 + 点位：底图用 <img>，点位用 SVG（设备图标 + 可选覆盖代号）。
 * 默认 `showAreas=false` 干净呈现户型底图与点位，不叠生硬区域框线（区域信息仍用于自动居中裁切）。
 */
export function PlanView({
  ctx,
  sheet,
  points,
  areas = [],
  showAreas = false,
  width,
  height,
  crop,
  coverage = false,
  displayEffects,
  grid,
  sheetOpacity,
}: {
  ctx: DeckCtx
  sheet: SheetInfo
  points: DeckPoint[]
  areas?: AreaInfo[]
  /** 是否在底图上叠加区域框线（默认 false，保持画廊级干净平面图）。 */
  showAreas?: boolean
  width: number
  height: number
  crop?: Crop | null
  /** 覆盖展示页放大信号与感应波形，沿用点位图的类型化效果。 */
  coverage?: boolean
  /** 灯光光晕 / 感应波纹。不传则沿用 coverage（兼容旧调用）。 */
  displayEffects?: boolean
  /** 显示网格。不传则保持此前的做法（不画网格）。 */
  grid?: boolean
  /** 底图透明度系数 0–1，乘在主题底图透明度（浅色 0.62 / 深色 0.8）上。不传则不额外淡化。 */
  sheetOpacity?: number
}) {
  const box = crop ?? { x: 0, y: 0, w: SW, h: SH }
  const k = Math.min(width / box.w, height / box.h)
  const vw = width / k
  const vh = height / k
  // 显示框比裁切范围宽（或高）时，多出的部分尽量落在图纸内；比整张图纸还大时居中
  const fit = (c: number, len: number, view: number, full: number) =>
    view >= full ? (full - view) / 2 : Math.min(Math.max(0, c + len / 2 - view / 2), full - view)
  const vx = fit(box.x, box.w, vw, SW)
  const vy = fit(box.y, box.h, vh, SH)
  const u = (px: number) => px / k
  const dense = points.length > 48
  const effectsEnabled = displayEffects ?? coverage
  const effects = buildPointDisplayEffects(
    points.flatMap((p) =>
      p.rx == null || p.ry == null
        ? []
        : [{ id: p.id, deviceType: p.deviceType, x: p.rx * SW, y: p.ry * SH, angle: p.angle }],
    ),
    MARKER.size,
  ).map((effect) =>
    coverage
      ? {
          ...effect,
          size: effect.size * (COVERAGE_SCALE[effect.kind] ?? 1),
        }
      : effect,
  )
  return (
    <div className="relative shrink-0 overflow-hidden" style={{ width, height }}>
      {sheet.url ? (
        <img
          src={sheet.url}
          alt=""
          loading="eager"
          decoding="sync"
          className="absolute max-w-none select-none"
          style={{
            left: -vx * k,
            top: -vy * k,
            width: SW * k,
            height: SH * k,
            opacity: (ctx.theme.mood === 'dark' ? 0.8 : 0.62) * (sheetOpacity ?? 1),
          }}
        />
      ) : null}
      <svg
        className="absolute inset-0"
        width={width}
        height={height}
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        aria-hidden
      >
        {effectsEnabled ? <PointDisplayEffects effects={effects} idPrefix="proposal-plan" /> : null}
        {grid ? <PlanGrid x0={vx} y0={vy} x1={vx + vw} y1={vy + vh} /> : null}
        {showAreas
          ? areas.map((a) => {
              const px = (x: number) => ((x - sheet.x) / sheet.width) * SW
              const py = (y: number) => ((y - sheet.y) / sheet.height) * SH
              const [lx, ly] = areaLabelAnchor(a)
              return (
                <g key={a.id}>
                  <polygon
                    points={areaOutline(a)
                      .map(([x, y]) => `${px(x)},${py(y)}`)
                      .join(' ')}
                    fill="none"
                    style={{ stroke: 'var(--deck-plan-code)' }}
                    strokeOpacity={0.35}
                    strokeWidth={u(1)}
                    strokeLinejoin="round"
                  />
                  <text
                    x={px(lx) + u(6)}
                    y={py(ly) + u(15)}
                    fontSize={u(11)}
                    style={{ fill: 'var(--deck-plan-code)', fontFamily: 'var(--doc-font-body)' }}
                    fillOpacity={0.85}
                    stroke="#ffffff"
                    strokeWidth={u(3)}
                    paintOrder="stroke"
                  >
                    {a.name}
                  </text>
                </g>
              )
            })
          : null}
        {points.map((p) => {
          if (p.rx == null || p.ry == null) return null
          const cx = p.rx * SW
          const cy = p.ry * SH
          const s = u(dense ? 20 : 24)
          return (
            <g key={p.id}>
              <image
                href={markerSrc(p.deviceType)}
                x={cx - s / 2}
                y={cy - s / 2}
                width={s}
                height={s}
              />
              {coverage && p.code ? (
                <text
                  x={cx}
                  y={cy + s / 2 + u(12)}
                  textAnchor="middle"
                  fontSize={u(10)}
                  fill="#334155"
                  stroke="#ffffff"
                  strokeWidth={u(3)}
                  paintOrder="stroke"
                >
                  {p.code}
                </text>
              ) : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/**
 * 方案平面图上的网格（坐标参考网）：与点位图工作台上的网格同风格——
 * 未标定的中性 20 单位细线 + 100 单位粗线，色板用不刺眼的 slate。
 * 只在本页可见范围内画（x0..x1 / y0..y1），不计入命中、不写业务数据。
 */
function PlanGrid({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }) {
  const spec = gridSpec(null, 1)
  return (
    <g pointerEvents="none" data-deck-plan-grid="true">
      {(
        [
          [spec.major, 0.28, 0.8],
          [spec.minor, 0.14, 0.6],
        ] as const
      ).map(([step, strokeOpacity, strokeWidth], i) =>
        step ? (
          <path
            key={i}
            d={gridPath(x0, y0, x1, y1, step)}
            fill="none"
            stroke="#64748b"
            strokeOpacity={strokeOpacity}
            strokeWidth={strokeWidth}
            vectorEffect="non-scaling-stroke"
          />
        ) : null,
      )}
    </g>
  )
}

/** 平面画框（纯白/象牙画布，极细 1px 柔和边框），内含安静顶栏标签 */
export function PlanCard({
  left,
  right,
  children,
  className,
}: {
  left?: React.ReactNode
  right?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'relative flex shrink-0 flex-col overflow-hidden rounded-[8px] border border-doc-rule/75 bg-(--deck-card) text-[#1d1d1f]',
        className,
      )}
    >
      {left || right ? (
        <div className="doc-body absolute inset-x-[24px] top-[14px] z-10 flex items-baseline justify-between text-[12px] text-[#6e6e73]">
          <span>{left}</span>
          <span className="tabular-nums">{right}</span>
        </div>
      ) : null}
      {children}
    </div>
  )
}
