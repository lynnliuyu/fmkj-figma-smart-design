'use client'

import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { useAstryxTheme } from '@/components/astryx-theme-provider'
import { Panel } from '@/components/panel'
import { Grid } from '@astryxdesign/core/Grid'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import { ASTRYX_SWATCH, ASTRYX_THEMES, DEFAULT_ASTRYX_THEME } from '@/lib/astryx-theme'

const MODES = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
] as const

/**
 * 组件主题的示意小窗：用主题自身的强调色画「主按钮 + 输入框 + 卡片边」，
 * 让各套主题的差别（强调色深浅、按钮形态）一眼可辨。
 * 色值来自各主题 `theme.css` 的 `--color-accent`，不是随手挑的。
 */
function AstryxThemePreview({ swatch }: { swatch: string }) {
  return (
    <span className="flex h-16 flex-col gap-2 overflow-hidden rounded-lg border bg-background p-2">
      <span className="flex items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: swatch }} />
        <span className="h-1.5 w-8 rounded-full bg-muted-foreground/25" />
      </span>
      <span className="h-3 w-full rounded-sm bg-muted-foreground/12" />
      <span className="mt-auto h-4 w-12 rounded-md" style={{ backgroundColor: swatch }} />
    </span>
  )
}

/** 外观：颜色模式 + 主题风格。只保存在当前浏览器。 */
export function AppearanceSettings() {
  const { theme, setTheme } = useTheme()
  const { themeId, setThemeId } = useAstryxTheme()
  // next-themes 在服务端不知道用户选择，挂载后再显示选中项，避免水合不一致
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <Panel id="appearance" title="外观" description="颜色模式与组件风格，仅保存在当前浏览器">
      <div className="flex flex-col gap-6">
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
        </div>

        <div className="flex flex-col gap-2.5">
          <p id="appearance-astryx" className="text-sm font-medium text-foreground">
            组件主题
          </p>
          <p className="text-xs text-muted-foreground">
            切换按钮、输入框与弹窗等工作台组件的几何与色彩风格。
          </p>
          <Grid
            columns={{ minWidth: 180, max: 3 }}
            gap={2}
            role="group"
            aria-labelledby="appearance-astryx"
          >
            {ASTRYX_THEMES.map((t) => (
              <SelectableCard
                key={t.id}
                label={t.label}
                isSelected={themeId === t.id}
                onChange={() => setThemeId(t.id)}
                padding={3}
                className="flex flex-col items-stretch gap-2.5"
              >
                <AstryxThemePreview swatch={ASTRYX_SWATCH[t.id]} />
                <span className="text-sm font-medium">
                  {t.label}
                  {t.id === DEFAULT_ASTRYX_THEME ? (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">默认</span>
                  ) : null}
                </span>
              </SelectableCard>
            ))}
          </Grid>
        </div>
      </div>
    </Panel>
  )
}
