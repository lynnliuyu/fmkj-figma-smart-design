'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  FolderKanban,
  Home,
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
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from 'cmdk'

import { Dialog } from '@astryxdesign/core/Dialog'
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
  'flex cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-[13px] text-foreground outline-none select-none data-[selected=true]:bg-primary/12 data-[selected=true]:text-[#0066CC] dark:data-[selected=true]:text-[#66B0FF]'

const SHORTCUT_CLASS =
  'rounded-md bg-black/[0.07] px-1.5 py-0.5 font-mono text-[11px] text-[#424245] dark:bg-white/[0.14] dark:text-[#E5E5EA]'

/**
 * 全局命令面板（⌘K / Ctrl+K）。
 * 依托原生顶层模态 `<Dialog>` 弹出，在非模态右侧详情抽屉开启时仍可直接呼出、不被遮挡。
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
        const blockingModalOpen = Array.from(
          document.querySelectorAll('dialog[open][aria-modal="true"]'),
        ).some((dialog) => !dialog.classList.contains('command-palette-dialog'))
        if (!open && blockingModalOpen) return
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
    void runLeaveGuard(href).then((confirmed) => {
      if (confirmed) router.push(href)
    })
  }

  function runAction(action: () => void) {
    onOpenChange(false)
    action()
  }

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      width={560}
      maxHeight="75dvh"
      padding={0}
      purpose="info"
      aria-label="命令面板"
      className="command-palette-dialog overflow-hidden rounded-[20px] border border-glass-border text-popover-foreground shadow-2xl"
    >
      {open ? (
        <Command label="命令面板" loop className="flex w-full flex-col overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-border/70 px-4">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <CommandInput
              data-autofocus="true"
              placeholder="搜索页面、项目或操作…"
              className="h-12 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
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
              {enabledPlugins.has('ha-mcp') ? (
                <CommandItem
                  value="HomeAssistant 智能家居 /smart-home ha"
                  onSelect={() => navigateTo('/smart-home')}
                  className={ITEM_CLASS}
                >
                  <span className="flex items-center gap-2.5">
                    <Home className="size-4 text-muted-foreground" />
                    <span>HomeAssistant</span>
                  </span>
                </CommandItem>
              ) : null}
              <CommandItem
                value="实用小工具 全部工具 /capabilities/tools"
                onSelect={() => navigateTo('/capabilities/tools')}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Wrench className="size-4 text-muted-foreground" />
                  <span>实用小工具</span>
                </span>
              </CommandItem>
              <CommandItem
                value="我的安装需求单 装调 /install-orders"
                onSelect={() => navigateTo('/install-orders')}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Wrench className="size-4 text-muted-foreground" />
                  <span>我的安装需求单</span>
                </span>
              </CommandItem>
              <CommandItem
                value="安装接单大厅 /install-hall"
                onSelect={() => navigateTo('/install-hall')}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Wrench className="size-4 text-muted-foreground" />
                  <span>安装接单大厅</span>
                </span>
              </CommandItem>
              <CommandItem
                value="合作服务商入驻 /partners"
                onSelect={() => navigateTo('/partners')}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Wrench className="size-4 text-muted-foreground" />
                  <span>服务商入驻</span>
                </span>
              </CommandItem>
              <CommandItem
                value="方案与报价设置 设置 /settings"
                onSelect={() => navigateTo('/settings')}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Settings className="size-4 text-muted-foreground" />
                  <span>方案与报价设置</span>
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
                value="AI 助手 对话 toggle ai assistant copilot"
                onSelect={() => runAction(() => toggleRightPanel('ai'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Sparkles className="size-4 text-muted-foreground" />
                  <span>{activeRightPanel === 'ai' ? '收起 AI 助手' : '打开 AI 助手'}</span>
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
        </Command>
      ) : null}
    </Dialog>
  )
}
