'use client'

import * as React from 'react'
import { MousePointer2, RotateCw } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  WIRING_SYSTEM_META,
  type ComputedWiringLayout,
  type WallSide,
  type WiringScene,
} from '@/lib/wiring-planner'

import type { WiringLayerVisibility, WiringToolMode } from './wiring-canvas'

export const PLACEMENT_TOOLS: readonly {
  mode: WiringToolMode
  label: string
  dotColor?: string
  hint: string
}[] = [
  { mode: 'select', label: '选择 / 拖动', hint: '点选回路或拖动底盒与走廊拐点' },
  {
    mode: 'add-strong',
    label: '强电红盒',
    dotColor: '#DC2626',
    hint: '点击平面添加强电底盒并自动布红管（按 R 切换朝向）',
  },
  {
    mode: 'add-weak',
    label: '弱电蓝盒',
    dotColor: '#2563EB',
    hint: '点击平面添加弱电网口并自动布蓝管（按 R 切换朝向）',
  },
  { mode: 'add-water', label: '给水点', dotColor: '#0284C7', hint: '点击平面添加冷热水点位' },
  {
    mode: 'place-strong-panel',
    label: '定位强电箱',
    dotColor: '#DC2626',
    hint: '点击平面重设强电箱位置',
  },
  {
    mode: 'place-weak-panel',
    label: '定位弱电箱',
    dotColor: '#2563EB',
    hint: '点击平面重设弱电箱位置',
  },
]

const WALL_SIDE_LABEL: Record<WallSide, string> = {
  top: '贴上墙',
  bottom: '贴下墙',
  left: '贴左墙',
  right: '贴右墙',
  center: '居中',
}

export function WiringSidebar({
  scene,
  layout,
  layers,
  toolMode,
  placementSide,
  selectedConduitId,
  referenceWidthMeters,
  onToolModeChange,
  onRotatePlacementSide,
  onWidthMetersChange,
  onOpacityChange,
  onRoomRowClick,
}: {
  scene: WiringScene
  layout: ComputedWiringLayout
  layers: WiringLayerVisibility
  toolMode: WiringToolMode
  placementSide: WallSide
  selectedConduitId: string | null
  referenceWidthMeters: number
  onToolModeChange: (mode: WiringToolMode) => void
  onRotatePlacementSide: () => void
  onWidthMetersChange: (raw: string) => void
  onOpacityChange: (val: number) => void
  onRoomRowClick: (circuitIds: string[]) => void
}) {
  const est = layout.estimate
  const isBoxPlacement = toolMode === 'add-strong' || toolMode === 'add-weak'

  return (
    <aside
      aria-label="水电工程量估算与控制面板"
      className="flex min-w-0 flex-col gap-3.5 print:mt-4 print:grid print:grid-cols-2 print:gap-4"
    >
      {/* 卡片 1：实时工程量清单 */}
      <section
        data-slot="wiring-estimate-card"
        className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">实时工程量估算</h2>
          {est.savedMetersVsOther > 0 ? (
            <span
              data-slot="wiring-savings-pill"
              className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400"
            >
              较横平竖直省 {est.savedMetersVsOther.toFixed(1)}m（-{est.savedPercentVsOther}%）
            </span>
          ) : est.savedMetersVsOther < 0 ? (
            <span
              data-slot="wiring-savings-pill"
              className="rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-amber-700 dark:text-amber-400"
            >
              较活线大弯多 {Math.abs(est.savedMetersVsOther).toFixed(1)}m
            </span>
          ) : null}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="size-2 rounded-full bg-[#DC2626]" />
              强电 PVC 管
            </div>
            <div
              data-slot="metric-strong-meters"
              className="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground"
            >
              {est.strongPipeMeters.toFixed(1)}
              <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
            </div>
          </div>

          <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="size-2 rounded-full bg-[#2563EB]" />
              弱电 PVC 管
            </div>
            <div
              data-slot="metric-weak-meters"
              className="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground"
            >
              {est.weakPipeMeters.toFixed(1)}
              <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
            </div>
          </div>

          <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
            <div className="text-[11px] text-muted-foreground">预估穿线总长</div>
            <div
              data-slot="metric-wire-meters"
              className="mt-1 font-mono text-lg font-semibold tracking-tight tabular-nums text-foreground"
            >
              {Math.round(est.strongWireMeters + est.weakWireMeters)}
              <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">强电×3芯 · 弱电×1.08</div>
          </div>

          <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
            <div className="text-[11px] text-muted-foreground">强 / 弱底盒</div>
            <div
              data-slot="metric-box-count"
              className="mt-1 font-mono text-lg font-semibold tracking-tight tabular-nums text-foreground"
            >
              {est.strongBoxCount}
              <span className="mx-1 text-xs font-normal text-muted-foreground">/</span>
              {est.weakBoxCount}
              <span className="ml-0.5 text-xs font-normal text-muted-foreground">个</span>
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              共 {est.circuitCount} 条独立回路
            </div>
          </div>
        </div>

        {layers.water && est.waterPointCount > 0 ? (
          <div className="mt-2.5 flex items-center justify-between rounded-lg bg-[#0284C7]/8 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 text-foreground">
              <span className="size-2 rounded-full bg-[#0284C7]" />
              给水冷热管（PPR-25）
            </span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {est.waterPipeMeters.toFixed(1)} m · {est.waterPointCount} 点
            </span>
          </div>
        ) : null}
      </section>

      {/* 卡片 2：布点工具与底图校准 */}
      <section
        data-slot="wiring-tools-card"
        className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border print:hidden"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">布点工具</h2>
          <span className="text-[11px] text-muted-foreground">
            {toolMode === 'select' ? '拖拽编辑中' : '点击画布精确落点'}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {PLACEMENT_TOOLS.map((t) => {
            const active = toolMode === t.mode
            return (
              <button
                key={t.mode}
                type="button"
                title={t.hint}
                aria-pressed={active}
                onClick={() => onToolModeChange(t.mode)}
                className={cn(
                  'flex h-8.5 items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-foreground text-background shadow-2xs'
                    : 'bg-muted/60 text-foreground hover:bg-muted',
                )}
              >
                {t.dotColor ? (
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full ring-1 ring-white/60"
                    style={{ backgroundColor: t.dotColor }}
                  />
                ) : (
                  <MousePointer2 className="size-3.5 shrink-0" />
                )}
                <span className="truncate">{t.label}</span>
              </button>
            )
          })}
        </div>

        {isBoxPlacement ? (
          <div className="mt-2.5 flex items-center justify-between rounded-lg bg-muted/45 px-2.5 py-1.5 text-[11px]">
            <span className="text-muted-foreground">
              新底盒朝向：
              <strong className="text-foreground">{WALL_SIDE_LABEL[placementSide]}</strong>
            </span>
            <button
              type="button"
              onClick={onRotatePlacementSide}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-background"
            >
              <RotateCw className="size-3" />
              旋转 (R)
            </button>
          </div>
        ) : null}

        {/* 比例尺与底图透明度 */}
        <div className="mt-3.5 space-y-2.5 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="wiring-ref-width" className="text-xs text-muted-foreground">
              参考总宽（米）
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="wiring-ref-width"
                type="number"
                min={3}
                max={50}
                step={0.5}
                value={referenceWidthMeters}
                onChange={(e) => onWidthMetersChange(e.target.value)}
                className="h-7 w-20 rounded-md border border-input bg-background px-2 text-right font-mono text-xs tabular-nums text-foreground focus-visible:outline-none"
              />
              <span className="text-[11px] text-muted-foreground">m</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="wiring-bg-opacity" className="text-muted-foreground">
                底图透明度
              </label>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {Math.round(scene.backgroundOpacity * 100)}%
              </span>
            </div>
            <input
              id="wiring-bg-opacity"
              type="range"
              min={25}
              max={100}
              step={5}
              value={Math.round(scene.backgroundOpacity * 100)}
              onChange={(e) => onOpacityChange(Number(e.target.value) / 100)}
              className="h-1.5 w-full cursor-pointer accent-foreground"
            />
          </div>
        </div>
      </section>

      {/* 卡片 3：按空间分组明细（点击联动高亮对应回路） */}
      <section
        data-slot="wiring-room-breakdown"
        className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">按空间明细</h2>
          <span className="text-[11px] text-muted-foreground">点击空间高亮回路</span>
        </div>

        <div className="mt-2.5 max-h-[260px] divide-y divide-border/50 overflow-y-auto pr-1">
          {est.byRoom.map((row) => {
            const isHighlighted =
              selectedConduitId !== null && row.circuitIds.includes(selectedConduitId)
            return (
              <button
                key={row.room}
                type="button"
                onClick={() => onRoomRowClick(row.circuitIds)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left transition-colors',
                  isHighlighted ? 'bg-muted text-foreground' : 'text-foreground hover:bg-muted/50',
                )}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">{row.room}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                    {row.strongBoxes > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-full bg-[#DC2626]" />
                        {row.strongBoxes}盒
                      </span>
                    ) : null}
                    {row.weakBoxes > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 rounded-full bg-[#2563EB]" />
                        {row.weakBoxes}盒
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                  {row.strongMeters > 0 ? (
                    <div className="text-[#DC2626] dark:text-red-400">
                      {row.strongMeters.toFixed(1)}m
                    </div>
                  ) : null}
                  {row.weakMeters > 0 ? (
                    <div className="text-[#2563EB] dark:text-blue-400">
                      {row.weakMeters.toFixed(1)}m
                    </div>
                  ) : null}
                </div>
              </button>
            )
          })}
        </div>
      </section>
    </aside>
  )
}
