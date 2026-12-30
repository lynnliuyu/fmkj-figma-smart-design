'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTyping } from '@/board/canvas/light-strip-interaction'
import { unionBox } from '@/board/core/geometry'
import type { useBoardHistory } from '@/board/core/history'
import { polylineBounds, stripPathOf } from '@/board/core/light-strip-path'
import { moveObjects, rawBox, sheetsOf } from '@/board/core/ops'
import type {
  BoardDoc,
  BoardObj,
  BoardTool,
  Box,
  SheetObj,
  SymbolObj,
  SymbolTemplate,
  Vec,
  ViewSettings,
  Viewport,
} from '@/board/core/types'
import {
  clampViewport,
  FIT_ZOOM_MAX_RATIO,
  FIT_ZOOM_MIN_RATIO,
  fitBox,
  lerpViewport,
  toScene,
  zoomAt,
  type Size,
  type ViewportBounds,
} from '@/board/core/viewport'
import { hasVisibleOverlay } from '@/board/core/visible-overlay'
import { cloneObjects } from '@/board/packs/smart-home/ops'
import type { PointScope } from '@/lib/point-scopes'
import type { usePointMapToast } from './point-map-toast'

/** 图纸尽量铺满画布，四周仅留 1% 呼吸边：这个状态显示为 100% */
const FIT = 0.99
/** 仅给 18px 图纸标题留出紧凑上沿（原 50px 浪费过多顶部留白） */
const SHEET_TOP_PAD = 24

const sheetFrame = (s: { x: number; y: number; w: number; h: number }): Box => ({
  x: s.x,
  y: s.y - SHEET_TOP_PAD,
  w: s.w,
  h: s.h + SHEET_TOP_PAD,
})

export type InitialFocus = {
  quoteId: string | null
  sheet: string | null
  area: string | null
  point: string | null
  scope: PointScope | null
  action?: string | null
}

export const boxOf = (o: BoardObj): Box | null => {
  if (o.kind === 'symbol') {
    const sp = stripPathOf(o)
    return sp ? polylineBounds(sp, 8) : { x: o.x - 14, y: o.y - 14, w: 28, h: 28 }
  }
  return o.kind === 'raw' ? rawBox(o.el) : { x: o.x, y: o.y, w: o.w, h: o.h }
}

export function usePointMapViewport({
  board,
  sheetObjs,
  rulers,
  initialFocus,
  selection,
  setSelection,
  editorRootRef,
}: {
  board: ReturnType<typeof useBoardHistory>
  sheetObjs: SheetObj[]
  rulers: boolean
  initialFocus?: InitialFocus
  selection: Set<string>
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>
  editorRootRef: React.RefObject<HTMLDivElement | null>
}) {
  const [viewport, setViewportState] = useState<Viewport>({ zoom: 1, scrollX: 0, scrollY: 0 })
  const viewportRef = useRef(viewport)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const sizeRef = useRef(size)
  const [ready, setReady] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const fitState = useRef<{ sheetId: string | null } | null>(null)
  const anim = useRef<number | null>(null)
  const viewBeforeFocus = useRef<Viewport | null>(null)

  // 画布极简内边距：压紧留白让户型图打开即最大化铺满视口（有标尺时仅避让 22px 标尺）
  const insets = useMemo(
    () => ({
      top: rulers ? 22 : 2,
      left: rulers ? 22 : 2,
      right: 2,
      bottom: 4,
    }),
    [rulers],
  )

  const computeBounds = useCallback(
    (s: Size = sizeRef.current): ViewportBounds | null => {
      if (!s.w || !s.h) return null
      const d = board.current.current.doc
      const sheets = sheetsOf(d)
      const union = unionBox(
        sheets.length ? sheets.map(sheetFrame) : d.objects.map(boxOf).filter((b): b is Box => !!b),
      )
      if (!union) return null
      const minZoom = fitBox(union, s, FIT, insets).zoom * FIT_ZOOM_MIN_RATIO
      const firstSheet = sheets[0]
      const activeFitZoom = firstSheet
        ? fitBox(sheetFrame(firstSheet), s, FIT, insets).zoom
        : minZoom
      return {
        box: union,
        minZoom,
        maxZoom: Math.max(activeFitZoom, minZoom) * FIT_ZOOM_MAX_RATIO,
        insets,
      }
    },
    [board, insets],
  )

  const boundsRef = useRef<ViewportBounds | null>(null)
  const viewportBounds = useMemo(() => {
    if (!size.w || !size.h) return null
    const union = unionBox(sheetObjs.map(sheetFrame))
    if (!union) return null
    const minZoom = fitBox(union, size, FIT, insets).zoom * FIT_ZOOM_MIN_RATIO
    const activeFitZoom = sheetObjs[0]
      ? fitBox(sheetFrame(sheetObjs[0]), size, FIT, insets).zoom
      : minZoom
    return {
      box: union,
      minZoom,
      maxZoom: Math.max(activeFitZoom, minZoom) * FIT_ZOOM_MAX_RATIO,
      insets,
    }
  }, [sheetObjs, size, insets])
  boundsRef.current = viewportBounds

  const setViewport = useCallback(
    (v: Viewport, user = true) => {
      if (user) {
        fitState.current = null
        if (anim.current) cancelAnimationFrame(anim.current)
        anim.current = null
      }
      const next = clampViewport(v, sizeRef.current, boundsRef.current ?? computeBounds())
      viewportRef.current = next
      setViewportState(next)
    },
    [computeBounds],
  )

  const animateTo = useCallback(
    (target: Viewport, animate = true) => {
      if (anim.current) cancelAnimationFrame(anim.current)
      const clampedTarget = clampViewport(
        target,
        sizeRef.current,
        boundsRef.current ?? computeBounds(),
      )
      const from = viewportRef.current
      if (!animate || !sizeRef.current.w) return setViewport(clampedTarget, false)
      const t0 = performance.now()
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 280)
        const e = 1 - Math.pow(1 - k, 3)
        setViewport(lerpViewport(from, clampedTarget, e, sizeRef.current), false)
        anim.current = k < 1 ? requestAnimationFrame(step) : null
      }
      anim.current = requestAnimationFrame(step)
    },
    [computeBounds, setViewport],
  )

  const fitSheet = useCallback(
    (sheetId: string | null, animate = true) => {
      const d = board.current.current.doc
      const sheets = sheetsOf(d)
      const s = sheetId ? sheets.find((x) => x.sheetId === sheetId) : null
      const box = s
        ? sheetFrame(s)
        : unionBox(
            sheets.length
              ? sheets.map(sheetFrame)
              : d.objects.map(boxOf).filter((b): b is Box => !!b),
          )
      if (!box || !sizeRef.current.w) return
      animateTo(fitBox(box, sizeRef.current, FIT, insets), animate)
      fitState.current = { sheetId: s?.sheetId ?? null }
    },
    [animateTo, board, insets],
  )

  const focusBox = useCallback(
    (box: Box, factor: number) => {
      if (!sizeRef.current.w) return
      const pad = Math.max(box.w, box.h, 60)
      animateTo(
        fitBox(
          { x: box.x + box.w / 2 - pad / 2, y: box.y + box.h / 2 - pad / 2, w: pad, h: pad },
          sizeRef.current,
          factor,
          insets,
        ),
      )
    },
    [animateTo, insets],
  )

  const onSize = useCallback(
    (s: Size) => {
      sizeRef.current = s
      setSize(s)
      if (fitState.current) fitSheet(fitState.current.sheetId, false)
    },
    [fitSheet],
  )

  // 当前图纸 = 视野中心所在的图纸（O(S) 零拷贝最近查找，替代热路径 slice().sort()）
  const center = size.w ? toScene(viewport, size.w / 2, size.h / 2) : null
  const cx = center?.x
  const cy = center?.y
  const activeSheet: SheetObj | null = useMemo(() => {
    if (cx === undefined || cy === undefined) return sheetObjs[0] ?? null
    let nearest: SheetObj | null = null
    let bestDist = Infinity
    for (const s of sheetObjs) {
      if (cx >= s.x && cx <= s.x + s.w && cy >= s.y - SHEET_TOP_PAD && cy <= s.y + s.h) return s
      const dist = Math.hypot(s.x + s.w / 2 - cx, s.y + s.h / 2 - cy)
      if (dist < bestDist) {
        bestDist = dist
        nearest = s
      }
    }
    return nearest
  }, [cx, cy, sheetObjs])

  const activeSheetId = activeSheet?.sheetId ?? null
  const zoomPct = useMemo(() => {
    if (!activeSheet || !size.w) return Math.round(viewport.zoom * 100)
    const fit = fitBox(sheetFrame(activeSheet), size, FIT, insets).zoom
    return Math.round((viewport.zoom / fit) * 100)
  }, [activeSheet, size, viewport.zoom, insets])

  const zoomBy = useCallback(
    (factor: number) => {
      const v = viewportRef.current
      const s = sizeRef.current
      const bounds = boundsRef.current ?? computeBounds(s)
      setViewport(zoomAt(v, s.w / 2, s.h / 2, v.zoom * factor, bounds, s))
    },
    [computeBounds, setViewport],
  )

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen
    setIsFullscreen(next)
    try {
      if (next && editorRootRef.current?.requestFullscreen) {
        await editorRootRef.current.requestFullscreen()
        const orientation = (
          screen as unknown as { orientation?: { lock?: (mode: string) => Promise<void> } }
        ).orientation
        await orientation?.lock?.('landscape').catch(() => undefined)
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen()
      }
    } catch {
      // fallback to CSS fixed fullscreen when browser fullscreen API is restricted
    }
    setTimeout(() => fitSheet(activeSheetId, false), 80)
  }, [isFullscreen, editorRootRef, fitSheet, activeSheetId])

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        setIsFullscreen(false)
        setTimeout(() => fitSheet(activeSheetId, false), 80)
      }
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [isFullscreen, fitSheet, activeSheetId])

  // 初次定位：从报价单跳回时定位到点位 / 区域 / 楼层，否则铺满第一张图纸
  const focusRef = useRef(initialFocus)
  useEffect(() => {
    if (ready || !size.w) return
    setReady(true)
    const f = focusRef.current
    const d = board.current.current.doc
    if (f?.point) {
      const pt = d.objects.find((o): o is SymbolObj => o.kind === 'symbol' && o.code === f.point)
      if (pt) {
        setSelection(new Set([pt.id]))
        animateTo(fitBox({ x: pt.x - 100, y: pt.y - 70, w: 200, h: 140 }, size, 1, insets), false)
        return
      }
    }
    if (f?.area) {
      const target = f.area.replace(/\s+/g, '')
      const ar = d.objects.find(
        (o) => o.kind === 'area' && (o.id === f.area || o.name.replace(/\s+/g, '') === target),
      )
      if (ar && ar.kind === 'area') {
        setSelection(new Set([ar.id]))
        animateTo(fitBox(ar, size, 0.7, insets), false)
        return
      }
    }
    fitSheet(f?.sheet ?? sheetsOf(d)[0]?.sheetId ?? null, false)
  }, [ready, size, board, animateTo, fitSheet, insets, setSelection])

  const focusArea = useCallback(
    (areaId: string) => {
      const a = board.current.current.doc.objects.find((o) => o.id === areaId)
      if (!a || a.kind !== 'area') return
      if (!viewBeforeFocus.current) viewBeforeFocus.current = viewportRef.current
      setSelection(new Set([areaId]))
      animateTo(fitBox(a, sizeRef.current, 0.7, insets))
    },
    [board, animateTo, insets, setSelection],
  )

  const closeSelectedArea = useCallback(() => {
    setSelection(new Set())
    if (viewBeforeFocus.current) animateTo(viewBeforeFocus.current)
    viewBeforeFocus.current = null
  }, [animateTo, setSelection])

  // 用 Esc 或点空白处取消选中时不还原视角，但要清掉记录，下次定位重新记
  useEffect(() => {
    if (selection.size === 0) viewBeforeFocus.current = null
  }, [selection])

  const focusTargets = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids)
      const d = board.current.current.doc
      const box = unionBox(
        d.objects
          .filter((o) => idSet.has(o.id))
          .map(boxOf)
          .filter((b): b is Box => !!b),
      )
      if (!box) return
      setSelection(idSet)
      focusBox(box, 0.6)
    },
    [board, focusBox, setSelection],
  )

  const focusCoords = useCallback(
    (x: number, y: number, opts?: { selectIds?: string[]; rightInset?: number }) => {
      if (opts?.selectIds && opts.selectIds.length > 0) {
        setSelection(new Set(opts.selectIds))
      }
      if (!sizeRef.current.w) return
      const box: Box = { x: x - 110, y: y - 80, w: 220, h: 160 }
      const targetInsets =
        opts?.rightInset && sizeRef.current.w > opts.rightInset + 220
          ? { ...insets, right: insets.right + opts.rightInset }
          : insets
      animateTo(fitBox(box, sizeRef.current, 0.85, targetInsets))
    },
    [animateTo, insets, setSelection],
  )

  return {
    viewport,
    viewportBounds,
    viewportRef,
    sizeRef,
    ready,
    isFullscreen,
    setViewport,
    fitSheet,
    onSize,
    activeSheet,
    activeSheetId,
    zoomPct,
    zoomBy,
    toggleFullscreen,
    focusArea,
    closeSelectedArea,
    focusTargets,
    focusCoords,
  }
}

const NUDGE: Record<string, [number, number]> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
}

/** 统一键盘快捷键与剪贴板粘贴：单次挂监听 + ref 读取最新状态，避免每次选中/拖拽重建监听器 */
export function usePointMapShortcuts(input: {
  selection: Set<string>
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>
  readOnly: boolean
  save: (automatic?: boolean) => Promise<boolean>
  fitSheet: (sheetId: string | null, animate?: boolean) => void
  activeSheetId: string | null
  zoomBy: (factor: number) => void
  armed: SymbolTemplate | null
  setArmed: React.Dispatch<React.SetStateAction<SymbolTemplate | null>>
  tool: BoardTool
  setTool: React.Dispatch<React.SetStateAction<BoardTool>>
  view: ViewSettings
  setView: (patch: Partial<ViewSettings>) => void
  board: ReturnType<typeof useBoardHistory>
  doc: BoardDoc
  hidden: Set<string>
  viewportRef: React.RefObject<Viewport>
  startCalibrate: () => void
  startAreaTool: () => void
  removeIds: (ids: Iterable<string>) => void
  duplicate: (ids: string[]) => void
  rotate: (ids: Iterable<string>, deg: number) => void
  showToast: ReturnType<typeof usePointMapToast>
}) {
  const clipboard = useRef<BoardObj[]>([])
  const lastPointer = useRef<Vec | null>(null)
  const latestRef = useRef(input)
  latestRef.current = input

  // 记录鼠标位置，粘贴时贴到鼠标处
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      lastPointer.current = { x: e.clientX, y: e.clientY }
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping()) return
      const s = latestRef.current
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (!s.readOnly && mod && key === 'v' && clipboard.current.length) {
        e.preventDefault()
        const src = clipboard.current
        const box = unionBox(src.map(boxOf).filter((b): b is Box => !!b))
        let offset = { x: 24, y: 24 }
        const lp = lastPointer.current
        const wrap = document.querySelector('.point-map-canvas')?.getBoundingClientRect()
        if (
          box &&
          lp &&
          wrap &&
          lp.x >= wrap.left &&
          lp.x <= wrap.right &&
          lp.y >= wrap.top &&
          lp.y <= wrap.bottom
        ) {
          const p = toScene(s.viewportRef.current, lp.x - wrap.left, lp.y - wrap.top)
          offset = { x: p.x - (box.x + box.w / 2), y: p.y - (box.y + box.h / 2) }
        }
        const r = cloneObjects(s.board.current.current.doc, src, offset)
        s.board.commit(r.doc)
        s.setSelection(new Set(r.ids))
        return
      }

      if (hasVisibleOverlay()) return
      const sel = [...s.selection]
      if (mod && key === 's') {
        e.preventDefault()
        if (!s.readOnly) void s.save()
        return
      }
      if (mod && key === '0') {
        e.preventDefault()
        return s.fitSheet(s.activeSheetId)
      }
      if (mod && (key === '=' || key === '+')) {
        e.preventDefault()
        return s.zoomBy(1.2)
      }
      if (mod && key === '-') {
        e.preventDefault()
        return s.zoomBy(1 / 1.2)
      }
      if (key === 'escape') {
        if (s.armed) s.setArmed(null)
        else if (s.tool !== 'select') s.setTool('select')
        else s.setSelection(new Set())
        return
      }
      if (key === 'g' && !mod) return s.setView({ grid: !s.view.grid })
      if (key === 'r' && e.shiftKey && !mod) return s.setView({ rulers: !s.view.rulers })
      if (!mod && key === 'v') return s.setTool('select')
      if (!mod && key === 'h') return s.setTool('pan')
      if (s.readOnly) return
      if (mod && key === 'z') {
        e.preventDefault()
        return e.shiftKey ? s.board.redo() : s.board.undo()
      }
      if (mod && key === 'y') {
        e.preventDefault()
        return s.board.redo()
      }
      if (!mod && key === 'a') return s.startAreaTool()
      if (!mod && key === 'c') return s.startCalibrate()
      if (mod && key === 'a') {
        e.preventDefault()
        return s.setSelection(
          new Set(
            s.doc.objects
              .filter((o) => o.kind === 'symbol' && !s.hidden.has(o.id))
              .map((o) => o.id),
          ),
        )
      }
      if (!sel.length) return
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault()
        return s.removeIds(sel)
      }
      if (mod && key === 'd') {
        e.preventDefault()
        return s.duplicate(sel)
      }
      if (mod && key === 'c') {
        clipboard.current = s.doc.objects.filter((o) => s.selection.has(o.id) && o.kind !== 'sheet')
        return s.showToast({ body: `已复制 ${clipboard.current.length} 个对象` })
      }
      if (key === 'r' && !mod && !e.shiftKey) return s.rotate(sel, 90)
      const nudge = NUDGE[key]
      if (nudge) {
        e.preventDefault()
        const k = e.shiftKey ? 10 : 1
        s.board.commit((d) => moveObjects(d, sel, nudge[0] * k, nudge[1] * k))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
