import { BrandLogo } from '@/components/brand-logo'
import { PlanFigure } from '@/components/plan-figure'
import { PlanLegend } from '@/components/plan-legend'
import { PointMarker } from '@/components/point-marker'
import { ProductThumb } from '@/components/product-thumb'
import { DocSectionHeading, docTable } from '@/documents/parts'
import type { DocStyle } from '@/documents/types'
import type { CatalogProduct } from '@/lib/cached-data'
import { DEFAULT_PAYMENTS, paymentAmounts, rmbUpper } from '@/lib/contracts'
import type { QuoteFloorGroup } from '@/lib/quote-areas'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'
import type { Quote } from '@/payload-types'

export type PrintQuoteItem = NonNullable<Quote['items']>[number]
export type PrintQuoteFee = NonNullable<Quote['fees']>[number]
export type QuoteSystemGroup = {
  key: string
  name: string
  color: string
  rows: { item: PrintQuoteItem; i: number }[]
  subtotal: number
  quantity: number
}

export type QuotePrintContext = {
  style: DocStyle
  t: ReturnType<typeof docTable>
  systems: QuoteSystemGroup[]
  floors: QuoteFloorGroup[]
  items: PrintQuoteItem[]
  fees: PrintQuoteFee[]
  showImages: boolean
  showPlans: boolean
  markers: 'symbol' | 'product'
  share: (n: number) => string
  productById: Map<string, CatalogProduct>
  productIdOf: (i: PrintQuoteItem) => string | null
  imageOf: (i: PrintQuoteItem) => string | null
}

function FloorPlanBlock({
  floor,
  markers,
  showHeader = false,
}: {
  floor: QuoteFloorGroup
  markers: 'symbol' | 'product'
  showHeader?: boolean
}) {
  if (!floor.sheetUrl) return null
  return (
    <div data-pdf-block className={cn('break-inside-avoid', showHeader && 'space-y-1.5')}>
      {showHeader ? (
        <div className="flex items-baseline justify-between text-[12px]">
          <span className="doc-strong">
            {floor.sheetName && floor.sheetName !== floor.floorName
              ? `${floor.floorName} · ${floor.sheetName}`
              : floor.floorName}
          </span>
          <span className="text-[11px] text-doc-muted">
            {floor.pointCount} 个点位 · 小计 {yuan(floor.subtotal)}
          </span>
        </div>
      ) : null}
      <div className="overflow-hidden rounded-doc border border-doc-rule bg-white">
        <PlanFigure
          sheetUrl={floor.sheetUrl}
          points={floor.planPoints}
          areas={floor.planAreas}
          mode={markers}
          className="w-full"
        />
      </div>
      <PlanLegend
        points={floor.planPoints}
        className={showHeader ? 'pt-1' : 'mt-2.5 break-inside-avoid'}
      />
    </div>
  )
}

function FeesSection({
  fees,
  t,
  style,
  heading,
  cellPad = 'py-1.5',
}: {
  fees: PrintQuoteFee[]
  t: QuotePrintContext['t']
  style: DocStyle
  heading?: string
  cellPad?: string
}) {
  if (!fees.length) return null
  const table = (
    <table className="w-full border-collapse text-[12px]">
      <tbody>
        {fees.map((fee, i) => (
          <tr key={fee.id ?? i} className={t.row(i)}>
            <td className={cn(t.td, cellPad)}>{fee.name}</td>
            <td className={cn(t.td, cellPad, 'text-right tabular-nums')}>{yuan(fee.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  return heading ? (
    <section className="break-inside-avoid">
      <DocSectionHeading style={style} className="mb-2" title={heading} />
      {table}
    </section>
  ) : (
    table
  )
}

function SystemDot({ color, label }: { color: string; label: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  )
}

function QuoteItemsTable({
  rows,
  t,
  showImages,
  imageOf,
  variant,
  fees = [],
}: {
  rows: { item: PrintQuoteItem; i: number }[]
  t: QuotePrintContext['t']
  showImages: boolean
  imageOf: (i: PrintQuoteItem) => string | null
  variant: 'system' | 'standard' | 'compact'
  fees?: PrintQuoteFee[]
}) {
  const isSystem = variant === 'system'
  const rowPad = variant === 'compact' ? 'py-1' : isSystem ? 'py-1.5' : 'py-2'
  const numCell = cn(t.td, isSystem && 'py-1.5', 'text-right whitespace-nowrap tabular-nums')

  return (
    <table
      className={cn(
        'w-full border-collapse',
        isSystem && 'table-fixed',
        variant === 'compact' ? 'text-[11px]' : 'text-[12px]',
      )}
    >
      <thead>
        <tr className={t.head}>
          <th className={cn(t.th, 'w-10')}>序号</th>
          {showImages ? <th className={cn(t.th, 'w-14')}>图片</th> : null}
          <th className={t.th}>产品</th>
          <th className={cn(t.th, isSystem && 'w-36')}>型号</th>
          <th className={cn(t.th, isSystem ? 'w-20 text-right' : 'min-w-[64px] text-right')}>
            单价
          </th>
          <th className={cn(t.th, isSystem ? 'w-16 text-right' : 'min-w-[48px] text-right')}>
            数量
          </th>
          <th className={cn(t.th, isSystem ? 'w-24 text-right' : 'min-w-[76px] text-right')}>
            金额
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ item, i }, k) => {
          const img = showImages ? imageOf(item) : null
          return (
            <tr key={item.id ?? i} className={t.row(k)}>
              <td className={cn(t.td, 'tabular-nums', rowPad)}>{i + 1}</td>
              {showImages ? (
                <td className={cn(t.td, isSystem ? 'py-1' : 'py-1.5')}>
                  {img || isSystem ? (
                    <ProductThumb
                      src={img}
                      alt={item.name}
                      className={isSystem ? 'size-9' : 'size-10'}
                    />
                  ) : (
                    <PointMarker
                      type={item.deviceType ?? 'other'}
                      className="size-10 rounded-doc bg-doc-soft p-1"
                    />
                  )}
                </td>
              ) : null}
              <td
                className={cn(t.td, rowPad, !isSystem && 'max-w-[210px] [overflow-wrap:anywhere]')}
              >
                {item.name}
              </td>
              <td
                className={cn(
                  t.td,
                  isSystem
                    ? 'py-1.5 break-all text-doc-muted'
                    : 'max-w-[150px] text-doc-muted [overflow-wrap:anywhere]',
                )}
              >
                {item.sku}
              </td>
              <td className={numCell}>{yuan(item.price)}</td>
              <td className={numCell}>
                {item.quantity}
                {item.unit ? ` ${item.unit}` : ''}
              </td>
              <td className={numCell}>{yuan(item.price * item.quantity)}</td>
            </tr>
          )
        })}
        {fees.map((fee, i) => (
          <tr key={fee.id ?? `fee-${i}`} className={t.row(rows.length + i)}>
            <td className={cn(t.td, 'py-2 tabular-nums')}>{rows.length + i + 1}</td>
            <td className={cn(t.td, 'py-2')} colSpan={showImages ? 5 : 4}>
              {fee.name}
            </td>
            <td className={cn(t.td, 'py-2 text-right tabular-nums')}>{yuan(fee.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function QuoteSystemLayout({ ctx }: { ctx: QuotePrintContext }) {
  const { style, t, systems, items, fees, showImages, share, imageOf } = ctx
  return (
    <div className="space-y-5">
      <section data-pdf-block className="break-inside-avoid">
        <DocSectionHeading
          style={style}
          className="mb-2"
          title="系统汇总"
          note={`${systems.length} 个系统 · ${items.length} 行设备`}
        />
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className={t.head}>
              <th className={t.th}>系统</th>
              <th className={cn(t.th, 'w-20 text-right')}>设备行数</th>
              <th className={cn(t.th, 'w-20 text-right')}>数量</th>
              <th className={cn(t.th, 'w-28 text-right')}>小计</th>
              <th className={cn(t.th, 'w-36')}>占比</th>
            </tr>
          </thead>
          <tbody>
            {systems.map((g, i) => (
              <tr key={g.key} className={t.row(i)}>
                <td className={cn(t.td, 'py-1.5')}>
                  <SystemDot color={g.color} label={g.name} />
                </td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{g.rows.length}</td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{g.quantity}</td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{yuan(g.subtotal)}</td>
                <td className={cn(t.td, 'py-1.5')}>
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-doc-stripe">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: share(g.subtotal), backgroundColor: g.color }}
                      />
                    </span>
                    <span className="w-9 text-right text-[11px] text-doc-muted tabular-nums">
                      {share(g.subtotal)}
                    </span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {systems.map((g) => (
        <section key={g.key}>
          <DocSectionHeading
            style={style}
            className="mb-2"
            title={<SystemDot color={g.color} label={`${g.name}系统`} />}
            note={`${g.rows.length} 行 · 小计 ${yuan(g.subtotal)}`}
          />
          <QuoteItemsTable
            rows={g.rows}
            t={t}
            showImages={showImages}
            imageOf={imageOf}
            variant="system"
          />
        </section>
      ))}
      <FeesSection fees={fees} t={t} style={style} heading="服务与附加费用" />
    </div>
  )
}

export function QuoteBudgetLayout({
  ctx,
  pricedTotals,
  discount,
  emptyDraft,
  totalDisplay,
  hasPendingPrices,
}: {
  ctx: QuotePrintContext
  pricedTotals: { productTotal: number; feeTotal: number; total: number }
  discount: number
  emptyDraft: boolean
  totalDisplay: string
  hasPendingPrices: boolean
}) {
  const { style, t, systems, floors, items, share } = ctx
  const paymentPlanAmounts = emptyDraft ? [] : paymentAmounts(pricedTotals.total, DEFAULT_PAYMENTS)

  return (
    <div className="space-y-4">
      <section
        data-pdf-block
        className="grid grid-cols-[1fr_auto] items-end gap-6 rounded-doc border border-doc-rule p-4 break-inside-avoid"
      >
        <div>
          <div className="text-[12px] text-doc-muted">
            {hasPendingPrices ? '已定价合计' : '报价合计'}
          </div>
          <div className="doc-numeral mt-1 text-[34px] leading-none text-doc-accent">
            {totalDisplay}
          </div>
          {emptyDraft ? null : (
            <div className="mt-2 text-[12px] text-doc-muted">
              大写：{rmbUpper(pricedTotals.total)}
            </div>
          )}
        </div>
        <div className="space-y-1 text-right text-[12px]">
          <div>
            <span className="text-doc-muted">设备 </span>
            <span className="tabular-nums">
              {emptyDraft ? '—' : yuan(pricedTotals.productTotal)}
            </span>
          </div>
          {pricedTotals.feeTotal ? (
            <div>
              <span className="text-doc-muted">服务与附加 </span>
              <span className="tabular-nums">{yuan(pricedTotals.feeTotal)}</span>
            </div>
          ) : null}
          {discount ? (
            <div>
              <span className="text-doc-muted">优惠 </span>
              <span className="tabular-nums">-{yuan(discount)}</span>
            </div>
          ) : null}
          <div className="text-doc-muted">
            {items.length} 行设备 · 共 {items.reduce((s, i) => s + i.quantity, 0)} 件
          </div>
        </div>
      </section>
      <div className={cn('grid gap-5', floors.length ? 'grid-cols-2' : 'grid-cols-1')}>
        <section data-pdf-block className="min-w-0 break-inside-avoid">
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
                className="grid grid-cols-[4.5rem_minmax(1rem,1fr)_5.5rem_2rem] items-center gap-2"
              >
                <SystemDot color={g.color} label={g.name} />
                <span className="h-2 overflow-hidden rounded-full bg-doc-stripe">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: share(g.subtotal), backgroundColor: g.color }}
                  />
                </span>
                <span className="text-right whitespace-nowrap tabular-nums">
                  {yuan(g.subtotal)}
                </span>
                <span className="text-right whitespace-nowrap text-doc-muted tabular-nums">
                  {share(g.subtotal)}
                </span>
              </div>
            ))}
          </div>
        </section>
        {floors.length ? (
          <section data-pdf-block className="min-w-0 break-inside-avoid">
            <DocSectionHeading
              style={style}
              className="mb-2"
              title="各楼层设备"
              note="按点位图统计"
            />
            <table className="w-full border-collapse text-[12px]">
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
                    <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{f.rooms.length}</td>
                    <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{f.pointCount}</td>
                    <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                      {yuan(f.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
      <section data-pdf-block className="break-inside-avoid">
        <DocSectionHeading
          style={style}
          className="mb-2"
          title="参考付款节点"
          note="签订合同后以合同约定为准"
        />
        <table className="w-full border-collapse text-[12px]">
          <tbody>
            {DEFAULT_PAYMENTS.map((p, i) => (
              <tr key={p.name} className={t.row(i)}>
                <td className={cn(t.td, 'w-10 py-1.5 tabular-nums')}>{i + 1}</td>
                <td className={cn(t.td, 'py-1.5')}>{p.name}</td>
                <td className={cn(t.td, 'w-16 py-1.5 text-right tabular-nums')}>{p.percent}%</td>
                <td className={cn(t.td, 'w-32 py-1.5 text-right tabular-nums')}>
                  {emptyDraft ? '—' : yuan(paymentPlanAmounts[i] ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

export function QuoteDetailedLayout({ ctx }: { ctx: QuotePrintContext }) {
  const { style, t, systems, fees, productById, productIdOf, imageOf } = ctx
  return (
    <div className="space-y-5">
      {systems.map((g) => (
        <section key={g.key} className="break-inside-avoid-page">
          <DocSectionHeading
            style={style}
            className="mb-2"
            title={<SystemDot color={g.color} label={g.name} />}
            note={`小计 ${yuan(g.subtotal)}`}
          />
          <div className="grid grid-cols-2 gap-2">
            {g.rows.map(({ item, i }) => {
              const brand = productById.get(productIdOf(item) ?? '')?.brand
              const img = imageOf(item)
              return (
                <div
                  key={item.id ?? i}
                  className="flex gap-3 rounded-doc border border-doc-rule p-2 break-inside-avoid"
                >
                  {img ? (
                    <ProductThumb src={img} alt={item.name} className="size-16" />
                  ) : (
                    <PointMarker
                      type={item.deviceType ?? 'other'}
                      className="size-16 rounded-doc bg-doc-soft p-2"
                    />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col text-[11px]">
                    {brand ? (
                      <BrandLogo name={brand.name} logo={brand.logo} className="h-3 max-w-14" />
                    ) : null}
                    <div className="doc-strong mt-0.5 leading-snug [overflow-wrap:anywhere]">
                      {item.name}
                    </div>
                    <div className="mt-1 text-[10px] leading-relaxed text-doc-muted [overflow-wrap:anywhere]">
                      {item.sku}
                    </div>
                    <div className="mt-2 flex justify-between gap-2 tabular-nums">
                      <span className="text-doc-muted">
                        {yuan(item.price)} × {item.quantity}
                        {item.unit ?? ''}
                      </span>
                      <span className="doc-strong">{yuan(item.price * item.quantity)}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
      <FeesSection fees={fees} t={t} style={style} cellPad="py-2" />
    </div>
  )
}

export function QuoteStandardLayout({ ctx, layout }: { ctx: QuotePrintContext; layout: string }) {
  const { style, t, floors, items, fees, showPlans, showImages, markers, imageOf } = ctx
  return (
    <>
      {layout === 'area' ? (
        <section className="mb-6 space-y-5">
          <DocSectionHeading
            style={style}
            title="按楼层 · 点位图与房间配置"
            note={`${floors.length} 层 · ${floors.reduce((s, f) => s + f.rooms.length, 0)} 个房间`}
          />
          {floors.map((floor) => (
            <div key={floor.sheetId} className="space-y-2.5">
              <div
                data-pdf-keep-next
                className="flex items-baseline justify-between bg-doc-stripe px-2.5 py-1.5 text-[12px]"
              >
                <div>
                  <span className="doc-strong">{floor.floorName}</span>
                  <span className="ml-2 text-[11px] text-doc-muted">
                    {floor.sheetName && floor.sheetName !== floor.floorName
                      ? `${floor.sheetName} · `
                      : ''}
                    {floor.rooms.length} 个房间 · {floor.pointCount} 个点位
                  </span>
                </div>
                <span className="doc-strong tabular-nums">楼层小计 {yuan(floor.subtotal)}</span>
              </div>
              {showPlans ? <FloorPlanBlock floor={floor} markers={markers} /> : null}
              <div className="grid grid-cols-2 gap-2.5">
                {floor.rooms.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-doc border border-doc-rule p-2.5 text-[11px] break-inside-avoid"
                  >
                    <div className="doc-strong mb-1.5 flex items-baseline justify-between border-b border-doc-rule/60 pb-1">
                      <span>
                        {r.name}
                        <span className="doc-body ml-1.5 text-doc-muted">
                          （{r.pointCount} 点位）
                        </span>
                      </span>
                      <span className="tabular-nums">{yuan(r.subtotal)}</span>
                    </div>
                    <div className="divide-y divide-doc-rule/60">
                      {r.lines.map((l) => (
                        <div
                          key={`${r.id}-${l.deviceType}-${l.productId}`}
                          className="flex items-center gap-1.5 py-1 first:pt-0 last:pb-0"
                        >
                          <PointMarker type={l.deviceType} className="size-3.5" />
                          <div className="min-w-0 flex-1">
                            <div className="leading-snug [overflow-wrap:anywhere]">{l.name}</div>
                            <div className="mt-0.5 text-[10px] leading-relaxed text-doc-muted [overflow-wrap:anywhere]">
                              {l.typeName}
                              {l.sku ? ` · ${l.sku}` : ''}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div>{yuan(l.subtotal)}</div>
                            <div className="text-[10px] text-doc-muted">
                              {yuan(l.price)} × {l.quantity}
                              {l.unit || '个'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <DocSectionHeading style={style} className="pt-2" title="整单产品汇总" />
        </section>
      ) : null}
      <QuoteItemsTable
        rows={items.map((item, i) => ({ item, i }))}
        t={t}
        showImages={showImages}
        imageOf={imageOf}
        variant={layout === 'compact' ? 'compact' : 'standard'}
        fees={fees}
      />
    </>
  )
}

export function QuoteAppendixPlans({ ctx }: { ctx: QuotePrintContext }) {
  const withSheets = ctx.floors.filter((f) => f.sheetUrl)
  if (!withSheets.length) return null
  return (
    <section className="mt-6 space-y-4">
      <DocSectionHeading style={ctx.style} title="附：各层点位布置图" />
      {withSheets.map((floor) => (
        <FloorPlanBlock key={floor.sheetId} floor={floor} markers={ctx.markers} showHeader />
      ))}
    </section>
  )
}
