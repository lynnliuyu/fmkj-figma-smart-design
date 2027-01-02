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

import { buildDemoProposalDocsDataFromState } from '@/lib/demo-print-docs'
import { computeDemoProjectState } from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import * as fx from '@/test-utils/ui-fixtures'

import { DECK_THEMES } from '../deck'
import type { DeckPoint } from '../deck/model'
import { sheetCanvasSize } from '../deck/parts'
import {
  DeckWidescreenPrintStyle,
  OWNER_ROOMS_PER_PAGE,
  ownerDeckChapters,
  ownerDeckPages,
} from './index'
import { cleanOwnerProductName, switchGangBadge } from './label-utils'
import { buildOwnerDeckModel, safeOwnerProductImageUrl, type OwnerDeckPoint } from './model'
import { buildOverviewSystems } from './overview-page'
import { OwnerPlanSvg, placeCodeLabels } from './plan-svg'
import {
  buildSubsystemCompactTip,
  buildSubsystemStoryBullets,
  pickCoverHeroPhoto,
  pickOverviewEntryPhoto,
  pickRoomScenePhoto,
  pickSubsystemPhotos,
  PROPOSAL_SCENES,
} from './scene-assets'
import {
  buildBudgetBuckets,
  buildDayMoments,
  buildDesignPrinciples,
  buildRoomStories,
  resolveQuoteDocumentHref,
  toCents,
} from './story-model'

const { makeDeckPoint: pt, makeProjectDocs: docs } = fx
const asDeckPt = (row: string, room: string, typeName: string, no = 1) =>
  ({ ...pt(row), no, room, typeName, ref: null }) as unknown as DeckPoint
const asOwnerPt = (row: string, room: string, typeName: string, no = 1) =>
  ({ ...pt(row), no, room, typeName, ref: null, imageUrl: null }) as unknown as OwnerDeckPoint

function renderOwnerDeck(d: Parameters<typeof ownerDeckPages>[0], theme = DECK_THEMES.mono) {
  return ownerDeckPages(d, theme).map((el) => renderToStaticMarkup(el))
}

describe('Issue #892 · 图文并茂旗舰方案书验收', () => {
  it('杂志封面 + 全屋总图 + 4 张动态 2D 专图 + 空间实景 + 末页避坑预算，目录锚点 1:1 唯一且零泄密', () => {
    const productSw = {
      id: 'prod-sw2',
      name: 'Aqara 零火双键开关',
      sku: 'AQ-SW2',
      deviceType: 'switch-2',
      price: 199,
      unit: '个',
      status: 'active',
      platforms: ['米家'],
      brand: { id: 'b1', name: 'Aqara', slug: 'aqara' },
      image: { id: 'm1', url: '/api/media/file/aq-sw2.png', alt: '双键开关' },
      cost: 77.77,
      costPrice: 88.88,
      jdAffiliateUrl: 'https://u.jd.com/CANARY_SECRET',
      tbUrl: 'https://s.click.taobao.com/CANARY_TB',
      tbTpwd: '￥CANARY_TPWD￥',
    }
    const d = docs({
      project: { ...docs().project, id: 'p1' },
      owner: { id: 'u1', name: '王顾问SECRET', phone: '13800009999' },
      points: [
        pt('p1 switch-2 K01 10 10 a1', { productId: 'prod-sw2' }),
        pt('p2 downlight L01 20 20 a1'),
        pt('p3 ceiling-ap N01 30 30 a1'),
        pt('p4 motion-sensor S01 50 50 a1'),
        pt('p5 smart-lock D01 60 60 a1'),
        pt('p6 curtain-track C01 70 70 a1'),
        pt('p7 water-sensor W01 80 80 a1'),
        pt('p8 gateway G01 90 90 a1'),
      ],
      productById: new Map([['prod-sw2', productSw]]) as never,
      quote: fx.makeQuote({
        id: 'q-real-1',
        status: 'draft',
        total: 199,
        items: [
          fx.makeQuoteItem({
            id: 'i1',
            product: 'prod-sw2',
            deviceType: 'switch-2',
            name: 'Aqara 零火双键开关',
            sku: 'AQ-SW2',
            unit: '个',
            price: 199,
            quantity: 1,
          }),
        ],
      }),
    })

    const chapters = ownerDeckChapters(d)
    expect(chapters.map((c) => c.label)).toEqual([
      '封面',
      '全屋总图',
      '灯光开关',
      'Wi-Fi覆盖',
      '传感窗帘',
      '中枢网关',
      '空间实景',
      '预算与开工',
    ])

    const pages = renderOwnerDeck(d)
    // 封面 + 全屋总图 + 4 张专图 + 空间实景(1) + 末页避坑预算 = 8 页
    expect(pages).toHaveLength(8)
    const fullHtml = pages.join('\n')

    // 4:3 精装画册（1440×1080）画廊封面 + 全屋总图展板 + 灯光日夜大画幅实景 + Wi-Fi 无摄像机诚实说明
    expect(fullHtml).toContain('EEVEE · 繁梦全屋智能')
    expect(fullHtml).toContain('data-export-page="slide"')
    expect(fullHtml).toContain('data-export-height="1080"')
    expect(fullHtml).toContain('h-[1080px]')
    expect(fullHtml).toContain('h-[270px] w-[480px]')
    expect(fullHtml).toContain('h-[315px] w-[560px]')
    expect(fullHtml).toContain('data-slot="owner-subsystem-stats"')
    expect(fullHtml).toContain(PROPOSAL_SCENES.livingDay)
    expect(fullHtml).toContain(PROPOSAL_SCENES.movieNight)
    expect(fullHtml).toContain(PROPOSAL_SCENES.entry)
    expect(fullHtml).toContain(PROPOSAL_SCENES.corridor)
    expect(fullHtml).toContain('本方案未配摄像机')
    expect(fullHtml).toContain('data-slot="owner-cover-bleed-photo"')
    expect(fullHtml).toContain('bg-[#ffffff]')
    expect(fullHtml).toContain('bg-[#f6f7f8]')
    expect(fullHtml).not.toContain('bg-[#fdfcfa]')
    expect(fullHtml).not.toContain('#8f744b')
    expect(fullHtml).toContain('data-slot="owner-overview-architecture"')
    expect(fullHtml).toContain('data-slot="owner-overview-systems"')
    expect(fullHtml).toContain('data-slot="owner-overview-legend"')
    expect(fullHtml).not.toContain('data-slot="owner-overview-all-categories"')
    expect(fullHtml).not.toContain('全屋实有设备品类')
    expect(pages[1]!).not.toContain(PROPOSAL_SCENES.livingDay)
    expect(pages[1]!).not.toContain('Aqara 零火双键开关')
    expect(pages[1]!).not.toContain('摄像机')
    expect(pages[1]!).not.toContain('看护')
    expect(fullHtml).toContain('data-slot="owner-subsystem-switch-lighting"')
    expect(fullHtml).toContain('data-slot="owner-subsystem-wifi-security"')
    expect(fullHtml).toContain('data-slot="owner-subsystem-sensor-lock-curtain"')
    expect(fullHtml).toContain('data-slot="owner-subsystem-gateway-climate-other"')
    expect(fullHtml).toContain('data-slot="owner-top-four-checklist"')
    expect(fullHtml).toContain('href="/projects/p1/quotes/q-real-1?view=document"')
    expect(fullHtml).toContain('查看完整 A4 纸面报价单')
    expect(fullHtml).toContain('print:hidden')

    // 彻底移除重复 SKU 长表、脏文案、B2B 抬头与成本敏感字段
    for (const forbidden of [
      '透明设备预算清单',
      'ESSENTIAL',
      'fmkj-logo.svg',
      '微信：智能玩家-L宇',
      '王顾问SECRET',
      '13800009999',
      '客户签字：',
      '付款节点',
      '77.77',
      '88.88',
      'CANARY_SECRET',
      'CANARY_TB',
      'CANARY_TPWD',
      'costPrice',
    ]) {
      expect(fullHtml).not.toContain(forbidden)
    }

    // 吸顶章节 id 与 rendered slide section id 1:1 唯一匹配
    for (const ch of chapters) {
      expect((fullHtml.match(new RegExp(`id="${ch.id}"`, 'g')) ?? []).length).toBe(1)
    }
  })

  it('严格按实有设备动态出页与防虚构：纯灯光开关户型不出 Wi-Fi/传感/中枢页，绝不提未配设备', () => {
    const lightingOnly = docs({
      points: [pt('p1 switch-2 K1 100 100 a1'), pt('p2 downlight L1 200 100 a1')],
      quote: null,
      total: 0,
    })
    const chapters = ownerDeckChapters(lightingOnly)
    expect(chapters.map((c) => c.label)).toEqual([
      '封面',
      '全屋总图',
      '灯光开关',
      '空间实景',
      '预算与开工',
    ])
    const pages = renderOwnerDeck(lightingOnly)
    expect(pages).toHaveLength(5)
    const html = pages.join('\n')
    expect(html).not.toContain('data-slot="owner-subsystem-wifi-security"')
    expect(html).not.toContain('data-slot="owner-subsystem-sensor-lock-curtain"')
    expect(html).not.toContain('data-slot="owner-subsystem-gateway-climate-other"')

    for (const hallucinated of [
      '指纹',
      '智能门锁',
      '电动窗帘',
      '漏水',
      '水浸',
      '烟雾',
      '烟感',
      '摄像头',
      '关键事件画面',
    ]) {
      expect(html).not.toContain(hallucinated)
    }

    // 实景素材匹配函数校验：主卧 vs 北次卧 vs 南次卧自动分图不撞图；多功能房用书房图；无摄像头不写看护
    const used = new Set<string>()
    expect(pickRoomScenePhoto('主卧', 'bedroom', used)).toBe(PROPOSAL_SCENES.bedroom)
    expect(pickRoomScenePhoto('北次卧', 'bedroom', used)).toBe(PROPOSAL_SCENES.bedroomNight)
    expect(pickRoomScenePhoto('南次卧', 'bedroom', used)).toBe(PROPOSAL_SCENES.kids)
    expect(pickRoomScenePhoto('多功能房', 'other', used)).toBe(PROPOSAL_SCENES.study)
    expect(pickRoomScenePhoto('玄关', 'entrance', used)).toBe(PROPOSAL_SCENES.entry)

    const wifiOnlyPhotos = pickSubsystemPhotos(
      'wifi-security',
      [asOwnerPt('ap1 ceiling-ap N1 10 10 a1', '走廊', 'AP', 1)],
      [asOwnerPt('ap1 ceiling-ap N1 10 10 a1', '走廊', 'AP', 1)],
    )
    expect(wifiOnlyPhotos[0]?.caption).toContain('未配摄像机')
    const wifiOnlyBullets = buildSubsystemStoryBullets(
      'wifi-security',
      [asOwnerPt('ap1 ceiling-ap N1 10 10 a1', '走廊', 'AP', 1)],
      [asOwnerPt('ap1 ceiling-ap N1 10 10 a1', '走廊', 'AP', 1)],
    )
    expect(wifiOnlyBullets.join('')).not.toContain('摄像机')
  })

  it('预算结构占比桶按分严格守恒等于真实设备总价 + 服务费，且剔除待定价行', () => {
    const d = docs({
      points: [
        pt('p1 downlight L1 100 100 a1'),
        pt('p2 switch-2 K1 200 100 a1'),
        pt('p3 smart-lock D1 300 100 a1'),
        pt('p4 curtain-track C1 400 100 a1'),
        pt('p5 ceiling-ap N1 500 100 a1'),
        pt('p6 motion-sensor M1 600 100 a1'),
        pt('p7 camera V1 700 100 a1'),
      ],
      quote: fx.makeQuote({
        id: 'q-exact',
        status: 'draft',
        total: 3154.01,
        fees: [{ id: 'f1', name: '调试服务', amount: 300 }],
        items: [
          fx.makeQuoteItem({
            id: 'i1',
            deviceType: 'downlight',
            name: '筒灯',
            price: 79.33,
            quantity: 7,
          }),
          fx.makeQuoteItem({
            id: 'i2',
            deviceType: 'switch-2',
            name: '双键开关',
            price: 199.9,
            quantity: 3,
          }),
          fx.makeQuoteItem({
            id: 'i3',
            deviceType: 'smart-lock',
            name: '门锁',
            price: 1299,
            quantity: 1,
          }),
          fx.makeQuoteItem({
            id: 'i4',
            deviceType: 'curtain-track',
            name: '窗帘',
            price: 0,
            quantity: 2,
            pendingPrice: true,
          }),
          fx.makeQuoteItem({
            id: 'i5',
            deviceType: 'ceiling-ap',
            name: 'AP',
            price: 399,
            quantity: 1,
          }),
        ],
      }),
    })
    const model = buildOwnerDeckModel(d)
    const sumCents = model.budgetBuckets.reduce((s, b) => s + toCents(b.amount), 0)
    const expectedCents = toCents(model.deck.deviceTotal + model.deck.serviceTotal)
    expect(sumCents).toBe(expectedCents)
    expect(model.budgetBuckets.some((b) => b.key === 'curtain')).toBe(false)
    expect(model.pendingLineCount).toBe(1)
  })

  it('多房间按每页最多 4 间（2×2 杂志画报）自动分页且锚点唯一（10 间=3 页空间 / 15 间=4 页空间）', () => {
    const buildWithRooms = (count: number) => {
      const names = [
        '玄关',
        '客厅',
        '餐厅',
        '厨房',
        '主卧',
        '次卧',
        '书房',
        '主卫',
        '公卫',
        '阳台',
        '衣帽间',
        '洗衣房',
        '走廊',
        '露台',
        '车库',
      ].slice(0, count)
      const areas = names.map((name, i) => ({
        id: `r-${i}`,
        name,
        areaType: 'living' as const,
        sheetId: 's1',
        x: (i % 5) * 190,
        y: Math.floor(i / 5) * 200,
        width: 180,
        height: 190,
        poly: null,
      }))
      const points = names.map((_, i) =>
        pt(
          `pt-${i} switch-2 K${i + 1} ${(i % 5) * 190 + 90} ${Math.floor(i / 5) * 200 + 90} r-${i}`,
        ),
      )
      return docs({ areas, points })
    }

    expect(OWNER_ROOMS_PER_PAGE).toBe(4)
    const pages10 = renderOwnerDeck(buildWithRooms(10))
    // 封面 + 全屋总图 + 灯光开关专图 + 空间(4+4+2=3页) + 末页预算 = 7 页
    expect(pages10).toHaveLength(7)
    const html10 = pages10.join('\n')
    expect(html10).toContain('id="owner-page-rooms"')
    expect(html10).toContain('id="owner-page-rooms-2"')
    expect(html10).toContain('id="owner-page-rooms-3"')

    const pages15 = renderOwnerDeck(buildWithRooms(15))
    // 封面 + 全屋总图 + 灯光开关专图 + 空间(4+4+4+3=4页) + 末页预算 = 8 页
    expect(pages15).toHaveLength(8)
    const html15 = pages15.join('\n')
    expect(html15).toContain('id="owner-page-rooms-4"')
    for (const p of pages15) {
      const m = /data-room-cards="(\d+)"/.exec(p)
      if (m) expect(Number(m[1])).toBeLessThanOrEqual(4)
    }
  })

  it('180㎡ 真实示例项目取消勾选 Wi-Fi 与监控后专图与预算同步缩减且纸面报价单链接有效', () => {
    const realCatalog: PlannerCatalogItem[] = [
      {
        id: 'real-sw2',
        name: '米家零火双键开关',
        sku: 'MJ-SW2-REAL',
        deviceType: 'switch-2',
        priceYuan: 149,
        unit: '个',
        brand: '小米',
        imageUrl: '/api/media/file/mj-sw2.png',
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobaoTpwd: false,
      },
      {
        id: 'real-ap',
        name: '吸顶 AP 套装',
        sku: 'TP-AP-REAL',
        deviceType: 'ceiling-ap',
        priceYuan: 329,
        unit: '台',
        brand: 'TP-LINK',
        imageUrl: '/api/media/file/tp-ap.png',
        hasJdLink: true,
        hasTaobaoUrl: true,
        hasTaobaoTpwd: true,
      },
    ]

    const fullState = computeDemoProjectState('180', realCatalog, 'mijia')
    const fullDoc = buildDemoProposalDocsDataFromState(fullState)
    const strippedCats = fullState.presentCategories.filter((c) => c !== 'wifi' && c !== 'camera')
    const strippedState = computeDemoProjectState('180', realCatalog, 'mijia', strippedCats)
    const strippedDoc = buildDemoProposalDocsDataFromState(strippedState)

    const fullModel = buildOwnerDeckModel(fullDoc)
    const strippedModel = buildOwnerDeckModel(strippedDoc)
    expect(strippedModel.pointCount).toBeLessThan(fullModel.pointCount)
    expect(strippedModel.subsystems.some((s) => s.key === 'wifi-security')).toBe(false)
    expect(strippedModel.deck.finalAmount).toBe(strippedState.quote.totalPriceYuan)
    expect(fullModel.quoteDocumentHref).toBe('/demo/print/quote?house=180&eco=mijia')

    expect(
      resolveQuoteDocumentHref(docs({ project: { ...docs().project, id: 'p-42' }, quote: null })),
    ).toBe('/projects/p-42/quotes')
    expect(
      resolveQuoteDocumentHref(
        docs({
          project: { ...docs().project, id: 'p-42' },
          quote: fx.makeQuote({ id: 'q-9' }),
        }),
      ),
    ).toBe('/projects/p-42/quotes/q-9?view=document')
    expect(
      resolveQuoteDocumentHref(
        docs({ project: { ...docs().project, id: 'demo-110', platform: 'Aqara Home' } }),
      ),
    ).toBe('/demo/print/quote?house=110&eco=aqara')
  })

  it('保留图片安全白名单、名称清洗、底图比例防拉伸与防重叠核心不变量', () => {
    expect(safeOwnerProductImageUrl('/api/media/file/a.png')).toBe('/api/media/file/a.png')
    expect(safeOwnerProductImageUrl('/proposal/scenes/02-living-lighting.jpg')).toBe(
      '/proposal/scenes/02-living-lighting.jpg',
    )
    expect(safeOwnerProductImageUrl('https://img.example.com/a.png')).toBeNull()
    expect(safeOwnerProductImageUrl('//evil.example.com/a.png')).toBeNull()
    expect(safeOwnerProductImageUrl('/\\evil.example.com/a.png')).toBeNull()
    expect(safeOwnerProductImageUrl('javascript:alert(1)')).toBeNull()
    expect(safeOwnerProductImageUrl('data:image/svg+xml,<svg/>')).toBeNull()

    expect(cleanOwnerProductName({ name: '小米 · 小米门窗传感器 2', brand: '小米' })).toEqual({
      displayName: '小米门窗传感器 2',
      rawTitle: '小米 · 小米门窗传感器 2',
    })
    expect(switchGangBadge('switch-3')).toBe('3')
    expect(sheetCanvasSize({ width: 736, height: 981 }).sw).toBeCloseTo((736 / 981) * 1200, 4)

    const placed = placeCodeLabels({
      points: [
        { id: 'bad', code: 'X1', cx: Number.NaN, cy: 10 },
        { id: 'a', code: 'K1', cx: 300, cy: 300 },
        { id: 'b', code: 'K2', cx: 312, cy: 300 },
      ],
      outerR: 14,
      unitPerPx: 1,
      bounds: { x: 0, y: 0, w: 800, h: 600 },
    })
    expect(placed.map((p) => p.id).sort()).toEqual(['a', 'b'])
    const a = placed[0]!.box
    const b = placed[1]!.box
    expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false)

    const html = renderToStaticMarkup(
      createElement(OwnerPlanSvg, {
        sheet: {
          id: 's1',
          elementId: 's1',
          index: 0,
          name: '1F',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: null,
          url: '/brand/reference-floorplan-2d.jpg',
          missing: false,
          hasStandardizedBackdrop: true,
        },
        points: [asDeckPt('sw1 switch-2 K1 200 200 a1', '客厅', '双开', 1)],
        areas: [
          {
            id: 'a1',
            name: '客厅',
            areaType: 'living',
            sheetId: 's1',
            x: 0,
            y: 0,
            width: 500,
            height: 400,
            poly: null,
          },
        ],
        width: 660,
        height: 430,
        idPrefix: 'test-clean',
        showCodes: false,
      }),
    )
    expect(html).toContain('fill="#f1f5f9"')
    expect(html).toContain('data-switch-gang="2"')
    expect(html).toContain('data-room-labels-visible="false"')
  })

  it('r2 回归延续：动态预算 hint 零泄露、门铃/摄像头严格区分、无虚构窗帘/语音/隐私与分币守恒', () => {
    const dNoExtras = docs({
      points: [
        pt('p1 switch-2 K1 100 100 a1'),
        pt('p2 downlight L1 200 100 a1'),
        pt('p3 smart-lock D1 300 100 a1'),
        pt('p4 motion-sensor M1 400 100 a1'),
        pt('p5 ceiling-ap N1 500 100 a1'),
      ],
      quote: fx.makeQuote({
        id: 'q-dyn',
        status: 'draft',
        fees: [{ id: 'f1', name: '调试服务', amount: 300 }],
        items: [
          fx.makeQuoteItem({
            id: 'i1',
            deviceType: 'switch-2',
            name: '开关',
            price: 199,
            quantity: 1,
          }),
          fx.makeQuoteItem({
            id: 'i2',
            deviceType: 'downlight',
            name: '筒灯',
            price: 99,
            quantity: 1,
          }),
          fx.makeQuoteItem({
            id: 'i3',
            deviceType: 'smart-lock',
            name: '门锁',
            price: 1299,
            quantity: 1,
          }),
          fx.makeQuoteItem({
            id: 'i4',
            deviceType: 'motion-sensor',
            name: '存在感应',
            price: 299,
            quantity: 1,
          }),
          fx.makeQuoteItem({
            id: 'i5',
            deviceType: 'ceiling-ap',
            name: 'AP',
            price: 399,
            quantity: 1,
          }),
        ],
      }),
    })
    const allHints = buildOwnerDeckModel(dNoExtras)
      .budgetBuckets.map((b) => b.hint)
      .join(' | ')
    for (const leaked of ['监控', '空调', '音箱', '中控屏']) {
      expect(allHints).not.toContain(leaked)
    }

    const doorbellOnlyPts = [
      asOwnerPt('p1 doorbell DB1 100 100 a1', '玄关', '门铃', 1),
      asOwnerPt('p2 switch-2 K1 150 100 a1', '客厅', '双开', 2),
      asOwnerPt('p3 downlight L1 160 100 a1', '客厅', '筒灯', 3),
      asOwnerPt('p4 downlight L2 200 100 a2', '餐厅', '筒灯', 4),
      asOwnerPt('p5 downlight L3 250 100 a3', '次卧', '筒灯', 5),
      asOwnerPt('p6 downlight L4 260 100 a4', '主卧', '筒灯', 6),
      asOwnerPt('p7 switch-1 K2 300 100 a5', '厨房', '单开', 7),
      asOwnerPt('p8 downlight L5 310 100 a5', '厨房', '筒灯', 8),
      asOwnerPt('p9 contact-sensor C1 110 100 a1', '玄关', '门磁', 9),
      asOwnerPt('p10 light-strip LS1 170 100 a1', '客厅', '灯带', 10),
    ]
    const guard = buildDayMoments(doorbellOnlyPts, {}).find((m) => m.key === 'guard')!
    expect(guard.experience).not.toContain('留存关键事件画面')
    expect(guard.experience).toContain('门前异常停留')

    const p3 = buildDesignPrinciples(doorbellOnlyPts).find((p) => p.key === 'safety-privacy')!
    expect(p3.title).toBe('主动安全预警')
    expect(p3.solution).toContain('门前访客动态通知')

    expect(toCents(1.005)).toBe(101)
    expect(toCents(79.9 * 0.15)).toBe(1199)

    const messyDeck = {
      items: [
        { deviceType: 'downlight', price: 1.005, count: 1, subtotal: 1.01, pending: false },
        { deviceType: 'switch-2', price: 79.9, count: 0.15, subtotal: 11.99, pending: false },
        {
          deviceType: 'curtain-track',
          price: 500,
          count: 1,
          subtotal: 500,
          pending: false,
          pricePending: true,
        },
        { deviceType: 'smart-lock', price: -999, count: 1, subtotal: -999, pending: false },
        { deviceType: 'camera', price: Number.NaN, count: 2, subtotal: Number.NaN, pending: false },
      ],
      fees: [
        { id: 'f-ok', name: '辅材费', amount: 100 },
        { id: 'f-bad', name: '异常费', amount: Number.NaN },
        { id: 'f-neg', name: '负费', amount: -50 },
      ],
    } as unknown as Parameters<typeof buildBudgetBuckets>[0]
    const buckets = buildBudgetBuckets(messyDeck)
    expect(buckets.reduce((s, b) => s + toCents(b.amount), 0)).toBe(101 + 1199 + 10000)

    const kitchenStory = buildRoomStories(doorbellOnlyPts, {}, 1).find(
      (r) => r.roomName === '厨房',
    )!
    expect(kitchenStory.highlights.join('')).not.toContain('语音联动')

    const garageStory = buildRoomStories(
      [
        asOwnerPt('ap1 ceiling-ap N1 10 10 a1', '双车位车库', 'AP', 1),
        asOwnerPt('l1 downlight L1 20 10 a1', '双车位车库', '筒灯', 2),
      ],
      {},
      1,
    )[0]!
    expect(garageStory.highlights.join('')).not.toContain('语音指令')

    // 2F 同名「卫生间」独立分组并渲染楼层徽章
    const twoFloorDoc = docs({
      sheets: [
        {
          id: 's1',
          elementId: 'e1',
          index: 0,
          name: '一层平面',
          x: 0,
          y: 0,
          width: 1000,
          height: 800,
          fileId: null,
          url: null,
          missing: false,
        },
        {
          id: 's2',
          elementId: 'e2',
          index: 1,
          name: '二层平面',
          x: 0,
          y: 0,
          width: 1000,
          height: 800,
          fileId: null,
          url: null,
          missing: false,
        },
      ] as never,
      areas: [
        {
          id: 'a1',
          name: '卫生间',
          areaType: 'bathroom',
          sheetId: 's1',
          x: 0,
          y: 0,
          width: 300,
          height: 300,
          poly: null,
        },
        {
          id: 'a2',
          name: '卫生间',
          areaType: 'bathroom',
          sheetId: 's2',
          x: 0,
          y: 0,
          width: 300,
          height: 300,
          poly: null,
        },
      ],
      floors: [
        {
          sheetId: 's1',
          floorName: '1F',
          sheetName: '一层平面',
          roomCount: 1,
          pointCount: 1,
          subtotal: 0,
        },
        {
          sheetId: 's2',
          floorName: '2F',
          sheetName: '二层平面',
          roomCount: 1,
          pointCount: 1,
          subtotal: 0,
        },
      ],
      points: [
        pt('p1 water-sensor W1 100 100 a1', { sheetId: 's1' }),
        pt('p2 water-sensor W2 100 100 a2', { sheetId: 's2' }),
      ],
    })
    const mfHtml = renderOwnerDeck(twoFloorDoc).join('\n')
    expect(mfHtml).toContain('· 1F')
    expect(mfHtml).toContain('· 2F')

    // 0 条必盯提醒时整段清单隐藏且副标题不出现「4 件事」
    const zeroRemHtml = renderOwnerDeck(docs({ points: [] })).join('\n')
    expect(zeroRemHtml).not.toContain('data-slot="owner-top-four-checklist"')
    expect(zeroRemHtml).not.toContain('4 件事')
  })

  it('PR #893 r2 回归：动态系统标题/副标题/alt/提示零虚构 + 兜底文案非空 + 门锁门铃三态', () => {
    // 1) 无 VRF 空调与无音箱时，gateway-climate-other 标题/短标题/副标题绝不泄露「空调」「音箱」
    const gwOnlyDoc = docs({
      points: [
        pt('p1 gateway G1 10 10 a1'),
        pt('p2 touch-panel TP1 20 20 a1'),
        pt('p3 doorbell DB1 30 30 a1'),
        pt('p4 water-sensor W1 40 40 a1'),
      ],
    })
    const gwModel = buildOwnerDeckModel(gwOnlyDoc)
    const gwSec = gwModel.subsystems.find((s) => s.key === 'gateway-climate-other')!
    expect(gwSec.title).toBe('网关中控 2D 专图')
    expect(gwSec.shortTitle).toBe('中枢中控')
    expect(gwSec.subtitle).not.toContain('空调')
    expect(gwSec.subtitle).not.toContain('音箱')

    // 2) sensor-lock-curtain 动态标题 + 仅门铃三态标签 + 无窗帘不提「电动窗帘」
    const slcSec = gwModel.subsystems.find((s) => s.key === 'sensor-lock-curtain')!
    expect(slcSec.title).toBe('传感安防、门铃 2D 专图')
    expect(slcSec.subtitle).not.toContain('电动窗帘')
    expect(slcSec.sheets[0]!.stats.find((s) => s.label === '可视门铃')?.count).toBe(1)

    // 3) 纯门铃提醒不写「安防监控」「PoE」
    const camRem = gwModel.wiringReminders.find((r) => r.id === 'camera-power')!
    expect(camRem.title).toContain('可视门铃')
    expect(camRem.title).not.toContain('安防监控')
    expect(camRem.detail).not.toContain('PoE')

    // 4) scene-assets：拆分水浸/烟感提示、动态 alt、空分支兜底、封面不硬写「无主灯」
    const waterOnly = [asOwnerPt('w1 water-sensor W1 10 10 a1', '厨房', '水浸', 1)]
    const waterTip = buildSubsystemCompactTip('sensor-lock-curtain', waterOnly)
    expect(waterTip).toContain('水浸贴地安装')
    expect(waterTip).not.toContain('烟感')

    const smokeOnly = [asOwnerPt('s1 smoke-sensor SM1 10 10 a1', '厨房', '烟感', 1)]
    const smokeTip = buildSubsystemCompactTip('sensor-lock-curtain', smokeOnly)
    expect(smokeTip).toContain('烟感距风口≥50cm')
    expect(smokeTip).not.toContain('水浸')

    const entryAlt = pickOverviewEntryPhoto(waterOnly).alt
    expect(entryAlt).not.toContain('门锁')
    expect(
      pickSubsystemPhotos(
        'wifi-security',
        [asOwnerPt('c1 camera V1 1 1 a1', '玄关', '摄像机', 1)],
        [],
      )[0]!.alt,
    ).not.toContain('吸顶 AP')
    expect(pickSubsystemPhotos('sensor-lock-curtain', waterOnly, [])[0]!.alt).not.toContain('烟雾')
    expect(
      pickSubsystemPhotos(
        'gateway-climate-other',
        [asOwnerPt('g1 gateway G1 1 1 a1', '客厅', '网关', 1)],
        [],
      )[0]!.alt,
    ).not.toContain('音箱')

    expect(pickCoverHeroPhoto(waterOnly).caption).not.toContain('无主灯')
    expect(
      buildSubsystemStoryBullets(
        'switch-lighting',
        [asOwnerPt('ls1 light-strip LS1 10 10 a1', '客厅', '灯带', 1)],
        [],
      ).length,
    ).toBeGreaterThan(0)
    expect(
      buildSubsystemStoryBullets(
        'sensor-lock-curtain',
        [asOwnerPt('t1 temp-sensor T1 10 10 a1', '卧室', '温湿度', 1)],
        [],
      ).length,
    ).toBeGreaterThan(0)

    // 5) 封面 16:9 零裁切主图（1312×738，零框、零贴片、零叠字渐变）+ 无门锁时诚实展示项目名
    const coverHtml = renderOwnerDeck(gwOnlyDoc)[0]!
    expect(coverHtml).toContain('data-slot="owner-cover-bleed-photo"')
    expect(coverHtml).toContain('h-[738px]')
    expect(coverHtml).toContain('w-[1312px]')
    expect(coverHtml).not.toContain('bg-gradient-to-t')
    expect(coverHtml).not.toContain('bg-gradient-to-b')
    expect(coverHtml).not.toContain('推门那一秒')

    // 5b) PR #899 r2：折扣 > 0 且 0 待价时渲染 -¥500（绝无字面量 ¥$ 或冗余 .00）
    const discountDoc = docs({
      points: [pt('p1 switch-2 K1 10 10 a1', { productId: 'prod-disc' })],
      productById: new Map([
        [
          'prod-disc',
          {
            id: 'prod-disc',
            name: '双键开关',
            sku: 'SW2',
            deviceType: 'switch-2',
            price: 1000,
            unit: '个',
            status: 'active',
            platforms: ['米家'],
          },
        ],
      ]) as never,
      quote: fx.makeQuote({
        id: 'q-disc-1',
        status: 'draft',
        total: 500,
        discount: 500,
        items: [
          fx.makeQuoteItem({
            id: 'i1',
            product: 'prod-disc',
            deviceType: 'switch-2',
            name: '双键开关',
            sku: 'SW2',
            unit: '个',
            price: 1000,
            quantity: 1,
          }),
        ],
      }),
    })
    const discountPages = renderOwnerDeck(discountDoc)
    const discountSummary = discountPages[discountPages.length - 1]!
    expect(discountSummary).toContain('另有方案优惠 -¥500')
    expect(discountSummary).not.toContain('¥$')
    expect(discountSummary).not.toContain('-¥500.00')

    // 5c) 家政/鞋帽间优先命中设备间实景（避免与玄关重复）
    expect(pickRoomScenePhoto('家政/鞋帽间', 'other', new Set())).toBe(PROPOSAL_SCENES.utility)

    const fullGwHtml = renderOwnerDeck(gwOnlyDoc).join('\n')
    for (const bloat of [
      '仅高亮展示本屋已启用',
      '尺寸与点位以现场复核为准',
      '本画册基于真实户型与配置编排',
      '逐件型号、单价与购买渠道收拢于报价单',
      '按本屋实有设备自动筛选',
    ]) {
      expect(fullGwHtml).not.toContain(bloat)
    }

    // 7) 车库 vs 设备间专属实景图 + utility 无水浸传感器时不承诺「管路渗漏早预警」
    const gStory = buildRoomStories(
      [asOwnerPt('l1 downlight L1 10 10 a1', '双车位车库', '筒灯', 1)],
      {},
      1,
    )[0]!
    const uStory = buildRoomStories(
      [asOwnerPt('w1 water-sensor W1 10 10 a1', '设备锅炉间', '水浸', 1)],
      {},
      1,
    )[0]!
    const uDryStory = buildRoomStories(
      [asOwnerPt('l2 downlight L2 10 10 a1', '设备锅炉间', '筒灯', 1)],
      {},
      1,
    )[0]!
    expect(gStory.theme).not.toBe(uStory.theme)
    expect(uStory.theme).toContain('管路渗漏早预警')
    expect(uDryStory.theme).not.toContain('管路渗漏')
    const uUsed = new Set<string>()
    expect(pickRoomScenePhoto('双车位车库', 'garage', uUsed)).toBe(PROPOSAL_SCENES.garage)
    expect(pickRoomScenePhoto('设备锅炉间', 'utility', uUsed)).toBe(PROPOSAL_SCENES.utility)

    // 6) 纯摄像机不写「与门铃」
    const camOnlyModel = buildOwnerDeckModel(docs({ points: [pt('c1 camera V1 10 10 a1')] }))
    expect(camOnlyModel.subsystems.find((s) => s.key === 'wifi-security')!.subtitle).not.toContain(
      '与门铃',
    )
  })
})

describe('Issue #910 / #912 · 4:3 精装画册（1440×1080）打印尺寸与超大画幅分系统实景带', () => {
  it('DeckWidescreenPrintStyle 输出精确 15in×11.25in（1440×1080 @ 96dpi）零边距打印样式', () => {
    const styleHtml = renderToStaticMarkup(createElement(DeckWidescreenPrintStyle))
    expect(styleHtml).toContain('@page { size: 15in 11.25in; margin: 0; }')
    expect(styleHtml).not.toContain('297mm 210mm')
    expect(styleHtml).not.toContain('15in 8.4375in')
  })

  it('分系统专图双图/单图均位于底部超大画幅实景带（480×270 / 560×315）且保留统计栏与诚实说明', () => {
    const d = docs({
      points: [
        pt('p1 switch-2 K01 10 10 a1'),
        pt('p2 downlight L01 20 20 a1'),
        pt('p3 light-strip LS01 30 30 a1'),
        pt('p4 ceiling-ap N01 40 40 a1'),
      ],
    })
    const pages = renderOwnerDeck(d)
    const lightingHtml = pages[2]!
    const wifiHtml = pages[3]!

    expect(lightingHtml).toContain('data-slot="owner-subsystem-stats"')
    expect(lightingHtml).toContain('4000K 日间')
    expect(lightingHtml).toContain('2700K 夜间')
    expect(lightingHtml).toContain('h-[270px] w-[480px]')
    expect(lightingHtml).toContain('w-[306px]')
    expect(lightingHtml).toContain('场景体验与要点')
    expect(lightingHtml).toContain('data-slot="owner-subsystem-tips"')

    expect(wifiHtml).toContain('data-slot="owner-subsystem-stats"')
    expect(wifiHtml).toContain('h-[315px] w-[560px]')
    expect(wifiHtml).toContain('本方案未配摄像机')
    expect(wifiHtml).toContain('data-slot="owner-subsystem-tips"')
  })
})

describe('Issue #900 · P02 全屋架构总览「一页只说好一件事」', () => {
  it('110㎡ / 180㎡ 均仅输出单行 4 大系统色标图例与叙事行，彻底去掉 22 行 SKU 流水账与无关客厅图', () => {
    const emptyCatalog: PlannerCatalogItem[] = []
    const state110 = computeDemoProjectState('110', emptyCatalog, 'mijia')
    const docs110 = buildDemoProposalDocsDataFromState(
      computeDemoProjectState(
        '110',
        emptyCatalog,
        'mijia',
        state110.presentCategories.filter((c) => c !== 'camera'),
      ),
    )
    const p2_110 = renderOwnerDeck(docs110)[1]!
    expect(p2_110).toContain('全屋架构总览')
    expect(p2_110).toContain('四大系统协同')
    expect(p2_110).toContain('data-slot="owner-overview-legend"')
    expect((p2_110.match(/data-overview-system="/g) ?? []).length).toBe(4)
    expect((p2_110.match(/data-overview-legend-item="/g) ?? []).length).toBe(4)
    expect(p2_110).not.toContain('owner-overview-all-categories')
    expect(p2_110).not.toContain('全屋实有设备品类')
    expect(p2_110).not.toContain(PROPOSAL_SCENES.livingDay)
    expect(p2_110).not.toContain('看护')
    expect(p2_110).not.toContain('摄像机')

    const docs180 = buildDemoProposalDocsDataFromState(
      computeDemoProjectState('180', emptyCatalog, 'mijia'),
    )
    const p2_180 = renderOwnerDeck(docs180)[1]!
    expect(p2_180).toContain('四大系统协同')
    expect((p2_180.match(/data-overview-system="/g) ?? []).length).toBe(4)
    expect((p2_180.match(/data-overview-legend-item="/g) ?? []).length).toBe(4)
    expect(p2_180).toContain('全屋网络与看护')
    expect(p2_180).not.toContain('owner-overview-all-categories')
    expect(p2_180).not.toContain('待选型')
  })

  it('45 点 / 22 类高密度户型仍严格收敛为 4 条系统摘要且计数守恒、零型号泄露', () => {
    const types22 = [
      'switch-1',
      'switch-2',
      'switch-3',
      'switch-4',
      'downlight',
      'spotlight',
      'ceiling-light',
      'pendant-light',
      'light-strip',
      'wall-light',
      'ceiling-ap',
      'ac-router',
      'network-panel',
      'camera',
      'smart-lock',
      'doorbell',
      'motion-sensor',
      'water-sensor',
      'smoke-sensor',
      'curtain-track',
      'gateway',
      'vrf-controller',
    ]
    const points = Array.from({ length: 45 }, (_, idx) => {
      const t = types22[idx % types22.length]!
      const x = 10 + (idx % 9) * 10
      const y = 10 + Math.floor(idx / 9) * 16
      return pt(`hp-${idx} ${t} P${idx + 1} ${x} ${y} a1`, {
        productId: idx === 0 ? 'secret-sku-prod' : undefined,
      })
    })
    const denseDoc = docs({
      points,
      productById: new Map([
        [
          'secret-sku-prod',
          {
            id: 'secret-sku-prod',
            name: 'CANARY_SKU_MODEL_XYZ99',
            sku: 'SKU-XYZ99',
            deviceType: 'switch-1',
            price: 99,
            unit: '个',
            status: 'active',
            platforms: ['米家'],
          },
        ],
      ]) as never,
    })

    const p2Html = renderOwnerDeck(denseDoc)[1]!
    const systems = buildOverviewSystems(buildOwnerDeckModel(denseDoc).overviewSheets[0]!.points)
    expect(systems).toHaveLength(4)
    expect(systems.reduce((sum, s) => sum + s.count, 0)).toBe(45)
    expect(new Set(systems.map((s) => s.color)).size).toBe(4)
    expect(p2Html).toContain('本层规划 45 处真实点位')
    expect((p2Html.match(/data-overview-system="/g) ?? []).length).toBe(4)
    expect((p2Html.match(/data-overview-legend-item="/g) ?? []).length).toBe(4)
    expect(p2Html).not.toContain('CANARY_SKU_MODEL_XYZ99')
    expect(p2Html).not.toContain('SKU-XYZ99')
  })

  it('1 系统 / 2 系统极简户型诚实生成标题与说明，绝不虚报未配设备', () => {
    const lightOnly = docs({
      points: [pt('l1 downlight L1 20 20 a1'), pt('l2 downlight L2 40 20 a1')],
    })
    const p2Light = renderOwnerDeck(lightOnly)[1]!
    expect(p2Light).toContain('专注一套核心系统')
    expect((p2Light.match(/data-overview-system="/g) ?? []).length).toBe(1)
    expect(p2Light).not.toContain('四大系统')
    expect(p2Light).not.toContain('窗帘')
    expect(p2Light).not.toContain('门锁')
    expect(p2Light).not.toContain('Wi-Fi')

    const netHubOnly = docs({
      points: [pt('n1 ceiling-ap N1 20 20 a1'), pt('g1 gateway G1 40 40 a1')],
    })
    const p2NetHub = renderOwnerDeck(netHubOnly)[1]!
    expect(p2NetHub).toContain('两大系统配合')
    expect((p2NetHub.match(/data-overview-system="/g) ?? []).length).toBe(2)
    expect(p2NetHub).not.toContain('摄像机')
    expect(p2NetHub).not.toContain('看护')
    expect(p2NetHub).not.toContain('音箱')
    expect(p2NetHub).not.toContain('空调')
    expect(p2NetHub).not.toContain('中控屏')
  })

  it('PR #901 r2 回归：4 处真数据边界分支 + 无灯光跨系统断言 + 0 点空层', () => {
    // 1) 门锁 + 烟感（无水浸、无窗帘）：严禁虚报「漏水」
    const lockSmoke = buildOverviewSystems([
      asOwnerPt('lk1 smart-lock D1 10 10 a1', '玄关', '门锁', 1),
      asOwnerPt('sm1 smoke-sensor S1 20 20 a1', '厨房', '烟感', 2),
    ])[0]!
    expect(lockSmoke.summary).toContain('烟雾')
    expect(lockSmoke.summary).not.toContain('漏水')
    expect(lockSmoke.summary).not.toContain('水浸')

    // 1b) 门锁 + 门窗传感（无烟感、无水浸）
    const lockContact = buildOverviewSystems([
      asOwnerPt('lk1 smart-lock D1 10 10 a1', '玄关', '门锁', 1),
      asOwnerPt('ct1 contact-sensor C1 20 20 a1', '阳台', '门窗', 2),
    ])[0]!
    expect(lockContact.summary).toContain('门窗开合')
    expect(lockContact.summary).not.toContain('漏水')
    expect(lockContact.summary).not.toContain('烟雾')

    // 2) 仅灯带（无主灯、无开关）：严禁写「主灯与灯带」
    const stripOnly = buildOverviewSystems([
      asOwnerPt('ls1 light-strip LS1 10 10 a1', '客厅', '灯带', 1),
    ])[0]!
    expect(stripOnly.summary).not.toContain('主灯')
    expect(stripOnly.summary).toContain('灯带')

    // 3) 墙面中控 + 拓展 / 空调（无网关）：图例不得写「中枢」；3 项拼接用「 · 」
    const panelOther = buildOverviewSystems([
      asOwnerPt('tp1 touch-panel TP1 10 10 a1', '客厅', '中控屏', 1),
      asOwnerPt('so1 socket SO1 20 20 a1', '书房', '插座', 2),
    ])[0]!
    expect(panelOther.legendLabel).toBe('中控拓展')
    expect(panelOther.title).toBe('墙面中控与拓展')
    const panelVrf = buildOverviewSystems([
      asOwnerPt('tp1 touch-panel TP1 10 10 a1', '客厅', '中控屏', 1),
      asOwnerPt('vr1 vrf-controller VR1 20 20 a1', '客厅', '空调', 2),
    ])[0]!
    expect(panelVrf.legendLabel).toBe('中控空调')
    const panelAllThree = buildOverviewSystems([
      asOwnerPt('tp1 touch-panel TP1 10 10 a1', '客厅', '中控屏', 1),
      asOwnerPt('vr1 vrf-controller VR1 20 20 a1', '客厅', '空调', 2),
      asOwnerPt('sk1 speaker SK1 30 30 a1', '客厅', '音箱', 3),
    ])[0]!
    expect(panelAllThree.title).toBe('墙面中控 · 空调 · 语音')

    // 4) 仅网络面板（无无线 AP/AC）：严禁出「Wi-Fi」「满格漫游」
    const wiredOnly = buildOverviewSystems([
      asOwnerPt('np1 network-panel NP1 10 10 a1', '客厅', '网络面板', 1),
    ])[0]!
    expect(wiredOnly.title).toBe('全屋有线网络')
    expect(wiredOnly.legendLabel).toBe('有线网络')
    expect(wiredOnly.summary).not.toContain('Wi-Fi')
    expect(wiredOnly.summary).not.toContain('漫游')
    expect(wiredOnly.summary).not.toContain('吊顶')

    const wiredAndCam = buildOverviewSystems([
      asOwnerPt('np1 network-panel NP1 10 10 a1', '客厅', '网络面板', 1),
      asOwnerPt('cm1 camera CM1 20 20 a1', '玄关', '摄像机', 2),
    ])[0]!
    expect(wiredAndCam.title).toBe('有线网络与看护')
    expect(wiredAndCam.summary).not.toContain('漫游')

    // 5) 无智能灯光时的跨系统断言（门锁+窗帘 / 人感 / 音箱）
    const lockCurtainNoLight = buildOverviewSystems([
      asOwnerPt('lk1 smart-lock D1 10 10 a1', '玄关', '门锁', 1),
      asOwnerPt('cu1 curtain-track CU1 20 20 a1', '客厅', '窗帘', 2),
    ])[0]!
    expect(lockCurtainNoLight.summary).not.toContain('迎宾灯')
    const motionNoLight = buildOverviewSystems([
      asOwnerPt('mo1 motion-sensor M1 10 10 a1', '过道', '人感', 1),
    ])[0]!
    expect(motionNoLight.summary).not.toContain('灯亮')
    const speakerNoLight = buildOverviewSystems([
      asOwnerPt('sk1 speaker SK1 10 10 a1', '客厅', '音箱', 1),
    ])[0]!
    expect(speakerNoLight.summary).not.toContain('灯光')

    // 6) 0 点空层
    expect(buildOverviewSystems([])).toEqual([])
    const emptyOverview = renderOwnerDeck(docs({ points: [] }))[1]!
    expect(emptyOverview).toContain('本层尚未布置设备点位。')
    expect(emptyOverview).not.toContain('data-overview-system=')
  })
})
