import { describe, expect, it } from 'vitest'

import {
  computeDragPreview,
  computeMarqueeSelection,
  deleteHitVertex,
} from '@/board/canvas/board-gestures'
import {
  buildDefaultWallStripPath,
  distToPolyline,
  formatStripLength,
  parseStripPath,
  polylineAnchor,
  polylineBounds,
  polylineLength,
  polylineMidpoints,
  rotateStripPath,
  snapStripTarget,
  stripPathOf,
  translateStripPath,
} from '@/board/core/light-strip-path'
import { moveObjects, rotateSymbols, setSymbolPath } from '@/board/core/ops'
import { DEVICE_SYMBOL_SCALE, deviceSymbolScale, symbolGeom } from '@/board/core/symbols'
import type { AreaObj, BoardDoc, SymbolObj } from '@/board/core/types'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { lookOf } from '@/board/packs/smart-home/look'
import { changePointType, cloneObjects, createPoint } from '@/board/packs/smart-home/ops'
import { renderLightStripSvgMarkup } from '@/lib/light-strip-svg'
import {
  defaultBoardView,
  makeSheetObj,
  makeSymbolObj,
  vecPath,
} from '@/test-utils/pointmap-fixtures'

const firstSym = (doc: BoardDoc, pred?: (s: SymbolObj) => boolean) =>
  doc.objects.find((o): o is SymbolObj => o.kind === 'symbol' && (!pred || pred(o)))!

const HIERARCHY_RATIOS = [
  ['downlight', 0.6],
  ['spotlight', 0.64],
  ['wall-light', 0.85],
  ['ceiling-light', 1.2],
  ['pendant-light', 1.35],
  ['panel-light', 1.15],
  ['switch-1', 0.68],
  ['motion-sensor', 0.65],
  ['camera', 1],
] as const

describe('Lighting visual hierarchy scaling (symbolGeom + deviceSymbolScale)', () => {
  it('assigns the exact hierarchy scale ratios per device category (Issue #496 + #506)', () => {
    expect(DEVICE_SYMBOL_SCALE).toMatchObject({
      downlight: 0.6,
      spotlight: 0.64,
      'wall-light': 0.85,
      'ceiling-light': 1.2,
      'pendant-light': 1.35,
      'panel-light': 1.15,
      'switch-1': 0.68,
      'switch-2': 0.68,
      'motion-sensor': 0.65,
      'water-sensor': 0.65,
      socket: 0.65,
    })
    for (const [dt, ratio] of [...HIERARCHY_RATIOS, ['socket', 0.65], ['gateway', 0.92]] as const) {
      expect(deviceSymbolScale(dt)).toBe(ratio)
    }
  })

  it('scales rendered icon dimensions proportionally with view.symbolSize across small/medium/large presets', () => {
    const syms = Object.fromEntries(
      HIERARCHY_RATIOS.map(([dt]) => [dt, makeSymbolObj({ symbolId: dt })]),
    )
    const strictOrder =
      'pendant-light ceiling-light panel-light camera wall-light switch-1 motion-sensor downlight'.split(
        ' ',
      )

    for (const symbolSize of [22, 28, 36]) {
      const view = { symbolStyle: 'plan' as const, symbolSize }
      const sizes: Record<string, number> = {}
      for (const [dt, ratio] of HIERARCHY_RATIOS) {
        const g = symbolGeom(syms[dt]!, lookOf(syms[dt]!), view, null)
        sizes[dt] = Math.max(g.w, g.h)
        expect(sizes[dt]).toBeCloseTo(symbolSize * ratio, 4)
      }
      for (let i = 0; i < strictOrder.length - 1; i++) {
        if (strictOrder[i] !== 'panel-light') {
          expect(sizes[strictOrder[i]!]).toBeGreaterThan(sizes[strictOrder[i + 1]!])
        }
      }
    }
  })

  it('preserves real-size mode (o.real && o.sizeCm && mmPerUnit) without multiplying by hierarchy scale', () => {
    const pendant = makeSymbolObj({ symbolId: 'pendant-light', sizeCm: [60, 60], real: true })
    const g = symbolGeom(pendant, lookOf(pendant), { symbolStyle: 'plan', symbolSize: 28 }, 10)
    expect(g.w).toBeCloseTo(60, 4)
    expect(g.h).toBeCloseTo(60, 4)
    expect(g.real).toBe(true)
  })
})

describe('Polyline light-strip geometry, snapping, ops, and codec', () => {
  const lPath = vecPath([
    [100, 100],
    [300, 100],
    [300, 200],
  ])

  it('parses, measures, anchors, bounds, and formats polyline strips accurately', () => {
    expect(parseStripPath(lPath)).toEqual(lPath)
    expect(
      parseStripPath([
        [100, 100],
        [300, 100],
        [300, 200],
      ]),
    ).toEqual(lPath)
    expect(parseStripPath([{ x: 100, y: 100 }])).toBeNull()

    expect(polylineLength(lPath)).toBeCloseTo(300, 4)
    expect(formatStripLength(300, 12)).toBe('3.6m')
    expect(formatStripLength(300, null)).toBeNull()

    const anchor = polylineAnchor(lPath)
    expect(anchor.point.x).toBeCloseTo(250, 3)
    expect(anchor.point.y).toBeCloseTo(100, 3)
    expect(anchor.angle).toBeCloseTo(0, 4)

    expect(polylineMidpoints(lPath)).toEqual(
      vecPath([
        [200, 100],
        [300, 150],
      ]),
    )
    expect(polylineBounds(lPath, 10)).toEqual({ x: 90, y: 90, w: 220, h: 120 })
    expect(distToPolyline({ x: 200, y: 105 }, lPath)).toBeCloseTo(5, 4)
  })

  it('snaps draw cursor to 0°/45°/90° when near cardinal/diagonal angles', () => {
    const from = { x: 100, y: 100 }
    const s0 = snapStripTarget(from, { x: 250, y: 108 }, {})
    expect(s0.snappedDeg).toBe(0)
    expect(s0.point.y).toBeCloseTo(100, 4)
    expect(s0.point.x).toBeGreaterThan(240)

    const s45 = snapStripTarget(from, { x: 204, y: 198 }, {})
    expect(s45.snappedDeg).toBe(45)
    expect(Math.abs(s45.point.x - from.x - (s45.point.y - from.y))).toBeLessThan(0.2)

    const s90 = snapStripTarget(from, { x: 106, y: 260 }, {})
    expect(s90.snappedDeg).toBe(90)
    expect(s90.point.x).toBeCloseTo(100, 4)

    expect(snapStripTarget(from, { x: 240, y: 158 }, {}).snappedDeg).toBeNull()
  })

  it('builds a wall-hugging default strip segment aligned to the nearest area wall', () => {
    const area: AreaObj = {
      kind: 'area',
      id: 'area-living',
      x: 100,
      y: 100,
      w: 300,
      h: 200,
      name: '客厅',
      areaType: 'living',
    }
    const pts = buildDefaultWallStripPath({ x: 240, y: 112 }, [area], 12)
    expect(pts).toHaveLength(2)
    expect(Math.abs(pts[0].y - pts[1].y)).toBeLessThan(0.5)
    expect(polylineLength(pts)).toBeGreaterThan(40)
  })

  it('supports translate, rotate, moveObjects, rotateSymbols, setSymbolPath, cloneObjects, changePointType, and codec roundtrip', () => {
    const created = createPoint(
      { objects: [makeSheetObj()] },
      {
        symbolId: 'light-strip',
        sizeCm: null,
        real: false,
        data: { deviceType: 'light-strip', path: lPath },
      },
      { x: 0, y: 0 },
    )
    const sym = firstSym(created.doc)
    expect(stripPathOf(sym)).toEqual(lPath)
    expect(sym.x).toBeCloseTo(250, 2)
    expect(sym.y).toBeCloseTo(100, 2)

    expect(stripPathOf(firstSym(moveObjects(created.doc, new Set([sym.id]), 20, -10)))).toEqual(
      translateStripPath(lPath, 20, -10),
    )

    const rotSym = firstSym(rotateSymbols(created.doc, new Set([sym.id]), { delta: Math.PI / 2 }))
    const expectedRot = rotateStripPath(lPath, { x: sym.x, y: sym.y }, Math.PI / 2)
    expect(stripPathOf(rotSym)?.[0].x).toBeCloseTo(expectedRot[0].x, 1)
    expect(stripPathOf(rotSym)?.[0].y).toBeCloseTo(expectedRot[0].y, 1)

    const newPath = vecPath([
      [100, 100],
      [300, 100],
      [300, 300],
      [100, 300],
    ])
    const editedDoc = setSymbolPath(created.doc, sym.id, newPath)
    const editedSym = firstSym(editedDoc)
    expect(stripPathOf(editedSym)).toEqual(newPath)
    expect(polylineLength(stripPathOf(editedSym)!)).toBeCloseTo(600, 2)

    const clonedSym = firstSym(
      cloneObjects(created.doc, [sym], { x: 30, y: 40 }).doc,
      (o) => o.id !== sym.id,
    )
    expect(stripPathOf(clonedSym)).toEqual(translateStripPath(lPath, 30, 40))
    expect(stripPathOf(firstSym(decodeScene({ elements: encodeDoc(editedDoc) })))).toEqual(newPath)

    const switchedSym = firstSym(changePointType(editedDoc, sym.id, 'downlight'))
    expect(stripPathOf(switchedSym)).toBeNull()
    expect(switchedSym.data.path).toBeUndefined()
  })

  it('handles vertex drag, midpoint insert, vertex delete, marquee selection, and SVG export markup', () => {
    const strip = makeSymbolObj({
      id: 'strip-1',
      symbolId: 'light-strip',
      x: 250,
      y: 100,
      code: 'L9',
      data: { deviceType: 'light-strip', path: lPath },
    })
    const doc: BoardDoc = { objects: [strip] }

    const midPreview = computeDragPreview(
      {
        t: 'insert',
        target: 'symbol',
        id: strip.id,
        index: 0,
        orig: lPath,
        start: { x: 200, y: 100 },
      },
      {
        doc,
        pack: {} as never,
        readOnly: false,
        viewport: { scrollX: 0, scrollY: 0, zoom: 1 },
        p: { x: 200, y: 160 },
        l: { x: 200, y: 160 },
        shiftKey: false,
        altKey: false,
        hasPolyDraft: false,
        hasStripDraft: false,
      },
    )
    expect(midPreview?.doc).toBeDefined()
    const insertedSym = firstSym(midPreview!.doc!)
    expect(stripPathOf(insertedSym)).toHaveLength(4)
    expect(stripPathOf(insertedSym)?.[1].y).toBeCloseTo(160, 1)

    const afterDel = deleteHitVertex(doc, { kind: 'vertex', id: strip.id, index: 1 })
    expect(stripPathOf(firstSym(afterDel))).toHaveLength(2)
    expect(
      stripPathOf(firstSym(deleteHitVertex(afterDel, { kind: 'vertex', id: strip.id, index: 0 }))),
    ).toHaveLength(2)

    const hits = computeMarqueeSelection({
      doc,
      view: { ...defaultBoardView(), showLabels: true, sheetTone: 'normal' } as never,
      hidden: new Set(),
      selection: new Set(),
      box: { x: 80, y: 80, w: 60, h: 60 },
      additive: false,
    })
    expect([...hits]).toEqual([strip.id])

    const svgOf = (cad: boolean) =>
      renderLightStripSvgMarkup(lPath, { cad, lengthLabel: '3.6m', labelPoint: { x: 250, y: 100 } })
    const glowSvg = svgOf(false)
    expect(glowSvg).toContain('<path')
    expect(glowSvg).toContain('3.6m')
    expect(glowSvg).not.toContain('LED')

    const cadSvg = svgOf(true)
    expect(cadSvg).toContain('<line')
    expect(cadSvg).toContain('3.6m')
  })
})
