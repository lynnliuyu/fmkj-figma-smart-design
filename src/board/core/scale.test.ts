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
} from '@/lib/point-map-smart-vision-core'
import {
  adaptiveSheetDimensions,
  isValidSheetAspect,
  sceneDimensionsFromPixels,
  SHEET,
} from '@/lib/sheet-spec'
import {
  defaultBoardView,
  makeSymbolObj,
  parseVisionPlan,
  vecPath,
} from '@/test-utils/pointmap-fixtures'

const firstSheet = (doc: BoardDoc) => doc.objects.find((o): o is SheetObj => o.kind === 'sheet')!
const geomOf = (sym: SymbolObj, mmPerUnit: number | null, symbolSize = 28) =>
  symbolGeom(sym, lookOf(sym), { symbolStyle: 'plan', symbolSize }, mmPerUnit)

describe('Issue #506 Pillar 1: Adaptive portrait/landscape sheet dimensions', () => {
  it('adapts portrait 500m2 floorplan to portrait sheet with >= 1.35x effective drawing area vs legacy 1200x800', () => {
    const [srcW, srcH] = [1200, 1681]
    const dims = adaptiveSheetDimensions(srcW, srcH)
    expect(dims).toMatchObject({
      orientation: 'portrait',
      sceneHeight: 1200,
      pixelHeight: 2400,
      sceneWidth: 856,
      pixelWidth: 1712,
    })
    expect(isValidSheetAspect(dims.pixelWidth, dims.pixelHeight)).toBe(true)
    expect(sceneDimensionsFromPixels(dims.pixelWidth, dims.pixelHeight)).toEqual({
      w: 856,
      h: 1200,
    })

    const crop = { x: 0, y: 0, width: srcW, height: srcH }
    const legacyFit = fitIntoSheet(crop, SHEET.width, SHEET.height, SHEET.padding).target
    const portraitFit = fitIntoSheet(crop, dims.sceneWidth, dims.sceneHeight, SHEET.padding).target
    expect(
      (portraitFit.width * portraitFit.height) / (legacyFit.width * legacyFit.height),
    ).toBeGreaterThanOrEqual(2.0)
  })

  it('keeps standard 3:2 landscape floorplans at canonical 1200x800 / 2400x1600 and clamps extreme ratios', () => {
    expect(adaptiveSheetDimensions(1440, 1000)).toMatchObject({
      sceneWidth: 1200,
      sceneHeight: 800,
      pixelWidth: 2400,
      pixelHeight: 1600,
      orientation: 'landscape',
    })
    expect(adaptiveSheetDimensions(400, 1200)).toMatchObject({ sceneWidth: 720, sceneHeight: 1200 })
    expect(adaptiveSheetDimensions(2600, 1000)).toMatchObject({
      sceneWidth: 1200,
      sceneHeight: 728,
    })
    for (const [w, h, ok] of [
      [2400, 1600, true],
      [1712, 2400, true],
      [200, 2000, false],
      [4000, 1000, false],
    ] as const) {
      expect(isValidSheetAspect(w, h)).toBe(ok)
    }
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
    for (const [hint, expected] of [
      ['500㎡ 多电梯大平层', 500],
      ['湖山赋 128.5平', 128.5],
      ['一层平面图', null],
    ] as const) {
      expect(parseAreaM2Hint(hint)).toBe(expected)
    }

    const autoScale = (o: Partial<Parameters<typeof computeAutoSheetScale>[0]>) =>
      computeAutoSheetScale({ sheetWidth: 1200, sheetHeight: 800, ...o })

    const mega = autoScale({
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

    const wild = autoScale({ estimatedWidthMm: 500_000, roomsCount: 4 })
    expect(wild).not.toBeNull()
    expect(wild!.mmPerUnit).toBeLessThanOrEqual(65)
    expect(wild!.estimatedWidthMm).toBeLessThanOrEqual(65_000)

    const apt100 = autoScale({
      estimatedWidthMm: 12_500,
      estimatedHeightMm: 8_800,
      estimatedAreaM2: 100,
    })
    expect(apt100!.mmPerUnit).toBeGreaterThan(9.5)
    expect(apt100!.mmPerUnit).toBeLessThan(13.5)
  })

  it('auto-selects portrait/landscape A3 architectural scale and displays source distinction', () => {
    expect(
      resolveArchScaleSummary({
        sheetW: 856,
        sheetH: 1200,
        mmPerUnit: 30,
        scaleSource: 'auto',
        paper: 'A3',
      }),
    ).toMatchObject({
      orientation: 'portrait',
      scale: 100,
      statusText: '1:100 · 自动估算',
      scaleBarText: 'A3 竖版 1:100 · 自动估算',
    })
    expect(
      resolveArchScaleSummary({
        sheetW: 1200,
        sheetH: 800,
        mmPerUnit: 12,
        scaleSource: 'manual',
        paper: 'A3',
      }),
    ).toMatchObject({ orientation: 'landscape', scale: 50, statusText: '1:50 · 已标定' })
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

    const plan = parseVisionPlan(
      {
        drawingType: 'plain_floorplan',
        hasExistingAnnotations: false,
        scaleEstimate: {
          widthMm: 24_500,
          heightMm: 34_500,
          areaM2: 500,
          basis: '电梯井与双人床估算',
        },
        rooms: 'living | 客厅 | living | 0.2 0.2 0.8 0.8',
        placements: `
          living | - | switch-2      | 0.3 0.3
          living | - | motion-sensor | 0.5 0.5
        `,
      },
      { sheetWidth: 856, sheetHeight: 1200 },
    )
    expect(plan.scaleEstimate).not.toBeNull()
    expect(plan.scaleEstimate!.scaleSource).toBe('auto')
    expect(plan.scaleEstimate!.mmPerUnit).toBeGreaterThan(25)

    const sh = createSheet({ objects: [] }, { name: '一层', fileId: 'f1', w: 856, h: 1200 })
    const appliedAuto = applyVisionSmartPlanToDoc(sh.doc, sh.obj.sheetId, plan)
    const sheetAuto = firstSheet(appliedAuto.doc)
    expect(sheetAuto.mmPerUnit).toBeCloseTo(plan.scaleEstimate!.mmPerUnit, 2)
    expect(sheetAuto.scaleSource).toBe('auto')

    const roundAuto = firstSheet(decodeScene({ elements: encodeDoc(appliedAuto.doc) }))
    expect(roundAuto.scaleSource).toBe('auto')
    expect(roundAuto.mmPerUnit).toBeCloseTo(plan.scaleEstimate!.mmPerUnit, 2)

    const manualDoc = updateSheet(appliedAuto.doc, sh.obj.sheetId, {
      mmPerUnit: 33.33,
      scaleSource: 'manual',
    })
    expect(
      firstSheet(applyVisionSmartPlanToDoc(manualDoc, sh.obj.sheetId, plan).doc),
    ).toMatchObject({
      mmPerUnit: 33.33,
      scaleSource: 'manual',
    })
  })
})

describe('Issue #506 Pillar 3: Scale-linked symbol sizing, full-category hierarchy, and portrait SVG export', () => {
  it('scales symbols smoothly with mmPerUnit, stays orthogonal to symbolSize, and keeps real-size mode untouched', () => {
    expect(sheetSymbolScaleFactor(null)).toBe(1)
    expect(sheetSymbolScaleFactor(REF_MM_PER_UNIT)).toBeCloseTo(1, 5)
    expect(sheetSymbolScaleFactor(12)).toBeCloseTo(1.117, 2)
    expect(sheetSymbolScaleFactor(32)).toBeCloseTo(0.551, 2)
    expect(sheetSymbolScaleFactor(100)).toBe(0.48)
    expect(sheetSymbolScaleFactor(3)).toBe(1.3)

    expect(effectiveLabelSize(32)).toBeLessThan(9)
    expect(effectiveLabelSize(32)).toBeGreaterThanOrEqual(6.2)
    expect(effectiveStripWidthScale(32)).toBeLessThan(0.8)
    expect(effectiveDeOverlapGapPx(32, 26)).toBeLessThan(20)

    const sw = makeSymbolObj({ id: 'sw-1', symbolId: 'switch-2', x: 300, y: 300, code: 'K1' })
    const g120 = geomOf(sw, 14)
    const g500 = geomOf(sw, 32)
    const g500Large = geomOf(sw, 32, 36)
    expect(g500.w).toBeCloseTo(g120.w * sheetSymbolScaleFactor(32), 2)
    expect(g500Large.w / g500.w).toBeCloseTo(36 / 28, 3)
    expect(g500.w).toBeLessThan(12)

    const realCeil = makeSymbolObj({
      id: 'c-1',
      symbolId: 'ceiling-light',
      x: 400,
      y: 400,
      sizeCm: [60, 60],
      real: true,
    })
    const gReal = geomOf(realCeil, 30)
    expect(gReal.w).toBeCloseTo(20, 4)
    expect(gReal.real).toBe(true)

    for (const [dt, ratio] of [
      ['switch-custom', 0.68],
      ['presence-sensor', 0.65],
      ['socket-16a', 0.65],
    ] as const) {
      expect(deviceSymbolScale(dt)).toBe(ratio)
    }
  })

  it('builds portrait A3 SVG export with accurate standard scale for portrait 500m2 sheet', async () => {
    const sh = createSheet(
      { objects: [] },
      { name: '一层大平层', fileId: 'f-mega', w: 856, h: 1200 },
    )
    let doc: BoardDoc = updateSheet(sh.doc, sh.obj.sheetId, { mmPerUnit: 30, scaleSource: 'auto' })
    doc = createPoint(
      doc,
      {
        symbolId: 'light-strip',
        sizeCm: null,
        real: false,
        data: {
          deviceType: 'light-strip',
          path: vecPath([
            [200, 200],
            [500, 200],
          ]),
        },
      },
      { x: 350, y: 200 },
    ).doc
    const exp = await buildSheetExportSvg({
      doc,
      files: {},
      sheet: firstSheet(doc),
      pack: smartHomePack,
      view: defaultBoardView({ iconStyle: 'cad', sheetOpacity: 0.7 }),
      hidden: new Set(),
      project: '500㎡大平层',
    })
    expect(exp.orientation).toBe('portrait')
    expect(exp.height).toBeGreaterThan(exp.width)
    expect(exp.scale).toBe(150)
    expect(exp.svg).toContain('比例 1:150（A3 竖版 · 自动估算）')
    expect(exp.svg).toContain('9.0m')
  })
})
