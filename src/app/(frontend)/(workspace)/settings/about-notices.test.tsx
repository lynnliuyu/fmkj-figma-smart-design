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
    ...rest
  }: Record<string, unknown> & {
    href: string
  }) => React.createElement('a', { href, ...rest }, children as React.ReactNode),
}))

import { AboutNotices } from './about-notices'

describe('AboutNotices（设置 → 关于与声明）', () => {
  it('展示新版微信交流二维码卡片（智能玩家-L宇）及 HarmonyOS Sans 字体声明', () => {
    const html = renderToStaticMarkup(<AboutNotices />)
    expect(html).toContain('联系我们 · 微信交流')
    expect(html).toContain('智能玩家-L宇')
    expect(html).toContain('/brand/wechat-contact-qr.jpg')
    expect(html).toContain('HarmonyOS Sans')
    expect(html).toContain('href="/NOTICE"')
  })
})
