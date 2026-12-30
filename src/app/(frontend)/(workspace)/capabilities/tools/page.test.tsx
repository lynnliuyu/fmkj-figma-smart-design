import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const { mockRedirect } = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}))

import PluginToolsRedirectPage from './page'

describe('PluginToolsRedirectPage (/capabilities/tools · #845 选项 A)', () => {
  it('访问原实用小工具路由时安全重定向回 /home', () => {
    expect(() => PluginToolsRedirectPage()).toThrow('NEXT_REDIRECT:/home')
    expect(mockRedirect).toHaveBeenCalledWith('/home')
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
