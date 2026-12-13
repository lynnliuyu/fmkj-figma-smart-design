// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const setThemeMock = vi.fn()
const routerPushMock = vi.fn()
let currentResolvedTheme: 'light' | 'dark' = 'light'
let currentPathname = '/projects'

vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: routerPushMock, back: vi.fn(), forward: vi.fn() }),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({
    theme: currentResolvedTheme,
    resolvedTheme: currentResolvedTheme,
    setTheme: setThemeMock,
  }),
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

import { registerLeaveGuard } from '@/lib/leave-guard'
import { AppearanceMenuItems } from './appearance-menu'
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
  const { activeRightPanel, toggleRightPanel, setImmersiveFullscreen, setProjectChrome } =
    useWorkspaceChrome()
  return (
    <div>
      <span data-testid="active-panel">{activeRightPanel}</span>
      <button type="button" data-testid="open-detail" onClick={() => toggleRightPanel('detail')}>
        开详情
      </button>
      <button
        type="button"
        data-testid="enter-immersive"
        onClick={() => setImmersiveFullscreen(true)}
      >
        进入全屏
      </button>
      <button
        type="button"
        data-testid="set-project-chrome"
        onClick={() =>
          setProjectChrome({
            projectId: 'proj-demo-1',
            name: '113.4㎡ 改善三居 · 示范项目',
            role: 'owner',
          })
        }
      >
        注入项目上下文
      </button>
    </div>
  )
}

describe('WorkspaceShell (OpenUI 桌面工作台外壳)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    setThemeMock.mockReset()
    routerPushMock.mockReset()
    currentResolvedTheme = 'light'
    currentPathname = '/projects'
    localStorage.clear()
    delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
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
    delete document.documentElement.dataset.splitDragging
    delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
  })

  async function renderShell(options?: { showOperatorReports?: boolean }) {
    await act(async () => {
      root.render(
        <WorkspaceShell
          user={{ name: '测试工程师', email: 'test@fmkj.local' }}
          brand={{ name: '测试公司', logo: null }}
          plugins={PLUGINS}
          ai={{ credits: 100 }}
          projects={[
            {
              id: 'proj-demo-1',
              name: '113.4㎡ 改善三居 · 示范项目',
              customerName: '林业主',
              platform: 'aqara',
              pointCount: 58,
            },
          ]}
          aiSession={{ plugins: [], projects: [], credits: 100, configured: true, userId: 'u1' }}
          showOperatorReports={options?.showOperatorReports ?? false}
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

  it('支持 Cmd/Ctrl+J 切换浅色/深色主题，焦点在输入框与 contentEditable 内不误触', async () => {
    await renderShell()

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true }))
    })
    expect(setThemeMock).toHaveBeenCalledTimes(1)
    expect(setThemeMock).toHaveBeenLastCalledWith('dark')

    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    document.body.append(input, textarea, editable)

    try {
      for (const el of [input, textarea, editable]) {
        el.focus()
        await act(async () => {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }))
        })
      }
      expect(setThemeMock).toHaveBeenCalledTimes(1)
    } finally {
      input.remove()
      textarea.remove()
      editable.remove()
    }
  })

  it('侧栏折叠态持久化到 localStorage，且展示最近项目快捷入口', async () => {
    await renderShell()
    expect(container.querySelector('[data-slot="sidebar-recent-projects"]')?.textContent).toContain(
      '113.4㎡ 改善三居 · 示范项目',
    )

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="sidebar-collapse-toggle"]',
    )!
    expect(toggle).toBeTruthy()
    await act(async () => toggle.click())

    expect(localStorage.getItem('fmkj:sidebar-collapsed')).toBe('1')
    expect(
      container.querySelector('[data-slot="openui-sidebar"]')?.getAttribute('data-collapsed'),
    ).toBe('true')
  })

  it('展开 AI 副驾时提供可拖拽分屏分隔条并持久化宽度；进入 immersiveFullscreen 时隐藏侧栏与顶栏', async () => {
    await renderShell()

    const aiButton = container.querySelector<HTMLButtonElement>('[data-slot="ai-dock-toggle"]')!
    await act(async () => aiButton.click())

    const resizer = container.querySelector<HTMLDivElement>('[data-slot="ai-split-resizer"]')!
    expect(resizer).toBeTruthy()
    expect(resizer.getAttribute('aria-valuemin')).toBe('320')
    expect(resizer.getAttribute('aria-valuemax')).toBe('560')

    await act(async () => {
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    })
    expect(localStorage.getItem('fmkj:ai-pane-width')).toBe('420')

    // 指针拖拽期间设置 data-split-dragging 屏蔽 iframe 吞鼠，松手或取消后必定还原
    await act(async () => {
      resizer.dispatchEvent(
        new PointerEvent('pointerdown', { button: 0, clientX: 800, bubbles: true }),
      )
    })
    expect(document.documentElement.dataset.splitDragging).toBe('true')
    expect(resizer.dataset.dragging).toBe('true')
    await act(async () => {
      window.dispatchEvent(new PointerEvent('pointercancel'))
    })
    expect(document.documentElement.dataset.splitDragging).toBeUndefined()
    expect(resizer.dataset.dragging).toBe('false')

    // Escape 取消拖拽时同步还原 --ai-pane-width 与 aria-valuenow 到拖拽前宽度（420）
    const split = container.querySelector<HTMLDivElement>('[data-slot="workspace-split"]')!
    const panel = container.querySelector<HTMLElement>('[data-slot="ai-dock-panel"]')!
    vi.spyOn(split, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1200,
      bottom: 800,
      width: 1200,
      height: 800,
      toJSON: () => ({}),
    })
    const origRaf = window.requestAnimationFrame
    window.requestAnimationFrame = (cb) => {
      cb(16)
      return 1
    }
    try {
      await act(async () => {
        resizer.dispatchEvent(
          new PointerEvent('pointerdown', { button: 0, clientX: 780, bubbles: true }),
        )
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 700 }))
      })
      expect(resizer.getAttribute('aria-valuenow')).toBe('500')
      expect(panel.style.getPropertyValue('--ai-pane-width')).toBe('500px')

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      expect(document.documentElement.dataset.splitDragging).toBeUndefined()
      expect(resizer.dataset.dragging).toBe('false')
      expect(resizer.getAttribute('aria-valuenow')).toBe('420')
      expect(panel.style.getPropertyValue('--ai-pane-width')).toBe('420px')
      expect(localStorage.getItem('fmkj:ai-pane-width')).toBe('420')
    } finally {
      window.requestAnimationFrame = origRaf
    }

    // 组件拖拽中卸载时，同步清理 data-split-dragging 并移除 resizer 的 data-dragging 属性
    await act(async () => {
      resizer.dispatchEvent(
        new PointerEvent('pointerdown', { button: 0, clientX: 780, bubbles: true }),
      )
    })
    expect(document.documentElement.dataset.splitDragging).toBe('true')
    expect(resizer.dataset.dragging).toBe('true')
    await act(async () => {
      root.unmount()
    })
    expect(document.documentElement.dataset.splitDragging).toBeUndefined()
    expect(resizer.hasAttribute('data-dragging')).toBe(false)

    // 重新挂载以继续校验 immersiveFullscreen
    root = createRoot(container)
    await renderShell()

    const immersiveBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="enter-immersive"]',
    )!
    await act(async () => immersiveBtn.click())
    expect(
      container.querySelector('[data-slot="workspace-card"]')?.getAttribute('data-immersive'),
    ).toBe('true')
    expect(container.querySelector('[data-slot="openui-sidebar"]')).toBeNull()
    expect(container.querySelector('[data-slot="workspace-topbar"]')).toBeNull()
  })

  it('项目页桌面融合顶栏仅展示 3 个核心板块（点位/报价/项目信息）并正确高亮 /point-map，左侧主菜单原样保留', async () => {
    currentPathname = '/projects/proj-demo-1/point-map'
    await renderShell()

    const setChromeBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="set-project-chrome"]',
    )!
    await act(async () => setChromeBtn.click())

    const topNavLinks = [
      ...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="项目阶段"] a'),
    ]
    expect(topNavLinks.map((a) => a.textContent?.trim())).toEqual(['点位', '报价', '项目信息'])
    expect(topNavLinks[0]?.getAttribute('aria-current')).toBe('page')
    expect(topNavLinks[0]?.getAttribute('href')).toBe('/projects/proj-demo-1/point-map')
    expect(topNavLinks[1]?.getAttribute('href')).toBe('/projects/proj-demo-1/quotes')
    expect(topNavLinks[2]?.getAttribute('href')).toBe('/projects/proj-demo-1')

    // 左侧主菜单保持原样（核心入口均存在，#509 更名与精简同步）
    const sidebarText = container.querySelector('[data-slot="openui-sidebar"]')?.textContent ?? ''
    expect(sidebarText).toContain('新建项目')
    expect(sidebarText).toContain('项目')
    expect(sidebarText).toContain('产品库')
    expect(sidebarText).toContain('模板中心')
    expect(sidebarText).toContain('HomeAssistant')
    expect(sidebarText).toContain('实用小工具')
    expect(sidebarText).not.toContain('全部工具')
    expect(sidebarText).not.toContain('智能家居')
    expect(sidebarText).not.toContain('名片')
    expect(sidebarText).toContain('公司与报价设置')
    expect(sidebarText).toContain('积分与账单')
  })

  it('侧栏移除重复主题开关与名片项；访问 /capabilities/business-card 高亮实用小工具；顶栏外观菜单展示 ⌘J 提示（#509）', async () => {
    currentPathname = '/capabilities/business-card'
    await renderShell()

    // 侧栏不再出现重复主题切换按钮与独立名片入口
    expect(container.querySelector('[data-slot="sidebar-theme-toggle"]')).toBeNull()
    expect(
      container.querySelector('[data-slot="openui-sidebar"] a[href="/capabilities/business-card"]'),
    ).toBeNull()

    // 访问名片页时侧栏「实用小工具」保持高亮
    const toolsLink = container.querySelector<HTMLAnchorElement>(
      '[data-slot="openui-sidebar"] a[href="/capabilities/tools"]',
    )
    expect(toolsLink?.textContent).toContain('实用小工具')
    expect(toolsLink?.getAttribute('aria-current')).toBe('page')
    expect(toolsLink?.getAttribute('data-selected')).toBe('true')

    // 顶栏与主画布分离挂载于 workspace-stage，供 Windows 桌面端抬升 40px 同色顶栏
    const stage = container.querySelector('[data-slot="workspace-stage"]')
    const topbar = container.querySelector('[data-slot="workspace-topbar"]')
    const card = container.querySelector('[data-slot="workspace-card"]')
    expect(stage?.contains(topbar!)).toBe(true)
    expect(stage?.contains(card!)).toBe(true)
    expect(card?.contains(topbar!)).toBe(false)

    // 顶栏右侧外观按钮提示 ⌘J 快捷键
    const themeBtn = container.querySelector<HTMLButtonElement>(
      '[data-slot="workspace-topbar"] button[aria-label*="外观：颜色模式"]',
    )
    expect(themeBtn).not.toBeNull()
    expect(themeBtn?.getAttribute('aria-label')).toContain('⌘J')

    // 浅色态下菜单项「深色」旁提示 ⌘J，切深色态后「浅色」旁提示 ⌘J
    const menuHost = document.createElement('div')
    document.body.append(menuHost)
    const menuRoot = createRoot(menuHost)
    try {
      await act(async () => {
        menuRoot.render(<AppearanceMenuItems />)
      })
      const lightRows = Array.from(menuHost.querySelectorAll('[role="menuitem"]')).map((el) =>
        el.textContent?.trim(),
      )
      expect(lightRows.some((text) => text?.includes('深色') && text.includes('⌘J'))).toBe(true)

      currentResolvedTheme = 'dark'
      await act(async () => {
        menuRoot.render(<AppearanceMenuItems />)
      })
      const darkRows = Array.from(menuHost.querySelectorAll('[role="menuitem"]')).map((el) =>
        el.textContent?.trim(),
      )
      expect(darkRows.some((text) => text?.includes('浅色') && text.includes('⌘J'))).toBe(true)
    } finally {
      await act(async () => menuRoot.unmount())
      menuHost.remove()
    }
  })

  it('1100px 视口打开 AI 分栏自动折叠左侧栏防止正文压扁，关闭 AI 后恢复；1440px 保持展开（#528）', async () => {
    const origWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1100 })
      await renderShell()

      const shell = () => container.querySelector('[data-slot="openui-shell"]')
      expect(shell()?.getAttribute('data-sidebar-collapsed')).toBe('false')

      const aiButton = container.querySelector<HTMLButtonElement>('[data-slot="ai-dock-toggle"]')!
      await act(async () => aiButton.click())
      expect(shell()?.getAttribute('data-sidebar-collapsed')).toBe('true')

      // 关闭 AI 副驾后恢复自动折叠前的展开状态
      await act(async () => aiButton.click())
      expect(shell()?.getAttribute('data-sidebar-collapsed')).toBe('false')

      // 1440px 宽屏打开 AI 时不强制折叠侧栏
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 })
      await act(async () => aiButton.click())
      expect(shell()?.getAttribute('data-sidebar-collapsed')).toBe('false')
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth })
    }
  })

  it('侧边栏底部仅保留唯一头像入口，网页端头像菜单不含检查更新与废弃桌面项，公司与报价设置走离开守卫与当前标记（#563）', async () => {
    currentPathname = '/settings'
    await renderShell({ showOperatorReports: false })

    const footer = container.querySelector('[data-slot="sidebar-footer"]')!
    expect(footer).not.toBeNull()
    const footerButtons = footer.querySelectorAll('button')
    expect(footerButtons).toHaveLength(1)
    expect(footerButtons[0]?.getAttribute('data-slot')).toBe('sidebar-account-trigger')
    expect(footerButtons[0]?.getAttribute('aria-label')).toBe('账户：测试工程师')
    expect(container.querySelector('[data-testid="desktop-client-menu"]')).toBeNull()
    expect(
      container.querySelector('[data-slot="openui-sidebar"] button[aria-label="设置"]'),
    ).toBeNull()

    // 头像菜单在纯网页端不包含「检查更新」与已删除的桌面工具项，普通成员不含「客户使用报告」
    const sidebarText = container.querySelector('[data-slot="openui-sidebar"]')?.textContent ?? ''
    expect(sidebarText).toContain('测试工程师')
    expect(sidebarText).toContain('test@fmkj.local')
    expect(sidebarText).toContain('积分与账单')
    expect(sidebarText).toContain('公司与报价设置')
    expect(sidebarText).toContain('当前')
    expect(sidebarText).toContain('退出登录')
    expect(sidebarText).not.toContain('客户使用报告')
    expect(sidebarText).not.toContain('检查更新')
    for (const removed of [
      '服务器设置',
      '新建窗口',
      '清除缓存',
      '复制客户端深链',
      '复制分享链接',
      '关于 Eevee',
    ]) {
      expect(sidebarText).not.toContain(removed)
    }

    // 离开守卫拦截时不跳转；守卫放行后经 router.push 跳转 /settings
    let allowLeave = false
    const unregister = registerLeaveGuard(() => allowLeave)
    try {
      const settingsItem = Array.from(
        footer.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ).find((el) => el.textContent?.includes('公司与报价设置'))!
      expect(settingsItem).toBeTruthy()
      await act(async () => {
        settingsItem.click()
        await Promise.resolve()
      })
      expect(routerPushMock).not.toHaveBeenCalled()

      allowLeave = true
      await act(async () => {
        settingsItem.click()
        await Promise.resolve()
      })
      expect(routerPushMock).toHaveBeenCalledWith('/settings')
    } finally {
      unregister()
    }

    // 折叠侧栏态底部仍仅剩 1 个头像按钮（隐藏用户名）
    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="sidebar-collapse-toggle"]',
    )!
    await act(async () => toggle.click())
    const collapsedButtons = container.querySelectorAll('[data-slot="sidebar-footer"] button')
    expect(collapsedButtons).toHaveLength(1)
    expect(collapsedButtons[0]?.textContent).not.toContain('测试工程师')
  })

  it('桌面端存在 fanmengDesktop 桥时仍仅保留唯一头像入口，菜单显示管理员报告与带版本号的检查更新（#563）', async () => {
    const checkForUpdates = vi.fn().mockResolvedValue({ ok: true })
    ;(window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop = {
      isDesktop: true,
      version: '1.5.3',
      platform: 'darwin',
      checkForUpdates,
      openSettings: vi.fn().mockResolvedValue({ ok: true }),
      openExternal: vi.fn().mockResolvedValue({ ok: true }),
      retry: vi.fn().mockResolvedValue({ ok: true }),
      setTheme: vi.fn().mockResolvedValue({ ok: true }),
      newWindow: vi.fn().mockResolvedValue({ ok: true }),
      clearCache: vi.fn().mockResolvedValue({ ok: true }),
      showAbout: vi.fn().mockResolvedValue({ ok: true }),
      openInBrowser: vi.fn().mockResolvedValue({ ok: true }),
      copyLink: vi.fn().mockResolvedValue({ ok: true }),
    }

    await renderShell({ showOperatorReports: true })

    const footer = container.querySelector('[data-slot="sidebar-footer"]')!
    expect(footer.querySelectorAll('button')).toHaveLength(1)
    expect(container.querySelector('[data-testid="desktop-client-menu"]')).toBeNull()
    expect(
      container.querySelector('[data-slot="openui-sidebar"] button[aria-label="设置"]'),
    ).toBeNull()

    const items = Array.from(footer.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    const labels = items.map((el) => el.textContent?.replace(/\s+/g, ' ').trim())
    expect(labels).toEqual([
      '积分与账单100',
      '公司与报价设置',
      '客户使用报告',
      '检查更新v1.5.3',
      '退出登录',
    ])

    const updateItem = items.find((el) => el.textContent?.includes('检查更新'))!
    await act(async () => {
      updateItem.click()
      await Promise.resolve()
    })
    expect(checkForUpdates).toHaveBeenCalledTimes(1)
  })
})
