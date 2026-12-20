import { describe, expect, it } from 'vitest'

import {
  buildFloorCallouts,
  computeMonotonicLeaderLines,
  createOverviewProductLookup,
  resolveOverviewPointProduct,
  selectVisibleSideCallouts,
  type BoxRect,
  type OverviewCatalogProductInput,
} from './overview-callouts'
import { sanitizeOverviewProductImageUrl } from './overview-summary'

const PID = '11111111-1111-4111-8111-111111111111'

const CATALOG: OverviewCatalogProductInput[] = [
  {
    id: 'prod-point-sw',
    name: 'Aqara 妙控三键开关 S1',
    shortName: '妙控三键 S1',
    sku: 'AQ-SW-S1',
    deviceType: 'switch-3',
    status: 'active',
    brandName: 'Aqara',
    imageUrl: '/api/media/file/switch-s1.png',
  },
  {
    id: 'prod-quote-sw',
    name: 'Aqara 卡农三键开关 Z1',
    shortName: '卡农三键 Z1',
    sku: 'AQ-SW-Z1',
    deviceType: 'switch-3',
    status: 'active',
    brandName: 'Aqara',
    imageUrl: 'https://fmkj.top/api/media/file/switch-z1.png',
  },
  {
    id: 'prod-default-sw',
    name: '米家标准三键开关',
    shortName: '米家三键',
    sku: 'MJ-SW-3',
    deviceType: 'switch-3',
    status: 'active',
    brandName: '米家',
    imageUrl: '/api/media/file/mj-sw3.png',
  },
  {
    id: 'prod-default-gw',
    name: 'Aqara 方舟中枢 M3',
    shortName: '方舟 M3',
    sku: 'AQ-M3',
    deviceType: 'gateway',
    status: 'active',
    brandName: 'Aqara',
    imageUrl: '/api/media/file/gw-m3.png',
  },
  {
    id: 'prod-evil-img',
    name: '非法外链商品',
    sku: 'EVIL-1',
    deviceType: 'downlight',
    status: 'active',
    brandName: 'Test',
    imageUrl: 'https://evil.example.com/tracker.png',
  },
  {
    id: 'prod-unmatched-radar',
    name: '未选中不应自动兜底的雷达',
    sku: 'RD-01',
    deviceType: 'motion-sensor',
    status: 'active',
    brandName: 'Test',
    imageUrl: '/api/media/file/radar.png',
  },
]

describe('Issue #780 · 三级商品匹配、安全脱敏与外引线零交叉布局算法', () => {
  it('三级商品匹配严格遵循「点位 productId → 主报价单品类 → 项目 defaultProducts」，未选型不盲目兜底随机目录商品', () => {
    const lookup = createOverviewProductLookup({
      catalog: CATALOG,
      primaryQuoteItems: [
        {
          id: 'qi-1',
          product: 'prod-quote-sw',
          deviceType: 'switch-3',
          name: 'Aqara 卡农三键开关 Z1',
          shortName: '卡农三键 Z1',
          sku: 'AQ-SW-Z1',
          price: 299,
          pricePending: false,
        },
        // 无 product 外键的待定价占位行，不应误判为已选型
        {
          id: 'qi-pending',
          deviceType: 'light-strip',
          name: '定制线性灯带',
          price: 0,
          pricePending: true,
        },
      ],
      defaultProducts: {
        'switch-3': 'prod-default-sw',
        gateway: 'prod-default-gw',
      },
      sanitizeImageUrl: (raw) => sanitizeOverviewProductImageUrl(raw, PID),
    })

    // Tier 1：点位自身 productId 胜过报价单与默认型号
    const t1 = resolveOverviewPointProduct(
      { deviceType: 'switch-3', productId: 'prod-point-sw' },
      lookup,
    )
    expect(t1).toEqual({
      id: 'prod-point-sw',
      displayName: '妙控三键 S1',
      model: 'AQ-SW-S1',
      brandName: 'Aqara',
      imageUrl: '/api/media/file/switch-s1.png',
      source: 'point',
    })

    // Tier 2：点位未指定时命中主报价单已选商品（且同源绝对地址被规整为相对路径）
    const t2 = resolveOverviewPointProduct({ deviceType: 'switch-3', productId: null }, lookup)
    expect(t2).toEqual({
      id: 'prod-quote-sw',
      displayName: '卡农三键 Z1',
      model: 'AQ-SW-Z1',
      brandName: 'Aqara',
      imageUrl: '/api/media/file/switch-z1.png',
      source: 'quote',
    })

    // Tier 3：报价单未覆盖品类回落项目 defaultProducts
    const t3 = resolveOverviewPointProduct({ deviceType: 'gateway', productId: null }, lookup)
    expect(t3).toEqual({
      id: 'prod-default-gw',
      displayName: '方舟 M3',
      model: 'AQ-M3',
      brandName: 'Aqara',
      imageUrl: '/api/media/file/gw-m3.png',
      source: 'default',
    })

    // 未选型品类（即使产品库里有在售商品）或空白待定价占位行均诚实返回 null（展示「点位品类 + 待选型」）
    expect(
      resolveOverviewPointProduct({ deviceType: 'motion-sensor', productId: null }, lookup),
    ).toBeNull()
    expect(
      resolveOverviewPointProduct({ deviceType: 'light-strip', productId: null }, lookup),
    ).toBeNull()

    // 脱敏校验：输出对象绝不含 cost / costPrice / price / jdUrl / tbTpwd 等敏感键
    const serialized = JSON.stringify({ t1, t2, t3 })
    for (const forbidden of ['costPrice', '"cost"', '"price"', 'jdUrl', 'tbTpwd']) {
      expect(serialized).not.toContain(forbidden)
    }
  })

  it('sanitizeOverviewProductImageUrl 严格阻断非法外链、协议注入、SVG 注入与跨项目 mcp-floor-* 私图', () => {
    const ownMcp = `/api/media/file/mcp-floor-${PID}-thumb.png`
    const otherMcp = '/api/media/file/mcp-floor-22222222-2222-4222-8222-222222222222-thumb.png'

    expect(sanitizeOverviewProductImageUrl('/api/media/file/prod-a.webp', PID)).toBe(
      '/api/media/file/prod-a.webp',
    )
    expect(sanitizeOverviewProductImageUrl(`https://fmkj.top${ownMcp}`, PID)).toBe(ownMcp)
    expect(sanitizeOverviewProductImageUrl('/brands/orvibo.webp', PID)).toBe('/brands/orvibo.webp')

    for (const bad of [
      otherMcp,
      `https://fmkj.top${otherMcp}`,
      'https://evil.example.com/tracker.png',
      'https://evil.example.com/api/media/file/leak.png',
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      '/api/media/file/%252e%252e%252fsecret.png',
      '/brands/../secret.png',
    ]) {
      expect(sanitizeOverviewProductImageUrl(bad, PID), bad).toBeNull()
    }

    // 带非法外链的商品 imageUrl 被清洗为 null，其余脱敏信息仍安全保留
    const lookup = createOverviewProductLookup({
      catalog: CATALOG,
      sanitizeImageUrl: (raw) => sanitizeOverviewProductImageUrl(raw, PID),
    })
    const res = resolveOverviewPointProduct(
      { deviceType: 'downlight', productId: 'prod-evil-img' },
      lookup,
    )
    expect(res?.imageUrl).toBeNull()
    expect(res?.displayName).toBe('非法外链商品')
  })

  it('高密度点位按商品/品类聚合、左右重心分栏、选最靠外锚点、收起上限 6 张仍保持同侧严格单调零交叉', () => {
    const typesLeft = [
      'downlight',
      'spotlight',
      'switch-1',
      'switch-2',
      'switch-3',
      'socket',
      'motion-sensor',
      'light-strip',
    ]
    const typesRight = [
      'touch-panel',
      'curtain-track',
      'ap-node',
      'gateway',
      'smart-lock',
      'speaker',
      'camera',
    ]

    // 构造 60 个点位（每品类多个实例），故意乱序输入验证单调排序与聚合去重
    const pts: Array<{
      id: string
      deviceType: string
      rx: number
      ry: number
      product: ReturnType<typeof resolveOverviewPointProduct>
    }> = []
    typesLeft.forEach((dt, idx) => {
      for (let k = 0; k < 4; k++) {
        pts.push({
          id: `L-${dt}-${k}`,
          deviceType: dt,
          rx: 0.12 + k * 0.08,
          ry: 0.85 - idx * 0.09,
          product:
            idx < 3
              ? {
                  id: `p-${dt}`,
                  displayName: `商品-${dt}`,
                  model: `M-${idx}`,
                  brandName: 'Aqara',
                  imageUrl: '/api/media/file/ok.png',
                  source: 'quote',
                }
              : null,
        })
      }
    })
    typesRight.forEach((dt, idx) => {
      for (let k = 0; k < 4; k++) {
        pts.push({
          id: `R-${dt}-${k}`,
          deviceType: dt,
          rx: 0.58 + k * 0.1,
          ry: 0.88 - idx * 0.11,
          product:
            idx < 4
              ? {
                  id: `p-${dt}`,
                  displayName: `商品-${dt}`,
                  model: `R-${idx}`,
                  brandName: 'Aqara',
                  imageUrl: '/api/media/file/ok.png',
                  source: 'quote',
                }
              : null,
        })
      }
    })

    const callouts = buildFloorCallouts(pts)
    expect(callouts.left).toHaveLength(typesLeft.length)
    expect(callouts.right).toHaveLength(typesRight.length)
    expect(callouts.totalGroups).toBe(typesLeft.length + typesRight.length)

    // 左栏锚点优先选最靠左的点（rx = 0.12），右栏锚点优先选最靠右的点（rx = 0.88）
    expect(callouts.left.every((c) => c.anchorRx === 0.12 && c.count === 4)).toBe(true)
    expect(callouts.right.every((c) => Math.abs(c.anchorRx - 0.88) < 1e-6 && c.count === 4)).toBe(
      true,
    )

    // 同侧锚点 Y 坐标严格单调非降
    for (let i = 1; i < callouts.left.length; i++) {
      expect(callouts.left[i]!.anchorRy).toBeGreaterThanOrEqual(callouts.left[i - 1]!.anchorRy)
    }
    for (let i = 1; i < callouts.right.length; i++) {
      expect(callouts.right[i]!.anchorRy).toBeGreaterThanOrEqual(callouts.right[i - 1]!.anchorRy)
    }

    // 收起态默认每侧最多 6 组，已匹配商品优先保留且仍按 anchorRy 单调排序
    const leftCollapsed = selectVisibleSideCallouts(callouts.left, false, 6)
    expect(leftCollapsed.visible).toHaveLength(6)
    expect(leftCollapsed.hiddenCount).toBe(2)
    expect(leftCollapsed.visible.filter((c) => c.product !== null)).toHaveLength(3)
    for (let i = 1; i < leftCollapsed.visible.length; i++) {
      expect(leftCollapsed.visible[i]!.anchorRy).toBeGreaterThanOrEqual(
        leftCollapsed.visible[i - 1]!.anchorRy,
      )
    }

    // 数值抽样验证同侧贝塞尔引线在任意 t ∈ [0, 1] 严格不交叉（B_i(t) < B_j(t)）
    const stageRect: BoxRect = { left: 0, top: 0, width: 1080, height: 420 }
    const planRect: BoxRect = { left: 260, top: 20, width: 560, height: 380 }
    const cardRects = new Map<string, BoxRect>()
    leftCollapsed.visible.forEach((item, idx) => {
      cardRects.set(item.key, { left: 0, top: 16 + idx * 64, width: 212, height: 54 })
    })
    const lines = computeMonotonicLeaderLines({
      items: leftCollapsed.visible,
      stageRect,
      planRect,
      cardRects,
    })
    expect(lines).toHaveLength(6)
    const cubicY = (ay: number, cy: number, t: number) =>
      (1 - 3 * t * t + 2 * t * t * t) * ay + (3 * t * t - 2 * t * t * t) * cy
    for (let i = 0; i < lines.length - 1; i++) {
      const a = lines[i]!
      const b = lines[i + 1]!
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95, 1]) {
        expect(cubicY(a.ay, a.cy, t)).toBeLessThan(cubicY(b.ay, b.cy, t))
      }
    }
  })

  it('0 点位或无坐标点位时返回空外引线，不产生空侧栏', () => {
    expect(buildFloorCallouts([])).toEqual({ left: [], right: [], totalGroups: 0 })
    expect(
      buildFloorCallouts([{ id: 'p1', deviceType: 'socket', rx: null, ry: null, product: null }]),
    ).toEqual({ left: [], right: [], totalGroups: 0 })
  })
})
