'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Clock, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

export type AiTaskKind = 'standardize' | 'smart-points' | 'twin-3d'

export type AiTaskStep = {
  readonly label: string
  /** 从第几秒开始进入该阶段（单调递增，第一步为 0） */
  readonly startSec: number
}

export type AiTaskPreset = {
  readonly headline: string
  readonly estimate: string
  readonly slowHint: string
  readonly slowAfterSec: number
  readonly steps: readonly [AiTaskStep, AiTaskStep, AiTaskStep]
}

/**
 * 长耗时 AI 任务的分段进度预设（对齐真实大图实测耗时：
 * 规范复刻 31–49s、AI 布点 55–107s、3D 生成 48–170s）。
 */
export const AI_TASK_PRESETS: Record<AiTaskKind, AiTaskPreset> = {
  standardize: {
    headline: '正在规范复刻为设计院标准白底图，请勿关闭页面',
    estimate: '标准户型约需 30–90 秒，复杂大平层约 1–2 分钟',
    slowHint: '复杂图纸精绘仍在进行中，正在做墙体对齐与高清输出，请勿刷新或关闭页面…',
    slowAfterSec: 75,
    steps: [
      { label: '1/3 识图解析原图墙体与门窗', startSec: 0 },
      { label: '2/3 重绘标准建筑白底与锁墙对齐', startSec: 12 },
      { label: '3/3 写入高清底图并保留原图', startSec: 32 },
    ],
  },
  'smart-points': {
    headline: '正在执行视觉 AI 智能布点，请勿关闭页面',
    estimate: '复杂户型约需 1–2 分钟，异常或超时将自动全额退还积分',
    slowHint: '房间与点位密度较高，正在复核坐标精度并写入画布，请耐心等待…',
    slowAfterSec: 90,
    steps: [
      { label: '1/3 识图解析真实房间与原图标注', startSec: 0 },
      { label: '2/3 匹配智能设备与照明点位', startSec: 18 },
      { label: '3/3 校验坐标并写入 2D 点位图', startSec: 52 },
    ],
  },
  'twin-3d': {
    headline: '正在识别户型并生成 3D，通常需要 1–2 分钟，请勿关闭页面',
    estimate: '大图约需 1–3 分钟，完成后自动进入交互 3D 空间',
    slowHint: '大面积或复杂空间结构建模耗时略长，正在完成精模与点位写入，请勿关闭页面…',
    slowAfterSec: 110,
    steps: [
      { label: '1/3 识图解析墙体与空间', startSec: 0 },
      { label: '2/3 匹配精模与点位', startSec: 22 },
      { label: '3/3 写入交互场景', startSec: 65 },
    ],
  },
}

/** 实时读秒格式化：60 秒以内显示「已耗时 Ns」，满 1 分钟显示「已耗时 M 分 SS 秒」。 */
export function formatElapsedZh(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  if (safe < 60) return `已耗时 ${safe} 秒`
  const mins = Math.floor(safe / 60)
  const rem = safe % 60
  return `已耗时 ${mins} 分 ${String(rem).padStart(2, '0')} 秒`
}

/** 按真实已耗时计算当前所处的 3 段步骤下标（0 / 1 / 2）。 */
export function resolveAiTaskStepIndex(task: AiTaskKind, elapsedSeconds: number): number {
  const { steps } = AI_TASK_PRESETS[task]
  const safe = Math.max(0, elapsedSeconds)
  if (safe >= steps[2].startSec) return 2
  if (safe >= steps[1].startSec) return 1
  return 0
}

export type AiTaskProgressCardProps = {
  task: AiTaskKind
  active: boolean
  dataSlot?: string
  detailNote?: string | null
  className?: string
}

function ActiveAiTaskProgressCard({
  task,
  dataSlot,
  detailNote,
  className,
}: Omit<AiTaskProgressCardProps, 'active'>) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0)

  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    }, 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [task])

  const preset = AI_TASK_PRESETS[task]
  const activeStepIndex = resolveAiTaskStepIndex(task, elapsedSeconds)
  const isSlow = elapsedSeconds >= preset.slowAfterSec

  return (
    <div
      data-slot={dataSlot}
      data-ai-task={task}
      data-step-index={activeStepIndex}
      role="status"
      aria-live="polite"
      className={cn(
        'space-y-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-3 text-xs text-foreground',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
          <p className="font-medium leading-snug">{preset.headline}</p>
        </div>
        <span
          data-slot="ai-task-elapsed"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-background/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-primary"
        >
          <Clock className="size-3" />
          <span>{formatElapsedZh(elapsedSeconds)}</span>
        </span>
      </div>

      <ol data-slot="ai-task-steps" className="space-y-1.5 border-l border-primary/20 pl-3">
        {preset.steps.map((step, index) => {
          const state =
            index < activeStepIndex ? 'done' : index === activeStepIndex ? 'active' : 'pending'
          return (
            <li
              key={step.label}
              data-step-index={index}
              data-step-state={state}
              className={cn(
                'flex items-center gap-1.5 leading-snug transition-colors',
                state === 'active'
                  ? 'font-medium text-foreground'
                  : state === 'done'
                    ? 'text-muted-foreground'
                    : 'text-muted-foreground/75',
              )}
            >
              {state === 'done' ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-success" />
              ) : state === 'active' ? (
                <span
                  aria-hidden="true"
                  className="inline-flex size-3.5 shrink-0 items-center justify-center"
                >
                  <span className="size-2 animate-pulse rounded-full bg-primary" />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex size-3.5 shrink-0 items-center justify-center"
                >
                  <span className="size-1.5 rounded-full bg-muted-foreground/45" />
                </span>
              )}
              <span>{step.label}</span>
              {index < preset.steps.length - 1 ? (
                <span aria-hidden="true" className="text-muted-foreground/45">
                  →
                </span>
              ) : null}
            </li>
          )
        })}
      </ol>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {isSlow ? preset.slowHint : detailNote || preset.estimate}
      </p>
    </div>
  )
}

/**
 * 长耗时 AI 操作通用进度安抚卡：
 * - 真实读秒计时（基于 Date.now() 差值，切后台不漂移，任务结束卸载并自动清理定时器）；
 * - 清晰 3 段步骤状态（已完成 / 进行中 / 待开始），配合大图预计耗时与退款安抚文案。
 */
export function AiTaskProgressCard({ active, ...rest }: AiTaskProgressCardProps) {
  if (!active) return null
  return <ActiveAiTaskProgressCard key={rest.task} {...rest} />
}
