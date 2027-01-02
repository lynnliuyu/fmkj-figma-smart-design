/**
 * 公开载荷「三层默认拒绝 + 多组差分无干涉（Non-Interference）」安全门禁（Issue #368 Phase A）：
 * 直接调用 8 条真实公开投影/序列化入口，配合 3 组奇偶/小数/位数全异敏感输入对，
 * 执行公开输入一致校验、非空校验、嵌套键级默认拒绝白名单、toStrictEqual 无干涉与敏感值零泄露断言。
 */
import { describe, expect, it, vi } from 'vitest'

import {
  assertAllowedShape,
  assertNonInterference,
  assertZeroSecrets,
  keySet,
  rows,
  shape as sh,
  type ShapeSpec,
} from '@/test-utils/domain-fixtures'

const SECRET_PAIRS = rows(`
  259     | 0.28  | 100034800101 | 100034800101      | https://u.jd.com/aaa111                     | 71000000101 | https://s.click.taobao.com/aaa111                | Alpha | 111 | 13800138001 | 998877
  816     | 0.51  | 29876543210  | 29876543210       | https://u.jd.com/bbb222                     | 82000000202 | https://uland.taobao.com/coupon/edetail?e=bbb222 | Beta  | 222 | 13999998888 | 665544
  1433.75 | 0.635 | 600519774428 | item_gamma_600519 | https://union-click.jd.com/jdc?e=ccc333     | 93000000303 | https://m.tb.cn/h.ccc333                         | Gamma | 333 | 13712345678 | 332211
`).map(([cost, gm, sku, itemId, aff, tbId, tbUrl, tag, num, phone, canary]) => ({
  cost: Number(cost),
  grossMargin: Number(gm),
  jdSkuId: sku,
  jdUrl: `https://item.jd.com/${sku}.html`,
  jdItemId: itemId,
  jdAffiliateUrl: aff,
  tbItemId: tbId,
  tbUrl,
  tbTpwd: `￥TbGuard${tag}${num}￥`,
  tbSyncedAt: `2026-12-09T0${num[0]}:${num.slice(0, 2)}:${num.slice(0, 2)}.000Z`,
  customerPhone: phone,
  notes: `内部底价备注${tag}`,
  passwordHash: `hash_${tag.toLowerCase()}_${num}`,
  poisonStr: `CANARY_${tag.toUpperCase()}_${canary}`,
}))

type SecretTuple = (typeof SECRET_PAIRS)[number]
const ALL_SECRET_TOKENS = SECRET_PAIRS.flatMap((s) => Object.values(s).map(String))
const SENSITIVE_INPUT_KEYS = keySet(
  'cost grossMargin costSettings jdSkuId jdUrl jdItemId jdAffiliateUrl tbItemId tbUrl tbTpwd tbSyncedAt internalPoisonField poisonKey customerPhone notes passwordHash needSummary shareConfig entityBindings',
)

const commerceSecrets = (s: SecretTuple) => ({
  cost: s.cost,
  grossMargin: s.grossMargin,
  jdSkuId: s.jdSkuId,
  jdUrl: s.jdUrl,
  jdItemId: s.jdItemId,
  jdAffiliateUrl: s.jdAffiliateUrl,
  tbItemId: s.tbItemId,
  tbUrl: s.tbUrl,
  tbTpwd: s.tbTpwd,
  tbSyncedAt: s.tbSyncedAt,
})

function stripSensitiveDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSensitiveDeep)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!SENSITIVE_INPUT_KEYS.has(k)) out[k] = stripSensitiveDeep(v)
  }
  return out
}

const mocks = vi.hoisted(() => ({
  productsDocs: [] as unknown[],
  quotesDocs: [] as unknown[],
  contractsDocs: [] as unknown[],
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'products') return { docs: mocks.productsDocs }
      if (collection === 'quotes') return { docs: mocks.quotesDocs }
      if (collection === 'contracts') return { docs: mocks.contractsDocs }
      return { docs: [] }
    }),
  })),
}))

import * as cachedData from '@/lib/cached-data'
import { serializeExpressQuoteView } from '@/lib/express-plan'
import { handleGoProductRedirect } from '@/lib/jd-redirect'
import {
  presentPointMap,
  presentProduct,
  presentQuote,
  presentQuoteSummary,
} from '@/lib/mp/present'
import { deriveHasJdLink } from '@/lib/product-jd'
import {
  deriveHasTaobao,
  handleMpProductTaobaoTpwd,
  TB_CATALOG_SELECT_FIELDS,
} from '@/lib/product-tb'
import { buildHaSyncSnapshot, presentHaSyncConfig } from '@/lib/ha-dashboard'
import { parseHaSyncConfig } from '@/lib/ha-sync-server'
import { parseShareConfig, presentShareConfig } from '@/lib/project-access'
import type { ProjectDocsData } from '@/lib/project-docs'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import type { Product } from '@/payload-types'

// ─── 显式默认拒绝键白名单（嵌套 ShapeSpec） ─────────────────────────────────

const K = {
  catProd:
    'id name shortName sku price marketPrice priceCheckedAt unit stock description platforms status deviceType jdPriceSyncedAt hasJdLink hasTaobao hasTaobaoUrl tags updatedAt brand category image searchText categorySlug',
  mpProd:
    'id name shortName sku price unit status type brand brandLogo image platforms hasTaobao description stock tags',
  mpType: 'value name category color marker',
  qSum: 'id title status statusLabel total updatedAt',
  qItem: 'id product type image name shortName sku unit price quantity',
  pmArea: 'id name x0 y0 x1 y1 poly typeLabel sheetId',
  pmPoint: 'id code sheetId areaId rx ry source type product',
  pmLegend: 'value name category color marker count product subtotal',
  pmRoom: 'id name floor typeLabel points subtotal score lines',
  exQuote:
    'id title role status pricingStatus productTotal total totalLabel pendingSelectionCount notes items',
  exItem:
    'id productId deviceType imageUrl name shortName sku unit quantity unitPrice subtotal priceLabel hasJdLink jdRedirectPath',
  tRoot: 'projectId projectName community platform sheet areas points quoteContext shell',
  tSheet: 'id name imageUrl width height x y mmPerUnit sourceWidth sourceHeight contentBox',
  tPoint:
    'id code deviceType productId productName productModel brandName productImageUrl categoryName unitPrice quoteId quoteItemId quoteQty coverageRadiusMm coverageAngleDeg areaId cx cy rx ry angle',
  tQctx:
    'hasQuote quoteId quoteName isFinalized lockDesignModes lockReason derivedLightingMode derivedAcMode',
  tShell:
    'backdrop2d walls openings rooms furniture zones lightingDesignMode acDesignMode standards itemColorOverrides',
  tOpen: 'id wallId type offsetAlongWall width height sillHeight swingSide hingeAt openAngleDeg',
  tRoom: 'id name type polygon ceilingHeight floorElevationMm isWetArea',
  tFurn: 'id assetId label roomId placement size params sourceZoneId',
  tPlace:
    'mode wallId side roomId anchor openingId offsetAlongWall wallGap elevation extraRotationDeg wallAId wallBId primaryWall offsetAlongPrimary offsetFromSecondary targetItemId relation gap lateralOffset rotationOffsetDeg position rotationDeg',
  tZone:
    'id presetId roomId primaryWallId secondaryWallId oppositeWallId offsetAlongWall mirror options',
}
const MP_TYPE = sh(K.mpType)
const Q_SUM_KEYS = keySet(K.qSum)

const SHAPES = {
  catalogProduct: sh(K.catProd, {
    opt: { brand: sh('id name slug logo'), category: sh('id name slug'), image: sh('id url alt') },
  }),
  mpProduct: sh(K.mpProd, { pick: { type: MP_TYPE } }),
  mpQuoteSummary: sh(Q_SUM_KEYS),
  mpQuote: sh(keySet('projectId discount notes productTotal feeTotal items fees', Q_SUM_KEYS), {
    each: { items: sh(K.qItem, { pick: { type: MP_TYPE } }), fees: sh('id name amount') },
  }),
  mpPointMap: sh('sheets areas points legend rooms summary quote', {
    each: {
      sheets: sh('id name url index pointCount'),
      areas: sh(K.pmArea),
      points: sh(K.pmPoint, {
        pick: { type: MP_TYPE },
        opt: { product: sh('id name price image brand') },
      }),
      legend: sh(K.pmLegend),
      rooms: sh(K.pmRoom, {
        each: { lines: sh('type product count subtotal', { pick: { type: MP_TYPE } }) },
      }),
    },
    pick: {
      summary: sh('points rooms sheets total pending categories', {
        each: { categories: sh('slug name color count amount') },
      }),
    },
    opt: { quote: sh('id title total') },
  }),
  shareConfig: sh('enabled token role expiresAt hasPassword'),
  expressQuote: sh(K.exQuote, { each: { items: sh(K.exItem) } }),
  twin3dRoot: sh(K.tRoot, {
    opt: { sheet: sh(K.tSheet) },
    each: { areas: sh('id name areaType x y width height poly'), points: sh(K.tPoint) },
    pick: {
      quoteContext: sh(K.tQctx),
      shell: sh(K.tShell, {
        each: {
          walls: sh('id start end type thickness height cutawayPriority'),
          openings: sh(K.tOpen),
          rooms: sh(K.tRoom),
          furniture: sh(K.tFurn, {
            pick: { placement: sh(K.tPlace) },
            opt: { size: sh('width depth height') },
          }),
          zones: sh(K.tZone),
        },
      }),
    },
  }),
}

// ─── 敏感毒丸输入构造器 ────────────────────────────────────────────────────

const TS = '2026-12-08T00:00:00.000Z'
const SW_CORE = {
  name: '智能墙壁开关',
  shortName: '墙壁开关',
  sku: 'AQ-SW-02',
  unit: '个',
  price: 299,
  deviceType: 'switch-2',
  image: { id: 'm-1', url: '/media/sw.png', alt: '智能开关' },
}
const SHEET_BOX = { x: 0, y: 0, width: 1200, height: 800 }
const AREA_BOX = { x: 50, y: 50, width: 400, height: 300 }

const makeProductDoc = (s: SecretTuple) =>
  ({
    id: 'prod-guard-1',
    ...SW_CORE,
    ...commerceSecrets(s),
    marketPrice: 359,
    priceCheckedAt: TS,
    costSettings: { margin: s.grossMargin, rate: 0.13, tag: s.poisonStr },
    internalPoisonField: s.poisonStr,
    stock: 10,
    description: '公开商品说明',
    platforms: ['apple', 'xiaomi'],
    status: 'active',
    jdPriceSyncedAt: TS,
    tags: ['墙面'],
    updatedAt: TS,
    createdAt: TS,
    brand: { id: 'b-1', name: 'Aqara', slug: 'aqara', logo: { url: '/media/aqara.png' } },
    category: { id: 'c-1', name: '开关照明', slug: 'lighting' },
  }) as unknown as Product

const makeProjectDoc = (s: SecretTuple) => ({
  id: 'proj-guard-1',
  name: '公开 3D 示例空间',
  community: '示例小区',
  platform: 'apple',
  customerPhone: s.customerPhone,
  notes: s.notes,
  needSummary: { budget: s.cost, secretTag: s.poisonStr },
  shareConfig: { passwordHash: s.passwordHash },
  costSettings: { margin: s.grossMargin },
  defaultProducts: {},
  pointMap: {
    elements: [
      {
        id: 'sheet-el-1',
        type: 'image',
        ...SHEET_BOX,
        fileId: 'file-sheet-1',
        customData: { kind: 'sheet', sheetId: 'sh-1', name: '一层平面图' },
      },
      {
        id: 'area-el-1',
        type: 'rectangle',
        ...AREA_BOX,
        customData: { kind: 'area', name: '客厅', areaType: 'living' },
      },
      {
        id: 'pt-1',
        type: 'image',
        x: 100,
        y: 120,
        width: 24,
        height: 24,
        customData: { pointCode: 'SW-01', deviceType: 'switch-2', productId: 'prod-guard-1' },
      },
    ],
    files: {
      'file-sheet-1': { id: 'file-sheet-1', dataURL: '/media/sheet-1.png', mimeType: 'image/png' },
    },
  },
  twin3d: {
    walls: [
      { id: 'w1', start: [0, 0], end: [4000, 0], type: 'exterior', thickness: 240, height: 2800 },
    ],
    openings: [
      {
        id: 'op1',
        wallId: 'w1',
        type: 'entry_door',
        offsetAlongWall: 1200,
        width: 900,
        height: 2100,
      },
    ],
    rooms: [
      {
        id: 'r1',
        name: '客厅',
        type: 'living',
        polygon: [
          [0, 0],
          [4000, 0],
          [4000, 3000],
          [0, 3000],
        ],
        ceilingHeight: 2800,
        isWetArea: false,
      },
    ],
    furniture: [
      {
        id: 'f1',
        assetId: 'sofa-l-01',
        label: '主沙发',
        roomId: 'r1',
        placement: { mode: 'world', position: [1500, 1500], rotationDeg: 0 },
        size: { width: 2400, depth: 950, height: 780 },
      },
    ],
    zones: [
      {
        id: 'z1',
        presetId: 'living-sofa-wall',
        roomId: 'r1',
        primaryWallId: 'w1',
        offsetAlongWall: 800,
      },
    ],
    entityBindings: { secretBinding: s.poisonStr },
  },
})

const makeQuoteDoc = (s: SecretTuple) => ({
  id: 'q-guard-1',
  project: 'proj-guard-1',
  title: '公开报价单',
  status: 'accepted',
  updatedAt: TS,
  notes: '公开报价说明',
  discount: 0,
  productTotal: 598,
  feeTotal: 50,
  total: 648,
  cost: s.cost,
  grossMargin: s.grossMargin,
  costSettings: { margin: s.grossMargin },
  jdSkuId: s.jdSkuId,
  jdUrl: s.jdUrl,
  jdItemId: s.jdItemId,
  jdAffiliateUrl: s.jdAffiliateUrl,
  customerPhone: s.customerPhone,
  passwordHash: s.passwordHash,
  poisonKey: s.poisonStr,
  items: [
    {
      id: 'qi-1',
      product: 'prod-guard-1',
      ...SW_CORE,
      quantity: 2,
      ...commerceSecrets(s),
      poisonKey: s.poisonStr,
    },
  ],
  fees: [{ id: 'fee-1', name: '基础调试费', amount: 50, cost: s.cost, poisonKey: s.poisonStr }],
})

function makePointMapInput(s: SecretTuple) {
  const poisonedProd = {
    ...cachedData.toCatalogProduct(makeProductDoc(s)),
    ...commerceSecrets(s),
    internalPoisonField: s.poisonStr,
  }
  return {
    sheets: [
      {
        id: 'sh-1',
        elementId: 'sheet-el-1',
        index: 0,
        name: '一层平面图',
        ...SHEET_BOX,
        fileId: 'file-sheet-1',
        url: '/media/sheet-1.png',
        missing: false,
      },
    ],
    areas: [
      {
        id: 'area-el-1',
        name: '客厅',
        areaType: 'living',
        sheetId: 'sh-1',
        ...AREA_BOX,
        poly: null,
      },
    ],
    points: [
      {
        id: 'pt-1',
        code: 'SW-01',
        deviceType: 'switch-2',
        productId: 'prod-guard-1',
        cx: 100,
        cy: 120,
        rx: 0.0833,
        ry: 0.15,
        sheetId: 'sh-1',
        areaId: 'area-el-1',
        source: 'point',
      },
    ],
    productById: new Map([['prod-guard-1', poisonedProd]]),
    rooms: [
      {
        areaId: 'area-el-1',
        areaType: 'living',
        name: '客厅',
        floorName: '一层',
        displayName: '一层 · 客厅',
        typeLabel: '客厅',
        sheets: ['sh-1'],
        points: [],
        total: 1,
        subtotal: 299,
        score: 90,
        lines: [
          {
            deviceType: 'switch-2',
            typeName: '二位开关',
            product: poisonedProd,
            count: 1,
            unitPrice: 299,
            subtotal: 299,
            codes: ['SW-01'],
          },
        ],
      },
    ],
    total: 1,
    pending: 0,
    categories: [
      { slug: 'lighting', name: '开关照明', color: '#f59e0b', count: 1, amount: 299, products: [] },
    ],
    quote: {
      id: 'q-guard-1',
      title: '公开报价单',
      total: 648,
      notes: s.notes,
      cost: s.cost,
      grossMargin: s.grossMargin,
      jdSkuId: s.jdSkuId,
      jdAffiliateUrl: s.jdAffiliateUrl,
      poisonKey: s.poisonStr,
    },
    cost: s.cost,
    jdSkuId: s.jdSkuId,
    poisonKey: s.poisonStr,
  } as unknown as ProjectDocsData
}

const checkGuard = (outs: readonly unknown[], spec: ShapeSpec, label: string) => {
  assertNonInterference(outs)
  const rec = assertAllowedShape(outs[0], spec, label)
  assertZeroSecrets(outs[0], ALL_SECRET_TOKENS, label)
  return rec
}

const expectPrivacyHeaders = (res: Response, status: number, cacheControl: string) => {
  expect(res.status).toBe(status)
  expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(res.headers.get('Cache-Control')).toBe(cacheControl)
  expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
}

describe('公开载荷默认拒绝键白名单 + 3 组差分无干涉（Non-Interference）门禁', () => {
  it('3 组测试输入的非敏感公开字段逐字段完全相等', () => {
    for (const build of [makeProductDoc, makeProjectDoc, makeQuoteDoc, makePointMapInput]) {
      assertNonInterference(SECRET_PAIRS.map((s) => stripSensitiveDeep(build(s))))
    }
  })

  it('loadCatalog & toCatalogProduct 满足 3 组差分无干涉与键级默认拒绝', async () => {
    expect(TB_CATALOG_SELECT_FIELDS).toStrictEqual({
      tbItemId: true,
      tbUrl: true,
      tbTpwd: true,
    })
    const loadOutputs = []
    const directOutputs = []
    for (const secret of SECRET_PAIRS) {
      const doc = makeProductDoc(secret)
      mocks.productsDocs = [doc]
      const loaded = await cachedData.loadCatalog()
      expect(loaded).toHaveLength(1)
      expect(loaded[0]).toMatchObject({
        id: 'prod-guard-1',
        hasJdLink: true,
        hasTaobao: true,
        hasTaobaoUrl: true,
      })
      loadOutputs.push(loaded)
      directOutputs.push(cachedData.toCatalogProduct(doc))
    }
    assertNonInterference(loadOutputs)
    checkGuard(directOutputs, SHAPES.catalogProduct, 'toCatalogProduct')
  })

  it('presentProduct (摘要与详情) 满足 3 组差分无干涉与键级默认拒绝', () => {
    const poisoned = SECRET_PAIRS.map(
      (s) =>
        ({
          ...cachedData.toCatalogProduct(makeProductDoc(s)),
          ...commerceSecrets(s),
          customerPhone: s.customerPhone,
          notes: s.notes,
        }) as unknown as cachedData.CatalogProduct,
    )
    for (const detail of [false, true]) {
      const outs = poisoned.map((p) => {
        const res = presentProduct(p, detail)
        expect(res.id).toBe('prod-guard-1')
        return res
      })
      checkGuard(outs, SHAPES.mpProduct, `presentProduct(${detail})`)
    }
  })

  it('serializeExpressQuoteView (owner & integrator) 满足 3 组差分无干涉与键级默认拒绝', () => {
    for (const role of ['owner', 'integrator'] as const) {
      const outs = SECRET_PAIRS.map((secret) => {
        const cat = cachedData.toCatalogProduct(makeProductDoc(secret))
        const view = serializeExpressQuoteView({
          role,
          quote: makeQuoteDoc(secret) as never,
          catalogById: new Map([[cat.id, cat]]),
        })
        expect(view.id).toBe('q-guard-1')
        expect(view.items).toHaveLength(1)
        return view
      })
      checkGuard(outs, SHAPES.expressQuote, `serializeExpressQuoteView(${role})`)
      expect(outs[0].items[0]).toMatchObject(
        role === 'owner'
          ? { hasJdLink: true, jdRedirectPath: '/go/p/prod-guard-1' }
          : { unitPrice: null, hasJdLink: false, jdRedirectPath: null },
      )
    }
  })

  it('assembleProjectTwinPayload (redactForShare=true) 满足 3 组差分无干涉且严格校验 twin3d.shell 内层元素白名单', async () => {
    const outs = []
    for (const secret of SECRET_PAIRS) {
      vi.spyOn(cachedData, 'getCatalog').mockResolvedValueOnce([
        cachedData.toCatalogProduct(makeProductDoc(secret)),
      ])
      mocks.quotesDocs = [makeQuoteDoc(secret)]
      mocks.contractsDocs = [{ quote: 'q-guard-1' }]
      const out = await assembleProjectTwinPayload({
        redactForShare: true,
        project: makeProjectDoc(secret) as never,
      })
      expect(out).not.toBeNull()
      expect(out?.projectId).toBe('proj-guard-1')
      expect(out?.points?.length).toBeGreaterThan(0)
      outs.push(out)
    }
    const shellRec = checkGuard(outs, SHAPES.twin3dRoot, 'assembleProjectTwinPayload')
      .shell as Record<string, unknown>
    for (const field of ['walls', 'openings', 'rooms', 'furniture', 'zones'] as const) {
      expect((shellRec[field] as unknown[]).length).toBeGreaterThan(0)
    }
  })

  it('deriveHasJdLink 与 handleGoProductRedirect 满足无干涉布尔/302 契约', async () => {
    for (const s of SECRET_PAIRS) expect(deriveHasJdLink(makeProductDoc(s) as never)).toBe(true)
    const { jdAffiliateUrl, jdUrl, jdSkuId } = SECRET_PAIRS[0]!
    const res = await handleGoProductRedirect('prod-guard-1', async () => ({
      status: 'active',
      jdAffiliateUrl,
      jdUrl,
      jdSkuId,
    }))
    expectPrivacyHeaders(res, 302, 'private, no-store')
    expect(await res.text()).toBe('')
  })

  it('deriveHasTaobao 与 handleMpProductTaobaoTpwd 满足无干涉布尔与三隐私头契约', async () => {
    for (const s of SECRET_PAIRS) expect(deriveHasTaobao(makeProductDoc(s) as never)).toBe(true)
    const { tbTpwd } = SECRET_PAIRS[0]!
    const res = await handleMpProductTaobaoTpwd('prod-guard-1', async () => ({
      name: '智能墙壁开关',
      status: 'active',
      tbTpwd,
    }))
    expectPrivacyHeaders(res, 200, 'no-store')
    expect(await res.json()).toStrictEqual({ ok: true, tpwd: tbTpwd, productName: '智能墙壁开关' })
  })

  it('presentQuote 与 presentQuoteSummary 满足 3 组差分无干涉与键级默认拒绝', () => {
    const summaryOuts = SECRET_PAIRS.map((s) => {
      const res = presentQuoteSummary(makeQuoteDoc(s) as never)
      expect(res).toMatchObject({ id: 'q-guard-1', total: 648 })
      return res
    })
    const quoteOuts = SECRET_PAIRS.map((s) => {
      const res = presentQuote(makeQuoteDoc(s) as never)
      expect(res).toMatchObject({ id: 'q-guard-1', notes: '公开报价说明' })
      expect(res.items).toHaveLength(1)
      expect(res.fees).toHaveLength(1)
      return res
    })
    checkGuard(summaryOuts, SHAPES.mpQuoteSummary, 'presentQuoteSummary')
    checkGuard(quoteOuts, SHAPES.mpQuote, 'presentQuote')
  })

  it('presentPointMap 满足 3 组差分无干涉与多层嵌套键级默认拒绝', () => {
    const outs = SECRET_PAIRS.map((s) => {
      const res = presentPointMap(makePointMapInput(s))
      expect(res.sheets).toHaveLength(1)
      expect(res.areas).toHaveLength(1)
      expect(res.points).toHaveLength(1)
      expect(res.rooms).toHaveLength(1)
      expect(res.quote?.id).toBe('q-guard-1')
      return res
    })
    checkGuard(outs, SHAPES.mpPointMap, 'presentPointMap')
  })

  it('presentShareConfig (经 parseShareConfig) 满足 3 组差分无干涉并剔除 passwordHash', () => {
    const rawInputs = SECRET_PAIRS.map((s) => ({
      enabled: true,
      token: 'share_guard_token_1234',
      role: 'read',
      expiresAt: null,
      passwordHash: s.passwordHash,
      cost: s.cost,
      jdSkuId: s.jdSkuId,
      poisonKey: s.poisonStr,
    }))
    assertNonInterference(rawInputs.map(stripSensitiveDeep))
    const outs = rawInputs.map((raw) => {
      const out = presentShareConfig(parseShareConfig(raw))
      expect(out).toMatchObject({ token: 'share_guard_token_1234', hasPassword: true })
      return out
    })
    checkGuard(outs, SHAPES.shareConfig, 'presentShareConfig')
  })

  it('presentHaSyncConfig 与 buildHaSyncSnapshot 剔除 tokenHash/敏感字段且默认拒绝未知键', () => {
    const haBindingShape: ShapeSpec = sh('pointId entityId domain room label')
    const haConfigShape: ShapeSpec = sh(
      'enabled hasToken tokenPrefix rotatedAt updatedAt bindings',
      {
        each: { bindings: haBindingShape },
      },
    )
    const haSnapshotShape: ShapeSpec = sh(
      'version projectId projectName updatedAt floorplan bindings cardConfig',
      {
        each: { bindings: haBindingShape },
        pick: { cardConfig: sh('type title demandRender') },
      },
    )
    const rawCfgs = SECRET_PAIRS.map((s) => ({
      enabled: true,
      tokenPrefix: 'ees_guard123',
      tokenHash: 'a'.repeat(64),
      rotatedAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
      bindings: [
        {
          pointId: 'pt-1',
          entityId: 'light.living_main',
          domain: 'light',
          room: '客厅',
          label: '客厅主灯',
          cost: s.cost,
          poisonKey: s.poisonStr,
        },
      ],
      accessToken: s.poisonStr,
      llat: s.poisonStr,
    }))
    const cfgOuts = rawCfgs.map((raw) => presentHaSyncConfig(parseHaSyncConfig(raw)))
    assertNonInterference(cfgOuts)
    for (const out of cfgOuts) {
      assertAllowedShape(out, haConfigShape, 'presentHaSyncConfig')
      assertZeroSecrets(out, ALL_SECRET_TOKENS, 'presentHaSyncConfig')
      expect('tokenHash' in out).toBe(false)
    }

    const snapOuts = cfgOuts.map((cfg) =>
      buildHaSyncSnapshot({
        projectId: 'proj-guard',
        projectName: '示例家',
        updatedAt: '2027-01-02T00:00:00.000Z',
        floorplan: {
          projectId: 'proj-guard',
          projectName: '示例家',
          shell: { walls: [{ id: 'w1', start: [0, 0], end: [4000, 0] }], openings: [] },
        },
        bindings: cfg.bindings,
      }),
    )
    assertNonInterference(snapOuts)
    for (const snap of snapOuts) {
      assertAllowedShape(snap, haSnapshotShape, 'buildHaSyncSnapshot')
      assertZeroSecrets(snap, ALL_SECRET_TOKENS, 'buildHaSyncSnapshot')
    }
  })
})
