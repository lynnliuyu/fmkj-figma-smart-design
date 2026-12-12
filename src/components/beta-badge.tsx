'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Tooltip } from '@astryxdesign/core/Tooltip'

import { cn } from '@/lib/utils'

/** 悬停提示文案（产品已定，别改） */
export const BETA_DOC_HINT = '功能未开发完整，仅测试，正在开发中'

/**
 * 「开发中的模块」统一 Beta 标签。
 * 侧栏折叠成图标时由调用方传 `group-data-[collapsible=icon]:hidden` 隐藏。
 */
export function BetaBadge({ className }: { className?: string }) {
  return (
    <Tooltip content={BETA_DOC_HINT} placement="below">
      <Badge variant="neutral" label="Beta" className={cn('shrink-0', className)} />
    </Tooltip>
  )
}
