import { describe, expect, it } from 'vitest'

import {
  buildDemoQuoteDocsFromState,
  buildDemoProposalDocsDataFromState,
} from '@/lib/demo-print-docs'
import {
  buildDemoPrintHref,
  computeDemoProjectState,
  parseDemoEnabledCategories,
  sanitizeDemoReturnPath,
} from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'

const SAMPLE_CATALOG: PlannerCatalogItem[] = [
  {
    id: 'p-sw2',
    name: '智能双键开关',
    sku: 'SW2-001',
    deviceType: 'switch-2',
    priceYuan: 159,
    unit: '个',
    brand: '小米',
  },
]

describe('demo print link & state sync (#801 r2)', () => {
  it('syncs house, ecosystem, enabledCategories, and strict back link across print URLs and builders', () => {
    const quoteHref = buildDemoPrintHref('quote', {
      house: '180',
      eco: 'mijia',
      mode: 'owner',
      from: '/demo/180',
      enabledCategories: ['switch'],
      presentCategories: ['lighting', 'switch'],
    })
    const url = new URL(quoteHref, 'http://localhost')
    expect(url.pathname).toBe('/demo/print/quote')
    expect(url.searchParams.get('house')).toBe('180')
    expect(url.searchParams.get('cats')).toBe('switch')
    expect(sanitizeDemoReturnPath(url.searchParams.get('from')).href).toBe('/demo/180')

    const parsedCats = parseDemoEnabledCategories(url.searchParams.get('cats'))
    const state = computeDemoProjectState('180', SAMPLE_CATALOG, 'mijia', parsedCats)
    const quoteDoc = buildDemoQuoteDocsFromState(state, 'owner')
    const proposalDoc = buildDemoProposalDocsDataFromState(state)

    expect(quoteDoc.house).toBe('180')
    expect(quoteDoc.floorCount).toBe(1)
    expect(proposalDoc.sheets).toHaveLength(1)
    expect(proposalDoc.quote?.total).toBe(quoteDoc.total)
    expect(quoteDoc.items.every((i) => i.key.startsWith('switch-'))).toBe(true)
    expect(JSON.stringify(quoteDoc)).not.toMatch(/XLSX-CLEAN|MI-SWITCH|29535|50203/)

    const embedHref = buildDemoPrintHref('proposal', {
      house: '180',
      eco: 'mijia',
      from: '/demo/180',
      embed: true,
    })
    expect(embedHref).toContain('embed=1')
    expect(embedHref).toContain('house=180')
  })
})
