import { describe, expect, it } from 'vitest'

import {
  deriveHasTaobao,
  isAllowedTaobaoHost,
  isSafeTaobaoImageUrl,
  isValidTbItemId,
  isValidTbTpwd,
  isValidTbUrl,
  normalizeTaobaoImageUrl,
  normalizeTbTpwd,
  normalizeTbUrl,
  parseTbItemId,
  parseTbSyncInput,
  resolveTbFields,
  stripTbFieldsWithFlag,
  validateTbTpwd,
} from './product-tb'

describe('product-tb · 域名白名单与链接校验 (#388)', () => {
  it('仅放行 taobao.com / tmall.com / s.click.taobao.com / uland.taobao.com / m.tb.cn 白名单域名', () => {
    for (const host of [
      'taobao.com',
      'item.taobao.com',
      's.click.taobao.com',
      'uland.taobao.com',
      'tmall.com',
      'detail.tmall.com',
      'm.tb.cn',
    ]) {
      expect(isAllowedTaobaoHost(host), host).toBe(true)
    }

    for (const badHost of [
      '',
      'evil.com',
      'taobao.com.evil.com',
      'fake-taobao.com',
      'tb.cn',
      'fake-m.tb.cn',
      'jd.com',
      '127.0.0.1',
      '10.0.0.1',
      'localhost:3000',
    ]) {
      expect(isAllowedTaobaoHost(badHost), badHost).toBe(false)
    }
  })

  it('normalizeTbUrl 与 isValidTbUrl 严格拒绝任意外链、HTTP、协议相对与 javascript:', () => {
    expect(isValidTbUrl(null)).toBe(true)
    expect(isValidTbUrl('')).toBe(true)

    for (const good of [
      'https://item.taobao.com/item.htm?id=765432109876',
      'https://detail.tmall.com/item.htm?id=812345678901',
      'https://s.click.taobao.com/t?e=abc123',
      'https://uland.taobao.com/coupon/edetail?e=xyz999',
      'https://m.tb.cn/h.gX123Ab',
    ]) {
      expect(isValidTbUrl(good), good).toBe(true)
      expect(normalizeTbUrl(good)).toBe(good)
    }

    expect(normalizeTbUrl('https://item.taobao.com/item.htm?id=765432109876#detail')).toBe(
      'https://item.taobao.com/item.htm?id=765432109876',
    )

    for (const bad of [
      'http://item.taobao.com/item.htm?id=765432109876',
      'https://evil.com/phishing?id=12345',
      'https://taobao.com.evil.com/item.htm?id=12345',
      'https://item.taobao.com@evil.com/item.htm',
      'https://127.0.0.1/item.htm?id=12345',
      'https://item.taobao.com:8443/item.htm?id=12345',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//item.taobao.com/item.htm?id=765432109876',
    ]) {
      expect(normalizeTbUrl(bad), bad).toBeNull()
      expect(isValidTbUrl(bad), bad).toBe(false)
    }
  })

  it('parseTbItemId 支持纯数字与粘贴 item.taobao.com / detail.tmall.com 链接自动提取 ID', () => {
    expect(isValidTbItemId(null)).toBe(true)
    expect(isValidTbItemId('')).toBe(true)

    expect(parseTbItemId('765432109876')).toBe('765432109876')
    expect(parseTbItemId('https://item.taobao.com/item.htm?spm=a1z10.1&id=765432109876')).toBe(
      '765432109876',
    )
    expect(parseTbItemId('https://detail.tmall.com/item.htm?id=812345678901&skuId=555')).toBe(
      '812345678901',
    )
    expect(parseTbItemId('https://detail.tmall.com/i812345678901.htm')).toBe('812345678901')

    for (const bad of [
      'abc123',
      '123',
      'https://evil.com/item.htm?id=765432109876',
      'https://item.taobao.com/search?q=switch',
      'javascript:alert(1)',
    ]) {
      expect(parseTbItemId(bad), bad).toBeNull()
      expect(isValidTbItemId(bad), bad).toBe(false)
    }
  })

  it('resolveTbFields 支持只贴 URL、只填 ID 或短链+ID 组合并归一输出', () => {
    expect(resolveTbFields('', '')).toEqual({ ok: true, tbItemId: null, tbUrl: null })

    expect(resolveTbFields('https://detail.tmall.com/item.htm?id=812345678901', '')).toEqual({
      ok: true,
      tbItemId: '812345678901',
      tbUrl: 'https://detail.tmall.com/item.htm?id=812345678901',
    })

    expect(resolveTbFields('765432109876', '')).toEqual({
      ok: true,
      tbItemId: '765432109876',
      tbUrl: 'https://item.taobao.com/item.htm?id=765432109876',
    })

    expect(resolveTbFields('765432109876', 'https://s.click.taobao.com/t?e=promo1')).toEqual({
      ok: true,
      tbItemId: '765432109876',
      tbUrl: 'https://s.click.taobao.com/t?e=promo1',
    })

    const badUrl = resolveTbFields('765432109876', 'https://evil.com/bad')
    expect(badUrl.ok).toBe(false)
  })

  it('validateTbTpwd 清洗不可见空白并拦截脚本、换行与非白名单内嵌链接', () => {
    expect(validateTbTpwd('')).toEqual({ ok: true, value: null })
    expect(normalizeTbTpwd(' \u200B87￥ AbCdEf123 ￥ ')).toBe('87￥ AbCdEf123 ￥')
    expect(isValidTbTpwd('67￥ CZ0001 XyZ987654 ￥ https://m.tb.cn/h.demo123')).toBe(true)

    for (const bad of [
      'ab',
      '<script>alert(1)</script>',
      '￥abc￥\nhttps://evil.com',
      'javascript:alert(1)',
      '87￥ AbCdEf123 ￥ https://evil.com/trap',
    ]) {
      expect(validateTbTpwd(bad).ok, bad).toBe(false)
    }
  })

  it('parseTbSyncInput 与主图 CDN 白名单校验严密', () => {
    expect(parseTbSyncInput('765432109876')).toEqual({
      ok: true,
      kind: 'item-id',
      tbItemId: '765432109876',
      tbUrl: 'https://item.taobao.com/item.htm?id=765432109876',
    })
    expect(parseTbSyncInput('https://m.tb.cn/h.gXDemo')).toEqual({
      ok: true,
      kind: 'url',
      tbItemId: null,
      tbUrl: 'https://m.tb.cn/h.gXDemo',
    })
    expect(parseTbSyncInput('https://evil.com/123').ok).toBe(false)

    expect(isSafeTaobaoImageUrl('https://img.alicdn.com/bao/uploaded/i1/demo.jpg')).toBe(true)
    expect(isSafeTaobaoImageUrl('https://evil.com/demo.jpg')).toBe(false)
    expect(normalizeTaobaoImageUrl('//gw.alicdn.com/imgextra/demo.png')).toBe(
      'https://gw.alicdn.com/imgextra/demo.png',
    )
  })

  it('deriveHasTaobao 与 stripTbFieldsWithFlag 仅输出布尔并彻底剥离私密键', () => {
    expect(deriveHasTaobao({ tbTpwd: null })).toBe(false)
    expect(deriveHasTaobao({ tbTpwd: '' })).toBe(false)
    expect(deriveHasTaobao({ tbTpwd: '￥ValidTpwd123￥' })).toBe(true)

    const stripped = stripTbFieldsWithFlag({
      id: 'p-1',
      name: '开关',
      tbItemId: '765432109876',
      tbUrl: 'https://s.click.taobao.com/secret',
      tbTpwd: '￥SecretTpwd123￥',
      tbSyncedAt: '2026-12-09T00:00:00.000Z',
    })
    expect(stripped).toEqual({
      id: 'p-1',
      name: '开关',
      hasTaobao: true,
    })
  })
})
