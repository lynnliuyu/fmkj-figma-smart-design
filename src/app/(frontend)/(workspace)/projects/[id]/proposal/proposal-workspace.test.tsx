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

  it('ProposalWorkspace 仅保留单一素白极简模板（无风格圆点切换条）与 2 个顶栏动作', async () => {
    const dom = createDomHarness()
    dom.render(
      <ProposalWorkspace
        projectId="p1"
        projectName="观云府全屋智能"
        hasPoints={true}
        editable={true}
        embedUrl="/print/projects/p1/proposal?template=mono&embed=1"
        fullUrl="/print/projects/p1/proposal?template=mono&from=%2Fprojects%2Fp1%2Fproposal"
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
      />,
    )

    const text = dom.el.textContent ?? ''
    expect(text).toContain('我的智能家方案')
    expect(text).not.toContain('水电施工交底版')
    expect(text).not.toContain('施工交付包')
    expect(text).not.toContain('CAD')
    expect(text).toContain('导出 PDF')
    expect(text).toContain('分享')
    expect(text).not.toContain('分享给家人 / 电工')
    expect(text).toContain('¥20 找专属顾问 1 对 1 审方案改报价')

    // #861：无多余风格切换圆点条
    expect(dom.q('[data-slot="proposal-style-dots"]')).toBeNull()
    expect(dom.qa('button[data-proposal-style]')).toHaveLength(0)

    // 导出 PDF 与 iframe 均直指 mono 单模板
    const exportLink = dom
      .qa<HTMLAnchorElement>('a')
      .find((a) => a.textContent?.includes('导出 PDF'))
    expect(exportLink?.getAttribute('href')).toBe(
      '/print/projects/p1/proposal?template=mono&from=%2Fprojects%2Fp1%2Fproposal',
    )
    expect(dom.q('[data-iframe-src]')?.getAttribute('data-iframe-src')).toBe(
      '/print/projects/p1/proposal?template=mono&embed=1',
    )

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
        embedUrl={null}
        fullUrl={null}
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
