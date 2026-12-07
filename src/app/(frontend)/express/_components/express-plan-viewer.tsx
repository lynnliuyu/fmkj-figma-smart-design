'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import { Layers, Maximize2 } from 'lucide-react'

import { deviceLook } from '@/board/packs/smart-home/look'
import { planAreaLabelAt } from '@/components/plan-figure'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { categoryOfType, deviceTypeLabel } from '@/lib/device-types'
import { EXPRESS_SUBSYSTEM_OPTIONS, type ExpressSubsystem } from '@/lib/express-plan'
import type { ExpressFloorplanAreaView, ExpressFloorplanPointView } from '@/lib/express-runner'
import { cn } from '@/lib/utils'

const VW = 1200
const VH = 800
const ICON_SIZE = 34

export function ExpressPlanViewer({
  projectName,
  imageUrl,
  isStandardized,
  areas,
  points,
  countsBySubsystem,
}: {
  projectName: string
  imageUrl: string | null
  isStandardized: boolean
  areas: ExpressFloorplanAreaView[]
  points: ExpressFloorplanPointView[]
  countsBySubsystem: Record<ExpressSubsystem, number>
}) {
  const [activeSubsystem, setActiveSubsystem] = useState<ExpressSubsystem | 'all'>('all')
  const [selectedPoint, setSelectedPoint] = useState<ExpressFloorplanPointView | null>(null)
  const [zoomOpen, setZoomOpen] = useState(false)

  const activeOptions = useMemo(
    () => EXPRESS_SUBSYSTEM_OPTIONS.filter((opt) => (countsBySubsystem[opt.key] ?? 0) > 0),
    [countsBySubsystem],
  )

  const visiblePoints = useMemo(() => {
    if (activeSubsystem === 'all') return points
    return points.filter((p) => p.subsystem === activeSubsystem)
  }, [activeSubsystem, points])

  const renderCanvas = (isLarge: boolean) => (
    <div className="relative aspect-3/2 w-full overflow-hidden rounded-xl bg-white ring-1 ring-border">
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt={`${projectName} 规范平面底图`}
          fill
          loading="eager"
          unoptimized
          className="object-contain opacity-85"
        />
      ) : (
        <div className="grid size-full place-items-center text-sm text-neutral-500">
          暂无底图预览
        </div>
      )}

      <svg
        viewBox={`0 0 ${VW} ${VH}`}
        className="absolute inset-0 size-full"
        role="img"
        aria-label={`${projectName} 2D 智能点位预览，当前显示 ${visiblePoints.length} 个点位`}
      >
        {areas.map((area) => {
          const [lx, ly] = planAreaLabelAt(area)
          return (
            <text
              key={area.id}
              x={lx * VW + 8}
              y={ly * VH + 22}
              fontSize={isLarge ? 16 : 15}
              fontWeight={600}
              className="fill-neutral-700"
              stroke="white"
              strokeWidth={4}
              paintOrder="stroke"
            >
              {area.name}
            </text>
          )
        })}

        {visiblePoints.map((pt) => {
          const src = deviceLook(pt.type).art?.srcSm
          const isSelected = selectedPoint?.id === pt.id
          return (
            <g
              key={pt.id}
              className="cursor-pointer"
              onClick={() => setSelectedPoint((prev) => (prev?.id === pt.id ? null : pt))}
              onPointerEnter={() => setSelectedPoint(pt)}
            >
              {isSelected ? (
                <circle
                  cx={pt.rx * VW}
                  cy={pt.ry * VH}
                  r={ICON_SIZE * 0.72}
                  className="fill-primary/20 stroke-primary"
                  strokeWidth={2}
                />
              ) : null}
              {src ? (
                <image
                  href={src}
                  x={pt.rx * VW - ICON_SIZE / 2}
                  y={pt.ry * VH - ICON_SIZE / 2}
                  width={ICON_SIZE}
                  height={ICON_SIZE}
                />
              ) : (
                <circle
                  cx={pt.rx * VW}
                  cy={pt.ry * VH}
                  r={8}
                  fill={categoryOfType(pt.type)?.color ?? '#0f766e'}
                />
              )}
              <circle cx={pt.rx * VW} cy={pt.ry * VH} r={ICON_SIZE * 0.65} fill="transparent" />
            </g>
          )
        })}
      </svg>

      {selectedPoint ? (
        <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex justify-center sm:justify-start">
          <div className="pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-lg border border-neutral-200 bg-white/95 px-3 py-1.5 text-xs text-neutral-900 shadow-sm backdrop-blur-xs">
            <span className="font-semibold">{deviceTypeLabel(selectedPoint.type)}</span>
            {selectedPoint.room ? (
              <span className="text-neutral-600">· {selectedPoint.room}</span>
            ) : null}
            {selectedPoint.code ? (
              <span className="font-mono text-[11px] text-neutral-500">#{selectedPoint.code}</span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )

  return (
    <div data-slot="express-plan-viewer" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={isStandardized ? 'success' : 'neutral'}
            label={isStandardized ? '已完成底图规范复刻' : '待规范复刻'}
          />
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
            <Layers className="size-3.5" />
            识别 {areas.length} 个空间 · 自动布设 {points.length} 个点位
          </span>
        </div>
        {imageUrl ? (
          <Button
            variant="secondary"
            size="sm"
            icon={<Maximize2 />}
            onClick={() => setZoomOpen(true)}
            label="高清放大"
          />
        ) : null}
      </div>

      {activeOptions.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubsystem('all')}
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition-colors',
              activeSubsystem === 'all'
                ? 'border-primary bg-primary text-primary-foreground font-medium'
                : 'border-border bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            全部 ({points.length})
          </button>
          {activeOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setActiveSubsystem((prev) => (prev === opt.key ? 'all' : opt.key))}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors',
                activeSubsystem === opt.key
                  ? 'border-primary bg-primary text-primary-foreground font-medium'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground',
              )}
            >
              {opt.label} ({countsBySubsystem[opt.key] ?? 0})
            </button>
          ))}
        </div>
      ) : null}

      {renderCanvas(false)}

      <p className="text-xs text-muted-foreground">
        点击或悬停图上设备图标可查看所在房间与设备类型；如需精细拖拽点位，请点击下方「调整点位」前往桌面专业版。
      </p>

      <Dialog
        isOpen={zoomOpen}
        onOpenChange={setZoomOpen}
        width="min(95vw, 1120px)"
        maxHeight="92vh"
      >
        <Layout
          header={
            <DialogHeader
              title={`${projectName} · 2D 规范点位图`}
              subtitle="只读高清视图 · 点击子系统可过滤高亮"
              onOpenChange={setZoomOpen}
              hasDivider
            />
          }
          content={<LayoutContent padding={4}>{renderCanvas(true)}</LayoutContent>}
        />
      </Dialog>
    </div>
  )
}
