import { describe, expect, it } from 'vitest'

import {
  computeDemoProjectState,
  resolveDemoOverviewBack,
  sanitizeDemoAssetUrl,
  sanitizeDemoReturnPath,
} from '@/lib/demo-project-overview'
import type { PlannerCatalogItem } from '@/lib/owner-planner'

const SAMPLE_REAL_CATALOG: PlannerCatalogItem[] = [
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
]

describe('demo-project-overview (#801)', () => {
  it('空产品库诚实标记全部设备为待选型且已定价合计为 0（零假价/零假型号）', () => {
    const s110 = computeDemoProjectState('110', [], 'mijia')
    expect(s110.spec.backHref).toBe('/')
    expect(s110.floors).toHaveLength(1)
    expect(s110.floors[0]?.url).toBe('/brand/reference-floorplan-2d.jpg')
    expect(s110.totalRawPoints).toBeGreaterThan(40)
    expect(s110.quote.totalPriceYuan).toBe(0)
    expect(s110.quote.pendingLineCount).toBe(s110.quote.lines.length)
    expect(s110.quote.lines.every((l) => l.pricePending && l.subtotalYuan === null)).toBe(true)

    const s180 = computeDemoProjectState('180', [], 'mijia')
    expect(s180.spec.backHref).toBe('/?demo=villa_garage_180')
    expect(s180.floors).toHaveLength(3)
    expect(s180.floors.map((f) => f.floorTag)).toEqual(['1F', '2F', '3F'])
    expect(s180.quote.totalPriceYuan).toBe(0)
  })

  it('严格匹配开关位数：switch-3 绝不静默回落至 switch-2 / MJ-SW2（#796 / #801）', () => {
    const state = computeDemoProjectState('110', SAMPLE_REAL_CATALOG, 'mijia')
    const sw2 = state.quote.lines.find((l) => l.deviceType === 'switch-2')
    const sw3 = state.quote.lines.find((l) => l.deviceType === 'switch-3')
    expect(sw2?.sku).toBe('MJ-SW2')
    expect(sw2?.pricePending).toBe(false)
    expect(sw3?.pricePending).toBe(true)
    expect(sw3?.sku).toBe('待选型')
    expect(sw3?.productName).toContain('暂无 3 键在售 SKU')
  })

  it('无损类别勾选/取消勾选动态隐藏点位与外引线并同步重算报价，重新勾选即刻恢复', () => {
    const full = computeDemoProjectState('110', SAMPLE_REAL_CATALOG, 'mijia')
    const dlFull = full.quote.lines.find((l) => l.deviceType === 'downlight')!
    expect(full.quote.totalPriceYuan).toBeGreaterThan(dlFull.subtotalYuan!)

    const withoutLighting = computeDemoProjectState(
      '110',
      SAMPLE_REAL_CATALOG,
      'mijia',
      full.presentCategories.filter((k) => k !== 'lighting'),
    )
    expect(withoutLighting.floors[0]!.pointCount).toBeLessThan(full.floors[0]!.pointCount)
    expect(withoutLighting.floors[0]!.callouts.left.every((c) => c.moduleKey !== 'lighting')).toBe(
      true,
    )
    expect(withoutLighting.quote.totalPriceYuan).toBe(
      full.quote.totalPriceYuan - dlFull.subtotalYuan!,
    )

    const restored = computeDemoProjectState(
      '110',
      SAMPLE_REAL_CATALOG,
      'mijia',
      full.presentCategories,
    )
    expect(restored.floors[0]!.pointCount).toBe(full.floors[0]!.pointCount)
    expect(restored.quote.totalPriceYuan).toBe(full.quote.totalPriceYuan)
  })

  it('正价商品（含空 SKU）优先于 0 元商品且支持页内换品覆盖重算，占位 REF-* 仍拒绝（#805）', () => {
    const mixedCatalog: PlannerCatalogItem[] = [
      ...SAMPLE_REAL_CATALOG,
      {
        id: 'p-zero',
        name: '米家零元传感器',
        sku: 'MJ-0',
        deviceType: 'motion-sensor',
        priceYuan: 0,
        unit: '个',
        brand: '米家',
      },
      {
        id: 'p-priced-nosku',
        name: '领普存在传感器',
        sku: '',
        deviceType: 'motion-sensor',
        priceYuan: 199,
        unit: '个',
        brand: '领普',
      },
      {
        id: 'p-alt-dl',
        name: 'Yeelight T4 升级筒灯',
        sku: 'YL-T4',
        deviceType: 'downlight',
        priceYuan: 229,
        unit: '套',
        brand: 'Yeelight',
      },
      {
        id: 'p-fake-ref',
        name: 'REF-FAKE 占位',
        sku: 'REF-FAKE-01',
        deviceType: 'gateway',
        priceYuan: 999,
        unit: '台',
        brand: '测试',
      },
    ]
    const state = computeDemoProjectState('110', mixedCatalog, 'mijia')
    const sensor = state.quote.lines.find((l) => l.deviceType === 'motion-sensor')
    expect(sensor?.pricePending).toBe(false)
    expect(sensor?.productId).toBe('p-priced-nosku')
    expect(sensor?.unitPriceYuan).toBe(199)
    expect(sensor?.sku).toBe('—')

    const gw = state.quote.lines.find((l) => l.deviceType === 'gateway')
    expect(gw?.pricePending).toBe(true)
    expect(gw?.productId).toBeNull()

    // 页内换品 override 立即重算小计与总额
    const dlBefore = state.quote.lines.find((l) => l.deviceType === 'downlight')!
    const swapped = computeDemoProjectState('110', mixedCatalog, 'mijia', undefined, {
      downlight: 'p-alt-dl',
    })
    const dlAfter = swapped.quote.lines.find((l) => l.deviceType === 'downlight')!
    expect(dlAfter.productId).toBe('p-alt-dl')
    expect(swapped.quote.totalPriceYuan - state.quote.totalPriceYuan).toBe(
      dlBefore.quantity * (229 - 129),
    )
  })

  it('严格白名单校验静态资源 URL 与打印页返回路径（阻断跨项目 mcp-floor-* 与开放重定向）', () => {
    expect(sanitizeDemoAssetUrl('/brand/reference-floorplan-2d.jpg')).toBe(
      '/brand/reference-floorplan-2d.jpg',
    )
    expect(sanitizeDemoAssetUrl('/api/media/file/product-a.png')).toBe(
      '/api/media/file/product-a.png',
    )
    expect(sanitizeDemoAssetUrl('/api/media/file/mcp-floor-secret-123.png')).toBeNull()
    expect(sanitizeDemoAssetUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeDemoAssetUrl('https://evil.example.com/a.png')).toBeNull()

    expect(sanitizeDemoReturnPath('/demo/110').href).toBe('/demo/110')
    expect(sanitizeDemoReturnPath('/demo/180').href).toBe('/demo/180')
    expect(sanitizeDemoReturnPath('/home')).toEqual({ href: '/home', label: '返回首页' })
    expect(sanitizeDemoReturnPath('/')).toEqual({ href: '/', label: '返回 3D 演示' })
    expect(sanitizeDemoReturnPath('https://evil.example.com').href).toBe('/')
    expect(sanitizeDemoReturnPath('/projects/secret').href).toBe('/')

    expect(resolveDemoOverviewBack('110', '/home')).toEqual({ href: '/home', label: '返回首页' })
    expect(resolveDemoOverviewBack('180', '/home')).toEqual({ href: '/home', label: '返回首页' })
    expect(resolveDemoOverviewBack('180', '/')).toEqual({
      href: '/?demo=villa_garage_180',
      label: '返回 180㎡ 独栋 3D',
    })
    expect(resolveDemoOverviewBack('110', undefined)).toEqual({
      href: '/',
      label: '返回 110㎡ 首页',
    })
  })
})
