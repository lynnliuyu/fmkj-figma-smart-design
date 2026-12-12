import type { Vec } from '@/board/core/types'

const fmt = (n: number) => String(Number(n.toFixed(2)))

export function polylinePointsAttr(pts: readonly Vec[]): string {
  return pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ')
}

export function polylinePathD(pts: readonly Vec[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ')
}

export type Segment2D = { x1: number; y1: number; x2: number; y2: number }

/** 起止垂直封头线段（垂直于首段起点方向与末段终点方向） */
export function stripEndcapSegments(pts: readonly Vec[], halfLen: number): Segment2D[] {
  if (pts.length < 2) return []
  const makeCap = (anchor: Vec, other: Vec): Segment2D | null => {
    const dx = other.x - anchor.x
    const dy = other.y - anchor.y
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) return null
    const nx = -dy / len
    const ny = dx / len
    return {
      x1: anchor.x - nx * halfLen,
      y1: anchor.y - ny * halfLen,
      x2: anchor.x + nx * halfLen,
      y2: anchor.y + ny * halfLen,
    }
  }
  const caps: Segment2D[] = []
  const first = makeCap(pts[0], pts[1])
  if (first) caps.push(first)
  const last = makeCap(pts[pts.length - 1], pts[pts.length - 2])
  if (last) caps.push(last)
  return caps
}

/** 计算折线左右平行偏移路径（供 CAD 双平行线渲染，带斜接尖角限幅） */
export function offsetPolyline(pts: readonly Vec[], offset: number): Vec[] {
  if (pts.length < 2) return [...pts]
  const normals: Vec[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x
    const dy = pts[i + 1].y - pts[i].y
    const len = Math.hypot(dx, dy) || 1
    normals.push({ x: -dy / len, y: dx / len })
  }
  const out: Vec[] = []
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    if (i === 0) {
      out.push({ x: p.x + normals[0].x * offset, y: p.y + normals[0].y * offset })
    } else if (i === pts.length - 1) {
      const n = normals[normals.length - 1]
      out.push({ x: p.x + n.x * offset, y: p.y + n.y * offset })
    } else {
      const n1 = normals[i - 1]
      const n2 = normals[i]
      const bx = n1.x + n2.x
      const by = n1.y + n2.y
      const blen = Math.hypot(bx, by)
      if (blen < 1e-3) {
        out.push({ x: p.x + n2.x * offset, y: p.y + n2.y * offset })
      } else {
        const ux = bx / blen
        const uy = by / blen
        const denom = Math.max(0.42, ux * n1.x + uy * n1.y)
        const scale = Math.min(2.2, 1 / denom) * offset
        out.push({ x: p.x + ux * scale, y: p.y + uy * scale })
      }
    }
  }
  return out
}

/** CAD 折线灯带中间的短斜节（按固定间距沿各线段生成 45° 短斜杠） */
export function stripCadHatchSegments(
  pts: readonly Vec[],
  halfGap: number,
  spacing = 14,
): Segment2D[] {
  const ticks: Segment2D[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len < spacing * 0.9) continue
    const tx = dx / len
    const ty = dy / len
    const nx = -ty
    const ny = tx
    const count = Math.max(1, Math.floor((len - spacing * 0.6) / spacing))
    const step = len / (count + 1)
    for (let k = 1; k <= count; k++) {
      const d = step * k
      const cx = a.x + tx * d
      const cy = a.y + ty * d
      const slant = halfGap * 0.85
      ticks.push({
        x1: cx - nx * halfGap - tx * slant,
        y1: cy - ny * halfGap - ty * slant,
        x2: cx + nx * halfGap + tx * slant,
        y2: cy + ny * halfGap + ty * slant,
      })
    }
  }
  return ticks
}

export type LightStripSvgOptions = {
  cad?: boolean
  /** 视觉线宽缩放倍数（画板场景坐标 1200×800 默认为 1；PlanFigure 2400×1600 可传 2） */
  widthScale?: number
  opacity?: number
  lengthLabel?: string | null
  labelPoint?: Vec | null
}

const escXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** 生成折线发光灯带的纯 SVG 片段（供 export.ts PNG/SVG 导出使用，与画布渲染完全一致）。 */
export function renderLightStripSvgMarkup(
  pts: readonly Vec[],
  opts: LightStripSvgOptions = {},
): string {
  if (pts.length < 2) return ''
  const s = opts.widthScale ?? 1
  const d = polylinePathD(pts)
  const opAttr = opts.opacity != null && opts.opacity < 1 ? ` opacity="${fmt(opts.opacity)}"` : ''
  const pieces: string[] = []

  if (opts.cad) {
    const gap = 2.1 * s
    const left = polylinePathD(offsetPolyline(pts, gap))
    const right = polylinePathD(offsetPolyline(pts, -gap))
    const caps = stripEndcapSegments(pts, 4.6 * s)
    const ticks = stripCadHatchSegments(pts, gap, 13 * s)
    pieces.push(
      `<path d="${left}" fill="none" stroke="#1f2937" stroke-width="${fmt(1.25 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="${right}" fill="none" stroke="#1f2937" stroke-width="${fmt(1.25 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    for (const c of caps) {
      pieces.push(
        `<line x1="${fmt(c.x1)}" y1="${fmt(c.y1)}" x2="${fmt(c.x2)}" y2="${fmt(c.y2)}" stroke="#1f2937" stroke-width="${fmt(1.55 * s)}" stroke-linecap="round"/>`,
      )
    }
    for (const t of ticks) {
      pieces.push(
        `<line x1="${fmt(t.x1)}" y1="${fmt(t.y1)}" x2="${fmt(t.x2)}" y2="${fmt(t.y2)}" stroke="#1f2937" stroke-width="${fmt(1.05 * s)}" stroke-linecap="round"/>`,
      )
    }
  } else {
    const caps = stripEndcapSegments(pts, 4.6 * s)
    // 1. 柔和线性洗墙光晕（极低不透明度，绝不压盖底图墙线）
    pieces.push(
      `<path d="${d}" fill="none" stroke="#f59e0b" stroke-opacity="0.18" stroke-width="${fmt(11.5 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="${d}" fill="none" stroke="#fbbf24" stroke-opacity="0.34" stroke-width="${fmt(6.6 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    // 2. 主发光灯槽外沿 + 高亮暖金灯芯
    pieces.push(
      `<path d="${d}" fill="none" stroke="#b45309" stroke-opacity="0.92" stroke-width="${fmt(3.6 * s)}" stroke-linecap="butt" stroke-linejoin="round"/>`,
      `<path d="${d}" fill="none" stroke="#f59e0b" stroke-opacity="0.96" stroke-width="${fmt(2.5 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="${d}" fill="none" stroke="#fef9c3" stroke-opacity="0.98" stroke-width="${fmt(1.3 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    // 3. 折角连接点（L / U 型拐点）
    for (let i = 1; i < pts.length - 1; i++) {
      pieces.push(
        `<circle cx="${fmt(pts[i].x)}" cy="${fmt(pts[i].y)}" r="${fmt(2.1 * s)}" fill="#fef08a" stroke="#92400e" stroke-width="${fmt(1.1 * s)}"/>`,
      )
    }
    // 4. 起止垂直封头（带白边护底）
    for (const c of caps) {
      pieces.push(
        `<line x1="${fmt(c.x1)}" y1="${fmt(c.y1)}" x2="${fmt(c.x2)}" y2="${fmt(c.y2)}" stroke="#ffffff" stroke-opacity="0.9" stroke-width="${fmt(3.4 * s)}" stroke-linecap="round"/>`,
        `<line x1="${fmt(c.x1)}" y1="${fmt(c.y1)}" x2="${fmt(c.x2)}" y2="${fmt(c.y2)}" stroke="#92400e" stroke-width="${fmt(1.8 * s)}" stroke-linecap="round"/>`,
      )
    }
  }

  if (opts.lengthLabel && opts.labelPoint) {
    const fs = 8.5 * s
    pieces.push(
      `<text x="${fmt(opts.labelPoint.x)}" y="${fmt(opts.labelPoint.y - 6.5 * s)}" text-anchor="middle" font-size="${fmt(fs)}" font-weight="700" fill="${opts.cad ? '#1f2937' : '#92400e'}" stroke="#ffffff" stroke-width="${fmt(2.6 * s)}" paint-order="stroke" stroke-linejoin="round" font-family="system-ui,sans-serif">${escXml(opts.lengthLabel)}</text>`,
    )
  }

  return `<g${opAttr}>${pieces.join('')}</g>`
}
