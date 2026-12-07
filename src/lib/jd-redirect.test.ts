import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { handleGoProductRedirect } from './jd-redirect'

describe('handleGoProductRedirect (/go/p/[id])', () => {
  it('在售产品优先跳转 jdAffiliateUrl，返回 302 与隐私响应头', async () => {
    const res = await handleGoProductRedirect('prod-1', async () => ({
      status: 'active',
      jdAffiliateUrl: 'https://u.jd.com/SecretClickUrl',
      jdUrl: 'https://item.jd.com/100012345678.html',
      jdSkuId: '100012345678',
    }))

    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://u.jd.com/SecretClickUrl')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('没有 jdAffiliateUrl 时依次回退 jdUrl / jdSkuId', async () => {
    const resUrl = await handleGoProductRedirect('prod-2', async () => ({
      status: 'active',
      jdAffiliateUrl: null,
      jdUrl: 'https://item.jd.com/100012345678.html',
      jdSkuId: null,
    }))
    expect(resUrl.status).toBe(302)
    expect(resUrl.headers.get('location')).toBe('https://item.jd.com/100012345678.html')

    const resSku = await handleGoProductRedirect('prod-3', async () => ({
      status: 'active',
      jdAffiliateUrl: null,
      jdUrl: null,
      jdSkuId: '100099998888',
    }))
    expect(resSku.status).toBe(302)
    expect(resSku.headers.get('location')).toBe('https://item.jd.com/100099998888.html')
  })

  it('下架、不存在、非法 ID 与非 *.jd.com 目标一律返回 404', async () => {
    const inactive = await handleGoProductRedirect('prod-off', async () => ({
      status: 'inactive',
      jdAffiliateUrl: 'https://u.jd.com/Blocked',
    }))
    expect(inactive.status).toBe(404)

    const missing = await handleGoProductRedirect('missing', async () => null)
    expect(missing.status).toBe(404)

    const badId = await handleGoProductRedirect('../etc/passwd', async () => ({
      status: 'active',
      jdAffiliateUrl: 'https://u.jd.com/ShouldNotReach',
    }))
    expect(badId.status).toBe(404)

    for (const evilTarget of [
      'https://evil.com/phish',
      'http://u.jd.com/not-https',
      'javascript:alert(1)',
      'https://jd.com.evil.com/x',
    ]) {
      const evil = await handleGoProductRedirect('prod-evil', async () => ({
        status: 'active',
        jdAffiliateUrl: evilTarget,
        jdUrl: evilTarget,
        jdSkuId: null,
      }))
      expect(evil.status, evilTarget).toBe(404)
      expect(evil.headers.get('location')).toBeNull()
    }
  })
})
