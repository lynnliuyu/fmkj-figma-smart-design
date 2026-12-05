import { describe, expect, it } from 'vitest'

import {
  isJdHost,
  isValidJdSku,
  isValidJdUrl,
  jdUrlFromSku,
  normalizeJdUrl,
  parseJdSkuId,
  resolveJdFields,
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
  it('保留合法的京东 https 链接并去掉 hash', () => {
    expect(normalizeJdUrl('https://item.jd.com/100012345678.html#comment')).toBe(
      'https://item.jd.com/100012345678.html',
    )
    expect(normalizeJdUrl(' HTTPS://ITEM.JD.COM/100012345678.html ')).toBe(
      'https://item.jd.com/100012345678.html',
    )
    expect(normalizeJdUrl('https://jd.com/')).toBe('https://jd.com/')
  })

  it('拒绝注入与伪装域名', () => {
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
