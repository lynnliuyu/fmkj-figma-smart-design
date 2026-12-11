import fs from 'node:fs'
import path from 'node:path'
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

  it('P1-6 (#475)：素白极简配备极简建筑封面图，预算速览使用独立封面图与标语与栖序雅致彻底区分', () => {
    const html = renderToStaticMarkup(TemplateCenterPage())

    // 素白极简（mono）不再纯白空白块，使用专用极简建筑线条 SVG 封面
    expect(html).toContain('data-template-cover="mono"')
    expect(html).toContain('/proposal/photos/cover-mono-minimal.svg')
    expect(
      fs.existsSync(path.join(process.cwd(), 'public/proposal/photos/cover-mono-minimal.svg')),
    ).toBe(true)

    // 预算速览（quick）使用独立封面图与标语，不再与栖序雅致重复
    expect(html).toContain('data-template-cover="quick"')
    expect(html).toContain('/proposal/photos/thumbs/home.webp')
    expect(html).toContain('一眼看清配置与总预算。')
    expect(fs.existsSync(path.join(process.cwd(), 'public/proposal/photos/thumbs/home.webp'))).toBe(
      true,
    )
    const quickIdx = html.indexOf('data-template-cover="quick"')
    const quickEnd = html.indexOf('</div>', html.indexOf('</div>', quickIdx) + 1)
    const quickBlock = html.slice(quickIdx, quickEnd)
    expect(quickBlock).not.toContain('cover-qixu.webp')
    expect(quickBlock).not.toContain('让家，懂你的生活。')
  })
})
