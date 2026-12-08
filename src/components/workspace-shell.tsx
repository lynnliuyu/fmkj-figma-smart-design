'use client'

import dynamic from 'next/dynamic'
import { useEffect, useId, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, ChevronRight, PanelLeft, Search, Sparkles, X } from 'lucide-react'

import { AppShell } from '@astryxdesign/core/AppShell'
import { Badge } from '@astryxdesign/core/Badge'
import { IconButton } from '@astryxdesign/core/IconButton'
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav'
import { AppearanceMenu } from '@/components/appearance-menu'
import { AppSidebar, type SidebarPlugin } from '@/components/app-sidebar'
import type { AiProjectContext } from '@/components/ai/ai-elements'
import { AiPageSuggestions } from '@/components/ai/ai-page-suggestions'
import type { AiDockProps } from '@/components/ai/ai-sidebar-dock'
import { BrandMark } from '@/components/brand/brand-mark'
import { CommandPalette } from '@/components/command-palette'
import { GuardedLink } from '@/components/guarded-link'
import { isProjectDetailPath, SiteHeader } from '@/components/site-header'
import { WorkspaceChromeProvider, useWorkspaceChrome } from '@/components/workspace-chrome'
import { ProjectShareDialog } from '@/app/(frontend)/(workspace)/projects/[id]/project-share-dialog'
import { dispatchAiPageAction } from '@/lib/ai-bridge'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'
import { APP_NAME } from '@/lib/brand'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import { PROJECT_SECTIONS, sectionHref } from '@/lib/projects'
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
  aiSession?: WorkspaceAiSession
  showOperatorReports: boolean
  children: React.ReactNode
}

function activeProjectPhaseKey(pathname: string): string {
  if (/\/after-sales(?:\/|$)/.test(pathname) || /\/archive(?:\/|$)/.test(pathname)) return 'archive'
  if (/\/quotes?(?:\/|$)/.test(pathname)) return 'quotes'
  if (/\/twin-3d(?:\/|$)/.test(pathname)) return 'points'
  if (/\/point-map(?:\/|$)/.test(pathname)) return 'point-map'
  if (/\/contract(?:\/|$)/.test(pathname)) return 'contract'
  return 'info'
}

/**
 * 融合工作台壳：
 * - 单层 40px 融合顶栏（侧栏切换 / 历史前后退 / 项目五阶段内联导航 / ⌘K / ⌘I AI 开关 / 主题）
 * - 默认 220px（可折叠 52px）两组极简侧栏
 * - 默认全部收起的右侧停靠 AI 副驾（与页面详情抽屉/面板互斥）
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
  aiSession,
  showOperatorReports,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname()
  const router = useRouter()
  const aiPanelId = useId()
  const aiPanelRef = useRef<HTMLElement>(null)
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    activeRightPanel,
    toggleRightPanel,
    closeRightPanel,
    projectChrome,
    immersiveFullscreen,
  } = useWorkspaceChrome()

  const [cmdOpen, setCmdOpen] = useState(false)
  const [aiOpenedOnce, setAiOpenedOnce] = useState(false)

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
    if (aiOpen && !aiOpenedOnce) {
      setAiOpenedOnce(true)
    }
  }, [aiOpen, aiOpenedOnce])

  useEffect(() => {
    if (aiOpen) {
      aiPanelRef.current?.focus()
    }
  }, [aiOpen])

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
      <AppShell
        variant="section"
        height="fill"
        contentPadding={0}
        topNav={
          immersiveFullscreen ? undefined : (
            <TopNav
              label="工作台导航"
              className="desktop-topbar desktop-drag-region border-b border-border"
              heading={
                <TopNavHeading
                  className="desktop-topbar-heading"
                  logo={<BrandMark decorative className="size-5" />}
                  heading={APP_NAME}
                  headingHref="/projects"
                />
              }
              startContent={
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                    aria-label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                    title={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]"
                  >
                    <PanelLeft className="size-3.5" />
                  </button>
                  <div className="hidden items-center gap-0.5 sm:flex">
                    <button
                      type="button"
                      onClick={() => navigateHistory('back')}
                      aria-label="后退"
                      title="后退"
                      className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]"
                    >
                      <ArrowLeft className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateHistory('forward')}
                      aria-label="前进"
                      title="前进"
                      className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]"
                    >
                      <ArrowRight className="size-3.5" />
                    </button>
                  </div>
                  <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/80" />
                  {inProject ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <GuardedLink
                        href="/projects"
                        className="hidden shrink-0 text-xs text-muted-foreground transition-colors hover:text-foreground lg:inline"
                      >
                        项目
                      </GuardedLink>
                      <ChevronRight
                        aria-hidden
                        className="hidden size-3 shrink-0 text-muted-foreground lg:block"
                      />
                      <span
                        className="max-w-36 truncate text-xs font-medium text-foreground xl:max-w-52"
                        title={projectChrome.name}
                      >
                        {projectChrome.name}
                      </span>
                      {projectChrome.demo ? (
                        <Badge
                          variant="neutral"
                          className="h-4 px-1.5 text-[10px] font-medium text-[#424245] dark:text-[#D1D1D6]"
                          label="示例"
                        />
                      ) : null}
                      {projectChrome.archived ? (
                        <Badge variant="neutral" className="h-4 px-1.5 text-[10px]" label="归档" />
                      ) : null}
                      <nav
                        aria-label="项目阶段"
                        className="ml-2 flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-0.5 dark:bg-white/[0.08]"
                      >
                        {PROJECT_SECTIONS.map((section) => {
                          const isActive = section.key === activePhase
                          return (
                            <GuardedLink
                              key={section.key}
                              href={sectionHref(projectChrome.projectId, section.key)}
                              aria-current={isActive ? 'page' : undefined}
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
                                isActive
                                  ? 'bg-background text-foreground shadow-xs dark:bg-white/[0.15] dark:text-white'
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
              }
              centerContent={
                inProject ? undefined : (
                  <button
                    type="button"
                    onClick={() => setCmdOpen(true)}
                    aria-label="打开命令面板"
                    data-slot="cmdk-trigger"
                    className="flex h-7 w-56 items-center justify-between gap-2 rounded-full border border-border/80 bg-background/85 px-3 text-xs text-muted-foreground backdrop-blur-sm transition-colors hover:border-border-strong hover:text-foreground dark:bg-[#2C2C2E]/85 lg:w-64"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Search aria-hidden className="size-3.5 shrink-0" />
                      <span>搜索或跳转…</span>
                    </span>
                    <kbd className="rounded-full bg-black/[0.07] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#424245] dark:bg-white/[0.14] dark:text-[#E5E5EA]">
                      ⌘K
                    </kbd>
                  </button>
                )
              }
              endContent={
                <div className="flex items-center gap-1.5">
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
                        className="hidden h-7 items-center gap-1.5 rounded-full border border-border/80 bg-background/85 px-2.5 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground dark:bg-[#2C2C2E]/85 sm:inline-flex"
                      >
                        <Search aria-hidden className="size-3" />
                        <kbd className="rounded bg-black/[0.07] px-1 py-0.5 font-mono text-[10px] leading-none text-[#424245] dark:bg-white/[0.14] dark:text-[#E5E5EA]">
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
                        'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                        aiOpen
                          ? 'border-primary/30 bg-primary/12 text-[#0066CC] dark:text-[#66B0FF]'
                          : 'border-border/80 bg-background/75 text-muted-foreground hover:border-border-strong hover:text-foreground dark:bg-white/[0.06]',
                      )}
                    >
                      <Sparkles
                        aria-hidden
                        className="size-3.5 text-[#0071E3] dark:text-[#0A84FF]"
                      />
                      <span>{localOnly ? '操作' : 'AI'}</span>
                    </button>
                  ) : null}
                  <AppearanceMenu />
                </div>
              }
            />
          )
        }
        sideNav={
          immersiveFullscreen ? undefined : (
            <AppSidebar
              className="desktop-sidebar md:border-r md:border-sidebar-border"
              user={user}
              brand={brand}
              plugins={plugins}
              ai={ai}
              showOperatorReports={showOperatorReports}
            />
          )
        }
      >
        <div
          data-slot="workspace-body"
          className={cn(
            'flex w-full items-stretch bg-canvas',
            immersiveFullscreen ? 'h-dvh overflow-hidden' : 'min-h-full',
          )}
        >
          <div
            data-slot="workspace-page"
            className={cn(
              'flex min-w-0 flex-1 flex-col',
              immersiveFullscreen
                ? 'h-full w-full overflow-hidden p-0'
                : 'mx-auto w-full max-w-[1360px] gap-6 px-6 py-6 md:px-8 md:py-7',
            )}
          >
            {children}
          </div>

          {aiOpenedOnce && aiToggleVisible ? (
            <aside
              id={aiPanelId}
              ref={aiPanelRef}
              tabIndex={-1}
              aria-label={localOnly ? '点位快捷操作' : 'AI 副驾'}
              data-slot="ai-dock-panel"
              hidden={!aiOpen}
              inert={!aiOpen}
              className={cn(
                'flex shrink-0 flex-col border-l border-glass-border outline-none',
                'fixed inset-y-10 right-0 z-40 w-[min(22rem,100vw)] shadow-xl lg:sticky lg:top-0 lg:z-auto lg:h-[calc(100dvh-2.5rem)] lg:w-[340px] lg:shadow-none',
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
                  <header className="flex h-11 shrink-0 items-center justify-between border-b border-sidebar-border px-3">
                    <span className="text-xs font-medium text-foreground">点位快捷操作</span>
                    <IconButton
                      label="关闭快捷操作"
                      icon={<X />}
                      onClick={closeRightPanel}
                      variant="ghost"
                      size="sm"
                    />
                  </header>
                  <section className="min-h-0 flex-1 overflow-auto p-3">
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
      </AppShell>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        projects={projects}
        plugins={plugins}
      />
    </>
  )
}
