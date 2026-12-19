'use client'

import { ShieldAlert, ShieldCheck } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Tooltip } from '@astryxdesign/core/Tooltip'
import { cn } from '@/lib/utils'

import type { PointMapAuditController } from './use-point-map-audit'

/**
 * 2D 点位编辑器顶栏单枚紧凑避坑体检徽章（Issue #768）：
 * - 画布有效点位为 0 或处于原图对照视图时完全隐藏，零干扰；
 * - 0 问题时以轻灰「体检 ✓」安静呈现，有问题时展示分级数量徽章，点击滑出右侧紧凑体检抽屉。
 */
export function PointMapAuditBadge({ audit }: { audit?: PointMapAuditController }) {
  if (!audit || !audit.visible) return null

  const { errorCount, warningCount } = audit.filtered
  const status = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'clean'
  const totalIssues = errorCount + warningCount

  const label =
    status === 'clean'
      ? '体检 ✓'
      : errorCount > 0 && warningCount > 0
        ? `${errorCount}阻·${warningCount}警`
        : errorCount > 0
          ? `${errorCount} 阻塞`
          : `${warningCount} 建议`

  const tooltip =
    status === 'clean'
      ? `点位避坑体检通过（${audit.report.mode === '3d_geometry' ? '3D 几何 + 规范' : '2D 规范'}）`
      : `点位避坑体检：发现 ${totalIssues} 项提示（${errorCount} 阻塞 / ${warningCount} 建议），点击展开定位`

  return (
    <Tooltip placement="below" focusTrigger="never" content={tooltip}>
      <Button
        type="button"
        data-slot="point-map-audit-badge"
        data-audit-status={status}
        data-audit-errors={String(errorCount)}
        data-audit-warnings={String(warningCount)}
        variant="ghost"
        size="sm"
        aria-expanded={audit.open}
        aria-pressed={audit.open}
        aria-label={tooltip}
        onClick={(e) => {
          e.currentTarget.blur()
          audit.toggleOpen()
        }}
        className={cn(
          'h-8 shrink-0 gap-1 border px-2 text-xs font-medium whitespace-nowrap tabular-nums',
          status === 'clean' &&
            'border-border/80 bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          status === 'warning' &&
            'border-warning/35 bg-warning/10 text-warning-foreground hover:bg-warning/15',
          status === 'error' &&
            'border-destructive/35 bg-destructive/10 text-destructive hover:bg-destructive/15',
          audit.open && 'ring-2 ring-ring/30',
        )}
        icon={
          status === 'clean' ? (
            <ShieldCheck className="size-3.5 text-muted-foreground" />
          ) : (
            <ShieldAlert
              className={cn('size-3.5', status === 'error' ? 'text-destructive' : 'text-warning')}
            />
          )
        }
        label={label}
      />
    </Tooltip>
  )
}
