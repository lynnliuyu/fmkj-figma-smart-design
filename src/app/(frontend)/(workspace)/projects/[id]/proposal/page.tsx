import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { inferScopeFromTitle, POINT_SCOPES } from '@/lib/point-scopes'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import { loadProjectDocs } from '@/lib/project-docs'
import { projectDisplayName } from '@/lib/project-name'
import {
  customizeTheme,
  DECK_THEMES,
  DEFAULT_DECK_THEME,
  DeckFrame,
  DeckRoot,
  isDeckTheme,
} from '@/plugins/proposal/deck'
import {
  DeckWidescreenPrintStyle,
  ownerDeckChapters,
  ownerDeckPages,
} from '@/plugins/proposal/owner-deck'
import { loadProposalTemplates } from '@/plugins/proposal/registry'
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  ownerTemplates,
  resolveProposalTemplate,
} from '@/plugins/proposal/templates'

import { getProject, getProjectDeals } from '../project-data'
import { ProposalWorkspace } from './proposal-workspace'

export const dynamic = 'force-dynamic'

/**
 * 项目主导航「方案」页（`/projects/[id]/proposal`，Issue #783 / #861 / #876）：
 * - 收口为唯一默认极简模板（`mono` 素白极简）；
 * - 拆除 `<iframe>` 套娃，服务端直接装配 `loadProjectDocs` 并原生全宽直出 `DeckRoot` 画册；
 * - 顶栏原地直出「打印 / 导出 PDF / 分享」，保留 `/print/projects/[id]/proposal` 兼容路由。
 */
export default async function ProjectProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ user, payload, project, readOnly }, { quotes, contract }] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
  ])

  const pid = String(project.id)
  const final = resolveFinalQuote(quotes, {
    contractQuoteId: relId(contract?.quote),
    finalQuoteId: relId(project.finalQuote),
  })
  const finalQuote = final.quote
  const scope = finalQuote ? inferScopeFromTitle(finalQuote.title) : 'all'

  const [shareDoc, templates, docs] = await Promise.all([
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
        select: { shareConfig: true } as never,
      })
      .catch(() => null),
    loadProposalTemplates(user),
    loadProjectDocs(pid, user, scope, finalQuote ? String(finalQuote.id) : null),
  ])
  const rawShare = (shareDoc as { shareConfig?: unknown } | null)?.shareConfig
  const shareConfig = parseShareConfig(rawShare)
  if (!rawShare || typeof (rawShare as { token?: unknown })?.token !== 'string') {
    await payload
      .update({
        collection: 'projects',
        id: project.id,
        data: { shareConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null)
  }

  const displayName = projectDisplayName(project.name)
  const deckTemplates = ownerTemplates(templates)
  const tpl =
    resolveProposalTemplate(project.proposalTemplate, deckTemplates) ??
    resolveProposalTemplate(DEFAULT_PROPOSAL_TEMPLATE, deckTemplates) ??
    deckTemplates[0] ??
    null
  const theme = customizeTheme(
    DECK_THEMES[tpl && isDeckTheme(tpl.theme) ? tpl.theme : DEFAULT_DECK_THEME],
    tpl
      ? {
          headline: tpl.headline,
          coverTagline: tpl.tagline,
          coverPhoto: tpl.coverPhoto,
          accent: tpl.accent,
        }
      : {},
  )

  const hasPoints = Boolean(docs && docs.points.length > 0)
  const deckPages = hasPoints && docs ? ownerDeckPages(docs, theme) : []
  const chapters = hasPoints && docs ? ownerDeckChapters(docs) : []
  const scopeLabel =
    scope === 'all' ? null : (POINT_SCOPES.find((x) => x.value === scope)?.label ?? null)
  const exportName = `${displayName}-${tpl?.label ?? '素白极简'}${scopeLabel ? `-${scopeLabel}` : ''}`

  const slideshowSlides = hasPoints
    ? deckPages.map((page, idx) => (
        <DeckFrame key={idx} theme={theme}>
          {page}
        </DeckFrame>
      ))
    : undefined

  return (
    <ProposalWorkspace
      projectId={pid}
      projectName={displayName}
      hasPoints={hasPoints}
      pageCount={deckPages.length}
      chapters={chapters}
      slideshowSlides={slideshowSlides}
      exportName={exportName}
      editable={!readOnly}
      shareToken={shareConfig.token}
      shareConfig={presentShareConfig(shareConfig)}
    >
      {hasPoints && docs ? (
        <>
          <DeckWidescreenPrintStyle />
          <DeckRoot theme={theme}>{deckPages}</DeckRoot>
        </>
      ) : null}
    </ProposalWorkspace>
  )
}
