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

type HSeg = { y: number; x0: number; x1: number }
type VSeg = { x: number; y0: number; y1: number }

function segmentsOf(item: PlacedCalloutItem): { h: HSeg[]; v: VSeg[] } {
  const h: HSeg[] = [
    {
      y: item.anchorY,
      x0: Math.min(item.anchorX, item.elbowX),
      x1: Math.max(item.anchorX, item.elbowX),
    },
    {
      y: item.targetY,
      x0: Math.min(item.elbowX, item.targetX),
      x1: Math.max(item.elbowX, item.targetX),
    },
  ]
  const v: VSeg[] =
    Math.abs(item.targetY - item.anchorY) > 2
      ? [
          {
            x: item.elbowX,
            y0: Math.min(item.anchorY, item.targetY),
            y1: Math.max(item.anchorY, item.targetY),
          },
        ]
      : []
  return { h, v }
}

/** 严格 2D 正交线段零交叉与零 T 结校验（完全重合 anchorY 的起点共线除外）。 */
function assertZeroSameSideCrossings(sideItems: readonly PlacedCalloutItem[]) {
  const eps = 1e-6
  const checkPairs = (hIdx: number, itemA: PlacedCalloutItem, itemB: PlacedCalloutItem) => {
    const segA = segmentsOf(itemA)
    const segB = segmentsOf(itemB)
    const sameAnchorY = Math.abs(itemA.anchorY - itemB.anchorY) <= 0.5
    const h = segA.h[hIdx]!
    for (const v of segB.v) {
      const interiorHit =
        v.x >= h.x0 - eps && v.x <= h.x1 + eps && h.y > v.y0 + eps && h.y < v.y1 - eps
      const endpointHit =
        v.x >= h.x0 - eps && v.x <= h.x1 + eps && h.y >= v.y0 - eps && h.y <= v.y1 + eps
      const hits = hIdx === 0 && sameAnchorY ? interiorHit : endpointHit
      expect(hits, `线段交叉: ${itemA.key} H@${h.y} × ${itemB.key} V@${v.x}`).toBe(false)
    }
  }
  for (let i = 0; i < sideItems.length; i += 1) {
    for (let j = i + 1; j < sideItems.length; j += 1) {
      checkPairs(0, sideItems[i]!, sideItems[j]!)
      checkPairs(1, sideItems[i]!, sideItems[j]!)
      checkPairs(0, sideItems[j]!, sideItems[i]!)
      checkPairs(1, sideItems[j]!, sideItems[i]!)
    }
  }
}

const ROUNDED_ORTHO_PATH_RE =
  /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? H -?\d+(?:\.\d+)?(?: Q -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? V -?\d+(?:\.\d+)? Q -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? H -?\d+(?:\.\d+)?)?$/

function assertCleanCalloutLayout(items: readonly PlacedCalloutItem[]) {
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i]!
    // 优雅大圆角正交折线（R<=8px，或近水平单直线）
    expect(a.svgPath).toMatch(ROUNDED_ORTHO_PATH_RE)
    expect(a.cornerRadius).toBeGreaterThanOrEqual(0)
    expect(a.cornerRadius).toBeLessThanOrEqual(8)
    // 不越出展板垂直边界
    expect(a.boxTop).toBeGreaterThanOrEqual(0)
    expect(a.boxTop + a.boxHeight).toBeLessThanOrEqual(DEFAULT_CALLOUT_STAGE.stageH)
    for (let j = i + 1; j < items.length; j += 1) {
      expect(boxesOverlap(a, items[j]!)).toBe(false)
    }
  }
  const checkMonotonic = (sideItems: readonly PlacedCalloutItem[]) => {
    for (let i = 0; i < sideItems.length; i += 1) {
      expect(sideItems[i]!.anchorX).toBeGreaterThanOrEqual(DEFAULT_CALLOUT_STAGE.planLeft)
      expect(sideItems[i]!.anchorX).toBeLessThanOrEqual(
        DEFAULT_CALLOUT_STAGE.planLeft + DEFAULT_CALLOUT_STAGE.planW,
      )
      expect(sideItems[i]!.anchorY).toBeGreaterThanOrEqual(DEFAULT_CALLOUT_STAGE.planTop)
      expect(sideItems[i]!.anchorY).toBeLessThanOrEqual(
        DEFAULT_CALLOUT_STAGE.planTop + DEFAULT_CALLOUT_STAGE.planH,
      )
      for (let j = i + 1; j < sideItems.length; j += 1) {
        expect(Math.abs(sideItems[i]!.elbowX - sideItems[j]!.elbowX)).toBeGreaterThanOrEqual(1)
      }
    }
    for (let i = 1; i < sideItems.length; i += 1) {
      expect(sideItems[i]!.anchorY).toBeGreaterThanOrEqual(sideItems[i - 1]!.anchorY)
      expect(sideItems[i]!.targetY).toBeGreaterThan(sideItems[i - 1]!.targetY)
    }
    assertZeroSameSideCrossings(sideItems)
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
    ).toBe('小米智能水浸传感器')

    // 纯 SKU 剥离后为空时严禁还原原 SKU
    expect(cleanOwnerProductName({ name: 'YEELIGHT-SCRAPED-007' }).displayName).toBe('待选型')
    expect(cleanOwnerProductName({ name: 'XLSX-CLEAN-012' }).rawTitle).not.toContain('XLSX-CLEAN')
    // 真实型号名原样保留
    expect(
      cleanOwnerProductName({ name: 'Aqara 智能窗帘电机 H1', brand: 'Aqara' }).displayName,
    ).toBe('Aqara 智能窗帘电机 H1')
  })

  it('0/1 点位、同坐标与越界坐标安全钳位；待选型置空实拍图并拦截外链图片', () => {
    const sheet = docs().sheets[0]!
    expect(computeSubsystemCalloutLayout({ sheet, points: [], deviceRows: [] }).all).toHaveLength(0)

    const pOne = {
      ...pt('p1 smart-lock D1 50 50 a1'),
      no: 1,
      room: '玄关',
      typeName: '智能门锁',
      ref: null,
      imageUrl: '/api/media/file/should-hide.png',
    } as unknown as OwnerDeckPoint
    const pOut = {
      ...pt('p2 ceiling-ap N1 -20 140 a1'),
      no: 2,
      room: '阳台',
      typeName: '吸顶AP',
      ref: 'ref-ap',
      imageUrl: 'https://evil.example/tracker.png',
    } as unknown as OwnerDeckPoint

    const single = computeSubsystemCalloutLayout({
      sheet,
      points: [pOne, pOut],
      deviceRows: [
        {
          key: 'smart-lock\0unlinked',
          deviceType: 'smart-lock',
          typeName: '智能门锁',
          modelLabel: '待选型',
          brand: '小米',
          imageUrl: '/api/media/file/should-hide.png',
          count: 1,
          unit: '把',
          codesLabel: 'D1',
          roomsLabel: '玄关',
          pending: true,
          productId: null,
          hasJdLink: false,
          hasTaobaoUrl: false,
          hasTaobaoTpwd: false,
          ref: null,
        },
        {
          key: 'ceiling-ap\0ref-ap',
          deviceType: 'ceiling-ap',
          typeName: '吸顶AP',
          modelLabel: '华为坤灵 AP362E',
          brand: '华为',
          imageUrl: 'https://evil.example/tracker.png',
          count: 1,
          unit: '台',
          codesLabel: 'N1',
          roomsLabel: '阳台',
          pending: false,
          productId: 'prod-ap',
          hasJdLink: false,
          hasTaobaoUrl: false,
          hasTaobaoTpwd: false,
          ref: 'ref-ap',
        },
      ],
    })
    assertCleanCalloutLayout(single.all)
    const lockItem = single.all.find((x) => x.deviceType === 'smart-lock')
    const apItem = single.all.find((x) => x.deviceType === 'ceiling-ap')
    expect(lockItem?.imageUrl).toBeNull()
    expect(apItem?.imageUrl).toBeNull()

    // 同坐标双点位仍分配互不相同的 elbowX
    const dupPts = [0, 1].map((idx) => ({
      ...pt(`d${idx} downlight L${idx + 1} 30 30 a1`),
      no: idx + 1,
      room: '客厅',
      typeName: `灯${idx + 1}`,
      ref: `r${idx}`,
      imageUrl: '/api/media/file/dl.png',
    })) as unknown as OwnerDeckPoint[]
    const dupRows: OwnerDeviceSummaryRow[] = dupPts.map((p, idx) => ({
      key: `${p.deviceType}\0${p.ref}`,
      deviceType: p.deviceType,
      typeName: `灯${idx + 1}`,
      modelLabel: `灯具型号 ${idx + 1}`,
      brand: 'Yeelight',
      imageUrl: '/api/media/file/dl.png',
      count: 1,
      unit: '盏',
      codesLabel: p.code,
      roomsLabel: '客厅',
      pending: false,
      productId: `pd-${idx}`,
      hasJdLink: false,
      hasTaobaoUrl: false,
      hasTaobaoTpwd: false,
      ref: p.ref,
    }))
    const dupLayout = computeSubsystemCalloutLayout({ sheet, points: dupPts, deviceRows: dupRows })
    assertCleanCalloutLayout(dupLayout.all)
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
    expect(html).toContain('data-eevee-plan-style="charcoal-v2"')
    expect(html).toContain('data-slot="eevee-plan-plate-mark"')
    expect(html).not.toContain('YEELIGHT-SCRAPED')
    expect(html).not.toContain('XLSX-CLEAN')
    expect(html).not.toContain('去京东买')
    expect(html).not.toContain('展开其余')
  })

  it('双语斜杠品牌名去重清洗（易来/yeelight、苏米/SUMI、小米/xiaomi、绿米/Aqara）', () => {
    expect(cleanOwnerProductName({ name: '易来/yeelight 易来T2智能开关单开' }).displayName).toBe(
      'Yeelight T2 智能开关单开',
    )
    expect(cleanOwnerProductName({ name: '苏米/SUMI 苏米人存平板灯 Mesh 2.0' }).displayName).toBe(
      '苏米 人存平板灯 Mesh 2.0',
    )
    expect(cleanOwnerProductName({ name: '小米/xiaomi 小米智能门锁 4 Pro' }).displayName).toBe(
      '小米 智能门锁 4 Pro',
    )
    expect(cleanOwnerProductName({ name: '绿米/Aqara Aqara 智能窗帘电机 H1' }).displayName).toBe(
      'Aqara 智能窗帘电机 H1',
    )
    expect(
      cleanOwnerProductName({
        name: '易来 T2 零火单开',
        brand: '易来/yeelight',
      }).displayName,
    ).toBe('Yeelight T2 零火单开')
    // 禁止把纯左边缘单点组拉横穿全屋到右列
    const sheet = docs().sheets[0]!
    const leftPts = [0, 1, 2].map((idx) => ({
      ...pt(`lw${idx} switch-${idx + 1} K${idx + 1} ${12 + idx * 2} ${20 + idx * 25} a1`),
      no: idx + 1,
      room: '客厅',
      typeName: `开关${idx + 1}`,
      ref: `rl-${idx}`,
      imageUrl: '/api/media/file/sw.png',
    })) as unknown as OwnerDeckPoint[]
    const leftRows: OwnerDeviceSummaryRow[] = leftPts.map((p, idx) => ({
      key: `${p.deviceType}\0${p.ref}`,
      deviceType: p.deviceType,
      typeName: `开关${idx + 1}`,
      modelLabel: `领普 零火${idx + 1}开`,
      brand: '领普',
      imageUrl: '/api/media/file/sw.png',
      count: 1,
      unit: '个',
      codesLabel: p.code,
      roomsLabel: '客厅',
      pending: false,
      productId: `pl-${idx}`,
      hasJdLink: false,
      hasTaobaoUrl: false,
      hasTaobaoTpwd: false,
      ref: p.ref,
    }))
    const leftLayout = computeSubsystemCalloutLayout({
      sheet,
      points: leftPts,
      deviceRows: leftRows,
    })
    assertCleanCalloutLayout(leftLayout.all)
    expect(leftLayout.left).toHaveLength(3)
    expect(leftLayout.right).toHaveLength(0)
  })
})
