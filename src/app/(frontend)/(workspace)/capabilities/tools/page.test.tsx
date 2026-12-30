import fs from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('@/components/hover-prefetch-link', () => ({
  HoverPrefetchLink: ({
    href,
    children,
    className,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement('a', { href, className, ...rest }, children),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => ({ id: 'u-1', name: '演示账号', email: 'demo@fmkj.local' })),
  },
}))

vi.mock('@/plugins/state', () => ({
  getPluginFlags: vi.fn(async () => ({
    'business-card': true,
    'ai-copilot': true,
  })),
}))

import PluginToolsPage from './page'

describe('PluginToolsPage (/capabilities/tools · #617 紧凑小卡片与全局去蓝框)', () => {
  it('去掉冗余「返回能力中心」顶条，采用 2 列紧凑小卡片（h-28 封面、p-3 内边距、无水电布线图入口）', async () => {
    const html = renderToStaticMarkup(await PluginToolsPage())
    expect(html).toContain('实用小工具')
    expect(html).not.toContain('返回能力中心')
    expect(html).toContain('data-slot="tools-card-grid"')
    expect(html).toContain('sm:grid-cols-2')
    expect(html).not.toContain('lg:grid-cols-3')
    expect(html).toContain('data-slot="tool-compact-card"')
    expect(html).toContain('h-28')
    expect(html).toContain('p-3')
    expect(html).not.toContain('aspect-[16/10]')
    expect(html).toContain('名片')
    expect(html).toContain('户型图风格化')
    expect(html).not.toContain('水电布线图')
    expect(html).not.toContain('/capabilities/wiring')
  })

  it('styles.css 禁用点击蓝框（:focus:not(:focus-visible) 无 outline）并将焦点环收敛为低对比中性色', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/app/(frontend)/styles.css'), 'utf8')
    expect(css).toContain(':focus:not(:focus-visible)')
    expect(css).toContain('outline: none !important;')
    expect(css).toContain('--focus-outline-color: var(--ring);')
    expect(css).not.toContain('--ring: #1d5ce6;')
    expect(css).not.toContain('--ring: #60a5fa;')
    expect(css).not.toContain(
      '--astryx-theme-neutral-color-status-fill-accent: light-dark(#1d5ce6, #3b82f6);',
    )
  })
})
