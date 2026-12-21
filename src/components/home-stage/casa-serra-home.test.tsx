// @vitest-environment happy-dom
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, ...r }: any) => (
    <a data-next-link="" href={href} {...r}>
      {children}
    </a>
  ),
}))

import * as home from '@/components/home-stage/casa-serra-home'
import * as stage from '@/components/home-stage/stage-data'
import { ICP_FILING_NUMBER, ICP_FILING_URL } from '@/lib/brand'
import { buildTwin3dIframeSrc } from '@/lib/twin3d-payload'
import * as fx from '@/test-utils/ui-fixtures'

const { CasaSerraHome } = home
const RELEASED_MANIFEST = fx.makeReleasedDesktopManifest()

describe('首页画廊', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  const renderHome = (desktopAllowed = false, desktopReleases = fx.UNRELEASED_DESKTOP_MANIFEST) =>
    dom.render(<CasaSerraHome desktopAllowed={desktopAllowed} desktopReleases={desktopReleases} />)

  beforeEach(() => {
    dom = fx.createDomHarness('section')
    fx.stubBrowserApis('animate', null)
  })
  afterEach(() => (dom.unmount(), vi.restoreAllMocks()))

  it('首屏只保留双样板、演示、报价入口、下载和备案', () => {
    const html = renderToStaticMarkup(
      <CasaSerraHome desktopAllowed={false} desktopReleases={fx.UNRELEASED_DESKTOP_MANIFEST} />,
    )
    fx.expectTexts(
      html,
      `繁梦空间|110㎡ 平层|180㎡ 独栋|报价 / 方案|开始创作|专业版|自动播放|点击设备查看 3D|${ICP_FILING_NUMBER}|${ICP_FILING_URL}`,
    )
    expect(html).not.toMatch(
      /gallery-console|gallery-hint|gallery-touch-hint|gallery-rail|参考预算|¥|29,?535|50,?203|proposal-drawer|进入工作台|免费画点位图|桌面端/,
    )
    expect(html).not.toMatch(
      /点位|全景沙盘|黄金角|主卧氛围|厨卫特写|透视墙|地暖|Wi-Fi|资产展台|车位快充|home-device-chain|hero-scroll-track|fm-liquid-glass|<filter/,
    )

    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    fx.expectTexts(
      header,
      '时间|天气|点击切换天气|自动播放|漫游|智控|data-picker="smart"|方案手册|href="/guide?from=/"|报价 / 方案|href="/demo/110"|微信|开始创作|专业版|data-picker="time"',
      'wechat-contact-popover|gallery-rail|gallery-backdrop',
    )
    expect(header).not.toMatch(
      /aria-label="场景"|astryx-button|astryx-icon-button|astryx-segmented-control/,
    )
  })

  it('无 WebGL 仍可直进示例项目详情页和前往极简上传页', () => {
    renderHome()
    dom.expectAbsent('iframe|a[href="/projects"]')
    expect(dom.el.textContent).toContain('开启硬件加速')
    expect(dom.q('header a[href="/express"]')?.textContent).toContain('开始创作')
    expect(dom.q('header a[href="/download"]')?.textContent).toContain('专业版')
    expect(dom.q('header a[href="/demo/110"]')?.textContent).toContain('报价 / 方案')
  })

  it('顶栏无框「微信」轻弹窗展示二维码并支持 Esc/点外关闭 (#600 / #801)', () => {
    renderHome()
    const wechatBtn = dom.q<HTMLButtonElement>('[data-action="wechat-contact-toggle"]')!
    const popover = () => dom.slot('wechat-contact-popover')
    const expectOpen = (open: boolean) => {
      expect(wechatBtn.getAttribute('aria-expanded')).toBe(String(open))
      expect(Boolean(popover())).toBe(open)
    }

    expect(wechatBtn.className).toContain('gallery-link')
    expectOpen(false)
    dom.click(wechatBtn)
    expectOpen(true)
    fx.expectTexts(
      popover()?.textContent,
      '微信咨询 · 智能玩家-L宇|扫码加微信 · 方案演示 / 定制合作 / 客户端体验',
    )
    expect(popover()?.querySelector('img')?.getAttribute('src')).toBe(
      '/brand/wechat-contact-qr.jpg',
    )

    dom.key(document, 'Escape')
    expectOpen(false)

    dom.click(wechatBtn)
    expectOpen(true)
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(popover()).toBeNull()
  })

  it('顶栏主按钮在网页端引导「开始创作」，桌面客户端可直进工作台 (#790 / #801)', () => {
    renderHome(false, RELEASED_MANIFEST)
    expect(dom.q('header a[href="/express"]')?.textContent).toContain('开始创作')
    expect(dom.q('header a[href="/download"]')?.textContent).toContain('专业版')
    renderHome(true, RELEASED_MANIFEST)
    expect(dom.q('a[href="/projects"]')?.textContent).toBe('进入工作台')
  })

  it('电影级 2D→3D 升维与回落缓动曲线严格单调且覆盖 5 阶段高光节点 (#553)', () => {
    const checkMono = (fn: (t: number) => number, step: number, max: number, asc: boolean) => {
      for (let t = step, prev = fn(0); t <= max; t += step) {
        const cur = fn(t)
        if (asc) expect(cur).toBeGreaterThanOrEqual(prev)
        else expect(cur).toBeLessThanOrEqual(prev)
        prev = cur
      }
    }
    expect(home.RETURN_TO_PLAN_MS).toBeGreaterThanOrEqual(650)
    expect(home.RETURN_TO_PLAN_MS).toBeLessThanOrEqual(800)
    expect(home.GROWTH_MS).toBeGreaterThanOrEqual(5800)
    expect(home.GROWTH_MS).toBeLessThanOrEqual(6400)
    expect([home.returnProgressAt(0), home.returnProgressAt(home.RETURN_TO_PLAN_MS)]).toEqual([
      1, 0,
    ])
    checkMono(home.returnProgressAt, 20, home.RETURN_TO_PLAN_MS, false)
    for (const [ms, expected] of home.GROWTH_KEYFRAMES)
      expect(home.growthProgressAt(ms)).toBeCloseTo(expected, 6)
    checkMono(home.growthProgressAt, 50, home.GROWTH_MS, true)
  })
})

describe('stage-data & twin-3d hero URL builder', () => {
  const twinSrc = (over: Partial<Parameters<typeof buildTwin3dIframeSrc>[0]>) =>
    buildTwin3dIframeSrc({
      mode: 'hero',
      plan: stage.REFERENCE_RESIDENCE_PLAN_ID,
      hostOrigin: 'https://fmkj.example.com',
      ...over,
    })

  it('builds clean embed=hero and interactive /demo iframe URLs for reference_residence_110', () => {
    fx.expectTexts(
      twinSrc({ mode: 'hero', view: '3d', theme: 'night', intro: false }),
      'embed=hero|plan=reference_residence_110|view=3d|theme=night|intro=0|origin=https%3A%2F%2Ffmkj.example.com',
    )
    fx.expectTexts(
      twinSrc({
        mode: 'share',
        interactive: true,
        title: stage.REFERENCE_RESIDENCE_META.fullTitle,
      }),
      'embed=share|plan=reference_residence_110',
      'perm=view',
    )
  })

  it('首页 URL 构建不再透传已移除的 backdrop 参数 (#663)', () => {
    fx.expectTexts(
      twinSrc({ mode: 'hero', hostOrigin: 'http://localhost:3000', view: '2d', theme: 'night' }),
      'plan=reference_residence_110|theme=night',
      'backdrop=',
    )
  })
})
