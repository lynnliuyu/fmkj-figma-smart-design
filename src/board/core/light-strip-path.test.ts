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
import type { AreaObj, BoardDoc, SheetObj, SymbolObj, Vec } from '@/board/core/types'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { lookOf } from '@/board/packs/smart-home/look'
import { changePointType, cloneObjects, createPoint } from '@/board/packs/smart-home/ops'
import { renderLightStripSvgMarkup } from '@/lib/light-strip-svg'

function makeSymbol(overrides: Partial<SymbolObj> = {}): SymbolObj {
  const dt = (overrides.data?.deviceType as string) ?? overrides.symbolId ?? 'downlight'
  return {
    kind: 'symbol',
    id: overrides.id ?? 'sym-1',
    symbolId: overrides.symbolId ?? dt,
    x: overrides.x ?? 200,
    y: overrides.y ?? 200,
    angle: overrides.angle ?? 0,
    code: overrides.code ?? 'L1',
    sizeCm: overrides.sizeCm ?? null,
    real: overrides.real ?? false,
    data: { deviceType: dt, ...(overrides.data ?? {}) },
  }
}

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
    expect(deviceSymbolScale('downlight')).toBe(0.6)
    expect(deviceSymbolScale('spotlight')).toBe(0.64)
    expect(deviceSymbolScale('wall-light')).toBe(0.85)
    expect(deviceSymbolScale('ceiling-light')).toBe(1.2)
    expect(deviceSymbolScale('pendant-light')).toBe(1.35)
    expect(deviceSymbolScale('panel-light')).toBe(1.15)
    expect(deviceSymbolScale('switch-1')).toBe(0.68)
    expect(deviceSymbolScale('motion-sensor')).toBe(0.65)
    expect(deviceSymbolScale('socket')).toBe(0.65)
    expect(deviceSymbolScale('gateway')).toBe(0.92)
    expect(deviceSymbolScale('camera')).toBe(1)
  })

  it('scales rendered icon dimensions proportionally with view.symbolSize across small/medium/large presets', () => {
    const downlight = makeSymbol({ symbolId: 'downlight', data: { deviceType: 'downlight' } })
    const spotlight = makeSymbol({ symbolId: 'spotlight', data: { deviceType: 'spotlight' } })
    const wallLight = makeSymbol({ symbolId: 'wall-light', data: { deviceType: 'wall-light' } })
    const ceilingLight = makeSymbol({
      symbolId: 'ceiling-light',
      data: { deviceType: 'ceiling-light' },
    })
    const pendantLight = makeSymbol({
      symbolId: 'pendant-light',
      data: { deviceType: 'pendant-light' },
    })
    const panelLight = makeSymbol({ symbolId: 'panel-light', data: { deviceType: 'panel-light' } })
    const switch1 = makeSymbol({ symbolId: 'switch-1', data: { deviceType: 'switch-1' } })
    const sensor = makeSymbol({ symbolId: 'motion-sensor', data: { deviceType: 'motion-sensor' } })
    const camera = makeSymbol({ symbolId: 'camera', data: { deviceType: 'camera' } })

    for (const symbolSize of [22, 28, 36]) {
      const view = { symbolStyle: 'plan' as const, symbolSize }
      const gDown = symbolGeom(downlight, lookOf(downlight), view, null)
      const gSpot = symbolGeom(spotlight, lookOf(spotlight), view, null)
      const gWall = symbolGeom(wallLight, lookOf(wallLight), view, null)
      const gCeil = symbolGeom(ceilingLight, lookOf(ceilingLight), view, null)
      const gPend = symbolGeom(pendantLight, lookOf(pendantLight), view, null)
      const gPanel = symbolGeom(panelLight, lookOf(panelLight), view, null)
      const gSw = symbolGeom(switch1, lookOf(switch1), view, null)
      const gSen = symbolGeom(sensor, lookOf(sensor), view, null)
      const gCam = symbolGeom(camera, lookOf(camera), view, null)

      expect(Math.max(gDown.w, gDown.h)).toBeCloseTo(symbolSize * 0.6, 4)
      expect(Math.max(gSpot.w, gSpot.h)).toBeCloseTo(symbolSize * 0.64, 4)
      expect(Math.max(gWall.w, gWall.h)).toBeCloseTo(symbolSize * 0.85, 4)
      expect(Math.max(gCeil.w, gCeil.h)).toBeCloseTo(symbolSize * 1.2, 4)
      expect(Math.max(gPend.w, gPend.h)).toBeCloseTo(symbolSize * 1.35, 4)
      expect(Math.max(gPanel.w, gPanel.h)).toBeCloseTo(symbolSize * 1.15, 4)
      expect(Math.max(gSw.w, gSw.h)).toBeCloseTo(symbolSize * 0.68, 4)
      expect(Math.max(gSen.w, gSen.h)).toBeCloseTo(symbolSize * 0.65, 4)
      expect(Math.max(gCam.w, gCam.h)).toBeCloseTo(symbolSize, 4)
      // Strict visual hierarchy: pendant > ceiling > panel > camera > wall > switch > sensor > downlight
      expect(Math.max(gPend.w, gPend.h)).toBeGreaterThan(Math.max(gCeil.w, gCeil.h))
      expect(Math.max(gCeil.w, gCeil.h)).toBeGreaterThan(Math.max(gPanel.w, gPanel.h))
      expect(Math.max(gCam.w, gCam.h)).toBeGreaterThan(Math.max(gWall.w, gWall.h))
      expect(Math.max(gWall.w, gWall.h)).toBeGreaterThan(Math.max(gSw.w, gSw.h))
      expect(Math.max(gSw.w, gSw.h)).toBeGreaterThan(Math.max(gSen.w, gSen.h))
      expect(Math.max(gSen.w, gSen.h)).toBeGreaterThan(Math.max(gDown.w, gDown.h))
    }
  })

  it('preserves real-size mode (o.real && o.sizeCm && mmPerUnit) without multiplying by hierarchy scale', () => {
    const pendant = makeSymbol({
      symbolId: 'pendant-light',
      sizeCm: [60, 60],
      real: true,
      data: { deviceType: 'pendant-light' },
    })
    // 60 cm = 600 mm; at 10 mm/unit => exactly 60 scene units (NOT 60 * 1.4 = 84)
    const g = symbolGeom(pendant, lookOf(pendant), { symbolStyle: 'plan', symbolSize: 28 }, 10)
    expect(g.w).toBeCloseTo(60, 4)
    expect(g.h).toBeCloseTo(60, 4)
    expect(g.real).toBe(true)
  })
})

describe('Polyline light-strip geometry, snapping, ops, and codec', () => {
  const lPath: Vec[] = [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 300, y: 200 },
  ]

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
    // Total length = 300, midpoint at 150 along first horizontal segment => (250, 100), angle = 0
    expect(anchor.point.x).toBeCloseTo(250, 3)
    expect(anchor.point.y).toBeCloseTo(100, 3)
    expect(anchor.angle).toBeCloseTo(0, 4)

    const mids = polylineMidpoints(lPath)
    expect(mids).toEqual([
      { x: 200, y: 100 },
      { x: 300, y: 150 },
    ])

    const b = polylineBounds(lPath, 10)
    expect(b).toEqual({ x: 90, y: 90, w: 220, h: 120 })
    expect(distToPolyline({ x: 200, y: 105 }, lPath)).toBeCloseTo(5, 4)
  })

  it('snaps draw cursor to 0°/45°/90° when near cardinal/diagonal angles', () => {
    const from = { x: 100, y: 100 }
    // Near 0° horizontal
    const s0 = snapStripTarget(from, { x: 250, y: 108 }, {})
    expect(s0.snappedDeg).toBe(0)
    expect(s0.point.y).toBeCloseTo(100, 4)
    expect(s0.point.x).toBeGreaterThan(240)

    // Near 45° diagonal
    const s45 = snapStripTarget(from, { x: 204, y: 198 }, {})
    expect(s45.snappedDeg).toBe(45)
    expect(Math.abs(s45.point.x - from.x - (s45.point.y - from.y))).toBeLessThan(0.2)

    // Near 90° vertical
    const s90 = snapStripTarget(from, { x: 106, y: 260 }, {})
    expect(s90.snappedDeg).toBe(90)
    expect(s90.point.x).toBeCloseTo(100, 4)

    // Free angle (22.5°) stays unsnapped without Shift
    const free = snapStripTarget(from, { x: 240, y: 158 }, {})
    expect(free.snappedDeg).toBeNull()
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
    // Near top horizontal wall => horizontal strip
    expect(Math.abs(pts[0].y - pts[1].y)).toBeLessThan(0.5)
    expect(polylineLength(pts)).toBeGreaterThan(40)
  })

  it('supports translate, rotate, moveObjects, rotateSymbols, setSymbolPath, cloneObjects, changePointType, and codec roundtrip', () => {
    const sheet: SheetObj = {
      kind: 'sheet',
      id: 'sh-1',
      sheetId: 'sh-1',
      name: '一层平面图',
      x: 0,
      y: 0,
      w: 1000,
      h: 800,
      fileId: 'f1',
      mediaId: null,
      mmPerUnit: 12,
    }
    const baseDoc: BoardDoc = { objects: [sheet] }
    const created = createPoint(
      baseDoc,
      {
        symbolId: 'light-strip',
        sizeCm: null,
        real: false,
        data: { deviceType: 'light-strip', path: lPath },
      },
      { x: 0, y: 0 },
    )
    const sym = created.doc.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(sym)).toEqual(lPath)
    expect(sym.x).toBeCloseTo(250, 2)
    expect(sym.y).toBeCloseTo(100, 2)

    // Move translates every vertex
    const movedDoc = moveObjects(created.doc, new Set([sym.id]), 20, -10)
    const movedSym = movedDoc.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(movedSym)).toEqual(translateStripPath(lPath, 20, -10))

    // Rotate rotates path around anchor
    const rotDoc = rotateSymbols(created.doc, new Set([sym.id]), { delta: Math.PI / 2 })
    const rotSym = rotDoc.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    const expectedRot = rotateStripPath(lPath, { x: sym.x, y: sym.y }, Math.PI / 2)
    expect(stripPathOf(rotSym)?.[0].x).toBeCloseTo(expectedRot[0].x, 1)
    expect(stripPathOf(rotSym)?.[0].y).toBeCloseTo(expectedRot[0].y, 1)

    // setSymbolPath edits vertices and refreshes midpoint
    const newPath: Vec[] = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
      { x: 100, y: 300 },
    ]
    const editedDoc = setSymbolPath(created.doc, sym.id, newPath)
    const editedSym = editedDoc.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(editedSym)).toEqual(newPath)
    expect(polylineLength(stripPathOf(editedSym)!)).toBeCloseTo(600, 2)

    // cloneObjects offsets path too
    const cloned = cloneObjects(created.doc, [sym], { x: 30, y: 40 })
    const clonedSym = cloned.doc.objects.find(
      (o): o is SymbolObj => o.kind === 'symbol' && o.id !== sym.id,
    )!
    expect(stripPathOf(clonedSym)).toEqual(translateStripPath(lPath, 30, 40))

    // encodeDoc -> decodeScene roundtrip preserves data.path
    const encoded = encodeDoc(editedDoc)
    const decoded = decodeScene({ elements: encoded })
    const roundtripped = decoded.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(roundtripped)).toEqual(newPath)

    // changePointType away from light-strip cleans up data.path
    const switched = changePointType(editedDoc, sym.id, 'downlight')
    const switchedSym = switched.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(switchedSym)).toBeNull()
    expect(switchedSym.data.path).toBeUndefined()
  })

  it('handles vertex drag, midpoint insert, vertex delete, marquee selection, and SVG export markup', () => {
    const strip = makeSymbol({
      id: 'strip-1',
      symbolId: 'light-strip',
      x: 250,
      y: 100,
      code: 'L9',
      data: { deviceType: 'light-strip', path: lPath },
    })
    const doc: BoardDoc = { objects: [strip] }

    // Midpoint insert produces 4 vertices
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
    const insertedSym = midPreview?.doc?.objects.find((o): o is SymbolObj => o.kind === 'symbol')
    expect(stripPathOf(insertedSym!)).toHaveLength(4)
    expect(stripPathOf(insertedSym!)?.[1].y).toBeCloseTo(160, 1)

    // Double-click delete bend vertex reduces 3 -> 2; deleting again on 2-vertex strip refuses (keeps >= 2)
    const afterDel = deleteHitVertex(doc, {
      kind: 'vertex',
      id: strip.id,
      index: 1,
    })
    const twoVert = afterDel.objects.find((o): o is SymbolObj => o.kind === 'symbol')!
    expect(stripPathOf(twoVert)).toHaveLength(2)
    const afterRefused = deleteHitVertex(afterDel, {
      kind: 'vertex',
      id: strip.id,
      index: 0,
    })
    expect(
      stripPathOf(afterRefused.objects.find((o): o is SymbolObj => o.kind === 'symbol')!),
    ).toHaveLength(2)

    // Marquee enclosing a strip vertex selects the strip
    const hits = computeMarqueeSelection({
      doc,
      view: {
        symbolStyle: 'plan',
        symbolSize: 28,
        layers: { sheet: true, area: true, symbol: true, shape: true },
        overlays: {},
        showLabels: true,
        sheetTone: 'normal',
      } as never,
      hidden: new Set(),
      selection: new Set(),
      box: { x: 80, y: 80, w: 60, h: 60 },
      additive: false,
    })
    expect([...hits]).toEqual([strip.id])

    // Shared SVG export markup works in both glow and CAD modes + shows calibrated meter label
    const glowSvg = renderLightStripSvgMarkup(lPath, {
      cad: false,
      lengthLabel: '3.6m',
      labelPoint: { x: 250, y: 100 },
    })
    expect(glowSvg).toContain('<path')
    expect(glowSvg).toContain('3.6m')
    expect(glowSvg).not.toContain('LED')

    const cadSvg = renderLightStripSvgMarkup(lPath, {
      cad: true,
      lengthLabel: '3.6m',
      labelPoint: { x: 250, y: 100 },
    })
    expect(cadSvg).toContain('<line')
    expect(cadSvg).toContain('3.6m')
  })
})
