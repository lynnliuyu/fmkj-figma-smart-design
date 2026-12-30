import { clamp } from './geometry'
import type { Box, Vec, Viewport } from './types'

export const ZOOM_MIN = 0.05
export const ZOOM_MAX = 16
/** 相对适配缩放（fitZoom）的缩放区间：100% 完整铺满 ～ 300% 精调点位 */
export const FIT_ZOOM_MIN_RATIO = 1
export const FIT_ZOOM_MAX_RATIO = 3

export type Size = { w: number; h: number }
export type Insets = { top: number; right: number; bottom: number; left: number }

export type ViewportBounds = {
  /** 允许平移与查看的场景包围盒（单张图纸或多楼层联合包围盒） */
  box: Box
  /** 最小缩放（绝对 zoom；通常为适配缩放 fitZoom） */
  minZoom: number
  /** 最大缩放（绝对 zoom；通常为 3 * fitZoom） */
  maxZoom: number
  insets?: Insets
}

const ZERO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

export const toScene = (v: Viewport, sx: number, sy: number): Vec => ({
  x: sx / v.zoom - v.scrollX,
  y: sy / v.zoom - v.scrollY,
})

/** 将视口严格钳制在图纸边界与 [minZoom, maxZoom] 内，防止拖飞到无限空白画布或缩成蚂蚁 */
export function clampViewport(v: Viewport, size: Size, bounds?: ViewportBounds | null): Viewport {
  const safeZoomInput = Number.isFinite(v.zoom) ? v.zoom : 1
  const safeScrollXInput = Number.isFinite(v.scrollX) ? v.scrollX : 0
  const safeScrollYInput = Number.isFinite(v.scrollY) ? v.scrollY : 0
  if (
    !bounds ||
    !Number.isFinite(size.w) ||
    !Number.isFinite(size.h) ||
    size.w <= 0 ||
    size.h <= 0
  ) {
    return {
      zoom: clamp(safeZoomInput, ZOOM_MIN, ZOOM_MAX),
      scrollX: safeScrollXInput,
      scrollY: safeScrollYInput,
    }
  }
  const rawMinZ = Number.isFinite(bounds.minZoom) ? bounds.minZoom : ZOOM_MIN
  const rawMaxZ = Number.isFinite(bounds.maxZoom) ? bounds.maxZoom : ZOOM_MAX
  const minZ = Math.max(ZOOM_MIN, Math.min(rawMinZ, rawMaxZ))
  const maxZ = Math.max(minZ, Math.min(ZOOM_MAX, rawMaxZ))
  const zoom = clamp(Number.isFinite(v.zoom) ? v.zoom : minZ, minZ, maxZ)
  const insets = bounds.insets ?? ZERO_INSETS
  const availW = Math.max(1, size.w - insets.left - insets.right)
  const availH = Math.max(1, size.h - insets.top - insets.bottom)
  const { box } = bounds

  let scrollX: number
  if (box.w * zoom <= availW) {
    scrollX = (insets.left + availW / 2) / zoom - (box.x + box.w / 2)
  } else {
    const minScrollX = (insets.left + availW) / zoom - (box.x + box.w)
    const maxScrollX = insets.left / zoom - box.x
    scrollX = Number.isFinite(v.scrollX)
      ? clamp(v.scrollX, minScrollX, maxScrollX)
      : (minScrollX + maxScrollX) / 2
  }

  let scrollY: number
  if (box.h * zoom <= availH) {
    scrollY = (insets.top + availH / 2) / zoom - (box.y + box.h / 2)
  } else {
    const minScrollY = (insets.top + availH) / zoom - (box.y + box.h)
    const maxScrollY = insets.top / zoom - box.y
    scrollY = Number.isFinite(v.scrollY)
      ? clamp(v.scrollY, minScrollY, maxScrollY)
      : (minScrollY + maxScrollY) / 2
  }

  return { zoom, scrollX, scrollY }
}

/** 以屏幕点 (sx, sy) 为中心缩放：该点下的场景位置不变；传入 bounds + size 时同步硬边界钳制 */
export function zoomAt(
  v: Viewport,
  sx: number,
  sy: number,
  zoom: number,
  bounds?: ViewportBounds | null,
  size?: Size | null,
): Viewport {
  const minZ = bounds ? Math.max(ZOOM_MIN, Math.min(bounds.minZoom, bounds.maxZoom)) : ZOOM_MIN
  const maxZ = bounds ? Math.max(minZ, Math.min(ZOOM_MAX, bounds.maxZoom)) : ZOOM_MAX
  const z = clamp(zoom, minZ, maxZ)
  const p = toScene(v, sx, sy)
  const next: Viewport = { zoom: z, scrollX: sx / z - p.x, scrollY: sy / z - p.y }
  return bounds && size ? clampViewport(next, size, bounds) : next
}

export const panBy = (
  v: Viewport,
  dx: number,
  dy: number,
  bounds?: ViewportBounds | null,
  size?: Size | null,
): Viewport => {
  const next: Viewport = {
    ...v,
    scrollX: v.scrollX + dx / v.zoom,
    scrollY: v.scrollY + dy / v.zoom,
  }
  return bounds && size ? clampViewport(next, size, bounds) : next
}

/** 让 box 铺满视口（留出 insets，factor < 1 时四周再留一点边） */
export function fitBox(
  box: Box,
  size: Size,
  factor = 0.99,
  insets: Insets = ZERO_INSETS,
): Viewport {
  const W = Math.max(1, size.w - insets.left - insets.right)
  const H = Math.max(1, size.h - insets.top - insets.bottom)
  const zoom = clamp(
    Math.min(W / Math.max(1, box.w), H / Math.max(1, box.h)) * factor,
    ZOOM_MIN,
    ZOOM_MAX,
  )
  const cx = insets.left + W / 2
  const cy = insets.top + H / 2
  return {
    zoom,
    scrollX: cx / zoom - (box.x + box.w / 2),
    scrollY: cy / zoom - (box.y + box.h / 2),
  }
}

/** 视口里可见的场景范围 */
export const visibleBox = (v: Viewport, size: Size): Box => ({
  x: -v.scrollX,
  y: -v.scrollY,
  w: size.w / v.zoom,
  h: size.h / v.zoom,
})

/** 两个视口之间插值（缩放按对数插值，动画更均匀） */
export function lerpViewport(a: Viewport, b: Viewport, t: number, size: Size): Viewport {
  const z = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * t)
  const ca = toScene(a, size.w / 2, size.h / 2)
  const cb = toScene(b, size.w / 2, size.h / 2)
  const cx = ca.x + (cb.x - ca.x) * t
  const cy = ca.y + (cb.y - ca.y) * t
  return { zoom: z, scrollX: size.w / 2 / z - cx, scrollY: size.h / 2 / z - cy }
}
