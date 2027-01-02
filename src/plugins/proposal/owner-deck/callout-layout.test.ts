import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => null }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: async () => [],
  getCompanyInfo: async () => ({ name: '测试公司' }),
  resolveMediaUrl: (m: { url?: string } | null) => m?.url ?? null,
}))
vi.mock('@/lib/scenes', async (orig) => ({
  ...(await orig<typeof import('@/lib/scenes')>()),
  loadSceneLibrary: async () => ({ scenes: [], source: 'builtin' }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt = '' }: { src?: unknown; alt?: string }) =>
    createElement('img', { src: typeof src === 'string' ? src : undefined, alt }),
}))
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _p,
    ...rest
  }: Record<string, unknown> & { href: string }) =>
    createElement('a', { href, ...rest }, children as React.ReactNode),
}))

import * as fx from '@/test-utils/ui-fixtures'

import { DECK_THEMES } from '../deck'
import {
  computeSubsystemCalloutLayout,
  DEFAULT_CALLOUT_STAGE,
  type PlacedCalloutItem,
} from './callout-layout'
import { ownerDeckPages } from './index'
import { cleanOwnerProductName } from './label-utils'
import { buildOwnerDeckModel, type OwnerDeckPoint, type OwnerDeviceSummaryRow } from './model'

const { makeDeckPoint: pt, makeProjectDocs: docs } = fx

function boxesOverlap(a: PlacedCalloutItem, b: PlacedCalloutItem): boolean {
  return (
    a.boxLeft < b.boxLeft + b.boxWidth &&
    a.boxLeft + a.boxWidth > b.boxLeft &&
    a.boxTop < b.boxTop + b.boxHeight &&
    a.boxTop + a.boxHeight > b.boxTop
  )
}

function assertCleanCalloutLayout(items: readonly PlacedCalloutItem[]) {
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i]!
    // 严格正交折线（仅包含 M / H / V 命令）
    expect(a.svgPath).toMatch(
      /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? H -?\d+(?:\.\d+)? V -?\d+(?:\.\d+)? H -?\d+(?:\.\d+)?$/,
    )
    // 不越出展板垂直边界
    expect(a.boxTop).toBeGreaterThanOrEqual(0)
    expect(a.boxTop + a.boxHeight).toBeLessThanOrEqual(DEFAULT_CALLOUT_STAGE.stageH)
    for (let j = i + 1; j < items.length; j += 1) {
      expect(boxesOverlap(a, items[j]!)).toBe(false)
    }
  }
  const checkMonotonic = (sideItems: readonly PlacedCalloutItem[]) => {
    for (let i = 1; i < sideItems.length; i += 1) {
      expect(sideItems[i]!.anchorY).toBeGreaterThanOrEqual(sideItems[i - 1]!.anchorY)
      expect(sideItems[i]!.targetY).toBeGreaterThan(sideItems[i - 1]!.targetY)
    }
  }
  checkMonotonic(items.filter((x) => x.side === 'left'))
  checkMonotonic(items.filter((x) => x.side === 'right'))
}

describe('Issue #904 · 分系统 2D 专图画廊外引线', () => {
  it('彻底剥离 YEELIGHT-SCRAPED-* / XLSX-CLEAN-* / REF-* 等内部 SKU，零泄露', () => {
    expect(
      cleanOwnerProductName({
        name: 'YEELIGHT-SCRAPED-007 易来深防眩筒灯 P20',
        brand: 'Yeelight',
      }).displayName,
    ).not.toMatch(/YEELIGHT-SCRAPED|XLSX-CLEAN|REF-/)

    expect(
      cleanOwnerProductName({
        name: '【官方旗舰】XLSX-CLEAN-108 零火双键开关 H1',
        brand: 'Aqara',
      }).displayName,
    ).toBe('Aqara 零火双键开关 H1')

    expect(
      cleanOwnerProductName({
        name: 'REF-099 智能水浸传感器',
        brand: '小米',
      }).displayName,
    ).toBe('小米 智能水浸传感器')
  })

  it('超过 12 类高密度分组自动合并余项且零重叠、正交引线、点数守恒', () => {
    const sheet = docs().sheets[0]!
    const points: OwnerDeckPoint[] = Array.from({ length: 16 }, (_, idx) => ({
      ...pt(
        `p${idx} downlight L${idx + 1} ${10 + (idx % 4) * 20} ${10 + Math.floor(idx / 4) * 20} a1`,
      ),
      no: idx + 1,
      room: `房间${(idx % 4) + 1}`,
      typeName: `灯具${idx + 1}`,
      ref: `ref-${idx}`,
      imageUrl: '/api/media/file/dl.png',
    })) as unknown as OwnerDeckPoint[]

    const deviceRows: OwnerDeviceSummaryRow[] = points.map((p, idx) => ({
      key: `${p.deviceType}\0${p.ref}`,
      deviceType: p.deviceType,
      typeName: `灯具${idx + 1}`,
      modelLabel: `YEELIGHT-SCRAPED-${String(idx).padStart(3, '0')} 防眩筒灯 ${idx + 1}`,
      brand: 'Yeelight',
      imageUrl: '/api/media/file/dl.png',
      count: idx === 0 ? 5 : 1,
      unit: '盏',
      codesLabel: p.code,
      roomsLabel: p.room,
      pending: false,
      productId: `prod-${idx}`,
      hasJdLink: true,
      hasTaobaoUrl: false,
      hasTaobaoTpwd: false,
      ref: p.ref,
    }))

    const layout = computeSubsystemCalloutLayout({
      sheet,
      points,
      areas: docs().areas,
      deviceRows,
    })
    expect(layout.all).toHaveLength(12)
    expect(layout.left.length).toBeLessThanOrEqual(6)
    expect(layout.right.length).toBeLessThanOrEqual(6)
    expect(layout.mergedOverflowCount).toBe(5)
    expect(layout.totalCount).toBe(deviceRows.reduce((s, r) => s + r.count, 0))
    assertCleanCalloutLayout(layout.all)
    for (const item of layout.all) {
      expect(item.displayName).not.toMatch(/YEELIGHT-SCRAPED|XLSX-CLEAN|REF-/)
    }
  })

  it('渲染分系统专图 HTML：含外引线图注、零去京东买/展开其余按钮、零内部 SKU', () => {
    const prod = {
      id: 'prod-dirty-sku',
      name: 'YEELIGHT-SCRAPED-007 易来深防眩射灯 S20',
      sku: 'XLSX-CLEAN-999',
      deviceType: 'spotlight',
      price: 99,
      unit: '盏',
      status: 'active',
      platforms: ['米家'],
      brand: { id: 'b1', name: 'Yeelight', slug: 'yeelight' },
      image: { id: 'm1', url: '/api/media/file/sp.png', alt: '射灯' },
    }
    const d = docs({
      points: [
        pt('p1 spotlight L01 15 20 a1', { productId: 'prod-dirty-sku' }),
        pt('p2 switch-2 K01 80 75 a1'),
        pt('p3 ceiling-ap N01 50 40 a1'),
        pt('p4 smart-lock D01 20 80 a1'),
        pt('p5 curtain-track C01 85 25 a1'),
        pt('p6 gateway G01 55 70 a1'),
      ],
      productById: new Map([['prod-dirty-sku', prod]]) as never,
    })
    const model = buildOwnerDeckModel(d)
    for (const section of model.subsystems) {
      for (const s of section.sheets) {
        const allFloorPoints =
          model.overviewSheets.find((ov) => ov.sheet.id === s.sheet.id)?.points ?? s.points
        const layout = computeSubsystemCalloutLayout({
          sheet: s.sheet,
          points: s.points,
          areas: s.areas,
          allPointsForCrop: allFloorPoints,
          deviceRows: s.deviceRows,
        })
        assertCleanCalloutLayout(layout.all)
      }
    }

    const html = ownerDeckPages(d, DECK_THEMES.mono)
      .map((el) => renderToStaticMarkup(el))
      .join('\n')
    expect(html).toContain('data-slot="owner-callout-stage"')
    expect(html).toContain('data-slot="owner-callout-lines"')
    expect(html).toContain('data-slot="owner-callout-item"')
    expect(html).not.toContain('YEELIGHT-SCRAPED')
    expect(html).not.toContain('XLSX-CLEAN')
    expect(html).not.toContain('去京东买')
    expect(html).not.toContain('展开其余')
  })
})
