import { Fragment } from 'react'
import { notFound } from 'next/navigation'

import { PrintToolbar } from '@/components/print-toolbar'
import { Button } from '@astryxdesign/core/Button'
import { DocEmpty } from '@/documents/parts'
import { isPointScope, loadProjectDocs, POINT_SCOPES, type PointScope } from '@/lib/project-docs'
import { resolveContextualBack } from '@/lib/safe-return-to'
import { constructionDeckPages } from '@/plugins/proposal/construction-deck'
import {
  customizeTheme,
  DECK_THEMES,
  DEFAULT_DECK_THEME,
  DeckRoot,
  isDeckTheme,
} from '@/plugins/proposal/deck'
import { DeckWidescreenPrintStyle, ownerDeckPages } from '@/plugins/proposal/owner-deck'
import { loadProposalTemplates } from '@/plugins/proposal/registry'
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  isProposalMarkers,
  resolveProposalTemplate,
  type ProposalMarkers,
} from '@/plugins/proposal/templates'
import { getPluginFlags } from '@/plugins/state'

import { formatPrintDate, requirePrintUser } from '../../../_components/project-print-loader'
import { A4LandscapeStyle } from '../../../_components/project-print-shell'

export const dynamic = 'force-dynamic'
export const metadata = { title: '智能家居方案', robots: { index: false, follow: false } }

/**
 * 方案演示（插件）：按模板（章节结构 + 视觉主题）生成横版提案或施工交底，可打印、导出 PDF 或图片。
 * embed=1：只显示方案页面（模板选择器里的「预览样张」用）。
 */
export default async function ProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{
    template?: string
    markers?: string
    scope?: string
    quoteId?: string
    embed?: string
    from?: string
  }>
}) {
  const { id } = await params
  const sp = await searchParams
  const embed = sp.embed === '1'
  const user = await requirePrintUser(id, 'proposal')
  let scope: PointScope = isPointScope(sp.scope) ? sp.scope : 'all'
  // 模板只依赖当前用户，和项目数据同时读取
  const templatesP = loadProposalTemplates(user)
  let d = await loadProjectDocs(id, user, scope, sp.quoteId ?? null)
  if (!d) notFound()
  // 没指定范围和报价时用定稿报价（定稿可能是「不含灯具」等其他范围）
  if (!sp.scope && !sp.quoteId && d.finalQuoteId && String(d.quote?.id ?? '') !== d.finalQuoteId) {
    const fq = d.quotes.find((q) => q.id === d!.finalQuoteId)
    if (fq) {
      scope = fq.scope
      d = (await loadProjectDocs(id, user, scope, fq.id)) ?? d
    }
  }
  const docs = d
  const [flags, templates] = await Promise.all([
    getPluginFlags(docs.owner?.id ?? user.id),
    templatesP,
  ])
  if (!templates.length) {
    return (
      <section className="mx-auto my-12 flex max-w-xl flex-col items-center gap-4 rounded-xl border border-dashed bg-background px-6 py-12 text-center">
        <h1 className="text-lg font-semibold">暂无启用的方案模板</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          请联系管理员启用方案模板，再打开本项目生成方案。
        </p>
        <Button
          variant="secondary"
          size="sm"
          href={`/projects/${id}/proposal`}
          label="返回方案页"
        />
      </section>
    )
  }
  // 模板统一收口为唯一默认极简模板 mono，旧链接/历史项目自动兼容
  const saved = d.company.documentDefaults.proposal?.layout
  const tpl =
    resolveProposalTemplate(sp.template, templates) ??
    resolveProposalTemplate(docs.proposalTemplate, templates) ??
    resolveProposalTemplate(saved, templates) ??
    resolveProposalTemplate(DEFAULT_PROPOSAL_TEMPLATE, templates) ??
    templates[0]!
  const t = tpl.value
  const deck = tpl.framework !== 'construction'
  const theme = customizeTheme(
    DECK_THEMES[isDeckTheme(tpl.theme) ? tpl.theme : DEFAULT_DECK_THEME],
    {
      headline: tpl.headline,
      coverTagline: tpl.tagline,
      coverPhoto: tpl.coverPhoto,
      accent: tpl.accent,
    },
  )
  const markerOptions: { value: ProposalMarkers; label: string }[] = deck
    ? [{ value: 'symbol', label: '设备图标' }]
    : [
        { value: 'symbol', label: '设备图标' },
        { value: 'product', label: '产品图' },
      ]
  const markers: ProposalMarkers =
    isProposalMarkers(sp.markers) && markerOptions.some((o) => o.value === sp.markers)
      ? sp.markers
      : 'symbol'
  const date = formatPrintDate()
  const resolvedBack = resolveContextualBack({
    from: sp.from,
    fallbackHref: `/projects/${id}/proposal`,
    fallbackLabel: '返回方案页',
  })
  const empty =
    docs.points.length === 0 ? (
      <DocEmpty projectId={id}>点位图里还没有点位。布置好设备后，这里会生成整套方案。</DocEmpty>
    ) : null

  return (
    <div
      className={
        embed
          ? 'min-h-screen bg-neutral-100/75 print:min-h-0 print:bg-white'
          : 'min-h-screen bg-neutral-100/90 print:min-h-0 print:bg-white'
      }
    >
      {deck ? <DeckWidescreenPrintStyle /> : <A4LandscapeStyle />}
      {!embed ? (
        <PrintToolbar
          back={resolvedBack}
          exportName={`${docs.project.name}-${tpl.label}${scope === 'all' ? '' : '-' + POINT_SCOPES.find((x) => x.value === scope)!.label}`}
          wide={deck}
        />
      ) : null}
      {deck ? (
        <DeckRoot theme={theme}>
          {empty}
          {ownerDeckPages(docs, theme)}
        </DeckRoot>
      ) : (
        <div className="space-y-6 py-6 print:space-y-0 print:py-0">
          {empty}
          {constructionDeckPages(
            docs,
            markers === 'product' ? 'product' : 'symbol',
            flags['room-insights'],
            date,
          ).map((render, i) => (
            <Fragment key={i}>{render(i + 1)}</Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
