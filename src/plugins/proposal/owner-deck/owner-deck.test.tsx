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
  default: ({ href, children, ...rest }: Record<string, unknown> & { href: string }) =>
    createElement('a', { href, ...rest }, children as React.ReactNode),
}))

import { buildDemoProposalDocsDataFromState } from '@/lib/demo-print-docs'
import { computeDemoProjectState } from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import * as fx from '@/test-utils/ui-fixtures'

import { DECK_THEMES } from '../deck'
import { ownerDeckPages } from './index'
import { buildOwnerDeckModel } from './model'

const { makeDeckPoint: pt, makeProjectDocs: docs } = fx

function renderOwnerDeck(d: Parameters<typeof ownerDeckPages>[0], theme = DECK_THEMES.qixu) {
  return ownerDeckPages(d, theme).map((el) => renderToStaticMarkup(el))
}

describe('Issue #807 · 纯业主极简真数据 2D 分品类方案书', () => {
  it('极简封面无旧版沙发意境图/顾问抬头/签约节点，完整渲染实有 2D 专图、京东淘宝直买按钮与动态水电提醒', () => {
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
      hasJdLink: true,
      hasTaobaoUrl: true,
      hasTaobao: true,
      cost: 77.77,
      costPrice: 88.88,
      jdAffiliateUrl: 'https://u.jd.com/CANARY_SECRET',
      tbUrl: 'https://s.click.taobao.com/CANARY_TB',
      tbTpwd: '￥CANARY_TPWD￥',
    }
    const productAp = {
      id: 'prod-ap',
      name: '吸顶 Wi-Fi 6 AP',
      sku: 'AP-01',
      deviceType: 'ceiling-ap',
      price: 399,
      unit: '台',
      status: 'active',
      platforms: ['米家'],
      brand: { id: 'b2', name: 'TP-LINK', slug: 'tplink' },
      hasJdLink: true,
      hasTaobaoUrl: false,
      hasTaobao: false,
    }
    const d = docs({
      owner: { id: 'u1', name: '王顾问SECRET', phone: '13800009999' },
      points: [
        pt('p1 switch-2 K01 10 10 a1', { productId: 'prod-sw2' }),
        pt('p2 downlight L01 20 20 a1'),
        pt('p3 ceiling-ap N01 30 30 a1', { productId: 'prod-ap' }),
        pt('p4 camera V01 40 40 a1'),
        pt('p5 motion-sensor S01 50 50 a1'),
        pt('p6 smart-lock D01 60 60 a1'),
        pt('p7 curtain-track C01 70 70 a1'),
        pt('p8 gateway G01 80 80 a1'),
      ],
      productById: new Map([
        ['prod-sw2', productSw],
        ['prod-ap', productAp],
      ]) as never,
      quote: fx.makeQuote({
        id: 'q1',
        status: 'draft',
        total: 598,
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
          fx.makeQuoteItem({
            id: 'i2',
            product: 'prod-ap',
            deviceType: 'ceiling-ap',
            name: '吸顶 Wi-Fi 6 AP',
            sku: 'AP-01',
            unit: '台',
            price: 399,
            quantity: 1,
          }),
        ],
      }),
    })

    const model = buildOwnerDeckModel(d)
    expect(model.subsystems.map((s) => s.key)).toEqual([
      'switch-lighting',
      'wifi-security',
      'sensor-lock-curtain',
      'gateway-climate-other',
    ])
    expect(model.wiringReminders.map((r) => r.id)).toEqual(
      expect.arrayContaining([
        'switch-neutral',
        'curtain-box',
        'mmwave-power',
        'wifi-cat6a',
        'camera-power',
        'lighting-cutout',
        'gateway-lan',
        'smart-lock-door',
      ]),
    )

    const htmlPages = renderOwnerDeck(d)
    const fullHtml = htmlPages.join('\n')

    // 1. 极简封面：无旧版沙发意境图、无 B2B 顾问抬头/电话、无客户签字栏/40-50-10
    expect(fullHtml).not.toContain('/proposal/photos/')
    expect(fullHtml).not.toContain('王顾问SECRET')
    expect(fullHtml).not.toContain('13800009999')
    expect(fullHtml).not.toContain('客户签字：')
    expect(fullHtml).not.toContain('付款节点')

    // 2. 四套真实 2D 专图均按实有设备生成
    expect(fullHtml).toContain('开关与灯光 2D 专图')
    expect(fullHtml).toContain('全屋 Wi-Fi 与安防监控 2D 专图')
    expect(fullHtml).toContain('传感安防、门锁与电动窗帘 2D 专图')
    expect(fullHtml).toContain('网关中控、空调与拓展设备 2D 专图')

    // 3. 预算页保留安全同域京东/淘宝购买按钮并附 print:hidden
    expect(fullHtml).toContain('href="/go/p/prod-sw2"')
    expect(fullHtml).toContain('href="/go/p/prod-sw2/tb"')
    expect(fullHtml).toContain('data-slot="buy-tb-tpwd-btn"')
    expect(fullHtml).toContain('print:hidden')

    // 4. 严禁泄露任何成本底价/原始联盟链接/淘口令明文
    expect(fullHtml).not.toContain('77.77')
    expect(fullHtml).not.toContain('88.88')
    expect(fullHtml).not.toContain('CANARY_SECRET')
    expect(fullHtml).not.toContain('CANARY_TB')
    expect(fullHtml).not.toContain('CANARY_TPWD')
    expect(fullHtml).not.toContain('costPrice')
  })

  it('无 Wi-Fi/监控/窗帘/雷达时绝不生成对应 2D 专图或水电提醒', () => {
    const d = docs({
      points: [pt('p1 switch-2 K01 10 10 a1'), pt('p2 downlight L01 20 20 a1')],
      quote: null,
      total: 0,
    })
    const model = buildOwnerDeckModel(d)
    expect(model.subsystems.map((s) => s.key)).toEqual(['switch-lighting'])
    expect(model.wiringReminders.map((r) => r.id)).toEqual(['switch-neutral', 'lighting-cutout'])

    const fullHtml = renderOwnerDeck(d).join('\n')
    expect(fullHtml).toContain('开关与灯光 2D 专图')
    expect(fullHtml).not.toContain('全屋 Wi-Fi 与安防监控 2D 专图')
    expect(fullHtml).not.toContain('传感安防、门锁与电动窗帘 2D 专图')
    expect(fullHtml).not.toContain('网关中控、空调与拓展设备 2D 专图')
    expect(fullHtml).not.toContain('owner-wiring-curtain-box')
    expect(fullHtml).not.toContain('owner-wiring-wifi-cat6a')
    expect(fullHtml).not.toContain('owner-wiring-mmwave-power')
    expect(fullHtml).not.toContain('owner-wiring-camera-power')
  })

  it('多楼层按楼层过滤空专图：仅 1F 有 Wi-Fi 时绝不给 2F 渲染空白 Wi-Fi 专图', () => {
    const base = docs()
    const s1 = base.sheets[0]!
    const s2 = { ...s1, id: 's2', elementId: 'e2', index: 1, name: '2F 平面图' }
    const d = docs({
      sheets: [s1, s2],
      floors: [
        { sheetId: 's1', floorName: '1F', areas: [] },
        { sheetId: 's2', floorName: '2F', areas: [] },
      ],
      points: [
        pt('p1 switch-2 K01 10 10 a1', { sheetId: 's1' }),
        pt('p2 ceiling-ap N01 30 30 a1', { sheetId: 's1' }),
        pt('p3 switch-2 K02 20 20 a1', { sheetId: 's2' }),
      ],
    })
    const model = buildOwnerDeckModel(d)
    const wifiSec = model.subsystems.find((s) => s.key === 'wifi-security')!
    expect(wifiSec.sheets.map((s) => s.floorName)).toEqual(['1F'])
    const switchSec = model.subsystems.find((s) => s.key === 'switch-lighting')!
    expect(switchSec.sheets.map((s) => s.floorName)).toEqual(['1F', '2F'])
  })

  it('180㎡ 示例项目取消勾选 Wi-Fi 与监控后，专图自动消失、总图点位与预算同步减少且零假价', () => {
    const realCatalog: PlannerCatalogItem[] = [
      {
        id: 'real-sw2',
        name: '米家零火双键开关',
        sku: 'MJ-SW2-REAL',
        deviceType: 'switch-2',
        priceYuan: 149,
        unit: '个',
        brand: '小米',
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
        hasJdLink: true,
        hasTaobaoUrl: true,
        hasTaobaoTpwd: true,
      },
    ]

    const fullState = computeDemoProjectState('180', realCatalog, 'mijia')
    const fullDoc = buildDemoProposalDocsDataFromState(fullState)
    const fullHtml = renderOwnerDeck(fullDoc).join('\n')
    expect(fullHtml).toContain('全屋 Wi-Fi 与安防监控 2D 专图')
    expect(fullHtml).toContain('href="/go/p/real-ap"')
    expect(fullHtml).toContain('href="/go/p/real-ap/tb"')

    const strippedCats = fullState.presentCategories.filter((c) => c !== 'wifi' && c !== 'camera')
    const strippedState = computeDemoProjectState('180', realCatalog, 'mijia', strippedCats)
    const strippedDoc = buildDemoProposalDocsDataFromState(strippedState)
    const strippedModel = buildOwnerDeckModel(strippedDoc)
    const strippedHtml = renderOwnerDeck(strippedDoc).join('\n')

    expect(strippedModel.pointCount).toBeLessThan(buildOwnerDeckModel(fullDoc).pointCount)
    expect(strippedModel.deck.finalAmount).toBe(strippedState.quote.totalPriceYuan)
    expect(strippedModel.subsystems.some((s) => s.key === 'wifi-security')).toBe(false)
    expect(strippedHtml).not.toContain('全屋 Wi-Fi 与安防监控 2D 专图')
    expect(strippedHtml).not.toContain('XLSX-CLEAN')
    expect(strippedHtml).not.toContain('MI-SWITCH')
  })
})
