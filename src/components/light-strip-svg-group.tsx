import { polylineAnchor } from '@/board/core/light-strip-path'
import type { Vec } from '@/board/core/types'
import { polylinePathD, stripEndcapSegments } from '@/lib/light-strip-svg'

/** 将相对底图 0–1 的折线灯带（或历史单点）转换为目标画幅 W × H 的场景顶点数组。 */
export function resolveNormStripPoints(
  pt: { rx: number; ry: number; angle?: number; stripPath?: [number, number][] },
  W: number,
  H: number,
  fallbackLenRatio = 0.055,
): Vec[] {
  if (pt.stripPath && pt.stripPath.length >= 2) {
    return pt.stripPath.map(([nx, ny]) => ({ x: nx * W, y: ny * H }))
  }
  const cx = pt.rx * W
  const cy = pt.ry * H
  const half = (W * fallbackLenRatio) / 2
  const a = typeof pt.angle === 'number' && Number.isFinite(pt.angle) ? pt.angle : 0
  const dx = Math.cos(a) * half
  const dy = Math.sin(a) * half
  return [
    { x: cx - dx, y: cy - dy },
    { x: cx + dx, y: cy + dy },
  ]
}

export function formatMmMeters(mm: number | null | undefined): string | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null
  const m = mm / 1000
  if (m < 0.05) return `${Math.round(mm)}mm`
  return `${(Math.round(m * 10) / 10).toFixed(1)}m`
}

/** 服务端 / 客户端通用的折线发光灯带 SVG 渲染节点（供分享页、打印图、方案幻灯片共用）。 */
export function LightStripSvgGroup({
  pts,
  widthScale = 1,
  highlighted = false,
  lengthMm = null,
}: {
  pts: readonly Vec[]
  widthScale?: number
  highlighted?: boolean
  lengthMm?: number | null
}) {
  if (pts.length < 2) return null
  const s = widthScale
  const d = polylinePathD(pts)
  const caps = stripEndcapSegments(pts, 4.6 * s)
  const lengthLabel = formatMmMeters(lengthMm)
  const { labelPoint } = polylineAnchor(pts)

  return (
    <g data-share-light-strip="true">
      {highlighted ? (
        <path
          d={d}
          fill="none"
          className="stroke-primary/30"
          strokeWidth={15 * s}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      <path
        d={d}
        fill="none"
        stroke="#f59e0b"
        strokeOpacity={0.2}
        strokeWidth={11.5 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#fbbf24"
        strokeOpacity={0.38}
        strokeWidth={6.6 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#b45309"
        strokeOpacity={0.94}
        strokeWidth={3.6 * s}
        strokeLinecap="butt"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#f59e0b"
        strokeOpacity={0.98}
        strokeWidth={2.5 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#fef9c3"
        strokeOpacity={0.98}
        strokeWidth={1.3 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {pts.slice(1, -1).map((pt, i) => (
        <circle
          key={`b-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={2.1 * s}
          fill="#fef08a"
          stroke="#92400e"
          strokeWidth={1.1 * s}
        />
      ))}
      {caps.map((c, i) => (
        <g key={`c-${i}`}>
          <line
            x1={c.x1}
            y1={c.y1}
            x2={c.x2}
            y2={c.y2}
            stroke="#ffffff"
            strokeOpacity={0.9}
            strokeWidth={3.4 * s}
            strokeLinecap="round"
          />
          <line
            x1={c.x1}
            y1={c.y1}
            x2={c.x2}
            y2={c.y2}
            stroke="#92400e"
            strokeWidth={1.8 * s}
            strokeLinecap="round"
          />
        </g>
      ))}
      {lengthLabel ? (
        <text
          x={labelPoint.x}
          y={labelPoint.y - 7 * s}
          textAnchor="middle"
          fontSize={9 * s}
          fontWeight={700}
          fill="#92400e"
          stroke="#ffffff"
          strokeWidth={2.8 * s}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {lengthLabel}
        </text>
      ) : null}
    </g>
  )
}
