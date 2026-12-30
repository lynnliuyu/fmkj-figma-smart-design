// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
import * as fx from '@/test-utils/ui-fixtures'
import { AppearanceMenuItems } from './appearance-menu'
import { useWorkspaceChrome } from './workspace-chrome'
import { WorkspaceShell } from './workspace-shell'

const PLUGINS = fx.makeSidebarPlugins([
  { id: 'ai-copilot', name: 'AI' },
  { id: 'ha-mcp', name: 'HA' },
  { id: 'proposal', name: 'Proposal' },
])
const DEMO_PROJ = fx.kv(
  'id=proj-demo-1|name=113.4㎡ 改善三居 · 示范项目|customerName=林业主|platform=aqara|pointCount=#58',
) as any

function MutexProbe() {
  const c = useWorkspaceChrome()
  const setProj = () =>
    c.setProjectChrome({
      projectId: 'proj-demo-1',
      name: '113.4㎡ 改善三居 · 示范项目',
      role: 'owner',
    })
  return (
    <div>
      <span data-testid="active-panel">{c.activeRightPanel}</span>
      <button type="button" data-testid="open-detail" onClick={() => c.toggleRightPanel('detail')}>
        开详情
      </button>
      <button
        type="button"
        data-testid="enter-immersive"
        onClick={() => c.setImmersiveFullscreen(true)}
      >
        进入全屏
      </button>
      <button type="button" data-testid="set-project-chrome" onClick={setProj}>
        注入项目上下文
      </button>
    </div>
  )
}

const openDialog = (attrs: Record<string, string>) => {
  const el = document.createElement('dialog')
  el.setAttribute('open', '')
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  document.body.append(el)
  return el
}
const attr = (el: Element | null | undefined, name: string) => el?.getAttribute(name)

describe('WorkspaceShell (OpenUI 桌面工作台外壳)', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  const activePanel = () => dom.q('[data-testid="active-panel"]')?.textContent
  const renderShell = (showOperatorReports = false) =>
    dom.renderAsync(
      <WorkspaceShell
        user={{ name: '测试工程师', email: 'test@fmkj.local' }}
        brand={{ name: '测试公司', logo: null }}
        plugins={PLUGINS}
        ai={{ credits: 100 }}
        projects={[DEMO_PROJ]}
        aiSession={{ plugins: [], projects: [], credits: 100, configured: true, userId: 'u1' }}
        showOperatorReports={showOperatorReports}
      >
        <MutexProbe />
      </WorkspaceShell>,
    )

  beforeEach(() => {
    setThemeMock.mockReset()
    routerPushMock.mockReset()
    currentResolvedTheme = 'light'
    currentPathname = '/projects'
    localStorage.clear()
    sessionStorage.clear()
    delete (window as any).fanmengDesktop
    fx.stubBrowserApis('resizeObserver scrollIntoView')
    dom = fx.createDomHarness()
  })
  afterEach(async () => {
    await dom.unmountAsync()
    delete document.documentElement.dataset.splitDragging
    delete (window as any).fanmengDesktop
  })

  it('默认在右下角渲染 AI 助手悬浮气泡并精简顶栏重复入口，未展开时不渲染对话卡片（#565 / #783）', async () => {
    await renderShell()
    const bubble = dom.slot('ai-floating-bubble')
    fx.expectAttrs(bubble, { 'aria-expanded': 'false', 'aria-label': '打开 AI 助手 (⌘I)' })
    expect(bubble?.textContent).toContain('AI 助手')
    expect(dom.el.textContent).not.toContain('AI 副驾')
    dom.expectAbsent(
      '[data-slot="ai-dock-toggle"]|[data-slot="ai-split-resizer"]|[data-slot="ai-dock-panel"]',
    )
    expect(dom.el.textContent).not.toContain('客户端可用')
    expect(activePanel()).toBe('none')
    expect(dom.slot('workspace-body')?.className).toContain('tick-scroll-native-hidden')
  })

  it('通过点击悬浮气泡或 Cmd+I 弹出悬浮对话卡片，支持 Escape 收起并与右侧详情面板互斥（#565）', async () => {
    await renderShell()
    const bubble = dom.slot<HTMLButtonElement>('ai-floating-bubble')!
    expect(attr(bubble, 'aria-expanded')).toBe('false')

    await dom.keyAsync(window, 'i', { metaKey: true })
    const panel = dom.slot('ai-dock-panel')!
    const state = () => [attr(bubble, 'aria-expanded'), panel.hasAttribute('hidden'), activePanel()]
    fx.expectAttrs(panel, { 'data-presentation': 'floating-bubble' })
    expect(state()).toEqual(['true', false, 'ai'])

    await dom.keyAsync(window, 'Escape')
    expect(state().slice(0, 2)).toEqual(['false', true])

    await dom.clickAsync(bubble)
    expect(attr(bubble, 'aria-expanded')).toBe('true')
    await dom.clickAsync('[data-testid="open-detail"]')
    expect(state()).toEqual(['false', true, 'detail'])
  })

  it('非模态详情抽屉开启时保留气泡且 Cmd+I 可切换 AI；阻塞型 aria-modal 弹窗开启时自动隐藏避让气泡并跳过 Cmd+I', async () => {
    await renderShell()
    await dom.clickAsync('[data-testid="open-detail"]')
    expect(activePanel()).toBe('detail')

    const nonModal = openDialog({ class: 'astryx-drawer product-detail-drawer' })
    try {
      await fx.flushMicrotasks(1)
      await dom.keyAsync(window, 'i', { metaKey: true })
      expect(dom.slot('ai-floating-bubble')).not.toBeNull()
      expect(activePanel()).toBe('ai')

      const blocking = openDialog({ 'aria-modal': 'true' })
      try {
        await fx.flushMicrotasks(2)
        expect(dom.slot('ai-floating-bubble')).toBeNull()
        expect(dom.slot('ai-dock-panel')?.hasAttribute('hidden')).toBe(true)
        await dom.keyAsync(window, 'i', { metaKey: true })
        expect(activePanel()).toBe('ai')
      } finally {
        blocking.remove()
      }
      await fx.flushMicrotasks(2)
      expect(dom.slot('ai-floating-bubble')).not.toBeNull()
    } finally {
      nonModal.remove()
    }
  })

  it('支持 Cmd/Ctrl+J 切换浅色/深色主题，焦点在输入框与 contentEditable 内不误触', async () => {
    await renderShell()
    await dom.keyAsync(window, 'j', { metaKey: true })
    expect(setThemeMock).toHaveBeenCalledTimes(1)
    expect(setThemeMock).toHaveBeenLastCalledWith('dark')

    const els = ['input', 'textarea', 'div'].map((t) => document.createElement(t))
    els[2]!.setAttribute('contenteditable', 'true')
    document.body.append(...els)
    try {
      for (const el of els) {
        el.focus()
        await dom.keyAsync(el, 'j', { ctrlKey: true })
      }
      expect(setThemeMock).toHaveBeenCalledTimes(1)
    } finally {
      els.forEach((el) => el.remove())
    }
  })

  it('侧栏折叠态持久化到 localStorage，且在底部展示全部项目列表（品牌头跳 /ai）(#617)', async () => {
    await renderShell()
    expect(dom.slot('sidebar-projects')?.textContent).toContain('113.4㎡ 改善三居 · 示范项目')
    expect(attr(dom.q('[data-slot="sidebar-header"] a'), 'href')).toBe('/ai')

    await dom.clickAsync('[data-slot="sidebar-collapse-toggle"]')
    expect(localStorage.getItem('fmkj:sidebar-collapsed')).toBe('1')
    expect(attr(dom.slot('openui-sidebar'), 'data-collapsed')).toBe('true')
  })

  it('进入 immersiveFullscreen 时隐藏侧栏、顶栏与 AI 悬浮气泡；主内容区溢出时显示横杠刻度滚动条（#565）', async () => {
    await renderShell()
    const body = dom.slot('workspace-body')!
    Object.defineProperties(body, {
      scrollHeight: { configurable: true, value: 1600 },
      clientHeight: { configurable: true, value: 600 },
    })
    await act(async () => void body.dispatchEvent(new Event('scroll')))
    expect(dom.slot('tick-scrollbar')).not.toBeNull()

    await dom.clickAsync('[data-testid="enter-immersive"]')
    expect(attr(dom.slot('workspace-card'), 'data-immersive')).toBe('true')
    dom.expectAbsent(
      '[data-slot="openui-sidebar"]|[data-slot="workspace-topbar"]|[data-slot="ai-floating-bubble"]|[data-slot="tick-scrollbar"]',
    )
  })

  it('Issue #839: twin-3d 全屏沉浸态保留极简 AI 唤起按钮，且跨页持久化悬浮 AI 展开态（按 userId 隔离）', async () => {
    currentPathname = '/projects/proj-demo-1/twin-3d'
    sessionStorage.setItem('fmkj:ai-panel-open:u1', '1')
    await renderShell()
    await dom.clickAsync('[data-testid="enter-immersive"]')

    expect(attr(dom.slot('workspace-card'), 'data-immersive')).toBe('true')
    dom.expectAbsent('[data-slot="openui-sidebar"]|[data-slot="workspace-topbar"]')
    const minimalBubble = dom.slot('ai-floating-bubble')
    expect(minimalBubble).not.toBeNull()
    expect(attr(minimalBubble, 'data-variant')).toBe('immersive-minimal')
    expect(attr(minimalBubble, 'data-open')).toBe('true')
    expect(dom.slot('ai-dock-panel')?.hasAttribute('hidden')).toBe(false)

    // 点击收起后同步清除 sessionStorage
    await dom.clickAsync('[data-slot="ai-floating-bubble"]')
    expect(sessionStorage.getItem('fmkj:ai-panel-open:u1')).toBeNull()
  })

  it('项目页桌面融合顶栏展示 4 个核心板块（点位/预算/方案/我家）并隐藏 B2B 协作按钮，左侧主菜单原样保留 (#783 / #786)', async () => {
    currentPathname = '/projects/proj-demo-1/point-map'
    await renderShell()
    await dom.clickAsync('[data-testid="set-project-chrome"]')

    const topLinks = dom.qa<HTMLAnchorElement>('nav[aria-label="项目阶段"] a')
    expect(topLinks.map((a) => a.textContent?.trim())).toEqual(['点位', '预算', '方案', '我家'])
    expect(attr(topLinks[0], 'aria-current')).toBe('page')
    expect(topLinks.map((a) => attr(a, 'href'))).toEqual(
      '/projects/proj-demo-1/point-map|/projects/proj-demo-1/quotes|/projects/proj-demo-1/proposal|/projects/proj-demo-1'.split(
        '|',
      ),
    )
    expect(dom.slot('workspace-topbar')?.textContent).not.toContain('协作')

    const sidebar = dom.slot('openui-sidebar')
    fx.expectTexts(
      sidebar?.textContent,
      '新建项目|AI 对话台|产品库|HomeAssistant|项目|积分与账单',
      '模板中心|全部工具|智能家居|名片|实用小工具|方案与报价设置',
    )
    expect(
      sidebar?.querySelector('nav a[href="/projects"], nav a[href="/capabilities/templates"]'),
    ).toBeNull()
  })

  it('侧栏移除重复主题开关、名片与实用小工具入口；顶栏外观菜单展示 ⌘J 提示（#509 / #845）', async () => {
    currentPathname = '/smart-home'
    await renderShell()
    dom.expectAbsent(
      '[data-slot="sidebar-theme-toggle"]|[data-slot="openui-sidebar"] a[href="/capabilities/business-card"]|[data-slot="openui-sidebar"] a[href="/capabilities/tools"]',
    )

    const haLink = dom.q<HTMLAnchorElement>('[data-slot="openui-sidebar"] a[href="/smart-home"]')
    expect(haLink?.textContent).toContain('HomeAssistant')
    fx.expectAttrs(haLink, { 'aria-current': 'page', 'data-selected': 'true' })

    const [stage, topbar, card] = ['workspace-stage', 'workspace-topbar', 'workspace-card'].map(
      dom.slot,
    )
    expect([stage?.contains(topbar!), stage?.contains(card!), card?.contains(topbar!)]).toEqual([
      true,
      true,
      false,
    ])
    expect(
      attr(
        dom.q('[data-slot="workspace-topbar"] button[aria-label*="外观：颜色模式"]'),
        'aria-label',
      ),
    ).toContain('⌘J')

    const menu = fx.createDomHarness()
    try {
      for (const [theme, label] of [
        ['light', '深色'],
        ['dark', '浅色'],
      ] as const) {
        currentResolvedTheme = theme
        await menu.renderAsync(<AppearanceMenuItems />)
        expect(
          menu
            .qa('[role="menuitem"]')
            .some((e) => e.textContent?.includes(label) && e.textContent?.includes('⌘J')),
        ).toBe(true)
      }
    } finally {
      await menu.unmountAsync()
    }
  })

  it('紧凑桌面视口（1100px）展开悬浮 AI 气泡卡片不挤压主画布也不强制折叠左侧栏（#565）', async () => {
    const origWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1100 })
      await renderShell()
      const collapsed = () => attr(dom.slot('openui-shell'), 'data-sidebar-collapsed')
      expect(collapsed()).toBe('false')
      await dom.clickAsync('[data-slot="ai-floating-bubble"]')
      expect(collapsed()).toBe('false')
      expect(dom.slot('ai-dock-panel')?.hasAttribute('hidden')).toBe(false)
      expect(dom.slot('ai-split-resizer')).toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth })
    }
  })

  it('侧边栏底部仅保留唯一头像入口，网页端头像菜单不含旧设置/检查更新/废弃桌面项，管理员报告走离开守卫（#563 / #845）', async () => {
    currentPathname = '/settings/reports'
    await renderShell(false)

    const footer = dom.slot('sidebar-footer')!
    const footerBtns = footer.querySelectorAll('button')
    expect(footerBtns).toHaveLength(1)
    fx.expectAttrs(footerBtns[0], {
      'data-slot': 'sidebar-account-trigger',
      'aria-label': '账户：测试工程师',
    })
    dom.expectAbsent(
      '[data-testid="desktop-client-menu"]|[data-slot="openui-sidebar"] button[aria-label="设置"]',
    )
    fx.expectTexts(
      dom.slot('openui-sidebar')?.textContent,
      '测试工程师|test@fmkj.local|积分与账单|退出登录',
      '方案与报价设置|客户使用报告|检查更新|服务器设置|新建窗口|清除缓存|复制客户端深链|复制分享链接|关于 Eevee',
    )

    await renderShell(true)
    const opFooter = dom.slot('sidebar-footer')!
    let allowLeave = false
    const unregister = registerLeaveGuard(() => allowLeave)
    try {
      const reportItem = dom.byText('[role="menuitem"]', '客户使用报告', opFooter)!
      await dom.clickAsync(reportItem, 1)
      expect(routerPushMock).not.toHaveBeenCalled()
      allowLeave = true
      await dom.clickAsync(reportItem, 1)
      expect(routerPushMock).toHaveBeenCalledWith('/settings/reports')
    } finally {
      unregister()
    }

    await dom.clickAsync('[data-slot="sidebar-collapse-toggle"]')
    const collapsedBtns = dom.qa('[data-slot="sidebar-footer"] button')
    expect(collapsedBtns).toHaveLength(1)
    expect(collapsedBtns[0]?.textContent).not.toContain('测试工程师')
  })

  it('桌面端存在 fanmengDesktop 桥时仍仅保留唯一头像入口，菜单显示管理员报告与带版本号的检查更新（#563）', async () => {
    const checkForUpdates = vi.fn().mockResolvedValue({ ok: true })
    ;(window as any).fanmengDesktop = {
      ...fx.kv('isDesktop=true|version=1.5.3|platform=darwin'),
      checkForUpdates,
      ...fx.asyncOkProps(
        'openSettings openExternal retry setTheme newWindow clearCache showAbout openInBrowser copyLink',
      ),
    }

    await renderShell(true)
    const footer = dom.slot('sidebar-footer')!
    expect(footer.querySelectorAll('button')).toHaveLength(1)
    dom.expectAbsent(
      '[data-testid="desktop-client-menu"]|[data-slot="openui-sidebar"] button[aria-label="设置"]',
    )

    const labels = [...footer.querySelectorAll('[role="menuitem"]')].map((e) =>
      e.textContent?.replace(/\s+/g, ' ').trim(),
    )
    expect(labels).toEqual(
      '积分与账单100|客户使用报告|微信联系 · 客服交流|检查更新v1.5.3|退出登录'.split('|'),
    )
    await dom.clickAsync(dom.byText('[role="menuitem"]', '检查更新', footer)!, 1)
    expect(checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('点击头像菜单「微信联系 · 客服交流」打开居中二维码弹窗展示「智能玩家-L宇」，且不增加底栏按钮（#598）', async () => {
    await renderShell()
    const footer = dom.slot('sidebar-footer')!
    expect(footer.querySelectorAll('button')).toHaveLength(1)
    await dom.clickAsync(dom.byText('[role="menuitem"]', '微信联系 · 客服交流', footer)!, 1)

    const body = document.body.querySelector('[data-slot="wechat-contact-dialog-body"]')
    expect(body?.textContent).toContain('智能玩家-L宇')
    expect(attr(body?.querySelector('img'), 'src')).toBe('/brand/wechat-contact-qr.jpg')
  })

  it('窄屏侧栏抽屉带关闭按钮并支持 Escape 关闭，顶栏提供紧凑 ⌘K 入口避免挤压 HomeAssistant 页标（#598）', async () => {
    currentPathname = '/smart-home'
    await renderShell()
    dom.expectPresent('[data-slot="cmdk-trigger"]|[data-slot="cmdk-trigger-compact"]')

    const openBtn = dom.q<HTMLButtonElement>('button[aria-label="打开侧栏"]')!
    await dom.clickAsync(openBtn)
    expect(
      dom.slot('mobile-sidebar-drawer')?.querySelector('[data-slot="sidebar-drawer-close"]'),
    ).not.toBeNull()

    await dom.keyAsync(window, 'Escape')
    expect(dom.slot('mobile-sidebar-drawer')).toBeNull()

    await dom.clickAsync(openBtn)
    await dom.clickAsync('[data-slot="sidebar-drawer-close"]')
    expect(dom.slot('mobile-sidebar-drawer')).toBeNull()
  })
})
