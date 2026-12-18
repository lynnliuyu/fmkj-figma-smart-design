// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  count: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, scroll: _s, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('next/form', () => ({
  default: ({ children, ...r }: any) => <form {...r}>{children}</form>,
}))
vi.mock('@/components/link-pending', () => ({ LinkPending: () => null }))
vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => ({ find: mocks.find, count: mocks.count }),
}))
vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: async () => ({ id: 'u-new-1', name: '新用户', email: 'new@fmkj.top' }),
  },
}))
vi.mock('./actions', () => ({
  claimDemoProject: vi.fn(),
}))

import ProjectsPage from './page'

function makeProject(over: Record<string, unknown> = {}) {
  return {
    id: 'p-1',
    name: '【示例】湖山赋别墅全屋智能',
    customerName: '示例客户',
    community: '湖山赋',
    platform: '米家',
    status: 'active',
    pointCount: 38,
    updatedAt: '2026-12-18T08:00:00.000Z',
    ...over,
  }
}

describe('Issue #758 · /projects 新用户首图引导卡（绝不打扰老用户）', () => {
  beforeEach(() => {
    mocks.find.mockReset()
    mocks.count.mockReset()
  })

  it('仅含系统【示例】项目的新用户可见首图引导卡与 /projects/new 入口', async () => {
    mocks.find.mockResolvedValueOnce({ docs: [makeProject()] }).mockResolvedValueOnce({ docs: [] })
    // activeCount=1, archivedCount=0, demoCount=1
    for (const totalDocs of [1, 0, 1]) mocks.count.mockResolvedValueOnce({ totalDocs })

    const html = renderToStaticMarkup(await ProjectsPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('data-slot="projects-first-plan-onboarding"')
    expect(html).toContain('上传你的第一张户型图，3 分钟出 2D 点位图 + 自动报价 + 3D 实景展厅')
    expect(html).toContain('也可先点下方示例项目体验效果')
    expect(html).toContain('新建项目并上传户型图')
    expect(html).toContain('href="/projects/new"')
  })

  it('无任何项目的空白新用户同样可见首图引导卡', async () => {
    mocks.find.mockResolvedValueOnce({ docs: [] })
    for (const totalDocs of [0, 0, 0]) mocks.count.mockResolvedValueOnce({ totalDocs })

    const html = renderToStaticMarkup(await ProjectsPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('data-slot="projects-first-plan-onboarding"')
    expect(html).toContain('新建项目并上传户型图')
  })

  it('已拥有非示例自建项目的老用户（含仅归档过真实项目）绝不展示引导卡', async () => {
    // 1. 活跃列表中已有自建项目 + 示例项目
    mocks.find
      .mockResolvedValueOnce({
        docs: [
          makeProject({ id: 'p-real', name: '御翠园 8-101', customerName: '林先生' }),
          makeProject({ id: 'p-demo', name: '【示例】湖山赋别墅全屋智能' }),
        ],
      })
      .mockResolvedValueOnce({ docs: [] })
    for (const totalDocs of [2, 0, 1]) mocks.count.mockResolvedValueOnce({ totalDocs })

    const activeHtml = renderToStaticMarkup(
      await ProjectsPage({ searchParams: Promise.resolve({}) }),
    )
    expect(activeHtml).not.toContain('data-slot="projects-first-plan-onboarding"')

    // 2. 自建项目已归档，当前仅剩示例项目在活跃页 → 仍属老用户，不展示
    mocks.find.mockReset()
    mocks.count.mockReset()
    mocks.find.mockResolvedValueOnce({ docs: [makeProject()] }).mockResolvedValueOnce({ docs: [] })
    for (const totalDocs of [1, 1, 1]) mocks.count.mockResolvedValueOnce({ totalDocs })

    const archivedRealHtml = renderToStaticMarkup(
      await ProjectsPage({ searchParams: Promise.resolve({}) }),
    )
    expect(archivedRealHtml).not.toContain('data-slot="projects-first-plan-onboarding"')
  })

  it('归档视图或搜索态下绝不展示引导卡', async () => {
    // 1. 归档视图
    mocks.find.mockResolvedValueOnce({ docs: [] })
    for (const totalDocs of [1, 0, 1]) mocks.count.mockResolvedValueOnce({ totalDocs })
    const archivedHtml = renderToStaticMarkup(
      await ProjectsPage({ searchParams: Promise.resolve({ view: 'archived' }) }),
    )
    expect(archivedHtml).not.toContain('data-slot="projects-first-plan-onboarding"')

    // 2. 搜索态（keyword 存在时 count 会多调用一次 matchedCount）
    mocks.find.mockReset()
    mocks.count.mockReset()
    mocks.find.mockResolvedValueOnce({ docs: [makeProject()] }).mockResolvedValueOnce({ docs: [] })
    for (const totalDocs of [1, 0, 1, 1]) mocks.count.mockResolvedValueOnce({ totalDocs })
    const searchHtml = renderToStaticMarkup(
      await ProjectsPage({ searchParams: Promise.resolve({ q: '湖山' }) }),
    )
    expect(searchHtml).not.toContain('data-slot="projects-first-plan-onboarding"')
  })
})
