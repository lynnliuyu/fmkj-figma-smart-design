import { describe, expect, it } from 'vitest'

import { DEVICE_TYPES } from '@/lib/device-types'
import { countScenePoints } from '@/lib/point-count'
import { EEVEE_DEVICE_TYPE_VALUES } from '../../twin-3d/src/eevee/deviceSpec'
import { isPointData, summarizePoints, type PointCustomData } from '@/lib/point-map-items'
import { normalizeScene } from '@/lib/point-scene'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'
import { buildBoardSceneFixture, rectPoly } from '@/test-utils/twin3d-fixtures'

import {
  buildEeveeProjectTwinPayload,
  buildTwin3dIframeSrc,
  hasForbiddenShellCommerceData,
  isTrustedTwinMessageEvent,
  isValidTwin3dShell,
  normalizeTwin3dShell,
  resolveTwin3dExpectedOrigin,
  type Twin3dCatalogProduct,
} from './twin3d-payload'

const makeSampleScene = () =>
  buildBoardSceneFixture({
    mmPerUnit: 10,
    areas: [{ x: 100, y: 100, w: 600, h: 420, type: 'living', name: '客厅' }],
    points: [
      { symbolId: 'switch-2', x: 260, y: 220, data: { productId: 'prod-sw-1' } },
      { symbolId: 'ceiling-light', x: 420, y: 310 },
    ],
  })

const SAMPLE_PRODUCTS: (Twin3dCatalogProduct & { cost?: number })[] = [
  {
    id: 'prod-sw-1',
    name: 'Aqara 零火双键开关 H1',
    deviceType: 'switch-2',
    status: 'active',
    price: 299,
    cost: 155,
    brand: { name: 'Aqara' },
  },
  {
    id: 'prod-light-1',
    name: 'Yeelight 纤玉智能吸顶灯',
    deviceType: 'ceiling-light',
    status: 'active',
    price: 699,
    cost: 410,
    brand: { name: 'Yeelight' },
  },
]

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'cost',
  'costPrice',
  'customerPhone',
  'notes',
  'shareConfig',
  'passwordHash',
  'token',
  'entityBindings',
])

function assertNoSensitivePayloadData(
  value: unknown,
  opts: { forbiddenNumbers?: number[]; forbiddenStrings?: string[] } = {},
): void {
  const keys = new Set<string>()
  const numbers = new Set<number>()
  const strings: string[] = []

  const visit = (node: unknown): void => {
    if (node == null) return
    if (typeof node === 'number') {
      numbers.add(node)
      return
    }
    if (typeof node === 'string') {
      strings.push(node)
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item)
      return
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        keys.add(k)
        visit(v)
      }
    }
  }

  visit(JSON.parse(JSON.stringify(value)))

  for (const forbiddenKey of FORBIDDEN_PAYLOAD_KEYS) {
    expect(keys.has(forbiddenKey)).toBe(false)
  }
  for (const num of opts.forbiddenNumbers ?? []) {
    expect(numbers.has(num)).toBe(false)
  }
  const combinedStrings = strings.join('\n')
  for (const text of opts.forbiddenStrings ?? []) {
    expect(combinedStrings).not.toContain(text)
  }
}

describe('twin3d-payload（SSOT 投影、白模边界、origin 与分享脱敏）', () => {
  it('正常将 Projects.pointMap + Products + Projects.twin3d 合并投影为 EeveeProjectTwinPayload', () => {
    const pointMap = makeSampleScene()
    const shell = createDemoTwin3dShell()
    const payload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-1',
        name: '【示例】湖山赋',
        community: '湖山赋',
        platform: '米家',
        pointMap,
        defaultProducts: { 'ceiling-light': 'prod-light-1' },
        twin3d: {
          ...shell,
          entityBindings: { light_living: 'light.living_main' },
        },
      },
      products: SAMPLE_PRODUCTS,
      redactForShare: false,
    })

    expect(payload).not.toBeNull()
    expect(payload?.projectId).toBe('proj-1')
    expect(payload?.projectName).toBe('湖山赋')
    expect(payload?.community).toBe('湖山赋')
    expect(payload?.platform).toBe('米家')
    expect(payload?.sheet?.imageUrl).toBe('/api/media/file/demo-floor-plan.png')
    expect(payload?.sheet?.mmPerUnit).toBe(10)
    expect(payload?.areas?.length).toBe(1)
    expect(payload?.areas?.[0]?.name).toBe('客厅')
    expect(payload?.points?.length).toBe(2)

    const sw = payload?.points?.find((p) => p.deviceType === 'switch-2')
    expect(sw?.productId).toBe('prod-sw-1')
    expect(sw?.productName).toBe('Aqara 零火双键开关 H1')
    expect(sw?.brandName).toBe('Aqara')
    expect(sw?.unitPrice).toBe(299)
    expect((sw as Record<string, unknown>)?.costPrice).toBeUndefined()
    expect((sw as Record<string, unknown>)?.cost).toBeUndefined()

    const light = payload?.points?.find((p) => p.deviceType === 'ceiling-light')
    expect(light?.productId).toBe('prod-light-1')
    expect(light?.productName).toBe('Yeelight 纤玉智能吸顶灯')
    expect(light?.unitPrice).toBe(699)
    expect(payload?.shell.entityBindings).toEqual({ light_living: 'light.living_main' })
  })

  it('分享脱敏模式下剥离 entityBindings，且不泄露任何成本价、手机号或内部备注', () => {
    const pointMap = makeSampleScene()
    const shell = createDemoTwin3dShell()
    const payload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-share-1',
        name: '万科城 3-1201',
        community: '万科城',
        platform: 'Aqara Home',
        pointMap,
        twin3d: {
          ...shell,
          entityBindings: { switch_1: 'switch.internal_secret' },
        },
        // 模拟多余敏感字段混入（TypeScript 之外的脏对象字段）
        customerPhone: '13800138000',
        notes: '底价 55 折，内部报价注记',
        shareConfig: { enabled: true, token: 'secret-token-value', passwordHash: 'abc' },
      } as never,
      products: SAMPLE_PRODUCTS,
      redactForShare: true,
    })

    expect(payload).not.toBeNull()
    expect(payload?.shell.entityBindings).toBeUndefined()

    assertNoSensitivePayloadData(payload, {
      forbiddenNumbers: [155, 410],
      forbiddenStrings: [
        '13800138000',
        '底价 55 折',
        'secret-token-value',
        'switch.internal_secret',
      ],
    })
  })

  it('Projects.twin3d === null 或损坏时安全容错为 null，不报错', () => {
    const pointMap = makeSampleScene()
    expect(normalizeTwin3dShell(null)).toBeNull()
    expect(normalizeTwin3dShell(undefined)).toBeNull()
    expect(normalizeTwin3dShell({ walls: [] })).toBeNull()
    expect(
      buildEeveeProjectTwinPayload({
        project: { id: 'p2', name: '老项目', pointMap, twin3d: null },
        products: SAMPLE_PRODUCTS,
      }),
    ).toBeNull()
  })

  it('拒绝任何尝试把 SKU / 价格 / 成本 / 点位写进 Projects.twin3d 的载荷', () => {
    const base = createDemoTwin3dShell()
    const dirtyFurniture = {
      ...base,
      furniture: [
        ...(base.furniture ?? []),
        {
          id: 'bad-item',
          assetId: 'sofa_3seat',
          placement: { mode: 'world', position: [1000, 1000] },
          productId: 'prod-sw-1',
          unitPrice: 9999,
        },
      ],
    }
    expect(hasForbiddenShellCommerceData(dirtyFurniture)).toBe(true)
    expect(isValidTwin3dShell(dirtyFurniture)).toBe(false)
    expect(normalizeTwin3dShell(dirtyFurniture)).toBeNull()

    const dirtyTop = { ...base, points: [{ id: 'fake-pt' }], costPrice: 123 }
    expect(hasForbiddenShellCommerceData(dirtyTop)).toBe(true)
    expect(isValidTwin3dShell(dirtyTop)).toBe(false)

    // 防御纵深：即使不依赖 normalize 剥离，也直接拦截顶层及家具条目中的 mep / circuit 弱电回路字段
    for (const dirtyKey of ['mep', 'circuit'] as const) {
      const topDirty = { ...base, [dirtyKey]: [{ id: 'x1' }] }
      expect(hasForbiddenShellCommerceData(topDirty), `top ${dirtyKey}`).toBe(true)
      expect(isValidTwin3dShell(topDirty), `top valid ${dirtyKey}`).toBe(false)
      expect(normalizeTwin3dShell(topDirty), `top normalize ${dirtyKey}`).toBeNull()

      const furnDirty = {
        ...base,
        furniture: [
          ...(base.furniture ?? []),
          {
            id: `bad-${dirtyKey}`,
            assetId: 'sofa_3seat',
            placement: { mode: 'world', position: [1000, 1000] },
            [dirtyKey]: 'L1',
          },
        ],
      }
      expect(hasForbiddenShellCommerceData(furnDirty), `furniture ${dirtyKey}`).toBe(true)
      expect(isValidTwin3dShell(furnDirty), `furniture valid ${dirtyKey}`).toBe(false)
      expect(normalizeTwin3dShell(furnDirty), `furniture normalize ${dirtyKey}`).toBeNull()
    }
  })

  it('向 Projects.twin3d 增删纯白模家具，对 pointMap 点位数量与报价台计价结果 0 影响', () => {
    const pointMap = makeSampleScene()
    const byId = new Map(SAMPLE_PRODUCTS.map((p) => [p.id, p]))
    const defaults = { 'ceiling-light': 'prod-light-1' }

    const computeQuoteTotal = () => {
      const normalized = normalizeScene(pointMap)
      const cds = normalized.elements
        .map((e) => e.customData as PointCustomData | undefined)
        .filter((cd): cd is PointCustomData => Boolean(cd && isPointData(cd)))
      const summary = summarizePoints(cds, byId, defaults)
      let total = 0
      for (const [prodId, info] of summary.products.entries()) {
        const prod = byId.get(prodId)
        total += (prod?.price ?? 0) * info.count
      }
      return { pointCount: countScenePoints(pointMap), total }
    }

    const before = computeQuoteTotal()
    const expandedShell = createDemoTwin3dShell()
    expandedShell.furniture?.push({
      id: 'extra_white_table',
      assetId: 'dining_table',
      label: '新增纯白模大茶台',
      roomId: 'living_dining',
      placement: { mode: 'world', position: [2000, 3000], rotationDeg: 0 },
    })

    const payloadWithExtra = buildEeveeProjectTwinPayload({
      project: {
        id: 'p-ssot',
        name: 'SSOT 校验',
        pointMap,
        defaultProducts: defaults,
        twin3d: expandedShell,
      },
      products: SAMPLE_PRODUCTS,
    })

    const after = computeQuoteTotal()
    expect(after).toEqual(before)
    expect(after.pointCount).toBe(2)
    expect(after.total).toBe(299 + 699)
    expect(payloadWithExtra?.points?.length).toBe(2)
  })

  it('严格校验 iframe URL 构造与 postMessage 来源 origin', () => {
    const designSrc = buildTwin3dIframeSrc({
      mode: 'design',
      hostOrigin: 'https://eevee.example.com',
    })
    expect(designSrc).toBe(
      '/twin-3d/index.html?embed=design&origin=https%3A%2F%2Feevee.example.com',
    )
    expect(designSrc).not.toContain('hud=frameless')
    expect(resolveTwin3dExpectedOrigin(designSrc, 'https://eevee.example.com')).toBe(
      'https://eevee.example.com',
    )

    const framelessDesignSrc = buildTwin3dIframeSrc({
      mode: 'design',
      hud: 'frameless',
      theme: 'night',
      intro: false,
      hostOrigin: 'https://eevee.example.com',
    })
    expect(framelessDesignSrc).toContain('embed=design')
    expect(framelessDesignSrc).toContain('hud=frameless')
    expect(framelessDesignSrc).toContain('theme=night')
    expect(framelessDesignSrc).toContain('intro=0')

    const shareSrc = buildTwin3dIframeSrc({
      mode: 'share',
      hostOrigin: 'http://127.0.0.1:30599',
      title: '湖山赋别墅',
    })
    expect(shareSrc).toContain('/twin-3d/index.html?')
    expect(shareSrc).toContain('embed=share')
    expect(shareSrc).toContain('share=1')
    expect(shareSrc).toContain('perm=sandbox')
    expect(shareSrc).toContain('title=%E6%B9%96%E5%B1%B1%E8%B5%8B%E5%88%AB%E5%A2%85')

    const shareReadonlySrc = buildTwin3dIframeSrc({
      mode: 'share',
      hostOrigin: 'http://127.0.0.1:30599',
      title: '湖山赋别墅',
      readonly: true,
    })
    expect(shareReadonlySrc).toContain('share=1')
    expect(shareReadonlySrc).toContain('perm=view')
    expect(shareReadonlySrc).toContain('readonly=1')

    const iframeWin = { tag: 'iframe' }
    const otherWin = { tag: 'other' }
    expect(
      isTrustedTwinMessageEvent(
        { origin: 'https://eevee.example.com', source: iframeWin },
        'https://eevee.example.com',
        iframeWin,
      ),
    ).toBe(true)
    expect(
      isTrustedTwinMessageEvent(
        { origin: 'https://evil.attacker.com', source: iframeWin },
        'https://eevee.example.com',
        iframeWin,
      ),
    ).toBe(false)
    expect(
      isTrustedTwinMessageEvent(
        { origin: 'null', source: iframeWin },
        'https://eevee.example.com',
        iframeWin,
      ),
    ).toBe(false)
    expect(
      isTrustedTwinMessageEvent(
        { origin: 'https://eevee.example.com', source: otherWin },
        'https://eevee.example.com',
        iframeWin,
      ),
    ).toBe(false)
  })

  it('3D 设备字典完整覆盖已接入的宿主类型，并允许独立发布车家设备', () => {
    const eeveeValues = DEVICE_TYPES.map((t) => t.value).sort()
    const twinValues = [...EEVEE_DEVICE_TYPE_VALUES].sort()
    const villaTypes = ['ev-charger', 'garage-door-ctrl']
    expect(eeveeValues).toEqual(expect.arrayContaining(villaTypes))
    expect(twinValues.filter((value) => !villaTypes.includes(value))).toEqual(
      eeveeValues.filter((value) => !villaTypes.includes(value)),
    )
  })

  it('报价单与 3D 联动物料映射及定稿阶段锁定（草稿可切换 vs 定稿锁定 + 分享严格脱敏）', () => {
    const pointMap = buildBoardSceneFixture({
      areas: [{ x: 100, y: 100, w: 600, h: 420, type: 'living', name: '客厅' }],
      points: [
        { symbolId: 'downlight', x: 260, y: 220, data: { productId: 'prod-dl-1' } },
        { symbolId: 'ac-wall', x: 380, y: 280, data: { deviceType: 'vrf-controller' } },
      ],
    })

    const shell = createDemoTwin3dShell()
    shell.lightingDesignMode = 'main_light'

    const productsWithImg: (Twin3dCatalogProduct & { cost?: number })[] = [
      ...SAMPLE_PRODUCTS,
      {
        id: 'prod-dl-1',
        name: 'Yeelight 见光不见灯防眩筒灯',
        sku: 'YLTD-M2-10W',
        deviceType: 'downlight',
        status: 'active',
        price: 189,
        cost: 92,
        brand: { name: 'Yeelight' },
        image: { url: '/api/media/file/dl-m2.jpg' },
      },
    ]

    // 1. 草稿未定稿报价阶段：允许设计方案切换对比，同时注入报价产品图与型号
    const draftPayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-q-draft',
        name: '天玺 1-801',
        pointMap,
        twin3d: shell,
      },
      products: productsWithImg,
      quotes: [
        {
          id: 'q-draft',
          title: '初版预算单',
          status: 'draft',
          items: [
            {
              id: 'qi-1',
              product: 'prod-dl-1',
              deviceType: 'downlight',
              name: 'Yeelight M2 射灯版',
              sku: 'YLTD-PRO-M2',
              price: 218,
              quantity: 8,
              image: { url: '/api/media/file/quote-override.jpg' },
            },
          ],
        },
      ],
      redactForShare: false,
    })

    expect(draftPayload?.quoteContext?.hasQuote).toBe(true)
    expect(draftPayload?.quoteContext?.isFinalized).toBe(false)
    expect(draftPayload?.quoteContext?.lockDesignModes).toBe(false)
    const dlDraft = draftPayload?.points?.find((p) => p.deviceType === 'downlight')
    expect(dlDraft?.productName).toBe('Yeelight M2 射灯版')
    expect(dlDraft?.productModel).toBe('YLTD-PRO-M2')
    expect(dlDraft?.unitPrice).toBe(218)
    expect(dlDraft?.quoteQty).toBe(8)
    expect(dlDraft?.quoteId).toBe('q-draft')
    expect(dlDraft?.quoteItemId).toBe('qi-1')
    expect(dlDraft?.productImageUrl).toBe('/api/media/file/quote-override.jpg')
    expect(draftPayload?.shell.lightingDesignMode).toBe('main_light')

    // 2. 已定稿报价阶段（finalQuote 选定或 status === 'accepted'）：锁定并收敛为无主灯 + 中央空调，且分享下严格脱敏
    const finalSharePayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-q-final',
        name: '天玺 1-801',
        pointMap,
        finalQuote: 'q-final',
        twin3d: shell,
      },
      products: productsWithImg,
      quotes: [
        {
          id: 'q-final',
          title: '2026定稿清单',
          status: 'accepted',
          items: [
            {
              id: 'qi-final-1',
              product: 'prod-dl-1',
              deviceType: 'downlight',
              name: 'Yeelight M2 定稿款',
              sku: 'YLTD-FINAL',
              price: 199,
              quantity: 12,
            },
          ],
        },
      ],
      redactForShare: true,
    })

    expect(finalSharePayload?.quoteContext?.isFinalized).toBe(true)
    expect(finalSharePayload?.quoteContext?.lockDesignModes).toBe(true)
    expect(finalSharePayload?.quoteContext?.lockReason).toBe(
      '已按定稿报价锁定，如需调整请先修改点位图与报价单',
    )
    expect(finalSharePayload?.quoteContext?.derivedLightingMode).toBe('no_main_light')
    expect(finalSharePayload?.quoteContext?.derivedAcMode).toBe('central')
    expect(finalSharePayload?.shell.lightingDesignMode).toBe('no_main_light')
    expect(finalSharePayload?.shell.acDesignMode).toBe('central')
    assertNoSensitivePayloadData(finalSharePayload, {
      forbiddenNumbers: [92, 155, 410],
    })
  })

  it('支持新增收集精模床型（bed_master_king / bed_guest_minimal）通过白模校验与分享脱敏，0 影响点位报价', () => {
    const pointMap = makeSampleScene()
    const base = createDemoTwin3dShell()
    const shellWithCollectedBeds = {
      ...base,
      furniture: [
        ...(base.furniture ?? []),
        {
          id: 'master_king_1',
          assetId: 'bed_master_king',
          label: '主卧大床',
          roomId: 'master_bedroom',
          placement: { mode: 'world' as const, position: [2400, 2200] as [number, number] },
        },
        {
          id: 'guest_minimal_1',
          assetId: 'bed_guest_minimal',
          label: '客房床',
          roomId: 'bedroom_2',
          placement: { mode: 'world' as const, position: [6200, 2200] as [number, number] },
        },
      ],
    }

    expect(hasForbiddenShellCommerceData(shellWithCollectedBeds)).toBe(false)
    expect(isValidTwin3dShell(shellWithCollectedBeds)).toBe(true)
    const normalized = normalizeTwin3dShell(shellWithCollectedBeds, { redactForShare: true })
    expect(normalized?.furniture?.map((item) => item.assetId)).toEqual(
      expect.arrayContaining(['bed_master_king', 'bed_guest_minimal']),
    )

    const payload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-beds-440',
        name: '四款床型校验',
        pointMap,
        twin3d: shellWithCollectedBeds,
      },
      products: SAMPLE_PRODUCTS,
      redactForShare: true,
    })
    expect(payload?.points).toHaveLength(2)
    expect(payload?.shell.furniture?.map((item) => item.assetId)).toEqual(
      expect.arrayContaining(['bed_master_king', 'bed_guest_minimal']),
    )
    assertNoSensitivePayloadData(payload, { forbiddenNumbers: [155, 410] })
  })

  it('P0-2 (#475)：项目未保存 defaultProducts 时，命中报价行必须使用报价商品的真实品牌（鹿客/领普/苏米），绝不错挂字典序兜底的 Aqara/易来', () => {
    const shell = createDemoTwin3dShell()
    const pointMap = {
      elements: [
        {
          id: 'sheet-el-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: 'sheet-file-1',
          customData: { kind: 'sheet', sheetId: 'sheet-1', name: '一层平面图' },
        },
        {
          id: 'pt-lock',
          type: 'image',
          x: 200,
          y: 200,
          width: 24,
          height: 24,
          fileId: 'mk-lock',
          customData: { kind: 'point', deviceType: 'smart-lock', pointCode: 'D1' },
        },
        {
          id: 'pt-water',
          type: 'image',
          x: 300,
          y: 240,
          width: 24,
          height: 24,
          fileId: 'mk-water',
          customData: { kind: 'point', deviceType: 'water-sensor', pointCode: 'S3' },
        },
        {
          id: 'pt-spot',
          type: 'image',
          x: 420,
          y: 260,
          width: 24,
          height: 24,
          fileId: 'mk-spot',
          customData: { kind: 'point', deviceType: 'spotlight', pointCode: 'L1' },
        },
      ],
      files: {
        'sheet-file-1': {
          id: 'sheet-file-1',
          dataURL: '/api/media/file/villa.png',
          mimeType: 'image/png',
        },
      },
    }

    const catalogWithAlphabeticalAqaraFirst: typeof SAMPLE_PRODUCTS = [
      {
        ...SAMPLE_PRODUCTS[0]!,
        id: 'prod-aqara-lock',
        name: 'Aqara 智能门锁 A100',
        sku: 'AQ-A100',
        deviceType: 'smart-lock',
        price: 1299,
        brand: { name: 'Aqara' },
      },
      {
        ...SAMPLE_PRODUCTS[0]!,
        id: 'prod-loock-r1',
        name: '鹿客 R1 智能门锁',
        sku: 'LOOCK-R1',
        deviceType: 'smart-lock',
        price: 2199,
        brand: { name: '鹿客' },
      },
      {
        ...SAMPLE_PRODUCTS[0]!,
        id: 'prod-aqara-water',
        name: 'Aqara 水浸传感器',
        sku: 'AQ-W1',
        deviceType: 'water-sensor',
        price: 79,
        brand: { name: 'Aqara' },
      },
      {
        ...SAMPLE_PRODUCTS[0]!,
        id: 'prod-linptech-water',
        name: '水浸及雨水传感器 RS1BB',
        sku: 'LINPTECH-OFFICIAL-RS1BB',
        deviceType: 'water-sensor',
        price: 42,
        brand: { name: '领普' },
      },
      {
        ...SAMPLE_PRODUCTS[1]!,
        id: 'prod-yeelight-spot',
        name: 'Yeelight 射灯 Pro',
        sku: 'YL-SPOT',
        deviceType: 'spotlight',
        price: 189,
        brand: { name: '易来/yeelight' },
      },
      {
        ...SAMPLE_PRODUCTS[1]!,
        id: 'prod-sumi-spot',
        name: '苏米深度调光筒射灯Ultra',
        sku: 'SUMI-ULTRA',
        deviceType: 'spotlight',
        price: 199,
        brand: { name: '苏米' },
      },
    ]

    const payload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-brand-fix',
        name: '西班牙泳池别墅',
        pointMap,
        defaultProducts: null,
        twin3d: shell,
      },
      products: catalogWithAlphabeticalAqaraFirst,
      quotes: [
        {
          id: 'q-villa',
          title: '智能家居报价',
          status: 'draft',
          updatedAt: '2026-12-12T01:14:00.000Z',
          items: [
            {
              id: 'qi-1',
              product: 'prod-loock-r1',
              deviceType: 'smart-lock',
              name: '鹿客 R1 智能门锁',
              sku: 'LOOCK-R1',
              price: 2199,
              quantity: 1,
            },
            {
              id: 'qi-2',
              product: 'prod-linptech-water',
              deviceType: 'water-sensor',
              name: '水浸及雨水传感器 RS1BB',
              sku: 'LINPTECH-OFFICIAL-RS1BB',
              price: 42,
              quantity: 7,
            },
            {
              id: 'qi-3',
              product: 'prod-sumi-spot',
              deviceType: 'spotlight',
              name: '苏米深度调光筒射灯Ultra',
              sku: 'SUMI-ULTRA',
              price: 199,
              quantity: 46,
            },
          ],
        },
      ],
      redactForShare: false,
    })

    const lockPt = payload?.points?.find((p) => p.code === 'D1')
    const waterPt = payload?.points?.find((p) => p.code === 'S3')
    const spotPt = payload?.points?.find((p) => p.code === 'L1')
    expect(lockPt?.productId).toBe('prod-loock-r1')
    expect(lockPt?.brandName).toBe('鹿客')
    expect(waterPt?.productId).toBe('prod-linptech-water')
    expect(waterPt?.brandName).toBe('领普')
    expect(spotPt?.productId).toBe('prod-sumi-spot')
    expect(spotPt?.brandName).toBe('苏米')
  })

  it('serializes light-strip polyline stripPath (0..1 sheet-normalized) and stripLengthMm while preserving backward-compatible cx/cy/rx/ry/angle', () => {
    const shell = createDemoTwin3dShell()
    const makeScene = (mmPerUnit: number | null) => ({
      elements: [
        {
          id: 'sh-strip',
          type: 'image',
          x: 100,
          y: 50,
          width: 1000,
          height: 800,
          fileId: 'file-sheet',
          customData: {
            kind: 'sheet',
            sheetId: 'sh-strip',
            name: '一层',
            ...(mmPerUnit ? { mmPerUnit } : {}),
          },
        },
        {
          id: 'pt-strip-l',
          type: 'image',
          x: 340 - 14,
          y: 150 - 14,
          width: 28,
          height: 28,
          angle: 0,
          customData: {
            deviceType: 'light-strip',
            pointCode: 'L1',
            path: [
              { x: 200, y: 150 },
              { x: 500, y: 150 },
              { x: 500, y: 350 },
            ],
          },
        },
        {
          id: 'pt-strip-legacy',
          type: 'image',
          x: 600 - 14,
          y: 450 - 14,
          width: 28,
          height: 28,
          angle: 0.5,
          customData: {
            deviceType: 'light-strip',
            pointCode: 'L2',
          },
        },
        {
          id: 'pt-pendant',
          type: 'image',
          x: 400 - 14,
          y: 450 - 14,
          width: 28,
          height: 28,
          angle: 0,
          customData: {
            deviceType: 'pendant-light',
            pointCode: 'L3',
          },
        },
      ],
      files: {
        'file-sheet': { mimeType: 'image/png', dataURL: '/api/media/file/sheet.png' },
      },
    })

    // Calibrated sheet (mmPerUnit = 12): polyline length = 300 + 200 = 500 units => 6000 mm
    const calibrated = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-strip-cal',
        name: '折线灯带测试',
        pointMap: makeScene(12),
        twin3d: shell,
      },
      products: SAMPLE_PRODUCTS,
      redactForShare: false,
    })

    const stripL = calibrated?.points?.find((p) => p.code === 'L1')
    expect(stripL?.deviceType).toBe('light-strip')
    expect(stripL?.stripPath).toEqual([
      [0.1, 0.125],
      [0.4, 0.125],
      [0.4, 0.375],
    ])
    expect(stripL?.stripLengthMm).toBe(6000)
    // Backward compatibility: cx, cy, rx, ry, angle all retained
    expect(stripL?.cx).toBeCloseTo(340, 2)
    expect(stripL?.cy).toBeCloseTo(150, 2)
    expect(stripL?.rx).toBeCloseTo(0.24, 4)
    expect(stripL?.ry).toBeCloseTo(0.125, 4)
    expect(stripL?.angle).toBe(0)

    // Legacy single-point strip & non-strip device omit stripPath/stripLengthMm
    const legacy = calibrated?.points?.find((p) => p.code === 'L2')
    expect(legacy?.stripPath).toBeUndefined()
    expect(legacy?.stripLengthMm).toBeUndefined()
    expect(legacy?.angle).toBe(0.5)

    const pendant = calibrated?.points?.find((p) => p.code === 'L3')
    expect(pendant?.stripPath).toBeUndefined()
    expect(pendant?.stripLengthMm).toBeUndefined()

    // Uncalibrated sheet: stripPath still serialized, stripLengthMm is null
    const uncalibrated = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-strip-uncal',
        name: '未标定灯带测试',
        pointMap: makeScene(null),
        twin3d: shell,
      },
      products: SAMPLE_PRODUCTS,
      redactForShare: false,
    })
    const stripUncal = uncalibrated?.points?.find((p) => p.code === 'L1')
    expect(stripUncal?.stripPath).toEqual([
      [0.1, 0.125],
      [0.4, 0.125],
      [0.4, 0.375],
    ])
    expect(stripUncal?.stripLengthMm).toBeNull()
  })

  it('normalizes legacy/minimal backdrop2d, opening & room types so twin-3d protocol never silently drops init_from_project', () => {
    const normalized = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-minimal-526',
        name: '最小化合成夹具',
        pointMap: {
          elements: [
            {
              id: 'sh-el-1',
              type: 'image',
              x: 0,
              y: 0,
              width: 1440,
              height: 960,
              fileId: 'f1',
              customData: { kind: 'sheet', sheetId: 'sh-1', name: '' },
            },
            {
              id: 'ar-1',
              type: 'rectangle',
              x: 100,
              y: 100,
              width: 400,
              height: 300,
              customData: { kind: 'area', sheetId: 'sh-1', areaType: 'living', name: '' },
            },
          ],
          files: {
            f1: { id: 'f1', dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
          },
        },
        twin3d: {
          backdrop2d: {
            imageUrl: '/demo-plans/gy-1f-light.png',
            widthPx: 1440,
            heightPx: 960,
          },
          walls: [{ id: 'w1', start: [0, 0], end: [6000, 0], type: 'load_bearing' }],
          openings: [{ id: 'o1', wallId: 'w1', type: 'door', offsetAlongWall: 1200 }],
          rooms: [
            { id: 'r1', name: '客厅', type: 'living_room', polygon: rectPoly(0, 0, 6000, 4000) },
          ],
        },
      },
      products: SAMPLE_PRODUCTS,
      redactForShare: true,
    })

    expect(normalized).not.toBeNull()
    expect(normalized?.shell.backdrop2d).toEqual({
      imageUrl: '/demo-plans/gy-1f-light.png',
      sourceWidth: 1440,
      sourceHeight: 960,
    })
    expect(normalized?.shell.walls[0]?.type).toBeUndefined()
    expect(normalized?.shell.openings[0]?.type).toBe('interior_door')
    expect(normalized?.shell.rooms?.[0]?.type).toBe('living')
    expect(normalized?.sheet?.name).toBe('图纸 1')
    expect(normalized?.areas?.[0]?.name).toBe('未命名区域')
  })

  it('Issue #840: 历史已存含飘窗双层套娃外墙与空调板实墙盒的 3D 壳体，读取组装 payload 时自动幂等净化且不漂移 backdrop2d 比例', () => {
    const pointMap = makeSampleScene()
    const storedWithMatryoshka = {
      backdrop2d: {
        imageUrl: '/demo-plans/gy-1f-light.png',
        sourceWidth: 2184,
        sourceHeight: 2400,
        wallBoundsMm: { minX: 0, maxX: 9732, minY: 0, maxY: 11207 },
        wallBoundsPx: { west: 443, east: 1804, north: 373, south: 1955 },
      },
      walls: [
        { id: 'W_1', start: [55, 631], end: [55, 9047], type: 'exterior', height: 2800 },
        { id: 'W_8', start: [9624, 1221], end: [9624, 9047], type: 'exterior', height: 2800 },
        { id: 'W_10', start: [3680, 9047], end: [6350, 9047], type: 'exterior', height: 2800 },
        { id: 'W_11', start: [6350, 9047], end: [9624, 9047], type: 'exterior', height: 2800 },
        { id: 'W_29', start: [0, 9687], end: [0, 11207], type: 'half', height: 1100 },
        { id: 'W_30', start: [0, 11207], end: [3720, 11207], type: 'half', height: 1100 },
        { id: 'W_31', start: [3720, 9687], end: [3720, 11207], type: 'half', height: 1100 },
        // 外凸双层飘窗与空调板实墙盒
        { id: 'W_32', start: [3680, 9047], end: [3680, 9687], type: 'exterior', height: 2800 },
        { id: 'W_33', start: [3680, 9687], end: [4426, 9687], type: 'exterior', height: 2800 },
        { id: 'W_34', start: [4426, 9047], end: [4426, 9687], type: 'exterior', height: 2800 },
        { id: 'W_35', start: [4426, 9687], end: [6024, 9687], type: 'exterior', height: 2800 },
        { id: 'W_36', start: [6024, 9047], end: [6024, 9687], type: 'exterior', height: 2800 },
        { id: 'W_37', start: [6024, 9687], end: [6765, 9687], type: 'exterior', height: 2800 },
        { id: 'W_38', start: [6765, 9047], end: [6765, 9687], type: 'exterior', height: 2800 },
        { id: 'W_39', start: [6765, 9687], end: [8962, 9687], type: 'exterior', height: 2800 },
        { id: 'W_40', start: [8962, 9047], end: [8962, 9687], type: 'exterior', height: 2800 },
        { id: 'W_41', start: [8962, 9687], end: [9732, 9687], type: 'exterior', height: 2800 },
      ],
      openings: [
        { id: 'OP_6', wallId: 'W_10', type: 'bay_window', offsetAlongWall: 1545, width: 1440 },
        { id: 'OP_7', wallId: 'W_11', type: 'bay_window', offsetAlongWall: 1514, width: 2030 },
        { id: 'OP_14', wallId: 'W_35', type: 'standard_window', offsetAlongWall: 799, width: 1430 },
        {
          id: 'OP_15',
          wallId: 'W_39',
          type: 'standard_window',
          offsetAlongWall: 1098,
          width: 2020,
        },
      ],
      rooms: [
        { id: 'r_bed', name: '卧室', type: 'bedroom', polygon: rectPoly(3790, 5601, 6285, 8946) },
        {
          id: 'r_master',
          name: '主卧室',
          type: 'master_bedroom',
          polygon: rectPoly(6415, 5601, 9509, 8946),
        },
        {
          id: 'r_terrace',
          name: '露台',
          type: 'terrace',
          polygon: rectPoly(60, 9148, 3660, 11147),
        },
      ],
    }

    const pass1 = buildEeveeProjectTwinPayload({
      project: { id: 'p-840', name: '94㎡ 实测回归', pointMap, twin3d: storedWithMatryoshka },
      products: SAMPLE_PRODUCTS,
    })
    expect(pass1).not.toBeNull()
    const ids = new Set(pass1!.shell.walls.map((w) => w.id))
    for (let i = 33; i <= 41; i++) expect(ids.has(`W_${i}`)).toBe(false)
    expect(pass1!.shell.walls.find((w) => w.id === 'W_32')).toMatchObject({
      type: 'half',
      height: 1100,
    })
    expect(pass1!.shell.openings.map((o) => o.id)).toEqual(['OP_6', 'OP_7'])
    expect(pass1!.shell.backdrop2d?.wallBoundsMm?.maxX).toBe(9624)
    expect(pass1!.shell.backdrop2d?.wallBoundsPx?.east).toBe(1789)

    // 二次读取严格幂等
    const pass2 = buildEeveeProjectTwinPayload({
      project: { id: 'p-840', name: '94㎡ 实测回归', pointMap, twin3d: pass1!.shell },
      products: SAMPLE_PRODUCTS,
    })
    expect(pass2!.shell.walls).toEqual(pass1!.shell.walls)
    expect(pass2!.shell.openings).toEqual(pass1!.shell.openings)
    expect(pass2!.shell.backdrop2d).toEqual(pass1!.shell.backdrop2d)
  })
})
