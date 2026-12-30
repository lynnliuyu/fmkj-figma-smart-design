import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { inferScopeFromTitle } from '@/lib/point-scopes'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import { projectDisplayName } from '@/lib/project-name'
import { appendReturnTo } from '@/lib/safe-return-to'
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
 * 项目主导航「方案」页（`/projects/[id]/proposal`，Issue #783 / #861）：
 * 收口为唯一默认极简模板（`mono` 素白极简），首屏 80%+ 面积沉浸式直出实时方案书画册。
 */
export default async function ProjectProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ user, payload, project, readOnly }, { quotes, contract }] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
  ])

  const shareDoc = await payload
    .findByID({
      collection: 'projects',
      id: project.id,
      depth: 0,
      overrideAccess: true,
      select: { shareConfig: true } as never,
    })
    .catch(() => null)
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

  const templates = await loadProposalTemplates(user)
  const pid = String(project.id)
  const selfPath = `/projects/${pid}/proposal`
  const points = project.pointCount ?? 0
  const displayName = projectDisplayName(project.name)

  const final = resolveFinalQuote(quotes, {
    contractQuoteId: relId(contract?.quote),
    finalQuoteId: relId(project.finalQuote),
  })
  const finalQuote = final.quote

  const deckTemplates = ownerTemplates(templates)
  const tpl =
    resolveProposalTemplate(project.proposalTemplate, deckTemplates) ??
    resolveProposalTemplate(DEFAULT_PROPOSAL_TEMPLATE, deckTemplates) ??
    deckTemplates[0] ??
    null
  const templateValue = tpl?.value ?? DEFAULT_PROPOSAL_TEMPLATE

  const buildProposalUrl = (opts?: { embed?: boolean; withFrom?: boolean }) => {
    const query = new URLSearchParams({
      template: templateValue,
      ...(opts?.embed ? { embed: '1' } : {}),
      ...(finalQuote
        ? { quoteId: String(finalQuote.id), scope: inferScopeFromTitle(finalQuote.title) }
        : {}),
    })
    const href = `/print/projects/${pid}/proposal?${query.toString()}`
    return opts?.withFrom ? appendReturnTo(href, selfPath) : href
  }

  return (
    <ProposalWorkspace
      projectId={pid}
      projectName={displayName}
      hasPoints={points > 0}
      editable={!readOnly}
      embedUrl={buildProposalUrl({ embed: true })}
      fullUrl={buildProposalUrl({ withFrom: true })}
      shareToken={shareConfig.token}
      shareConfig={presentShareConfig(shareConfig)}
    />
  )
}
