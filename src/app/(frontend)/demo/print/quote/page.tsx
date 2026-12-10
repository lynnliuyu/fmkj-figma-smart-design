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
  buildDemoQuoteDocs,
  DEMO_DOC_COMPANY,
  DEMO_PRINT_ECOSYSTEMS,
  demoEcosystemId,
} from '@/lib/demo-print-docs'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const metadata = { title: '全屋智能报价单 · 示范', robots: { index: false, follow: false } }

const layouts = [
  { value: 'system', label: '按系统' },
  { value: 'room', label: '按房间' },
  { value: 'compact', label: '精简版' },
  { value: 'budget', label: '预算概览' },
] as const

const modes = [
  { value: 'owner', label: '业主透明价' },
  { value: 'integrator', label: '集成商留白' },
]

type Search = Record<string, string | string[] | undefined>
type Quote = ReturnType<typeof buildDemoQuoteDocs>
const money = (value: number | null) => (value === null ? null : yuan(value))
const currency = 'text-right whitespace-nowrap tabular-nums'

function ItemsTable({
  style,
  rows,
  compact,
}: {
  style: DocStyle
  rows: Quote['items']
  compact?: boolean
}) {
  const table = docTable(style)
  const cell = cn(table.td, compact ? 'py-1' : 'py-1.5', 'align-top')
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[590px] table-fixed border-collapse text-[11px] print:min-w-0">
        <thead className="print:table-header-group">
          <tr className={table.head}>
            <th className={cn(table.th, 'w-[29%]')}>产品 / 品牌 / 型号</th>
            <th className={table.th}>规格与安装位置</th>
            <th className={cn(table.th, 'w-[8%] text-right')}>数量</th>
            <th className={cn(table.th, 'w-[7%]')}>单位</th>
            <th className={cn(table.th, 'w-[13%] text-right')}>单价</th>
            <th className={cn(table.th, 'w-[14%] text-right')}>小计</th>
          </tr>
        </thead>
        <tbody>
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
                {money(row.unitPrice)}
              </td>
              <td className={cn(cell, currency)} data-quote-money>
                {money(row.subtotal)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Totals({ style, quote }: { style: DocStyle; quote: Quote }) {
  const table = docTable(style)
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
              硬件设备小计
            </td>
            <td className={cn(table.td, currency)} data-quote-money>
              {money(quote.hardware)}
            </td>
          </tr>
          {quote.services.map((fee, index) => (
            <tr key={fee.title} className={table.row(index + 1)}>
              <td className={cn(table.td, 'w-[27%] py-1.5 font-medium')}>{fee.title}</td>
              <td className={cn(table.td, 'py-1.5')}>
                {fee.unitLabel} · {fee.detail}
              </td>
              <td className={cn(table.td, currency)} data-quote-money>
                {money(fee.amount)}
              </td>
            </tr>
          ))}
          <tr className={table.row(0)}>
            <td colSpan={2} className={cn(table.td, 'py-1.5')}>
              深化设计与安装调试费小计
            </td>
            <td className={cn(table.td, currency)} data-quote-money>
              {money(quote.service)}
            </td>
          </tr>
          <tr className="border-y border-doc-rule bg-doc-soft font-semibold">
            <td colSpan={2} className={cn(table.td, 'py-2')}>
              报价总计
            </td>
            <td className={cn(table.td, 'text-doc-accent', currency)} data-quote-money>
              {money(quote.total)}
            </td>
          </tr>
        </tbody>
      </table>
      <dl className="flex gap-3 px-2 py-1 font-medium">
        <dt>人民币大写</dt>
        <dd className="min-w-32 flex-1 border-b border-doc-rule" data-quote-money>
          {quote.upperTotal}
        </dd>
      </dl>
      <p className="text-[10px] text-doc-muted">开票与税费以双方最终签订的合同为准。</p>
    </section>
  )
}

function Budget({ style, quote }: { style: DocStyle; quote: Quote }) {
  const table = docTable(style)
  return (
    <section className="space-y-2 break-inside-avoid" data-pdf-block>
      <DocSectionHeading style={style} title="各系统预算分布" note="设备硬件" />
      <table className="w-full border-collapse text-[11.5px]">
        <thead>
          <tr className={table.head}>
            <th className={table.th}>系统</th>
            <th className={cn(table.th, 'text-right')}>选型项数</th>
            <th className={cn(table.th, 'w-[24%] text-right')}>小计</th>
          </tr>
        </thead>
        <tbody>
          {quote.systems.map((system, index) => (
            <tr key={system.name} className={table.row(index)}>
              <td className={cn(table.td, 'py-1.5')}>{system.name}</td>
              <td className={cn(table.td, currency)}>{system.rows.length}</td>
              <td className={cn(table.td, currency)} data-quote-money>
                {money(system.subtotal)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export default async function DemoPrintQuotePage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  const params = await searchParams
  const ecosystemId = demoEcosystemId(params.eco)
  const ecosystem = DEMO_PRINT_ECOSYSTEMS.find(({ id }) => id === ecosystemId)!
  const mode = params.mode === 'integrator' ? 'integrator' : 'owner'
  const layout = layouts.find(({ value }) => value === params.layout) ?? layouts[0]
  const styles = allStyles()
  const style = styles.find(({ id }) => id === params.style) ?? styles[0]
  const quote = buildDemoQuoteDocs(ecosystemId, mode)
  const table = docTable(style)
  const active = { eco: ecosystem.value, mode, layout: layout.value, style: style.id }
  const href = (patch: Partial<Record<keyof typeof active, string>>) =>
    `/demo/print/quote?${new URLSearchParams({ ...active, ...patch })}`
  const groups = [
    {
      label: '生态',
      value: active.eco,
      options: DEMO_PRINT_ECOSYSTEMS.map(({ value, label }) => ({
        value,
        label,
        href: href({ eco: value }),
      })),
    },
    {
      label: '报价版本',
      value: mode,
      options: modes.map(({ value, label }) => ({ value, label, href: href({ mode: value }) })),
    },
    {
      label: '版式',
      value: layout.value,
      options: layouts.map(({ value, label }) => ({ value, label, href: href({ layout: value }) })),
    },
    {
      label: '风格',
      value: style.id,
      options: styles.map(({ id, name }) => ({
        value: id,
        label: name,
        href: href({ style: id }),
      })),
    },
  ]
  const detailGroups = layout.value === 'system' ? quote.systems : quote.rooms

  return (
    <main className="min-h-screen bg-muted/40 pb-8 print:min-h-0 print:bg-white print:pb-0">
      <style>{'@media print { @page { size: A4 portrait; margin: 14mm; } }'}</style>
      <PrintToolbar
        back={{ href: '/', label: '返回首页' }}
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
                ['户型尺寸', quote.project.dimensions],
                ['报价版本', modes.find(({ value }) => value === mode)?.label],
                ['文件属性', '示范样张 · 签约以双方确认的报价为准'],
              ]}
            />
          </div>

          <section className="space-y-2 break-inside-avoid" data-pdf-block>
            <DocSectionHeading
              style={style}
              title="十区概况"
              note={`${quote.rooms.length} 间功能区`}
            />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10.5px] sm:grid-cols-5 print:grid-cols-5">
              {quote.rooms.map((room) => (
                <div key={room.name} className="border-b border-doc-rule pb-1">
                  <dt className="font-medium">{room.name}</dt>
                  <dd className="text-doc-muted">
                    {room.areaSqm} m² · {room.sceneLabel}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {layout.value === 'budget' ? (
            <>
              <Totals style={style} quote={quote} />
              <Budget style={style} quote={quote} />
            </>
          ) : (
            <>
              {layout.value === 'compact' ? (
                <section className="space-y-2">
                  <DocSectionHeading style={style} title="设备明细" className="break-after-avoid" />
                  <ItemsTable style={style} rows={quote.items} compact />
                </section>
              ) : (
                detailGroups.map((group) => (
                  <section key={group.name} className="space-y-1.5">
                    <DocSectionHeading
                      style={style}
                      className="break-after-avoid"
                      title={group.name}
                      note={`${group.rows.length} 项${group.subtotal === null ? '' : ` · ${money(group.subtotal)}`}`}
                    />
                    <ItemsTable style={style} rows={group.rows} />
                  </section>
                ))
              )}
              <Totals style={style} quote={quote} />
            </>
          )}

          <section className="space-y-2 break-inside-avoid" data-pdf-block>
            <DocSectionHeading style={style} title="可联动既有家电" note="不计入总价" />
            <ul className="grid gap-1 text-[11px]">
              {quote.appliances.map(({ name, roomName, linkageNote }) => (
                <li key={name}>
                  <strong>
                    {roomName} · {name}
                  </strong>{' '}
                  · {linkageNote}
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-doc-muted">接入前核验现有家电的型号及协议兼容性。</p>
          </section>

          <section className="space-y-2 break-inside-avoid" data-pdf-block>
            <DocSectionHeading style={style} title="付款节点与质保" />
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className={table.head}>
                  <th className={table.th}>付款节点</th>
                  <th className={table.th}>触发条件与交付</th>
                  <th className={cn(table.th, 'w-[19%] text-right')}>应付金额</th>
                </tr>
              </thead>
              <tbody>
                {quote.payments.map((payment, index) => (
                  <tr key={payment.phase} className={table.row(index)}>
                    <td className={cn(table.td, 'py-1.5 font-medium')}>
                      {payment.phase} · {payment.ratio}
                    </td>
                    <td className={cn(table.td, 'py-1.5')}>
                      {payment.trigger}
                      <br />
                      {payment.deliverable}
                    </td>
                    <td className={cn(table.td, currency)} data-quote-money>
                      {money(payment.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px]">
              验收合格之日起提供{quote.warranty}，设备适用的保修范围按最终合同约定。
            </p>
          </section>

          <section className="space-y-4 break-inside-avoid" data-pdf-block>
            <DocSectionHeading style={style} title="双方确认" />
            <DocSignatures
              parties={[{ label: '甲方（业主签字）' }, { label: '乙方（服务商签字 / 盖章）' }]}
              className="border border-doc-rule p-4"
            />
            <DocFooter left="繁梦空间 · 示范报价单" right={quote.number} />
          </section>
        </DocArticle>
      </DocRoot>
    </main>
  )
}
