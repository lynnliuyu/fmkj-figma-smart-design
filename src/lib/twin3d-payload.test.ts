import { describe, expect, it } from 'vitest'

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { countScenePoints } from '@/lib/point-count'
import { isPointData, summarizePoints, type PointCustomData } from '@/lib/point-map-items'
import { compactScene, normalizeScene, type StoredScene } from '@/lib/point-scene'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'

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

function makeSampleScene(): StoredScene {
  const s = createSheet(
    { objects: [] },
    {
      name: '一层平面',
      fileId: 'sheet-file-1',
    },
  )
  const a = createArea(s.doc, { x: 100, y: 100, w: 600, h: 420 }, 'living', '客厅')
  const p1 = createPoint(
    a.doc,
    {
      symbolId: 'switch-2',
      sizeCm: null,
      real: false,
      data: { deviceType: 'switch-2', productId: 'prod-sw-1' },
    },
    { x: 260, y: 220 },
  )
  const p2 = createPoint(
    p1.doc,
    {
      symbolId: 'ceiling-light',
      sizeCm: null,
      real: false,
      data: { deviceType: 'ceiling-light' },
    },
    { x: 420, y: 310 },
  )
  const raw = compactScene(encodeDoc(p2.doc), {
    'sheet-file-1': {
      id: 'sheet-file-1',
      dataURL: '/api/media/file/demo-floor-plan.png',
      mimeType: 'image/png',
    },
  })
  // 在图纸元素上附加比例标定 mmPerUnit
  const sheetEl = raw.elements.find((e) => e.customData?.kind === 'sheet')
  if (sheetEl?.customData) {
    sheetEl.customData.mmPerUnit = 10
  }
  return raw
}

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

    const json = JSON.stringify(payload)
    expect(json).not.toContain('13800138000')
    expect(json).not.toContain('底价 55 折')
    expect(json).not.toContain('secret-token-value')
    expect(json).not.toContain('switch.internal_secret')
    expect(json).not.toContain('costPrice')
    expect(json).not.toContain('"cost"')
    expect(json).not.toContain('155')
    expect(json).not.toContain('410')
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
    expect(resolveTwin3dExpectedOrigin(designSrc, 'https://eevee.example.com')).toBe(
      'https://eevee.example.com',
    )

    const shareSrc = buildTwin3dIframeSrc({
      mode: 'share',
      hostOrigin: 'http://127.0.0.1:30599',
      title: '湖山赋别墅',
    })
    expect(shareSrc).toContain('/twin-3d/index.html?')
    expect(shareSrc).toContain('embed=share')
    expect(shareSrc).toContain('share=1')
    expect(shareSrc).toContain('perm=view')
    expect(shareSrc).toContain('title=%E6%B9%96%E5%B1%B1%E8%B5%8B%E5%88%AB%E5%A2%85')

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
})
