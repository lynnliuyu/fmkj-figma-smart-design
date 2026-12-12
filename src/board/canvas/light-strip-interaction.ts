import { snapStripTarget } from '../core/light-strip-path'
import type { Vec } from '../core/types'

export const SHEET_FILTERS: readonly [id: string, matrix: string][] = [
  [
    'board-sheet-warm',
    '0.96 0.03 0.00 0 0.01  0.02 0.93 0.02 0 0.00  0.00 0.02 0.86 0 -0.02  0 0 0 1 0',
  ],
  [
    'board-sheet-modern',
    '0.93 0.04 0.03 0 0.01  0.02 0.94 0.04 0 0.01  0.02 0.04 0.98 0 0.02  0 0 0 1 0',
  ],
  [
    'board-sheet-blueprint',
    '0.82 0.06 0.08 0 0.04  0.04 0.88 0.08 0 0.06  0.06 0.10 0.98 0 0.10  0 0 0 1 0',
  ],
]

export const snapAxis = (origin: Vec, p: Vec): Vec =>
  Math.abs(p.x - origin.x) > Math.abs(p.y - origin.y)
    ? { x: p.x, y: origin.y }
    : { x: origin.x, y: p.y }

export const neighborsOf = (poly: readonly Vec[], i: number) => [
  poly[(i - 1 + poly.length) % poly.length],
  poly[(i + 1) % poly.length],
]

export function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null
  return (
    !!el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable)
  )
}

/** 折线灯带拖动端点/拐点时的吸附计算（相对前/后相邻点 0°/45°/90° + 坐标对齐） */
export function snapStripVertexMove(
  orig: readonly Vec[],
  index: number,
  raw: Vec,
  opts: { shiftKey: boolean; altKey: boolean; axisTol: number },
): Vec {
  if (opts.altKey) return raw
  const anchor = index > 0 ? orig[index - 1] : orig[index + 1]
  const neighbors = [orig[index - 1], orig[index + 1]].filter((v): v is Vec => Boolean(v))
  if (!anchor) return raw
  return snapStripTarget(anchor, raw, {
    forceAngle: opts.shiftKey,
    neighbors,
    axisTol: opts.axisTol,
  }).point
}

/** 折线灯带拖拽线段中点插入新拐点时的吸附计算 */
export function snapStripMidInsert(
  orig: readonly Vec[],
  index: number,
  raw: Vec,
  opts: { shiftKey: boolean; altKey: boolean; axisTol: number },
): Vec {
  if (opts.altKey) return raw
  const a = orig[index]
  const b = orig[index + 1]
  if (!a || !b) return raw
  return snapStripTarget(a, raw, {
    forceAngle: opts.shiftKey,
    neighbors: [a, b],
    axisTol: opts.axisTol,
  }).point
}
