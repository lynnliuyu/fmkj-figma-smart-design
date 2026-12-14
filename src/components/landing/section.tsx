import { cn } from '@/lib/utils'

/** 金额：首页展示到元，不带小数 */
export const money = (n: number) => `¥${Math.round(n).toLocaleString('zh-CN')}`

/** 分区标题：一句大标题 + 一段说明，左对齐 */
export function SectionHeader({
  id,
  title,
  children,
  className,
}: {
  id: string
  title: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <h2 id={id} className="text-headline font-medium">
        {title}
      </h2>
      {children ? <p className="mt-5 text-lead text-muted-foreground">{children}</p> : null}
    </div>
  )
}
