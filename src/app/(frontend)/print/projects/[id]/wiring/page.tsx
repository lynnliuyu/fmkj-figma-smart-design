import { DocCheckbox, DocSectionHeading, docTable } from '@/documents/parts'
import { deviceTypeOf } from '@/lib/device-types'
import type { DocPoint } from '@/lib/project-docs'
import { cn } from '@/lib/utils'

import {
  byPointCode,
  loadProjectPrintContext,
  styleSwitchGroup,
} from '../../../_components/project-print-loader'
import {
  PrintDeviceTypeCell,
  PrintTable,
  ProjectArticlePrintShell,
} from '../../../_components/project-print-shell'
import { wiringSpecOf, type WiringSpec } from '../../../_components/wiring-spec'

export { wiringSpecOf }

export const metadata = { title: '强弱电布线与水电交底单', robots: { index: false, follow: false } }

const LAYOUTS = [
  { value: 'room', label: '按房间交底' },
  { value: 'summary', label: '按底盒与线缆汇总' },
] as const

const SUMMARY_CATEGORIES: readonly [WiringSpec['category'], string][] = [
  ['zero-live', '一、86型零火深底盒（智能开关与中控屏）'],
  ['network', '二、弱电箱超六类网线直通点位（AC/AP/网关/监控）'],
  ['power-220v', '三、220V 强电与窗帘盒电源预留'],
  ['lighting', '四、受控照明灯线预留'],
  ['battery', '五、无线免布线点位（仅核对安装位置）'],
]

function WiringPointsTable({
  points,
  table,
  mode,
  areaMap,
}: {
  points: DocPoint[]
  table: ReturnType<typeof docTable>
  mode: 'room' | 'summary'
  areaMap?: Map<string, string>
}) {
  return (
    <PrintTable
      table={table}
      columns={[
        ['代号', 'w-14'],
        ...(mode === 'summary' ? ([['所在房间', 'w-24']] as const) : []),
        ['设备类型', 'w-28'],
        [mode === 'room' ? '底盒 / 端口要求' : '底盒要求', 'w-36'],
        ['线缆与供电预留'],
        ...(mode === 'room' ? ([['建议安装位置', 'w-36']] as const) : []),
        ['复核', 'w-12 text-center'],
      ]}
    >
      {points.map((pt, idx) => {
        const spec = wiringSpecOf(pt.deviceType)
        return (
          <tr key={pt.id} className={table.row(idx)}>
            <td className={cn(table.td, 'py-1.5 font-mono font-semibold text-doc-accent')}>
              {pt.code}
            </td>
            {mode === 'summary' ? (
              <td className={cn(table.td, 'py-1.5 truncate')}>
                {pt.areaId ? (areaMap?.get(pt.areaId) ?? '—') : '公共区'}
              </td>
            ) : null}
            <td className={cn(table.td, 'py-1.5')}>
              <PrintDeviceTypeCell
                type={pt.deviceType}
                label={deviceTypeOf(pt.deviceType)?.name ?? '设备'}
              />
            </td>
            <td className={cn(table.td, 'py-1.5')}>{spec.box}</td>
            <td className={cn(table.td, 'py-1.5 text-doc-muted')}>{spec.cable}</td>
            {mode === 'room' ? (
              <td className={cn(table.td, 'py-1.5 text-doc-muted')}>{spec.height}</td>
            ) : null}
            <td className={cn(table.td, 'py-1.5 text-center')}>
              <DocCheckbox />
            </td>
          </tr>
        )
      })}
    </PrintTable>
  )
}

export default async function WiringSchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ style?: string; layout?: string }>
}) {
  const { id } = await params
  const sp = await searchParams
  const {
    docs: d,
    setup,
    date,
    address,
    projectName,
  } = await loadProjectPrintContext({
    projectId: id,
    slug: 'wiring',
    searchParams: sp,
  })

  // 「强弱电布线表」已封存为 Beta 文档，不再受插件开关控制
  const { style, company } = setup
  const layout = sp.layout === 'summary' ? 'summary' : 'room'
  const t = docTable(style)
  const base = `/print/projects/${id}/wiring`
  const href = (patch: { style?: string; layout?: string }) =>
    `${base}?${new URLSearchParams({ layout: patch.layout ?? layout, style: patch.style ?? style.id }).toString()}`

  const byCategory = new Map<WiringSpec['category'], DocPoint[]>()
  for (const pt of d.points) {
    const cat = wiringSpecOf(pt.deviceType).category
    const list = byCategory.get(cat) ?? []
    list.push(pt)
    byCategory.set(cat, list)
  }
  const countOf = (cat: WiringSpec['category']) => byCategory.get(cat)?.length ?? 0
  const areaMap = layout === 'summary' ? new Map(d.areas.map((a) => [a.id, a.name])) : undefined

  return (
    <ProjectArticlePrintShell
      projectId={id}
      exportName={`${projectName}-强弱电水电交底单`}
      groups={[
        {
          label: '版式',
          value: layout,
          options: LAYOUTS.map((l) => ({
            value: l.value,
            label: l.label,
            href: href({ layout: l.value }),
          })),
        },
        ...styleSwitchGroup(setup, (styleId) => href({ style: styleId })),
      ]}
      style={style}
      company={company}
      headerMeta={date}
      titleNo={String(d.points.length).padStart(2, '0')}
      title="强弱电布线与水电交底单"
      subtitle={`${projectName} · 供水电施工与现场复核使用`}
      tag="WIRING SCHEDULE"
      facts={[
        ['客户', d.project.customerName],
        ['电话', d.project.customerPhone],
        ['项目', projectName],
        ['地址', address],
        ['智能平台', d.project.platform ?? '待定'],
        ['总点位数', `${d.points.length} 个（覆盖 ${d.rooms.length} 个房间）`],
      ]}
      empty={d.points.length === 0}
      emptyMessage="点位图里还没有点位。布置好设备后，这里会自动汇总强弱电水电交底单。"
      signatures={[
        { label: '水电施工负责人签字' },
        { label: '智能设计师复核签字' },
        { label: '业主确认签字' },
      ]}
      footerLeft={address || projectName}
      footerCenter={date}
    >
      <section data-pdf-block className="mt-6 grid grid-cols-4 gap-3 break-inside-avoid">
        {[
          ['86型零火深底盒', `${countOf('zero-live')} 处`, '深≥50mm · 必须预留零火线'],
          ['超六类网线（Cat6A）', `${countOf('network')} 条`, '由弱电箱单根直通各点位'],
          ['220V 强电/窗帘电源', `${countOf('power-220v')} 处`, '窗帘盒插座 / 空调网关 / 强电'],
          ['受控照明灯线位', `${countOf('lighting')} 处`, '引自对应房间智能开关底盒'],
        ].map(([label, val, hint]) => (
          <div key={label} className="rounded-doc border border-doc-rule p-3">
            <div className="text-[11px] text-doc-muted">{label}</div>
            <div className="doc-numeral mt-1 text-[22px] leading-none text-doc-accent">{val}</div>
            <div className="mt-1.5 text-[10px] text-doc-muted">{hint}</div>
          </div>
        ))}
      </section>

      <section
        data-pdf-block
        className="mt-5 rounded-doc bg-doc-stripe p-3.5 text-[11.5px] break-inside-avoid"
      >
        <p className="doc-strong">水电施工核心规范：</p>
        <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-doc-muted">
          <li>
            全屋所有智能开关、中控屏底盒必须预留<strong>零线 + 火线（220V）</strong>
            ，严禁只下火线（单火）；选用深≥50mm 的 86 型底盒，多联并排须使用连体底盒。
          </li>
          <li>
            全屋 AP 面板、吸顶 AP、网络面板及网关点位，均由
            <strong>弱电箱单根直通敷设超六类非屏蔽网线（Cat6A）</strong>
            ，中间严禁串接或分线，线头两端张贴代号标签。
          </li>
          <li>
            电动窗帘盒内靠窗角侧顶面预留 86 型三孔插座（220V
            常电），双轨窗帘盒净宽≥20cm、单轨≥12cm、深≥15cm，木工打底加固。
          </li>
        </ol>
      </section>

      <div className="mt-6 space-y-6">
        {layout === 'room'
          ? d.rooms.map((room) => (
              <section key={room.areaId}>
                <DocSectionHeading
                  style={style}
                  className="mb-2"
                  title={room.displayName}
                  note={`${room.points.length} 个点位 · ${room.typeLabel}`}
                />
                <WiringPointsTable
                  points={room.points.slice().sort(byPointCode)}
                  table={t}
                  mode="room"
                />
              </section>
            ))
          : SUMMARY_CATEGORIES.map(([cat, title]) => {
              const pts = (byCategory.get(cat) ?? []).slice().sort(byPointCode)
              if (!pts.length) return null
              return (
                <section key={cat}>
                  <DocSectionHeading
                    style={style}
                    className="mb-2"
                    title={title}
                    note={`共 ${pts.length} 处`}
                  />
                  <WiringPointsTable points={pts} table={t} mode="summary" areaMap={areaMap} />
                </section>
              )
            })}
      </div>
    </ProjectArticlePrintShell>
  )
}
