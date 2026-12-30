import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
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

vi.mock('next/navigation', () => ({
  usePathname: () => '/NOTICE',
}))

import NoticePage from './NOTICE/page'
import { AboutNotices } from './(workspace)/settings/about-notices'

const ROOT = process.cwd()

describe('自托管 HarmonyOS Sans SC 字体与许可合规守卫 (#389)', () => {
  it('public/fonts/harmonyos-sans-sc 包含 400/500/700 分片与如实披露的 LICENSE.txt', () => {
    const fontDir = path.join(ROOT, 'public/fonts/harmonyos-sans-sc')
    const licensePath = path.join(fontDir, 'LICENSE.txt')
    expect(existsSync(licensePath)).toBe(true)

    const files = readdirSync(fontDir).filter((f) => f.endsWith('.woff2'))
    expect(files.some((f) => f.startsWith('Regular_'))).toBe(true)
    expect(files.some((f) => f.startsWith('Medium_'))).toBe(true)
    expect(files.some((f) => f.startsWith('Bold_'))).toBe(true)
    expect(files.length).toBe(90)

    const license = readFileSync(licensePath, 'utf8')
    expect(license).toContain('HarmonyOS Sans SC')
    expect(license).toContain('Huawei Device Co., Ltd.')
    expect(license).toContain('原文待补')
    expect(license).toContain('harmonyos-sans-sc-webfont-splitted@1.1.0')
    expect(license).toContain('Unlicense')
    expect(license).not.toContain('Grant: Huawei Device Co., Ltd. grants')
    expect(license).not.toContain('without glyph contour alteration')

    const notice = readFileSync(path.join(ROOT, 'NOTICE'), 'utf8')
    expect(notice).toContain('HarmonyOS Sans SC')
    expect(notice).toContain('Huawei Device Co., Ltd.')
    expect(notice).toContain('harmonyos-sans-sc-webfont-splitted@1.1.0')
    expect(notice).toContain('原文待补')
    expect(notice).toContain('不能为华为字体软件本身重新授权')
    expect(notice).not.toContain('基于官方发布版经')
  })

  it('harmonyos-sans.css 与 twin-3d/src/harmonyos-sans.css 同磁盘 90 个分片一一对应且零外部 CDN', () => {
    const fontDir = path.join(ROOT, 'public/fonts/harmonyos-sans-sc')
    const diskFiles = readdirSync(fontDir).filter((f) => f.endsWith('.woff2'))
    const diskSet = new Set(diskFiles)
    expect(diskFiles.length).toBe(90)
    expect(diskSet.size).toBe(90)

    const extractFontFiles = (cssContent: string): string[] =>
      Array.from(
        cssContent.matchAll(/url\(['"]?\/fonts\/harmonyos-sans-sc\/([^'")]+)['"]?\)/g),
        (match) => match[1]!,
      )

    for (const relPath of [
      'src/app/(frontend)/harmonyos-sans.css',
      'twin-3d/src/harmonyos-sans.css',
    ]) {
      const css = readFileSync(path.join(ROOT, relPath), 'utf8')
      expect(css, relPath).toContain("font-family: 'HarmonyOS Sans SC'")
      expect(css, relPath).toContain('font-weight: 400')
      expect(css, relPath).toContain('font-weight: 500')
      expect(css, relPath).toContain('font-weight: 700')
      expect(css, relPath).toContain("url('/fonts/harmonyos-sans-sc/")
      expect(css, relPath).not.toMatch(/https?:\/\//i)
      expect(css, relPath).not.toContain('local(')

      const referenced = extractFontFiles(css)
      expect(referenced.length, `${relPath} url count`).toBe(90)
      const referencedSet = new Set(referenced)
      expect(referencedSet.size, `${relPath} unique url count`).toBe(90)
      expect(
        [...referencedSet].filter((f) => !diskSet.has(f)),
        `${relPath} missing on disk`,
      ).toEqual([])
      expect(
        [...diskSet].filter((f) => !referencedSet.has(f)),
        `${relPath} unreferenced on disk`,
      ).toEqual([])
    }
  })

  it('styles.css、fanmengTheme 与桌面端 pages.css 修复自引用并将 HarmonyOS Sans SC 置顶', () => {
    const styles = readFileSync(path.join(ROOT, 'src/app/(frontend)/styles.css'), 'utf8')
    expect(styles).toContain("@import './harmonyos-sans.css';")
    expect(styles).not.toContain('--font-sans: var(--font-sans)')
    expect(styles).toContain("'HarmonyOS Sans SC'")
    expect(styles).toContain('-webkit-font-smoothing: antialiased')
    expect(styles).toContain('font-variant-numeric: tabular-nums')

    const theme = readFileSync(path.join(ROOT, 'src/themes/fanmeng/fanmengTheme.ts'), 'utf8')
    expect(theme).toContain("'HarmonyOS Sans SC'")

    const desktopCss = readFileSync(path.join(ROOT, 'desktop/src/renderer/pages.css'), 'utf8')
    expect(desktopCss).toContain("'HarmonyOS Sans SC'")
  })

  it('/NOTICE 公开页与工作台「关于与声明」渲染显著 HarmonyOS Sans 署名且不泄露内部运营兑换码', () => {
    const noticeHtml = renderToStaticMarkup(React.createElement(NoticePage))
    expect(noticeHtml).toContain('本产品使用华为鸿蒙黑体 HarmonyOS Sans 字体')
    expect(noticeHtml).toContain('Huawei Device Co., Ltd.')
    expect(noticeHtml).toContain('harmonyos-sans-sc-webfont-splitted@1.1.0')
    expect(noticeHtml).toContain('原文待补')
    expect(noticeHtml).toContain('湘ICP备2026019710号-1')
    expect(noticeHtml).not.toContain('FMKJ-VIP-2026')
    expect(noticeHtml).not.toContain('兑换码')

    const aboutHtml = renderToStaticMarkup(React.createElement(AboutNotices))
    expect(aboutHtml).toContain('本产品使用华为鸿蒙黑体 HarmonyOS Sans 字体')
    expect(aboutHtml).toContain('href="/NOTICE"')
    expect(aboutHtml).toContain('href="/fonts/harmonyos-sans-sc/LICENSE.txt"')
  })

  it('桌面端「关于」、本地设置页与打包配置均包含 HarmonyOS Sans 署名与 NOTICE 声明', () => {
    const desktopMain = readFileSync(path.join(ROOT, 'desktop/src/main.js'), 'utf8')
    expect(desktopMain).toContain('HarmonyOS Sans')
    expect(desktopMain).toContain('/NOTICE')

    const desktopSettings = readFileSync(
      path.join(ROOT, 'desktop/src/renderer/settings.html'),
      'utf8',
    )
    expect(desktopSettings).toContain('HarmonyOS Sans')
    expect(desktopSettings).toContain('/NOTICE')

    const builderYml = readFileSync(path.join(ROOT, 'desktop/electron-builder.yml'), 'utf8')
    expect(builderYml).toContain('../NOTICE')
  })
})
