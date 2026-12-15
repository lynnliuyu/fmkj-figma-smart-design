import type { Twin3dOpeningSpec, Twin3dVec2Mm, Twin3dWallSpec } from '@/lib/twin3d-payload'

export type Vec2Num = readonly [number, number]

export function polygonBounds(points: Iterable<Vec2Num>) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY }
}

export function signedPolygonArea2(poly: readonly Vec2Num[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]
    const [x2, y2] = poly[(i + 1) % poly.length]
    sum += x1 * y2 - y1 * x2
  }
  return sum
}

export const polygonAreaMm2 = (poly: readonly Vec2Num[]): number =>
  Math.abs(signedPolygonArea2(poly)) * 0.5

export interface OpeningSpan2D {
  type: Twin3dOpeningSpec['type']
  isDoor: boolean
  wallId: string
  start: Twin3dVec2Mm
  end: Twin3dVec2Mm
}

export function buildOpeningSpans(
  walls: readonly Twin3dWallSpec[],
  openings: readonly Twin3dOpeningSpec[],
): OpeningSpan2D[] {
  const byId = new Map(walls.map((w) => [w.id, w]))
  const spans: OpeningSpan2D[] = []
  for (const op of openings) {
    const w = byId.get(op.wallId)
    if (!w) continue
    const dx = w.end[0] - w.start[0]
    const dy = w.end[1] - w.start[1]
    const len = Math.hypot(dx, dy)
    if (len < 1) continue
    const width = op.width ?? (op.type.includes('window') ? 1500 : 900)
    const t0 = Math.max(0, op.offsetAlongWall - width * 0.5) / len
    const t1 = Math.min(len, op.offsetAlongWall + width * 0.5) / len
    spans.push({
      type: op.type,
      isDoor: !op.type.includes('window'),
      wallId: op.wallId,
      start: [w.start[0] + dx * t0, w.start[1] + dy * t0],
      end: [w.start[0] + dx * t1, w.start[1] + dy * t1],
    })
  }
  return spans
}
