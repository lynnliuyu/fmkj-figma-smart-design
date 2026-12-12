import { SHEET, type SheetOrientation } from '@/lib/sheet-spec'

import { clamp } from './geometry'
import { fittingScale, type PaperId } from './paper'

/**
 * 点位图建筑标尺与图标比例联动引擎（画布、导出、分享、打印、AI 识图共用唯一真值源）。
 *
 * 设计基线（Issue #506 选项 A）：
 * - 锚点：常规 120㎡ 住宅（REF_MM_PER_UNIT = 14 mm/unit，1m ≈ 71.4 场景单位）为 1.0×；
 * - 随标尺缩放：scaleFactor = clamp((14 / mmPerUnit)^0.72, 0.48, 1.30)；
 *   - 500㎡ 竖长大平层（mmPerUnit ≈ 28–40）自动收精致至 ~0.48×–0.61×；
 *   - 100㎡ 常规户型（mmPerUnit ≈ 12–15）保持 ~0.95×–1.12× 清晰饱满；
 *   - 未标定时（mmPerUnit == null）默认 1.0×，历史项目零变化。
 * - 自动标尺严格携带来源标记 `scaleSource: 'auto' | 'manual'`，绝不覆盖用户手动 `C` 标定。
 */

export type ScaleSource = 'auto' | 'manual'

export const REF_MM_PER_UNIT = 14
export const SCALE_POWER = 0.72
export const MIN_SYMBOL_SCALE_FACTOR = 0.48
export const MAX_SYMBOL_SCALE_FACTOR = 1.3

/** 自动标尺物理合理边界护栏：户型最大跨度 5m–65m，mmPerUnit ∈ [4.5, 65] */
export const AUTO_SCALE_BOUNDS = {
  minSpanMm: 5_000,
  maxSpanMm: 65_000,
  minMmPerUnit: 4.5,
  maxMmPerUnit: 65,
  minAreaM2: 15,
  maxAreaM2: 3_000,
} as const

/** 按图纸真实比例计算图标柔和联动系数（与右上角小/中/大档位正交相乘；real 模式不乘此系数）。 */
export function sheetSymbolScaleFactor(mmPerUnit: number | null | undefined): number {
  if (typeof mmPerUnit !== 'number' || !Number.isFinite(mmPerUnit) || mmPerUnit <= 0) return 1
  return clamp(
    Math.pow(REF_MM_PER_UNIT / mmPerUnit, SCALE_POWER),
    MIN_SYMBOL_SCALE_FACTOR,
    MAX_SYMBOL_SCALE_FACTOR,
  )
}

/** 随标尺比例联动的代号文字字号（大平层自动收细防互压，保留清晰可读下限 6.2）。 */
export function effectiveLabelSize(mmPerUnit: number | null | undefined, baseSize = 9): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  if (Math.abs(sf - 1) < 1e-4) return baseSize
  return Math.round(clamp(baseSize * Math.pow(sf, 0.55), 6.2, 10.8) * 10) / 10
}

/** 随标尺比例联动的折线灯带线宽/发光宽度系数（大平层柔和收细，不压墙线）。 */
export function effectiveStripWidthScale(mmPerUnit: number | null | undefined): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  if (Math.abs(sf - 1) < 1e-4) return 1
  return Math.round(clamp(Math.pow(sf, 0.65), 0.62, 1.18) * 100) / 100
}

/** 随标尺比例联动的 AI 智能布点防重叠最小间距（场景单位）。 */
export function effectiveDeOverlapGapPx(
  mmPerUnit: number | null | undefined,
  baseGapPx = 28,
): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  return Math.round(clamp(baseGapPx * clamp(sf, 0.55, 1.15), 14, 34))
}

/** 从项目名 / 图纸名 / 备注文本中提取可选建筑面积线索（㎡ / 平 / m2）。 */
export function parseAreaM2Hint(text: string | null | undefined): number | null {
  if (!text || typeof text !== 'string') return null
  const m = text.match(/(\d{2,4}(?:\.\d{1,2})?)\s*(?:㎡|m²|m2|平方(?:米)?|平米|平(?![面层台]))/i)
  if (!m) return null
  const v = Number(m[1])
  if (!Number.isFinite(v) || v < AUTO_SCALE_BOUNDS.minAreaM2 || v > AUTO_SCALE_BOUNDS.maxAreaM2) {
    return null
  }
  return v
}

export type AutoSheetScale = {
  mmPerUnit: number
  scaleSource: 'auto'
  estimatedWidthMm: number
  estimatedHeightMm: number
  basis: string
}

/**
 * 综合 AI 图面估算尺寸（mm）、项目面积线索与房间规模，推算带物理护栏的初始 `mmPerUnit`。
 * - 严格钳制在户型最大跨度 5m–65m 与 mmPerUnit ∈ [4.5, 65] 内；
 * - 若 AI 尺寸与项目面积显著冲突，则向物理合理区间收敛，防止大平层被当成 14m 小户型。
 */
export function computeAutoSheetScale(opts: {
  sheetWidth: number
  sheetHeight: number
  contentBounds?: [number, number, number, number] | null
  estimatedWidthMm?: number | null
  estimatedHeightMm?: number | null
  estimatedAreaM2?: number | null
  projectAreaM2?: number | null
  roomsCount?: number
  basis?: string | null
}): AutoSheetScale | null {
  const sw = opts.sheetWidth > 0 ? opts.sheetWidth : SHEET.width
  const sh = opts.sheetHeight > 0 ? opts.sheetHeight : SHEET.height
  const pad = Math.min(sw, sh) * SHEET.padding
  const [bx0, by0, bx1, by1] =
    opts.contentBounds &&
    opts.contentBounds.length === 4 &&
    opts.contentBounds[2] > opts.contentBounds[0] + 0.1 &&
    opts.contentBounds[3] > opts.contentBounds[1] + 0.1
      ? opts.contentBounds
      : [pad / sw, pad / sh, 1 - pad / sw, 1 - pad / sh]

  const contentW = Math.max(80, sw * (bx1 - bx0))
  const contentH = Math.max(80, sh * (by1 - by0))
  const longContent = Math.max(contentW, contentH)

  const validDim = (v: number | null | undefined) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= AUTO_SCALE_BOUNDS.minSpanMm * 0.55 &&
    v <= AUTO_SCALE_BOUNDS.maxSpanMm

  const estW = validDim(opts.estimatedWidthMm) ? opts.estimatedWidthMm! : null
  const estH = validDim(opts.estimatedHeightMm) ? opts.estimatedHeightMm! : null

  let mmFromDims: number | null = null
  if (estW && estH) {
    const mw = estW / contentW
    const mh = estH / contentH
    const ratio = mw / Math.max(1e-6, mh)
    // 宽高比例基本自洽时取几何平均，偏差较大时以长边为主
    mmFromDims =
      ratio >= 0.65 && ratio <= 1.55 ? Math.sqrt(mw * mh) : contentH >= contentW ? mh : mw
  } else if (estW) {
    mmFromDims = estW / contentW
  } else if (estH) {
    mmFromDims = estH / contentH
  }

  const validArea = (v: number | null | undefined) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= AUTO_SCALE_BOUNDS.minAreaM2 &&
    v <= AUTO_SCALE_BOUNDS.maxAreaM2
  const areaM2 = validArea(opts.projectAreaM2)
    ? opts.projectAreaM2!
    : validArea(opts.estimatedAreaM2)
      ? opts.estimatedAreaM2!
      : null

  // 住宅外框含公摊/异形凹口/电梯井，外接框面积约为建筑面积的 ~1.22 倍
  const mmFromArea = areaM2 ? Math.sqrt((areaM2 * 1_000_000 * 1.22) / (contentW * contentH)) : null

  let rawMm: number | null = null
  let basis = opts.basis?.trim() || ''

  if (mmFromDims !== null && mmFromArea !== null) {
    const ratio = mmFromDims / Math.max(1e-6, mmFromArea)
    if (ratio >= 0.68 && ratio <= 1.48) {
      rawMm = mmFromDims * 0.65 + mmFromArea * 0.35
      if (!basis) basis = '图面尺寸与面积联合估算'
    } else {
      // AI 尺寸与项目/图面面积明显背离时向面积约束收敛
      rawMm = clamp(mmFromDims, mmFromArea * 0.72, mmFromArea * 1.38)
      if (!basis) basis = '按建筑面积边界校核估算'
    }
  } else if (mmFromDims !== null) {
    rawMm = mmFromDims
    if (!basis) basis = '按图面尺寸标注与建筑构件估算'
  } else if (mmFromArea !== null) {
    rawMm = mmFromArea
    if (!basis) basis = `按户型面积约 ${Math.round(areaM2!)}㎡ 估算`
  } else if (typeof opts.roomsCount === 'number' && opts.roomsCount >= 3) {
    // 兜底：无图面尺寸也无面积时，按识别房间数量保守估算（避免 25+ 房豪宅被当成 14m 小户）
    const heuristicArea = clamp(opts.roomsCount * 16.5, 65, 560)
    rawMm = Math.sqrt((heuristicArea * 1_000_000 * 1.22) / (contentW * contentH))
    basis = `按 ${opts.roomsCount} 个功能空间保守估算`
  }

  if (rawMm === null || !Number.isFinite(rawMm) || rawMm <= 0) return null

  const minBySpan = AUTO_SCALE_BOUNDS.minSpanMm / longContent
  const maxBySpan = AUTO_SCALE_BOUNDS.maxSpanMm / longContent
  const clampedMm = clamp(
    rawMm,
    Math.max(AUTO_SCALE_BOUNDS.minMmPerUnit, minBySpan),
    Math.min(AUTO_SCALE_BOUNDS.maxMmPerUnit, maxBySpan),
  )
  const mmPerUnit = Math.round(clampedMm * 100) / 100

  return {
    mmPerUnit,
    scaleSource: 'auto',
    estimatedWidthMm: Math.round(contentW * mmPerUnit),
    estimatedHeightMm: Math.round(contentH * mmPerUnit),
    basis: basis.slice(0, 48),
  }
}

/** 从视觉 AI 输出 JSON 中提取 scaleEstimate 字段（容错 mm / m / 面积等多种写法） */
export function parseRawVisionScaleEstimate(raw: unknown): {
  estimatedWidthMm: number | null
  estimatedHeightMm: number | null
  estimatedAreaM2: number | null
  basis: string | null
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { estimatedWidthMm: null, estimatedHeightMm: null, estimatedAreaM2: null, basis: null }
  }
  const rec = raw as Record<string, unknown>
  const toMm = (mmVal: unknown, mVal: unknown): number | null => {
    const nMm = Number(mmVal)
    if (Number.isFinite(nMm) && nMm > 0) return nMm >= 300 ? nMm : nMm * 1000
    const nM = Number(mVal)
    if (Number.isFinite(nM) && nM > 0) return nM >= 300 ? nM : nM * 1000
    return null
  }
  const estimatedWidthMm = toMm(
    rec.widthMm ?? rec.planWidthMm ?? rec.totalWidthMm,
    rec.widthM ?? rec.planWidthM,
  )
  const estimatedHeightMm = toMm(
    rec.heightMm ?? rec.planHeightMm ?? rec.totalHeightMm,
    rec.heightM ?? rec.planHeightM,
  )
  const rawArea = Number(rec.areaM2 ?? rec.estimatedAreaM2 ?? rec.area)
  const estimatedAreaM2 = Number.isFinite(rawArea) && rawArea > 0 ? rawArea : null
  const basis =
    typeof rec.basis === 'string' && rec.basis.trim() ? rec.basis.trim().slice(0, 48) : null
  return { estimatedWidthMm, estimatedHeightMm, estimatedAreaM2, basis }
}

export type ArchScaleSummary = {
  scale: number
  paper: PaperId
  orientation: SheetOrientation
  orientationLabel: string
  ratioText: string
  source: ScaleSource
  sourceLabel: string
  /** 底部状态栏短标签，如「1:150 · 自动估算」或「1:50 · 已标定」 */
  statusText: string
  /** 左下比例尺说明，如「A3 竖版 1:150 · 自动估算」 */
  scaleBarText: string
}

/** 计算当前图纸的标准建筑比例与状态文案（自动匹配横/竖版纸张与 1:20 / 1:50 / 1:100 / 1:150 / 1:200）。 */
export function resolveArchScaleSummary(opts: {
  sheetW: number
  sheetH: number
  mmPerUnit: number
  scaleSource?: ScaleSource | null
  paper?: PaperId
}): ArchScaleSummary {
  const paper = opts.paper ?? 'A3'
  const orientation: SheetOrientation = opts.sheetH > opts.sheetW ? 'portrait' : 'landscape'
  const orientationLabel = orientation === 'portrait' ? '竖版' : '横版'
  const scale =
    fittingScale(
      opts.sheetW,
      opts.sheetH,
      opts.mmPerUnit,
      paper,
      12,
      { w: 0, h: 0 },
      orientation,
    ) ?? 200
  const source: ScaleSource = opts.scaleSource === 'auto' ? 'auto' : 'manual'
  const sourceLabel = source === 'auto' ? '自动估算' : '已标定'
  const ratioText = `1:${scale}`
  return {
    scale,
    paper,
    orientation,
    orientationLabel,
    ratioText,
    source,
    sourceLabel,
    statusText: `${ratioText} · ${sourceLabel}`,
    scaleBarText: `${paper} ${orientationLabel} ${ratioText} · ${sourceLabel}`,
  }
}
