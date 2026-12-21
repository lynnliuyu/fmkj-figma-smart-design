import '../../demo-detail.css'

import { Fragment } from 'react'

import { loadPublicDemoCatalog } from '@/app/(frontend)/demo/_components/load-demo-catalog'
import { PrintToolbar } from '@/components/print-toolbar'
import {
  buildDemoProposalDocsDataFromState,
  DEMO_COMPILED_DATE,
  DEMO_CONSTRUCTION_STANDARDS,
  DEMO_PRINT_ECOSYSTEMS,
  DEMO_PRINT_HOUSES,
} from '@/lib/demo-print-docs'
import {
  buildDemoPrintHref,
  computeDemoProjectState,
  parseDemoEcosystem,
  parseDemoEnabledCategories,
  parseDemoHouseSlug,
  parseDemoOverrides,
  sanitizeDemoReturnPath,
  type DemoBackPath,
} from '@/lib/demo-project-overview'
import { constructionDeckPages } from '@/plugins/proposal/construction-deck'
import { DeckRoot, DECK_THEMES, deckPages } from '@/plugins/proposal/deck'
import { BUILTIN_PROPOSAL_TEMPLATES, resolveProposalTemplate } from '@/plugins/proposal/templates'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '全屋智能方案书 · 示例项目',
  robots: { index: false, follow: false },
}

export default async function DemoPrintProposalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const embed = params.embed === '1'
  const house = parseDemoHouseSlug(
    params.house ?? params.demo ?? (params.from === '/demo/180' ? '180' : '110'),
  )
  const eco = parseDemoEcosystem(params.eco)
  const back = sanitizeDemoReturnPath(params.from ?? `/demo/${house}`)
  const overrides = parseDemoOverrides(params.overrides)
  const ecosystem = DEMO_PRINT_ECOSYSTEMS.find((entry) => entry.value === eco)!
  const template = resolveProposalTemplate(params.template) ?? BUILTIN_PROPOSAL_TEMPLATES[0]

  const catalog = await loadPublicDemoCatalog()
  const initialState = computeDemoProjectState(house, catalog, eco, undefined, overrides)
  const enabledCats = parseDemoEnabledCategories(params.cats, initialState.presentCategories)
  const state = enabledCats
    ? computeDemoProjectState(house, catalog, eco, enabledCats, overrides)
    : initialState
  const data = buildDemoProposalDocsDataFromState(state)

  const theme = DECK_THEMES[template.theme]
  const logo = data.company.logo
  if (theme.id === 'noir' && logo) {
    data.company = { ...data.company, logo: { ...logo, url: '/brand/fmkj-logo-white.svg' } }
  }
  const construction = template.framework === 'construction'
  const makeHref = (nextHouse: typeof house, nextEco: typeof eco, nextTemplate: string) => {
    const base = buildDemoPrintHref('proposal', {
      house: nextHouse,
      eco: nextEco,
      from: (nextHouse === '180' ? '/demo/180' : '/demo/110') as DemoBackPath,
      enabledCategories: nextHouse === house ? state.enabledCategories : undefined,
      presentCategories: nextHouse === house ? state.presentCategories : undefined,
      overrides: nextHouse === house ? overrides : undefined,
    })
    const url = new URL(base, 'http://localhost')
    url.searchParams.set('template', nextTemplate)
    return `${url.pathname}${url.search}`
  }

  return (
    <main className="min-h-screen bg-neutral-200/70 print:min-h-0 print:bg-white [print-color-adjust:exact]">
      <style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>
      {!embed && (
        <PrintToolbar
          back={back}
          exportName={`${state.spec.title}-${ecosystem.label}-${template.label}`}
          wide
          localExport
          groups={[
            {
              label: '户型',
              value: house,
              options: DEMO_PRINT_HOUSES.map(({ value, label }) => ({
                value,
                label,
                href: makeHref(value, eco, template.value),
              })),
            },
            {
              label: '生态',
              value: eco,
              options: DEMO_PRINT_ECOSYSTEMS.map(({ value, label }) => ({
                value,
                label,
                href: makeHref(house, value, template.value),
              })),
            },
            {
              label: '方案模板',
              value: template.value,
              options: BUILTIN_PROPOSAL_TEMPLATES.map(({ value, label }) => ({
                value,
                label,
                href: makeHref(house, eco, value),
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
            DEMO_CONSTRUCTION_STANDARDS.map((s) => ({
              trade: s.trade,
              title: s.title,
              hardSpecs: [...s.hardSpecs],
              pitfallNote: s.pitfallNote,
            })),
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
