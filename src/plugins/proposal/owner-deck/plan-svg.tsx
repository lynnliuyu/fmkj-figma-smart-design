/* eslint-disable @next/next/no-img-element -- 打印与导出 PDF 须用同源普通 <img> 保证完整内嵌 */
/**
 * 业主方案书高精 2D 平面图渲染器（纯 2D 底图 + SVG 圆形产品实图/矢量叠加，A4 打印锐利不糊）：
 * - 封面微缩模式：采用精致小尺寸圆形产品实图徽标（~15–18px），避免压叠与割裂；
 * - 总览模式：呈现当前已启用全部点位的真实产品图片圆标 + 顶层安全锚点房间名；
 * - 分品类专图模式：仅绘制本专图对应的真实点位产品实图圆标 + 类型化信号/感应范围波 + 清晰点位编号；
 * - 仅当某点位确无同源安全产品实图时，平滑回退为同风格白底圆环矢量符号。
 */
import { PointDisplayEffects } from '@/components/point-display-effects'
import { categoryOfType } from '@/lib/device-types'
import { buildPointDisplayEffects, type PointDisplayEffect } from '@/lib/point-display-effects'
import { markerSrc } from '@/lib/point-marker-data'
import { areaLabelAnchor, type AreaInfo, type SheetInfo } from '@/lib/point-scene'
import { MARKER } from '@/lib/sheet-spec'

import type { DeckPoint } from '../deck/model'
import { contentCrop, sheetCanvasSize, type Crop } from '../deck/parts'
import { safeOwnerProductImageUrl } from './model'

export type OwnerPlanPoint = DeckPoint & {
  imageUrl?: string | null
}

const COVERAGE_SCALE: Partial<Record<PointDisplayEffect['kind'], number>> = {
  wireless: 2.3,
  motion: 1.7,
  smoke: 1.4,
  water: 1.15,
}

const markerHrefCache = new Map<string, string>()
function cachedMarkerHref(deviceType: string): string {
  let src = markerHrefCache.get(deviceType)
  if (src === undefined) {
    src = markerSrc(deviceType)
    markerHrefCache.set(deviceType, src)
  }
  return src
}

export function OwnerPlanSvg({
  sheet,
  points,
  areas = [],
  width,
  height,
  crop,
  idPrefix,
  markerSizePx,
  showCodes = false,
  showEffects = false,
  showRoomLabels = true,
  allPointsForCrop,
}: {
  sheet: SheetInfo
  points: readonly OwnerPlanPoint[]
  areas?: AreaInfo[]
  width: number
  height: number
  crop?: Crop | null
  idPrefix: string
  /** 屏幕像素直径（默认：专图 28px / 总览 22px / 密集总览 20px；封面缩略图传入 15–18px） */
  markerSizePx?: number
  showCodes?: boolean
  showEffects?: boolean
  showRoomLabels?: boolean
  /** 专图裁剪参考整层全部点位与区域，保证不同专图在同楼层视角完全一致、便于业主对照 */
  allPointsForCrop?: readonly DeckPoint[]
}) {
  const { sw, sh } = sheetCanvasSize(sheet)
  const cropPoints = (allPointsForCrop ?? points) as DeckPoint[]
  const effectiveCrop = crop !== undefined ? crop : contentCrop(sheet, areas, cropPoints)
  const box = effectiveCrop ?? { x: 0, y: 0, w: sw, h: sh }
  const k = Math.min(width / box.w, height / box.h)
  const vw = width / k
  const vh = height / k
  const fit = (c: number, len: number, view: number, full: number) =>
    view >= full ? (full - view) / 2 : Math.min(Math.max(0, c + len / 2 - view / 2), full - view)
  const vx = fit(box.x, box.w, vw, sw)
  const vy = fit(box.y, box.h, vh, sh)
  const u = (px: number) => px / k
  const dense = points.length > 48
  const badgePx = markerSizePx ?? (showCodes ? 28 : dense ? 20 : 22)
  const badgeSize = u(badgePx)
  const outerR = badgeSize / 2
  const ringStrokePx = badgePx <= 18 ? 1.15 : badgePx <= 24 ? 1.35 : 1.55
  const ringStroke = u(ringStrokePx)
  const haloPad = u(badgePx <= 18 ? 1.0 : 1.25)
  const innerR = Math.max(outerR * 0.65, outerR - ringStroke * 0.55 - u(0.7))
  const symSize = innerR * 1.62
  const safePrefix = idPrefix.replace(
    /[^a-zA-Z0-9_-]/g,
    (ch) => `u${ch.codePointAt(0)!.toString(16)}_`,
  )

  let effects: PointDisplayEffect[] = []
  if (showEffects) {
    const input: { id: string; deviceType: string; x: number; y: number; angle?: number }[] = []
    for (const p of points) {
      if (p.rx == null || p.ry == null) continue
      input.push({
        id: p.id,
        deviceType: p.deviceType,
        x: p.rx * sw,
        y: p.ry * sh,
        angle: p.angle,
      })
    }
    const raw = buildPointDisplayEffects(input, MARKER.size)
    effects = raw.map((e) => ({
      ...e,
      size: e.size * (COVERAGE_SCALE[e.kind] ?? 1),
    }))
  }

  const placedPoints = points.flatMap((p, idx) => {
    if (p.rx == null || p.ry == null) return []
    const cx = p.rx * sw
    const cy = p.ry * sh
    const productImage = safeOwnerProductImageUrl(p.imageUrl)
    const catColor = categoryOfType(p.deviceType)?.color ?? '#475569'
    const clipId = productImage ? `${safePrefix}-pt-clip-${idx}` : null
    return [{ p, cx, cy, productImage, catColor, clipId }]
  })

  const productClips = placedPoints.filter(
    (n): n is typeof n & { clipId: string; productImage: string } => Boolean(n.clipId),
  )

  return (
    <div
      className="relative shrink-0 overflow-hidden bg-white"
      style={{ width, height }}
      data-owner-plan-svg={idPrefix}
      data-marker-px={badgePx}
    >
      {sheet.url ? (
        <img
          src={sheet.url}
          alt={sheet.name}
          loading="eager"
          decoding="sync"
          className="absolute max-w-none select-none"
          style={{
            left: -vx * k,
            top: -vy * k,
            width: sw * k,
            height: sh * k,
            opacity: showEffects ? 0.72 : 0.84,
          }}
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-neutral-50 text-[13px] text-neutral-400">
          当前楼层底图暂未上传，点位按坐标示意
        </div>
      )}

      <svg
        className="absolute inset-0"
        width={width}
        height={height}
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        aria-hidden
      >
        {productClips.length > 0 ? (
          <defs>
            {productClips.map((n) => (
              <clipPath key={n.clipId} id={n.clipId}>
                <circle cx={n.cx} cy={n.cy} r={innerR} />
              </clipPath>
            ))}
          </defs>
        ) : null}

        {showEffects && effects.length > 0 ? (
          <PointDisplayEffects effects={effects} idPrefix={idPrefix} />
        ) : null}

        {placedPoints.map(({ p, cx, cy, productImage, catColor, clipId }) => (
          <g
            key={p.id}
            data-point-id={p.id}
            data-device-type={p.deviceType}
            data-point-marker-kind={productImage ? 'product' : 'symbol'}
          >
            {/* 外圈柔白光晕：压在深色墙体或线条上依然边缘利落 */}
            <circle cx={cx} cy={cy} r={outerR + haloPad} fill="#ffffff" fillOpacity={0.94} />
            {productImage && clipId ? (
              <>
                <circle
                  cx={cx}
                  cy={cy}
                  r={outerR}
                  fill="#ffffff"
                  stroke={catColor}
                  strokeOpacity={0.82}
                  strokeWidth={ringStroke}
                />
                <image
                  href={productImage}
                  x={cx - innerR}
                  y={cy - innerR}
                  width={innerR * 2}
                  height={innerR * 2}
                  preserveAspectRatio="xMidYMid meet"
                  clipPath={`url(#${clipId})`}
                />
              </>
            ) : (
              <>
                <circle
                  cx={cx}
                  cy={cy}
                  r={outerR}
                  fill="#ffffff"
                  fillOpacity={0.96}
                  stroke={catColor}
                  strokeOpacity={showCodes ? 0.55 : 0.4}
                  strokeWidth={ringStroke * 0.9}
                />
                <image
                  href={cachedMarkerHref(p.deviceType)}
                  x={cx - symSize / 2}
                  y={cy - symSize / 2}
                  width={symSize}
                  height={symSize}
                />
              </>
            )}
            {showCodes && p.code ? (
              <text
                x={cx}
                y={cy + outerR + u(10.5)}
                textAnchor="middle"
                fontSize={u(9.5)}
                fontWeight={600}
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth={u(3)}
                paintOrder="stroke"
              >
                {p.code}
              </text>
            ) : null}
          </g>
        ))}

        {/* 房间标注统一置顶于顶层安全锚点（左上角 + 白描边），永不压遮中心点位 */}
        {showRoomLabels && areas.length > 0 ? (
          <g data-layer="room-labels">
            {areas.map((a) => {
              const [lx, ly] = areaLabelAnchor(a)
              const x = ((lx - sheet.x) / sheet.width) * sw + u(4)
              const y = ((ly - sheet.y) / sheet.height) * sh + u(12)
              if (!Number.isFinite(x) || !Number.isFinite(y)) return null
              return (
                <text
                  key={a.id}
                  x={x}
                  y={y}
                  fontSize={u(10.5)}
                  fontWeight={500}
                  fill="#334155"
                  fillOpacity={0.9}
                  stroke="#ffffff"
                  strokeWidth={u(3.2)}
                  paintOrder="stroke"
                >
                  {a.name}
                </text>
              )
            })}
          </g>
        ) : null}
      </svg>
    </div>
  )
}
