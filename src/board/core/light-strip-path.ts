import { clamp, distToSegment, normAngle, pointInPolygon, rotatePoint } from './geometry'
import type { AreaObj, Box, SymbolObj, Vec } from './types'

/** 折线灯带视觉与命中半宽（场景单位） */
export const STRIP_VISUAL_HALF_WIDTH = 5
/** 默认单击快速落位直线灯带的长度（场景单位，约 120u；标定图纸按 2m，夹在合理视觉范围） */
export const DEFAULT_STRIP_UNITS = 116
export const MIN_STRIP_TOTAL_LEN = 6

const round1 = (n: number) => Math.round(n * 10) / 10

export function isLightStripDevice(data: Record<string, unknown> | undefined | null): boolean {
  return data?.deviceType === 'light-strip'
}

export function isLightStripSymbol(
  o: { symbolId?: string; data?: Record<string, unknown> } | null | undefined,
): boolean {
  if (!o) return false
  return isLightStripDevice(o.data)
}

/** 解析并清洗折线灯带场景坐标路径（兼容 {x, y} 与 [x, y] 两种形态），不足 2 点返回 null，最多保留前 64 个顶点防异常畸形载荷。 */
export function parseStripPath(raw: unknown): Vec[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null
  const pts: Vec[] = []
  for (const item of raw.slice(0, 64)) {
    let x = Number.NaN
    let y = Number.NaN
    if (Array.isArray(item) && item.length >= 2) {
      x = Number(item[0])
      y = Number(item[1])
    } else if (item && typeof item === 'object') {
      const rec = item as { x?: unknown; y?: unknown }
      x = Number(rec.x)
      y = Number(rec.y)
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const prev = pts[pts.length - 1]
    if (!prev || Math.hypot(x - prev.x, y - prev.y) >= 0.5) {
      pts.push({ x: round1(x), y: round1(y) })
    }
  }
  return pts.length >= 2 ? pts : null
}

/** 读取点位携带的折线灯带路径（仅 deviceType === 'light-strip' 且有效顶点 >= 2 时返回）。 */
export function stripPathOf(
  o: { data?: Record<string, unknown> } | null | undefined,
): Vec[] | null {
  if (!o || !isLightStripDevice(o.data)) return null
  return parseStripPath(o.data?.path)
}

/**
 * 历史单点灯带（无 data.path）渲染兜底线段：
 * 以中心 (x, y) 与旋转角 angle 生成一条精致的单段发光条，100% 兼容旧项目且彻底告别小贴纸。
 */
export function fallbackStripPath(
  o: Pick<SymbolObj, 'x' | 'y' | 'angle' | 'sizeCm' | 'real'>,
  mmPerUnit: number | null,
  symbolSize: number,
): Vec[] {
  const len =
    o.real && o.sizeCm && mmPerUnit
      ? clamp((o.sizeCm[0] * 10) / mmPerUnit, 24, 600)
      : Math.max(48, symbolSize * 2.1)
  const half = len / 2
  const dx = Math.cos(o.angle || 0) * half
  const dy = Math.sin(o.angle || 0) * half
  return [
    { x: round1(o.x - dx), y: round1(o.y - dy) },
    { x: round1(o.x + dx), y: round1(o.y + dy) },
  ]
}

/** 折线总长度（场景单位） */
export function polylineLength(pts: readonly Vec[]): number {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  }
  return total
}

/** 折线弧长中点 + 主方向角（最长线段朝向，供 x/y/angle 与 3D 向后兼容） */
export function polylineAnchor(pts: readonly Vec[]): {
  point: Vec
  angle: number
  labelPoint: Vec
} {
  if (pts.length < 2) {
    const p = pts[0] ?? { x: 0, y: 0 }
    return { point: p, angle: 0, labelPoint: p }
  }
  let total = 0
  let longestIdx = 0
  let longestLen = -1
  const segLens: number[] = []
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    segLens.push(len)
    total += len
    if (len > longestLen) {
      longestLen = len
      longestIdx = i - 1
    }
  }

  const longestA = pts[longestIdx]
  const longestB = pts[longestIdx + 1]
  const angle = normAngle(Math.atan2(longestB.y - longestA.y, longestB.x - longestA.x))

  const half = total / 2
  let acc = 0
  let mid: Vec = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i]
    if (acc + len >= half && len > 1e-6) {
      const t = (half - acc) / len
      mid = {
        x: round1(pts[i].x + (pts[i + 1].x - pts[i].x) * t),
        y: round1(pts[i].y + (pts[i + 1].y - pts[i].y) * t),
      }
      break
    }
    acc += len
  }

  const labelPoint: Vec = {
    x: round1((longestA.x + longestB.x) / 2),
    y: round1((longestA.y + longestB.y) / 2),
  }

  return { point: mid, angle, labelPoint }
}

/** 折线外接框（可外扩 pad） */
export function polylineBounds(pts: readonly Vec[], pad = STRIP_VISUAL_HALF_WIDTH): Box {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const q of pts) {
    if (q.x < x0) x0 = q.x
    if (q.y < y0) y0 = q.y
    if (q.x > x1) x1 = q.x
    if (q.y > y1) y1 = q.y
  }
  return {
    x: x0 - pad,
    y: y0 - pad,
    w: Math.max(1, x1 - x0 + pad * 2),
    h: Math.max(1, y1 - y0 + pad * 2),
  }
}

/** 每条线段的中点（用于选中后拖拽插入新拐点） */
export function polylineMidpoints(pts: readonly Vec[]): Vec[] {
  const mids: Vec[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    mids.push({
      x: (pts[i].x + pts[i + 1].x) / 2,
      y: (pts[i].y + pts[i + 1].y) / 2,
    })
  }
  return mids
}

/** 点到折线的最短距离 */
export function distToPolyline(p: Vec, pts: readonly Vec[]): number {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]))
  }
  return best
}

/** 标定图纸时格式化灯带总长度（如 3.6m）；未标定时返回 null。 */
export function formatStripLength(units: number, mmPerUnit: number | null): string | null {
  if (!mmPerUnit || !(mmPerUnit > 0) || !Number.isFinite(units) || units <= 0) return null
  const meters = (units * mmPerUnit) / 1000
  if (meters < 0.05) return `${Math.round(units * mmPerUnit)}mm`
  return `${(Math.round(meters * 10) / 10).toFixed(1)}m`
}

/** 0° / 45° / 90° 贴墙正交角度吸附 + 相邻顶点轴向对齐 */
export function snapStripTarget(
  origin: Vec,
  raw: Vec,
  opts: {
    forceAngle?: boolean
    disableSnap?: boolean
    neighbors?: readonly Vec[]
    axisTol?: number
  } = {},
): { point: Vec; snappedDeg: number | null } {
  if (opts.disableSnap) return { point: raw, snappedDeg: null }

  const dx = raw.x - origin.x
  const dy = raw.y - origin.y
  const dist = Math.hypot(dx, dy)
  if (dist < 1e-3) return { point: raw, snappedDeg: null }

  // 1. 0° / 45° / 90° 角度吸附（Shift 强制锁定，否则进入 ±10° 磁吸区即吸附）
  const stepRad = Math.PI / 4
  const rawAngle = Math.atan2(dy, dx)
  const nearestStep = Math.round(rawAngle / stepRad)
  const targetRad = nearestStep * stepRad
  const diffDeg = Math.abs(((rawAngle - targetRad) * 180) / Math.PI)
  let pt = raw
  let snappedDeg: number | null = null

  if (opts.forceAngle || diffDeg <= 10) {
    // 沿吸附方向投影长度，保持鼠标手感自然跟手
    const proj = dx * Math.cos(targetRad) + dy * Math.sin(targetRad)
    const len = Math.max(0, proj)
    pt = {
      x: origin.x + Math.cos(targetRad) * len,
      y: origin.y + Math.sin(targetRad) * len,
    }
    snappedDeg = (((nearestStep * 45) % 180) + 180) % 180
  }

  // 2. 非强制斜角时，额外支持对齐已有顶点/墙线的水平或垂直坐标
  const tol = opts.axisTol ?? 0
  if (tol > 0 && opts.neighbors?.length && (snappedDeg === null || snappedDeg % 90 === 0)) {
    let bx = tol
    let by = tol
    let sx = pt.x
    let sy = pt.y
    for (const n of opts.neighbors) {
      const nx = Math.abs(n.x - pt.x)
      if (nx < bx && snappedDeg !== 90) {
        bx = nx
        sx = n.x
      }
      const ny = Math.abs(n.y - pt.y)
      if (ny < by && snappedDeg !== 0) {
        by = ny
        sy = n.y
      }
    }
    pt = { x: sx, y: sy }
  }

  return { point: { x: round1(pt.x), y: round1(pt.y) }, snappedDeg }
}

/**
 * 单击快速落位默认贴墙直线灯带：
 * 若点击位置在某个房间区域内或靠近某条房间墙边，则自动沿最近墙边平行生成一条贴墙直线段；
 * 否则以点击位置为中心水平落一条默认直线段。
 */
export function buildDefaultWallStripPath(
  at: Vec,
  areas: readonly AreaObj[],
  mmPerUnit: number | null,
): Vec[] {
  const desiredLen =
    mmPerUnit && mmPerUnit > 0 ? clamp(2200 / mmPerUnit, 56, 200) : DEFAULT_STRIP_UNITS

  const roomPoly = (a: AreaObj): Vec[] =>
    a.poly && a.poly.length >= 3
      ? a.poly
      : [
          { x: a.x, y: a.y },
          { x: a.x + a.w, y: a.y },
          { x: a.x + a.w, y: a.y + a.h },
          { x: a.x, y: a.y + a.h },
        ]

  // 找到包含该点的最小面积房间，或距离 28u 内最近的墙边
  let bestEdge: { a: Vec; b: Vec; dist: number; len: number } | null = null
  const candidateAreas = areas.filter((area) => pointInPolygon(at, roomPoly(area)))
  const pool = candidateAreas.length > 0 ? candidateAreas : areas

  for (const area of pool) {
    const poly = roomPoly(area)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 36) continue
      const d = distToSegment(at, a, b)
      if (candidateAreas.length === 0 && d > 36) continue
      if (!bestEdge || d < bestEdge.dist) {
        bestEdge = { a, b, dist: d, len }
      }
    }
  }

  if (bestEdge) {
    const ux = (bestEdge.b.x - bestEdge.a.x) / bestEdge.len
    const uy = (bestEdge.b.y - bestEdge.a.y) / bestEdge.len
    const span = Math.min(desiredLen, Math.max(40, bestEdge.len * 0.65))
    const half = span / 2
    return [
      { x: round1(at.x - ux * half), y: round1(at.y - uy * half) },
      { x: round1(at.x + ux * half), y: round1(at.y + uy * half) },
    ]
  }

  const half = desiredLen / 2
  return [
    { x: round1(at.x - half), y: round1(at.y) },
    { x: round1(at.x + half), y: round1(at.y) },
  ]
}

/** 用新折线同步 SymbolObj 的 x/y（中点）、angle（主方向）与 data.path */
export function withStripPath(o: SymbolObj, rawPath: readonly Vec[]): SymbolObj | null {
  const pts = rawPath.map((q) => ({ x: round1(q.x), y: round1(q.y) }))
  if (pts.length < 2 || polylineLength(pts) < MIN_STRIP_TOTAL_LEN) return null
  const { point, angle } = polylineAnchor(pts)
  return {
    ...o,
    x: point.x,
    y: point.y,
    angle,
    data: { ...o.data, path: pts },
  }
}

/** 平移折线灯带的全部顶点 */
export function translateStripPath(pts: readonly Vec[], dx: number, dy: number): Vec[] {
  return pts.map((q) => ({ x: round1(q.x + dx), y: round1(q.y + dy) }))
}

/** 绕中心旋转折线灯带的全部顶点 */
export function rotateStripPath(pts: readonly Vec[], center: Vec, deltaRad: number): Vec[] {
  return pts.map((q) => {
    const r = rotatePoint(q, center, deltaRad)
    return { x: round1(r.x), y: round1(r.y) }
  })
}
