'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'

import { DesktopBackButton } from '@/components/desktop-back-button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { cn } from '@/lib/utils'

import { Overview2dStage } from './overview-2d-stage'
import type { OverviewFloorSheet } from './overview-summary'

const MIN_ZOOM = 0.5
const MAX_ZOOM = 4
const ZOOM_STEP = 0.25

function clampZoom(v: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v)) * 100) / 100
}

/**
 * 项目总览 2D 平面图高清沉浸放大弹窗（Lightbox）：
 * - 支持滚轮 / 按钮缩放（50%–400%）、指针拖拽平移、一键复位、`Esc` 关闭与多楼层切换；
 * - 顶栏支持一键切换「点位图标 / 商品实图」与「显示 / 隐藏外引线」。
 */
export function Overview2dLightbox({
  open,
  projectName,
  floors,
  selectedFloorId,
  onSelectFloor,
  onClose,
  backdropMode,
  onBackdropModeChange,
}: {
  open: boolean
  projectName: string
  floors: readonly OverviewFloorSheet[]
  selectedFloorId: string
  onSelectFloor: (floorId: string) => void
  onClose: () => void
  backdropMode?: 'standardized' | 'original'
  onBackdropModeChange?: (next: 'standardized' | 'original') => void
}) {
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [markerMode, setMarkerMode] = useState<'symbol' | 'product'>('symbol')
  const [showCallouts, setShowCallouts] = useState(true)
  const [internalBackdropMode, setInternalBackdropMode] = useState<'standardized' | 'original'>(
    'standardized',
  )

  const viewportRef = useRef<HTMLDivElement>(null)
  const dragOriginRef = useRef<{
    pointerId: number
    x: number
    y: number
    px: number
    py: number
  } | null>(null)

  const activeFloor = floors.find((f) => f.id === selectedFloorId) ?? floors[0] ?? null
  const hasCallouts = Boolean(activeFloor && (activeFloor.callouts?.totalGroups ?? 0) > 0)
  const canSwitchBackdrop = Boolean(
    activeFloor?.hasStandardizedBackdrop && activeFloor?.originalUrl,
  )
  const effectiveBackdropMode = canSwitchBackdrop
    ? (backdropMode ?? internalBackdropMode)
    : 'standardized'
  const setBackdropMode = onBackdropModeChange ?? setInternalBackdropMode

  const resetView = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  // 打开或切换楼层时重置视角
  useEffect(() => {
    if (open) resetView()
  }, [open, activeFloor?.id, resetView])

  // 锁定页面背景滚动 & 绑定 Esc / 缩放快捷键
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setZoom((z) => clampZoom(z + ZOOM_STEP))
      } else if (e.key === '-') {
        e.preventDefault()
        setZoom((z) => clampZoom(z - ZOOM_STEP))
      } else if (e.key === '0') {
        e.preventDefault()
        resetView()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose, resetView])

  // 非被动滚轮缩放（50%–400%），阻断页面外层滚动穿透
  useEffect(() => {
    if (!open) return
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      setZoom((z) => clampZoom(z * factor))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [open])

  if (!open || !activeFloor || !activeFloor.url) return null

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest('button, a, [role="radio"]')) return
    dragOriginRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      px: pan.x,
      py: pan.y,
    }
    setDragging(true)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current
    if (!origin || origin.pointerId !== e.pointerId) return
    setPan({
      x: origin.px + (e.clientX - origin.x),
      y: origin.py + (e.clientY - origin.y),
    })
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragOriginRef.current?.pointerId === e.pointerId) {
      dragOriginRef.current = null
      setDragging(false)
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${projectName} · ${activeFloor.name} 高清平面图预览`}
      data-slot="overview-2d-lightbox"
      className="fixed inset-0 z-50 flex flex-col bg-background/95 text-foreground backdrop-blur-xl"
    >
      {/* 顶栏：楼层切换 + 点位图标/商品实图切换 + 显示/隐藏外引线 + 缩放控制 + 关闭 */}
      <div className="desktop-drag-region desktop-lightbox-header flex flex-wrap items-center justify-between gap-3 border-b border-border/75 bg-card/85 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <DesktopBackButton onBack={onClose} label="返回" dataSlot="lightbox-back" />
          <span className="truncate text-sm font-medium tracking-[-0.01em] text-foreground">
            {activeFloor.name}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {activeFloor.pointCount > 0 ? `${activeFloor.pointCount} 个点位` : '待布点'}
          </span>

          {floors.length > 1 ? (
            <>
              <span aria-hidden="true" className="h-4 w-px bg-border/70" />
              <div
                role="radiogroup"
                aria-label="高清预览切换楼层"
                data-slot="lightbox-floor-switcher"
                className="flex items-center gap-1"
              >
                {floors.slice(0, 6).map((f) => {
                  const active = f.id === activeFloor.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onSelectFloor(f.id)}
                      className={cn(
                        'inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        active
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      {f.floorTag}
                    </button>
                  )
                })}
              </div>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {canSwitchBackdrop ? (
            <div data-slot="lightbox-backdrop-switcher">
              <SegmentedControl
                label="切换标准复刻图与原图"
                size="sm"
                layout="hug"
                value={effectiveBackdropMode}
                onChange={(next) =>
                  setBackdropMode(next === 'original' ? 'original' : 'standardized')
                }
              >
                <SegmentedControlItem value="standardized" label="标准图" />
                <SegmentedControlItem value="original" label="原图" />
              </SegmentedControl>
            </div>
          ) : null}

          {activeFloor.pointCount > 0 ? (
            <div data-slot="lightbox-marker-mode">
              <SegmentedControl
                label="切换点位展示样式"
                size="sm"
                layout="hug"
                value={markerMode}
                onChange={(next) => setMarkerMode(next === 'product' ? 'product' : 'symbol')}
              >
                <SegmentedControlItem value="symbol" label="点位图标" />
                <SegmentedControlItem value="product" label="商品实图" />
              </SegmentedControl>
            </div>
          ) : null}

          {hasCallouts ? (
            <button
              type="button"
              data-slot="lightbox-toggle-callouts"
              aria-pressed={showCallouts}
              onClick={() => setShowCallouts((v) => !v)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-subtle/80 px-2.5 text-xs font-medium text-foreground ring-1 ring-border/75 transition-colors outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {showCallouts ? (
                <>
                  <EyeOff className="size-3.5 text-muted-foreground" />
                  <span>隐藏外引线</span>
                </>
              ) : (
                <>
                  <Eye className="size-3.5 text-muted-foreground" />
                  <span>显示外引线</span>
                </>
              )}
            </button>
          ) : null}

          <div className="flex items-center gap-1 rounded-lg bg-subtle/80 p-0.5 ring-1 ring-border/75">
            <IconButton
              size="sm"
              label="缩小"
              icon={<ZoomOut />}
              isDisabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              data-slot="lightbox-zoom-out"
            />
            <span
              data-slot="lightbox-zoom-value"
              className="min-w-12 text-center font-mono text-xs font-medium text-foreground tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </span>
            <IconButton
              size="sm"
              label="放大"
              icon={<ZoomIn />}
              isDisabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              data-slot="lightbox-zoom-in"
            />
            <IconButton
              size="sm"
              label="复位缩放与位置"
              icon={<RotateCcw />}
              onClick={resetView}
              data-slot="lightbox-zoom-reset"
            />
          </div>

          <IconButton
            size="sm"
            label="关闭高清预览"
            icon={<X />}
            onClick={onClose}
            data-slot="lightbox-close"
          />
        </div>
      </div>

      {/* 交互缩放平移视口 */}
      <div
        ref={viewportRef}
        data-slot="lightbox-viewport"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={cn(
          'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-subtle/50 p-6 select-none sm:p-10',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        <div
          data-slot="lightbox-transform-layer"
          className="w-full max-w-6xl will-change-transform"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: dragging ? 'none' : 'transform 140ms ease-out',
          }}
        >
          <Overview2dStage
            floor={activeFloor}
            markerMode={markerMode}
            showCallouts={showCallouts}
            backdropMode={effectiveBackdropMode}
            allowZoomTrigger={false}
            inLightbox
          />
        </div>

        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-card/90 px-3 py-1 text-[11px] text-muted-foreground shadow-xs ring-1 ring-border/75 backdrop-blur-md">
          滚轮缩放（50%–400%）· 拖拽平移 · Esc 关闭
        </div>
      </div>
    </div>
  )
}
