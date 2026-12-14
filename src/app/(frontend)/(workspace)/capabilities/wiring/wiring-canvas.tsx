'use client'

import * as React from 'react'

import {
  SAMPLE_FLOORPLAN_SPEC,
  WIRING_SYSTEM_META,
  type ComputedConduit,
  type ComputedWiringLayout,
  type WallSide,
  type WiringNode,
  type WiringPanel,
  type WiringScene,
} from '@/lib/wiring-planner'
import { cn } from '@/lib/utils'

export type WiringToolMode =
  | 'select'
  | 'add-strong'
  | 'add-weak'
  | 'add-water'
  | 'place-strong-panel'
  | 'place-weak-panel'

export type WiringLayerVisibility = {
  strong: boolean
  weak: boolean
  water: boolean
  roomLabels: boolean
  pipeLabels: boolean
  trunkHandles: boolean
}

type DragTarget =
  | { kind: 'node'; id: string; offsetX: number; offsetY: number }
  | { kind: 'panel'; id: string; offsetX: number; offsetY: number }
  | { kind: 'trunk'; id: string; offsetX: number; offsetY: number }
  | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }

const MIN_ZOOM = 0.5
const MAX_ZOOM = 3.0

function semiCircleRotation(side: WallSide): number {
  switch (side) {
    case 'top':
      return 180
    case 'bottom':
      return 0
    case 'left':
      return 90
    case 'right':
      return -90
    default:
      return 0
  }
}

function doorArcPath(x: number, y: number, r: number, startDeg: number, endDeg: number): string {
  const rad = (d: number) => (d * Math.PI) / 180
  const x1 = x + Math.cos(rad(startDeg)) * r
  const y1 = y + Math.sin(rad(startDeg)) * r
  const x2 = x + Math.cos(rad(endDeg)) * r
  const y2 = y + Math.sin(rad(endDeg)) * r
  return `M ${x} ${y} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

/** 将管长微标锚定在进入目标房间的支线段中点，避免多条回路在走廊主干上文字重叠 */
function branchLabelAnchor(pts: readonly (readonly [number, number])[]): [number, number] {
  if (pts.length === 0) return [0, 0]
  if (pts.length === 1) return [pts[0]![0], pts[0]![1]]
  // 优先选取最后一段足够长的入室支线（避开末端短折弯进盒段）
  for (let i = pts.length - 2; i >= 1; i--) {
    const a = pts[i - 1]!
    const b = pts[i]!
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 48) {
      return [a[0] * 0.45 + b[0] * 0.55, a[1] * 0.45 + b[1] * 0.55]
    }
  }
  const idx = Math.floor(pts.length / 2)
  const a = pts[Math.max(0, idx - 1)]!
  const b = pts[idx]!
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

/** 渲染内置高颜值矢量三室两厅建筑底图（带墙体立体阴影、家具洁具细线与房间名标注） */
function SampleBlueprintLayer({
  opacity,
  showRoomLabels,
}: {
  opacity: number
  showRoomLabels: boolean
}) {
  const spec = SAMPLE_FLOORPLAN_SPEC
  const fb = spec.floorBounds
  return (
    <g data-layer="sample-blueprint" opacity={opacity}>
      {/* 建筑图框外留白与室内部温暖浅灰纸底 */}
      <rect x={0} y={0} width={spec.width} height={spec.height} fill="#FFFFFF" />
      <rect x={fb.x} y={fb.y} width={fb.w} height={fb.h} fill="#E6E4E0" />
      {/* 左下方阳台与厨房错台外部留白 */}
      <rect x={46} y={918} width={346} height={156} fill="#FFFFFF" />
      <rect x={622} y={46} width={192} height={144} fill="#FFFFFF" />

      {/* 精致建筑家具与洁具细线 */}
      <g stroke="#8C877F" strokeWidth={1.15} fill="none">
        {spec.furniture.map((f, idx) => {
          if (f.kind === 'circle' && f.r) {
            return <circle key={idx} cx={f.x} cy={f.y} r={f.r} fill="#DDDAD4" fillOpacity={0.35} />
          }
          if (f.kind === 'wardrobe' && f.w && f.h) {
            const fw = f.w
            const fh = f.h
            const vertical = fh > fw
            const steps = vertical ? Math.floor(fh / 14) : Math.floor(fw / 14)
            return (
              <g key={idx}>
                <rect x={f.x} y={f.y} width={fw} height={fh} fill="#D8D5CE" fillOpacity={0.45} />
                {Array.from({ length: Math.max(0, steps - 1) }).map((_, s) =>
                  vertical ? (
                    <line
                      key={s}
                      x1={f.x + 6}
                      y1={f.y + (s + 1) * 14}
                      x2={f.x + fw - 6}
                      y2={f.y + (s + 1) * 14 - 4}
                      strokeOpacity={0.55}
                    />
                  ) : (
                    <line
                      key={s}
                      x1={f.x + (s + 1) * 14}
                      y1={f.y + 6}
                      x2={f.x + (s + 1) * 14 - 4}
                      y2={f.y + fh - 6}
                      strokeOpacity={0.55}
                    />
                  ),
                )}
              </g>
            )
          }
          if (f.kind === 'stove' && f.w && f.h) {
            return (
              <g key={idx}>
                <rect x={f.x} y={f.y} width={f.w} height={f.h} rx={4} fill="#D7D4CE" />
                <circle cx={f.x + f.w * 0.28} cy={f.y + f.h * 0.5} r={9} />
                <circle cx={f.x + f.w * 0.72} cy={f.y + f.h * 0.5} r={9} />
              </g>
            )
          }
          if (f.kind === 'toilet' && f.w && f.h) {
            return (
              <g key={idx}>
                <rect x={f.x + 2} y={f.y} width={f.w - 4} height={14} rx={2} fill="#DCD9D3" />
                <ellipse cx={f.x + f.w / 2} cy={f.y + 32} rx={f.w * 0.42} ry={17} fill="#EAE8E4" />
              </g>
            )
          }
          if (f.kind === 'shower' && f.w && f.h) {
            return (
              <g key={idx}>
                <rect
                  x={f.x}
                  y={f.y}
                  width={f.w}
                  height={f.h}
                  strokeDasharray="4 3"
                  fill="#DFDDD8"
                  fillOpacity={0.4}
                />
                <circle cx={f.x + f.w * 0.5} cy={f.y + 24} r={5} />
                <line
                  x1={f.x + f.w * 0.5}
                  y1={f.y + 32}
                  x2={f.x + f.w * 0.35}
                  y2={f.y + 48}
                  strokeOpacity={0.5}
                />
                <line
                  x1={f.x + f.w * 0.5}
                  y1={f.y + 32}
                  x2={f.x + f.w * 0.5}
                  y2={f.y + 50}
                  strokeOpacity={0.5}
                />
                <line
                  x1={f.x + f.w * 0.5}
                  y1={f.y + 32}
                  x2={f.x + f.w * 0.65}
                  y2={f.y + 48}
                  strokeOpacity={0.5}
                />
              </g>
            )
          }
          if (f.w && f.h) {
            return (
              <g key={idx}>
                <rect x={f.x} y={f.y} width={f.w} height={f.h} fill="#DCD9D3" fillOpacity={0.35} />
                {/* 床头枕头装饰线 */}
                {f.w > 110 && f.h > 150 ? (
                  <>
                    <rect x={f.x + 16} y={f.y + 10} width={f.w * 0.36} height={24} rx={4} />
                    <rect x={f.x + f.w * 0.52} y={f.y + 10} width={f.w * 0.36} height={24} rx={4} />
                    <line
                      x1={f.x}
                      y1={f.y + 58}
                      x2={f.x + f.w}
                      y2={f.y + 58}
                      strokeOpacity={0.55}
                    />
                  </>
                ) : null}
                {f.label ? (
                  <text
                    x={f.x + f.w / 2}
                    y={f.y + f.h / 2 + 4}
                    textAnchor="middle"
                    fontSize={10.5}
                    fill="#6E6A63"
                    stroke="none"
                  >
                    {f.label}
                  </text>
                ) : null}
              </g>
            )
          }
          return null
        })}

        {/* 门扇开启弧线 */}
        {spec.doors.map((d, idx) => (
          <path
            key={idx}
            d={doorArcPath(d.x, d.y, d.r, d.startDeg, d.endDeg)}
            stroke="#7F7A72"
            strokeWidth={1.1}
            strokeDasharray="3 2.5"
            fill="none"
          />
        ))}
      </g>

      {/* 带建筑立体投影的实心深灰墙体 */}
      <g filter="url(#wiring-wall-shadow)">
        {spec.walls.map((w, idx) => (
          <rect key={idx} x={w.x} y={w.y} width={w.w} height={w.h} fill="#4A4640" />
        ))}
      </g>

      {/* 门窗玻璃中线 */}
      <g stroke="#C7C4BE" strokeWidth={4} strokeLinecap="butt">
        {spec.windows.map((win, idx) => (
          <line key={idx} x1={win.x1} y1={win.y1} x2={win.x2} y2={win.y2} />
        ))}
      </g>
      <g stroke="#7A7670" strokeWidth={1}>
        {spec.windows.map((win, idx) => (
          <line key={idx} x1={win.x1} y1={win.y1} x2={win.x2} y2={win.y2} />
        ))}
      </g>

      {/* 房间中文建筑标注 */}
      {showRoomLabels ? (
        <g>
          {spec.roomLabels.map((rm) => (
            <text
              key={rm.name}
              x={rm.x}
              y={rm.y}
              textAnchor="middle"
              fontSize={14}
              fontWeight={500}
              letterSpacing={1.5}
              fill="#4D4A45"
              style={{ userSelect: 'none' }}
            >
              {rm.name}
            </text>
          ))}
        </g>
      ) : null}
    </g>
  )
}

export function WiringCanvas({
  svgRef,
  scene,
  layout,
  layers,
  toolMode,
  placementSide = 'top',
  zoom,
  pan,
  selectedConduitId,
  selectedNodeId,
  onPanChange,
  onZoomChange,
  onViewportChange,
  onSelectConduit,
  onSelectNode,
  onAddNode,
  onMoveNode,
  onMovePanel,
  onMoveTrunk,
  onCommitDrag,
}: {
  svgRef: React.RefObject<SVGSVGElement | null>
  scene: WiringScene
  layout: ComputedWiringLayout
  layers: WiringLayerVisibility
  toolMode: WiringToolMode
  placementSide?: WallSide
  zoom: number
  pan: { x: number; y: number }
  selectedConduitId: string | null
  selectedNodeId: string | null
  onPanChange: (next: { x: number; y: number }) => void
  onZoomChange: (next: number) => void
  onViewportChange?: (next: { zoom: number; pan: { x: number; y: number } }) => void
  onSelectConduit: (id: string | null) => void
  onSelectNode: (id: string | null) => void
  onAddNode: (system: 'strong' | 'weak' | 'water', x: number, y: number) => void
  onMoveNode: (id: string, x: number, y: number) => void
  onMovePanel: (id: string, x: number, y: number) => void
  onMoveTrunk: (id: string, x: number, y: number) => void
  onCommitDrag: () => void
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [drag, setDrag] = React.useState<DragTarget | null>(null)
  const [hoveredConduitId, setHoveredConduitId] = React.useState<string | null>(null)
  const [hoverPt, setHoverPt] = React.useState<[number, number] | null>(null)
  const justDraggedRef = React.useRef(false)
  const viewportStateRef = React.useRef({ zoom, pan })
  viewportStateRef.current = { zoom, pan }

  const imageRect = React.useMemo(
    () => scene.imageRect ?? { x: 0, y: 0, width: scene.width, height: scene.height },
    [scene.imageRect, scene.width, scene.height],
  )

  const clampToImageRect = React.useCallback(
    (x: number, y: number): [number, number] => [
      Math.round(Math.max(imageRect.x, Math.min(imageRect.x + imageRect.width, x)) * 10) / 10,
      Math.round(Math.max(imageRect.y, Math.min(imageRect.y + imageRect.height, y)) * 10) / 10,
    ],
    [imageRect],
  )

  /** 严格走 SVG getScreenCTM().inverse() 反算屏幕坐标 → SVG 视图坐标，缩放/平移/任意分辨率下零漂移 */
  const clientToSvg = React.useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const svg = svgRef.current
      if (!svg) return null
      const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null
      let x: number
      let y: number
      if (ctm && typeof ctm.inverse === 'function') {
        try {
          const inv = ctm.inverse()
          if (typeof svg.createSVGPoint === 'function') {
            const pt = svg.createSVGPoint()
            pt.x = clientX
            pt.y = clientY
            const mapped = pt.matrixTransform(inv)
            x = mapped.x
            y = mapped.y
          } else {
            x = inv.a * clientX + inv.c * clientY + inv.e
            y = inv.b * clientX + inv.d * clientY + inv.f
          }
        } catch {
          return null
        }
      } else {
        // 测试环境无 getScreenCTM 时按 SVG xMidYMid meet 精确扣除留白反算
        const rect = svg.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return null
        const scale = Math.min(rect.width / scene.width, rect.height / scene.height)
        if (scale <= 0) return null
        const offsetX = (rect.width - scene.width * scale) / 2
        const offsetY = (rect.height - scene.height * scale) / 2
        x = (clientX - rect.left - offsetX) / scale
        y = (clientY - rect.top - offsetY) / scale
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null
      return clampToImageRect(x, y)
    },
    [svgRef, scene.width, scene.height, clampToImageRect],
  )

  // 以鼠标光标为中心的顺滑滚轮缩放（50%–300%），原生 non-passive 监听确保阻止页面误滚
  React.useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const { zoom: curZoom, pan: curPan } = viewportStateRef.current
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Math.round(curZoom * factor * 100) / 100),
      )
      if (nextZoom === curZoom) return
      const mx = e.clientX - (rect.left + rect.width / 2)
      const my = e.clientY - (rect.top + rect.height / 2)
      const ratio = nextZoom / curZoom
      const nextPan = {
        x: Math.round((mx - (mx - curPan.x) * ratio) * 10) / 10,
        y: Math.round((my - (my - curPan.y) * ratio) * 10) / 10,
      }
      if (onViewportChange) {
        onViewportChange({ zoom: nextZoom, pan: nextPan })
      } else {
        onZoomChange(nextZoom)
        onPanChange(nextPan)
      }
    }
    el.addEventListener('wheel', onNativeWheel, { passive: false })
    return () => el.removeEventListener('wheel', onNativeWheel)
  }, [onPanChange, onViewportChange, onZoomChange])

  // 切回选择工具时清空放点虚影
  React.useEffect(() => {
    if (toolMode === 'select') setHoverPt(null)
  }, [toolMode])

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag) {
      if (drag.kind === 'pan') {
        const dx = e.clientX - drag.startX
        const dy = e.clientY - drag.startY
        if (Math.hypot(dx, dy) > 3) justDraggedRef.current = true
        onPanChange({
          x: drag.origX + dx,
          y: drag.origY + dy,
        })
        return
      }
      justDraggedRef.current = true
      const pt = clientToSvg(e.clientX, e.clientY)
      if (!pt) return
      const [nx, ny] = clampToImageRect(pt[0] + drag.offsetX, pt[1] + drag.offsetY)
      if (drag.kind === 'node') onMoveNode(drag.id, nx, ny)
      else if (drag.kind === 'panel') onMovePanel(drag.id, nx, ny)
      else if (drag.kind === 'trunk') onMoveTrunk(drag.id, nx, ny)
      return
    }
    if (toolMode !== 'select') {
      setHoverPt(clientToSvg(e.clientX, e.clientY))
    }
  }

  const handlePointerUp = () => {
    if (!drag) return
    if (drag.kind !== 'pan') onCommitDrag()
    setDrag(null)
    if (justDraggedRef.current) {
      setTimeout(() => {
        justDraggedRef.current = false
      }, 0)
    }
  }

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (drag || justDraggedRef.current) return
    const pt = clientToSvg(e.clientX, e.clientY)
    if (!pt) return
    if (toolMode === 'add-strong') {
      onAddNode('strong', pt[0], pt[1])
      return
    }
    if (toolMode === 'add-weak') {
      onAddNode('weak', pt[0], pt[1])
      return
    }
    if (toolMode === 'add-water') {
      onAddNode('water', pt[0], pt[1])
      return
    }
    if (toolMode === 'place-strong-panel') {
      onMovePanel('panel-strong', pt[0], pt[1])
      onCommitDrag()
      return
    }
    if (toolMode === 'place-weak-panel') {
      onMovePanel('panel-weak', pt[0], pt[1])
      onCommitDrag()
      return
    }
    // 点击空白画布取消选中
    if (
      e.target === e.currentTarget ||
      (e.target as Element).closest('[data-layer="sample-blueprint"]') ||
      (e.target as Element).closest('[data-layer="custom-floorplan"]')
    ) {
      onSelectConduit(null)
      onSelectNode(null)
    }
  }

  const visibleConduits = React.useMemo(
    () =>
      layout.conduits.filter(
        (c) =>
          (c.system === 'strong' && layers.strong) ||
          (c.system === 'weak' && layers.weak) ||
          (c.system === 'water' && layers.water),
      ),
    [layout.conduits, layers],
  )

  const visibleNodes = React.useMemo(
    () =>
      scene.nodes.filter(
        (n) =>
          (n.system === 'strong' && layers.strong) ||
          (n.system === 'weak' && layers.weak) ||
          (n.system === 'water' && layers.water),
      ),
    [scene.nodes, layers],
  )

  const activeFocusId = selectedConduitId ?? hoveredConduitId

  const aspectRatio = scene.width > 0 && scene.height > 0 ? scene.width / scene.height : 1
  const ghostColor =
    toolMode === 'add-strong' || toolMode === 'place-strong-panel'
      ? WIRING_SYSTEM_META.strong.color
      : toolMode === 'add-weak' || toolMode === 'place-weak-panel'
        ? WIRING_SYSTEM_META.weak.color
        : WIRING_SYSTEM_META.water.color

  return (
    <div
      ref={containerRef}
      data-slot="wiring-canvas-viewport"
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setHoverPt(null)}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerDown={(e) => {
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          e.preventDefault()
          setDrag({
            kind: 'pan',
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          })
        }
      }}
      className={cn(
        'relative flex h-full min-h-[420px] w-full items-center justify-center overflow-hidden bg-muted/40 select-none dark:bg-muted/25',
        toolMode !== 'select'
          ? 'cursor-crosshair'
          : drag?.kind === 'pan'
            ? 'cursor-grabbing'
            : 'cursor-default',
      )}
    >
      <div
        className="flex w-full items-center justify-center p-2 sm:p-2.5"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: 'center center',
        }}
      >
        <svg
          ref={svgRef}
          data-slot="wiring-svg"
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          onClick={handleSvgClick}
          style={{
            aspectRatio: `${scene.width} / ${scene.height}`,
            width: `min(100%, calc(min(54vh, 560px) * ${aspectRatio.toFixed(4)}))`,
            height: 'auto',
          }}
          className="block rounded-xl bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06),0_20px_48px_-20px_rgba(0,0,0,0.16)] ring-1 ring-black/8 dark:ring-white/10"
        >
          <defs>
            <filter id="wiring-wall-shadow" x="-6%" y="-6%" width="114%" height="114%">
              <feDropShadow
                dx="3"
                dy="4"
                stdDeviation="2.5"
                floodColor="#1E1C19"
                floodOpacity="0.28"
              />
            </filter>
            <filter id="wiring-conduit-glow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="3"
                floodColor="#F59E0B"
                floodOpacity="0.65"
              />
            </filter>
          </defs>

          {/* 1. 户型底图（内置建筑矢量底图 / 用户上传 / Eevee 项目图纸） */}
          {scene.floorplanKind === 'sample' || !scene.backgroundUrl ? (
            <SampleBlueprintLayer
              opacity={scene.backgroundOpacity}
              showRoomLabels={layers.roomLabels}
            />
          ) : (
            <g data-layer="custom-floorplan">
              <rect x={0} y={0} width={scene.width} height={scene.height} fill="#FFFFFF" />
              <image
                data-slot="wiring-backdrop-image"
                href={scene.backgroundUrl}
                x={imageRect.x}
                y={imageRect.y}
                width={imageRect.width}
                height={imageRect.height}
                preserveAspectRatio="none"
                opacity={scene.backgroundOpacity}
              />
            </g>
          )}

          {/* 2. 平行成束强弱电与给水管线层 */}
          <g data-layer="conduits">
            {visibleConduits.map((c: ComputedConduit) => {
              const color = WIRING_SYSTEM_META[c.system].color
              const isSelected = selectedConduitId === c.id
              const isHovered = hoveredConduitId === c.id
              const dimmed = Boolean(selectedConduitId && !isSelected)
              const mid = branchLabelAnchor(c.waypoints)

              return (
                <g
                  key={c.id}
                  data-conduit-id={c.id}
                  data-conduit-system={c.system}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredConduitId(c.id)}
                  onMouseLeave={() => setHoveredConduitId((cur) => (cur === c.id ? null : cur))}
                  onClick={(e) => {
                    if (toolMode !== 'select') return
                    e.stopPropagation()
                    onSelectNode(null)
                    onSelectConduit(isSelected ? null : c.id)
                  }}
                >
                  {/* 宽点击热区 */}
                  <path d={c.svgPath} fill="none" stroke="transparent" strokeWidth={12} />
                  {/* 白色分离描边，确保密集平行管束清爽清晰不糊边 */}
                  <path
                    d={c.svgPath}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity={dimmed ? 0.25 : 0.72}
                    strokeWidth={isSelected ? 6.4 : 4.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* 主彩色线管 */}
                  <path
                    d={c.svgPath}
                    fill="none"
                    stroke={color}
                    strokeOpacity={dimmed ? 0.22 : isSelected || isHovered ? 1 : 0.94}
                    strokeWidth={isSelected ? 4.1 : isHovered ? 3.4 : 2.65}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={c.system === 'water' ? '8 4' : undefined}
                    filter={isSelected ? 'url(#wiring-conduit-glow)' : undefined}
                  />
                  {/* 管径/米数微标（开启标签图层或选中该回路时显示） */}
                  {(layers.pipeLabels || isSelected) && c.waypoints.length >= 2 ? (
                    <g pointerEvents="none" transform={`translate(${mid[0]}, ${mid[1]})`}>
                      <rect
                        x={-28}
                        y={-10}
                        width={56}
                        height={18}
                        rx={9}
                        fill="#FFFFFF"
                        fillOpacity={0.94}
                        stroke={color}
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={2.5}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={600}
                        fill={color}
                      >
                        {c.lengthMeters.toFixed(1)}m
                      </text>
                    </g>
                  ) : null}
                </g>
              )
            })}
          </g>

          {/* 3. 玄关强电箱 / 弱电箱 */}
          <g data-layer="panels">
            {scene.panels.map((panel: WiringPanel) => {
              const color = WIRING_SYSTEM_META[panel.system].color
              const visible = panel.system === 'strong' ? layers.strong : layers.weak
              if (!visible) return null
              const isHoriz = panel.side === 'top' || panel.side === 'bottom'
              const w = isHoriz ? 34 : 15
              const h = isHoriz ? 15 : 34
              return (
                <g
                  key={panel.id}
                  data-panel-id={panel.id}
                  transform={`translate(${panel.x}, ${panel.y})`}
                  className={
                    toolMode === 'select' ? 'cursor-grab active:cursor-grabbing' : undefined
                  }
                  onPointerDown={(e) => {
                    if (toolMode !== 'select' || e.button !== 0) return
                    e.stopPropagation()
                    const ptr = clientToSvg(e.clientX, e.clientY)
                    setDrag({
                      kind: 'panel',
                      id: panel.id,
                      offsetX: ptr ? panel.x - ptr[0] : 0,
                      offsetY: ptr ? panel.y - ptr[1] : 0,
                    })
                  }}
                >
                  <rect
                    x={-w / 2}
                    y={-h / 2}
                    width={w}
                    height={h}
                    rx={2.5}
                    fill="#FFFFFF"
                    stroke={color}
                    strokeWidth={2.4}
                  />
                  <rect
                    x={-w / 2 + 3}
                    y={-h / 2 + 3}
                    width={w - 6}
                    height={h - 6}
                    rx={1}
                    fill={color}
                    fillOpacity={0.18}
                  />
                  <g
                    transform={`translate(${panel.side === 'right' ? -36 : panel.side === 'left' ? 36 : 0}, ${panel.side === 'top' ? 22 : panel.side === 'bottom' ? -22 : 0})`}
                  >
                    <rect
                      x={-22}
                      y={-9}
                      width={44}
                      height={18}
                      rx={9}
                      fill="#FFFFFF"
                      fillOpacity={0.96}
                      stroke={color}
                      strokeWidth={1.1}
                    />
                    <text
                      x={0}
                      y={3.2}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={600}
                      fill={color}
                      style={{ userSelect: 'none' }}
                    >
                      {panel.label}
                    </text>
                  </g>
                </g>
              )
            })}
          </g>

          {/* 4. 贴墙半圆形红/蓝底盒与给水点 */}
          <g data-layer="nodes">
            {visibleNodes.map((node: WiringNode) => {
              const color = WIRING_SYSTEM_META[node.system].color
              const isSelected = selectedNodeId === node.id
              const inActiveCircuit =
                activeFocusId !== null &&
                visibleConduits.some((c) => c.id === activeFocusId && c.nodeIds.includes(node.id))
              const rot = semiCircleRotation(node.side)
              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  data-node-system={node.system}
                  transform={`translate(${node.x}, ${node.y})`}
                  className={
                    toolMode === 'select' ? 'cursor-grab active:cursor-grabbing' : undefined
                  }
                  onPointerDown={(e) => {
                    if (toolMode !== 'select' || e.button !== 0) return
                    e.stopPropagation()
                    onSelectConduit(null)
                    onSelectNode(node.id)
                    const ptr = clientToSvg(e.clientX, e.clientY)
                    setDrag({
                      kind: 'node',
                      id: node.id,
                      offsetX: ptr ? node.x - ptr[0] : 0,
                      offsetY: ptr ? node.y - ptr[1] : 0,
                    })
                  }}
                >
                  {isSelected || inActiveCircuit ? (
                    <circle
                      r={13}
                      fill={color}
                      fillOpacity={0.16}
                      stroke={color}
                      strokeWidth={1.3}
                      strokeDasharray="3 2"
                    />
                  ) : null}
                  {node.system === 'water' ? (
                    <g>
                      <circle r={6.5} fill="#0284C7" stroke="#FFFFFF" strokeWidth={1.8} />
                      <circle r={2.2} fill="#FFFFFF" />
                    </g>
                  ) : node.side === 'center' ? (
                    <g>
                      <circle r={5.8} fill={color} stroke="#FFFFFF" strokeWidth={1.6} />
                      <circle r={1.8} fill="#FFFFFF" />
                    </g>
                  ) : (
                    // 经典贴墙半圆底盒（平边紧贴墙面，弧面朝向室内）
                    <g transform={`rotate(${rot})`}>
                      <path
                        d="M -8.5 0 A 8.5 8.5 0 0 1 8.5 0 Z"
                        fill={color}
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                      {isSelected ? <circle r={1.6} fill="#FFFFFF" /> : null}
                    </g>
                  )}
                </g>
              )
            })}
          </g>

          {/* 5. 可拖拽走廊主干拐点手柄（导出 PNG 时自动剔除） */}
          {layers.trunkHandles ? (
            <g data-layer="trunk-handles" data-export-exclude="true">
              {scene.trunk.length > 1 ? (
                <polyline
                  points={scene.trunk.map((t) => `${t.x},${t.y}`).join(' ')}
                  fill="none"
                  stroke="#0F172A"
                  strokeOpacity={0.22}
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
              ) : null}
              {scene.trunk.map((wp) => (
                <g
                  key={wp.id}
                  data-trunk-id={wp.id}
                  transform={`translate(${wp.x}, ${wp.y})`}
                  className="cursor-move"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.stopPropagation()
                    const ptr = clientToSvg(e.clientX, e.clientY)
                    setDrag({
                      kind: 'trunk',
                      id: wp.id,
                      offsetX: ptr ? wp.x - ptr[0] : 0,
                      offsetY: ptr ? wp.y - ptr[1] : 0,
                    })
                  }}
                >
                  <circle r={11} fill="transparent" />
                  <circle
                    r={5.5}
                    fill="#FFFFFF"
                    stroke="#0F172A"
                    strokeWidth={1.8}
                    strokeOpacity={0.75}
                  />
                  <circle r={2} fill="#0F172A" fillOpacity={0.75} />
                </g>
              ))}
            </g>
          ) : null}

          {/* 6. 放点工具实时十字准星与半透明底盒预览虚影（导出 PNG 时自动剔除） */}
          {toolMode !== 'select' && hoverPt ? (
            <g
              data-layer="placement-ghost"
              data-slot="wiring-placement-ghost"
              data-export-exclude="true"
              pointerEvents="none"
              transform={`translate(${hoverPt[0]}, ${hoverPt[1]})`}
            >
              <line
                x1={-18}
                y1={0}
                x2={18}
                y2={0}
                stroke={ghostColor}
                strokeWidth={1}
                strokeOpacity={0.55}
                strokeDasharray="3 2"
              />
              <line
                x1={0}
                y1={-18}
                x2={0}
                y2={18}
                stroke={ghostColor}
                strokeWidth={1}
                strokeOpacity={0.55}
                strokeDasharray="3 2"
              />
              {toolMode === 'add-water' ? (
                <circle
                  r={6.5}
                  fill={ghostColor}
                  fillOpacity={0.55}
                  stroke="#FFFFFF"
                  strokeWidth={1.6}
                />
              ) : toolMode === 'place-strong-panel' || toolMode === 'place-weak-panel' ? (
                <rect
                  x={-8}
                  y={-17}
                  width={16}
                  height={34}
                  rx={2.5}
                  fill={ghostColor}
                  fillOpacity={0.25}
                  stroke={ghostColor}
                  strokeWidth={2}
                />
              ) : placementSide === 'center' ? (
                <circle
                  r={5.8}
                  fill={ghostColor}
                  fillOpacity={0.58}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              ) : (
                <g transform={`rotate(${semiCircleRotation(placementSide)})`}>
                  <path
                    d="M -8.5 0 A 8.5 8.5 0 0 1 8.5 0 Z"
                    fill={ghostColor}
                    fillOpacity={0.58}
                    stroke="#FFFFFF"
                    strokeWidth={1.2}
                  />
                </g>
              )}
              <circle r={1.8} fill={ghostColor} />
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  )
}
