import { detectPlanBounds } from '@/lib/floor-plan-crop'

import { clamp, unionBox } from './geometry'
import { polylineBounds, stripPathOf } from './light-strip-path'
import { rawBox, sheetAtIn, sheetsOf } from './ops'
import type { BoardDoc, BoardObj, Box, SheetObj } from './types'

/** 图纸标题行所需顶部场景高度（16px 字号 + 8px 底距，配合视口 top inset 留出清爽呼吸边不挤标尺） */
export const SHEET_TOP_PAD = 24
/** 仅依据房间/点位包围盒时的外扩呼吸边比例（单侧 ~6.5%，确保外墙与飘窗不被切边） */
export const CONTENT_BREATH_RATIO = 0.065
/** 已融合位图非白外墙边界时的紧凑外扩比例（单侧 ~3%，避免在像素边界外重复叠加过宽留白） */
export const IMAGE_CONTENT_BREATH_RATIO = 0.03
/** 外扩呼吸边相对图纸尺寸的下限比例，确保外墙/飘窗不被切边 */
export const CONTENT_MIN_BREATH_SHEET_RATIO = 0.025
/** 若内容框已覆盖图纸绝大部分，则直接使用整张图纸框，避免无意义微裁 */
const FULL_SHEET_THRESHOLD = 0.92
/** 像素扫描降采样边长上限（320px 仅 ~400KB，主线程耗时 <2ms） */
const IMAGE_DETECT_MAX_SIDE = 320

export const sheetFrame = (s: Pick<SheetObj, 'x' | 'y' | 'w' | 'h'>): Box => ({
  x: s.x,
  y: s.y - SHEET_TOP_PAD,
  w: s.w,
  h: s.h + SHEET_TOP_PAD,
})

export const boardObjBox = (o: BoardObj): Box | null => {
  if (o.kind === 'symbol') {
    const sp = stripPathOf(o)
    return sp ? polylineBounds(sp, 8) : { x: o.x - 14, y: o.y - 14, w: 28, h: 28 }
  }
  return o.kind === 'raw' ? rawBox(o.el) : { x: o.x, y: o.y, w: o.w, h: o.h }
}

function clampBoxToSheet(box: Box, sheet: Pick<SheetObj, 'x' | 'y' | 'w' | 'h'>): Box | null {
  const x0 = clamp(box.x, sheet.x, sheet.x + sheet.w)
  const y0 = clamp(box.y, sheet.y, sheet.y + sheet.h)
  const x1 = clamp(box.x + box.w, sheet.x, sheet.x + sheet.w)
  const y1 = clamp(box.y + box.h, sheet.y, sheet.y + sheet.h)
  const w = x1 - x0
  const h = y1 - y0
  return w > 1 && h > 1 ? { x: x0, y: y0, w, h } : null
}

function expandContentBox(
  raw: Box,
  sheet: Pick<SheetObj, 'x' | 'y' | 'w' | 'h'>,
  hasImageWallBounds = false,
): Box | null {
  const ratio = hasImageWallBounds ? IMAGE_CONTENT_BREATH_RATIO : CONTENT_BREATH_RATIO
  const minSheetRatio = hasImageWallBounds ? 0.015 : CONTENT_MIN_BREATH_SHEET_RATIO
  const padX = Math.max(raw.w * ratio, sheet.w * minSheetRatio)
  const padY = Math.max(raw.h * ratio, sheet.h * minSheetRatio)
  const expanded = clampBoxToSheet(
    {
      x: raw.x - padX,
      y: raw.y - padY,
      w: raw.w + padX * 2,
      h: raw.h + padY * 2,
    },
    sheet,
  )
  if (!expanded) return null
  if (
    expanded.w >= sheet.w * FULL_SHEET_THRESHOLD &&
    expanded.h >= sheet.h * FULL_SHEET_THRESHOLD
  ) {
    return null
  }
  return expanded
}

/**
 * 计算单张图纸内真实内容（归属该图纸的房间区域 `areas` + 已布置点位 `symbols`，并与轻量图片非白内容框合并）的紧凑包围盒：
 * - 若有房间/点位，取归属该图纸的所有 `areas` + `symbols` 联合包围盒；
 * - 若同时存在有效的轻量图片非白内容框（说明底图四周确实有大白边），与其取并集，防止仅标注了部分房间时裁掉未标注房间的实墙；
 * - 若尚无有效房间/点位，则回退图片非白内容框；
 * - 统一按 ~6.5% 外扩呼吸边并钳制在图纸范围内；若已几乎占满整图或无内容，返回 null（适配整张图纸）。
 */
export function sheetContentBox(
  sheet: Pick<SheetObj, 'sheetId' | 'x' | 'y' | 'w' | 'h'>,
  doc: BoardDoc,
  imageContentBox?: Box | null,
): Box | null {
  const sheets = sheetsOf(doc)
  const memberBoxes: Box[] = []
  let areaCount = 0
  let symbolCount = 0

  for (const o of doc.objects) {
    if (o.kind === 'area') {
      const cx = o.x + o.w / 2
      const cy = o.y + o.h / 2
      if (sheetAtIn(sheets, cx, cy)?.sheetId !== sheet.sheetId) continue
      const b = boardObjBox(o)
      if (b) {
        memberBoxes.push(b)
        areaCount++
      }
    } else if (o.kind === 'symbol') {
      if (sheetAtIn(sheets, o.x, o.y)?.sheetId !== sheet.sheetId) continue
      const b = boardObjBox(o)
      if (b) {
        memberBoxes.push(b)
        symbolCount++
      }
    }
  }

  let validMemberBox: Box | null = null
  if (memberBoxes.length > 0) {
    const rawUnion = unionBox(memberBoxes)
    const clipped = rawUnion ? clampBoxToSheet(rawUnion, sheet) : null
    const hasMeaningfulSpan =
      clipped != null &&
      (areaCount > 0
        ? clipped.w >= sheet.w * 0.15 || clipped.h >= sheet.h * 0.15
        : symbolCount >= 2 && (clipped.w >= sheet.w * 0.2 || clipped.h >= sheet.h * 0.2))
    if (hasMeaningfulSpan) validMemberBox = clipped
  }

  let validImageBox: Box | null = null
  if (imageContentBox) {
    const clipped = clampBoxToSheet(imageContentBox, sheet)
    if (clipped && (clipped.w >= sheet.w * 0.15 || clipped.h >= sheet.h * 0.15)) {
      validImageBox = clipped
    }
  }

  if (validMemberBox && validImageBox) {
    const combined = unionBox([validMemberBox, validImageBox])
    return combined ? expandContentBox(combined, sheet, true) : null
  }
  if (validMemberBox) return expandContentBox(validMemberBox, sheet, false)
  if (validImageBox) return expandContentBox(validImageBox, sheet, true)
  return null
}

/**
 * 返回图纸默认适配框（含标题行高度），严格保证落于 `sheetFrame(sheet)` 内部。
 */
export function sheetContentFrame(
  sheet: Pick<SheetObj, 'sheetId' | 'x' | 'y' | 'w' | 'h'>,
  doc: BoardDoc,
  imageContentBox?: Box | null,
): Box {
  const content = sheetContentBox(sheet, doc, imageContentBox)
  if (!content) return sheetFrame(sheet)
  return {
    x: content.x,
    y: content.y - SHEET_TOP_PAD,
    w: content.w,
    h: content.h + SHEET_TOP_PAD,
  }
}

/**
 * 将已加载图纸位图的非白墨迹区域映射为图纸场景坐标（按 `preserveAspectRatio="xMidYMid meet"` 等比对齐）。
 * 仅用于尚无房间/点位的新上传图纸，降采样 <=320px 且静默兜底跨域/无 canvas 环境。
 */
export function detectSheetImageContentBox(
  img: HTMLImageElement,
  sheet: Pick<SheetObj, 'x' | 'y' | 'w' | 'h'>,
): Box | null {
  if (typeof document === 'undefined') return null
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  if (!(nw > 0) || !(nh > 0) || !(sheet.w > 0) || !(sheet.h > 0)) return null

  const scale = Math.min(1, IMAGE_DETECT_MAX_SIDE / Math.max(nw, nh))
  const cw = Math.max(1, Math.round(nw * scale))
  const ch = Math.max(1, Math.round(nh * scale))
  let canvas: HTMLCanvasElement | null = null
  try {
    canvas = document.createElement('canvas')
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(img, 0, 0, cw, ch)
    const pixels = ctx.getImageData(0, 0, cw, ch)
    const rect = detectPlanBounds({ data: pixels.data, width: cw, height: ch, channels: 4 })
    // 四边都紧贴最外缘像素（如扫描边框/满版图框无法靠像素裁白）时返回 null，交由房间与点位包围盒裁边；
    // 若已存在真实可识别的墨迹边界（哪怕占图 93% 如紧凑 CAD 工程图），保留该框与标注并集，避免裁掉边角工程文字
    const hitsAllOuterEdges =
      rect.x <= 1 && rect.y <= 1 && rect.width >= cw - 2 && rect.height >= ch - 2
    if (hitsAllOuterEdges) {
      return null
    }
    // 复现 SVG <image preserveAspectRatio="xMidYMid meet"> 在图纸矩形内的实际落位
    const meetScale = Math.min(sheet.w / nw, sheet.h / nh)
    const renderW = nw * meetScale
    const renderH = nh * meetScale
    const renderX = sheet.x + (sheet.w - renderW) / 2
    const renderY = sheet.y + (sheet.h - renderH) / 2
    return clampBoxToSheet(
      {
        x: renderX + (rect.x / cw) * renderW,
        y: renderY + (rect.y / ch) * renderH,
        w: (rect.width / cw) * renderW,
        h: (rect.height / ch) * renderH,
      },
      sheet,
    )
  } catch {
    return null
  } finally {
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}
