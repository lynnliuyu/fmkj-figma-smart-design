// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PROJECT_NAV_SECTIONS } from '@/lib/projects'
import { getPluginFlags } from '@/plugins/state'
import { createDomHarness } from '@/test-utils/ui-fixtures'

const { mockRefresh, mockRedirect, mockSetShareSettings, mockToast, mockGetCompanyInfo } =
  vi.hoisted(() => ({
    mockRefresh: vi.fn(),
    mockRedirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`)
    }),
    mockSetShareSettings: vi.fn(async () => ({ ok: true as const })),
    mockToast: vi.fn(),
    mockGetCompanyInfo: vi.fn(async () => ({ disabledPlugins: ['proposal', 'after-sales'] })),
  }))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => null) },
}))

vi.mock('@/lib/cached-data', () => ({
  getCompanyInfo: mockGetCompanyInfo,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
  redirect: mockRedirect,
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => mockToast,
}))

vi.mock('../archive/actions', () => ({
  setShareSettings: mockSetShareSettings,
}))

vi.mock('../archive/share-settings', () => ({
  ShareSettings: ({ defaultExpanded }: { defaultExpanded?: boolean }) => (
    <div data-testid="share-settings-mock" data-default-expanded={String(defaultExpanded)}>
      ShareSettings
    </div>
  ),
}))

import ProjectArchiveRedirectPage from '../archive/page'
import { ProposalWorkspace } from './proposal-workspace'

const SHARE_CONFIG = {
  enabled: true,
  hasPassword: false,
  token: 'tok-123',
  role: 'read' as const,
  expiresAt: null,
}

describe('Issue #783 / #861 · 单模板极简方案页 + 4 步主导航 + 历史归档重定向', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('项目主导航为 4 步纯业主视角：点位 · 预算 · 方案 · 我家 (#786)', () => {
    expect(PROJECT_NAV_SECTIONS.map((s) => [s.segment, s.label])).toEqual([
      ['point-map', '点位'],
      ['quotes', '预算'],
      ['proposal', '方案'],
      [null, '我家'],
    ])
  })

  it('ProposalWorkspace 原生全屏直出画册（无 iframe / 无外层卡片）并原地提供打印、导出 PDF 与分享 (#876)', async () => {
    const dom = createDomHarness()
    dom.render(
      <ProposalWorkspace
        projectId="p1"
        projectName="观云府全屋智能"
        hasPoints={true}
        pageCount={5}
        chapters={[
          { id: 'owner-page-cover', label: '封面' },
          { id: 'owner-page-day', label: '你家的一天' },
          { id: 'owner-page-rooms', label: '空间巧思' },
          { id: 'owner-page-principles', label: '安全与避坑' },
          { id: 'owner-page-summary', label: '预算与开工' },
        ]}
        exportName="观云府全屋智能-素白极简"
        editable={true}
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
      >
        <div data-testid="native-deck" data-export-page="sheet">
          原生方案画册内容
        </div>
      </ProposalWorkspace>,
    )

    const text = dom.el.textContent ?? ''
    expect(text).toContain('我的智能家方案')
    expect(text).toContain('共 5 页')
    expect(dom.q('[data-slot="proposal-chapter-nav"]')?.textContent).toContain('你家的一天')
    expect(dom.q('[data-chapter-jump="owner-page-summary"]')?.textContent).toBe('预算与开工')
    expect(dom.q('[data-slot="proposal-toolbar"]')?.className).toContain('print:hidden')
    expect(text).not.toContain('水电施工交底版')
    expect(text).not.toContain('施工交付包')
    expect(text).not.toContain('CAD')
    expect(text).toContain('打印')
    expect(text).toContain('导出 PDF')
    expect(text).toContain('分享')
    expect(text).not.toContain('分享给家人 / 电工')
    expect(text).toContain('¥20 专家 1 对 1 审方案改报价')

    // #861：无多余风格切换圆点条
    expect(dom.q('[data-slot="proposal-style-dots"]')).toBeNull()
    expect(dom.qa('button[data-proposal-style]')).toHaveLength(0)

    // #876：零 iframe 套娃、直接渲染原生方案画册子节点
    expect(dom.q('iframe')).toBeNull()
    expect(dom.q('[data-iframe-src]')).toBeNull()
    expect(dom.q('[data-testid="native-deck"]')?.textContent).toContain('原生方案画册内容')

    // 导出 PDF 为原地按钮（不再跳去 /print/projects/...），底部服务横幅带 print:hidden
    const exportBtn = dom.q<HTMLButtonElement>('[data-slot="proposal-export-pdf-btn"]')
    expect(exportBtn?.tagName).toBe('BUTTON')
    const printBtn = dom.q<HTMLButtonElement>('[data-slot="proposal-print-btn"]')
    expect(printBtn?.tagName).toBe('BUTTON')
    expect(
      dom.q('[data-slot="page-bottom-service-banners"]')?.className.includes('print:hidden'),
    ).toBe(true)

    // #870：点击「分享」打开极简轻弹窗，安全设置默认折叠
    const shareBtn = dom.q<HTMLButtonElement>('[data-slot="proposal-share-trigger"]')
    await act(async () => {
      shareBtn?.click()
    })
    expect(document.body.textContent).toContain('公开只读链接')
    expect(document.body.textContent).toContain('持链接可免登录查看方案与清单')
    expect(document.body.textContent).toContain('复制链接')
    expect(document.body.textContent).not.toContain('分享给家人 / 电工')
    expect(
      document.body
        .querySelector('[data-testid="share-settings-mock"]')
        ?.getAttribute('data-default-expanded'),
    ).toBe('false')

    dom.unmount()
  })

  it('0 点位空态清晰引导去布置点位，避免空白画册', () => {
    const dom = createDomHarness()
    dom.render(
      <ProposalWorkspace
        projectId="p1"
        projectName="空项目"
        hasPoints={false}
        editable={true}
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
      />,
    )

    expect(dom.el.textContent).toContain('尚未布置设备点位')
    const goPointMap = dom
      .qa<HTMLAnchorElement>('a')
      .find((a) => a.textContent?.includes('去布置点位'))
    expect(goPointMap?.getAttribute('href')).toBe('/projects/p1/point-map')
    dom.unmount()
  })

  it('点击「幻灯片演示」打开全屏 4:3 翻页叠加层，支持 ←/→ 翻页、ESC 退出、零重复 ID 与焦点恢复 (#898 / #910 / #912)', async () => {
    const dom = createDomHarness()
    dom.render(
      <ProposalWorkspace
        projectId="p1"
        projectName="观云府"
        hasPoints={true}
        pageCount={2}
        slideshowSlides={[
          <section key="s1" id="owner-page-cover" data-export-page="slide" data-testid="slide-one">
            第一页内容
          </section>,
          <section
            key="s2"
            id="owner-page-overview"
            data-export-page="slide"
            data-testid="slide-two"
          >
            第二页内容
          </section>,
        ]}
        editable={true}
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
      >
        <section id="owner-page-cover" data-export-page="slide" data-testid="native-deck">
          滚动主画册
        </section>
      </ProposalWorkspace>,
    )

    expect(dom.q('[data-slot="proposal-slideshow-overlay"]')).toBeNull()
    const trigger = dom.q<HTMLButtonElement>('[data-slot="proposal-slideshow-btn"]')
    expect(trigger?.textContent).toContain('幻灯片演示')
    trigger?.focus()

    await act(async () => {
      trigger?.click()
    })
    expect(dom.q('[data-slot="proposal-slideshow-overlay"]')).not.toBeNull()
    // 演示态打开时底层滚动副本卸载，DOM 中只有一个 id="owner-page-cover" 与一个 data-export-page
    expect(dom.q('[data-testid="native-deck"]')).toBeNull()
    expect(dom.qa('#owner-page-cover')).toHaveLength(1)
    expect(dom.qa('[data-export-page="slide"]')).toHaveLength(1)
    expect(dom.q('[data-testid="slide-one"]')?.textContent).toContain('第一页内容')
    expect(dom.q('[data-slot="proposal-slideshow-pager"]')?.textContent).toContain('01')

    // 焦点在按钮上时按 Space 不应劫持翻页
    const nextBtn = dom.q<HTMLButtonElement>('[data-slot="proposal-slideshow-next"]')!
    await act(async () => {
      nextBtn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(dom.q('[data-testid="slide-one"]')?.textContent).toContain('第一页内容')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    })
    expect(dom.q('[data-testid="slide-two"]')?.textContent).toContain('第二页内容')
    expect(dom.q('[data-slot="proposal-slideshow-pager"]')?.textContent).toContain('02')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    })
    expect(dom.q('[data-testid="slide-one"]')?.textContent).toContain('第一页内容')

    await act(async () => {
      nextBtn.click()
    })
    expect(dom.q('[data-testid="slide-two"]')?.textContent).toContain('第二页内容')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(dom.q('[data-slot="proposal-slideshow-overlay"]')).toBeNull()
    expect(dom.q('[data-testid="native-deck"]')).not.toBeNull()
    expect(document.activeElement).toBe(trigger)

    // r3：演示态打开时触发 beforeprint，必须同步关闭演示并立刻重挂底层方案画册（防 Cmd+P 打出白页）
    expect(dom.q('[data-slot="proposal-native-deck"]')?.className).toContain('print:!min-h-0')
    await act(async () => {
      trigger?.click()
    })
    expect(dom.q('[data-slot="proposal-slideshow-overlay"]')).not.toBeNull()
    expect(dom.q('[data-testid="native-deck"]')).toBeNull()
    let mountedSync = false
    await act(async () => {
      window.dispatchEvent(new Event('beforeprint'))
      mountedSync =
        dom.q('[data-slot="proposal-slideshow-overlay"]') === null &&
        dom.q('[data-testid="native-deck"]') !== null
    })
    expect(mountedSync).toBe(true)
    expect(dom.q<HTMLElement>('[data-slot="proposal-native-deck"]')?.style.minHeight).toBe('')
    dom.unmount()
  })

  it('/projects/[id]/archive 平滑重定向至 /projects/[id]/proposal', async () => {
    await expect(
      ProjectArchiveRedirectPage({ params: Promise.resolve({ id: 'proj-42' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/projects/proj-42/proposal')
    expect(mockRedirect).toHaveBeenCalledWith('/projects/proj-42/proposal')
  })

  it('方案书为核心免费基础能力：即使 disabledPlugins 包含 proposal 也默认启用', async () => {
    const flags = await getPluginFlags('u1')
    expect(flags.proposal).toBe(true)
    expect(flags['after-sales']).toBe(false)
  })
})
