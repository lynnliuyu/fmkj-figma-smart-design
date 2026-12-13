'use client'

import Link from 'next/link'
import { ArrowRight, Check, Compass } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Heading } from '@astryxdesign/core/Text'
import { cn } from '@/lib/utils'

import type { ProjectVisualOverview } from './overview-summary'

/**
 * 全流程 5 步可视化进度条 + 下一步行动建议：
 * ① 上传底图 → ② 2D 布点 → ③ 生成报价 → ④ 3D 空间 → ⑤ 合同与分享。
 */
export function OverviewWorkflowBar({ summary }: { summary: ProjectVisualOverview }) {
  const { steps, completedCount, totalCount, nextAction } = summary.workflow
  const allDone = completedCount === totalCount

  return (
    <section aria-labelledby="overview-workflow-title" data-slot="overview-workflow-bar">
      <Card
        padding={0}
        className="overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-xs ring-1 ring-border"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border/60 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <Heading
              level={3}
              id="overview-workflow-title"
              className="text-[15px] font-semibold tracking-[-0.01em]"
            >
              全流程进度
            </Heading>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              已完成 {completedCount} / {totalCount} 步
            </span>
          </div>
          <div className="w-full sm:w-44">
            <ProgressBar
              label="项目全流程进度"
              isLabelHidden
              value={completedCount}
              max={Math.max(1, totalCount)}
              variant={allDone ? 'success' : 'accent'}
            />
          </div>
        </div>

        <div className="px-6 py-4">
          <ol
            aria-label="项目阶段步骤"
            className={cn(
              'grid gap-2.5',
              totalCount === 4
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
            )}
          >
            {steps.map((step) => {
              const isDone = step.state === 'done'
              const isCurrent = step.state === 'current'
              return (
                <li key={step.key} className="min-w-0">
                  <Link
                    href={step.href}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={cn(
                      'group flex h-full items-start gap-3 rounded-xl px-3.5 py-3 transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                      isCurrent
                        ? 'bg-primary/[0.06] ring-1 ring-primary/35 hover:bg-primary/[0.09]'
                        : isDone
                          ? 'bg-subtle/60 ring-1 ring-border/70 hover:bg-subtle hover:ring-border-strong'
                          : 'bg-background ring-1 ring-border/60 hover:bg-subtle/50 hover:ring-border-strong',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors',
                        isDone
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : isCurrent
                            ? 'bg-primary text-primary-foreground shadow-2xs'
                            : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {isDone ? <Check className="size-3.5 stroke-[2.5]" /> : step.index}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1.5">
                        <span
                          className={cn(
                            'truncate text-sm font-medium',
                            isCurrent
                              ? 'text-primary'
                              : isDone
                                ? 'text-foreground'
                                : 'text-fg-secondary',
                          )}
                        >
                          {step.title}
                        </span>
                        {isCurrent ? (
                          <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            当前
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">
                        {step.detail}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-subtle/75 px-4 py-3 ring-1 ring-border/60">
            <div className="flex min-w-0 items-center gap-2.5 text-sm">
              <Compass className="size-4 shrink-0 text-primary" />
              <p className="min-w-0 text-fg-secondary">
                <span className="font-medium text-foreground">下一步建议：</span>
                {nextAction.headline}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              href={nextAction.href}
              endContent={<ArrowRight />}
              label={nextAction.ctaLabel}
            />
          </div>
        </div>
      </Card>
    </section>
  )
}
