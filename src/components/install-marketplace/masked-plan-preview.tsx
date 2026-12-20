'use client'

import {
  INSTALL_CATEGORY_LABELS,
  type InstallCategory,
  type MaskedPointMapSnapshot,
} from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

const CATEGORY_DOT_COLORS: Record<InstallCategory, string> = {
  switches: '#0071E3',
  light_strips: '#F59E0B',
  curtain_tracks: '#10B981',
  cameras: '#EF4444',
  sensors: '#8B5CF6',
  locks: '#0F172A',
  panels: '#06B6D4',
  network: '#14B8A6',
  lighting: '#D97706',
  other: '#64748B',
}

/**
 * 纯几何脱敏 2D 户型与点位示意图（Issue #787）：
 * 仅依据 `maskedPointMapSnapshot` 渲染房间轮廓线与点位分类色点，
 * 绝对不加载任何原始户型图片 URL、底图文件名、业主信息或价格。
 */
export function MaskedPlanPreview({
  snapshot,
  className,
  showLegend = true,
}: {
  snapshot: MaskedPointMapSnapshot | null
  className?: string
  showLegend?: boolean
}) {
  if (!snapshot || snapshot.width <= 0 || snapshot.height <= 0) {
    return (
      <div
        data-slot="masked-plan-empty"
        className={cn(
          'flex min-h-48 items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/25 px-6 py-10 text-center text-xs text-muted-foreground',
          className,
        )}
      >
        暂无可预览的 2D 几何点位快照，设备品类与数量请参考上方需求摘要
      </div>
    )
  }

  const { width, height, areas, points } = snapshot
  const pad = Math.max(width, height) * 0.04
  const vb = `${-pad} ${-pad} ${width + pad * 2} ${height + pad * 2}`

  const presentCategories = Array.from(new Set(points.map((p) => p.category)))
  const dotRadius = Math.max(width, height) * 0.011
  const labelFont = Math.max(width, height) * 0.021
  const strokeW = Math.max(width, height) * 0.0022

  return (
    <div data-slot="masked-plan-preview" className={cn('space-y-2.5', className)}>
      <div className="overflow-hidden rounded-xl bg-white ring-1 ring-border/75 dark:bg-zinc-950/90">
        <svg
          viewBox={vb}
          className="h-auto max-h-[420px] w-full"
          role="img"
          aria-label="脱敏 2D 点位几何分布示意图"
        >
          {/* 外框边界 */}
          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            rx={Math.max(width, height) * 0.008}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.14}
            strokeWidth={strokeW}
            strokeDasharray={`${strokeW * 4} ${strokeW * 3}`}
          />

          {/* 房间几何轮廓与标签 */}
          {areas.map((area) => {
            const cx = area.x + area.width / 2
            const cy = area.y + area.height / 2
            if (area.poly && area.poly.length >= 3) {
              const d = area.poly.map(([px, py]) => `${px},${py}`).join(' ')
              return (
                <g key={area.id}>
                  <polygon
                    points={d}
                    fill="currentColor"
                    fillOpacity={0.04}
                    stroke="currentColor"
                    strokeOpacity={0.28}
                    strokeWidth={strokeW * 1.15}
                  />
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={labelFont}
                    fill="currentColor"
                    fillOpacity={0.55}
                    stroke="#FFFFFF"
                    strokeOpacity={0.9}
                    strokeWidth={strokeW * 2.2}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    className="select-none"
                  >
                    {area.name}
                  </text>
                </g>
              )
            }
            return (
              <g key={area.id}>
                <rect
                  x={area.x}
                  y={area.y}
                  width={area.width}
                  height={area.height}
                  fill="currentColor"
                  fillOpacity={0.04}
                  stroke="currentColor"
                  strokeOpacity={0.28}
                  strokeWidth={strokeW * 1.15}
                />
                <text
                  x={cx}
                  y={cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={labelFont}
                  fill="currentColor"
                  fillOpacity={0.55}
                  stroke="#FFFFFF"
                  strokeOpacity={0.9}
                  strokeWidth={strokeW * 2.2}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  className="select-none"
                >
                  {area.name}
                </text>
              </g>
            )
          })}

          {/* 脱敏点位色点 */}
          {points.map((pt) => {
            const x = pt.rx * width
            const y = pt.ry * height
            const color = CATEGORY_DOT_COLORS[pt.category] ?? CATEGORY_DOT_COLORS.other
            return (
              <g key={pt.id}>
                <circle
                  cx={x}
                  cy={y}
                  r={dotRadius}
                  fill={color}
                  fillOpacity={0.88}
                  stroke="#FFFFFF"
                  strokeWidth={strokeW * 1.1}
                />
                {pt.code ? (
                  <text
                    x={x}
                    y={y - dotRadius * 1.45}
                    textAnchor="middle"
                    fontSize={labelFont * 0.62}
                    fill="currentColor"
                    fillOpacity={0.72}
                    stroke="#FFFFFF"
                    strokeOpacity={0.95}
                    strokeWidth={strokeW * 2.1}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    className="font-mono select-none"
                  >
                    {pt.code}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
      </div>

      {showLegend && presentCategories.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-[11px] text-muted-foreground">
          {presentCategories.map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ backgroundColor: CATEGORY_DOT_COLORS[cat] }}
              />
              <span>{INSTALL_CATEGORY_LABELS[cat]}</span>
            </span>
          ))}
          <span className="ml-auto text-[11px] text-muted-foreground/80">
            已脱敏几何示意 · 不含门牌与原始底图
          </span>
        </div>
      ) : null}
    </div>
  )
}
