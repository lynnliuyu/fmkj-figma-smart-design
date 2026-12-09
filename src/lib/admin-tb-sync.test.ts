import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

vi.mock('@/lib/workspace-access-server', () => ({
  checkWorkspaceAccess: async () => ({ ok: true }),
}))

import { ProductDetailDrawer } from '@/app/(frontend)/(workspace)/products/product-detail-drawer'
import { handleAdminProductTbGet, handleAdminProductTbSync } from '@/lib/admin-tb-sync'
import { toCatalogProduct } from '@/lib/cached-data'
import { presentProduct } from '@/lib/mp/present'
import type { Product } from '@/payload-types'

const BANNED_PUBLIC_WORDS = [
  '返佣',
  '返利',
  '返现',
  '分销',
  '联盟',
  '佣金',
  '推广',
  'tbItemId',
  'tbUrl',
  'tbTpwd',
  'tbSyncedAt',
  's.click.taobao.com',
  'uland.taobao.com',
] as const

const TEST_TB_CONFIG = {
  appKey: 'test-tb-key-000',
  appSecret: 'test-tb-secret-000',
  adzoneId: '100000000001',
}

function makeFakePayload(initial: Record<string, unknown>) {
  let doc = { ...initial }
  const calls: Array<{ op: string; args: Record<string, unknown> }> = []
  return {
    calls,
    readDoc: () => doc,
    payload: {
      findByID: async (args: Record<string, unknown>) => {
        calls.push({ op: 'findByID', args })
        return args.id === doc.id ? doc : null
      },
      create: async (args: Record<string, unknown>) => {
        calls.push({ op: 'create', args })
        return { id: 'media-tb-1', url: '/api/media/file/tb-demo.jpg', alt: 'demo' }
      },
      update: async (args: Record<string, unknown>) => {
        calls.push({ op: 'update', args })
        const data = (args.data ?? {}) as Record<string, unknown>
        doc = { ...doc, ...data }
        return doc
      },
    } as never,
  }
}

describe('handleAdminProductTbSync / Get 鉴权与行为边界 (#388)', () => {
  it('POST 跨站 Origin / Sec-Fetch-Site 返回 403', async () => {
    const req = new Request('https://app.example.com/api/admin/products/p1/tb-sync', {
      method: 'POST',
      headers: {
        host: 'app.example.com',
        origin: 'https://evil.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ input: '765432109876' }),
    })
    const res = await handleAdminProductTbSync(req, 'p1')
    expect(res.status).toBe(403)
  })

  it('未登录返回 401；普通 member 调用 GET 与 POST 均返回 403', async () => {
    const anonDeps = {
      authPayload: async () => ({ user: null }),
      getAppUser: async () => null,
    }
    const rAnonGet = await handleAdminProductTbGet(
      new Request('https://app.example.com/api/admin/products/p1/tb-sync', { method: 'GET' }),
      'p1',
      anonDeps,
    )
    expect(rAnonGet.status).toBe(401)

    const rAnonPost = await handleAdminProductTbSync(
      new Request('https://app.example.com/api/admin/products/p1/tb-sync', {
        method: 'POST',
        headers: { origin: 'https://app.example.com', 'content-type': 'application/json' },
        body: JSON.stringify({ input: '765432109876' }),
      }),
      'p1',
      anonDeps,
    )
    expect(rAnonPost.status).toBe(401)

    const memberDeps = {
      authPayload: async () => ({ user: { collection: 'users', email: 'member@fmkj.local' } }),
      getAppUser: async () => ({
        collection: 'users',
        email: 'member@fmkj.local',
        status: 'active',
      }),
      checkOperator: async () => false,
    }
    const rMemberGet = await handleAdminProductTbGet(
      new Request('https://app.example.com/api/admin/products/p1/tb-sync', { method: 'GET' }),
      'p1',
      memberDeps,
    )
    expect(rMemberGet.status).toBe(403)

    const rMemberPost = await handleAdminProductTbSync(
      new Request('https://app.example.com/api/admin/products/p1/tb-sync', {
        method: 'POST',
        headers: { origin: 'https://app.example.com', 'content-type': 'application/json' },
        body: JSON.stringify({ input: '765432109876' }),
      }),
      'p1',
      memberDeps,
    )
    expect(rMemberPost.status).toBe(403)
  })

  it('admin 支持手工保存与 TOP 同步写入 tb* 字段且绝不覆盖 price；返回值仅含 hasTaobao', async () => {
    const store = makeFakePayload({
      id: 'prod-tb-1',
      name: 'Aqara 零火双键开关',
      sku: 'AQ-SW-D1',
      price: 399,
      unit: '个',
      status: 'active',
      image: null,
      updatedAt: '2026-12-09T00:00:00.000Z',
    })
    const adminDeps = {
      authPayload: async () => ({ user: { collection: 'admins', email: 'boss@fmkj.local' } }),
      payload: store.payload,
      now: () => new Date('2026-12-09T10:00:00.000Z'),
    }

    // 1. 手工保存无需配置 TBK_MP_* 即可写入私有字段
    const manualRes = await handleAdminProductTbSync(
      new Request('https://app.example.com/api/admin/products/prod-tb-1/tb-sync', {
        method: 'POST',
        headers: { origin: 'https://app.example.com', 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'manual',
          tbItemId: 'https://detail.tmall.com/item.htm?id=812345678901',
          tbTpwd: '￥ManualDemo999￥',
        }),
      }),
      'prod-tb-1',
      adminDeps,
    )
    expect(manualRes.status).toBe(200)
    const manualBody = (await manualRes.json()) as {
      ok: boolean
      product: Record<string, unknown>
    }
    expect(manualBody.ok).toBe(true)
    expect(manualBody.product.price).toBe(399)
    expect(manualBody.product.hasTaobao).toBe(true)
    const productJson = JSON.stringify(manualBody.product)
    for (const secret of [
      'tbItemId',
      'tbUrl',
      'tbTpwd',
      'tbSyncedAt',
      '812345678901',
      'ManualDemo999',
    ]) {
      expect(productJson).not.toContain(secret)
    }

    // 2. TOP 同步模式：完整写入并保留 price=399 不被参考到手价覆盖
    const topRes = await handleAdminProductTbSync(
      new Request('https://app.example.com/api/admin/products/prod-tb-1/tb-sync', {
        method: 'POST',
        headers: { origin: 'https://app.example.com', 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'top',
          input: 'https://item.taobao.com/item.htm?id=765432109876',
        }),
      }),
      'prod-tb-1',
      {
        ...adminDeps,
        config: TEST_TB_CONFIG,
        fetchFn: async (url: string, init?: RequestInit) => {
          const body = new URLSearchParams(String(init?.body ?? ''))
          const method = body.get('method')
          if (method === 'taobao.tbk.item.info.upgrade.get') {
            return Response.json({
              results: [
                { item_id: '765432109876', price_promotion_info: { final_promotion_price: '199' } },
              ],
            })
          }
          if (method === 'taobao.tbk.spread.get') {
            return Response.json({
              results: { tbk_spread: [{ content: 'https://m.tb.cn/h.Top123', err_msg: 'OK' }] },
            })
          }
          if (method === 'taobao.tbk.tpwd.create') {
            return Response.json({ data: { model: '￥TopApiTpwd88￥' } })
          }
          throw new Error(`unexpected ${url}`)
        },
      },
    )
    expect(topRes.status).toBe(200)
    expect(store.readDoc().price).toBe(399)
    expect(store.readDoc().tbTpwd).toBe('￥TopApiTpwd88￥')
    expect(store.readDoc().tbUrl).toBe('https://m.tb.cn/h.Top123')

    // 3. 管理员 GET 可读回明文配置
    const getRes = await handleAdminProductTbGet(
      new Request('https://app.example.com/api/admin/products/prod-tb-1/tb-sync', {
        method: 'GET',
      }),
      'prod-tb-1',
      adminDeps,
    )
    expect(getRes.status).toBe(200)
    const getJson = (await getRes.json()) as Record<string, unknown>
    expect(getJson.tbTpwd).toBe('￥TopApiTpwd88￥')
    expect(getJson.tbUrl).toBe('https://m.tb.cn/h.Top123')
  })
})

describe('淘宝栏位双角色与公开投影零暴露 (#388)', () => {
  it('toCatalogProduct / presentProduct 与 ProductDetailDrawer 对普通成员零暴露且不渲染管理员区', () => {
    const raw = {
      id: 'prod-guard-tb',
      name: '米家智能浴霸',
      sku: 'MJ-YB-01',
      price: 699,
      unit: '台',
      status: 'active',
      tbItemId: '765432109876',
      tbUrl: 'https://s.click.taobao.com/SecretLink',
      tbTpwd: '￥SecretTpwdToken￥',
      tbSyncedAt: '2026-12-09T12:34:56.789Z',
      updatedAt: '2026-12-09T12:00:00.000Z',
      createdAt: '2026-12-09T12:00:00.000Z',
    } as unknown as Product

    const catalog = toCatalogProduct(raw)
    const mp = presentProduct(catalog, true)
    expect(catalog.hasTaobao).toBe(true)
    expect(mp.hasTaobao).toBe(true)

    const combinedJson = JSON.stringify({ catalog, mp })
    for (const secret of [
      '765432109876',
      'SecretLink',
      'SecretTpwdToken',
      '2026-12-09T12:34:56.789Z',
      ...BANNED_PUBLIC_WORDS,
    ]) {
      expect(combinedJson).not.toContain(secret)
    }

    const html = renderToStaticMarkup(
      React.createElement(ProductDetailDrawer, {
        product: catalog,
        canEdit: true,
        isAdmin: false,
        onClose: () => {},
        onSaved: () => {},
      }),
    )

    expect(html).toContain('已关联')
    expect(html).not.toContain('admin-tb-sync')
    for (const secret of [
      '765432109876',
      'SecretLink',
      'SecretTpwdToken',
      ...BANNED_PUBLIC_WORDS,
    ]) {
      expect(html).not.toContain(secret)
    }
  })
})
