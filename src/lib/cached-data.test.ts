import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CACHE_TAGS } from '@/lib/cache-tags'
import { invalidateTag } from '@/lib/memo-cache'
import type { Brand, Category, Media, Product, User } from '@/payload-types'

type FindCall = {
  collection: string
  depth?: number
  limit?: number
  pagination?: boolean
  overrideAccess?: boolean
  user?: unknown
  where?: Record<string, unknown>
  select?: Record<string, unknown>
}

const mocks = vi.hoisted(() => ({
  products: [] as Record<string, unknown>[],
  brands: [] as Record<string, unknown>[],
  categories: [] as Record<string, unknown>[],
  media: [] as Record<string, unknown>[],
  calls: [] as FindCall[],
  failProductsOnce: false,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    find: vi.fn(async (args: FindCall) => {
      mocks.calls.push(args)
      if (args.collection === 'products') {
        if (mocks.failProductsOnce) {
          mocks.failProductsOnce = false
          throw new Error('simulated transient db blip')
        }
        return { docs: mocks.products }
      }
      if (args.collection === 'brands') return { docs: mocks.brands }
      if (args.collection === 'categories') return { docs: mocks.categories }
      if (args.collection === 'media') {
        const inIds = (args.where as { id?: { in?: (string | number)[] } } | undefined)?.id?.in
        if (Array.isArray(inIds)) {
          const wanted = new Set(inIds.map(String))
          return { docs: mocks.media.filter((m) => wanted.has(String(m.id))) }
        }
        return { docs: mocks.media }
      }
      return { docs: [] }
    }),
  })),
}))

import {
  CATALOG_CACHE_TTL_MS,
  getBrands,
  getCatalog,
  getHomeHubSnapshot,
  getPublicCatalogViewData,
  getPublicPlannerCatalog,
  loadCatalog,
  toCatalogProduct,
} from '@/lib/cached-data'

function seedFixtures() {
  mocks.media = [
    { id: 101, url: '/api/media/file/brand-xiaomi.svg', filename: 'brand-xiaomi.svg', alt: '小米' },
    { id: 102, url: null, filename: 'brand-aqara logo.svg', alt: 'Aqara' },
    { id: 201, url: '/api/media/file/dl-t3.png', filename: 'dl-t3.png', alt: 'T3 筒灯主图' },
    { id: 202, url: null, filename: 'sw-2.png', alt: null },
    { id: 203, url: '/api/media/file/empty-alt.png', filename: 'empty-alt.png', alt: '' },
  ]
  mocks.brands = [
    { id: 11, name: 'Yeelight', slug: 'yeelight', logo: 101 },
    { id: 12, name: 'Aqara', slug: 'aqara', logo: 102 },
    { id: 13, name: '无Logo品牌', slug: 'no-logo', logo: null },
  ]
  mocks.categories = [
    { id: 21, name: '智能照明', slug: 'lighting', sortOrder: 1 },
    { id: 22, name: '智能开关', slug: 'switch', sortOrder: 2 },
  ]
  mocks.products = [
    {
      id: 1,
      name: 'Yeelight T3 智能筒灯',
      shortName: 'T3 筒灯',
      sku: 'YL-T3',
      price: 129,
      marketPrice: 119,
      priceCheckedAt: '2026-12-20T00:00:00.000Z',
      unit: '套',
      stock: 50,
      description: '防眩深杯射灯',
      platforms: ['米家'],
      status: 'active',
      deviceType: 'downlight',
      jdPriceSyncedAt: '2026-12-20T00:00:00.000Z',
      jdAffiliateUrl: 'https://u.jd.com/test1',
      jdSkuId: '10001',
      tbTpwd: '￥abc123￥',
      tbItemId: '70001',
      tags: ['热销'],
      updatedAt: '2026-12-25T00:00:00.000Z',
      brand: 11,
      category: 21,
      image: 201,
    },
    {
      id: 2,
      name: 'Aqara D1 双键零火开关',
      shortName: '   ',
      sku: 'AQ-D1-2',
      price: 169,
      marketPrice: null,
      unit: '个',
      stock: null,
      description: null,
      platforms: ['Apple Home', '米家'],
      status: 'active',
      deviceType: 'switch-2',
      tags: [],
      updatedAt: '2026-12-25T00:00:00.000Z',
      brand: 12,
      category: 22,
      image: 202,
    },
    {
      id: 3,
      name: '共享图且空 alt 产品',
      sku: 'SH-03',
      price: 89,
      unit: '个',
      platforms: ['米家'],
      status: 'active',
      deviceType: 'downlight',
      updatedAt: '2026-12-25T00:00:00.000Z',
      brand: 13,
      category: null,
      image: 203,
    },
    {
      id: 4,
      name: '复用 201 图片的下架产品',
      sku: 'OFF-04',
      price: 99,
      unit: '个',
      platforms: ['米家'],
      status: 'inactive',
      deviceType: 'downlight',
      updatedAt: '2026-12-25T00:00:00.000Z',
      brand: null,
      category: 21,
      image: 201,
    },
  ]
}

describe('cached-data Wave 2B-1 (depth: 0 等价性 + 10 分钟 TTL + 派生缓存失效)', () => {
  beforeEach(() => {
    mocks.calls = []
    mocks.failProductsOnce = false
    invalidateTag(CACHE_TAGS.catalog)
    seedFixtures()
  })

  afterEach(() => {
    invalidateTag(CACHE_TAGS.catalog)
  })

  it('loadCatalog() 使用 depth: 0 + 并行批量媒体组装，输出与 depth: 2 填充后的 toCatalogProduct 100% 字节一致', async () => {
    expect(CATALOG_CACHE_TTL_MS).toBe(600_000)

    const mediaById = new Map(mocks.media.map((m) => [String(m.id), m as unknown as Media]))
    const brandById = new Map(
      mocks.brands.map((b) => [
        String(b.id),
        {
          ...b,
          logo: b.logo != null ? (mediaById.get(String(b.logo)) ?? null) : null,
        } as unknown as Brand,
      ]),
    )
    const categoryById = new Map(
      mocks.categories.map((c) => [String(c.id), c as unknown as Category]),
    )

    // 构造旧 depth: 2 风格的完全填充 Product 文档并用 toCatalogProduct 生成真值基线
    const expected = mocks.products.map((raw) =>
      toCatalogProduct({
        ...raw,
        brand: raw.brand != null ? (brandById.get(String(raw.brand)) ?? null) : null,
        category: raw.category != null ? (categoryById.get(String(raw.category)) ?? null) : null,
        image: raw.image != null ? (mediaById.get(String(raw.image)) ?? null) : null,
      } as unknown as Product),
    )

    const actual = await loadCatalog()

    // 1. 严格字节级等价
    expect(actual).toStrictEqual(expected)
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected))

    // 2. 全部查询严格为 depth: 0，且 product media 查询去重为 [201, 202, 203]
    expect(mocks.calls.length).toBeGreaterThanOrEqual(4)
    for (const call of mocks.calls) {
      expect(call.depth).toBe(0)
    }
    const productMediaCall = mocks.calls.find(
      (c) =>
        c.collection === 'media' &&
        Array.isArray((c.where as { id?: { in?: unknown[] } } | undefined)?.id?.in) &&
        (c.where as { id: { in: unknown[] } }).id.in.includes(201),
    )
    expect(productMediaCall).toBeDefined()
    expect((productMediaCall!.where as { id: { in: unknown[] } }).id.in).toEqual([201, 202, 203])
    expect(productMediaCall!.select).toEqual({ url: true, filename: true, alt: true })

    // 3. 传 user 时对全部 depth: 0 查询透传 overrideAccess: false，且不查询 jdAffiliateUrl / tbTpwd
    mocks.calls = []
    const fakeUser = { id: 'u-1', email: 'member@fmkj.top' } as unknown as User
    const userScoped = await loadCatalog(fakeUser)
    expect(userScoped).toHaveLength(4)
    for (const call of mocks.calls) {
      expect(call.depth).toBe(0)
      expect(call.overrideAccess).toBe(false)
      expect(call.user).toBe(fakeUser)
    }
    const prodCall = mocks.calls.find((c) => c.collection === 'products')!
    expect(prodCall.select?.jdAffiliateUrl).toBeUndefined()
    expect(prodCall.select?.tbTpwd).toBeUndefined()
  })

  it('派生缓存 getPublicPlannerCatalog / getHomeHubSnapshot / getPublicCatalogViewData 命中 0 次额外查库且随 CACHE_TAGS.catalog 即时失效', async () => {
    // 追加 10 款照明在售产品验证 O(N) 预分组 total 与 shown<=8 截断精确一致
    for (let i = 10; i < 20; i += 1) {
      mocks.products.push({
        id: i,
        name: `射灯 ${i}`,
        sku: `SP-${i}`,
        price: 100 + i,
        unit: '套',
        platforms: ['米家'],
        status: 'active',
        deviceType: 'spotlight',
        updatedAt: '2026-12-25T00:00:00.000Z',
        brand: 11,
        category: 21,
        image: 201,
      })
    }

    const [planner1, home1, view1] = await Promise.all([
      getPublicPlannerCatalog(),
      getHomeHubSnapshot(),
      getPublicCatalogViewData(),
    ])
    const callsAfterWarmup = mocks.calls.length

    expect(planner1).toHaveLength(13) // 3 active + 10 active spotlights (inactive #4 excluded)
    expect(home1.activeCatalogCount).toBe(13)
    expect(home1.ecosystemCounts.mijia).toBe(13)
    expect(home1.demos).toHaveLength(2)
    expect(view1.activeCount).toBe(13)
    expect(view1.brandCount).toBe(3)
    expect(view1.groupsBySlug.lighting?.total).toBe(12) // #1, #3, #10..#19
    expect(view1.groupsBySlug.lighting?.shown).toHaveLength(8)
    expect(view1.groupsBySlug.switch?.total).toBe(1)

    // 返回的外层数组与分桶容器已冻结，防止调用方误改进程内 10 分钟缓存
    expect(Object.isFrozen(planner1)).toBe(true)
    expect(Object.isFrozen(home1)).toBe(true)
    expect(Object.isFrozen(home1.ecosystemCounts)).toBe(true)
    expect(Object.isFrozen(home1.demos)).toBe(true)
    expect(Object.isFrozen(view1)).toBe(true)
    expect(Object.isFrozen(view1.groupsBySlug)).toBe(true)
    expect(Object.isFrozen(view1.groupsBySlug.lighting)).toBe(true)
    expect(Object.isFrozen(view1.groupsBySlug.lighting?.shown)).toBe(true)

    // 再次调用全部命中进程内派生缓存：0 次 DB 查询且返回同一缓存对象
    const [catalog2, brands2, planner2, home2, view2] = await Promise.all([
      getCatalog(),
      getBrands(),
      getPublicPlannerCatalog(),
      getHomeHubSnapshot(),
      getPublicCatalogViewData(),
    ])
    expect(mocks.calls.length).toBe(callsAfterWarmup)
    expect(catalog2).toHaveLength(14)
    expect(brands2).toHaveLength(3)
    expect(planner2).toBe(planner1)
    expect(home2).toBe(home1)
    expect(view2).toBe(view1)

    // 模拟写库触发 expireTag(CACHE_TAGS.catalog)：所有派生缓存立即失效并读取新数据
    mocks.products.push({
      id: 99,
      name: '华为鸿蒙智能面板',
      sku: 'HW-P1',
      price: 399,
      unit: '个',
      platforms: ['华为'],
      status: 'active',
      deviceType: 'switch-3',
      updatedAt: '2026-12-30T00:00:00.000Z',
      brand: 13,
      category: 22,
      image: null,
    })
    invalidateTag(CACHE_TAGS.catalog)

    const [home3, view3, planner3] = await Promise.all([
      getHomeHubSnapshot(),
      getPublicCatalogViewData(),
      getPublicPlannerCatalog(),
    ])
    expect(mocks.calls.length).toBeGreaterThan(callsAfterWarmup)
    expect(home3.activeCatalogCount).toBe(14)
    expect(home3.ecosystemCounts.harmony).toBe(1)
    expect(view3.activeCount).toBe(14)
    expect(view3.groupsBySlug.switch?.total).toBe(2)
    expect(planner3).toHaveLength(14)
  })

  it('瞬时断库异常不会被 10 分钟缓存毒化，下次请求立即恢复', async () => {
    mocks.failProductsOnce = true
    await expect(getHomeHubSnapshot()).rejects.toThrow('simulated transient db blip')

    const recovered = await getHomeHubSnapshot()
    expect(recovered.activeCatalogCount).toBe(3)
  })
})
