// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  handleGoProductRedirect,
  handleGoTaobaoRedirect,
  handleGoTaobaoTpwd,
} from '@/lib/jd-redirect'
import { deriveHasTaobaoUrl, resolveSafeTbTargetUrl } from '@/lib/product-tb'
import { createDomHarness } from '@/test-utils/ui-fixtures'

const mockToast = vi.hoisted(() => vi.fn())

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => mockToast,
}))

import { ExpertReviewEntry } from './expert-review-dialog'
import { ProductBuyLinks } from './product-buy-links'
import { Twin3dRechargePanel } from './twin3d-recharge-panel'

describe('Issue #786 · 淘宝安全跳转与隐私头 + 电商购买按钮 + ¥20 专家审方案弹窗 + ¥9.9 3D 解锁面板', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    document.body.innerHTML = ''
  })

  it('handleGoTaobaoRedirect 严守淘宝/天猫域名白名单与三隐私头，拦截开放重定向与下架商品', async () => {
    expect(resolveSafeTbTargetUrl({ tbUrl: 'https://evil.example.com/phish' })).toBeNull()
    expect(resolveSafeTbTargetUrl({ tbUrl: 'javascript:alert(1)' })).toBeNull()
    expect(deriveHasTaobaoUrl({ tbUrl: 'https://evil.example.com/phish' })).toBe(false)
    expect(deriveHasTaobaoUrl({ tbItemId: '71000000101' })).toBe(true)

    // 1. 合法淘宝客链接 302 + no-referrer + no-store + noindex
    const okRes = await handleGoTaobaoRedirect('prod-tb-1', async () => ({
      status: 'active',
      tbUrl: 'https://s.click.taobao.com/demo123',
      tbItemId: '71000000101',
    }))
    expect(okRes.status).toBe(302)
    expect(okRes.headers.get('location')).toBe('https://s.click.taobao.com/demo123')
    expect(okRes.headers.get('referrer-policy')).toBe('no-referrer')
    expect(okRes.headers.get('cache-control')).toBe('private, no-store')
    expect(okRes.headers.get('x-robots-tag')).toBe('noindex, nofollow')

    // 2. 无 tbUrl 时安全回退 tbItemId 构造标准商品页
    const fallbackRes = await handleGoTaobaoRedirect('prod-tb-2', async () => ({
      status: 'active',
      tbUrl: null,
      tbItemId: '71000000101',
    }))
    expect(fallbackRes.status).toBe(302)
    expect(fallbackRes.headers.get('location')).toBe(
      'https://item.taobao.com/item.htm?id=71000000101',
    )

    // 3. 恶意域名或非 active 商品一律 404（且仍带隐私头）
    const evilRes = await handleGoTaobaoRedirect('prod-evil', async () => ({
      status: 'active',
      tbUrl: 'https://evil.com/steal',
      tbItemId: null,
    }))
    expect(evilRes.status).toBe(404)
    expect(evilRes.headers.get('referrer-policy')).toBe('no-referrer')

    const inactiveRes = await handleGoTaobaoRedirect('prod-off', async () => ({
      status: 'archived',
      tbUrl: 'https://item.taobao.com/item.htm?id=71000000101',
    }))
    expect(inactiveRes.status).toBe(404)

    // 4. 京东 302 回归确认
    const jdRes = await handleGoProductRedirect('prod-jd-1', async () => ({
      status: 'active',
      jdSkuId: '100034800101',
    }))
    expect(jdRes.status).toBe(302)
    expect(jdRes.headers.get('location')).toBe('https://item.jd.com/100034800101.html')
    expect(jdRes.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('handleGoTaobaoTpwd 按需返回淘口令并强制附带三隐私头，下架或缺失口令返回 404', async () => {
    const okRes = await handleGoTaobaoTpwd('prod-tb-1', async () => ({
      name: 'Aqara 零火双键开关',
      status: 'active',
      tbTpwd: '￥DemoTpwd786￥',
    }))
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get('referrer-policy')).toBe('no-referrer')
    expect(okRes.headers.get('cache-control')).toBe('no-store')
    expect(okRes.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    await expect(okRes.json()).resolves.toEqual({
      ok: true,
      tpwd: '￥DemoTpwd786￥',
      productName: 'Aqara 零火双键开关',
    })

    const missRes = await handleGoTaobaoTpwd('prod-none', async () => ({
      name: '普通设备',
      status: 'active',
      tbTpwd: null,
    }))
    expect(missRes.status).toBe(404)
  })

  it('ProductBuyLinks 未配置链接时优雅隐藏；已配置时展示去京东买/去淘宝买/复制口令并按需拉取淘口令', async () => {
    const dom = createDomHarness()
    dom.render(<ProductBuyLinks productId="p0" productName="无链接设备" />)
    expect(dom.q('[data-slot="product-buy-links"]')).toBeNull()

    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    globalThis.fetch = vi.fn(async () =>
      Response.json({ ok: true, tpwd: '￥TbBuy786￥', productName: '智能开关' }),
    ) as typeof fetch

    dom.render(
      <ProductBuyLinks
        productId="prod-99"
        productName="Aqara 开关"
        hasJd
        hasTaobaoUrl
        hasTaobaoTpwd
      />,
    )

    expect(dom.q('[data-slot="buy-jd-link"]')?.getAttribute('href')).toBe('/go/p/prod-99')
    expect(dom.q('[data-slot="buy-tb-link"]')?.getAttribute('href')).toBe('/go/p/prod-99/tb')
    expect(dom.el.textContent).toContain('去京东买')
    expect(dom.el.textContent).toContain('去淘宝买')

    await act(async () => {
      dom.q<HTMLButtonElement>('[data-slot="buy-tb-tpwd-btn"]')?.click()
    })
    expect(globalThis.fetch).toHaveBeenCalledWith('/go/p/prod-99/tb-tpwd', { cache: 'no-store' })
    expect(writeText).toHaveBeenCalledWith('￥TbBuy786￥')
    expect(dom.el.textContent).toContain('已复制口令')
    dom.unmount()
  })

  it('ExpertReviewEntry 点击展开 ¥20 专家 1 对 1 审方案弹窗，展示微信/小程序码并支持自动开启并复制分享链接', async () => {
    const dom = createDomHarness()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    globalThis.fetch = vi.fn(async () =>
      Response.json({ ok: true, token: 'share-auto-786' }),
    ) as typeof fetch

    dom.render(
      <ExpertReviewEntry
        projectId="proj-786"
        projectName="观云府三居"
        shareToken={null}
        shareEnabled={false}
        editable={true}
        variant="banner"
      />,
    )

    expect(dom.el.textContent).toContain('¥20 找专属顾问 1 对 1 审方案改报价')
    expect(document.querySelector('[data-slot="expert-review-dialog"]')).toBeNull()

    await act(async () => {
      dom.q<HTMLButtonElement>('[data-slot="expert-review-trigger"]')?.click()
    })
    const dlg = document.querySelector('[data-slot="expert-review-dialog"]')
    expect(dlg?.textContent).toContain('¥20 / 次')
    expect(dlg?.textContent).toContain('智能玩家-L宇')
    expect(dlg?.querySelector('img[src="/brand/wechat-contact-qr.jpg"]')).not.toBeNull()
    expect(dlg?.querySelector('img[src="/brand/dreamstars-miniapp-code.jpg"]')).not.toBeNull()

    await act(async () => {
      dlg?.querySelector<HTMLButtonElement>('[data-slot="expert-review-copy-link"]')?.click()
    })
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/projects/proj-786/share-link', {
      method: 'POST',
      cache: 'no-store',
    })
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/share/share-auto-786'))
    dom.unmount()
  })

  it('Twin3dRechargePanel 展示 ¥9.9 → 30 积分双收款码与内嵌兑换码，核销成功后实时回写余额', async () => {
    const dom = createDomHarness()
    const onCreditsUpdated = vi.fn()
    globalThis.fetch = vi.fn(async () =>
      Response.json({ ok: true, aiCredits: 30, message: '已充值 30 积分' }),
    ) as typeof fetch

    dom.render(
      <Twin3dRechargePanel
        credits={0}
        generateCost={30}
        accountRemark="owner@home.test"
        onCreditsUpdated={onCreditsUpdated}
      />,
    )

    expect(dom.el.textContent).toContain('¥9.9 → 30 积分')
    expect(dom.el.textContent).toContain('2D 手动布点、避坑体检、预算与 CAD 导出永久免费')
    expect(dom.q('img[src="/brand/donate-wechat-qr.webp"]')).not.toBeNull()
    expect(dom.q('img[src="/brand/donate-alipay-qr.webp"]')).not.toBeNull()

    const input = dom.q<HTMLInputElement>('input')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'FMKJ-786-TEST')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      dom
        .q<HTMLFormElement>('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/membership/redeem',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(onCreditsUpdated).toHaveBeenCalledWith(30)
    dom.unmount()
  })
})
