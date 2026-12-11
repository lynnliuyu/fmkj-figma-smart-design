import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@/components/hover-prefetch-link', () => ({
  HoverPrefetchLink: ({
    href,
    children,
    className,
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement('a', { href, className }, children),
}))

import TemplateCenterPage from './page'

describe('TemplateCenterPage (/capabilities/templates · #469)', () => {
  it('保持纯同步静态渲染、移除点位图占位横条、修正文档风格文案并采用 4 列紧凑网格', () => {
    const output = TemplateCenterPage()
    // 严禁退回 async 组件（避免触发 Suspense 骨架屏）
    expect(output).not.toBeInstanceOf(Promise)

    const html = renderToStaticMarkup(output)
    expect(html).toContain('模板中心')
    expect(html).toContain('方案模板')
    expect(html).toContain('文档风格')
    expect(html).toContain('报价单与方案书统一采用以下文档风格')
    expect(html).toContain('xl:grid-cols-4')

    expect(html).not.toContain('点位图显示')
    expect(html).not.toContain('显示设置')
    expect(html).not.toContain('报价单与合同共用')
  })
})
