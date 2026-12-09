import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'

import {
  convertTaobaoSpreadUrl,
  createTaobaoTpwd,
  executeTbProductSync,
  formatTopTimestamp,
  queryTaobaoItemInfoUpgrade,
  readTaobaoUnionConfig,
  searchTaobaoMaterialOptionalUpgrade,
  signTaobaoTopParams,
  TB_MISSING_CONFIG_ERROR,
  TB_UNION_GATEWAY_URL,
} from './taobao-union'

const TEST_CONFIG = {
  appKey: 'test-tb-app-key-000',
  appSecret: 'test-tb-app-secret-000',
  adzoneId: '100000000001',
}

describe('taobao-union · 环境变量、TOP MD5 签名与网关调用 (#388)', () => {
  it('仅从 process.env 读取 TBK_MP_*，缺失时优雅报错不崩服务', () => {
    expect(readTaobaoUnionConfig({})).toEqual({
      ok: false,
      missing: ['TBK_MP_APP_KEY', 'TBK_MP_APP_SECRET', 'TBK_MP_ADZONE_ID'],
      error: '未配置淘宝联盟环境变量：TBK_MP_APP_KEY、TBK_MP_APP_SECRET、TBK_MP_ADZONE_ID',
    })

    expect(
      readTaobaoUnionConfig({
        TBK_MP_APP_KEY: '  appk  ',
        TBK_MP_APP_SECRET: '',
        TBK_MP_ADZONE_ID: '123456',
      }),
    ).toEqual({
      ok: false,
      missing: ['TBK_MP_APP_SECRET'],
      error: '未配置淘宝联盟环境变量：TBK_MP_APP_SECRET',
    })

    expect(
      readTaobaoUnionConfig({
        TBK_MP_APP_KEY: TEST_CONFIG.appKey,
        TBK_MP_APP_SECRET: TEST_CONFIG.appSecret,
        TBK_MP_ADZONE_ID: TEST_CONFIG.adzoneId,
      }),
    ).toEqual({ ok: true, config: TEST_CONFIG })
  })

  it('signTaobaoTopParams 严格按 TOP 规范按键 ASCII 升序拼接首尾加 secret 后 MD5 大写', () => {
    const params = {
      v: '2.0',
      app_key: 'test_key',
      method: 'taobao.tbk.tpwd.create',
      timestamp: '2026-12-09 16:00:00',
      format: 'json',
      sign_method: 'md5',
      url: 'https://s.click.taobao.com/demo',
      sign: 'should_be_ignored',
      empty: '',
    }
    const secret = 'test_secret_abc'
    const expectedRaw =
      secret +
      'app_keytest_key' +
      'formatjson' +
      'methodtaobao.tbk.tpwd.create' +
      'sign_methodmd5' +
      'timestamp2026-12-09 16:00:00' +
      'urlhttps://s.click.taobao.com/demo' +
      'v2.0' +
      secret
    const expected = crypto
      .createHash('md5')
      .update(expectedRaw, 'utf8')
      .digest('hex')
      .toUpperCase()

    expect(signTaobaoTopParams(params, secret)).toBe(expected)
    expect(formatTopTimestamp(new Date('2026-12-09T08:05:09Z'))).toBe('2026-12-09 16:05:09')
  })

  it('11655 · createTaobaoTpwd 支持生成淘口令并校验返回与白名单链接', async () => {
    const capturedForms: URLSearchParams[] = []
    const fetchFn = async (url: string, init?: RequestInit) => {
      expect(url).toBe(TB_UNION_GATEWAY_URL)
      capturedForms.push(new URLSearchParams(String(init?.body ?? '')))
      return Response.json({
        tbk_tpwd_create_response: {
          data: {
            model: '87￥ CZ0001 DemoTpwd8899 ￥',
          },
        },
      })
    }

    const res = await createTaobaoTpwd(
      { url: 'https://s.click.taobao.com/t?e=demo1', text: '智能墙壁开关' },
      TEST_CONFIG,
      { fetchFn, timestamp: '2026-12-09 16:00:00' },
    )
    expect(res).toEqual({ ok: true, tpwd: '87￥ CZ0001 DemoTpwd8899 ￥' })
    expect(capturedForms[0]?.get('method')).toBe('taobao.tbk.tpwd.create')
    expect(capturedForms[0]?.get('sign')).toMatch(/^[A-F0-9]{32}$/)

    const bad = await createTaobaoTpwd({ url: 'https://evil.com/x' }, TEST_CONFIG, { fetchFn })
    expect(bad.ok).toBe(false)
  })

  it('16189 / 12340 / 27939 接口调用解析与错误传递完整覆盖', async () => {
    const infoRes = await queryTaobaoItemInfoUpgrade('765432109876', TEST_CONFIG, {
      fetchFn: async () =>
        Response.json({
          results: [
            {
              item_id: '765432109876',
              item_basic_info: {
                title: 'Aqara 智能开关 D1 零火版',
                pict_url: 'https://img.alicdn.com/bao/uploaded/i1/demo.jpg',
              },
              price_promotion_info: {
                zk_final_price: '219.00',
                final_promotion_price: '179.00',
                final_promotion_path_list: [{ promotion_fee: '40' }],
              },
            },
          ],
        }),
    })
    expect(infoRes).toEqual({
      ok: true,
      item: {
        itemId: '765432109876',
        title: 'Aqara 智能开关 D1 零火版',
        pictUrl: 'https://img.alicdn.com/bao/uploaded/i1/demo.jpg',
        zkFinalPrice: 219,
        finalPromotionPrice: 179,
        couponAmount: 40,
      },
    })

    const spreadRes = await convertTaobaoSpreadUrl(
      'https://item.taobao.com/item.htm?id=765432109876',
      TEST_CONFIG,
      {
        fetchFn: async () =>
          Response.json({
            results: {
              tbk_spread: [{ content: 'http://m.tb.cn/h.Short123', err_msg: 'OK' }],
            },
          }),
      },
    )
    expect(spreadRes).toEqual({ ok: true, shortUrl: 'https://m.tb.cn/h.Short123' })

    const matRes = await searchTaobaoMaterialOptionalUpgrade(
      { q: '智能开关', pageSize: 10 },
      TEST_CONFIG,
      {
        fetchFn: async () =>
          Response.json({
            total_results: 1,
            result_list: { map_data: [{ item_id: '765432109876' }] },
          }),
      },
    )
    expect(matRes).toEqual({
      ok: true,
      items: [{ item_id: '765432109876' }],
      totalResults: 1,
    })

    const errRes = await createTaobaoTpwd(
      { url: 'https://item.taobao.com/item.htm?id=765432109876' },
      TEST_CONFIG,
      {
        fetchFn: async () =>
          Response.json({
            error_response: { code: 15, msg: 'Remote service error', sub_msg: '无效推广链接' },
          }),
      },
    )
    expect(errRes).toEqual({ ok: false, error: 'Remote service error（无效推广链接）' })
  })

  it('executeTbProductSync 缺配置返回 503，完整链路顺序执行 16189 -> 12340 -> 11655', async () => {
    const missing = await executeTbProductSync({
      input: '765432109876',
      productName: '智能开关',
      env: {},
    })
    expect(missing).toEqual({ ok: false, status: 503, error: TB_MISSING_CONFIG_ERROR })

    const calls: string[] = []
    const fetchFn = async (url: string, init?: RequestInit) => {
      if (url.includes('eco.taobao.com')) {
        const body = new URLSearchParams(String(init?.body ?? ''))
        const method = body.get('method') ?? ''
        calls.push(method)
        if (method === 'taobao.tbk.item.info.upgrade.get') {
          return Response.json({
            results: [
              {
                item_id: '765432109876',
                item_basic_info: {
                  title: 'Aqara 零火双键开关',
                  pict_url: 'https://img.alicdn.com/demo/main.png',
                },
                price_promotion_info: { final_promotion_price: '169.5' },
              },
            ],
          })
        }
        if (method === 'taobao.tbk.spread.get') {
          return Response.json({
            results: { tbk_spread: [{ content: 'https://m.tb.cn/h.Spread99', err_msg: 'OK' }] },
          })
        }
        if (method === 'taobao.tbk.tpwd.create') {
          expect(body.get('url')).toBe('https://m.tb.cn/h.Spread99')
          return Response.json({ data: { model: '￥SyncTpwd9988￥' } })
        }
      }
      if (url === 'https://img.alicdn.com/demo/main.png') {
        calls.push('image')
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        })
      }
      throw new Error(`unexpected fetch: ${url}`)
    }

    const res = await executeTbProductSync({
      input: 'https://detail.tmall.com/item.htm?id=765432109876',
      productName: '本地产品名',
      hasExistingImage: false,
      config: TEST_CONFIG,
      fetchFn,
    })

    expect(calls).toEqual([
      'taobao.tbk.item.info.upgrade.get',
      'image',
      'taobao.tbk.spread.get',
      'taobao.tbk.tpwd.create',
    ])
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.tbItemId).toBe('765432109876')
      expect(res.tbUrl).toBe('https://m.tb.cn/h.Spread99')
      expect(res.tbTpwd).toBe('￥SyncTpwd9988￥')
      expect(res.marketPriceHint).toBe(169.5)
      expect(res.image?.extension).toBe('png')
    }
  })
})
