import { notFound } from 'next/navigation'

import { DocSectionHeading, docTable } from '@/documents/parts'
import {
  longDay,
  serviceBillingLabel,
  serviceStatusLabel,
  serviceTypeLabel,
  WARRANTY_STATUS_LABEL,
} from '@/lib/after-sales'
import { loadAfterSales, snapshotFromDocs } from '@/lib/services/after-sales-service'
import { appendReturnTo } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'

import {
  loadProjectPrintContext,
  styleSwitchGroup,
} from '../../../_components/project-print-loader'
import {
  PrintDeviceTypeCell,
  PrintTable,
  ProjectArticlePrintShell,
} from '../../../_components/project-print-shell'

export const metadata = { title: '售后维保卡与配置备份单', robots: { index: false, follow: false } }

const yuan = (n: number) => `¥${n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
/** 房间名通常已带楼层（如「一层 · 厨房」），只有不带时才补上楼层 */
const placeOf = (floor: string | null, room: string | null) =>
  room
    ? floor && !room.startsWith(floor)
      ? `${floor} · ${room}`
      : room
    : [floor, '公共区'].filter(Boolean).join(' · ')

/** 售后维保卡：质保起止与服务承诺、全屋设备台账（配置备份）、维保记录，交付时打印给业主留存。 */
export default async function AfterSalesPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ style?: string; backup?: string; from?: string }>
}) {
  const { id } = await params
  const sp = await searchParams
  const {
    user,
    docs: d,
    setup,
    date,
    address,
    projectName,
  } = await loadProjectPrintContext({
    projectId: id,
    slug: 'after-sales',
    searchParams: sp,
  })
  if (!setup.flags['after-sales']) notFound()
  const sales = await loadAfterSales(user, String(d.project.id))

  const { style, company } = setup
  const t = docTable(style)
  const base = `/print/projects/${id}/after-sales`
  const w = sales.warranty

  // 设备台账：指定的备份 → 最近一次备份 → 按当前点位图实时生成
  const chosen =
    (sp.backup ? sales.records.find((r) => r.id === sp.backup && r.snapshot) : null) ??
    sales.latestBackup
  const snapshot = chosen?.snapshot ?? snapshotFromDocs(d)
  const snapshotNote = chosen?.snapshot
    ? `配置备份于 ${chosen.serviceDate}`
    : '按当前点位图实时生成（建议在维保页留存配置备份）'
  const records = sales.records.filter((r) => r.type !== 'backup').slice(0, 40)
  const servicePhone = d.owner?.phone || company.phone || '—'

  const promises = [
    `质保期内（${w.start ? `${longDay(w.start)} 至 ${longDay(w.end)}` : `自交付验收之日起 ${w.months} 个月`}），设备在正常使用下出现的非人为质量问题，免费维修或更换同型号产品。`,
    '质保期内提供免费上门调试与远程协助：重新配网、场景与自动化调整、App 账号与家庭成员权限设置。',
    '人为损坏、私自拆改、进水受潮、雷击浪涌等不可抗力造成的损坏不在免费质保范围内，维修按实际发生费用收取。',
    '质保期满后提供有偿维修与年度维保服务，收费标准以双方约定为准。',
    `报修方式：拨打服务电话 ${servicePhone}，或在微信中联系服务团队，工作日 24 小时内响应。`,
  ]

  return (
    <ProjectArticlePrintShell
      projectId={id}
      from={sp.from}
      back={{ href: `/projects/${id}/after-sales`, label: '返回售后维保' }}
      exportName={`${projectName}-售后维保卡`}
      groups={styleSwitchGroup(setup, (styleId) =>
        appendReturnTo(
          `${base}?${new URLSearchParams({ style: styleId, ...(sp.backup ? { backup: sp.backup } : {}) }).toString()}`,
          sp.from,
        ),
      )}
      style={style}
      company={company}
      headerMeta={date}
      titleNo={String(records.length).padStart(2, '0')}
      title="售后维保卡与配置备份单"
      subtitle={`${projectName} · 质保权益、全屋设备台账与维保记录`}
      tag="AFTER-SALES & WARRANTY"
      facts={[
        ['业主姓名', d.project.customerName],
        ['联系电话', d.project.customerPhone],
        ['项目地址', address || projectName],
        ['合同编号', sales.contract?.number ?? '—'],
        [
          '质保期限',
          w.start
            ? `${longDay(w.start)} — ${longDay(w.end)}（${w.months} 个月）`
            : `${w.months} 个月（交付验收后起算）`,
        ],
        [
          '质保状态',
          w.status === 'none'
            ? WARRANTY_STATUS_LABEL.none
            : `${WARRANTY_STATUS_LABEL[w.status]}${w.daysLeft !== null && w.daysLeft >= 0 ? ` · 剩余 ${w.daysLeft} 天` : ''}`,
        ],
        ['智能生态平台', d.project.platform ?? '全屋智能'],
        ['售后服务电话', servicePhone],
      ]}
      signatures={[{ label: '业主确认签字' }, { label: `${company.name} 售后服务` }]}
      footerLeft={address || projectName}
      footerCenter={date}
    >
      <section data-pdf-block className="mt-6 break-inside-avoid">
        <DocSectionHeading
          style={style}
          className="mb-2"
          title="一、质保权益与服务承诺"
          note="以双方签订的合同条款为准"
        />
        <ol className="space-y-1.5 rounded-doc border border-doc-rule p-3.5 text-[11.5px] leading-relaxed">
          {promises.map((line, i) => (
            <li key={line} className="flex gap-2">
              <span className="doc-strong w-4 shrink-0 tabular-nums">{i + 1}.</span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-6">
        <DocSectionHeading
          style={style}
          className="mb-2"
          title="二、全屋设备台账"
          note={`${snapshot.totals.devices} 台设备 · ${snapshotNote}`}
        />
        {snapshot.devices.length ? (
          <PrintTable
            table={t}
            className="table-fixed text-[11px]"
            columns={[['代号', 'w-14'], ['位置', 'w-28'], ['设备类型', 'w-28'], ['产品型号']]}
          >
            {snapshot.devices.map((dev, idx) => (
              <tr key={`${dev.code}-${idx}`} className={t.row(idx)}>
                <td className={cn(t.td, 'py-1 font-mono font-semibold text-doc-accent')}>
                  {dev.code}
                </td>
                <td className={cn(t.td, 'py-1 truncate')}>{placeOf(dev.floor, dev.room)}</td>
                <td className={cn(t.td, 'py-1')}>
                  <PrintDeviceTypeCell type={dev.type} label={dev.typeName} />
                </td>
                <td className={cn(t.td, 'py-1 truncate text-doc-muted')}>
                  {dev.product ? `${dev.product}${dev.sku ? `（${dev.sku}）` : ''}` : '按方案配置'}
                </td>
              </tr>
            ))}
          </PrintTable>
        ) : (
          <p className="rounded-doc border border-dashed border-doc-rule p-4 text-center text-[11px] text-doc-muted">
            点位图里还没有设备
          </p>
        )}
      </section>

      <section className="mt-6">
        <DocSectionHeading
          style={style}
          className="mb-2"
          title="三、维保记录"
          note={records.length ? `共 ${records.length} 条` : '交付后的巡检、检修与更换记录'}
        />
        <PrintTable
          table={t}
          className="table-fixed text-[11px]"
          columns={[
            ['日期', 'w-20'],
            ['类型', 'w-16'],
            ['内容'],
            ['收费', 'w-24'],
            ['服务人员', 'w-16'],
            ['状态', 'w-14 text-center'],
          ]}
        >
          {records.length
            ? records.map((r, idx) => (
                <tr key={r.id} className={t.row(idx)}>
                  <td className={cn(t.td, 'py-1.5 tabular-nums')}>{r.serviceDate}</td>
                  <td className={cn(t.td, 'py-1.5')}>{serviceTypeLabel(r.type)}</td>
                  <td className={cn(t.td, 'py-1.5')}>
                    <span className="doc-strong">{r.title}</span>
                    {r.devices ? <span className="block text-doc-muted">{r.devices}</span> : null}
                  </td>
                  <td className={cn(t.td, 'py-1.5')}>
                    {r.billing === 'paid' && r.fee !== null
                      ? yuan(r.fee)
                      : serviceBillingLabel(r.billing)}
                  </td>
                  <td className={cn(t.td, 'py-1.5 truncate')}>{r.technician || '—'}</td>
                  <td className={cn(t.td, 'py-1.5 text-center')}>{serviceStatusLabel(r.status)}</td>
                </tr>
              ))
            : // 空白行供现场手写登记
              Array.from({ length: 4 }, (_, idx) => (
                <tr key={idx} className={t.row(idx)}>
                  {Array.from({ length: 6 }, (__, c) => (
                    <td key={c} className={cn(t.td, 'h-7')} />
                  ))}
                </tr>
              ))}
        </PrintTable>
      </section>
    </ProjectArticlePrintShell>
  )
}
