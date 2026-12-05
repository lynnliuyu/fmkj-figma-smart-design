'use client'

import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Panel } from '@/components/panel'
import { Grid } from '@astryxdesign/core/Grid'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'

const MODES = [
  { value: 'light', label: '浅色', desc: '高对比日间亮色画布，同步桌面窗口', icon: Sun },
  { value: 'dark', label: '深色', desc: '低眩光线性暗黑画布，专注长时间画图', icon: Moon },
  {
    value: 'system',
    label: '跟随系统',
    desc: '随 macOS / Windows 系统外观自动切换',
    icon: Monitor,
  },
] as const

/**
 * 外观：颜色模式（Linear 极简浅色 / 深色 / 跟随系统）。
 */
export function AppearanceSettings() {
  const { theme, setTheme } = useTheme()
  // next-themes 在服务端不知道用户选择，挂载后再显示选中项，避免水合不一致
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <Panel id="appearance" title="主题外观">
      <Grid columns={3} gap={2} role="group" aria-label="主题外观模式">
        {MODES.map(({ value, label, desc, icon: Icon }) => (
          <SelectableCard
            key={value}
            label={label}
            isSelected={mounted && (theme ?? 'system') === value}
            onChange={() => setTheme(value)}
            padding={3}
            className="flex flex-col items-start gap-1.5"
          >
            <Icon className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">{label}</span>
            <span className="text-xs leading-snug text-muted-foreground">{desc}</span>
          </SelectableCard>
        ))}
      </Grid>
    </Panel>
  )
}
