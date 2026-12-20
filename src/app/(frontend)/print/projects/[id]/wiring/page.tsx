import { DocCheckbox, DocSectionHeading, docTable } from '@/documents/parts'
import { deviceTypeOf } from '@/lib/device-types'
import { computeWiringBom } from '@/lib/dxf-construction-bom'
import type { StoredScene } from '@/lib/point-scene'
import type { DocPoint } from '@/lib/project-docs'
import { appendReturnTo } from '@/lib/safe-return-to'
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
import { WiringDxfExportButton } from './wiring-dxf-export-button'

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
  searchParams: Promise<{ style?: string; layout?: string; from?: string }>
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
    appendReturnTo(
      `${base}?${new URLSearchParams({ layout: patch.layout ?? layout, style: patch.style ?? style.id }).toString()}`,
      sp.from,
    )

  const byCategory = new Map<WiringSpec['category'], DocPoint[]>()
  for (const pt of d.points) {
    const cat = wiringSpecOf(pt.deviceType).category
    const list = byCategory.get(cat) ?? []
    list.push(pt)
    byCategory.set(cat, list)
  }
  const countOf = (cat: WiringSpec['category']) => byCategory.get(cat)?.length ?? 0
  const areaMap = layout === 'summary' ? new Map(d.areas.map((a) => [a.id, a.name])) : undefined
  const bom = computeWiringBom({
    scene: (d.project.pointMap as Partial<StoredScene> | null) ?? null,
  })

  return (
    <ProjectArticlePrintShell
      projectId={id}
      from={sp.from}
      exportName={`${projectName}-强弱电水电交底单`}
      toolbarExtra={
        d.points.length > 0 ? (
          <WiringDxfExportButton projectId={id} projectName={projectName} />
        ) : undefined
      }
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

      <section
        data-pdf-block
        data-slot="wiring-bom-section"
        className="mt-6 space-y-3 break-inside-avoid"
      >
        <DocSectionHeading
          style={style}
          title="线材 / 底盒 / 穿线管施工工程量（BOM）汇总表"
          note={
            bom.calibrated
              ? `按已标定图纸尺寸估算 · 共 ${bom.validPointCount} 个有效点位`
              : `图纸未标定，按示意比例估算 · 共 ${bom.validPointCount} 个有效点位`
          }
        />
        <PrintTable
          table={t}
          columns={[
            ['工程主材项目', 'w-44'],
            ['规格要求', 'w-44'],
            ['预估工程量', 'w-28 text-right'],
            ['施工口径说明'],
          ]}
        >
          {[
            [
              '86 型零火深底盒',
              '深 ≥ 50mm 阻燃 PVC',
              `${bom.deepBox86Count} 只`,
              bom.multiGangBoxGroupCount > 0
                ? `含建议多联连体底盒 ${bom.multiGangBoxGroupCount} 组，全部须预留零线 + 火线`
                : '智能开关与中控屏底盒须预留零线 + 火线',
            ],
            [
              '常规 86 型底盒',
              '标准 86 暗盒',
              `${bom.standardBox86Count} 只`,
              '220V 强电插座、电动窗帘盒插座及墙面网络面板',
            ],
            [
              '超六类非屏蔽网线（Cat6A）',
              '国标 23AWG 无氧铜',
              `${bom.cat6aDropCount} 条 / 约 ${bom.cat6aEstimatedMeters} m`,
              '由弱电箱单根直通至各 AP / 网关 / 监控点位，严禁中间串接',
            ],
            [
              'BV 2.5mm² 强电线',
              '国标阻燃 ZC-BV 2.5',
              `约 ${bom.bv25EstimatedMeters} m`,
              '按单程强电 / 窗帘回路敷设路径预估米数（单芯电线采购请按火/零/地三线 ×3 按图增配）',
            ],
            [
              'BV 1.5mm² 照明控制线',
              '国标阻燃 ZC-BV 1.5',
              `约 ${bom.bv15EstimatedMeters} m`,
              '按开关至受控灯具/灯带单程控制路径预估米数（单芯电线采购请按双线 ×2 按图增配）',
            ],
            [
              'PVC φ20 阻燃穿线管',
              '国标中型 4m / 根',
              `约 ${bom.pvcConduitPipes} 根`,
              '按强弱电分管敷设、含 15% 弯头与余量折算',
            ],
            [
              '无线免布线点位',
              '电池供电 / 粘贴安装',
              `${bom.wirelessPointCount} 个`,
              '无线开关、门窗/水浸等传感器无需预埋底盒，仅复核位置',
            ],
          ].map(([item, spec, qty, note], idx) => (
            <tr key={item} className={t.row(idx)}>
              <td className={cn(t.td, 'py-1.5 font-medium')}>{item}</td>
              <td className={cn(t.td, 'py-1.5 text-doc-muted')}>{spec}</td>
              <td className={cn(t.td, 'py-1.5 text-right font-mono font-semibold tabular-nums')}>
                {qty}
              </td>
              <td className={cn(t.td, 'py-1.5 text-doc-muted')}>{note}</td>
            </tr>
          ))}
        </PrintTable>

        {bom.rooms.length > 0 ? (
          <PrintTable
            table={t}
            columns={[
              ['房间', 'w-28'],
              ['点位', 'w-14 text-right'],
              ['86深盒', 'w-16 text-right'],
              ['常规盒', 'w-16 text-right'],
              ['Cat6A(点)', 'w-20 text-right'],
              ['220V强电', 'w-20 text-right'],
              ['受控照明', 'w-20 text-right'],
              ['无线点位', 'w-20 text-right'],
            ]}
          >
            {bom.rooms.map((room, idx) => (
              <tr key={room.roomId} className={t.row(idx)}>
                <td className={cn(t.td, 'py-1.5 font-medium truncate')}>{room.roomName}</td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{room.totalPoints}</td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                  {room.deepBox86Count}
                </td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                  {room.standardBox86Count}
                </td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                  {room.cat6aDropCount}
                </td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                  {room.power220vCount}
                </td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>{room.lightingCount}</td>
                <td className={cn(t.td, 'py-1.5 text-right tabular-nums')}>
                  {room.wirelessPointCount}
                </td>
              </tr>
            ))}
          </PrintTable>
        ) : null}

        <p className="text-[10.5px] leading-relaxed text-doc-muted">{bom.estimationNote}</p>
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
