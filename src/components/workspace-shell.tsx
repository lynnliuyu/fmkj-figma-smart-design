'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, ChevronRight, PanelLeft, Search, Sparkles, X } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Badge } from '@astryxdesign/core/Badge'
import { IconButton } from '@astryxdesign/core/IconButton'
import { AppearanceMenu } from '@/components/appearance-menu'
import { AppSidebar, type SidebarPlugin } from '@/components/app-sidebar'
import type { AiProjectContext } from '@/components/ai/ai-elements'
import {
  getConvStorage,
  readAiPanelOpen,
  writeAiPanelOpen,
} from '@/components/ai/ai-conversation-store'
import { AiPageSuggestions } from '@/components/ai/ai-page-suggestions'
import type { AiDockProps } from '@/components/ai/ai-sidebar-dock'
import { CommandPalette } from '@/components/command-palette'
import { GuardedLink } from '@/components/guarded-link'
import { isProjectDetailPath, SiteHeader } from '@/components/site-header'
import { TickScrollArea, TickScrollbar } from '@/components/tick-scrollbar'
import { WorkspaceChromeProvider, useWorkspaceChrome } from '@/components/workspace-chrome'
import { dispatchAiPageAction } from '@/lib/ai-bridge'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'
import { navigateBackWithFallback } from '@/lib/desktop-navigation'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import { PROJECT_NAV_SECTIONS, sectionHref } from '@/lib/projects'
import { cn } from '@/lib/utils'

const AiSidebarDock = dynamic(
  () => import('@/components/ai/ai-sidebar-dock').then((mod) => mod.AiSidebarDock),
  { ssr: false },
)

export type WorkspaceAiSession = Omit<AiDockProps, 'pageContext' | 'floating' | 'onClose'>

export type WorkspaceShellProps = {
  user: { name: string; email: string }
  brand: { name: string; logo: string | null }
  plugins: SidebarPlugin[]
  ai: { credits: number }
  projects: AiProjectContext[]
  projectTotalCount?: number
  aiSession?: WorkspaceAiSession
  showOperatorReports: boolean
  children: React.ReactNode
}

export function activeProjectPhaseKey(pathname: string): string {
  if (/\/after-sales(?:\/|$)/.test(pathname) || /\/contract(?:\/|$)/.test(pathname)) {
    return ''
  }
  if (/\/proposal(?:\/|$)/.test(pathname) || /\/archive(?:\/|$)/.test(pathname)) {
    return 'proposal'
  }
  if (/\/quotes?(?:\/|$)/.test(pathname)) return 'quotes'
  if (
    /\/twin-3d(?:\/|$)/.test(pathname) ||
    /\/point-map(?:\/|$)/.test(pathname) ||
    /\/points(?:\/|$)/.test(pathname)
  ) {
    return 'points'
  }
  return 'info'
}

function isEditableElement(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  return (
    node.isContentEditable ||
    Boolean(node.closest('[contenteditable="true"]')) ||
    node.tagName === 'INPUT' ||
    node.tagName === 'TEXTAREA' ||
    node.tagName === 'SELECT'
  )
}

function hasOpenBlockingModal(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector('dialog[open][aria-modal="true"]'))
}

/**
 * OpenUI 桌面工作台外壳（#375 / #565）：
 * - 柔灰/深石墨外框槽 + 融入外框的极简可折叠侧栏（248px ↔ 60px）
 * - 浮起圆角主画布卡片（border-radius: 22px、margin: 8px 8px 8px 0、内嵌 52px 柔和顶栏）+ 右缘横杠刻度滚动条
 * - 右下角 Meta Astryx 悬浮 AI 副驾气泡 + 气泡上方悬浮对话卡片（零挤压主画布，全屏沉浸态或阻塞弹窗自动避让）
 * - 保留 Electron 窗口拖拽区与安全边距、immersiveFullscreen 零边距全屏、⌘I / ⌘J / ⌘K 快捷键
 */
export function WorkspaceShell(props: WorkspaceShellProps) {
  return (
    <WorkspaceChromeProvider>
      <WorkspaceShellInner {...props} />
    </WorkspaceChromeProvider>
  )
}

function WorkspaceShellInner({
  user,
  brand,
  plugins,
  ai,
  projects,
  projectTotalCount,
  aiSession,
  showOperatorReports,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()
  const aiPanelId = useId()
  const aiPanelRef = useRef<HTMLElement>(null)
  const aiBubbleRef = useRef<HTMLButtonElement>(null)
  const mainScrollRef = useRef<HTMLElement>(null)
  const {
    sidebarCollapsed,
    activeRightPanel,
    setActiveRightPanel,
    toggleRightPanel,
    closeRightPanel,
    projectChrome,
    immersiveFullscreen,
  } = useWorkspaceChrome()

  const [cmdOpen, setCmdOpen] = useState(false)
  const [aiOpenedOnce, setAiOpenedOnce] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [blockingModalOpen, setBlockingModalOpen] = useState(false)
  const aiPanelRestoredRef = useRef(false)

  const aiOpen = activeRightPanel === 'ai'
  const isAiRoute = /^\/ai\/?$/.test(pathname)
  const isTwin3dRoute = /^\/projects\/[^/]+\/twin-3d\/?$/.test(pathname)
  const inProject = isProjectDetailPath(pathname) && projectChrome !== null
  const activePhase = activeProjectPhaseKey(pathname)
  const localOnly = !aiSession
  const aiUserId = aiSession?.userId ?? ''
  // /projects/[id]/twin-3d 沉浸全屏态保留极简不遮画面唤起角标，其他全屏态仍隐藏（#565 / #839）。
  const aiToggleVisible =
    (!immersiveFullscreen || isTwin3dRoute) &&
    !isAiRoute &&
    (!localOnly || /^\/projects\/[^/]+\/point-map\/?$/.test(pathname))
  const aiMinimalTrigger = immersiveFullscreen && isTwin3dRoute
  const aiBubbleVisible = aiToggleVisible && !cmdOpen && !blockingModalOpen

  // 跨页恢复右下角悬浮 AI 展开态（按 userId 隔离在 sessionStorage；仅执行一次，关闭后不再弹回）。
  useEffect(() => {
    if (aiPanelRestoredRef.current || !aiUserId || !aiToggleVisible) return
    aiPanelRestoredRef.current = true
    if (readAiPanelOpen(getConvStorage(), aiUserId)) {
      setAiOpenedOnce(true)
      setActiveRightPanel('ai')
    }
  }, [aiToggleVisible, aiUserId, setActiveRightPanel])

  const persistAiOpen = useCallback(
    (nextOpen: boolean) => {
      if (aiUserId) writeAiPanelOpen(getConvStorage(), aiUserId, nextOpen)
    },
    [aiUserId],
  )
  const handleToggleAiPanel = useCallback(() => {
    const nextOpen = !aiOpen
    if (nextOpen) setAiOpenedOnce(true)
    persistAiOpen(nextOpen)
    toggleRightPanel('ai')
  }, [aiOpen, persistAiOpen, toggleRightPanel])
  const handleCloseAiPanel = useCallback(() => {
    persistAiOpen(false)
    closeRightPanel()
  }, [closeRightPanel, persistAiOpen])

  // 监听阻塞型模态弹窗（dialog[open][aria-modal="true"]），存在时自动隐藏右下角 AI 悬浮气泡避让
  useEffect(() => {
    const syncBlockingModal = () => {
      setBlockingModalOpen(hasOpenBlockingModal())
    }
    syncBlockingModal()
    if (typeof MutationObserver === 'undefined' || !document.body) return
    const observer = new MutationObserver(syncBlockingModal)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal'],
    })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (aiOpen && !aiOpenedOnce) {
      setAiOpenedOnce(true)
    }
  }, [aiOpen, aiOpenedOnce])

  useEffect(() => {
    if (aiOpen && aiBubbleVisible) {
      aiPanelRef.current?.focus()
    }
  }, [aiOpen, aiBubbleVisible])

  // 路由变化时自动收起移动端侧栏抽屉
  useEffect(() => {
    setMobileSidebarOpen(false)
  }, [pathname])

  // 窄屏侧栏抽屉打开时支持 Escape 关闭（阻塞弹窗存在时不抢占）
  useEffect(() => {
    if (!mobileSidebarOpen) return
    function handleDrawerKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== 'Escape') return
      if (hasOpenBlockingModal()) return
      event.preventDefault()
      setMobileSidebarOpen(false)
    }
    window.addEventListener('keydown', handleDrawerKeyDown)
    return () => window.removeEventListener('keydown', handleDrawerKeyDown)
  }, [mobileSidebarOpen])

  // ⌘J / Ctrl+J：浅色 / 深色双主题无缝切换（输入框 / textarea / contentEditable 内不误触）
  useEffect(() => {
    function handleThemeKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'j') return
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return
      event.preventDefault()
      setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
    }
    window.addEventListener('keydown', handleThemeKeyDown)
    return () => window.removeEventListener('keydown', handleThemeKeyDown)
  }, [resolvedTheme, setTheme])

  // ⌘I / Ctrl+I / ⌘⇧K：开关悬浮 AI 副驾气泡卡片；展开态按 Escape 优雅收回气泡
  useEffect(() => {
    if (!aiToggleVisible) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      // 只在阻塞性模态确认框（如删除确认、成员弹窗、⌘K 命令面板）打开时暂停全局 AI 快捷键；
      // 产品详情抽屉等非模态检查器不拦 ⌘I，直接切换关抽屉并开 AI。
      if (hasOpenBlockingModal()) return
      const isModifier = event.metaKey || event.ctrlKey
      const toggleAiChord =
        (isModifier && !event.shiftKey && event.key.toLowerCase() === 'i') ||
        (isModifier && event.shiftKey && event.code === 'KeyK')
      if (toggleAiChord) {
        event.preventDefault()
        handleToggleAiPanel()
        return
      }
      if (aiOpen && event.key === 'Escape') {
        event.preventDefault()
        const focusWasInside = Boolean(aiPanelRef.current?.contains(document.activeElement))
        handleCloseAiPanel()
        if (focusWasInside) {
          aiBubbleRef.current?.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [aiOpen, aiToggleVisible, handleCloseAiPanel, handleToggleAiPanel])

  function navigateHistory(direction: 'back' | 'forward') {
    if (direction === 'back') {
      void navigateBackWithFallback(router, pathname, '/projects')
      return
    }
    if (!hasLeaveGuard()) {
      router.forward()
      return
    }
    void runLeaveGuard().then((confirmed) => {
      if (confirmed) router.forward()
    })
  }

  const pageContext =
    pathname === '/projects' &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('context') === 'quotes'
      ? '/quotes'
      : pathname

  const aiTriggerLabel = localOnly ? '快捷操作' : 'AI 助手'

  return (
    <>
      <div
        data-slot="openui-shell"
        data-sidebar-collapsed={sidebarCollapsed ? 'true' : 'false'}
        data-immersive={immersiveFullscreen ? 'true' : 'false'}
        className="openui-shell flex h-dvh w-full overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white"
      >
        <a href="#astryx-app-shell-main" className="figma-bypass-link print:hidden">
          跳到正文
        </a>

        {/* 桌面端（md+）融入柔灰外框槽的可折叠极简侧栏 */}
        {!immersiveFullscreen ? (
          <div className="hidden h-full shrink-0 md:flex print:hidden">
            <AppSidebar
              user={user}
              brand={brand}
              plugins={plugins}
              ai={ai}
              projects={projects}
              projectTotalCount={projectTotalCount}
              showOperatorReports={showOperatorReports}
            />
          </div>
        ) : null}

        {/* 窄屏（< md）滑动侧栏抽屉 */}
        {!immersiveFullscreen && mobileSidebarOpen ? (
          <div
            data-slot="mobile-sidebar-drawer"
            className="fixed inset-0 z-50 flex md:hidden print:hidden"
          >
            <button
              type="button"
              data-slot="mobile-sidebar-backdrop"
              aria-label="关闭侧栏"
              onClick={() => setMobileSidebarOpen(false)}
              className="absolute inset-0 bg-black/35 backdrop-blur-[2px]"
            />
            <div className="relative z-10 h-full w-[248px] shadow-2xl">
              <AppSidebar
                user={user}
                brand={brand}
                plugins={plugins}
                ai={ai}
                projects={projects}
                projectTotalCount={projectTotalCount}
                showOperatorReports={showOperatorReports}
                forceExpanded
                onNavigate={() => setMobileSidebarOpen(false)}
                onClose={() => setMobileSidebarOpen(false)}
              />
            </div>
          </div>
        ) : null}

        {/* OpenUI 浮起圆角主画布卡片（Web / macOS 顶栏内嵌卡片；Windows 下顶栏提升为贴顶 40px 一体外框槽通栏，下方主卡片四角完整） */}
        <div
          data-slot="workspace-stage"
          data-immersive={immersiveFullscreen ? 'true' : 'false'}
          className="openui-workspace-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden print:block print:overflow-visible"
        >
          {/* 顶栏（全屏沉浸态自动隐藏） */}
          {!immersiveFullscreen ? (
            <header
              role="banner"
              aria-label="工作台导航"
              data-slot="workspace-topbar"
              className="desktop-topbar desktop-drag-region flex shrink-0 items-center justify-between gap-3 print:hidden"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="打开侧栏"
                  title="打开侧栏"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground md:hidden"
                >
                  <PanelLeft className="size-4" />
                </button>
                <div className="hidden items-center gap-0.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => navigateHistory('back')}
                    aria-label="后退"
                    title="后退"
                    className="inline-flex size-7 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground"
                  >
                    <ArrowLeft className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateHistory('forward')}
                    aria-label="前进"
                    title="前进"
                    className="inline-flex size-7 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground"
                  >
                    <ArrowRight className="size-3.5" />
                  </button>
                </div>
                <span
                  aria-hidden
                  className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border sm:block"
                />

                {inProject ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <GuardedLink
                      href="/projects"
                      className="hidden shrink-0 text-xs text-muted-foreground transition-colors hover:text-foreground xl:inline"
                    >
                      项目
                    </GuardedLink>
                    <ChevronRight
                      aria-hidden
                      className="hidden size-3 shrink-0 text-muted-foreground xl:block"
                    />
                    <span
                      className="inline-flex max-w-28 items-center gap-1.5 rounded-full border border-border bg-[var(--openui-sunk)] px-2.5 py-1 text-[13px] font-semibold tracking-[-0.01em] text-foreground lg:max-w-44 xl:max-w-60"
                      title={projectChrome.name}
                    >
                      <span
                        aria-hidden
                        className="size-[7px] shrink-0 rounded-full bg-[var(--openui-accent)]"
                      />
                      <span className="truncate">{projectChrome.name}</span>
                    </span>
                    {projectChrome.demo ? (
                      <Badge
                        variant="neutral"
                        className="h-5 px-2 text-[11px] font-medium"
                        label="示例"
                      />
                    ) : null}
                    {projectChrome.archived ? (
                      <Badge variant="neutral" className="h-5 px-2 text-[11px]" label="归档" />
                    ) : null}
                    <nav
                      aria-label="项目阶段"
                      className="ml-1 hidden items-center gap-0.5 rounded-[11px] border border-border bg-[var(--openui-sunk)] p-[3px] md:inline-flex"
                    >
                      {PROJECT_NAV_SECTIONS.map((section) => {
                        const isActive = section.key === activePhase
                        return (
                          <GuardedLink
                            key={section.key}
                            href={sectionHref(projectChrome.projectId, section.key)}
                            prefetch={false}
                            aria-current={isActive ? 'page' : undefined}
                            className={cn(
                              'rounded-[8px] px-2.5 py-1 text-[13px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
                              isActive
                                ? 'bg-[var(--openui-popover)] text-foreground shadow-2xs'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {section.label}
                          </GuardedLink>
                        )
                      })}
                    </nav>
                  </div>
                ) : (
                  <SiteHeader />
                )}
              </div>

              {/* 居中 ⌘K 命令面板入口（非项目详情页：大屏展宽，中/窄屏收敛至右侧紧凑按钮避免挤压页标或侵入 Windows 窗口控制区） */}
              {inProject ? null : (
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label="打开命令面板"
                  data-slot="cmdk-trigger"
                  className="hidden h-8 w-52 min-w-0 shrink items-center justify-between gap-2 rounded-full border border-border bg-[var(--openui-sunk)] px-3 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] hover:text-foreground lg:flex xl:w-64"
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Search aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate">搜索项目、产品或操作…</span>
                  </span>
                  <kbd className="shrink-0 rounded-md bg-[var(--openui-sunk-deep)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-foreground">
                    ⌘K
                  </kbd>
                </button>
              )}

              {/* 右侧：⌘K + 外观切换（纯业主工作台隐藏 B2B 协作入口；AI 助手由右下角悬浮气泡承载） */}
              <div className="flex shrink-0 items-center gap-1.5">
                {inProject ? (
                  <button
                    type="button"
                    onClick={() => setCmdOpen(true)}
                    aria-label="打开命令面板"
                    data-slot="cmdk-trigger"
                    className="hidden h-8 items-center gap-1.5 rounded-[10px] border border-border bg-[var(--openui-surface)] px-2.5 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] hover:text-foreground sm:inline-flex"
                  >
                    <Search aria-hidden className="size-3.5" />
                    <kbd className="rounded bg-[var(--openui-sunk-deep)] px-1 py-0.5 font-mono text-[10px] leading-none text-foreground">
                      ⌘K
                    </kbd>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCmdOpen(true)}
                    aria-label="打开命令面板"
                    data-slot="cmdk-trigger-compact"
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-[var(--openui-sunk)] px-2.5 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] hover:text-foreground lg:hidden"
                  >
                    <Search aria-hidden className="size-3.5" />
                    <kbd className="hidden rounded bg-[var(--openui-sunk-deep)] px-1 py-0.5 font-mono text-[10px] leading-none text-foreground sm:inline">
                      ⌘K
                    </kbd>
                  </button>
                )}

                <AppearanceMenu />
              </div>
            </header>
          ) : null}

          {/* 主画布圆角卡片（Web / macOS 与外层共享卡片容器；Windows 桌面端独立在 40px 顶栏下方保留完整四周圆角） */}
          <div
            data-slot="workspace-card"
            data-immersive={immersiveFullscreen ? 'true' : 'false'}
            className="openui-main-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden print:block print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none"
          >
            {/* 主内容滚动区 + 现代横杠刻度滚动条（绝不被 AI 副驾挤压宽度） */}
            <div
              data-slot="workspace-split"
              className="relative flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible"
            >
              <main
                id="astryx-app-shell-main"
                ref={mainScrollRef}
                data-slot="workspace-body"
                className={cn(
                  'min-h-0 min-w-0 flex-1 bg-background print:h-auto print:overflow-visible print:bg-white',
                  immersiveFullscreen
                    ? 'h-dvh overflow-hidden'
                    : 'tick-scroll-native-hidden overflow-x-hidden overflow-y-auto',
                )}
              >
                <div
                  data-slot="workspace-page"
                  className={cn(
                    'flex min-w-0 flex-col print:m-0 print:block print:min-h-0 print:max-w-none print:gap-0 print:p-0',
                    immersiveFullscreen
                      ? 'h-full w-full overflow-hidden p-0'
                      : 'mx-auto min-h-full w-full max-w-[1360px] gap-6 px-6 pt-6 pb-20 md:px-8 md:pt-7 md:pb-20',
                  )}
                >
                  {children}
                </div>
              </main>

              {!immersiveFullscreen ? (
                <TickScrollbar
                  scrollContainerRef={mainScrollRef}
                  controlsId="astryx-app-shell-main"
                  label="页面滚动刻度"
                />
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* 页面右下角 AI 副驾悬浮气泡 + 气泡上方悬浮对话卡片（零挤压主画布，全屏沉浸态/阻塞弹窗自动避让） */}
      {aiOpenedOnce && aiToggleVisible ? (
        <aside
          id={aiPanelId}
          ref={aiPanelRef}
          tabIndex={-1}
          role="region"
          aria-label={localOnly ? '点位快捷操作' : 'AI 助手'}
          data-slot="ai-dock-panel"
          data-presentation="floating-bubble"
          hidden={!aiOpen || !aiBubbleVisible}
          inert={!aiOpen || !aiBubbleVisible}
          className={cn(
            'ai-floating-card fixed z-40 flex h-[min(600px,calc(100dvh-132px))] w-[min(400px,calc(100vw-24px))] flex-col overflow-hidden rounded-[22px] outline-none',
            aiMinimalTrigger
              ? 'bottom-[4.25rem] left-4 sm:left-5'
              : 'right-4 bottom-[4.5rem] sm:right-6 sm:bottom-[4.75rem]',
            (!aiOpen || !aiBubbleVisible) && 'hidden',
          )}
        >
          {aiSession ? (
            <AiSidebarDock
              {...aiSession}
              floating
              pageContext={pageContext}
              onClose={handleCloseAiPanel}
            />
          ) : (
            <>
              <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3.5">
                <span className="text-xs font-semibold text-foreground">点位快捷操作</span>
                <IconButton
                  label="关闭快捷操作"
                  icon={<X />}
                  onClick={handleCloseAiPanel}
                  variant="ghost"
                  size="sm"
                />
              </header>
              <TickScrollArea
                className="min-h-0 flex-1"
                viewportClassName="p-3.5"
                tickCount={18}
                label="快捷操作滚动刻度"
              >
                <AiPageSuggestions
                  pathname={pathname}
                  signIn={false}
                  localOnly
                  onAction={(name) => {
                    const pid = projectIdFromPath(pathname)
                    const item = aiPageSuggestions(pathname).find((entry) => entry.label === name)
                    if (pid && item && 'action' in item && dispatchAiPageAction(item.action, pid)) {
                      handleCloseAiPanel()
                    }
                  }}
                />
              </TickScrollArea>
            </>
          )}
        </aside>
      ) : null}

      {aiBubbleVisible ? (
        <button
          ref={aiBubbleRef}
          type="button"
          data-slot="ai-floating-bubble"
          data-open={aiOpen ? 'true' : 'false'}
          data-variant={aiMinimalTrigger ? 'immersive-minimal' : 'default'}
          aria-expanded={aiOpen}
          aria-controls={aiPanelId}
          aria-label={aiOpen ? `收起 ${aiTriggerLabel}` : `打开 ${aiTriggerLabel} (⌘I)`}
          aria-keyshortcuts="Meta+I Control+I Meta+Shift+K Control+Shift+K"
          title={`${aiTriggerLabel} (⌘I)`}
          onClick={handleToggleAiPanel}
          className={cn(
            'fixed z-40 inline-flex cursor-pointer items-center justify-center rounded-full text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
            aiMinimalTrigger
              ? 'bottom-4 left-4 size-9 border border-white/20 bg-neutral-900/65 text-white/90 shadow-lg backdrop-blur-md transition-colors hover:bg-neutral-900/85 hover:text-white sm:bottom-5 sm:left-5'
              : cn(
                  'ai-floating-bubble right-4 bottom-4 h-11 sm:right-6 sm:bottom-5',
                  aiOpen ? 'w-11 px-0' : 'w-11 gap-2 px-0 sm:w-auto sm:px-4',
                ),
          )}
        >
          {aiOpen ? (
            <X aria-hidden className="size-4 shrink-0" />
          ) : aiMinimalTrigger ? (
            <Sparkles aria-hidden className="size-4 shrink-0" />
          ) : (
            <>
              <Sparkles aria-hidden className="size-4 shrink-0 text-[var(--openui-accent-text)]" />
              <span className="hidden sm:inline">{aiTriggerLabel}</span>
            </>
          )}
        </button>
      ) : null}

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        projects={projects}
        plugins={plugins}
      />
    </>
  )
}
