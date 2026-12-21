import { describe, expect, it } from 'vitest'

import {
  buildDemoProposalDocsDataFromState,
  buildDemoQuoteDocsFromState,
  DEMO_CONSTRUCTION_STANDARDS,
  demoQuoteNumber,
} from '@/lib/demo-print-docs'
import {
  buildDemoPrintHref,
  computeDemoProjectState,
  parseDemoEcosystem,
  parseDemoEnabledCategories,
  parseDemoHouseSlug,
  sanitizeDemoReturnPath,
} from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'

const REAL_CATALOG: PlannerCatalogItem[] = [
  {
    id: 'p-dl',
    name: 'Yeelight T3 智能筒灯',
    sku: 'YL-T3',
    deviceType: 'downlight',
    priceYuan: 129,
    unit: '套',
    brand: 'Yeelight',
    imageUrl: '/api/media/file/t3.png',
    hasJdLink: true,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: true,
  },
  {
    id: 'p-sw2',
    name: '米家智能开关双键',
    sku: 'MJ-SW2',
    deviceType: 'switch-2',
    priceYuan: 159,
    unit: '个',
    brand: '小米',
    imageUrl: '/api/media/file/sw2.png',
    hasJdLink: false,
    hasTaobaoUrl: false,
    hasTaobaoTpwd: false,
  },
  {
    id: 'p-zero-sensor',
    name: '零元脏传感器',
    sku: 'ZERO-S1',
    deviceType: 'motion-sensor',
    priceYuan: 0,
    unit: '个',
    brand: '测试',
  },
  {
    id: 'p-priced-nosku-smoke',
    name: '真实正价烟雾报警器',
    sku: '',
    deviceType: 'smoke-sensor',
    priceYuan: 149,
    unit: '个',
    brand: '小米',
  },
]

describe('public demo print documents (real catalog single-source, #801 r2)', () => {
  it('reconciles real 110㎡ & 180㎡ quote layouts with zero fake SKUs/prices', () => {
    for (const house of ['110', '180'] as const) {
      const state = computeDemoProjectState(house, REAL_CATALOG, 'mijia')
      const quote = buildDemoQuoteDocsFromState(state, 'owner')
      expect(quote.house).toBe(house)
      expect(quote.number).toBe(demoQuoteNumber(house, 'mijia'))
      expect(quote.floorCount).toBe(house === '180' ? 3 : 1)
      expect(quote.totalPoints).toBe(state.quote.totalDevices)
      expect(quote.total).toBe(state.quote.totalPriceYuan)
      expect(quote.hardware).toBe(state.quote.totalPriceYuan)
      expect(quote.pendingLineCount).toBe(state.quote.pendingLineCount)

      const raw = JSON.stringify(quote)
      expect(raw).not.toMatch(
        /XLSX-CLEAN|MI-SWITCH|referenceUnitPrice|29535|50203|costPrice|jdUrl|tbUrl/,
      )
      // 零元商品与缺失的 switch-3 均须诚实标为「待选型」；空 SKU 的真实正价商品正常匹配（#805）
      const sw3 = quote.items.find((i) => i.key === 'switch-3')
      expect(sw3?.pricePending).toBe(true)
      expect(sw3?.model).toBe('待选型')
      const sensor = quote.items.find((i) => i.key === 'motion-sensor')
      expect(sensor?.pricePending).toBe(true)
      expect(sensor?.model).toBe('待选型')
      if (house === '110') {
        const smoke = quote.items.find((i) => i.key === 'smoke-sensor')
        expect(smoke?.pricePending).toBe(false)
        expect(smoke?.unitPrice).toBe(149)
        expect(smoke?.model).toBe('—')
      }
    }
  })

  it('omits every monetary value in integrator worksheet mode', () => {
    const state = computeDemoProjectState('180', REAL_CATALOG, 'aqara')
    const quote = buildDemoQuoteDocsFromState(state, 'integrator')
    expect([quote.total, quote.hardware, quote.upperTotal]).toEqual([null, null, null])
    expect(quote.items.every((r) => r.unitPrice === null && r.subtotal === null)).toBe(true)
    expect(quote.systems.every((s) => s.subtotal === null)).toBe(true)
    expect(quote.floors.flatMap((f) => f.rooms).every((r) => r.subtotal === null)).toBe(true)
  })

  it('builds real 180㎡ 3-floor proposal docs synced with enabledCategories', () => {
    const fullState = computeDemoProjectState('180', REAL_CATALOG, 'mijia')
    const fullDoc = buildDemoProposalDocsDataFromState(fullState)
    expect(fullDoc.sheets).toHaveLength(3)
    expect(fullDoc.floors).toHaveLength(3)
    expect(fullDoc.project.name).toContain('180㎡ 独栋')
    expect(fullDoc.points.length).toBe(fullState.totalRawPoints)
    expect(fullDoc.quote?.total).toBe(fullState.quote.totalPriceYuan)

    const filteredCats = fullState.presentCategories.filter((c) => c !== 'lighting')
    const filteredState = computeDemoProjectState('180', REAL_CATALOG, 'mijia', filteredCats)
    const filteredDoc = buildDemoProposalDocsDataFromState(filteredState)
    expect(filteredDoc.points.length).toBeLessThan(fullDoc.points.length)
    expect(filteredDoc.quote?.total).toBe(filteredState.quote.totalPriceYuan)
    expect(JSON.stringify(filteredDoc)).not.toMatch(/XLSX-CLEAN|MI-SWITCH|costPrice|jdUrl|tbUrl/)
  })

  it('empty catalog marks all lines pending with null totals and preserves construction standards', () => {
    const emptyState = computeDemoProjectState('110', [], 'mijia')
    const quote = buildDemoQuoteDocsFromState(emptyState, 'owner')
    expect(quote.total).toBeNull()
    expect(quote.hardware).toBeNull()
    expect(quote.upperTotal).toBeNull()
    expect(quote.items.every((i) => i.pricePending && i.model === '待选型')).toBe(true)
    expect(DEMO_CONSTRUCTION_STANDARDS.length).toBeGreaterThanOrEqual(4)
  })

  it('parses and builds strict print hrefs and return paths', () => {
    expect(parseDemoHouseSlug('180')).toBe('180')
    expect(parseDemoHouseSlug('other')).toBe('110')
    expect(parseDemoEcosystem('aqara')).toBe('aqara')
    expect(parseDemoEcosystem('unknown')).toBe('mijia')
    expect(parseDemoEnabledCategories('switch,wifi,evil')).toEqual(['switch', 'wifi'])
    expect(parseDemoEnabledCategories('')).toEqual([])
    expect(parseDemoEnabledCategories(undefined)).toBeUndefined()

    expect(
      buildDemoPrintHref('quote', {
        house: '180',
        eco: 'aqara',
        mode: 'owner',
        from: '/demo/180',
        enabledCategories: ['switch', 'wifi'],
        presentCategories: ['lighting', 'switch', 'wifi'],
      }),
    ).toBe('/demo/print/quote?house=180&eco=aqara&mode=owner&cats=switch%2Cwifi&from=%2Fdemo%2F180')

    expect(sanitizeDemoReturnPath('/demo/110').href).toBe('/demo/110')
    expect(sanitizeDemoReturnPath('/demo/180').href).toBe('/demo/180')
    expect(sanitizeDemoReturnPath('https://evil.example').href).toBe('/')
  })
})
