'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'
import { PointDisplayEffects } from '@/components/point-display-effects'

import { clamp, polyBox } from '../core/geometry'
import {
  buildDefaultWallStripPath,
  isLightStripSymbol,
  snapStripTarget,
  stripPathOf,
} from '../core/light-strip-path'
import { areaPoly, areasOf, sheetAt, sheetAtIn } from '../core/ops'
import type { SystemPack } from '../core/pack'
import {
  lookOptionsFor,
  symbolGeom,
  type DeviceDefaults,
  type ProductImageLookup,
  type SymbolGeom,
  type SymbolLook,
} from '../core/symbols'
import type {
  BoardDoc,
  BoardFile,
  BoardTool,
  Box,
  SheetObj,
  SymbolObj,
  SymbolTemplate,
  Vec,
  Viewport,
  ViewSettings,
} from '../core/types'
import {
  clampViewport,
  panBy,
  toScene,
  visibleBox,
  wheelZoomFactor,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomAt,
  type Size,
  type ViewportBounds,
} from '../core/viewport'
import { sheetContentBox } from '../core/sheet-content-bounds'
import { hasVisibleOverlay } from '../core/visible-overlay'
import {
  AreaDraft,
  BoardSvgDefs,
  CalibLine,
  CLOSE_PX,
  CoverageHandlesOverlay,
  Grid,
  PolyDraft,
  rectOf,
  Rulers,
  ScaleBar,
  SelectionOverlay,
  SNAP_PX,
  snapToNeighbors,
} from './canvas-overlays'
import { coverageHandles, coveragePath } from './coverage-geometry'
import { hitTest, type Hit } from './hit'
import {
  AreaView,
  OverlayView,
  RawView,
  SHEET_STYLE_META,
  SheetView,
  SymbolLabel,
  SymbolView,
} from './layers'
import { isTyping, snapAxis } from './light-strip-interaction'
import { LightStripDraft } from './light-strip-render'
import {
  computeDragPreview,
  computeMarqueeSelection,
  deleteHitVertex,
  resolveHoverCursor,
  type Gesture,
  type Preview,
} from './board-gestures'

export type CanvasContext = { hit: Hit | null; scene: Vec; local: Vec; wrap: Size }

export type BoardCanvasProps = {
  doc: BoardDoc
  files: Record<string, BoardFile>
  pack: SystemPack
  view: ViewSettings
  viewport: Viewport
  viewportBounds?: ViewportBounds | null
  onViewport: (v: Viewport) => void
  onSize: (size: Size) => void
  tool: BoardTool
  armed: SymbolTemplate | null
  selection: ReadonlySet<string>
  onSelection: (ids: Set<string>) => void
  hidden?: ReadonlySet<string>
  readOnly?: boolean
  dark?: boolean
  ready?: boolean
  activeSheetId?: string | null
  /** 可选：每张图纸的轻量内容框覆盖（由外层视口 hook 传入，含图片非白探测结果） */
  sheetContentBoxes?: Readonly<Record<string, Box | null>>
  onCommit: (doc: BoardDoc) => void
  onPlace: (at: Vec) => void
  /** 完成折线灯带绘制（直线 / L / U 型路径） */
  onPlaceStrip?: (path: Vec[]) => void
  /** 画完区域：box 是外接框；poly 有值时是多边形（点出来的轮廓），否则是拖出来的矩形 */
  onCreateArea: (box: Box, poly?: Vec[]) => void
  onCalibrateLine: (sheet: SheetObj, a: Vec, b: Vec) => void
  onCalibrateRequest?: () => void
  onContextMenu: (ctx: CanvasContext) => void
  dropType?: string
  onDrop?: (data: string, at: Vec) => void
  /**
   * 产品照片查表（可选）：只有 iconStyle === 'photo' 时会用到。
   * 不传时 photo 风格回退默认图标——方案页、打印、导出都不需要改。
   */
  productImage?: ProductImageLookup | null
  /**
   * 项目默认型号（可选）：点位没有自己的 productId 时，按设备类型取默认型号的照片。
   * 只影响实拍风格的显示，不写回图纸数据。
   */
  defaults?: DeviceDefaults | null
  className?: string
}

const EMPTY = new Set<string>()
/** 显示尺寸小于这个像素时用小图（线条预先加粗过） */
const SMALL_PX = 44

export function BoardCanvas(props: BoardCanvasProps) {
  const {
    doc,
    files,
    pack,
    view,
    viewport,
    selection,
    hidden = EMPTY,
    readOnly = false,
    dark = false,
  } = props
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const sizeRef = useRef(size)
  sizeRef.current = size
  const [preview, setPreviewState] = useState<Preview | null>(null)
  const [hover, setHover] = useState<{ cursor: string; pos: Vec | null; areaId: string | null }>({
    cursor: 'default',
    pos: null,
    areaId: null,
  })
  const [space, setSpace] = useState(false)
  // 正在点出的区域轮廓（画区域工具）
  const [polyDraft, setPolyDraftState] = useState<Vec[]>([])
  const polyDraftRef = useRef<Vec[]>([])
  const setPolyDraft = (pts: Vec[]) => {
    polyDraftRef.current = pts
    setPolyDraftState(pts)
  }
  // 正在逐点拉出的折线发光灯带
  const [stripDraft, setStripDraftState] = useState<Vec[]>([])
  const stripDraftRef = useRef<Vec[]>([])
  const setStripDraft = (pts: Vec[]) => {
    stripDraftRef.current = pts
    setStripDraftState(pts)
  }
  const gesture = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, Vec>())
  const previewRef = useRef<Preview | null>(null)
  const setPreview = (p: Preview | null) => {
    previewRef.current = p
    setPreviewState(p)
  }
  const latest = useRef(props)
  latest.current = props
  const spaceRef = useRef(false)
  const effectsClipId = `board-effects-${useId().replace(/:/g, '')}`

  const shown = preview?.doc ?? doc
  const productImage = props.productImage ?? null
  const defaults = props.defaults ?? null

  /** 统一的 look：图标风格来自 view.iconStyle，产品照片按需查表 */
  const lookAt = useCallback(
    (o: Pick<SymbolObj, 'symbolId' | 'data'>) =>
      pack.look(o, lookOptionsFor(o, view.iconStyle, productImage, defaults)),
    [pack, view.iconStyle, productImage, defaults],
  )

  const sheets = useMemo(
    () => shown.objects.filter((o): o is SheetObj => o.kind === 'sheet'),
    [shown],
  )

  // 一次遍厉同时算好每个符号的 look 与几何（避免渲染图标与代号时再重复查 2 次 lookAt 和扫图纸）
  const { geoms, looks } = useMemo(() => {
    const gMap = new Map<string, SymbolGeom>()
    const lMap = new Map<string, SymbolLook>()
    for (const o of shown.objects) {
      if (o.kind !== 'symbol') continue
      const look = lookAt(o)
      lMap.set(o.id, look)
      gMap.set(o.id, symbolGeom(o, look, view, sheetAtIn(sheets, o.x, o.y)?.mmPerUnit ?? null))
    }
    return { geoms: gMap, looks: lMap }
  }, [shown, sheets, lookAt, view])
  const geomsRef = useRef(geoms)
  geomsRef.current = geoms

  // 系统包的辅助图层（覆盖圈、开关控灯关联……）：只在打开时计算
  const overlayShapes = useMemo(() => {
    const visibleDoc = {
      objects: shown.objects.filter((o) => o.kind !== 'symbol' || !hidden.has(o.id)),
    }
    return (pack.overlays ?? [])
      .filter((o) => view.overlays?.[o.id])
      .map((o) => ({ id: o.id, shapes: o.build(visibleDoc) }))
  }, [pack, view.overlays, shown, hidden])

  const coverageMode = view.coverageMode ?? 'selected'
  const coverage = useMemo(() => {
    if (!view.layers.symbol || coverageMode === 'off' || !pack.coverage) return []
    if (coverageMode === 'selected' && !selection.size) return []
    return pack.coverage
      .build(shown, coverageMode === 'selected' ? selection : undefined)
      .filter((shape) => !hidden.has(shape.id))
  }, [coverageMode, view.layers.symbol, pack, shown, selection, hidden])
  const editableCoverage =
    !readOnly && props.tool === 'select' && !props.armed && !space && selection.size === 1
      ? coverage.find((shape) => selection.has(shape.id))
      : undefined
  const coverageRotateId = editableCoverage?.angleDeg ? editableCoverage.id : undefined

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const s = { w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }
      setSize(s)
      latest.current.onSize(s)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const local = (e: { clientX: number; clientY: number }): Vec => {
    const r = wrapRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const hitAt = useCallback(
    (p: Vec) => {
      const c = latest.current
      return hitTest(p, {
        doc: c.doc,
        geoms: geomsRef.current,
        view: c.view,
        zoom: c.viewport.zoom,
        hidden: c.hidden ?? EMPTY,
        selection: c.selection,
        readOnly: !!c.readOnly,
        coverageRotateId,
      })
    },
    [coverageRotateId],
  )

  /* ---------------- 点出区域轮廓 ---------------- */

  const closeDraft = useCallback(() => {
    const pts = polyDraftRef.current
    if (pts.length >= 3) latest.current.onCreateArea(polyBox(pts), pts)
    polyDraftRef.current = []
    setPolyDraftState([])
  }, [])

  /** 加一个顶点：Shift 画水平 / 垂直线；靠近上一个点或起点的横纵坐标时自动对齐；点回起点闭合 */
  const addDraftPoint = (p: Vec, shift: boolean) => {
    const zoom = latest.current.viewport.zoom
    const pts = polyDraftRef.current
    if (!pts.length) return setPolyDraft([p])
    const last = pts[pts.length - 1]
    if (pts.length >= 3 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) * zoom <= CLOSE_PX)
      return closeDraft()
    const q = shift ? snapAxis(last, p) : snapToNeighbors(p, [last, pts[0]], SNAP_PX / zoom)
    // 双击时第二下落在同一位置：不重复加点
    if (Math.hypot(q.x - last.x, q.y - last.y) * zoom < 3) return
    setPolyDraft([...pts, q])
  }

  const commitStripDraft = useCallback((pts: Vec[], fallbackAt?: Vec) => {
    const c = latest.current
    if (pts.length >= 2) {
      if (c.onPlaceStrip) c.onPlaceStrip(pts)
      else c.onPlace(pts[0])
    } else if (pts.length === 1 && fallbackAt) {
      const mm = sheetAt(c.doc, fallbackAt.x, fallbackAt.y)?.mmPerUnit ?? null
      const defaultPath = buildDefaultWallStripPath(fallbackAt, areasOf(c.doc), mm)
      if (c.onPlaceStrip) c.onPlaceStrip(defaultPath)
      else c.onPlace(fallbackAt)
    }
    stripDraftRef.current = []
    setStripDraftState([])
  }, [])

  // 换工具 / 取消灯带装备时丢弃没画完的草稿
  useEffect(() => {
    if (props.tool !== 'area' && polyDraftRef.current.length) setPolyDraft([])
  }, [props.tool])
  useEffect(() => {
    if (!isLightStripSymbol(props.armed) && stripDraftRef.current.length) setStripDraft([])
  }, [props.armed])

  // 画轮廓 / 折线灯带时的快捷键：Enter 完成、Esc 结束、Backspace 撤回一个点
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping()) return
      if (stripDraftRef.current.length) {
        const pts = stripDraftRef.current
        if (e.key === 'Enter') commitStripDraft(pts, pts[0])
        else if (e.key === 'Escape') {
          if (pts.length >= 2) commitStripDraft(pts)
          else setStripDraft([])
        } else if (e.key === 'Backspace' || e.key === 'Delete') setStripDraft(pts.slice(0, -1))
        else return
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (!polyDraftRef.current.length) return
      if (e.key === 'Enter') closeDraft()
      else if (e.key === 'Escape') setPolyDraft([])
      else if (e.key === 'Backspace' || e.key === 'Delete')
        setPolyDraft(polyDraftRef.current.slice(0, -1))
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closeDraft, commitStripDraft])

  // 滚轮：平移；Ctrl / ⌘ + 滚轮（含触控板双指捏合）：缩放
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = latest.current
      const l = local(e)
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      if (e.ctrlKey || e.metaKey)
        c.onViewport(
          zoomAt(
            c.viewport,
            l.x,
            l.y,
            c.viewport.zoom * wheelZoomFactor(e.deltaY, e.deltaMode),
            c.viewportBounds,
            sizeRef.current,
          ),
        )
      else {
        let dx = e.deltaX * unit
        let dy = e.deltaY * unit
        if (e.shiftKey && !dx) [dx, dy] = [dy, 0]
        c.onViewport(panBy(c.viewport, -dx, -dy, c.viewportBounds, sizeRef.current))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 按住空格临时平移
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTyping() || hasVisibleOverlay()) return
      if (!wrapRef.current?.matches(':hover')) return
      e.preventDefault()
      if (!spaceRef.current) {
        spaceRef.current = true
        setSpace(true)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      spaceRef.current = false
      setSpace(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return
    const c = latest.current
    const l = local(e)
    const p = toScene(c.viewport, l.x, l.y)
    pointers.current.set(e.pointerId, l)
    wrapRef.current?.setPointerCapture(e.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      setPreview(null)
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      gesture.current = {
        t: 'pinch',
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startZoom: c.viewport.zoom,
        anchor: toScene(c.viewport, mid.x, mid.y),
      }
      return
    }
    if (pointers.current.size > 2) return
    const touch = e.pointerType === 'touch'
    if (e.button === 1 || spaceRef.current || c.tool === 'pan') {
      gesture.current = { t: 'pan', last: l, moved: false, clearOnTap: false }
      return
    }
    if (c.armed && !c.readOnly) {
      if (isLightStripSymbol(c.armed)) {
        gesture.current = { t: 'strip-draw', start: p, startLocal: l, drag: false }
        return
      }
      c.onPlace(p)
      return
    }
    if (c.tool === 'area' && !c.readOnly) {
      gesture.current = { t: 'area', start: p, startLocal: l, drag: false }
      return
    }
    if (c.tool === 'calibrate' && !c.readOnly) {
      const sheet = sheetAt(c.doc, p.x, p.y)
      if (sheet) gesture.current = { t: 'calibrate', sheet, start: p }
      return
    }
    const handle = (e.target as SVGElement).getAttribute('data-coverage-handle')
    if (editableCoverage && (handle === 'radius' || handle === 'angle')) {
      const handles = coverageHandles(
        editableCoverage,
        visibleBox(c.viewport, size),
        c.viewport.zoom,
      )
      const target = handles.find((candidate) => candidate.kind === handle)!
      gesture.current = {
        t: 'coverage',
        shape: editableCoverage,
        handle: target,
        start: p,
        startLocal: l,
      }
      return
    }
    const hit = hitAt(p)
    if (hit?.kind === 'vertex' || hit?.kind === 'mid') {
      const o = c.doc.objects.find((x) => x.id === hit.id)
      const orig = o?.kind === 'area' ? areaPoly(o) : o?.kind === 'symbol' ? stripPathOf(o) : null
      if (o && orig) {
        const target = o.kind === 'symbol' ? 'symbol' : 'area'
        gesture.current =
          hit.kind === 'vertex'
            ? {
                t: 'vertex',
                target,
                id: o.id,
                index: hit.index,
                orig,
                start: p,
                startLocal: l,
                moved: false,
              }
            : { t: 'insert', target, id: o.id, index: hit.index, orig, start: p }
      }
      return
    }
    if (hit?.kind === 'handle') {
      const o = c.doc.objects.find((x) => x.id === hit.id)
      if (o?.kind === 'symbol')
        gesture.current = {
          t: 'rotate',
          id: o.id,
          center: { x: o.x, y: o.y },
          origAngle: o.angle,
          startAngle: Math.atan2(p.y - o.y, p.x - o.x),
        }
      return
    }
    if (hit && hit.kind !== 'sheet') {
      let sel = new Set(c.selection)
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        if (sel.has(hit.id)) sel.delete(hit.id)
        else sel.add(hit.id)
        c.onSelection(sel)
        if (!sel.has(hit.id)) return
      } else if (!sel.has(hit.id)) {
        sel = new Set([hit.id])
        c.onSelection(sel)
      }
      if (!c.readOnly)
        gesture.current = { t: 'move', start: p, startLocal: l, ids: [...sel], moved: false }
      return
    }
    if (touch || c.readOnly) gesture.current = { t: 'pan', last: l, moved: false, clearOnTap: true }
    else gesture.current = { t: 'marquee', start: p, startLocal: l, additive: e.shiftKey }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const c = latest.current
    const l = local(e)
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, l)
    const g = gesture.current
    const p = toScene(c.viewport, l.x, l.y)
    if (!g) {
      const hit =
        spaceRef.current ||
        c.tool === 'pan' ||
        c.armed ||
        c.tool === 'area' ||
        c.tool === 'calibrate'
          ? null
          : hitAt(p)
      const cursor = resolveHoverCursor({
        space: spaceRef.current,
        tool: c.tool,
        armed: Boolean(c.armed),
        readOnly: Boolean(c.readOnly),
        hit,
      })
      const hoveredAreaId =
        hit &&
        (hit.kind === 'area' ||
          ((hit.kind === 'vertex' || hit.kind === 'mid') &&
            c.doc.objects.some((o) => o.kind === 'area' && o.id === hit.id)))
          ? hit.id
          : null
      const pos = c.armed || (c.tool === 'area' && !c.readOnly) ? p : null
      if (cursor !== hover.cursor || pos || hover.pos || hoveredAreaId !== hover.areaId)
        setHover({ cursor, pos, areaId: hoveredAreaId })
      return
    }
    if (g.t === 'pan') {
      const dx = l.x - g.last.x
      const dy = l.y - g.last.y
      if (Math.abs(dx) + Math.abs(dy) > 0) {
        c.onViewport(panBy(c.viewport, dx, dy, c.viewportBounds, sizeRef.current))
        g.last = l
        g.moved = true
      }
      return
    }
    if (g.t === 'pinch') {
      const pts = [...pointers.current.values()]
      if (pts.length < 2) return
      const [a, b] = pts
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const safeStartZ =
        Number.isFinite(g.startZoom) && g.startZoom > 0 ? Math.max(ZOOM_MIN, g.startZoom) : 1
      const computedZ =
        g.startDist > 0 ? (safeStartZ * Math.hypot(a.x - b.x, a.y - b.y)) / g.startDist : safeStartZ
      const rawZ = clamp(Number.isFinite(computedZ) ? computedZ : safeStartZ, ZOOM_MIN, ZOOM_MAX)
      const next: Viewport = {
        zoom: rawZ,
        scrollX: mid.x / rawZ - g.anchor.x,
        scrollY: mid.y / rawZ - g.anchor.y,
      }
      c.onViewport(
        c.viewportBounds
          ? clampViewport(
              zoomAt(
                {
                  zoom: safeStartZ,
                  scrollX: mid.x / safeStartZ - g.anchor.x,
                  scrollY: mid.y / safeStartZ - g.anchor.y,
                },
                mid.x,
                mid.y,
                rawZ,
                c.viewportBounds,
                sizeRef.current,
              ),
              sizeRef.current,
              c.viewportBounds,
            )
          : clampViewport(next, sizeRef.current),
      )
      return
    }
    const nextPreview = computeDragPreview(g, {
      doc: c.doc,
      pack: c.pack,
      readOnly: Boolean(c.readOnly),
      viewport: c.viewport,
      p,
      l,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      hasPolyDraft: polyDraftRef.current.length > 0,
      hasStripDraft: stripDraftRef.current.length > 0,
    })
    if (nextPreview !== undefined) setPreview(nextPreview)
  }

  const finish = (e: React.PointerEvent, cancel = false) => {
    pointers.current.delete(e.pointerId)
    const c = latest.current
    const g = gesture.current
    const pv = previewRef.current
    if (g?.t === 'pinch') {
      if (pointers.current.size === 0) gesture.current = null
      return
    }
    gesture.current = null
    setPreview(null)
    if (!g || cancel) return
    switch (g.t) {
      case 'move':
      case 'vertex':
      case 'insert':
      case 'rotate':
      case 'coverage':
        if (!c.readOnly && pv?.doc && pv.doc !== c.doc) c.onCommit(pv.doc)
        break
      case 'pan':
        if (!g.moved && g.clearOnTap) {
          const hit = hitAt(toScene(c.viewport, local(e).x, local(e).y))
          c.onSelection(
            hit && (hit.kind === 'symbol' || hit.kind === 'area' || hit.kind === 'raw')
              ? new Set([hit.id])
              : new Set(),
          )
        }
        break
      case 'marquee': {
        const box = pv?.marquee
        if (!box || box.w * c.viewport.zoom < 3) {
          if (!g.additive) c.onSelection(new Set())
          break
        }
        c.onSelection(
          computeMarqueeSelection({
            doc: c.doc,
            view: c.view,
            hidden: c.hidden ?? EMPTY,
            selection: c.selection,
            box,
            additive: g.additive,
          }),
        )
        break
      }
      case 'area': {
        if (g.drag) {
          if (pv?.draft && pv.draft.w >= 16 && pv.draft.h >= 16) c.onCreateArea(pv.draft)
        } else {
          const l = local(e)
          addDraftPoint(toScene(c.viewport, l.x, l.y), e.shiftKey)
        }
        break
      }
      case 'strip-draw': {
        if (g.drag) {
          if (pv?.stripDrag?.next) commitStripDraft([g.start, pv.stripDrag.next])
        } else {
          const l = local(e)
          const pt = toScene(c.viewport, l.x, l.y)
          const pts = stripDraftRef.current
          if (!pts.length) {
            setStripDraft([pt])
          } else {
            const last = pts[pts.length - 1]
            if (Math.hypot(pt.x - last.x, pt.y - last.y) * c.viewport.zoom <= 7) {
              commitStripDraft(pts, pts[0])
            } else {
              const { point: q } = snapStripTarget(last, pt, {
                forceAngle: e.shiftKey,
                disableSnap: e.altKey,
                neighbors: pts,
                axisTol: SNAP_PX / c.viewport.zoom,
              })
              setStripDraft([...pts, q])
            }
          }
        }
        break
      }
      case 'calibrate':
        if (pv?.calib) {
          const [a, b] = pv.calib
          if (Math.hypot(a.x - b.x, a.y - b.y) >= 10) c.onCalibrateLine(g.sheet, a, b)
        }
        break
    }
  }

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    if (stripDraftRef.current.length) {
      if (stripDraftRef.current.length >= 2) commitStripDraft(stripDraftRef.current)
      else setStripDraft([])
      return
    }
    const c = latest.current
    const l = local(e)
    const p = toScene(c.viewport, l.x, l.y)
    let hit = hitAt(p)
    if (hit?.kind === 'handle') hit = { kind: 'symbol', id: hit.id }
    else if (hit?.kind === 'vertex' || hit?.kind === 'mid') {
      const owner = c.doc.objects.find((x) => x.id === hit!.id)
      hit = { kind: owner?.kind === 'symbol' ? 'symbol' : 'area', id: hit.id }
    }
    if (hit && hit.kind !== 'sheet' && !c.selection.has(hit.id)) c.onSelection(new Set([hit.id]))
    c.onContextMenu({ hit, scene: p, local: l, wrap: size })
  }

  /** 双击：画轮廓/灯带时完成；选中区域或折线灯带时双击顶点删除（区域>=3、灯带>=2） */
  const onDoubleClick = (e: React.MouseEvent) => {
    const c = latest.current
    if (c.readOnly) return
    if (isLightStripSymbol(c.armed)) {
      if (stripDraftRef.current.length)
        commitStripDraft(stripDraftRef.current, stripDraftRef.current[0])
      return
    }
    if (c.tool === 'area') {
      if (polyDraftRef.current.length >= 3) closeDraft()
      return
    }
    const l = local(e)
    const next = deleteHitVertex(c.doc, hitAt(toScene(c.viewport, l.x, l.y)))
    if (next !== c.doc) c.onCommit(next)
  }

  const z = viewport.zoom
  const vis = visibleBox(viewport, size)
  const objs = shown.objects
  const activeSheet = sheets.find((s) => s.sheetId === props.activeSheetId) ?? sheets[0] ?? null
  const cursor = gesture.current?.t === 'pan' ? 'grabbing' : space ? 'grab' : hover.cursor
  const sheetStyle = view.sheetStyle ?? 'cad'
  const hoveredAreaId =
    view.layers.area && !preview?.marquee && !preview?.calib ? hover.areaId : null
  const areaEditingMode =
    !readOnly && (props.tool === 'area' || Boolean(preview?.draft) || polyDraft.length > 0)
  const overlaySelection = useMemo(() => {
    if (view.layers.area || !selection.size) return selection
    const areaIds = new Set(objs.filter((o) => o.kind === 'area').map((o) => o.id))
    if (![...selection].some((id) => areaIds.has(id))) return selection
    return new Set([...selection].filter((id) => !areaIds.has(id)))
  }, [view.layers.area, selection, objs])
  const stripArmed = !readOnly && isLightStripSymbol(props.armed)
  const stripHoverSnap =
    stripArmed && stripDraft.length > 0 && hover.pos
      ? snapStripTarget(stripDraft[stripDraft.length - 1], hover.pos, {
          neighbors: stripDraft,
          axisTol: SNAP_PX / z,
        })
      : null
  const ghost =
    props.armed && hover.pos && !stripArmed
      ? (() => {
          const o: SymbolObj = {
            kind: 'symbol',
            id: '__ghost',
            x: hover.pos!.x,
            y: hover.pos!.y,
            code: '',
            angle: props.armed!.angle ?? 0,
            ...props.armed!,
          }
          const look = lookAt(o)
          const g = symbolGeom(o, look, view, sheetAtIn(sheets, o.x, o.y)?.mmPerUnit ?? null)
          return (
            <SymbolView
              o={o}
              g={g}
              look={look}
              small={Math.max(g.imgW, g.imgH) * z < SMALL_PX}
              ghost
              iconStyle={view.iconStyle}
              mmPerUnit={sheetAtIn(sheets, o.x, o.y)?.mmPerUnit ?? null}
              symbolSize={view.symbolSize}
            />
          )
        })()
      : null

  return (
    <div
      ref={wrapRef}
      role="application"
      aria-label="画板"
      tabIndex={0}
      className={cn(
        'relative size-full touch-none overflow-hidden bg-canvas outline-none select-none',
        props.className,
      )}
      // 选中框、区域高亮跟随主题强调色（繁梦紫 / 青碧 / 经典），深浅色由 CSS 变量切换，服务端与客户端首帧一致
      style={{
        cursor,
        ['--board-accent' as string]: 'var(--primary)',
        ['--board-accent-soft' as string]: 'color-mix(in oklch, var(--primary) 9%, transparent)',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
      onPointerLeave={() =>
        (hover.pos || hover.areaId) && setHover((h) => ({ ...h, pos: null, areaId: null }))
      }
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      onDragOver={(e) => {
        if (props.dropType && e.dataTransfer.types.includes(props.dropType)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={(e) => {
        const data = props.dropType ? e.dataTransfer.getData(props.dropType) : ''
        if (!data) return
        e.preventDefault()
        const l = local(e)
        props.onDrop?.(data, toScene(viewport, l.x, l.y))
      }}
    >
      <svg
        className={cn(
          'absolute inset-0 size-full transition-opacity',
          props.ready === false && 'opacity-0',
        )}
        aria-hidden
      >
        <BoardSvgDefs effectsClipId={effectsClipId} sheets={sheets} dark={dark} />
        {!dark && sheets.length > 0 ? (
          <rect
            data-slot="board-canvas-backdrop"
            width="100%"
            height="100%"
            fill={(SHEET_STYLE_META[sheetStyle] ?? SHEET_STYLE_META.cad).paperFill}
          />
        ) : null}
        <g transform={`scale(${z}) translate(${viewport.scrollX} ${viewport.scrollY})`}>
          {view.layers.sheet
            ? sheets.map((s, idx) => {
                const content =
                  props.sheetContentBoxes !== undefined
                    ? (props.sheetContentBoxes[s.sheetId] ?? null)
                    : sheetContentBox(s, doc)
                return (
                  <SheetView
                    key={s.id}
                    s={s}
                    sheetIndex={idx}
                    href={s.fileId ? (files[s.fileId]?.dataURL ?? null) : null}
                    opacity={view.sheetOpacity}
                    titleColor={dark ? '#d4d4d8' : '#3f3f46'}
                    sheetStyle={sheetStyle}
                    framed={dark || sheets.length > 1}
                    dark={dark}
                    titleAnchor={content ? { x: content.x, y: content.y - 8 } : null}
                  />
                )
              })
            : null}
          {view.grid && activeSheet ? (
            <Grid sheet={activeSheet} vis={vis} zoom={z} dark={dark} fullBleed />
          ) : null}
          {view.layers.area
            ? objs.map((o) =>
                o.kind === 'area' ? (
                  <AreaView
                    key={o.id}
                    a={o}
                    selected={selection.has(o.id)}
                    hovered={hoveredAreaId === o.id}
                    editing={areaEditingMode}
                    sheetStyle={sheetStyle}
                  />
                ) : null,
              )
            : null}
          {view.layers.shape
            ? objs.map((o) =>
                o.kind === 'raw' ? (
                  <RawView
                    key={o.id}
                    el={o.el}
                    href={
                      typeof o.el.fileId === 'string' ? (files[o.el.fileId]?.dataURL ?? null) : null
                    }
                  />
                ) : null,
              )
            : null}
          {view.layers.symbol
            ? overlayShapes.map((ov) => (
                <g key={ov.id}>
                  {ov.shapes.effects?.length ? (
                    <g clipPath={`url(#${effectsClipId})`}>
                      <PointDisplayEffects effects={ov.shapes.effects} />
                    </g>
                  ) : null}
                  <OverlayView shapes={ov.shapes} zoom={z} />
                </g>
              ))
            : null}
          {coverage.map((shape) => (
            <path
              key={shape.id}
              data-device-coverage={shape.id}
              data-coverage-estimated={shape.estimated}
              d={coveragePath(shape)}
              fill={shape.color}
              fillOpacity={selection.has(shape.id) ? 0.055 : 0.025}
              stroke={shape.color}
              strokeOpacity={selection.has(shape.id) ? 0.85 : 0.5}
              strokeWidth={selection.has(shape.id) ? 1.5 : 1}
              strokeDasharray={shape.estimated ? '5 4' : undefined}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          ))}
          {view.layers.symbol
            ? objs.map((o) => {
                if (o.kind !== 'symbol' || hidden.has(o.id)) return null
                const g = geoms.get(o.id)!
                return (
                  <SymbolView
                    key={o.id}
                    o={o}
                    g={g}
                    look={looks.get(o.id)!}
                    small={Math.max(g.imgW, g.imgH) * z < SMALL_PX}
                    iconStyle={view.iconStyle}
                    mmPerUnit={sheetAtIn(sheets, o.x, o.y)?.mmPerUnit ?? null}
                    symbolSize={view.symbolSize}
                    selected={selection.has(o.id)}
                  />
                )
              })
            : null}
          {/* 代号单独一层，画在所有图标之上 */}
          {view.layers.symbol && view.labels
            ? objs.map((o) =>
                o.kind === 'symbol' && o.code && !hidden.has(o.id) ? (
                  <SymbolLabel
                    key={o.id}
                    o={o}
                    g={geoms.get(o.id)!}
                    color={looks.get(o.id)!.color}
                  />
                ) : null,
              )
            : null}
          <SelectionOverlay
            doc={shown}
            geoms={geoms}
            selection={overlaySelection}
            zoom={z}
            readOnly={readOnly}
            coverageRotateId={coverageRotateId}
          />
          {editableCoverage ? (
            <CoverageHandlesOverlay editableCoverage={editableCoverage} vis={vis} zoom={z} />
          ) : null}
          {preview?.marquee ? (
            <rect
              {...rectOf(preview.marquee)}
              fill="var(--board-accent-soft)"
              stroke="var(--board-accent)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {preview?.draft ? <AreaDraft box={preview.draft} /> : null}
          {polyDraft.length ? <PolyDraft pts={polyDraft} next={hover.pos} zoom={z} /> : null}
          {preview?.stripDrag ? (
            <LightStripDraft
              pts={preview.stripDrag.pts}
              next={preview.stripDrag.next}
              snappedDeg={preview.stripDrag.snappedDeg}
              zoom={z}
              mmPerUnit={
                sheetAtIn(sheets, preview.stripDrag.pts[0].x, preview.stripDrag.pts[0].y)
                  ?.mmPerUnit ?? null
              }
              cad={view.iconStyle === 'cad'}
            />
          ) : stripDraft.length ? (
            <LightStripDraft
              pts={stripDraft}
              next={stripHoverSnap?.point ?? null}
              snappedDeg={stripHoverSnap?.snappedDeg ?? null}
              zoom={z}
              mmPerUnit={sheetAtIn(sheets, stripDraft[0].x, stripDraft[0].y)?.mmPerUnit ?? null}
              cad={view.iconStyle === 'cad'}
            />
          ) : null}
          {preview?.calib ? <CalibLine a={preview.calib[0]} b={preview.calib[1]} zoom={z} /> : null}
          {ghost}
        </g>
      </svg>
      {coverage.some((shape) => shape.estimated) ? (
        <p className="pointer-events-none absolute right-4 bottom-4 rounded-md bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow-sm">
          虚线范围为估算
        </p>
      ) : null}
      {view.rulers && size.w ? (
        <Rulers
          viewport={viewport}
          size={size}
          sheet={activeSheet}
          dark={dark}
          onCalibrate={props.onCalibrateRequest}
        />
      ) : null}
      {activeSheet?.mmPerUnit && size.w ? (
        <ScaleBar
          mmPerUnit={activeSheet.mmPerUnit}
          zoom={z}
          sheet={activeSheet}
          pack={pack}
          left={view.rulers ? 32 : 12}
          onCalibrate={readOnly ? undefined : props.onCalibrateRequest}
        />
      ) : null}
    </div>
  )
}
