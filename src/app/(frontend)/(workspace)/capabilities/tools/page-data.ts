/**
 * 「实用小工具」页的展示范围与卡片数据。
 *
 * 页面固定展示 3 张「点开即用的工具」：名片、户型图风格化、水电布线图（恰好填满 3 列网格）。
 * 此类工具在能力中心打开即可用，因此从能力中心/插件池里按 id 白名单筛出这三项；
 * 其它工具（AI 对话、AI 生图、方案模板、打印风格、客户报告等）不在本页出现。
 *
 * `filterFeaturedTools` 是页面渲染前唯一会变的逻辑，保持纯函数以便单测
 * 直接断言白名单过滤与顺序稳定，避免被渲染层源码字符串敷衍过去。
 */

import { CARD_DPI, CARD_LAYOUTS, CARD_TONES } from '@/lib/business-card'
import { WIRING_ROUTE_MODES } from '@/lib/wiring-planner'

/** 本页固定展示的工具 id（白名单，顺序即展示顺序）。 */
export const FEATURED_TOOL_IDS = ['business-card', 'floor-plan-style', 'wiring-planner'] as const

/**
 * 每张卡片的视觉元数据：真实封面 + 封面标签 + 底部规格。
 * 封面图直接展示工具用到的画面（名片成品 / 智能家居点位户型图输入示例），
 * 而不是图标或色块；输出结果由底部标签与说明补足。
 */
export type ToolCardMeta = {
  /** 封面图路径：静态 public 资源，形如 `/tool-covers/xxx.webp` */
  cover: string
  /** 封面替代文本：中文描述画面内容，不作为文件名重复 */
  coverAlt: string
  /** 封面左上角标签：说明工具能做什么、有多少套可选 */
  chip: string
  /** 卡片底部一行小标签：导出规格或使用路径 */
  footer: string
}

export const TOOL_CARD_META: Record<(typeof FEATURED_TOOL_IDS)[number], ToolCardMeta> = {
  'business-card': {
    cover: '/tool-covers/business-card.webp',
    coverAlt: '繁梦空间名片正面成品示例，米白纸版上的工具名与版式排版',
    chip: `${CARD_LAYOUTS.length} 套版面 · 正反面`,
    footer: `PNG · ${CARD_DPI} dpi · ${CARD_TONES.length} 套色系`,
  },
  'floor-plan-style': {
    cover: '/tool-covers/floor-plan.webp',
    coverAlt: '平台自带的智能家居点位户型图示例：住宅平面上标注了灯具、AP、电动窗帘等点位',
    chip: '示例：智能家居点位户型图 · 10 套风格',
    footer: '上传户型图 → 家具彩平',
  },
  'wiring-planner': {
    cover: '/tool-covers/wiring-planner.webp',
    coverAlt: '住宅水电布线图示例：红蓝强弱电线管在走廊平行成束并以大弯活线圆弧连接各房间底盒',
    chip: `${WIRING_ROUTE_MODES.length} 种工艺 · 活线大弯 / 横平竖直`,
    footer: '2× PNG · 实时 PVC 管与穿线估算',
  },
}

type WithId = { id: string }

/**
 * 只保留白名单内的工具；白名单顺序优先，输入里没有的 id 直接跳过。
 * 输入里白名单外的工具一律被过滤掉（删除项不 favor 假绿）。
 */
export function filterFeaturedTools<T extends WithId>(tools: readonly T[]): T[] {
  const byId = new Map(tools.map((tool) => [tool.id, tool]))
  return FEATURED_TOOL_IDS.flatMap((id) => {
    const tool = byId.get(id)
    return tool ? [tool] : []
  })
}
