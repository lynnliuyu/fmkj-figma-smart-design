import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

describe('自托管 HarmonyOS Sans SC 字体与排版基线守卫 (#389)', () => {
  it('public/fonts/harmonyos-sans-sc 包含 400/500/700 分片与许可声明', () => {
    const fontDir = path.join(ROOT, 'public/fonts/harmonyos-sans-sc')
    expect(existsSync(path.join(fontDir, 'LICENSE.txt'))).toBe(true)
    const files = readdirSync(fontDir).filter((f) => f.endsWith('.woff2'))
    expect(files.some((f) => f.startsWith('Regular_'))).toBe(true)
    expect(files.some((f) => f.startsWith('Medium_'))).toBe(true)
    expect(files.some((f) => f.startsWith('Bold_'))).toBe(true)
    expect(files.length).toBeGreaterThanOrEqual(200)

    const notice = readFileSync(path.join(ROOT, 'NOTICE'), 'utf8')
    expect(notice).toContain('HarmonyOS Sans SC')
    expect(notice).toContain('Huawei Device Co., Ltd.')
  })

  it('harmonyos-sans.css 全量指向本地 /fonts/harmonyos-sans-sc/*.woff2 且零外部 CDN', () => {
    const css = readFileSync(path.join(ROOT, 'src/app/(frontend)/harmonyos-sans.css'), 'utf8')
    expect(css).toContain("font-family: 'HarmonyOS Sans SC'")
    expect(css).toContain('font-weight: 400')
    expect(css).toContain('font-weight: 500')
    expect(css).toContain('font-weight: 700')
    expect(css).toContain("url('/fonts/harmonyos-sans-sc/")
    expect(css).not.toMatch(/https?:\/\//i)
    expect(css).not.toContain('local(')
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
})
