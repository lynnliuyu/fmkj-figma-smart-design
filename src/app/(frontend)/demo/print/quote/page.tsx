import '../../demo-detail.css'

import { loadPublicDemoCatalog } from '@/app/(frontend)/demo/_components/load-demo-catalog'
import { PrintTable } from '@/app/(frontend)/print/_components/project-print-shell'
import { PrintToolbar } from '@/components/print-toolbar'
import {
  DocArticle,
  DocFacts,
  DocFooter,
  DocHeader,
  DocRoot,
  DocSectionHeading,
  DocSignatures,
  DocTitle,
  docTable,
} from '@/documents/parts'
import { allStyles } from '@/documents/registry'
import type { DocStyle } from '@/documents/types'
import {
  buildDemoQuoteDocsFromState,
  DEMO_DOC_COMPANY,
  DEMO_PRINT_ECOSYSTEMS,
  DEMO_PRINT_HOUSES,
  type DemoQuoteDoc,
  type DemoQuoteDocRow,
} from '@/lib/demo-print-docs'
import {
  buildDemoPrintHref,
  computeDemoProjectState,
  parseDemoEcosystem,
  parseDemoEnabledCategories,
  parseDemoHouseSlug,
  parseDemoOverrides,
  sanitizeDemoReturnPath,
  type DemoBackPath,
} from '@/lib/demo-project-overview'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '全屋智能报价单 · 示例项目',
  robots: { index: false, follow: false },
}

const layouts = [
  { value: 'system', label: '按系统' },
  { value: 'room', label: '按楼层/房间' },
  { value: 'compact', label: '精简版' },
  { value: 'budget', label: '预算概览' },
] as const

const modes = [
  { value: 'owner', label: '业主透明价' },
  { value: 'integrator', label: '集成商留白' },
] as const

type Search = Record<string, string | string[] | undefined>
const currency = 'text-right whitespace-nowrap tabular-nums'

function moneyCell(value: number | null, pending: boolean, mode: DemoQuoteDoc['mode']) {
  if (mode === 'integrator') return null
  if (pending || value === null) return '待选型'
  return yuan(value)
}

function ItemsTable({
  style,
  rows,
  mode,
  compact,
}: {
  style: DocStyle
  rows: DemoQuoteDocRow[]
  mode: DemoQuoteDoc['mode']
  compact?: boolean
}) {
  const table = docTable(style)
  const cell = cn(table.td, compact ? 'py-1' : 'py-1.5', 'align-top')
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <PrintTable
        table={table}
        className="min-w-[590px] table-fixed text-[11px] print:min-w-0"
        headClassName="print:table-header-group"
        columns={[
          ['产品 / 品牌 / 型号', 'w-[30%]'],
          ['选型与说明'],
          ['数量', 'w-[8%] text-right'],
          ['单位', 'w-[7%]'],
          ['单价', 'w-[13%] text-right'],
          ['小计', 'w-[14%] text-right'],
        ]}
      >
        {rows.map((row, index) => (
          <tr key={row.key} className={cn(table.row(index), 'break-inside-avoid')}>
            <td className={cell}>
              <div className="font-medium">{row.name}</div>
              <div className="text-[10px] wrap-anywhere text-doc-muted">
                {row.brand} · {row.model}
              </div>
            </td>
            <td className={cell}>
              {row.spec}
              {row.placement ? <div className="text-doc-muted">{row.placement}</div> : null}
            </td>
            <td className={cn(cell, currency)}>{row.quantity}</td>
            <td className={cell}>{row.unit}</td>
            <td className={cn(cell, currency)} data-quote-money>
              {moneyCell(row.unitPrice, row.pricePending, mode)}
            </td>
            <td className={cn(cell, currency)} data-quote-money>
              {moneyCell(row.subtotal, row.pricePending, mode)}
            </td>
          </tr>
        ))}
      </PrintTable>
    </div>
  )
}

function Totals({ style, quote }: { style: DocStyle; quote: DemoQuoteDoc }) {
  const table = docTable(style)
  const totalText =
    quote.mode === 'integrator' ? null : quote.total !== null ? yuan(quote.total) : '待选型'
  return (
    <section className="space-y-2 break-inside-avoid" data-pdf-block>
      <DocSectionHeading style={style} title="报价汇总" />
      <table className="w-full table-fixed border-collapse text-[11.5px]">
        <thead>
          <tr className={table.head}>
            <th colSpan={2} className={table.th}>
              项目与范围
            </th>
            <th className={cn(table.th, 'w-[24%] text-right')}>金额</th>
          </tr>
        </thead>
        <tbody>
          <tr className={table.row(0)}>
            <td colSpan={2} className={cn(table.td, 'py-1.5')}>
              已定价在售硬件小计
              {quote.pendingLineCount > 0 ? `（另有 ${quote.pendingLineCount} 类设备待选型）` : ''}
            </td>
            <td className={cn(table.td, currency)} data-quote-money>
              {totalText}
            </td>
          </tr>
          <tr className={table.row(1)}>
            <td colSpan={2} className={cn(table.td, 'py-1.5 text-doc-muted')}>
              深化设计、安装与调试服务
            </td>
            <td className={cn(table.td, currency, 'text-doc-muted')}>按现场复尺核定</td>
          </tr>
          <tr className={cn(table.head, 'font-semibold')}>
            <td colSpan={2} className={cn(table.td, 'py-2')}>
              已定价设备参考合计
              {quote.upperTotal ? `（大写：${quote.upperTotal}）` : ''}
            </td>
            <td className={cn(table.td, currency)} data-quote-money>
              {totalText}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  )
}

function Budget({ style, quote }: { style: DocStyle; quote: DemoQuoteDoc }) {
  const table = docTable(style)
  return (
    <section className="space-y-2 break-inside-avoid" data-pdf-block>
      <DocSectionHeading style={style} title="分系统预算概览" />
      <PrintTable
        table={table}
        className="text-[11px]"
        columns={[
          ['系统名称'],
          ['设备品类数', 'w-[16%] text-right'],
          ['已定价小计', 'w-[24%] text-right'],
        ]}
      >
        {quote.systems.map((system, index) => (
          <tr key={system.name} className={table.row(index)}>
            <td className={cn(table.td, 'py-1.5')}>{system.name}</td>
            <td className={cn(table.td, currency)}>{system.rows.length}</td>
            <td className={cn(table.td, currency)} data-quote-money>
              {quote.mode === 'integrator'
                ? null
                : system.subtotal !== null
                  ? yuan(system.subtotal)
                  : '待选型'}
            </td>
          </tr>
        ))}
      </PrintTable>
    </section>
  )
}

export default async function DemoPrintQuotePage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  const params = await searchParams
  const house = parseDemoHouseSlug(
    params.house ?? params.demo ?? (params.from === '/demo/180' ? '180' : '110'),
  )
  const eco = parseDemoEcosystem(params.eco)
  const mode = params.mode === 'integrator' ? 'integrator' : 'owner'
  const layout = layouts.find(({ value }) => value === params.layout) ?? layouts[0]
  const styles = allStyles()
  const style = styles.find(({ id }) => id === params.style) ?? styles[0]
  const back = sanitizeDemoReturnPath(params.from ?? `/demo/${house}`)
  const overrides = parseDemoOverrides(params.overrides)

  const catalog = await loadPublicDemoCatalog()
  const initialState = computeDemoProjectState(house, catalog, eco, undefined, overrides)
  const enabledCats = parseDemoEnabledCategories(params.cats, initialState.presentCategories)
  const state = enabledCats
    ? computeDemoProjectState(house, catalog, eco, enabledCats, overrides)
    : initialState
  const quote = buildDemoQuoteDocsFromState(state, mode)

  const makeHref = (patch: {
    house?: typeof house
    eco?: typeof eco
    mode?: typeof mode
    layout?: (typeof layouts)[number]['value']
    style?: string
  }) => {
    const nextHouse = patch.house ?? house
    const base = buildDemoPrintHref('quote', {
      house: nextHouse,
      eco: patch.eco ?? eco,
      mode: patch.mode ?? mode,
      from: (nextHouse === '180' ? '/demo/180' : '/demo/110') as DemoBackPath,
      enabledCategories: nextHouse === house ? state.enabledCategories : undefined,
      presentCategories: nextHouse === house ? state.presentCategories : undefined,
      overrides: nextHouse === house ? overrides : undefined,
    })
    const url = new URL(base, 'http://localhost')
    url.searchParams.set('layout', patch.layout ?? layout.value)
    url.searchParams.set('style', patch.style ?? style.id)
    return `${url.pathname}${url.search}`
  }

  const groups = [
    {
      label: '户型',
      value: house,
      options: DEMO_PRINT_HOUSES.map(({ value, label }) => ({
        value,
        label,
        href: makeHref({ house: value }),
      })),
    },
    {
      label: '生态',
      value: eco,
      options: DEMO_PRINT_ECOSYSTEMS.map(({ value, label }) => ({
        value,
        label,
        href: makeHref({ eco: value }),
      })),
    },
    {
      label: '报价版本',
      value: mode,
      options: modes.map(({ value, label }) => ({
        value,
        label,
        href: makeHref({ mode: value }),
      })),
    },
    {
      label: '版式',
      value: layout.value,
      options: layouts.map(({ value, label }) => ({
        value,
        label,
        href: makeHref({ layout: value }),
      })),
    },
    {
      label: '风格',
      value: style.id,
      options: styles.map(({ id, name }) => ({
        value: id,
        label: name,
        href: makeHref({ style: id }),
      })),
    },
  ]

  return (
    <main className="demo-print-quote-page min-h-screen bg-muted/40 pb-8 print:min-h-0 print:bg-white print:pb-0">
      <style>{'@media print { @page { size: A4 portrait; margin: 14mm; } }'}</style>
      <PrintToolbar
        back={back}
        exportName={`${quote.number}-${layout.label}-${mode === 'owner' ? '业主版' : '留白版'}`}
        groups={groups}
        localExport
      />
      <DocRoot style={style}>
        <DocArticle className="space-y-5">
          <div className="space-y-4 break-inside-avoid" data-pdf-block>
            <DocHeader style={style} company={DEMO_DOC_COMPANY} meta={quote.date} />
            <DocTitle
              style={style}
              title={layout.value === 'budget' ? '全屋智能报价单 · 预算概览' : '全屋智能报价单'}
              subtitle={`${quote.project.name} · ${quote.ecosystem}`}
              tag="QUOTATION"
            />
            <DocFacts
              className="border-y border-doc-rule py-3"
              items={[
                ['报价单号', quote.number],
                ['编制日期', quote.date],
                ['项目面积', `${quote.project.areaSqm} m²`],
                ['户型结构', `${quote.project.dimensions} · ${quote.floorCount} 层`],
                ['当前点位', `${quote.totalPoints} 点 · ${quote.roomCount} 区`],
                ['数据口径', '实时在售产品库公开零售价（缺 SKU 标待选型）'],
              ]}
            />
          </div>

          {layout.value === 'budget' ? (
            <>
              <Totals style={style} quote={quote} />
              <Budget style={style} quote={quote} />
            </>
          ) : layout.value === 'compact' ? (
            <>
              <section className="space-y-2">
                <DocSectionHeading style={style} title="设备明细" className="break-after-avoid" />
                <ItemsTable style={style} rows={quote.items} mode={mode} compact />
              </section>
              <Totals style={style} quote={quote} />
            </>
          ) : layout.value === 'room' ? (
            <>
              {quote.floors.map((floor) => (
                <section key={floor.id} className="space-y-3">
                  <DocSectionHeading
                    style={style}
                    className="break-after-avoid"
                    title={`${floor.floorTag} · ${floor.name}`}
                    note={`${floor.visiblePoints} / ${floor.totalPoints} 点`}
                  />
                  {floor.rooms.map((room) => (
                    <div key={`${floor.id}-${room.name}`} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium">
                        <span>{room.name}</span>
                        <span className="text-doc-muted">
                          {room.pointCount} 点
                          {mode === 'owner' && room.subtotal !== null
                            ? ` · ${yuan(room.subtotal)}`
                            : ''}
                        </span>
                      </div>
                      <ItemsTable style={style} rows={room.rows} mode={mode} compact />
                    </div>
                  ))}
                </section>
              ))}
              <Totals style={style} quote={quote} />
            </>
          ) : (
            <>
              {quote.systems.map((system) => (
                <section key={system.name} className="space-y-1.5">
                  <DocSectionHeading
                    style={style}
                    className="break-after-avoid"
                    title={system.name}
                    note={`${system.rows.length} 项${
                      mode === 'owner' && system.subtotal !== null
                        ? ` · ${yuan(system.subtotal)}`
                        : ''
                    }`}
                  />
                  <ItemsTable style={style} rows={system.rows} mode={mode} />
                </section>
              ))}
              <Totals style={style} quote={quote} />
            </>
          )}

          <section className="space-y-4 break-inside-avoid" data-pdf-block>
            <DocSectionHeading style={style} title="双方确认" />
            <DocSignatures
              parties={[{ label: '甲方（业主签字）' }, { label: '乙方（服务商签字 / 盖章）' }]}
              className="border border-doc-rule p-4"
            />
            <DocFooter left={`繁梦空间 · ${quote.project.name}`} right={quote.number} />
          </section>
        </DocArticle>
      </DocRoot>
    </main>
  )
}
