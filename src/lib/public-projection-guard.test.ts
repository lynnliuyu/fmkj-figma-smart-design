/**
 * 运行时默认拒绝键白名单 + 金丝雀值零泄露门禁（Layer 2 · Issue #368 Phase A）。
 *
 * 绝不 mock 序列化器本身：直接调用真实公开投影/序列化函数，传入注入了高危隐私与返佣
 * 金丝雀值的测试数据，执行双重断言：
 *   1. 键级默认拒绝：输出对象（含嵌套子对象）每个键都必须落在显式短表 ALLOWED_*_KEYS 内；
 *   2. 值级金丝雀零泄露：JSON.stringify(output) 绝不包含任何金丝雀值（防止改名或塞进合法字段绕过）。
 */
import { describe, expect, it, vi } from 'vitest'

const CANARY_SKU = '998877665544'
const CANARY_JD_URL = 'https://item.jd.com/CANARY_JD_URL_99887766.html'
const CANARY_AFFILIATE_URL = 'https://u.jd.com/CANARY_AFF_99887766'
const CANARY_JD_ITEM = 'CANARY_JD_ITEM_99887766'
const CANARY_COST = 987654.32
const CANARY_MARGIN = 0.43219
const CANARY_POISON_STR = 'CANARY_SECRET_POISON_778899'
const CANARY_PHONE = 'CANARY_PHONE_13900001111'
const CANARY_NOTE = 'CANARY_INTERNAL_NOTE_887766'
const CANARY_PW_HASH = 'CANARY_PW_HASH_665544'

const ALL_CANARY_TOKENS = [
  CANARY_SKU,
  CANARY_JD_URL,
  'CANARY_JD_URL_99887766',
  CANARY_AFFILIATE_URL,
  'CANARY_AFF_99887766',
  CANARY_JD_ITEM,
  String(CANARY_COST),
  String(CANARY_MARGIN),
  CANARY_POISON_STR,
  CANARY_PHONE,
  CANARY_NOTE,
  CANARY_PW_HASH,
]

const mocks = vi.hoisted(() => ({
  getCatalog: vi.fn(),
  findQuotes: vi.fn(),
  findContracts: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: vi.fn(async ({ collection }: { collection: string }) => {
      if (collection === 'quotes') return { docs: mocks.findQuotes() }
      if (collection === 'contracts') return { docs: mocks.findContracts() }
      return { docs: [] }
    }),
  })),
}))

import * as cachedData from '@/lib/cached-data'
import { serializeExpressQuoteView } from '@/lib/express-plan'
import { handleGoProductRedirect } from '@/lib/jd-redirect'
import { presentProduct } from '@/lib/mp/present'
import { deriveHasJdLink } from '@/lib/product-jd'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import type { Product } from '@/payload-types'

// ─── 显式默认拒绝键白名单（任何新增未批准字段直接红灯） ──────────────────────

const ALLOWED_CATALOG_PRODUCT_KEYS = new Set([
  'id',
  'name',
  'shortName',
  'sku',
  'price',
  'marketPrice',
  'priceCheckedAt',
  'unit',
  'stock',
  'description',
  'platforms',
  'status',
  'deviceType',
  'jdPriceSyncedAt',
  'hasJdLink',
  'tags',
  'updatedAt',
  'brand',
  'category',
  'image',
  'searchText',
  'categorySlug',
])
const ALLOWED_CATALOG_BRAND_KEYS = new Set(['id', 'name', 'slug', 'logo'])
const ALLOWED_CATALOG_CATEGORY_KEYS = new Set(['id', 'name', 'slug'])
const ALLOWED_CATALOG_IMAGE_KEYS = new Set(['id', 'url', 'alt'])

const ALLOWED_MP_PRODUCT_KEYS = new Set([
  'id',
  'name',
  'shortName',
  'sku',
  'price',
  'unit',
  'status',
  'type',
  'brand',
  'brandLogo',
  'image',
  'platforms',
  'description',
  'stock',
  'tags',
])
const ALLOWED_MP_TYPE_KEYS = new Set(['value', 'name', 'category', 'color', 'marker'])

const ALLOWED_EXPRESS_QUOTE_KEYS = new Set([
  'id',
  'title',
  'role',
  'status',
  'pricingStatus',
  'productTotal',
  'total',
  'totalLabel',
  'pendingSelectionCount',
  'notes',
  'items',
])
const ALLOWED_EXPRESS_QUOTE_ITEM_KEYS = new Set([
  'id',
  'productId',
  'deviceType',
  'imageUrl',
  'name',
  'shortName',
  'sku',
  'unit',
  'quantity',
  'unitPrice',
  'subtotal',
  'priceLabel',
  'hasJdLink',
  'jdRedirectPath',
])

const ALLOWED_TWIN3D_ROOT_KEYS = new Set([
  'projectId',
  'projectName',
  'community',
  'platform',
  'sheet',
  'areas',
  'points',
  'quoteContext',
  'shell',
])
const ALLOWED_TWIN3D_SHEET_KEYS = new Set([
  'id',
  'name',
  'imageUrl',
  'width',
  'height',
  'x',
  'y',
  'mmPerUnit',
  'sourceWidth',
  'sourceHeight',
  'contentBox',
])
const ALLOWED_TWIN3D_AREA_KEYS = new Set([
  'id',
  'name',
  'areaType',
  'x',
  'y',
  'width',
  'height',
  'poly',
])
const ALLOWED_TWIN3D_POINT_KEYS = new Set([
  'id',
  'code',
  'deviceType',
  'productId',
  'productName',
  'productModel',
  'brandName',
  'productImageUrl',
  'categoryName',
  'unitPrice',
  'quoteId',
  'quoteItemId',
  'quoteQty',
  'coverageRadiusMm',
  'coverageAngleDeg',
  'areaId',
  'cx',
  'cy',
  'rx',
  'ry',
  'angle',
])
const ALLOWED_TWIN3D_QUOTE_CTX_KEYS = new Set([
  'hasQuote',
  'quoteId',
  'quoteName',
  'isFinalized',
  'lockDesignModes',
  'lockReason',
  'derivedLightingMode',
  'derivedAcMode',
])
const ALLOWED_TWIN3D_SHELL_KEYS = new Set([
  'backdrop2d',
  'walls',
  'openings',
  'rooms',
  'furniture',
  'zoneInvocations',
  'lightingDesignMode',
  'acDesignMode',
])

function assertObjectKeysAllowed(
  value: unknown,
  allowedKeys: Set<string>,
  label: string,
): Record<string, unknown> {
  expect(value, `${label} 必须为非空对象`).toBeTypeOf('object')
  expect(value, `${label} 不可为 null`).not.toBeNull()
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    expect(allowedKeys.has(key), `${label} 出现未列入 ALLOWED_PUBLIC_KEYS 的键 "${key}"`).toBe(true)
  }
  return record
}

function assertZeroCanaries(value: unknown, label: string) {
  const serialized = JSON.stringify(value)
  for (const canary of ALL_CANARY_TOKENS) {
    expect(serialized.includes(canary), `${label} 序列化结果泄露金丝雀值 "${canary}"`).toBe(false)
  }
}

function makePoisonedProductDoc() {
  return {
    id: 'prod-guard-1',
    name: '智能开关（公开名）',
    shortName: '智能开关',
    sku: 'SW-PUB-01',
    price: 299,
    marketPrice: 359,
    priceCheckedAt: '2026-12-08T00:00:00.000Z',
    cost: CANARY_COST,
    grossMargin: CANARY_MARGIN,
    costSettings: { margin: CANARY_MARGIN, poison: CANARY_POISON_STR },
    jdSkuId: CANARY_SKU,
    jdUrl: CANARY_JD_URL,
    jdItemId: CANARY_JD_ITEM,
    jdAffiliateUrl: CANARY_AFFILIATE_URL,
    internalPoisonField: CANARY_POISON_STR,
    unit: '个',
    stock: 10,
    description: '公开商品说明',
    platforms: ['apple', 'xiaomi'],
    status: 'active',
    deviceType: 'switch-2',
    jdPriceSyncedAt: '2026-12-08T00:00:00.000Z',
    tags: ['墙面'],
    updatedAt: '2026-12-08T00:00:00.000Z',
    createdAt: '2026-12-08T00:00:00.000Z',
    brand: { id: 'b-1', name: 'Aqara', slug: 'aqara', logo: { url: '/media/aqara.png' } },
    category: { id: 'c-1', name: '开关照明', slug: 'lighting' },
    image: { id: 'm-1', url: '/media/sw.png', alt: '智能开关' },
  } as unknown as Product
}

describe('公开载荷双层默认拒绝 + 金丝雀零泄露门禁', () => {
  it('toCatalogProduct 输出严格命中白名单且零金丝雀泄露', () => {
    const projected = cachedData.toCatalogProduct(makePoisonedProductDoc())
    const rec = assertObjectKeysAllowed(projected, ALLOWED_CATALOG_PRODUCT_KEYS, 'toCatalogProduct')
    if (rec.brand)
      assertObjectKeysAllowed(rec.brand, ALLOWED_CATALOG_BRAND_KEYS, 'toCatalogProduct.brand')
    if (rec.category)
      assertObjectKeysAllowed(
        rec.category,
        ALLOWED_CATALOG_CATEGORY_KEYS,
        'toCatalogProduct.category',
      )
    if (rec.image)
      assertObjectKeysAllowed(rec.image, ALLOWED_CATALOG_IMAGE_KEYS, 'toCatalogProduct.image')
    expect(rec.hasJdLink).toBe(true)
    assertZeroCanaries(projected, 'toCatalogProduct')
  })

  it('presentProduct (摘要与详情) 输出严格命中白名单且零金丝雀泄露', () => {
    const catalogItem = cachedData.toCatalogProduct(makePoisonedProductDoc())
    const poisonedCatalog = {
      ...catalogItem,
      jdSkuId: CANARY_SKU,
      jdUrl: CANARY_JD_URL,
      jdAffiliateUrl: CANARY_AFFILIATE_URL,
      cost: CANARY_COST,
      grossMargin: CANARY_MARGIN,
      extraPoison: CANARY_POISON_STR,
    } as unknown as cachedData.CatalogProduct

    for (const detail of [false, true]) {
      const mp = presentProduct(poisonedCatalog, detail)
      const rec = assertObjectKeysAllowed(mp, ALLOWED_MP_PRODUCT_KEYS, `presentProduct(${detail})`)
      assertObjectKeysAllowed(rec.type, ALLOWED_MP_TYPE_KEYS, `presentProduct(${detail}).type`)
      assertZeroCanaries(mp, `presentProduct(${detail})`)
    }
  })

  it('serializeExpressQuoteView (owner & integrator) 严格命中白名单且零金丝雀泄露', () => {
    const catalogItem = cachedData.toCatalogProduct(makePoisonedProductDoc())
    const catalogById = new Map([[catalogItem.id, catalogItem]])
    const quote = {
      id: 'q-guard-1',
      title: '公开报价单',
      status: 'draft',
      notes: null,
      cost: CANARY_COST,
      grossMargin: CANARY_MARGIN,
      items: [
        {
          id: 'qi-1',
          product: 'prod-guard-1',
          deviceType: 'switch-2',
          name: '智能开关',
          sku: 'SW-PUB-01',
          unit: '个',
          quantity: 2,
          price: 299,
          cost: CANARY_COST,
          grossMargin: CANARY_MARGIN,
          jdSkuId: CANARY_SKU,
          jdUrl: CANARY_JD_URL,
          jdAffiliateUrl: CANARY_AFFILIATE_URL,
          poisonKey: CANARY_POISON_STR,
        },
      ],
    }

    for (const role of ['owner', 'integrator'] as const) {
      const view = serializeExpressQuoteView({
        role,
        quote: quote as never,
        catalogById,
      })
      const rootRec = assertObjectKeysAllowed(
        view,
        ALLOWED_EXPRESS_QUOTE_KEYS,
        `serializeExpressQuoteView(${role})`,
      )
      for (const item of rootRec.items as unknown[]) {
        assertObjectKeysAllowed(
          item,
          ALLOWED_EXPRESS_QUOTE_ITEM_KEYS,
          `serializeExpressQuoteView(${role}).items[*]`,
        )
      }
      if (role === 'owner') {
        expect(view.items[0]?.hasJdLink).toBe(true)
        expect(view.items[0]?.jdRedirectPath).toBe('/go/p/prod-guard-1')
      } else {
        expect(view.items[0]?.unitPrice).toBeNull()
        expect(view.items[0]?.hasJdLink).toBe(false)
        expect(view.items[0]?.jdRedirectPath).toBeNull()
      }
      assertZeroCanaries(view, `serializeExpressQuoteView(${role})`)
    }
  })

  it('assembleProjectTwinPayload (redactForShare=true) 严格命中白名单且零金丝雀泄露', async () => {
    const poisonedCatalog = cachedData.toCatalogProduct(makePoisonedProductDoc())
    vi.spyOn(cachedData, 'getCatalog').mockResolvedValueOnce([poisonedCatalog])
    mocks.findQuotes.mockReturnValueOnce([
      {
        id: 'q-twin-1',
        title: '分享报价单',
        status: 'accepted',
        updatedAt: '2026-12-08T00:00:00.000Z',
        cost: CANARY_COST,
        items: [
          {
            id: 'qi-1',
            product: 'prod-guard-1',
            deviceType: 'switch-2',
            name: '智能开关',
            sku: 'SW-PUB-01',
            price: 299,
            quantity: 1,
            cost: CANARY_COST,
            jdSkuId: CANARY_SKU,
            jdAffiliateUrl: CANARY_AFFILIATE_URL,
          },
        ],
      },
    ])
    mocks.findContracts.mockReturnValueOnce([{ quote: 'q-twin-1' }])

    const payload = await assembleProjectTwinPayload({
      redactForShare: true,
      project: {
        id: 'proj-guard-1',
        name: '公开 3D 示例空间',
        community: '示例小区',
        platform: 'apple',
        customerPhone: CANARY_PHONE,
        notes: CANARY_NOTE,
        needSummary: { secret: CANARY_POISON_STR },
        shareConfig: { passwordHash: CANARY_PW_HASH },
        costSettings: { margin: CANARY_MARGIN },
        defaultProducts: {},
        pointMap: {
          elements: [
            {
              id: 'pt-1',
              type: 'ellipse',
              x: 100,
              y: 120,
              width: 24,
              height: 24,
              customData: {
                kind: 'smart-device-point',
                code: 'SW-01',
                deviceType: 'switch-2',
                productId: 'prod-guard-1',
              },
            },
          ],
          files: {},
        },
        twin3d: {
          walls: [{ id: 'w1', start: [0, 0], end: [4000, 0] }],
          openings: [],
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
            },
          ],
          furniture: [],
        },
      } as never,
    })

    expect(payload).not.toBeNull()
    const rootRec = assertObjectKeysAllowed(
      payload,
      ALLOWED_TWIN3D_ROOT_KEYS,
      'assembleProjectTwinPayload',
    )
    if (rootRec.sheet) {
      assertObjectKeysAllowed(rootRec.sheet, ALLOWED_TWIN3D_SHEET_KEYS, 'twin3d.sheet')
    }
    for (const area of rootRec.areas as unknown[]) {
      assertObjectKeysAllowed(area, ALLOWED_TWIN3D_AREA_KEYS, 'twin3d.areas[*]')
    }
    for (const pt of rootRec.points as unknown[]) {
      assertObjectKeysAllowed(pt, ALLOWED_TWIN3D_POINT_KEYS, 'twin3d.points[*]')
    }
    assertObjectKeysAllowed(
      rootRec.quoteContext,
      ALLOWED_TWIN3D_QUOTE_CTX_KEYS,
      'twin3d.quoteContext',
    )
    assertObjectKeysAllowed(rootRec.shell, ALLOWED_TWIN3D_SHELL_KEYS, 'twin3d.shell')
    assertZeroCanaries(payload, 'assembleProjectTwinPayload')
  })

  it('deriveHasJdLink 与 handleGoProductRedirect 严格只吐布尔或受限 302 头，绝不吐原始秘密对象', async () => {
    const flag = deriveHasJdLink({
      jdAffiliateUrl: CANARY_AFFILIATE_URL,
      jdUrl: CANARY_JD_URL,
      jdSkuId: CANARY_SKU,
      cost: CANARY_COST,
      grossMargin: CANARY_MARGIN,
    } as never)
    expect(typeof flag).toBe('boolean')
    expect(flag).toBe(true)

    const res = await handleGoProductRedirect('prod-guard-1', async () => ({
      status: 'active',
      jdAffiliateUrl: CANARY_AFFILIATE_URL,
      jdUrl: CANARY_JD_URL,
      jdSkuId: CANARY_SKU,
    }))
    expect(res.status).toBe(302)
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(await res.text()).toBe('')
  })
})
