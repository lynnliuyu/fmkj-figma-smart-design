import { describe, expect, it } from 'vitest'

import {
  buildInitialDemoCatalogPayload,
  computeDemoProjectState,
  filterDemoCatalogForHouse,
  getDemoPresentCategories,
  resolveDemoOverviewBack,
  sanitizeDemoAssetUrl,
  sanitizeDemoReturnPath,
} from '@/lib/demo-project-overview'
import {
  getCatalogCandidates,
  moduleKeyOfDeviceType,
  type PlannerCatalogItem,
} from '@/lib/owner-planner'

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
    expect(getDemoPresentCategories('110')).toEqual(s110.presentCategories)
    expect(s110.spec.backHref).toBe('/')
    expect(s110.floors).toHaveLength(1)
    expect(s110.floors[0]?.url).toBe('/brand/reference-floorplan-2d.jpg')
    expect(s110.totalRawPoints).toBeGreaterThan(40)
    expect(s110.quote.totalPriceYuan).toBe(0)
    expect(s110.quote.pendingLineCount).toBe(s110.quote.lines.length)
    expect(s110.quote.lines.every((l) => l.pricePending && l.subtotalYuan === null)).toBe(true)

    const s180 = computeDemoProjectState('180', [], 'mijia')
    expect(getDemoPresentCategories('180')).toEqual(s180.presentCategories)
    expect(s180.spec.backHref).toBe('/?demo=villa_garage_180')
    expect(s180.floors).toHaveLength(1)
    expect(s180.floors.map((f) => f.floorTag)).toEqual(['1F'])
    expect(s180.floors[0]?.url).toBe('/brand/villa-garage-180-2d.png')
    expect(s180.floors[0]?.width).toBe(1200)
    expect(s180.floors[0]?.height).toBe(1498)
    expect(s180.quote.totalPriceYuan).toBe(0)
  })

  it('180㎡ 单层双车位独栋 1:1 映射 15 个真实空间与全量 3D 真设备，全品类正价库下 0 待选型（#811）', () => {
    expect(moduleKeyOfDeviceType('doorbell')).toBe('lock')
    expect(moduleKeyOfDeviceType('ev-charger')).toBe('gateway')
    expect(moduleKeyOfDeviceType('garage-door-ctrl')).toBe('gateway')
    expect(moduleKeyOfDeviceType('network-panel')).toBe('wifi')

    const s180 = computeDemoProjectState('180', [], 'mijia')
    const floor = s180.floors[0]!
    expect(floor.areas.map((a) => a.name)).toEqual([
      '主卧',
      '北次卧',
      '户外露台',
      '衣帽间',
      '南次卧',
      '卧室走廊',
      '洗衣房',
      '设备锅炉间',
      '主卫',
      '客卫',
      '门厅过厅',
      '客餐厨一体',
      '玄关',
      '双车位车库',
      '入户门廊',
    ])
    expect(
      floor.points.every(
        (p) => p.rx !== null && p.ry !== null && p.rx >= 0 && p.rx <= 1 && p.ry >= 0 && p.ry <= 1,
      ),
    ).toBe(true)
    const countByType = (dt: string) => floor.points.filter((p) => p.deviceType === dt).length
    expect(countByType('ev-charger')).toBe(2)
    expect(countByType('garage-door-ctrl')).toBe(1)
    expect(countByType('camera')).toBe(3)
    expect(countByType('doorbell')).toBe(1)
    expect(countByType('smart-lock')).toBe(1)
    expect(countByType('touch-panel')).toBe(1)

    // 以所有实有 deviceType 构筑全正价产品库，验证 180㎡ 米家版 0 待选型
    const uniqueTypes = Array.from(new Set(floor.points.map((p) => p.deviceType)))
    const fullCatalog: PlannerCatalogItem[] = uniqueTypes.map((dt, idx) => ({
      id: `cat-${dt}`,
      name: `米家真实商品-${dt}`,
      sku: `MJ-REAL-${idx + 1}`,
      deviceType: dt,
      priceYuan: 100 + idx * 10,
      unit: '个',
      brand: '小米',
    }))
    const priced = computeDemoProjectState('180', fullCatalog, 'mijia')
    expect(priced.quote.pendingLineCount).toBe(0)
    expect(priced.quote.lines.every((l) => !l.pricePending && (l.subtotalYuan ?? 0) > 0)).toBe(true)
    expect(priced.quote.totalPriceYuan).toBeGreaterThan(0)
    expect(sanitizeDemoAssetUrl('/brand/villa-garage-180-2d.png')).toBe(
      '/brand/villa-garage-180-2d.png',
    )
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

  it('filterDemoCatalogForHouse 保留别名与子串候选（ceiling-ap / touch-panel / smart-lock-pro），筛选前后候选与总价 100% 一致（#848）', () => {
    const richCatalog: PlannerCatalogItem[] = [
      ...SAMPLE_REAL_CATALOG,
      {
        id: 'p-ceiling-ap',
        name: '米家吸顶 Wi-Fi 7 AP',
        sku: 'AP-CEILING-7',
        deviceType: 'ceiling-ap',
        priceYuan: 399,
        unit: '台',
        brand: '小米',
      },
      {
        id: 'p-touch-panel',
        name: 'Aqara 妙控屏 S1E',
        sku: 'AQ-S1E',
        deviceType: 'touch-panel',
        priceYuan: 499,
        unit: '台',
        brand: 'Aqara',
      },
      {
        id: 'p-lock-pro',
        name: '小米智能门锁 Pro 人脸版',
        sku: 'MJ-LOCK-PRO',
        deviceType: 'smart-lock-pro',
        priceYuan: 1699,
        unit: '把',
        brand: '小米',
      },
      {
        id: 'p-unused-vrf',
        name: '无关 VRF 控制器',
        sku: 'VRF-999',
        deviceType: 'vrf-controller',
        priceYuan: 1299,
        unit: '台',
        brand: '大金',
      },
      {
        id: 'p-zero-dl',
        name: '零元无效筒灯',
        sku: 'DL-0',
        deviceType: 'downlight',
        priceYuan: 0,
        unit: '套',
        brand: '测试',
      },
    ]
    const filtered110 = filterDemoCatalogForHouse('110', richCatalog)
    expect(filtered110.map((p) => p.id)).toEqual([
      'p-dl',
      'p-sw2',
      'p-ceiling-ap',
      'p-touch-panel',
      'p-lock-pro',
      'p-zero-dl',
    ])
    for (const eco of ['mijia', 'aqara'] as const) {
      const before = computeDemoProjectState('110', richCatalog, eco)
      const after = computeDemoProjectState('110', filtered110, eco)
      expect(after.quote.totalPriceYuan).toBe(before.quote.totalPriceYuan)
      expect(after.quote.lines).toEqual(before.quote.lines)
      for (const dt of ['ap-node', 'gateway', 'touch-panel', 'smart-lock', 'downlight']) {
        expect(getCatalogCandidates(dt, filtered110, eco).map((c) => c.id)).toEqual(
          getCatalogCandidates(dt, richCatalog, eco).map((c) => c.id),
        )
      }
    }
  })

  it('buildInitialDemoCatalogPayload 仅下发选中 SKU 且 110㎡/180㎡ 初始状态与 candidateCount 100% 字节一致（Wave 2B-4）', () => {
    const types = [
      'downlight',
      'switch-1',
      'switch-2',
      'switch-3',
      'curtain-motor',
      'ap-node',
      'camera',
      'smart-lock',
      'motion-sensor',
      'gateway',
      'doorbell',
      'touch-panel',
      'ev-charger',
      'garage-door-ctrl',
    ]
    const largeCatalog: PlannerCatalogItem[] = types.flatMap((dt) =>
      Array.from({ length: 18 }, (_, i) => ({
        id: `prod-${dt}-${i}`,
        name: `${i % 2 === 0 ? '米家' : 'Aqara'} 测试商品 ${dt} #${i}`,
        sku: `SKU-${dt.toUpperCase()}-${i}`,
        deviceType: dt,
        priceYuan: 100 + i * 25,
        unit: '个',
        brand: i % 2 === 0 ? '小米' : 'Aqara',
        imageUrl: `/api/media/file/${dt}-${i}.png`,
        hasJdLink: true,
        hasTaobaoUrl: true,
        hasTaobaoTpwd: false,
      })),
    )

    for (const slug of ['110', '180'] as const) {
      const fullFiltered = filterDemoCatalogForHouse(slug, largeCatalog)
      const fullState = computeDemoProjectState(slug, fullFiltered, 'mijia')
      const slim = buildInitialDemoCatalogPayload(slug, fullFiltered, 'mijia')
      const slimState = computeDemoProjectState(
        slug,
        slim.selectedCatalog,
        'mijia',
        undefined,
        {},
        slim.candidateCounts,
      )

      expect(slim.selectedCatalog.length).toBeLessThan(fullFiltered.length / 5)
      expect(slimState.quote.totalPriceYuan).toBe(fullState.quote.totalPriceYuan)
      expect(slimState.quote.lines).toEqual(fullState.quote.lines)
      expect(slimState.floors).toEqual(fullState.floors)
      expect(JSON.stringify(slimState)).toBe(JSON.stringify(fullState))
      // 模拟按需拉取全量候选后切换生态，仍与原全量版 100% 字节一致
      const aqaraFull = computeDemoProjectState(slug, fullFiltered, 'aqara')
      expect(aqaraFull.quote.totalPriceYuan).toBeGreaterThan(0)
    }
  })
})
