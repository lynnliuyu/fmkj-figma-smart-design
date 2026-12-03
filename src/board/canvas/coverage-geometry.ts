import { boxContains } from '../core/geometry'
import type { CoverageShape } from '../core/pack'
import type { Box, Vec } from '../core/types'

const atAngle = (shape: CoverageShape, angle: number, r = shape.r): Vec => ({
  x: shape.x + r * Math.cos(angle),
  y: shape.y + r * Math.sin(angle),
})

export function coveragePath(shape: CoverageShape) {
  const { x, y, r, angleDeg, direction } = shape
  if (angleDeg === undefined)
    return `M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}Z`
  const half = (angleDeg * Math.PI) / 360
  const a = atAngle(shape, direction - half)
  const b = atAngle(shape, direction + half)
  return `M${x} ${y}L${a.x} ${a.y}A${r} ${r} 0 ${angleDeg > 180 ? 1 : 0} 1 ${b.x} ${b.y}Z`
}

export type CoverageHandle = Vec & { kind: 'radius' | 'angle'; side: 1 | -1 }

export function coverageHandles(
  shape: CoverageShape,
  visible: Box,
  zoom: number,
): CoverageHandle[] {
  const { angleDeg, direction, r } = shape
  const margin = 17 / zoom
  const bounds = {
    x: visible.x + margin,
    y: visible.y + margin,
    w: visible.w - 2 * margin,
    h: visible.h - 2 * margin,
  }
  const isVisible = (p: Vec) => boxContains(bounds, p)
  const half = ((angleDeg ?? 0) * Math.PI) / 360
  const bearings =
    angleDeg === undefined
      ? [0, 4, 2, 6, 1, 3, 5, 7].map((i) => (i * Math.PI) / 4)
      : [direction, direction - half / 2, direction + half / 2]
  // 弧线在视口外或比图标还小时，在点位附近保留可操作的手柄。
  const minRadius = 42 / zoom
  const outer = bearings.map((bearing) => atAngle(shape, bearing, Math.max(r, minRadius)))
  const resizeAt =
    outer.find(isVisible) ??
    bearings.map((bearing) => atAngle(shape, bearing, minRadius)).find(isVisible) ??
    outer[0]
  const resize: CoverageHandle = { kind: 'radius', side: 1, ...resizeAt }
  if (angleDeg === undefined) return [resize]

  const ends = [Math.max(r, minRadius), minRadius, 75 / zoom].flatMap((radius) =>
    ([1, -1] as const).map((side) => ({
      kind: 'angle' as const,
      side,
      ...atAngle(shape, direction + half * side, radius),
    })),
  )
  const aperture =
    ends.find((p) => isVisible(p) && Math.hypot(p.x - resize.x, p.y - resize.y) >= 26 / zoom) ??
    ends[0]
  return [resize, aperture]
}
