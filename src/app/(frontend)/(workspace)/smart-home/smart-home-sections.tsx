'use client'

import { memo, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Layers } from 'lucide-react'

import { EmptyState } from '@/components/empty-state'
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
import type { EntityRow } from '@/plugins/ha-mcp/overview'
import { cn } from '@/lib/utils'

import {
  domainLabel,
  domainOptions,
  isOfflineState,
  isOnEntity,
  stateLabel,
} from './smart-home-helpers'

export {
  CategoryFilterBar,
  DeviceGroup,
  EntityControls,
  PinnedQuickStrip,
  ReadingCard,
} from './smart-home-cards'
export {
  ConnectionBar,
  DesktopErrorView,
  DesktopRequiredView,
  DesktopUnconfiguredView,
  LoadingView,
  SummaryStrip,
} from './smart-home-hero'

const ROWS_PER_PAGE = 30

/** 「需要处理」异常折叠条：只看不可用 / 未知，默认展开（可收起），最多显示 20 条。 */
export const AttentionList = memo(function AttentionList({ entities }: { entities: EntityRow[] }) {
  const [collapsed, setCollapsed] = useState(false)

  if (entities.length === 0) return null

  return (
    <section
      id="ha-attention-section"
      className="overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-amber-500/30 dark:ring-amber-400/25"
    >
      <button
        type="button"
        data-testid="ha-toggle-attention"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((value) => !value)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 bg-amber-500/[0.06] px-4 py-3 text-left transition-colors hover:bg-amber-500/[0.1] dark:bg-amber-400/[0.06]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="size-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">
              需要处理{' '}
              <span className="font-normal text-warning tabular-nums">({entities.length})</span>
            </h2>
            <p className="text-xs text-muted-foreground">离线、不可用或状态未知的实体</p>
          </div>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground">
          {collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </span>
      </button>

      {!collapsed ? (
        <div className="border-t border-border">
          {entities.slice(0, 20).map((entity, index) => (
            <div
              key={entity.entityId}
              data-testid={`ha-attention-${entity.entityId}`}
              className={cn(
                'flex items-center justify-between gap-3 px-4 py-2.5',
                index > 0 && 'border-t border-border/80',
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {entity.name}
                  </span>
                  {entity.area ? (
                    <span className="hidden rounded-md bg-subtle px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline-block">
                      {entity.area}
                    </span>
                  ) : null}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {entity.entityId}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5 text-xs">
                <Badge variant="neutral" label={entity.domain} />
                <span className="rounded-full bg-amber-500/12 px-2 py-0.5 font-medium text-warning">
                  {stateLabel(entity)}
                </span>
              </div>
            </div>
          ))}
          {entities.length > 20 ? (
            <p className="border-t border-border/80 px-4 py-2.5 text-xs text-muted-foreground">
              还有 {entities.length - 20} 个未列出。
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
})

/** 全部设备高密度搜索表：默认折叠（折叠态跳过域统计与搜索过滤，避免大实体集无谓遍历）；展开后搜索 + 类型筛选 + 分页。 */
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
      return (
        entity.name.toLowerCase().includes(q) ||
        entity.entityId.toLowerCase().includes(q) ||
        (entity.area ? entity.area.toLowerCase().includes(q) : false)
      )
    })
  }, [entities, open, query, domain])

  const visible = rows.slice(0, visibleCount)
  const remaining = rows.length - visible.length

  return (
    <section className="overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-subtle text-muted-foreground ring-1 ring-border">
            <Layers className="size-3.5" />
          </span>
          <div className="text-sm font-semibold text-foreground">全部实体索引</div>
        </div>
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
        <div className="flex flex-col gap-3 border-t border-border p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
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
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDomain('all')
                  setVisibleCount(ROWS_PER_PAGE)
                }}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-xs font-medium transition-colors',
                  domain === 'all'
                    ? 'bg-foreground text-background'
                    : 'bg-subtle text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground',
                )}
              >
                全部类型
              </button>
              {domains.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setDomain(item)
                    setVisibleCount(ROWS_PER_PAGE)
                  }}
                  className={cn(
                    'inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-xs font-medium transition-colors',
                    domain === item
                      ? 'bg-foreground text-background'
                      : 'bg-subtle text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground',
                  )}
                >
                  {domainLabel(item)}
                </button>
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
            <div className="overflow-x-auto rounded-xl ring-1 ring-border">
              <Table hasHover>
                <TableHeader>
                  <TableRow isHeaderRow>
                    <TableHeaderCell className="pl-4 sm:pl-5">名称 / ID</TableHeaderCell>
                    <TableHeaderCell className="hidden md:table-cell">房间</TableHeaderCell>
                    <TableHeaderCell className="hidden sm:table-cell">类型</TableHeaderCell>
                    <TableHeaderCell className="pr-5 text-right">状态</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((entity) => {
                    const offline = isOfflineState(entity.state)
                    const active = isOnEntity(entity)
                    return (
                      <TableRow key={entity.entityId} data-testid={`ha-row-${entity.entityId}`}>
                        <TableCell className="max-w-0 py-2.5 pl-4 sm:pl-5">
                          <div className="truncate text-sm font-medium text-foreground">
                            {entity.name}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                            {entity.entityId}
                          </div>
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                          {entity.area ?? '—'}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <Badge variant="neutral" className="rounded-md" label={entity.domain} />
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <span className="inline-flex items-center justify-end gap-1.5 text-sm">
                            <span
                              className={cn(
                                'size-1.5 rounded-full',
                                offline
                                  ? 'bg-amber-500'
                                  : active
                                    ? 'bg-emerald-500'
                                    : 'bg-muted-foreground/40',
                              )}
                            />
                            <span
                              className={cn(
                                'tabular-nums',
                                offline
                                  ? 'text-warning'
                                  : active
                                    ? 'font-medium text-foreground'
                                    : 'text-muted-foreground',
                              )}
                            >
                              {stateLabel(entity)}
                            </span>
                          </span>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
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
        </div>
      ) : null}
    </section>
  )
})
