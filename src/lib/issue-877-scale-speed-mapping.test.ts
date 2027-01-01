import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import {
  analyzeQuotePointDrift,
  formatCategoryDriftSummary,
  type DriftProductLike,
} from '@/app/(frontend)/(workspace)/projects/[id]/quotes/quote-drift'
import { parseStripPath } from '@/board/core/light-strip-path'
import {
  computeAutoSheetScale,
  computePhysicalScaleCorrection,
  orientPlanDimensions,
  parsePlanDimensionsHint,
} from '@/board/core/scale'
import type { CatalogProduct } from '@/lib/cached-data'
import { buildExpressQuoteDraft } from '@/lib/express-plan'
import { STANDARDIZE_FLOORPLAN_PROMPT } from '@/lib/floorplan-standardize'
import { computeLightStripMetersByProduct, isMeterUnit } from '@/lib/light-strip-quote'
import { buildQuoteItemsFromSummary, summarizePointMapForQuote } from '@/lib/services/quote-service'
import { buildMergedSyncQuoteItems } from '@/lib/services/quote-sync-merge'
import { resolveTwin3dFurnitureAssetId } from '@/lib/twin3d-assets'
import { fitAndClampVisionFurniture, isObbClearInRoom } from '@/lib/twin3d-furniture-fit'
import {
  calibrateTwin3dShellOnRead,
  deriveSheetMmPerUnitFromTwin3dShell,
} from '@/lib/twin3d-scale-guard'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dShell,
  Twin3dWallSpec,
} from '@/lib/twin3d-types'
import {
  prioritizeTwin3dVisionModels,
  TWIN3D_VISION_IMAGE_MAX_SIDE,
  TWIN3D_VISION_PRIMARY_TIMEOUT_MS,
} from '@/lib/twin3d-vision'
import { buildTwin3dVisionPrompt, parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-core'
import { makeInspectedSheet, openingRows, rectPoly, rectWalls } from '@/test-utils/twin3d-fixtures'

function makeRectRoom(
  id: string,
  name: string,
  type: Twin3dRoomSpec['type'],
  x0: number,
  y0: number,
  w: number,
  h: number,
): Twin3dRoomSpec {
  return { id, name, type, polygon: rectPoly(x0, y0, x0 + w, y0 + h) }
}

/**
 * 1:1 复刻线上实盘取证 `proj.json`（「两室两厅 7.2×11m」，真实 7186×10975mm = 79㎡）
 * 被视觉模型无标尺膨胀 1.7× 成 `12537×18368mm = 230㎡` 的失真 3D 壳体。
 */
function makeForensicInflated79m2Shell(): Twin3dShell {
  return {
    walls: [
      ...rectWalls(12_537, 18_368, { thickness: 280 }),
      {
        id: 'W_5',
        start: [12_314, 11_320],
        end: [12_314, 18_368],
        type: 'exterior',
        thickness: 280,
      },
    ],
    openings: openingRows(`
      OP_3 W1 entry_door 6000 1686
      OP_6 W2 interior_door 3000 1432
      OP_7 W2 interior_door 6000 1289
      OP_8 W3 interior_door 3000 1066
      OP_9 W3 interior_door 5500 1146
      OP_10 W4 interior_door 8000 1432
    `) as Twin3dOpeningSpec[],
    rooms: [
      makeRectRoom('ezihiximg71v', '儿童房', 'bedroom', 200, 200, 4900, 5775),
      makeRectRoom('011ttlfri9om', '厨房', 'kitchen', 9400, 200, 2880, 5775),
      makeRectRoom('8n13telg8tlg', '玄关', 'entry', 5300, 200, 3357, 2116),
      makeRectRoom('55fxkkmju2gq', '卫生间', 'bathroom', 5300, 2500, 2959, 1464),
      makeRectRoom('R_5', '淋浴区', 'bathroom', 5300, 4100, 1448, 2402),
      makeRectRoom('R_6', '洗漱区', 'bathroom', 6900, 4100, 1591, 2402),
      makeRectRoom('R_7', '过道', 'hallway', 5300, 6700, 3453, 4025),
      makeRectRoom('9as798x5lqen', '餐厅', 'dining', 5300, 6500, 6889, 4757),
      makeRectRoom('41xk5u476vm3', '主卧', 'master_bedroom', 200, 11_900, 5059, 6237),
      makeRectRoom('74uhldnhwxoo', '客厅', 'living', 5920, 11_320, 6253, 7048),
    ],
    furniture: [
      {
        id: 'F_1',
        assetId: 'bed_double',
        label: '儿童房床',
        roomId: 'ezihiximg71v',
        placement: { mode: 'world', position: [1800, 3000], rotationDeg: 90 },
        size: { width: 2400, depth: 2400 },
      },
      {
        id: 'F_26',
        assetId: 'bed_master_king',
        label: '主卧双人床',
        roomId: '41xk5u476vm3',
        placement: { mode: 'world', position: [1800, 15_000], rotationDeg: 90 },
        size: { width: 2400, depth: 2500 },
      },
      {
        id: 'F_33',
        assetId: 'sofa_3seat',
        label: '客厅沙发',
        roomId: '74uhldnhwxoo',
        placement: { mode: 'world', position: [6800, 15_083], rotationDeg: 90 },
        size: { width: 3200, depth: 1150 },
      },
      {
        id: 'F_37',
        assetId: 'tv_console',
        label: '电视柜',
        roomId: '74uhldnhwxoo',
        placement: { mode: 'world', position: [11_765, 15_083], rotationDeg: 270 },
        size: { width: 3200, depth: 580 },
      },
      {
        id: 'F_38',
        assetId: 'tv_wall',
        label: '电视背景墙',
        roomId: '74uhldnhwxoo',
        placement: { mode: 'world', position: [11_996, 15_083], rotationDeg: 270 },
        size: { width: 2943, depth: 477 },
      },
    ],
    backdrop2d: {
      imageUrl: '/api/media/file/std-sheet-check.png',
      sourceWidth: 1792,
      sourceHeight: 2400,
      wallBoundsPx: { west: 262, east: 1546, north: 249, south: 2173 },
      wallBoundsMm: { minX: 0, maxX: 12_537, minY: 0, maxY: 18_368 },
    },
  }
}

function makeLegitimate180m2VillaShell(): Twin3dShell {
  return {
    walls: rectWalls(16_000, 13_500, { thickness: 240 }),
    openings: openingRows(`
      OP_E W1 entry_door 7500 1150
      OP_G W4 garage_door 3500 5400
      OP_1 W2 interior_door 3000 880
      OP_2 W2 interior_door 6500 850
      OP_3 W3 interior_door 4000 850
      OP_4 W3 interior_door 9000 820
    `) as Twin3dOpeningSpec[],
    rooms: [
      makeRectRoom('g1', '双车库', 'garage', 0, 0, 6000, 6000),
      makeRectRoom('l1', '客厅', 'living', 6000, 0, 6000, 5500),
      makeRectRoom('d1', '餐厅', 'dining', 12_000, 0, 4000, 4200),
      makeRectRoom('k1', '厨房', 'kitchen', 12_000, 4200, 4000, 3200),
      makeRectRoom('m1', '主卧', 'master_bedroom', 0, 6000, 4600, 4800),
      makeRectRoom('b2', '次卧一', 'bedroom', 4600, 6000, 3600, 4200),
      makeRectRoom('b3', '次卧二', 'bedroom', 8200, 6000, 3600, 4000),
      makeRectRoom('s1', '书房', 'study', 11_800, 7400, 3800, 3800),
      makeRectRoom('ba1', '主卫', 'bathroom', 0, 10_800, 2600, 2500),
      makeRectRoom('ba2', '公卫', 'bathroom', 2600, 10_800, 2200, 2400),
    ],
    backdrop2d: {
      imageUrl: '/api/media/file/villa-180.png',
      sourceWidth: 1600,
      sourceHeight: 1350,
      wallBoundsPx: { west: 80, east: 1520, north: 70, south: 1280 },
      wallBoundsMm: { minX: 0, maxX: 16_000, minY: 0, maxY: 13_500 },
    },
  }
}

describe('Issue #877 · 终结 3D 比例尺 1.7× 暴涨、识图加速、GLB 映射与报价自查', () => {
  it('1a. parsePlanDimensionsHint 与 orientPlanDimensions 精准识别米/毫米总尺寸并排除像素标注', () => {
    expect(parsePlanDimensionsHint('两室两厅 7.2×11m')).toEqual({
      widthMm: 7200,
      heightMm: 11_000,
      areaM2: 79.2,
    })
    expect(parsePlanDimensionsHint('精装方案 7186x10975mm')).toEqual({
      widthMm: 7186,
      heightMm: 10_975,
      areaM2: 78.9,
    })
    expect(parsePlanDimensionsHint('截图 1920×1080px')).toBeNull()
    expect(orientPlanDimensions({ widthMm: 11_000, heightMm: 7200 }, 896 / 1200)).toEqual({
      widthMm: 7200,
      heightMm: 11_000,
    })
    const autoScale = computeAutoSheetScale({
      sheetWidth: 896,
      sheetHeight: 1200,
      planDimensions: parsePlanDimensionsHint('两室两厅 7.2×11m'),
      roomsCount: 7,
    })
    expect(autoScale).not.toBeNull()
    expect(autoScale!.mmPerUnit).toBeGreaterThan(8)
    expect(autoScale!.mmPerUnit).toBeLessThan(12.5)
  })

  it('1b. 实盘失真 230㎡ 壳体在无项目名线索时仅凭物理门洞与房间锚点自动回缩回 ~79–88㎡，锁定 wallBoundsPx 且严格幂等', () => {
    const inflated = makeForensicInflated79m2Shell()

    const pass1 = calibrateTwin3dShellOnRead(inflated, { scaleSource: 'auto' })
    expect(pass1.adjusted).toBe(true)
    expect(pass1.multiplier).toBeLessThan(0.68)
    expect(pass1.multiplier).toBeGreaterThan(0.55)

    const wb1 = pass1.shell.backdrop2d!.wallBoundsMm!
    expect(wb1.maxX).toBeGreaterThanOrEqual(6900)
    expect(wb1.maxX).toBeLessThanOrEqual(8200)
    expect(wb1.maxY).toBeGreaterThanOrEqual(10_200)
    expect(wb1.maxY).toBeLessThanOrEqual(12_000)

    const entryDoor = pass1.shell.openings.find((o) => o.type === 'entry_door')!
    expect(entryDoor.width).toBeGreaterThanOrEqual(900)
    expect(entryDoor.width).toBeLessThanOrEqual(1120)

    const interiorWidths = pass1.shell.openings
      .filter((o) => o.type === 'interior_door')
      .map((o) => o.width!)
      .sort((a, b) => a - b)
    const medDoor = interiorWidths[Math.floor(interiorWidths.length / 2)]!
    expect(medDoor).toBeGreaterThanOrEqual(740)
    expect(medDoor).toBeLessThanOrEqual(950)

    // wallBoundsPx 100% 锁定不变
    expect(pass1.shell.backdrop2d!.wallBoundsPx).toEqual(inflated.backdrop2d!.wallBoundsPx)

    // 二次调用严格幂等（不反复震荡放大）
    const pass2 = calibrateTwin3dShellOnRead(pass1.shell, { scaleSource: 'auto' })
    expect(pass2.adjusted).toBe(false)
    expect(pass2.multiplier).toBe(1)
  })

  it('1c. 带项目名「两室两厅 7.2×11m」时精准校准至 79㎡，且手动标定 100% 不被改写、合法 180㎡+ 别墅 0 误伤', () => {
    const inflated = makeForensicInflated79m2Shell()

    const named = calibrateTwin3dShellOnRead(inflated, {
      scaleSource: 'auto',
      projectName: '两室两厅 7.2×11m',
    })
    expect(named.adjusted).toBe(true)
    const wb = named.shell.backdrop2d!.wallBoundsMm!
    expect(wb.maxX).toBeGreaterThanOrEqual(7000)
    expect(wb.maxX).toBeLessThanOrEqual(7600)
    expect(wb.maxY).toBeGreaterThanOrEqual(10_400)
    expect(wb.maxY).toBeLessThanOrEqual(11_400)
    expect((wb.maxX * wb.maxY) / 1_000_000).toBeCloseTo(79.2, 0)

    // 幂等性校验
    expect(
      calibrateTwin3dShellOnRead(named.shell, {
        scaleSource: 'auto',
        projectName: '两室两厅 7.2×11m',
      }),
    ).toMatchObject({ adjusted: false, multiplier: 1 })

    // 反推 2D mmPerUnit
    const derivedMm = deriveSheetMmPerUnitFromTwin3dShell(named.shell, 896, 1200)
    expect(derivedMm).not.toBeNull()
    expect(derivedMm!).toBeGreaterThan(10.5)
    expect(derivedMm!).toBeLessThan(12.2)

    // manual 严格不被改写
    const manual = calibrateTwin3dShellOnRead(inflated, {
      scaleSource: 'manual',
      projectName: '两室两厅 7.2×11m',
    })
    expect(manual.adjusted).toBe(false)
    expect(manual.multiplier).toBe(1)

    // 合法 180㎡ 双车库别墅（室内门 820–880mm）0 误伤
    const villa = makeLegitimate180m2VillaShell()
    expect(calibrateTwin3dShellOnRead(villa, { scaleSource: 'auto' })).toMatchObject({
      adjusted: false,
      multiplier: 1,
    })

    // 合法豪宅带 1400mm 双开入户门但室内门正常（850–900mm）同样 0 误伤
    const luxuryVilla: Twin3dShell = {
      ...villa,
      openings: villa.openings.map((o) => (o.type === 'entry_door' ? { ...o, width: 1400 } : o)),
    }
    expect(calibrateTwin3dShellOnRead(luxuryVilla, { scaleSource: 'auto' })).toMatchObject({
      adjusted: false,
      multiplier: 1,
    })

    // 3D 解析阶段在 manual mmPerUnit 存在时自动校准偏离的视觉输出，且 prompt 带出项目尺寸参考
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({ width: 896, height: 1200, mmPerUnit: null }),
      areas: [],
      sourceWidth: 1792,
      sourceHeight: 2400,
      projectName: '两室两厅 7.2×11m',
    })
    expect(prompt).toContain('7200')
    expect(prompt).toContain('11000')

    const parsedManual = parseAndAlignTwin3dVisionResult(
      JSON.stringify({
        outerBoundsNorm: { west: 0.146, east: 0.863, north: 0.104, south: 0.905 },
        walls: rectWalls(12_537, 18_368, { thickness: 240 }),
        openings: [
          { id: 'OP_1', wallId: 'W1', type: 'entry_door', offsetAlongWall: 3000, width: 1650 },
        ],
        rooms: [
          { id: 'R1', name: '客厅', type: 'living', polygon: rectPoly(0, 0, 12_537, 18_368) },
        ],
        furniture: [],
      }),
      {
        imageUrl: '/api/media/file/std.png',
        sourceWidth: 1792,
        sourceHeight: 2400,
        areas: [],
        scaleSource: 'manual',
        sheetMmPerUnit: 11.3,
        sheetWidth: 896,
        sheetHeight: 1200,
      },
    )
    expect(parsedManual.backdrop2d!.wallBoundsMm!.maxX).toBeGreaterThanOrEqual(6900)
    expect(parsedManual.backdrop2d!.wallBoundsMm!.maxX).toBeLessThanOrEqual(7600)
  })

  it('2. 3D 识图主选优先 gpt-6.3-astra、主超时收紧至 75s、送图上限 1440px 不无意义放大', () => {
    expect(TWIN3D_VISION_PRIMARY_TIMEOUT_MS).toBe(75_000)
    expect(TWIN3D_VISION_IMAGE_MAX_SIDE).toBe(1440)
    const ranked = prioritizeTwin3dVisionModels([
      { id: 'gemini-4-neon', apiModel: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { id: 'qwen-3.7-plus', apiModel: 'qwen-3.7-plus', name: 'Qwen' },
      { id: 'gpt-6.3-astra', apiModel: 'gpt-6.3-astra', name: 'GPT 6.3 Astra' },
    ])
    expect(ranked.map((m) => m.id)).toEqual(['gpt-6.3-astra', 'gemini-4-neon', 'qwen-3.7-plus'])
  })

  it('3a. 电器高柜 / 嵌入式烤箱高柜 / 厨房端部高柜准确映射至已有精模 oven_tall_cabinet', () => {
    expect(resolveTwin3dFurnitureAssetId({ label: '电器高柜' })).toBe('oven_tall_cabinet')
    expect(resolveTwin3dFurnitureAssetId({ label: '嵌入式烤箱高柜' })).toBe('oven_tall_cabinet')
    expect(resolveTwin3dFurnitureAssetId({ label: '厨房端部高柜' })).toBe('oven_tall_cabinet')
    expect(
      resolveTwin3dFurnitureAssetId({ assetId: 'kitchen_tall_cabinet', label: '厨房端部高柜' }),
    ).toBe('oven_tall_cabinet')
    expect(
      resolveTwin3dFurnitureAssetId({ assetId: 'kitchen_tall_cabinet', label: '嵌入式电器高柜' }),
    ).toBe('oven_tall_cabinet')
  })

  it('3b. 同墙 tv_wall + tv_console 自动收敛超薄壁挂深度、抬高挂装标高并消除穿墙与互穿重叠', () => {
    const livingRoom = makeRectRoom('r-living', '客厅', 'living', 5920, 11_320, 6254, 7048)
    const walls: Twin3dWallSpec[] = [
      { id: 'W_N', start: [5920, 11_320], end: [12_314, 11_320], type: 'interior', thickness: 140 },
      {
        id: 'W_E',
        start: [12_314, 11_320],
        end: [12_314, 18_368],
        type: 'exterior',
        thickness: 280,
      },
      { id: 'W_S', start: [5920, 18_368], end: [12_314, 18_368], type: 'exterior', thickness: 280 },
      { id: 'W_W', start: [5920, 11_320], end: [5920, 18_368], type: 'interior', thickness: 140 },
    ]
    const rawItems: Twin3dFurnitureSpec[] = [
      {
        id: 'F_37',
        assetId: 'tv_console',
        label: '电视柜',
        roomId: 'r-living',
        placement: { mode: 'world', position: [11_765, 15_083], rotationDeg: 270 },
        size: { width: 3200, depth: 580 },
      },
      {
        id: 'F_38',
        assetId: 'tv_wall',
        label: '电视背景墙',
        roomId: 'r-living',
        // 原实盘穿入东外墙 W_E（内表面 12174，而 11996 + 477/2 = 12234.5 > 12174）且与 F_37 深度重叠
        placement: { mode: 'world', position: [11_996, 15_083], rotationDeg: 270 },
        size: { width: 2943, depth: 477 },
      },
    ]

    const fitted = fitAndClampVisionFurniture([livingRoom], walls, [], rawItems)
    const tvConsole = fitted.find((i) => i.id === 'F_37')!
    const tvWall = fitted.find((i) => i.id === 'F_38')!
    expect(tvWall.size!.depth!).toBeLessThanOrEqual(120)
    expect(tvWall.size!.width!).toBeLessThanOrEqual(2200)
    expect(tvWall.placement.mode).toBe('world')
    if (tvWall.placement.mode === 'world' && tvConsole.placement.mode === 'world') {
      expect(tvWall.placement.elevation).toBeGreaterThanOrEqual(1050)
      const tvBackX = tvWall.placement.position[0] + tvWall.size!.depth! / 2
      // 严禁穿入东墙内表面 12174
      expect(tvBackX).toBeLessThanOrEqual(12_174 - 8)
      // 背墙面与电视柜背墙面平齐（不突出墙外也不压入柜前）
      const consoleBackX = tvConsole.placement.position[0] + tvConsole.size!.depth! / 2
      expect(Math.abs(tvBackX - consoleBackX)).toBeLessThanOrEqual(2)
      expect(
        isObbClearInRoom(
          tvWall.placement.position[0],
          tvWall.placement.position[1],
          tvWall.size!.width!,
          tvWall.size!.depth!,
          tvWall.placement.rotationDeg ?? 270,
          livingRoom.polygon,
          walls,
          8,
        ),
      ).toBe(true)
    }
  })

  it('3c. 规范复刻提示词明令擦除人物插画并准确保留冰箱/洗烘套装/电器高柜中文标注', () => {
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('人物插画')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('沙发上躺卧的人物')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('冰箱')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('冰房')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('洗烘套装')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('电器高柜')
  })

  it('3d. 按米计价灯带按真实折线/房墙标尺工程米数计价，同时保持点位计数守恒与非按米品零扰动', () => {
    expect(isMeterUnit('米')).toBe(true)
    expect(isMeterUnit('m')).toBe(true)
    expect(isMeterUnit('套')).toBe(false)

    const stripProduct = {
      id: 'prod-strip',
      name: 'COB 线性氛围灯带',
      shortName: '线性灯带',
      sku: 'LED-COB-24V',
      unit: '米',
      price: 23.3,
      marketPrice: 23.3,
      stock: 999,
      description: null,
      platforms: ['米家', '通用'],
      status: 'active',
      deviceType: 'light-strip',
      jdPriceSyncedAt: null,
      jdSkuId: null,
      jdUrl: null,
      hasJdLink: false,
      brand: null,
      category: null,
      image: null,
      attributes: null,
    } as unknown as CatalogProduct

    // 场景 A：4 条带真实折线 path 的灯带（在 mmPerUnit=11.3 的图纸上各 ~300u ≈ 3.4m，合计 ~14m）
    const pointMapWithPaths = {
      elements: [
        {
          id: 'sh-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 896,
          height: 1200,
          fileId: 'f-1',
          customData: { kind: 'sheet', sheetId: 'sheet-1', name: '一层平面图', mmPerUnit: 11.3 },
        },
        ...[0, 1, 2, 3].map((i) => ({
          id: `strip-${i}`,
          type: 'image',
          x: 100 + i * 50,
          y: 200,
          width: 24,
          height: 24,
          customData: {
            deviceType: 'light-strip',
            productId: 'prod-strip',
            path: [
              { x: 100, y: 200 + i * 80 },
              { x: 400, y: 200 + i * 80 },
            ],
          },
        })),
      ],
      files: { 'f-1': { dataURL: '/api/media/file/std.png', mimeType: 'image/png' } },
    }

    const quoted = summarizePointMapForQuote(pointMapWithPaths, null, '米家', [stripProduct], 'all')
    expect(quoted.summary.products.get('prod-strip')?.count).toBe(4)
    expect(quoted.entries).toHaveLength(1)
    expect(quoted.entries[0]!.row.count).toBe(4)
    // 4 × (300 × 11.3 / 1000) = 13.56 → 14 米（不再误按 4 米 ¥93.2 漏计）
    expect((quoted.entries[0]!.row as { quantity?: number }).quantity).toBe(14)

    // 极速报价草稿同样按真实工程米数计价
    const { draft } = buildExpressQuoteDraft({
      role: 'owner',
      projectName: '两室两厅 7.2×11m',
      pointMap: pointMapWithPaths,
      platform: '米家',
      catalog: [stripProduct],
      selectionTier: 'standard',
    })
    expect(draft.items).toHaveLength(1)
    expect(draft.items[0]!.quantity).toBe(14)

    // 场景 B：历史单点灯带无 path，但落在已标定真实房间内 → 按房墙实测跨度推导工程米数
    const legacySinglePoints = {
      elements: [
        {
          id: 'sh-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 896,
          height: 1200,
          fileId: 'f-1',
          customData: { kind: 'sheet', sheetId: 'sheet-1', name: '一层平面图', mmPerUnit: 11.3 },
        },
        {
          id: 'area-living',
          type: 'rectangle',
          x: 400,
          y: 600,
          width: 360,
          height: 400,
          customData: { kind: 'area', areaType: 'living', name: '客厅' },
        },
        {
          id: 'strip-legacy',
          type: 'image',
          x: 560,
          y: 780,
          width: 24,
          height: 24,
          customData: { deviceType: 'light-strip', productId: 'prod-strip' },
        },
      ],
      files: { 'f-1': { dataURL: '/api/media/file/std.png', mimeType: 'image/png' } },
    }
    const legacyQuoted = summarizePointMapForQuote(
      legacySinglePoints,
      null,
      '米家',
      [stripProduct],
      'all',
    )
    expect((legacyQuoted.entries[0]!.row as { quantity?: number }).quantity).toBeGreaterThanOrEqual(
      3,
    )

    // 场景 C：按「套」计价的商品仍按点位数量计件，零扰动
    const kitProduct = { ...stripProduct, id: 'prod-kit', unit: '套' } as unknown as CatalogProduct
    const kitMeters = computeLightStripMetersByProduct({
      points: [
        {
          customData: { deviceType: 'light-strip', productId: 'prod-kit' },
          mmPerUnit: 11.3,
          area: { width: 400, height: 350 },
        },
      ],
      byId: new Map([[kitProduct.id, kitProduct]]),
      defaults: {},
    })
    expect(kitMeters.size).toBe(0)
  })

  it('r2 R1–R3: 灯带套↔米换型同步精确按生效单位计价、漂移检测零误报、AI 副驾驶建单一致与极速脏元素过滤', () => {
    const stripMeter = {
      id: 'prod-strip-m',
      name: 'COB 线性灯带（按米）',
      shortName: '线性灯带',
      sku: 'LED-M',
      unit: '米',
      price: 23.3,
      marketPrice: 23.3,
      stock: 999,
      description: null,
      platforms: ['米家', '通用'],
      status: 'active',
      deviceType: 'light-strip',
      jdPriceSyncedAt: null,
      jdSkuId: null,
      jdUrl: null,
      hasJdLink: false,
      brand: null,
      category: null,
      image: null,
      attributes: null,
    } as unknown as CatalogProduct

    const stripKit = {
      ...stripMeter,
      id: 'prod-strip-kit',
      name: '灯带 5m 套装',
      shortName: '灯带套装',
      sku: 'LED-KIT',
      unit: '套',
      price: 299,
      marketPrice: 299,
    } as unknown as CatalogProduct

    const sw2 = {
      ...stripMeter,
      id: 'prod-sw2',
      name: '领普双开开关',
      shortName: '双开',
      sku: 'SW-2',
      unit: '个',
      price: 169,
      marketPrice: 169,
      deviceType: 'switch-2',
    } as unknown as CatalogProduct

    const makeSceneWithStripLen = (segUnits: number) => ({
      elements: [
        {
          id: 'sh-1',
          type: 'image',
          x: 0,
          y: 0,
          width: 896,
          height: 1200,
          fileId: 'f-1',
          customData: { kind: 'sheet', sheetId: 'sheet-1', name: '一层平面图', mmPerUnit: 11.3 },
        },
        ...[0, 1, 2, 3].map((i) => ({
          id: `strip-${i}`,
          type: 'image',
          x: 100 + i * 50,
          y: 200,
          width: 24,
          height: 24,
          customData: {
            deviceType: 'light-strip',
            path: [
              { x: 100, y: 200 + i * 80 },
              { x: 100 + segUnits, y: 200 + i * 80 },
            ],
          },
        })),
        {
          id: 'sw-1',
          type: 'image',
          x: 200,
          y: 500,
          width: 24,
          height: 24,
          customData: { deviceType: 'switch-2' },
        },
        // 脏元素（text 误带 deviceType + 重复 ID）：Express 报价与 quote-service 必须一致剔除
        {
          id: 'dirty-label',
          type: 'text',
          x: 200,
          y: 520,
          width: 24,
          height: 14,
          text: 'K1',
          customData: { kind: 'label', deviceType: 'switch-2' },
        },
        {
          id: 'sw-1',
          type: 'image',
          x: 200,
          y: 500,
          width: 24,
          height: 24,
          customData: { deviceType: 'switch-2' },
        },
      ],
      files: { 'f-1': { dataURL: '/api/media/file/std.png', mimeType: 'image/png' } },
    })

    const scene14m = makeSceneWithStripLen(300) // 4 × 300 × 11.3 / 1000 = 13.56 → 14m
    const catalog = [stripMeter, stripKit, sw2]

    // R3: buildQuoteItemsFromSummary（createQuoteForProject 与 AI 副驾驶 create_quote 共用）输出 14 米
    const sumDefaultMeter = summarizePointMapForQuote(
      scene14m,
      { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      '米家',
      catalog,
      'all',
    )
    const builtItems = buildQuoteItemsFromSummary(sumDefaultMeter.entries)
    expect(builtItems.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(14)

    // R1-a: 默认按「米」（14m），用户报价单换成「套」（¥299）→ 同步严格取点位数 4 套，而非 14 套！
    const syncedMeterToKit = buildMergedSyncQuoteItems({
      storedItems: [
        {
          id: 'row-sw',
          product: sw2.id,
          deviceType: 'switch-2',
          name: sw2.name,
          shortName: sw2.shortName,
          sku: sw2.sku,
          unit: '个',
          price: 169,
          pricePending: false,
          quantity: 1,
        },
        {
          id: 'row-strip',
          product: stripKit.id,
          deviceType: 'light-strip',
          name: stripKit.name,
          shortName: stripKit.shortName,
          sku: stripKit.sku,
          unit: '套',
          price: 299,
          pricePending: false,
          quantity: 4,
        },
      ],
      entries: sumDefaultMeter.entries,
      summaryProducts: sumDefaultMeter.summary.products,
      byId: sumDefaultMeter.byId,
      scope: 'all',
    })
    expect(syncedMeterToKit.items.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(4)
    expect(syncedMeterToKit.changed).toBe(false)

    // R1-b: 反向 —— 默认按「套」（4 套），用户报价单换成按「米」（¥23.3）→ 同步重算为 14 米，而非 4 米！
    const sumDefaultKit = summarizePointMapForQuote(
      scene14m,
      { 'light-strip': stripKit.id, 'switch-2': sw2.id },
      '米家',
      catalog,
      'all',
    )
    const syncedKitToMeter = buildMergedSyncQuoteItems({
      storedItems: [
        {
          id: 'row-strip',
          product: stripMeter.id,
          deviceType: 'light-strip',
          name: stripMeter.name,
          unit: '米',
          price: 23.3,
          quantity: 10,
        },
      ],
      entries: sumDefaultKit.entries,
      summaryProducts: sumDefaultKit.summary.products,
      byId: sumDefaultKit.byId,
      scope: 'all',
    })
    expect(syncedKitToMeter.items.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(14)

    // R1-c: 切范围后通过 preservedRows 恢复换型行（套 / 米均按生效 unit 取数）
    const restoredKit = buildMergedSyncQuoteItems({
      storedItems: [],
      entries: sumDefaultMeter.entries,
      summaryProducts: sumDefaultMeter.summary.products,
      byId: sumDefaultMeter.byId,
      scope: 'all',
      preservedRows: [
        {
          product: stripKit.id,
          deviceType: 'light-strip',
          name: stripKit.name,
          shortName: stripKit.shortName ?? null,
          sku: stripKit.sku,
          unit: '套',
          price: 299,
          pricePending: false,
        },
      ],
    })
    expect(restoredKit.items.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(4)

    // R2-a: 已同步含按米灯带报价单（14m）→ analyzeQuotePointDrift 零假漂移、不触发重复自动同步
    const driftCatalog = catalog as unknown as DriftProductLike[]
    const syncedDrift = analyzeQuotePointDrift({
      scene: scene14m as never,
      defaults: { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      platform: '米家',
      products: driftCatalog,
      items: [
        {
          product: stripMeter.id,
          deviceType: 'light-strip',
          name: stripMeter.name,
          unit: '米',
          quantity: 14,
        },
        { product: sw2.id, deviceType: 'switch-2', name: sw2.name, unit: '个', quantity: 1 },
      ],
      scope: 'all',
    })
    expect(syncedDrift.needsSync).toBe(false)
    expect(syncedDrift.hasDrift).toBe(false)
    expect(syncedDrift.categoryDiffs).toEqual([])
    expect(syncedDrift.delta).toBe(0)

    // R2-b: 报价单已换为按「套」且数量 4 套 → 同样零漂移
    const syncedKitDrift = analyzeQuotePointDrift({
      scene: scene14m as never,
      defaults: { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      platform: '米家',
      products: driftCatalog,
      items: [
        {
          product: stripKit.id,
          deviceType: 'light-strip',
          name: stripKit.name,
          unit: '套',
          quantity: 4,
        },
        { product: sw2.id, deviceType: 'switch-2', name: sw2.name, unit: '个', quantity: 1 },
      ],
      scope: 'all',
    })
    expect(syncedKitDrift.needsSync).toBe(false)
    expect(syncedKitDrift.hasDrift).toBe(false)

    // R2-c: 2D 灯带长度拉长（14m → 18m）→ 签名变化、准确检出差 4 米
    const scene18m = makeSceneWithStripLen(400) // 4 × 400 × 11.3 / 1000 = 18.08 → 18m
    const grewDrift = analyzeQuotePointDrift({
      scene: scene18m as never,
      defaults: { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      platform: '米家',
      products: driftCatalog,
      items: [
        {
          product: stripMeter.id,
          deviceType: 'light-strip',
          name: stripMeter.name,
          unit: '米',
          quantity: 14,
        },
        { product: sw2.id, deviceType: 'switch-2', name: sw2.name, unit: '个', quantity: 1 },
      ],
      scope: 'all',
    })
    expect(grewDrift.needsSync).toBe(true)
    expect(grewDrift.pointMapSignature).not.toBe(syncedDrift.pointMapSignature)
    expect(syncedDrift.pointMapSignature).toContain('@14m')
    expect(grewDrift.pointMapSignature).toContain('@18m')
    expect(formatCategoryDriftSummary(grewDrift.categoryDiffs)).toContain('4 米')

    // r3 回归：报价行 unit 为空字符串 ''（quotes/[quoteId]/page.tsx 将 DB null 映射为 ''）时绝不短路回退逻辑，仍回退商品单位「米」= 14m
    const emptyUnitDrift = analyzeQuotePointDrift({
      scene: scene14m as never,
      defaults: { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      platform: '米家',
      products: driftCatalog,
      items: [
        {
          product: stripMeter.id,
          deviceType: 'light-strip',
          name: stripMeter.name,
          unit: '',
          quantity: 14,
        },
        { product: sw2.id, deviceType: 'switch-2', name: sw2.name, unit: '', quantity: 1 },
      ],
      scope: 'all',
    })
    expect(emptyUnitDrift.needsSync).toBe(false)
    expect(emptyUnitDrift.hasDrift).toBe(false)

    const emptyUnitSync = buildMergedSyncQuoteItems({
      storedItems: [
        {
          id: 'row-strip',
          product: stripMeter.id,
          deviceType: 'light-strip',
          name: stripMeter.name,
          unit: '',
          price: 23.3,
          quantity: 10,
        },
      ],
      entries: sumDefaultMeter.entries,
      summaryProducts: sumDefaultMeter.summary.products,
      byId: sumDefaultMeter.byId,
      scope: 'all',
    })
    expect(emptyUnitSync.items.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(14)
    expect(emptyUnitSync.items.find((i) => i.deviceType === 'light-strip')?.unit).toBe('米')

    // Polish: parseStripPath 顶点数上限 64 & Express 剔除脏标签和重复 ID
    const hugePath = Array.from({ length: 120 }, (_, i) => ({ x: i * 10, y: i * 5 }))
    expect(parseStripPath(hugePath)?.length).toBeLessThanOrEqual(64)

    const { draft } = buildExpressQuoteDraft({
      role: 'owner',
      projectName: '测试脏元素清洗',
      pointMap: scene14m,
      defaultProducts: { 'light-strip': stripMeter.id, 'switch-2': sw2.id },
      platform: '米家',
      catalog,
      selectionTier: 'standard',
    })
    expect(draft.items.find((i) => i.deviceType === 'switch-2')?.quantity).toBe(1)
    expect(draft.items.find((i) => i.deviceType === 'light-strip')?.quantity).toBe(14)
  })

  it('r2 R4–R6: 1400mm 双开入户门豪宅零误缩、像素文件名/单位前缀不误解析、planDimensionsHint 二次调用严格幂等不跌落启发式', () => {
    // R4: 无车库大平层豪宅（6 主要居室、主卧 30㎡、双大床 + 1400mm 双开入户门 + 正常 850mm 室内门）严禁被误缩 0.871×
    const luxuryPenthouseCorrection = computePhysicalScaleCorrection({
      rooms: [
        { name: '客厅', areaType: 'living', widthMm: 6200, heightMm: 7000, areaMm2: 43.4e6 },
        { name: '餐厅', areaType: 'dining', widthMm: 4500, heightMm: 5000, areaMm2: 22.5e6 },
        { name: '厨房', areaType: 'kitchen', widthMm: 3400, heightMm: 4200, areaMm2: 14.3e6 },
        { name: '主卧', areaType: 'master_bedroom', widthMm: 5000, heightMm: 6000, areaMm2: 30e6 },
        { name: '次卧', areaType: 'bedroom', widthMm: 4200, heightMm: 4600, areaMm2: 19.3e6 },
        { name: '书房', areaType: 'study', widthMm: 3600, heightMm: 4000, areaMm2: 14.4e6 },
      ],
      interiorDoorWidthsMm: [850, 860, 840],
      entryDoorWidthsMm: [1400],
      oversizedFurnitureRatios: [0.83, 0.84],
    })
    expect(luxuryPenthouseCorrection.triggered).toBe(false)
    expect(luxuryPenthouseCorrection.multiplier).toBe(1)

    // r3 回归：双车库独栋别墅（I2 入户门 1400mm + I4 家具比率，但室内门正常 850mm）同样 0 误缩
    const garageVillaI2I4 = computePhysicalScaleCorrection({
      rooms: [
        {
          name: '双车库',
          areaType: 'garage',
          widthMm: 6000,
          heightMm: 6000,
          areaMm2: 36e6,
          carCount: 2,
        },
        { name: '客厅', areaType: 'living', widthMm: 6000, heightMm: 5500, areaMm2: 33e6 },
        { name: '餐厅', areaType: 'dining', widthMm: 4200, heightMm: 4000, areaMm2: 16.8e6 },
        { name: '厨房', areaType: 'kitchen', widthMm: 3600, heightMm: 3400, areaMm2: 12.24e6 },
        {
          name: '主卧',
          areaType: 'master_bedroom',
          widthMm: 4800,
          heightMm: 5200,
          areaMm2: 24.96e6,
        },
        { name: '次卧一', areaType: 'bedroom', widthMm: 3800, heightMm: 4200, areaMm2: 15.96e6 },
        { name: '次卧二', areaType: 'bedroom', widthMm: 3600, heightMm: 4000, areaMm2: 14.4e6 },
      ],
      interiorDoorWidthsMm: [850, 860, 850, 820],
      entryDoorWidthsMm: [1400],
      doubleGarageDoorWidthsMm: [5400],
      oversizedFurnitureRatios: [0.83, 0.84],
    })
    expect(garageVillaI2I4.triggered).toBe(false)
    expect(garageVillaI2I4.multiplier).toBe(1)

    // R5: 像素文件名与单位前缀（MP / MB / 无 mm 的 4 位数宽高）严禁误解析成建筑尺寸
    expect(parsePlanDimensionsHint('villa_5120x3840.jpg')).toBeNull()
    expect(parsePlanDimensionsHint('CAD_6000x4500.png')).toBeNull()
    expect(parsePlanDimensionsHint('户型图 4x5MP')).toBeNull()
    expect(parsePlanDimensionsHint('图纸导出 10x12MB')).toBeNull()
    expect(parsePlanDimensionsHint('精装 7186×10975mm')).toEqual({
      widthMm: 7186,
      heightMm: 10_975,
      areaM2: 78.9,
    })
    expect(parsePlanDimensionsHint('精装 7200×11000毫米')).toEqual({
      widthMm: 7200,
      heightMm: 11_000,
      areaM2: 79.2,
    })

    // R6: 命中 planDimensionsHint 后，即使壳体门洞在目标尺度下仍偏宽，二次调用仍直接命中 matched:true/multiplier:1 不跌落启发式震荡
    const conflictingDoorShell: Twin3dShell = {
      ...makeForensicInflated79m2Shell(),
      openings: openingRows(`
        OP_3 W1 entry_door 6000 2200
        OP_6 W2 interior_door 3000 2100
        OP_7 W2 interior_door 6000 2050
        OP_8 W3 interior_door 3000 2000
      `) as Twin3dOpeningSpec[],
    }
    const p1 = calibrateTwin3dShellOnRead(conflictingDoorShell, {
      scaleSource: 'auto',
      projectName: '两室两厅 7.2×11m',
    })
    expect(p1.adjusted).toBe(true)
    const wb1 = p1.shell.backdrop2d!.wallBoundsMm!
    const p2 = calibrateTwin3dShellOnRead(p1.shell, {
      scaleSource: 'auto',
      projectName: '两室两厅 7.2×11m',
    })
    expect(p2.adjusted).toBe(false)
    expect(p2.multiplier).toBe(1)
    expect(p2.shell.backdrop2d!.wallBoundsMm).toEqual(wb1)
  })
})
