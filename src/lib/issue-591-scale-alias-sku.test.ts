import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

import { computeAutoSheetScale, type ScaleRoomAnchor } from '@/board/core/scale'
import { createSheet, updateSheet } from '@/board/packs/smart-home/ops'
import type { SheetObj } from '@/board/core/types'
import { STANDARDIZE_FLOORPLAN_PROMPT } from '@/lib/floorplan-standardize'
import {
  applyVisionSmartPlanToDoc,
  buildSmartPointsVisionPrompt,
  parseAndValidateSmartPointsVisionResult,
} from '@/lib/point-map-smart-vision-core'
import {
  fillDefaultProducts,
  resolvePoint,
  summarizePoints,
  type ResolvableProduct,
} from '@/lib/point-map-items'
import {
  HIGH_FREQ_REFERENCE_PRODUCTS,
  seedMissingReferenceProducts,
  toSelectableReferenceProducts,
} from '@/lib/products-reference-catalog'
import { quoteTotals } from '@/lib/quotes'
import { summarizePointMapForQuote, toQuoteItem } from '@/lib/services/quote-service'
import type { CatalogProduct } from '@/lib/cached-data'
import {
  normalizeFurnitureAssetId,
  resolveTwin3dFurnitureAssetId,
  resolveTwin3dOpeningType,
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
} from '@/lib/twin3d-assets'
import { buildTwin3dVisionPrompt, parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-core'
import {
  autoSelectProducts,
  isAutoSelectMismatchedProduct,
  isCeilingApProduct,
  isMultiUnitBundleProduct,
  type SelectableProduct,
} from '@/plugins/smart-select/auto-select'

/**
 * 复现 2026-12-13 真实压测样本「无文字手绘泳池双车库独栋别墅」：
 * - 画布 956×1200（四周含大片草坪/泳池/弧形车道留白）
 * - 15 间室内功能空间 + 露台/门廊/泳池
 * - 改前在 mmPerUnit=15.32 下整栋建筑本体仅 11.6m × 9.36m = 55.86㎡（双车库 3.62×3.63m、主卧 1.92×2.17m=4.15㎡、公卫 0.42㎡）
 */
const VILLA_SHEET_W = 956
const VILLA_SHEET_H = 1200
const LEGACY_SHRUNK_MM_PER_UNIT = 15.32

function rectRoom(
  id: string,
  name: string,
  areaType: string,
  x0Units: number,
  y0Units: number,
  wUnits: number,
  hUnits: number,
) {
  const x0 = x0Units / VILLA_SHEET_W
  const y0 = y0Units / VILLA_SHEET_H
  const x1 = (x0Units + wUnits) / VILLA_SHEET_W
  const y1 = (y0Units + hUnits) / VILLA_SHEET_H
  return {
    id,
    name,
    areaType,
    poly: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as [number, number][],
    bbox: [x0, y0, x1, y1] as [number, number, number, number],
  }
}

// 15 间室内房间总面积（场景单位²）精确复现 55.86㎡ @ mmPerUnit=15.32（≈ 238,000 units²）
const VILLA_15_INDOOR_ROOMS = [
  rectRoom('r-garage', '双车库', 'garage', 100, 620, 236, 237), // 3.62m × 3.63m = 13.13㎡ @ 15.32
  rectRoom('r-living', '客厅', 'living', 340, 420, 210, 175), // 3.22m × 2.68m = 8.62㎡ @ 15.32
  rectRoom('r-dining', '餐厅', 'dining', 555, 420, 155, 130), // 2.37m × 1.99m = 4.73㎡ @ 15.32
  rectRoom('r-kitchen', '厨房', 'kitchen', 555, 555, 155, 120), // 2.37m × 1.84m = 4.36㎡ @ 15.32
  rectRoom('r-master', '主卧', 'bedroom', 100, 340, 125, 142), // 1.92m × 2.17m = 4.15㎡ @ 15.32
  rectRoom('r-bed2', '次卧一', 'bedroom', 230, 340, 108, 132), // 1.65m × 2.02m = 3.34㎡ @ 15.32
  rectRoom('r-bed3', '次卧二', 'bedroom', 715, 340, 108, 128), // 1.65m × 1.96m = 3.24㎡ @ 15.32
  rectRoom('r-study', '书房', 'study', 715, 475, 104, 118), // 1.59m × 1.81m = 2.88㎡ @ 15.32
  rectRoom('r-mbath', '主卫', 'bathroom', 100, 488, 92, 82), // 1.41m × 1.26m = 1.77㎡ @ 15.32
  rectRoom('r-pbath', '公卫', 'bathroom', 340, 600, 42, 43), // 0.64m × 0.66m = 0.42㎡ @ 15.32
  rectRoom('r-bath3', '客卫', 'bathroom', 715, 600, 66, 72), // 1.01m × 1.10m = 1.11㎡ @ 15.32
  rectRoom('r-closet', '衣帽间', 'closet', 198, 488, 86, 82), // 1.32m × 1.26m = 1.66㎡ @ 15.32
  rectRoom('r-laundry', '洗衣房', 'laundry', 340, 650, 96, 86), // 1.47m × 1.32m = 1.94㎡ @ 15.32
  rectRoom('r-pantry', '储藏间', 'utility', 442, 650, 88, 82), // 1.35m × 1.26m = 1.69㎡ @ 15.32
  rectRoom('r-entry', '玄关', 'entrance', 340, 742, 160, 75), // 2.45m × 1.15m = 2.82㎡ @ 15.32
]

const VILLA_OUTDOOR_ROOMS = [
  rectRoom('r-terrace', '庭院露台', 'terrace', 340, 260, 280, 150),
  rectRoom('r-porch', '入户门廊', 'porch', 360, 822, 120, 70),
]

function totalIndoorAreaM2(
  rooms: ReadonlyArray<{ bbox: [number, number, number, number] }>,
  mmPerUnit: number,
  sheetW: number,
  sheetH: number,
): number {
  return rooms.reduce((sum, r) => {
    const wMm = (r.bbox[2] - r.bbox[0]) * sheetW * mmPerUnit
    const hMm = (r.bbox[3] - r.bbox[1]) * sheetH * mmPerUnit
    return sum + (wMm * hMm) / 1_000_000
  }, 0)
}

describe('Issue #591 · 1) 自动比例尺建筑本体物理锚点校正器（仅 auto 生效，manual 与常规公寓零误伤）', () => {
  it('复现 956×1200 15 房双车库泳池独栋：改前 55.86㎡ → 校正后总面积 180–280㎡、双车库 >= 5.5m×5.5m、主卧 >= 3.0m', () => {
    // 确认测试夹具精确复现改前 55.86㎡ 缩水基线
    const legacyArea = totalIndoorAreaM2(
      VILLA_15_INDOOR_ROOMS,
      LEGACY_SHRUNK_MM_PER_UNIT,
      VILLA_SHEET_W,
      VILLA_SHEET_H,
    )
    expect(legacyArea).toBeGreaterThan(54)
    expect(legacyArea).toBeLessThan(58)

    // 场景 A：AI 误按整张含大草坪画布输出 14.65m × 18.38m（改前会算出 mmPerUnit ≈ 15.32）
    const scaleWithShrunkAi = computeAutoSheetScale({
      sheetWidth: VILLA_SHEET_W,
      sheetHeight: VILLA_SHEET_H,
      contentBounds: [0, 0, 1, 1],
      estimatedWidthMm: 14_650,
      estimatedHeightMm: 18_380,
      roomsCount: VILLA_15_INDOOR_ROOMS.length + VILLA_OUTDOOR_ROOMS.length,
      rooms: [...VILLA_15_INDOOR_ROOMS, ...VILLA_OUTDOOR_ROOMS] as ScaleRoomAnchor[],
    })
    expect(scaleWithShrunkAi).not.toBeNull()
    expect(scaleWithShrunkAi!.scaleSource).toBe('auto')
    expect(scaleWithShrunkAi!.physicsAdjusted).toBe(true)

    const fixedMm = scaleWithShrunkAi!.mmPerUnit
    const fixedArea = totalIndoorAreaM2(
      VILLA_15_INDOOR_ROOMS,
      fixedMm,
      VILLA_SHEET_W,
      VILLA_SHEET_H,
    )
    const garage = VILLA_15_INDOOR_ROOMS[0]!
    const garageW = ((garage.bbox[2] - garage.bbox[0]) * VILLA_SHEET_W * fixedMm) / 1000
    const garageH = ((garage.bbox[3] - garage.bbox[1]) * VILLA_SHEET_H * fixedMm) / 1000
    const master = VILLA_15_INDOOR_ROOMS[4]!
    const masterShort =
      Math.min(
        (master.bbox[2] - master.bbox[0]) * VILLA_SHEET_W,
        (master.bbox[3] - master.bbox[1]) * VILLA_SHEET_H,
      ) *
      (fixedMm / 1000)
    const masterArea =
      ((master.bbox[2] - master.bbox[0]) *
        VILLA_SHEET_W *
        fixedMm *
        ((master.bbox[3] - master.bbox[1]) * VILLA_SHEET_H * fixedMm)) /
      1_000_000

    expect(fixedArea).toBeGreaterThanOrEqual(180)
    expect(fixedArea).toBeLessThanOrEqual(280)
    expect(garageW).toBeGreaterThanOrEqual(5.5)
    expect(garageH).toBeGreaterThanOrEqual(5.5)
    expect(masterShort).toBeGreaterThanOrEqual(3.0)
    expect(masterArea).toBeGreaterThanOrEqual(11)

    // 场景 B：AI 省略 scaleEstimate，纯靠无文字图房间集合反推同样落在 180–280㎡
    const scaleNoAiEstimate = computeAutoSheetScale({
      sheetWidth: VILLA_SHEET_W,
      sheetHeight: VILLA_SHEET_H,
      roomsCount: VILLA_15_INDOOR_ROOMS.length + VILLA_OUTDOOR_ROOMS.length,
      rooms: [...VILLA_15_INDOOR_ROOMS, ...VILLA_OUTDOOR_ROOMS] as ScaleRoomAnchor[],
    })
    expect(scaleNoAiEstimate).not.toBeNull()
    const noEstArea = totalIndoorAreaM2(
      VILLA_15_INDOOR_ROOMS,
      scaleNoAiEstimate!.mmPerUnit,
      VILLA_SHEET_W,
      VILLA_SHEET_H,
    )
    expect(noEstArea).toBeGreaterThanOrEqual(180)
    expect(noEstArea).toBeLessThanOrEqual(280)
  })

  it('常规 90–130㎡ 公寓与 scaleSource === manual 零误伤', () => {
    // 常规 110㎡ 三房两卫公寓（1200×800 画布，mmPerUnit ≈ 12）
    const aptRooms: ScaleRoomAnchor[] = [
      { name: '客厅', areaType: 'living', bbox: [0.35, 0.1, 0.72, 0.55] }, // 5.33m × 4.32m = 23㎡
      { name: '餐厅', areaType: 'dining', bbox: [0.35, 0.55, 0.62, 0.85] }, // 3.89m × 2.88m = 11.2㎡
      { name: '主卧', areaType: 'bedroom', bbox: [0.05, 0.1, 0.35, 0.52] }, // 4.32m × 4.03m = 17.4㎡
      { name: '次卧', areaType: 'bedroom', bbox: [0.05, 0.52, 0.3, 0.88] }, // 3.60m × 3.46m = 12.4㎡
      { name: '书房', areaType: 'study', bbox: [0.72, 0.1, 0.94, 0.44] }, // 3.17m × 3.26m = 10.3㎡
      { name: '厨房', areaType: 'kitchen', bbox: [0.72, 0.44, 0.94, 0.72] }, // 3.17m × 2.69m = 8.5㎡
      { name: '主卫', areaType: 'bathroom', bbox: [0.62, 0.55, 0.72, 0.85] }, // 1.44m × 2.88m = 4.1㎡
      { name: '公卫', areaType: 'bathroom', bbox: [0.72, 0.72, 0.94, 0.9] }, // 3.17m × 1.73m = 5.5㎡
    ]

    const aptScale = computeAutoSheetScale({
      sheetWidth: 1200,
      sheetHeight: 800,
      estimatedWidthMm: 13_400,
      estimatedHeightMm: 9_000,
      estimatedAreaM2: 110,
      rooms: aptRooms,
    })
    expect(aptScale).not.toBeNull()
    expect(aptScale!.physicsAdjusted).toBeUndefined()
    expect(aptScale!.mmPerUnit).toBeGreaterThan(10)
    expect(aptScale!.mmPerUnit).toBeLessThan(14)

    // scaleSource === 'manual' 在 smart-generate 落盘与 twin3d 解析中均 100% 尊重不覆盖
    const rawAi = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      scaleEstimate: { widthMm: 14_650, heightMm: 18_380 },
      rooms: [...VILLA_15_INDOOR_ROOMS, ...VILLA_OUTDOOR_ROOMS],
      placements: [{ roomId: 'r-living', deviceType: 'gateway', x: 0.45, y: 0.42 }],
    })
    const plan = parseAndValidateSmartPointsVisionResult(rawAi, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: VILLA_SHEET_W,
      sheetHeight: VILLA_SHEET_H,
      includeLighting: true,
      existingAreas: [],
    })
    expect(plan.scaleEstimate?.mmPerUnit).toBeGreaterThan(25)

    const sh = createSheet(
      { objects: [] },
      { name: '一层', fileId: 'f1', w: VILLA_SHEET_W, h: VILLA_SHEET_H },
    )
    const manualDoc = updateSheet(sh.doc, sh.obj.sheetId, {
      mmPerUnit: 19.5,
      scaleSource: 'manual',
    })
    const applied = applyVisionSmartPlanToDoc(manualDoc, sh.obj.sheetId, plan)
    const sheetObj = applied.doc.objects.find((o): o is SheetObj => o.kind === 'sheet')!
    expect(sheetObj.mmPerUnit).toBe(19.5)
    expect(sheetObj.scaleSource).toBe('manual')
  })

  it('twin3d-vision 服务端自检：auto 缩水 15 房双车库 3D 壳自动等比放大回真实尺度，manual 保持原样', () => {
    // 构造缩水版 3D 识图输出（11.6m × 9.36m = 55.86㎡，双车库 3.62×3.63m，主卧 1.92×2.17m）
    const scale = LEGACY_SHRUNK_MM_PER_UNIT
    const toMm = (u: number) => Math.round(u * scale)
    const shrunk3dJson = JSON.stringify({
      outerBoundsNorm: { west: 0.1, east: 0.89, north: 0.21, south: 0.72 },
      walls: [
        { id: 'W1', start: [0, 0], end: [11600, 0], type: 'exterior', thickness: 240 },
        { id: 'W2', start: [11600, 0], end: [11600, 9360], type: 'exterior', thickness: 240 },
        { id: 'W3', start: [11600, 9360], end: [0, 9360], type: 'exterior', thickness: 240 },
        { id: 'W4', start: [0, 9360], end: [0, 0], type: 'exterior', thickness: 240 },
      ],
      openings: [
        {
          id: 'OP_G',
          wallId: 'W3',
          type: 'garage_door_double',
          offsetAlongWall: 9600,
          width: 2900,
        },
        { id: 'OP_D1', wallId: 'W1', type: 'interior_door', offsetAlongWall: 3000, width: 440 },
        { id: 'OP_D2', wallId: 'W2', type: 'interior_door', offsetAlongWall: 4000, width: 450 },
      ],
      rooms: VILLA_15_INDOOR_ROOMS.map((r) => {
        const x0 = toMm((r.bbox[0] - 0.1) * VILLA_SHEET_W)
        const y0 = toMm((r.bbox[1] - 0.28) * VILLA_SHEET_H)
        const x1 = toMm((r.bbox[2] - 0.1) * VILLA_SHEET_W)
        const y1 = toMm((r.bbox[3] - 0.28) * VILLA_SHEET_H)
        return {
          id: r.id,
          name: r.name,
          type: r.id === 'r-master' ? 'master_bedroom' : r.areaType,
          polygon: [
            [Math.max(0, x0), Math.max(0, y0)],
            [Math.max(100, x1), Math.max(0, y0)],
            [Math.max(100, x1), Math.max(100, y1)],
            [Math.max(0, x0), Math.max(100, y1)],
          ],
        }
      }),
      furniture: [
        {
          id: 'F_BED',
          assetId: 'bed_master_king',
          label: '主卧大床',
          roomId: 'r-master',
          placement: { mode: 'world', position: [900, 1800], rotationDeg: 0 },
        },
        {
          id: 'F_CAR1',
          assetId: 'car_sedan',
          roomId: 'r-garage',
          placement: { mode: 'world', position: [1200, 6200], rotationDeg: 0 },
        },
        {
          id: 'F_CAR2',
          assetId: 'car_sedan',
          roomId: 'r-garage',
          placement: { mode: 'world', position: [2600, 6200], rotationDeg: 0 },
        },
      ],
    })

    // auto 模式：触发等比放大，wallBoundsPx 保持锁定、wallBoundsMm 同步放大
    const autoShell = parseAndAlignTwin3dVisionResult(shrunk3dJson, {
      imageUrl: '/villa.png',
      sourceWidth: VILLA_SHEET_W,
      sourceHeight: VILLA_SHEET_H,
      areas: [],
      scaleSource: 'auto',
    })
    expect(autoShell.backdrop2d!.wallBoundsMm!.maxX).toBeGreaterThan(19_000)
    expect(autoShell.backdrop2d!.wallBoundsMm!.maxY).toBeGreaterThan(15_500)
    expect(autoShell.backdrop2d!.wallBoundsPx).toEqual({
      west: Math.round(0.1 * VILLA_SHEET_W),
      east: Math.round(0.89 * VILLA_SHEET_W),
      north: Math.round(0.21 * VILLA_SHEET_H),
      south: Math.round(0.72 * VILLA_SHEET_H),
    })
    const autoGarage = autoShell.rooms!.find((r) => r.id === 'r-garage')!
    const gXs = autoGarage.polygon.map(([x]) => x)
    const gYs = autoGarage.polygon.map(([, y]) => y)
    expect(Math.max(...gXs) - Math.min(...gXs)).toBeGreaterThanOrEqual(5500)
    expect(Math.max(...gYs) - Math.min(...gYs)).toBeGreaterThanOrEqual(5500)
    // garage_door_double 洞口类型同步归一为 garage_door 且宽度随等比放大
    const gDoor = autoShell.openings.find((o) => o.id === 'OP_G')!
    expect(gDoor.type).toBe('garage_door')
    expect(gDoor.width!).toBeGreaterThanOrEqual(4800)

    // manual 模式：100% 尊重手动标定，不做等比放大
    const manualShell = parseAndAlignTwin3dVisionResult(shrunk3dJson, {
      imageUrl: '/villa.png',
      sourceWidth: VILLA_SHEET_W,
      sourceHeight: VILLA_SHEET_H,
      areas: [],
      scaleSource: 'manual',
    })
    expect(manualShell.backdrop2d!.wallBoundsMm!.maxX).toBe(11_600)
    expect(manualShell.backdrop2d!.wallBoundsMm!.maxY).toBe(9_360)
  })
})

describe('Issue #591 · 2) 家具 assetId 智能归一化 + 9 款庭院独栋资产（0 静默丢家具）', () => {
  it('原生支持 Issue #592 全部 9 款庭院/独栋资产 ID 及常见库外变体归一化，同时拦截非法/MEP 项', () => {
    const issue592Assets = [
      'swimming_pool',
      'garage_door_double',
      'outdoor_dining_table',
      'outdoor_armchair',
      'patio_umbrella',
      'arch_column',
      'outdoor_garden_light',
      'raised_garden_bed',
      'stepping_stones',
    ] as const

    for (const id of issue592Assets) {
      expect(SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS).toContain(id)
      expect(normalizeFurnitureAssetId(id)).toBe(id)
      expect(resolveTwin3dFurnitureAssetId({ assetId: id })).toBe(id)
    }

    // 常见 AI 叫错名变体 100% 归一化保留（严禁静默丢床与露台餐桌椅）
    const aliasCases: ReadonlyArray<readonly [string, string | undefined, string]> = [
      ['bed_master_king', '主卧大床', 'bed_master_king'],
      ['king_bed', undefined, 'bed_master_king'],
      ['bed_king', undefined, 'bed_master_king'],
      ['master_bed', undefined, 'bed_master_king'],
      ['queen_bed', undefined, 'bed_double'],
      ['double_sink', undefined, 'double_vanity'],
      ['dual_vanity', undefined, 'double_vanity'],
      ['outdoor_table', undefined, 'outdoor_dining_table'],
      ['patio_dining_table', undefined, 'outdoor_dining_table'],
      ['outdoor_chair', undefined, 'outdoor_armchair'],
      ['patio_chair', undefined, 'outdoor_armchair'],
      ['pool', undefined, 'swimming_pool'],
      ['sun_umbrella', undefined, 'patio_umbrella'],
      ['porch_column', undefined, 'arch_column'],
      ['garden_light', undefined, 'outdoor_garden_light'],
      ['flower_bed', undefined, 'raised_garden_bed'],
      ['garden_stones', undefined, 'stepping_stones'],
      ['l_sofa', undefined, 'sofa_l_shape'],
      ['area_rug', undefined, 'rug_rect'],
      ['tv_stand', undefined, 'tv_console'],
      // 自定义奇怪 assetId 仍可通过语义/中文 label 兜底保留，绝不静默丢家具
      ['custom_villa_table_v2', '露台户外餐桌', 'outdoor_dining_table'],
      ['custom_master_bed_v3', '主卧双人床', 'bed_master_king'],
      ['custom_bed_v3', '次卧双人床', 'bed_double'],
    ]
    for (const [rawId, label, expected] of aliasCases) {
      expect(normalizeFurnitureAssetId(rawId, label), `${rawId}/${label}`).toBe(expected)
    }

    expect(resolveTwin3dOpeningType('garage_door_double')).toBe('garage_door')
    // MEP 与无意义伪造 ID 仍保持拦截
    expect(normalizeFurnitureAssetId('ev_charger_wallbox', '充电桩')).toBeNull()
    expect(normalizeFurnitureAssetId('smart_switch', '智能开关')).toBeNull()
    expect(normalizeFurnitureAssetId('flying_car_3000')).toBeNull()
  })

  it('3D 识图提示词覆盖双盆主卫、泳池、双车库门、户外餐区、客厅与庭院优先资产清单', () => {
    const prompt = buildTwin3dVisionPrompt({
      sheet: {
        id: 'sh-1',
        name: '一层平面图',
        imageUrl: '/villa.png',
        fileId: 'f-1',
        mediaId: null,
        x: 0,
        y: 0,
        width: VILLA_SHEET_W,
        height: VILLA_SHEET_H,
        mmPerUnit: 29.1,
        scaleSource: 'auto',
        sourceWidth: VILLA_SHEET_W,
        sourceHeight: VILLA_SHEET_H,
        contentBox: null,
      },
      areas: [],
      sourceWidth: VILLA_SHEET_W,
      sourceHeight: VILLA_SHEET_H,
    })
    for (const token of [
      'double_vanity',
      'swimming_pool',
      'garage_door_double',
      'outdoor_dining_table',
      'outdoor_armchair',
      'patio_umbrella',
      'sofa_l_shape',
      'rug_rect',
      'tv_console',
      'patio_lounge_chair',
      'pergola_slatted',
      'courtyard_tree',
      'arch_column',
      'outdoor_garden_light',
      'raised_garden_bed',
      'stepping_stones',
    ]) {
      expect(prompt).toContain(token)
    }
  })

  it('3D 解析端保留 AI 别名家具（双盆台盆/户外餐桌椅/泳池/遮阳伞/主卧大床），0 静默丢失', () => {
    const raw3d = JSON.stringify({
      walls: [
        { id: 'W1', start: [0, 0], end: [16000, 0], type: 'exterior', thickness: 240 },
        { id: 'W2', start: [16000, 0], end: [16000, 14000], type: 'exterior', thickness: 240 },
        { id: 'W3', start: [16000, 14000], end: [0, 14000], type: 'exterior', thickness: 240 },
        { id: 'W4', start: [0, 14000], end: [0, 0], type: 'exterior', thickness: 240 },
      ],
      openings: [
        { id: 'OP1', wallId: 'W3', type: 'entry_door', offsetAlongWall: 8000, width: 1000 },
      ],
      rooms: [
        {
          id: 'R_MASTER',
          name: '主卧',
          type: 'master_bedroom',
          polygon: [
            [240, 240],
            [5200, 240],
            [5200, 4800],
            [240, 4800],
          ],
        },
        {
          id: 'R_MBATH',
          name: '主卫',
          type: 'bathroom',
          polygon: [
            [5200, 240],
            [8200, 240],
            [8200, 3200],
            [5200, 3200],
          ],
        },
        {
          id: 'R_TERRACE',
          name: '庭院露台',
          type: 'terrace',
          polygon: [
            [8200, 240],
            [15600, 240],
            [15600, 5600],
            [8200, 5600],
          ],
        },
      ],
      furniture: [
        {
          id: 'F1',
          assetId: 'king_bed',
          label: '主卧大床',
          roomId: 'R_MASTER',
          placement: { mode: 'world', position: [2600, 2200], rotationDeg: 0 },
        },
        {
          id: 'F2',
          assetId: 'double_sink',
          label: '双盆主卫台盆',
          roomId: 'R_MBATH',
          placement: { mode: 'world', position: [6600, 700], rotationDeg: 0 },
        },
        {
          id: 'F3',
          assetId: 'outdoor_table',
          label: '露台餐桌',
          roomId: 'R_TERRACE',
          placement: { mode: 'world', position: [11500, 2600], rotationDeg: 0 },
        },
        {
          id: 'F4',
          assetId: 'patio_chair',
          label: '露台餐椅',
          roomId: 'R_TERRACE',
          placement: { mode: 'world', position: [10500, 2600], rotationDeg: 90 },
        },
        {
          id: 'F5',
          assetId: 'sun_umbrella',
          label: '庭院遮阳伞',
          roomId: 'R_TERRACE',
          placement: { mode: 'world', position: [13200, 2600], rotationDeg: 0 },
        },
        {
          id: 'F6',
          assetId: 'pool',
          label: '后院泳池',
          placement: { mode: 'world', position: [12000, -2500], rotationDeg: 0 },
        },
      ],
    })

    const shell = parseAndAlignTwin3dVisionResult(raw3d, {
      imageUrl: '/villa.png',
      sourceWidth: 1200,
      sourceHeight: 1000,
      areas: [],
    })
    const ids = new Set((shell.furniture ?? []).map((f) => f.assetId))
    expect(ids.has('bed_master_king')).toBe(true)
    expect(ids.has('double_vanity')).toBe(true)
    expect(ids.has('outdoor_dining_table')).toBe(true)
    expect(ids.has('outdoor_armchair')).toBe(true)
    expect(ids.has('patio_umbrella')).toBe(true)
    expect(ids.has('swimming_pool')).toBe(true)
  })
})

describe('Issue #591 · 3) 无文字图规范复刻语义防错 + 户外露台/门廊智能布点补强', () => {
  it('规范复刻与智能布点提示词明确禁止把泳池旁露台错标客厅、真客厅错标主卧，并强化户外/门廊布点', () => {
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('露台')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('严禁错标成「客厅」')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('严禁错标成「主卧」')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('泳池')

    const visionPrompt = buildSmartPointsVisionPrompt({
      projectName: '泳池双车库独栋别墅',
      sheetName: '一层平面图',
      includeLighting: true,
      existingAreas: [],
    })
    expect(visionPrompt).toContain('严禁错标成客厅')
    expect(visionPrompt).toContain('严禁错标成主卧')
    expect(visionPrompt).toContain('户外防雨壁灯')
    expect(visionPrompt).toContain('门廊')
  })

  it('服务端兜底补强户外大露台防雨壁灯、后院安防监控以及门廊墙面开关', () => {
    const raw = JSON.stringify({
      drawingType: 'plain_floorplan',
      hasExistingAnnotations: false,
      rooms: [
        {
          id: 'r-living',
          name: '客厅',
          areaType: 'living',
          poly: [
            [0.2, 0.35],
            [0.6, 0.35],
            [0.6, 0.65],
            [0.2, 0.65],
          ],
        },
        {
          id: 'r-terrace',
          name: '泳池露台',
          areaType: 'terrace',
          poly: [
            [0.2, 0.1],
            [0.75, 0.1],
            [0.75, 0.32],
            [0.2, 0.32],
          ],
        },
        {
          id: 'r-porch',
          name: '入户门廊',
          areaType: 'porch',
          poly: [
            [0.35, 0.68],
            [0.55, 0.68],
            [0.55, 0.85],
            [0.35, 0.85],
          ],
        },
      ],
      placements: [
        { roomId: 'r-living', deviceType: 'downlight', x: 0.4, y: 0.5 },
        { roomId: 'r-living', deviceType: 'gateway', x: 0.3, y: 0.55 },
        { roomId: 'r-porch', deviceType: 'doorbell', x: 0.45, y: 0.8 },
      ],
    })

    const plan = parseAndValidateSmartPointsVisionResult(raw, {
      sheetX: 0,
      sheetY: 0,
      sheetWidth: 1000,
      sheetHeight: 1200,
      includeLighting: true,
      existingAreas: [],
    })

    expect(
      plan.placements.some((p) => p.roomId === 'r-terrace' && p.deviceType === 'wall-light'),
    ).toBe(true)
    expect(plan.placements.some((p) => p.roomId === 'r-terrace' && p.deviceType === 'camera')).toBe(
      true,
    )
    expect(
      plan.placements.some((p) => p.roomId === 'r-terrace' && p.deviceType === 'switch-1'),
    ).toBe(true)
    expect(plan.placements.some((p) => p.roomId === 'r-porch' && p.deviceType === 'switch-1')).toBe(
      true,
    )
  })
})

describe('Issue #591 · 4) 吸顶AP→H3C-BE3600-CEILING 映射 + 5 类高频缺失 SKU 补齐（零 ¥0 错价）', () => {
  const H3C_BE3600_CEILING: SelectableProduct = {
    id: 'prod-h3c-be3600-ceiling',
    sku: 'H3C-BE3600-CEILING',
    name: 'H3C BE3600 吸顶 AP',
    price: 699,
    status: 'active',
    deviceType: 'ap-node',
    platforms: ['通用'],
    brand: { name: 'H3C' },
    image: { url: '/media/h3c-be3600.png' },
  }

  const H3C_WALL_AP: SelectableProduct = {
    id: 'prod-h3c-ba3000l',
    sku: 'H3C-BA3000L',
    name: 'H3C 小贝 BA3000L 面板 AP',
    price: 329,
    status: 'active',
    deviceType: 'ap-node',
    platforms: ['通用'],
    brand: { name: 'H3C' },
    image: { url: '/media/h3c-ba3000l.png' },
  }

  it('全屋 WiFi · 吸顶AP 精准映射到库内已有 H3C-BE3600-CEILING（ap-node ¥699），不误选面板 AP', () => {
    expect(isCeilingApProduct(H3C_BE3600_CEILING)).toBe(true)
    expect(isCeilingApProduct(H3C_WALL_AP)).toBe(false)

    const { chosen, missing } = autoSelectProducts(
      [H3C_WALL_AP, H3C_BE3600_CEILING],
      ['ceiling-ap', 'ap-node'],
      { platform: '米家', tier: 'standard' },
    )
    expect(missing).toEqual([])
    const ceilingPick = chosen.find((c) => c.deviceType === 'ceiling-ap')
    expect(ceilingPick?.product.id).toBe('prod-h3c-be3600-ceiling')
    expect(ceilingPick?.product.price).toBe(699)

    // resolvePoint 无项目默认时同样优先命中 H3C-BE3600-CEILING
    const byId = new Map<string, ResolvableProduct>([
      [H3C_WALL_AP.id, H3C_WALL_AP],
      [H3C_BE3600_CEILING.id, H3C_BE3600_CEILING],
    ])
    expect(resolvePoint({ deviceType: 'ceiling-ap' }, byId, {})).toEqual({
      deviceType: 'ceiling-ap',
      productId: 'prod-h3c-be3600-ceiling',
      source: 'default',
    })
  })

  it('5 类高频参考商品均带真实正价（0 项 ¥0）、全部通过套装/防错配护栏，泳池双车库独栋原 8 处待选型 100% 命中', () => {
    // 1) 静态不变量：全量参考商品正价、唯一 SKU、不被防错配或套装过滤器误伤
    const skus = HIGH_FREQ_REFERENCE_PRODUCTS.map((p) => p.sku)
    expect(new Set(skus).size).toBe(skus.length)
    for (const p of HIGH_FREQ_REFERENCE_PRODUCTS) {
      expect(p.price, `${p.sku} price > 0`).toBeGreaterThan(0)
      expect(p.marketPrice, `${p.sku} marketPrice > 0`).toBeGreaterThan(0)
      expect(isMultiUnitBundleProduct({ name: p.name }), `${p.sku} not bundle`).toBe(false)
      expect(
        isAutoSelectMismatchedProduct({ name: p.name, deviceType: p.deviceType }, p.deviceType),
        `${p.sku} not mismatched`,
      ).toBe(false)
    }

    // 2) 模拟原泳池双车库独栋 8 处「待选型」点位：
    //    2×ceiling-ap + 1×pendant-light + 2×wall-light + 1×network-panel + 1×ev-charger + 1×garage-door-ctrl = 8 处
    const refCatalog = toSelectableReferenceProducts()
    const fullCatalog: SelectableProduct[] = [H3C_WALL_AP, H3C_BE3600_CEILING, ...refCatalog]
    const villaPendingTypes = [
      'ceiling-ap',
      'pendant-light',
      'wall-light',
      'network-panel',
      'ev-charger',
      'garage-door-ctrl',
    ]

    const { chosen, missing } = autoSelectProducts(fullCatalog, villaPendingTypes, {
      platform: '米家',
      tier: 'standard',
    })
    expect(missing).toEqual([])
    expect(chosen).toHaveLength(6)
    for (const c of chosen) {
      expect(c.product.price).toBeGreaterThan(0)
    }

    const defaults = fillDefaultProducts({}, fullCatalog, '米家', 'standard')
    const byId = new Map<string, ResolvableProduct>(fullCatalog.map((p) => [p.id, p]))
    const eightVillaPoints = [
      { deviceType: 'ceiling-ap' },
      { deviceType: 'ceiling-ap' },
      { deviceType: 'pendant-light' },
      { deviceType: 'wall-light' },
      { deviceType: 'wall-light' },
      { deviceType: 'network-panel' },
      { deviceType: 'ev-charger' },
      { deviceType: 'garage-door-ctrl' },
    ]
    const summary = summarizePoints(eightVillaPoints, byId, defaults)
    expect(summary.pendingTotal).toBe(0)

    // 3) 端到端报价生成：8 点全部命中正价商品，0 项 ¥0 错价，0 待定价
    const catalogProducts: CatalogProduct[] = fullCatalog.map((p) => ({
      id: p.id,
      name: p.name,
      shortName: null,
      sku: p.sku ?? p.id,
      price: p.price,
      marketPrice: p.price,
      unit: '个',
      stock: 100,
      description: null,
      platforms: p.platforms,
      status: 'active',
      deviceType: p.deviceType,
      tags: [],
      updatedAt: '2026-12-13T00:00:00.000Z',
      brand: p.brand ? { id: 'b1', name: p.brand.name, slug: 'b1', logo: null } : null,
      category: null,
      image: null,
    }))
    const pointMap = {
      elements: eightVillaPoints.map((pt, idx) => ({
        id: `pt-${idx + 1}`,
        type: 'image',
        x: 100 + idx * 40,
        y: 100,
        width: 24,
        height: 24,
        customData: { deviceType: pt.deviceType },
      })),
      files: {},
    }
    const quoteSummary = summarizePointMapForQuote(pointMap, null, '米家', catalogProducts, 'all')
    expect(quoteSummary.summary.pendingTotal).toBe(0)
    const items = quoteSummary.entries.map(({ p, row }) =>
      toQuoteItem(p, row.deviceType, row.count),
    )
    expect(items.every((item) => item.price > 0 && item.pricePending === false)).toBe(true)
    const totals = quoteTotals(items)
    // 2×699 + 1×599 + 2×(189 or 268) + 1×89 + 1×2199 + 1×249 > 4900
    expect(totals.productTotal).toBeGreaterThan(4800)
  })

  it('seedMissingReferenceProducts 幂等写入缺失参考 SKU，已存在 SKU 原样跳过不改价', async () => {
    const existingSkus = new Set<string>(['YL-PENDANT-L900-M2'])
    const createdProducts: Array<Record<string, unknown>> = []
    const fakePayload = {
      find: vi.fn(async ({ collection, where }: { collection: string; where?: unknown }) => {
        if (collection === 'products') {
          const sku = (where as { sku?: { equals?: string } })?.sku?.equals ?? ''
          return { docs: existingSkus.has(sku) ? [{ id: `existing-${sku}` }] : [] }
        }
        return { docs: [{ id: `${collection}-1` }] }
      }),
      create: vi.fn(
        async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
          if (collection === 'products') {
            createdProducts.push(data)
            existingSkus.add(String(data.sku))
          }
          return { id: `new-${collection}-${createdProducts.length}` }
        },
      ),
    }

    const first = await seedMissingReferenceProducts(fakePayload as never)
    expect(first.skipped).toEqual(['YL-PENDANT-L900-M2'])
    expect(first.created).toHaveLength(HIGH_FREQ_REFERENCE_PRODUCTS.length - 1)
    expect(createdProducts.every((p) => Number(p.price) > 0 && Number(p.marketPrice) > 0)).toBe(
      true,
    )

    const second = await seedMissingReferenceProducts(fakePayload as never)
    expect(second.created).toEqual([])
    expect(second.skipped).toHaveLength(HIGH_FREQ_REFERENCE_PRODUCTS.length)
  })
})
