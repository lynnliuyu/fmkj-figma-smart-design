import { describe, expect, it } from 'vitest'
import {
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
  TWIN3D_BLENDER_FURNITURE_GLB_IDS,
  TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS,
  TWIN3D_EXTERNAL_BLENDER_PACK_SPECS,
  TWIN3D_GLB_FURNISHING_IDS,
  resolveTwin3dFurnitureAssetId,
} from '@/lib/twin3d-assets'
import { enforceTwin3dDoorClearance } from '@/lib/twin3d-door-clearance'
import {
  clampParsedFurnitureSize,
  fitAndClampVisionFurniture,
  getDefaultFurnitureFootprint,
} from '@/lib/twin3d-furniture-fit'
import { buildTwin3dVisionPrompt } from '@/lib/twin3d-vision-core'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'

describe('Issue #700 · 5 款外置高频房间实体接入 AI 3D 识图与自动摆放映射', () => {
  it('精确导出 5 款外置高频房间实体元数据、保留既有 52 + 5 契约并将白名单扩充至 87 款', () => {
    expect(TWIN3D_GLB_FURNISHING_IDS).toHaveLength(52)
    expect(TWIN3D_BLENDER_FURNITURE_GLB_IDS).toHaveLength(5)
    expect(TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS).toEqual([
      'water_bar_island',
      'laundry_sink_cabinet',
      'oven_tall_cabinet',
      'bathroom_heater_ceiling',
      'smart_drying_rack',
    ])
    expect(SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS).toHaveLength(87)

    expect(TWIN3D_EXTERNAL_BLENDER_PACK_SPECS.water_bar_island.sizeMm).toEqual({
      width: 1600,
      depth: 900,
      height: 1109,
    })
    expect(TWIN3D_EXTERNAL_BLENDER_PACK_SPECS.laundry_sink_cabinet.sizeMm).toEqual({
      width: 1000,
      depth: 600,
      height: 1198,
    })
    expect(TWIN3D_EXTERNAL_BLENDER_PACK_SPECS.oven_tall_cabinet.sizeMm).toEqual({
      width: 650,
      depth: 600,
      height: 2300,
    })
    expect(TWIN3D_EXTERNAL_BLENDER_PACK_SPECS.bathroom_heater_ceiling.sizeMm).toEqual({
      width: 600,
      depth: 300,
      height: 80,
    })
    expect(TWIN3D_EXTERNAL_BLENDER_PACK_SPECS.smart_drying_rack.sizeMm).toEqual({
      width: 1300,
      depth: 320,
      height: 120,
    })
  })

  it('中英文 ID / 别名 / 标签二次纠偏均可精准路由且不误伤餐岛一体与普通 MEP 排斥规则', () => {
    const cases: ReadonlyArray<readonly [Record<string, unknown>, string | null]> = [
      [{ assetId: 'water_bar_island' }, 'water_bar_island'],
      [{ label: '西厨水吧岛台' }, 'water_bar_island'],
      [{ assetId: 'kitchen_island', label: '爵士白岩板水吧台' }, 'water_bar_island'],
      // 反判据：餐岛一体/水吧岛台餐桌仍归 island_dining_combo
      [{ label: '水吧岛台餐桌' }, 'island_dining_combo'],
      [{ assetId: 'water_bar_island', label: '水吧岛台餐桌' }, 'island_dining_combo'],
      [{ assetId: 'laundry_sink_cabinet' }, 'laundry_sink_cabinet'],
      [{ label: '家政间陶瓷洗衣盆台柜' }, 'laundry_sink_cabinet'],
      [{ assetId: 'bathroom_vanity', label: '家政洗衣盆柜' }, 'laundry_sink_cabinet'],
      [{ assetId: 'oven_tall_cabinet' }, 'oven_tall_cabinet'],
      [{ label: '厨房双联蒸烤箱高柜' }, 'oven_tall_cabinet'],
      [{ assetId: 'kitchen_tall_cabinet', label: '嵌入式双联蒸烤箱高柜' }, 'oven_tall_cabinet'],
      [{ assetId: 'bathroom_heater_ceiling' }, 'bathroom_heater_ceiling'],
      [{ label: '主卫蜂窝吊顶风暖浴霸' }, 'bathroom_heater_ceiling'],
      [{ assetId: 'bath_heater' }, 'bathroom_heater_ceiling'],
      [{ assetId: 'smart_drying_rack' }, 'smart_drying_rack'],
      [{ label: '生活阳台全隐藏电动智能晾衣机' }, 'smart_drying_rack'],
      // 反判据：普通 MEP 开关/面板/射灯及含浴霸/晾衣机/水吧台复合 MEP 标签均严禁混入 furniture 白模
      [{ assetId: 'smart_switch' }, null],
      [{ label: '客厅射灯' }, null],
      [{ label: '卫生间浴霸开关' }, null],
      [{ label: '浴霸控制面板' }, null],
      [{ assetId: 'bathroom_heater_switch' }, null],
      [{ label: '阳台晾衣机开关' }, null],
      [{ label: '晾衣架控制面板' }, null],
      [{ label: '水吧台射灯' }, null],
    ]
    for (const [input, expected] of cases) {
      expect(resolveTwin3dFurnitureAssetId(input), JSON.stringify(input)).toBe(expected)
    }
  })

  it('视觉提示词、物理尺寸护栏与门洞净空规则完整覆盖 5 款新实体（吊顶浴霸/晾衣机不误触地面门洞避让）', () => {
    const prompt = buildTwin3dVisionPrompt({
      sheet: {
        id: 's1',
        name: '160㎡ 大横厅',
        imageUrl: '/api/media/file/test.png',
        fileId: 'f1',
        mediaId: 'm1',
        x: 0,
        y: 0,
        width: 2000,
        height: 1800,
        sourceWidth: 2000,
        sourceHeight: 1800,
        mmPerUnit: 8,
        scaleSource: 'auto',
        contentBox: null,
      },
      sourceWidth: 2000,
      sourceHeight: 1800,
      areas: [],
    })
    for (const id of TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS) {
      expect(prompt).toContain(id)
    }

    expect(getDefaultFurnitureFootprint('water_bar_island').width).toBe(1600)
    expect(getDefaultFurnitureFootprint('laundry_sink_cabinet').wallBacked).toBe(true)
    expect(getDefaultFurnitureFootprint('oven_tall_cabinet').wallBacked).toBe(true)
    expect(
      clampParsedFurnitureSize('oven_tall_cabinet', { width: 650, depth: 600, height: 2300 }),
    ).toEqual({
      width: 650,
      depth: 600,
      height: 2300,
    })

    const walls: Twin3dWallSpec[] = [
      { id: 'W1', start: [0, 0], end: [3200, 0], type: 'exterior', thickness: 200, height: 2800 },
      {
        id: 'W2',
        start: [3200, 0],
        end: [3200, 2600],
        type: 'exterior',
        thickness: 200,
        height: 2800,
      },
      {
        id: 'W3',
        start: [0, 2600],
        end: [3200, 2600],
        type: 'exterior',
        thickness: 200,
        height: 2800,
      },
      { id: 'W4', start: [0, 0], end: [0, 2600], type: 'exterior', thickness: 200, height: 2800 },
    ]
    const openings: Twin3dOpeningSpec[] = [
      { id: 'OP1', wallId: 'W4', type: 'interior_door', offsetAlongWall: 1300, width: 800 },
    ]
    const rooms: Twin3dRoomSpec[] = [
      {
        id: 'R_BATH',
        name: '主卫',
        type: 'bathroom',
        polygon: [
          [100, 100],
          [3100, 100],
          [3100, 2500],
          [100, 2500],
        ],
        isWetArea: true,
      },
    ]
    const items: Twin3dFurnitureSpec[] = [
      {
        id: 'F_BH',
        assetId: 'bathroom_heater_ceiling',
        label: '吊顶风暖浴霸',
        roomId: 'R_BATH',
        placement: { mode: 'world', position: [500, 1300], rotationDeg: 0 },
        size: { width: 600, depth: 300 },
      },
      {
        id: 'F_LC',
        assetId: 'laundry_sink_cabinet',
        label: '家政洗衣盆柜',
        roomId: 'R_BATH',
        placement: { mode: 'world', position: [2500, 420], rotationDeg: 0 },
        size: { width: 1000, depth: 600 },
      },
    ]

    const fitted = fitAndClampVisionFurniture(rooms, walls, openings, items)
    const cleared = enforceTwin3dDoorClearance(rooms, walls, openings, fitted)
    const bh = cleared.find((i: Twin3dFurnitureSpec) => i.id === 'F_BH')!
    expect(bh.placement.mode === 'world' ? bh.placement.position : null).toEqual([500, 1300])
  })
})
