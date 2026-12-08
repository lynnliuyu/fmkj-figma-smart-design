import { cn } from '@/lib/utils'

/** 项目的五个交付阶段，与项目内页顶部的「信息 / 点位 / 报价 / 合同 / 归档」一一对应。 */
export const PROJECT_STAGES = ['信息', '点位', '报价', '合同', '归档'] as const

/**
 * 由已有数据推出项目当前所处阶段（0 = 信息 … 4 = 归档）。
 * 只看「做到了哪一步」，不替用户判断是否合理：有合同就是合同阶段，有报价就是报价阶段。
 */
export function projectStageIndex(input: {
  archived: boolean
  hasContract: boolean
  hasQuote: boolean
  pointCount: number
}): number {
  if (input.archived) return 4
  if (input.hasContract) return 3
  if (input.hasQuote) return 2
  if (input.pointCount > 0) return 1
  return 0
}

/**
 * 五段式阶段进度：已到达的段用墨色，未到达的用描边灰。
 * 颜色只表达「到了哪一步」，不引入新的装饰色（「颜色即信息」见 `docs/archive/DESIGN.md`）。
 */
export function StageProgress({ index, className }: { index: number; className?: string }) {
  const label = PROJECT_STAGES[Math.max(0, Math.min(PROJECT_STAGES.length - 1, index))]
  return (
    <div
      className={cn('flex w-28 flex-col gap-1.5', className)}
      role="img"
      aria-label={`当前阶段：${label}（第 ${index + 1} 步，共 ${PROJECT_STAGES.length} 步）`}
    >
      <div className="flex gap-1" aria-hidden>
        {PROJECT_STAGES.map((stage, i) => (
          <span
            key={stage}
            className={cn(
              'h-1 flex-1 rounded-full transition-colors',
              i <= index ? 'bg-foreground' : 'bg-border-strong/70',
            )}
          />
        ))}
      </div>
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
    </div>
  )
}
