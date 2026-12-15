// @vitest-environment happy-dom
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const fns = (ks: string) => Object.fromEntries(ks.split(' ').map((k) => [k, vi.fn()]))
  return {
    router: fns('push replace back forward refresh prefetch'),
    payload: fns('find count'),
    actions: fns('saveQuickProjectInfo claimDemoProject'),
  }
})

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  usePathname: () => '/projects',
}))
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, scroll: _s, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }) }))
vi.mock('next/form', () => ({
  default: ({ children, ...r }: any) => <form {...r}>{children}</form>,
}))
vi.mock('@/components/link-pending', () => ({ LinkPending: () => null }))
vi.mock('@/components/workspace-dialogs', () => ({ MembershipDialog: () => null }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks.payload }))
vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: async () => ({ id: 'u-1', name: '刘宇', email: 'liu@fmkj.top' }) },
}))
vi.mock('./actions', () => ({
  saveQuickProjectInfo: (...a: unknown[]) => mocks.actions.saveQuickProjectInfo(...a),
  claimDemoProject: (...a: unknown[]) => mocks.actions.claimDemoProject(...a),
}))
vi.mock('./[id]/point-map/ai-style-dialog', () => ({ AiStyleDialog: () => null }))
vi.mock('@/board/canvas/board-canvas', () => ({
  BoardCanvas: () => <div data-testid="mock-board-canvas" />,
}))

import { AppSidebar } from '@/components/app-sidebar'
import { WorkspaceNavLink } from '@/components/guarded-link'
import { WorkspaceChromeProvider } from '@/components/workspace-chrome'
import { runLeaveGuard } from '@/lib/leave-guard'
import { PLUGINS } from '@/plugins'
import * as fx from '@/test-utils/ui-fixtures'
import { PointMapCanvasPane } from './[id]/point-map/editor-canvas-pane'
import { PointMapDialogs } from './[id]/point-map/editor-dialogs'
import { ProjectInfoPromptDialog } from './[id]/point-map/project-info-prompt-dialog'
import ProjectsPage from './page'

describe('P1-5 & P1-6 工作台侧栏真实计数、刷新、空项目报价与点位图抛光 (#475)', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    for (const grp of Object.values(mocks)) Object.values(grp).forEach((m) => m.mockReset())
    sessionStorage.clear()
    dom = fx.createDomHarness()
  })
  afterEach(async () => {
    await dom.unmountAsync()
    sessionStorage.clear()
  })

  it('loadAiProjectsSummary 放宽上限返回全部活跃项目，AppSidebar 侧栏项目区展示完整列表、总数 20 与超 6 项筛选框 (#617)', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({
      id: `p-${i + 1}`,
      name: `项目 ${i + 1}`,
      customerName: i === 8 ? '林先生' : '陈先生',
      platform: '米家',
      pointCount: 10 + i,
    }))
    mocks.payload.find.mockResolvedValueOnce({ docs: twelve })
    mocks.payload.count.mockResolvedValueOnce({ totalDocs: 20 })

    const { loadAiProjectsSummary } = await import('@/lib/ai-session')
    const summary = await loadAiProjectsSummary({ id: 'u-1' } as never)
    expect([summary.projects.length, summary.totalCount]).toEqual([12, 20])

    dom.render(
      <WorkspaceChromeProvider>
        <AppSidebar
          user={{ name: '刘宇', email: 'liu@fmkj.top' }}
          brand={{ name: '繁梦空间', logo: null }}
          plugins={fx.makeSidebarPlugins(PLUGINS)}
          ai={{ credits: 4639 }}
          projects={summary.projects}
          projectTotalCount={summary.totalCount}
        />
      </WorkspaceChromeProvider>,
    )

    dom.expectAbsent('nav a[href="/projects"]|nav a[href="/capabilities/templates"]')
    expect(dom.slot('sidebar-projects-count')?.textContent?.trim()).toBe('20')
    expect(dom.qa('[data-slot="sidebar-projects-list"] a')).toHaveLength(12)

    const searchInput = dom.slot<HTMLInputElement>('sidebar-projects-search')
    expect(searchInput).not.toBeNull()
    dom.setInput(searchInput!, '林先生')
    const filtered = dom.qa('[data-slot="sidebar-projects-list"] a')
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.textContent).toContain('项目 9')
  })

  it('WorkspaceNavLink 悬停或聚焦时主动预取目标路由，缩短跨页切换骨架等待', () => {
    dom.render(<WorkspaceNavLink href="/capabilities/templates">模板中心</WorkspaceNavLink>)
    act(
      () =>
        void dom
          .q('a[href="/capabilities/templates"]')!
          .dispatchEvent(new MouseEvent('mouseover', { bubbles: true })),
    )
    expect(mocks.router.prefetch).toHaveBeenCalledWith('/capabilities/templates')
  })

  it('Issue #681 P2-3：ProjectInfoPromptDialog 弹开即预取目标路由，「保存并继续」不再与 router.refresh() 竞态延迟跳页，且支持「保存并留在点位图」', async () => {
    mocks.actions.saveQuickProjectInfo.mockResolvedValue(
      fx.kv('ok=true|id=p-rename|name=西班牙泳池别墅|customerName=陈先生|community=海湾独栋'),
    )
    const submitPrompt = async (
      id: string,
      init: string,
      href: string,
      next: string,
      pickBtn: () => HTMLButtonElement | null,
    ) => {
      dom.render(
        <WorkspaceChromeProvider>
          <ProjectInfoPromptDialog projectId={id} initialName={init} />
        </WorkspaceChromeProvider>,
      )
      let guard!: Promise<boolean>
      await act(async () => {
        guard = runLeaveGuard(href)
      })
      await dom.setInputAsync(
        document.body.querySelector<HTMLInputElement>('dialog[open] input[name="name"]')!,
        next,
        true,
      )
      const btn = pickBtn()
      expect(btn).not.toBeNull()
      await dom.clickAsync(btn!, 2)
      return guard
    }

    const cont = await submitPrompt(
      'p-rename',
      '未命名项目 12月12日',
      '/projects/p-rename/quotes',
      '西班牙泳池别墅',
      () => dom.byText<HTMLButtonElement>('dialog[open] button', '保存并继续', document.body),
    )
    expect(mocks.router.prefetch).toHaveBeenCalledWith('/projects/p-rename/quotes')
    expect(cont).toBe(true)
    expect(mocks.router.refresh).not.toHaveBeenCalled()

    await dom.remountAsync()
    mocks.router.refresh.mockClear()
    mocks.router.prefetch.mockClear()

    const stay = await submitPrompt(
      'p-rename-stay',
      '未命名项目 12月15日',
      '/projects/p-rename-stay',
      '实测-160平大横厅改造',
      () =>
        document.body.querySelector<HTMLButtonElement>(
          'dialog[open] [data-slot="project-info-save-stay"]',
        ),
    )
    expect(stay).toBe(false)
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1)
  })

  it('项目列表对空草稿（total=0）显示「—」而非「¥0.00 最新报价」', async () => {
    const proj = (spec: string) =>
      fx.kv(
        `customerName=null|community=null|platform=米家|status=active|pointCount=#0|updatedAt=2026-12-11T10:00:00.000Z|${spec}`,
      )
    mocks.payload.find
      .mockResolvedValueOnce({
        docs: [
          proj('id=p-empty-draft|name=未命名项目 12月11日'),
          proj('id=p-priced|name=保利测试|customerName=林先生|community=保利天悦|pointCount=#71'),
        ],
      })
      .mockResolvedValueOnce({
        docs: [
          fx.kv('id=q-zero|project=p-empty-draft|total=#0|status=draft'),
          fx.kv('id=q-real|project=p-priced|total=#24938|status=draft'),
        ],
      })
    for (const totalDocs of [2, 0, 1]) mocks.payload.count.mockResolvedValueOnce({ totalDocs })

    fx.expectTexts(
      renderToStaticMarkup(await ProjectsPage({ searchParams: Promise.resolve({}) })),
      '¥24,938.00|—',
      '¥0.00',
    )
  })

  it('点位图空画布「先添加户型图」虚线卡可直接点击触发上传；0 点位弹窗文案为「开始生成（扣 2 积分）」，规范复刻预估「约 45–120 秒」', () => {
    const onTriggerUpload = vi.fn()
    dom.render(<PointMapCanvasPane {...fx.makePointMapCanvasProps({ onTriggerUpload })} />)

    const uploadCard = dom.slot<HTMLButtonElement>('point-map-empty-upload-card')
    expect(uploadCard?.textContent).toContain('先添加户型图')
    dom.click(uploadCard!)
    expect(onTriggerUpload).toHaveBeenCalledTimes(1)

    const dialogProps = fx.makePointMapDialogProps()
    dom.render(<PointMapDialogs {...dialogProps} />)
    const genBtn = () =>
      document.body.querySelector('[data-slot="point-map-confirm-smart-generate"]')
    fx.expectTexts(genBtn()?.textContent, '开始生成（扣 2 积分）', '覆盖')
    fx.expectTexts(document.body.textContent, '约 45–120 秒', '约 20 秒')

    const snap = {
      sheets: [{ sheetId: 'sh-1', name: '一层' }],
      areas: [],
      points: [{ id: 'pt-1', sheetId: 'sh-1' }],
    } as never
    dom.render(<PointMapDialogs {...dialogProps} standardizeConfirmSheetId={null} snap={snap} />)
    expect(genBtn()?.textContent).toContain('确认覆盖并生成（扣 2 积分）')
  })
})
