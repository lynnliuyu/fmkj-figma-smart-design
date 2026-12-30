import { describe, expect, it } from 'vitest'

import {
  clampViewport,
  FIT_ZOOM_MAX_RATIO,
  FIT_ZOOM_MIN_RATIO,
  fitBox,
  panBy,
  zoomAt,
  type ViewportBounds,
} from './viewport'

const SIZE = { w: 1200, h: 800 }
const INSETS = { top: 2, right: 2, bottom: 4, left: 2 }
const SHEET = { x: 0, y: -24, w: 1200, h: 924 }

function sheetBounds(box = SHEET): ViewportBounds {
  const fit = fitBox(box, SIZE, 0.99, INSETS).zoom
  return {
    box,
    minZoom: fit * FIT_ZOOM_MIN_RATIO,
    maxZoom: fit * FIT_ZOOM_MAX_RATIO,
    insets: INSETS,
  }
}

describe('bounded viewport (#861)', () => {
  it('zoomAt 将缩放严格锁定在适配缩放的 100% ~ 300% 区间', () => {
    const bounds = sheetBounds()
    const base = fitBox(SHEET, SIZE, 0.99, INSETS)
    expect(zoomAt(base, 600, 400, base.zoom * 0.1, bounds, SIZE).zoom).toBeCloseTo(bounds.minZoom)
    expect(zoomAt(base, 600, 400, base.zoom * 10, bounds, SIZE).zoom).toBeCloseTo(bounds.maxZoom)
  })

  it('100% 铺满态下平移不会将图纸拖飞到空白宇宙', () => {
    const bounds = sheetBounds()
    const base = clampViewport(fitBox(SHEET, SIZE, 0.99, INSETS), SIZE, bounds)
    const panned = panBy(base, 9999, -9999, bounds, SIZE)
    expect(panned.scrollX).toBeCloseTo(base.scrollX)
    expect(panned.scrollY).toBeCloseTo(base.scrollY)
  })

  it('放大到 250% 时允许在图纸边界内平移，且严禁越出图纸边缘', () => {
    const bounds = sheetBounds()
    const base = fitBox(SHEET, SIZE, 0.99, INSETS)
    const zoomed = zoomAt(base, 600, 400, base.zoom * 2.5, bounds, SIZE)
    const leftClamped = panBy(zoomed, 50_000, 50_000, bounds, SIZE)
    const rightClamped = panBy(zoomed, -50_000, -50_000, bounds, SIZE)

    // 左/上边缘不露出图纸外空白
    expect(INSETS.left / leftClamped.zoom - leftClamped.scrollX).toBeCloseTo(SHEET.x)
    expect(INSETS.top / leftClamped.zoom - leftClamped.scrollY).toBeCloseTo(SHEET.y)

    // 右/下边缘不露出图纸外空白
    const availW = SIZE.w - INSETS.left - INSETS.right
    const availH = SIZE.h - INSETS.top - INSETS.bottom
    expect((INSETS.left + availW) / rightClamped.zoom - rightClamped.scrollX).toBeCloseTo(
      SHEET.x + SHEET.w,
    )
    expect((INSETS.top + availH) / rightClamped.zoom - rightClamped.scrollY).toBeCloseTo(
      SHEET.y + SHEET.h,
    )
  })

  it('多楼层联合包围盒支持在多张图纸间平移，且不越出总边界', () => {
    const union = { x: 0, y: -24, w: 2600, h: 924 }
    const bounds = sheetBounds(union)
    const zoomed = zoomAt(
      fitBox(union, SIZE, 0.99, INSETS),
      600,
      400,
      bounds.minZoom * 2,
      bounds,
      SIZE,
    )
    const farRight = panBy(zoomed, -50_000, 0, bounds, SIZE)
    const availW = SIZE.w - INSETS.left - INSETS.right
    expect((INSETS.left + availW) / farRight.zoom - farRight.scrollX).toBeCloseTo(union.x + union.w)
  })

  it('clampViewport 防护非有限输入（NaN / Infinity / 负无穷），始终返回有限且合规的视口', () => {
    const bounds = sheetBounds()
    const badZoom = clampViewport({ zoom: Number.NaN, scrollX: 10, scrollY: -10 }, SIZE, bounds)
    expect(Number.isFinite(badZoom.zoom)).toBe(true)
    expect(Number.isFinite(badZoom.scrollX)).toBe(true)
    expect(Number.isFinite(badZoom.scrollY)).toBe(true)
    expect(badZoom.zoom).toBeGreaterThanOrEqual(bounds.minZoom)
    expect(badZoom.zoom).toBeLessThanOrEqual(bounds.maxZoom)

    const infZoom = clampViewport(
      { zoom: Number.POSITIVE_INFINITY, scrollX: Number.NaN, scrollY: Number.NEGATIVE_INFINITY },
      SIZE,
      bounds,
    )
    expect(Number.isFinite(infZoom.zoom)).toBe(true)
    expect(Number.isFinite(infZoom.scrollX)).toBe(true)
    expect(Number.isFinite(infZoom.scrollY)).toBe(true)

    const unbounded = clampViewport(
      { zoom: Number.NaN, scrollX: Number.POSITIVE_INFINITY, scrollY: Number.NaN },
      { w: Number.NaN, h: 800 },
      null,
    )
    expect(unbounded).toEqual({ zoom: 1, scrollX: 0, scrollY: 0 })

    const badBounds = clampViewport({ zoom: 2, scrollX: 0, scrollY: 0 }, SIZE, {
      ...bounds,
      minZoom: Number.NaN,
      maxZoom: Number.POSITIVE_INFINITY,
    })
    expect(Number.isFinite(badBounds.zoom)).toBe(true)
    expect(Number.isFinite(badBounds.scrollX)).toBe(true)
    expect(Number.isFinite(badBounds.scrollY)).toBe(true)
  })
})
