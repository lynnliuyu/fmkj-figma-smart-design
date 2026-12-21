/* eslint-disable @next/next/no-img-element -- 打印与导出 PDF 须用同源普通 <img> 保证完整内嵌 */
/**
 * 业主方案书高精 2D 平面图渲染器（纯 2D 底图 + SVG 矢量叠加，A4 打印锐利不糊）：
 * - 总览模式：呈现当前已启用全部点位 + 顶层安全锚点房间名；
 * - 分品类专图模式：仅绘制本专图对应的真实点位 + 类型化信号/感应范围波 + 清晰点位编号。
 */
import { PointDisplayEffects } from '@/components/point-display-effects'
import { buildPointDisplayEffects, type PointDisplayEffect } from '@/lib/point-display-effects'
import { markerSrc } from '@/lib/point-marker-data'
import { areaLabelAnchor, type AreaInfo, type SheetInfo } from '@/lib/point-scene'
import { MARKER } from '@/lib/sheet-spec'

import type { DeckPoint } from '../deck/model'
import { contentCrop, sheetCanvasSize, type Crop } from '../deck/parts'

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
  showCodes = false,
  showEffects = false,
  showRoomLabels = true,
  allPointsForCrop,
}: {
  sheet: SheetInfo
  points: DeckPoint[]
  areas?: AreaInfo[]
  width: number
  height: number
  crop?: Crop | null
  idPrefix: string
  showCodes?: boolean
  showEffects?: boolean
  showRoomLabels?: boolean
  /** 专图裁剪参考整层全部点位与区域，保证不同专图在同楼层视角完全一致、便于业主对照 */
  allPointsForCrop?: DeckPoint[]
}) {
  const { sw, sh } = sheetCanvasSize(sheet)
  const effectiveCrop =
    crop !== undefined ? crop : contentCrop(sheet, areas, allPointsForCrop ?? points)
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
  const iconSize = u(showCodes ? 26 : dense ? 19 : 22)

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

  return (
    <div
      className="relative shrink-0 overflow-hidden bg-white"
      style={{ width, height }}
      data-owner-plan-svg={idPrefix}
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
        {showEffects && effects.length > 0 ? (
          <PointDisplayEffects effects={effects} idPrefix={idPrefix} />
        ) : null}

        {points.map((p) => {
          if (p.rx == null || p.ry == null) return null
          const cx = p.rx * sw
          const cy = p.ry * sh
          return (
            <g key={p.id} data-point-id={p.id} data-device-type={p.deviceType}>
              {showCodes ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={iconSize * 0.62}
                  fill="#ffffff"
                  fillOpacity={0.94}
                  stroke="#0f172a"
                  strokeOpacity={0.18}
                  strokeWidth={u(1)}
                />
              ) : null}
              <image
                href={cachedMarkerHref(p.deviceType)}
                x={cx - iconSize / 2}
                y={cy - iconSize / 2}
                width={iconSize}
                height={iconSize}
              />
              {showCodes && p.code ? (
                <text
                  x={cx}
                  y={cy + iconSize * 0.62 + u(11)}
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
          )
        })}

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
