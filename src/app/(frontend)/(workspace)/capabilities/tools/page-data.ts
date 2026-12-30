/**
 * 「实用小工具」数据保留模块（路由已按 #845 选项 A 重定向至 `/home`，仅保留现行有效的户型图风格化元数据）。
 */

/** 保留的白名单工具 id（名片与水电布线图均已下线）。 */
export const FEATURED_TOOL_IDS = ['floor-plan-style'] as const

export type ToolCardMeta = {
  cover: string
  coverAlt: string
  chip: string
  footer: string
}

export const TOOL_CARD_META: Record<(typeof FEATURED_TOOL_IDS)[number], ToolCardMeta> = {
  'floor-plan-style': {
    cover: '/tool-covers/floor-plan.webp',
    coverAlt: '平台自带的智能家居点位户型图示例：住宅平面上标注了灯具、AP、电动窗帘等点位',
    chip: '示例：智能家居点位户型图 · 10 套风格',
    footer: '上传户型图 → 家具彩平',
  },
}

type WithId = { id: string }

export function filterFeaturedTools<T extends WithId>(tools: readonly T[]): T[] {
  const byId = new Map(tools.map((tool) => [tool.id, tool]))
  return FEATURED_TOOL_IDS.flatMap((id) => {
    const tool = byId.get(id)
    return tool ? [tool] : []
  })
}
