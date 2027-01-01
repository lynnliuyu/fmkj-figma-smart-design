import { clamp } from './geometry'
import type { Box, Vec, Viewport } from './types'

export const ZOOM_MIN = 0.05
export const ZOOM_MAX = 16
/** 相对整图适配缩放（fullSheetFitZoom）的最小缩放比例：允许平滑缩至 85% 整图查看完整四边与留白 */
export const FIT_ZOOM_MIN_RATIO = 0.85
/** 相对内容适配缩放（contentFitZoom）的最大缩放比例：封顶 350% 精细布点 */
export const FIT_ZOOM_MAX_RATIO = 3.5
/** 离散鼠标滚轮单次归一化 deltaY 限幅：避免普通滚轮（常见 ±100~±120）一格猛跳 +30% */
export const WHEEL_ZOOM_MAX_DELTA = 45
/** 滚轮缩放灵敏度：限幅 ±45 下单格平稳微调约 ±5.5%（≤ 8%），触控板双指捏合连续顺滑 */
export const WHEEL_ZOOM_SENSITIVITY = 0.0012
/** 按钮与快捷键缩放整档步长（10%：100% → 110% → 120%） */
export const ZOOM_STEP_PCT = 10
export const ZOOM_STEP_RATIO = ZOOM_STEP_PCT / 100

/** 根据 WheelEvent 的 deltaY / deltaMode 计算细腻平滑的单次缩放倍率 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1
  const normalized = clamp(deltaY * unit, -WHEEL_ZOOM_MAX_DELTA, WHEEL_ZOOM_MAX_DELTA)
  return Math.exp(-normalized * WHEEL_ZOOM_SENSITIVITY)
}

/** 按 10% 整档步进计算下一个缩放比例（如 1.0 → 1.1 → 1.2，靠近边界微距时直接迈入下一整档防“点不动”） */
export function stepZoomRatio(
  currentRatio: number,
  direction: 1 | -1,
  step = ZOOM_STEP_RATIO,
): number {
  const safe = Number.isFinite(currentRatio) && currentRatio > 0 ? currentRatio : 1
  const minDelta = step * 0.25
  if (direction > 0) {
    const snapped = Math.ceil((safe + 1e-6) / step) * step
    const target = snapped - safe < minDelta ? snapped + step : snapped
    return Math.round(target * 1000) / 1000
  }
  const snapped = Math.floor((safe - 1e-6) / step) * step
  const target = safe - snapped < minDelta ? snapped - step : snapped
  return Math.max(step, Math.round(target * 1000) / 1000)
}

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
