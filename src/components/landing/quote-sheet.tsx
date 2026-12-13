'use client'

import { memo, useMemo } from 'react'

import { BrandLogo } from '@/components/brand-logo'
import { PendingQuotePrices } from '@/components/pending-quote-prices'
import { PointMarker } from '@/components/point-marker'
import { ProductThumb } from '@/components/product-thumb'
import {
  DocFacts,
  DocFooter,
  DocHeader,
  DocRoot,
  DocSectionHeading,
  DocSignatures,
  DocTitle,
  docTable,
} from '@/documents/parts'
import type { DocStyle } from '@/documents/types'
import type { CompanyInfo } from '@/lib/cached-data'
import { DEFAULT_PAYMENTS, paymentAmounts, rmbUpper } from '@/lib/contracts'
import { categoryOfType, DEVICE_CATEGORIES } from '@/lib/device-types'
import type { LandingShowcase, ShowcaseLine, ShowcaseQuote } from '@/lib/landing-showcase'
import { quoteShortTitle } from '@/lib/project-name'
import { PENDING_QUOTE_PRICE_BADGE, yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

import { buildLineByType, deviceTypeName } from './showcase-shared'

type IndexedLine = { item: ShowcaseLine; i: number }

function SystemDot({
  color,
  label,
  gap = 'gap-2',
}: {
  color: string
  label: string
  gap?: string
}) {
  return (
    <span className={cn('flex items-center', gap)}>
      <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  )
}

/** 报价单明细表格（按系统分表 / 标准版 / 精简版共用，消除重复 7 列表头与行样板） */
function QuoteLinesTable({
  rows,
  t,
  deskCell,
  showImages,
  expanded,
  exportPage,
  compact = false,
  showJdLink = false,
  mobileRows,
  folded = 0,
}: {
  rows: IndexedLine[]
  t: ReturnType<typeof docTable>
  deskCell: string
  showImages: boolean
  expanded: boolean
  exportPage: boolean
  compact?: boolean
  showJdLink?: boolean
  mobileRows?: number
  folded?: number
}) {
  const rowPad = showJdLink ? (compact ? 'py-1' : 'py-2') : 'py-1.5'
  const iconCls = showJdLink ? 'size-4 shrink-0' : 'size-3.5 shrink-0'
  const gapCls = showJdLink ? 'gap-2' : 'gap-1.5'

  return (
    <table
      className={cn(
        'w-full table-fixed border-collapse',
        compact ? 'text-[11px]' : 'text-[11.5px]',
      )}
    >
      <thead>
        <tr className={t.head}>
          <th className={cn(t.th, deskCell, 'w-11 whitespace-nowrap')}>序号</th>
          {showImages ? (
            <th className={cn(t.th, deskCell, 'w-12 whitespace-nowrap')}>图片</th>
          ) : null}
          <th className={t.th}>产品</th>
          {expanded ? <th className={cn(t.th, 'w-36 whitespace-nowrap')}>型号</th> : null}
          <th className={cn(t.th, 'w-20 text-right whitespace-nowrap')}>单价</th>
          <th className={cn(t.th, 'w-16 text-right whitespace-nowrap')}>数量</th>
          <th className={cn(t.th, 'w-24 text-right whitespace-nowrap')}>金额</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ item, i }, k) => (
          <tr
            key={`${item.sku}-${i}`}
            className={cn(t.row(k), mobileRows !== undefined && i >= mobileRows && 'max-sm:hidden')}
          >
            <td className={cn(t.td, deskCell, rowPad, 'text-doc-muted tabular-nums')}>{i + 1}</td>
            {showImages ? (
              <td className={cn(t.td, deskCell, 'py-1')}>
                <ProductThumb
                  src={item.image}
                  alt={item.name}
                  size={96}
                  loading="lazy"
                  className="size-8"
                />
              </td>
            ) : null}
            <td className={cn(t.td, rowPad)}>
              <span
                className={cn('flex min-w-0', gapCls, expanded ? 'items-start' : 'items-center')}
              >
                <PointMarker type={item.type} className={iconCls} />
                <span className={expanded ? undefined : 'truncate'}>{item.name}</span>
                {showJdLink && !exportPage && item.productId && item.hasJdLink ? (
                  <a
                    href={`/go/p/${item.productId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="ml-auto shrink-0 text-[10.5px] font-medium text-doc-accent hover:underline"
                  >
                    去京东查看
                  </a>
                ) : null}
              </span>
            </td>
            {expanded ? (
              <td className={cn(t.td, rowPad, 'break-all text-doc-muted')}>{item.sku}</td>
            ) : null}
            <td className={cn(t.td, rowPad, 'text-right whitespace-nowrap tabular-nums')}>
              {yuan(item.price)}
            </td>
            <td className={cn(t.td, rowPad, 'text-right whitespace-nowrap tabular-nums')}>
              {item.qty} {item.unit}
            </td>
            <td className={cn(t.td, rowPad, 'text-right whitespace-nowrap tabular-nums')}>
              {yuan(item.price * item.qty)}
            </td>
          </tr>
        ))}
        {folded > 0 ? (
          <tr className="sm:hidden">
            <td colSpan={4} className={cn(t.td, 'py-2 text-center text-doc-muted')}>
              …… 另有 {folded} 行设备
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  )
}

/** 报价单渲染纸面（预览、弹窗放大、离线 PDF 导出三处共用） */
export const QuoteSheet = memo(function QuoteSheet({
  style,
  layout,
  quote,
  data,
  company,
  expanded = false,
  exportPage = false,
}: {
  style: DocStyle
  layout: string
  quote: ShowcaseQuote
  data: LandingShowcase
  company: CompanyInfo
  expanded?: boolean
  exportPage?: boolean
}) {
  const t = docTable(style)
  const address =
    [data.project.community, data.project.address].filter(Boolean).join(' ') || data.project.name
  const quoteLabel = quoteShortTitle(quote.title, data.project.name)
  const showImages =
    layout !== 'compact' && layout !== 'budget' && quote.lines.some((l) => Boolean(l.image))

  const indexedLines = useMemo<IndexedLine[]>(
    () => quote.lines.map((item, i) => ({ item, i })),
    [quote.lines],
  )

  const systems = useMemo(() => {
    const groups = DEVICE_CATEGORIES.map((c) => ({
      key: c.slug,
      name: c.name,
      color: c.color as string,
      rows: indexedLines.filter(({ item }) => categoryOfType(item.type)?.slug === c.slug),
    })).filter((g) => g.rows.length > 0)
    const ungrouped = indexedLines.filter(({ item }) => !categoryOfType(item.type))
    const all = [
      ...groups,
      ...(ungrouped.length
        ? [{ key: 'other', name: '其他', color: '#525252', rows: ungrouped }]
        : []),
    ]
    return all.map((g) => ({
      ...g,
      subtotal: g.rows.reduce((s, { item }) => s + item.price * item.qty, 0),
      quantity: g.rows.reduce((s, { item }) => s + item.qty, 0),
    }))
  }, [indexedLines])

  const productSum = systems.reduce((s, g) => s + g.subtotal, 0) || 1
  const share = (n: number) => `${Math.round((n / productSum) * 100)}%`

  const floors = useMemo(() => {
    const lineByType = buildLineByType(quote.lines)
    const pendingTypes = new Set(quote.pendingPriceLines?.map((line) => line.type))
    return data.sheets.map((sh) => {
      const roomMap = new Map<
        string,
        {
          name: string
          pointCount: number
          subtotal: number
          lines: Map<
            string,
            {
              type: string
              name: string
              sku: string
              unit: string
              price: number
              qty: number
              subtotal: number
            }
          >
        }
      >()
      for (const pt of sh.points) {
        const line = lineByType.get(pt.type)
        if (!line && pendingTypes.has(pt.type)) continue
        const roomName = pt.room || '公共区域'
        let r = roomMap.get(roomName)
        if (!r) {
          r = { name: roomName, pointCount: 0, subtotal: 0, lines: new Map() }
          roomMap.set(roomName, r)
        }
        r.pointCount += 1
        const price = line?.price ?? 0
        r.subtotal += price
        const existing = r.lines.get(pt.type)
        if (existing) {
          existing.qty += 1
          existing.subtotal += price
        } else {
          r.lines.set(pt.type, {
            type: pt.type,
            name: line?.name || deviceTypeName(pt.type),
            sku: line?.sku || '',
            unit: line?.unit || '个',
            price,
            qty: 1,
            subtotal: price,
          })
        }
      }
      const rooms = [...roomMap.values()].map((r) => ({ ...r, lines: [...r.lines.values()] }))
      return {
        sheetId: sh.id,
        floorName: sh.floor,
        sheetName: sh.name,
        pointCount: sh.points.length,
        rooms,
        subtotal: rooms.reduce((s, r) => s + r.subtotal, 0),
      }
    })
  }, [data.sheets, quote.lines, quote.pendingPriceLines])

  const feeTotal = quote.fees.reduce((s, f) => s + f.amount, 0)
  const allPendingQuote =
    quote.lines.length === 0 &&
    (quote.pendingPriceLines?.length ?? 0) > 0 &&
    feeTotal === 0 &&
    !(quote.discount > 0)
  const totalDisplay = allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : yuan(quote.total)
  const budgetPayments = useMemo(() => paymentAmounts(quote.total, DEFAULT_PAYMENTS), [quote.total])
  const mobileRows = expanded ? quote.lines.length : 6
  const folded = expanded ? 0 : quote.lines.length - mobileRows
  const visibleSystems = expanded ? systems : systems.slice(0, 3)
  const visibleFloors = expanded ? floors : floors.slice(0, 2)
  const deskCell = exportPage ? 'table-cell' : 'hidden sm:table-cell'

  return (
    <DocRoot
      style={style}
      className={cn(
        'mx-auto overflow-hidden rounded-md shadow-sm ring-1 ring-foreground/10',
        expanded ? 'max-w-4xl' : 'max-w-3xl',
      )}
    >
      <div
        data-export-page={exportPage ? 'flow' : undefined}
        className={cn('bg-doc-paper text-xs leading-relaxed', exportPage ? 'p-8' : 'p-4 sm:p-8')}
      >
        <DocHeader
          style={style}
          company={company}
          meta={data.isDemo ? '报价单样张' : '方案报价单'}
        />
        <div className="mt-6">
          <DocTitle
            style={style}
            no={allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : yuan(quote.total).replace('.00', '')}
            title="报价单"
            subtitle={`${data.project.name} · ${quoteLabel}（${data.sheets.length} 层 · ${data.pointCount} 个点位）`}
            tag="QUOTATION"
          />
        </div>
        <DocFacts
          cols={2}
          className="mt-5 border-y border-doc-rule py-3"
          items={[
            ['客户', data.project.customer || '—'],
            ['项目', data.project.name],
            ['地址', address],
            ['主平台', data.project.platform || '—'],
            [
              '规模',
              `${data.sheets.length} 层 · ${data.roomCount} 个房间 · ${data.pointCount} 个点位`,
            ],
            ['有效期', '30 天'],
          ]}
        />

        <div className="mt-5">
          {layout === 'system' ? (
            <div className="space-y-5">
              <section>
                <DocSectionHeading
                  style={style}
                  className="mb-2"
                  title="系统汇总"
                  note={`${systems.length} 个系统 · ${quote.lines.length} 行设备`}
                />
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr className={t.head}>
                      <th className={t.th}>系统</th>
                      <th className={cn(t.th, deskCell, 'w-16 text-right')}>行数</th>
                      <th className={cn(t.th, 'w-16 text-right')}>数量</th>
                      <th className={cn(t.th, 'w-24 text-right')}>小计</th>
                      <th className={cn(t.th, deskCell, 'w-32')}>占比</th>
                    </tr>
                  </thead>
                  <tbody>
                    {systems.map((g, i) => (
                      <tr key={g.key} className={t.row(i)}>
                        <td className={cn(t.td, 'py-1.5')}>
                          <SystemDot color={g.color} label={g.name} />
                        </td>
                        <td className={cn(t.td, deskCell, 'py-1.5 text-right tabular-nums')}>
                          {g.rows.length}
                        </td>
                        <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{g.quantity}</td>
                        <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                          {yuan(g.subtotal)}
                        </td>
                        <td className={cn(t.td, deskCell, 'py-1.5')}>
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-doc-stripe">
                              <span
                                className="block h-full rounded-full"
                                style={{ width: share(g.subtotal), backgroundColor: g.color }}
                              />
                            </span>
                            <span className="w-8 text-right text-[10.5px] text-doc-muted tabular-nums">
                              {share(g.subtotal)}
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              {visibleSystems.map((g) => (
                <section key={g.key}>
                  <DocSectionHeading
                    style={style}
                    className="mb-2"
                    title={<SystemDot color={g.color} label={`${g.name}系统`} />}
                    note={`${g.rows.length} 行 · 小计 ${yuan(g.subtotal)}`}
                  />
                  <QuoteLinesTable
                    rows={g.rows}
                    t={t}
                    deskCell={deskCell}
                    showImages={showImages}
                    expanded={expanded}
                    exportPage={exportPage}
                  />
                </section>
              ))}
              {!expanded && systems.length > 3 ? (
                <p className="text-center text-[11px] text-doc-muted">
                  …… 另有{' '}
                  {systems
                    .slice(3)
                    .map((s) => `${s.name}系统`)
                    .join('、')}
                  （完整版包含全部 {systems.length} 个系统分表）
                </p>
              ) : null}
            </div>
          ) : layout === 'budget' ? (
            <div className="space-y-5">
              <section className="grid grid-cols-1 items-end gap-4 rounded-doc border border-doc-rule p-4 sm:grid-cols-[1fr_auto]">
                <div>
                  <div className="text-[11.5px] text-doc-muted">
                    {quote.pendingPriceLines?.length ? '已定价合计' : '报价合计'}
                  </div>
                  <div className="doc-numeral mt-1 text-[30px] leading-none text-doc-accent">
                    {totalDisplay}
                  </div>
                  {allPendingQuote ? null : (
                    <div className="mt-2 text-[11.5px] text-doc-muted">
                      大写：{rmbUpper(quote.total)}
                    </div>
                  )}
                </div>
                <div className="space-y-1 text-left text-[11.5px] sm:text-right">
                  <div>
                    <span className="text-doc-muted">设备 </span>
                    <span className="tabular-nums">{yuan(quote.productTotal)}</span>
                  </div>
                  {feeTotal > 0 ? (
                    <div>
                      <span className="text-doc-muted">服务与附加 </span>
                      <span className="tabular-nums">{yuan(feeTotal)}</span>
                    </div>
                  ) : null}
                  {quote.discount ? (
                    <div>
                      <span className="text-doc-muted">优惠 </span>
                      <span className="tabular-nums">-{yuan(quote.discount)}</span>
                    </div>
                  ) : null}
                  <div className="text-doc-muted">
                    {quote.lines.length} 行设备 · 共 {quote.lines.reduce((s, i) => s + i.qty, 0)} 件
                  </div>
                </div>
              </section>
              <section>
                <DocSectionHeading
                  style={style}
                  className="mb-2"
                  title="各系统预算"
                  note="按设备类别汇总"
                />
                <div className="space-y-2 text-[11.5px]">
                  {systems.map((g) => (
                    <div
                      key={g.key}
                      className="grid grid-cols-[6rem_1fr_5.5rem_2.5rem] items-center gap-2.5"
                    >
                      <SystemDot color={g.color} label={g.name} gap="gap-1.5" />
                      <span className="h-2 overflow-hidden rounded-full bg-doc-stripe">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: share(g.subtotal), backgroundColor: g.color }}
                        />
                      </span>
                      <span className="text-right tabular-nums">{yuan(g.subtotal)}</span>
                      <span className="text-right text-doc-muted tabular-nums">
                        {share(g.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
              {floors.length ? (
                <section>
                  <DocSectionHeading
                    style={style}
                    className="mb-2"
                    title="各楼层设备"
                    note="按点位图统计"
                  />
                  <table className="w-full border-collapse text-[11.5px]">
                    <thead>
                      <tr className={t.head}>
                        <th className={t.th}>楼层</th>
                        <th className={cn(t.th, 'text-right')}>房间</th>
                        <th className={cn(t.th, 'text-right')}>点位</th>
                        <th className={cn(t.th, 'text-right')}>设备金额</th>
                      </tr>
                    </thead>
                    <tbody>
                      {floors.map((f, i) => (
                        <tr key={f.sheetId} className={t.row(i)}>
                          <td className={cn(t.td, 'py-1.5')}>{f.floorName}</td>
                          <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                            {f.rooms.length}
                          </td>
                          <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                            {f.pointCount}
                          </td>
                          <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                            {yuan(f.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ) : null}
              <section>
                <DocSectionHeading
                  style={style}
                  className="mb-2"
                  title="参考付款节点"
                  note="签订合同后以合同约定为准"
                />
                <table className="w-full border-collapse text-[11.5px]">
                  <tbody>
                    {DEFAULT_PAYMENTS.map((p, i) => (
                      <tr key={p.name} className={t.row(i)}>
                        <td className={cn(t.td, 'w-8 py-1.5 tabular-nums')}>{i + 1}</td>
                        <td className={cn(t.td, 'py-1.5')}>{p.name}</td>
                        <td className={cn(t.td, 'w-14 py-1.5 text-right tabular-nums')}>
                          {p.percent}%
                        </td>
                        <td className={cn(t.td, 'w-28 py-1.5 text-right tabular-nums')}>
                          {yuan(budgetPayments[i] ?? 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          ) : layout === 'detailed' ? (
            <div className="space-y-5">
              {visibleSystems.map((g) => (
                <section key={g.key}>
                  <DocSectionHeading
                    style={style}
                    className="mb-2"
                    title={<SystemDot color={g.color} label={g.name} />}
                    note={`小计 ${yuan(g.subtotal)}`}
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {g.rows.map(({ item, i }) => (
                      <div
                        key={`${item.sku}-${i}`}
                        className="flex gap-3 rounded-doc border border-doc-rule p-2"
                      >
                        <ProductThumb
                          src={item.image}
                          alt={item.name}
                          size={120}
                          loading="lazy"
                          className="size-14 shrink-0"
                        />
                        <div className="flex min-w-0 flex-1 flex-col text-[11px]">
                          {item.brandName ? (
                            <BrandLogo
                              name={item.brandName}
                              logo={item.brandLogo ?? null}
                              className="h-3 max-w-14"
                            />
                          ) : null}
                          <div className="doc-strong mt-0.5 line-clamp-1 leading-snug">
                            {item.name}
                          </div>
                          <div className="truncate text-[10px] text-doc-muted">{item.sku}</div>
                          <div className="mt-auto flex items-baseline justify-between gap-2 pt-1 tabular-nums">
                            <span className="text-doc-muted">
                              {yuan(item.price)} × {item.qty}
                              {item.unit}
                            </span>
                            <span className="flex items-center gap-2">
                              {!exportPage && item.productId && item.hasJdLink ? (
                                <a
                                  href={`/go/p/${item.productId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-[10px] font-medium text-doc-accent hover:underline"
                                >
                                  去京东查看
                                </a>
                              ) : null}
                              <span className="doc-strong">{yuan(item.price * item.qty)}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
              {!expanded && systems.length > 3 ? (
                <p className="text-center text-[11px] text-doc-muted">
                  …… 另有{' '}
                  {systems
                    .slice(3)
                    .map((s) => s.name)
                    .join('、')}{' '}
                  等系统产品卡片
                </p>
              ) : null}
            </div>
          ) : layout === 'area' ? (
            <div className="space-y-5">
              <DocSectionHeading
                style={style}
                title="按楼层 · 房间配置明细"
                note={`${floors.length} 层 · ${floors.reduce((s, f) => s + f.rooms.length, 0)} 个房间`}
              />
              {visibleFloors.map((floor) => (
                <div key={floor.sheetId} className="space-y-2.5">
                  <div className="flex items-baseline justify-between bg-doc-stripe px-2.5 py-1.5 text-[11.5px]">
                    <div>
                      <span className="doc-strong">{floor.floorName}</span>
                      <span className="ml-2 text-[10.5px] text-doc-muted">
                        {floor.sheetName && floor.sheetName !== floor.floorName
                          ? `${floor.sheetName} · `
                          : ''}
                        {floor.rooms.length} 个房间 · {floor.pointCount} 个点位
                      </span>
                    </div>
                    <span className="doc-strong tabular-nums">楼层小计 {yuan(floor.subtotal)}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(expanded ? floor.rooms : floor.rooms.slice(0, 4)).map((r) => (
                      <div
                        key={r.name}
                        className="rounded-doc border border-doc-rule p-2.5 text-[11px]"
                      >
                        <div className="doc-strong mb-1.5 flex items-baseline justify-between border-b border-doc-rule/60 pb-1">
                          <span>
                            {r.name}
                            <span className="doc-body ml-1 text-doc-muted">
                              （{r.pointCount} 点位）
                            </span>
                          </span>
                          <span className="tabular-nums">{yuan(r.subtotal)}</span>
                        </div>
                        <div className="divide-y divide-doc-rule/60">
                          {(expanded ? r.lines : r.lines.slice(0, 4)).map((l) => (
                            <div
                              key={l.type}
                              className="flex items-center gap-1.5 py-1 first:pt-0 last:pb-0"
                            >
                              <PointMarker type={l.type} className="size-3.5 shrink-0" />
                              <div className="min-w-0 flex-1 truncate">{l.name}</div>
                              <div className="shrink-0 text-right tabular-nums">
                                {yuan(l.price)} × {l.qty}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {!expanded && floors.length > 2 ? (
                <p className="text-center text-[11px] text-doc-muted">
                  …… 另有{' '}
                  {floors
                    .slice(2)
                    .map((f) => f.floorName)
                    .join('、')}{' '}
                  房间配置及整单产品汇总表
                </p>
              ) : null}
            </div>
          ) : (
            <QuoteLinesTable
              rows={indexedLines}
              t={t}
              deskCell={deskCell}
              showImages={showImages}
              expanded={expanded}
              exportPage={exportPage}
              compact={layout === 'compact'}
              showJdLink
              mobileRows={mobileRows}
              folded={folded}
            />
          )}
        </div>

        {layout !== 'budget' ? (
          <div className="mt-5 ml-auto w-full max-w-72 space-y-1">
            <SumRow label="产品小计" value={yuan(quote.productTotal)} />
            {quote.fees.map((fee) => (
              <SumRow key={fee.name} label={fee.name} value={yuan(fee.amount)} />
            ))}
            {quote.discount ? <SumRow label="优惠" value={`-${yuan(quote.discount)}`} /> : null}
            <div className="flex items-baseline justify-between border-t border-doc-ink/30 pt-2">
              <span className="doc-strong">
                {quote.pendingPriceLines?.length ? '已定价合计' : '合计'}
              </span>
              <span className="doc-numeral text-xl text-doc-accent">{totalDisplay}</span>
            </div>
          </div>
        ) : null}

        <PendingQuotePrices
          className="mt-5 border-t border-doc-rule pt-3"
          lines={quote.pendingPriceLines ?? []}
        />
        <DocSignatures
          className="mt-8"
          parties={[{ label: '客户确认签字' }, { label: `${company.name} 盖章` }]}
        />
        <DocFooter className="mt-6" left={address} center="QUOTATION · V1.0" right={company.name} />
      </div>
    </DocRoot>
  )
})

function SumRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-doc-muted">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
