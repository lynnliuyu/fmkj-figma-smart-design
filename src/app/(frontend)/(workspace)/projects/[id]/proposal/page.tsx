import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { inferScopeFromTitle } from '@/lib/point-scopes'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import { projectDisplayName } from '@/lib/project-name'
import { appendReturnTo } from '@/lib/safe-return-to'
import { DECK_THEMES, isDeckTheme } from '@/plugins/proposal/deck/themes'
import { loadProposalTemplates } from '@/plugins/proposal/registry'
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  ownerTemplates,
  resolveProposalTemplate,
} from '@/plugins/proposal/templates'

import { getProject, getProjectDeals } from '../project-data'
import type { ProposalZipDoc } from './pack-delivery-zip'
import { ProposalWorkspace, type ProposalDeckStyle } from './proposal-workspace'

export const dynamic = 'force-dynamic'

/** 精选 4 套免费高定风格顺序（1 行小圆点一键秒换，无模板弹窗与付费锁） */
const SIGNATURE_STYLE_ORDER = ['qixu', 'mono', 'noir', 'grove'] as const

/**
 * 项目主导航「方案」页（`/projects/[id]/proposal`，Issue #783）：
 * 方案能力作为核心标配默认全量开启，首屏 80%+ 面积沉浸式直出本项目实时方案书画册。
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
  const construction = templates.find((t) => t.framework === 'construction') ?? null

  const buildProposalUrl = (
    templateValue: string,
    opts?: { embed?: boolean; withFrom?: boolean },
  ) => {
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

  // 精选最多 4 套免费高定风格（若项目历史选用了其他模板，自动前置保留）
  const byValue = new Map(deckTemplates.map((t) => [t.value, t]))
  const pickedTemplates: typeof deckTemplates = []
  const pushUnique = (value: string | null | undefined) => {
    if (!value) return
    const item = byValue.get(value)
    if (item && !pickedTemplates.some((x) => x.value === item.value)) {
      pickedTemplates.push(item)
    }
  }
  for (const preferred of SIGNATURE_STYLE_ORDER) {
    if (pickedTemplates.length >= 4) break
    pushUnique(preferred)
  }
  for (const t of deckTemplates) {
    if (pickedTemplates.length >= 4) break
    pushUnique(t.value)
  }
  if (tpl && !pickedTemplates.some((x) => x.value === tpl.value)) {
    pickedTemplates[pickedTemplates.length - 1] = tpl
  }

  const styles: ProposalDeckStyle[] = pickedTemplates.map((t) => {
    const themeObj = DECK_THEMES[isDeckTheme(t.theme) ? t.theme : 'qixu']
    return {
      value: t.value,
      label: t.label,
      swatch: t.accent || themeObj.style.colors.accent,
      embedUrl: buildProposalUrl(t.value, { embed: true }),
      fullUrl: buildProposalUrl(t.value, { withFrom: true }),
    }
  })

  const constructionEmbedUrl =
    construction && points > 0
      ? `/print/projects/${pid}/proposal?template=${encodeURIComponent(construction.value)}&embed=1`
      : null
  const constructionFullUrl =
    construction && points > 0
      ? appendReturnTo(
          `/print/projects/${pid}/proposal?template=${encodeURIComponent(construction.value)}`,
          selfPath,
        )
      : null

  const zipDocs: ProposalZipDoc[] =
    points > 0
      ? [
          ...(tpl
            ? [{ key: 'proposal', title: '我的智能家方案', url: buildProposalUrl(tpl.value) }]
            : []),
          ...(construction
            ? [
                {
                  key: 'construction',
                  title: '水电施工交底版',
                  url: `/print/projects/${pid}/proposal?template=${encodeURIComponent(construction.value)}`,
                },
              ]
            : []),
          { key: 'wiring', title: '水电交底单', url: `/print/projects/${pid}/wiring` },
          { key: 'plans', title: '点位图', url: `/print/projects/${pid}/plans` },
          { key: 'checklist', title: '点位交底清单', url: `/print/projects/${pid}/checklist` },
          ...(finalQuote
            ? [{ key: 'quote', title: '定稿报价单', url: `/print/quotes/${finalQuote.id}` }]
            : []),
          {
            key: 'cad-dxf',
            kind: 'dxf',
            title: '施工CAD图纸',
            url: `/api/projects/${pid}/cad-dxf`,
          },
        ]
      : []

  return (
    <ProposalWorkspace
      projectId={pid}
      projectName={displayName}
      hasPoints={points > 0}
      editable={!readOnly}
      activeTemplate={tpl?.value ?? null}
      styles={styles}
      constructionEmbedUrl={constructionEmbedUrl}
      constructionFullUrl={constructionFullUrl}
      shareToken={shareConfig.token}
      shareConfig={presentShareConfig(shareConfig)}
      cadDownloadUrl={points > 0 ? `/api/projects/${pid}/cad-dxf` : null}
      cadPreviewUrl={
        points > 0
          ? appendReturnTo(`/capabilities/cad?project=${encodeURIComponent(pid)}`, selfPath)
          : null
      }
      wiringPrintUrl={points > 0 ? appendReturnTo(`/print/projects/${pid}/wiring`, selfPath) : null}
      plansPrintUrl={points > 0 ? appendReturnTo(`/print/projects/${pid}/plans`, selfPath) : null}
      checklistPrintUrl={
        points > 0 ? appendReturnTo(`/print/projects/${pid}/checklist`, selfPath) : null
      }
      zipDocs={zipDocs}
    />
  )
}
