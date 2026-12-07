'use client'

import { useMemo } from 'react'

import {
  ARCHITECTURAL_FURNITURE,
  ARCHITECTURAL_WALLS,
  ARCHITECTURAL_WINDOWS,
  PLAN_BOUNDS,
  RESIDENCE_ROOMS,
  ROOM_HOTSPOTS,
  SMART_POINTS,
  SMART_SUBSYSTEMS,
  rangeProgress,
  segmentToBox,
  smoothstep01,
  type StageIndex,
  type StageLightingMode,
} from './stage-data'

const SUBSYSTEM_COLOR = new Map(SMART_SUBSYSTEMS.map((s) => [s.id, s.colorHex]))

const SVG_W = 1000
const SVG_H = 700
const ORIGIN_X = SVG_W / 2
const ORIGIN_Y = SVG_H / 2
const SCALE = 52 // 1m -> 52px

function toSvgX(worldX: number): number {
  return ORIGIN_X + worldX * SCALE
}

function toSvgY(worldZ: number): number {
  return ORIGIN_Y + worldZ * SCALE
}

export interface ArchitecturalSvgStageProps {
  progress: number
  activeStage: StageIndex
  lightingMode: StageLightingMode
  selectedRoomId: string | null
  onSelectRoom?: (roomId: string) => void
  /** 是否以静态模式呈现（SSR / reduced-motion / 无 WebGL 降级） */
  isFallback?: boolean
}

/**
 * 暖白建筑图纸静态 / SVG 交互舞台：
 * - 用于 SSR 首屏零白屏渲染、`prefers-reduced-motion` 以及无 WebGL 环境的完整优雅降级；
 * - 完整还原 7 间居室墙体、门窗、朱红扫描线、8 大子系统点位、3D 轴测升维与昼夜暖光效果。
 */
export function ArchitecturalSvgStage({
  progress,
  activeStage,
  lightingMode,
  selectedRoomId,
  onSelectRoom,
  isFallback = false,
}: ArchitecturalSvgStageProps) {
  const isNight = lightingMode === 'night' && activeStage >= 4

  // 各阶段连续插值
  const scanT = smoothstep01(rangeProgress(progress, 0.27, 0.43))
  const pointsT = smoothstep01(rangeProgress(progress, 0.43, 0.56))
  const extrudeT = smoothstep01(rangeProgress(progress, 0.58, 0.72))
  const quoteShiftT =
    smoothstep01(rangeProgress(progress, 0.74, 0.8)) *
    (1 - smoothstep01(rangeProgress(progress, 0.87, 0.93)))

  const showMessy = progress < 0.42
  const showPoints = activeStage >= 3 || pointsT > 0.05
  const showHotspots = activeStage === 3 || activeStage === 4
  const wallLiftPx = Math.round(extrudeT * 34)

  const gwPoint = useMemo(() => SMART_POINTS.find((p) => p.subsystem === 'gateway'), [])

  // 轴测 3D 升维 CSS 变换（纯 CSS + SVG 立体墙顶偏移，无 WebGL 也能感受 2D → 3D 跃升）
  const tiltDeg = extrudeT * 36
  const rotZDeg = extrudeT * -18 + (progress < 0.28 ? -2.2 * (1 - scanT) : 0)
  const translateXPercent = -quoteShiftT * 14
  const scaleFactor = 1 - extrudeT * 0.06

  const bgPaper = isNight ? '#1A1B1E' : '#EFEBE2'
  const inkMain = isNight ? '#EAE6DD' : '#1D1D1F'
  const inkMuted = isNight ? '#9B968B' : '#6A655D'
  const gridLine = isNight ? 'rgba(234, 230, 221, 0.08)' : 'rgba(29, 29, 31, 0.08)'
  const wallFill = isNight ? '#353432' : '#E3DDD1'
  const wallTopFill = isNight ? '#4A4844' : '#FAF7F0'

  const scanLineX = 95 + scanT * 810

  return (
    <div
      data-slot="architectural-svg-stage"
      data-stage={activeStage}
      data-lighting={isNight ? 'night' : 'day'}
      data-fallback={isFallback ? 'true' : 'false'}
      className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden transition-colors duration-700"
      style={{ backgroundColor: bgPaper }}
      aria-hidden="true"
    >
      {/* 建筑图纸柔和暗角与微格底纹 */}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          backgroundImage: isNight
            ? 'radial-gradient(circle at 50% 48%, rgba(255, 207, 147, 0.09) 0%, rgba(26, 27, 30, 0) 62%)'
            : 'radial-gradient(circle at 50% 45%, rgba(255, 253, 248, 0.5) 0%, rgba(239, 235, 226, 0) 68%)',
        }}
      />

      <div
        className="relative flex h-full w-full max-w-[1260px] items-center justify-center px-3 transition-transform duration-500 ease-out"
        style={{
          transform: `translate3d(${translateXPercent}%, 0, 0) perspective(1400px) rotateX(${tiltDeg.toFixed(1)}deg) rotateZ(${rotZDeg.toFixed(1)}deg) scale(${scaleFactor.toFixed(3)})`,
          transformOrigin: '50% 52%',
        }}
      >
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="h-auto max-h-[82vh] w-full max-w-[1060px] select-none overflow-visible"
          role="presentation"
        >
          <defs>
            <linearGradient id="vermilion-scan-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#B8452A" stopOpacity="0" />
              <stop offset="72%" stopColor="#B8452A" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#B8452A" stopOpacity="0.65" />
            </linearGradient>
            <radialGradient id="night-warm-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFCF93" stopOpacity="0.52" />
              <stop offset="55%" stopColor="#E69B56" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#E69B56" stopOpacity="0" />
            </radialGradient>
            <clipPath id="clean-cad-clip">
              <rect
                x={0}
                y={0}
                width={activeStage <= 1 ? 0 : activeStage === 2 ? scanLineX : SVG_W}
                height={SVG_H}
              />
            </clipPath>
          </defs>

          {/* 细建筑制图网格 */}
          <g stroke={gridLine} strokeWidth="0.75">
            {Array.from({ length: 19 }, (_, i) => {
              const x = 68 + i * 48
              return <line key={`gx-${i}`} x1={x} y1={52} x2={x} y2={648} />
            })}
            {Array.from({ length: 13 }, (_, i) => {
              const y = 52 + i * 48
              return <line key={`gy-${i}`} x1={68} y1={y} x2={932} y2={y} />
            })}
          </g>

          {/* 图框外边框 */}
          <rect
            x={60}
            y={44}
            width={880}
            height={612}
            fill="none"
            stroke={inkMuted}
            strokeOpacity="0.32"
            strokeWidth="1"
          />

          {/* 轴号气泡（A-E / 1-4） */}
          <g
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="10"
            fill={inkMuted}
            textAnchor="middle"
          >
            {[
              { label: 'A', x: -6.8 },
              { label: 'B', x: -3.2 },
              { label: 'C', x: -1.0 },
              { label: 'D', x: 2.8 },
              { label: 'E', x: 6.8 },
            ].map((axis) => {
              const sx = toSvgX(axis.x)
              return (
                <g key={axis.label}>
                  <line
                    x1={sx}
                    y1={76}
                    x2={sx}
                    y2={624}
                    stroke={inkMuted}
                    strokeOpacity="0.14"
                    strokeDasharray="4 5"
                  />
                  <circle
                    cx={sx}
                    cy={64}
                    r={10}
                    fill={bgPaper}
                    stroke={inkMuted}
                    strokeOpacity="0.55"
                  />
                  <text x={sx} y={68}>
                    {axis.label}
                  </text>
                </g>
              )
            })}
            {[
              { label: '1', z: -4.6 },
              { label: '2', z: -1.6 },
              { label: '3', z: 0.0 },
              { label: '4', z: 4.6 },
            ].map((axis) => {
              const sy = toSvgY(axis.z)
              return (
                <g key={axis.label}>
                  <line
                    x1={98}
                    y1={sy}
                    x2={902}
                    y2={sy}
                    stroke={inkMuted}
                    strokeOpacity="0.14"
                    strokeDasharray="4 5"
                  />
                  <circle
                    cx={82}
                    cy={sy}
                    r={10}
                    fill={bgPaper}
                    stroke={inkMuted}
                    strokeOpacity="0.55"
                  />
                  <text x={82} y={sy + 3.5}>
                    {axis.label}
                  </text>
                </g>
              )
            })}
          </g>

          {/* 房间地坪区域 + 夜间 3000K 暖光晕 */}
          <g>
            {RESIDENCE_ROOMS.map((room) => {
              const x = toSvgX(room.rect[0])
              const y = toSvgY(room.rect[1])
              const w = (room.rect[2] - room.rect[0]) * SCALE
              const h = (room.rect[3] - room.rect[1]) * SCALE
              const isSelected = selectedRoomId === room.id
              return (
                <g key={room.id}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={
                      isSelected
                        ? 'rgba(184, 69, 42, 0.12)'
                        : room.wet
                          ? isNight
                            ? 'rgba(120, 148, 165, 0.08)'
                            : 'rgba(160, 178, 188, 0.14)'
                          : isNight
                            ? 'rgba(255, 245, 228, 0.03)'
                            : 'rgba(255, 252, 246, 0.55)'
                    }
                    stroke={isSelected ? '#B8452A' : 'none'}
                    strokeWidth={isSelected ? 1.5 : 0}
                  />
                  {isNight && (
                    <circle
                      cx={toSvgX(room.center[0])}
                      cy={toSvgY(room.center[1])}
                      r={Math.max(w, h) * 0.58}
                      fill="url(#night-warm-glow)"
                      opacity={room.lightIntensity}
                    />
                  )}
                  <text
                    x={toSvgX(room.center[0])}
                    y={toSvgY(room.center[1]) - 4}
                    textAnchor="middle"
                    fill={inkMain}
                    fillOpacity={isNight ? 0.78 : 0.72}
                    fontSize="12"
                    fontWeight="600"
                    letterSpacing="0.08em"
                  >
                    {room.name}
                  </text>
                  <text
                    x={toSvgX(room.center[0])}
                    y={toSvgY(room.center[1]) + 11}
                    textAnchor="middle"
                    fill={inkMuted}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontSize="9"
                  >
                    {room.areaSqm.toFixed(1)} m²
                  </text>
                </g>
              )
            })}
          </g>

          {/* 原始潦草手绘批注层（Stage 01–02 扫描前可见） */}
          {showMessy && (
            <g opacity={activeStage <= 1 ? 0.85 : Math.max(0, 1 - scanT * 1.15)}>
              <g stroke="#9B4D3A" strokeOpacity="0.48" strokeWidth="1.2" fill="none">
                <path d="M 188 184 Q 320 174 445 190" strokeDasharray="6 4" />
                <path d="M 552 440 L 820 434" strokeDasharray="3 4" />
                <ellipse cx={292} cy={470} rx={78} ry={44} strokeDasharray="5 4" />
                <path d="M 164 568 L 430 574" />
              </g>
              <g
                fill="#9B4D3A"
                fillOpacity="0.62"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="10"
              >
                <text x={208} y={170}>
                  现场复尺 ~13600?
                </text>
                <text x={595} y={425}>
                  飘窗改造待确认
                </text>
                <text x={246} y={474}>
                  双控+电动帘?
                </text>
                <text x={662} y={180}>
                  物业原图拍斜
                </text>
              </g>
            </g>
          )}

          {/* 家具白模投影 */}
          <g>
            {ARCHITECTURAL_FURNITURE.map((f) => {
              const x = toSvgX(f.x - f.w / 2)
              const y = toSvgY(f.z - f.d / 2)
              const w = f.w * SCALE
              const h = f.d * SCALE
              const lift = Math.round(extrudeT * Math.min(20, f.h * 9))
              return (
                <g key={f.id}>
                  {lift > 2 && (
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={isNight ? 'rgba(0,0,0,0.45)' : 'rgba(29,29,31,0.12)'}
                    />
                  )}
                  <rect
                    x={x - lift * 0.3}
                    y={y - lift}
                    width={w}
                    height={h}
                    rx={1.5}
                    fill={
                      isNight
                        ? 'rgba(225, 218, 206, 0.14)'
                        : f.accent === 'wood'
                          ? 'rgba(182, 152, 118, 0.22)'
                          : 'rgba(255, 253, 248, 0.85)'
                    }
                    stroke={inkMuted}
                    strokeOpacity={isNight ? 0.38 : 0.42}
                    strokeWidth="0.9"
                  />
                </g>
              )
            })}
          </g>

          {/* 建筑墙体（带 2D → 3D 立体拔高偏移） */}
          <g>
            {ARCHITECTURAL_WALLS.map((wall) => {
              const box = segmentToBox(wall)
              const x = toSvgX(box.cx - box.w / 2)
              const y = toSvgY(box.cz - box.d / 2)
              const w = Math.max(4, box.w * SCALE)
              const h = Math.max(4, box.d * SCALE)
              const wallH = (wall.yTop ?? wall.height) - (wall.yBottom ?? 0)
              const segLift = Math.round(wallLiftPx * Math.min(1, wallH / PLAN_BOUNDS.wallHeight))
              return (
                <g key={wall.id}>
                  {/* 墙底落影 / 墙身 */}
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={wallFill}
                    stroke={inkMain}
                    strokeOpacity={wall.exterior ? 0.82 : 0.55}
                    strokeWidth={wall.exterior ? 1.4 : 1}
                  />
                  {/* Stage 04+ 墙顶拔高面 */}
                  {segLift > 1 && (
                    <>
                      <polygon
                        points={`${x},${y + h} ${x + w},${y + h} ${x + w - segLift * 0.35},${y + h - segLift} ${x - segLift * 0.35},${y + h - segLift}`}
                        fill={isNight ? '#2B2A28' : '#D5CEC0'}
                        stroke={inkMain}
                        strokeOpacity="0.3"
                        strokeWidth="0.7"
                      />
                      <rect
                        x={x - segLift * 0.35}
                        y={y - segLift}
                        width={w}
                        height={h}
                        fill={wallTopFill}
                        stroke={
                          extrudeT > 0.15 && extrudeT < 0.88
                            ? '#B8452A'
                            : isNight
                              ? '#8D877B'
                              : '#1D1D1F'
                        }
                        strokeOpacity={wall.exterior ? 0.88 : 0.62}
                        strokeWidth={wall.exterior ? 1.3 : 0.9}
                      />
                    </>
                  )}
                </g>
              )
            })}
          </g>

          {/* 门窗开口标记 */}
          <g>
            {ARCHITECTURAL_WINDOWS.map((win) => {
              const box = segmentToBox({ ...win, thickness: 0.12 })
              const x = toSvgX(box.cx - box.w / 2) - wallLiftPx * 0.35
              const y = toSvgY(box.cz - box.d / 2) - wallLiftPx
              const w = Math.max(4, box.w * SCALE)
              const h = Math.max(4, box.d * SCALE)
              return (
                <rect
                  key={win.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={isNight ? '#4F6C7A' : '#8EB0BF'}
                  fillOpacity="0.52"
                  stroke={inkMain}
                  strokeOpacity="0.6"
                  strokeWidth="0.9"
                />
              )
            })}
          </g>

          {/* Stage 02 朱红规范化扫描波 */}
          {activeStage === 2 && (
            <g>
              <rect
                x={Math.max(60, scanLineX - 96)}
                y={48}
                width={96}
                height={604}
                fill="url(#vermilion-scan-grad)"
              />
              <line
                x1={scanLineX}
                y1={44}
                x2={scanLineX}
                y2={656}
                stroke="#B8452A"
                strokeWidth="2.2"
              />
            </g>
          )}

          {/* Stage 03+ 8 大子系统点位与网关拓扑连线 */}
          {showPoints && (
            <g>
              {gwPoint &&
                SMART_POINTS.filter((p) => p.id !== gwPoint.id).map((pt) => {
                  const alpha = activeStage >= 4 ? 0.24 : 0.42
                  return (
                    <line
                      key={`link-${pt.id}`}
                      x1={toSvgX(gwPoint.x) - wallLiftPx * 0.35}
                      y1={toSvgY(gwPoint.z) - wallLiftPx * 0.6}
                      x2={toSvgX(pt.x) - wallLiftPx * 0.35}
                      y2={toSvgY(pt.z) - wallLiftPx * 0.6}
                      stroke={SUBSYSTEM_COLOR.get(pt.subsystem) ?? '#B8452A'}
                      strokeOpacity={alpha}
                      strokeWidth="0.9"
                      strokeDasharray="3 4"
                    />
                  )
                })}

              {SMART_POINTS.map((pt) => {
                const cx = toSvgX(pt.x) - wallLiftPx * 0.35
                const cy = toSvgY(pt.z) - wallLiftPx * (pt.y / PLAN_BOUNDS.wallHeight)
                const color = SUBSYSTEM_COLOR.get(pt.subsystem) ?? '#B8452A'
                const visible = isFallback ? true : pointsT >= pt.order * 0.85 || activeStage >= 4
                if (!visible) return null
                return (
                  <g key={pt.id}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pt.subsystem === 'gateway' ? 11 : 7.5}
                      fill={color}
                      fillOpacity="0.16"
                      stroke={color}
                      strokeOpacity="0.55"
                      strokeWidth="1"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pt.subsystem === 'gateway' ? 4.6 : 3.2}
                      fill={color}
                    />
                  </g>
                )
              })}
            </g>
          )}

          {/* 尺寸标注链（13,600 mm × 9,200 mm） */}
          <g
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="10"
            fill={inkMuted}
          >
            <line
              x1={toSvgX(-6.8)}
              y1={628}
              x2={toSvgX(6.8)}
              y2={628}
              stroke={inkMuted}
              strokeOpacity="0.5"
              strokeWidth="0.9"
            />
            <text x={ORIGIN_X} y={642} textAnchor="middle">
              13,600 mm · 7 ROOMS · 125.1 m²
            </text>
          </g>
        </svg>

        {/* Stage 03 / 04 可点击房间十字准星（在降级/无 WebGL 模式下同样完整可交互） */}
        {showHotspots && onSelectRoom && (
          <div className="pointer-events-none absolute inset-0">
            {ROOM_HOTSPOTS.map((hs) => {
              const leftPct = ((toSvgX(hs.worldPos[0]) / SVG_W) * 100).toFixed(2)
              const topPct = ((toSvgY(hs.worldPos[2]) / SVG_H) * 100).toFixed(2)
              const isSelected = selectedRoomId === hs.roomId
              return (
                <button
                  key={hs.roomId}
                  type="button"
                  onClick={() => onSelectRoom(hs.roomId)}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 border px-2 py-1 font-mono text-[11px] tracking-wider transition-all ${
                    isSelected
                      ? 'border-[#B8452A] bg-[#B8452A] text-[#F9F6F0] shadow-md'
                      : isNight
                        ? 'border-[#EAE6DD]/35 bg-[#1A1B1E]/85 text-[#EAE6DD] hover:border-[#B8452A]'
                        : 'border-[#1D1D1F]/35 bg-[#EFEBE2]/92 text-[#1D1D1F] hover:border-[#B8452A] hover:text-[#B8452A]'
                  }`}
                >
                  <span className="font-semibold">[ + ]</span>
                  <span className="hidden sm:inline">{hs.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
