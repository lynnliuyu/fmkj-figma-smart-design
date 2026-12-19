'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, EyeOff, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react'

import { auditPointMap, filterAuditFindings } from '@/lib/point-map-audit'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { useAuditIgnoredIds } from '../point-map/use-point-map-audit'

/**
 * 3D「点位」抽屉顶部 1 行安静避坑体检摘要入口（Issue #768）：
 * - 零新增 3D 顶栏按钮，100% 保持无框极简视野；
 * - 平时无异常仅显示 1 行轻灰「体检 ✓」不抢镜；有问题时可展开点击联动聚焦对应 3D 点位，并与 2D 共用忽略记忆。
 */
export function Twin3dPointsAuditSummary({
  projectId,
  payload,
  selectedPointId,
  onSelectPoint,
}: {
  projectId: string
  payload?: EeveeProjectTwinPayload | null
  selectedPointId: string | null
  onSelectPoint: (pointId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const { ignoredIds, ignoreFinding, restoreAll } = useAuditIgnoredIds(projectId)

  const report = useMemo(
    () => (payload ? auditPointMap({ twinPayload: payload }) : null),
    [payload],
  )
  const filtered = useMemo(
    () => (report ? filterAuditFindings(report, ignoredIds) : null),
    [report, ignoredIds],
  )

  if (!report || !filtered || report.validPointCount === 0) return null

  const { active, ignored, errorCount, warningCount } = filtered
  const status = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'clean'

  if (status === 'clean') {
    return (
      <div
        data-slot="twin3d-audit-summary"
        data-audit-status="clean"
        className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-[11px] text-neutral-400"
      >
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 shrink-0 text-emerald-400/80" />
          <span>体检 ✓ · 未发现明显点位冲突</span>
        </span>
        {ignored.length > 0 ? (
          <button
            type="button"
            data-slot="twin3d-audit-restore-all"
            onClick={restoreAll}
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-neutral-400 transition-colors hover:text-white"
          >
            <RotateCcw className="size-3" />
            恢复 {ignored.length}
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-slot="twin3d-audit-summary"
      data-audit-status={status}
      className="border-b border-white/10 bg-white/[0.03]"
    >
      <button
        type="button"
        data-slot="twin3d-audit-summary-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left text-xs transition-colors hover:bg-white/6"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ShieldAlert
            className={cn(
              'size-3.5 shrink-0',
              status === 'error' ? 'text-rose-400' : 'text-amber-300',
            )}
          />
          <span className="font-medium text-neutral-100">避坑体检</span>
          <span className="truncate text-[11px] tabular-nums text-neutral-300">
            {errorCount > 0 ? `${errorCount} 阻塞` : ''}
            {errorCount > 0 && warningCount > 0 ? ' · ' : ''}
            {warningCount > 0 ? `${warningCount} 建议` : ''}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-neutral-400">
          <span>{expanded ? '收起' : '查看'}</span>
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </span>
      </button>

      {expanded ? (
        <div
          data-slot="twin3d-audit-list"
          className="max-h-56 space-y-1.5 overflow-y-auto border-t border-white/8 px-3 py-2"
        >
          {active.map((finding) => {
            const isError = finding.severity === 'error'
            const isActivePoint = Boolean(finding.pointId && selectedPointId === finding.pointId)
            return (
              <div
                key={finding.id}
                data-slot="twin3d-audit-item"
                data-audit-finding-id={finding.id}
                data-audit-point-id={finding.pointId ?? ''}
                data-severity={finding.severity}
                className={cn(
                  'rounded-lg border px-2.5 py-2 text-[11px] transition-colors',
                  isActivePoint
                    ? 'border-sky-400/50 bg-sky-500/15'
                    : 'border-white/10 bg-white/[0.04] hover:bg-white/8',
                )}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    data-slot="twin3d-audit-focus"
                    disabled={!finding.pointId}
                    onClick={() => {
                      if (finding.pointId) onSelectPoint(finding.pointId)
                    }}
                    className={cn(
                      'flex min-w-0 flex-1 items-start gap-1.5 text-left',
                      finding.pointId ? 'cursor-pointer' : 'cursor-default',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1 size-1.5 shrink-0 rounded-full',
                        isError ? 'bg-rose-400' : 'bg-amber-300',
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-white">{finding.title}</span>
                      <span className="mt-0.5 block leading-relaxed text-neutral-400">
                        {finding.suggestion}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    data-slot="twin3d-audit-ignore"
                    aria-label="忽略此条体检提示"
                    title="忽略"
                    onClick={() => ignoreFinding(finding.id)}
                    className="inline-flex shrink-0 cursor-pointer items-center rounded p-1 text-neutral-500 transition-colors hover:bg-white/10 hover:text-neutral-200"
                  >
                    <EyeOff className="size-3" />
                  </button>
                </div>
              </div>
            )
          })}
          {ignored.length > 0 ? (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-slot="twin3d-audit-restore-all"
                onClick={restoreAll}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-neutral-400 transition-colors hover:text-white"
              >
                <RotateCcw className="size-3" />
                恢复已忽略（{ignored.length}）
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
