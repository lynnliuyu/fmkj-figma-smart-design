'use client'

import { useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Activity,
  Crown,
  Home,
  LogOut,
  MessageSquareText,
  PackageSearch,
  PanelLeft,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Wrench,
  X,
} from 'lucide-react'

import { Avatar } from '@astryxdesign/core/Avatar'
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu'
import type { AiProjectContext } from '@/components/ai/ai-elements'
import { BetaBadge } from '@/components/beta-badge'
import { BrandMark } from '@/components/brand/brand-mark'
import { useDesktopBridge } from '@/components/desktop-chrome'
import { WorkspaceNavLink } from '@/components/guarded-link'
import { WechatContactDialog } from '@/components/wechat-contact-dialog'
import { MembershipDialog } from '@/components/workspace-dialogs'
import { mergeSidebarProjects, useWorkspaceChrome } from '@/components/workspace-chrome'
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

/** 组 1 · 工作区核心：产品库（全部项目直出在侧栏底部项目列表，模板中心隐藏但保留原路由兼容） */
const workNav: readonly SidebarNavEntry[] = [
  { icon: PackageSearch, label: '产品库', url: '/products' },
] as const

/** HA HomeAssistant 入口元数据（供能力检测与导航单测复用） */
export const homeNav: readonly SidebarNavEntry[] = [
  {
    icon: Home,
    label: 'HomeAssistant',
    url: '/smart-home',
    desktopOnly: true,
    requires: 'ha-mcp',
  },
]

/** 组 2 · 工具与交付辅助（名片等实用工具统一归口至「实用小工具」） */
const toolNav: readonly SidebarNavEntry[] = [
  ...homeNav,
  { icon: Wrench, label: '实用小工具', url: '/capabilities/tools' },
]

/** 低频入口不占侧栏：统一收进左下角「头像」菜单里 */
const settingsNav: readonly SidebarNavEntry[] = [
  { icon: Settings, label: '方案与报价设置', url: '/settings' },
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
        'focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden',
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
  onClose,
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
  onClose?: () => void
  className?: string
}) {
  const pathname = usePathname()
  const navigate = useGuardedNavigate(onNavigate)
  const desktopBridge = useDesktopBridge()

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

  const { sidebarCollapsed, setSidebarCollapsed, liveProjects } = useWorkspaceChrome()
  const collapsed = forceExpanded ? false : sidebarCollapsed
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [membershipOpen, setMembershipOpen] = useState(false)
  const [wechatOpen, setWechatOpen] = useState(false)
  const [projectQuery, setProjectQuery] = useState('')

  const activeUrl = useMemo(() => {
    if (
      pathname === '/capabilities/business-card' ||
      pathname.startsWith('/capabilities/business-card/')
    ) {
      return '/capabilities/tools'
    }
    return activeNavUrl(pathname, ALL_NAV_URLS)
  }, [pathname])
  const isActive = (url: string) => activeUrl === url
  const visibleSettingsNav = settingsNav.filter(
    (item) => showOperatorReports || item.url !== '/settings/reports',
  )
  const { projects: mergedProjects, totalCount: totalProjectsCount } = useMemo(
    () => mergeSidebarProjects(projects, projectTotalCount, liveProjects),
    [projects, projectTotalCount, liveProjects],
  )
  const showProjectSearch = mergedProjects.length > 6
  const filteredProjects = useMemo(() => {
    const keyword = projectQuery.trim().toLowerCase()
    if (!keyword) return mergedProjects
    return mergedProjects.filter(
      (project) =>
        project.name.toLowerCase().includes(keyword) ||
        (project.customerName?.toLowerCase().includes(keyword) ?? false),
    )
  }, [mergedProjects, projectQuery])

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
        data-slot="sidebar-header"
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
            className="inline-flex size-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <PanelLeft className="size-4" />
          </button>
        ) : (
          <>
            <WorkspaceNavLink
              href="/ai"
              onClick={onNavigate}
              className="flex min-w-0 items-center gap-2 rounded-lg py-0.5 pr-1 transition-opacity hover:opacity-85 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <BrandMark decorative className="size-7 rounded-[9px] shadow-xs" />
              <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                {APP_NAME}
              </span>
              <span className="shrink-0 rounded-full bg-[var(--openui-highlight)] px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground">
                Eevee
              </span>
            </WorkspaceNavLink>
            {forceExpanded ? (
              onClose ? (
                <button
                  type="button"
                  data-slot="sidebar-drawer-close"
                  onClick={onClose}
                  aria-label="关闭侧栏"
                  title="关闭侧栏"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <X className="size-4" />
                </button>
              ) : null
            ) : (
              <button
                type="button"
                data-slot="sidebar-collapse-toggle"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="收起侧栏"
                title="收起侧栏"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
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
            'focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden',
            collapsed
              ? 'mx-auto size-9 justify-center rounded-full p-0'
              : 'h-9 w-full gap-2 rounded-[11px] px-3 text-[13px]',
          )}
        >
          <Plus aria-hidden className="size-4 shrink-0" />
          {collapsed ? null : <span className="truncate">新建项目</span>}
        </WorkspaceNavLink>
      </div>

      {/* 主导航分组 + 全部活跃项目列表 */}
      <nav aria-label="主导航" className="mt-3.5 flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex shrink-0 flex-col gap-3">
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
                  active={isActive(item.url)}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          ))}
        </div>

        {/* 全部活跃项目列表（仅展开态展示，独立滚动，超过 6 个自动出现极简筛选框） */}
        {!collapsed ? (
          <div
            data-slot="sidebar-projects"
            className="flex min-h-0 flex-1 flex-col gap-1.5 border-t border-border/70 pt-2.5"
          >
            <div className="flex shrink-0 items-center justify-between px-2.5">
              <span className="text-xs font-medium text-[var(--openui-text-tertiary)]">项目</span>
              <span
                data-slot="sidebar-projects-count"
                className="rounded-full bg-[var(--openui-sunk-deep)] px-1.5 py-0.5 text-[11px] leading-none font-medium tabular-nums text-muted-foreground"
              >
                {totalProjectsCount}
              </span>
            </div>
            {showProjectSearch ? (
              <div className="relative shrink-0 px-0.5">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  data-slot="sidebar-projects-search"
                  aria-label="筛选项目"
                  placeholder="筛选项目…"
                  value={projectQuery}
                  onChange={(e) => setProjectQuery(e.target.value)}
                  className="h-7 w-full rounded-[9px] border border-border bg-[var(--openui-surface)] pr-6 pl-7 text-xs text-foreground placeholder:text-muted-foreground transition-colors focus:border-border-strong focus:outline-hidden"
                />
                {projectQuery ? (
                  <button
                    type="button"
                    aria-label="清除项目筛选"
                    onClick={() => setProjectQuery('')}
                    className="absolute top-1/2 right-1.5 inline-flex size-4 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </div>
            ) : null}
            <div
              data-slot="sidebar-projects-list"
              className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-0.5 pb-1"
            >
              {filteredProjects.length > 0 ? (
                filteredProjects.map((project) => {
                  const href = `/projects/${project.id}`
                  const active = pathname === href || pathname.startsWith(`${href}/`)
                  return (
                    <WorkspaceNavLink
                      key={project.id}
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex w-full shrink-0 flex-col gap-0.5 rounded-[10px] border px-2.5 py-1.5 text-left transition-colors',
                        'focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden',
                        active
                          ? 'border-border bg-[var(--openui-surface)] text-foreground shadow-2xs'
                          : 'border-transparent text-muted-foreground hover:bg-[var(--openui-highlight)] hover:text-foreground',
                      )}
                    >
                      <span className="truncate text-[13px] leading-snug font-medium">
                        {project.name}
                      </span>
                      <span className="truncate text-[11px] leading-tight tabular-nums text-[var(--openui-text-tertiary)]">
                        {project.pointCount > 0 ? `${project.pointCount} 点位` : '待布点'}
                        {project.customerName ? ` · ${project.customerName}` : ''}
                      </span>
                    </WorkspaceNavLink>
                  )
                })
              ) : (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">
                  {projectQuery.trim() ? '无匹配项目' : '暂无活跃项目'}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </nav>

      {/* 底部：唯一「头像」入口（账户 / 积分 / 设置 / 桌面检查更新统一收口；主题切换归口至顶栏右侧 AppearanceMenu） */}
      <div
        data-slot="sidebar-footer"
        className="mt-auto flex shrink-0 flex-col border-t border-border pt-2.5"
      >
        <DropdownMenu
          placement="above"
          alignment="start"
          menuWidth={256}
          menuMaxHeight={460}
          renderTrigger={(props) => (
            <button
              {...props}
              type="button"
              data-slot="sidebar-account-trigger"
              aria-label={`账户：${user.name}`}
              title={collapsed ? user.name : undefined}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-[10px] text-left transition-colors',
                'hover:bg-[var(--openui-highlight)] focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden',
                collapsed ? 'mx-auto size-9 justify-center p-0' : 'w-full px-1.5 py-1.5',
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
          <DropdownMenuItem
            label="微信联系 · 客服交流"
            icon={QrCode}
            onClick={() => setWechatOpen(true)}
          />
          {desktopBridge ? (
            <DropdownMenuItem
              label="检查更新"
              icon={RefreshCw}
              endContent={
                desktopBridge.version ? (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    v{desktopBridge.version}
                  </span>
                ) : null
              }
              onClick={() => {
                void desktopBridge.checkForUpdates().catch(() => {})
              }}
            />
          ) : null}
          <DropdownMenuDivider />
          <DropdownMenuItem
            label={isLoggingOut ? '退出中' : '退出登录'}
            icon={LogOut}
            isDisabled={isLoggingOut}
            onClick={() => void handleLogout()}
          />
        </DropdownMenu>
      </div>

      <MembershipDialog
        open={membershipOpen}
        onOpenChange={setMembershipOpen}
        credits={ai.credits}
      />
      <WechatContactDialog open={wechatOpen} onOpenChange={setWechatOpen} />
    </aside>
  )
}
