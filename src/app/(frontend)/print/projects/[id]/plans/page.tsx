import { PlanFigure } from '@/components/plan-figure'
import { PointMarker } from '@/components/point-marker'
import { PrintToolbar } from '@/components/print-toolbar'
import { ProductThumb } from '@/components/product-thumb'
import { DocEmpty, DocRoot, docTable } from '@/documents/parts'
import { docToolbarGroups } from '@/documents/registry'
import { deviceTypeOf, DEVICE_TYPE_ORDER } from '@/lib/device-types'
import { planAreaOf } from '@/lib/point-scene'
import { docNumber, scopeTitle, type DocPoint } from '@/lib/project-docs'
import { appendReturnTo, resolveContextualBack } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'

import {
  loadProjectPrintContext,
  projectSwitchGroup,
  scopeSwitchGroup,
} from '../../../_components/project-print-loader'
import {
  A4LandscapeStyle,
  PrintDeviceTypeCell,
  PrintTable,
  ProjectSheetFrame,
} from '../../../_components/project-print-shell'

export const metadata = { title: '点位图', robots: { index: false, follow: false } }

const pad = (n: number) => String(n).padStart(2, '0')

/** 点位图：每张图纸一页横向 A4（设备图标 / 产品图 / 大图），最后一页按图纸统计设备数量。 */
export default async function PlansPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{
    style?: string
    layout?: string
    scope?: string
    quoteId?: string
    from?: string
  }>
}) {
  const { id } = await params
  const sp = await searchParams
  const {
    docs: d,
    setup,
    scope,
    date,
    address,
  } = await loadProjectPrintContext({
    projectId: id,
    slug: 'plans',
    searchParams: sp,
    docKind: 'plans',
    useScope: true,
    compactDate: true,
  })
  const { style, layout, company } = setup
  const markers = layout === 'product' ? 'product' : 'symbol'

  // 单次索引点位按图纸与设备类型分布，避免嵌套循环里重复 filter
  const pointsBySheet = new Map<string, DocPoint[]>()
  const totalByType = new Map<string, number>()
  const sheetTypeCounts = new Map<string, Map<string, number>>()
  for (const p of d.points) {
    totalByType.set(p.deviceType, (totalByType.get(p.deviceType) ?? 0) + 1)
    if (!p.sheetId) continue
    const list = pointsBySheet.get(p.sheetId) ?? []
    list.push(p)
    pointsBySheet.set(p.sheetId, list)
    let byType = sheetTypeCounts.get(p.sheetId)
    if (!byType) {
      byType = new Map()
      sheetTypeCounts.set(p.sheetId, byType)
    }
    byType.set(p.deviceType, (byType.get(p.deviceType) ?? 0) + 1)
  }

  const sheets = d.sheets.filter(
    (s) => scope === 'all' || (pointsBySheet.get(s.id)?.length ?? 0) > 0,
  )
  const docNo = docNumber(d, 'DW')
  const place = [address, d.project.customerName].filter(Boolean).join(' / ')
  const t = docTable(style)
  const usedTypes = DEVICE_TYPE_ORDER.filter((type) => totalByType.has(type))
  const withSummary = sheets.length > 1 && usedTypes.length > 0
  const totalPages = sheets.length + (withSummary ? 1 : 0)
  const kind = scopeTitle(scope) ? `${scopeTitle(scope)}点位图` : '点位图'
  const base = `/print/projects/${id}/plans`
  const href = (patch: { style?: string; layout?: string; scope?: string }) =>
    appendReturnTo(
      `${base}?${new URLSearchParams({ style: patch.style ?? style.id, layout: patch.layout ?? layout, scope: patch.scope ?? scope }).toString()}`,
      sp.from,
    )
  const resolvedBack = resolveContextualBack({
    from: sp.from,
    fallbackHref: `/projects/${id}/proposal`,
    fallbackLabel: '返回方案页',
  })
  const frameCommon = {
    style,
    company,
    headerMeta: `${d.project.name} · ${date}`,
    footerLeft: place || d.project.name,
    footerCenter: `${docNo}  /  ${date}`,
  }

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <A4LandscapeStyle />
      <PrintToolbar
        back={resolvedBack}
        exportName={`${d.project.name}-${kind}`}
        groups={[
          ...projectSwitchGroup(
            d.projectList,
            id,
            (pid) =>
              `/print/projects/${pid}/plans?style=${style.id}&layout=${layout}&scope=${scope}`,
          ),
          ...docToolbarGroups(setup, href),
          scopeSwitchGroup(scope, (nextScope) => href({ scope: nextScope })),
        ]}
      />
      <DocRoot style={style}>
        <div className="space-y-6 py-6 print:space-y-0 print:py-0">
          {sheets.length === 0 ? (
            <DocEmpty projectId={id}>
              还没有图纸或点位。先上传户型图并布置设备，这里会每张图纸出一页点位图。
            </DocEmpty>
          ) : null}
          {sheets.map((sheet, i) => {
            const pts = pointsBySheet.get(sheet.id) ?? []
            const byType = sheetTypeCounts.get(sheet.id)
            const areas = d.areas
              .filter((a) => a.sheetId === sheet.id)
              .map((a) => planAreaOf(a, sheet))
            const types = DEVICE_TYPE_ORDER.filter((type) => byType?.has(type))
            const rooms = new Set(pts.map((p) => p.areaId).filter(Boolean)).size
            return (
              <ProjectSheetFrame
                key={sheet.id}
                {...frameCommon}
                className="px-[9mm] py-[7mm]"
                titleNo={pad(i + 1)}
                title={`${sheet.name} · ${kind}`}
                subtitle={`${pts.length} 个点位 · ${rooms} 个房间 · ${types.length} 类设备`}
                tag="FLOOR PLAN"
                footerRight={`${pad(i + 1)} / ${pad(totalPages)}`}
              >
                <div
                  className={cn(
                    'mt-3 grid min-h-0 flex-1 gap-[4mm]',
                    layout === 'clean' ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_52mm]',
                  )}
                >
                  <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-doc border border-doc-rule bg-white p-[1.5mm]">
                    <PlanFigure
                      sheetUrl={sheet.url}
                      sheetWidth={sheet.width}
                      sheetHeight={sheet.height}
                      mmPerUnit={sheet.mmPerUnit ?? null}
                      points={pts.map((p) => ({
                        ...p,
                        image: p.productId ? d.productById.get(p.productId)?.image?.url : null,
                      }))}
                      areas={areas}
                      mode={markers}
                      effects
                      dim={0.7}
                      className="max-h-full w-full"
                    />
                  </div>
                  {layout === 'clean' ? null : (
                    <div className="min-h-0 overflow-hidden text-[10px]">
                      <PrintTable
                        table={t}
                        className="text-[10px]"
                        columns={[
                          ['图例', 'py-1.5 text-[10px]'],
                          ['数量', 'py-1.5 text-right text-[10px]'],
                        ]}
                      >
                        {types.slice(0, 16).map((type, r) => {
                          const firstPoint = pts.find((p) => p.deviceType === type)
                          const product = firstPoint?.productId
                            ? d.productById.get(firstPoint.productId)
                            : null
                          return (
                            <tr key={type} className={t.row(r)}>
                              <td className={cn(t.td, 'py-1')}>
                                <span className="flex items-center gap-1.5">
                                  {markers === 'product' && product?.image ? (
                                    <ProductThumb
                                      src={product.image.url}
                                      alt={product.name}
                                      className="size-5 rounded-full"
                                    />
                                  ) : (
                                    <PointMarker type={type} className="size-4" />
                                  )}
                                  <span className="min-w-0">
                                    <span className="doc-strong block">
                                      {deviceTypeOf(type)?.name}
                                    </span>
                                    {markers === 'product' ? (
                                      <span className="block truncate text-[8.5px] text-doc-muted">
                                        {product ? product.name : '待选型'}
                                      </span>
                                    ) : null}
                                  </span>
                                </span>
                              </td>
                              <td
                                className={cn(t.td, 'py-1 text-right tabular-nums text-doc-accent')}
                              >
                                {byType?.get(type) ?? 0}
                              </td>
                            </tr>
                          )
                        })}
                      </PrintTable>
                      {types.length > 16 ? (
                        <p className="mt-1 text-[9px] text-doc-muted">
                          另有 {types.length - 16} 类设备
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
                {layout === 'clean' ? (
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-doc-muted">
                    {types.map((type) => (
                      <span key={type} className="inline-flex items-center gap-1">
                        <PointMarker type={type} className="size-3" />
                        {deviceTypeOf(type)?.name} {byType?.get(type) ?? 0}
                      </span>
                    ))}
                  </div>
                ) : null}
              </ProjectSheetFrame>
            )
          })}
          {withSummary ? (
            <ProjectSheetFrame
              {...frameCommon}
              titleGap="mt-4"
              titleNo={pad(totalPages)}
              title="点位统计"
              subtitle={`共 ${d.points.length} 个点位，按图纸和设备类型统计`}
              tag="SUMMARY"
              footerRight={`${pad(totalPages)} / ${pad(totalPages)}`}
            >
              <div className="mt-5 min-h-0 flex-1 overflow-hidden">
                <PrintTable
                  table={t}
                  className="text-[10.5px]"
                  columns={[
                    ['设备'],
                    ...sheets.map((s) => [s.name, 'text-right'] as const),
                    ['合计', 'text-right'],
                  ]}
                >
                  {usedTypes.slice(0, 22).map((type, r) => (
                    <tr key={type} className={t.row(r)}>
                      <td className={cn(t.td, 'py-1')}>
                        <PrintDeviceTypeCell type={type} label={deviceTypeOf(type)?.name ?? ''} />
                      </td>
                      {sheets.map((s) => {
                        const n = sheetTypeCounts.get(s.id)?.get(type) ?? 0
                        return (
                          <td
                            key={s.id}
                            className={cn(
                              t.td,
                              'py-1 text-right tabular-nums',
                              !n && 'text-doc-muted',
                            )}
                          >
                            {n || '—'}
                          </td>
                        )
                      })}
                      <td
                        className={cn(
                          t.td,
                          'doc-strong py-1 text-right tabular-nums text-doc-accent',
                        )}
                      >
                        {totalByType.get(type) ?? 0}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-doc-ink">
                    <td className={cn(t.td, 'doc-strong py-1.5')}>合计</td>
                    {sheets.map((s) => (
                      <td
                        key={s.id}
                        className={cn(t.td, 'doc-strong py-1.5 text-right tabular-nums')}
                      >
                        {pointsBySheet.get(s.id)?.length ?? 0}
                      </td>
                    ))}
                    <td
                      className={cn(
                        t.td,
                        'doc-strong py-1.5 text-right tabular-nums text-doc-accent',
                      )}
                    >
                      {d.points.length}
                    </td>
                  </tr>
                </PrintTable>
                {usedTypes.length > 22 ? (
                  <p className="mt-1 text-[9px] text-doc-muted">
                    另有 {usedTypes.length - 22}{' '}
                    类设备未逐行列出，已计入合计；完整清单见点位交底清单。
                  </p>
                ) : null}
              </div>
            </ProjectSheetFrame>
          ) : null}
        </div>
      </DocRoot>
    </div>
  )
}
