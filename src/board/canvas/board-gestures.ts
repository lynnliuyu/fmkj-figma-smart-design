import { boxContains, boxInside, normAngle, normBox, snapAngle } from '../core/geometry'
import { snapStripTarget, stripPathOf } from '../core/light-strip-path'
import {
  areaPoly,
  moveObjects,
  rawBox,
  rotateSymbols,
  setAreaPoly,
  setSymbolPath,
} from '../core/ops'
import type { CoverageShape, SystemPack } from '../core/pack'
import type { BoardDoc, Box, SheetObj, Vec, Viewport, ViewSettings } from '../core/types'
import { SNAP_PX, snapToNeighbors } from './canvas-overlays'
import type { CoverageHandle } from './coverage-geometry'
import { HANDLE_CURSOR, type Hit } from './hit'
import {
  neighborsOf,
  snapAxis,
  snapStripMidInsert,
  snapStripVertexMove,
} from './light-strip-interaction'

export type Gesture =
  | { t: 'pan'; last: Vec; moved: boolean; clearOnTap: boolean }
  | { t: 'pinch'; startDist: number; startZoom: number; anchor: Vec }
  | { t: 'move'; start: Vec; startLocal: Vec; ids: string[]; moved: boolean }
  | { t: 'marquee'; start: Vec; startLocal: Vec; additive: boolean }
  | {
      t: 'vertex'
      target: 'area' | 'symbol'
      id: string
      index: number
      orig: Vec[]
      start: Vec
      startLocal: Vec
      moved: boolean
    }
  | { t: 'insert'; target: 'area' | 'symbol'; id: string; index: number; orig: Vec[]; start: Vec }
  | { t: 'rotate'; id: string; center: Vec; origAngle: number; startAngle: number }
  | { t: 'coverage'; shape: CoverageShape; handle: CoverageHandle; start: Vec; startLocal: Vec }
  | { t: 'area'; start: Vec; startLocal: Vec; drag: boolean }
  | { t: 'strip-draw'; start: Vec; startLocal: Vec; drag: boolean }
  | { t: 'calibrate'; sheet: SheetObj; start: Vec }

export type Preview = {
  doc?: BoardDoc
  marquee?: Box
  draft?: Box
  calib?: [Vec, Vec]
  stripDrag?: { pts: Vec[]; next: Vec; snappedDeg: number | null }
}

/** 指针悬停时的光标样式 */
export function resolveHoverCursor(opts: {
  space: boolean
  tool: string
  armed: boolean
  readOnly: boolean
  hit: Hit | null
}): string {
  if (opts.space || opts.tool === 'pan') return 'grab'
  if (opts.armed || opts.tool === 'area' || opts.tool === 'calibrate') return 'crosshair'
  const { hit } = opts
  if (hit?.kind === 'handle') return HANDLE_CURSOR[hit.handle]
  if (hit?.kind === 'vertex') return 'move'
  if (hit?.kind === 'mid') return 'copy'
  if (hit && hit.kind !== 'sheet') return opts.readOnly ? 'pointer' : 'move'
  return 'default'
}

/** 框选结果计算（支持普通点位、折线灯带各折点、区域与原始元素） */
export function computeMarqueeSelection(opts: {
  doc: BoardDoc
  view: ViewSettings
  hidden: ReadonlySet<string>
  selection: ReadonlySet<string>
  box: Box
  additive: boolean
}): Set<string> {
  const sel = new Set(opts.additive ? opts.selection : [])
  for (const o of opts.doc.objects) {
    if (
      o.kind === 'symbol' &&
      opts.view.layers.symbol &&
      !opts.hidden.has(o.id) &&
      (boxContains(opts.box, o) ||
        (stripPathOf(o)?.some((pt) => boxContains(opts.box, pt)) ?? false))
    ) {
      sel.add(o.id)
    } else if (o.kind === 'area' && opts.view.layers.area && boxInside(o, opts.box)) {
      sel.add(o.id)
    } else if (
      o.kind === 'raw' &&
      opts.view.layers.shape &&
      !o.el.locked &&
      boxInside(rawBox(o.el), opts.box)
    ) {
      sel.add(o.id)
    }
  }
  return sel
}

/** 双击命中顶点时删除该顶点（区域保留至少 3 顶点，折线灯带保留至少 2 顶点） */
export function deleteHitVertex(doc: BoardDoc, hit: Hit | null): BoardDoc {
  if (hit?.kind !== 'vertex') return doc
  const o = doc.objects.find((x) => x.id === hit.id)
  if (o?.kind === 'symbol') {
    const sp = stripPathOf(o)
    if (!sp || sp.length <= 2) return doc
    return setSymbolPath(
      doc,
      o.id,
      sp.filter((_, i) => i !== hit.index),
    )
  }
  if (o?.kind === 'area') {
    const poly = areaPoly(o)
    if (poly.length <= 3) return doc
    return setAreaPoly(
      doc,
      o.id,
      poly.filter((_, i) => i !== hit.index),
    )
  }
  return doc
}

/** 拖动中手势的预览文档/覆盖层计算（纯函数，不碰 React state） */
export function computeDragPreview(
  g: Gesture,
  ctx: {
    doc: BoardDoc
    pack: SystemPack
    readOnly: boolean
    viewport: Viewport
    p: Vec
    l: Vec
    shiftKey: boolean
    altKey: boolean
    hasPolyDraft: boolean
    hasStripDraft: boolean
  },
): Preview | null | undefined {
  const { doc, pack, readOnly, viewport, p, l, shiftKey, altKey } = ctx
  switch (g.t) {
    case 'move': {
      if (!g.moved && Math.hypot(l.x - g.startLocal.x, l.y - g.startLocal.y) < 3) return undefined
      g.moved = true
      let dx = p.x - g.start.x
      let dy = p.y - g.start.y
      if (shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      return { doc: moveObjects(doc, g.ids, dx, dy) }
    }
    case 'marquee':
      return { marquee: normBox(g.start, p) }
    case 'vertex': {
      if (!g.moved && Math.hypot(l.x - g.startLocal.x, l.y - g.startLocal.y) < 2) return undefined
      g.moved = true
      const raw = { x: g.orig[g.index].x + p.x - g.start.x, y: g.orig[g.index].y + p.y - g.start.y }
      const pts = g.orig.slice()
      if (g.target === 'symbol') {
        pts[g.index] = snapStripVertexMove(g.orig, g.index, raw, {
          shiftKey,
          altKey,
          axisTol: SNAP_PX / viewport.zoom,
        })
        return { doc: setSymbolPath(doc, g.id, pts) }
      }
      pts[g.index] = altKey
        ? raw
        : snapToNeighbors(raw, neighborsOf(g.orig, g.index), SNAP_PX / viewport.zoom)
      return { doc: setAreaPoly(doc, g.id, pts) }
    }
    case 'insert': {
      const a = g.orig[g.index]
      const b = g.orig[(g.index + 1) % g.orig.length]
      const raw = { x: (a.x + b.x) / 2 + p.x - g.start.x, y: (a.y + b.y) / 2 + p.y - g.start.y }
      if (g.target === 'symbol') {
        const q = snapStripMidInsert(g.orig, g.index, raw, {
          shiftKey,
          altKey,
          axisTol: SNAP_PX / viewport.zoom,
        })
        return {
          doc: setSymbolPath(doc, g.id, [
            ...g.orig.slice(0, g.index + 1),
            q,
            ...g.orig.slice(g.index + 1),
          ]),
        }
      }
      const q = altKey ? raw : snapToNeighbors(raw, [a, b], SNAP_PX / viewport.zoom)
      return {
        doc: setAreaPoly(doc, g.id, [
          ...g.orig.slice(0, g.index + 1),
          q,
          ...g.orig.slice(g.index + 1),
        ]),
      }
    }
    case 'coverage': {
      if (!pack.coverage || readOnly) return undefined
      if (Math.hypot(l.x - g.startLocal.x, l.y - g.startLocal.y) < 2) return null
      const { shape, start, handle } = g
      const radial = (q: Vec) => Math.hypot(q.x - shape.x, q.y - shape.y)
      const bearing = (q: Vec) => Math.atan2(q.y - shape.y, q.x - shape.x)
      const delta = normAngle(bearing(p) - bearing(start) + Math.PI) - Math.PI
      const next =
        handle.kind === 'radius'
          ? {
              radiusM:
                Math.round((1 + (radial(p) - radial(start)) / shape.r) * shape.radiusM * 10) / 10,
            }
          : { angleDeg: Math.round(shape.angleDeg! + (delta * handle.side * 360) / Math.PI) }
      return { doc: pack.coverage.update(doc, shape.id, next) }
    }
    case 'rotate': {
      let a = g.origAngle + Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.startAngle
      a = altKey ? normAngle(a) : snapAngle(a)
      return { doc: rotateSymbols(doc, [g.id], { absolute: a }) }
    }
    case 'area':
      if (
        !ctx.hasPolyDraft &&
        (g.drag || Math.hypot(l.x - g.startLocal.x, l.y - g.startLocal.y) > 4)
      ) {
        g.drag = true
        return { draft: normBox(g.start, p) }
      }
      return undefined
    case 'strip-draw':
      if (
        !ctx.hasStripDraft &&
        (g.drag || Math.hypot(l.x - g.startLocal.x, l.y - g.startLocal.y) > 8)
      ) {
        g.drag = true
        const snapped = snapStripTarget(g.start, p, { forceAngle: shiftKey, disableSnap: altKey })
        return {
          stripDrag: { pts: [g.start], next: snapped.point, snappedDeg: snapped.snappedDeg },
        }
      }
      return undefined
    case 'calibrate':
      return { calib: [g.start, shiftKey ? snapAxis(g.start, p) : p] }
    default:
      return undefined
  }
}
