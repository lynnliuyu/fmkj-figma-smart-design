// @vitest-environment happy-dom
import * as React from 'react'
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerMocks = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
}

const actionMocks = {
  createInstantDraftProject: vi.fn(),
  saveQuickProjectInfo: vi.fn(),
}

let mockSegment: string | null = 'point-map'

vi.mock('next/navigation', () => ({
  useRouter: () => routerMocks,
  usePathname: () => '/projects/p-1/point-map',
  useSelectedLayoutSegment: () => mockSegment,
}))

vi.mock('./actions', () => ({
  createInstantDraftProject: (...args: unknown[]) => actionMocks.createInstantDraftProject(...args),
  saveQuickProjectInfo: (...args: unknown[]) => actionMocks.saveQuickProjectInfo(...args),
}))

vi.mock('./[id]/archive/actions', () => ({
  setProjectArchived: vi.fn(async () => ({ ok: true as const })),
}))

vi.mock('./[id]/project-share-dialog', () => ({
  ProjectShareDialog: ({ projectName }: { projectName: string }) => (
    <button type="button" data-testid="mock-share-btn">
      分享 {projectName}
    </button>
  ),
}))

import { WorkspaceChromeProvider, useWorkspaceChrome } from '@/components/workspace-chrome'
import { hasLeaveGuard, registerLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import {
  isUnnamedDraftProject,
  PROJECT_NAV_SECTIONS,
  PROJECT_SECTIONS,
  sectionHref,
} from '@/lib/projects'

import {
  InstantProjectCreator,
  resetInstantProjectCreatorForTest,
} from './new/instant-project-creator'
import {
  ProjectInfoPromptDialog,
  projectInfoPromptSkipKey,
} from './[id]/point-map/project-info-prompt-dialog'
import { ProjectHeader } from './[id]/project-header'
import { ProjectOverview } from './[id]/project-overview'

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function ChromeNameProbe({ initialName }: { initialName: string }) {
  const { projectChrome, setProjectChrome } = useWorkspaceChrome()
  React.useEffect(() => {
    setProjectChrome({ projectId: 'p-1', name: initialName })
  }, [initialName, setProjectChrome])
  return <span data-testid="chrome-project-name">{projectChrome?.name ?? ''}</span>
}

describe('Issue #465 工作区精简与秒建点位图', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    routerMocks.push.mockReset()
    routerMocks.replace.mockReset()
    routerMocks.back.mockReset()
    routerMocks.forward.mockReset()
    routerMocks.refresh.mockReset()
    actionMocks.createInstantDraftProject.mockReset()
    actionMocks.saveQuickProjectInfo.mockReset()
    resetInstantProjectCreatorForTest()
    mockSegment = 'point-map'
    sessionStorage.clear()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    sessionStorage.clear()
  })

  it('isUnnamedDraftProject 准确区分未命名草稿与已填信息项目，且顶栏板块收敛为 3 项并保留历史路由映射', () => {
    expect(isUnnamedDraftProject({ name: '' })).toBe(true)
    expect(isUnnamedDraftProject({ name: '未命名项目' })).toBe(true)
    expect(isUnnamedDraftProject({ name: '未命名项目 12月11日' })).toBe(true)
    expect(
      isUnnamedDraftProject({ name: '未命名项目 12月11日', customerName: '', community: null }),
    ).toBe(true)

    expect(isUnnamedDraftProject({ name: '万科城 2-1201' })).toBe(false)
    expect(isUnnamedDraftProject({ name: '未命名项目 12月11日', customerName: '陈先生' })).toBe(
      false,
    )
    expect(isUnnamedDraftProject({ name: '未命名项目 12月11日', community: '万科城' })).toBe(false)

    expect(PROJECT_NAV_SECTIONS.map((s) => s.label)).toEqual(['点位', '预算', '方案', '我家'])
    expect(PROJECT_SECTIONS.map((s) => s.key)).toContain('proposal')
    expect(PROJECT_SECTIONS.map((s) => s.key)).toContain('contract')
    expect(PROJECT_SECTIONS.map((s) => s.key)).toContain('archive')
    expect(sectionHref('p-9', 'proposal')).toBe('/projects/p-9/proposal')
    expect(sectionHref('p-9', 'contract')).toBe('/projects/p-9/contract')
    expect(sectionHref('p-9', 'archive')).toBe('/projects/p-9/archive')
  })

  it('leave-guard 按 save -> prompt 优先级串联执行，保存失败时阻断后续弹窗，并透传 targetHref', async () => {
    const trace: string[] = []
    const unPrompt = registerLeaveGuard(
      (href) => {
        trace.push(`prompt:${href ?? ''}`)
        return true
      },
      { priority: 'prompt' },
    )
    const unSave = registerLeaveGuard(
      (href) => {
        trace.push(`save:${href ?? ''}`)
        return true
      },
      { priority: 'save' },
    )

    try {
      expect(hasLeaveGuard()).toBe(true)
      await expect(runLeaveGuard('/projects/p-1/quotes')).resolves.toBe(true)
      expect(trace).toEqual(['save:/projects/p-1/quotes', 'prompt:/projects/p-1/quotes'])
    } finally {
      unSave()
      unPrompt()
    }

    const traceBlocked: string[] = []
    const unPrompt2 = registerLeaveGuard(
      () => {
        traceBlocked.push('prompt')
        return true
      },
      { priority: 'prompt' },
    )
    const unSaveFail = registerLeaveGuard(() => {
      traceBlocked.push('save-fail')
      return false
    })
    try {
      await expect(runLeaveGuard('/projects')).resolves.toBe(false)
      expect(traceBlocked).toEqual(['save-fail'])
    } finally {
      unSaveFail()
      unPrompt2()
    }
    expect(hasLeaveGuard()).toBe(false)
  })

  it('InstantProjectCreator 在 StrictMode 双挂载下仅建单一次并立刻跳转点位图；失败时提供重试兜底', async () => {
    let resolveCreate!: (value: { ok: true; id: string }) => void
    actionMocks.createInstantDraftProject.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve
        }),
    )

    await act(async () => {
      root.render(
        <StrictMode>
          <InstantProjectCreator />
        </StrictMode>,
      )
    })

    expect(actionMocks.createInstantDraftProject).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('正在进入点位图工作台')

    await act(async () => {
      resolveCreate({ ok: true, id: 'proj-888' })
    })
    expect(routerMocks.replace).toHaveBeenCalledWith('/projects/proj-888/point-map')

    // 失败场景可展示错误并点击重试成功
    await act(async () => root.unmount())
    root = createRoot(container)
    actionMocks.createInstantDraftProject
      .mockResolvedValueOnce({ ok: false, error: '网络开小差了' })
      .mockResolvedValueOnce({ ok: true, id: 'proj-999' })

    await act(async () => {
      root.render(<InstantProjectCreator />)
    })
    expect(container.textContent).toContain('网络开小差了')

    const retryBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('重新创建'),
    )!
    expect(retryBtn).toBeTruthy()
    await act(async () => {
      retryBtn.click()
    })
    expect(routerMocks.replace).toHaveBeenCalledWith('/projects/proj-999/point-map')
  })

  it('未命名项目离开点位图时弹出补填小窗：校验空名、保存并继续落库且更新顶栏名', async () => {
    actionMocks.saveQuickProjectInfo.mockResolvedValue({
      ok: true,
      id: 'p-1',
      name: '万科城 2-1201',
      customerName: '陈先生',
      community: '万科城',
    })

    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <ChromeNameProbe initialName="未命名项目 12月11日" />
          <ProjectInfoPromptDialog projectId="p-1" initialName="未命名项目 12月11日" />
        </WorkspaceChromeProvider>,
      )
    })

    // 停留在当前点位图路由不弹窗
    await expect(runLeaveGuard('/projects/p-1/point-map?quoteId=q1')).resolves.toBe(true)
    expect(document.body.textContent).not.toContain('先给项目补个名称？')

    // 切去报价页时弹出补填小窗
    let leaveResult: boolean | undefined
    let leavePromise!: Promise<boolean>
    await act(async () => {
      leavePromise = runLeaveGuard('/projects/p-1/quotes').then((ok) => {
        leaveResult = ok
        return ok
      })
      await Promise.resolve()
    })
    expect(document.body.textContent).toContain('先给项目补个名称？')

    // 未填项目名直接点「保存并继续」给轻提示且不放行
    const saveBtn = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('保存并继续'),
    )!
    expect(saveBtn).toBeTruthy()
    await act(async () => {
      saveBtn.click()
    })
    expect(document.body.textContent).toContain('请先填写项目名称')
    expect(actionMocks.saveQuickProjectInfo).not.toHaveBeenCalled()
    expect(leaveResult).toBeUndefined()

    // 填写名称、客户姓名与小区后保存并继续
    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]')!
    const customerInput = document.querySelector<HTMLInputElement>('input[name="customerName"]')!
    const communityInput = document.querySelector<HTMLInputElement>('input[name="community"]')!
    await act(async () => {
      setNativeInputValue(nameInput, '万科城 2-1201')
      setNativeInputValue(customerInput, '陈先生')
      setNativeInputValue(communityInput, '万科城')
    })

    await act(async () => {
      saveBtn.click()
    })
    await expect(leavePromise).resolves.toBe(true)
    expect(actionMocks.saveQuickProjectInfo).toHaveBeenCalledWith({
      id: 'p-1',
      name: '万科城 2-1201',
      customerName: '陈先生',
      community: '万科城',
    })
    expect(container.querySelector('[data-testid="chrome-project-name"]')?.textContent).toBe(
      '万科城 2-1201',
    )
    // 保存完毕后不再重复弹窗
    await expect(runLeaveGuard('/projects')).resolves.toBe(true)
  })

  it('未命名项目点「暂不填写，直接离开」立即放行并记录本会话跳过；已命名项目离开零弹窗', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <ProjectInfoPromptDialog projectId="p-2" initialName="未命名项目 12月11日" />
        </WorkspaceChromeProvider>,
      )
    })

    let leavePromise!: Promise<boolean>
    await act(async () => {
      leavePromise = runLeaveGuard('/projects')
      await Promise.resolve()
    })
    expect(document.body.textContent).toContain('先给项目补个名称？')

    const skipBtn = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('暂不填写，直接离开'),
    )!
    await act(async () => {
      skipBtn.click()
    })
    await expect(leavePromise).resolves.toBe(true)
    expect(sessionStorage.getItem(projectInfoPromptSkipKey('p-2'))).toBe('1')
    await expect(runLeaveGuard('/products')).resolves.toBe(true)

    // 已命名项目完全不注册弹窗守卫
    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <ProjectInfoPromptDialog
            projectId="p-3"
            initialName="御翠园别墅"
            initialCustomerName="林先生"
          />
        </WorkspaceChromeProvider>,
      )
    })
    expect(hasLeaveGuard()).toBe(false)
    await expect(runLeaveGuard('/projects')).resolves.toBe(true)
  })

  it('ProjectHeader 渲染 4 项纯业主核心导航（点位/预算/方案/我家）并隐藏 B2B 协作按钮；ProjectOverview 移除现场勘测 Beta 与交付进度大卡 (#786)', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <ProjectHeader projectId="p-1" name="万科城 2-1201" archived={false} />
          <ProjectOverview
            data={{
              id: 'p-1',
              displayName: '万科城 2-1201',
              customerName: '陈先生',
              customerPhone: '13800138000',
              community: '万科城',
              address: '2-1201',
              platform: '米家',
              budget: 50000,
              notes: '客厅做无主灯',
              needSummary: null,
              updated: '2026年12月11日',
              stage: { label: '布点中', variant: 'neutral' },
            }}
            form={{ id: 'p-1', name: '万科城 2-1201' }}
            readOnly={false}
            twin3dEnabled
          />
        </WorkspaceChromeProvider>,
      )
    })

    const navLinks = [...container.querySelectorAll('nav[aria-label="项目板块"] a')].map((a) =>
      a.textContent?.trim(),
    )
    expect(navLinks).toEqual(['点位', '预算', '方案', '我家'])
    expect(container.querySelector('[data-testid="mock-share-btn"]')).toBeNull()
    expect(container.textContent).not.toContain('现场勘测')
    expect(container.textContent).not.toContain('交付进度')
    expect(container.textContent).toContain('点位图')
    expect(container.textContent).toContain('3D 空间')
    expect(container.textContent).toContain('编辑信息')
  })
})
