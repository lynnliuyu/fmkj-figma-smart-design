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

import { LandingFooter } from './landing-chrome'

// 注意：这里故意写死独立字面期望值（不从 @/lib/brand 复用同一常量），避免同义反复。
describe('LandingFooter ICP 合规门禁', () => {
  it('default 与 warm-blueprint 双色调均精确渲染工信部备案号与链接', () => {
    for (const tone of ['default', 'warm-blueprint'] as const) {
      const html = renderToStaticMarkup(<LandingFooter tone={tone} />)
      expect(html).toContain('繁梦空间智能信息技术')
      expect(html).toContain('湘ICP备2026019710号-1')
      expect(html).toContain('href="https://beian.miit.gov.cn/"')
      expect(html).toContain('HarmonyOS Sans')
      expect(html).toContain('href="/NOTICE"')
      expect(html).toContain('/brand/wechat-contact-qr.jpg')
      expect(html).toContain('微信扫码咨询 · 智能玩家-L宇')
    }
  })
})
