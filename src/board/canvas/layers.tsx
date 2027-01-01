'use client'

import { memo } from 'react'

import { toDeg } from '../core/geometry'
import {
  fallbackStripPath,
  formatStripLength,
  isLightStripSymbol,
  polylineAnchor,
  polylineLength,
  stripPathOf,
} from '../core/light-strip-path'
import { areaPoly } from '../core/ops'
import type { OverlayShapes } from '../core/pack'
import { effectiveStripWidthScale } from '../core/scale'
import { artAspectRatio, LABEL_SIZE, type SymbolGeom, type SymbolLook } from '../core/symbols'
import type { AreaObj, IconStyle, RawEl, SheetObj, SheetStyle, SymbolObj, Vec } from '../core/types'
import { formatReadableSheetName } from '@/lib/point-scene'
import { AREA_LABEL, areaLabelAnchor } from './hit'
import { LightStripView } from './light-strip-render'

export const SHEET_STYLE_META: Record<
  SheetStyle,
  { label: string; desc: string; paperFill: string; filterId?: string }
> = {
  cad: { label: '原始 CAD', desc: '白底黑线工程底图', paperFill: '#ffffff' },
  warm: {
    label: '暖木彩平',
    desc: '暖色木地板与功能区着色',
    paperFill: '#fbf8f3',
    filterId: 'board-sheet-warm',
  },
  modern: {
    label: '现代极简',
    desc: '冷灰石材感与雅致分区着色',
    paperFill: '#f8fafc',
    filterId: 'board-sheet-modern',
  },
  blueprint: {
    label: '工程蓝图',
    desc: '深蓝晒图质感底图',
    paperFill: '#eff6ff',
    filterId: 'board-sheet-blueprint',
  },
}

type AreaPalette = { fill: string; stroke: string; labelColor: string }
const AREA_GROUP: Record<string, 'living' | 'sleep' | 'wet' | 'outdoor'> = {
  living: 'living',
  dining: 'living',
  hallway: 'living',
  master_bedroom: 'sleep',
  bedroom: 'sleep',
  study: 'sleep',
  cloakroom: 'sleep',
  kitchen: 'wet',
  bathroom: 'wet',
  balcony: 'outdoor',
  courtyard: 'outdoor',
}
const WARM_PALETTE: Record<'living' | 'sleep' | 'wet' | 'outdoor' | 'other', AreaPalette> = {
  living: { fill: 'rgba(235, 206, 168, 0.42)', stroke: '#b58952', labelColor: '#5c3d1e' },
  sleep: { fill: 'rgba(224, 182, 142, 0.46)', stroke: '#9c6b3e', labelColor: '#543518' },
  wet: { fill: 'rgba(186, 214, 226, 0.45)', stroke: '#568296', labelColor: '#234757' },
  outdoor: { fill: 'rgba(182, 220, 188, 0.45)', stroke: '#4f8758', labelColor: '#254f2c' },
  other: { fill: 'rgba(222, 208, 190, 0.38)', stroke: '#8a7358', labelColor: '#4a3b2a' },
}
const MODERN_PALETTE: Record<'living' | 'sleep' | 'wet' | 'outdoor' | 'other', AreaPalette> = {
  living: { fill: 'rgba(199, 210, 254, 0.38)', stroke: '#6366f1', labelColor: '#3730a3' },
  sleep: { fill: 'rgba(221, 214, 254, 0.40)', stroke: '#7c3aed', labelColor: '#4c1d95' },
  wet: { fill: 'rgba(186, 230, 253, 0.40)', stroke: '#0284c7', labelColor: '#075985' },
  outdoor: { fill: 'rgba(167, 243, 208, 0.38)', stroke: '#059669', labelColor: '#065f46' },
  other: { fill: 'rgba(226, 232, 240, 0.42)', stroke: '#64748b', labelColor: '#334155' },
}

function areaStyleColors(areaType: string, style: SheetStyle = 'cad'): AreaPalette {
  if (style === 'cad')
    return { fill: 'rgba(100, 116, 139, 0.015)', stroke: '#94a3b8', labelColor: '#64748b' }
  if (style === 'warm') return WARM_PALETTE[AREA_GROUP[areaType] ?? 'other']
  if (style === 'modern') {
    const g =
      areaType === 'hallway' || areaType === 'cloakroom'
        ? 'other'
        : (AREA_GROUP[areaType] ?? 'other')
    return MODERN_PALETTE[g]
  }
  return { fill: 'rgba(191, 219, 254, 0.38)', stroke: '#3b82f6', labelColor: '#1d4ed8' }
}

export const SheetView = memo(function SheetView({
  s,
  sheetIndex = 0,
  href,
  opacity,
  titleColor,
  sheetStyle = 'cad',
  framed = true,
  dark = false,
  titleAnchor = null,
}: {
  s: SheetObj
  sheetIndex?: number
  href: string | null
  opacity: number
  titleColor: string
  sheetStyle?: SheetStyle
  /** 单图纸浅色满屏连续画布时为 false，消除孤岛阴影；多楼层或深色模式保留清晰纸框边界 */
  framed?: boolean
  dark?: boolean
  /** 标题锚点（默认落在内容框左上角上方，避免裁切白边后标题跑出视口或紧贴标尺） */
  titleAnchor?: Vec | null
}) {
  const meta = SHEET_STYLE_META[sheetStyle] ?? SHEET_STYLE_META.cad
  const displayName = formatReadableSheetName(s.name, sheetIndex)
  const titleX = titleAnchor ? titleAnchor.x : s.x
  const titleY = titleAnchor ? titleAnchor.y : s.y - 8
  // 深色模式下若标题落在浅色纸面内，必须切回深色字并保留纸底描边光晕，防止浅灰字压白纸不可见
  const onPaper = titleY > s.y && titleY <= s.y + s.h && titleX >= s.x && titleX < s.x + s.w
  const effectiveTitleColor = onPaper ? '#3f3f46' : titleColor
  const showTitleHalo = onPaper || !dark
  return (
    <g>
      <rect
        x={s.x}
        y={s.y}
        width={s.w}
        height={s.h}
        fill={meta.paperFill}
        stroke={framed ? (dark ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.24)') : undefined}
        strokeWidth={framed ? 1 : undefined}
        vectorEffect={framed ? 'non-scaling-stroke' : undefined}
        filter={framed ? 'url(#board-paper-shadow)' : undefined}
      />
      {href ? (
        <image
          href={href}
          x={s.x}
          y={s.y}
          width={s.w}
          height={s.h}
          opacity={opacity}
          filter={meta.filterId ? `url(#${meta.filterId})` : undefined}
          preserveAspectRatio="xMidYMid meet"
        />
      ) : (
        <text x={s.x + s.w / 2} y={s.y + s.h / 2} textAnchor="middle" fontSize={28} fill="#b45309">
          图纸图片已丢失，请删除后重新添加
        </text>
      )}
      <text
        x={titleX}
        y={titleY}
        fontSize={16}
        fontWeight={600}
        fill={effectiveTitleColor}
        stroke={showTitleHalo ? meta.paperFill : undefined}
        strokeWidth={showTitleHalo ? 3 : undefined}
        paintOrder={showTitleHalo ? 'stroke' : undefined}
        strokeLinejoin={showTitleHalo ? 'round' : undefined}
      >
        {displayName}
      </text>
    </g>
  )
})

/**
 * 区域轮廓与房名标签：
 * - CAD 默认未选中态：极淡低干扰细虚线参考轮廓 + 克制轻量房名，不抢建筑墙线；
 * - 悬停 / 选中 / 正在绘制区域时：清晰高亮，便于拖拽顶点与改名；
 * - 暖木彩平 / 现代极简 / 工程蓝图保留各自的分区配色与正片叠底观感。
 */
export const AreaView = memo(function AreaView({
  a,
  selected,
  hovered = false,
  editing = false,
  sheetStyle = 'cad',
}: {
  a: AreaObj
  selected: boolean
  hovered?: boolean
  editing?: boolean
  sheetStyle?: SheetStyle
}) {
  const label = areaLabelAnchor(a)
  const palette = areaStyleColors(a.areaType, sheetStyle)
  const isCad = sheetStyle === 'cad'
  const active = selected || hovered
  const state = selected ? 'selected' : hovered ? 'hovered' : editing ? 'editing' : 'idle'

  const fill = active
    ? 'var(--board-accent-soft)'
    : editing && isCad
      ? 'rgba(100, 116, 139, 0.04)'
      : palette.fill
  const fillOpacity = hovered && !selected ? 0.65 : undefined

  const stroke = active ? 'var(--board-accent)' : editing && isCad ? '#64748b' : palette.stroke
  const strokeOpacity = selected
    ? 1
    : hovered
      ? 0.85
      : editing && isCad
        ? 0.62
        : isCad
          ? 0.34
          : 0.65
  const strokeWidth = selected ? 2 : hovered ? 1.7 : editing && isCad ? 1.25 : isCad ? 1 : 1.4
  const strokeDasharray = active ? undefined : isCad ? (editing ? '5 3' : '4 4') : '5 3'

  const labelFill = active ? 'var(--board-accent)' : palette.labelColor
  const labelOpacity = selected ? 1 : hovered ? 0.96 : editing && isCad ? 0.85 : isCad ? 0.56 : 1
  const labelWeight = active ? 600 : isCad ? 500 : 600
  const labelHaloWidth = active ? 3 : isCad ? 2.2 : 3
  const labelHaloOpacity = active ? 0.95 : isCad ? 0.78 : 1

  return (
    <g data-area-id={a.id} data-area-state={state}>
      <polygon
        points={areaPoly(a)
          .map((q) => `${q.x},${q.y}`)
          .join(' ')}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={stroke}
        strokeOpacity={strokeOpacity}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDasharray}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        style={!isCad && !active ? { mixBlendMode: 'multiply' } : undefined}
      />
      <text
        x={label.x + 4}
        y={label.y + 3 + AREA_LABEL * 0.95}
        fontSize={AREA_LABEL}
        fontWeight={labelWeight}
        fill={labelFill}
        fillOpacity={labelOpacity}
        stroke="#ffffff"
        strokeOpacity={labelHaloOpacity}
        strokeWidth={labelHaloWidth}
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        {a.name}
      </text>
    </g>
  )
})

export const SymbolView = memo(function SymbolView({
  o,
  g,
  look,
  small,
  ghost,
  iconStyle = 'default',
  mmPerUnit = null,
  symbolSize = 28,
  selected = false,
}: {
  o: SymbolObj
  g: SymbolGeom
  look: SymbolLook
  small: boolean
  ghost?: boolean
  iconStyle?: IconStyle
  mmPerUnit?: number | null
  symbolSize?: number
  selected?: boolean
}) {
  if (isLightStripSymbol(o) && !g.marker) {
    const path = stripPathOf(o)
    const pts = path ?? fallbackStripPath(o, mmPerUnit, symbolSize)
    const cad = iconStyle === 'cad'
    // 选中态由 SelectionOverlay 显示高亮标定米数，非选中态在标定图纸上直接常驻精致米数提示
    const lengthLabel =
      path && !selected ? formatStripLength(polylineLength(path), mmPerUnit) : null
    const labelPoint = lengthLabel ? polylineAnchor(pts).labelPoint : null
    return (
      <LightStripView
        pts={pts}
        cad={cad}
        widthScale={effectiveStripWidthScale(mmPerUnit)}
        ghost={ghost}
        lengthLabel={lengthLabel}
        labelPoint={labelPoint}
      />
    )
  }
  const art = look.art
  return (
    <g opacity={ghost ? 0.55 : undefined} pointerEvents="none">
      {g.marker || !art ? (
        look.marker ? (
          <image href={look.marker} x={o.x - g.w / 2} y={o.y - g.h / 2} width={g.w} height={g.h} />
        ) : null
      ) : (
        <image
          href={small ? art!.srcSm : art!.src}
          x={o.x - g.imgW / 2}
          y={o.y - g.imgH / 2}
          width={g.imgW}
          height={g.imgH}
          preserveAspectRatio={artAspectRatio(art!)}
          transform={o.angle ? `rotate(${toDeg(o.angle)} ${o.x} ${o.y})` : undefined}
        />
      )}
      {look.badge && !g.marker ? (
        <text
          x={g.aabb.x + g.aabb.w}
          y={g.aabb.y + 3}
          fontSize={Math.max(5.8, Math.round(8 * g.scaleFactor * 10) / 10)}
          fontWeight={800}
          textAnchor="middle"
          fill={look.color}
          stroke="#ffffff"
          strokeWidth={Math.max(1.6, Math.round(2.4 * g.scaleFactor * 10) / 10)}
          paintOrder="stroke"
        >
          {look.badge}
        </text>
      ) : null}
    </g>
  )
})

/** 点位代号：所有图标画完后统一画在最上层，点位密集时也不会被相邻图标盖住 */
export const SymbolLabel = memo(function SymbolLabel({
  o,
  g,
  color,
}: {
  o: SymbolObj
  g: SymbolGeom
  color: string
}) {
  const fs = g.labelSize || LABEL_SIZE
  return (
    <text
      x={o.x}
      y={g.labelY}
      textAnchor="middle"
      fontSize={fs}
      fontWeight={700}
      fill={color}
      stroke="#ffffff"
      strokeWidth={Math.max(1.5, Math.round(fs * 0.24 * 10) / 10)}
      paintOrder="stroke"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      {o.code}
    </text>
  )
})

/**
 * 系统包的辅助图层：关联连线（虚线）与提示圈。
 */
export const OverlayView = memo(function OverlayView({
  shapes,
  zoom,
}: {
  shapes: OverlayShapes
  zoom: number
}) {
  return (
    <g pointerEvents="none">
      {shapes.links?.map((l) => (
        <line
          key={`l-${l.id}`}
          x1={l.from.x}
          y1={l.from.y}
          x2={l.to.x}
          y2={l.to.y}
          stroke={l.color}
          strokeOpacity={0.6}
          strokeWidth={1.2}
          strokeDasharray="5 4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {shapes.marks?.map((m) => (
        <circle
          key={`m-${m.id}`}
          cx={m.x}
          cy={m.y}
          r={18 / Math.max(zoom, 0.4)}
          fill="none"
          stroke={m.color}
          strokeWidth={1.8}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        >
          {m.title ? <title>{m.title}</title> : null}
        </circle>
      ))}
    </g>
  )
})

const FONTS: Record<number, string> = {
  1: '"Comic Sans MS", cursive, system-ui',
  3: 'ui-monospace, monospace',
  5: '"Comic Sans MS", cursive, system-ui',
  8: '"Comic Sans MS", cursive, system-ui',
}

function arrowHead(x1: number, y1: number, x0: number, y0: number, len: number) {
  const a = Math.atan2(y1 - y0, x1 - x0)
  const s = 0.45
  return `M${x1 - len * Math.cos(a - s)} ${y1 - len * Math.sin(a - s)}L${x1} ${y1}L${x1 - len * Math.cos(a + s)} ${y1 - len * Math.sin(a + s)}`
}

/** 旧画布里引擎不认识的元素：尽量按原样画出来（形状、线、箭头、手绘、文字、图片） */
export const RawView = memo(function RawView({ el, href }: { el: RawEl; href: string | null }) {
  const w = el.width || 0
  const h = el.height || 0
  const stroke = typeof el.strokeColor === 'string' ? el.strokeColor : '#1e1e1e'
  const sw = typeof el.strokeWidth === 'number' ? el.strokeWidth : 2
  const bg =
    typeof el.backgroundColor === 'string' && el.backgroundColor !== 'transparent'
      ? el.backgroundColor
      : 'none'
  const fillOpacity = el.fillStyle === 'solid' ? 1 : 0.35
  const dash =
    el.strokeStyle === 'dashed'
      ? `${sw * 4} ${sw * 3}`
      : el.strokeStyle === 'dotted'
        ? `${sw * 0.5} ${sw * 3}`
        : undefined
  const common = {
    stroke,
    strokeWidth: sw,
    strokeDasharray: dash,
    fill: bg,
    fillOpacity,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  const angle =
    typeof el.angle === 'number' && el.angle
      ? `rotate(${toDeg(el.angle)} ${el.x + w / 2} ${el.y + h / 2})`
      : undefined
  const opacity = typeof el.opacity === 'number' ? el.opacity / 100 : 1
  let body: React.ReactNode = null
  const pts = Array.isArray(el.points) ? (el.points as [number, number][]) : []
  switch (el.type) {
    case 'rectangle':
      body = (
        <rect
          x={el.x}
          y={el.y}
          width={w}
          height={h}
          rx={el.roundness ? Math.min(w, h) * 0.12 : 0}
          {...common}
        />
      )
      break
    case 'ellipse':
      body = <ellipse cx={el.x + w / 2} cy={el.y + h / 2} rx={w / 2} ry={h / 2} {...common} />
      break
    case 'diamond':
      body = (
        <polygon
          points={`${el.x + w / 2},${el.y} ${el.x + w},${el.y + h / 2} ${el.x + w / 2},${el.y + h} ${el.x},${el.y + h / 2}`}
          {...common}
        />
      )
      break
    case 'line':
    case 'arrow':
    case 'freedraw': {
      if (pts.length < 2) break
      const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${el.x + px} ${el.y + py}`).join('')
      const n = pts.length
      const heads: string[] = []
      if (el.type === 'arrow' && el.endArrowhead !== null)
        heads.push(
          arrowHead(
            el.x + pts[n - 1][0],
            el.y + pts[n - 1][1],
            el.x + pts[n - 2][0],
            el.y + pts[n - 2][1],
            6 + sw * 3,
          ),
        )
      if (el.type === 'arrow' && el.startArrowhead)
        heads.push(
          arrowHead(
            el.x + pts[0][0],
            el.y + pts[0][1],
            el.x + pts[1][0],
            el.y + pts[1][1],
            6 + sw * 3,
          ),
        )
      body = (
        <>
          <path
            d={d}
            {...common}
            fill={
              el.type === 'freedraw' ? 'none' : el.type === 'line' && bg !== 'none' ? bg : 'none'
            }
          />
          {heads.length ? (
            <path
              d={heads.join('')}
              stroke={stroke}
              strokeWidth={sw}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
        </>
      )
      break
    }
    case 'text': {
      const size = typeof el.fontSize === 'number' ? el.fontSize : 20
      const lh = (typeof el.lineHeight === 'number' ? el.lineHeight : 1.25) * size
      const anchor =
        el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start'
      const tx =
        el.textAlign === 'center' ? el.x + w / 2 : el.textAlign === 'right' ? el.x + w : el.x
      body = (
        <text
          fontSize={size}
          fill={stroke}
          textAnchor={anchor}
          fontFamily={FONTS[el.fontFamily as number] ?? 'system-ui, sans-serif'}
        >
          {String(el.text ?? '')
            .split('\n')
            .map((line, i) => (
              <tspan key={i} x={tx} y={el.y + i * lh + lh * 0.8}>
                {line}
              </tspan>
            ))}
        </text>
      )
      break
    }
    case 'image':
      body = href ? (
        <image href={href} x={el.x} y={el.y} width={w} height={h} preserveAspectRatio="none" />
      ) : (
        <rect x={el.x} y={el.y} width={w} height={h} fill="#f5f5f5" stroke="#d4d4d4" />
      )
      break
    default:
      body = (
        <rect
          x={el.x}
          y={el.y}
          width={w}
          height={h}
          fill="none"
          stroke="#a3a3a3"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      )
  }
  return (
    <g transform={angle} opacity={opacity} pointerEvents="none">
      {body}
    </g>
  )
})
