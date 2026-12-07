import crypto from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

import {
  executeJdProductSync,
  formatJdTimestamp,
  JD_MISSING_CONFIG_ERROR,
  JD_PRICE_PENDING_HINT,
  parseJdGatewayEnvelope,
  readJdUnionConfig,
  signJdUnionParams,
  type FetchLike,
  type JdUnionConfig,
} from './jd-union'

const TEST_CONFIG: JdUnionConfig = {
  appKey: 'test-app-key',
  secretKey: 'test-secret-key',
  siteId: '999999',
}

// 最小 1x1 PNG 字节，仅供落盘转存单测使用，无外部依赖
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
)

describe('readJdUnionConfig', () => {
  it('缺少任意环境变量时优雅提示未配置凭证，不抛错', () => {
    expect(readJdUnionConfig({})).toEqual({
      ok: false,
      code: 'MISSING_CONFIG',
      error: JD_MISSING_CONFIG_ERROR,
    })
    expect(readJdUnionConfig({ JD_UNION_APP_KEY: 'k1', JD_UNION_SECRET_KEY: 's1' })).toEqual({
      ok: false,
      code: 'MISSING_CONFIG',
      error: JD_MISSING_CONFIG_ERROR,
    })
  })

  it('环境变量齐备时去空白返回配置', () => {
    expect(
      readJdUnionConfig({
        JD_UNION_APP_KEY: ' k1 ',
        JD_UNION_SECRET_KEY: ' s1 ',
        JD_UNION_SITE_ID: ' 123456 ',
      }),
    ).toEqual({
      ok: true,
      config: { appKey: 'k1', secretKey: 's1', siteId: '123456' },
    })
  })
})

describe('signJdUnionParams & formatJdTimestamp', () => {
  it('按北京时间格式化 YYYY-MM-DD HH:mm:ss', () => {
    expect(formatJdTimestamp(new Date('2026-12-07T03:05:09.000Z'))).toBe('2026-12-07 11:05:09')
  })

  it('按 ASCII 升序拼接首尾密钥并输出 32 位大写 MD5（排除 sign 与空值）', () => {
    const sign = signJdUnionParams(
      {
        v: '1.0',
        method: 'jd.union.open.goods.bigfield.query',
        app_key: 'test-app-key',
        timestamp: '2026-12-07 11:05:09',
        sign: 'should-ignore',
        empty: '',
      },
      'test-secret-key',
    )
    const canonical =
      'test-secret-key' +
      'app_keytest-app-key' +
      'methodjd.union.open.goods.bigfield.query' +
      'timestamp2026-12-07 11:05:09' +
      'v1.0' +
      'test-secret-key'
    const expected = crypto.createHash('md5').update(canonical, 'utf8').digest('hex').toUpperCase()
    expect(sign).toMatch(/^[A-F0-9]{32}$/)
    expect(sign).toBe(expected)
  })
})

describe('parseJdGatewayEnvelope', () => {
  it('识别京东 403 / 无权限响应并归类为 FORBIDDEN', () => {
    const res = parseJdGatewayEnvelope('jd.union.open.goods.promotiongoodsinfo.query', {
      jd_union_open_goods_promotiongoodsinfo_query_responce: {
        code: '0',
        queryResult: JSON.stringify({ code: 403, message: '无接口访问权限' }),
      },
    })
    expect(res).toEqual({
      ok: false,
      code: 'FORBIDDEN',
      status: 403,
      error: '无接口访问权限',
    })
  })
})

describe('executeJdProductSync (mock 网关)', () => {
  it('bigfield 200 + promotion.common.get 200 + promotiongoodsinfo 403 静默降级', async () => {
    const capturedMethods: Array<{ method: string; biz: Record<string, unknown> }> = []
    const fetchMock: FetchLike = vi.fn(async (url, init) => {
      if (url === 'https://api.jd.com/routerjson') {
        const params = new URLSearchParams(String(init?.body ?? ''))
        const method = params.get('method') ?? ''
        const biz = JSON.parse(params.get('360buy_param_json') ?? '{}') as Record<string, unknown>
        capturedMethods.push({ method, biz })

        if (method === 'jd.union.open.goods.bigfield.query') {
          return new Response(
            JSON.stringify({
              jd_union_open_goods_bigfield_query_responce: {
                code: '0',
                queryResult: JSON.stringify({
                  code: 200,
                  data: [
                    {
                      skuName: '测试智能开关',
                      mainSkuId: 100012345678,
                      saleStatus: 1,
                      imageInfo: {
                        imageList: [
                          { url: '//img14.360buyimg.com/n0/jfs/t1/12345.png' },
                          { url: 'https://evil.example.com/blocked.png' },
                        ],
                      },
                    },
                  ],
                }),
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (method === 'jd.union.open.promotion.common.get') {
          return new Response(
            JSON.stringify({
              jd_union_open_promotion_common_get_responce: {
                code: '0',
                getResult: JSON.stringify({
                  code: 200,
                  data: { clickURL: 'https://u.jd.com/MockClickUrl123' },
                }),
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (method === 'jd.union.open.goods.promotiongoodsinfo.query') {
          return new Response('Forbidden', { status: 403 })
        }
      }

      if (url === 'https://img14.360buyimg.com/n0/jfs/t1/12345.png') {
        return new Response(TINY_PNG, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }

      return new Response('Unexpected URL', { status: 500 })
    })

    const res = await executeJdProductSync({
      input: 'https://jingfen.jd.com/detail/q8v_DemoItem99.html',
      hasExistingImage: false,
      config: TEST_CONFIG,
      fetchFn: fetchMock,
      timestamp: '2026-12-07 11:05:09',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(capturedMethods).toEqual([
      {
        method: 'jd.union.open.goods.bigfield.query',
        biz: {
          goodsReq: {
            itemIds: ['q8v_DemoItem99'],
            fields: ['imageInfo', 'baseBigFieldInfo'],
            sceneId: 1,
          },
        },
      },
      {
        method: 'jd.union.open.promotion.common.get',
        biz: {
          promotionCodeReq: {
            materialId: 'https://jingfen.jd.com/detail/q8v_DemoItem99.html',
            siteId: '999999',
            sceneId: 1,
          },
        },
      },
      {
        method: 'jd.union.open.goods.promotiongoodsinfo.query',
        biz: { skuIds: '100012345678' },
      },
    ])

    expect(res.jdItemId).toBe('q8v_DemoItem99')
    expect(res.jdSkuId).toBe('100012345678')
    expect(res.jdAffiliateUrl).toBe('https://u.jd.com/MockClickUrl123')
    expect(res.image?.mimetype).toBe('image/png')
    expect(res.image?.data.equals(TINY_PNG)).toBe(true)
    expect(res.priceSynced).toBe(false)
    expect(res.marketPrice).toBeNull()
    expect(res.priceHint).toBe(JD_PRICE_PENDING_HINT)
  })

  it('当实时查价接口开通返回 200 时自动写出 marketPrice', async () => {
    const fetchMock: FetchLike = vi.fn(async (_url, init) => {
      const params = new URLSearchParams(String(init?.body ?? ''))
      const method = params.get('method') ?? ''
      if (method === 'jd.union.open.goods.bigfield.query') {
        return Response.json({
          jd_union_open_goods_bigfield_query_responce: {
            queryResult: JSON.stringify({
              code: 200,
              data: [{ mainSkuId: '100012345678', imageInfo: { imageList: [] } }],
            }),
          },
        })
      }
      if (method === 'jd.union.open.promotion.common.get') {
        return Response.json({
          jd_union_open_promotion_common_get_responce: {
            getResult: JSON.stringify({
              code: 200,
              data: { clickURL: 'https://u.jd.com/AutoPrice123' },
            }),
          },
        })
      }
      return Response.json({
        jd_union_open_goods_promotiongoodsinfo_query_responce: {
          queryResult: JSON.stringify({
            code: 200,
            data: [{ skuId: 100012345678, wlUnitPrice: 249.5, unitPrice: 269 }],
          }),
        },
      })
    })

    const res = await executeJdProductSync({
      input: 'q8v_DemoItem99',
      hasExistingImage: true,
      config: TEST_CONFIG,
      fetchFn: fetchMock,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.priceSynced).toBe(true)
    expect(res.marketPrice).toBe(249.5)
    expect(res.priceHint).toBeNull()
  })

  it('主图 302 重定向到内网或外域时被 SSRF 守卫阻断且不崩溃', async () => {
    const ssrfTargets: string[] = []
    const fetchMock: FetchLike = vi.fn(async (url, init) => {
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
                      imageList: [{ url: 'https://img14.360buyimg.com/redirect-me.jpg' }],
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
                data: { clickURL: 'https://u.jd.com/SafeClick123' },
              }),
            },
          })
        }
        return new Response('Forbidden', { status: 403 })
      }
      if (url === 'https://img14.360buyimg.com/redirect-me.jpg') {
        return new Response(null, {
          status: 302,
          headers: { Location: 'http://127.0.0.1:55432/secret' },
        })
      }
      ssrfTargets.push(url)
      return new Response('should never be requested', { status: 200 })
    })

    const res = await executeJdProductSync({
      input: 'q8v_DemoItem99',
      config: TEST_CONFIG,
      fetchFn: fetchMock,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.image).toBeNull()
    expect(ssrfTargets).toEqual([])
  })
})
