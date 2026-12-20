import type { ReactNode } from 'react'

import { PointMarker } from '@/components/point-marker'
import { PrintToolbar } from '@/components/print-toolbar'
import {
  DocArticle,
  DocEmpty,
  DocFacts,
  DocFooter,
  DocHeader,
  DocRoot,
  DocSheetPage,
  DocSignatures,
  DocTitle,
  type docTable,
} from '@/documents/parts'
import type { DocStyle } from '@/documents/types'
import type { CompanyInfo } from '@/lib/cached-data'
import { resolveContextualBack } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'

import type { PrintToolbarGroup } from './project-print-loader'

/** 横向 A4 打印样式（点位图 / 方案演示共用） */
export function A4LandscapeStyle() {
  return <style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>
}

/** 表格内带图标的设备类型单元格（售后 / 移交 / 布线 / 点位图共用） */
export function PrintDeviceTypeCell({
  type,
  label,
  iconClassName = 'size-3.5 shrink-0',
}: {
  type: string
  label: string
  iconClassName?: string
}) {
  return (
    <span className="flex items-center gap-1.5">
      <PointMarker type={type} className={iconClassName} />
      <span className="truncate">{label}</span>
    </span>
  )
}

/** 通用打印表格壳：统一表头样式、列宽定义与 table-fixed 边框折叠 */
export function PrintTable({
  table,
  columns,
  className = 'table-fixed text-[11.5px]',
  headClassName,
  children,
}: {
  table: ReturnType<typeof docTable>
  columns: readonly (readonly [ReactNode, string?])[]
  className?: string
  headClassName?: string
  children: ReactNode
}) {
  return (
    <table className={cn('w-full border-collapse', className)}>
      <thead className={headClassName}>
        <tr className={table.head}>
          {columns.map(([label, cls], idx) => (
            <th key={idx} scope="col" className={cn(table.th, cls)}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

/** 横向 A4 单页通用壳（点位图图纸页 + 汇总页共用） */
export function ProjectSheetFrame({
  style,
  company,
  headerMeta,
  titleNo,
  title,
  subtitle,
  tag,
  titleGap = 'mt-3',
  footerLeft,
  footerCenter,
  footerRight,
  className,
  children,
}: {
  style: DocStyle
  company: CompanyInfo
  headerMeta: ReactNode
  titleNo: string
  title: string
  subtitle: ReactNode
  tag: string
  titleGap?: string
  footerLeft: ReactNode
  footerCenter: ReactNode
  footerRight: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <DocSheetPage className={className}>
      <DocHeader style={style} company={company} meta={headerMeta} />
      <div className={titleGap}>
        <DocTitle style={style} no={titleNo} title={title} subtitle={subtitle} tag={tag} />
      </div>
      {children}
      <DocFooter className="mt-3" left={footerLeft} center={footerCenter} right={footerRight} />
    </DocSheetPage>
  )
}

/**
 * 纵向 A4 项目文档通用打印壳：
 * 统一承载 PrintToolbar、空态、DocRoot / DocArticle、页眉、标题、基础信息网格、
 * 主体内容区、签字栏与页脚，消除 6 套纵向项目打印页的重复样板。
 */
export function ProjectArticlePrintShell({
  projectId,
  from,
  back,
  exportName,
  groups,
  toolbarExtra,
  style,
  company,
  headerMeta,
  titleNo,
  title,
  subtitle,
  tag,
  facts,
  factsCols = 2,
  empty,
  emptyMessage,
  beforeSignatures,
  signatures,
  signaturesClassName,
  footerLeft,
  footerCenter,
  children,
}: {
  projectId: string
  from?: string | null
  back?: { href: string; label: string }
  exportName: string
  groups: PrintToolbarGroup[]
  toolbarExtra?: ReactNode
  style: DocStyle
  company: CompanyInfo
  headerMeta: ReactNode
  titleNo?: string
  title: string
  subtitle?: ReactNode
  tag?: string
  facts: [string, ReactNode][]
  factsCols?: 2 | 3 | 4
  empty?: boolean
  emptyMessage?: ReactNode
  beforeSignatures?: ReactNode
  signatures: { label: string; name?: string | null }[]
  signaturesClassName?: string
  footerLeft: ReactNode
  footerCenter: ReactNode
  children: ReactNode
}) {
  const resolvedBack = resolveContextualBack({
    from,
    fallbackHref: back?.href ?? `/projects/${projectId}/proposal`,
    fallbackLabel: back?.label ?? '返回方案页',
  })
  return (
    <div className="min-h-screen bg-muted/40 pb-8 print:bg-white print:pb-0">
      <PrintToolbar
        back={resolvedBack}
        exportName={exportName}
        groups={groups}
        extra={toolbarExtra}
      />

      {empty && emptyMessage ? (
        <DocEmpty projectId={projectId}>{emptyMessage}</DocEmpty>
      ) : (
        <DocRoot style={style}>
          <DocArticle>
            <DocHeader style={style} company={company} meta={headerMeta} />
            <div className="mt-7">
              <DocTitle style={style} no={titleNo} title={title} subtitle={subtitle} tag={tag} />
            </div>

            <DocFacts
              cols={factsCols}
              className="mt-6 border-y border-doc-rule py-4"
              items={facts}
            />

            {children}

            <section data-pdf-block className="mt-8 break-inside-avoid">
              {beforeSignatures}
              <DocSignatures className={cn(signaturesClassName)} parties={signatures} />
              <DocFooter
                className="mt-6"
                left={footerLeft}
                center={footerCenter}
                right={company.name}
              />
            </section>
          </DocArticle>
        </DocRoot>
      )}
    </div>
  )
}
