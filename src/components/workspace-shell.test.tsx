// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), forward: vi.fn() }),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))

vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ onClose }: { onClose?: () => void }) => (
      <div data-testid="mock-ai-dock">
        <button type="button" onClick={onClose}>
          关闭 AI
        </button>
      </div>
    ),
}))

import { WorkspaceShell } from './workspace-shell'
import { useWorkspaceChrome } from './workspace-chrome'
import type { SidebarPlugin } from './app-sidebar'

const PLUGINS: SidebarPlugin[] = [
  {
    id: 'ha-mcp',
    name: 'HA',
    description: '',
    status: 'ready',
    enabled: true,
    where: '',
    provides: [],
  },
  {
    id: 'proposal',
    name: 'Proposal',
    description: '',
    status: 'ready',
    enabled: true,
    where: '',
    provides: [],
  },
]

function MutexProbe() {
  const { activeRightPanel, toggleRightPanel } = useWorkspaceChrome()
  return (
    <div>
      <span data-testid="active-panel">{activeRightPanel}</span>
      <button type="button" data-testid="open-detail" onClick={() => toggleRightPanel('detail')}>
        开详情
      </button>
    </div>
  )
}

describe('WorkspaceShell (Linear 融合壳)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {}
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  async function renderShell() {
    await act(async () => {
      root.render(
        <WorkspaceShell
          user={{ name: '测试工程师', email: 'test@fmkj.local' }}
          brand={{ name: '测试公司', logo: null }}
          plugins={PLUGINS}
          ai={{ credits: 100 }}
          projects={[]}
          aiSession={{ plugins: [], projects: [], credits: 100, configured: true, userId: 'u1' }}
          showOperatorReports={false}
        >
          <MutexProbe />
        </WorkspaceShell>,
      )
    })
  }

  it('默认收起右侧 AI 副驾，且不渲染右下角悬浮气泡与「客户端可用」绿标签', async () => {
    await renderShell()
    expect(container.querySelector('[data-slot="ai-floating-bubble"]')).toBeNull()
    expect(container.querySelector('[data-slot="ai-dock-panel"]')).toBeNull()
    expect(container.textContent).not.toContain('客户端可用')
    expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('none')
  })

  it('通过 Cmd+I 或顶栏按钮打开停靠式 AI 面板，并与右侧详情面板互斥', async () => {
    await renderShell()

    const aiButton = container.querySelector<HTMLButtonElement>('[data-slot="ai-dock-toggle"]')!
    expect(aiButton.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', metaKey: true, bubbles: true }))
    })
    expect(aiButton.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-slot="ai-dock-panel"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('ai')

    // 打开右侧详情面板，AI 面板必须互斥收起
    const detailBtn = container.querySelector<HTMLButtonElement>('[data-testid="open-detail"]')!
    await act(async () => detailBtn.click())
    expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('detail')
    expect(aiButton.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-slot="ai-dock-panel"]')?.hasAttribute('hidden')).toBe(
      true,
    )
  })

  it('非模态详情抽屉开启时按 Cmd+I 仍切换到 AI 副驾，阻塞型 aria-modal 弹窗开启时则跳过', async () => {
    await renderShell()

    const detailBtn = container.querySelector<HTMLButtonElement>('[data-testid="open-detail"]')!
    await act(async () => detailBtn.click())
    expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('detail')

    const nonModalDrawer = document.createElement('dialog')
    nonModalDrawer.className = 'astryx-drawer product-detail-drawer'
    nonModalDrawer.setAttribute('open', '')
    document.body.append(nonModalDrawer)

    try {
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'i', metaKey: true, bubbles: true }),
        )
      })
      expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('ai')

      const blockingModal = document.createElement('dialog')
      blockingModal.setAttribute('open', '')
      blockingModal.setAttribute('aria-modal', 'true')
      document.body.append(blockingModal)
      try {
        await act(async () => {
          window.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'i', metaKey: true, bubbles: true }),
          )
        })
        expect(container.querySelector('[data-testid="active-panel"]')?.textContent).toBe('ai')
      } finally {
        blockingModal.remove()
      }
    } finally {
      nonModalDrawer.remove()
    }
  })
})
