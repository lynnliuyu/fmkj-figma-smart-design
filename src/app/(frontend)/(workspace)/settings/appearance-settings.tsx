'use client'

import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Panel } from '@/components/panel'
import { Grid } from '@astryxdesign/core/Grid'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'

const MODES = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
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
    <Panel
      id="appearance"
      title="外观与界面风格"
      description="选择工作台配色模式，配置仅保存在当前浏览器并同步到桌面端窗口外壳"
    >
      <div className="flex flex-col gap-2.5">
        <p id="appearance-mode" className="text-sm font-medium text-foreground">
          颜色模式
        </p>
        {/* 官方 SelectableCard 的选中态是整卡内描边，没有角落圆点；
            单选互斥由受控 state 保证（点已选项不改变选择）。 */}
        <Grid columns={3} gap={2} role="group" aria-labelledby="appearance-mode">
          {MODES.map(({ value, label, icon: Icon }) => (
            <SelectableCard
              key={value}
              label={label}
              isSelected={mounted && (theme ?? 'system') === value}
              onChange={() => setTheme(value)}
              padding={3}
              className="flex flex-col items-start gap-2"
            >
              <Icon className="size-4 text-muted-foreground" />
              <span className="text-sm">{label}</span>
            </SelectableCard>
          ))}
        </Grid>
        <p className="text-xs text-muted-foreground">
          工作台采用 Linear 极简双主题体系（浅色 / 深色 /
          跟随系统），切换后即时作用于所有工作区页面。
        </p>
      </div>
    </Panel>
  )
}
