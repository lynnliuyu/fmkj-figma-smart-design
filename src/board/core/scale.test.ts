import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { buildSheetExportSvg } from '@/board/canvas/export'
import { fittingScale, paperSize } from '@/board/core/paper'
import {
  computeAutoSheetScale,
  effectiveDeOverlapGapPx,
  effectiveLabelSize,
  effectiveStripWidthScale,
  parseAreaM2Hint,
  REF_MM_PER_UNIT,
  resolveArchScaleSummary,
  sheetSymbolScaleFactor,
} from '@/board/core/scale'
import { deviceSymbolScale, symbolGeom } from '@/board/core/symbols'
import type { BoardDoc, SheetObj, SymbolObj } from '@/board/core/types'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { smartHomePack } from '@/board/packs/smart-home/index'
import { lookOf } from '@/board/packs/smart-home/look'
import { createPoint, createSheet, updateSheet } from '@/board/packs/smart-home/ops'
import { fitIntoSheet } from '@/lib/floor-plan-crop'
import { normalizeFloorPlan } from '@/lib/floor-plan-normalize'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  parseAndValidateSmartPointsVisionResult,
} from '@/lib/point-map-smart-vision-core'
import {
  adaptiveSheetDimensions,
  isValidSheetAspect,
  sceneDimensionsFromPixels,
  SHEET,
} from '@/lib/sheet-spec'

describe('Issue #506 Pillar 1: Adaptive portrait/landscape sheet dimensions', () => {
  it('adapts portrait 500m2 floorplan to portrait sheet with >= 1.35x effective drawing area vs legacy 1200x800', () => {
    const srcW = 1200
    const srcH = 1681 // 05-mega-flat-500m2-elevator.jpg real dimensions
    const dims = adaptiveSheetDimensions(srcW, srcH)
    expect(dims.orientation).toBe('portrait')
    expect(dims.sceneHeight).toBe(1200)
    expect(dims.pixelHeight).toBe(2400)
    expect(dims.sceneWidth).toBe(856)
    expect(dims.pixelWidth).toBe(1712)
    expect(isValidSheetAspect(dims.pixelWidth, dims.pixelHeight)).toBe(true)
    expect(sceneDimensionsFromPixels(dims.pixelWidth, dims.pixelHeight)).toEqual({
      w: 856,
      h: 1200,
    })

    // Compare effective drawing area inside portrait 856x1200 vs legacy 1200x800
    const crop = { x: 0, y: 0, width: srcW, height: srcH }
    const legacyFit = fitIntoSheet(crop, SHEET.width, SHEET.height, SHEET.padding).target
    const portraitFit = fitIntoSheet(crop, dims.sceneWidth, dims.sceneHeight, SHEET.padding).target
    const gain = (portraitFit.width * portraitFit.height) / (legacyFit.width * legacyFit.height)
    expect(gain).toBeGreaterThanOrEqual(2.0)
  })

  it('keeps standard 3:2 landscape floorplans at canonical 1200x800 / 2400x1600 and clamps extreme ratios', () => {
    const std = adaptiveSheetDimensions(1440, 1000)
    expect(std).toMatchObject({
      sceneWidth: 1200,
      sceneHeight: 800,
      pixelWidth: 2400,
      pixelHeight: 1600,
      orientation: 'landscape',
    })

    const ultraTall = adaptiveSheetDimensions(400, 1200)
    expect(ultraTall.sceneWidth).toBe(720)
    expect(ultraTall.sceneHeight).toBe(1200)

    const ultraWide = adaptiveSheetDimensions(2600, 1000)
    expect(ultraWide.sceneWidth).toBe(1200)
    expect(ultraWide.sceneHeight).toBe(728)

    expect(isValidSheetAspect(2400, 1600)).toBe(true)
    expect(isValidSheetAspect(1712, 2400)).toBe(true)
    expect(isValidSheetAspect(200, 2000)).toBe(false)
    expect(isValidSheetAspect(4000, 1000)).toBe(false)
  })

  const megaFlatPath = path.resolve(
    process.cwd(),
    '.artifacts/2026-12-12/client-5-floorplans-e2e/05-mega-flat-500m2-elevator.jpg',
  )
  it.skipIf(!existsSync(megaFlatPath))(
    'normalizes real 500m2 vertical mega-flat image into crisp portrait 2400px-tall sheet without dead side margins',
    async () => {
      const normalized = await normalizeFloorPlan(readFileSync(megaFlatPath))
      const meta = await sharp(normalized.png).metadata()
      expect(meta.height).toBe(2400)
      expect(meta.width).toBeLessThan(2000)
      expect(normalized.sceneHeight).toBe(1200)
      expect(normalized.sceneWidth).toBeLessThan(1000)
      expect(normalized.contentBox.width).toBeGreaterThan(0.88)
      expect(normalized.contentBox.height).toBeGreaterThan(0.88)
    },
  )
})

describe('Issue #506 Pillar 2: Auto architectural scale, guardrails, and manual calibration lock', () => {
  it('computes guarded auto mmPerUnit from AI dimensions, area hints, and room count fallback', () => {
    expect(parseAreaM2Hint('500㎡ 多电梯大平层')).toBe(500)
    expect(parseAreaM2Hint('湖山赋 128.5平')).toBe(128.5)
    expect(parseAreaM2Hint('一层平面图')).toBeNull()

    // 500m2 portrait sheet (856x1200) with AI outer span 24m x 34m
    const mega = computeAutoSheetScale({
      sheetWidth: 856,
      sheetHeight: 1200,
      estimatedWidthMm: 24_000,
      estimatedHeightMm: 34_000,
      estimatedAreaM2: 500,
      basis: '按三部电梯井与双人床反推',
    })
    expect(mega).not.toBeNull()
    expect(mega!.scaleSource).toBe('auto')
    expect(mega!.mmPerUnit).toBeGreaterThan(25)
    expect(mega!.mmPerUnit).toBeLessThan(40)

    // Physical guardrail blocks extreme hallucinated span (e.g. 500m wide or 1m wide)
    const wild = computeAutoSheetScale({
      sheetWidth: 1200,
      sheetHeight: 800,
      estimatedWidthMm: 500_000,
      roomsCount: 4,
    })
    expect(wild).not.toBeNull()
    expect(wild!.mmPerUnit).toBeLessThanOrEqual(65)
    expect(wild!.estimatedWidthMm).toBeLessThanOrEqual(65_000)

    // Standard 100m2 apartment
    const apt100 = computeAutoSheetScale({
      sheetWidth: 1200,
      sheetHeight: 800,
      estimatedWidthMm: 12_500,
      estimatedHeightMm: 8_800,
      estimatedAreaM2: 100,
    })
    expect(apt100!.mmPerUnit).toBeGreaterThan(9.5)
    expect(apt100!.mmPerUnit).toBeLessThan(13.5)
  })

  it('auto-selects portrait/landscape A3 architectural scale and displays source distinction', () => {
    const portraitSummary = resolveArchScaleSummary({
      sheetW: 856,
      sheetH: 1200,
      mmPerUnit: 30,
      scaleSource: 'auto',
      paper: 'A3',
    })
    expect(portraitSummary.orientation).toBe('portrait')
    expect(portraitSummary.scale).toBe(100)
    expect(portraitSummary.statusText).toBe('1:100 · 自动估算')
    expect(portraitSummary.scaleBarText).toBe('A3 竖版 1:100 · 自动估算')

    const landscapeManual = resolveArchScaleSummary({
      sheetW: 1200,
      sheetH: 800,
      mmPerUnit: 12,
      scaleSource: 'manual',
      paper: 'A3',
    })
    expect(landscapeManual.orientation).toBe('landscape')
    expect(landscapeManual.scale).toBe(50)
    expect(landscapeManual.statusText).toBe('1:50 · 已标定')
    expect(paperSize('A3', 'portrait')).toEqual({ w: 297, h: 420, label: 'A3 竖版' })
    expect(fittingScale(856, 1200, 45, 'A3')).toBe(150)
  })

  it('writes auto scale via AI vision ONLY when sheet is uncalibrated or auto, and NEVER overwrites manual calibration', () => {
    const prompt = buildSmartPointsVisionPrompt({
      projectName: '500㎡ 多电梯大平层',
      sheetName: '一层平面图',
      includeLighting: true,
      existingAreas: [],
    })
    expect(prompt).toContain('scaleEstimate')
    expect(prompt).toContain('500㎡')

    const rawAi = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      scaleEstimate: {
        widthMm: 24_500,
        heightMm: 34_500,
        areaM2: 500,
        basis: '电梯井与双人床估算',
      },
      rooms: [
        {
          id: 'living',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.2, 0.2],
            [0.8, 0.2],
            [0.8, 0.8],
            [0.2, 0.8],
          ],
        },
      ],
      placements: [
        { roomId: 'living', deviceType: 'switch-2', x: 0.3, y: 0.3 },
        { roomId: 'living', deviceType: 'motion-sensor', x: 0.5, y: 0.5 },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(rawAi, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 856,
      sheetHeight: 1200,
      includeLighting: true,
      existingAreas: [],
    })
    expect(plan.scaleEstimate).not.toBeNull()
    expect(plan.scaleEstimate!.scaleSource).toBe('auto')
    expect(plan.scaleEstimate!.mmPerUnit).toBeGreaterThan(25)

    // 1. Fresh uncalibrated portrait sheet -> AI fills mmPerUnit with scaleSource = 'auto'
    const sh = createSheet({ objects: [] }, { name: '一层', fileId: 'f1', w: 856, h: 1200 })
    const appliedAuto = applyVisionSmartPlanToDoc(sh.doc, sh.obj.sheetId, plan)
    const sheetAuto = appliedAuto.doc.objects.find((o): o is SheetObj => o.kind === 'sheet')!
    expect(sheetAuto.mmPerUnit).toBeCloseTo(plan.scaleEstimate!.mmPerUnit, 2)
    expect(sheetAuto.scaleSource).toBe('auto')

    // Codec roundtrip preserves scaleSource: 'auto'
    const decodedAuto = decodeScene({ elements: encodeDoc(appliedAuto.doc) })
    const roundAuto = decodedAuto.objects.find((o): o is SheetObj => o.kind === 'sheet')!
    expect(roundAuto.scaleSource).toBe('auto')
    expect(roundAuto.mmPerUnit).toBeCloseTo(plan.scaleEstimate!.mmPerUnit, 2)

    // 2. User manually calibrates with C -> scaleSource becomes 'manual'
    const manualDoc = updateSheet(appliedAuto.doc, sh.obj.sheetId, {
      mmPerUnit: 33.33,
      scaleSource: 'manual',
    })
    const reapplied = applyVisionSmartPlanToDoc(manualDoc, sh.obj.sheetId, plan)
    const sheetManual = reapplied.doc.objects.find((o): o is SheetObj => o.kind === 'sheet')!
    expect(sheetManual.mmPerUnit).toBe(33.33)
    expect(sheetManual.scaleSource).toBe('manual')
  })
})

describe('Issue #506 Pillar 3: Scale-linked symbol sizing, full-category hierarchy, and portrait SVG export', () => {
  it('scales symbols smoothly with mmPerUnit, stays orthogonal to symbolSize, and keeps real-size mode untouched', () => {
    expect(sheetSymbolScaleFactor(null)).toBe(1)
    expect(sheetSymbolScaleFactor(REF_MM_PER_UNIT)).toBeCloseTo(1, 5)
    expect(sheetSymbolScaleFactor(12)).toBeCloseTo(1.117, 2) // 100m2 crisp & full
    expect(sheetSymbolScaleFactor(32)).toBeCloseTo(0.551, 2) // 500m2 refined & airy
    expect(sheetSymbolScaleFactor(100)).toBe(0.48) // lower guardrail
    expect(sheetSymbolScaleFactor(3)).toBe(1.3) // upper guardrail

    expect(effectiveLabelSize(32)).toBeLessThan(9)
    expect(effectiveLabelSize(32)).toBeGreaterThanOrEqual(6.2)
    expect(effectiveStripWidthScale(32)).toBeLessThan(0.8)
    expect(effectiveDeOverlapGapPx(32, 26)).toBeLessThan(20)

    const sw: SymbolObj = {
      kind: 'symbol',
      id: 'sw-1',
      symbolId: 'switch-2',
      x: 300,
      y: 300,
      angle: 0,
      code: 'K1',
      sizeCm: null,
      real: false,
      data: { deviceType: 'switch-2' },
    }
    const g120 = symbolGeom(sw, lookOf(sw), { symbolStyle: 'plan', symbolSize: 28 }, 14)
    const g500 = symbolGeom(sw, lookOf(sw), { symbolStyle: 'plan', symbolSize: 28 }, 32)
    const g500Large = symbolGeom(sw, lookOf(sw), { symbolStyle: 'plan', symbolSize: 36 }, 32)
    expect(g500.w).toBeCloseTo(g120.w * sheetSymbolScaleFactor(32), 2)
    expect(g500Large.w / g500.w).toBeCloseTo(36 / 28, 3) // orthogonal to user S/M/L preset
    expect(g500.w).toBeLessThan(12) // refined on 500m2 flat!

    // Real physical size fixture stays exact without scaleFactor multiplication
    const realCeil: SymbolObj = {
      kind: 'symbol',
      id: 'c-1',
      symbolId: 'ceiling-light',
      x: 400,
      y: 400,
      angle: 0,
      code: 'L1',
      sizeCm: [60, 60],
      real: true,
      data: { deviceType: 'ceiling-light' },
    }
    const gReal = symbolGeom(
      realCeil,
      lookOf(realCeil),
      { symbolStyle: 'plan', symbolSize: 28 },
      30,
    )
    expect(gReal.w).toBeCloseTo(20, 4) // 600mm / 30mm/unit = 20 exact!
    expect(gReal.real).toBe(true)

    // Fallback category matchers
    expect(deviceSymbolScale('switch-custom')).toBe(0.68)
    expect(deviceSymbolScale('presence-sensor')).toBe(0.65)
    expect(deviceSymbolScale('socket-16a')).toBe(0.65)
  })

  it('builds portrait A3 SVG export with accurate standard scale for portrait 500m2 sheet', async () => {
    const sh = createSheet(
      { objects: [] },
      { name: '一层大平层', fileId: 'f-mega', w: 856, h: 1200 },
    )
    let doc: BoardDoc = updateSheet(sh.doc, sh.obj.sheetId, {
      mmPerUnit: 30,
      scaleSource: 'auto',
    })
    doc = createPoint(
      doc,
      {
        symbolId: 'light-strip',
        sizeCm: null,
        real: false,
        data: {
          deviceType: 'light-strip',
          path: [
            { x: 200, y: 200 },
            { x: 500, y: 200 },
          ],
        },
      },
      { x: 350, y: 200 },
    ).doc
    const sheet = doc.objects.find((o): o is SheetObj => o.kind === 'sheet')!
    const exp = await buildSheetExportSvg({
      doc,
      files: {},
      sheet,
      pack: smartHomePack,
      view: {
        grid: false,
        rulers: false,
        labels: true,
        symbolStyle: 'plan',
        iconStyle: 'cad',
        symbolSize: 28,
        sheetOpacity: 0.7,
        layers: { sheet: true, area: true, shape: true, symbol: true },
        overlays: {},
      },
      hidden: new Set(),
      project: '500㎡大平层',
    })
    expect(exp.orientation).toBe('portrait')
    expect(exp.height).toBeGreaterThan(exp.width)
    expect(exp.scale).toBe(150)
    expect(exp.svg).toContain('比例 1:150（A3 竖版 · 自动估算）')
    expect(exp.svg).toContain('9.0m') // 300 units * 30 mm/unit = 9000mm = 9.0m
  })
})
