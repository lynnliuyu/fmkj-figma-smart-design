import { describe, expect, it } from 'vitest'

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { autoGenerateSheetPoints, createArea, createSheet } from '@/board/packs/smart-home/ops'
import type { CatalogProduct } from '@/lib/cached-data'
import {
  buildExpressQuoteDraft,
  computeExpressCreditEstimate,
  EXPRESS_SUBSYSTEMS,
  expressSubsystemForDeviceType,
  extractExpressFloorplanSummary,
  getDefaultSubsystems,
  isDeviceTypeInExpressSubsystems,
  normalizeExpressSubsystems,
  resolveExpressPlanConfig,
  serializeExpressQuoteView,
} from '@/lib/express-plan'
import { compactScene } from '@/lib/point-scene'
import { TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'

function makeProduct(
  id: string,
  deviceType: string,
  opts: Partial<CatalogProduct> & Record<string, unknown> = {},
): CatalogProduct {
  return {
    id,
    name: `测试产品 ${id}`,
    shortName: `短名 ${id}`,
    sku: `SKU-${id}`,
    price: 199,
    marketPrice: null,
    priceCheckedAt: null,
    unit: '个',
    stock: 100,
    description: null,
    platforms: ['米家', '通用'],
    status: 'active',
    deviceType,
    jdPriceSyncedAt: null,
    hasJdLink: false,
    tags: [],
    updatedAt: '2026-12-07T00:00:00.000Z',
    brand: { id: 'b1', name: 'Aqara', slug: 'aqara', logo: null },
    category: { id: 'c1', name: '智能设备', slug: 'smart' },
    image: null,
    ...opts,
  }
}

describe('express-plan presets, subsystems, need-flow bridge & dual-role quotes', () => {
  it('getDefaultSubsystems 区分全智能与轻智能预设，且支持自由勾选覆盖', () => {
    expect(getDefaultSubsystems('full')).toEqual([...EXPRESS_SUBSYSTEMS])
    expect(getDefaultSubsystems('light')).toEqual([
      'wifi',
      'switch',
      'lighting',
      'sensor',
      'lock',
      'gateway',
    ])
    expect(getDefaultSubsystems('light')).not.toContain('vrf')
    expect(getDefaultSubsystems('light')).not.toContain('curtain')

    expect(normalizeExpressSubsystems(['curtain', 'wifi', 'curtain', 'invalid'], 'light')).toEqual([
      'wifi',
      'curtain',
    ])
    expect(normalizeExpressSubsystems(undefined, 'full')).toEqual([...EXPRESS_SUBSYSTEMS])
  })

  it('子系统勾选严格过滤 autoGenerateSheetPoints 生成的点位类型，且无手画房间时不伪造假 7 房', () => {
    const base = createSheet({ objects: [] }, { name: '一层平面图', fileId: 'sh-1' })
    const lightOnlySubs = normalizeExpressSubsystems(['wifi', 'switch', 'gateway'], 'light')
    // 无房间区域时禁止伪造假 7 房模板
    const emptyRes = autoGenerateSheetPoints(base.doc, {
      sheetId: base.obj.sheetId,
      includeLighting: false,
      filterDeviceType: (dt) => isDeviceTypeInExpressSubsystems(dt, lightOnlySubs),
    })
    expect(emptyRes.addedAreas).toBe(0)
    expect(emptyRes.addedPoints).toBe(0)

    // 在已有真实房间区域上按子系统过滤布点
    let docWithRooms = createArea(base.doc, { x: 80, y: 80, w: 460, h: 360 }, 'living', '客厅').doc
    docWithRooms = createArea(
      docWithRooms,
      { x: 560, y: 80, w: 360, h: 360 },
      'bedroom',
      '主卧',
    ).doc
    const res = autoGenerateSheetPoints(docWithRooms, {
      sheetId: base.obj.sheetId,
      includeLighting: false,
      filterDeviceType: (dt) => isDeviceTypeInExpressSubsystems(dt, lightOnlySubs),
    })

    expect(res.addedPoints).toBeGreaterThan(0)
    const scene = compactScene(encodeDoc(res.doc), {
      'sh-1': { id: 'sh-1', dataURL: '/api/media/file/std.png', mimeType: 'image/png' },
    })
    const summary = extractExpressFloorplanSummary(scene)
    expect(summary.countsBySubsystem.wifi).toBeGreaterThan(0)
    expect(summary.countsBySubsystem.switch).toBeGreaterThan(0)
    expect(summary.countsBySubsystem.gateway).toBeGreaterThan(0)
    expect(summary.countsBySubsystem.lighting).toBe(0)
    expect(summary.countsBySubsystem.vrf).toBe(0)
    expect(summary.countsBySubsystem.curtain).toBe(0)
    expect(summary.countsBySubsystem.sensor).toBe(0)
    expect(summary.countsBySubsystem.lock).toBe(0)

    expect(expressSubsystemForDeviceType('ceiling-ap')).toBe('wifi')
    expect(expressSubsystemForDeviceType('vrf-controller')).toBe('vrf')
  })

  it('复用 need-flow / need-defaults 推导业主生态平台、子系统与需求摘要，计费按选项 A', () => {
    const resolved = resolveExpressPlanConfig({
      role: 'owner',
      needAnswers: {
        house: { type: 'duplex', bedrooms: 4, livingRooms: 2, area: 180, stage: 'mep' },
        lighting: { design: 'none' },
        level: { tier: 'full' },
        security: { camera: 'door', sensors: ['water', 'smoke'] },
        scenes: ['curtain', 'hvac'],
        ecosystem: { primary: 'aqara' },
      },
      include3d: false,
    })

    expect(resolved.role).toBe('owner')
    expect(resolved.preset).toBe('full')
    expect(resolved.platform).toBe('Aqara Home')
    expect(resolved.subsystems).toContain('curtain')
    expect(resolved.subsystems).toContain('vrf')
    expect(resolved.subsystems).toContain('sensor')
    expect(resolved.subsystems).toContain('lighting')
    expect(resolved.needSummary).toContain('复式')
    expect(resolved.needSummary).toContain('Aqara Home')

    const est2d = computeExpressCreditEstimate({
      include3d: false,
      standardizeCost: 2,
      twin3dGenerateCost: TWIN_3D_GENERATE_DEFAULT_COST,
    })
    expect(est2d).toEqual({
      standardizeCost: 2,
      aiPlanQuoteCost: 0,
      twin3dCost: 0,
      totalCost: 2,
    })

    const est3d = computeExpressCreditEstimate({
      include3d: true,
      standardizeCost: 2,
      twin3dGenerateCost: TWIN_3D_GENERATE_DEFAULT_COST,
    })
    expect(est3d.totalCost).toBe(2 + TWIN_3D_GENERATE_DEFAULT_COST)
  })

  it('双身份报价严格区分：业主含公开参考价 + hasJdLink=/go/p/[id] 且零敏感字段泄露；集成商单价留空为 null 且不带购物跳转', () => {
    const base = createSheet({ objects: [] }, { name: '一层平面图', fileId: 'sh-1' })
    let docWithRooms = createArea(base.doc, { x: 80, y: 80, w: 500, h: 400 }, 'living', '客厅').doc
    docWithRooms = createArea(
      docWithRooms,
      { x: 600, y: 80, w: 380, h: 400 },
      'bedroom',
      '主卧',
    ).doc
    const gen = autoGenerateSheetPoints(docWithRooms, {
      sheetId: base.obj.sheetId,
      includeLighting: false,
      filterDeviceType: (dt) => isDeviceTypeInExpressSubsystems(dt, ['switch', 'gateway', 'wifi']),
    })
    const scene = compactScene(encodeDoc(gen.doc), {
      'sh-1': { id: 'sh-1', dataURL: '/api/media/file/std.png', mimeType: 'image/png' },
    })

    // 刻意在测试对象混入私有字段 jdSkuId / jdUrl / jdAffiliateUrl / cost 验证序列化白名单过滤
    const catalog = [
      makeProduct('prod-sw', 'switch-2', {
        price: 299,
        marketPrice: 249,
        hasJdLink: true,
        jdSkuId: '100012345678',
        jdUrl: 'https://item.jd.com/100012345678.html',
        jdAffiliateUrl: 'https://u.jd.com/secret-rebate',
        cost: 88,
      }),
      makeProduct('prod-gw', 'gateway', { price: 399, marketPrice: null, hasJdLink: false }),
      makeProduct('prod-ap', 'ap-node', { price: 599, marketPrice: 549, hasJdLink: true }),
    ]
    const catalogById = new Map(catalog.map((p) => [p.id, p]))

    // 1. 业主报价
    const ownerBuilt = buildExpressQuoteDraft({
      role: 'owner',
      projectName: '汤臣一品',
      pointMap: scene,
      catalog,
      selectionTier: 'standard',
    })
    const ownerView = serializeExpressQuoteView({
      role: 'owner',
      quote: {
        id: 'q-owner',
        title: ownerBuilt.draft.title,
        status: 'draft',
        notes: ownerBuilt.draft.notes,
        items: ownerBuilt.draft.items.map((item, i) => ({ ...item, id: `row-${i}` })),
      },
      catalogById,
      pendingSelectionCount: ownerBuilt.draft.pendingSelectionCount,
    })

    expect(ownerView.role).toBe('owner')
    expect(ownerView.pricingStatus).toBe('priced')
    expect(typeof ownerView.total).toBe('number')
    expect(ownerView.total!).toBeGreaterThan(0)
    const swOwnerRow = ownerView.items.find((i) => i.productId === 'prod-sw')!
    expect(swOwnerRow.unitPrice).toBe(249)
    expect(swOwnerRow.hasJdLink).toBe(true)
    expect(swOwnerRow.jdRedirectPath).toBe('/go/p/prod-sw')
    const gwOwnerRow = ownerView.items.find((i) => i.productId === 'prod-gw')!
    expect(gwOwnerRow.unitPrice).toBe(399)
    expect(gwOwnerRow.hasJdLink).toBe(false)
    expect(gwOwnerRow.jdRedirectPath).toBeNull()

    const serializedOwner = JSON.stringify(ownerView)
    expect(serializedOwner).not.toContain('jdSkuId')
    expect(serializedOwner).not.toContain('jdUrl')
    expect(serializedOwner).not.toContain('jdAffiliateUrl')
    expect(serializedOwner).not.toContain('"cost"')
    expect(serializedOwner).not.toContain('u.jd.com')
    expect(serializedOwner).not.toContain('item.jd.com')
    expect(serializedOwner).not.toContain('100012345678')

    // 2. 集成商报价
    const intBuilt = buildExpressQuoteDraft({
      role: 'integrator',
      projectName: '汤臣一品',
      pointMap: scene,
      catalog,
      selectionTier: 'economy',
    })
    expect(intBuilt.draft.items.every((i) => i.price === 0)).toBe(true)

    const intView = serializeExpressQuoteView({
      role: 'integrator',
      quote: {
        id: 'q-int',
        title: intBuilt.draft.title,
        status: 'draft',
        notes: intBuilt.draft.notes,
        items: intBuilt.draft.items.map((item, i) => ({ ...item, id: `int-row-${i}` })),
      },
      catalogById,
      pendingSelectionCount: intBuilt.draft.pendingSelectionCount,
    })

    expect(intView.role).toBe('integrator')
    expect(intView.pricingStatus).toBe('unpriced')
    expect(intView.total).toBeNull()
    expect(intView.productTotal).toBeNull()
    expect(intView.totalLabel).toBe('待定价')
    for (const item of intView.items) {
      expect(item.unitPrice).toBeNull()
      expect(item.subtotal).toBeNull()
      expect(item.priceLabel).toBe('待定价')
      expect(item.hasJdLink).toBe(false)
      expect(item.jdRedirectPath).toBeNull()
    }
    const serializedInt = JSON.stringify(intView)
    expect(serializedInt).not.toContain('/go/p/')
    expect(serializedInt).not.toContain('jdSkuId')
    expect(serializedInt).not.toContain('jdUrl')
    expect(serializedInt).not.toContain('jdAffiliateUrl')
    expect(serializedInt).not.toContain('"cost"')
  })
})
