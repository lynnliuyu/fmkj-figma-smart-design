'use client'

import { Ruler } from 'lucide-react'

import { cn } from '@/lib/utils'

import { toDeg } from '../core/geometry'
import { stripPathOf } from '../core/light-strip-path'
import { areaPoly, rawBox, sheetAtIn, sheetsOf } from '../core/ops'
import type { CoverageShape, SystemPack } from '../core/pack'
import { formatMm, gridPath, gridSpec, niceStep, rulerStep } from '../core/paper'
import { resolveArchScaleSummary } from '../core/scale'
import type { SymbolGeom } from '../core/symbols'
import type { AreaObj, BoardDoc, Box, SheetObj, Vec, Viewport } from '../core/types'
import type { Size } from '../core/viewport'
import { coverageHandles } from './coverage-geometry'
import { edgeMidpoints, rotateHandle } from './hit'
import { SHEET_FILTERS } from './light-strip-interaction'
import { LightStripSelectionOverlay } from './light-strip-render'

/** 画区域、拖顶点时吸附到相邻顶点横 / 纵坐标的距离（屏幕像素），让墙角保持直角 */
export const SNAP_PX = 8
/** 点回起点多近算闭合（屏幕像素） */
export const CLOSE_PX = 10

export const rectOf = (b: Box) => ({ x: b.x, y: b.y, width: b.w, height: b.h })

/** 把点吸附到相邻顶点的 x / y 上（各取最近的一个），返回吸附后的点 */
export function snapToNeighbors(q: Vec, neighbors: readonly Vec[], tol: number): Vec {
  let { x, y } = q
  let bx = tol
  let by = tol
  for (const n of neighbors) {
    const dx = Math.abs(n.x - q.x)
    if (dx < bx) {
      bx = dx
      x = n.x
    }
    const dy = Math.abs(n.y - q.y)
    if (dy < by) {
      by = dy
      y = n.y
    }
  }
  return { x, y }
}

export function Grid({
  sheet,
  vis,
  zoom,
  dark = false,
  fullBleed = true,
}: {
  sheet: SheetObj
  vis: Box
  zoom: number
  dark?: boolean
  fullBleed?: boolean
}) {
  const spec = gridSpec(sheet.mmPerUnit, zoom)
  const x0 = fullBleed ? vis.x : Math.max(sheet.x, vis.x)
  const y0 = fullBleed ? vis.y : Math.max(sheet.y, vis.y)
  const x1 = fullBleed ? vis.x + vis.w : Math.min(sheet.x + sheet.w, vis.x + vis.w)
  const y1 = fullBleed ? vis.y + vis.h : Math.min(sheet.y + sheet.h, vis.y + vis.h)
  if (x1 <= x0 || y1 <= y0) return null
  const color = spec.calibrated ? (dark ? '#38bdf8' : '#0ea5e9') : dark ? '#94a3b8' : '#64748b'
  const minorOpacity = dark ? 0.09 : 0.085
  const majorOpacity = dark ? 0.18 : 0.165
  return (
    <g
      data-slot="board-canvas-grid"
      data-full-bleed={fullBleed ? 'true' : 'false'}
      pointerEvents="none"
    >
      {(
        [
          [spec.minor, minorOpacity, 0.55],
          [spec.major, majorOpacity, 0.75],
        ] as const
      ).map(([step, strokeOpacity, strokeWidth], i) => (
        <path
          key={i}
          d={gridPath(x0, y0, x1, y1, step, sheet.x, sheet.y)}
          stroke={color}
          strokeOpacity={strokeOpacity}
          strokeWidth={strokeWidth}
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
      ))}
    </g>
  )
}

export function SelectionOverlay({
  doc,
  geoms,
  selection,
  zoom,
  readOnly,
  coverageRotateId,
}: {
  doc: BoardDoc
  geoms: Map<string, SymbolGeom>
  selection: ReadonlySet<string>
  zoom: number
  readOnly: boolean
  coverageRotateId?: string
}) {
  if (!selection.size) return null
  const single = selection.size === 1
  const hs = 7 / zoom
  const sheets = sheetsOf(doc)
  return (
    <g pointerEvents="none">
      {doc.objects.map((o) => {
        if (!selection.has(o.id)) return null
        if (o.kind === 'symbol') {
          const stripPath = stripPathOf(o)
          if (stripPath) {
            return (
              <LightStripSelectionOverlay
                key={o.id}
                id={o.id}
                path={stripPath}
                zoom={zoom}
                single={single}
                readOnly={readOnly}
                mmPerUnit={sheetAtIn(sheets, o.x, o.y)?.mmPerUnit ?? null}
              />
            )
          }
          const g = geoms.get(o.id)
          if (!g) return null
          const pad = 3 / zoom + 1
          const a = g.marker ? 0 : o.angle
          const rh =
            single && !readOnly && (!g.marker || coverageRotateId === o.id)
              ? rotateHandle(o, g, zoom)
              : null
          return (
            <g key={o.id}>
              <rect
                x={o.x - g.w / 2 - pad}
                y={o.y - g.h / 2 - pad}
                width={g.w + 2 * pad}
                height={g.h + 2 * pad}
                transform={a ? `rotate(${toDeg(a)} ${o.x} ${o.y})` : undefined}
                fill="none"
                stroke="var(--board-accent)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
              {rh ? (
                <>
                  <line
                    x1={o.x}
                    y1={o.y}
                    x2={rh.x}
                    y2={rh.y}
                    stroke="var(--board-accent)"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    strokeOpacity={0.6}
                  />
                  <circle
                    cx={rh.x}
                    cy={rh.y}
                    r={4.5 / zoom}
                    data-rotate-handle={o.id}
                    fill="#fff"
                    stroke="var(--board-accent)"
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              ) : null}
            </g>
          )
        }
        if (o.kind === 'area') {
          if (!single || readOnly) return null
          const poly = areaPoly(o as AreaObj)
          return (
            <g key={o.id}>
              {edgeMidpoints(poly).map((q, i) => (
                <circle
                  key={`m${i}`}
                  cx={q.x}
                  cy={q.y}
                  r={3.2 / zoom}
                  fill="#fff"
                  fillOpacity={0.9}
                  stroke="var(--board-accent)"
                  strokeOpacity={0.7}
                  strokeWidth={1.2}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {poly.map((q, i) => (
                <rect
                  key={`v${i}`}
                  x={q.x - hs / 2}
                  y={q.y - hs / 2}
                  width={hs}
                  height={hs}
                  rx={1.5 / zoom}
                  fill="#fff"
                  stroke="var(--board-accent)"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
          )
        }
        if (o.kind === 'raw')
          return (
            <rect
              key={o.id}
              {...rectOf(rawBox(o.el))}
              fill="none"
              stroke="var(--board-accent)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )
        return null
      })}
    </g>
  )
}

export function AreaDraft({ box }: { box: Box }) {
  return (
    <g pointerEvents="none">
      <rect
        {...rectOf(box)}
        fill="var(--board-accent-soft)"
        stroke="var(--board-accent)"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}

/** 正在点出的轮廓：已点的边是实线，跟随鼠标的下一条边是虚线；能闭合时起点放大提示 */
export function PolyDraft({ pts, next, zoom }: { pts: Vec[]; next: Vec | null; zoom: number }) {
  const first = pts[0]
  const last = pts[pts.length - 1]
  const closable =
    pts.length >= 3 && !!next && Math.hypot(next.x - first.x, next.y - first.y) * zoom <= CLOSE_PX
  const tip = next
    ? closable
      ? first
      : snapToNeighbors(next, [last, first], SNAP_PX / zoom)
    : null
  const ring = [...pts, ...(tip ? [tip] : [])]
  return (
    <g pointerEvents="none">
      {ring.length >= 3 ? (
        <polygon
          points={ring.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="var(--board-accent-soft)"
          stroke="none"
        />
      ) : null}
      <polyline
        points={pts.map((q) => `${q.x},${q.y}`).join(' ')}
        fill="none"
        stroke="var(--board-accent)"
        strokeWidth={2}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {tip ? (
        <line
          x1={last.x}
          y1={last.y}
          x2={tip.x}
          y2={tip.y}
          stroke="var(--board-accent)"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {pts.map((q, i) => (
        <circle
          key={i}
          cx={q.x}
          cy={q.y}
          r={(i === 0 && closable ? 6 : 3.5) / zoom}
          fill={i === 0 ? 'var(--board-accent)' : '#fff'}
          stroke="var(--board-accent)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  )
}

export function CalibLine({ a, b, zoom }: { a: Vec; b: Vec; zoom: number }) {
  const len = Math.hypot(a.x - b.x, a.y - b.y)
  const fs = 12 / zoom
  return (
    <g pointerEvents="none">
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke="#f97316"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      {[a, b].map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={4 / zoom}
          fill="#fff"
          stroke="#f97316"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <text
        x={(a.x + b.x) / 2}
        y={(a.y + b.y) / 2 - fs * 0.6}
        fontSize={fs}
        textAnchor="middle"
        fill="#c2410c"
        stroke="#fff"
        strokeWidth={fs * 0.3}
        paintOrder="stroke"
        fontWeight={700}
      >
        拖到已知长度的两端后松开（{Math.round(len)}）
      </text>
    </g>
  )
}

export function Rulers({
  viewport,
  size,
  sheet,
  dark,
  onCalibrate,
}: {
  viewport: Viewport
  size: Size
  sheet: SheetObj | null
  dark: boolean
  onCalibrate?: () => void
}) {
  const R = 20
  const mm = sheet?.mmPerUnit ?? null
  const step = rulerStep(mm, viewport.zoom)
  const label = (u: number) => (mm ? formatMm(Math.round(u * mm)) : String(Math.round(u)))
  const fg = dark ? '#b4b4ba' : '#52525b'
  const bg = dark ? 'rgba(28,28,30,0.94)' : 'rgba(255,255,255,0.94)'

  const renderAxis = (axis: 'x' | 'y') => {
    const isX = axis === 'x'
    const len = isX ? size.w : size.h
    const scroll = isX ? viewport.scrollX : viewport.scrollY
    const origin = isX ? (sheet?.x ?? 0) : (sheet?.y ?? 0)
    const from = -scroll
    const to = from + len / viewport.zoom
    const minor = step.units / 5
    const ticks: { v: number; major: boolean }[] = []
    for (let u = Math.floor((from - origin) / minor) * minor; u <= to - origin; u += minor)
      ticks.push({ v: u, major: Math.abs(u / step.units - Math.round(u / step.units)) < 1e-6 })

    return (
      <svg
        key={axis}
        className="pointer-events-none absolute top-0 left-0"
        width={isX ? len : R}
        height={isX ? R : len}
        style={{ background: bg }}
        aria-hidden
      >
        <line
          x1={isX ? 0 : R - 0.5}
          y1={isX ? R - 0.5 : 0}
          x2={isX ? len : R - 0.5}
          y2={isX ? R - 0.5 : len}
          stroke={fg}
          strokeOpacity={0.4}
        />
        {ticks.map((t) => {
          const pos = (origin + t.v + scroll) * viewport.zoom
          if (pos < R) return null
          const start = t.major ? 6 : 14
          return (
            <g key={t.v}>
              <line
                x1={isX ? pos : start}
                y1={isX ? start : pos}
                x2={isX ? pos : R}
                y2={isX ? R : pos}
                stroke={fg}
                strokeOpacity={t.major ? 0.8 : 0.4}
              />
              {t.major ? (
                isX ? (
                  <text x={pos + 3} y={11} fontSize={9.5} fill={fg}>
                    {label(t.v)}
                  </text>
                ) : (
                  <text
                    transform={`translate(11 ${pos + 3}) rotate(-90)`}
                    fontSize={9.5}
                    fill={fg}
                    textAnchor="end"
                  >
                    {label(t.v)}
                  </text>
                )
              ) : null}
            </g>
          )
        })}
      </svg>
    )
  }

  const scaleSummary =
    mm && sheet
      ? resolveArchScaleSummary({
          sheetW: sheet.w,
          sheetH: sheet.h,
          mmPerUnit: mm,
          scaleSource: sheet.scaleSource,
        })
      : null

  return (
    <>
      {renderAxis('x')}
      {renderAxis('y')}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onCalibrate}
        title={
          scaleSummary
            ? `${scaleSummary.statusText}（1 单位 = ${mm!.toFixed(2)}mm），点击拉线精校准（C）`
            : '未标定比例：点击后在图纸上拖一条已知长度的线（C）'
        }
        aria-label="标定比例"
        className={cn(
          'absolute top-0 left-0 flex size-5 items-center justify-center border-r border-b',
          scaleSummary?.source === 'manual' ? 'text-muted-foreground' : 'text-warning',
        )}
        style={{ background: bg }}
      >
        <Ruler className="size-3" />
      </button>
    </>
  )
}

export function ScaleBar({
  mmPerUnit,
  zoom,
  sheet,
  pack,
  left,
  onCalibrate,
}: {
  mmPerUnit: number
  zoom: number
  sheet: SheetObj
  pack: SystemPack
  left: number
  onCalibrate?: () => void
}) {
  const mm = niceStep((90 / zoom) * mmPerUnit)
  const px = (mm / mmPerUnit) * zoom
  const summary = resolveArchScaleSummary({
    sheetW: sheet.w,
    sheetH: sheet.h,
    mmPerUnit,
    scaleSource: sheet.scaleSource,
    paper: pack.paper,
  })
  const isAuto = summary.source === 'auto'
  const inner = (
    <>
      <div className="flex items-end gap-1.5">
        <div className="flex h-2 border-x border-b border-foreground/80" style={{ width: px }}>
          <div className="w-1/2 border-r border-foreground/50" />
        </div>
        <span className="tabular-nums text-foreground">{formatMm(mm)}</span>
      </div>
      <span
        data-slot="scale-bar-label"
        className={cn(
          'flex items-center gap-1 tabular-nums',
          isAuto ? 'text-[#8A4D00] dark:text-[#FFB340]' : 'text-muted-foreground',
        )}
      >
        <span>{summary.scaleBarText}</span>
        {isAuto && onCalibrate ? <span className="underline">精校准</span> : null}
      </span>
    </>
  )
  if (onCalibrate) {
    return (
      <button
        type="button"
        data-slot="board-scale-bar"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onCalibrate}
        title={
          isAuto
            ? '当前为自动估算比例，点击按已知墙段/门洞拉线精校准（快捷键 C）'
            : '点击重新拉线标定图纸比例（快捷键 C）'
        }
        className="absolute bottom-4 flex flex-col items-start gap-0.5 rounded-md bg-background/95 px-2 py-1 text-left text-[10px] font-medium text-foreground shadow-sm ring-1 ring-border transition-colors hover:bg-muted/80"
        style={{ left }}
      >
        {inner}
      </button>
    )
  }
  return (
    <div
      data-slot="board-scale-bar"
      className="pointer-events-none absolute bottom-4 flex flex-col gap-0.5 rounded-md bg-background/95 px-2 py-1 text-[10px] font-medium text-foreground shadow-sm ring-1 ring-border"
      style={{ left }}
    >
      {inner}
    </div>
  )
}

export function BoardSvgDefs({
  effectsClipId,
  sheets,
  dark,
}: {
  effectsClipId: string
  sheets: readonly SheetObj[]
  dark: boolean
}) {
  return (
    <defs>
      <clipPath id={effectsClipId}>
        {sheets.map((s) => (
          <rect key={s.id} x={s.x} y={s.y} width={s.w} height={s.h} />
        ))}
      </clipPath>
      <filter id="board-paper-shadow" x="-5%" y="-5%" width="110%" height="110%">
        <feDropShadow
          dx="0"
          dy="2"
          stdDeviation="6"
          floodColor="#0f172a"
          floodOpacity={dark ? 0.48 : 0.08}
        />
      </filter>
      {SHEET_FILTERS.map(([id, values]) => (
        <filter key={id} id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={values} />
        </filter>
      ))}
    </defs>
  )
}

export function CoverageHandlesOverlay({
  editableCoverage,
  vis,
  zoom,
}: {
  editableCoverage: CoverageShape
  vis: Box
  zoom: number
}) {
  return (
    <g>
      {coverageHandles(editableCoverage, vis, zoom).map(({ kind, x, y }) => (
        <g key={kind} transform={`translate(${x} ${y}) scale(${1 / zoom})`}>
          {kind === 'radius' ? (
            <circle
              r={6}
              fill="var(--background)"
              stroke={editableCoverage.color}
              strokeWidth={2}
            />
          ) : (
            <path
              d="M0 -7L7 0L0 7L-7 0Z"
              fill="var(--background)"
              stroke={editableCoverage.color}
              strokeWidth={2}
            />
          )}
          <circle
            r={13}
            fill="transparent"
            className={kind === 'radius' ? 'cursor-grab' : 'cursor-crosshair'}
            data-coverage-handle={kind}
          >
            <title>{kind === 'radius' ? '拖拽调整覆盖半径' : '拖拽调整感应角度'}</title>
          </circle>
        </g>
      ))}
    </g>
  )
}
