import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { ProductDetailDrawer } from '@/app/(frontend)/(workspace)/products/product-detail-drawer'
import { Products } from '@/collections/Products'
import { handleAdminProductJdSync } from './admin-jd-sync'
import { toCatalogProduct } from './cached-data'
import { presentProduct } from './mp/present'
import { isWorkspaceProtectedPath } from './workspace-access'
import type { Product } from '@/payload-types'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

const BANNED_KEYWORDS = [
  'union-click',
  'u.jd.com',
  'search.jd.com',
  'jingfen',
  'jdAffiliateUrl',
  'jdItemId',
  'jdSkuId',
  'jdUrl',
  '返佣',
  '联盟',
  '佣金',
  '推广',
]

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
)

describe('handleAdminProductJdSync 鉴权与行为边界', () => {
  it('跨站 Origin / Sec-Fetch-Site 拒绝并返回 403', async () => {
    const req = new Request('https://www.fmkj.top/api/admin/products/p1/jd-sync', {
      method: 'POST',
      headers: {
        Host: 'www.fmkj.top',
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({ input: 'q8v_Demo123' }),
    })
    const res = await handleAdminProductJdSync(req, 'p1')
    expect(res.status).toBe(403)
  })

  it('未登录返回 401；普通 member 返回 403', async () => {
    const anonReq = new Request('https://www.fmkj.top/api/admin/products/p1/jd-sync', {
      method: 'POST',
      headers: { Host: 'www.fmkj.top', 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'q8v_Demo123' }),
    })
    const anonRes = await handleAdminProductJdSync(anonReq, 'p1', {
      authPayload: async () => ({ user: null }),
      getAppUser: async () => null,
    })
    expect(anonRes.status).toBe(401)

    const memberReq = new Request('https://www.fmkj.top/api/admin/products/p1/jd-sync', {
      method: 'POST',
      headers: { Host: 'www.fmkj.top', 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'q8v_Demo123' }),
    })
    const memberRes = await handleAdminProductJdSync(memberReq, 'p1', {
      authPayload: async () => ({ user: null }),
      getAppUser: async () => ({
        collection: 'users',
        email: 'integrator@example.com',
        status: 'active',
      }),
      checkOperator: async () => false,
    })
    expect(memberRes.status).toBe(403)
  })

  it('admin 同步落盘本地主图与私有链接、允许手填参考价且绝不覆盖 price，返回值不含私密字段', async () => {
    const captured: {
      savedPatch: Record<string, unknown> | null
      createdMediaFile: Record<string, unknown> | null
    } = { savedPatch: null, createdMediaFile: null }
    const mockPayload = {
      findByID: vi.fn(async () => ({
        id: 'p1',
        name: '客厅智能开关',
        sku: 'SW-01',
        price: 299,
        unit: '个',
        status: 'active',
        image: null,
        brand: { id: 'b1', name: 'Aqara', slug: 'aqara' },
        category: { id: 'c1', name: '开关', slug: 'switch' },
        updatedAt: '2026-12-07T00:00:00.000Z',
      })),
      create: vi.fn(
        async (args: { data: Record<string, unknown>; file?: Record<string, unknown> }) => {
          captured.createdMediaFile = args.file ?? null
          return {
            id: 'm1',
            url: '/api/media/file/jd-100012345678.png',
            filename: 'jd-100012345678.png',
            alt: args.data.alt,
          }
        },
      ),
      update: vi.fn(async (args: { data: Record<string, unknown> }) => {
        captured.savedPatch = args.data
        return {
          id: 'p1',
          name: '客厅智能开关',
          sku: 'SW-01',
          price: 299,
          marketPrice: args.data.marketPrice ?? null,
          unit: '个',
          status: 'active',
          jdSkuId: args.data.jdSkuId ?? null,
          jdItemId: args.data.jdItemId ?? null,
          jdAffiliateUrl: args.data.jdAffiliateUrl ?? null,
          image: {
            id: 'm1',
            url: '/api/media/file/jd-100012345678.png',
            filename: 'jd-100012345678.png',
            alt: '客厅智能开关',
          },
          brand: { id: 'b1', name: 'Aqara', slug: 'aqara' },
          category: { id: 'c1', name: '开关', slug: 'switch' },
          updatedAt: '2026-12-07T01:00:00.000Z',
        }
      }),
    }

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://api.jd.com/routerjson') {
        const method = new URLSearchParams(String(init?.body ?? '')).get('method')
        if (method === 'jd.union.open.goods.bigfield.query') {
          return Response.json({
            jd_union_open_goods_bigfield_query_responce: {
              queryResult: JSON.stringify({
                code: 200,
                data: [
                  {
                    mainSkuId: '100012345678',
                    imageInfo: {
                      imageList: [{ url: 'https://img14.360buyimg.com/n0/jfs/t1/1.png' }],
                    },
                  },
                ],
              }),
            },
          })
        }
        if (method === 'jd.union.open.promotion.common.get') {
          return Response.json({
            jd_union_open_promotion_common_get_responce: {
              getResult: JSON.stringify({
                code: 200,
                data: { clickURL: 'https://u.jd.com/HiddenClick123' },
              }),
            },
          })
        }
        return new Response('Forbidden', { status: 403 })
      }
      if (url === 'https://img14.360buyimg.com/n0/jfs/t1/1.png') {
        return new Response(TINY_PNG, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      return new Response('Unexpected', { status: 500 })
    })

    const req = new Request('https://www.fmkj.top/api/admin/products/p1/jd-sync', {
      method: 'POST',
      headers: { Host: 'www.fmkj.top', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: 'https://jingfen.jd.com/detail/q8v_Demo123.html',
        marketPrice: 249,
      }),
    })

    const res = await handleAdminProductJdSync(req, 'p1', {
      authPayload: async () => ({ user: { collection: 'admins', email: 'boss@fmkj.top' } }),
      config: { appKey: 'test-key', secretKey: 'test-sec', siteId: '999999' },
      fetchFn: fetchMock,
      payload: mockPayload as never,
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok: boolean
      product: Record<string, unknown>
      synced: { imageUpdated: boolean; affiliateUrlSaved: boolean; priceSynced: boolean }
    }
    expect(body.ok).toBe(true)
    expect(body.synced.imageUpdated).toBe(true)
    expect(body.synced.affiliateUrlSaved).toBe(true)
    expect(body.synced.priceSynced).toBe(false)

    // 关键写库与不外泄断言
    expect(captured.createdMediaFile?.mimetype).toBe('image/png')
    expect(captured.savedPatch?.jdAffiliateUrl).toBe('https://u.jd.com/HiddenClick123')
    expect(captured.savedPatch?.jdItemId).toBe('q8v_Demo123')
    expect(captured.savedPatch?.marketPrice).toBe(249)
    expect('price' in (captured.savedPatch ?? {})).toBe(false)
    expect(body.product.price).toBe(299)
    expect(body.product.hasJdLink).toBe(true)
    expect('jdAffiliateUrl' in body.product).toBe(false)
    expect('jdItemId' in body.product).toBe(false)
  })
})

describe('双角色与全链路零暴露校验', () => {
  it('Products.fields 中 jdItemId 与 jdAffiliateUrl 仅对 admins 可读写，对 member 与匿名全拒', () => {
    const collectFields = (fields: typeof Products.fields): typeof Products.fields =>
      fields.flatMap((f) =>
        'fields' in f && Array.isArray(f.fields) ? collectFields(f.fields) : [f],
      )
    const flat = collectFields(Products.fields)

    for (const name of ['jdItemId', 'jdAffiliateUrl'] as const) {
      const field = flat.find((f) => 'name' in f && f.name === name)
      expect(field).toBeDefined()
      if (!field || !('access' in field) || !field.access) continue
      const adminArg = { req: { user: { collection: 'admins' } } } as never
      const memberArg = { req: { user: { collection: 'users', status: 'active' } } } as never
      const anonArg = { req: { user: null } } as never
      expect(field.access.read?.(adminArg)).toBe(true)
      expect(field.access.update?.(adminArg)).toBe(true)
      expect(field.access.read?.(memberArg)).toBe(false)
      expect(field.access.create?.(memberArg)).toBe(false)
      expect(field.access.update?.(memberArg)).toBe(false)
      expect(field.access.read?.(anonArg)).toBe(false)
    }
  })

  it('toCatalogProduct 与 presentProduct 绝不下发 jdSkuId / jdUrl / jdItemId / jdAffiliateUrl 明文，只派生 hasJdLink', () => {
    const sampleSkuId = '100088899900'
    const rawDoc = {
      id: 'prod-1',
      name: '示例智能调光灯',
      sku: 'LT-100',
      price: 399,
      unit: '个',
      status: 'active',
      deviceType: 'light-dim',
      jdSkuId: sampleSkuId,
      jdUrl: 'https://search.jd.com/Search?keyword=%E7%A4%BA%E4%BE%8B%E7%81%AF',
      jdItemId: 'secret_item_abc',
      jdAffiliateUrl: 'https://union-click.jd.com/jdc?e=secret',
      updatedAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2026-12-07T00:00:00.000Z',
    } as unknown as Product

    const cat = toCatalogProduct(rawDoc)
    expect(cat.hasJdLink).toBe(true)
    expect('jdSkuId' in cat).toBe(false)
    expect('jdUrl' in cat).toBe(false)
    expect('jdItemId' in cat).toBe(false)
    expect('jdAffiliateUrl' in cat).toBe(false)

    const mpJson = JSON.stringify(presentProduct(cat, true))
    const catJson = JSON.stringify(cat)
    for (const text of [catJson, mpJson]) {
      expect(text).not.toContain(sampleSkuId)
      for (const word of BANNED_KEYWORDS) {
        expect(text).not.toContain(word)
      }
    }
  })

  it('ProductDetailDrawer 对普通成员不渲染管理员同步区与京东直连明文，外链统一指去 /go/p/[id]', () => {
    const sampleSkuId = '100088899900'
    const sample = toCatalogProduct({
      id: 'prod-99',
      name: '网关 Pro',
      sku: 'GW-99',
      price: 599,
      unit: '个',
      status: 'active',
      jdSkuId: sampleSkuId,
      jdUrl: 'https://search.jd.com/Search?keyword=gw99',
      jdAffiliateUrl: 'https://u.jd.com/MustNotAppear',
      updatedAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2026-12-07T00:00:00.000Z',
    } as unknown as Product)

    const html = renderToStaticMarkup(
      React.createElement(ProductDetailDrawer, {
        product: sample,
        canEdit: true,
        isAdmin: false,
        onClose: () => {},
        onSaved: () => {},
      }),
    )

    expect(html).toContain('href="/go/p/prod-99"')
    expect(html).toContain('去京东查看')
    expect(html).not.toContain('admin-jd-sync')
    expect(html).not.toContain(sampleSkuId)
    for (const word of BANNED_KEYWORDS) {
      expect(html).not.toContain(word)
    }
  })

  it('/go/p/[id] 不受桌面端门禁拦截，普通浏览器与业主可直接访问', () => {
    expect(isWorkspaceProtectedPath('/go/p/abc-123')).toBe(false)
  })
})
