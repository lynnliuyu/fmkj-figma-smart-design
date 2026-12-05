'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  FolderKanban,
  Home,
  IdCard,
  LayoutTemplate,
  Monitor,
  Moon,
  PackageSearch,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Wrench,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from 'cmdk'

import { useWorkspaceChrome } from '@/components/workspace-chrome'
import type { SidebarPlugin } from '@/components/app-sidebar'
import type { AiProjectContext } from '@/components/ai/ai-elements'
import { hasLeaveGuard, runLeaveGuard } from '@/lib/leave-guard'

export type CommandPaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: AiProjectContext[]
  plugins: SidebarPlugin[]
  onOpenMembership?: () => void
}

const ITEM_CLASS =
  'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[13px] text-foreground outline-none select-none data-[selected=true]:bg-accent data-[selected=true]:text-foreground'

const SHORTCUT_CLASS =
  'rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground'

/**
 * 全局命令面板（⌘K / Ctrl+K）。
 * 集中承载跨模块跳转、最近项目直达、AI 副驾开关、侧栏折叠与主题切换，
 * 避免工作台顶栏/侧栏堆砌重复入口。
 */
export function CommandPalette({
  open,
  onOpenChange,
  projects,
  plugins,
  onOpenMembership,
}: CommandPaletteProps) {
  const router = useRouter()
  const { setTheme } = useTheme()
  const { sidebarCollapsed, setSidebarCollapsed, activeRightPanel, toggleRightPanel } =
    useWorkspaceChrome()

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]')) return
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onOpenChange])

  const enabledPlugins = new Set(
    plugins
      .filter((plugin) => plugin.status === 'ready' && plugin.enabled)
      .map((p) => String(p.id)),
  )

  function navigateTo(href: string) {
    onOpenChange(false)
    if (!hasLeaveGuard()) {
      router.push(href)
      return
    }
    void runLeaveGuard().then((confirmed) => {
      if (confirmed) router.push(href)
    })
  }

  function runAction(action: () => void) {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      label="命令面板"
      loop
      overlayClassName="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]"
      contentClassName="fixed top-[16vh] left-1/2 z-50 w-[min(35rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
    >
      <div className="flex items-center gap-2 border-b border-border px-3.5">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <CommandInput
          placeholder="搜索页面、项目或操作…"
          className="h-11 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd className={SHORTCUT_CLASS}>ESC</kbd>
      </div>

      <CommandList className="max-h-[min(24rem,60dvh)] overflow-y-auto p-1.5">
        <CommandEmpty className="py-8 text-center text-xs text-muted-foreground">
          没有匹配的结果
        </CommandEmpty>

        <CommandGroup
          heading="工作区"
          className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          <CommandItem
            value="项目 /projects"
            onSelect={() => navigateTo('/projects')}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <FolderKanban className="size-4 text-muted-foreground" />
              <span>项目</span>
            </span>
          </CommandItem>
          <CommandItem
            value="新建项目 /projects/new create project"
            onSelect={() => navigateTo('/projects/new')}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Plus className="size-4 text-muted-foreground" />
              <span>新建项目</span>
            </span>
          </CommandItem>
          <CommandItem
            value="产品库 /products"
            onSelect={() => navigateTo('/products')}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <PackageSearch className="size-4 text-muted-foreground" />
              <span>产品库</span>
            </span>
          </CommandItem>
          {enabledPlugins.has('proposal') ? (
            <CommandItem
              value="模板中心 /capabilities/templates"
              onSelect={() => navigateTo('/capabilities/templates')}
              className={ITEM_CLASS}
            >
              <span className="flex items-center gap-2.5">
                <LayoutTemplate className="size-4 text-muted-foreground" />
                <span>模板中心</span>
              </span>
            </CommandItem>
          ) : null}
          {enabledPlugins.has('ha-mcp') ? (
            <CommandItem
              value="智能家居 /smart-home ha"
              onSelect={() => navigateTo('/smart-home')}
              className={ITEM_CLASS}
            >
              <span className="flex items-center gap-2.5">
                <Home className="size-4 text-muted-foreground" />
                <span>智能家居</span>
              </span>
            </CommandItem>
          ) : null}
          {enabledPlugins.has('business-card') ? (
            <CommandItem
              value="名片 /capabilities/business-card"
              onSelect={() => navigateTo('/capabilities/business-card')}
              className={ITEM_CLASS}
            >
              <span className="flex items-center gap-2.5">
                <IdCard className="size-4 text-muted-foreground" />
                <span>名片</span>
              </span>
            </CommandItem>
          ) : null}
          <CommandItem
            value="全部工具 /capabilities/tools"
            onSelect={() => navigateTo('/capabilities/tools')}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Wrench className="size-4 text-muted-foreground" />
              <span>全部工具</span>
            </span>
          </CommandItem>
          <CommandItem
            value="设置 /settings"
            onSelect={() => navigateTo('/settings')}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Settings className="size-4 text-muted-foreground" />
              <span>公司与报价设置</span>
            </span>
          </CommandItem>
        </CommandGroup>

        {projects.length > 0 ? (
          <>
            <CommandSeparator className="my-1 h-px bg-border" />
            <CommandGroup
              heading="最近项目"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {projects.slice(0, 8).map((project) => (
                <CommandItem
                  key={project.id}
                  value={`项目 ${project.name} ${project.customerName ?? ''} ${project.platform ?? ''}`}
                  onSelect={() => navigateTo(`/projects/${project.id}`)}
                  className={ITEM_CLASS}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{project.name}</span>
                  </span>
                  {project.customerName ? (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {project.customerName}
                    </span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        <CommandSeparator className="my-1 h-px bg-border" />
        <CommandGroup
          heading="快捷操作"
          className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          <CommandItem
            value="AI 副驾 对话 toggle ai copilot"
            onSelect={() => runAction(() => toggleRightPanel('ai'))}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Sparkles className="size-4 text-muted-foreground" />
              <span>{activeRightPanel === 'ai' ? '收起 AI 副驾' : '打开 AI 副驾'}</span>
            </span>
            <kbd className={SHORTCUT_CLASS}>⌘I</kbd>
          </CommandItem>
          <CommandItem
            value="切换侧栏 折叠 sidebar"
            onSelect={() => runAction(() => setSidebarCollapsed(!sidebarCollapsed))}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <PanelLeft className="size-4 text-muted-foreground" />
              <span>{sidebarCollapsed ? '展开侧栏' : '收起侧栏'}</span>
            </span>
          </CommandItem>
          {onOpenMembership ? (
            <CommandItem
              value="积分与账单 membership"
              onSelect={() => runAction(onOpenMembership)}
              className={ITEM_CLASS}
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="size-4 text-muted-foreground" />
                <span>积分与账单</span>
              </span>
            </CommandItem>
          ) : null}
          <CommandItem
            value="切换浅色主题 light theme"
            onSelect={() => runAction(() => setTheme('light'))}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Sun className="size-4 text-muted-foreground" />
              <span>浅色主题</span>
            </span>
          </CommandItem>
          <CommandItem
            value="切换深色主题 dark theme"
            onSelect={() => runAction(() => setTheme('dark'))}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Moon className="size-4 text-muted-foreground" />
              <span>深色主题</span>
            </span>
          </CommandItem>
          <CommandItem
            value="跟随系统主题 system theme"
            onSelect={() => runAction(() => setTheme('system'))}
            className={ITEM_CLASS}
          >
            <span className="flex items-center gap-2.5">
              <Monitor className="size-4 text-muted-foreground" />
              <span>主题跟随系统</span>
            </span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
