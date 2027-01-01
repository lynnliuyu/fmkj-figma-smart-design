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
import { OWNER_ROOMS_PER_PAGE, ownerDeckChapters, ownerDeckPages } from './index'
import { cleanOwnerProductName, switchGangBadge } from './label-utils'
import { buildOwnerDeckModel, safeOwnerProductImageUrl, type OwnerDeckPoint } from './model'
import { OwnerPlanSvg, placeCodeLabels } from './plan-svg'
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

describe('Issue #890 · 5–6 页《未来智能家蓝图》重构验收', () => {
  it('彻底去除重复工程专图与 SKU 长表，呈献零 B2B/零泄密精装蓝图与唯一锚点目录', () => {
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
      '你家的一天',
      '空间巧思',
      '安全与避坑',
      '预算与开工',
    ])

    const pages = renderOwnerDeck(d)
    expect(pages).toHaveLength(5)
    const fullHtml = pages.join('\n')

    // 全新 5 大精装板块齐全
    expect(fullHtml).toContain('繁梦空间 · EEVEE')
    expect(fullHtml).toContain('未来智能家设计蓝图')
    expect(fullHtml).toContain('data-slot="owner-value-pillars"')
    expect(fullHtml).toContain('你家的一天：把繁琐留给房子')
    expect(fullHtml).toContain('推开每扇门的巧思')
    expect(fullHtml).toContain('看不见但最值钱的 4 项设计')
    expect(fullHtml).toContain('全屋总览 · 预算花在刀刃上')
    expect(fullHtml).toContain('href="/projects/p1/quotes/q-real-1?view=document"')
    expect(fullHtml).toContain('查看完整 A4 纸面报价单')
    expect(fullHtml).toContain('print:hidden')

    // 彻底移除重复的工程专图与 SKU 长表、脏文案、B2B 抬头与成本敏感字段
    for (const forbidden of [
      '开关与灯光 2D 专图',
      '全屋 Wi-Fi 与安防监控 2D 专图',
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

    // 封面目录 href 唯一且精准命中正文唯一 section id
    const tocMatch = /data-slot="owner-cover-toc"[\s\S]*?<\/nav>/.exec(fullHtml)?.[0] ?? ''
    const hrefs = [...tocMatch.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]!)
    expect(hrefs).toEqual([
      'owner-page-day',
      'owner-page-rooms',
      'owner-page-principles',
      'owner-page-summary',
    ])
    for (const id of hrefs) {
      expect((fullHtml.match(new RegExp(`id="${id}"`, 'g')) ?? []).length).toBe(1)
    }
  })

  it('严格防虚构真数据：无门锁/无窗帘/无水浸烟感/无摄像头时绝不提及对应假功能', () => {
    const basicHouse = docs({
      points: [
        pt('p1 switch-2 K1 100 100 a1'),
        pt('p2 downlight L1 200 100 a1'),
        pt('p3 motion-sensor S1 300 100 a1'),
      ],
      quote: null,
      total: 0,
    })
    const basicHtml = renderOwnerDeck(basicHouse).join('\n')
    for (const hallucinated of [
      '指纹',
      '智能门锁',
      '门锁解锁',
      '电动窗帘',
      '拉窗帘',
      '窗帘盒',
      '漏水',
      '水浸',
      '烟雾',
      '烟感',
      '摄像头',
      '视频看护',
      '关键事件画面',
    ]) {
      expect(basicHtml).not.toContain(hallucinated)
    }

    // 有门锁 + 水浸 + 烟感，但仍无窗帘/无摄像头
    const partialHouse = docs({
      points: [
        pt('p1 smart-lock D1 100 100 a1'),
        pt('p2 switch-2 K1 200 100 a1'),
        pt('p3 downlight L1 300 100 a1'),
        pt('p4 water-sensor W1 400 100 a1'),
        pt('p5 smoke-sensor SM1 500 100 a1'),
      ],
    })
    const partialHtml = renderOwnerDeck(partialHouse).join('\n')
    expect(partialHtml).toContain('门锁')
    expect(partialHtml).toContain('漏水')
    expect(partialHtml).toContain('烟雾')
    expect(partialHtml).not.toContain('电动窗帘')
    expect(partialHtml).not.toContain('拉窗帘')
    expect(partialHtml).not.toContain('摄像头')
    expect(partialHtml).not.toContain('关键事件画面')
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
    const sumCents = model.budgetBuckets.reduce((s, b) => s + Math.round(b.amount * 100), 0)
    const expectedCents = Math.round((model.deck.deviceTotal + model.deck.serviceTotal) * 100)
    expect(sumCents).toBe(expectedCents)
    expect(model.budgetBuckets.some((b) => b.key === 'curtain')).toBe(false)
    expect(model.pendingLineCount).toBe(1)
  })

  it('多房间按每页最多 6 间自动分页且锚点唯一（10 间=6 页 / 15 间=7 页）', () => {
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

    expect(OWNER_ROOMS_PER_PAGE).toBe(6)
    const pages10 = renderOwnerDeck(buildWithRooms(10))
    expect(pages10).toHaveLength(6) // 封面 + 一天 + 空间(6) + 空间(4) + 原则 + 总结
    const html10 = pages10.join('\n')
    expect(html10).toContain('id="owner-page-rooms"')
    expect(html10).toContain('id="owner-page-rooms-2"')

    const pages15 = renderOwnerDeck(buildWithRooms(15))
    expect(pages15).toHaveLength(7) // 封面 + 一天 + 空间(6) + 空间(6) + 空间(3) + 原则 + 总结
    const html15 = pages15.join('\n')
    expect(html15).toContain('id="owner-page-rooms-3"')
    for (const p of pages15) {
      const m = /data-room-cards="(\d+)"/.exec(p)
      if (m) expect(Number(m[1])).toBeLessThanOrEqual(6)
    }
  })

  it('180㎡ 真实示例项目取消勾选 Wi-Fi 与监控后预算同步减少且纸面报价单链接有效', () => {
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

  it('r2 回归：动态预算 hint 零泄露、门铃/摄像头严格区分、无虚构窗帘/语音/感应/隐私、空间排序精准', () => {
    // 1) 动态预算 hint：无监控/空调/音箱/中控屏时不泄露对应静态词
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
    const dynModel = buildOwnerDeckModel(dNoExtras)
    const allHints = dynModel.budgetBuckets.map((b) => b.hint).join(' | ')
    for (const leaked of ['监控', '空调', '音箱', '中控屏']) {
      expect(allHints).not.toContain(leaked)
    }
    expect(allHints).toContain('筒灯')
    expect(allHints).toContain('门锁')
    expect(allHints).toContain('调试服务')

    // 2) 仅门铃无摄像头 + 无窗帘 + 厨房无音箱 + 原则 02/03 严格按实有设备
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
    const moments = buildDayMoments(doorbellOnlyPts, {})
    const guard = moments.find((m) => m.key === 'guard')
    expect(guard).toBeDefined()
    expect(guard!.experience).not.toContain('室内外画面异动')
    expect(guard!.experience).not.toContain('留存关键事件画面')
    expect(guard!.experience).toContain('门前异常停留')
    expect(guard!.painPoint).not.toContain('漏水')
    expect(guard!.painPoint).not.toContain('忘关火')

    const evening = moments.find((m) => m.key === 'evening')
    expect(evening).toBeDefined()
    expect(evening!.painPoint).not.toContain('拉窗帘')
    expect(evening!.roomsLabel).toBe('客厅、餐厅')

    const home = moments.find((m) => m.key === 'home')
    expect(home).toBeDefined()
    expect(home!.roomsLabel).toBe('玄关、客厅')

    const morning = moments.find((m) => m.key === 'morning')
    expect(morning).toBeDefined()
    expect(morning!.roomsLabel.startsWith('主卧')).toBe(true)

    const roomStories = buildRoomStories(doorbellOnlyPts, {}, 1)
    const kitchen = roomStories.find((r) => r.roomName === '厨房')
    expect(kitchen).toBeDefined()
    expect(kitchen!.highlights.join('')).not.toContain('语音联动')

    const principles = buildDesignPrinciples(doorbellOnlyPts)
    const p2 = principles.find((p) => p.key === 'usability')!
    expect(p2.benefit).not.toContain('靠感应')
    expect(p2.benefit).not.toContain('语音')
    expect(p2.benefit).not.toContain('点大屏')
    const p3 = principles.find((p) => p.key === 'safety-privacy')!
    expect(p3.title).toBe('主动安全预警')
    expect(p3.title).not.toContain('隐私')
    expect(p3.pitfall).not.toContain('隐私')
    expect(p3.benefit).not.toContain('隐私')
    expect(p3.solution).toContain('门窗异常开启提醒')
    expect(p3.solution).toContain('门前访客动态通知')
    expect(p3.basisLabel).toBe('2 处守护')

    // 3) 窗帘仅在客厅时，07:30 不说「卧室电动窗帘」
    const livingCurtainPts = [
      asOwnerPt('c1 curtain-track CT1 100 100 a1', '客厅', '窗帘', 1),
      asOwnerPt('l1 downlight L1 120 100 a1', '客厅', '筒灯', 2),
    ]
    const lcMorning = buildDayMoments(livingCurtainPts, {}).find((m) => m.key === 'morning')!
    expect(lcMorning.experience).not.toContain('卧室电动窗帘')
    expect(lcMorning.experience).toContain('电动窗帘按设定时间缓缓拉开')
  })

  it('r2 回归：分币舍入边界、负值/NaN/待定价防御、2F 同名房间独立徽章与 0 条清单隐藏', () => {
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
        {
          deviceType: 'camera',
          price: Number.NaN,
          count: 2,
          subtotal: Number.NaN,
          pending: false,
        },
      ],
      fees: [
        { id: 'f-ok', name: '辅材费', amount: 100 },
        { id: 'f-bad', name: '异常费', amount: Number.NaN },
        { id: 'f-neg', name: '负费', amount: -50 },
      ],
    } as unknown as Parameters<typeof buildBudgetBuckets>[0]
    const buckets = buildBudgetBuckets(messyDeck)
    expect(buckets.map((b) => b.key).sort()).toEqual(['control', 'lighting', 'service'])
    const sumCents = buckets.reduce((s, b) => s + toCents(b.amount), 0)
    expect(sumCents).toBe(101 + 1199 + 10000)
    for (const b of buckets) {
      expect(Number.isFinite(b.amount)).toBe(true)
      expect(b.amount).toBeGreaterThan(0)
    }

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
    const mfModel = buildOwnerDeckModel(twoFloorDoc)
    const baths = mfModel.roomStories.filter((r) => r.roomName === '卫生间')
    expect(baths).toHaveLength(2)
    expect(baths.map((b) => b.floorName)).toEqual(['1F', '2F'])
    const mfHtml = renderOwnerDeck(twoFloorDoc).join('\n')
    expect(mfHtml).toContain('>1F<')
    expect(mfHtml).toContain('>2F<')

    // 0 条开工必盯提醒时整段隐藏（绝不显示空标题「4 件事」）
    const zeroRemDoc = docs({
      points: [],
    })
    const zeroRemModel = buildOwnerDeckModel(zeroRemDoc)
    expect(zeroRemModel.topFourChecklist).toHaveLength(0)
    const zeroRemHtml = renderOwnerDeck(zeroRemDoc).join('\n')
    expect(zeroRemHtml).not.toContain('data-slot="owner-top-four-checklist"')
    expect(zeroRemHtml).not.toContain('4 件事')
  })
})
