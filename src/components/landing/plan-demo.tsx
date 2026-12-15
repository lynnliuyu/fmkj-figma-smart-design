'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'

import {
  effectiveStripWidthScale,
  resolveArchScaleSummary,
  sheetSymbolScaleFactor,
} from '@/board/core/scale'
import { deviceSymbolScale } from '@/board/core/symbols'
import { deviceLook } from '@/board/packs/smart-home/look'
import {
  formatMmMeters,
  LightStripSvgGroup,
  resolveNormStripPoints,
} from '@/components/light-strip-svg-group'
import { planAreaLabelAt } from '@/components/plan-figure'
import { PointMarker } from '@/components/point-marker'
import { polylinePathD } from '@/lib/light-strip-svg'
import { Badge } from '@astryxdesign/core/Badge'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { categoryOfType, DEVICE_CATEGORIES } from '@/lib/device-types'
import type { LandingShowcase, ShowcaseLine, ShowcasePoint } from '@/lib/landing-showcase'
import { PENDING_QUOTE_PRICE_BADGE } from '@/lib/quotes'
import { cn } from '@/lib/utils'

import { money } from './section'
import {
  buildLineByProductId,
  buildLineByType,
  deviceTypeName,
  resolveShowcaseLineForPoint,
} from './showcase-shared'

/** 点位图坐标系：标准图纸 3:2 */
const VW = 1200
const VH = 800
const ICON = 34

type PendingShowcaseLine = NonNullable<
  NonNullable<LandingShowcase['quote']>['pendingPriceLines']
>[number]

type Row = {
  key: string
  type: string
  qty: number
  line: ShowcaseLine | null
  pendingLine: PendingShowcaseLine | null
  subtotal: number
}

const catSlug = (type: string) => categoryOfType(type)?.slug ?? 'other'
const CAT_ORDER = new Map<string, number>(DEVICE_CATEGORIES.map((c, i) => [c.slug, i]))
const catOrder = (type: string) => CAT_ORDER.get(catSlug(type)) ?? -1

/**
 * 首页与分享页产品窗口：户型图与点位，右侧清单按「点位数量 × 报价单价」实时汇总。
 * 悬停（或点按）设备看价签；点清单行在图上高亮同类设备；点图例隐藏某类设备，清单即时重算。
 */
export function PlanDemo({ data }: { data: LandingShowcase }) {
  const [sheetId, setSheetId] = useState(data.sheets[0]?.id ?? '')
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [hoverType, setHoverType] = useState<string | null>(null)
  const [pinnedType, setPinnedType] = useState<string | null>(null)
  const [ticket, setTicket] = useState<ShowcasePoint | null>(null)
  const sheet = data.sheets.find((s) => s.id === sheetId) ?? data.sheets[0]
  const quote = data.quote
  const isDemo = data.isDemo === true
  const isQuoteConfirmed = Boolean(
    quote &&
    (quote.status === 'accepted' || quote.status === 'confirmed' || quote.isFinalized === true),
  )
  const quoteStatusBadge = quote
    ? isQuoteConfirmed
      ? { variant: 'success' as const, label: '已确认' }
      : quote.status === 'sent'
        ? { variant: 'warning' as const, label: '已发送' }
        : { variant: 'neutral' as const, label: '草稿' }
    : null
  const focusType = hoverType ?? pinnedType

  const lineOf = useMemo(() => buildLineByType(quote?.lines), [quote?.lines])
  const lineByProductId = useMemo(() => buildLineByProductId(quote?.lines), [quote?.lines])
  const pendingLineOf = useMemo(
    () => buildLineByType(quote?.pendingPriceLines),
    [quote?.pendingPriceLines],
  )
  const pendingByProductId = useMemo(
    () => buildLineByProductId(quote?.pendingPriceLines),
    [quote?.pendingPriceLines],
  )
  const allPendingQuote = Boolean(
    quote &&
    quote.lines.length === 0 &&
    (quote.pendingPriceLines?.length ?? 0) > 0 &&
    quote.fees.length === 0 &&
    !(quote.discount > 0),
  )

  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of sheet?.points ?? [])
      counts.set(catSlug(p.type), (counts.get(catSlug(p.type)) ?? 0) + 1)
    return DEVICE_CATEGORIES.filter((c) => counts.has(c.slug)).map((c) => ({
      ...c,
      count: counts.get(c.slug)!,
    }))
  }, [sheet])

  const visible = useMemo(
    () => (sheet?.points ?? []).filter((p) => !hidden.has(catSlug(p.type))),
    [sheet, hidden],
  )
  const order = useMemo(
    () => new Map([...visible].sort((a, b) => a.rx - b.rx).map((p, i) => [p.id, i])),
    [visible],
  )

  const { rows, floorTotal } = useMemo(() => {
    const grouped = new Map<
      string,
      {
        type: string
        qty: number
        line: ShowcaseLine | null
        pendingLine: PendingShowcaseLine | null
      }
    >()
    for (const p of visible) {
      const line = resolveShowcaseLineForPoint(p, quote?.lines, lineByProductId, lineOf)
      const pendingLine = !line
        ? resolveShowcaseLineForPoint(
            p,
            quote?.pendingPriceLines,
            pendingByProductId,
            pendingLineOf,
          )
        : null
      const identity = line
        ? (line.productId ?? `${line.sku}|${line.name}|${line.price}`)
        : pendingLine
          ? (pendingLine.productId ?? `${pendingLine.sku}|${pendingLine.name}`)
          : ''
      const key = identity ? `${p.type}::${identity}` : p.type
      const existing = grouped.get(key)
      if (existing) {
        existing.qty += 1
      } else {
        grouped.set(key, { type: p.type, qty: 1, line, pendingLine })
      }
    }
    const list: Row[] = [...grouped.entries()]
      .map(([key, entry]) => ({
        key,
        type: entry.type,
        qty: entry.qty,
        line: entry.line,
        pendingLine: entry.pendingLine,
        subtotal: entry.line ? Math.round(entry.line.price * entry.qty * 100) / 100 : 0,
      }))
      .sort((a, b) => catOrder(a.type) - catOrder(b.type) || b.subtotal - a.subtotal)
    const total = Math.round(list.reduce((s, r) => s + r.subtotal, 0) * 100) / 100
    return { rows: list, floorTotal: total }
  }, [
    visible,
    quote?.lines,
    quote?.pendingPriceLines,
    lineByProductId,
    lineOf,
    pendingByProductId,
    pendingLineOf,
  ])

  if (!sheet) return null
  const vw = sheet.width && sheet.width > 0 ? sheet.width : VW
  const vh = sheet.height && sheet.height > 0 ? sheet.height : VH
  const isPortrait = vh > vw
  const scaleFactor = sheetSymbolScaleFactor(sheet.mmPerUnit)
  const stripWidthScale = effectiveStripWidthScale(sheet.mmPerUnit) * 1.05
  const archScale =
    sheet.mmPerUnit && sheet.mmPerUnit > 0
      ? resolveArchScaleSummary({
          sheetW: vw,
          sheetH: vh,
          mmPerUnit: sheet.mmPerUnit,
          scaleSource: sheet.scaleSource,
        })
      : null
  const toggleCategory = (slug: string, on: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev)
      if (on) next.delete(slug)
      else next.add(slug)
      return next
    })
  const ticketLine = ticket
    ? resolveShowcaseLineForPoint(ticket, quote?.lines, lineByProductId, lineOf)
    : null
  const ticketPendingLine =
    ticket && !ticketLine
      ? resolveShowcaseLineForPoint(
          ticket,
          quote?.pendingPriceLines,
          pendingByProductId,
          pendingLineOf,
        )
      : null

  return (
    <div
      role="group"
      aria-label={
        isDemo ? `示例项目「${data.project.name}」点位图演示` : `项目「${data.project.name}」点位图`
      }
      className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-window"
    >
      {/* 窗口抬头：项目、楼层、报价状态 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-muted/50 px-4 py-2.5 sm:px-5">
        <p className="min-w-0 truncate text-sm font-medium">
          {data.project.name}
          <span className="hidden font-normal text-muted-foreground sm:inline"> · 点位图</span>
        </p>
        {/* 仅系统内置示例项目显示「示例项目」徽标，真实客户项目严禁误标 */}
        {isDemo ? <Badge variant="neutral" className="shrink-0" label="示例项目" /> : null}
        <div className="order-last w-full sm:order-none sm:w-auto">
          <TabList
            value={sheet.id}
            onChange={(v: string) => {
              setSheetId(v)
              setTicket(null)
              setPinnedType(null)
            }}
            size="sm"
            aria-label="楼层"
          >
            {data.sheets.map((s) => (
              <Tab
                key={s.id}
                value={s.id}
                label={s.floor}
                panelId="plan-canvas"
                endContent={
                  <span className="text-muted-foreground tabular-nums">{s.points.length}</span>
                }
              />
            ))}
          </TabList>
        </div>
        {quote && quoteStatusBadge ? (
          <div className="ml-auto flex shrink-0 items-center gap-2 text-sm">
            <Badge
              variant={quoteStatusBadge.variant}
              className="hidden sm:inline-flex"
              label={quoteStatusBadge.label}
            />
            <span className="font-semibold tabular-nums">
              {allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : money(quote.total)}
            </span>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[10.5rem_minmax(0,1fr)_21rem] xl:grid-cols-[11rem_minmax(0,1fr)_23rem] [&>*]:min-w-0">
        {/* 图例：设备类别，点一下隐藏 / 显示 */}
        <div className="flex flex-col gap-2 border-b border-border px-4 py-3 lg:border-r lg:border-b-0 lg:px-3 lg:py-4">
          <p className="px-1 text-xs text-muted-foreground">图例 · 点击筛选</p>
          <div
            className="flex flex-wrap gap-1 lg:flex-col"
            role="group"
            aria-label="按设备类别显示"
          >
            {categories.map((c) => (
              <ToggleButton
                key={c.slug}
                size="sm"
                label={c.name}
                isPressed={!hidden.has(c.slug)}
                onPressedChange={(on) => toggleCategory(c.slug, on)}
                icon={
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: c.color }}
                  />
                }
                className={cn(
                  'h-8 justify-start gap-2 rounded-lg px-2 text-xs font-normal text-muted-foreground lg:w-full',
                  !hidden.has(c.slug) && 'text-foreground',
                )}
              >
                <span className="flex-1 text-left">{c.name}</span>
                <span className="text-muted-foreground tabular-nums">{c.count}</span>
              </ToggleButton>
            ))}
          </div>
        </div>

        {/* 户型图与点位：图纸始终是白纸，竖向户型自适应竖幅画布 */}
        <div className="flex flex-col items-center justify-center border-b border-border p-3 sm:p-4 lg:border-r lg:border-b-0">
          <div
            id="plan-canvas"
            className={cn(
              'relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-border',
              isPortrait && 'max-w-[540px]',
            )}
            style={{ aspectRatio: `${vw} / ${vh}` }}
          >
            <Image
              src={sheet.url}
              alt={`${data.project.name} ${sheet.name}`}
              fill
              sizes="(min-width: 1280px) 780px, (min-width: 1024px) 560px, 100vw"
              className="object-contain opacity-70"
              unoptimized
              priority
            />
            {archScale ? (
              <span
                data-slot="share-scale-badge"
                className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-white/90 px-2 py-0.5 text-[11px] font-medium text-neutral-700 tabular-nums shadow-xs ring-1 ring-neutral-200"
              >
                {archScale.statusText}
              </span>
            ) : null}
            <svg
              viewBox={`0 0 ${vw} ${vh}`}
              className="absolute inset-0 size-full"
              role="img"
              aria-label={`${sheet.floor}点位图，显示 ${visible.length} 个设备点位`}
            >
              {sheet.areas.map((a) => (
                <text
                  key={a.id}
                  x={planAreaLabelAt(a)[0] * vw + 8}
                  y={planAreaLabelAt(a)[1] * vh + 22}
                  fontSize={Math.max(11, Math.round(15 * Math.pow(scaleFactor, 0.45)))}
                  fontWeight={500}
                  className="fill-neutral-500"
                  stroke="white"
                  strokeWidth={4}
                  paintOrder="stroke"
                >
                  {a.name}
                </text>
              ))}
              {visible.map((p) => {
                const dim = focusType != null && p.type !== focusType
                const isStrip = p.type === 'light-strip'
                const iconSize = ICON * deviceSymbolScale(p.type) * scaleFactor
                const src = deviceLook(p.type).art?.srcSm
                const stripPts = isStrip ? resolveNormStripPoints(p, vw, vh) : null
                return (
                  <g
                    key={`${sheet.id}-${p.id}`}
                    className="cursor-pointer [transform-box:fill-box] [transform-origin:center] motion-safe:animate-marker-in"
                    style={{ animationDelay: `${(order.get(p.id) ?? 0) * 9}ms` }}
                    onPointerEnter={() => setTicket(p)}
                    onPointerLeave={() => setTicket((t) => (t?.id === p.id ? null : t))}
                    onClick={() => setTicket((t) => (t?.id === p.id ? null : p))}
                  >
                    <g
                      className="transition-opacity duration-200"
                      style={{ opacity: dim ? 0.14 : 1 }}
                    >
                      {stripPts ? (
                        <>
                          <LightStripSvgGroup
                            pts={stripPts}
                            widthScale={stripWidthScale}
                            highlighted={focusType === p.type}
                            lengthMm={p.stripPath ? (p.stripLengthMm ?? null) : null}
                          />
                          <path
                            d={polylinePathD(stripPts)}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={18}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </>
                      ) : (
                        <>
                          {focusType === p.type ? (
                            <circle
                              cx={p.rx * vw}
                              cy={p.ry * vh}
                              r={iconSize * 0.7}
                              className="fill-primary/15 stroke-primary"
                              strokeWidth={1.5}
                            />
                          ) : null}
                          {src ? (
                            <image
                              href={src}
                              x={p.rx * vw - iconSize / 2}
                              y={p.ry * vh - iconSize / 2}
                              width={iconSize}
                              height={iconSize}
                            />
                          ) : (
                            <circle
                              cx={p.rx * vw}
                              cy={p.ry * vh}
                              r={Math.max(4, 8 * deviceSymbolScale(p.type) * scaleFactor)}
                              fill={categoryOfType(p.type)?.color}
                            />
                          )}
                          <circle
                            cx={p.rx * vw}
                            cy={p.ry * vh}
                            r={Math.max(12, iconSize * 0.6)}
                            fill="transparent"
                          />
                        </>
                      )}
                    </g>
                  </g>
                )
              })}
            </svg>
            {ticket ? (
              <PriceTicket
                point={ticket}
                line={ticketLine ?? null}
                pendingLine={ticketPendingLine ?? null}
              />
            ) : null}
          </div>
        </div>

        {/* 实时清单 */}
        <aside aria-label="实时报价清单" className="relative flex min-h-96 flex-col lg:min-h-0">
          <div className="flex flex-col lg:absolute lg:inset-0">
            <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
              <p className="text-sm font-medium">实时清单 · {sheet.floor}</p>
              <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
                {visible.length} 个点位 → {rows.length} 行
              </p>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto">
              {rows.map((r, i) => (
                <li
                  key={r.key}
                  className="px-1.5 motion-safe:animate-ledger-in"
                  style={{ animationDelay: `${120 + i * 40}ms` }}
                >
                  <button
                    type="button"
                    aria-pressed={pinnedType === r.type}
                    aria-label={`在图上高亮${deviceTypeName(r.type)}`}
                    onClick={() => setPinnedType(pinnedType === r.type ? null : r.type)}
                    onMouseEnter={() => setHoverType(r.type)}
                    onMouseLeave={() => setHoverType(null)}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors',
                      pinnedType === r.type ? 'bg-primary/8' : 'hover:bg-muted/60',
                    )}
                  >
                    <PointMarker type={r.type} className="mt-0.5 size-6 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm leading-snug text-foreground">
                        {r.line?.name ?? r.pendingLine?.name ?? deviceTypeName(r.type)}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                        {r.line
                          ? `${r.qty} ${r.line.unit} × ${money(r.line.price)}`
                          : r.pendingLine
                            ? `${r.qty} ${r.pendingLine.unit} · ${PENDING_QUOTE_PRICE_BADGE}`
                            : `${r.qty} 个 · 未选型`}
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-right text-sm font-medium tabular-nums">
                      {r.line ? money(r.subtotal) : r.pendingLine ? PENDING_QUOTE_PRICE_BADGE : '—'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-t border-border px-4 py-4 sm:px-5">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">本层设备小计</span>
                <span className="font-medium tabular-nums">{money(floorTotal)}</span>
              </div>
              {quote ? (
                <>
                  <div className="mt-2 flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium">
                      {quote.pendingPriceLines?.length ? '已定价合计' : '全屋报价合计'}
                    </span>
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                      {allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : money(quote.total)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {data.sheets.length} 层设备 {money(quote.productTotal)}
                    {quote.fees.map((f) => ` · ${f.name} ${money(f.amount)}`).join('')}
                    {quote.discount ? ` · 优惠 −${money(quote.discount)}` : ''}
                  </p>
                </>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

/** 价签：设备名称、型号、单价、所在房间 */
function PriceTicket({
  point,
  line,
  pendingLine,
}: {
  point: ShowcasePoint
  line: ShowcaseLine | null
  pendingLine: { name: string; sku: string; unit: string } | null
}) {
  const below = point.ry < 0.28
  const shift = point.rx < 0.18 ? '0%' : point.rx > 0.82 ? '-100%' : '-50%'
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-60 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg"
      style={{
        left: `${point.rx * 100}%`,
        top: `${point.ry * 100}%`,
        transform: `translate(${shift}, ${below ? '22px' : 'calc(-100% - 22px)'})`,
      }}
    >
      <div className="flex items-start gap-2.5">
        <PointMarker type={point.type} className="size-8" />
        <div className="min-w-0">
          <p className="text-sm leading-snug font-medium">
            {line?.name ?? pendingLine?.name ?? deviceTypeName(point.type)}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {line?.sku || pendingLine?.sku || '尚未选型'}
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex items-baseline justify-between border-t border-border pt-2 text-xs">
        <span className="text-muted-foreground">
          {point.room ?? '未分区'}
          {point.code ? ` · ${point.code}` : ''}
          {point.stripLengthMm ? ` · ${formatMmMeters(point.stripLengthMm)}` : ''}
        </span>
        <span className="text-base font-semibold tabular-nums">
          {line ? money(line.price) : pendingLine ? PENDING_QUOTE_PRICE_BADGE : '—'}
          {line ? (
            <span className="text-xs font-normal text-muted-foreground"> / {line.unit}</span>
          ) : null}
        </span>
      </div>
    </div>
  )
}
