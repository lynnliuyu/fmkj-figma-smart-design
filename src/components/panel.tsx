import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Text'

import { cn } from '@/lib/utils'

/**
 * 带标题栏的区块卡片：工作台里「客户与房屋」「方案配置」「交付进度」这类信息分组统一用它。
 *
 * 之前每个页面各自手写 `rounded border bg-card` + `border-b px-5 py-3 text-sm font-semibold`
 * （项目信息页、设置页、归档页、模板页共 11 个文件 16 处），标题字号、内边距、分隔线各不相同。
 * 这里收敛成一处：官方 Card 做容器，官方 Heading 做标题，只保留一条很轻的发丝分隔线。
 *
 * 用法：
 *   <Panel title="方案配置">…内容（自带 p-5）…</Panel>
 *   <Panel title="交付进度" flush>…列表自己控制内边距…</Panel>
 *   <Panel title="客户与房屋" description="…" actions={<Button …/>}>…</Panel>
 */
export function Panel({
  title,
  description,
  actions,
  flush = false,
  id,
  className,
  bodyClassName,
  children,
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  /** 标题栏右侧的操作（按钮、徽标） */
  actions?: React.ReactNode
  /** true：内容区不加内边距，由调用方自己控制（列表、表格） */
  flush?: boolean
  /** 标题的 id；传了就同时给容器加 aria-labelledby，读屏能读出分组名 */
  id?: string
  className?: string
  bodyClassName?: string
  children: React.ReactNode
}) {
  const hasHeader = Boolean(title || actions)
  return (
    <section aria-labelledby={title && id ? id : undefined} className="min-w-0">
      <Card
        padding={0}
        className={cn(
          'overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-xs ring-1 ring-border',
          className,
        )}
      >
        {hasHeader ? (
          <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border/60 px-6 py-3.5">
            <div className="min-w-0">
              {title ? (
                <Heading level={3} id={id} className="text-[15px] font-semibold tracking-[-0.01em]">
                  {title}
                </Heading>
              ) : null}
              {description ? (
                <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>
              ) : null}
            </div>
            {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
          </header>
        ) : null}
        <div className={cn(!flush && 'p-6', bodyClassName)}>{children}</div>
      </Card>
    </section>
  )
}
