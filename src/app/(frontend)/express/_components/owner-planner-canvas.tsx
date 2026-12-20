'use client'

import Image from 'next/image'
import { Box, Layers } from 'lucide-react'

import { Card } from '@astryxdesign/core/Card'
import {
  PLANNER_MODULE_COLORS,
  PLANNER_MODULE_LABELS,
  SAMPLE_FLOORPLAN_ROOMS,
  SAMPLE_PLAN_SIZE,
  type PlannerModuleKey,
  type PlannerPoint,
  type PlannerRoom,
} from '@/lib/owner-planner'
import { cn } from '@/lib/utils'

/**
 * 业主 5 步规划台 · Step 3 左栏交互式 2D 点位图（Issue #790）。
 * 切换「无主灯 ↔ 有主灯」及模块开关时实时刷新点位，房间名固定左上角白描边避开中心灯具点。
 */
export function OwnerPlannerCanvas({
  lightingLabel,
  rooms = SAMPLE_FLOORPLAN_ROOMS,
  canvasWidth = SAMPLE_PLAN_SIZE.width,
  canvasHeight = SAMPLE_PLAN_SIZE.height,
  points,
  visiblePoints,
  presentModules,
  countsByModule,
  activeLayer,
  onSelectLayer,
  selectedPoint,
  onSelectPoint,
  previewUrl,
  twin3dCost,
  onGenerate3d,
}: {
  lightingLabel: string
  rooms?: readonly PlannerRoom[]
  canvasWidth?: number
  canvasHeight?: number
  points: PlannerPoint[]
  visiblePoints: PlannerPoint[]
  presentModules: PlannerModuleKey[]
  countsByModule: Record<PlannerModuleKey, number>
  activeLayer: PlannerModuleKey | 'all'
  onSelectLayer: (layer: PlannerModuleKey | 'all') => void
  selectedPoint: PlannerPoint | null
  onSelectPoint: (point: PlannerPoint | null) => void
  previewUrl: string | null
  twin3dCost: number
  onGenerate3d?: () => void
}) {
  return (
    <Card
      padding={0}
      className="space-y-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 xl:col-span-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">
            Step 3 · 免费 2D 点位图（{lightingLabel}）
          </h2>
        </div>
        <span
          data-slot="planner-point-count"
          className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums"
        >
          共 {points.length} 个点位
        </span>
      </div>

      {/* 模块图层筛选 */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onSelectLayer('all')}
          className={cn(
            'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
            activeLayer === 'all'
              ? 'bg-foreground text-background'
              : 'bg-muted/50 text-muted-foreground hover:text-foreground',
          )}
        >
          全部 ({points.length})
        </button>
        {presentModules.map((k) => {
          const active = activeLayer === k
          return (
            <button
              key={k}
              type="button"
              onClick={() => onSelectLayer(k)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                active
                  ? 'bg-foreground text-background'
                  : 'bg-muted/50 text-muted-foreground hover:text-foreground',
              )}
            >
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: PLANNER_MODULE_COLORS[k] }}
              />
              <span>
                {PLANNER_MODULE_LABELS[k]} ({countsByModule[k]})
              </span>
            </button>
          )
        })}
      </div>

      {/* 2D 交互画布 */}
      <div className="relative overflow-hidden rounded-xl bg-white ring-1 ring-border/75">
        {previewUrl ? (
          <Image
            src={previewUrl}
            alt="上传的户型图底图"
            fill
            unoptimized
            className="object-contain opacity-30"
          />
        ) : null}
        <svg
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          className="relative z-10 h-auto w-full"
          role="img"
          aria-label={`2D 智能点位图，共 ${visiblePoints.length} 个点位`}
        >
          {rooms.map((room) => (
            <g key={room.id}>
              <rect
                x={room.x}
                y={room.y}
                width={room.width}
                height={room.height}
                rx={6}
                fill={previewUrl ? 'transparent' : '#F8FAFC'}
                stroke="#CBD5E1"
                strokeWidth={2}
              />
              <text
                x={room.x + 14}
                y={room.y + 26}
                textAnchor="start"
                fontSize={17}
                fontWeight={500}
                fill="#64748B"
                stroke="#FFFFFF"
                strokeWidth={4}
                paintOrder="stroke"
                className="select-none"
              >
                {room.name}
              </text>
            </g>
          ))}

          {visiblePoints.map((pt) => {
            const cx = pt.rx * canvasWidth
            const cy = pt.ry * canvasHeight
            const color = PLANNER_MODULE_COLORS[pt.moduleKey]
            const isSelected = selectedPoint?.id === pt.id
            return (
              <g
                key={pt.id}
                className="cursor-pointer"
                onClick={() => onSelectPoint(selectedPoint?.id === pt.id ? null : pt)}
                onPointerEnter={() => onSelectPoint(pt)}
              >
                {isSelected ? (
                  <circle cx={cx} cy={cy} r={17} fill={color} fillOpacity={0.18} />
                ) : null}
                <circle cx={cx} cy={cy} r={10} fill={color} stroke="#FFFFFF" strokeWidth={2.5} />
                <text
                  x={cx}
                  y={cy - 14}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={600}
                  fill="#1E293B"
                  stroke="#FFFFFF"
                  strokeWidth={3.5}
                  paintOrder="stroke"
                  className="font-mono select-none"
                >
                  {pt.code}
                </text>
              </g>
            )
          })}
        </svg>

        {selectedPoint ? (
          <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-lg bg-white/95 px-3 py-1.5 text-xs text-zinc-900 shadow-sm ring-1 ring-zinc-200 backdrop-blur-xs">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: PLANNER_MODULE_COLORS[selectedPoint.moduleKey] }}
              />
              <span className="font-semibold">{selectedPoint.label}</span>
              <span className="text-zinc-500">· {selectedPoint.roomName}</span>
              <span className="font-mono text-[11px] text-zinc-400">#{selectedPoint.code}</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>点击或悬停任意点位查看房间与设备类型</span>
        {onGenerate3d ? (
          <button
            type="button"
            onClick={onGenerate3d}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <Box className="size-3.5" />
            <span>生成 3D 实景空间（{twin3dCost} 积分 · 首单免费）</span>
          </button>
        ) : null}
      </div>
    </Card>
  )
}
