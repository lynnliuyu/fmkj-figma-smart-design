// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PROJECT_NAV_SECTIONS } from '@/lib/projects'
import { getPluginFlags } from '@/plugins/state'
import { createDomHarness } from '@/test-utils/ui-fixtures'

const {
  mockRefresh,
  mockRedirect,
  mockSetDeliverables,
  mockSetShareSettings,
  mockToast,
  mockGetCompanyInfo,
} = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
  mockSetDeliverables: vi.fn(async () => ({ ok: true as const })),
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
  setDeliverables: mockSetDeliverables,
  setShareSettings: mockSetShareSettings,
}))

vi.mock('../archive/share-settings', () => ({
  ShareSettings: () => <div data-testid="share-settings-mock">ShareSettings</div>,
}))

import ProjectArchiveRedirectPage from '../archive/page'
import { ProposalWorkspace, type ProposalDeckStyle } from './proposal-workspace'

const STYLES: ProposalDeckStyle[] = [
  {
    value: 'qixu',
    label: '气序建筑',
    swatch: '#c8732a',
    embedUrl: '/print/projects/p1/proposal?template=qixu&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=qixu&from=%2Fprojects%2Fp1%2Fproposal',
  },
  {
    value: 'atelier',
    label: '暖纸画册',
    swatch: '#9c7c57',
    embedUrl: '/print/projects/p1/proposal?template=atelier&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=atelier&from=%2Fprojects%2Fp1%2Fproposal',
  },
  {
    value: 'minimal',
    label: '极简留白',
    swatch: '#18181b',
    embedUrl: '/print/projects/p1/proposal?template=minimal&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=minimal&from=%2Fprojects%2Fp1%2Fproposal',
  },
  {
    value: 'luxe',
    label: '黑金私宅',
    swatch: '#b8944a',
    embedUrl: '/print/projects/p1/proposal?template=luxe&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=luxe&from=%2Fprojects%2Fp1%2Fproposal',
  },
]

const SHARE_CONFIG = {
  enabled: true,
  hasPassword: false,
  token: 'tok-123',
  role: 'read' as const,
  expiresAt: null,
}

describe('Issue #783 · 极简方案页 + 4 步主导航 + 历史归档重定向 + 去卖模板默认开启', () => {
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

  it('ProposalWorkspace 首屏展示 1 键版本切换、4 套免费风格圆点与 3 个顶栏动作，零底部冗余大表单', async () => {
    const dom = createDomHarness()
    dom.render(
      <ProposalWorkspace
        projectId="p1"
        projectName="观云府全屋智能"
        hasPoints={true}
        editable={true}
        activeTemplate="qixu"
        styles={STYLES}
        constructionEmbedUrl="/print/projects/p1/proposal?template=construction-pack&embed=1"
        constructionFullUrl="/print/projects/p1/proposal?template=construction-pack&from=%2Fprojects%2Fp1%2Fproposal"
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
        cadDownloadUrl="/api/projects/p1/dxf"
        cadPreviewUrl="/capabilities/cad?project=p1&from=%2Fprojects%2Fp1%2Fproposal"
        wiringPrintUrl="/print/projects/p1/wiring?from=%2Fprojects%2Fp1%2Fproposal"
        plansPrintUrl="/print/projects/p1/plans?from=%2Fprojects%2Fp1%2Fproposal"
        checklistPrintUrl="/print/projects/p1/checklist?from=%2Fprojects%2Fp1%2Fproposal"
        zipDocs={[
          {
            key: 'proposal',
            title: '业主方案书',
            url: '/print/projects/p1/proposal?template=qixu',
          },
        ]}
      />,
    )

    const text = dom.el.textContent ?? ''
    expect(text).toContain('我的智能家方案')
    expect(text).toContain('水电施工交底版')
    expect(text).toContain('导出 PDF')
    expect(text).toContain('分享给家人 / 电工')
    expect(text).toContain('施工交付包')
    expect(text).toContain('¥20 找专属顾问 1 对 1 审方案改报价')

    // 底部 12 行勾选大表单、合同与售后占位、臃肿模板弹窗、B2B 文案均彻底移除
    expect(text).not.toContain('业主方案书')
    expect(text).not.toContain('分享给业主')
    expect(text).not.toContain('给客户的资料')
    expect(text).not.toContain('给电工的图纸')
    expect(text).not.toContain('返回归档')
    expect(text).not.toContain('更换模板')
    expect(text).not.toContain('售后维保')

    // 导出 PDF 链接自带 ?from=/projects/p1/proposal
    const exportLink = dom
      .qa<HTMLAnchorElement>('a')
      .find((a) => a.textContent?.includes('导出 PDF'))
    expect(exportLink?.getAttribute('href')).toBe(
      '/print/projects/p1/proposal?template=qixu&from=%2Fprojects%2Fp1%2Fproposal',
    )

    // 4 套免费风格圆点：点击切换为「暖纸画册」并调用 setDeliverables
    const styleButtons = dom.qa<HTMLButtonElement>('button[data-proposal-style]')
    expect(styleButtons.length).toBe(4)
    const atelierBtn = dom.q<HTMLButtonElement>('button[data-proposal-style="atelier"]')
    await act(async () => {
      atelierBtn?.click()
    })
    expect(mockSetDeliverables).toHaveBeenCalledWith('p1', { proposalTemplate: 'atelier' })
    expect(dom.q('[data-iframe-src]')?.getAttribute('data-iframe-src')).toBe(
      '/print/projects/p1/proposal?template=atelier&embed=1',
    )

    // 点击「水电施工交底版」切换至施工交底 iframe
    const constructionTab = dom
      .qa<HTMLButtonElement>('button')
      .find((b) => b.textContent?.includes('水电施工交底版'))
    await act(async () => {
      constructionTab?.click()
    })
    expect(dom.q('[data-iframe-src]')?.getAttribute('data-iframe-src')).toBe(
      '/print/projects/p1/proposal?template=construction-pack&embed=1',
    )

    // 点击「分享给家人 / 电工」打开轻弹窗
    const shareBtn = dom
      .qa<HTMLButtonElement>('button')
      .find((b) => b.textContent?.includes('分享给家人 / 电工'))
    await act(async () => {
      shareBtn?.click()
    })
    expect(document.body.textContent).toContain('免登录只读分享链接')
    expect(document.body.textContent).toContain('复制链接')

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
        activeTemplate="qixu"
        styles={STYLES}
        constructionEmbedUrl={null}
        constructionFullUrl={null}
        shareToken="tok-123"
        shareConfig={SHARE_CONFIG}
        cadDownloadUrl={null}
        cadPreviewUrl={null}
        wiringPrintUrl={null}
        plansPrintUrl={null}
        checklistPrintUrl={null}
        zipDocs={[]}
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
