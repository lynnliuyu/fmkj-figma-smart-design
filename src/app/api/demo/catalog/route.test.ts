import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCatalog: vi.fn(),
}))

vi.mock('@/lib/cached-data', () => ({
  getCatalog: mocks.getCatalog,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

import { GET } from '@/app/api/demo/catalog/route'

const RAW_CATALOG = [
  {
    id: 'p-dl-1',
    name: 'Yeelight T3 智能筒灯',
    shortName: 'T3 筒灯',
    sku: 'YL-T3',
    deviceType: 'downlight',
    price: 129,
    costPrice: 58,
    unit: '套',
    status: 'active',
    brand: { id: 'b-1', name: 'Yeelight' },
    image: { id: 'm-1', url: '/api/media/file/t3.png' },
    hasJdLink: true,
    jdLink: 'https://union-click.jd.com/secret-raw-url',
    hasTaobaoUrl: true,
    taobaoUrl: 'https://s.click.taobao.com/secret-raw-url',
    hasTaobao: true,
    taobaoTpwd: '￥SECRET_TPWD￥',
    platforms: ['米家'],
  },
  {
    id: 'p-dl-2',
    name: 'Aqara 筒灯 T2',
    shortName: 'Aqara T2',
    sku: 'AQ-T2',
    deviceType: 'downlight',
    price: 199,
    costPrice: 90,
    unit: '套',
    status: 'active',
    brand: { id: 'b-2', name: 'Aqara' },
    image: { id: 'm-2', url: '/api/media/file/t2.png' },
    hasJdLink: false,
    hasTaobaoUrl: false,
    hasTaobao: false,
    platforms: ['Aqara'],
  },
  {
    id: 'p-inactive',
    name: '下架筒灯',
    sku: 'OFF-1',
    deviceType: 'downlight',
    price: 99,
    costPrice: 40,
    unit: '套',
    status: 'inactive',
    brand: { id: 'b-1', name: 'Yeelight' },
  },
  {
    id: 'p-unused-vrf',
    name: '无关 VRF 控制器',
    sku: 'VRF-999',
    deviceType: 'vrf-controller',
    price: 1299,
    costPrice: 700,
    unit: '台',
    status: 'active',
    brand: { id: 'b-3', name: '大金' },
  },
]

describe('GET /api/demo/catalog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getCatalog.mockResolvedValue(RAW_CATALOG)
  })

  it('拒绝非法 house / eco / deviceType 参数（400）', async () => {
    for (const url of [
      'http://localhost:3000/api/demo/catalog',
      'http://localhost:3000/api/demo/catalog?house=999',
      'http://localhost:3000/api/demo/catalog?house=110&eco=knx',
      'http://localhost:3000/api/demo/catalog?house=110&deviceType=Bad_Type!',
      `http://localhost:3000/api/demo/catalog?house=110&deviceType=${'a'.repeat(65)}`,
    ]) {
      const res = await GET(new Request(url))
      expect(res.status, url).toBe(400)
      expect(mocks.getCatalog).not.toHaveBeenCalled()
    }
  })

  it('合法请求返回 200 白名单字段、Cache-Control 且零敏感字段泄露', async () => {
    const res = await GET(new Request('http://localhost:3000/api/demo/catalog?house=110'))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=300, stale-while-revalidate=600')

    const body = (await res.json()) as {
      house: string
      eco: string | null
      deviceType: string | null
      items: Array<Record<string, unknown>>
    }
    expect(body.house).toBe('110')
    expect(body.eco).toBeNull()
    expect(body.deviceType).toBeNull()
    // 仅保留在售且 110㎡ 实际用到的型号（排除 inactive 与 vrf-controller）
    expect(body.items.map((item) => item.id)).toEqual(['p-dl-1', 'p-dl-2'])

    const allowedKeys = new Set([
      'id',
      'name',
      'sku',
      'deviceType',
      'priceYuan',
      'unit',
      'brand',
      'imageUrl',
      'hasJdLink',
      'hasTaobaoUrl',
      'hasTaobaoTpwd',
    ])
    for (const item of body.items) {
      for (const key of Object.keys(item)) {
        expect(allowedKeys.has(key), `unexpected field: ${key}`).toBe(true)
      }
    }
    const rawJson = JSON.stringify(body)
    expect(rawJson).not.toContain('costPrice')
    expect(rawJson).not.toContain('union-click.jd.com')
    expect(rawJson).not.toContain('s.click.taobao.com')
    expect(rawJson).not.toContain('SECRET_TPWD')
    expect(rawJson).not.toContain('jdLink')
    expect(rawJson).not.toContain('taobaoUrl')
    expect(rawJson).not.toContain('taobaoTpwd')
  })

  it('支持按 eco 与 deviceType 过滤候选商品', async () => {
    const res = await GET(
      new Request(
        'http://localhost:3000/api/demo/catalog?house=110&eco=aqara&deviceType=downlight',
      ),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      house: string
      eco: string | null
      deviceType: string | null
      items: Array<{ id: string }>
    }
    expect(body.eco).toBe('aqara')
    expect(body.deviceType).toBe('downlight')
    expect(body.items.some((item) => item.id === 'p-dl-2')).toBe(true)
  })
})
