import type { PointDisplayEffect } from '@/lib/point-display-effects'

import type { PaperId } from './paper'
import type { DeviceDefaults, ProductImageLookup, SymbolLook } from './symbols'
import type { BoardDoc, LayerId, LookOptions, SymbolObj, Vec } from './types'

export type CheckLevel = 'error' | 'warning' | 'info'

/** 检查结果：点击可定位到 targets（对象 ID） */
export type CheckIssue = {
  id: string
  level: CheckLevel
  title: string
  detail?: string
  targets: string[]
}

export type LegendRow = { key: string; label: string; count: number; look: SymbolLook }

/** 辅助图层的通用图形（场景坐标）：引擎只负责画，含义由系统包决定 */
export type CoverageShape = Vec & {
  id: string
  r: number
  radiusM: number
  angleDeg?: number
  direction: number
  color: string
  estimated: boolean
}

export type CoveragePatch = {
  radiusM?: number | null
  angleDeg?: number | null
  direction?: number
}

export type PackCoverage = {
  build: (doc: BoardDoc, ids?: ReadonlySet<string>) => CoverageShape[]
  update: (doc: BoardDoc, id: string, patch: CoveragePatch) => BoardDoc
}
export type OverlayLink = { id: string; from: Vec; to: Vec; color: string }
/** 需要关注的点（例如没有开关控制的灯具）：画一个醒目的提示圈 */
export type OverlayMark = { id: string; x: number; y: number; color: string; title?: string }
export type OverlayShapes = {
  links?: OverlayLink[]
  marks?: OverlayMark[]
  effects?: PointDisplayEffect[]
}

/** 系统包提供的智能辅助图层（只影响显示，不写进图纸；在「显示与隐藏」里开关） */
export type PackOverlay = {
  id: string
  name: string
  hint: string
  build: (doc: BoardDoc) => OverlayShapes
}

/**
 * 系统包：一个专业（智能家居点位、灯光、平面家居、暖通、给排水……）的全部业务知识。
 * 引擎只通过这个接口和业务打交道：符号怎么画、图例怎么出、要检查什么、导出用什么模板。
 */
export type SystemPack = {
  id: string
  name: string
  /** 默认纸张和比例 */
  paper: PaperId
  scale: number
  /** 图层名称（引擎的通用图层 → 本专业的叫法） */
  layers: { id: LayerId; name: string }[]
  /**
   * 解释符号：名称、颜色、平面符号、实心标记。
   * opts 可选（图标风格 / 产品照片）；不传就是默认图标，画布、导出、方案页都不会因此变样。
   */
  look: (o: Pick<SymbolObj, 'symbolId' | 'data'>, opts?: LookOptions) => SymbolLook
  /** 图纸检查 */
  check: (doc: BoardDoc) => CheckIssue[]
  /**
   * 图例（按 look.key 汇总）。opts 与 look 相同，导出时图例要跟画布选中的图标风格一致。
   * products / defaults 可选：photo 风格下按「点位产品 → 设备类型默认型号」取照片；
   * 不传就回退默认图标。
   */
  legend: (
    doc: BoardDoc,
    opts?: LookOptions,
    products?: ProductImageLookup | null,
    defaults?: DeviceDefaults | null,
  ) => LegendRow[]
  /** 导出模板 */
  export: { title: string; note: string }
  /** 智能辅助图层（可选） */
  overlays?: PackOverlay[]
  coverage?: PackCoverage
}
