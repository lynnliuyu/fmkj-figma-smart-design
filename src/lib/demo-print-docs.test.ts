import { describe, expect, it } from 'vitest'

import {
  AUTOMATION_SCRIPTS,
  LINKABLE_HOME_APPLIANCES,
  QUOTE_ECOSYSTEM_PLANS,
  ROUGH_IN_STANDARDS,
} from '@/components/home-stage/proposal-catalog'
import { rmbUpper } from '@/lib/contracts'
import {
  buildDemoProposalDocsData,
  buildDemoQuoteDocs,
  DEMO_CONSTRUCTION_STANDARDS,
  demoEcosystemId,
} from '@/lib/demo-print-docs'

describe('public demo print documents', () => {
  it.each(QUOTE_ECOSYSTEM_PLANS)('reconciles quote layouts for $shortName', ({ id, items }) => {
    const quote = buildDemoQuoteDocs(id, 'owner')
    expect(quote.number).toBe(id === 'mijia_practical' ? 'FMKJ-Q-DEMO-MJ' : 'FMKJ-Q-DEMO-AQ')
    expect(quote.total).toBe(id === 'mijia_practical' ? 29535 : 50203)
    expect(quote.upperTotal).toBe(rmbUpper(quote.total!))
    expect(quote.rooms).toHaveLength(10)
    expect(quote.project.areaSqm).toBe(113.4)
    expect(quote.items).toHaveLength(items.length)
    expect(quote.appliances).toHaveLength(LINKABLE_HOME_APPLIANCES.length)
    for (const { key, quantity } of quote.items) {
      const roomQuantity = quote.rooms
        .flatMap(({ rows }) => rows)
        .filter((row) => row.key === key)
        .reduce((qty, row) => qty + row.quantity, 0)
      expect(roomQuantity, key).toBe(quantity)
    }
    for (const groups of [quote.systems, quote.rooms]) {
      expect(groups.reduce((sum, { subtotal }) => sum + (subtotal ?? 0), 0)).toBe(quote.hardware)
    }
    expect(quote.payments.map(({ ratio }) => ratio)).toEqual(['30%', '50%', '20%'])
    expect(quote.payments.reduce((sum, { amount }) => sum + (amount ?? 0), 0)).toBe(quote.total)
  })

  it.each(QUOTE_ECOSYSTEM_PLANS)(
    'omits every monetary value in the $shortName worksheet',
    ({ id }) => {
      const quote = buildDemoQuoteDocs(id, 'integrator')
      const rows = [
        ...quote.items,
        ...[...quote.systems, ...quote.rooms].flatMap(({ rows }) => rows),
      ]
      expect([quote.total, quote.upperTotal, quote.service, quote.hardware]).toEqual(
        Array(4).fill(null),
      )
      expect(rows.every(({ unitPrice, subtotal }) => unitPrice === null && subtotal === null)).toBe(
        true,
      )
      expect([...quote.systems, ...quote.rooms].every(({ subtotal }) => subtotal === null)).toBe(
        true,
      )
      expect([...quote.services, ...quote.payments].every(({ amount }) => amount === null)).toBe(
        true,
      )
      expect(JSON.stringify(quote)).not.toMatch(
        /¥|referenceUnitPrice|referencePrice|roomAllocations|previewCommands/,
      )
    },
  )

  it.each(QUOTE_ECOSYSTEM_PLANS)(
    'preserves $shortName allocation, scenes and terms for the existing decks',
    ({ id, items }) => {
      const data = buildDemoProposalDocsData(id)
      const quote = buildDemoQuoteDocs(id, 'owner')
      expect(data.quote?.total).toBe(quote.total)
      expect(data.quote?.items?.map(({ quantity }) => quantity)).toEqual(
        items.map(({ qty }) => qty),
      )
      expect(data.rooms.map(({ subtotal }) => subtotal)).toEqual(
        quote.rooms.map(({ subtotal }) => subtotal),
      )
      expect(data.sceneLibrary.map(({ steps }) => steps)).toEqual(
        AUTOMATION_SCRIPTS.map(({ actions }) => actions),
      )
      expect(data.rooms.flatMap(({ scenes }) => scenes)).toHaveLength(AUTOMATION_SCRIPTS.length)
      expect(data.contract?.payments?.map(({ percent }) => percent)).toEqual([30, 50, 20])
      expect(data.rooms.flatMap(({ warnings }) => warnings)).toEqual([])
      expect(
        data.points.every(({ sheetId, rx, ry }) => sheetId === null && rx === null && ry === null),
      ).toBe(true)
      expect(JSON.stringify(data)).not.toMatch(
        /previewCommands|referenceUnitPrice|referencePrice|roomAllocations|customerPhone|jdUrl|tbUrl/,
      )
    },
  )

  it('preserves every specification and pitfall note for the construction pages', () => {
    expect(DEMO_CONSTRUCTION_STANDARDS).toEqual(
      ROUGH_IN_STANDARDS.map(({ trade, title, hardSpecs, pitfallNote }) => ({
        trade,
        title,
        hardSpecs,
        pitfallNote,
      })),
    )
  })

  it('allowlists public ecosystem parameters', () => {
    expect(demoEcosystemId('aqara')).toBe('aqara_flagship')
    for (const value of [undefined, 'mijia', 'toString', ['aqara', 'mijia']]) {
      expect(demoEcosystemId(value)).toBe('mijia_practical')
    }
  })
})
