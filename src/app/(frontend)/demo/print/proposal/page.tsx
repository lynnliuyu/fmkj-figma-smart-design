import { Fragment } from 'react'

import { PrintToolbar } from '@/components/print-toolbar'
import {
  buildDemoProposalDocsData,
  DEMO_COMPILED_DATE,
  DEMO_CONSTRUCTION_STANDARDS,
  DEMO_PRINT_ECOSYSTEMS,
  demoEcosystemId,
} from '@/lib/demo-print-docs'
import { sanitizeDemoReturnPath } from '@/lib/demo-project-overview'
import { constructionDeckPages } from '@/plugins/proposal/construction-deck'
import { DeckRoot, DECK_THEMES, deckPages } from '@/plugins/proposal/deck'
import { BUILTIN_PROPOSAL_TEMPLATES, resolveProposalTemplate } from '@/plugins/proposal/templates'

export const metadata = { title: '全屋智能方案书 · 示范', robots: { index: false, follow: false } }

export default async function DemoPrintProposalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const embed = params.embed === '1'
  const back = sanitizeDemoReturnPath(params.from)
  const id = demoEcosystemId(params.eco)
  const ecosystem = DEMO_PRINT_ECOSYSTEMS.find((entry) => entry.id === id)!
  const template = resolveProposalTemplate(params.template) ?? BUILTIN_PROPOSAL_TEMPLATES[0]
  const data = buildDemoProposalDocsData(id)
  const theme = DECK_THEMES[template.theme]
  const logo = data.company.logo
  if (theme.id === 'noir' && logo) {
    data.company = { ...data.company, logo: { ...logo, url: '/brand/fmkj-logo-white.svg' } }
  }
  const construction = template.framework === 'construction'
  const href = (eco: string, value: string) =>
    `/demo/print/proposal?${new URLSearchParams({ eco, template: value })}`

  return (
    <main className="min-h-screen bg-neutral-200/70 print:min-h-0 print:bg-white [print-color-adjust:exact]">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 0; }
          .demo-print-deck > [data-doc-style] > div {
            height: auto !important;
            overflow: visible !important;
          }
          .demo-print-deck > [data-doc-style] > div > div {
            width: auto !important;
            transform: none !important;
            opacity: 1 !important;
          }
          .demo-print-deck > [data-doc-style] > div > div > div {
            width: auto;
          }
        }
      `}</style>
      {!embed && (
        <PrintToolbar
          back={back}
          exportName={`${ecosystem.label}-${template.label}-全屋智能示范方案`}
          wide
          localExport
          groups={[
            {
              label: '生态',
              value: ecosystem.value,
              options: DEMO_PRINT_ECOSYSTEMS.map(({ value, label }) => ({
                value,
                label,
                href: href(value, template.value),
              })),
            },
            {
              label: '方案模板',
              value: template.value,
              options: BUILTIN_PROPOSAL_TEMPLATES.map(({ value, label }) => ({
                value,
                label,
                href: href(ecosystem.value, value),
              })),
            },
          ]}
        />
      )}
      {construction ? (
        <div className="space-y-6 py-6 print:space-y-0 print:py-0">
          {constructionDeckPages(
            data,
            'symbol',
            true,
            DEMO_COMPILED_DATE,
            DEMO_CONSTRUCTION_STANDARDS,
          ).map((render, index) => (
            <Fragment key={index}>{render(index + 1)}</Fragment>
          ))}
        </div>
      ) : (
        <div className="demo-print-deck">
          <DeckRoot theme={theme}>
            {deckPages(data, theme, {
              sections: template.sections,
              markers: 'symbol',
              insights: true,
            })}
          </DeckRoot>
        </div>
      )}
    </main>
  )
}
