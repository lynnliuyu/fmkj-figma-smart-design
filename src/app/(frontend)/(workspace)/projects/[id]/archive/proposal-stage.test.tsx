// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    React.createElement('a', { href, ...rest }, children),
}))

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  showToast: vi.fn(),
  setDeliverables: vi.fn(async () => ({ ok: true as const })),
  setShareSettings: vi.fn(async () => ({
    ok: true as const,
    config: { enabled: true, expiresAt: null, hasPassword: true },
  })),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => mocks.showToast,
}))

vi.mock('./actions', () => ({
  setDeliverables: mocks.setDeliverables,
  setShareSettings: mocks.setShareSettings,
  setProjectArchived: vi.fn(async () => ({ ok: true as const })),
}))

import { DeliveryPackage, type DeliveryDoc } from './delivery-package'
import { ProposalStage, type ProposalStageStyle } from './proposal-stage'
import { ShareSettings } from './share-settings'

const STYLES: ProposalStageStyle[] = [
  {
    value: 'qixu',
    label: '栖序雅致',
    swatch: '#7773b8',
    embedUrl: '/print/projects/p1/proposal?template=qixu&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=qixu',
  },
  {
    value: 'mono',
    label: '素白极简',
    swatch: '#111111',
    embedUrl: '/print/projects/p1/proposal?template=mono&embed=1',
    fullUrl: '/print/projects/p1/proposal?template=mono',
  },
]

const SEVEN_DOCS: DeliveryDoc[] = [
  {
    key: 'plans',
    title: '点位图',
    note: '24 个点位',
    url: '/print/projects/p1/plans',
    defaultOn: true,
  },
  {
    key: 'checklist',
    title: '点位交底清单',
    note: '',
    url: '/print/projects/p1/checklist',
    defaultOn: true,
  },
  {
    key: 'quote',
    title: '定稿报价单',
    note: '¥26,589.00',
    url: '/print/quotes/q1',
    defaultOn: true,
  },
  {
    key: 'proposal',
    title: '方案（栖序雅致）',
    note: '',
    url: '/print/projects/p1/proposal?template=qixu',
    defaultOn: true,
  },
  {
    key: 'contract',
    title: '合同',
    note: 'HT20261214-01',
    url: '/print/contracts/c1',
    defaultOn: true,
  },
  {
    key: 'construction',
    title: '施工交底',
    note: '',
    url: '/print/projects/p1/proposal?template=construction',
    defaultOn: false,
  },
  {
    key: 'after-sales',
    title: '售后维保卡',
    note: '质保权益与台账',
    url: '/print/projects/p1/after-sales',
    defaultOn: false,
  },
]

function mount(node: React.ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => {
    root.render(node)
  })
  return {
    host,
    unmount: () => {
      act(() => {
        root.unmount()
      })
    },
  }
}

let origAnimate: typeof Element.prototype.animate | undefined

beforeEach(() => {
  origAnimate = Element.prototype.animate
  Element.prototype.animate = (() =>
    ({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      addEventListener() {},
      removeEventListener() {},
      finished: Promise.resolve(),
    }) as unknown as Animation) as typeof Element.prototype.animate
})

afterEach(() => {
  if (origAnimate) Element.prototype.animate = origAnimate
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

describe('Issue #627 工作区「方案与交付」极简三块组件', () => {
  it('ProposalStage 有点位时渲染实时画册舞台，支持业主方案/施工交底切换与风格一键保存', async () => {
    const { host, unmount } = mount(
      <ProposalStage
        projectId="p1"
        projectName="御翠园独栋 8-101"
        hasPoints
        editable
        activeTemplate="qixu"
        styles={STYLES}
        constructionEmbedUrl="/print/projects/p1/proposal?template=construction&embed=1"
        constructionFullUrl="/print/projects/p1/proposal?template=construction"
      />,
    )
    try {
      expect(host.querySelector('[data-slot="archive-proposal-stage"]')).not.toBeNull()
      expect(host.textContent).toContain('打印 / 导出 PDF')
      expect(host.textContent).toContain('栖序雅致')
      expect(host.textContent).toContain('素白极简')

      // 切换风格胶囊应调用 setDeliverables 保存交付模板
      const monoBtn = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) =>
        b.textContent?.includes('素白极简'),
      )
      expect(monoBtn).toBeTruthy()
      await act(async () => {
        monoBtn!.click()
      })
      expect(mocks.setDeliverables).toHaveBeenCalledWith('p1', { proposalTemplate: 'mono' })

      // 切换到施工交底视图
      const constructionTab = [
        ...host.querySelectorAll<HTMLElement>(
          '[data-slot="archive-stage-mode-switcher"] [role="radio"]',
        ),
      ].find((el) => el.textContent?.includes('施工交底'))
      expect(constructionTab).toBeTruthy()
      act(() => {
        constructionTab!.click()
      })
      expect(host.textContent).toContain('施工交底（不含价格）')
    } finally {
      unmount()
    }
  })

  it('ProposalStage 无点位时展示极简空态与「去布置点位」入口', () => {
    const { host, unmount } = mount(
      <ProposalStage
        projectId="p1"
        projectName="空项目"
        hasPoints={false}
        editable
        activeTemplate="qixu"
        styles={STYLES}
        constructionEmbedUrl={null}
        constructionFullUrl={null}
      />,
    )
    try {
      expect(host.querySelector('[data-slot="archive-proposal-empty"]')).not.toBeNull()
      expect(host.textContent).toContain('尚未布置设备点位')
      expect(host.querySelector('a[href="/projects/p1/point-map"]')).not.toBeNull()
    } finally {
      unmount()
    }
  })

  it('ShareSettings 嵌入模式默认收起表单保持极简，点击「密码与有效期」后展开完整设置', () => {
    const { host, unmount } = mount(
      <ShareSettings
        projectId="p1"
        config={{
          enabled: true,
          token: 'test-token-123456',
          role: 'read',
          expiresAt: null,
          hasPassword: true,
        }}
        embedded
      />,
    )
    try {
      expect(host.textContent).toContain('永久有效 · 已设访问密码')
      expect(host.querySelector('#share-password')).toBeNull()

      const toggle = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes('密码与有效期'),
      )
      expect(toggle).toBeTruthy()
      act(() => {
        toggle!.click()
      })
      expect(host.querySelector('#share-password')).not.toBeNull()
      expect(host.textContent).toContain('保存设置')
    } finally {
      unmount()
    }
  })

  it('DeliveryPackage 完整保留 7 类交付文档勾选、定稿报价切换与 ZIP/PDF 导出按钮', () => {
    const { host, unmount } = mount(
      <DeliveryPackage
        projectId="p1"
        projectName="御翠园独栋 8-101"
        editable
        docs={SEVEN_DOCS}
        quotes={[
          { value: 'q1', label: '全屋旗舰版 · ¥26,589.00' },
          { value: 'q2', label: '精简控制版 · ¥5,428.00' },
        ]}
        finalQuote={{ id: 'q1', sourceLabel: '已设为定稿', locked: false }}
        cover={{
          company: '繁梦空间',
          customer: '林志远',
          address: '御翠园 8-101',
          date: '2026年12月14日',
        }}
      />,
    )
    try {
      expect(host.textContent).toContain('交付文件打包导出')
      expect(host.textContent).toContain('已选 5/7')
      for (const doc of SEVEN_DOCS) {
        expect(host.textContent).toContain(doc.title)
        expect(host.querySelector(`#pkg-${doc.key}`)).not.toBeNull()
      }
      expect(host.textContent).toContain('下载 ZIP')
      expect(host.textContent).toContain('合并 PDF')
    } finally {
      unmount()
    }
  })
})
