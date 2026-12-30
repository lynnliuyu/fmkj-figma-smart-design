// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pushMock = vi.fn()
const setThemeMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'light', setTheme: setThemeMock }),
}))

import { WorkspaceChromeProvider, useWorkspaceChrome } from './workspace-chrome'
import { CommandPalette } from './command-palette'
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
    id: 'business-card',
    name: 'Card',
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

function Harness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = React.useState(initialOpen)
  const { activeRightPanel } = useWorkspaceChrome()
  return (
    <>
      <span data-testid="right-panel-state">{activeRightPanel}</span>
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        projects={[
          {
            id: 'proj-1',
            name: '湖山赋别墅',
            customerName: '林先生',
            platform: 'homekit',
            pointCount: 24,
          },
        ]}
        plugins={PLUGINS}
      />
    </>
  )
}

describe('CommandPalette (⌘K)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    pushMock.mockReset()
    setThemeMock.mockReset()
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

  it('按 Cmd+K / Ctrl+K 打开命令面板，再按一次收起', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <Harness />
        </WorkspaceChromeProvider>,
      )
    })

    expect(document.body.querySelector('input[placeholder*="搜索"]')).toBeNull()

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    })
    expect(document.body.querySelector('input[placeholder*="搜索"]')).not.toBeNull()
    expect(document.body.textContent).toContain('湖山赋别墅')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
    })
    expect(document.body.querySelector('input[placeholder*="搜索"]')).toBeNull()
  })

  it('可从命令面板直接跳转到项目并开关 AI 助手，且不再展示过时「模板中心」', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <Harness initialOpen />
        </WorkspaceChromeProvider>,
      )
    })

    const projItem = Array.from(document.body.querySelectorAll('[cmdk-item]')).find((el) =>
      el.textContent?.includes('湖山赋别墅'),
    ) as HTMLElement | undefined
    expect(projItem).toBeDefined()

    await act(async () => {
      projItem!.click()
    })
    expect(pushMock).toHaveBeenCalledWith('/projects/proj-1')
    expect(document.body.querySelector('input[placeholder*="搜索"]')).toBeNull()

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    })
    const aiItem = Array.from(document.body.querySelectorAll('[cmdk-item]')).find((el) =>
      el.textContent?.includes('打开 AI 助手'),
    ) as HTMLElement | undefined
    expect(aiItem).toBeDefined()
    expect(document.body.textContent).not.toContain('模板中心')
    expect(document.body.textContent).not.toContain('AI 副驾')

    await act(async () => {
      aiItem!.click()
    })
    expect(container.querySelector('[data-testid="right-panel-state"]')?.textContent).toBe('ai')
  })

  it('非模态详情抽屉开启时 ⌘K 仍可呼出命令面板，阻塞性 aria-modal 弹窗则暂停 ⌘K', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <Harness />
        </WorkspaceChromeProvider>,
      )
    })

    const detailDrawer = document.createElement('dialog')
    detailDrawer.className = 'astryx-drawer product-detail-drawer'
    detailDrawer.setAttribute('open', '')
    document.body.append(detailDrawer)

    try {
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }),
        )
      })
      expect(document.body.querySelector('input[placeholder*="搜索"]')).not.toBeNull()

      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }),
        )
      })
      expect(document.body.querySelector('input[placeholder*="搜索"]')).toBeNull()

      const blockingModal = document.createElement('dialog')
      blockingModal.setAttribute('open', '')
      blockingModal.setAttribute('aria-modal', 'true')
      document.body.append(blockingModal)
      try {
        await act(async () => {
          window.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }),
          )
        })
        expect(document.body.querySelector('input[placeholder*="搜索"]')).toBeNull()
      } finally {
        blockingModal.remove()
      }
    } finally {
      detailDrawer.remove()
    }
  })

  it('工作区命令同步展示 HomeAssistant，并隐藏已下线的 B2B 工具与旧设置入口（#509 / #786 / #845）', async () => {
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <Harness initialOpen />
        </WorkspaceChromeProvider>,
      )
    })

    const items = Array.from(document.body.querySelectorAll<HTMLElement>('[cmdk-item]'))
    const labels = items.map((el) => el.textContent?.trim() ?? '')
    expect(labels).toContain('HomeAssistant')
    expect(labels).not.toContain('实用小工具')
    expect(labels).not.toContain('方案与报价设置')
    expect(labels).not.toContain('名片')
    expect(labels).not.toContain('公司与报价设置')
    expect(labels).not.toContain('全部工具')
    expect(labels).not.toContain('智能家居')

    const haItem = items.find((el) => el.textContent?.trim() === 'HomeAssistant')!
    await act(async () => haItem.click())
    expect(pushMock).toHaveBeenCalledWith('/smart-home')
  })
})
