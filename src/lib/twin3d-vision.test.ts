import { afterEach, describe, expect, it } from 'vitest'

import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { compactScene, type StoredScene } from '@/lib/point-scene'
import { getTwin3dGenerateCost, TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'
import { buildEeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import {
  buildTwin3dVisionPrompt,
  inspectProjectFloorplan,
  parseAndAlignTwin3dVisionResult,
  Twin3dGenerateError,
} from '@/lib/twin3d-vision-core'
import { compileEeveeProjectToFloorPlan } from '../../twin-3d/src/eevee/pointMapCompiler'

function makeRealFloorplanScene(): StoredScene {
  let doc = createSheet({ objects: [] }, { name: '一层平面图', fileId: 'sheet-media-1' }).doc
  doc = createArea(doc, { x: 100, y: 100, w: 500, h: 400 }, 'living', '客厅').doc
  doc = createArea(doc, { x: 600, y: 100, w: 400, h: 400 }, 'bedroom', '主卧').doc
  doc = createPoint(
    doc,
    { symbolId: 'ceiling-light', sizeCm: null, real: false, data: { deviceType: 'ceiling-light' } },
    { x: 320, y: 280 },
  ).doc
  doc = createPoint(
    doc,
    { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
    { x: 760, y: 260 },
  ).doc

  const scene = compactScene(encodeDoc(doc), {
    'sheet-media-1': {
      id: 'sheet-media-1',
      dataURL: '/api/media/file/sheet-real-apt.png',
      mimeType: 'image/png',
    },
  })
  const sheetEl = scene.elements.find((e) => e.customData?.kind === 'sheet')
  if (sheetEl?.customData) {
    sheetEl.customData.mediaId = 'media-real-1'
    sheetEl.customData.mmPerUnit = 10
  }
  return scene
}

describe('twin3d-credits & twin3d-vision', () => {
  const savedCostEnv = process.env.TWIN_3D_GENERATE_CREDITS

  afterEach(() => {
    if (savedCostEnv === undefined) {
      delete process.env.TWIN_3D_GENERATE_CREDITS
    } else {
      process.env.TWIN_3D_GENERATE_CREDITS = savedCostEnv
    }
  })

  it('默认每次生成消耗 80 积分，支持合法环境变量覆盖并忽略非法值', () => {
    delete process.env.TWIN_3D_GENERATE_CREDITS
    expect(TWIN_3D_GENERATE_DEFAULT_COST).toBe(80)
    expect(getTwin3dGenerateCost()).toBe(80)

    process.env.TWIN_3D_GENERATE_CREDITS = '120'
    expect(getTwin3dGenerateCost()).toBe(120)

    process.env.TWIN_3D_GENERATE_CREDITS = '-10'
    expect(getTwin3dGenerateCost()).toBe(80)

    process.env.TWIN_3D_GENERATE_CREDITS = 'abc'
    expect(getTwin3dGenerateCost()).toBe(80)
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

    const visionOutput = JSON.stringify({
      outerBoundsNorm: { west: 0.08, east: 0.84, north: 0.12, south: 0.63 },
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
      walls: [
        { id: 'W_N', start: [200, 100], end: [10200, 100], type: 'exterior' },
        { id: 'W_E', start: [10200, 100], end: [10200, 6100], type: 'exterior' },
        { id: 'W_S', start: [10200, 6100], end: [200, 6100], type: 'exterior' },
        { id: 'W_W', start: [200, 6100], end: [200, 100], type: 'exterior' },
        { id: 'W_MID', start: [5700, 100], end: [5700, 6100], type: 'interior' },
      ],
      openings: [
        { id: 'D_ENTRY', wallId: 'W_S', type: 'entry_door', offsetAlongWall: 2200, width: 1000 },
        { id: 'D_BED', wallId: 'W_MID', type: 'interior_door', offsetAlongWall: 2600, width: 900 },
        { id: 'WIN_1', wallId: 'W_N', type: 'floor_window', offsetAlongWall: 3000, width: 2200 },
        { id: 'BAD_OPENING', wallId: 'W_MISSING', type: 'interior_door', offsetAlongWall: 500 },
      ],
      rooms: [
        {
          id: inspected.areas[0]!.id,
          name: '客厅',
          type: 'living',
          polygon: [
            [300, 200],
            [5600, 200],
            [5600, 6000],
            [300, 6000],
          ],
        },
        {
          id: inspected.areas[1]!.id,
          name: '主卧',
          type: 'master_bedroom',
          polygon: [
            [5800, 200],
            [10100, 200],
            [10100, 6000],
            [5800, 6000],
          ],
        },
      ],
      furniture: [
        {
          id: 'f_sofa',
          assetId: 'sofa_3seat',
          label: '客厅沙发',
          roomId: inspected.areas[0]!.id,
          placement: {
            mode: 'wall_attach',
            wallId: 'W_W',
            roomId: inspected.areas[0]!.id,
            anchor: 'center',
          },
        },
        {
          id: 'f_bed',
          assetId: 'bed_double',
          label: '主卧双人床',
          roomId: inspected.areas[1]!.id,
          placement: {
            mode: 'wall_attach',
            wallId: 'W_N',
            roomId: inspected.areas[1]!.id,
            anchor: 'center',
          },
        },
        // 不允许的 MEP 与虚构资产应被自动过滤
        {
          id: 'bad_mep',
          assetId: 'downlight_fixture',
          placement: { mode: 'world', position: [1200, 1200] },
        },
        {
          id: 'bad_fake',
          assetId: 'flying_car_3000',
          placement: { mode: 'world', position: [1200, 1200] },
        },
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
    const compiled = compileEeveeProjectToFloorPlan(payload!)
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
})
