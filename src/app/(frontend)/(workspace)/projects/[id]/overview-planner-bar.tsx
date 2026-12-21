'use client'

import { Check, Loader2 } from 'lucide-react'

import {
  PLANNER_MODULE_COLORS,
  PLANNER_MODULE_LABELS,
  type LightingMode,
  type PlannerModuleKey,
} from '@/lib/owner-planner'
import { cn } from '@/lib/utils'

/**
 * 项目详情页 2D 舞台顶部极简「类别勾选 / 取消勾选」工具条（Issue #799）：
 * - 取消勾选时绝不物理删除点位坐标或已换商品，仅隐藏 2D 点位/外引线并同步写回草稿报价单；
 * - 「照明灯光」旁附极轻 `无主灯 / 有主灯` 切换。
 */
export function OverviewCategoryFilterBar({
  presentCategories,
  enabledCategories,
  countsByCategory,
  lightingMode,
  saving,
  readOnly,
  onToggleCategory,
  onSwitchLighting,
}: {
  presentCategories: readonly PlannerModuleKey[]
  enabledCategories: readonly PlannerModuleKey[]
  countsByCategory: Record<PlannerModuleKey, number>
  lightingMode: LightingMode
  saving: boolean
  readOnly: boolean
  onToggleCategory: (key: PlannerModuleKey) => void
  onSwitchLighting?: (next: LightingMode) => void
}) {
  if (presentCategories.length === 0) return null
  const enabledSet = new Set(enabledCategories)

  return (
    <div
      data-slot="overview-category-filter-bar"
      className="flex flex-wrap items-center gap-2 border-b border-border/50 bg-subtle/20 px-5 py-2.5 sm:px-6"
    >
      <div className="flex max-w-full flex-wrap items-center gap-1.5">
        {presentCategories.map((key) => {
          const checked = enabledSet.has(key)
          const count = countsByCategory[key] ?? 0
          return (
            <div key={key} className="inline-flex items-center gap-1">
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                data-slot={`overview-cat-toggle-${key}`}
                disabled={readOnly || saving}
                onClick={() => onToggleCategory(key)}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60',
                  checked
                    ? 'bg-foreground text-background shadow-2xs'
                    : 'bg-background text-muted-foreground ring-1 ring-border/75 hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex size-3.5 shrink-0 items-center justify-center rounded-[4px]"
                  style={{
                    backgroundColor: checked ? PLANNER_MODULE_COLORS[key] : 'transparent',
                    border: checked ? 'none' : '1px solid currentColor',
                  }}
                >
                  {checked ? <Check className="size-2.5 text-white" strokeWidth={3} /> : null}
                </span>
                <span>{PLANNER_MODULE_LABELS[key]}</span>
                <span className="text-[10px] tabular-nums opacity-70">{count}</span>
              </button>

              {key === 'lighting' && checked && onSwitchLighting && !readOnly ? (
                <div
                  data-slot="overview-lighting-mode-toggle"
                  className="inline-flex h-7 items-center rounded-full bg-background p-0.5 text-[11px] ring-1 ring-border/70"
                >
                  {(
                    [
                      ['no_main_light', '无主灯'],
                      ['main_light', '有主灯'],
                    ] as const
                  ).map(([val, label]) => {
                    const active = lightingMode === val
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={saving}
                        aria-pressed={active}
                        onClick={() => {
                          if (!active) onSwitchLighting(val)
                        }}
                        className={cn(
                          'h-6 cursor-pointer rounded-full px-2 font-medium transition-colors',
                          active
                            ? 'bg-muted text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {saving ? (
        <span
          data-slot="overview-category-saving"
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground"
        >
          <Loader2 className="size-3 animate-spin" />
          <span>同步报价中…</span>
        </span>
      ) : null}
    </div>
  )
}
