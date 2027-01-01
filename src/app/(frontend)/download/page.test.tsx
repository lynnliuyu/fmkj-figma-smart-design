import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt?: string; src?: string }) =>
    React.createElement('img', { alt: alt ?? '', src: src ?? '' }),
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: Record<string, unknown> & {
    href: string
  }) => React.createElement('a', { href, ...rest }, children as React.ReactNode),
}))

vi.mock('@/components/download/desktop-downloads', () => ({
  DesktopHeroActions: () => React.createElement('div', { 'data-testid': 'hero-actions' }),
  DesktopPlatformCards: () => React.createElement('div', { 'data-testid': 'platform-cards' }),
}))

vi.mock('@/components/landing/landing-nav', () => ({
  LandingNav: () => React.createElement('nav', { 'data-testid': 'landing-nav' }),
}))

import DownloadPage from './page'

describe('DownloadPage（/download 桌面客户端下载页）', () => {
  it('展示新版微信联系卡片（智能玩家-L宇）与页脚二维码', () => {
    const html = renderToStaticMarkup(<DownloadPage />)
    expect(html).toContain('微信联系 · 智能玩家-L宇')
    expect(html).toContain('微信扫码咨询 · 智能玩家-L宇')
    expect(html).toContain('/brand/wechat-contact-qr.jpg')
    expect(html).toContain('data-slot="download-wechat-card"')
    expect(html).toContain('data-slot="footer-wechat-qr"')
    expect(html).not.toContain('报价与合同')
    expect(html).not.toContain('私有化部署')
    expect(html).not.toContain('商务合作')
    expect(html).not.toContain('客户打开您发送的')
  })
})
