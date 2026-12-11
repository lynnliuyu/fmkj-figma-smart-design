import { BrandLogo } from '@/components/brand-logo'
import { PointMarker } from '@/components/point-marker'
import { ProductThumb } from '@/components/product-thumb'
import { DocCheckbox, DocSectionHeading, docTable } from '@/documents/parts'
import { deviceTypeOf } from '@/lib/device-types'
import { cn } from '@/lib/utils'

import {
  loadProjectPrintContext,
  styleSwitchGroup,
} from '../../../_components/project-print-loader'
import { PrintTable, ProjectArticlePrintShell } from '../../../_components/project-print-shell'

export const metadata = { title: '采购与备货核验单', robots: { index: false, follow: false } }

export default async function ProcurementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ style?: string }>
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
    slug: 'procurement',
    searchParams: sp,
  })

  // 「采购与备货单」已封存为 Beta 文档，不再受插件开关控制
  const { style, company } = setup
  const t = docTable(style)
  const base = `/print/projects/${id}/procurement`

  const brandGroups = new Map<
    string,
    { brandName: string; brandLogo: string | null; rows: typeof d.products; totalQty: number }
  >()
  for (const row of d.products) {
    const bName = row.product.brand?.name || '其他品牌'
    const existing = brandGroups.get(bName) ?? {
      brandName: bName,
      brandLogo: row.product.brand?.logo ?? null,
      rows: [],
      totalQty: 0,
    }
    existing.rows.push(row)
    existing.totalQty += row.count
    brandGroups.set(bName, existing)
  }
  const groups = [...brandGroups.values()].sort((a, b) => b.totalQty - a.totalQty)
  const totalQty = d.products.reduce((s, r) => s + r.count, 0)

  return (
    <ProjectArticlePrintShell
      projectId={id}
      exportName={`${projectName}-采购与备货核验单`}
      groups={styleSwitchGroup(setup, (styleId) => `${base}?style=${styleId}`)}
      style={style}
      company={company}
      headerMeta={date}
      titleNo={String(totalQty).padStart(2, '0')}
      title="采购与备货核验单"
      subtitle={`${projectName} · 共 ${groups.length} 个品牌 · ${d.products.length} 款型号 · ${totalQty} 件设备`}
      tag="PROCUREMENT & CHECK"
      facts={[
        ['项目', projectName],
        ['客户', d.project.customerName],
        ['收货/安装地址', address],
        ['项目负责人', d.owner?.name ?? user.name],
        ['设备款数 / 总件数', `${d.products.length} 款 / ${totalQty} 件`],
        ['未选型点位', d.pending ? `${d.pending} 个点位待定` : '全部已选型'],
      ]}
      empty={d.products.length === 0}
      emptyMessage="项目点位尚未关联产品型号。完成选型后，这里会自动按品牌生成采购与到货核验单。"
      signatures={[
        { label: '备货/仓管核对签字' },
        { label: '安装工程师签收' },
        { label: '业主到场核验签字' },
      ]}
      footerLeft={address || projectName}
      footerCenter={date}
    >
      <div className="mt-6 space-y-6">
        {groups.map((g) => (
          <section key={g.brandName}>
            <DocSectionHeading
              style={style}
              className="mb-2"
              title={
                <span className="flex items-center gap-2.5">
                  <BrandLogo name={g.brandName} logo={g.brandLogo} className="h-4 max-w-20" />
                  <span>{g.brandName}</span>
                </span>
              }
              note={`${g.rows.length} 款 · 共 ${g.totalQty} 件`}
            />
            <PrintTable
              table={t}
              columns={[
                ['图片', 'w-12'],
                ['产品名称 / 型号'],
                ['安装房间', 'w-32'],
                ['采购数', 'w-16 text-right'],
                ['备货与到场状态', 'w-32 text-center'],
              ]}
            >
              {g.rows.map((r, idx) => (
                <tr key={r.product.id} className={t.row(idx)}>
                  <td className={cn(t.td, 'py-1.5')}>
                    <ProductThumb
                      src={r.product.image?.url}
                      alt={r.product.name}
                      className="size-8"
                    />
                  </td>
                  <td className={cn(t.td, 'py-1.5')}>
                    <div className="flex items-center gap-1.5">
                      <PointMarker type={r.deviceType} className="size-3.5 shrink-0" />
                      <span className="doc-strong truncate">{r.product.name}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-doc-muted">
                      {deviceTypeOf(r.deviceType)?.name} · {r.product.sku}
                      {r.product.stock !== null ? ` · 库存 ${r.product.stock}` : ''}
                    </div>
                  </td>
                  <td className={cn(t.td, 'py-1.5 truncate text-doc-muted')}>
                    {r.rooms.slice(0, 3).join('、')}
                    {r.rooms.length > 3 ? `等${r.rooms.length}处` : ''}
                  </td>
                  <td className={cn(t.td, 'py-1.5 text-right font-semibold tabular-nums')}>
                    {r.count} {r.product.unit || '个'}
                  </td>
                  <td
                    className={cn(
                      t.td,
                      'py-1.5 text-center text-[10.5px] whitespace-nowrap text-doc-muted',
                    )}
                  >
                    <span className="inline-flex items-center gap-1">
                      <DocCheckbox />
                      已订
                    </span>
                    <span className="ml-2 inline-flex items-center gap-1">
                      <DocCheckbox />
                      到场
                    </span>
                  </td>
                </tr>
              ))}
            </PrintTable>
          </section>
        ))}
      </div>
    </ProjectArticlePrintShell>
  )
}
