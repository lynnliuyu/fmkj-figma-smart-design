'use client'

import { memo, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronUp, Home, PanelLeft, RefreshCw, Settings, Star } from 'lucide-react'

import { EmptyState } from '@/components/empty-state'
import { StatTile } from '@/components/stat-tile'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import { TextInput } from '@astryxdesign/core/TextInput'
import {
  isHaControlDomain,
  openDesktopSettings,
  type HaControlDomain,
  type HaControlService,
  type HaStatus,
} from '@/lib/desktop-ha'
import type { EntityRow } from '@/plugins/ha-mcp/overview'

import {
  compareEntities,
  deviceStatus,
  domainOptions,
  formatClock,
  hvacModeLabel,
  isOfflineState,
  numberAttr,
  roundTemperature,
  stateLabel,
  stringListAttr,
} from './smart-home-helpers'

const GROUP_LIMIT = 6
const ROWS_PER_PAGE = 30

export function DesktopRequiredView({ canOpenClient }: { canOpenClient: boolean }) {
  return (
    <EmptyState
      icon={<Home className="size-5" />}
      title="此功能需在桌面客户端使用"
      description="在 Eevee 桌面端中连接局域网 Home Assistant。"
      action={
        canOpenClient ? (
          <Button label="打开客户端" href="fanmeng://open/smart-home" />
        ) : (
          <Button label="下载客户端" as={Link} href="/download" />
        )
      }
    />
  )
}

/** 桌面客户端尚未配置：不伪造数据，直接引导去客户端设置。 */
export function DesktopUnconfiguredView({ status }: { status: HaStatus }) {
  return (
    <EmptyState
      icon={<PanelLeft className="size-5" />}
      title="客户端还没有连接 Home Assistant"
      description={
        status.error ??
        '在客户端设置里填写 Home Assistant 地址和长期访问令牌，保存后这里会显示实时设备。'
      }
      action={
        <Button
          label="去设置"
          variant="secondary"
          icon={<Settings className="size-4" />}
          data-testid="ha-open-settings"
          onClick={() => void openDesktopSettings()}
        />
      }
    />
  )
}

export function LoadingView() {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <EmptyState
      compact
      title="正在连接 Home Assistant…"
      description={
        <span className="flex flex-col gap-1">
          <span>
            正在从桌面客户端获取实时状态。
            {elapsed >= 3 ? `已等待 ${elapsed} 秒` : ''}
          </span>
          <span className="text-xs">令牌填写有误时，Home Assistant 需要约 10 秒才会返回结果。</span>
        </span>
      }
    />
  )
}

/** 错误态：连接条本身显示原因与重试 / 去设置；下方不再重复按钮。 */
export function DesktopErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      <ConnectionBar error={message} onRetry={onRetry} />
      <EmptyState
        icon={<PanelLeft className="size-5" />}
        title="无法读取 Home Assistant 数据"
        description="检查客户端设置中的地址和令牌后重试。"
      />
    </div>
  )
}

/** 连接状态条：连接成功显示地址 / HA 版本 / 最后更新与刷新；失败显示警示色点 + 错误原因 + 重试 / 去设置。 */
export function ConnectionBar({
  status,
  updatedAt,
  error,
  warning,
  refreshing = false,
  onRefresh,
  onRetry,
}: {
  status?: HaStatus
  updatedAt?: number | null
  error?: string
  warning?: string | null
  refreshing?: boolean
  onRefresh?: () => void
  onRetry?: () => void
}) {
  const openSettingsBtn = (
    <Button
      label="设置"
      variant="ghost"
      size="sm"
      icon={<Settings className="size-4" />}
      data-testid="ha-open-settings"
      onClick={() => void openDesktopSettings()}
    />
  )

  if (error !== undefined) {
    return (
      <div className="flex flex-col gap-3 rounded-[var(--radius-container)] border border-border bg-card px-4 py-3 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-warning" />
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">连接失败</div>
            <p className="mt-1 text-xs text-pretty text-warning">{error}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            label="重试"
            variant="secondary"
            size="sm"
            data-testid="ha-retry"
            onClick={onRetry}
          />
          {openSettingsBtn}
        </div>
      </div>
    )
  }

  const baseUrl = status?.baseUrl ?? null
  const version = status?.version ?? null
  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-container)] border border-border bg-card px-4 py-3 shadow-xs">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={
              warning
                ? 'size-2.5 shrink-0 rounded-full bg-warning'
                : 'size-2.5 shrink-0 rounded-full bg-emerald-500'
            }
          />
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-foreground">
              {warning ? '连接异常' : '已连接'}
            </span>
            {baseUrl ? (
              <span className="truncate text-xs text-muted-foreground">{baseUrl}</span>
            ) : null}
            {version ? <Badge variant="neutral" label={`HA ${version}`} /> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {updatedAt ? `最后更新 ${formatClock(updatedAt)}` : '最后更新 —'}
          </span>
          <Button
            label={refreshing ? '刷新中…' : '刷新'}
            variant="ghost"
            size="sm"
            icon={<RefreshCw className="size-4" />}
            isDisabled={refreshing}
            data-testid="ha-refresh"
            onClick={onRefresh}
          />
          {openSettingsBtn}
        </div>
      </div>
      {warning ? <p className="text-xs text-pretty text-warning">刷新失败：{warning}</p> : null}
    </div>
  )
}

/** 汇总条：3 个指标，发丝线分隔（直接接收单次遍历的计数，避免重复扫实体数组）。 */
export function SummaryStrip({
  controlCount,
  onCount,
  offlineCount,
  sensorCount,
}: {
  controlCount: number
  onCount: number
  offlineCount: number
  sensorCount: number
}) {
  return (
    <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-[var(--radius-container)] border bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <div data-testid="ha-stat-controllable">
        <StatTile size="inline" label="可控设备" value={controlCount} hint={`开启 ${onCount}`} />
      </div>
      <div data-testid="ha-stat-offline">
        <StatTile
          size="inline"
          label="离线"
          value={offlineCount}
          tone={offlineCount > 0 ? 'warning' : undefined}
          hint="不可用或未知"
        />
      </div>
      <div data-testid="ha-stat-sensors">
        <StatTile size="inline" label="环境读数" value={sensorCount} hint="温度 · 湿度" />
      </div>
    </div>
  )
}

/** 白名单实体控制区（灯光 / 开关 / 窗帘 / 空调），非白名单一律不渲染按钮。 */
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
  const btn = (
    label: string,
    suffix: string,
    onClick: () => void,
    opts?: { disabled?: boolean; active?: boolean },
  ) => (
    <Button
      key={suffix}
      size="sm"
      variant={opts?.active ? 'secondary' : 'ghost'}
      label={label}
      isDisabled={busy || opts?.disabled}
      data-testid={testId(suffix)}
      onClick={onClick}
    />
  )
  let controls: React.ReactNode = null

  if (entity.domain === 'light' || entity.domain === 'switch') {
    const isOn = entity.state === 'on'
    controls = btn(isOn ? '关闭' : '开启', 'toggle', () =>
      onAction(entity, isOn ? 'turn_off' : 'turn_on'),
    )
  } else if (entity.domain === 'cover') {
    const position = numberAttr(attributes, 'current_position')
    const baseline = position ?? 0
    const clamped = (next: number) => Math.max(0, Math.min(100, next))
    controls = (
      <>
        {btn('打开', 'open', () => onAction(entity, 'turn_on'))}
        {btn('关闭', 'close', () => onAction(entity, 'turn_off'))}
        <span className="px-1 text-xs text-muted-foreground tabular-nums">
          位置 {position === null ? '—' : `${position}%`}
        </span>
        {btn(
          '位置 +10%',
          'position-up',
          () => onAction(entity, 'set_cover_position', { position: clamped(baseline + 10) }),
          { disabled: position === null },
        )}
        {btn(
          '位置 −10%',
          'position-down',
          () => onAction(entity, 'set_cover_position', { position: clamped(baseline - 10) }),
          { disabled: position === null },
        )}
      </>
    )
  } else if (entity.domain === 'climate') {
    const current = numberAttr(attributes, 'temperature')
    const rawStep = numberAttr(attributes, 'target_temp_step')
    const step = rawStep !== null && rawStep > 0 ? rawStep : 0.5
    const modes = stringListAttr(attributes, 'hvac_modes')
    controls = (
      <>
        {btn(
          '温度 −',
          'temp-down',
          () =>
            current !== null &&
            onAction(entity, 'set_temperature', { temperature: roundTemperature(current - step) }),
          { disabled: current === null },
        )}
        <span className="px-1 text-xs text-muted-foreground tabular-nums">
          {current === null ? '—' : `${current}°C`}
        </span>
        {btn(
          '温度 +',
          'temp-up',
          () =>
            current !== null &&
            onAction(entity, 'set_temperature', { temperature: roundTemperature(current + step) }),
          { disabled: current === null },
        )}
        {modes.map((mode) =>
          btn(
            hvacModeLabel(mode),
            `mode-${mode}`,
            () => onAction(entity, 'set_hvac_mode', { hvac_mode: mode }),
            { active: entity.state === mode },
          ),
        )}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">{controls}</div>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  )
}

/** 一组同类型设备：默认 6 台，置顶的始终显示。 */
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

  const { visible, hidden } = useMemo(() => {
    if (expanded) return { visible: ordered, hidden: 0 }
    // compareEntities 已将所有置顶设备排到最前，因此直接按 max(GROUP_LIMIT, 置顶数) 切片即可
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
      <h3 className="text-sm font-semibold text-foreground">
        {label}{' '}
        <span className="font-normal text-muted-foreground tabular-nums">({entities.length})</span>
      </h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((entity) => {
          const attributes = attributesById.get(entity.entityId) ?? {}
          const isPinned = pinned.has(entity.entityId)
          return (
            <div
              key={entity.entityId}
              data-testid={`ha-device-${entity.entityId}`}
              className="flex flex-col gap-3 rounded-[var(--radius-container)] border border-border bg-card px-4 py-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-foreground">{entity.name}</div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {deviceStatus(entity, attributes)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  label={isPinned ? `取消置顶 ${entity.name}` : `置顶 ${entity.name}`}
                  icon={
                    <Star className={isPinned ? 'size-4 fill-current text-warning' : 'size-4'} />
                  }
                  data-testid={`ha-pin-${entity.entityId}`}
                  onClick={() => onTogglePin(entity.entityId)}
                />
              </div>
              <EntityControls
                entity={entity}
                attributes={attributes}
                busy={Boolean(pending[entity.entityId])}
                error={errors[entity.entityId]}
                onAction={onAction}
              />
            </div>
          )
        })}
      </div>
      {hidden > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            label={`显示其余 ${hidden} 个`}
            data-testid={`ha-group-more-${domain}`}
            onClick={() => setExpanded(true)}
          />
        </div>
      ) : null}
    </section>
  )
})

/** 环境读数卡：只读，不吃控制按钮。 */
export function ReadingCard({ entity, unit }: { entity: EntityRow; unit: string }) {
  return (
    <div
      data-testid={`ha-reading-${entity.entityId}`}
      className="rounded-[var(--radius-container)] border border-border bg-card px-4 py-3 shadow-xs"
    >
      <div className="truncate text-xs text-muted-foreground">{entity.name}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
          {entity.state}
        </span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </div>
    </div>
  )
}

/** 「需要处理」清单：只看不可用 / 未知，最多 20 条。 */
export const AttentionList = memo(function AttentionList({ entities }: { entities: EntityRow[] }) {
  if (entities.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-foreground">
        需要处理{' '}
        <span className="font-normal text-muted-foreground tabular-nums">({entities.length})</span>
      </h2>
      <div className="overflow-hidden rounded-[var(--radius-container)] border bg-card">
        {entities.slice(0, 20).map((entity, index) => (
          <div
            key={entity.entityId}
            data-testid={`ha-attention-${entity.entityId}`}
            className={
              index === 0
                ? 'flex items-center justify-between gap-3 px-4 py-2.5'
                : 'flex items-center justify-between gap-3 border-t border-border px-4 py-2.5'
            }
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-foreground">{entity.name}</div>
              <div className="truncate text-xs text-muted-foreground">{entity.entityId}</div>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-xs">
              <Badge variant="neutral" label={entity.domain} />
              <span className="text-warning">{stateLabel(entity)}</span>
            </div>
          </div>
        ))}
      </div>
      {entities.length > 20 ? (
        <p className="text-xs text-muted-foreground">还有 {entities.length - 20} 个未列出。</p>
      ) : null}
    </section>
  )
})

/** 全部设备：默认折叠（折叠态跳过域统计与搜索过滤，避免大实体集无谓遍历）；展开后搜索 + 类型筛选 + 分页。 */
export const AllDevicesPanel = memo(function AllDevicesPanel({
  entities,
}: {
  entities: EntityRow[]
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [domain, setDomain] = useState('all')
  const [visibleCount, setVisibleCount] = useState(ROWS_PER_PAGE)

  const domains = useMemo(() => (open ? domainOptions(entities) : []), [entities, open])

  const rows = useMemo(() => {
    if (!open) return []
    const q = query.trim().toLowerCase()
    return entities.filter((entity) => {
      if (domain !== 'all' && entity.domain !== domain) return false
      if (!q) return true
      return entity.name.toLowerCase().includes(q) || entity.entityId.toLowerCase().includes(q)
    })
  }, [entities, open, query, domain])

  const visible = rows.slice(0, visibleCount)
  const remaining = rows.length - visible.length

  return (
    <section className="flex flex-col gap-3">
      <div>
        <Button
          variant="ghost"
          size="sm"
          label={`全部设备（${entities.length}）`}
          icon={open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          data-testid="ha-all-devices-toggle"
          onClick={() => setOpen((value) => !value)}
        />
      </div>

      {open ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <TextInput
              label="搜索全部设备"
              isLabelHidden
              value={query}
              onChange={(value) => {
                setQuery(value)
                setVisibleCount(ROWS_PER_PAGE)
              }}
              placeholder="搜索设备名称 / ID"
              hasClear
              width="100%"
              controlClassName="w-full sm:max-w-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant={domain === 'all' ? 'secondary' : 'ghost'}
                size="sm"
                label="全部类型"
                onClick={() => {
                  setDomain('all')
                  setVisibleCount(ROWS_PER_PAGE)
                }}
              />
              {domains.map((item) => (
                <Button
                  key={item}
                  variant={domain === item ? 'secondary' : 'ghost'}
                  size="sm"
                  label={item}
                  onClick={() => {
                    setDomain(item)
                    setVisibleCount(ROWS_PER_PAGE)
                  }}
                />
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <EmptyState
              compact
              title={entities.length === 0 ? '暂无可显示的设备' : '没有匹配的设备'}
              description={
                entities.length === 0
                  ? '现场 Home Assistant 还没读到任何实体。'
                  : '换个关键词试试。'
              }
            />
          ) : (
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="pl-4 sm:pl-6">名称 / ID</TableHeaderCell>
                  <TableHeaderCell className="hidden sm:table-cell">类型</TableHeaderCell>
                  <TableHeaderCell className="pr-6 text-right">状态</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((entity) => (
                  <TableRow key={entity.entityId} data-testid={`ha-row-${entity.entityId}`}>
                    <TableCell className="max-w-0 py-3 pl-4 sm:pl-6">
                      <div className="truncate text-sm font-medium text-foreground">
                        {entity.name}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {entity.entityId}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge variant="neutral" className="rounded-md" label={entity.domain} />
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <span
                        className={
                          isOfflineState(entity.state)
                            ? 'text-sm text-muted-foreground'
                            : 'text-sm text-foreground'
                        }
                      >
                        {stateLabel(entity)}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {remaining > 0 ? (
            <div>
              <Button
                variant="ghost"
                size="sm"
                label={`显示更多（剩余 ${remaining}）`}
                data-testid="ha-rows-more"
                onClick={() => setVisibleCount((value) => value + ROWS_PER_PAGE)}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  )
})
