import type { analyzeDoc } from '@/board/packs/smart-home/codec'
import type { SymbolTemplate } from '@/board/core/types'
import type { StoredScene } from '@/lib/point-scene'

export type BoardSnapshot = ReturnType<typeof analyzeDoc>

export type ProjectQuoteSummary = { id: string; title: string; status: string; total: number }
/** 点位图里由插件提供的功能是否可用（服务端按「设置 → 插件」计算后传入）。 */
export type PointMapPlugins = {
  smartSelect: boolean
  dwg: boolean
  roomInsights: boolean
  proposal: boolean
  twin3d?: boolean
}
export type Draft = { v: 1; base: string | null; at: number; scene: StoredScene }
/** 右栏只有一层分段：设备 / 灯光 / 区域 / 统计（只读时只有区域与统计） */
export type PanelTab = 'devices' | 'lighting' | 'areas' | 'summary'
export const draftKey = (projectId: string) => `fmkj:pointmap:draft:${projectId}`
export const deviceTpl = (deviceType: string): SymbolTemplate => ({
  symbolId: deviceType,
  sizeCm: null,
  real: false,
  data: { deviceType },
})
