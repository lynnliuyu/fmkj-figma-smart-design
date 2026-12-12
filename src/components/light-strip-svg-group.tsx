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

const GLOW_STROKE_LAYERS: ReadonlyArray<{
  stroke: string
  opacity: number
  width: number
  cap: 'round' | 'butt'
}> = [
  { stroke: '#f59e0b', opacity: 0.2, width: 11.5, cap: 'round' },
  { stroke: '#fbbf24', opacity: 0.38, width: 6.6, cap: 'round' },
  { stroke: '#b45309', opacity: 0.94, width: 3.6, cap: 'butt' },
  { stroke: '#f59e0b', opacity: 0.98, width: 2.5, cap: 'round' },
  { stroke: '#fef9c3', opacity: 0.98, width: 1.3, cap: 'round' },
]

/** 发光折线灯带的共享核心 SVG 图层（供画布、分享页、打印图、方案幻灯片共用）。 */
export function LightStripGlowLayers({
  pts,
  widthScale = 1,
  highlighted = false,
  lengthLabel = null,
  labelPoint = null,
  labelFontSize = 9,
  labelOffset = 7,
  labelStrokeWidth = 2.8,
}: {
  pts: readonly Vec[]
  widthScale?: number
  highlighted?: boolean
  lengthLabel?: string | null
  labelPoint?: Vec | null
  labelFontSize?: number
  labelOffset?: number
  labelStrokeWidth?: number
}) {
  const s = widthScale
  const d = polylinePathD(pts)
  const caps = stripEndcapSegments(pts, 4.6 * s)

  return (
    <>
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
      {GLOW_STROKE_LAYERS.map((layer, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={layer.stroke}
          strokeOpacity={layer.opacity}
          strokeWidth={layer.width * s}
          strokeLinecap={layer.cap}
          strokeLinejoin="round"
        />
      ))}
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
      {lengthLabel && labelPoint ? (
        <text
          x={labelPoint.x}
          y={labelPoint.y - labelOffset * s}
          textAnchor="middle"
          fontSize={labelFontSize * s}
          fontWeight={700}
          fill="#92400e"
          stroke="#ffffff"
          strokeWidth={labelStrokeWidth * s}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {lengthLabel}
        </text>
      ) : null}
    </>
  )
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
  const { labelPoint } = polylineAnchor(pts)

  return (
    <g data-share-light-strip="true">
      <LightStripGlowLayers
        pts={pts}
        widthScale={widthScale}
        highlighted={highlighted}
        lengthLabel={formatMmMeters(lengthMm)}
        labelPoint={labelPoint}
      />
    </g>
  )
}
