import type { BoardDoc, BoardObj, SheetObj, Vec } from '@/board/core/types'
import { sceneDimensionsFromPixels } from '@/lib/sheet-spec'

const ASPECT_DRIFT_THRESHOLD = 0.04

/**
 * 按底图真实像素宽高比无损校正图纸框尺寸，并将该图纸内的全部点位（含灯带折线）与房间区域等比映射，
 * 确保归一化相对坐标 (rx, ry) 100% 不漂移、圆形家具/网格零拉伸变形。
 * 若偏差 ≤ 4% 或尺寸无效，返回 null。
 */
export function rescaleSheetToAspect(
  doc: BoardDoc,
  sheetId: string,
  pixelWidth: number,
  pixelHeight: number,
): BoardDoc | null {
  if (!(pixelWidth > 0) || !(pixelHeight > 0)) return null
  const sheet = doc.objects.find((o): o is SheetObj => o.kind === 'sheet' && o.sheetId === sheetId)
  if (!sheet || !(sheet.w > 0) || !(sheet.h > 0)) return null

  const dims = sceneDimensionsFromPixels(pixelWidth, pixelHeight)
  const targetRatio = dims.w / dims.h
  const currentRatio = sheet.w / sheet.h
  if (Math.abs(targetRatio - currentRatio) / targetRatio <= ASPECT_DRIFT_THRESHOLD) return null

  const ox = sheet.x
  const oy = sheet.y
  const oldW = sheet.w
  const oldH = sheet.h
  const sx = dims.w / oldW
  const sy = dims.h / oldH

  const inSheet = (cx: number, cy: number) =>
    cx >= ox && cx <= ox + oldW && cy >= oy && cy <= oy + oldH
  const mapX = (x: number) => ox + (x - ox) * sx
  const mapY = (y: number) => oy + (y - oy) * sy
  const mapVec = (v: Vec): Vec => ({ x: mapX(v.x), y: mapY(v.y) })

  const nextObjects: BoardObj[] = doc.objects.map((o) => {
    if (o.kind === 'sheet' && o.id === sheet.id) {
      return { ...o, w: dims.w, h: dims.h }
    }
    if (o.kind === 'symbol' && inSheet(o.x, o.y)) {
      const rawPath = Array.isArray(o.data.path) ? (o.data.path as Vec[]) : null
      const nextData =
        rawPath && rawPath.length >= 2
          ? {
              ...o.data,
              path: rawPath.map((p) =>
                p && typeof p.x === 'number' && typeof p.y === 'number' ? mapVec(p) : p,
              ),
            }
          : o.data
      return {
        ...o,
        x: mapX(o.x),
        y: mapY(o.y),
        data: nextData,
      }
    }
    if (o.kind === 'area' && inSheet(o.x + o.w / 2, o.y + o.h / 2)) {
      const nextX = mapX(o.x)
      const nextY = mapY(o.y)
      const nextW = o.w * sx
      const nextH = o.h * sy
      const nextPoly = o.poly ? o.poly.map(mapVec) : undefined
      return {
        ...o,
        x: nextX,
        y: nextY,
        w: nextW,
        h: nextH,
        ...(nextPoly ? { poly: nextPoly } : {}),
      }
    }
    return o
  })

  return { objects: nextObjects }
}
