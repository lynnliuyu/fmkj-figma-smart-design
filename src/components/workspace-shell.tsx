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
import { AiPageSuggestions } from '@/components/ai/ai-page-suggestions'
import type { AiDockProps } from '@/components/ai/ai-sidebar-dock'
import { CommandPalette } from '@/components/command-palette'
import { GuardedLink } from '@/components/guarded-link'
import { isProjectDetailPath, SiteHeader } from '@/components/site-header'
import {
  AI_PANE_DEFAULT_WIDTH,
  AI_PANE_MAX_WIDTH,
  AI_PANE_MIN_WIDTH,
  clampAiPaneWidth,
  WorkspaceChromeProvider,
  useWorkspaceChrome,
} from '@/components/workspace-chrome'
import { ProjectShareDialog } from '@/app/(frontend)/(workspace)/projects/[id]/project-share-dialog'
import { dispatchAiPageAction } from '@/lib/ai-bridge'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'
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
  if (
    /\/after-sales(?:\/|$)/.test(pathname) ||
    /\/archive(?:\/|$)/.test(pathname) ||
    /\/contract(?:\/|$)/.test(pathname)
  ) {
    return ''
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

/**
 * OpenUI 桌面工作台外壳（#375）：
 * - 柔灰/深石墨外框槽 + 融入外框的极简可折叠侧栏（248px ↔ 60px）
 * - 浮起圆角主画布卡片（border-radius: 22px、margin: 8px 8px 8px 0、内嵌 52px 柔和顶栏）
 * - 桌面宽屏可拖拽 AI 分屏工作区（320px–560px，松手持久化，拖拽期屏蔽 iframe 吞鼠），中窄屏退化为抽屉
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
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const resizerRef = useRef<HTMLDivElement>(null)
  const draggingWidthRef = useRef<number>(AI_PANE_DEFAULT_WIDTH)
  const rafRef = useRef<number | null>(null)
  const activeDragCleanupRef = useRef<(() => void) | null>(null)
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    aiPaneWidth,
    setAiPaneWidth,
    activeRightPanel,
    toggleRightPanel,
    closeRightPanel,
    projectChrome,
    immersiveFullscreen,
  } = useWorkspaceChrome()
  const autoCollapsedByAiRef = useRef(false)
  const prevAiOpenRef = useRef(false)
  const prevSidebarCollapsedRef = useRef(sidebarCollapsed)

  const [cmdOpen, setCmdOpen] = useState(false)
  const [aiOpenedOnce, setAiOpenedOnce] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const aiOpen = activeRightPanel === 'ai'
  const isAiRoute = /^\/ai\/?$/.test(pathname)
  const inProject = isProjectDetailPath(pathname) && projectChrome !== null
  const activePhase = activeProjectPhaseKey(pathname)
  const localOnly = !aiSession
  const aiToggleVisible =
    !immersiveFullscreen &&
    !isAiRoute &&
    (!localOnly || /^\/projects\/[^/]+\/point-map\/?$/.test(pathname))

  useEffect(() => {
    draggingWidthRef.current = aiPaneWidth
    if (aiPanelRef.current) {
      aiPanelRef.current.style.setProperty('--ai-pane-width', `${aiPaneWidth}px`)
    }
  }, [aiPaneWidth])

  useEffect(() => {
    if (aiOpen && !aiOpenedOnce) {
      setAiOpenedOnce(true)
    }
  }, [aiOpen, aiOpenedOnce])

  useEffect(() => {
    if (aiOpen) {
      aiPanelRef.current?.focus()
    }
  }, [aiOpen])

  // 1100px 级紧凑桌面窗口打开右侧 AI 分栏时自动折叠左侧栏，避免正文被挤压过窄；
  // 关闭 AI 时仅恢复由本次自动折叠收起的侧栏，不覆盖用户手动偏好。
  useEffect(() => {
    const wasOpen = prevAiOpenRef.current
    prevAiOpenRef.current = aiOpen

    const shouldAutoCollapse = () => {
      if (typeof window === 'undefined') return false
      const vw = window.innerWidth
      return vw >= 1024 && (vw <= 1220 || vw - 248 - aiPaneWidth < 520)
    }

    if (aiOpen && !wasOpen) {
      if (!sidebarCollapsed && shouldAutoCollapse()) {
        autoCollapsedByAiRef.current = true
        setSidebarCollapsed(true)
      }
    } else if (!aiOpen && wasOpen) {
      if (autoCollapsedByAiRef.current) {
        autoCollapsedByAiRef.current = false
        setSidebarCollapsed(false)
      }
    }

    if (!aiOpen) return
    const onResize = () => {
      if (!sidebarCollapsed && shouldAutoCollapse()) {
        autoCollapsedByAiRef.current = true
        setSidebarCollapsed(true)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [aiOpen, aiPaneWidth, setSidebarCollapsed, sidebarCollapsed])

  // 若用户在 AI 展开期间手动把已折叠的侧栏重新展开（true → false），取消自动恢复标记。
  useEffect(() => {
    const wasCollapsed = prevSidebarCollapsedRef.current
    prevSidebarCollapsedRef.current = sidebarCollapsed
    if (aiOpen && wasCollapsed && !sidebarCollapsed && autoCollapsedByAiRef.current) {
      autoCollapsedByAiRef.current = false
    }
  }, [aiOpen, sidebarCollapsed])

  // 路由变化时自动收起移动端侧栏抽屉
  useEffect(() => {
    setMobileSidebarOpen(false)
  }, [pathname])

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

  // ⌘I / Ctrl+I / ⌘⇧K：开关右侧停靠 AI 副驾；焦点在面板内按 Escape 收起
  useEffect(() => {
    if (!aiToggleVisible) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      // 只在阻塞性模态确认框（如删除确认、成员弹窗、⌘K 命令面板）打开时暂停全局 AI 快捷键；
      // 产品详情抽屉等非模态检查器不拦 ⌘I，直接切换关抽屉并开 AI。
      if (document.querySelector('dialog[open][aria-modal="true"]')) return
      const isModifier = event.metaKey || event.ctrlKey
      const toggleAiChord =
        (isModifier && !event.shiftKey && event.key.toLowerCase() === 'i') ||
        (isModifier && event.shiftKey && event.code === 'KeyK')
      if (toggleAiChord) {
        event.preventDefault()
        setAiOpenedOnce(true)
        toggleRightPanel('ai')
        return
      }
      if (
        aiOpen &&
        event.key === 'Escape' &&
        aiPanelRef.current?.contains(document.activeElement)
      ) {
        event.preventDefault()
        closeRightPanel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [aiOpen, aiToggleVisible, closeRightPanel, toggleRightPanel])

  // 桌面宽屏可拖拽 AI 分屏：拖拽期仅用 DOM 属性 + CSS 变量 + rAF 更新，零 React 重渲染避免长任务；
  // 捕获阶段监听 pointerup/mouseup/pointercancel + blur/visibilitychange/Escape 及卸载清理，确保 iframe pointer-events 绝不锁死。
  const cleanupDrag = useCallback((resizerEl?: HTMLDivElement | null, removeAttr = false) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    delete document.documentElement.dataset.splitDragging
    const target = resizerEl ?? resizerRef.current
    if (target) {
      if (removeAttr) {
        target.removeAttribute('data-dragging')
      } else {
        target.dataset.dragging = 'false'
      }
    }
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }, [])

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.()
      activeDragCleanupRef.current = null
      cleanupDrag(null, true)
    }
  }, [cleanupDrag])

  const handleResizeStart = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      activeDragCleanupRef.current?.()
      const resizerEl = resizerRef.current ?? event.currentTarget
      const startWidth = aiPaneWidth
      resizerEl.dataset.dragging = 'true'
      document.documentElement.dataset.splitDragging = 'true'
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      let latestClientX = event.clientX
      let finished = false

      const applyFrame = () => {
        rafRef.current = null
        const container = splitContainerRef.current
        const panel = aiPanelRef.current
        if (!container || !panel) return
        const rect = container.getBoundingClientRect()
        const maxAllowed = Math.min(
          AI_PANE_MAX_WIDTH,
          Math.max(AI_PANE_MIN_WIDTH, rect.width - 360),
        )
        const raw = rect.right - latestClientX
        const clamped = Math.round(Math.min(maxAllowed, Math.max(AI_PANE_MIN_WIDTH, raw)))
        draggingWidthRef.current = clamped
        panel.style.setProperty('--ai-pane-width', `${clamped}px`)
        resizerEl.setAttribute('aria-valuenow', String(clamped))
      }

      const restoreStartWidth = () => {
        draggingWidthRef.current = startWidth
        aiPanelRef.current?.style.setProperty('--ai-pane-width', `${startWidth}px`)
        resizerEl.setAttribute('aria-valuenow', String(startWidth))
      }

      const onPointerMove = (moveEvent: PointerEvent) => {
        latestClientX = moveEvent.clientX
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(applyFrame)
        }
      }

      const onVisibilityChange = () => {
        if (document.hidden) finish(false)
      }

      const onEscapeKey = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          finish(false)
        }
      }

      const detachListeners = () => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onRelease, true)
        window.removeEventListener('mouseup', onRelease, true)
        window.removeEventListener('pointercancel', onRelease, true)
        window.removeEventListener('blur', onBlur)
        document.removeEventListener('visibilitychange', onVisibilityChange)
        window.removeEventListener('keydown', onEscapeKey, true)
      }

      const finish = (commit: boolean) => {
        if (finished) return
        finished = true
        detachListeners()
        activeDragCleanupRef.current = null
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current)
          rafRef.current = null
          if (commit) applyFrame()
        }
        cleanupDrag(resizerEl, false)
        if (commit) {
          const next = clampAiPaneWidth(draggingWidthRef.current)
          resizerEl.setAttribute('aria-valuenow', String(next))
          setAiPaneWidth(next)
        } else {
          restoreStartWidth()
        }
      }

      const onRelease = () => finish(true)
      const onBlur = () => finish(true)

      activeDragCleanupRef.current = () => {
        if (finished) return
        finished = true
        detachListeners()
        restoreStartWidth()
        cleanupDrag(resizerEl, true)
      }

      window.addEventListener('pointermove', onPointerMove, { passive: true })
      window.addEventListener('pointerup', onRelease, { capture: true })
      window.addEventListener('mouseup', onRelease, { capture: true })
      window.addEventListener('pointercancel', onRelease, { capture: true })
      window.addEventListener('blur', onBlur)
      document.addEventListener('visibilitychange', onVisibilityChange)
      window.addEventListener('keydown', onEscapeKey, { capture: true })
    },
    [aiPaneWidth, cleanupDrag, setAiPaneWidth],
  )

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setAiPaneWidth(clampAiPaneWidth(aiPaneWidth + 20))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        setAiPaneWidth(clampAiPaneWidth(aiPaneWidth - 20))
      } else if (event.key === 'Home') {
        event.preventDefault()
        setAiPaneWidth(AI_PANE_DEFAULT_WIDTH)
      }
    },
    [aiPaneWidth, setAiPaneWidth],
  )

  function navigateHistory(direction: 'back' | 'forward') {
    const run = () => {
      if (direction === 'back') router.back()
      else router.forward()
    }
    if (!hasLeaveGuard()) {
      run()
      return
    }
    void runLeaveGuard().then((confirmed) => {
      if (confirmed) run()
    })
  }

  const pageContext =
    pathname === '/projects' &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('context') === 'quotes'
      ? '/quotes'
      : pathname

  return (
    <>
      <div
        data-slot="openui-shell"
        data-sidebar-collapsed={sidebarCollapsed ? 'true' : 'false'}
        data-immersive={immersiveFullscreen ? 'true' : 'false'}
        className="openui-shell flex h-dvh w-full overflow-hidden"
      >
        <a href="#astryx-app-shell-main" className="figma-bypass-link">
          跳到正文
        </a>

        {/* 桌面端（md+）融入柔灰外框槽的可折叠极简侧栏 */}
        {!immersiveFullscreen ? (
          <div className="hidden h-full shrink-0 md:flex">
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
          <div className="fixed inset-0 z-50 flex md:hidden">
            <button
              type="button"
              aria-label="关闭侧栏"
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/35 backdrop-blur-[2px]"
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
              />
            </div>
          </div>
        ) : null}

        {/* OpenUI 浮起圆角主画布卡片（Web / macOS 顶栏内嵌卡片；Windows 下顶栏提升为贴顶 40px 一体外框槽通栏，下方主卡片四角完整） */}
        <div
          data-slot="workspace-stage"
          data-immersive={immersiveFullscreen ? 'true' : 'false'}
          className="openui-workspace-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {/* 顶栏（全屏沉浸态自动隐藏） */}
          {!immersiveFullscreen ? (
            <header
              role="banner"
              aria-label="工作台导航"
              data-slot="workspace-topbar"
              className="desktop-topbar desktop-drag-region flex shrink-0 items-center justify-between gap-3"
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
                      className="inline-flex max-w-44 items-center gap-1.5 rounded-full border border-border bg-[var(--openui-sunk)] px-2.5 py-1 text-[13px] font-semibold tracking-[-0.01em] text-foreground xl:max-w-60"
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

              {/* 居中 ⌘K 命令面板入口（非项目详情页） */}
              {inProject ? null : (
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label="打开命令面板"
                  data-slot="cmdk-trigger"
                  className="hidden h-8 w-56 items-center justify-between gap-2 rounded-full border border-border bg-[var(--openui-sunk)] px-3 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] hover:text-foreground sm:flex lg:w-64"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Search aria-hidden className="size-3.5 shrink-0" />
                    <span>搜索项目、产品或操作…</span>
                  </span>
                  <kbd className="rounded-md bg-[var(--openui-sunk-deep)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-foreground">
                    ⌘K
                  </kbd>
                </button>
              )}

              {/* 右侧：项目分享 + ⌘K + AI 副驾开关 + 外观切换 */}
              <div className="flex shrink-0 items-center gap-1.5">
                {inProject ? (
                  <>
                    <ProjectShareDialog
                      projectId={projectChrome.projectId}
                      projectName={projectChrome.name}
                      initialRole={projectChrome.role ?? 'owner'}
                      initialCollaboratorCount={projectChrome.collaboratorCount ?? 0}
                    />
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
                  </>
                ) : null}

                {aiToggleVisible ? (
                  <button
                    type="button"
                    data-slot="ai-dock-toggle"
                    aria-expanded={aiOpen}
                    aria-controls={aiPanelId}
                    aria-keyshortcuts="Meta+I Control+I Meta+Shift+K Control+Shift+K"
                    title={localOnly ? '快捷操作 (⌘I)' : 'AI 副驾 (⌘I)'}
                    onClick={() => {
                      setAiOpenedOnce(true)
                      toggleRightPanel('ai')
                    }}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium whitespace-nowrap transition-colors',
                      aiOpen
                        ? 'border-transparent bg-[var(--openui-inverted-bg)] text-[var(--openui-text-inverted)] shadow-2xs'
                        : 'border-border bg-[var(--openui-surface)] text-foreground hover:border-border-strong hover:bg-[var(--openui-highlight)]',
                    )}
                  >
                    <Sparkles
                      aria-hidden
                      className={cn(
                        'size-3.5',
                        aiOpen
                          ? 'text-[var(--openui-text-inverted)]'
                          : 'text-[var(--openui-accent-text)]',
                      )}
                    />
                    <span>{localOnly ? '操作' : 'AI 副驾'}</span>
                  </button>
                ) : null}

                <AppearanceMenu />
              </div>
            </header>
          ) : null}

          {/* 主画布圆角卡片（Web / macOS 与外层共享卡片容器；Windows 桌面端独立在 40px 顶栏下方保留完整四周圆角） */}
          <div
            data-slot="workspace-card"
            data-immersive={immersiveFullscreen ? 'true' : 'false'}
            className="openui-main-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            {/* 主内容区 + 可拖拽分屏分隔条 + AI 副驾工作区 */}
            <div
              ref={splitContainerRef}
              data-slot="workspace-split"
              className="relative flex min-h-0 flex-1 overflow-hidden"
            >
              <main
                id="astryx-app-shell-main"
                data-slot="workspace-body"
                className={cn(
                  'min-h-0 min-w-0 flex-1 bg-background',
                  immersiveFullscreen
                    ? 'h-dvh overflow-hidden'
                    : 'overflow-x-hidden overflow-y-auto',
                )}
              >
                <div
                  data-slot="workspace-page"
                  className={cn(
                    'flex min-w-0 flex-col',
                    immersiveFullscreen
                      ? 'h-full w-full overflow-hidden p-0'
                      : 'mx-auto min-h-full w-full max-w-[1360px] gap-6 px-6 py-6 md:px-8 md:py-7',
                  )}
                >
                  {children}
                </div>
              </main>

              {/* 中窄屏（< lg，如 768×1024）展开 AI 抽屉时的半透明遮罩 */}
              {aiOpenedOnce && aiToggleVisible && aiOpen ? (
                <button
                  type="button"
                  aria-label="关闭 AI 副驾"
                  onClick={closeRightPanel}
                  className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[2px] lg:hidden"
                />
              ) : null}

              {/* 桌面宽屏（lg+）可拖拽分屏分隔条 */}
              {aiOpenedOnce && aiToggleVisible && aiOpen ? (
                <div
                  ref={resizerRef}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="拖动调整 AI 副驾宽度"
                  aria-valuemin={AI_PANE_MIN_WIDTH}
                  aria-valuemax={AI_PANE_MAX_WIDTH}
                  aria-valuenow={aiPaneWidth}
                  tabIndex={0}
                  data-slot="ai-split-resizer"
                  data-dragging="false"
                  title="左右拖动调整主画布与 AI 副驾比例"
                  onPointerDown={handleResizeStart}
                  onKeyDown={handleResizeKeyDown}
                  className="openui-resizer hidden lg:flex"
                />
              ) : null}

              {/* 右侧停靠式 AI 副驾（桌面宽屏分屏持久化宽度；中窄屏退化为圆角抽屉无溢出） */}
              {aiOpenedOnce && aiToggleVisible ? (
                <aside
                  id={aiPanelId}
                  ref={aiPanelRef}
                  tabIndex={-1}
                  aria-label={localOnly ? '点位快捷操作' : 'AI 副驾'}
                  data-slot="ai-dock-panel"
                  hidden={!aiOpen}
                  inert={!aiOpen}
                  style={{ ['--ai-pane-width' as string]: `${aiPaneWidth}px` }}
                  className={cn(
                    'flex shrink-0 flex-col outline-none',
                    'fixed inset-y-2 right-2 z-40 w-[min(360px,calc(100vw-16px))] overflow-hidden rounded-[20px] border border-border shadow-xl',
                    'lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[min(var(--ai-pane-width,400px),calc(100%-460px))] lg:rounded-none lg:border-0 lg:shadow-none',
                    !aiOpen && 'hidden',
                  )}
                >
                  {aiSession ? (
                    <AiSidebarDock
                      {...aiSession}
                      floating
                      pageContext={pageContext}
                      onClose={closeRightPanel}
                    />
                  ) : (
                    <>
                      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3.5">
                        <span className="text-xs font-semibold text-foreground">点位快捷操作</span>
                        <IconButton
                          label="关闭快捷操作"
                          icon={<X />}
                          onClick={closeRightPanel}
                          variant="ghost"
                          size="sm"
                        />
                      </header>
                      <section className="min-h-0 flex-1 overflow-auto p-3.5">
                        <AiPageSuggestions
                          pathname={pathname}
                          signIn={false}
                          localOnly
                          onAction={(name) => {
                            const pid = projectIdFromPath(pathname)
                            const item = aiPageSuggestions(pathname).find(
                              (entry) => entry.label === name,
                            )
                            if (
                              pid &&
                              item &&
                              'action' in item &&
                              dispatchAiPageAction(item.action, pid)
                            ) {
                              closeRightPanel()
                            }
                          }}
                        />
                      </section>
                    </>
                  )}
                </aside>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        projects={projects}
        plugins={plugins}
      />
    </>
  )
}
