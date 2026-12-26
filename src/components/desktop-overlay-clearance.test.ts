import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8')

describe('桌面端原生控制区 138×40 / 80px 避让契约 (#817)', () => {
  it('styles.css 排除 [role=radio] 并为旧顶栏与 3D 全屏顶栏预留安全边距', () => {
    const css = read('src/app/(frontend)/styles.css')
    expect(css).toContain("[role='radio']")
    expect(css).toContain("[role='radiogroup']")
    expect(css).toMatch(
      /\[data-desktop-platform='win32'\][\s\S]*?\.desktop-login-header[\s\S]*?padding-inline-end:\s*152px/,
    )
    expect(css).toMatch(
      /\[data-desktop-platform='win32'\][\s\S]*?\.twin3d-fullscreen-top[\s\S]*?padding-inline-end:\s*152px/,
    )
    expect(css).toMatch(
      /\[data-desktop-platform='darwin'\][\s\S]*?\.desktop-print-toolbar[\s\S]*?padding-inline-start:\s*84px/,
    )
  })

  it('desktop-overlays.css 覆盖 Lightbox / LandingNav / Demo / 点位图全屏 / 图片预览 / 3D 首页', () => {
    const css = read('src/app/(frontend)/desktop-overlays.css')
    for (const selector of [
      '.desktop-lightbox-header',
      '.desktop-point-map-fullscreen-toolbar',
      '.desktop-landing-header',
      '.desktop-demo-header',
      '.desktop-image-preview-backdrop',
      '.gallery-header',
      '.desktop-gallery-back',
    ]) {
      expect(css).toContain(selector)
    }
    expect(css).toContain('padding-inline-end: 152px')
    expect(css).toContain('padding-inline-start: 84px')
    expect(css).toContain('padding-top: 48px')
    expect(css).toContain('max(var(--edge, 1.5rem), 152px)')
  })

  it('受影响组件均已挂载对应避让类与桌面后退入口', () => {
    const layout = read('src/app/(frontend)/layout.tsx')
    expect(layout).toContain("import './desktop-overlays.css'")

    const lightbox = read('src/app/(frontend)/(workspace)/projects/[id]/overview-2d-lightbox.tsx')
    expect(lightbox).toContain('desktop-drag-region desktop-lightbox-header')
    expect(lightbox).toContain('DesktopBackButton')

    const landingNav = read('src/components/landing/landing-nav.tsx')
    expect(landingNav).toContain('desktop-drag-region desktop-landing-header')
    expect(landingNav).toContain('DesktopBackButton')

    const demoOverview = read('src/app/(frontend)/demo/_components/demo-project-overview.tsx')
    expect(demoOverview).toContain('desktop-demo-header desktop-drag-region')

    const pointMapToolbar = read(
      'src/app/(frontend)/(workspace)/projects/[id]/point-map/editor-toolbar.tsx',
    )
    expect(pointMapToolbar).toContain('desktop-drag-region desktop-point-map-fullscreen-toolbar')

    const reportsTabs = read('src/app/(frontend)/(workspace)/settings/reports/reports-tabs.tsx')
    expect(reportsTabs).toContain('desktop-image-preview-backdrop')

    const galleryControls = read('src/components/home-stage/gallery-controls.tsx')
    expect(galleryControls).toContain('DesktopBackButton tone="gallery"')
  })
})
