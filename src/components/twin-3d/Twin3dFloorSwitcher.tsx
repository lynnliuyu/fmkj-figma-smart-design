'use client'

import { Layers, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

export type FloorSwitcherItem = {
  sheetId: string
  name: string
  floorTag?: string
  hasShell?: boolean
  pointCount?: number
}

/**
 * 3D 空间楼层切换器（Issue #529 · D4 / #748 无框统一）：
 * - 单层项目（`floors.length <= 1`）返回 `null`，保持零冗余；
 * - 多图纸别墅/复式项目支持工作台无框下划线（frameless）、传统悬浮胶囊（floating）或空态内联（inline）。
 */
export function Twin3dFloorSwitcher({
  floors,
  activeSheetId,
  onSelect,
  variant = 'inline',
  showStatus = false,
  loading = false,
  disabled = false,
  className,
}: {
  floors: readonly FloorSwitcherItem[]
  activeSheetId: string | null
  onSelect: (sheetId: string) => void
  variant?: 'floating' | 'inline' | 'frameless'
  showStatus?: boolean
  loading?: boolean
  disabled?: boolean
  className?: string
}) {
  if (floors.length <= 1) return null

  if (variant === 'frameless') {
    return (
      <nav
        aria-label="3D 楼层切换"
        data-slot="twin3d-floor-switcher"
        data-variant="frameless"
        className={cn('t3d-floors', className)}
      >
        {floors.map((floor) => {
          const active = floor.sheetId === activeSheetId
          const ready = floor.hasShell !== false
          const statusTitle = showStatus
            ? `${floor.name}（${ready ? '已生成 3D' : '待生成 3D'}）`
            : floor.name
          const compactLabel = floor.floorTag || floor.name
          return (
            <button
              key={floor.sheetId}
              type="button"
              title={statusTitle}
              aria-pressed={active}
              disabled={disabled || loading}
              data-slot="twin3d-floor-pill"
              data-floor-sheet-id={floor.sheetId}
              data-floor-ready={ready ? 'true' : 'false'}
              onClick={() => onSelect(floor.sheetId)}
              className="t3d-tab-btn"
            >
              {active && loading ? (
                <Loader2 aria-hidden className="size-3 animate-spin" />
              ) : showStatus && !ready ? (
                <span aria-hidden="true" className="t3d-floor-pending-dot" />
              ) : null}
              <span>{compactLabel}</span>
            </button>
          )
        })}
      </nav>
    )
  }

  const isFloating = variant === 'floating'

  return (
    <div
      role="group"
      aria-label="3D 楼层切换"
      data-slot="twin3d-floor-switcher"
      data-variant={variant}
      className={cn(
        'inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1',
        isFloating
          ? 'border border-white/18 bg-neutral-900/72 text-white shadow-lg backdrop-blur-xl'
          : 'border border-border bg-muted/40 text-foreground',
        className,
      )}
    >
      <span
        className={cn(
          'inline-flex shrink-0 items-center gap-1 pl-2 pr-1 text-[11px] font-medium',
          isFloating ? 'text-white/70' : 'text-muted-foreground',
        )}
      >
        <Layers className="size-3.5" />
        <span className="hidden sm:inline">楼层</span>
      </span>

      {floors.map((floor) => {
        const active = floor.sheetId === activeSheetId
        const ready = floor.hasShell !== false
        const statusTitle = showStatus
          ? `${floor.name}（${ready ? '已生成 3D' : '待生成 3D'}）`
          : floor.name

        return (
          <button
            key={floor.sheetId}
            type="button"
            title={statusTitle}
            aria-pressed={active}
            disabled={disabled || loading}
            data-slot="twin3d-floor-pill"
            data-floor-sheet-id={floor.sheetId}
            data-floor-ready={ready ? 'true' : 'false'}
            onClick={() => onSelect(floor.sheetId)}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-60',
              isFloating
                ? active
                  ? 'bg-white text-neutral-950 shadow-xs'
                  : 'text-white/85 hover:bg-white/12 hover:text-white'
                : active
                  ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
                  : 'text-muted-foreground hover:bg-background/70 hover:text-foreground',
            )}
          >
            {active && loading ? (
              <Loader2 className="size-3 animate-spin" />
            ) : showStatus ? (
              <span
                aria-hidden="true"
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  ready
                    ? 'bg-emerald-500'
                    : isFloating && !active
                      ? 'bg-amber-300/80'
                      : 'bg-amber-500/80',
                )}
              />
            ) : null}
            <span className="max-w-[9rem] truncate">{floor.name}</span>
            {showStatus && !ready ? (
              <span
                className={cn(
                  'text-[10px]',
                  active
                    ? isFloating
                      ? 'text-neutral-600'
                      : 'text-muted-foreground'
                    : isFloating
                      ? 'text-white/55'
                      : 'text-muted-foreground/80',
                )}
              >
                待生成
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
