'use client'

import { useEffect, useState } from 'react'
import { Crosshair, EyeOff, RotateCcw, ShieldCheck, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import type { Viewport } from '@/board/core/types'
import type { PointMapAuditFinding } from '@/lib/point-map-audit'
import { cn } from '@/lib/utils'

import type { AuditPulseTarget, PointMapAuditController } from './use-point-map-audit'

type FilterMode = 'all' | 'error' | 'warning' | 'ignored'

/**
 * 2D 画布场景坐标脉冲高亮环：直接复用与 BoardCanvas 相同的 SVG 视口变换，
 * 零内联 style，缩放/平滑平移过程中像素级锁定目标点位。
 */
export function PointMapAuditPulse({
  pulse,
  viewport,
}: {
  pulse: AuditPulseTarget | null
  viewport: Viewport
}) {
  if (!pulse) return null
  const strokeClass = pulse.severity === 'error' ? 'stroke-destructive' : 'stroke-warning'
  const fillClass = pulse.severity === 'error' ? 'fill-destructive/18' : 'fill-warning/18'
  const invScale = 1 / Math.max(0.25, viewport.zoom)
  const rBase = 16 * invScale
  const rPeak = 44 * invScale
  const sw = Math.max(1.5, 2.5 * invScale)

  return (
    <svg
      key={pulse.token}
      data-slot="point-map-audit-pulse"
      data-pulse-severity={pulse.severity}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
    >
      <g transform={`scale(${viewport.zoom}) translate(${viewport.scrollX} ${viewport.scrollY})`}>
        <circle
          cx={pulse.x}
          cy={pulse.y}
          r={rBase}
          strokeWidth={sw}
          className={cn(strokeClass, fillClass)}
        >
          <animate
            attributeName="r"
            values={`${rBase};${rPeak}`}
            dur="1.15s"
            repeatCount="indefinite"
          />
          <animate attributeName="opacity" values="0.9;0" dur="1.15s" repeatCount="indefinite" />
        </circle>
        <circle
          cx={pulse.x}
          cy={pulse.y}
          r={rBase * 0.9}
          strokeWidth={sw}
          fill="none"
          className={strokeClass}
        />
      </g>
    </svg>
  )
}

/**
 * 2D 点位编辑器右侧紧凑避坑体检抽屉（Issue #768）：
 * - 轻浮层停靠在画布右侧，不推挤画布也不打断正常布点；
 * - 点击任意条目平滑缩放聚焦画布并脉冲高亮目标点位，支持单条忽略与恢复。
 */
export function PointMapAuditDrawer({ audit }: { audit?: PointMapAuditController }) {
  const [filter, setFilter] = useState<FilterMode>('all')

  useEffect(() => {
    if (!audit?.open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // G11：存在打开的模态框时优先让模态框消费 Escape，避免抢键
      if (document.querySelector('dialog[open], [role="dialog"]')) return
      audit.setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [audit])

  if (!audit || !audit.open || !audit.visible) return null

  const { active, ignored, errorCount, warningCount } = audit.filtered
  const modeLabel = audit.report.mode === '3d_geometry' ? '3D 几何 + 规范' : '2D 规范体检'

  const list: PointMapAuditFinding[] =
    filter === 'ignored'
      ? ignored
      : filter === 'error'
        ? active.filter((f) => f.severity === 'error')
        : filter === 'warning'
          ? active.filter((f) => f.severity === 'warning')
          : active

  return (
    <aside
      data-slot="point-map-audit-drawer"
      aria-label="点位避坑体检抽屉"
      className="liquid-glass absolute top-3 right-3 bottom-3 z-20 flex w-[min(21.5rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border/80 bg-background/95 text-foreground shadow-xl backdrop-blur-xl"
    >
      <div className="flex items-start justify-between gap-2 border-b border-border/70 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">
              点位避坑体检
            </h2>
            <span
              data-slot="point-map-audit-mode"
              className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              {modeLabel}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {active.length === 0
              ? `已检查 ${audit.report.validPointCount} 个有效点位 · 0 异常`
              : `${errorCount} 项阻塞 · ${warningCount} 项建议 · 点击条目平滑聚焦`}
          </p>
        </div>
        <IconButton
          data-slot="point-map-audit-close"
          variant="ghost"
          size="sm"
          aria-label="关闭避坑体检抽屉"
          label="关闭避坑体检抽屉"
          icon={<X />}
          onClick={() => audit.setOpen(false)}
        />
      </div>

      {active.length > 0 || ignored.length > 0 ? (
        <div className="flex items-center justify-between gap-1.5 border-b border-border/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-1">
            {(
              [
                ['all', `全部 ${active.length}`],
                ['error', `阻塞 ${errorCount}`],
                ['warning', `建议 ${warningCount}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  'cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors',
                  filter === key
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {ignored.length > 0 ? (
            <button
              type="button"
              data-slot="point-map-audit-ignored-tab"
              onClick={() => setFilter(filter === 'ignored' ? 'all' : 'ignored')}
              className={cn(
                'cursor-pointer rounded-full px-2 py-1 text-[11px] tabular-nums transition-colors',
                filter === 'ignored'
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              已忽略 {ignored.length}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {list.length === 0 ? (
          <div
            data-slot="point-map-audit-empty"
            className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-success/12 text-success">
              <ShieldCheck className="size-5" />
            </span>
            <p className="text-sm font-medium text-foreground">
              {filter === 'ignored' ? '暂无已忽略条目' : '体检通过，暂未发现避坑冲突'}
            </p>
            <p className="text-xs text-muted-foreground">
              {ignored.length > 0 && filter !== 'ignored'
                ? `另有 ${ignored.length} 条已手动忽略，可随时查看恢复`
                : '继续调整点位后体检结果会实时自动刷新'}
            </p>
            {ignored.length > 0 && filter !== 'ignored' ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                icon={<RotateCcw className="size-3.5" />}
                label={`恢复全部忽略 (${ignored.length})`}
                onClick={audit.restoreAll}
              />
            ) : null}
          </div>
        ) : (
          list.map((finding) => {
            const isSelected = audit.activeFindingId === finding.id
            const isError = finding.severity === 'error'
            return (
              <div
                key={finding.id}
                data-slot="point-map-audit-item"
                data-finding-id={finding.id}
                data-severity={finding.severity}
                className={cn(
                  'group rounded-xl border p-3 transition-colors',
                  isSelected
                    ? 'border-primary/50 bg-primary/6 ring-1 ring-primary/25'
                    : 'border-border/75 bg-card/80 hover:border-border-strong hover:bg-card',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    data-slot="point-map-audit-focus"
                    onClick={() => audit.focusFinding(finding)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left focus-visible:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        isError ? 'bg-destructive' : 'bg-warning',
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {finding.pointCode ? (
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                            {finding.pointCode}
                          </span>
                        ) : null}
                        {finding.roomName ? (
                          <span className="text-[11px] text-muted-foreground">
                            {finding.roomName}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs font-semibold leading-snug text-foreground">
                        {finding.title}
                      </p>
                    </div>
                  </button>
                  {filter === 'ignored' ? (
                    <button
                      type="button"
                      data-slot="point-map-audit-restore"
                      onClick={() => audit.restoreFinding(finding.id)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <RotateCcw className="size-3" />
                      恢复
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-slot="point-map-audit-ignore"
                      title="忽略此条体检提示"
                      onClick={() => audit.ignoreFinding(finding.id)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <EyeOff className="size-3" />
                      忽略
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => audit.focusFinding(finding)}
                  className="mt-1.5 block w-full cursor-pointer pl-4 text-left focus-visible:outline-none"
                >
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {finding.reason}
                  </p>
                  <p className="mt-1 flex items-start gap-1 text-[11px] font-medium leading-relaxed text-foreground/90">
                    <Crosshair className="mt-0.5 size-3 shrink-0 text-primary" />
                    <span>{finding.suggestion}</span>
                  </p>
                </button>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
