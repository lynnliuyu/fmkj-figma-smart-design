'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronUp, Maximize2 } from 'lucide-react'

import { PlanFigure } from '@/components/plan-figure'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { markerSrc } from '@/lib/point-marker-data'
import { cn } from '@/lib/utils'

import {
  computeMonotonicLeaderLines,
  selectVisibleSideCallouts,
  type BoxRect,
  type ComputedLeaderLine,
  type OverviewPointCalloutItem,
} from './overview-callouts'
import type { OverviewFloorSheet } from './overview-summary'

function CalloutThumb({ item }: { item: OverviewPointCalloutItem }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const imageUrl = item.product?.imageUrl ?? null
  const showProductPhoto = Boolean(imageUrl && failedSrc !== imageUrl)

  if (showProductPhoto) {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-border/70 sm:size-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl!}
          alt={item.product?.displayName || item.categoryName}
          onError={() => setFailedSrc(imageUrl)}
          className="size-full object-contain"
        />
      </span>
    )
  }

  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-subtle/85 p-1.5 ring-1 ring-border/60 sm:size-10 dark:bg-subtle">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={markerSrc(item.deviceType)}
        alt={item.categoryName}
        className="size-6 object-contain sm:size-7"
      />
    </span>
  )
}

function CalloutCard({
  item,
  active,
  dimmed,
  registerRef,
  onHover,
  onToggleSelect,
}: {
  item: OverviewPointCalloutItem
  active: boolean
  dimmed: boolean
  registerRef?: (key: string, el: HTMLElement | null) => void
  onHover: (key: string | null) => void
  onToggleSelect: (key: string) => void
}) {
  const primaryTitle = item.product ? item.product.displayName : item.categoryName
  const secondaryLine = item.product
    ? [item.product.model || item.product.brandName, item.categoryName].filter(Boolean).join(' · ')
    : '待选型'

  const hasBuyLinks = Boolean(
    item.product &&
    (item.product.hasJdLink || item.product.hasTaobaoUrl || item.product.hasTaobaoTpwd),
  )

  return (
    <div
      ref={registerRef ? (el) => registerRef(item.key, el) : undefined}
      data-slot="overview-callout-card"
      data-callout-key={item.key}
      data-callout-side={item.side}
      data-callout-matched={item.product ? 'true' : 'false'}
      onMouseEnter={() => onHover(item.key)}
      onMouseLeave={() => onHover(null)}
      onClick={(e) => {
        e.stopPropagation()
        onToggleSelect(item.key)
      }}
      className={cn(
        'group flex w-full cursor-pointer flex-col rounded-xl bg-card/95 shadow-2xs ring-1 transition-all duration-150',
        active
          ? 'bg-background shadow-sm ring-primary/75'
          : 'ring-border/75 hover:bg-background hover:ring-border-strong',
        dimmed && !active && 'opacity-65',
      )}
    >
      <button
        type="button"
        aria-pressed={active}
        onFocus={() => onHover(item.key)}
        onBlur={() => onHover(null)}
        onClick={(e) => {
          e.stopPropagation()
          onToggleSelect(item.key)
        }}
        className="flex w-full cursor-pointer items-center gap-2 rounded-xl p-1.5 pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <CalloutThumb item={item} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-1.5">
            <span className="truncate text-xs leading-tight font-medium text-foreground">
              {primaryTitle}
            </span>
            <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
              ×{item.count}
            </span>
          </span>
          <span
            className={cn(
              'mt-1 block truncate text-[11px] leading-tight',
              item.product ? 'font-mono text-muted-foreground' : 'text-muted-foreground/80',
            )}
          >
            {secondaryLine}
          </span>
        </span>
      </button>
      {hasBuyLinks && item.product ? (
        <div className="border-t border-border/50 px-2 py-1">
          <ProductBuyLinks
            productId={item.product.id}
            productName={primaryTitle}
            hasJd={item.product.hasJdLink}
            hasTaobaoUrl={item.product.hasTaobaoUrl}
            hasTaobaoTpwd={item.product.hasTaobaoTpwd}
            size="xs"
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * 项目信息页 2D 平面图画廊舞台（同时复用于高清 Lightbox 放大弹窗）：
 * - 0 点位楼层：清爽居中纯平面图，绝不出空侧栏；
 * - 有点位楼层（`lg+`）：平面图居中、左右双栏承接外引线卡片 + ResizeObserver 精准 SVG 单调贝塞尔引线（同侧零交叉）；
 * - 窄屏（`< lg`）：退化为图下紧凑网格；
 * - 悬停/点选卡片双向脉冲高亮平面图内该品类/商品的全部点位，点击平面图打开高清放大 Lightbox。
 */
export function Overview2dStage({
  floor,
  markerMode = 'symbol',
  showCallouts = true,
  allowZoomTrigger = true,
  inLightbox = false,
  backdropMode = 'standardized',
  standardizeHref,
  onOpenLightbox,
}: {
  floor: OverviewFloorSheet
  markerMode?: 'symbol' | 'product'
  showCallouts?: boolean
  allowZoomTrigger?: boolean
  inLightbox?: boolean
  backdropMode?: 'standardized' | 'original'
  standardizeHref?: string
  onOpenLightbox?: () => void
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [leftExpanded, setLeftExpanded] = useState(false)
  const [rightExpanded, setRightExpanded] = useState(false)
  const [lines, setLines] = useState<ComputedLeaderLine[]>([])
  const [svgSize, setSvgSize] = useState({ w: 0, h: 0 })

  const stageRef = useRef<HTMLDivElement>(null)
  const planBoxRef = useRef<HTMLDivElement>(null)
  const cardElsRef = useRef<Map<string, HTMLElement>>(new Map())

  const callouts = floor.callouts ?? { left: [], right: [], totalGroups: 0 }
  const hasCallouts = showCallouts && callouts.totalGroups > 0
  const hasLeft = hasCallouts && callouts.left.length > 0
  const hasRight = hasCallouts && callouts.right.length > 0

  const leftSlice = useMemo(
    () => selectVisibleSideCallouts(callouts.left, leftExpanded),
    [callouts.left, leftExpanded],
  )
  const rightSlice = useMemo(
    () => selectVisibleSideCallouts(callouts.right, rightExpanded),
    [callouts.right, rightExpanded],
  )
  const visibleItems = useMemo(
    () => [...leftSlice.visible, ...rightSlice.visible],
    [leftSlice.visible, rightSlice.visible],
  )

  // 切换楼层时重置局部展开与点选高亮
  useEffect(() => {
    setHoveredKey(null)
    setSelectedKey(null)
    setLeftExpanded(false)
    setRightExpanded(false)
  }, [floor.id])

  const activeKey = hoveredKey ?? selectedKey
  const activeItem = useMemo(
    () => (activeKey ? (visibleItems.find((it) => it.key === activeKey) ?? null) : null),
    [activeKey, visibleItems],
  )
  const highlightedPointIds = useMemo(
    () => (activeItem ? new Set(activeItem.pointIds) : null),
    [activeItem],
  )

  const registerCardRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) cardElsRef.current.set(key, el)
    else cardElsRef.current.delete(key)
  }, [])

  const recomputeLines = useCallback(() => {
    if (!hasCallouts) {
      setLines([])
      return
    }
    const stageEl = stageRef.current
    const planEl = planBoxRef.current
    if (!stageEl || !planEl) return
    const sr = stageEl.getBoundingClientRect()
    const pr = planEl.getBoundingClientRect()
    if (sr.width <= 0 || sr.height <= 0 || pr.width <= 0 || pr.height <= 0) return

    // 在缩放 Lightbox 内，getBoundingClientRect 受祖先 CSS scale 影响，需按真实布局宽高归一化回 stage 局部坐标
    const scaleX = stageEl.offsetWidth > 0 ? sr.width / stageEl.offsetWidth : 1
    const scaleY = stageEl.offsetHeight > 0 ? sr.height / stageEl.offsetHeight : 1
    const normRect = (r: DOMRect): BoxRect => ({
      left: r.left / scaleX,
      top: r.top / scaleY,
      width: r.width / scaleX,
      height: r.height / scaleY,
    })

    const stageRect = normRect(sr)
    const planRect = normRect(pr)
    const cardRects = new Map<string, BoxRect>()
    for (const item of visibleItems) {
      const el = cardElsRef.current.get(item.key)
      if (!el) continue
      const cr = el.getBoundingClientRect()
      if (cr.width > 0 && cr.height > 0) {
        cardRects.set(item.key, normRect(cr))
      }
    }

    setSvgSize({ w: stageRect.width, h: stageRect.height })
    setLines(
      computeMonotonicLeaderLines({
        items: visibleItems,
        stageRect,
        planRect,
        cardRects,
        marginPx: 8,
      }),
    )
  }, [hasCallouts, visibleItems])

  useLayoutEffect(() => {
    recomputeLines()
    if (!hasCallouts || typeof ResizeObserver === 'undefined') return
    const stageEl = stageRef.current
    const planEl = planBoxRef.current
    const ro = new ResizeObserver(() => recomputeLines())
    if (stageEl) ro.observe(stageEl)
    if (planEl) ro.observe(planEl)
    return () => ro.disconnect()
  }, [hasCallouts, recomputeLines, floor.id, leftExpanded, rightExpanded])

  const handleToggleSelect = useCallback((key: string) => {
    setSelectedKey((prev) => (prev === key ? null : key))
  }, [])

  // 只有真正瘦高的竖图（高宽比 ≥ 1.35）才温和限宽；1174×1200 等近似正方形/常规户型充分撑满中央舞台
  const aspectRatio = floor.width > 0 ? floor.height / floor.width : 1
  const isTallPortraitSheet = aspectRatio >= 1.35
  const displaySheetUrl =
    backdropMode === 'original' && floor.originalUrl
      ? floor.originalUrl
      : (floor.standardizedUrl ?? floor.url)
  const showRawFloorplanHint = !inLightbox && floor.hasStandardizedBackdrop === false

  const planFrame = (
    <div className="mx-auto flex w-full flex-col items-center">
      <div
        ref={planBoxRef}
        data-slot="overview-2d-plan-box"
        data-backdrop-mode={
          backdropMode === 'original' && floor.originalUrl
            ? 'original'
            : floor.hasStandardizedBackdrop
              ? 'standardized'
              : 'raw'
        }
        className={cn(
          'group/plan relative mx-auto w-full overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-border/75 transition-shadow',
          inLightbox
            ? 'max-w-none'
            : !hasCallouts
              ? isTallPortraitSheet
                ? 'max-w-md'
                : 'max-w-4xl'
              : isTallPortraitSheet
                ? 'max-w-[540px]'
                : 'max-w-[780px]',
          allowZoomTrigger && 'hover:ring-border-strong hover:shadow-sm',
        )}
      >
        {allowZoomTrigger && onOpenLightbox ? (
          <button
            type="button"
            data-slot="overview-2d-plan-trigger"
            aria-label={`放大查看 ${floor.name} 高清 2D 平面图`}
            onClick={() => onOpenLightbox()}
            className="block w-full cursor-zoom-in text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <PlanFigure
              sheetUrl={displaySheetUrl}
              sheetWidth={floor.width}
              sheetHeight={floor.height}
              mmPerUnit={floor.mmPerUnit}
              points={floor.points}
              areas={floor.areas}
              mode={markerMode}
              showAreas={false}
              showCodes={false}
              dim={0.92}
              highlightedPointIds={highlightedPointIds}
              className="w-full"
            />
            <span
              data-slot="overview-2d-zoom-pill"
              className="pointer-events-none absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-[11px] font-medium text-foreground shadow-xs ring-1 ring-border/75 backdrop-blur-md transition-all group-hover/plan:bg-background group-hover/plan:ring-border-strong"
            >
              <Maximize2 className="size-3 text-muted-foreground" />
              <span>高清放大</span>
            </span>
          </button>
        ) : (
          <PlanFigure
            sheetUrl={displaySheetUrl}
            sheetWidth={floor.width}
            sheetHeight={floor.height}
            mmPerUnit={floor.mmPerUnit}
            points={floor.points}
            areas={floor.areas}
            mode={markerMode}
            showAreas={false}
            showCodes={false}
            dim={0.96}
            highlightedPointIds={highlightedPointIds}
            className="w-full"
          />
        )}
        {showRawFloorplanHint ? (
          <div
            data-slot="overview-raw-floorplan-hint"
            className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-[11px] text-muted-foreground shadow-xs ring-1 ring-border/75 backdrop-blur-md"
          >
            <span>当前为原始户型图</span>
            {standardizeHref ? (
              <>
                <span aria-hidden="true">·</span>
                <Link
                  href={standardizeHref}
                  data-slot="overview-raw-floorplan-link"
                  onClick={(e) => e.stopPropagation()}
                  className="font-medium text-primary underline-offset-4 transition-colors hover:underline"
                >
                  去规范复刻
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )

  if (!hasCallouts) {
    return (
      <div
        data-slot={inLightbox ? 'overview-lightbox-2d-stage' : 'overview-stage-2d'}
        className={cn(
          'flex items-center justify-center',
          inLightbox
            ? 'w-full'
            : 'min-h-96 bg-subtle/45 px-5 py-7 sm:min-h-112 sm:px-8 sm:py-9 dark:bg-subtle/35',
        )}
      >
        {planFrame}
      </div>
    )
  }

  const desktopGridClass =
    hasLeft && hasRight
      ? 'lg:grid lg:grid-cols-[176px_minmax(0,1fr)_176px] lg:items-center lg:gap-5 xl:grid-cols-[184px_minmax(0,1fr)_184px] xl:gap-6 2xl:grid-cols-[196px_minmax(0,1fr)_196px] 2xl:gap-7'
      : hasLeft
        ? 'lg:grid lg:grid-cols-[192px_minmax(0,1fr)] lg:items-center lg:gap-6'
        : 'lg:grid lg:grid-cols-[minmax(0,1fr)_192px] lg:items-center lg:gap-6'

  const renderDesktopColumn = (
    side: 'left' | 'right',
    slice: { visible: OverviewPointCalloutItem[]; hiddenCount: number },
    expanded: boolean,
    setExpanded: (v: boolean) => void,
    totalCount: number,
  ) => (
    <div
      data-slot={`overview-callout-col-${side}`}
      className="relative z-10 hidden flex-col gap-2 lg:flex"
    >
      {slice.visible.map((item) => (
        <CalloutCard
          key={item.key}
          item={item}
          active={activeKey === item.key}
          dimmed={Boolean(activeKey && activeKey !== item.key)}
          registerRef={registerCardRef}
          onHover={setHoveredKey}
          onToggleSelect={handleToggleSelect}
        />
      ))}
      {slice.hiddenCount > 0 || (expanded && totalCount > 6) ? (
        <button
          type="button"
          data-slot={`overview-callout-expand-${side}`}
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(!expanded)
          }}
          className="inline-flex h-7 w-full cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {expanded ? (
            <>
              <ChevronUp className="size-3.5" />
              <span>收起其余项</span>
            </>
          ) : (
            <>
              <ChevronDown className="size-3.5" />
              <span>展开其余 {slice.hiddenCount} 项</span>
            </>
          )}
        </button>
      ) : null}
    </div>
  )

  return (
    <div
      data-slot={inLightbox ? 'overview-lightbox-2d-stage' : 'overview-stage-2d'}
      onClick={() => {
        if (selectedKey) setSelectedKey(null)
      }}
      className={cn(
        inLightbox ? 'w-full' : 'bg-subtle/45 px-3 py-5 sm:px-4 sm:py-6 dark:bg-subtle/35',
      )}
    >
      {/* 桌面端（lg+）：居中 2D 平面图 + 左右双栏外引线画廊 + 精确对齐 SVG 折线层 */}
      <div ref={stageRef} className={cn('relative mx-auto w-full', desktopGridClass)}>
        {hasLeft
          ? renderDesktopColumn(
              'left',
              leftSlice,
              leftExpanded,
              setLeftExpanded,
              callouts.left.length,
            )
          : null}

        <div className="relative z-[1] min-w-0">{planFrame}</div>

        {hasRight
          ? renderDesktopColumn(
              'right',
              rightSlice,
              rightExpanded,
              setRightExpanded,
              callouts.right.length,
            )
          : null}

        {/* 精准外引线 SVG 层（仅桌面端显示，同侧零交叉） */}
        {lines.length > 0 && svgSize.w > 0 && svgSize.h > 0 ? (
          <svg
            data-slot="overview-callout-svg"
            aria-hidden="true"
            viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
            className="pointer-events-none absolute inset-0 z-[5] hidden size-full overflow-visible lg:block"
          >
            {lines.map((line) => {
              const isActive = activeKey === line.key
              const isDimmed = Boolean(activeKey && !isActive)
              return (
                <g
                  key={line.key}
                  data-slot="overview-callout-line"
                  data-callout-key={line.key}
                  data-highlighted={isActive ? 'true' : 'false'}
                  style={{
                    opacity: isActive ? 1 : isDimmed ? 0.22 : 0.72,
                    transition: 'opacity 150ms ease',
                  }}
                >
                  <path
                    d={line.pathD}
                    fill="none"
                    className={cn(
                      isActive ? 'stroke-primary' : 'stroke-neutral-400 dark:stroke-neutral-500',
                    )}
                    strokeWidth={isActive ? 1.85 : 1.15}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* 图内锚点白底防撞圈 + 实心点 */}
                  <circle
                    cx={line.ax}
                    cy={line.ay}
                    r={isActive ? 5.2 : 4}
                    fill="#ffffff"
                    fillOpacity={0.95}
                  />
                  <circle
                    cx={line.ax}
                    cy={line.ay}
                    r={isActive ? 3.2 : 2.5}
                    className={isActive ? 'fill-primary' : undefined}
                    fill={isActive ? undefined : line.color}
                  />
                  {/* 卡片边缘精致端点 */}
                  <circle
                    cx={line.cx}
                    cy={line.cy}
                    r={isActive ? 2.8 : 2}
                    className={cn(
                      isActive ? 'fill-primary' : 'fill-neutral-400 dark:fill-neutral-500',
                    )}
                  />
                </g>
              )
            })}
          </svg>
        ) : null}
      </div>

      {/* 窄屏（< lg）：优雅退化为图下紧凑双列/三列网格，保留双向脉冲高亮 */}
      <div data-slot="overview-callout-mobile-grid" className="mt-4 lg:hidden">
        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:grid-cols-3">
          {visibleItems.map((item) => (
            <CalloutCard
              key={`m-${item.key}`}
              item={item}
              active={activeKey === item.key}
              dimmed={Boolean(activeKey && activeKey !== item.key)}
              onHover={setHoveredKey}
              onToggleSelect={handleToggleSelect}
            />
          ))}
        </div>
        {leftSlice.hiddenCount + rightSlice.hiddenCount > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setLeftExpanded(true)
              setRightExpanded(true)
            }}
            className="mt-2.5 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-lg bg-card/80 text-xs font-medium text-muted-foreground ring-1 ring-border/70 transition-colors hover:bg-card hover:text-foreground"
          >
            <ChevronDown className="size-3.5" />
            <span>展开其余 {leftSlice.hiddenCount + rightSlice.hiddenCount} 项设备</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
