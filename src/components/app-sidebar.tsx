'use client'

import { useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Activity,
  Crown,
  FolderKanban,
  Home,
  IdCard,
  LayoutTemplate,
  LogOut,
  MessageSquareText,
  Moon,
  PackageSearch,
  PanelLeft,
  Plus,
  Settings,
  Sun,
  Wrench,
} from 'lucide-react'
import { useTheme } from 'next-themes'

import { Avatar } from '@astryxdesign/core/Avatar'
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu'
import type { AiProjectContext } from '@/components/ai/ai-elements'
import { BetaBadge } from '@/components/beta-badge'
import { BrandMark } from '@/components/brand/brand-mark'
import { DesktopClientMenu } from '@/components/desktop-client-menu'
import { WorkspaceNavLink } from '@/components/guarded-link'
import { MembershipDialog } from '@/components/workspace-dialogs'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { APP_NAME } from '@/lib/brand'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'
import { activeNavUrl } from '@/lib/nav-active'
import { cn } from '@/lib/utils'
import type { PluginId } from '@/plugins/types'

export type SidebarUser = { name: string; email: string }
export type SidebarBrand = { name: string; logo: string | null }
export type SidebarPlugin = {
  id: PluginId
  name: string
  description: string
  status: 'ready' | 'coming-soon'
  enabled: boolean
  where: string
  provides: string[]
}

/**
 * 侧栏入口的统一形态。
 * `requires` 指向提供该入口的能力 id（见 `plugins/types.ts` 的 PluginId）：
 * 账号关闭该能力后，这条入口连同分组一起隐藏，不会点进去才发现是关的（#291）。
 */
export type SidebarNavEntry = {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  label: string
  url: string
  beta?: boolean
  desktopOnly?: boolean
  requires?: PluginId
}

/** 组 1 · 工作区核心：项目 + 产品库 + 模板中心 */
const workNav: readonly SidebarNavEntry[] = [
  { icon: FolderKanban, label: '项目', url: '/projects' },
  { icon: PackageSearch, label: '产品库', url: '/products' },
  {
    icon: LayoutTemplate,
    label: '模板中心',
    url: '/capabilities/templates',
    requires: 'proposal',
  },
] as const

/** HA 智能家居入口元数据（供能力检测与导航单测复用） */
export const homeNav: readonly SidebarNavEntry[] = [
  { icon: Home, label: '智能家居', url: '/smart-home', desktopOnly: true, requires: 'ha-mcp' },
]

/** 组 2 · 工具与交付辅助 */
const toolNav: readonly SidebarNavEntry[] = [
  ...homeNav,
  { icon: IdCard, label: '名片', url: '/capabilities/business-card', requires: 'business-card' },
  { icon: Wrench, label: '全部工具', url: '/capabilities/tools' },
]

/** 低频入口不占侧栏：收在左下角齿轮的「设置」菜单里 */
const settingsNav: readonly SidebarNavEntry[] = [
  { icon: Settings, label: '公司与报价设置', url: '/settings' },
  { icon: Activity, label: '客户使用报告', url: '/settings/reports' },
]

/**
 * 侧栏分组收敛为 2 组（工作区 / 工具），减少分隔标题与视觉噪点（历史设计稿见 docs/archive/DESIGN.md）。
 * `requires` 指向提供该入口的能力 id；能力被关闭时入口隐藏。
 */
export const sidebarSections: readonly { title: string; items: readonly SidebarNavEntry[] }[] = [
  { title: '工作区', items: workNav },
  { title: '工具', items: toolNav },
]

/** 侧边栏所有可点入口 —— 判定当前页要看全集，见 activeNavUrl */
const ALL_NAV_URLS = [
  '/ai',
  ...workNav.map((i) => i.url),
  ...toolNav.map((i) => i.url),
  ...settingsNav.map((i) => i.url),
] as const

/** 跳转到设置项：有未保存修改时先走保存守卫再跳（与 GuardedLink 行为一致）。 */
function useGuardedNavigate(onNavigate?: () => void) {
  const router = useRouter()
  return (href: string) => {
    if (!hasLeaveGuard()) {
      onNavigate?.()
      router.push(href)
      return
    }
    void runLeaveGuard().then((ok) => {
      if (ok) {
        onNavigate?.()
        router.push(href)
      }
    })
  }
}

function SidebarNavRow({
  icon: Icon,
  label,
  url,
  active,
  collapsed,
  beta = false,
  count,
  onNavigate,
}: {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  label: string
  url: string
  active: boolean
  collapsed: boolean
  beta?: boolean
  count?: number
  onNavigate?: () => void
}) {
  return (
    <WorkspaceNavLink
      href={url}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      data-selected={active ? 'true' : 'false'}
      className={cn(
        'flex h-[34px] items-center rounded-[10px] text-[13px] transition-colors',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
        collapsed ? 'mx-auto size-9 justify-center p-0' : 'w-full gap-2.5 px-2.5',
        active
          ? 'bg-[var(--openui-highlight-strong)] font-medium text-foreground'
          : 'font-normal text-muted-foreground hover:bg-[var(--openui-highlight)] hover:text-foreground',
      )}
    >
      <Icon
        aria-hidden
        className={cn('size-[15px] shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
      />
      {collapsed ? null : <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && beta ? <BetaBadge /> : null}
      {!collapsed && typeof count === 'number' && count > 0 ? (
        <span className="ml-auto rounded-full bg-[var(--openui-sunk-deep)] px-1.5 py-0.5 text-[11px] leading-none font-medium tabular-nums text-muted-foreground">
          {count}
        </span>
      ) : null}
    </WorkspaceNavLink>
  )
}

export function AppSidebar({
  user,
  brand: _brand,
  plugins,
  ai,
  projects = [],
  projectTotalCount,
  showOperatorReports = false,
  forceExpanded = false,
  onNavigate,
  className,
}: {
  user: SidebarUser
  brand: SidebarBrand
  plugins: SidebarPlugin[]
  ai: { credits: number }
  projects?: AiProjectContext[]
  projectTotalCount?: number
  showOperatorReports?: boolean
  forceExpanded?: boolean
  onNavigate?: () => void
  className?: string
}) {
  const pathname = usePathname()
  const navigate = useGuardedNavigate(onNavigate)
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const enabledCapabilities = useMemo(
    () =>
      new Set(plugins.filter((p) => p.status === 'ready' && p.enabled).map((p) => String(p.id))),
    [plugins],
  )
  const aiCopilotEnabled = enabledCapabilities.has('ai-copilot')
  const visibleSections = useMemo(
    () =>
      sidebarSections
        .map((section) => ({
          title: section.title,
          items: section.items
            .filter((item) => !item.requires || enabledCapabilities.has(item.requires))
            .map(({ requires: _requires, ...rest }) => rest),
        }))
        .filter((section) => section.items.length > 0),
    [enabledCapabilities],
  )

  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome()
  const collapsed = forceExpanded ? false : sidebarCollapsed
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [membershipOpen, setMembershipOpen] = useState(false)

  const activeUrl = useMemo(() => activeNavUrl(pathname, ALL_NAV_URLS), [pathname])
  const isActive = (url: string) => activeUrl === url
  const visibleSettingsNav = settingsNav.filter(
    (item) => showOperatorReports || item.url !== '/settings/reports',
  )
  const inSettings = visibleSettingsNav.some((item) => isActive(item.url))
  const isDark = mounted && resolvedTheme === 'dark'
  const recentProjects = useMemo(() => projects.slice(0, 5), [projects])

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await fetch('/auth/logout', { method: 'POST' })
    } finally {
      window.location.assign('/login?switch=1')
    }
  }

  return (
    <aside
      aria-label="工作台侧栏"
      data-slot="openui-sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
      className={cn(
        'openui-sidebar desktop-sidebar flex h-full shrink-0 flex-col select-none',
        collapsed ? 'is-collapsed px-2.5 py-3' : 'py-3 pr-2.5 pl-3',
        className,
      )}
    >
      {/* 顶部品牌头 + 折叠开关（桌面端同时作为可拖拽区域） */}
      <div
        className={cn(
          'desktop-drag-region flex h-9 shrink-0 items-center',
          collapsed ? 'justify-center' : 'justify-between px-1',
        )}
      >
        {collapsed ? (
          <button
            type="button"
            data-slot="sidebar-collapse-toggle"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="展开侧栏"
            title="展开侧栏"
            className="inline-flex size-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <PanelLeft className="size-4" />
          </button>
        ) : (
          <>
            <WorkspaceNavLink
              href="/projects"
              onClick={onNavigate}
              className="flex min-w-0 items-center gap-2 rounded-lg py-0.5 pr-1 transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <BrandMark decorative className="size-7 rounded-[9px] shadow-xs" />
              <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                {APP_NAME}
              </span>
              <span className="shrink-0 rounded-full bg-[var(--openui-highlight)] px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground">
                Eevee
              </span>
            </WorkspaceNavLink>
            {forceExpanded ? null : (
              <button
                type="button"
                data-slot="sidebar-collapse-toggle"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="收起侧栏"
                title="收起侧栏"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <PanelLeft className="size-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* 高对比主行动按钮：新建项目 */}
      <div className="mt-3 shrink-0">
        <WorkspaceNavLink
          href="/projects/new"
          onClick={onNavigate}
          aria-label="新建项目"
          title="新建项目"
          data-slot="sidebar-new-project"
          className={cn(
            'flex items-center font-medium shadow-xs transition-[opacity,transform] hover:opacity-90 active:scale-[0.985]',
            'bg-[var(--openui-inverted-bg)] text-[var(--openui-text-inverted)]',
            'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
            collapsed
              ? 'mx-auto size-9 justify-center rounded-full p-0'
              : 'h-9 w-full gap-2 rounded-[11px] px-3 text-[13px]',
          )}
        >
          <Plus aria-hidden className="size-4 shrink-0" />
          {collapsed ? null : <span className="truncate">新建项目</span>}
        </WorkspaceNavLink>
      </div>

      {/* 主导航分组 + 最近项目快捷切换 */}
      <nav
        aria-label="主导航"
        className="mt-3.5 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5"
      >
        {visibleSections.map((section, sectionIndex) => (
          <div key={section.title} className="flex flex-col gap-0.5">
            {collapsed ? null : (
              <div className="px-2.5 pt-1 pb-1 text-xs font-medium text-[var(--openui-text-tertiary)]">
                {section.title}
              </div>
            )}
            {sectionIndex === 0 && aiCopilotEnabled ? (
              <SidebarNavRow
                icon={MessageSquareText}
                label="AI 对话台"
                url="/ai"
                active={isActive('/ai')}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            ) : null}
            {section.items.map((item) => (
              <SidebarNavRow
                key={item.url}
                {...item}
                active={isActive(item.url) && pathname !== '/projects/new'}
                collapsed={collapsed}
                count={
                  item.url === '/projects' ? (projectTotalCount ?? projects.length) : undefined
                }
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}

        {/* 最近项目快捷切换区（仅展开态展示） */}
        {!collapsed && recentProjects.length > 0 ? (
          <div data-slot="sidebar-recent-projects" className="flex flex-col gap-1 pt-1">
            <div className="px-2.5 pb-0.5 text-xs font-medium text-[var(--openui-text-tertiary)]">
              最近项目
            </div>
            {recentProjects.map((project) => {
              const href = `/projects/${project.id}`
              const active = pathname === href || pathname.startsWith(`${href}/`)
              return (
                <WorkspaceNavLink
                  key={project.id}
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full flex-col gap-0.5 rounded-[11px] border px-2.5 py-2 text-left transition-colors',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                    active
                      ? 'border-border bg-[var(--openui-surface)] text-foreground shadow-2xs'
                      : 'border-transparent text-muted-foreground hover:bg-[var(--openui-highlight)] hover:text-foreground',
                  )}
                >
                  <span className="truncate text-[13px] leading-snug font-medium">
                    {project.name}
                  </span>
                  <span className="truncate text-xs leading-tight tabular-nums text-[var(--openui-text-tertiary)]">
                    {project.pointCount > 0 ? `${project.pointCount} 点位` : '待布点'}
                    {project.customerName ? ` · ${project.customerName}` : ''}
                  </span>
                </WorkspaceNavLink>
              )
            })}
          </div>
        ) : null}
      </nav>

      {/* 底部：一键浅/深主题切换 + 账户 / 桌面客户端菜单 / 设置 */}
      <div className="mt-auto flex shrink-0 flex-col gap-1.5 border-t border-border pt-2.5">
        <button
          type="button"
          data-slot="sidebar-theme-toggle"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '深色模式 · 点击切浅色 (⌘J)' : '浅色模式 · 点击切深色 (⌘J)'}
          className={cn(
            'flex items-center rounded-[10px] text-[13px] font-medium text-muted-foreground transition-colors',
            'hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
            collapsed ? 'mx-auto size-9 justify-center p-0' : 'h-8 w-full justify-between px-2.5',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {isDark ? (
              <Moon aria-hidden className="size-4 shrink-0" />
            ) : (
              <Sun aria-hidden className="size-4 shrink-0" />
            )}
            {collapsed ? null : (
              <span className="truncate">{isDark ? '深色模式 · 切浅色' : '浅色模式 · 切深色'}</span>
            )}
          </span>
          {collapsed ? null : (
            <kbd className="shrink-0 font-mono text-[11px] text-[var(--openui-text-tertiary)]">
              ⌘J
            </kbd>
          )}
        </button>

        <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
          <DropdownMenu
            placement="above"
            alignment="start"
            menuWidth={256}
            renderTrigger={(props) => (
              <button
                {...props}
                type="button"
                aria-label={`账户：${user.name}`}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-1.5 py-1.5 text-left transition-colors',
                  'hover:bg-[var(--openui-highlight)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                  collapsed && 'w-9 flex-none justify-center px-1',
                )}
              >
                <Avatar name={user.name} size={24} className="text-xs font-semibold" />
                {collapsed ? null : (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                    {user.name}
                  </span>
                )}
              </button>
            )}
          >
            <div className="flex items-center gap-2.5 p-2">
              <Avatar name={user.name} size={36} className="text-sm font-semibold" />
              <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
                <span className="truncate text-sm font-semibold">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">{user.email}</span>
              </span>
            </div>
            <DropdownMenuDivider />
            <DropdownMenuItem
              label="积分与账单"
              icon={Crown}
              endContent={
                <span className="text-xs tabular-nums text-muted-foreground">
                  {ai.credits.toLocaleString('zh-CN')}
                </span>
              }
              onClick={() => setMembershipOpen(true)}
            />
            <DropdownMenuDivider />
            <DropdownMenuItem
              label={isLoggingOut ? '退出中' : '退出登录'}
              icon={LogOut}
              isDisabled={isLoggingOut}
              onClick={() => void handleLogout()}
            />
          </DropdownMenu>

          <DesktopClientMenu />

          <DropdownMenu
            placement="above"
            alignment="end"
            menuWidth={208}
            renderTrigger={(props) => (
              <button
                {...props}
                type="button"
                aria-label="设置"
                data-active={inSettings || undefined}
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors',
                  'hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                  'data-active:bg-[var(--openui-surface)] data-active:text-foreground data-active:shadow-2xs',
                )}
              >
                <Settings className="size-4" />
              </button>
            )}
          >
            {visibleSettingsNav.map(({ icon: Icon, label, url }) => (
              <DropdownMenuItem
                key={url}
                label={label}
                icon={Icon}
                onClick={() => navigate(url)}
                endContent={
                  isActive(url) ? <span className="text-xs text-muted-foreground">当前</span> : null
                }
              />
            ))}
          </DropdownMenu>
        </div>
      </div>

      <MembershipDialog
        open={membershipOpen}
        onOpenChange={setMembershipOpen}
        credits={ai.credits}
      />
    </aside>
  )
}
