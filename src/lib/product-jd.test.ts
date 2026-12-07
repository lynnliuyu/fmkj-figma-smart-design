import { describe, expect, it } from 'vitest'

import {
  deriveHasJdLink,
  isAffiliateJdHost,
  isAffiliateJdUrl,
  isJdHost,
  isSafeJdImageUrl,
  isValidJdItemId,
  isValidJdSku,
  isValidJdUrl,
  jdUrlFromSku,
  normalizeJdImageUrl,
  normalizeJdUrl,
  parseJdSkuId,
  parseJdSyncInput,
  resolveJdFields,
  resolveSafeJdTargetUrl,
} from './product-jd'

describe('parseJdSkuId', () => {
  it('接受纯数字编号', () => {
    expect(parseJdSkuId('100012345678')).toBe('100012345678')
    expect(parseJdSkuId('  100012345678  ')).toBe('100012345678')
  })

  it('从 PC / 手机 / 分享链接里抽出编号', () => {
    expect(parseJdSkuId('https://item.jd.com/100012345678.html')).toBe('100012345678')
    expect(parseJdSkuId('https://item.m.jd.com/product/100012345678.html')).toBe('100012345678')
    expect(parseJdSkuId('https://item.jd.com/100012345678.html?cu=true&utm_source=x')).toBe(
      '100012345678',
    )
    expect(parseJdSkuId('https://pro.jd.com/mall/active/x?skuId=100012345678')).toBe('100012345678')
    expect(parseJdSkuId('https://u.jd.com/abc?wareId=100012345678')).toBe('100012345678')
  })

  it('拒绝非京东链接、正文与过短/过长的数字', () => {
    expect(parseJdSkuId('1234')).toBeNull()
    expect(parseJdSkuId('123456789012345678901')).toBeNull()
    expect(parseJdSkuId('易来 T2 开关')).toBeNull()
    expect(parseJdSkuId('https://item.taobao.com/100012345678.html')).toBeNull()
    expect(parseJdSkuId('https://item.jd.com/abc.html')).toBeNull()
    expect(parseJdSkuId('')).toBeNull()
  })
})

describe('normalizeJdUrl', () => {
  it('仅放行直达单品与推广白名单域名并去掉 hash', () => {
    expect(normalizeJdUrl('https://item.jd.com/100012345678.html#comment')).toBe(
      'https://item.jd.com/100012345678.html',
    )
    expect(normalizeJdUrl(' HTTPS://ITEM.JD.COM/100012345678.html ')).toBe(
      'https://item.jd.com/100012345678.html',
    )
    expect(normalizeJdUrl('https://item.m.jd.com/product/100012345678.html#detail')).toBe(
      'https://item.m.jd.com/product/100012345678.html',
    )
    expect(normalizeJdUrl('https://npcitem.jd.hk/100012345678.html')).toBe(
      'https://npcitem.jd.hk/100012345678.html',
    )
    expect(normalizeJdUrl('https://u.jd.com/AbCdEf#top')).toBe('https://u.jd.com/AbCdEf')
    expect(normalizeJdUrl('https://union-click.jd.com/jdc?e=demo')).toBe(
      'https://union-click.jd.com/jdc?e=demo',
    )
    expect(normalizeJdUrl('https://jingfen.jd.com/detail/q8v_Demo123.html')).toBe(
      'https://jingfen.jd.com/detail/q8v_Demo123.html',
    )
  })

  it('拒绝注入、伪装域名与搜索页/泛首页链接', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//item.jd.com/100012345678.html',
      'http://item.jd.com/100012345678.html',
      'https://eviljd.com/100012345678.html',
      'https://jd.com.evil.com/100012345678.html',
      'https://jd.com@evil.com/100012345678.html',
      'https://item.jd.com.evil.com/1.html',
      'https://item-taobao.com/1.html',
      'https://jd.com/',
      'https://search.jd.com/Search?keyword=%E5%B0%8F%E7%B1%B3',
      'https://so.m.jd.com/ware/search.action?keyword=%E5%BC%80%E5%85%B3',
      'https://item.jd.com/search?keyword=test',
      'https://pro.jd.com/mall/active/demo/index.html',
      'not a url',
      '',
    ]) {
      expect(normalizeJdUrl(bad), bad).toBeNull()
    }
  })

  it('isJdHost 只认 jd.com 及其子域', () => {
    expect(isJdHost('jd.com')).toBe(true)
    expect(isJdHost('item.jd.com')).toBe(true)
    expect(isJdHost('ITEM.JD.COM.')).toBe(true)
    expect(isJdHost('eviljd.com')).toBe(false)
    expect(isJdHost('jd.com.evil.com')).toBe(false)
  })
})

describe('resolveJdFields', () => {
  it('两个都空是合法状态', () => {
    expect(resolveJdFields(null, null)).toEqual({ ok: true, jdSkuId: null, jdUrl: null })
    expect(resolveJdFields('', '   ')).toEqual({ ok: true, jdSkuId: null, jdUrl: null })
  })

  it('只填编号时补出标准链接', () => {
    expect(resolveJdFields('100012345678', '')).toEqual({
      ok: true,
      jdSkuId: '100012345678',
      jdUrl: 'https://item.jd.com/100012345678.html',
    })
  })

  it('粘贴链接进「编号」框时抽出编号并补链接', () => {
    expect(resolveJdFields('https://item.jd.com/100012345678.html', '')).toEqual({
      ok: true,
      jdSkuId: '100012345678',
      jdUrl: 'https://item.jd.com/100012345678.html',
    })
  })

  it('只填链接时抽出编号', () => {
    expect(resolveJdFields('', 'https://item.m.jd.com/product/100012345678.html')).toEqual({
      ok: true,
      jdSkuId: '100012345678',
      jdUrl: 'https://item.jd.com/100012345678.html',
    })
  })

  it('编号与链接自相矛盾时以编号为准', () => {
    expect(resolveJdFields('100012345678', 'https://item.jd.com/999999999999.html')).toEqual({
      ok: true,
      jdSkuId: '100012345678',
      jdUrl: 'https://item.jd.com/100012345678.html',
    })
  })

  it('非法输入带字段级错误', () => {
    expect(resolveJdFields('abc', '')).toEqual({
      ok: false,
      field: 'jdSkuId',
      error: expect.stringContaining('5~20 位数字'),
    })
    expect(resolveJdFields('', 'javascript:alert(1)')).toEqual({
      ok: false,
      field: 'jdUrl',
      error: expect.stringContaining('jd.com'),
    })
  })
})

describe('字段校验（后台表单用）', () => {
  it('空值合法', () => {
    expect(isValidJdSku(null)).toBe(true)
    expect(isValidJdSku('')).toBe(true)
    expect(isValidJdUrl(undefined)).toBe(true)
  })

  it('非法值被拒', () => {
    expect(isValidJdSku('abc')).toBe(false)
    expect(isValidJdSku(12345)).toBe(false)
    expect(isValidJdUrl('http://item.jd.com/1.html')).toBe(false)
    expect(isValidJdUrl('https://evil.com/1.html')).toBe(false)
  })

  it('jdUrlFromSku 只对合法编号生成链接', () => {
    expect(jdUrlFromSku('100012345678')).toBe('https://item.jd.com/100012345678.html')
    expect(jdUrlFromSku('abc')).toBeNull()
  })
})

describe('parseJdSyncInput · 联盟链接 / 短链 / itemId 解析', () => {
  it('解析 jingfen.jd.com/detail/<itemId>.html 并剥离 hash', () => {
    expect(parseJdSyncInput('https://jingfen.jd.com/detail/q8v_Demo123.html#top')).toEqual({
      ok: true,
      kind: 'jingfen',
      itemId: 'q8v_Demo123',
      jdSkuId: null,
      materialId: 'https://jingfen.jd.com/detail/q8v_Demo123.html',
    })
    expect(parseJdSyncInput('https://jingfen.jd.com/detail/100012345678.html')).toEqual({
      ok: true,
      kind: 'jingfen',
      itemId: '100012345678',
      jdSkuId: '100012345678',
      materialId: 'https://jingfen.jd.com/detail/100012345678.html',
    })
  })

  it('解析 u.jd.com / union-click.jd.com 现成短链', () => {
    expect(parseJdSyncInput('https://u.jd.com/aBcDeF')).toEqual({
      ok: true,
      kind: 'affiliate-url',
      itemId: null,
      jdSkuId: null,
      affiliateUrl: 'https://u.jd.com/aBcDeF',
      materialId: 'https://u.jd.com/aBcDeF',
    })
    expect(parseJdSyncInput('https://union-click.jd.com/jdc?wareId=100012345678')).toEqual({
      ok: true,
      kind: 'affiliate-url',
      itemId: '100012345678',
      jdSkuId: '100012345678',
      affiliateUrl: 'https://union-click.jd.com/jdc?wareId=100012345678',
      materialId: 'https://union-click.jd.com/jdc?wareId=100012345678',
    })
  })

  it('解析纯联盟 itemId 并构造 jingfen materialId', () => {
    expect(parseJdSyncInput('q8v_Demo123')).toEqual({
      ok: true,
      kind: 'item-id',
      itemId: 'q8v_Demo123',
      jdSkuId: null,
      materialId: 'https://jingfen.jd.com/detail/q8v_Demo123.html',
    })
    expect(parseJdSyncInput('100012345678')).toEqual({
      ok: true,
      kind: 'item-id',
      itemId: '100012345678',
      jdSkuId: '100012345678',
      materialId: 'https://jingfen.jd.com/detail/100012345678.html',
    })
  })

  it('拒绝非京东域名、http 协议与无效串', () => {
    for (const bad of [
      '',
      '   ',
      'http://jingfen.jd.com/detail/1234.html',
      'https://evil.com/detail/1234.html',
      'javascript:alert(1)',
      'invalid with spaces',
    ]) {
      expect(parseJdSyncInput(bad).ok, bad).toBe(false)
    }
  })
})

describe('图片 SSRF 白名单与私密跳转解析', () => {
  it('isSafeJdImageUrl / normalizeJdImageUrl 仅放行 https://*.360buyimg.com', () => {
    expect(isSafeJdImageUrl('https://img14.360buyimg.com/n0/1.jpg')).toBe(true)
    expect(normalizeJdImageUrl('//m.360buyimg.com/mobilecms/s750_jfs/1.webp')).toBe(
      'https://m.360buyimg.com/mobilecms/s750_jfs/1.webp',
    )
    for (const bad of [
      'https://360buyimg.com/1.jpg',
      'http://img14.360buyimg.com/1.jpg',
      'https://127.0.0.1/1.jpg',
      'https://img14.360buyimg.com.evil.com/1.jpg',
      'https://user:pass@img14.360buyimg.com/1.jpg',
      'https://[::1]/1.jpg',
    ]) {
      expect(isSafeJdImageUrl(bad), bad).toBe(false)
      expect(normalizeJdImageUrl(bad), bad).toBeNull()
    }
  })

  it('识别联盟域名并按优先级派生 hasJdLink 与跳转目标', () => {
    expect(isAffiliateJdHost('u.jd.com')).toBe(true)
    expect(isAffiliateJdHost('item.jd.com')).toBe(false)
    expect(isAffiliateJdUrl('https://union-click.jd.com/jdc?e=1')).toBe(true)
    expect(isAffiliateJdUrl('https://item.jd.com/100012345678.html')).toBe(false)
    expect(isValidJdItemId('q8v_Demo123')).toBe(true)
    expect(isValidJdItemId('bad/item')).toBe(false)

    expect(
      resolveSafeJdTargetUrl({
        jdAffiliateUrl: 'https://u.jd.com/Aff123',
        jdUrl: 'https://item.jd.com/100012345678.html',
        jdSkuId: '100012345678',
      }),
    ).toBe('https://u.jd.com/Aff123')
    expect(deriveHasJdLink({ jdAffiliateUrl: 'https://u.jd.com/Aff123' })).toBe(true)
    expect(deriveHasJdLink({ jdUrl: 'https://npcitem.jd.hk/100012345678.html' })).toBe(true)
    expect(deriveHasJdLink({ jdAffiliateUrl: 'https://evil.com/x' })).toBe(false)
    expect(
      resolveSafeJdTargetUrl({ jdUrl: 'https://search.jd.com/Search?keyword=aqara' }),
    ).toBeNull()
    expect(
      resolveSafeJdTargetUrl({ jdUrl: 'https://so.m.jd.com/ware/search.action?keyword=aqara' }),
    ).toBeNull()
    expect(
      deriveHasJdLink({
        jdAffiliateUrl: 'https://search.jd.com/Search?keyword=aqara',
        jdUrl: 'https://so.m.jd.com/ware/search.action?keyword=aqara',
      }),
    ).toBe(false)
  })
})
