'use client'

import { useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Activity,
  Crown,
  FolderKanban,
  Home,
  IdCard,
  LayoutTemplate,
  LogOut,
  PackageSearch,
  Settings,
  Wrench,
} from 'lucide-react'

import { Avatar } from '@astryxdesign/core/Avatar'
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu'
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav'
import { BetaBadge } from '@/components/beta-badge'
import { DesktopClientMenu } from '@/components/desktop-client-menu'
import { WorkspaceNavLink } from '@/components/guarded-link'
import { MembershipDialog } from '@/components/workspace-dialogs'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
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
  ...workNav.map((i) => i.url),
  ...toolNav.map((i) => i.url),
  ...settingsNav.map((i) => i.url),
] as const

function NavItem({
  icon: Icon,
  label,
  url,
  active,
  beta = false,
}: {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  label: string
  url: string
  active: boolean
  beta?: boolean
}) {
  return (
    <SideNavItem
      label={label}
      href={url}
      as={WorkspaceNavLink}
      icon={Icon}
      isSelected={active}
      endContent={beta ? <BetaBadge /> : undefined}
    />
  )
}

/** 跳转到设置项：有未保存修改时先走保存守卫再跳（与 GuardedLink 行为一致）。 */
function useGuardedNavigate() {
  const router = useRouter()
  return (href: string) => {
    if (!hasLeaveGuard()) {
      router.push(href)
      return
    }
    void runLeaveGuard().then((ok) => {
      if (ok) router.push(href)
    })
  }
}

export function AppSidebar({
  user,
  brand: _brand,
  plugins,
  ai,
  showOperatorReports = false,
  className,
}: {
  user: SidebarUser
  brand: SidebarBrand
  plugins: SidebarPlugin[]
  ai: { credits: number }
  showOperatorReports?: boolean
  className?: string
}) {
  const pathname = usePathname()
  const navigate = useGuardedNavigate()
  const enabledCapabilities = useMemo(
    () =>
      new Set(plugins.filter((p) => p.status === 'ready' && p.enabled).map((p) => String(p.id))),
    [plugins],
  )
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
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [membershipOpen, setMembershipOpen] = useState(false)

  const activeUrl = useMemo(() => activeNavUrl(pathname, ALL_NAV_URLS), [pathname])
  const isActive = (url: string) => activeUrl === url
  const visibleSettingsNav = settingsNav.filter(
    (item) => showOperatorReports || item.url !== '/settings/reports',
  )
  const inSettings = visibleSettingsNav.some((item) => isActive(item.url))

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await fetch('/auth/logout', { method: 'POST' })
    } finally {
      window.location.assign('/login?switch=1')
    }
  }

  const collapsedProps = {
    'data-collapsed': sidebarCollapsed ? 'true' : 'false',
  } as Record<string, string>

  return (
    <SideNav
      className={cn(sidebarCollapsed && 'is-collapsed', className)}
      {...collapsedProps}
      collapsible={{
        isCollapsed: sidebarCollapsed,
        onCollapsedChange: setSidebarCollapsed,
        hasButton: false,
      }}
      footer={
        <div
          className={cn('flex items-center gap-1 px-1.5 pb-1.5', sidebarCollapsed && 'flex-col')}
        >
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
                  'hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden dark:hover:bg-white/[0.07]',
                  sidebarCollapsed && 'justify-center px-1',
                )}
              >
                <Avatar name={user.name} size={24} className="text-xs font-semibold" />
                {sidebarCollapsed ? null : (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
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
                  'hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden dark:hover:bg-white/[0.07]',
                  'data-active:bg-background data-active:text-foreground data-active:shadow-2xs dark:data-active:bg-white/[0.12]',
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
      }
    >
      {visibleSections.map((section) => (
        <SideNavSection key={section.title} title={section.title}>
          {section.items.map((item) => (
            <NavItem
              key={item.url}
              {...item}
              active={isActive(item.url) && pathname !== '/projects/new'}
            />
          ))}
        </SideNavSection>
      ))}

      <MembershipDialog
        open={membershipOpen}
        onOpenChange={setMembershipOpen}
        credits={ai.credits}
      />
    </SideNav>
  )
}
