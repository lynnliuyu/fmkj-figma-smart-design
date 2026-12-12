import { polylineAnchor } from '@/board/core/light-strip-path'
import type { Vec } from '@/board/core/types'
import type { NormPoint } from '@/lib/point-map-smart-vision-prompt'

export type VisionRoomPoly = {
  poly: NormPoint[]
  bbox: [number, number, number, number]
  interiorAnchor: NormPoint
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
const round4 = (n: number) => Number(n.toFixed(4))

export function pointInNormPoly(poly: ReadonlyArray<NormPoint>, x: number, y: number): boolean {
  if (poly.length < 3) return false
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay)
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1)
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export function minDistToPolyBoundary(
  poly: ReadonlyArray<NormPoint>,
  x: number,
  y: number,
): number {
  if (poly.length < 2) return 0
  let best = Number.POSITIVE_INFINITY
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]
    const [bx, by] = poly[i]
    const d = distPointToSegment(x, y, ax, ay, bx, by)
    if (d < best) best = d
  }
  return best
}

export function polygonBounds(poly: ReadonlyArray<NormPoint>): [number, number, number, number] {
  let minX = 1
  let minY = 1
  let maxX = 0
  let maxY = 0
  for (const [x, y] of poly) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return [minX, minY, maxX, maxY]
}

export function polygonArea(poly: ReadonlyArray<NormPoint>): number {
  if (poly.length < 3) return 0
  let sum = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]
  }
  return Math.abs(sum) / 2
}

/** 计算多边形内部最稳健的锚点（兼容 L 形/凹多边形，保证严格落在多边形内部）。 */
export function computeInteriorAnchor(poly: ReadonlyArray<NormPoint>): NormPoint {
  const [minX, minY, maxX, maxY] = polygonBounds(poly)
  const w = Math.max(1e-4, maxX - minX)
  const h = Math.max(1e-4, maxY - minY)

  let cx = 0
  let cy = 0
  for (const [x, y] of poly) {
    cx += x
    cy += y
  }
  cx /= poly.length
  cy /= poly.length

  let best: NormPoint = [cx, cy]
  let bestClearance = pointInNormPoly(poly, cx, cy) ? minDistToPolyBoundary(poly, cx, cy) : -1

  const steps = 9
  for (let ix = 1; ix < steps; ix++) {
    const tx = minX + (w * ix) / steps
    for (let iy = 1; iy < steps; iy++) {
      const ty = minY + (h * iy) / steps
      if (!pointInNormPoly(poly, tx, ty)) continue
      const clearance = minDistToPolyBoundary(poly, tx, ty)
      if (clearance > bestClearance) {
        bestClearance = clearance
        best = [tx, ty]
      }
    }
  }
  return best
}

const MIN_STRIP_NORM_LEN = 0.025
const DEDUPE_NORM_DIST = 0.005

/** 解析 AI 返回的灯带归一化折线路径（兼容 path / stripPath / points，元素兼容 [x,y] 或 {x,y}） */
export function parseRawVisionStripPath(rec: Record<string, unknown>): NormPoint[] | null {
  const raw = Array.isArray(rec.path)
    ? rec.path
    : Array.isArray(rec.stripPath)
      ? rec.stripPath
      : Array.isArray(rec.points)
        ? rec.points
        : null
  if (!raw || raw.length < 2) return null

  const pts: NormPoint[] = []
  for (const item of raw.slice(0, 12)) {
    let x = Number.NaN
    let y = Number.NaN
    if (Array.isArray(item) && item.length >= 2) {
      x = Number(item[0])
      y = Number(item[1])
    } else if (item && typeof item === 'object') {
      const o = item as { x?: unknown; y?: unknown }
      x = Number(o.x)
      y = Number(o.y)
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) continue
    const nx = clamp(x, 0.01, 0.99)
    const ny = clamp(y, 0.01, 0.99)
    const prev = pts[pts.length - 1]
    if (!prev || Math.hypot(nx - prev[0], ny - prev[1]) >= DEDUPE_NORM_DIST) {
      pts.push([nx, ny])
    }
  }
  return pts.length >= 2 ? pts : null
}

/** 计算归一化折线总长度 */
export function normPolylineLength(pts: ReadonlyArray<NormPoint>): number {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  }
  return total
}

/** 归一化折线的弧长中点 */
export function normPolylineMidpoint(pts: ReadonlyArray<NormPoint>): NormPoint {
  if (pts.length === 0) return [0.5, 0.5]
  if (pts.length === 1) return pts[0]
  const total = normPolylineLength(pts)
  if (total <= 1e-6) return pts[0]
  const half = total / 2
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (acc + len >= half && len > 1e-6) {
      const t = (half - acc) / len
      return [round4(a[0] + (b[0] - a[0]) * t), round4(a[1] + (b[1] - a[1]) * t)]
    }
    acc += len
  }
  return pts[pts.length - 1]
}

/** 将单个折点严格钳制在所属房间多边形内（留出细腻的贴墙内缩余量） */
function clampStripVertexInRoom(
  room: VisionRoomPoly,
  rawX: number,
  rawY: number,
  inset: number,
): NormPoint {
  const x = clamp(rawX, 0.012, 0.988)
  const y = clamp(rawY, 0.012, 0.988)
  const [ax, ay] = room.interiorAnchor

  if (pointInNormPoly(room.poly, x, y) && minDistToPolyBoundary(room.poly, x, y) >= inset) {
    return [round4(x), round4(y)]
  }

  if (pointInNormPoly(room.poly, x, y)) {
    for (const t of [0.08, 0.16, 0.3, 0.5, 0.75, 1]) {
      const tx = x + (ax - x) * t
      const ty = y + (ay - y) * t
      if (
        pointInNormPoly(room.poly, tx, ty) &&
        (minDistToPolyBoundary(room.poly, tx, ty) >= inset || t === 1)
      ) {
        return [round4(tx), round4(ty)]
      }
    }
    return [round4(ax), round4(ay)]
  }

  // 点在房间外：沿 (x, y) → interiorAnchor 二分找到入点，再轻推 inset 进房间
  let lo = 0
  let hi = 1
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    const mx = x + (ax - x) * mid
    const my = y + (ay - y) * mid
    if (pointInNormPoly(room.poly, mx, my)) hi = mid
    else lo = mid
  }
  const segLen = Math.hypot(ax - x, ay - y)
  const extraT = segLen > 1e-4 ? Math.min(1 - hi, (inset * 1.15) / segLen) : 0
  const finalT = clamp(hi + extraT, 0, 1)
  const cx = clamp(x + (ax - x) * finalT, 0.012, 0.988)
  const cy = clamp(y + (ay - y) * finalT, 0.012, 0.988)
  if (pointInNormPoly(room.poly, cx, cy)) return [round4(cx), round4(cy)]
  return [round4(ax), round4(ay)]
}

/** 校核整条折线的每段采样点是否落在凹多边形房间内，避免跨墙穿出 */
function ensureSegmentsInsideRoom(
  room: VisionRoomPoly,
  pts: ReadonlyArray<NormPoint>,
): NormPoint[] {
  const [ax, ay] = room.interiorAnchor
  const out = pts.map(([x, y]): NormPoint => [x, y])
  for (let pass = 0; pass < 3; pass++) {
    let adjusted = false
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1]
      const b = out[i]
      let crossesOut = false
      for (const s of [0.25, 0.5, 0.75]) {
        const mx = a[0] + (b[0] - a[0]) * s
        const my = a[1] + (b[1] - a[1]) * s
        if (!pointInNormPoly(room.poly, mx, my)) {
          crossesOut = true
          break
        }
      }
      if (crossesOut) {
        out[i - 1] = [round4(a[0] + (ax - a[0]) * 0.25), round4(a[1] + (ay - a[1]) * 0.25)]
        out[i] = [round4(b[0] + (ax - b[0]) * 0.25), round4(b[1] + (ay - b[1]) * 0.25)]
        adjusted = true
      }
    }
    if (!adjusted) break
  }
  return out
}

/**
 * 当 AI 仅返回单点 (x, y) 时，沿所属房间多边形最近墙边自动生成一条贴墙发光灯带线段，
 * 确保绝不退回「LED ▬」小贴纸且严格位于所属房间内部。
 */
export function buildWallHuggingStripInRoom(
  room: VisionRoomPoly,
  anchorX: number,
  anchorY: number,
): NormPoint[] {
  const poly = room.poly
  const [minX, minY, maxX, maxY] = room.bbox
  const minDim = Math.max(0.02, Math.min(maxX - minX, maxY - minY))
  const inset = clamp(minDim * 0.09, 0.008, 0.022)

  type EdgeCand = {
    a: NormPoint
    b: NormPoint
    len: number
    dist: number
    tProj: number
  }
  let best: EdgeCand | null = null
  let fallbackLongest: EdgeCand | null = null

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) continue
    const tProj = clamp(((anchorX - a[0]) * dx + (anchorY - a[1]) * dy) / (len * len), 0, 1)
    const px = a[0] + tProj * dx
    const py = a[1] + tProj * dy
    const dist = Math.hypot(anchorX - px, anchorY - py)
    const cand: EdgeCand = { a, b, len, dist, tProj }
    if (!fallbackLongest || len > fallbackLongest.len) fallbackLongest = cand
    if (len >= 0.045 && (!best || dist < best.dist)) best = cand
  }

  const edge = best ?? fallbackLongest
  if (!edge) {
    const [ax, ay] = room.interiorAnchor
    const half = Math.min(0.05, Math.max(0.015, (maxX - minX) * 0.25))
    return [
      [round4(ax - half), round4(ay)],
      [round4(ax + half), round4(ay)],
    ]
  }

  const ux = (edge.b[0] - edge.a[0]) / edge.len
  const uy = (edge.b[1] - edge.a[1]) / edge.len
  // 测试法线两侧，选真正指向房间多边形内部的一侧
  const n1x = -uy
  const n1y = ux
  const midEdgeX = edge.a[0] + ux * edge.len * edge.tProj
  const midEdgeY = edge.a[1] + uy * edge.len * edge.tProj
  const probeStep = Math.min(inset, 0.01)
  const n1Inside = pointInNormPoly(poly, midEdgeX + n1x * probeStep, midEdgeY + n1y * probeStep)
  const n2Inside = pointInNormPoly(poly, midEdgeX - n1x * probeStep, midEdgeY - n1y * probeStep)
  let nx = n1x
  let ny = n1y
  if (!n1Inside && n2Inside) {
    nx = -n1x
    ny = -n1y
  } else if (!n1Inside && !n2Inside) {
    const toAnchorX = room.interiorAnchor[0] - midEdgeX
    const toAnchorY = room.interiorAnchor[1] - midEdgeY
    if (toAnchorX * n1x + toAnchorY * n1y < 0) {
      nx = -n1x
      ny = -n1y
    }
  }

  const cornerMargin = Math.min(edge.len * 0.16, Math.max(0.012, inset * 1.1))
  const usable = Math.max(0.02, edge.len - cornerMargin * 2)
  const desiredSpan = clamp(edge.len * 0.58, 0.055, 0.24)
  const span = Math.min(usable, desiredSpan)
  const centerDist = clamp(
    edge.tProj * edge.len,
    cornerMargin + span / 2,
    edge.len - cornerMargin - span / 2,
  )

  for (const scale of [1, 0.75, 0.5, 0.35]) {
    const half = (span * scale) / 2
    const sDist = Math.max(cornerMargin, centerDist - half)
    const eDist = Math.min(edge.len - cornerMargin, centerDist + half)
    const p1: NormPoint = [
      round4(edge.a[0] + ux * sDist + nx * inset),
      round4(edge.a[1] + uy * sDist + ny * inset),
    ]
    const p2: NormPoint = [
      round4(edge.a[0] + ux * eDist + nx * inset),
      round4(edge.a[1] + uy * eDist + ny * inset),
    ]
    const pm: NormPoint = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2]
    if (
      pointInNormPoly(poly, p1[0], p1[1]) &&
      pointInNormPoly(poly, p2[0], p2[1]) &&
      pointInNormPoly(poly, pm[0], pm[1]) &&
      Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) >= 0.018
    ) {
      return [p1, p2]
    }
  }

  // 极端狭窄异形房间兜底：沿室内锚点取短段并严格钳制在房间内
  const [ax, ay] = room.interiorAnchor
  const half = Math.min(0.035, minDim * 0.32)
  return [
    clampStripVertexInRoom(room, ax - ux * half, ay - uy * half, 0.004),
    clampStripVertexInRoom(room, ax + ux * half, ay + uy * half, 0.004),
  ]
}

/**
 * 解析、钳制并生成视觉 AI 灯带折线路径：
 * - AI 已给出合法 path (>=2 点) → 严格钳制在所属房间多边形内并去重校验；
 * - AI 仅返回单点或路径退化 → 自动沿所属房间最近墙边生成贴墙直线段；
 * - 同时输出归一化坐标与画布坐标，以及精确弧长中点与主段朝向角。
 */
export function resolveVisionLightStrip(opts: {
  rec: Record<string, unknown>
  room: VisionRoomPoly
  anchorX: number
  anchorY: number
  sheetX: number
  sheetY: number
  sheetWidth: number
  sheetHeight: number
  isOriginal?: boolean
}): {
  x: number
  y: number
  path: NormPoint[]
  canvasX: number
  canvasY: number
  canvasPath: Vec[]
  angle: number
} {
  const { room, sheetX, sheetY, sheetWidth, sheetHeight } = opts
  const [minX, minY, maxX, maxY] = room.bbox
  const minDim = Math.max(0.02, Math.min(maxX - minX, maxY - minY))
  const inset = Math.min(opts.isOriginal ? 0.003 : 0.006, minDim * 0.1)

  const rawPath = parseRawVisionStripPath(opts.rec)
  let normPath: NormPoint[] | null = null

  if (rawPath) {
    const clamped: NormPoint[] = []
    for (const [rx, ry] of rawPath) {
      const pt = clampStripVertexInRoom(room, rx, ry, inset)
      const prev = clamped[clamped.length - 1]
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= DEDUPE_NORM_DIST) {
        clamped.push(pt)
      }
    }
    if (clamped.length >= 2) {
      const safe = ensureSegmentsInsideRoom(room, clamped)
      if (normPolylineLength(safe) >= MIN_STRIP_NORM_LEN) {
        normPath = safe
      }
    }
  }

  if (!normPath) {
    normPath = buildWallHuggingStripInRoom(room, opts.anchorX, opts.anchorY)
  }

  const [midX, midY] = normPolylineMidpoint(normPath)
  const canvasPath: Vec[] = normPath.map(([nx, ny]) => ({
    x: Math.round((sheetX + nx * sheetWidth) * 10) / 10,
    y: Math.round((sheetY + ny * sheetHeight) * 10) / 10,
  }))
  const { point: midCanvas, angle } = polylineAnchor(canvasPath)

  return {
    x: round4(midX),
    y: round4(midY),
    path: normPath,
    canvasX: Math.round(midCanvas.x),
    canvasY: Math.round(midCanvas.y),
    canvasPath,
    angle,
  }
}
