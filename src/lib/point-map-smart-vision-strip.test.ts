import { describe, expect, it } from 'vitest'

import { stripPathOf } from '@/board/core/light-strip-path'
import type { BoardDoc, SheetObj, SymbolObj } from '@/board/core/types'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  parseAndValidateSmartPointsVisionResult,
  pointInNormPoly,
} from '@/lib/point-map-smart-vision-core'

const RECT_ROOMS = [
  {
    id: 'living',
    name: '客厅',
    areaType: 'living',
    poly: [
      [0.1, 0.1],
      [0.6, 0.1],
      [0.6, 0.55],
      [0.1, 0.55],
    ],
  },
  {
    id: 'master',
    name: '主卧',
    areaType: 'bedroom',
    poly: [
      [0.62, 0.1],
      [0.92, 0.1],
      [0.92, 0.5],
      [0.62, 0.5],
    ],
  },
]

const CONCAVE_L_ROOM = [
  {
    id: 'l-living',
    name: 'L型客餐厅',
    areaType: 'living',
    poly: [
      [0.1, 0.1],
      [0.7, 0.1],
      [0.7, 0.35],
      [0.35, 0.35],
      [0.35, 0.8],
      [0.1, 0.8],
    ],
  },
]

describe('AI Smart Vision light-strip polyline support', () => {
  it('includes light-strip path guidance in prompt when includeLighting=true and omits it when false', () => {
    const withLighting = buildSmartPointsVisionPrompt({
      projectName: '测试户型',
      sheetName: '一层平面图',
      includeLighting: true,
      annotationMode: 'preserve_and_supplement',
      existingAreas: [],
    })
    expect(withLighting).toContain('light-strip')
    expect(withLighting).toContain('"path"')
    expect(withLighting).toContain('电视背景墙')

    const withoutLighting = buildSmartPointsVisionPrompt({
      projectName: '测试户型',
      sheetName: '一层平面图',
      includeLighting: false,
      annotationMode: 'preserve_and_supplement',
      existingAreas: [],
    })
    expect(withoutLighting).not.toContain('light-strip 折线灯带')
  })

  it('preserves valid AI L-shaped light-strip path, clamps out-of-room vertices, and writes data.path to BoardDoc', () => {
    const raw = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      rooms: RECT_ROOMS,
      placements: [
        {
          roomId: 'living',
          deviceType: 'light-strip',
          x: 0.35,
          y: 0.14,
          path: [
            [0.02, 0.03], // 故意越界到房间外
            [0.58, 0.12],
            [0.58, 0.48],
          ],
          reason: '客厅吊顶L型氛围灯带',
        },
        {
          roomId: 'master',
          deviceType: 'light-strip',
          x: 0.77,
          y: 0.14,
          // 故意不给 path，验证后端自动沿最近墙边生成贴墙直线段而非小贴纸
          reason: '主卧床头灯带',
        },
        {
          roomId: 'living',
          deviceType: 'pendant-light',
          x: 0.35,
          y: 0.32,
          reason: '客厅主吊灯',
        },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(raw, {
      includeLighting: true,
      existingAreas: [],
      sheetX: 100,
      sheetY: 50,
      sheetWidth: 1000,
      sheetHeight: 800,
    })

    const livingRoom = plan.rooms.find((r) => r.id === 'living')!
    const masterRoom = plan.rooms.find((r) => r.id === 'master')!
    const strips = plan.placements.filter((p) => p.deviceType === 'light-strip')
    expect(strips).toHaveLength(2)

    // 1) Explicit L-shaped strip: 3 vertices, every vertex strictly inside livingRoom polygon
    const livingStrip = strips.find((p) => p.roomId === 'living')!
    expect(livingStrip.path).toBeDefined()
    expect(livingStrip.path!.length).toBe(3)
    expect(livingStrip.canvasPath).toHaveLength(3)
    for (const [vx, vy] of livingStrip.path!) {
      expect(pointInNormPoly(livingRoom.poly, vx, vy)).toBe(true)
    }
    expect(typeof livingStrip.angle).toBe('number')

    // 2) Single-point fallback strip: automatically generated wall-hugging >=2-vertex segment strictly inside masterRoom
    const masterStrip = strips.find((p) => p.roomId === 'master')!
    expect(masterStrip.path).toBeDefined()
    expect(masterStrip.path!.length).toBe(2)
    expect(masterStrip.canvasPath).toHaveLength(2)
    for (const [vx, vy] of masterStrip.path!) {
      expect(pointInNormPoly(masterRoom.poly, vx, vy)).toBe(true)
    }

    // 3) applyVisionSmartPlanToDoc persists data.path & angle onto BoardDoc symbols
    const sheet: SheetObj = {
      kind: 'sheet',
      id: 'sh-vision',
      sheetId: 'sh-vision',
      name: '一层',
      x: 100,
      y: 50,
      w: 1000,
      h: 800,
      fileId: 'f1',
      mediaId: null,
      mmPerUnit: 12,
    }
    const baseDoc: BoardDoc = { objects: [sheet] }
    const applied = applyVisionSmartPlanToDoc(baseDoc, 'sh-vision', plan)
    expect(applied.addedPoints).toBe(3)

    const stripSymbols = applied.doc.objects.filter(
      (o): o is SymbolObj => o.kind === 'symbol' && o.data.deviceType === 'light-strip',
    )
    expect(stripSymbols).toHaveLength(2)
    for (const sym of stripSymbols) {
      const p = stripPathOf(sym)
      expect(p).not.toBeNull()
      expect(p!.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('keeps concave L-shaped room strip segments and midpoints strictly inside the polygon', () => {
    const raw = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      rooms: CONCAVE_L_ROOM,
      placements: [
        {
          roomId: 'l-living',
          deviceType: 'light-strip',
          path: [
            [0.65, 0.3],
            [0.3, 0.72], // 直线直接穿过凹角 (0.475, 0.51) 在多边形外！
          ],
          reason: '客餐厅连廊灯带',
        },
        {
          roomId: 'l-living',
          deviceType: 'light-strip',
          x: 0.62,
          y: 0.14,
          reason: '单点兜底贴墙灯带',
        },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(raw, {
      includeLighting: true,
      existingAreas: [],
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1000,
      sheetHeight: 1000,
    })

    const room = plan.rooms[0]!
    expect(plan.placements).toHaveLength(2)
    for (const strip of plan.placements) {
      expect(strip.path).toBeDefined()
      expect(strip.path!.length).toBeGreaterThanOrEqual(2)
      for (const [vx, vy] of strip.path!) {
        expect(pointInNormPoly(room.poly, vx, vy)).toBe(true)
      }
      for (let i = 1; i < strip.path!.length; i++) {
        const a = strip.path![i - 1]
        const b = strip.path![i]
        expect(pointInNormPoly(room.poly, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)).toBe(true)
      }
    }
  })

  it('preserves original_plan light-strip polyline without dropping it in preserve_only mode', () => {
    const raw = JSON.stringify({
      drawingType: 'lighting_plan',
      hasExistingAnnotations: true,
      rooms: RECT_ROOMS,
      placements: [
        {
          roomId: 'living',
          deviceType: 'light-strip',
          origin: 'original_plan',
          path: [
            [0.14, 0.14],
            [0.54, 0.14],
          ],
          reason: '原图客厅吊顶灯带',
        },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(raw, {
      includeLighting: true,
      existingAreas: [],
      annotationMode: 'preserve_only',
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1200,
      sheetHeight: 800,
    })

    expect(plan.placements).toHaveLength(1)
    expect(plan.placements[0]!.origin).toBe('original_plan')
    expect(plan.placements[0]!.path).toHaveLength(2)
    expect(plan.placements[0]!.canvasPath).toHaveLength(2)
  })
})
