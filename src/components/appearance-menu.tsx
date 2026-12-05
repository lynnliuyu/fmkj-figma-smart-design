'use client'

import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { IconButton } from '@astryxdesign/core/IconButton'
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu'

const MODES = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
] as const

/**
 * 选中标记。
 *
 * 官方的 `DropdownMenuRadioItem` 自带单选指示器，且没有关掉它的 prop；
 * 我们的色块本身已经在 `icon` 槽里，再叠一个圆点就变成「圆点 + 色块」两个图标。
 * 所以改用官方 `DropdownMenuItem`，选中态放在 `endContent` 的勾选标记上。
 */
function SelectionCheck({ selected }: { selected: boolean }) {
  return selected ? <Check aria-hidden className="size-4 text-foreground" /> : null
}

/**
 * 外观菜单项：只有颜色模式（浅色 / 深色 / 跟随系统）。
 *
 * 2026-12-05（#291）：多套彩色「组件主题」已下线，只保留本地品牌主题，
 * 因此菜单里不再有第二组选项——顶栏保持一套统一外观。
 */
export function AppearanceMenuItems() {
  const { theme, setTheme } = useTheme()
  const mode = theme ?? 'system'

  return (
    <DropdownMenuGroup title="颜色模式">
      {MODES.map(({ value, label, icon: Icon }) => (
        <DropdownMenuItem
          key={value}
          label={label}
          icon={<Icon className="size-4" />}
          endContent={<SelectionCheck selected={mode === value} />}
          onClick={() => setTheme(value)}
        />
      ))}
    </DropdownMenuGroup>
  )
}

/** 顶栏外观按钮 */
export function AppearanceMenu() {
  return (
    <DropdownMenu
      alignment="end"
      menuWidth={176}
      renderTrigger={(props) => (
        <IconButton
          {...props}
          variant="ghost"
          className="text-muted-foreground hover:text-foreground"
          label="外观：颜色模式"
          icon={<Palette />}
          size="sm"
        />
      )}
    >
      <AppearanceMenuItems />
    </DropdownMenu>
  )
}
