'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  Box,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers,
  MapPinned,
  ReceiptText,
  Upload,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Panel } from '@/components/panel'
import { PlanFigure } from '@/components/plan-figure'
import type { CategorySlug } from '@/lib/device-types'
import { cn } from '@/lib/utils'

import type { ProjectVisualOverview } from './overview-summary'

const CATEGORY_DOT_CLASS: Record<CategorySlug, string> = {
  switch: 'bg-blue-600 dark:bg-blue-400',
  socket: 'bg-teal-600 dark:bg-teal-400',
  lighting: 'bg-amber-500 dark:bg-amber-400',
  sensor: 'bg-emerald-600 dark:bg-emerald-400',
  lock: 'bg-slate-600 dark:bg-slate-400',
  security: 'bg-red-600 dark:bg-red-400',
  curtain: 'bg-pink-600 dark:bg-pink-400',
  gateway: 'bg-violet-600 dark:bg-violet-400',
  network: 'bg-cyan-600 dark:bg-cyan-400',
  vrf: 'bg-orange-600 dark:bg-orange-400',
  other: 'bg-neutral-500 dark:bg-neutral-400',
}

const DEFAULT_VISIBLE_ROOMS = 6

/**
 * 可视化主画板：
 * - 左侧：户型底图与点位缩略预览（支持多楼层切换 + 无底图空态引导）；
 * - 右侧：房间点位排名进度条 + 设备系统占比构成 + 最近 1–2 份报价摘要快链。
 */
export function OverviewVisualBoard({
  projectId,
  summary,
}: {
  projectId: string
  summary: ProjectVisualOverview
}) {
  const [selectedFloorId, setSelectedFloorId] = useState<string>(summary.floors[0]?.id ?? '')
  const [showAllRooms, setShowAllRooms] = useState(false)

  const activeFloor =
    summary.floors.find((f) => f.id === selectedFloorId) ?? summary.floors[0] ?? null
  const isPortraitSheet = activeFloor ? activeFloor.height > activeFloor.width : false

  const visibleRooms = showAllRooms ? summary.rooms : summary.rooms.slice(0, DEFAULT_VISIBLE_ROOMS)
  const maxRoomPoints = Math.max(1, summary.rooms[0]?.pointCount ?? 1)
  const hasMoreRooms = summary.rooms.length > DEFAULT_VISIBLE_ROOMS

  return (
    <div className="grid gap-5 lg:grid-cols-12" data-slot="overview-visual-board">
      {/* 左侧：户型点位缩略预览 */}
      <div className="min-w-0 lg:col-span-7">
        <Panel
          id="overview-floorplan"
          title="户型点位预览"
          description={
            activeFloor
              ? `${activeFloor.name} · ${activeFloor.areaCount} 个房间 · ${activeFloor.pointCount} 个点位`
              : '上传底图后自动呈现户型与点位布局'
          }
          actions={
            activeFloor ? (
              <div className="flex flex-wrap items-center gap-2">
                {summary.floors.length > 1 ? (
                  <div data-slot="overview-floor-switcher" className="max-w-full overflow-x-auto">
                    <SegmentedControl
                      label="切换楼层"
                      size="sm"
                      value={activeFloor.id}
                      onChange={setSelectedFloorId}
                    >
                      {summary.floors.slice(0, 6).map((floor) => (
                        <SegmentedControlItem
                          key={floor.id}
                          value={floor.id}
                          label={floor.floorTag}
                        />
                      ))}
                    </SegmentedControl>
                  </div>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${projectId}/point-map?sheet=${encodeURIComponent(activeFloor.id)}`}
                  label="打开画布"
                />
              </div>
            ) : null
          }
        >
          {activeFloor && activeFloor.url ? (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-border/70 bg-subtle/50 p-3 dark:bg-subtle/70">
                <div
                  className={cn(
                    'mx-auto overflow-hidden rounded-lg bg-white shadow-2xs ring-1 ring-black/5',
                    isPortraitSheet ? 'max-w-[420px]' : 'w-full',
                  )}
                >
                  <PlanFigure
                    sheetUrl={activeFloor.url}
                    sheetWidth={activeFloor.width}
                    sheetHeight={activeFloor.height}
                    mmPerUnit={activeFloor.mmPerUnit}
                    points={activeFloor.points}
                    areas={activeFloor.areas}
                    mode="symbol"
                    showAreas
                    showCodes={false}
                    dim={0.68}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-muted-foreground">
                  {activeFloor.topSystems.length > 0 ? (
                    activeFloor.topSystems.map((sys) => (
                      <span
                        key={sys.slug}
                        className="inline-flex items-center gap-1.5 tabular-nums"
                      >
                        <span
                          aria-hidden="true"
                          className={cn('size-2 rounded-full', CATEGORY_DOT_CLASS[sys.slug])}
                        />
                        <span className="text-foreground">{sys.name}</span>
                        <span>{sys.count}</span>
                      </span>
                    ))
                  ) : (
                    <span>本层尚未放置智能设备点位</span>
                  )}
                </div>

                {summary.twin3d.enabled ? (
                  <Link
                    href={`/projects/${projectId}/twin-3d`}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                      activeFloor.hasTwin3d
                        ? 'bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/18 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Box className="size-3" />
                    {activeFloor.hasTwin3d ? '本层 3D 已就绪' : '去生成本层 3D'}
                  </Link>
                ) : null}
              </div>
            </div>
          ) : (
            <div
              data-slot="overview-floorplan-empty"
              className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong/80 bg-subtle/40 px-6 py-12 text-center"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <MapPinned className="size-5" />
              </span>
              <p className="mt-4 text-sm font-semibold text-foreground">尚未上传户型底图</p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                支持上传 PNG / JPG / PDF 户型图或导入 CAD
                图纸，完成后这里会实时展示楼层预览与点位分布。
              </p>
              <div className="mt-5">
                <Button
                  variant="primary"
                  size="sm"
                  href={`/projects/${projectId}/point-map`}
                  icon={<Upload />}
                  label="上传户型底图"
                />
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* 右侧：房间分布 + 设备系统占比 + 最近报价快链 */}
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
        <Panel
          id="overview-distribution"
          title="房间与设备分布"
          description={
            summary.pointCount > 0
              ? `共 ${summary.pointCount} 个设备点位 · ${summary.systems.length} 类系统`
              : '完成 2D 布点后自动生成统计结构'
          }
        >
          {/* 房间点位分布 */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Layers className="size-3.5 text-muted-foreground" />
                房间点位分布
              </h4>
              {summary.roomCount > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {summary.roomCount} 个区域
                </span>
              ) : null}
            </div>

            {visibleRooms.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {visibleRooms.map((room) => (
                  <div key={room.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                        <span className="truncate">{room.name}</span>
                        {room.floorTag ? (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                            {room.floorTag}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        <strong className="font-semibold text-foreground">{room.pointCount}</strong>{' '}
                        点{room.sharePercent > 0 ? ` · ${room.sharePercent}%` : ''}
                      </span>
                    </div>
                    <ProgressBar
                      label={`${room.name} 点位数`}
                      isLabelHidden
                      value={room.pointCount}
                      max={maxRoomPoints}
                      variant="accent"
                    />
                  </div>
                ))}

                {summary.unassignedPointCount > 0 ? (
                  <p className="pt-1 text-xs text-muted-foreground tabular-nums">
                    另有 {summary.unassignedPointCount} 个点位尚未划入房间区域
                  </p>
                ) : null}

                {hasMoreRooms ? (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllRooms((v) => !v)}
                      endContent={showAllRooms ? <ChevronUp /> : <ChevronDown />}
                      label={
                        showAllRooms ? '收起部分房间' : `展开全部 ${summary.rooms.length} 个房间`
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2.5 rounded-xl bg-subtle/60 px-3.5 py-3 text-xs text-muted-foreground">
                在点位图框选房间并放置设备后，自动展示各房间点位排名。
              </p>
            )}
          </div>

          {/* 设备系统占比 */}
          <div className="mt-5 border-t border-border/60 pt-5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-foreground">设备系统构成</h4>
              {summary.systems.length > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {summary.systems.length} 类系统
                </span>
              ) : null}
            </div>

            {summary.systems.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {summary.systems.map((sys) => (
                  <div
                    key={sys.slug}
                    className="rounded-xl bg-subtle/65 px-3 py-2.5 ring-1 ring-border/60"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            CATEGORY_DOT_CLASS[sys.slug],
                          )}
                        />
                        <span className="truncate">{sys.name}</span>
                      </span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        <strong className="font-semibold text-foreground">{sys.count}</strong> ·{' '}
                        {sys.sharePercent}%
                      </span>
                    </div>
                    <div className="mt-2">
                      <ProgressBar
                        label={`${sys.name} 占比`}
                        isLabelHidden
                        value={sys.count}
                        max={Math.max(1, summary.pointCount)}
                        variant="neutral"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2.5 rounded-xl bg-subtle/60 px-3.5 py-3 text-xs text-muted-foreground">
                布点后自动按灯具、开关、传感器、窗帘、监控、全屋 WiFi 等系统归类占比。
              </p>
            )}
          </div>
        </Panel>

        {/* 最近报价摘要快链 */}
        <Panel
          id="overview-recent-quotes"
          title="最近报价单"
          flush
          actions={
            summary.quotes.count > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                href={`/projects/${projectId}/quotes`}
                label={`全部报价 (${summary.quotes.count})`}
              />
            ) : null
          }
        >
          {summary.quotes.recent.length > 0 ? (
            <ul className="divide-y divide-border/60">
              {summary.quotes.recent.map((q) => (
                <li key={q.id}>
                  <Link
                    href={`/projects/${projectId}/quotes/${q.id}`}
                    className="group flex items-center justify-between gap-3 px-6 py-3.5 transition-colors hover:bg-subtle/75 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                          {q.title}
                        </span>
                        {q.isFinal && summary.quotes.count > 1 ? (
                          <Badge variant="info" label="定稿" />
                        ) : null}
                        <Badge variant={q.statusVariant} label={q.statusLabel} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                        <span>更新于 {q.updatedLabel || '刚刚'}</span>
                        {q.pendingPriceCount > 0 ? (
                          <span className="font-medium text-warning">
                            含 {q.pendingPriceCount} 项待报价
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-sm font-semibold text-foreground tabular-nums">
                        {q.totalDisplay}
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <ReceiptText className="size-4 shrink-0" />
                尚未生成报价单
              </span>
              <Button
                variant="secondary"
                size="sm"
                href={`/projects/${projectId}/quotes`}
                label="去生成报价"
              />
            </div>
          )}
        </Panel>
      </div>
    </div>
  )
}
