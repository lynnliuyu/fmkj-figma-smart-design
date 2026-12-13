'use client'

import {
  AppWindow,
  Copy,
  Info,
  Link2,
  MoreHorizontal,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu'
import { useToast } from '@astryxdesign/core/Toast'
import { useDesktopBridge } from '@/components/desktop-chrome'
import { cn } from '@/lib/utils'

/**
 * 「桌面客户端菜单」（#296 / LYN-57 / #528 D6）。
 *
 * 去掉 Windows 老式菜单栏后，原来只在「文件 / 帮助」里的动作收进侧边栏左下角的
 * 一个克制的 `···` 菜单：检查更新、服务器设置、复制客户端深链（fanmeng://）、
 * 复制分享链接、新建窗口、清除缓存、关于（含版本号）。
 *
 * 工作台路由在浏览器里会触发 DesktopOnlyGate 死胡同，因此将「在浏览器打开当前页」
 * 替换为「复制客户端深链 (fanmeng://)」与「复制分享链接」。
 * 只在 `window.fanmengDesktop` 通过运行时校验时渲染；纯浏览器网页版没有这个入口。
 */
export function DesktopClientMenu() {
  const bridge = useDesktopBridge()
  const showToast = useToast()
  if (!bridge) return null

  const run = (action: () => Promise<unknown>, successMessage?: string) => () => {
    void action()
      .then(() => {
        if (successMessage) showToast({ body: successMessage })
      })
      .catch(() => {})
  }

  return (
    <DropdownMenu
      placement="above"
      alignment="end"
      menuWidth={252}
      renderTrigger={(props) => (
        <button
          {...props}
          type="button"
          aria-label="桌面客户端菜单"
          title="桌面客户端菜单"
          data-testid="desktop-client-menu"
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground',
            'hover:bg-subtle hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
          )}
        >
          <MoreHorizontal className="size-4" />
        </button>
      )}
    >
      <div className="px-2.5 py-2">
        <p className="text-xs font-medium text-foreground">Eevee 桌面客户端</p>
        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
          {bridge.version ? `v${bridge.version}` : '版本未知'}
        </p>
      </div>
      <DropdownMenuDivider />
      <DropdownMenuItem label="检查更新" icon={RefreshCw} onClick={run(bridge.checkForUpdates)} />
      <DropdownMenuItem label="服务器设置" icon={Server} onClick={run(bridge.openSettings)} />
      <DropdownMenuItem
        label="复制客户端深链 (fanmeng://)"
        icon={Link2}
        onClick={run(
          () => (bridge.copyDeepLink ? bridge.copyDeepLink() : bridge.copyLink()),
          '已复制客户端深链，可在已安装 Eevee 的电脑直接打开',
        )}
      />
      <DropdownMenuItem
        label="复制分享链接"
        icon={Copy}
        onClick={run(bridge.copyLink, '已复制当前页链接')}
      />
      <DropdownMenuItem label="新建窗口" icon={AppWindow} onClick={run(bridge.newWindow)} />
      <DropdownMenuDivider />
      <DropdownMenuItem label="清除缓存" icon={Trash2} onClick={run(bridge.clearCache)} />
      <DropdownMenuItem label="关于 Eevee" icon={Info} onClick={run(bridge.showAbout)} />
    </DropdownMenu>
  )
}
