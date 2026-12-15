// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerMocks = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}

const payloadMocks = {
  find: vi.fn(),
  count: vi.fn(),
}

const actionMocks = {
  saveQuickProjectInfo: vi.fn(),
  claimDemoProject: vi.fn(),
}

vi.mock('server-only', () => ({}))

vi.mock('next/navigation', () => ({
  useRouter: () => routerMocks,
  usePathname: () => '/projects',
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    scroll: _scroll,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string
    prefetch?: boolean
    scroll?: boolean
  }) => React.createElement('a', { href, ...rest }, children),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}))

vi.mock('next/form', () => ({
  default: ({ children, ...rest }: React.FormHTMLAttributes<HTMLFormElement>) =>
    React.createElement('form', rest, children),
}))

vi.mock('@/components/link-pending', () => ({
  LinkPending: () => null,
}))

vi.mock('@/components/workspace-dialogs', () => ({
  MembershipDialog: () => null,
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => payloadMocks,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: async () => ({ id: 'u-1', name: '刘宇', email: 'liu@fmkj.top' }),
  },
}))

vi.mock('./actions', () => ({
  saveQuickProjectInfo: (...args: unknown[]) => actionMocks.saveQuickProjectInfo(...args),
  claimDemoProject: (...args: unknown[]) => actionMocks.claimDemoProject(...args),
}))

vi.mock('./[id]/point-map/ai-style-dialog', () => ({
  AiStyleDialog: () => null,
}))

vi.mock('@/board/canvas/board-canvas', () => ({
  BoardCanvas: () => React.createElement('div', { 'data-testid': 'mock-board-canvas' }),
}))

import { AppSidebar } from '@/components/app-sidebar'
import { WorkspaceNavLink } from '@/components/guarded-link'
import { WorkspaceChromeProvider } from '@/components/workspace-chrome'
import { runLeaveGuard } from '@/lib/leave-guard'
import { PLUGINS } from '@/plugins'

import ProjectsPage from './page'
import { PointMapCanvasPane } from './[id]/point-map/editor-canvas-pane'
import { PointMapDialogs } from './[id]/point-map/editor-dialogs'
import { ProjectInfoPromptDialog } from './[id]/point-map/project-info-prompt-dialog'

describe('P1-5 & P1-6 工作台侧栏真实计数、刷新、空项目报价与点位图抛光 (#475)', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    routerMocks.push.mockReset()
    routerMocks.refresh.mockReset()
    routerMocks.prefetch.mockReset()
    payloadMocks.find.mockReset()
    payloadMocks.count.mockReset()
    actionMocks.saveQuickProjectInfo.mockReset()
    sessionStorage.clear()
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    sessionStorage.clear()
  })

  it('loadAiProjectsSummary 放宽上限返回全部活跃项目，AppSidebar 侧栏项目区展示完整列表、总数 20 与超 6 项筛选框 (#617)', async () => {
    const twelveProjects = Array.from({ length: 12 }, (_, i) => ({
      id: `p-${i + 1}`,
      name: `项目 ${i + 1}`,
      customerName: i === 8 ? '林先生' : '陈先生',
      platform: '米家',
      pointCount: 10 + i,
    }))
    payloadMocks.find.mockResolvedValueOnce({ docs: twelveProjects })
    payloadMocks.count.mockResolvedValueOnce({ totalDocs: 20 })

    const { loadAiProjectsSummary } = await import('@/lib/ai-session')
    const summary = await loadAiProjectsSummary({ id: 'u-1' } as never)
    expect(summary.projects).toHaveLength(12)
    expect(summary.totalCount).toBe(20)

    const plugins = PLUGINS.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      status: p.status,
      enabled: p.status === 'ready',
      where: p.where,
      provides: [...p.provides],
    }))

    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(AppSidebar, {
            user: { name: '刘宇', email: 'liu@fmkj.top' },
            brand: { name: '繁梦空间', logo: null },
            plugins,
            ai: { credits: 4639 },
            projects: summary.projects,
            projectTotalCount: summary.totalCount,
          }),
        ),
      )
    })

    // 独立 /projects 与 /capabilities/templates 入口已移除，全部 12 个活跃项目完整展示（不再截断 5 条）
    expect(host.querySelector('nav a[href="/projects"]')).toBeNull()
    expect(host.querySelector('nav a[href="/capabilities/templates"]')).toBeNull()
    expect(host.querySelector('[data-slot="sidebar-projects-count"]')?.textContent?.trim()).toBe(
      '20',
    )
    expect(host.querySelectorAll('[data-slot="sidebar-projects-list"] a')).toHaveLength(12)

    // 项目超过 6 个时自动展示极简 1 行搜索过滤，输入关键词按名称或客户名即时筛选
    const searchInput = host.querySelector<HTMLInputElement>(
      '[data-slot="sidebar-projects-search"]',
    )
    expect(searchInput).not.toBeNull()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(searchInput, '林先生')
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const filteredLinks = host.querySelectorAll('[data-slot="sidebar-projects-list"] a')
    expect(filteredLinks).toHaveLength(1)
    expect(filteredLinks[0]?.textContent).toContain('项目 9')
  })

  it('WorkspaceNavLink 悬停或聚焦时主动预取目标路由，缩短跨页切换骨架等待', () => {
    act(() => {
      root.render(
        React.createElement(WorkspaceNavLink, { href: '/capabilities/templates' }, '模板中心'),
      )
    })

    const link = host.querySelector<HTMLAnchorElement>('a[href="/capabilities/templates"]')!
    act(() => {
      link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(routerMocks.prefetch).toHaveBeenCalledWith('/capabilities/templates')
  })

  it('Issue #681 P2-3：ProjectInfoPromptDialog 弹开即预取目标路由，「保存并继续」不再与 router.refresh() 竞态延迟跳页，且支持「保存并留在点位图」', async () => {
    actionMocks.saveQuickProjectInfo.mockResolvedValue({
      ok: true,
      id: 'p-rename',
      name: '西班牙泳池别墅',
      customerName: '陈先生',
      community: '海湾独栋',
    })

    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(ProjectInfoPromptDialog, {
            projectId: 'p-rename',
            initialName: '未命名项目 12月12日',
          }),
        ),
      )
    })

    let guardResult: Promise<boolean> | null = null
    await act(async () => {
      guardResult = runLeaveGuard('/projects/p-rename/quotes')
    })
    // 弹窗打开即预取目标路由，消除点击「保存并继续」后的 2 秒延迟跳页
    expect(routerMocks.prefetch).toHaveBeenCalledWith('/projects/p-rename/quotes')

    const nameInput = document.body.querySelector<HTMLInputElement>(
      'dialog[open] input[name="name"]',
    )!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(nameInput, '西班牙泳池别墅')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
      nameInput.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const saveBtn = Array.from(document.body.querySelectorAll('dialog[open] button')).find((b) =>
      b.textContent?.includes('保存并继续'),
    ) as HTMLButtonElement
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(await guardResult).toBe(true)
    // 有明确 targetHref 时由 saveQuickProjectInfo 的 revalidatePath 同步缓存，不再并发 router.refresh() 阻塞跳页
    expect(routerMocks.refresh).not.toHaveBeenCalled()

    // 另测「保存并留在点位图」：保存并刷新侧栏，同时取消离页跳转（resolve false）
    await act(async () => root.unmount())
    root = createRoot(host)
    routerMocks.refresh.mockClear()
    routerMocks.prefetch.mockClear()

    act(() => {
      root.render(
        React.createElement(
          WorkspaceChromeProvider,
          null,
          React.createElement(ProjectInfoPromptDialog, {
            projectId: 'p-rename-stay',
            initialName: '未命名项目 12月15日',
          }),
        ),
      )
    })

    let stayGuardResult: Promise<boolean> | null = null
    await act(async () => {
      stayGuardResult = runLeaveGuard('/projects/p-rename-stay')
    })
    const stayInput = document.body.querySelector<HTMLInputElement>(
      'dialog[open] input[name="name"]',
    )!
    await act(async () => {
      setter?.call(stayInput, '实测-160平大横厅改造')
      stayInput.dispatchEvent(new Event('input', { bubbles: true }))
      stayInput.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const stayBtn = document.body.querySelector<HTMLButtonElement>(
      'dialog[open] [data-slot="project-info-save-stay"]',
    )!
    expect(stayBtn).not.toBeNull()
    await act(async () => {
      stayBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(await stayGuardResult).toBe(false)
    expect(routerMocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('项目列表对空草稿（total=0）显示「—」而非「¥0.00 最新报价」', async () => {
    payloadMocks.find
      .mockResolvedValueOnce({
        docs: [
          {
            id: 'p-empty-draft',
            name: '未命名项目 12月11日',
            customerName: null,
            community: null,
            platform: '米家',
            status: 'active',
            pointCount: 0,
            updatedAt: '2026-12-11T10:00:00.000Z',
          },
          {
            id: 'p-priced',
            name: '保利测试',
            customerName: '林先生',
            community: '保利天悦',
            platform: '米家',
            status: 'active',
            pointCount: 71,
            updatedAt: '2026-12-11T10:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        docs: [
          { id: 'q-zero', project: 'p-empty-draft', total: 0, status: 'draft' },
          { id: 'q-real', project: 'p-priced', total: 24938, status: 'draft' },
        ],
      })
    payloadMocks.count
      .mockResolvedValueOnce({ totalDocs: 2 })
      .mockResolvedValueOnce({ totalDocs: 0 })
      .mockResolvedValueOnce({ totalDocs: 1 })

    const element = await ProjectsPage({ searchParams: Promise.resolve({}) })
    const html = renderToStaticMarkup(element)
    expect(html).not.toContain('¥0.00')
    expect(html).toContain('¥24,938.00')
    expect(html).toContain('—')
  })

  it('点位图空画布「先添加户型图」虚线卡可直接点击触发上传；0 点位弹窗文案为「开始生成（扣 2 积分）」，规范复刻预估「约 45–120 秒」', () => {
    const onTriggerUpload = vi.fn()
    act(() => {
      root.render(
        React.createElement(PointMapCanvasPane, {
          doc: { objects: [], groups: [] } as never,
          files: {},
          view: {} as never,
          viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
          setViewport: vi.fn(),
          onSize: vi.fn(),
          tool: 'select',
          armed: null,
          selection: new Set<string>(),
          setSelection: vi.fn(),
          setCtxMenu: vi.fn(),
          hidden: new Set<string>(),
          readOnly: false,
          mounted: true,
          resolvedTheme: 'light',
          ready: true,
          activeSheetId: null,
          commit: vi.fn(),
          placePoint: vi.fn(),
          createAreaBox: vi.fn(),
          onCalibrateLine: vi.fn(),
          startCalibrate: vi.fn(),
          onContextMenu: vi.fn(),
          onDrop: vi.fn(),
          productImage: () => null,
          defaults: {},
          armedLabel: '',
          setArmed: vi.fn(),
          setTool: vi.fn(),
          standardizeBannerSheet: null,
          activeSheet: null,
          activeBackdrop: null,
          standardizeCost: 2,
          openStandardizeConfirm: vi.fn(),
          setStandardizeBannerSheet: vi.fn(),
          ctxMenu: null,
          updatePointType: vi.fn(),
          duplicate: vi.fn(),
          removeIds: vi.fn(),
          updateArea: vi.fn(),
          addAreaAt: vi.fn(),
          fitSheet: vi.fn(),
          draft: null,
          serverUpdatedAt: null,
          setFiles: vi.fn(),
          setDraft: vi.fn(),
          showToast: vi.fn(),
          projectId: 'p-1',
          notices: [],
          missingSheets: 0,
          setNotices: vi.fn(),
          snap: { sheets: [], areas: [], points: [] } as never,
          dwgEnabled: false,
          aiCopilot: false,
          onTriggerUpload,
        }),
      )
    })

    const uploadCard = host.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-empty-upload-card"]',
    )
    expect(uploadCard).not.toBeNull()
    expect(uploadCard?.textContent).toContain('先添加户型图')
    act(() => uploadCard!.click())
    expect(onTriggerUpload).toHaveBeenCalledTimes(1)

    // 0 点位画布 → 按钮文案为「开始生成（扣 2 积分）」（不写「确认覆盖」）
    const dialogBaseProps = {
      projectId: 'p-1',
      renaming: null,
      setRenaming: vi.fn(),
      renameSheet: vi.fn(),
      confirmDelete: null,
      setConfirmDelete: vi.fn(),
      deleteSheet: vi.fn(),
      calib: null,
      setCalib: vi.fn(),
      applyCalibration: vi.fn(),
      quotePickerOpen: false,
      setQuotePickerOpen: vi.fn(),
      scope: 'all' as const,
      quotes: [],
      activeQuote: null,
      syncingQuote: false,
      syncQuote: vi.fn(async () => {}),
      autoGenOpen: true,
      setAutoGenOpen: vi.fn(),
      autoGenScope: 'current' as const,
      setAutoGenScope: vi.fn(),
      activeSheet: { sheetId: 'sh-1', name: '一层' } as never,
      autoGenIncludeLighting: true,
      setAutoGenIncludeLighting: vi.fn(),
      autoGenAnnotationMode: 'preserve_and_supplement' as const,
      setAutoGenAnnotationMode: vi.fn(),
      activeSheetId: 'sh-1',
      smartPointsCost: 2,
      smartGenerating: false,
      smartGenStage: null,
      smartGenError: null,
      runAutoGeneratePoints: vi.fn(async () => {}),
      standardizeConfirmSheetId: 'sh-1',
      setStandardizeConfirmSheetId: vi.fn(),
      standardizing: false,
      standardizeCost: 2,
      standardizeError: null,
      runStandardize: vi.fn(async () => {}),
      aiStyleOpen: false,
      setAiStyleOpen: vi.fn(),
      aiStyleSource: null,
      aiCopilot: false,
    }

    act(() => {
      root.render(
        React.createElement(PointMapDialogs, {
          ...dialogBaseProps,
          snap: { sheets: [{ sheetId: 'sh-1', name: '一层' }], areas: [], points: [] } as never,
        }),
      )
    })

    const genBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-confirm-smart-generate"]',
    )
    expect(genBtn?.textContent).toContain('开始生成（扣 2 积分）')
    expect(genBtn?.textContent).not.toContain('覆盖')

    // 规范复刻弹窗文案改诚实预估「约 45–120 秒」
    expect(document.body.textContent).toContain('约 45–120 秒')
    expect(document.body.textContent).not.toContain('约 20 秒')

    // 有旧点位画布 → 按钮文案为「确认覆盖并生成（扣 2 积分）」
    act(() => {
      root.render(
        React.createElement(PointMapDialogs, {
          ...dialogBaseProps,
          standardizeConfirmSheetId: null,
          snap: {
            sheets: [{ sheetId: 'sh-1', name: '一层' }],
            areas: [],
            points: [{ id: 'pt-1', sheetId: 'sh-1' }],
          } as never,
        }),
      )
    })

    const overwriteBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-slot="point-map-confirm-smart-generate"]',
    )
    expect(overwriteBtn?.textContent).toContain('确认覆盖并生成（扣 2 积分）')
  })
})
