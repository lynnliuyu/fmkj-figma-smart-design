/* eslint-disable @next/next/no-img-element -- 打印与导出 PDF 须用同源普通 <img> 保证完整内嵌 */
/**
 * 业主方案书高精 2D 平面图渲染器（Issue #807 / #882 / #885）：
 * - 柔和浅灰底衬 `#f1f5f9` + 轻层次内环 + `mix-blend-multiply`，让白色开关/AP/传感器不再白上加白隐身；
 * - 对 `switch-1/2/3/4` 叠加精致 `1/2/3/4` 键数微角标，一眼分清几键开关；
 * - 专图 `showCodes=true` 使用确定性 8 方向碰撞检测与避让偏移，消除大户型编号糊成一团；
 * - 规范标准图（`sheet.hasStandardizedBackdrop === true`）默认不再重复叠加 SVG 房名压墙。
 */
import { useId } from 'react'
import { PointDisplayEffects } from '@/components/point-display-effects'
import { categoryOfType } from '@/lib/device-types'
import { buildPointDisplayEffects, type PointDisplayEffect } from '@/lib/point-display-effects'
import { markerSrc } from '@/lib/point-marker-data'
import { areaLabelAnchor, type AreaInfo, type SheetInfo } from '@/lib/point-scene'
import { MARKER } from '@/lib/sheet-spec'

import type { DeckPoint } from '../deck/model'
import { contentCrop, sheetCanvasSize, type Crop } from '../deck/parts'
import { switchGangBadge } from './label-utils'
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

const WET_AREA_TYPES = new Set(['kitchen', 'bathroom', 'balcony', 'laundry', 'utility', 'terrace'])

/**
 * 推导建筑图微标文本：仅当图纸已标定真实 `mmPerUnit` 时展示估算比例提示，绝不伪造固定 `1:100`。
 */
function buildEeveePlateMeta(sheet: SheetInfo, mmPerPx: number): string {
  if (typeof sheet.mmPerUnit === 'number' && Number.isFinite(sheet.mmPerUnit) && mmPerPx > 0) {
    // 96dpi 屏幕 1px ≈ 0.2646mm
    const approxRatio = Math.max(20, Math.round(mmPerPx / 0.2646 / 10) * 10)
    return `EEVEE PLAN · ≈1:${approxRatio}`
  }
  return 'EEVEE ARCH · PLAN'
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

export type LabelPlacement = {
  id: string
  code: string
  /** SVG text 中心 x */
  x: number
  /** SVG text 基线 y */
  y: number
  /** 标签外接盒，便于单测验证碰撞避让 */
  box: { x: number; y: number; w: number; h: number }
  /** 是否发生远距避让（需要细引导线） */
  needsLeader: boolean
  anchorX: number
  anchorY: number
  dirIndex: number
}

type Rect = { x: number; y: number; w: number; h: number }

const DIRECTIONS_8: readonly [number, number][] = [
  [0, 1], // S
  [0, -1], // N
  [1, 0], // E
  [-1, 0], // W
  [0.78, 0.78], // SE
  [0.78, -0.78], // NE
  [-0.78, 0.78], // SW
  [-0.78, -0.78], // NW
]

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function circleHitsRect(cx: number, cy: number, r: number, rect: Rect): boolean {
  const nearX = Math.max(rect.x, Math.min(cx, rect.x + rect.w))
  const nearY = Math.max(rect.y, Math.min(cy, rect.y + rect.h))
  const dx = cx - nearX
  const dy = cy - nearY
  return dx * dx + dy * dy < r * r
}

/**
 * 确定性 8 方向点位编号碰撞避让排布器（支持单测直接校验零重叠）。
 */
export function placeCodeLabels({
  points,
  outerR,
  unitPerPx,
  bounds,
}: {
  points: readonly { id: string; code: string; cx: number; cy: number }[]
  outerR: number
  unitPerPx: number
  bounds: { x: number; y: number; w: number; h: number }
}): LabelPlacement[] {
  if (!Number.isFinite(unitPerPx) || unitPerPx <= 0) return []
  const u = (px: number) => px * unitPerPx
  const labelH = u(11)
  const fontSize = u(9.2)
  const pad = u(1.6)
  const circleKeepOut = outerR + u(1.5)
  const rings = [u(2.6), u(11.5), u(20.5)]

  // 过滤无效坐标并稳定排序，确保同一份输入永远得到完全一致的 SVG
  const validPoints = points.filter((p) => Number.isFinite(p.cx) && Number.isFinite(p.cy))
  const ordered = [...validPoints]
    .filter((p) => Boolean(p.code?.trim()))
    .sort(
      (a, b) =>
        Math.round(a.cy * 10) - Math.round(b.cy * 10) ||
        Math.round(a.cx * 10) - Math.round(b.cx * 10) ||
        a.code.localeCompare(b.code) ||
        a.id.localeCompare(b.id),
    )

  const placedBoxes: Rect[] = []
  const placements: LabelPlacement[] = []

  for (const pt of ordered) {
    const text = pt.code.trim()
    const w = Math.max(u(14), text.length * fontSize * 0.64 + u(4))
    let best: {
      score: number
      box: Rect
      dirIndex: number
      ringIndex: number
    } | null = null

    for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
      const gap = rings[ringIndex]!
      for (let dirIndex = 0; dirIndex < DIRECTIONS_8.length; dirIndex++) {
        const [dx, dy] = DIRECTIONS_8[dirIndex]!
        const cx = pt.cx + dx * (outerR + gap + (Math.abs(dx) > 0.5 ? w / 2 : 0))
        const cy = pt.cy + dy * (outerR + gap + (Math.abs(dy) > 0.5 ? labelH / 2 : 0))
        const box: Rect = {
          x: cx - w / 2,
          y: cy - labelH / 2,
          w,
          h: labelH,
        }

        let circleHits = 0
        for (const other of validPoints) {
          if (circleHitsRect(other.cx, other.cy, circleKeepOut, box)) {
            circleHits += 1
          }
        }
        let labelHits = 0
        for (const prev of placedBoxes) {
          if (
            rectsOverlap(
              { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 },
              prev,
            )
          ) {
            labelHits += 1
          }
        }
        const outOfBounds =
          box.x < bounds.x + pad ||
          box.y < bounds.y + pad ||
          box.x + box.w > bounds.x + bounds.w - pad ||
          box.y + box.h > bounds.y + bounds.h - pad
            ? 1
            : 0

        const score =
          circleHits * 1000 + labelHits * 900 + outOfBounds * 500 + ringIndex * 8 + dirIndex * 0.5

        if (!best || score < best.score) {
          best = { score, box, dirIndex, ringIndex }
          if (score === 0) break
        }
      }
      if (best && best.score < 8) break
    }

    const chosen = best!
    placedBoxes.push(chosen.box)
    const labelCx = chosen.box.x + chosen.box.w / 2
    const labelCy = chosen.box.y + chosen.box.h / 2
    const needsLeader = chosen.ringIndex >= 1
    const vx = labelCx - pt.cx
    const vy = labelCy - pt.cy
    const dist = Math.hypot(vx, vy) || 1
    placements.push({
      id: pt.id,
      code: text,
      x: labelCx,
      y: labelCy + fontSize * 0.34,
      box: chosen.box,
      needsLeader,
      anchorX: pt.cx + (vx / dist) * (outerR + u(1.2)),
      anchorY: pt.cy + (vy / dist) * (outerR + u(1.2)),
      dirIndex: chosen.dirIndex,
    })
  }

  return placements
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
  showRoomLabels,
  allPointsForCrop,
  galleryTone = false,
  colorByPoint,
}: {
  sheet: SheetInfo
  points: readonly OwnerPlanPoint[]
  areas?: AreaInfo[]
  width: number
  height: number
  crop?: Crop | null
  idPrefix: string
  /** 屏幕像素直径（默认：专图 29px / 总览 24px / 密集总览 20px；封面缩略图传入 15–18px） */
  markerSizePx?: number
  showCodes?: boolean
  showEffects?: boolean
  /** 默认按底图是否已规范化（内置中文房名）自动决定；规范标准图不重复叠加 SVG 房名压墙 */
  showRoomLabels?: boolean
  /** 专图裁剪参考整层全部点位与区域，保证不同专图在同楼层视角完全一致、便于业主对照 */
  allPointsForCrop?: readonly DeckPoint[]
  /** 现代画廊淡冷灰展板色调（#F6F7F8 衬底 + 降饱和 CAD 底图，衬托点位与编号） */
  galleryTone?: boolean
  /** 可选：按点位 ID 覆盖外环色彩（用于 P02 全屋总览按大系统色标统一降噪） */
  colorByPoint?: Readonly<Record<string, string>>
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
  const badgePx = markerSizePx ?? (showCodes ? 29 : dense ? 20 : 24)
  const badgeSize = u(badgePx)
  const outerR = badgeSize / 2
  const ringStrokePx = badgePx <= 18 ? 1.15 : badgePx <= 24 ? 1.35 : 1.5
  const ringStroke = u(ringStrokePx)
  const haloPad = u(badgePx <= 18 ? 0.9 : 1.2)
  // 留白更紧凑 + mix-blend-multiply 让白底产品图自然融入浅灰底衬 #f1f5f9
  const innerR = Math.max(outerR * 0.72, outerR - ringStroke * 0.45 - u(0.35))
  const symSize = innerR * 1.62
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const safePrefix = `${idPrefix.replace(
    /[^a-zA-Z0-9_-]/g,
    (ch) => `u${ch.codePointAt(0)!.toString(16)}_`,
  )}-${reactId}`

  // 规范标准图（底图自身已清晰印有中文房名）默认不再重复叠加 SVG 房名压墙
  const effectiveShowRoomLabels =
    showRoomLabels === undefined
      ? !sheet.hasStandardizedBackdrop
      : showRoomLabels && !sheet.hasStandardizedBackdrop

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
    if (p.rx == null || p.ry == null || !Number.isFinite(p.rx) || !Number.isFinite(p.ry)) {
      return []
    }
    const cx = p.rx * sw
    const cy = p.ry * sh
    const productImage = safeOwnerProductImageUrl(p.imageUrl)
    const catColor = colorByPoint?.[p.id] ?? categoryOfType(p.deviceType)?.color ?? '#475569'
    const clipId = productImage ? `${safePrefix}-pt-clip-${idx}` : null
    const gang = switchGangBadge(p.deviceType)
    return [{ p, cx, cy, productImage, catColor, clipId, gang }]
  })

  const productClips = placedPoints.filter(
    (n): n is typeof n & { clipId: string; productImage: string } => Boolean(n.clipId),
  )

  const codeLabels = showCodes
    ? placeCodeLabels({
        points: placedPoints.map((n) => ({
          id: n.p.id,
          code: n.p.code,
          cx: n.cx,
          cy: n.cy,
        })),
        outerR,
        unitPerPx: 1 / k,
        bounds: { x: vx, y: vy, w: vw, h: vh },
      })
    : []

  const showGangPill = badgePx >= 18
  const gangR = u(badgePx <= 22 ? 4.8 : 5.6)
  const gangFont = u(badgePx <= 22 ? 6.6 : 7.4)

  const paperBg = galleryTone ? '#ffffff' : '#ffffff'
  const charcoalFilterId = `${safePrefix}-eevee-charcoal`
  const wetAreas = galleryTone
    ? areas.filter(
        (a) =>
          WET_AREA_TYPES.has(a.areaType) &&
          ((a.poly && a.poly.length >= 3) || (a.width > 0 && a.height > 0)),
      )
    : []
  const mmPerPx =
    typeof sheet.mmPerUnit === 'number' && Number.isFinite(sheet.mmPerUnit) && k > 0
      ? sheet.mmPerUnit / k
      : 0

  return (
    <div
      className={
        galleryTone
          ? 'relative isolate shrink-0 overflow-hidden rounded-[2px] bg-[#ffffff] ring-1 ring-[#dce1e7]'
          : 'relative isolate shrink-0 overflow-hidden bg-[#ffffff]'
      }
      style={{ width, height }}
      data-owner-plan-svg={idPrefix}
      data-marker-px={badgePx}
      data-room-labels-visible={effectiveShowRoomLabels ? 'true' : 'false'}
      data-gallery-tone={galleryTone ? 'true' : undefined}
      data-eevee-plan-style={galleryTone ? 'charcoal-v2' : undefined}
    >
      {/* Eevee 专属画廊建筑炭墨色阶滤镜：实墙拉深为 #1F2328，家具清晰柔和 ~#7C848E，底纸净白 #FFFFFF */}
      {galleryTone ? (
        <svg
          aria-hidden
          width={0}
          height={0}
          className="pointer-events-none absolute size-0 overflow-hidden"
        >
          <defs>
            <filter id={charcoalFilterId} colorInterpolationFilters="sRGB">
              <feColorMatrix type="saturate" values="0" />
              <feComponentTransfer>
                <feFuncR type="table" tableValues="0.122 0.122 0.13 0.21 0.39 0.50 0.72 0.95 1" />
                <feFuncG type="table" tableValues="0.137 0.137 0.15 0.23 0.42 0.52 0.74 0.96 1" />
                <feFuncB type="table" tableValues="0.157 0.157 0.17 0.26 0.46 0.56 0.78 0.97 1" />
              </feComponentTransfer>
            </filter>
          </defs>
        </svg>
      ) : null}

      {/* 极克制湿区冷石膏灰微区分层（3–4% 灰度差 #EEF1F4，垫在炭墨底图下方） */}
      {wetAreas.length > 0 ? (
        <svg
          aria-hidden
          data-layer="wet-area-wash"
          className="pointer-events-none absolute inset-0"
          width={width}
          height={height}
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
        >
          {wetAreas.map((a) => {
            if (a.poly && a.poly.length >= 3) {
              const pts = a.poly
                .map(([lx, ly]) => {
                  const px = ((lx - sheet.x) / sheet.width) * sw
                  const py = ((ly - sheet.y) / sheet.height) * sh
                  return `${px},${py}`
                })
                .join(' ')
              return <polygon key={a.id} points={pts} fill="#eef1f4" fillOpacity={0.85} />
            }
            const x = ((a.x - sheet.x) / sheet.width) * sw
            const y = ((a.y - sheet.y) / sheet.height) * sh
            const w = (a.width / sheet.width) * sw
            const h = (a.height / sheet.height) * sh
            return (
              <rect key={a.id} x={x} y={y} width={w} height={h} fill="#eef1f4" fillOpacity={0.85} />
            )
          })}
        </svg>
      ) : null}

      {sheet.url ? (
        <img
          src={sheet.url}
          alt={sheet.name}
          loading="eager"
          decoding="sync"
          className="absolute max-w-none select-none mix-blend-multiply"
          style={{
            left: -vx * k,
            top: -vy * k,
            width: sw * k,
            height: sh * k,
            opacity: galleryTone ? (showEffects ? 0.94 : 1) : showEffects ? 0.66 : 0.84,
            filter: galleryTone ? `url(#${charcoalFilterId})` : undefined,
          }}
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-[#f6f7f8] text-[13px] text-[#8c929a]">
          当前楼层底图暂未上传，点位按坐标示意
        </div>
      )}

      {/* 极轻画廊建筑图版角标微印（不遮挡平面主体） */}
      {galleryTone ? (
        <div
          aria-hidden
          data-slot="eevee-plan-plate-mark"
          className="pointer-events-none absolute right-[8px] bottom-[6px] z-10 rounded-[2px] bg-[#ffffff]/88 px-[5px] py-[2px] font-mono text-[8.5px] leading-none tracking-[0.14em] text-[#8c929a]"
        >
          {buildEeveePlateMeta(sheet, mmPerPx)}
        </div>
      ) : null}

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
          <PointDisplayEffects effects={effects} idPrefix={safePrefix} />
        ) : null}

        {placedPoints.map(({ p, cx, cy, productImage, catColor, clipId, gang }) => (
          <g
            key={p.id}
            data-point-id={p.id}
            data-device-type={p.deviceType}
            data-point-marker-kind={productImage ? 'product' : 'symbol'}
          >
            {/* 外圈展板底衬光晕：压在深色墙体或线条上依然边缘利落 */}
            <circle cx={cx} cy={cy} r={outerR + haloPad} fill={paperBg} fillOpacity={0.96} />
            {productImage && clipId ? (
              <>
                {/* 浅灰底衬 #f1f5f9 + 品类细边，告别白底商品白上加白隐身 */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={outerR}
                  fill="#f1f5f9"
                  stroke={catColor}
                  strokeOpacity={0.78}
                  strokeWidth={ringStroke}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={innerR}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeOpacity={0.65}
                  strokeWidth={u(0.65)}
                />
                <image
                  href={productImage}
                  x={cx - innerR * 1.08}
                  y={cy - innerR * 1.08}
                  width={innerR * 2.16}
                  height={innerR * 2.16}
                  preserveAspectRatio="xMidYMid meet"
                  clipPath={`url(#${clipId})`}
                  style={{ mixBlendMode: 'multiply' }}
                />
              </>
            ) : (
              <>
                <circle
                  cx={cx}
                  cy={cy}
                  r={outerR}
                  fill="#f1f5f9"
                  fillOpacity={0.96}
                  stroke={catColor}
                  strokeOpacity={showCodes ? 0.62 : 0.48}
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
            {/* 开关 1/2/3/4 键数微角标 */}
            {showGangPill && gang ? (
              <g data-switch-gang={gang}>
                <circle
                  cx={cx + outerR * 0.72}
                  cy={cy - outerR * 0.72}
                  r={gangR}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={u(1.2)}
                />
                <text
                  x={cx + outerR * 0.72}
                  y={cy - outerR * 0.72 + gangFont * 0.35}
                  textAnchor="middle"
                  fontSize={gangFont}
                  fontWeight={700}
                  fill="#ffffff"
                >
                  {gang}
                </text>
              </g>
            ) : null}
          </g>
        ))}

        {/* 8 方向避让后的点位编号层（统一置顶，永不被圆标遮盖） */}
        {showCodes && codeLabels.length > 0 ? (
          <g data-layer="point-codes">
            {codeLabels.map((lbl) => (
              <g key={lbl.id} data-code-label={lbl.code}>
                {lbl.needsLeader ? (
                  <line
                    x1={lbl.anchorX}
                    y1={lbl.anchorY}
                    x2={lbl.x}
                    y2={lbl.y - u(3)}
                    stroke="#94a3b8"
                    strokeOpacity={0.7}
                    strokeWidth={u(0.75)}
                  />
                ) : null}
                <text
                  x={lbl.x}
                  y={lbl.y}
                  textAnchor="middle"
                  fontSize={u(9.2)}
                  fontWeight={600}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={u(3.2)}
                  paintOrder="stroke"
                >
                  {lbl.code}
                </text>
              </g>
            ))}
          </g>
        ) : null}

        {/* 仅在底图未内置中文房名时叠加安全锚点房名 */}
        {effectiveShowRoomLabels && areas.length > 0 ? (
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
