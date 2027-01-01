import { useId } from 'react'

import { effectiveStripWidthScale, sheetSymbolScaleFactor } from '@/board/core/scale'
import { deviceSymbolScale } from '@/board/core/symbols'
import { LightStripSvgGroup, resolveNormStripPoints } from '@/components/light-strip-svg-group'
import { PointDisplayEffects } from '@/components/point-display-effects'
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { buildPointDisplayEffects } from '@/lib/point-display-effects'
import { markerSrc } from '@/lib/point-marker-data'
import type { PlanAreaShape } from '@/lib/point-scene'
import { MARKER, SHEET } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'

export type PlanPoint = {
  id: string
  deviceType: string
  code: string
  rx: number | null
  ry: number | null
  image?: string | null
  angle?: number
  stripPath?: [number, number][]
  stripLengthMm?: number | null
}
/** 区域：比例坐标的外接框，多边形区域带 poly 轮廓（用 planAreaOf 生成） */
export type PlanArea = PlanAreaShape

type PlanTypeMeta = {
  color: string
  symbolScale: number
  marker: string
  label: string
}

const planTypeMetaCache = new Map<string, PlanTypeMeta>()
function getPlanTypeMeta(deviceType: string): PlanTypeMeta {
  let meta = planTypeMetaCache.get(deviceType)
  if (!meta) {
    meta = {
      color: categoryOfType(deviceType)?.color ?? '#525252',
      symbolScale: deviceSymbolScale(deviceType),
      marker: markerSrc(deviceType),
      label: deviceTypeOf(deviceType)?.name ?? '设备',
    }
    planTypeMetaCache.set(deviceType, meta)
  }
  return meta
}

type PlacedNode = {
  p: PlanPoint
  cx: number
  cy: number
  color: string
  marker: string
  label: string
  isStrip: boolean
  isProd: boolean
  itemS: number
  strokeW: number
  outerR: number
  innerR: number
  clipId: string | null
}

/** 区域轮廓（比例坐标）与区域名位置：最上方（同高取最左）的顶点 */
export function planAreaOutline(a: PlanArea): [number, number][] {
  return (
    a.poly ?? [
      [a.x0, a.y0],
      [a.x1, a.y0],
      [a.x1, a.y1],
      [a.x0, a.y1],
    ]
  )
}
export const planAreaLabelAt = (a: PlanArea): [number, number] => {
  const outline = planAreaOutline(a)
  let best = outline[0]!
  for (let i = 1; i < outline.length; i++) {
    const q = outline[i]!
    if (q[1] < best[1] - 1e-4 || (Math.abs(q[1] - best[1]) <= 1e-4 && q[0] < best[0])) {
      best = q
    }
  }
  return best
}

/**
 * 方案图：标准图纸 + 点位（矢量，打印清晰）。
 * - symbol：平台设备图标；
 * - product：产品图（统一规格：纯白底圆框 + 白色防撞外晕 + 类别色描边、图片等比居中），
 *   折线灯带始终保留发光折线轨迹，没有产品图的设备平滑回退到图标。
 * 默认仅显示图标、不叠加区域框线（避免生硬灰框遮挡建筑底图），需要设备类别名称或极淡区域参考轮廓时显式开启 showCodes / showAreas。
 * 底图、设备图标与产品缩略图共用 SVG 坐标系；传入图纸真实尺寸时底图与画板 1:1 对齐，零留白零错位。
 * 图标使用内嵌 SVG DataURL，导出 PDF / PNG 时不会因外链子资源被浏览器拦截而漏图。
 */
export function PlanFigure({
  sheetUrl,
  sheetWidth,
  sheetHeight,
  mmPerUnit = null,
  points,
  areas = [],
  mode = 'symbol',
  showCodes = false,
  showAreas = false,
  effects = false,
  dim = 0.55,
  highlightedPointIds = null,
  className,
}: {
  sheetUrl: string | null
  sheetWidth?: number
  sheetHeight?: number
  mmPerUnit?: number | null
  points: PlanPoint[]
  areas?: PlanArea[]
  mode?: 'symbol' | 'product'
  showCodes?: boolean
  showAreas?: boolean
  /** 仅按设备类型叠加范围波纹与灯光氛围，不影响点位、选型或金额。 */
  effects?: boolean
  dim?: number
  /** 高亮指定点位集合（用于项目总览外引线双向联动脉冲高亮；非空时其余点位柔和淡退） */
  highlightedPointIds?: ReadonlySet<string> | null
  className?: string
}) {
  const hasExplicitDims =
    typeof sheetWidth === 'number' &&
    Number.isFinite(sheetWidth) &&
    sheetWidth > 0 &&
    typeof sheetHeight === 'number' &&
    Number.isFinite(sheetHeight) &&
    sheetHeight > 0
  const sw = hasExplicitDims ? sheetWidth : SHEET.width
  const sh = hasExplicitDims ? sheetHeight : SHEET.height
  const W = Math.round(sw * 2)
  const H = Math.round(sh * 2)
  const scaleFactor = sheetSymbolScaleFactor(mmPerUnit)
  const stripWidthScale = (W / sw) * effectiveStripWidthScale(mmPerUnit)
  const baseSize = mode === 'product' ? 60 : 64
  const prodItemS = Math.round(baseSize * Math.max(0.65, scaleFactor) * 10) / 10
  const prodStrokeW = Math.max(2.5, Math.round(prodItemS * 0.055 * 10) / 10)
  const prodOuterR = prodItemS / 2
  const prodInnerR = Math.max(10, prodOuterR - prodStrokeW - 2)
  const areaFontSize = Math.max(16, Math.round(22 * Math.pow(scaleFactor, 0.4)))
  const productClipPrefix = useId().replace(/:/g, '')

  // 单遍遍历点位，同步汇总渲染节点、产品裁剪 defs 与（仅 effects 开启时）范围波纹输入
  const placedNodes: PlacedNode[] = []
  const productClips: PlacedNode[] = []
  const effectInputs: { id: string; deviceType: string; x: number; y: number; angle?: number }[] =
    []
  const isProductMode = mode === 'product'
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    if (p.rx === null || p.ry === null) continue
    const cx = p.rx * W
    const cy = p.ry * H
    const meta = getPlanTypeMeta(p.deviceType)
    const isStrip = p.deviceType === 'light-strip'
    const isProd = !isStrip && isProductMode && Boolean(p.image)
    const itemS = isProd ? prodItemS : baseSize * meta.symbolScale * scaleFactor
    const strokeW = isProd ? prodStrokeW : Math.max(3, Math.round(itemS * 0.065 * 10) / 10)
    const outerR = isProd ? prodOuterR : itemS / 2
    const innerR = isProd ? prodInnerR : Math.max(10, outerR - strokeW - 3)
    const clipId = isProd ? `${productClipPrefix}-${placedNodes.length}` : null
    const node: PlacedNode = {
      p,
      cx,
      cy,
      color: meta.color,
      marker: meta.marker,
      label: meta.label,
      isStrip,
      isProd,
      itemS,
      strokeW,
      outerR,
      innerR,
      clipId,
    }
    placedNodes.push(node)
    if (isProd && clipId) productClips.push(node)
    if (effects && !isStrip) {
      effectInputs.push({ id: p.id, deviceType: p.deviceType, x: cx, y: cy, angle: p.angle })
    }
  }
  const displayEffects = effects
    ? buildPointDisplayEffects(effectInputs, (MARKER.size * W * scaleFactor) / sw)
    : []
  const hasHighlightFilter = Boolean(highlightedPointIds && highlightedPointIds.size > 0)
  return (
    <div
      className={cn('relative overflow-hidden bg-white', className)}
      style={{ aspectRatio: `${W} / ${H}` }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none absolute inset-0 size-full"
        role="img"
        aria-label="点位方案图"
      >
        {productClips.length > 0 ? (
          <defs>
            {productClips.map((n) => (
              <clipPath key={n.clipId} id={n.clipId!}>
                <circle cx={n.cx} cy={n.cy} r={n.innerR} />
              </clipPath>
            ))}
          </defs>
        ) : null}
        {sheetUrl ? (
          <image
            href={sheetUrl}
            x={0}
            y={0}
            width={W}
            height={H}
            opacity={dim}
            preserveAspectRatio={hasExplicitDims ? 'none' : 'xMidYMid meet'}
          />
        ) : null}
        {effects ? <PointDisplayEffects effects={displayEffects} idPrefix="plan-figure" /> : null}
        {showAreas
          ? areas.map((a) => {
              const outline = planAreaOutline(a)
              let best = outline[0]!
              let pointsAttr = `${best[0] * W},${best[1] * H}`
              for (let i = 1; i < outline.length; i++) {
                const q = outline[i]!
                if (q[1] < best[1] - 1e-4 || (Math.abs(q[1] - best[1]) <= 1e-4 && q[0] < best[0])) {
                  best = q
                }
                pointsAttr += ` ${q[0] * W},${q[1] * H}`
              }
              const [lx, ly] = best
              return (
                <g key={a.id} data-plan-area={a.id}>
                  <polygon
                    points={pointsAttr}
                    fill="#64748b"
                    fillOpacity={0.012}
                    stroke="#94a3b8"
                    strokeOpacity={0.34}
                    strokeWidth={1.4}
                    strokeDasharray="10 8"
                    strokeLinejoin="round"
                  />
                  <text
                    x={lx * W + 12}
                    y={ly * H + areaFontSize + 6}
                    fontSize={areaFontSize}
                    fontWeight={500}
                    fill="#64748b"
                    fillOpacity={0.62}
                    stroke="#ffffff"
                    strokeOpacity={0.82}
                    strokeWidth={4}
                    paintOrder="stroke"
                    strokeLinejoin="round"
                  >
                    {a.name}
                  </text>
                </g>
              )
            })
          : null}
        {placedNodes.map(
          ({
            p,
            cx,
            cy,
            color,
            marker,
            label,
            isStrip,
            isProd,
            itemS,
            strokeW,
            outerR,
            innerR,
            clipId,
          }) => {
            const isHighlighted = hasHighlightFilter && highlightedPointIds!.has(p.id)
            const pulseBaseR = Math.max(outerR + 8, 28)
            const pulsePeakR = pulseBaseR * 1.95
            return (
              <g
                key={p.id}
                opacity={hasHighlightFilter ? (isHighlighted ? 1 : 0.26) : undefined}
                data-plan-highlighted={isHighlighted ? 'true' : undefined}
              >
                {isHighlighted ? (
                  <g className="pointer-events-none" aria-hidden="true">
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pulseBaseR}
                      fill={color}
                      fillOpacity={0.18}
                      stroke={color}
                      strokeWidth={Math.max(4, strokeW)}
                    >
                      <animate
                        attributeName="r"
                        values={`${pulseBaseR};${pulsePeakR}`}
                        dur="1.25s"
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0.85;0"
                        dur="1.25s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pulseBaseR * 0.92}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={Math.max(6, strokeW * 1.5)}
                      strokeOpacity={0.95}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pulseBaseR * 0.92}
                      fill="none"
                      stroke={color}
                      strokeWidth={Math.max(3.5, strokeW)}
                    />
                  </g>
                ) : null}
                {isStrip ? (
                  <LightStripSvgGroup
                    pts={resolveNormStripPoints(
                      { rx: p.rx!, ry: p.ry!, angle: p.angle, stripPath: p.stripPath },
                      W,
                      H,
                    )}
                    widthScale={stripWidthScale}
                    lengthMm={p.stripPath ? (p.stripLengthMm ?? null) : null}
                  />
                ) : isProd ? (
                  <g data-plan-product-node="true">
                    <circle
                      cx={cx}
                      cy={cy}
                      r={outerR + strokeW * 0.55}
                      fill="#ffffff"
                      fillOpacity={0.92}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={outerR}
                      fill="#ffffff"
                      stroke={color}
                      strokeWidth={strokeW}
                    />
                    <image
                      href={p.image!}
                      x={cx - innerR}
                      y={cy - innerR}
                      width={innerR * 2}
                      height={innerR * 2}
                      preserveAspectRatio="xMidYMid meet"
                      clipPath={`url(#${clipId})`}
                    />
                  </g>
                ) : (
                  <image
                    href={marker}
                    x={cx - itemS / 2}
                    y={cy - itemS / 2}
                    width={itemS}
                    height={itemS}
                  />
                )}
                {showCodes && label ? (
                  <text
                    x={cx}
                    y={cy + itemS / 2 + 24}
                    textAnchor="middle"
                    fontSize={22}
                    fontWeight={700}
                    fill={color}
                    stroke="#fff"
                    strokeWidth={6}
                    paintOrder="stroke"
                  >
                    {label}
                  </text>
                ) : null}
              </g>
            )
          },
        )}
      </svg>
    </div>
  )
}
