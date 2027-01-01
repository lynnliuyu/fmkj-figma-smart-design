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
import { sheetCanvasSize } from '../deck/parts'
import { ownerDeckPages } from './index'
import { buildOwnerDeckModel, safeOwnerProductImageUrl } from './model'
import { OwnerPlanSvg } from './plan-svg'

const { makeDeckPoint: pt, makeProjectDocs: docs } = fx

function renderOwnerDeck(d: Parameters<typeof ownerDeckPages>[0], theme = DECK_THEMES.mono) {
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
    expect(strippedModel.deck.layoutText).toBe('三室两卫')
    expect(strippedModel.subsystems.some((s) => s.key === 'wifi-security')).toBe(false)
    expect(strippedHtml).not.toContain('全屋 Wi-Fi 与安防监控 2D 专图')
    expect(strippedHtml).not.toContain('XLSX-CLEAN')
    expect(strippedHtml).not.toContain('MI-SWITCH')
  })

  it('OwnerPlanSvg 与 sheetCanvasSize 严守原图宽高比零拉伸（736×981 竖图与 2400×1600 横图）', () => {
    expect(sheetCanvasSize({ width: 736, height: 981 }).sw).toBeCloseTo((736 / 981) * 1200, 4)
    expect(sheetCanvasSize({ width: 736, height: 981 }).sh).toBeCloseTo(1200, 4)
    expect(sheetCanvasSize({ width: 2400, height: 1600 })).toEqual({ sw: 1200, sh: 800 })
    expect(sheetCanvasSize({ width: 0, height: -1 })).toEqual({ sw: 1200, sh: 800 })

    const parseImgMetrics = (html: string) => {
      const imgStyle = /<img[^>]*style="([^"]*)"/.exec(html)?.[1] ?? ''
      const mW = /width:([0-9.]+)px/.exec(imgStyle)
      const mH = /height:([0-9.]+)px/.exec(imgStyle)
      const mLeft = /left:(-?[0-9.]+)(?:px)?/.exec(imgStyle)
      const mTop = /top:(-?[0-9.]+)(?:px)?/.exec(imgStyle)
      const mImg =
        /<image[^>]*x="([0-9.]+)"[^>]*y="([0-9.]+)"[^>]*width="([0-9.]+)"[^>]*height="([0-9.]+)"/.exec(
          html,
        )
      const mVb = /viewBox="(-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) ([0-9.]+)"/.exec(html)
      return {
        imgW: Number(mW?.[1]),
        imgH: Number(mH?.[1]),
        imgLeft: Number(mLeft?.[1]),
        imgTop: Number(mTop?.[1]),
        ptCx: Number(mImg?.[1]) + Number(mImg?.[3]) / 2,
        ptCy: Number(mImg?.[2]) + Number(mImg?.[4]) / 2,
        vbX: Number(mVb?.[1]),
        vbY: Number(mVb?.[2]),
        vbW: Number(mVb?.[3]),
        vbH: Number(mVb?.[4]),
      }
    }

    // 1) 110㎡ 真实 736×981 竖图
    const portraitSheet = {
      id: 's-110',
      elementId: 's-110',
      index: 0,
      name: '110㎡',
      x: 0,
      y: 0,
      width: 736,
      height: 981,
      fileId: null,
      url: '/demo/110.jpg',
      missing: false,
    }
    const centerPt = {
      id: 'c1',
      deviceType: 'switch-2',
      productId: null,
      code: 'K01',
      cx: 368,
      cy: 490.5,
      sheetId: 's-110',
      rx: 0.5,
      ry: 0.5,
      areaId: 'a1',
      source: 'point' as const,
      no: 1,
      room: '客厅',
      typeName: '双开',
      ref: null,
    }
    const portraitHtml = renderToStaticMarkup(
      createElement(OwnerPlanSvg, {
        sheet: portraitSheet,
        points: [centerPt],
        width: 870,
        height: 604,
        crop: null,
        idPrefix: 'test-portrait',
        showRoomLabels: false,
      }),
    )
    const pm = parseImgMetrics(portraitHtml)
    expect(Math.abs(pm.imgW / pm.imgH - 736 / 981)).toBeLessThan(0.001)
    // 点位 (0.5, 0.5) 投影到容器像素坐标应与底图中心完全重合
    const ptScreenX = ((pm.ptCx - pm.vbX) / pm.vbW) * 870
    const ptScreenY = ((pm.ptCy - pm.vbY) / pm.vbH) * 604
    expect(ptScreenX).toBeCloseTo(pm.imgLeft + pm.imgW / 2, 2)
    expect(ptScreenY).toBeCloseTo(pm.imgTop + pm.imgH / 2, 2)

    // 2) 180㎡ 真实 2400×1600 横图
    const landscapeSheet = { ...portraitSheet, width: 2400, height: 1600 }
    const landscapeHtml = renderToStaticMarkup(
      createElement(OwnerPlanSvg, {
        sheet: landscapeSheet,
        points: [centerPt],
        width: 870,
        height: 604,
        crop: null,
        idPrefix: 'test-landscape',
        showRoomLabels: false,
      }),
    )
    const lm = parseImgMetrics(landscapeHtml)
    expect(Math.abs(lm.imgW / lm.imgH - 1.5)).toBeLessThan(0.001)
  })
})

describe('Issue #882 · 全页产品实图圆形缩略标 + 封面微缩尺寸 + 专图右侧按房间统计无裁切', () => {
  it('safeOwnerProductImageUrl 仅放行同源路径与安全栅格 data URL，阻断跨域外链防 PDF 污染', () => {
    expect(safeOwnerProductImageUrl('/api/media/file/aqara-sw2.png')).toBe(
      '/api/media/file/aqara-sw2.png',
    )
    expect(safeOwnerProductImageUrl('http://localhost:3000/api/media/file/downlight.webp')).toBe(
      '/api/media/file/downlight.webp',
    )
    expect(safeOwnerProductImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    )
    // 跨域第三方图床、协议相对路径、非法脚本与 SVG data URL 均拒绝，避免导出 PDF 污染或 XSS
    expect(safeOwnerProductImageUrl('https://img14.360buyimg.com/n1/prod.jpg')).toBeNull()
    expect(safeOwnerProductImageUrl('//evil.example.com/a.png')).toBeNull()
    expect(safeOwnerProductImageUrl('javascript:alert(1)')).toBeNull()
    expect(safeOwnerProductImageUrl('data:image/svg+xml,<svg/>')).toBeNull()
    expect(safeOwnerProductImageUrl('')).toBeNull()
  })

  it('P01 封面、P02 全屋总图与 P03 专图优先渲染圆形产品实图，缺失时回退矢量图标，且封面圆标更小巧', () => {
    const productSw2 = {
      id: 'prod-sw2-img',
      name: 'Aqara 零火双键开关 H1',
      sku: 'AQ-H1-2G',
      deviceType: 'switch-2',
      price: 199,
      unit: '个',
      status: 'active',
      platforms: ['米家'],
      brand: { id: 'b1', name: 'Aqara', slug: 'aqara' },
      image: { id: 'm1', url: '/api/media/file/aq-h1-2g.png', alt: '双键开关' },
    }
    const productLight = {
      id: 'prod-dl-img',
      name: '易来深防眩筒灯 M2',
      sku: 'YL-DL-M2',
      deviceType: 'downlight',
      price: 99,
      unit: '个',
      status: 'active',
      platforms: ['米家'],
      brand: { id: 'b2', name: 'Yeelight', slug: 'yeelight' },
      image: { id: 'm2', url: '/api/media/file/yl-dl-m2.png', alt: '筒灯' },
    }
    const productMismatch = {
      id: 'prod-mismatch',
      name: '误绑射灯图',
      sku: 'BAD-1',
      deviceType: 'spotlight',
      price: 88,
      unit: '个',
      status: 'active',
      platforms: ['米家'],
      brand: null,
      image: { id: 'm3', url: '/api/media/file/wrong-type.png', alt: '错误绑定' },
    }

    const d = docs({
      areas: [
        {
          id: 'a-living',
          name: '客厅',
          areaType: 'living',
          sheetId: 's1',
          x: 0,
          y: 0,
          width: 400,
          height: 400,
          poly: null,
        },
        {
          id: 'a-master',
          name: '主卧',
          areaType: 'bedroom',
          sheetId: 's1',
          x: 400,
          y: 0,
          width: 400,
          height: 400,
          poly: null,
        },
      ],
      points: [
        pt('p1 switch-2 K01 120 120 a-living', { productId: 'prod-sw2-img' }),
        pt('p2 downlight L01 220 180 a-living', { productId: 'prod-dl-img' }),
        // 无产品图 → 回退矢量图标
        pt('p3 spotlight L02 520 180 a-master'),
        // 错误 deviceType 产品绑定 → 拒绝错绑图片并回退矢量图标
        pt('p4 switch-3 K02 560 220 a-master', { productId: 'prod-mismatch' }),
      ],
      productById: new Map<string, unknown>([
        ['prod-sw2-img', productSw2],
        ['prod-dl-img', productLight],
        ['prod-mismatch', productMismatch],
      ]) as never,
    })

    const pages = renderOwnerDeck(d)
    const [p01Cover, p02Overview, p03SwitchLighting] = pages

    // P01 封面右图：精致小圆标（15–18px），含圆形 clipPath 与真实产品图，同时支持矢量回退
    expect(p01Cover).toContain('data-owner-plan-svg="owner-cover-preview"')
    const coverMarkerPx = Number(/data-marker-px="(\d+)"/.exec(p01Cover!)?.[1] ?? 0)
    expect(coverMarkerPx).toBeGreaterThanOrEqual(15)
    expect(coverMarkerPx).toBeLessThanOrEqual(18)
    expect(p01Cover).toContain('<clipPath id="owner-cover-preview-pt-clip-0">')
    expect(p01Cover).toContain('href="/api/media/file/aq-h1-2g.png"')
    expect(p01Cover).toContain('href="/api/media/file/yl-dl-m2.png"')
    expect(p01Cover).not.toContain('/api/media/file/wrong-type.png')
    expect(p01Cover).toContain('data-point-marker-kind="product"')
    expect(p01Cover).toContain('data-point-marker-kind="symbol"')

    // P02 全屋总图：平面图圆标 + 左右设备清单缩略图均为真实产品图
    const overviewMarkerPx = Number(/data-marker-px="(\d+)"/.exec(p02Overview!)?.[1] ?? 0)
    expect(overviewMarkerPx).toBeGreaterThan(coverMarkerPx)
    expect(p02Overview).toContain('data-slot="owner-product-thumb"')
    expect(p02Overview).toContain('src="/api/media/file/aq-h1-2g.png"')
    expect(p02Overview).toContain('href="/api/media/file/yl-dl-m2.png"')
    expect(p02Overview).toContain('preserveAspectRatio="xMidYMid meet"')

    // P03 开关与灯光专图：平面图圆标 + 编号 + 右侧改为「按房间分布明细」
    const subMarkerPx = Number(/data-marker-px="(\d+)"/.exec(p03SwitchLighting!)?.[1] ?? 0)
    expect(subMarkerPx).toBeGreaterThanOrEqual(26)
    expect(p03SwitchLighting).toContain('href="/api/media/file/aq-h1-2g.png"')
    expect(p03SwitchLighting).toContain('>K01</text>')
    expect(p03SwitchLighting).toContain('按房间分布明细')
    expect(p03SwitchLighting).not.toContain('本页实有设备明细')
    expect(p03SwitchLighting).toContain('data-room-row="客厅"')
    expect(p03SwitchLighting).toContain('data-room-row="主卧"')
  })

  it('P03–P06 右侧按房间分布明细严格按真实房间分组且总数恒等于本页点位数（含 8 间紧凑与 18 间双列防溢出）', () => {
    const buildHouseDocs = (roomNames: string[]) => {
      const areas = roomNames.map((name, i) => ({
        id: `room-${i}`,
        name,
        areaType: 'living' as const,
        sheetId: 's1',
        x: (i % 6) * 180,
        y: Math.floor(i / 6) * 200,
        width: 170,
        height: 190,
        poly: null,
      }))
      const points = roomNames.flatMap((_, i) => {
        const x = (i % 6) * 180 + 80
        const y = Math.floor(i / 6) * 200 + 80
        const list = [pt(`sw-${i} switch-2 K${i + 1} ${x} ${y} room-${i}`)]
        if (i === 0) {
          list.push(
            pt(`dl-a downlight L1 ${x + 10} ${y + 10} room-${i}`),
            pt(`dl-b downlight L2 ${x + 20} ${y + 10} room-${i}`),
            pt(`sp-a spotlight L3 ${x + 30} ${y + 10} room-${i}`),
            pt(`st-a light-strip L4 ${x + 40} ${y + 10} room-${i}`),
          )
        } else if (i % 2 === 1) {
          list.push(pt(`dl-${i} downlight L${i + 10} ${x + 12} ${y + 12} room-${i}`))
        }
        return list
      })
      return docs({ areas, points })
    }

    // 1) 8 个房间：触发 compact 单列防裁切布局，客厅排首位且全部房间计数之和等于本页总点位数
    const eightRooms = ['客厅', '主卧', '厨房', '卫生间', '玄关', '儿童房', '餐厅', '阳台']
    const d8 = buildHouseDocs(eightRooms)
    const m8 = buildOwnerDeckModel(d8)
    const sub8 = m8.subsystems.find((s) => s.key === 'switch-lighting')!.sheets[0]!
    expect(sub8.roomGroups).toHaveLength(8)
    expect(sub8.roomGroups[0]!.roomName).toBe('客厅')
    expect(sub8.roomGroups[0]!.count).toBe(5)
    expect(sub8.roomGroups[0]!.summaryLabel).toContain('双开×1')
    expect(sub8.roomGroups[0]!.summaryLabel).toContain('筒灯×2')
    expect(sub8.roomGroups[0]!.summaryLabel).toContain('射灯×1')
    expect(sub8.roomGroups[0]!.summaryLabel).toContain('灯带×1')
    expect(sub8.roomGroups.reduce((sum, g) => sum + g.count, 0)).toBe(sub8.points.length)
    const html8 = renderOwnerDeck(d8)[2]!
    expect(html8).toContain('data-room-layout="compact"')
    expect(html8).toContain('8 个房间 · 16 个设备')
    for (const r of eightRooms) expect(html8).toContain(`data-room-row="${r}"`)

    // 1b) 9 个房间：触发 two-col 双列网格，避免长提示词挤压导致第 9 行溢出
    const nineRooms = [...eightRooms, '书房']
    const d9 = buildHouseDocs(nineRooms)
    const html9 = renderOwnerDeck(d9)[2]!
    expect(html9).toContain('data-room-layout="two-col"')
    expect(html9).toContain('9 个房间 · 17 个设备')
    expect(html9).toContain('data-room-row="书房"')

    // 2) 18 个房间（大平层/独栋极端场景）：自动切换 two-col 双列网格 + 16 格封顶含诚实其余汇总格
    const eighteenRooms = Array.from({ length: 18 }, (_, i) =>
      i === 0 ? '挑空客厅' : `空间${String(i + 1).padStart(2, '0')}`,
    )
    const d18 = buildHouseDocs(eighteenRooms)
    const m18 = buildOwnerDeckModel(d18)
    const sub18 = m18.subsystems.find((s) => s.key === 'switch-lighting')!.sheets[0]!
    expect(sub18.roomGroups).toHaveLength(18)
    expect(sub18.roomGroups.reduce((sum, g) => sum + g.count, 0)).toBe(sub18.points.length)
    const html18 = renderOwnerDeck(d18)[2]!
    expect(html18).toContain('data-room-layout="two-col"')
    expect(html18).toContain('data-room-overflow="true"')
    expect(html18).toContain('其余 3 个房间')
  })

  it('180㎡ 真实示例项目各专图右侧房间分布计数均严格等于本页点位数', () => {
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
        id: 'real-dl',
        name: '易来深防眩筒灯',
        sku: 'YL-DL-REAL',
        deviceType: 'downlight',
        priceYuan: 89,
        unit: '个',
        brand: 'Yeelight',
        imageUrl: '/api/media/file/yl-dl.png',
        hasJdLink: true,
        hasTaobaoUrl: false,
        hasTaobaoTpwd: false,
      },
    ]
    const state = computeDemoProjectState('180', realCatalog, 'mijia')
    const doc = buildDemoProposalDocsDataFromState(state)
    const model = buildOwnerDeckModel(doc)
    for (const section of model.subsystems) {
      for (const sheet of section.sheets) {
        const roomSum = sheet.roomGroups.reduce((sum, g) => sum + g.count, 0)
        expect(roomSum).toBe(sheet.points.length)
      }
    }
    const html = renderOwnerDeck(doc).join('\n')
    expect(html).toContain('href="/api/media/file/mj-sw2.png"')
    expect(html).toContain('href="/api/media/file/yl-dl.png"')
  })
})
