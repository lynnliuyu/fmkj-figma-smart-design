import { afterEach, describe, expect, it, vi } from 'vitest'

const { callVisionMock, encodeImageForVisionMock } = vi.hoisted(() => ({
  callVisionMock: vi.fn(),
  encodeImageForVisionMock: vi.fn(async () => 'data:image/jpeg;base64,fake'),
}))

vi.mock('@/plugins/ai-copilot/vision', () => ({
  callVision: callVisionMock,
  encodeImageForVision: encodeImageForVisionMock,
  getVisionModels: vi.fn(async () => []),
  isHeavyThinkingVisionModel: vi.fn(() => true),
  loadImageBuffer: vi.fn(async () => null),
}))

import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  buildBoardSceneFixture,
  flatFurnRows,
  makeInspectedArea,
  makeInspectedSheet,
  makeSimpleRectVisionJson,
  openingRows,
  openingSpec,
  rectPoly,
  rectRoomRows,
  rectRoomSpec,
  rectWalls,
  segOpeningRows,
  wallFurnSpec,
  wallRows,
  wallSpec,
  worldFurnRows,
  worldFurnSpec,
} from '@/test-utils/twin3d-fixtures'
import {
  resolveTwin3dFurnitureAssetId,
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
  TWIN3D_BED_ASSET_IDS,
  TWIN3D_BLENDER_FURNITURE_GLB_IDS,
  TWIN3D_BLENDER_FURNITURE_SPECS,
  TWIN3D_GLB_ALL_IDS,
  TWIN3D_GLB_FURNISHING_IDS,
  TWIN3D_GLB_MEP_IDS,
  TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
} from '@/lib/twin3d-assets'
import { computeCenteredObbCorners, isObbClearInRoom } from '@/lib/twin3d-furniture-fit'
import { furnishEmptyTwin3dRooms, selectBedroomBedAsset } from '@/lib/twin3d-furnishing-fallback'
import { getTwin3dGenerateCost, TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'
import {
  buildEeveeProjectTwinPayload,
  hasForbiddenShellCommerceData,
  normalizeTwin3dShell,
} from '@/lib/twin3d-payload'
import {
  buildTwin3dVisionPrompt,
  extractTwin3dShellFromFloorplan,
  inspectProjectFloorplan,
  parseAndAlignTwin3dVisionResult,
  TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS,
  TWIN3D_VISION_PRIMARY_TIMEOUT_MS,
  TWIN3D_VISION_TIMEOUT_MS,
  Twin3dGenerateError,
  type InspectedSheetArea,
} from '@/lib/twin3d-vision'
import { compileEeveeProjectToFloorPlan } from '../../twin-3d/src/eevee/pointMapCompiler'
import { DEFAULT_STUDIO_VISUAL_CONFIG } from '../../twin-3d/src/core/assetCatalogConfig'
import respPlan1 from './__fixtures__/twin3d-real-gemini/resp-plan1-3br.json'
import respPlan2 from './__fixtures__/twin3d-real-gemini/resp-plan2-gy1f.json'
import respPlan3 from './__fixtures__/twin3d-real-gemini/resp-plan3-gy2f.json'

function compileTransportedProject(payload: ReturnType<typeof buildEeveeProjectTwinPayload>) {
  if (!payload) throw new Error('Expected a 3D payload')
  const transported = JSON.parse(JSON.stringify(payload)) as Parameters<
    typeof compileEeveeProjectToFloorPlan
  >[0]
  return compileEeveeProjectToFloorPlan(transported)
}

const makeRealFloorplanScene = () =>
  buildBoardSceneFixture({
    sheetName: '一层平面图',
    fileId: 'sheet-media-1',
    imageUrl: '/api/media/file/sheet-real-apt.png',
    mediaId: 'media-real-1',
    mmPerUnit: 10,
    areas: [
      { x: 100, y: 100, w: 500, h: 400, type: 'living', name: '客厅' },
      { x: 600, y: 100, w: 400, h: 400, type: 'bedroom', name: '主卧' },
    ],
    points: [
      { symbolId: 'ceiling-light', x: 320, y: 280 },
      { symbolId: 'switch-2', x: 760, y: 260 },
    ],
  })

const GEMINI_MODEL = { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true } as never
const ASTRA_MODEL = { id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra', enabled: true } as never
const TWO_CANDIDATES = [GEMINI_MODEL, ASTRA_MODEL]
const VALID_EMPTY_FURN_JSON = makeSimpleRectVisionJson()
const extractBase = (
  sheet: NonNullable<ReturnType<typeof inspectProjectFloorplan>['sheet']>,
  overrides: Partial<Parameters<typeof extractTwin3dShellFromFloorplan>[0]> = {},
) =>
  extractTwin3dShellFromFloorplan({
    userId: 'u1',
    sheet,
    areas: [],
    imageBuffer: Buffer.from('fake-png'),
    sourceWidth: 2400,
    sourceHeight: 1600,
    backdropImageUrl: '/api/media/file/sheet-real-apt.png',
    models: [GEMINI_MODEL],
    ...overrides,
  })

describe('twin3d-credits & twin3d-vision', () => {
  it('覆盖全量 55 件收集精模（52 非 MEP 家具 + 3 MEP 对账），排除普通机电点位', () => {
    expect(TWIN3D_GLB_FURNISHING_IDS).toHaveLength(52)
    expect(new Set(TWIN3D_GLB_FURNISHING_IDS).size).toBe(52)
    expect(TWIN3D_GLB_MEP_IDS).toEqual(['ev_charger_wallbox', 'pendant_light', 'smart_camera'])
    expect(TWIN3D_GLB_ALL_IDS).toHaveLength(55)
    expect(new Set(TWIN3D_GLB_ALL_IDS).size).toBe(55)
    expect(TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS).toHaveLength(25)
    expect(TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS).toEqual(
      expect.arrayContaining([
        'pantry_shelving',
        'entry_steps',
        'swimming_pool',
        'garage_door_double',
        'patio_umbrella',
        'arch_column',
        'outdoor_garden_light',
        'raised_garden_bed',
        'stepping_stones',
        'elevator_door',
        'closet_island',
        'activity_table',
      ]),
    )
    expect(TWIN3D_BED_ASSET_IDS).toEqual([
      'bed_master_king',
      'bed_double',
      'bed_guest_minimal',
      'bed_single',
    ])
    expect(TWIN3D_GLB_ALL_IDS).toEqual(
      expect.arrayContaining(Object.keys(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides)),
    )
    for (const assetId of TWIN3D_GLB_FURNISHING_IDS) {
      expect(resolveTwin3dFurnitureAssetId({ assetId }), assetId).toBe(assetId)
    }
    for (const assetId of [
      ...TWIN3D_GLB_MEP_IDS,
      'curtain_motor',
      'downlight_fixture',
      'smart_lock_hardware',
      'sensor_water',
    ]) {
      expect(resolveTwin3dFurnitureAssetId({ assetId }), assetId).toBeNull()
    }
  })

  it('保留原家具，在空房多边形内补全并为入户门保留净空', () => {
    const roomPolygon = [
      [0, 0],
      [6000, 0],
      [6000, 1800],
      [3300, 1800],
      [3300, 4600],
      [0, 4600],
    ]
    const input = JSON.stringify({
      walls: roomPolygon.map((start, index) => ({
        id: `wall_${index}`,
        start,
        end: roomPolygon[(index + 1) % roomPolygon.length],
        thickness: 240,
      })),
      openings: [
        { id: 'door_main', wallId: 'wall_0', type: 'door', offsetAlongWall: 1500, width: 1000 },
      ],
      rooms: [
        { id: 'living', name: '客厅', type: 'living', polygon: roomPolygon },
        {
          id: 'bath',
          name: '卫浴',
          type: 'bathroom',
          polygon: [
            [3400, 1900],
            [6000, 1900],
            [6000, 3900],
            [3400, 3900],
          ],
        },
      ],
      furniture: [
        {
          id: 'vanity',
          assetId: 'bathroom_vanity',
          roomId: 'bath',
          placement: { mode: 'world', position: [5200, 2600] },
        },
      ],
    })
    const options = { imageUrl: '/floorplan.png', sourceWidth: 600, sourceHeight: 460, areas: [] }
    const shell = parseAndAlignTwin3dVisionResult(input, options)
    expect(shell).toEqual(parseAndAlignTwin3dVisionResult(input, options))
    expect(shell.lightingDesignMode).toBe('no_main_light')
    expect(shell.openings[0].type).toBe('entry_door')
    expect(shell.furniture?.filter(({ roomId }) => roomId === 'bath').map(({ id }) => id)).toEqual([
      'vanity',
      'fallback_bath_mirror_cabinet',
    ])
    const fallback = shell.furniture?.filter(({ roomId }) => roomId === 'living') ?? []
    expect(fallback.length).toBeGreaterThan(0)
    for (const { placement, size } of fallback) {
      expect(placement.mode).toBe('world')
      if (placement.mode !== 'world') throw new Error('Expected world placement')
      const [x, y] = placement.position
      const halfWidth = size!.width! / 2
      const halfDepth = size!.depth! / 2
      expect(x - halfWidth).toBeGreaterThan(0)
      expect(y - halfDepth).toBeGreaterThan(0)
      expect(y + halfDepth).toBeLessThan(4600)
      expect(x + halfWidth).toBeLessThan(6000)
      expect(x + halfWidth <= 3300 || y + halfDepth <= 1800).toBe(true)
      expect(x + halfWidth < 1000 || x - halfWidth > 2000 || y - halfDepth > 1000).toBe(true)
    }
  })

  const savedCostEnv = process.env.TWIN_3D_GENERATE_CREDITS

  afterEach(() => {
    if (savedCostEnv === undefined) {
      delete process.env.TWIN_3D_GENERATE_CREDITS
    } else {
      process.env.TWIN_3D_GENERATE_CREDITS = savedCostEnv
    }
  })

  it('默认每次生成消耗 30 积分，支持合法环境变量覆盖并忽略非法值', () => {
    delete process.env.TWIN_3D_GENERATE_CREDITS
    expect(TWIN_3D_GENERATE_DEFAULT_COST).toBe(30)
    expect(getTwin3dGenerateCost()).toBe(30)

    process.env.TWIN_3D_GENERATE_CREDITS = '120'
    expect(getTwin3dGenerateCost()).toBe(120)

    process.env.TWIN_3D_GENERATE_CREDITS = '-10'
    expect(getTwin3dGenerateCost()).toBe(30)

    process.env.TWIN_3D_GENERATE_CREDITS = 'abc'
    expect(getTwin3dGenerateCost()).toBe(30)
  })

  it('inspectProjectFloorplan 识别空图纸 / blank-sheet 为未上传，识别真实图纸及归一化区域', () => {
    expect(inspectProjectFloorplan(null).hasSheet).toBe(false)
    expect(
      inspectProjectFloorplan({
        elements: [
          {
            id: 's1',
            type: 'image',
            x: 0,
            y: 0,
            width: 1200,
            height: 800,
            fileId: BLANK_SHEET_FILE_ID,
            customData: { kind: 'sheet' },
          },
        ],
        files: {
          [BLANK_SHEET_FILE_ID]: {
            id: BLANK_SHEET_FILE_ID,
            dataURL: BLANK_SHEET_URL,
            mimeType: 'image/svg+xml',
          },
        },
      }).hasSheet,
    ).toBe(false)

    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    expect(inspected.hasSheet).toBe(true)
    expect(inspected.sheet?.imageUrl).toBe('/api/media/file/sheet-real-apt.png')
    expect(inspected.sheet?.mediaId).toBe('media-real-1')
    expect(inspected.sheet?.mmPerUnit).toBe(10)
    expect(inspected.areaCount).toBe(2)
    expect(inspected.pointCount).toBe(2)
    expect(inspected.areas.map((a) => a.name)).toEqual(['客厅', '主卧'])
  })

  it('parseAndAlignTwin3dVisionResult 正确提取墙体/门窗/房间/白模，过滤 MEP 与商业字段，且 2D 点位投影落在对应 3D 房间内', () => {
    const pointMap = makeRealFloorplanScene()
    const inspected = inspectProjectFloorplan(pointMap)
    expect(inspected.sheet).not.toBeNull()

    const prompt = buildTwin3dVisionPrompt({
      sheet: inspected.sheet!,
      areas: inspected.areas,
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    expect(prompt).toContain('客厅')
    expect(prompt).toContain('主卧')
    expect(prompt).toContain('sofa_3seat')
    // Issue #615：3D 识图提示词绝不再注入 2D 粗画区域框 normBox 或强迫对齐 2D 框指令
    expect(prompt).not.toContain('normBox')
    expect(prompt).not.toContain('2D 点位图已标注房间区域')
    expect(prompt).not.toContain(inspected.areas[0]!.id)

    const visionOutput = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.84, north: 0.12, south: 0.63 },
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
      walls: [
        ...rectWalls(10000, 6000, { x0: 200, y0: 100, ids: ['W_N', 'W_E', 'W_S', 'W_W'] }),
        wallSpec('W_MID', 5700, 100, 5700, 6100, 'interior'),
      ],
      openings: openingRows(`
        D_ENTRY W_S entry_door 2200 1000
        D_BED W_MID interior_door 2600 900
        WIN_1 W_N floor_window 3000 2200
        BAD_OPENING W_MISSING interior_door 500
      `),
      rooms: [
        rectRoomSpec(inspected.areas[0]!.id, '客厅', 'living', 300, 200, 5600, 6000),
        rectRoomSpec(inspected.areas[1]!.id, '主卧', 'master_bedroom', 5800, 200, 10100, 6000),
      ],
      furniture: [
        wallFurnSpec('f_sofa', 'sofa_3seat', inspected.areas[0]!.id, 'W_W', { label: '客厅沙发' }),
        wallFurnSpec('f_bed', 'bed_double', inspected.areas[1]!.id, 'W_N', { label: '主卧双人床' }),
        // 不允许的 MEP 与虚构资产应被自动过滤
        worldFurnSpec('bad_mep', 'downlight_fixture', 1200, 1200),
        worldFurnSpec('bad_fake', 'flying_car_3000', 1200, 1200),
      ],
    })

    const shell = parseAndAlignTwin3dVisionResult(`\`\`\`json\n${visionOutput}\n\`\`\``, {
      imageUrl: '/api/media/file/sheet-real-apt.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: inspected.areas,
    })

    // 坐标自动平移以 [0,0] 为西北外墙原点，并带完整 backdrop2d 标定
    expect(shell.backdrop2d).toEqual({
      imageUrl: '/api/media/file/sheet-real-apt.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      wallBoundsPx: { west: 192, east: 2016, north: 192, south: 1008 },
      wallBoundsMm: { minX: 0, maxX: 10000, minY: 0, maxY: 6000 },
    })
    expect(shell.openings.map((o) => o.id)).toEqual(['D_ENTRY', 'D_BED', 'WIN_1'])
    expect(shell.furniture?.map((f) => f.assetId)).toEqual(['sofa_3seat', 'bed_double'])

    // 与真实 Eevee pointMap 合成为 payload 后经 3D 编译器校验点位落在对应房间
    const payload = buildEeveeProjectTwinPayload({
      project: { id: 'p-real', name: '实测项目', pointMap, twin3d: shell },
      products: [],
    })
    expect(payload).not.toBeNull()
    const compiled = compileTransportedProject(payload)
    expect(compiled.plan.walls).toHaveLength(5)
    expect(compiled.summary.totalPoints).toBe(2)
    const metas = Object.values(compiled.pointMetaByPointId)
    expect(metas.find((m) => m.deviceType === 'ceiling-light')?.roomName).toBe('客厅')
    expect(metas.find((m) => m.deviceType === 'switch-2')?.roomName).toBe('主卧')
  })

  it('parseAndAlignTwin3dVisionResult 拦截含 SKU/价格/点位越界载荷与损坏几何', () => {
    expect(() =>
      parseAndAlignTwin3dVisionResult(
        JSON.stringify({
          walls: [
            { id: 'W1', start: [0, 0], end: [5000, 0] },
            { id: 'W2', start: [5000, 0], end: [5000, 5000] },
            { id: 'W3', start: [5000, 5000], end: [0, 5000] },
          ],
          openings: [],
          rooms: [
            {
              id: 'r1',
              name: '客厅',
              type: 'living',
              polygon: [
                [0, 0],
                [5000, 0],
                [5000, 5000],
              ],
            },
          ],
          points: [{ id: 'fake' }],
        }),
        {
          imageUrl: '/demo-plans/gy-1f-light.png',
          sourceWidth: 2400,
          sourceHeight: 1600,
          areas: [],
        },
      ),
    ).toThrow(Twin3dGenerateError)

    expect(() =>
      parseAndAlignTwin3dVisionResult('not valid json', {
        imageUrl: '/demo-plans/gy-1f-light.png',
        sourceWidth: 2400,
        sourceHeight: 1600,
        areas: [],
      }),
    ).toThrow(Twin3dGenerateError)
  })

  it('Prompt 给出紧凑毫米示例并禁止多余字段；兼容真实 gemini-4-neon 米制+snake_case+门窗线段+扁平家具输出', () => {
    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    const prompt = buildTwin3dVisionPrompt({
      sheet: inspected.sheet!,
      areas: inspected.areas,
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    expect(prompt).toContain('"W_1"')
    expect(prompt).toContain('"OP_1"')
    expect(prompt).toContain('"R_1"')
    expect(prompt).toContain('"F_1"')
    expect(prompt).toContain('"placement":{"mode":"world","position":[2600,2200],"rotationDeg":0}')
    expect(prompt).toContain('metadata')
    expect(prompt).toContain('structural_columns')
    expect(prompt).toContain('ceiling_features')
    expect(prompt).toContain('smart_devices_observed')
    expect(prompt).toContain('严禁使用米')

    // 完全复现真实线上 gemini-4-neon 在 public/demo-plans/gy-1f-light.png 上的输出结构
    const realGeminiOutput = {
      metadata: {
        drawing_type: '住宅照明与全屋智能平面布置图',
        unit: 'm',
        bounding_box: { width: 12.4, depth: 8.2, default_ceiling_height: 2.8 },
      },
      structural_columns: [
        {
          id: 'col_top_left',
          type: 'shear_wall_column',
          polygon: rectPoly(0, 0, 0.59, 0.28),
          height: 2.8,
        },
      ],
      walls: wallRows(`
        wall_ext_north 0 0.14 10.5 0.14 exterior 0.24 2.8
        wall_ext_west 0.12 0 0.12 7.02 exterior 0.24 2.8
        wall_ext_living_east 10.34 0.14 10.34 2.53 exterior 0.24 2.8
        wall_ext_foyer_north 10.34 2.41 12.4 2.41 exterior 0.24 2.8
        wall_ext_foyer_east 12.28 2.29 12.28 4.95 exterior 0.24 2.8
        wall_ext_foyer_south 10.9 4.82 12.4 4.82 exterior 0.24 2.8
        wall_ext_bedroom_east 11.02 4.82 11.02 7.98 exterior 0.24 2.8
        wall_ext_south_east 5.54 7.98 11.65 7.98 exterior 0.24 2.8
        wall_ext_bathroom_west 5.66 6.9 5.66 7.98 exterior 0.24 2.8
        wall_ext_south_west 0 7.02 5.66 7.02 exterior 0.24 2.8
        wall_int_living_south_west 0.12 4.75 5.54 4.75 interior 0.18 2.8
        wall_int_tv_partition 5.54 4.9 10.9 4.9 interior 0.24 2.8
        wall_int_utility_east 1.17 4.75 1.17 7.02 interior 0.14 2.8
        wall_int_bathroom_north 5.66 6.06 7.6 6.06 interior 0.12 2.8
        wall_int_bedroom_west 7.61 4.9 7.61 7.98 interior 0.14 2.8
      `),
      openings: segOpeningRows(`
        win_north_west wall_ext_north window 2 0.14 5.54 0.14 0.45 2.05
        win_north_east wall_ext_north window 5.88 0.14 10.18 0.14 0.45 2.05
        win_west_north wall_ext_west window 0.12 0.53 0.12 2.34 0.45 2.05
        win_west_south wall_ext_west window 0.12 2.78 0.12 4.65 0.45 2.05
        win_living_east wall_ext_living_east window 10.34 0.4 10.34 2.29 0.45 2.05
        door_main_entry wall_ext_foyer_north entry_door 10.6 2.41 11.6 2.41 0 2.2
        win_bedroom_east wall_ext_bedroom_east window 11.02 5.25 11.02 7.7 0.45 2.05
        door_corridor_west wall_int_living_south_west door_opening 1.48 4.75 2.3 4.75 0 2.2
        door_utility_west wall_int_utility_east door_opening 1.17 4.95 1.17 5.75 0 2.1
        door_bathroom wall_int_bathroom_north interior_door 5.85 6.06 6.6 6.06 0 2.1
        door_bedroom_se wall_int_bedroom_west interior_door 7.61 5.15 7.61 6 0 2.1
      `),
      rooms: [
        {
          id: 'room_living_dining',
          name: '客餐厅',
          type: 'living_dining',
          polygon: [
            [0.24, 0.26],
            [10.22, 0.26],
            [10.22, 4.35],
            [5.54, 4.35],
            [5.54, 4.65],
            [0.24, 4.65],
          ],
          ceiling_height: 2.8,
        },
        ...rectRoomRows(`
          room_entry_porch|入户外廊|entry_porch|10.46 0.26 12.4 2.29|2.7
          room_entry_foyer|入户玄关|entry_foyer|10.22 2.53 12.16 4.65|2.65
          room_utility_west|西南功能间|utility|0.24 4.85 1.09 6.9|2.6
          room_corridor_west|西侧过道|corridor|1.25 4.85 5.54 6.9|2.65
          room_hallway_center|中部过厅|hallway|5.54 5.07 7.54 6|2.6
          room_bathroom|卫生间|bathroom|5.78 6.12 7.54 7.86|2.4
          room_bedroom_se|东南卧室|bedroom|7.68 5.07 10.9 7.86|2.7
        `),
      ],
      furniture: flatFurnRows(`
        furn_living_south_console|room_living_dining|客厅南侧矮柜|cabinet|3.55 4.5|1.5 0.3 0.6|0
        furn_tv_wall_cabinet|room_living_dining|电视背景墙及组合柜|tv_wall_cabinet|8.1 4.52|3.8 0.45 2.4|0
        furn_foyer_cabinet|room_entry_foyer|玄关收纳柜|built_in_cabinet|11.15 4.46|1.4 0.42 2.5|0
        furn_utility_block|room_utility_west|西南功能间底部设备柜|utility_cabinet|0.66 6.62|0.72 0.56 0.85|0
        furn_bathroom_vanity|room_bathroom|卫生间南侧台盆/设备区|bathroom_vanity|7.1 7.68|0.85 0.35 0.82|0
      `),
      ceiling_features: [{ id: 'ceil_living_main_cove', room_id: 'room_living_dining' }],
      smart_devices_observed: [{ id: 'dev_porch_panel_light', label: '人体感应平板灯' }],
    }

    const shell = parseAndAlignTwin3dVisionResult(JSON.stringify(realGeminiOutput), {
      imageUrl: '/demo-plans/gy-1f-light.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: [],
    })

    expect(hasForbiddenShellCommerceData(shell)).toBe(false)
    expect(normalizeTwin3dShell(shell, { redactForShare: false })).not.toBeNull()
    expect(shell.walls).toHaveLength(15)
    expect(shell.walls[0]).toMatchObject({
      id: 'wall_ext_north',
      start: [0, 140],
      end: [10500, 140],
      thickness: 240,
      height: 2800,
    })
    expect(shell.backdrop2d?.wallBoundsMm).toEqual({ minX: 0, maxX: 12400, minY: 0, maxY: 7980 })

    expect(shell.openings).toHaveLength(11)
    expect(shell.openings.find((o) => o.id === 'win_north_west')).toEqual({
      id: 'win_north_west',
      wallId: 'wall_ext_north',
      type: 'standard_window',
      offsetAlongWall: 3770,
      width: 3540,
      height: 2050,
      sillHeight: 450,
    })
    expect(shell.openings.find((o) => o.id === 'door_corridor_west')).toMatchObject({
      wallId: 'wall_int_living_south_west',
      type: 'interior_door',
      offsetAlongWall: 1770,
      width: 820,
    })

    expect(shell.rooms).toHaveLength(8)
    expect(shell.rooms?.find((r) => r.id === 'room_living_dining')).toMatchObject({
      type: 'living_dining',
      ceilingHeight: 2800,
    })
    expect(shell.rooms?.find((r) => r.id === 'room_entry_porch')?.type).toBe('porch')

    expect(shell.furniture?.map((f) => f.assetId)).toEqual([
      'sideboard',
      'tv_wall',
      'entry_cabinet',
      'bathroom_vanity',
      'bed_single',
      'nightstand',
      'mirror_cabinet',
    ])
    expect(shell.furniture?.[1]).toEqual({
      id: 'furn_tv_wall_cabinet',
      assetId: 'tv_wall',
      label: '电视背景墙及组合柜',
      roomId: 'room_living_dining',
      placement: { mode: 'world', position: [8100, 4520], rotationDeg: 0 },
      size: { width: 3800, depth: 450, height: 2400 },
    })

    const realPayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'p-gemini',
        name: '线上实测样本',
        pointMap: makeRealFloorplanScene(),
        twin3d: shell,
      },
      products: [],
    })
    expect(realPayload).not.toBeNull()
    const realCompiled = compileTransportedProject(realPayload)
    expect(realCompiled.plan.walls).toHaveLength(15)
    expect(realCompiled.plan.openings).toHaveLength(11)
    expect(realCompiled.plan.rooms).toHaveLength(8)
    expect(realCompiled.plan.items.filter((i) => !i.params?.eeveePointId)).toHaveLength(7)

    const cmShell = parseAndAlignTwin3dVisionResult(
      JSON.stringify({
        metadata: { unit: 'cm' },
        walls: [
          wallSpec('w1', 0, 0, 600, 0, 'exterior', 24, 280),
          ...rectWalls(600, 400, { prefix: 'w' }).slice(1),
        ],
        openings: [{ id: 'd1', wall_id: 'w3', type: 'door', start: [200, 400], end: [300, 400] }],
        rooms: [rectRoomSpec('r1', '客厅', 'living', 20, 20, 580, 380, { ceiling_height: 280 })],
      }),
      { imageUrl: '/demo-plans/gy-1f-light.png', sourceWidth: 2400, sourceHeight: 1600, areas: [] },
    )
    expect(cmShell.walls[0]).toMatchObject({
      start: [0, 0],
      end: [6000, 0],
      thickness: 240,
      height: 2800,
    })
    expect(cmShell.openings[0]).toMatchObject({
      wallId: 'w3',
      type: 'interior_door',
      offsetAlongWall: 3500,
      width: 1000,
    })
  })

  it('extractTwin3dShellFromFloorplan 使用 270s 超时、成功记录结构化耗时日志、过半耗时不盲目重试且失败脱敏', async () => {
    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    callVisionMock.mockReset()
    const badJsonText = '{"walls":[{"id":"only_one","start":[0,0],"end":[1,0]}]}'
    callVisionMock.mockResolvedValueOnce({
      text: badJsonText,
      usage: null,
      model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
      durationMs: 12_345,
    })

    await expect(extractBase(inspected.sheet!, { areas: inspected.areas })).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining('30 积分已全额退还'),
    })

    expect(callVisionMock).toHaveBeenCalledWith(
      expect.objectContaining({ timeoutMs: TWIN3D_VISION_TIMEOUT_MS, maxTokens: 32_768 }),
    )
    expect(warnSpy).toHaveBeenCalledWith(
      '[twin3d-vision] parse failed',
      expect.objectContaining({
        modelId: 'gemini-4-neon',
        durationMs: 12_345,
        reason: expect.stringContaining('30 积分已全额退还'),
        responseChars: badJsonText.length,
        topLevelKeys: ['walls'],
      }),
    )
    expect(warnSpy.mock.calls[0]?.[1]).not.toHaveProperty('preview')

    // 无法解析成 JSON 时 topLevelKeys 应安全回退为空数组且无任何原始内容输出
    warnSpy.mockClear()
    const plainText = 'non-json sensitive customer text'
    callVisionMock.mockResolvedValueOnce({
      text: plainText,
      usage: null,
      model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
      durationMs: 4321,
    })

    await expect(extractBase(inspected.sheet!, { areas: inspected.areas })).rejects.toMatchObject({
      status: 502,
    })

    expect(warnSpy).toHaveBeenCalledWith(
      '[twin3d-vision] parse failed',
      expect.objectContaining({
        modelId: 'gemini-4-neon',
        durationMs: 4321,
        responseChars: plainText.length,
        topLevelKeys: [],
      }),
    )
    expect(warnSpy.mock.calls[0]?.[1]).not.toHaveProperty('preview')

    // 识图成功时通过 console.info('[twin3d-vision] ok', ...) 输出耗时与几何计数（零隐私/图片/密钥）
    callVisionMock.mockReset()
    infoSpy.mockClear()
    const validVisionText = makeSimpleRectVisionJson({
      furniture: [worldFurnSpec('F1', 'sofa_3seat', 3000, 2400, { roomId: 'R1', rotationDeg: 0 })],
    })
    callVisionMock.mockResolvedValueOnce({
      text: validVisionText,
      usage: null,
      model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
      durationMs: 188_400,
    })

    const okResult = await extractBase(inspected.sheet!)
    expect(okResult.durationMs).toBe(188_400)
    expect(okResult.usedFallback).toBe(false)
    expect(okResult.attempts).toEqual([{ modelId: 'gemini-4-neon', durationMs: 188_400, ok: true }])
    expect(infoSpy).toHaveBeenCalledWith('[twin3d-vision] ok', {
      modelId: 'gemini-4-neon',
      durationMs: 188_400,
      usedFallback: false,
      attempts: [{ modelId: 'gemini-4-neon', durationMs: 188_400, ok: true }],
      walls: 4,
      openings: 1,
      rooms: 1,
      furniture: 1,
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    const loggedObj = infoSpy.mock.calls[0]?.[1] as Record<string, unknown>
    expect(Object.keys(loggedObj).sort()).toEqual([
      'attempts',
      'durationMs',
      'furniture',
      'modelId',
      'openings',
      'rooms',
      'sourceHeight',
      'sourceWidth',
      'usedFallback',
      'walls',
    ])

    // 多候选时：主模型仅分配 170s 硬超时预算；快速失败（如 502 耗时 2s）切入候选 1 并给足全部剩余 318s；剩余不足 20s 时安全放弃回退
    const twoModels = [
      { id: 'model-primary', name: 'Primary', enabled: true },
      { id: 'model-backup', name: 'Backup', enabled: true },
    ] as never[]

    callVisionMock.mockReset()
    let fakeNow = 1_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    callVisionMock
      .mockImplementationOnce(async () => {
        fakeNow += 2_000
        return null
      })
      .mockResolvedValueOnce({
        text: validVisionText,
        usage: null,
        model: { id: 'model-backup', name: 'Backup', enabled: true },
        durationMs: 15_000,
      })
    const fallbackRes = await extractBase(inspected.sheet!, { models: twoModels })
    expect(fallbackRes.modelId).toBe('model-backup')
    expect(fallbackRes.usedFallback).toBe(true)
    expect(fallbackRes.attempts).toEqual([
      { modelId: 'model-primary', durationMs: 2_000, ok: false },
      { modelId: 'model-backup', durationMs: 15_000, ok: true },
    ])
    expect(callVisionMock).toHaveBeenCalledTimes(2)
    expect(callVisionMock.mock.calls[0]?.[0]).toMatchObject({
      timeoutMs: TWIN3D_VISION_PRIMARY_TIMEOUT_MS,
      maxTokens: 32_768,
      maxAttempts: 1,
    })
    expect(callVisionMock.mock.calls[1]?.[0]).toMatchObject({ timeoutMs: 318_000, maxAttempts: 1 })

    // 若总剩余预算已低于 20s（如已耗时 305s），跳过候选 1 直接返回 502 VISION_FAILED
    callVisionMock.mockReset()
    callVisionMock.mockImplementationOnce(async () => {
      fakeNow += 305_000
      return null
    })
    await expect(extractBase(inspected.sheet!, { models: twoModels })).rejects.toMatchObject({
      status: 502,
      code: 'VISION_FAILED',
    })
    expect(callVisionMock).toHaveBeenCalledTimes(1)

    nowSpy.mockRestore()
    infoSpy.mockRestore()
    warnSpy.mockRestore()
  })

  it('Issue #669 / #691 / #754: 主模型挂起满 100s 时由独立 attemptAbortCtrl 硬切棒到 gpt-6.3-astra 并给足约 220s 剩余预算', async () => {
    expect(TWIN3D_VISION_TIMEOUT_MS).toBe(320_000)
    expect(TWIN3D_VISION_PRIMARY_TIMEOUT_MS).toBe(100_000)
    expect(TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS).toBe(20_000)

    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const validVisionText = VALID_EMPTY_FURN_JSON
    const twoCandidates = TWO_CANDIDATES

    vi.useFakeTimers()
    try {
      callVisionMock.mockReset()
      let primarySignal: AbortSignal | undefined
      let backupSignal: AbortSignal | undefined
      callVisionMock
        .mockImplementationOnce(
          (args: { signal?: AbortSignal }) =>
            new Promise((resolve) => {
              primarySignal = args.signal
              args.signal?.addEventListener('abort', () => resolve(null), { once: true })
            }),
        )
        .mockImplementationOnce(async (args: { signal?: AbortSignal }) => {
          backupSignal = args.signal
          return {
            text: validVisionText,
            usage: null,
            model: { id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra', enabled: true },
            durationMs: 6_200,
          }
        })

      const task = extractBase(inspected.sheet!, { models: twoCandidates })

      await vi.advanceTimersByTimeAsync(99_999)
      expect(callVisionMock).toHaveBeenCalledTimes(1)
      expect(primarySignal?.aborted).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      const res = await task

      expect(primarySignal?.aborted).toBe(true)
      expect(backupSignal?.aborted).toBe(false)
      expect(callVisionMock).toHaveBeenCalledTimes(2)
      expect(callVisionMock.mock.calls[0]?.[0]).toMatchObject({
        models: [twoCandidates[0]],
        timeoutMs: 100_000,
        maxTokens: 32_768,
        maxAttempts: 1,
      })
      expect(callVisionMock.mock.calls[1]?.[0]).toMatchObject({
        models: [twoCandidates[1]],
        timeoutMs: 220_000,
        maxTokens: 32_768,
        maxAttempts: 1,
      })
      expect(res.modelId).toBe('gpt-6.3-astra')
      expect(res.usedFallback).toBe(true)
      expect(res.attempts).toEqual([
        { modelId: 'gemini-4-neon', durationMs: 100_000, ok: false },
        { modelId: 'gpt-6.3-astra', durationMs: 6_200, ok: true },
      ])
      expect(res.shell.walls).toHaveLength(4)
      expect(res.shell.rooms).toHaveLength(1)

      expect(warnSpy).toHaveBeenCalledWith('[twin3d-vision] candidate failed', {
        attempt: 1,
        totalCandidates: 2,
        modelId: 'gemini-4-neon',
        durationMs: 100_000,
        primaryTimedOut: true,
        willFallback: true,
      })
      expect(infoSpy).toHaveBeenCalledWith('[twin3d-vision] fallback switch', {
        fromModelId: 'gemini-4-neon',
        toModelId: 'gpt-6.3-astra',
        attempt: 2,
        remainingMs: 220_000,
        usedFallback: true,
      })
      expect(infoSpy).toHaveBeenCalledWith(
        '[twin3d-vision] ok',
        expect.objectContaining({
          modelId: 'gpt-6.3-astra',
          durationMs: 6_200,
          usedFallback: true,
          attempts: [
            { modelId: 'gemini-4-neon', durationMs: 100_000, ok: false },
            { modelId: 'gpt-6.3-astra', durationMs: 6_200, ok: true },
          ],
        }),
      )
      // 严禁在结构化日志中输出图片 base64 或密钥字段
      const allLogged = JSON.stringify([...warnSpy.mock.calls, ...infoSpy.mock.calls])
      expect(allLogged).not.toContain('data:image')
      expect(allLogged).not.toContain('apiKey')

      // 单候选时仍享受完整 320s 预算，170s 不会提前中断
      callVisionMock.mockReset()
      let singleSignal: AbortSignal | undefined
      callVisionMock.mockImplementationOnce(
        (args: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            singleSignal = args.signal
            setTimeout(
              () =>
                resolve({
                  text: validVisionText,
                  usage: null,
                  model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
                  durationMs: 210_000,
                }),
              210_000,
            )
          }),
      )
      const singleTask = extractBase(inspected.sheet!, { models: [twoCandidates[0]] })
      await vi.advanceTimersByTimeAsync(170_000)
      expect(singleSignal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(40_000)
      const singleRes = await singleTask
      expect(singleRes.modelId).toBe('gemini-4-neon')
      expect(singleRes.usedFallback).toBe(false)
      expect(singleRes.attempts).toEqual([
        { modelId: 'gemini-4-neon', durationMs: 210_000, ok: true },
      ])
      expect(callVisionMock.mock.calls[0]?.[0]).toMatchObject({ timeoutMs: 320_000 })
    } finally {
      vi.useRealTimers()
      infoSpy.mockRestore()
      warnSpy.mockRestore()
    }
  })

  it('Issue #691 P0: 主模型返回无法解析的残缺文本时立刻自动切换备选 gpt-6.3-astra 并在 attempts 中记录 parseError', async () => {
    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const validVisionText = VALID_EMPTY_FURN_JSON
    const twoCandidates = TWO_CANDIDATES

    let fakeNow = 2_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    try {
      // 场景 A：主模型 94.2s 返回无法解析的坏文本，剩余 225.8s 充足 -> 自动切备 gpt-6.3-astra 成功
      callVisionMock.mockReset()
      callVisionMock
        .mockImplementationOnce(async () => {
          fakeNow += 94_200
          return {
            text: '{broken unparseable output without valid walls',
            usage: null,
            model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
            durationMs: 94_200,
          }
        })
        .mockResolvedValueOnce({
          text: validVisionText,
          usage: null,
          model: { id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra', enabled: true },
          durationMs: 18_500,
        })

      const res = await extractBase(inspected.sheet!, { models: twoCandidates })

      expect(res.modelId).toBe('gpt-6.3-astra')
      expect(res.usedFallback).toBe(true)
      expect(res.attempts).toEqual([
        {
          modelId: 'gemini-4-neon',
          durationMs: 94_200,
          ok: false,
          parseError: expect.stringContaining('格式无效'),
        },
        { modelId: 'gpt-6.3-astra', durationMs: 18_500, ok: true },
      ])
      expect(callVisionMock).toHaveBeenCalledTimes(2)
      expect(callVisionMock.mock.calls[1]?.[0]).toMatchObject({ timeoutMs: 225_800 })
      expect(warnSpy).toHaveBeenCalledWith(
        '[twin3d-vision] parse failed',
        expect.objectContaining({
          modelId: 'gemini-4-neon',
          willFallback: true,
        }),
      )

      // 场景 B：主模型尾部轻度截断（已输出全部墙体/房间，仅在末件家具字符串截断）-> extractJson 安全闭合直接一次成功
      callVisionMock.mockReset()
      const truncatedButRecoverable =
        validVisionText.slice(0, -3) + '[{"id":"F_CUT","assetId":"sofa_3se'
      callVisionMock.mockResolvedValueOnce({
        text: truncatedButRecoverable,
        usage: null,
        model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
        durationMs: 94_200,
      })

      const repairedRes = await extractBase(inspected.sheet!, { models: twoCandidates })
      expect(repairedRes.modelId).toBe('gemini-4-neon')
      expect(repairedRes.usedFallback).toBe(false)
      expect(repairedRes.shell.walls).toHaveLength(4)
      expect(repairedRes.shell.rooms).toHaveLength(1)
      expect(callVisionMock).toHaveBeenCalledTimes(1)

      // 场景 C：主模型解析失败且剩余总预算 < 20s -> 不再切备直接抛出 502 解析错误
      callVisionMock.mockReset()
      callVisionMock.mockImplementationOnce(async () => {
        fakeNow += 305_000
        return {
          text: '{broken unparseable',
          usage: null,
          model: { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
          durationMs: 305_000,
        }
      })
      await expect(extractBase(inspected.sheet!, { models: twoCandidates })).rejects.toMatchObject({
        status: 502,
      })
      expect(callVisionMock).toHaveBeenCalledTimes(1)
    } finally {
      nowSpy.mockRestore()
      infoSpy.mockRestore()
      warnSpy.mockRestore()
    }
  })

  it('Issue #669: 真实定时器短超时注入验证主备硬切棒与定时器清理', async () => {
    const inspected = inspectProjectFloorplan(makeRealFloorplanScene())
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const validVisionText = VALID_EMPTY_FURN_JSON
    callVisionMock.mockReset()
    callVisionMock
      .mockImplementationOnce(
        (args: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            args.signal?.addEventListener('abort', () => resolve(null), { once: true })
          }),
      )
      .mockResolvedValueOnce({
        text: validVisionText,
        usage: null,
        model: { id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra', enabled: true },
        durationMs: 12,
      })
    try {
      const res = await extractBase(inspected.sheet!, {
        models: TWO_CANDIDATES,
        timeoutMs: 500,
        primaryTimeoutMs: 30,
        minFallbackBudgetMs: 20,
      })
      expect(res.modelId).toBe('gpt-6.3-astra')
      expect(res.usedFallback).toBe(true)
      expect(res.attempts).toHaveLength(2)
      expect(res.attempts[0]).toMatchObject({ modelId: 'gemini-4-neon', ok: false })
      expect(res.attempts[0]!.durationMs).toBeGreaterThanOrEqual(20)
      expect(res.attempts[1]).toEqual({ modelId: 'gpt-6.3-astra', durationMs: 12, ok: true })
      expect(callVisionMock).toHaveBeenCalledTimes(2)
    } finally {
      infoSpy.mockRestore()
      warnSpy.mockRestore()
    }
  })

  it('固化 3 份线上真实 gemini-4-neon 响应夹具（有/无 2D areas 均零丢失通过解析、校验与 3D 编译）', () => {
    const toAreas = (
      specs: Array<{
        id: string
        name: string
        areaType: string
        x: number
        y: number
        w: number
        h: number
      }>,
    ): InspectedSheetArea[] =>
      specs.map((a) => ({
        id: a.id,
        name: a.name,
        areaType: a.areaType,
        rx0: a.x / 100,
        ry0: a.y / 100,
        rx1: (a.x + a.w) / 100,
        ry1: (a.y + a.h) / 100,
      }))

    const cases = [
      {
        fixture: respPlan1,
        imageUrl: '/demo-plans/plan1-3br.png',
        areas: toAreas([
          { id: 'area-living', name: '客厅', areaType: 'living', x: 35, y: 55, w: 30, h: 30 },
          { id: 'area-master', name: '主卧', areaType: 'bedroom', x: 65, y: 55, w: 28, h: 30 },
          { id: 'area-kitchen', name: '厨房', areaType: 'kitchen', x: 10, y: 15, w: 22, h: 25 },
          { id: 'area-bath', name: '卫生间', areaType: 'bathroom', x: 40, y: 15, w: 18, h: 22 },
        ]),
        expected: { walls: 24, openings: 17, rooms: 10, furniture: 49 },
      },
      {
        fixture: respPlan2,
        imageUrl: '/demo-plans/gy-1f-light.png',
        areas: toAreas([
          { id: 'area-1f-living', name: '客厅', areaType: 'living', x: 45, y: 55, w: 30, h: 28 },
          { id: 'area-1f-dining', name: '餐厅', areaType: 'dining', x: 45, y: 25, w: 25, h: 22 },
          { id: 'area-1f-kitchen', name: '厨房', areaType: 'kitchen', x: 18, y: 22, w: 22, h: 22 },
          { id: 'area-1f-elder', name: '长辈房', areaType: 'bedroom', x: 15, y: 55, w: 24, h: 26 },
        ]),
        expected: { walls: 16, openings: 13, rooms: 8, furniture: 26 },
      },
      {
        fixture: respPlan3,
        imageUrl: '/demo-plans/gy-2f-light.png',
        areas: toAreas([
          { id: 'area-2f-master', name: '主卧', areaType: 'bedroom', x: 55, y: 55, w: 32, h: 32 },
          { id: 'area-2f-study', name: '书房', areaType: 'study', x: 55, y: 18, w: 26, h: 26 },
          { id: 'area-2f-bed2', name: '次卧', areaType: 'bedroom', x: 18, y: 18, w: 28, h: 28 },
          { id: 'area-2f-bath', name: '主卫', areaType: 'bathroom', x: 25, y: 55, w: 20, h: 22 },
        ]),
        expected: { walls: 25, openings: 15, rooms: 10, furniture: 20 },
      },
    ]

    for (const c of cases) {
      for (const areaSet of [c.areas, [] as InspectedSheetArea[]]) {
        const shell = parseAndAlignTwin3dVisionResult(c.fixture.text, {
          imageUrl: c.imageUrl,
          sourceWidth: c.fixture.sourceWidth,
          sourceHeight: c.fixture.sourceHeight,
          areas: areaSet,
        })
        expect(hasForbiddenShellCommerceData(shell)).toBe(false)
        expect(normalizeTwin3dShell(shell, { redactForShare: false })).not.toBeNull()
        expect(shell.walls).toHaveLength(c.expected.walls)
        expect(shell.openings).toHaveLength(c.expected.openings)
        expect(shell.rooms).toHaveLength(c.expected.rooms)
        // Issue #615：粗画偏移 2D 框绝不覆写 3D 真实房间轮廓，因此有/无 2D areas 产出完全一致的房间几何与家具数量
        if (c.fixture.id === 'plan3-gy2f') {
          expect(shell.rooms?.find((r) => r.id === 'area-2f-bath')?.polygon).toEqual([
            [6390, 6460],
            [8090, 6460],
            [8090, 8360],
            [6390, 8360],
          ])
        }
        const furnitureCount = c.expected.furniture
        expect(shell.furniture ?? []).toHaveLength(furnitureCount)

        const scene = makeRealFloorplanScene()
        const payload = buildEeveeProjectTwinPayload({
          project: {
            id: `fixture-${c.fixture.id}`,
            name: c.fixture.id,
            pointMap: scene,
            twin3d: shell,
          },
          products: [],
        })
        expect(payload).not.toBeNull()
        const compiled = compileTransportedProject(payload)
        expect(compiled.plan.walls).toHaveLength(c.expected.walls)
        expect(compiled.plan.openings).toHaveLength(c.expected.openings)
        expect(compiled.plan.rooms).toHaveLength(c.expected.rooms)
        expect(compiled.plan.items.filter((i) => !i.params?.eeveePointId)).toHaveLength(
          furnitureCount,
        )
      }
    }
  })

  it('扩展后的白模资产白名单、中英文关键词映射及竖屏/庭院半墙 outer_bounds_norm 容错全部生效', () => {
    const new16Ids = [
      'staircase_straight',
      'staircase_u_shape',
      'pergola_slatted',
      'courtyard_tree',
      'outdoor_table_round',
      'patio_lounge_chair',
      'car_sedan',
      'kitchen_island',
      'bar_stool',
      'bathtub',
      'double_vanity',
      'dining_table_round',
      'floor_lamp',
      'tea_table',
      'shoe_bench',
      'dressing_table',
    ] as const

    expect(SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS).toHaveLength(87)
    expect(new Set(SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS).size).toBe(87)
    for (const id of [...new16Ids, 'bed_master_king', 'bed_guest_minimal']) {
      expect(SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS).toContain(id)
      expect(resolveTwin3dFurnitureAssetId({ assetId: id })).toBe(id)
    }

    // 4 款床型别名精确路由（支持 assetId / category / 中英文 label）
    for (const alias of ['king_bed', 'master_bed']) {
      expect(resolveTwin3dFurnitureAssetId({ assetId: alias }), alias).toBe('bed_master_king')
      expect(resolveTwin3dFurnitureAssetId({ category: alias }), alias).toBe('bed_master_king')
    }
    for (const alias of ['guest_bed', 'platform_bed']) {
      expect(resolveTwin3dFurnitureAssetId({ assetId: alias }), alias).toBe('bed_guest_minimal')
      expect(resolveTwin3dFurnitureAssetId({ category: alias }), alias).toBe('bed_guest_minimal')
    }
    for (const alias of ['single_bed', 'kids_bed']) {
      expect(resolveTwin3dFurnitureAssetId({ assetId: alias }), alias).toBe('bed_single')
      expect(resolveTwin3dFurnitureAssetId({ category: alias }), alias).toBe('bed_single')
    }

    // 中英文关键词精确区分与无歧义路由
    const keywordCases: ReadonlyArray<readonly [string, string]> = [
      ['直跑楼梯', 'staircase_straight'],
      ['U型双跑楼梯', 'staircase_u_shape'],
      ['u-shaped staircase', 'staircase_u_shape'],
      ['庭院廊架', 'pergola_slatted'],
      ['slatted pergola', 'pergola_slatted'],
      ['庭院景观树', 'courtyard_tree'],
      ['courtyard tree', 'courtyard_tree'],
      ['户外圆桌', 'outdoor_table_round'],
      ['patio round table', 'outdoor_table_round'],
      ['户外休闲躺椅', 'patio_lounge_chair'],
      ['sun lounger', 'patio_lounge_chair'],
      ['车库轿车', 'car_sedan'],
      ['sedan', 'car_sedan'],
      ['厨房中岛', 'kitchen_island'],
      ['吧台', 'kitchen_island'],
      ['岛台餐桌', 'island_dining_combo'],
      ['高脚吧台椅', 'bar_stool'],
      ['bar stool', 'bar_stool'],
      ['独立浴缸', 'bathtub'],
      ['bathtub', 'bathtub'],
      ['双盆浴室柜', 'double_vanity'],
      ['double vanity', 'double_vanity'],
      ['圆形餐桌', 'dining_table_round'],
      ['标准餐桌', 'dining_table'],
      ['客厅落地灯', 'floor_lamp'],
      ['floor lamp', 'floor_lamp'],
      ['功夫茶台', 'tea_table'],
      ['tea table', 'tea_table'],
      ['长方形茶几', 'coffee_table_rect'],
      ['入户换鞋凳', 'shoe_bench'],
      ['玄关鞋柜', 'entry_cabinet'],
      ['卧室梳妆台', 'dressing_table'],
      ['dressing table', 'dressing_table'],
      ['king_bed', 'bed_master_king'],
      ['master_bed', 'bed_master_king'],
      ['主卧大床', 'bed_master_king'],
      ['guest_bed', 'bed_guest_minimal'],
      ['platform_bed', 'bed_guest_minimal'],
      ['次卧床', 'bed_guest_minimal'],
      ['客房床', 'bed_guest_minimal'],
      ['single_bed', 'bed_single'],
      ['kids_bed', 'bed_single'],
      ['单人床', 'bed_single'],
      ['双人床', 'bed_double'],
    ]
    for (const [label, expectedId] of keywordCases) {
      expect(resolveTwin3dFurnitureAssetId({ label }), label).toBe(expectedId)
    }
    expect(resolveTwin3dFurnitureAssetId({ assetId: 'flying_car_3000' })).toBeNull()
    expect(resolveTwin3dFurnitureAssetId({ label: 'scarf' })).toBeNull()

    // Prompt 含全量 58 资产 + 竖长画幅 outerBoundsNorm + half 矮墙与内部隔墙指导
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sheet-villa',
        name: '一层庭院别墅',
        imageUrl: '/demo-plans/villa.png',
        fileId: 'f-villa',
        mediaId: 'm-villa',
        mmPerUnit: null,
      }),
      areas: [],
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    for (const id of [
      ...new16Ids,
      'bed_master_king',
      'bed_guest_minimal',
      'bed_double',
      'bed_single',
    ]) {
      expect(prompt).toContain(id)
    }
    expect(prompt).toContain('55 件精致 GLB 资产')
    expect(prompt).toContain('52 件独立收集精模')
    expect(prompt).toContain('type="half"')
    expect(prompt).toContain('outerBoundsNorm')
    expect(prompt).toContain(
      '"outerBoundsNorm":{"west":0.24,"east":0.78,"north":0.11,"south":0.86}',
    )
    expect(prompt).not.toContain('"west":0.06')

    // 竖长狭长户型嵌入 2400x1600 横图 + snake_case outer_bounds_norm + half 矮围墙 (220mm) + 16 资产全量编译
    const villaRaw = JSON.stringify({
      outer_bounds_norm: { west: 0.34, east: 0.44, north: 0.05, south: 0.95 },
      walls: wallRows(`
        W_YARD 0 0 8200 0 half 200 220
        W_EXT_E 8200 0 8200 17500 exterior 240 2800
        W_EXT_S 8200 17500 0 17500 exterior 240 2800
        W_EXT_W 0 17500 0 0 exterior 240 2800
        W_BATH 4600 8000 8200 8000 partition 120 2800
      `),
      openings: [openingSpec('D_GARAGE', 'W_EXT_S', 'sliding_door', 3000, 2600)],
      rooms: rectRoomRows(`
        R_YARD|南庭院|balcony|0 0 8200 6000
        R_MAIN|餐厨客厅与车库|living|0 6000 8200 17500
      `),
      furniture: new16Ids.map((assetId, idx) =>
        worldFurnSpec(
          `F_${idx + 1}`,
          assetId,
          1200 + (idx % 3) * 2400,
          1600 + Math.floor(idx / 3) * 2600,
          { label: assetId, roomId: idx < 5 ? 'R_YARD' : 'R_MAIN', rotationDeg: 0 },
        ),
      ),
    })

    const shell = parseAndAlignTwin3dVisionResult(villaRaw, {
      imageUrl: '/demo-plans/villa.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: [],
    })
    expect(shell.backdrop2d?.wallBoundsPx).toEqual({
      west: Math.round(0.34 * 2400),
      east: Math.round(0.44 * 2400),
      north: Math.round(0.05 * 1600),
      south: Math.round(0.95 * 1600),
    })
    const halfWall = shell.walls.find((w) => w.id === 'W_YARD')
    expect(halfWall?.type).toBe('half')
    expect(halfWall?.height).toBe(220)
    expect(shell.furniture?.map((f) => f.assetId)).toEqual([...new16Ids])
    expect(hasForbiddenShellCommerceData(shell)).toBe(false)
    expect(normalizeTwin3dShell(shell, { redactForShare: false })).not.toBeNull()

    const compiled = compileTransportedProject(
      buildEeveeProjectTwinPayload({
        project: {
          id: 'proj-villa-16',
          name: 'Villa 16 Assets',
          pointMap: makeRealFloorplanScene(),
          twin3d: shell,
        },
        products: [],
      })!,
    )
    expect(compiled.plan.items.filter((i) => !i.params?.eeveePointId)).toHaveLength(16)
  })

  it('多卧室与功能区缺省摆件严格按房型差异化分配 4 款收集床型并优先选用收集精模 (#440)', () => {
    const rooms = rectRoomRows(`
      r_master|主卧套房|master_bedroom|0 0 4200 4500
      r_bed1|南次卧|bedroom|4400 0 8200 3800
      r_bed2|北次卧|bedroom|8400 0 12200 3800
      r_small|小次卧|bedroom|0 4700 3000 7700
      r_narrow|狭长卧|bedroom|3200 4700 5600 9200
      r_study_bed|多功能书房兼卧|study|5800 4700 9200 8200
      r_study|独立书房|study|9400 4700 13200 8200
      r_dining|餐厅|dining|0 9400 4600 13400
      r_entry|入户玄关|entry|4800 9400 8200 12400
    `)

    expect(selectBedroomBedAsset(rooms[0]!, 0)).toBe('bed_master_king')
    expect(selectBedroomBedAsset(rooms[1]!, 0)).toBe('bed_double')
    expect(selectBedroomBedAsset(rooms[2]!, 1)).toBe('bed_guest_minimal')
    expect(selectBedroomBedAsset(rooms[3]!, 2)).toBe('bed_single')
    expect(selectBedroomBedAsset(rooms[4]!, 2)).toBe('bed_single')

    const placed = furnishEmptyTwin3dRooms(rooms, [], [], [])
    const assetsIn = (roomId: string) =>
      placed.filter((item) => item.roomId === roomId).map((item) => item.assetId)

    expect(assetsIn('r_master')).toEqual(['bed_master_king', 'nightstand'])
    expect(assetsIn('r_bed1')).toEqual(['bed_double', 'nightstand'])
    expect(assetsIn('r_bed2')).toEqual(['bed_guest_minimal', 'nightstand'])
    expect(assetsIn('r_small')).toEqual(['bed_single', 'nightstand'])
    expect(assetsIn('r_narrow')).toEqual(['bed_single', 'nightstand'])
    expect(assetsIn('r_study_bed')).toEqual(['bed_single', 'desk_study'])
    expect(assetsIn('r_study')).toEqual(['desk_study', 'office_chair', 'bookshelf'])
    expect(assetsIn('r_dining')).toEqual(['dining_table', 'dining_chair'])
    expect(assetsIn('r_entry')).toEqual(['entry_cabinet', 'shoe_bench'])

    // 非厨房房间缺省自动摆件 100% 来自 52 件收集 GLB 清单
    const glbSet = new Set<string>(TWIN3D_GLB_FURNISHING_IDS)
    for (const item of placed) {
      expect(glbSet.has(item.assetId), `${item.roomId}:${item.assetId}`).toBe(true)
    }
  })

  it('Issue #584：落地玻璃推拉门强映射 sliding_door、新增 pantry_shelving / entry_steps 识别与外缘杂块过滤', () => {
    // 1. 提示词必须显式包含落地玻璃推拉门、pantry_shelving、entry_steps、ev_charger_wallbox 与 garage_door 约束
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sh-villa',
        name: '西班牙独栋一层',
        imageUrl: '/api/media/file/villa-std.png',
        fileId: 'f1',
        mediaId: 'm1',
        width: 1600,
        height: 1100,
        mmPerUnit: 12,
        sourceWidth: 1600,
        sourceHeight: 1100,
      }),
      areas: [],
      sourceWidth: 1600,
      sourceHeight: 1100,
    })
    expect(prompt).toContain('sliding_door')
    expect(prompt).toContain('pantry_shelving')
    expect(prompt).toContain('entry_steps')
    expect(prompt).toContain('ev_charger_wallbox')
    expect(prompt).toContain('garage_door')

    // 2. 资产词表精准解析 pantry_shelving / entry_steps，排除 ev_charger_wallbox / cargador
    expect(resolveTwin3dFurnitureAssetId({ assetId: 'pantry_shelving' })).toBe('pantry_shelving')
    expect(resolveTwin3dFurnitureAssetId({ label: '储藏间置物架' })).toBe('pantry_shelving')
    expect(resolveTwin3dFurnitureAssetId({ label: 'Despensa 家政高柜' })).toBe('pantry_shelving')
    expect(resolveTwin3dFurnitureAssetId({ label: 'Lavadero 置物架' })).toBe('pantry_shelving')
    expect(resolveTwin3dFurnitureAssetId({ assetId: 'entry_steps' })).toBe('entry_steps')
    expect(resolveTwin3dFurnitureAssetId({ label: '玄关外踏步' })).toBe('entry_steps')
    expect(resolveTwin3dFurnitureAssetId({ label: '室外入户台阶' })).toBe('entry_steps')
    expect(resolveTwin3dFurnitureAssetId({ label: 'Porch Steps' })).toBe('entry_steps')
    expect(resolveTwin3dFurnitureAssetId({ label: 'EV Charger Wallbox' })).toBeNull()
    expect(resolveTwin3dFurnitureAssetId({ label: 'Cargador 充电桩' })).toBeNull()

    // 3. 完整解析与后处理：
    //    - 客厅朝向露台被错标为 hinged / interior_door 的大跨度落地门自动强制纠正为 sliding_door
    //    - 主卧朝向室外外墙 2400mm 落地玻璃移门被错标为 hinged 自动纠正为 sliding_door
    //    - 普通次卧室内 850mm 平开门保持 interior_door 不误改
    //    - 车库外墙 5200mm 宽门洞（即使被错标为 interior_door）自动纠正为 garage_door
    //    - 图例外缘杂块房间（INSTALACIONES ELECTRICAS）与远离户型的浮空杂块家具被滤除
    //    - 储藏间（Despensa）无家具时兜底摆放 pantry_shelving；室外玄关 entry_steps 保留不误删
    const villaVisionOutput = JSON.stringify({
      outerBoundsNorm: { west: 0.1, east: 0.9, north: 0.1, south: 0.9 },
      walls: wallRows(`
        w_north 0 0 12000 0 exterior 240
        w_east 12000 0 12000 8000 exterior 240
        w_south_living 0 5000 6000 5000 exterior 240
        w_south_terrace 0 8000 6000 8000 half 200 1000
        w_terrace_west 0 5000 0 8000 half 200 1000
        w_west 0 0 0 5000 exterior 240
        w_living_master 6000 0 6000 5000 interior 200
        w_south_master 6000 5000 9000 5000 exterior 240
        w_master_garage 9000 0 9000 8000 interior 200
        w_garage_south 9000 8000 12000 8000 exterior 240
        w_pantry_south 6000 8000 9000 8000 exterior 240
      `),
      openings: openingRows(`
        op_living_patio w_south_living hinged 2200 2400
        op_master_patio w_north interior_door 7500 2200
        op_bed_normal w_living_master interior_door 2500 850
        op_garage_wide w_garage_south interior_door 1500 2800
      `),
      rooms: rectRoomRows(`
        r_living|客厅|living|200 200 5800 4800
        r_terrace|南露台|terrace|200 5200 5800 7800
        r_master|主卧|master_bedroom|6200 200 8800 4800
        r_pantry|Despensa 储藏间|utility|6200 5200 8800 7800
        r_garage|PARQUEO 车库|garage|9200 200 11800 7800
        r_legend|INSTALACIONES ELECTRICAS 图例|utility|12500 6000 15000 8000
      `),
      furniture: worldFurnRows(`
        f_steps|entry_steps||室外入户台阶|3000 -500|180|1800 900
        f_ev_wrong|ev_charger_wallbox|r_garage|充电桩|9400 3000|90
        f_outer_clutter|sideboard||图例杂块误识别柜|14800 7000|0|1200 450
      `),
    })

    const shell = parseAndAlignTwin3dVisionResult(villaVisionOutput, {
      imageUrl: '/api/media/file/villa-std.png',
      sourceWidth: 1600,
      sourceHeight: 1100,
      areas: [],
    })

    expect(shell.openings.find((o) => o.id === 'op_living_patio')?.type).toBe('sliding_door')
    expect(shell.openings.find((o) => o.id === 'op_master_patio')?.type).toBe('sliding_door')
    expect(shell.openings.find((o) => o.id === 'op_bed_normal')?.type).toBe('interior_door')
    expect(shell.openings.find((o) => o.id === 'op_garage_wide')?.type).toBe('garage_door')
    // 图例框伪房间被过滤
    expect(shell.rooms?.some((r) => r.id === 'r_legend')).toBe(false)
    // 室外入户台阶保留，充电桩 MEP 与外缘浮空杂块被过滤
    expect(shell.furniture?.some((f) => f.assetId === 'entry_steps')).toBe(true)
    expect(shell.furniture?.some((f) => f.id === 'f_ev_wrong')).toBe(false)
    expect(shell.furniture?.some((f) => f.id === 'f_outer_clutter')).toBe(false)
    // 储藏间空房自动补全 pantry_shelving
    expect(
      shell.furniture?.some((f) => f.roomId === 'r_pantry' && f.assetId === 'pantry_shelving'),
    ).toBe(true)
  })

  it('Issue #615：3D 识图提示词彻底移除 2D 矩形框 normBox，要求 100% 忠实还原全部真实墙体与无家具辅助空间', () => {
    const roughAreas: InspectedSheetArea[] = [
      makeInspectedArea(
        'area-2d-rough-utility-615',
        '粗画偏小杂物框',
        'utility',
        0.12,
        0.52,
        0.24,
        0.68,
      ),
      makeInspectedArea('area-2d-stray-615', '随手多画幽灵框', 'other', 0.01, 0.01, 0.08, 0.08),
    ]
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sh-350',
        name: '夜测A-350平大平层',
        imageUrl: '/api/media/file/350-std.png',
        fileId: 'f-350',
        mediaId: 'm-350',
        mmPerUnit: 12,
        scaleSource: 'manual',
      }),
      areas: roughAreas,
      sourceWidth: 2400,
      sourceHeight: 1600,
    })

    // 彻底解耦：绝不向 3D 视觉模型喂入 2D 粗画框坐标、ID 或强迫对齐指令
    expect(prompt).not.toContain('normBox')
    expect(prompt).not.toContain('area-2d-rough-utility-615')
    expect(prompt).not.toContain('粗画偏小杂物框')
    expect(prompt).not.toContain('area-2d-stray-615')
    expect(prompt).not.toContain('严格复用对应 id')
    expect(prompt).not.toContain('2D 点位图已标注房间区域')
    // 明确指令 100% 以建筑真实墙体与文字标注为准，绝不漏掉无家具辅助空间导致 3D 黑洞
    expect(prompt).toContain('100% 以建筑平面图上的真实墙体')
    expect(prompt).toContain('楼梯间')
    expect(prompt).toContain('电梯/电梯井')
    expect(prompt).toContain('储藏间/储物间')
    expect(prompt).toContain('杂物设备间')
    expect(prompt).toContain('黑洞')
  })

  it('Issue #615（夜测A-350平大平层场景）：L 型杂物设备间不被 2D 粗矩形框覆写，2D 漏框电梯井/储藏间 0 丢房，幽灵框 0 叠层，点位与报价归属 100% 正常', () => {
    // 真实建筑 16000 × 10000 mm（outerBoundsNorm = 0.1~0.9），左侧自上而下为：
    //   楼梯间 [200..3000, 200..2600]
    //   电梯井（主电梯，2D 漏框）[3200..5200, 200..2600]
    //   电梯（小电梯/储藏间，2D 漏框）[200..2200, 2800..4400]
    //   杂物设备间（真实 6 顶点凹 L 型）[200..4400, 4600..6600] ∪ [200..2200, 6600..9600]
    //     → L 型凹角恰位于 [2200..4400, 6600..9600]，紧邻小储物间/设备井！
    //   客厅 [5400..15800, 200..5200]
    //   主卧 [5400..11200, 5400..9600]
    //   房间7（视觉房名过泛，用于验证可安全参考 2D 准确房名「书房」）[11400..15800, 5400..9600]
    const lShapeUtilityPoly: [number, number][] = [
      [200, 4600],
      [4400, 4600],
      [4400, 6600],
      [2200, 6600],
      [2200, 9600],
      [200, 9600],
    ]
    const smallElevPoly = rectPoly(200, 2800, 2200, 4400)
    const mainElevPoly = rectPoly(3200, 200, 5200, 2600)

    const visionJson350 = JSON.stringify({
      outerBoundsNorm: { west: 0.1, east: 0.9, north: 0.1, south: 0.9 },
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
      walls: [
        ...rectWalls(16000, 10000, { ids: ['W_N', 'W_E', 'W_S', 'W_W'], thickness: 240 }),
        ...wallRows(`
          W_CORE_E 5300 0 5300 10000 interior 200
          W_STAIR_S 0 2700 5300 2700 interior 200
          W_STAIR_E 3100 0 3100 2700 interior 200
          W_ELEV_S 0 4500 4500 4500 interior 200
          W_ELEV_E 2300 2700 2300 4500 interior 200
          W_LIV_S 5300 5300 16000 5300 interior 200
          W_BED_E 11300 5300 11300 10000 interior 200
        `),
      ],
      openings: openingRows(`
        OP_ENTRY W_S entry_door 8000 1000
        OP_UTIL W_CORE_E interior_door 5600 850
        OP_ELEV W_ELEV_E interior_door 900 850
      `),
      rooms: [
        rectRoomSpec('R_stair', '楼梯间', 'hallway', 200, 200, 3000, 2600),
        { id: 'R_main_elev', name: '电梯井', type: '', polygon: mainElevPoly },
        { id: 'R_small_elev', name: '小电梯/储藏间', type: '', polygon: smallElevPoly },
        { id: 'R_utility_l', name: '杂物设备间', type: 'utility', polygon: lShapeUtilityPoly },
        ...rectRoomRows(`
          R_living|客厅|living|5400 200 15800 5200
          R_master|主卧|master_bedroom|5400 5400 11200 9600
          R_generic_study|房间7||11400 5400 15800 9600
        `),
      ],
      furniture: worldFurnRows(`
        F_UTIL_BOILER|wall_boiler|R_utility_l|设备机柜|900 7800|90
        F_LIVING_SOFA|sofa_l_shape|R_living|客厅大沙发|10500 2600|0
      `),
    })

    // 将 mm 坐标映射回 0~1 图纸归一化坐标（与 outerBoundsNorm 0.1~0.9 一致）
    const toNormX = (mm: number) => Number((0.1 + (mm / 16000) * 0.8).toFixed(4))
    const toNormY = (mm: number) => Number((0.1 + (mm / 10000) * 0.8).toFixed(4))

    // 2D 点位图区域框：漏画电梯井/储藏间、粗画偏小杂物框、拆分客厅、图外幽灵框
    const mmArea = (
      id: string,
      name: string,
      type: string,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) => makeInspectedArea(id, name, type, toNormX(x0), toNormY(y0), toNormX(x1), toNormY(y1))
    const sheetAreas: InspectedSheetArea[] = [
      mmArea('area-2d-stair', '楼梯间', 'stairs', 200, 200, 3000, 2600),
      mmArea('area-2d-utility', '杂物间', 'utility', 800, 4800, 4400, 9200),
      mmArea('area-2d-living', '客厅', 'living', 5600, 400, 15400, 4200),
      mmArea('area-2d-living-south-split', '客厅休闲区', 'living', 6200, 4200, 12000, 5100),
      mmArea('area-2d-master', '主卧', 'bedroom', 5600, 5600, 11000, 9400),
      mmArea('area-2d-study', '书房', 'study', 11600, 5600, 15600, 9400),
      makeInspectedArea('area-2d-stray', '图外随手框', 'other', 0.01, 0.01, 0.08, 0.08),
    ]

    const shell = parseAndAlignTwin3dVisionResult(visionJson350, {
      imageUrl: '/api/media/file/350-std.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: sheetAreas,
      scaleSource: 'manual',
    })

    // ① 房间总数严格等于视觉识别出的 7 个真实建筑空间（0 丢房、0 幽灵框）
    expect(shell.rooms).toHaveLength(7)
    expect(shell.rooms?.some((r) => r.id === 'area-2d-stray')).toBe(false)
    expect(shell.rooms?.some((r) => r.id === 'area-2d-living-south-split')).toBe(false)

    // ② L 型「杂物设备间」保持完整 6 顶点真实多边形，绝不被 2D 粗矩形框覆写；同时绑定 area-2d-utility 供设备归属，保留准确房名
    const utilityRoom = shell.rooms?.find((r) => r.id === 'area-2d-utility')
    expect(utilityRoom).toBeDefined()
    expect(utilityRoom?.name).toBe('杂物设备间')
    expect(utilityRoom?.type).toBe('utility')
    expect(utilityRoom?.polygon).toEqual(lShapeUtilityPoly)
    // 家具 roomId 同步重映射到绑定后的 area.id
    expect(shell.furniture?.find((f) => f.id === 'F_UTIL_BOILER')?.roomId).toBe('area-2d-utility')

    // ③ 2D 漏框的「电梯井」与「小电梯/储藏间」完整保留，0 黑洞且正确分类（不误落成 living）
    const mainElev = shell.rooms?.find((r) => r.id === 'R_main_elev')
    const smallElev = shell.rooms?.find((r) => r.id === 'R_small_elev')
    expect(mainElev).toMatchObject({ name: '电梯井', type: 'hallway', polygon: mainElevPoly })
    expect(smallElev).toMatchObject({
      name: '小电梯/储藏间',
      type: 'utility',
      polygon: smallElevPoly,
    })

    // ④ 视觉房名过泛（「房间7」）时安全采用匹配 2D 区域准确名「书房」及房型
    const studyRoom = shell.rooms?.find((r) => r.id === 'area-2d-study')
    expect(studyRoom).toMatchObject({ name: '书房', type: 'study' })

    // ⑤ outerBoundsNorm 100% 尊重视觉模型贴合真实建筑外轮廓的输出（不被 2D areas 局部框劫持）
    expect(shell.backdrop2d?.wallBoundsPx).toEqual({
      west: 240,
      east: 2160,
      north: 160,
      south: 1440,
    })

    // ⑥ 端到端 3D 编译验证：已绑定点位直连、2D 拆分未绑定 areaId 点位与 2D 漏框无 areaId 点位均精准落入真实 3D 房间
    const compiled = compileEeveeProjectToFloorPlan({
      projectId: 'proj-350',
      projectName: '夜测A-350平大平层',
      sheet: {
        id: 'sh-350',
        name: '一层平面图',
        imageUrl: '/api/media/file/350-std.png',
        width: 2400,
        height: 1600,
        x: 0,
        y: 0,
        sourceWidth: 2400,
        sourceHeight: 1600,
      },
      points: [
        {
          id: 'pt-util-1',
          code: 'S01',
          deviceType: 'switch-2',
          areaId: 'area-2d-utility',
          rx: toNormX(1200),
          ry: toNormY(8200),
          unitPrice: 249,
        },
        {
          id: 'pt-elev-unboxed',
          code: 'L01',
          deviceType: 'downlight',
          areaId: null,
          rx: toNormX(1200),
          ry: toNormY(3600),
          unitPrice: 129,
        },
        {
          id: 'pt-living-split',
          code: 'L02',
          deviceType: 'downlight',
          areaId: 'area-2d-living-south-split',
          rx: toNormX(8500),
          ry: toNormY(4600),
          unitPrice: 129,
        },
      ],
      shell,
    })
    expect(compiled.pointMetaByPointId['pt-util-1']).toMatchObject({
      roomId: 'area-2d-utility',
      roomName: '杂物设备间',
      unitPrice: 249,
    })
    expect(compiled.pointMetaByPointId['pt-elev-unboxed']).toMatchObject({
      roomId: 'R_small_elev',
      roomName: '小电梯/储藏间',
      unitPrice: 129,
    })
    expect(compiled.pointMetaByPointId['pt-living-split']).toMatchObject({
      roomId: 'area-2d-living',
      roomName: '客厅',
      unitPrice: 129,
    })
  })

  it('Issue #615（退化兜底）：仅当视觉模型未输出任何房间时才回退使用 2D areas；缺失 outerBoundsNorm 时才降级参考 areas', () => {
    const fallbackAreas = [
      makeInspectedArea('area-fallback-living', '客厅', 'living', 0.15, 0.2, 0.85, 0.8),
    ]
    const emptyRoomsVision = JSON.stringify({
      walls: rectWalls(8000, 6000),
      openings: [],
      rooms: [],
    })
    const shell = parseAndAlignTwin3dVisionResult(emptyRoomsVision, {
      imageUrl: '/fallback.png',
      sourceWidth: 1000,
      sourceHeight: 1000,
      areas: fallbackAreas,
    })
    expect(shell.rooms).toHaveLength(1)
    expect(shell.rooms?.[0]).toMatchObject({
      id: 'area-fallback-living',
      name: '客厅',
      type: 'living',
    })
    expect(shell.backdrop2d?.wallBoundsPx).toEqual({
      west: 150,
      east: 850,
      north: 200,
      south: 800,
    })
  })

  it('Issue #648：3 款大平层新资产注册归一化 + 餐岛一体 / 多功能房大桌 / 紧凑次卫镜柜 3 项识图与兜底修复全覆盖', () => {
    // 1) 3 款新资产精确别名与关键词归一化（含带指示灯文案不被 MEP 误杀）
    const aliasCases: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ assetId: 'elevator_door' }, 'elevator_door'],
      [{ assetId: 'private_lift' }, 'elevator_door'],
      [{ label: '私梯入户不锈钢电梯门指示灯' }, 'elevator_door'],
      [{ assetId: 'closet_island' }, 'closet_island'],
      [{ label: '主卧衣帽间玻璃首饰中岛柜' }, 'closet_island'],
      [{ assetId: 'kitchen_island', label: '衣帽间首饰岛台' }, 'closet_island'],
      [{ assetId: 'activity_table' }, 'activity_table'],
      [{ label: '多功能房圆弧大长桌' }, 'activity_table'],
      [{ assetId: 'coffee_table_rect', label: '多功能房长桌' }, 'activity_table'],
      [{ assetId: 'coffee_table_rect', label: '书房写字台' }, 'desk_study'],
      // 2) 餐岛一体识别与升级
      [{ label: '餐岛一体' }, 'island_dining_combo'],
      [{ label: '餐厅带岛台' }, 'island_dining_combo'],
      [{ assetId: 'dining_table', label: '餐岛一体桌' }, 'island_dining_combo'],
      [{ assetId: 'kitchen_island', label: '岛台餐桌一体化' }, 'island_dining_combo'],
      [{ assetId: 'dining_island_combo' }, 'island_dining_combo'],
    ]
    for (const [input, expected] of aliasCases) {
      expect(resolveTwin3dFurnitureAssetId(input), JSON.stringify(input)).toBe(expected)
    }

    // 3) 提示词明确列出 3 款大平层白模 + 餐岛一体 + 防误配矮茶几规则
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sh-648',
        name: '350㎡大平层',
        imageUrl: '/350.png',
        fileId: null,
      }),
      areas: [],
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    expect(prompt).toContain('elevator_door')
    expect(prompt).toContain('closet_island')
    expect(prompt).toContain('activity_table')
    expect(prompt).toContain('island_dining_combo')
    expect(prompt).toContain('严禁错配成矮茶几 coffee_table_rect')
    expect(prompt).toContain('screen_partition')
    expect(prompt).toContain('bay_window_seat')
    expect(prompt).toContain('shared_long_desk')
    expect(prompt).toContain('glass_display_cabinet')
    expect(prompt).toContain('balcony_planter_strip')

    // 4) 端到端 350㎡ 解析与兜底验证：
    //    - 私梯电梯厅配 elevator_door；
    //    - 主卧衣帽间误标 kitchen_island 自动纠偏 closet_island；
    //    - 餐岛一体餐厅内 dining_table 升级 island_dining_combo；
    //    - 多功能房内 2200×950 误标 coffee_table_rect 纠偏为 activity_table（保留 2200mm 长度不截断成 1800mm）；
    //    - 书房内 1350×650 误标 coffee_table_rect 纠偏为 desk_study；
    //    - 客厅常规 1200×600 茶几仍保留 coffee_table_rect；
    //    - 紧凑型南次卫（已配 bathroom_vanity）与双盆主卫（已配 double_vanity）均自动贴墙对齐补配 mirror_cabinet；
    //    - 已有 mirror_cabinet 的客卫不重复补配；
    const vision350 = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
      walls: [
        ...rectWalls(16000, 10000, { ids: ['W_N', 'W_E', 'W_S', 'W_W'], thickness: 240 }),
        ...wallRows(`
          W_MID_H 0 5000 16000 5000 interior 200
          W_V1 5000 0 5000 10000 interior 200
          W_V2 10000 0 10000 10000 interior 200
          W_BATH_DIV 12000 5000 12000 10000 interior 160
          W_BATH_DIV2 14000 5000 14000 10000 interior 160
        `),
      ],
      openings: [openingSpec('OP_1', 'W_S', 'entry_door', 2500, 1000)],
      rooms: rectRoomRows(`
        r_dining_island|餐厅带岛台|dining|120 120 4900 4900
        r_activity|多功能房||5100 120 9900 4900
        r_living|客厅|living|10100 120 15880 4900
        r_closet|主卧衣帽间|closet|120 5100 4900 9880
        r_study|书房|study|5100 5100 9900 9880
        r_south_bath|南次卫|bathroom|10100 5100 11920 7600
        r_master_bath|主卫|bathroom|12080 5100 13920 9880
        r_guest_bath|外卫|bathroom|14080 5100 15880 7600
      `),
      furniture: [
        ...worldFurnRows(`
          f_dining|dining_table|r_dining_island|餐岛桌|2500 2500|0|2800 900
          f_activity_wrong|coffee_table_rect|r_activity|中心桌|7500 2500|0|2200 950
          f_study_wrong|coffee_table_rect|r_study|写字台|7500 7200|0|1350 650
          f_living_coffee|coffee_table_rect|r_living|客厅茶几|13000 2500|0|1200 620
          f_closet_wrong|kitchen_island|r_closet|衣帽间中岛|2500 7500|0|1650 820
          f_south_vanity|bathroom_vanity|r_south_bath|南次卫台盆|11000 5360|0|820 480
          f_master_vanity|double_vanity|r_master_bath|主卫双台盆|13000 5370|0|1450 500
          f_guest_vanity|bathroom_vanity|r_guest_bath|外卫台盆|15000 5360|0|780 480
        `),
        wallFurnSpec('f_guest_mirror_existing', 'mirror_cabinet', 'r_guest_bath', 'W_MID_H', {
          label: '外卫镜柜',
          anchor: 'start',
          offsetAlongWall: 15000,
          elevation: 1320,
          size: { width: 780, depth: 160, height: 750 },
        }),
      ],
    })

    const shell = parseAndAlignTwin3dVisionResult(vision350, {
      imageUrl: '/350-penthouse.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: [],
      scaleSource: 'manual',
    })

    // 多功能房自动归类为 study，且其中大桌纠偏为 activity_table（保留完整 2200mm 宽度）
    expect(shell.rooms?.find((r) => r.id === 'r_activity')?.type).toBe('study')
    const actTable = shell.furniture?.find((f) => f.id === 'f_activity_wrong')
    expect(actTable?.assetId).toBe('activity_table')
    expect(actTable?.size?.width).toBe(2200)

    // 书房小桌纠偏为 desk_study；客厅茶几保留 coffee_table_rect
    expect(shell.furniture?.find((f) => f.id === 'f_study_wrong')?.assetId).toBe('desk_study')
    expect(shell.furniture?.find((f) => f.id === 'f_living_coffee')?.assetId).toBe(
      'coffee_table_rect',
    )

    // 餐岛一体升级为 island_dining_combo；衣帽间中岛升级为 closet_island
    expect(shell.furniture?.find((f) => f.id === 'f_dining')?.assetId).toBe('island_dining_combo')
    expect(shell.furniture?.find((f) => f.id === 'f_closet_wrong')?.assetId).toBe('closet_island')

    // 紧凑南次卫（单盆）与主卫（双盆）自动在台盆正上方贴墙对齐补配 mirror_cabinet
    const southMirrors = (shell.furniture ?? []).filter(
      (f) => f.roomId === 'r_south_bath' && f.assetId === 'mirror_cabinet',
    )
    expect(southMirrors).toHaveLength(1)
    expect(southMirrors[0]!.placement).toMatchObject({
      mode: 'wall_attach',
      wallId: 'W_MID_H',
      elevation: 1320,
    })
    expect(southMirrors[0]!.size?.width).toBe(820)

    const masterMirrors = (shell.furniture ?? []).filter(
      (f) => f.roomId === 'r_master_bath' && f.assetId === 'mirror_cabinet',
    )
    expect(masterMirrors).toHaveLength(1)
    expect(masterMirrors[0]!.placement).toMatchObject({
      mode: 'wall_attach',
      wallId: 'W_MID_H',
      elevation: 1320,
    })
    expect(masterMirrors[0]!.size?.width).toBe(1450)

    // 已有 mirror_cabinet 的外卫不重复补配
    const guestMirrors = (shell.furniture ?? []).filter(
      (f) => f.roomId === 'r_guest_bath' && f.assetId === 'mirror_cabinet',
    )
    expect(guestMirrors).toHaveLength(1)
    expect(guestMirrors[0]!.id).toBe('f_guest_mirror_existing')

    // 空房兜底：空「餐岛一体」餐厅优先配 island_dining_combo，空「多功能房」配 activity_table
    const fallbackRooms = rectRoomRows(`
      empty_island_dining|餐岛一体餐厅|dining|200 200 5200 4200
      empty_activity|家庭活动室|study|5600 200 10400 4200
    `)
    const fallbackPlaced = furnishEmptyTwin3dRooms(fallbackRooms, [], [], [])
    expect(
      fallbackPlaced.some(
        (f) => f.roomId === 'empty_island_dining' && f.assetId === 'island_dining_combo',
      ),
    ).toBe(true)
    expect(
      fallbackPlaced.some((f) => f.roomId === 'empty_activity' && f.assetId === 'activity_table'),
    ).toBe(true)
  })

  it('Issue #685：5 款 160㎡ 大平层 Blender 精模家具精确别名映射、尺寸元数据与 52 件契约无回归', () => {
    // 1) 严格保留 52 件既有 GLB 契约 + 独立新增 5 款高定精模家具
    expect(TWIN3D_GLB_FURNISHING_IDS).toHaveLength(52)
    expect(TWIN3D_BLENDER_FURNITURE_GLB_IDS).toEqual([
      'screen_partition',
      'bay_window_seat',
      'shared_long_desk',
      'glass_display_cabinet',
      'balcony_planter_strip',
    ])
    expect(TWIN3D_BLENDER_FURNITURE_SPECS.screen_partition.sizeMm).toEqual({
      width: 1200,
      depth: 140,
      height: 2400,
    })
    expect(TWIN3D_BLENDER_FURNITURE_SPECS.bay_window_seat.sizeMm).toEqual({
      width: 2200,
      depth: 900,
      height: 560,
    })
    expect(TWIN3D_BLENDER_FURNITURE_SPECS.shared_long_desk.sizeMm).toEqual({
      width: 2600,
      depth: 720,
      height: 750,
    })
    expect(TWIN3D_BLENDER_FURNITURE_SPECS.glass_display_cabinet.sizeMm).toEqual({
      width: 1200,
      depth: 420,
      height: 2350,
    })
    expect(TWIN3D_BLENDER_FURNITURE_SPECS.balcony_planter_strip.sizeMm).toEqual({
      width: 3200,
      depth: 450,
      height: 520,
    })

    // 2) 5 款新资产中英别名、标签关键词及二次纠偏映射全覆盖
    const mappingCases: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ assetId: 'screen_partition' }, 'screen_partition'],
      [{ label: '玄关艺术屏风' }, 'screen_partition'],
      [{ label: '长虹玻璃隔断' }, 'screen_partition'],
      [{ assetId: 'entry_cabinet', label: '玄关长虹玻璃艺术屏风' }, 'screen_partition'],
      [{ assetId: 'fluted_glass_screen' }, 'screen_partition'],
      [{ assetId: 'bay_window_seat' }, 'bay_window_seat'],
      [{ label: '深飘窗' }, 'bay_window_seat'],
      [{ label: '主卧大理石飘窗台' }, 'bay_window_seat'],
      [{ assetId: 'window_bench' }, 'bay_window_seat'],
      [{ assetId: 'shared_long_desk' }, 'shared_long_desk'],
      [{ label: '沙发背共享学习长桌' }, 'shared_long_desk'],
      [{ label: '多人书桌' }, 'shared_long_desk'],
      [{ assetId: 'desk_study', label: '大横厅沙发背共享学习长桌' }, 'shared_long_desk'],
      [{ assetId: 'glass_display_cabinet' }, 'glass_display_cabinet'],
      [{ label: '手办展示柜' }, 'glass_display_cabinet'],
      [{ label: '发光玻璃酒柜高柜' }, 'glass_display_cabinet'],
      [{ assetId: 'bookshelf', label: '落地铝框黑玻手办展示柜' }, 'glass_display_cabinet'],
      [{ assetId: 'balcony_planter_strip' }, 'balcony_planter_strip'],
      [{ label: '阳台整排绿植花池' }, 'balcony_planter_strip'],
      [{ label: '南向阳台花槽' }, 'balcony_planter_strip'],
      [{ assetId: 'raised_garden_bed', label: '阳台连续石材绿植花池' }, 'balcony_planter_strip'],
    ]
    for (const [input, expected] of mappingCases) {
      expect(resolveTwin3dFurnitureAssetId(input), JSON.stringify(input)).toBe(expected)
    }

    // 3) 端到端 160㎡ 解析：阳台宽花池不被户外杂物滤除，5 款新精模全部保留精确尺寸与正确 assetId
    const vision160 = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
      walls: [
        ...rectWalls(12000, 9000, { ids: ['W_N', 'W_E', 'W_S', 'W_W'], thickness: 240 }),
        wallSpec('W_BAL', 0, 7200, 12000, 7200, 'interior', 180),
      ],
      openings: openingRows(`
        D_ENTRY W_N entry_door 2000 1000
        D_BAL W_BAL sliding_door 6000 3200
      `),
      rooms: rectRoomRows(`
        living_hall|大横厅|living|120 120 11880 7110
        south_balcony|南向阳台|balcony|120 7290 11880 8880
      `),
      furniture: worldFurnRows(`
        f_screen|art_screen|living_hall|玄关长虹玻璃隔断|2400 1600|0|1200 140
        f_bay|window_bench|living_hall|深飘窗台|10800 3200|270|2200 900
        f_desk|desk_study|living_hall|沙发背共享学习长桌|6200 2600|0|2600 720
        f_cab|bookshelf|living_hall|发光玻璃酒柜高柜|9400 600|0|1200 420
        f_planter|raised_garden_bed|south_balcony|阳台整排绿植花池|5600 8500|180|3200 450
      `),
    })
    const parsed160 = parseAndAlignTwin3dVisionResult(vision160, {
      imageUrl: '/160.png',
      areas: [],
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    const byId = new Map((parsed160.furniture ?? []).map((f) => [f.id, f]))
    expect(byId.get('f_screen')?.assetId).toBe('screen_partition')
    expect(byId.get('f_bay')?.assetId).toBe('bay_window_seat')
    expect(byId.get('f_desk')?.assetId).toBe('shared_long_desk')
    expect(byId.get('f_cab')?.assetId).toBe('glass_display_cabinet')
    expect(byId.get('f_planter')?.assetId).toBe('balcony_planter_strip')
  })

  it('Issue #698：提示词强化与 160㎡ 真实坐标回归——根治餐边柜 F_29 压主卧门 OP_10 与玄关柜 F_48 横挡入户门 OP_2', () => {
    // 1) Prompt 明确写入门洞净空与玄关朝向硬约束
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sh-698',
        name: '160㎡大平层',
        imageUrl: '/160-mrwang.png',
        fileId: null,
      }),
      areas: [],
      sourceWidth: 2400,
      sourceHeight: 1600,
    })
    expect(prompt).toContain('门洞净空与玄关朝向硬约束')
    expect(prompt).toContain('≥120mm')
    expect(prompt).toContain('≥750mm')
    expect(prompt).toContain('≥950mm')
    expect(prompt).toContain('rotationDeg=270')
    expect(prompt).toContain('entry_door')
    expect(prompt).toContain('screen_partition')

    // 2) 直接构造 mrwang-live-shell.json 真实坐标回归（W_3/W_4/W_19/W_24/W_29 + OP_2/OP_10/OP_12/OP_16 + F_29/F_48/F_49）
    const mrWangWalls = wallRows(`
      W_1 8400 100 10700 100 exterior 200
      W_2 10600 100 10600 5900 exterior 200
      W_3 10600 5800 13100 5800 exterior 200
      W_4 13000 5800 13000 7100 exterior 200
      W_5 13000 7000 14700 7000 exterior 200
      W_6 14600 7000 14600 13500 exterior 200
      W_7 10800 13350 14700 13350 exterior 300
      W_9 3800 14300 11100 14300 exterior 200
      W_11 0 12850 4000 12850 exterior 300
      W_12 100 5800 100 13000 exterior 200
      W_19 3900 3300 3900 12850 interior 200
      W_24 3900 5150 5700 5150 partition 100
      W_28 10800 8800 12950 8800 partition 100
      W_29 12900 7000 12900 9000 partition 100
    `)
    const mrWangOpenings = openingRows(`
      OP_2 W_3 entry_door 1250 1000
      OP_10 W_19 interior_door 3900 900
      OP_12 W_24 interior_door 900 800
      OP_16 W_29 interior_door 1000 800
    `)
    const mrWangRooms = [
      {
        id: 'swkfivb26f42',
        name: '餐厅',
        type: 'dining',
        polygon: [
          [4000, 5200],
          [5700, 5200],
          [5700, 5600],
          [10500, 5600],
          [10500, 7500],
          [4000, 7500],
        ],
      },
      {
        id: 'g9qfihokscy9',
        name: '主卧',
        type: 'master_bedroom',
        polygon: [
          [2500, 6600],
          [3800, 6600],
          [3800, 12700],
          [200, 12700],
          [200, 8250],
          [2500, 8250],
        ],
      },
      ...rectRoomRows(`
        9xxp2hyo6mwr|玄关|entry|10700 5900 12900 7500
        slzti59o1hyr|过厅|hallway|10800 7500 12900 8800
        dz9jfl7cwkki|客卫|bathroom|12900 7100 14500 8950
      `),
    ]
    const mrWangFurniture = worldFurnRows(`
      F_29|sideboard|swkfivb26f42|餐边柜|4250 6250|90|1700 450
      F_48|entry_cabinet|9xxp2hyo6mwr|玄关柜|12178 6650|0|1400 450
      F_49|screen_partition|9xxp2hyo6mwr|艺术屏风|11800 7450|0|1400 100
    `)

    const ctx = {
      imageUrl: '/160-mrwang.png',
      sourceWidth: 2400,
      sourceHeight: 1600,
      areas: [],
      scaleSource: 'manual' as const,
    }
    const parsed = parseAndAlignTwin3dVisionResult(
      JSON.stringify({
        outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
        walls: mrWangWalls,
        openings: mrWangOpenings,
        rooms: mrWangRooms,
        furniture: mrWangFurniture,
      }),
      ctx,
    )

    const obbRange = (f: NonNullable<typeof parsed.furniture>[number]) => {
      if (f.placement.mode !== 'world') throw new Error(`Expected world placement for ${f.id}`)
      const [cx, cy] = f.placement.position
      const w = f.size?.width ?? 800
      const d = f.size?.depth ?? 800
      const rot = f.placement.rotationDeg ?? 0
      const corners = computeCenteredObbCorners(cx, cy, w, d, rot)
      const xs = corners.map((c) => c[0])
      const ys = corners.map((c) => c[1])
      return {
        cx,
        cy,
        w,
        d,
        rot,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      }
    }

    // 注意 W_11 起点 x=0, W_1 起点 y=100 → shiftX=0, shiftY=-100，按实际对齐后 OP_10/OP_2 坐标精确验证
    const wallMap = new Map(parsed.walls.map((w) => [w.id, w]))
    const op10 = parsed.openings.find((o) => o.id === 'OP_10')!
    const w19 = wallMap.get('W_19')!
    const op10StartY = w19.start[1] + op10.offsetAlongWall - (op10.width ?? 900) / 2

    const op2 = parsed.openings.find((o) => o.id === 'OP_2')!
    const w3 = wallMap.get('W_3')!
    const op2MinX = w3.start[0] + op2.offsetAlongWall - (op2.width ?? 1000) / 2
    const op2MaxX = w3.start[0] + op2.offsetAlongWall + (op2.width ?? 1000) / 2

    // ① F_29 餐边柜：保持背靠餐厅西墙 W_19（rot=90），向北平移并安全收窄，与 OP_10 保留 >=120mm 门套净距
    const f29 = parsed.furniture!.find((f) => f.id === 'F_29')!
    const diningRoom = parsed.rooms!.find((r) => r.id === 'swkfivb26f42')!
    const r29 = obbRange(f29)
    expect(r29.rot).toBe(90)
    expect(r29.minX).toBeGreaterThanOrEqual(w19.start[0] + (w19.thickness ?? 200) / 2)
    expect(r29.maxX).toBeLessThanOrEqual(4600)
    expect(r29.maxY).toBeLessThanOrEqual(op10StartY - 120)
    expect(
      isObbClearInRoom(r29.cx, r29.cy, r29.w, r29.d, r29.rot, diningRoom.polygon, parsed.walls),
    ).toBe(true)

    // ② F_48 玄关柜：自动旋转 90° 贴紧玄关东墙 W_4（rot=270），完全避开入户门 OP_2 正前方净空且不撞屏风 F_49
    const f48 = parsed.furniture!.find((f) => f.id === 'F_48')!
    const entryRoom = parsed.rooms!.find((r) => r.id === '9xxp2hyo6mwr')!
    const r48 = obbRange(f48)
    expect(r48.rot).toBe(270)
    expect(r48.minX).toBeGreaterThanOrEqual(op2MaxX)
    expect(r48.maxX).toBeGreaterThan(op2MaxX)
    expect(op2MinX).toBeLessThan(op2MaxX)
    expect(
      isObbClearInRoom(r48.cx, r48.cy, r48.w, r48.d, r48.rot, entryRoom.polygon, parsed.walls),
    ).toBe(true)

    // ③ F_49 艺术屏风完好保留且不与 F_48 重叠
    const f49 = parsed.furniture!.find((f) => f.id === 'F_49')!
    expect(f49.assetId).toBe('screen_partition')
    const r49 = obbRange(f49)
    expect(r48.maxY).toBeLessThanOrEqual(r49.minY)

    // ④ 幂等性与门洞数组顺序无关性
    const reparsed = parseAndAlignTwin3dVisionResult(
      JSON.stringify({
        outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
        walls: parsed.walls,
        openings: [...parsed.openings].reverse(),
        rooms: parsed.rooms,
        furniture: parsed.furniture,
      }),
      ctx,
    )
    expect(reparsed.furniture!.find((f) => f.id === 'F_29')).toEqual(f29)
    expect(reparsed.furniture!.find((f) => f.id === 'F_48')).toEqual(f48)
    expect(reparsed.furniture!.find((f) => f.id === 'F_49')).toEqual(f49)

    // 3) 泛化验证：东墙入户门 + 换鞋凳挡门自动贴北/南无门侧实墙；封闭走道屏风不被删除且保留 >=750mm 通行口
    const eastEntryVision = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
      walls: [
        ...rectWalls(5000, 3000, { ids: ['W_N', 'W_E', 'W_S', 'W_W'], thickness: 200 }),
        wallSpec('W_DIV', 2600, 0, 2600, 3000, 'interior', 120),
      ],
      openings: openingRows(`
        D_EAST_ENTRY W_E entry_door 1500 1000
        D_HALL W_DIV interior_door 1500 900
      `),
      rooms: rectRoomRows(`
        r_foyer|东入户玄关|entry|2660 100 4900 2900
        r_inner|客厅|living|100 100 2540 2900
      `),
      furniture: worldFurnRows(`
        f_bench|shoe_bench|r_foyer|换鞋凳|4300 1500|270|1100 380
        f_screen_tight|screen_partition|r_foyer|过道屏风|3300 1500|90|2600 120
      `),
    })
    const eastParsed = parseAndAlignTwin3dVisionResult(eastEntryVision, ctx)
    const bench = eastParsed.furniture!.find((f) => f.id === 'f_bench')!
    const rBench = obbRange(bench)
    // 东墙入户门在 y=[1000, 2000]，换鞋凳应旋转至贴北墙(rot=0)或南墙(rot=180)，完全让出 y=[1000, 2000] 门前净空
    expect([0, 180]).toContain(rBench.rot)
    expect(rBench.maxY <= 1000 || rBench.minY >= 2000).toBe(true)

    const tightScreen = eastParsed.furniture!.find((f) => f.id === 'f_screen_tight')!
    expect(tightScreen.assetId).toBe('screen_partition')
    const rScreen = obbRange(tightScreen)
    // 房间南北实墙 y=[100, 2900]（净宽 2800），屏风不被误删且至少一侧留出 >=750mm 通行口
    const northGap = rScreen.minY - 100
    const southGap = 2900 - rScreen.maxY
    expect(Math.max(northGap, southGap)).toBeGreaterThanOrEqual(750)

    // 4) 仅靠 W_4（无 W_29）且屏风误入入户门 950mm 净空区：F_48 仍贴东墙安全收窄，屏风被推离 950mm 之外且不删除
    const narrowEntryVision = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.92, north: 0.08, south: 0.92 },
      walls: wallRows(`
        W_N 0 0 2400 0 exterior 200
        W_E 2300 0 2300 1300 exterior 200
        W_S 0 2400 2400 2400 exterior 200
        W_W 0 0 0 2400 exterior 200
      `),
      openings: openingRows(`
        OP_ENTRY W_N entry_door 1200 1000
      `),
      rooms: rectRoomRows(`
        r_e|独立玄关|entry|100 100 2200 2300
      `),
      furniture: worldFurnRows(`
        f_cab|entry_cabinet|r_e|玄关柜|1200 600|0|1400 400
        f_scr|screen_partition|r_e|玄关屏风|1200 700|0|1200 120
      `),
    })
    const narrowParsed = parseAndAlignTwin3dVisionResult(narrowEntryVision, ctx)
    const nCab = obbRange(narrowParsed.furniture!.find((f) => f.id === 'f_cab')!)
    expect([90, 270]).toContain(nCab.rot)
    expect(nCab.maxX <= 700 || nCab.minX >= 1700).toBe(true)
    const nScr = obbRange(narrowParsed.furniture!.find((f) => f.id === 'f_scr')!)
    expect(nScr.minY).toBeGreaterThanOrEqual(1050)
  })
})
