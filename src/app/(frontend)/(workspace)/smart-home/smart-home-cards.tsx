'use client'

import { memo, useMemo, useState } from 'react'
import {
  Blinds,
  ChevronDown,
  Droplets,
  Flame,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Minus,
  Plus,
  Power,
  Snowflake,
  Star,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { isHaControlDomain, type HaControlDomain, type HaControlService } from '@/lib/desktop-ha'
import type { EntityRow } from '@/plugins/ha-mcp/overview'
import { cn } from '@/lib/utils'

import {
  brightnessPercent,
  compareEntities,
  CONTROL_GROUPS,
  hvacModeLabel,
  isOfflineState,
  isOnEntity,
  numberAttr,
  percentToBrightnessByte,
  roundTemperature,
  stateLabel,
  stringListAttr,
  type CategoryFilter,
  type ReadingKind,
} from './smart-home-helpers'

const GROUP_LIMIT = 6

function DomainIcon({
  domain,
  state,
  className = 'size-4',
}: {
  domain: HaControlDomain
  state?: string
  className?: string
}) {
  if (domain === 'light') return <Lightbulb className={className} />
  if (domain === 'cover') return <Blinds className={className} />
  if (domain === 'switch') return <Power className={className} />
  if (state === 'cool') return <Snowflake className={className} />
  if (state === 'heat') return <Flame className={className} />
  if (state === 'fan_only' || state === 'auto') return <Wind className={className} />
  return <Thermometer className={className} />
}

/** 置顶常用速控横排：独立于下方分组，一键切换常用实体（严格真实回读，无假乐观更新）。 */
export const PinnedQuickStrip = memo(function PinnedQuickStrip({
  entities,
  attributesById,
  pending,
  onTogglePin,
  onAction,
}: {
  entities: EntityRow[]
  attributesById: ReadonlyMap<string, Record<string, unknown>>
  pending: Record<string, HaControlService>
  onTogglePin: (entityId: string) => void
  onAction: (entity: EntityRow, service: HaControlService, data?: Record<string, unknown>) => void
}) {
  if (entities.length === 0) return null

  return (
    <section data-testid="ha-pinned-section" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Star className="size-3.5 fill-amber-400 text-amber-500" />
          <h2 className="text-sm font-semibold text-foreground">常用速控</h2>
          <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-border">
            {entities.length}
          </span>
        </div>
        <span className="hidden text-xs text-muted-foreground sm:inline">点按磁贴即可直连切换</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {entities.map((entity) => {
          if (!isHaControlDomain(entity.domain)) return null
          const attributes = attributesById.get(entity.entityId) ?? {}
          const busy = Boolean(pending[entity.entityId])
          const offline = isOfflineState(entity.state)
          const active = isOnEntity(entity)
          const pct = entity.domain === 'light' && active ? brightnessPercent(attributes) : null
          const curTemp =
            entity.domain === 'climate' ? numberAttr(attributes, 'current_temperature') : null
          const pos = entity.domain === 'cover' ? numberAttr(attributes, 'current_position') : null

          let subtitle = stateLabel(entity)
          if (pct !== null) subtitle = `开 · ${pct}%`
          else if (entity.domain === 'climate' && curTemp !== null) {
            subtitle = `${stateLabel(entity)} · ${curTemp}°C`
          } else if (entity.domain === 'cover' && pos !== null) {
            subtitle = `${stateLabel(entity)} · ${pos}%`
          }

          const handleQuickToggle = () => {
            if (busy || offline) return
            if (entity.domain === 'climate') {
              onAction(entity, active ? 'turn_off' : 'turn_on')
            } else {
              onAction(entity, active ? 'turn_off' : 'turn_on')
            }
          }

          const surfaceClass = offline
            ? 'bg-card/70 ring-border opacity-75'
            : active && entity.domain === 'light'
              ? 'bg-gradient-to-br from-amber-50/90 via-card to-card ring-amber-400/40 dark:from-amber-400/[0.12] dark:via-card dark:to-card dark:ring-amber-400/25'
              : active && entity.domain === 'climate'
                ? entity.state === 'heat'
                  ? 'bg-gradient-to-br from-orange-50/90 via-card to-card ring-orange-400/35 dark:from-orange-400/[0.12] dark:via-card dark:to-card dark:ring-orange-400/25'
                  : 'bg-gradient-to-br from-sky-50/90 via-card to-card ring-sky-400/35 dark:from-sky-400/[0.12] dark:via-card dark:to-card dark:ring-sky-400/25'
                : active && entity.domain === 'cover'
                  ? 'bg-gradient-to-br from-indigo-50/80 via-card to-card ring-indigo-400/35 dark:from-indigo-400/[0.11] dark:via-card dark:to-card dark:ring-indigo-400/25'
                  : active
                    ? 'bg-gradient-to-br from-emerald-50/85 via-card to-card ring-emerald-400/35 dark:from-emerald-400/[0.11] dark:via-card dark:to-card dark:ring-emerald-400/25'
                    : 'bg-card ring-border hover:ring-border-strong'

          const iconClass = offline
            ? 'bg-muted text-muted-foreground'
            : active && entity.domain === 'light'
              ? 'bg-amber-400/20 text-amber-600 dark:text-amber-300'
              : active && entity.domain === 'climate'
                ? entity.state === 'heat'
                  ? 'bg-orange-400/20 text-orange-600 dark:text-orange-300'
                  : 'bg-sky-400/20 text-sky-600 dark:text-sky-300'
                : active && entity.domain === 'cover'
                  ? 'bg-indigo-400/20 text-indigo-600 dark:text-indigo-300'
                  : active
                    ? 'bg-emerald-500/18 text-emerald-600 dark:text-emerald-300'
                    : 'bg-muted text-muted-foreground'

          return (
            <div
              key={entity.entityId}
              data-testid={`ha-pinned-card-${entity.entityId}`}
              className={cn(
                'flex items-center gap-2 rounded-2xl p-2.5 shadow-2xs ring-1 transition-all',
                surfaceClass,
              )}
            >
              <button
                type="button"
                disabled={busy || offline}
                onClick={handleQuickToggle}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-1 text-left transition-opacity disabled:cursor-not-allowed disabled:opacity-65"
              >
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors',
                    iconClass,
                  )}
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <DomainIcon domain={entity.domain} state={entity.state} className="size-4" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {entity.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {busy ? '同步中…' : subtitle}
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid={`ha-pinned-unpin-${entity.entityId}`}
                aria-label={`从常用速控移除 ${entity.name}`}
                onClick={() => onTogglePin(entity.entityId)}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-amber-500 transition-colors hover:bg-muted"
              >
                <Star className="size-3.5 fill-current" />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
})

/** 按品类极简分段筛选芯片（全部 / 照明 / 空调新风 / 窗帘 / 开关插座），附实时开启计数。 */
export function CategoryFilterBar({
  activeCategory,
  onSelectCategory,
  controlCount,
  onCount,
  grouped,
  domainOnCounts,
}: {
  activeCategory: CategoryFilter
  onSelectCategory: (category: CategoryFilter) => void
  controlCount: number
  onCount: number
  grouped: ReadonlyMap<HaControlDomain, EntityRow[]>
  domainOnCounts: ReadonlyMap<HaControlDomain, number>
}) {
  if (controlCount === 0) return null

  return (
    <div role="tablist" aria-label="设备品类筛选" className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        role="tab"
        aria-selected={activeCategory === 'all'}
        data-testid="ha-filter-all"
        onClick={() => onSelectCategory('all')}
        className={cn(
          'inline-flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all',
          activeCategory === 'all'
            ? 'bg-foreground text-background shadow-2xs'
            : 'bg-subtle/90 text-muted-foreground ring-1 ring-border hover:bg-muted/80 hover:text-foreground',
        )}
      >
        <LayoutGrid className="size-3.5" />
        <span>全部</span>
        <span
          className={cn(
            'rounded-full px-1.5 py-0.5 text-[11px] tabular-nums',
            activeCategory === 'all'
              ? 'bg-background/18 text-background'
              : 'bg-background/80 text-muted-foreground',
          )}
        >
          {onCount}/{controlCount}
        </span>
      </button>

      {CONTROL_GROUPS.map((group) => {
        const total = grouped.get(group.domain)?.length ?? 0
        if (total === 0) return null
        const active = domainOnCounts.get(group.domain) ?? 0
        const isSelected = activeCategory === group.domain
        return (
          <button
            key={group.domain}
            type="button"
            role="tab"
            aria-selected={isSelected}
            data-testid={`ha-filter-${group.domain}`}
            onClick={() => onSelectCategory(group.domain)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all',
              isSelected
                ? 'bg-foreground text-background shadow-2xs'
                : 'bg-subtle/90 text-muted-foreground ring-1 ring-border hover:bg-muted/80 hover:text-foreground',
            )}
          >
            <DomainIcon domain={group.domain} className="size-3.5" />
            <span>{group.shortLabel}</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[11px] tabular-nums',
                isSelected
                  ? 'bg-background/18 text-background'
                  : active > 0
                    ? 'bg-background/90 text-foreground'
                    : 'bg-background/70 text-muted-foreground',
              )}
            >
              {active}/{total}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** 通用卡片右上角星标按钮（保留既有 ha-pin-* 与 aria-label 契约）。 */
function PinStarButton({
  entity,
  isPinned,
  onTogglePin,
}: {
  entity: EntityRow
  isPinned: boolean
  onTogglePin: (entityId: string) => void
}) {
  return (
    <button
      type="button"
      aria-label={isPinned ? `取消置顶 ${entity.name}` : `置顶 ${entity.name}`}
      title={isPinned ? `取消置顶 ${entity.name}` : `置顶 ${entity.name}`}
      data-testid={`ha-pin-${entity.entityId}`}
      onClick={() => onTogglePin(entity.entityId)}
      className={cn(
        'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors',
        isPinned
          ? 'text-amber-500 hover:bg-amber-500/12'
          : 'text-muted-foreground/65 hover:bg-muted hover:text-foreground',
      )}
    >
      <Star className={cn('size-3.5', isPinned && 'fill-current')} />
    </button>
  )
}

/** 实体控制内嵌组件（兼容导出签名；单卡内部使用定制旗舰磁贴排版）。 */
export function EntityControls({
  entity,
  attributes,
  busy,
  error,
  onAction,
}: {
  entity: EntityRow
  attributes: Record<string, unknown>
  busy: boolean
  error?: string
  onAction: (entity: EntityRow, service: HaControlService, data?: Record<string, unknown>) => void
}) {
  if (!isHaControlDomain(entity.domain)) return null

  const testId = (suffix: string) => `ha-control-${entity.entityId}-${suffix}`
  const isOn = entity.state === 'on'

  if (entity.domain === 'light') {
    const pct = isOn ? brightnessPercent(attributes) : null
    const offline = isOfflineState(entity.state)
    return (
      <div className="flex flex-col gap-2.5">
        {isOn && pct !== null ? (
          <div className="flex flex-col gap-2 rounded-xl bg-amber-950/[0.04] px-3 py-2.5 dark:bg-white/[0.04]">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-muted-foreground">亮度</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || pct <= 5}
                  data-testid={testId('brightness-down')}
                  aria-label={`${entity.name} 降低亮度`}
                  onClick={() =>
                    onAction(entity, 'turn_on', {
                      brightness: percentToBrightnessByte(pct - 15),
                    })
                  }
                  className="flex size-6 cursor-pointer items-center justify-center rounded-md bg-card text-foreground ring-1 ring-border transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="size-3" />
                </button>
                <span className="min-w-[2.5rem] text-center font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                  {pct}%
                </span>
                <button
                  type="button"
                  disabled={busy || pct >= 100}
                  data-testid={testId('brightness-up')}
                  aria-label={`${entity.name} 提高亮度`}
                  onClick={() =>
                    onAction(entity, 'turn_on', {
                      brightness: percentToBrightnessByte(pct + 15),
                    })
                  }
                  className="flex size-6 cursor-pointer items-center justify-center rounded-md bg-card text-foreground ring-1 ring-border transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="size-3" />
                </button>
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-950/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-xl bg-subtle/65 px-3 py-2 text-xs text-muted-foreground dark:bg-white/[0.03]">
            <span>
              {offline
                ? '设备离线，请检查供电或网关'
                : isOn
                  ? '已开启 · 开关型照明'
                  : '已关闭 · 点按磁贴开启'}
            </span>
            <span
              className={cn(
                'size-1.5 rounded-full',
                offline ? 'bg-amber-500' : isOn ? 'bg-amber-500' : 'bg-muted-foreground/35',
              )}
            />
          </div>
        )}

        {error ? (
          <span
            role="alert"
            className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-destructive"
          >
            {error}
          </span>
        ) : null}
      </div>
    )
  }

  if (entity.domain === 'switch') {
    return error ? (
      <span
        role="alert"
        className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-destructive"
      >
        {error}
      </span>
    ) : null
  }

  if (entity.domain === 'cover') {
    const position = numberAttr(attributes, 'current_position')
    const baseline = position ?? 0
    const clamped = (next: number) => Math.max(0, Math.min(100, next))

    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5 rounded-xl bg-subtle/80 px-3 py-2.5 dark:bg-white/[0.04]">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">开合进度</span>
            <span className="font-medium text-foreground tabular-nums">
              <span>位置</span> <span>{position === null ? '—' : `${position}%`}</span>
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-indigo-500/80 transition-all duration-300 dark:bg-indigo-400/80"
              style={{ width: `${position ?? 0}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              data-testid={testId('open')}
              onClick={() => onAction(entity, 'turn_on')}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center justify-center rounded-xl px-3 text-xs font-medium ring-1 transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                entity.state === 'open' || entity.state === 'opening'
                  ? 'bg-indigo-500/12 text-indigo-700 ring-indigo-500/30 dark:text-indigo-300'
                  : 'bg-subtle text-foreground ring-border hover:bg-muted',
              )}
            >
              打开
            </button>
            <button
              type="button"
              disabled={busy}
              data-testid={testId('close')}
              onClick={() => onAction(entity, 'turn_off')}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center justify-center rounded-xl px-3 text-xs font-medium ring-1 transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                entity.state === 'closed' || entity.state === 'closing'
                  ? 'bg-foreground/8 text-foreground ring-border-strong'
                  : 'bg-subtle text-foreground ring-border hover:bg-muted',
              )}
            >
              关闭
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy || position === null}
              data-testid={testId('position-down')}
              onClick={() =>
                onAction(entity, 'set_cover_position', { position: clamped(baseline - 10) })
              }
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-xl bg-subtle px-2.5 text-xs font-medium text-foreground ring-1 ring-border tabular-nums transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              −10%
            </button>
            <button
              type="button"
              disabled={busy || position === null}
              data-testid={testId('position-up')}
              onClick={() =>
                onAction(entity, 'set_cover_position', { position: clamped(baseline + 10) })
              }
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-xl bg-subtle px-2.5 text-xs font-medium text-foreground ring-1 ring-border tabular-nums transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              +10%
            </button>
          </div>
        </div>

        {error ? (
          <span
            role="alert"
            className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-destructive"
          >
            {error}
          </span>
        ) : null}
      </div>
    )
  }

  // climate
  const currentTemp = numberAttr(attributes, 'current_temperature')
  const targetTemp = numberAttr(attributes, 'temperature')
  const rawStep = numberAttr(attributes, 'target_temp_step')
  const step = rawStep !== null && rawStep > 0 ? rawStep : 0.5
  const modes = stringListAttr(attributes, 'hvac_modes')

  return (
    <div className="flex flex-col gap-3">
      {/* 室温与设定温度双读数控制台 */}
      <div className="flex items-center justify-between gap-3 rounded-xl bg-subtle/80 px-3.5 py-2.5 dark:bg-white/[0.04]">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-muted-foreground">
            <span>当前温度</span>{' '}
            <span className="sr-only">{currentTemp === null ? '—' : `${currentTemp}°C`}</span>
          </div>
          <div
            aria-hidden="true"
            className="mt-0.5 text-xl font-semibold tracking-tight text-foreground tabular-nums"
          >
            {currentTemp === null ? '—' : `${currentTemp}°C`}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <div className="text-[11px] font-medium text-muted-foreground">
            <span>设定温度</span>{' '}
            <span className="sr-only">{targetTemp === null ? '—' : `${targetTemp}°C`}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || targetTemp === null}
              data-testid={testId('temp-down')}
              aria-label={`${entity.name} 降低温度`}
              onClick={() =>
                targetTemp !== null &&
                onAction(entity, 'set_temperature', {
                  temperature: roundTemperature(targetTemp - step),
                })
              }
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg bg-card text-foreground ring-1 ring-border transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="size-3.5" />
            </button>
            <span
              aria-hidden="true"
              className="min-w-[3.25rem] text-center text-sm font-semibold text-foreground tabular-nums"
            >
              {targetTemp === null ? '—' : `${targetTemp}°C`}
            </span>
            <button
              type="button"
              disabled={busy || targetTemp === null}
              data-testid={testId('temp-up')}
              aria-label={`${entity.name} 升高温度`}
              onClick={() =>
                targetTemp !== null &&
                onAction(entity, 'set_temperature', {
                  temperature: roundTemperature(targetTemp + step),
                })
              }
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg bg-card text-foreground ring-1 ring-border transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 模式切换芯片 */}
      {modes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {modes.map((mode) => {
            const isActiveMode = entity.state === mode
            return (
              <button
                key={mode}
                type="button"
                disabled={busy}
                data-testid={testId(`mode-${mode}`)}
                onClick={() => onAction(entity, 'set_hvac_mode', { hvac_mode: mode })}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center rounded-lg px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                  isActiveMode
                    ? mode === 'heat'
                      ? 'bg-orange-500/16 text-orange-700 ring-1 ring-orange-500/35 dark:text-orange-300'
                      : mode === 'cool'
                        ? 'bg-sky-500/16 text-sky-700 ring-1 ring-sky-500/35 dark:text-sky-300'
                        : mode === 'off'
                          ? 'bg-foreground/10 text-foreground ring-1 ring-border-strong'
                          : 'bg-teal-500/16 text-teal-700 ring-1 ring-teal-500/35 dark:text-teal-300'
                    : 'bg-subtle text-muted-foreground ring-1 ring-border/70 hover:bg-muted hover:text-foreground',
                )}
              >
                {hvacModeLabel(mode)}
              </button>
            )
          })}
        </div>
      ) : null}

      {error ? (
        <span
          role="alert"
          className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-destructive"
        >
          {error}
        </span>
      ) : null}
    </div>
  )
}

/** 单张旗舰级实体控制磁贴（Apple Home × 建筑级中控触感）。 */
function DeviceTile({
  entity,
  attributes,
  isPinned,
  busy,
  error,
  onTogglePin,
  onAction,
}: {
  entity: EntityRow
  attributes: Record<string, unknown>
  isPinned: boolean
  busy: boolean
  error?: string
  onTogglePin: (entityId: string) => void
  onAction: (entity: EntityRow, service: HaControlService, data?: Record<string, unknown>) => void
}) {
  if (!isHaControlDomain(entity.domain)) return null

  const offline = isOfflineState(entity.state)
  const active = isOnEntity(entity)
  const isLightOrSwitch = entity.domain === 'light' || entity.domain === 'switch'
  const isOn = entity.state === 'on'
  const pct = entity.domain === 'light' && isOn ? brightnessPercent(attributes) : null

  const surfaceClass = offline
    ? 'bg-card/75 ring-1 ring-dashed ring-border opacity-75'
    : active && entity.domain === 'light'
      ? 'bg-gradient-to-br from-amber-50/90 via-amber-50/30 to-card ring-1 ring-amber-400/40 shadow-2xs dark:from-amber-400/[0.12] dark:via-amber-500/[0.03] dark:to-card dark:ring-amber-400/25'
      : active && entity.domain === 'climate'
        ? entity.state === 'heat'
          ? 'bg-gradient-to-br from-orange-50/85 via-card to-card ring-1 ring-orange-400/35 shadow-2xs dark:from-orange-400/[0.12] dark:via-card dark:to-card dark:ring-orange-400/25'
          : entity.state === 'cool'
            ? 'bg-gradient-to-br from-sky-50/85 via-card to-card ring-1 ring-sky-400/35 shadow-2xs dark:from-sky-400/[0.12] dark:via-card dark:to-card dark:ring-sky-400/25'
            : 'bg-gradient-to-br from-teal-50/80 via-card to-card ring-1 ring-teal-400/35 shadow-2xs dark:from-teal-400/[0.11] dark:via-card dark:to-card dark:ring-teal-400/25'
        : active && entity.domain === 'cover'
          ? 'bg-gradient-to-br from-indigo-50/75 via-card to-card ring-1 ring-indigo-400/30 shadow-2xs dark:from-indigo-400/[0.10] dark:via-card dark:to-card dark:ring-indigo-400/22'
          : active && entity.domain === 'switch'
            ? 'bg-gradient-to-br from-emerald-50/85 via-card to-card ring-1 ring-emerald-400/35 shadow-2xs dark:from-emerald-400/[0.11] dark:via-card dark:to-card dark:ring-emerald-400/25'
            : 'bg-card ring-1 ring-border shadow-2xs hover:ring-border-strong'

  const medallionClass = offline
    ? 'bg-muted text-muted-foreground'
    : active && entity.domain === 'light'
      ? 'bg-amber-400/22 text-amber-600 shadow-[0_0_18px_-4px_rgba(245,158,11,0.45)] dark:bg-amber-400/20 dark:text-amber-300'
      : active && entity.domain === 'climate'
        ? entity.state === 'heat'
          ? 'bg-orange-400/20 text-orange-600 dark:text-orange-300'
          : entity.state === 'cool'
            ? 'bg-sky-400/20 text-sky-600 dark:text-sky-300'
            : 'bg-teal-400/20 text-teal-600 dark:text-teal-300'
        : active && entity.domain === 'cover'
          ? 'bg-indigo-400/20 text-indigo-600 dark:text-indigo-300'
          : active && entity.domain === 'switch'
            ? 'bg-emerald-500/18 text-emerald-600 dark:text-emerald-300'
            : 'bg-muted/85 text-muted-foreground'

  const handleLightSwitchToggle = () => {
    if (busy) return
    onAction(entity, isOn ? 'turn_off' : 'turn_on')
  }

  const headerContent = (
    <>
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl transition-all duration-200',
          medallionClass,
        )}
      >
        {busy ? (
          <Loader2 className="size-4.5 animate-spin" />
        ) : (
          <DomainIcon domain={entity.domain} state={entity.state} className="size-4.5" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-foreground">{entity.name}</span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          {entity.area ? (
            <>
              <span className="truncate">{entity.area}</span>
              <span aria-hidden="true" className="text-border-strong">
                ·
              </span>
            </>
          ) : null}
          <span
            className={cn(
              'font-medium tabular-nums',
              offline
                ? 'text-warning'
                : active && entity.domain === 'light'
                  ? 'text-amber-700 dark:text-amber-300'
                  : active && entity.domain === 'switch'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : active && entity.domain === 'climate'
                      ? entity.state === 'heat'
                        ? 'text-orange-700 dark:text-orange-300'
                        : 'text-sky-700 dark:text-sky-300'
                      : 'text-muted-foreground',
            )}
          >
            {busy ? '同步中…' : stateLabel(entity)}
          </span>
          {pct !== null ? <span className="tabular-nums">· {pct}%</span> : null}
        </span>
      </span>
    </>
  )

  return (
    <div
      data-testid={`ha-device-${entity.entityId}`}
      className={cn(
        'flex flex-col justify-between gap-3.5 rounded-2xl p-4 transition-all duration-200',
        surfaceClass,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        {isLightOrSwitch ? (
          <button
            type="button"
            disabled={busy}
            data-testid={`ha-tile-hit-${entity.entityId}`}
            onClick={handleLightSwitchToggle}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl text-left transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-70"
          >
            {headerContent}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">{headerContent}</div>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {isLightOrSwitch ? (
            <button
              type="button"
              disabled={busy}
              data-testid={`ha-control-${entity.entityId}-toggle`}
              aria-pressed={isOn}
              aria-label={isOn ? `关闭 ${entity.name}` : `开启 ${entity.name}`}
              onClick={handleLightSwitchToggle}
              className={cn(
                'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                isOn
                  ? entity.domain === 'light'
                    ? 'bg-amber-500 dark:bg-amber-400'
                    : 'bg-emerald-500 dark:bg-emerald-400'
                  : 'bg-muted ring-1 ring-border',
              )}
            >
              <span
                className={cn(
                  'pointer-events-none block size-6 rounded-full bg-white shadow-xs transition-transform duration-200 dark:bg-zinc-950',
                  isOn ? 'translate-x-5' : 'translate-x-0',
                )}
              />
            </button>
          ) : entity.domain === 'climate' ? (
            <button
              type="button"
              disabled={busy}
              data-testid={`ha-control-${entity.entityId}-power`}
              aria-label={active ? `关闭 ${entity.name}` : `开启 ${entity.name}`}
              title={active ? `关闭 ${entity.name}` : `开启 ${entity.name}`}
              onClick={() => onAction(entity, active ? 'turn_off' : 'turn_on')}
              className={cn(
                'flex size-7 cursor-pointer items-center justify-center rounded-lg ring-1 transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                active
                  ? 'bg-foreground text-background ring-foreground'
                  : 'bg-subtle text-muted-foreground ring-border hover:bg-muted hover:text-foreground',
              )}
            >
              <Power className="size-3.5" />
            </button>
          ) : null}

          <PinStarButton entity={entity} isPinned={isPinned} onTogglePin={onTogglePin} />
        </div>
      </div>

      <EntityControls
        entity={entity}
        attributes={attributes}
        busy={busy}
        error={error}
        onAction={onAction}
      />
    </div>
  )
}

/** 一组同类型设备：默认 6 台，置顶的始终显示；支持一键展开全部。 */
export const DeviceGroup = memo(function DeviceGroup({
  domain,
  label,
  entities,
  attributesById,
  pinned,
  pending,
  errors,
  onTogglePin,
  onAction,
}: {
  domain: HaControlDomain
  label: string
  entities: EntityRow[]
  attributesById: ReadonlyMap<string, Record<string, unknown>>
  pinned: ReadonlySet<string>
  pending: Record<string, HaControlService>
  errors: Record<string, string>
  onTogglePin: (entityId: string) => void
  onAction: (entity: EntityRow, service: HaControlService, data?: Record<string, unknown>) => void
}) {
  const [expanded, setExpanded] = useState(false)

  const ordered = useMemo(
    () => [...entities].sort((a, b) => compareEntities(a, b, pinned)),
    [entities, pinned],
  )

  const onCount = useMemo(
    () => entities.reduce((acc, entity) => acc + (isOnEntity(entity) ? 1 : 0), 0),
    [entities],
  )

  const { visible, hidden } = useMemo(() => {
    if (expanded) return { visible: ordered, hidden: 0 }
    let pinnedCount = 0
    for (const entity of ordered) {
      if (pinned.has(entity.entityId)) pinnedCount += 1
      else break
    }
    const cut = Math.max(GROUP_LIMIT, pinnedCount)
    return { visible: ordered.slice(0, cut), hidden: Math.max(0, ordered.length - cut) }
  }, [ordered, pinned, expanded])

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-lg bg-subtle text-muted-foreground ring-1 ring-border">
            <DomainIcon domain={domain} className="size-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-foreground">{label}</h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            开启 {onCount} / {entities.length}
          </span>
        </div>
      </div>

      <div
        className={cn(
          'grid gap-3',
          domain === 'climate'
            ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
            : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3',
        )}
      >
        {visible.map((entity) => (
          <DeviceTile
            key={entity.entityId}
            entity={entity}
            attributes={attributesById.get(entity.entityId) ?? {}}
            isPinned={pinned.has(entity.entityId)}
            busy={Boolean(pending[entity.entityId])}
            error={errors[entity.entityId]}
            onTogglePin={onTogglePin}
            onAction={onAction}
          />
        ))}
      </div>

      {hidden > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronDown className="size-3.5" />}
            label={`显示其余 ${hidden} 个`}
            data-testid={`ha-group-more-${domain}`}
            onClick={() => setExpanded(true)}
          />
        </div>
      ) : null}
    </section>
  )
})

function ReadingKindIcon({ kind }: { kind: ReadingKind }) {
  if (kind === 'temperature') return <Thermometer className="size-3.5" />
  if (kind === 'humidity') return <Droplets className="size-3.5" />
  if (kind === 'pm25') return <Wind className="size-3.5" />
  return <Sun className="size-3.5" />
}

/** 精致横向环境读数微卡：只读（绝不含 button），大字号读数与单位分离排版。 */
export function ReadingCard({
  entity,
  unit,
  kind = 'temperature',
}: {
  entity: EntityRow
  unit: string
  kind?: ReadingKind
}) {
  const iconTone =
    kind === 'temperature'
      ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400'
      : kind === 'humidity'
        ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
        : kind === 'pm25'
          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'

  const offline = isOfflineState(entity.state)

  return (
    <div
      data-testid={`ha-reading-${entity.entityId}`}
      className="flex flex-col justify-between gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 ring-border"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {entity.area ? (
            <div className="truncate text-[11px] font-medium text-muted-foreground/80">
              {entity.area}
            </div>
          ) : null}
          <div className="truncate text-xs font-medium text-muted-foreground">{entity.name}</div>
        </div>
        <span
          className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', iconTone)}
        >
          <ReadingKindIcon kind={kind} />
        </span>
      </div>

      <div className="flex items-baseline gap-1">
        <span
          className={cn(
            'text-2xl font-semibold tracking-tight tabular-nums',
            offline ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {offline ? stateLabel(entity) : entity.state}
        </span>
        {!offline ? (
          <span className="text-xs font-medium text-muted-foreground">{unit}</span>
        ) : null}
      </div>
    </div>
  )
}
