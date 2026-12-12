'use client'

import { memo } from 'react'

import {
  formatStripLength,
  polylineAnchor,
  polylineLength,
  polylineMidpoints,
} from '../core/light-strip-path'
import type { Vec } from '../core/types'
import {
  offsetPolyline,
  polylinePathD,
  stripCadHatchSegments,
  stripEndcapSegments,
} from '@/lib/light-strip-svg'

/** 折线发光灯带（暖金/琥珀洗墙光晕 + 主发光带 + 垂直封头；CAD 风格为双平行线 + 封头 + 短斜节） */
export const LightStripView = memo(function LightStripView({
  pts,
  cad = false,
  widthScale = 1,
  ghost = false,
  lengthLabel = null,
  labelPoint = null,
}: {
  pts: readonly Vec[]
  cad?: boolean
  widthScale?: number
  ghost?: boolean
  lengthLabel?: string | null
  labelPoint?: Vec | null
}) {
  if (pts.length < 2) return null
  const s = widthScale
  const d = polylinePathD(pts)
  const caps = stripEndcapSegments(pts, 4.6 * s)

  if (cad) {
    const gap = 2.1 * s
    const leftD = polylinePathD(offsetPolyline(pts, gap))
    const rightD = polylinePathD(offsetPolyline(pts, -gap))
    const ticks = stripCadHatchSegments(pts, gap, 13 * s)
    return (
      <g opacity={ghost ? 0.55 : undefined} pointerEvents="none" data-light-strip-style="cad">
        <path
          d={leftD}
          fill="none"
          stroke="#1f2937"
          strokeWidth={1.25 * s}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={rightD}
          fill="none"
          stroke="#1f2937"
          strokeWidth={1.25 * s}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {caps.map((c, i) => (
          <line
            key={`cap-${i}`}
            x1={c.x1}
            y1={c.y1}
            x2={c.x2}
            y2={c.y2}
            stroke="#1f2937"
            strokeWidth={1.55 * s}
            strokeLinecap="round"
          />
        ))}
        {ticks.map((t, i) => (
          <line
            key={`tick-${i}`}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke="#1f2937"
            strokeWidth={1.05 * s}
            strokeLinecap="round"
          />
        ))}
        {lengthLabel && labelPoint ? (
          <text
            x={labelPoint.x}
            y={labelPoint.y - 6.5 * s}
            textAnchor="middle"
            fontSize={8.5 * s}
            fontWeight={700}
            fill="#1f2937"
            stroke="#ffffff"
            strokeWidth={2.6 * s}
            paintOrder="stroke"
            strokeLinejoin="round"
          >
            {lengthLabel}
          </text>
        ) : null}
      </g>
    )
  }

  return (
    <g opacity={ghost ? 0.58 : undefined} pointerEvents="none" data-light-strip-style="glow">
      {/* 柔和线性洗墙光晕：透明叠层不遮挡底图墙线 */}
      <path
        d={d}
        fill="none"
        stroke="#f59e0b"
        strokeOpacity={0.18}
        strokeWidth={11.5 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#fbbf24"
        strokeOpacity={0.34}
        strokeWidth={6.6 * s}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 主发光灯槽外沿 + 高亮暖金灯芯 */}
      <path
        d={d}
        fill="none"
        stroke="#b45309"
        strokeOpacity={0.92}
        strokeWidth={3.6 * s}
        strokeLinecap="butt"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#f59e0b"
        strokeOpacity={0.96}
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
      {/* L / U 型拐角微光节点 */}
      {pts.slice(1, -1).map((pt, i) => (
        <circle
          key={`bend-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={2.1 * s}
          fill="#fef08a"
          stroke="#92400e"
          strokeWidth={1.1 * s}
        />
      ))}
      {/* 起止垂直封头 */}
      {caps.map((c, i) => (
        <g key={`cap-${i}`}>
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
          y={labelPoint.y - 6.5 * s}
          textAnchor="middle"
          fontSize={8.5 * s}
          fontWeight={700}
          fill="#92400e"
          stroke="#ffffff"
          strokeWidth={2.6 * s}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {lengthLabel}
        </text>
      ) : null}
    </g>
  )
})

/** 绘制折线灯带时的实时预览（已落段发光渲染 + 虚线延伸 + 0°/45°/90° 吸附提示 + 实时米数） */
export function LightStripDraft({
  pts,
  next,
  snappedDeg,
  zoom,
  mmPerUnit,
  cad = false,
}: {
  pts: readonly Vec[]
  next: Vec | null
  snappedDeg: number | null
  zoom: number
  mmPerUnit: number | null
  cad?: boolean
}) {
  if (!pts.length) return null
  const last = pts[pts.length - 1]
  const previewPts = next ? [...pts, next] : [...pts]
  const totalUnits = previewPts.length >= 2 ? polylineLength(previewPts) : 0
  const lengthText = formatStripLength(totalUnits, mmPerUnit)
  const readout = lengthText ?? (totalUnits > 1 ? `${Math.round(totalUnits)} 单位` : null)
  const badge =
    readout && snappedDeg !== null
      ? `${readout} · ${snappedDeg}°`
      : (readout ?? (snappedDeg !== null ? `${snappedDeg}°` : null))
  const badgeAnchor = next ?? last
  const fs = 11 / zoom

  return (
    <g pointerEvents="none" data-strip-draft="true">
      {pts.length >= 2 ? <LightStripView pts={pts} cad={cad} /> : null}
      {next ? (
        <>
          <line
            x1={last.x}
            y1={last.y}
            x2={next.x}
            y2={next.y}
            stroke={cad ? '#1f2937' : '#f59e0b'}
            strokeOpacity={0.32}
            strokeWidth={7}
            strokeLinecap="round"
          />
          <line
            x1={last.x}
            y1={last.y}
            x2={next.x}
            y2={next.y}
            stroke={cad ? '#1f2937' : '#b45309'}
            strokeWidth={1.8}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
        </>
      ) : null}
      {pts.map((q, i) => (
        <circle
          key={i}
          cx={q.x}
          cy={q.y}
          r={3.8 / zoom}
          fill={i === 0 ? '#f59e0b' : '#ffffff'}
          stroke="#92400e"
          strokeWidth={1.6}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {next ? (
        <circle
          cx={next.x}
          cy={next.y}
          r={3.2 / zoom}
          fill="#fef08a"
          stroke="#b45309"
          strokeWidth={1.4}
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {badge ? (
        <text
          x={badgeAnchor.x}
          y={badgeAnchor.y - 11 / zoom}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={700}
          fill="#92400e"
          stroke="#ffffff"
          strokeWidth={fs * 0.34}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {badge}
        </text>
      ) : null}
    </g>
  )
}

/** 选中折线灯带时的交互控制覆盖层（折线高亮 + 端点/拐点手柄 + 线段中点加点手柄 + 标定米数） */
export function LightStripSelectionOverlay({
  id,
  path,
  zoom,
  single,
  readOnly,
  mmPerUnit,
}: {
  id: string
  path: readonly Vec[]
  zoom: number
  single: boolean
  readOnly: boolean
  mmPerUnit: number | null
}) {
  if (path.length < 2) return null
  const hs = 7.5 / zoom
  const d = polylinePathD(path)
  const mids = polylineMidpoints(path)
  const lengthText = formatStripLength(polylineLength(path), mmPerUnit)
  const { labelPoint } = polylineAnchor(path)
  const fs = 10.5 / zoom

  return (
    <g pointerEvents="none" data-strip-selection={id}>
      <path
        d={d}
        fill="none"
        stroke="var(--board-accent)"
        strokeWidth={1.8}
        strokeDasharray="4 3"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {single && !readOnly ? (
        <>
          {mids.map((m, i) => (
            <circle
              key={`sm-${i}`}
              cx={m.x}
              cy={m.y}
              r={3.4 / zoom}
              data-strip-mid={i}
              fill="#ffffff"
              fillOpacity={0.95}
              stroke="var(--board-accent)"
              strokeOpacity={0.8}
              strokeWidth={1.3}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {path.map((q, i) => (
            <rect
              key={`sv-${i}`}
              x={q.x - hs / 2}
              y={q.y - hs / 2}
              width={hs}
              height={hs}
              rx={2 / zoom}
              data-strip-vertex={i}
              fill={i === 0 || i === path.length - 1 ? '#fffbeb' : '#ffffff'}
              stroke="var(--board-accent)"
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      ) : null}
      {single && lengthText ? (
        <text
          x={labelPoint.x}
          y={labelPoint.y - 12 / zoom}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={700}
          fill="var(--board-accent)"
          stroke="#ffffff"
          strokeWidth={fs * 0.34}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {lengthText}
        </text>
      ) : null}
    </g>
  )
}
