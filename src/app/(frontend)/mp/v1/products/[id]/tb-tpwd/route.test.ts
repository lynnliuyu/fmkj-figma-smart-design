import { readFileSync } from 'node:fs'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ findByID: vi.fn() }))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({ findByID: mocks.findByID })),
}))

import { handleMpProductTaobaoTpwd } from '@/lib/product-tb'
import { isWorkspaceProtectedPath } from '@/lib/workspace-access'
import { GET } from './route'

const BANNED_WX_REVIEW_WORDS = ['返利', '返现', '佣金', '分销'] as const

describe('/mp/v1/products/[id]/tb-tpwd 按需口令接口 (#388)', () => {
  it('在售且存在合法 tbTpwd 时返回 200 { ok: true, tpwd, productName } 及三项隐私响应头', async () => {
    const res = await handleMpProductTaobaoTpwd('prod-tb-1', async () => ({
      name: 'Aqara 智能窗帘电机 C3',
      status: 'active',
      tbTpwd: '87￥ CZ0001 AqaraDemo88 ￥',
    }))

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')

    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual({
      ok: true,
      tpwd: '87￥ CZ0001 AqaraDemo88 ￥',
      productName: 'Aqara 智能窗帘电机 C3',
    })
    expect(Object.keys(body).sort()).toEqual(['ok', 'productName', 'tpwd'])
  })

  it('未上架、缺失或未配置口令一律返回 404 且同样附带三项隐私响应头', async () => {
    for (const lookup of [
      async () => null,
      async () => ({ name: '下架产品', status: 'inactive', tbTpwd: '￥ValidTpwd￥' }),
      async () => ({ name: '无口令产品', status: 'active', tbTpwd: null }),
      async () => ({ name: '空口令产品', status: 'active', tbTpwd: '   ' }),
    ]) {
      const res = await handleMpProductTaobaoTpwd('prod-probe', lookup)
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    }

    const badId = await handleMpProductTaobaoTpwd('../etc/passwd', async () => null)
    expect(badId.status).toBe(404)
    expect(badId.headers.get('Cache-Control')).toBe('no-store')
  })

  it('路由 GET(request, { params }) 真实调用 Payload 仅查询 name/status/tbTpwd 且返回三隐私头', async () => {
    mocks.findByID.mockResolvedValueOnce({
      id: 'prod-tb-route-1',
      name: 'Aqara 门锁 U200',
      status: 'active',
      tbTpwd: '￥RouteTest888￥',
    })
    const res = await GET(
      new Request('https://example.com/mp/v1/products/prod-tb-route-1/tb-tpwd'),
      {
        params: Promise.resolve({ id: 'prod-tb-route-1' }),
      },
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(await res.json()).toEqual({
      ok: true,
      tpwd: '￥RouteTest888￥',
      productName: 'Aqara 门锁 U200',
    })
    expect(mocks.findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'products',
        id: 'prod-tb-route-1',
        select: { name: true, status: true, tbTpwd: true },
      }),
    )
  })

  it('路由不受桌面端门禁拦截，可供小程序业主直连', () => {
    expect(isWorkspaceProtectedPath('/mp/v1/products/prod-tb-1/tb-tpwd')).toBe(false)
  })
})

describe('微信小程序业主侧 need-result「复制淘宝同款口令」链路与审核合规 (#388)', () => {
  it('WXML 严格绑定 hasTaobao 且仅展示合规文案，零违禁词与私密键', () => {
    const wxml = readFileSync(
      path.resolve(process.cwd(), 'miniprogram/pages/need-result/index.wxml'),
      'utf8',
    )
    const js = readFileSync(
      path.resolve(process.cwd(), 'miniprogram/pages/need-result/index.js'),
      'utf8',
    )

    expect(wxml).toContain('item.recommendation && item.recommendation.hasTaobao')
    expect(wxml).toContain('复制淘宝同款口令')
    expect(wxml).toContain('bindtap="copyTaobaoTpwd"')
    expect(js).toContain('已复制淘口令，打开手机淘宝即可查看同款')

    for (const src of [wxml, js]) {
      for (const word of [...BANNED_WX_REVIEW_WORDS, 'tbItemId', 'tbUrl', 'tbTpwd', 'tbSyncedAt']) {
        expect(src).not.toContain(word)
      }
    }
  })

  it('执行 need-result 页面源码 copyTaobaoTpwd：拉取接口并写入剪贴板，弹出合规提示', async () => {
    const requestMock = vi.fn(async (url: string) => {
      expect(url).toBe('/products/prod-tb-99/tb-tpwd')
      return { ok: true, tpwd: '￥WxClipboard88￥', productName: '网关 M3' }
    })
    const setClipboardData = vi.fn(({ data, success }: { data: string; success?: () => void }) => {
      expect(data).toBe('￥WxClipboard88￥')
      success?.()
    })
    const showToast = vi.fn()
    const pageConfig: Record<string, any> = {}
    const code = readFileSync(
      path.resolve(process.cwd(), 'miniprogram/pages/need-result/index.js'),
      'utf8',
    )

    runInNewContext(code, {
      Page: (c: Record<string, any>) => {
        Object.assign(pageConfig, c, {
          data: { ...(c.data ?? {}) },
          setData(patch: object) {
            Object.assign(this.data, patch)
          },
        })
      },
      wx: {
        setClipboardData,
        showToast,
        getStorageSync: () => '',
      },
      getCurrentPages: () => [],
      require: (id: string) => {
        if (id.endsWith('utils/request')) return { request: requestMock, toast: vi.fn() }
        if (id.endsWith('utils/identity')) {
          return {
            clearOwnerNeedToken: vi.fn(),
            ownerNeedToken: () => '',
            ownerShare: () => ({}),
            isOwner: () => true,
          }
        }
        if (id.endsWith('utils/format')) return { feeView: vi.fn(), yuan: (n: number) => `¥${n}` }
        if (id.endsWith('utils/tabbar-sync')) return { syncTabBar: vi.fn() }
        throw new Error(`unexpected require: ${id}`)
      },
    })

    await pageConfig.copyTaobaoTpwd({
      currentTarget: { dataset: { productId: 'prod-tb-99' } },
    })

    expect(requestMock).toHaveBeenCalledTimes(1)
    expect(setClipboardData).toHaveBeenCalledTimes(1)
    expect(showToast).toHaveBeenCalledWith({
      title: '已复制淘口令，打开手机淘宝即可查看同款',
      icon: 'none',
      duration: 2800,
    })
    expect(pageConfig.data.copyingTpwdId).toBe('')
  })
})
