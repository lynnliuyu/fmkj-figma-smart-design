import { EmptyState as AstryxEmptyState } from '@astryxdesign/core/EmptyState'
import { VStack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'

import { cn } from '@/lib/utils'

/**
 * 统一的空状态：图标 + 标题 + 一句说明 + 可选操作，外面套一圈虚线框。
 *
 * 排版交给官方 `EmptyState`（标题 / 说明 / 操作区的字号、间距、居中全部来自设计系统）。
 * 官方只收字符串的 title / description；调用点里有少数传了富文本（带加粗的计数等），
 * 那几处走下面的回退分支，视觉保持一致。
 *
 * 用法：
 *   <EmptyState title="还没有项目" description="创建第一个项目开始设计" action={<Button>新建</Button>} />
 *   <EmptyState compact title="暂无记录" />   // 表格/卡片内的紧凑空状态
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  compact = false,
  className,
}: {
  /** 主文案，例如「还没有项目」 */
  title: React.ReactNode
  /** 补充说明，例如「请尝试其他关键词」 */
  description?: React.ReactNode
  /** 可选操作区（按钮/链接） */
  action?: React.ReactNode
  /** 可选图标（一般传一个 lucide 图标元素） */
  icon?: React.ReactNode
  /** 紧凑模式：表格、卡片内部等空间有限处使用 */
  compact?: boolean
  className?: string
}) {
  // 2026-12-05（#291）：统一成实线发丝框。虚线框原本还常被页面再包一层虚线，
  // 出现「双层虚线」，与工作台其它卡片（实线 + ring）也不一致。
  const frame = cn(
    'w-full rounded-[var(--radius-container)] border border-border bg-card/40',
    className,
  )
  const iconNode = icon ? (
    <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
      {icon}
    </div>
  ) : undefined
  const plainText =
    typeof title === 'string' && (description === undefined || typeof description === 'string')

  if (plainText) {
    return (
      <div className={frame}>
        <AstryxEmptyState
          title={title}
          description={description as string | undefined}
          icon={iconNode}
          actions={action}
          isCompact={compact}
          headingLevel={3}
        />
      </div>
    )
  }

  return (
    <div className={cn(frame, 'flex flex-col items-center justify-center text-center')}>
      <VStack
        gap={compact ? 1 : 2}
        hAlign="center"
        className={compact ? 'px-4 py-6' : 'px-6 py-12'}
      >
        {iconNode}
        <Heading level={compact ? 4 : 3}>{title}</Heading>
        {description ? (
          <Text type="supporting" className="max-w-sm text-pretty text-sm">
            {description}
          </Text>
        ) : null}
        {action ? <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div> : null}
      </VStack>
    </div>
  )
}
