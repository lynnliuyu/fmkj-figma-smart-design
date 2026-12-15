import { describe, expect, it } from 'vitest'
import {
  clampParsedFurnitureSize,
  computeCenteredObbCorners,
  fitAndClampVisionFurniture,
  getDefaultFurnitureFootprint,
  isObbClearInRoom,
} from '@/lib/twin3d-furniture-fit'
import { furnishEmptyTwin3dRooms } from '@/lib/twin3d-furnishing-fallback'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'
import { buildTwin3dVisionPrompt, parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-core'

const POLISH_WALLS: Twin3dWallSpec[] = [
  { id: 'W_1', start: [0, 0], end: [5720, 0], type: 'exterior', thickness: 300, height: 2800 },
  {
    id: 'W_2',
    start: [5720, 0],
    end: [5720, 8500],
    type: 'exterior',
    thickness: 300,
    height: 2800,
  },
  {
    id: 'W_3',
    start: [0, 8500],
    end: [5720, 8500],
    type: 'exterior',
    thickness: 300,
    height: 2800,
  },
  { id: 'W_4', start: [0, 0], end: [0, 8500], type: 'exterior', thickness: 300, height: 2800 },
  {
    id: 'W_5',
    start: [0, 2965],
    end: [5720, 2965],
    type: 'interior',
    thickness: 130,
    height: 2800,
  },
  {
    id: 'W_6',
    start: [0, 4480],
    end: [2000, 4480],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
  {
    id: 'W_7',
    start: [0, 5420],
    end: [2000, 5420],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
  {
    id: 'W_8',
    start: [2000, 4480],
    end: [2000, 6170],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
  {
    id: 'W_9',
    start: [2000, 6170],
    end: [2955, 6170],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
  {
    id: 'W_10',
    start: [2955, 2965],
    end: [2955, 8500],
    type: 'interior',
    thickness: 150,
    height: 2800,
  },
  {
    id: 'W_11',
    start: [2955, 5120],
    end: [5720, 5120],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
  {
    id: 'W_12',
    start: [5205, 2965],
    end: [5205, 5120],
    type: 'partition',
    thickness: 120,
    height: 2800,
  },
]

const POLISH_OPENINGS: Twin3dOpeningSpec[] = [
  { id: 'OP_1', wallId: 'W_1', type: 'standard_window', offsetAlongWall: 2630, width: 1500 },
  { id: 'OP_3', wallId: 'W_3', type: 'standard_window', offsetAlongWall: 1575, width: 850 },
  { id: 'OP_4', wallId: 'W_3', type: 'standard_window', offsetAlongWall: 4040, width: 1000 },
  { id: 'OP_5', wallId: 'W_5', type: 'interior_door', offsetAlongWall: 2490, width: 800 },
  { id: 'OP_9', wallId: 'W_10', type: 'interior_door', offsetAlongWall: 2705, width: 800 },
]

const POLISH_ROOMS: Twin3dRoomSpec[] = [
  {
    id: 'r_master',
    name: '主卧',
    type: 'master_bedroom',
    polygon: [
      [150, 150],
      [2710, 150],
      [2710, 2900],
      [150, 2900],
    ],
  },
  {
    id: 'r_living',
    name: '起居室',
    type: 'living',
    polygon: [
      [2710, 150],
      [5570, 150],
      [5570, 2900],
      [2710, 2900],
    ],
  },
  {
    id: 'r_bath',
    name: '卫生间',
    type: 'bathroom',
    polygon: [
      [3030, 3030],
      [5145, 3030],
      [5145, 5060],
      [3030, 5060],
    ],
  },
  {
    id: 'r_bed2',
    name: '次卧2',
    type: 'bedroom',
    polygon: [
      [3030, 5180],
      [5570, 5180],
      [5570, 8350],
      [3030, 8350],
    ],
  },
]

describe('Issue #533 Layer 1 & Layer 2 · AI 尺寸提示、护栏校验与 OBB 靠墙防穿墙', () => {
  it('Prompt 明确要求每件家具输出实测 size 及 0/90/180/270 背靠实墙朝向', () => {
    const prompt = buildTwin3dVisionPrompt({
      sheet: {
        id: 'sh1',
        name: '波兰二层',
        imageUrl: '/sheet.png',
        fileId: null,
        mediaId: null,
        width: 848,
        height: 1200,
        x: 0,
        y: 0,
        mmPerUnit: 10,
        sourceWidth: 1696,
        sourceHeight: 2400,
        contentBox: null,
      },
      areas: [],
      sourceWidth: 1696,
      sourceHeight: 2400,
    })
    expect(prompt).toContain('size: { width, depth }')
    expect(prompt).toContain('0/90/180/270')
    expect(prompt).toContain('bed_single')
    expect(prompt).toContain('"size":{"width":2100,"depth":900}')
  })

  it('解析器保留合法实测 size 并用物理护栏拦截畸形尺寸', () => {
    expect(clampParsedFurnitureSize('bed_single', { width: 950, depth: 1950 })).toEqual({
      width: 950,
      depth: 1950,
    })
    // 超低畸形床宽应被护栏托底至合理区间，超高衣柜深度应被限制
    expect(clampParsedFurnitureSize('bed_single', { width: 120, depth: 400 })).toEqual({
      width: 850,
      depth: 1800,
    })
    expect(clampParsedFurnitureSize('wardrobe', { width: 1600, depth: 1800 })).toEqual({
      width: 1600,
      depth: 750,
    })

    const raw = JSON.stringify({
      walls: POLISH_WALLS,
      openings: POLISH_OPENINGS,
      rooms: POLISH_ROOMS,
      furniture: [
        {
          id: 'F_20',
          assetId: 'bed_single',
          label: '次卧2单人床',
          roomId: 'r_bed2',
          placement: { mode: 'world', position: [5000, 7070], rotationDeg: 180 },
          size: { width: 960, depth: 1950 },
        },
      ],
    })
    const shell = parseAndAlignTwin3dVisionResult(raw, {
      imageUrl: '/polish.png',
      sourceWidth: 1696,
      sourceHeight: 2400,
      areas: [],
    })
    const bed = shell.furniture?.find((f) => f.id === 'F_20')
    expect(bed?.size).toEqual({ width: 960, depth: 1950 })
  })

  it('fitAndClampVisionFurniture 对波兰二层典型穿墙件完成降级、朝向纠偏与 0 越界 OBB 钳制', () => {
    const rawItems: Twin3dFurnitureSpec[] = [
      {
        id: 'F_1',
        assetId: 'bed_master_king',
        roomId: 'r_master',
        placement: { mode: 'world', position: [950, 1450], rotationDeg: 90 },
      },
      {
        id: 'F_6',
        assetId: 'wardrobe',
        roomId: 'r_living',
        placement: { mode: 'world', position: [4750, 410], rotationDeg: 0 },
      },
      {
        id: 'F_11',
        assetId: 'bathtub',
        roomId: 'r_bath',
        placement: { mode: 'world', position: [4810, 3670], rotationDeg: 0 },
      },
      {
        id: 'F_19',
        assetId: 'wardrobe',
        roomId: 'r_bed2',
        placement: { mode: 'world', position: [4730, 5430], rotationDeg: 0 },
      },
      {
        id: 'F_20',
        assetId: 'bed_guest_minimal',
        roomId: 'r_bed2',
        placement: { mode: 'world', position: [5150, 7070], rotationDeg: 180 },
      },
    ]

    const fixed = fitAndClampVisionFurniture(POLISH_ROOMS, POLISH_WALLS, POLISH_OPENINGS, rawItems)
    expect(fixed).toHaveLength(rawItems.length)

    // 次卧2 (<10㎡ 且短边 2540<2600mm) 的 bed_guest_minimal 应自动降级为 bed_single
    const f20 = fixed.find((i) => i.id === 'F_20')!
    expect(f20.assetId).toBe('bed_single')

    // 卫生间东墙浴缸应自动旋转 90°/270° 以无收缩方式落入房内
    const f11 = fixed.find((i) => i.id === 'F_11')!
    expect(f11.placement.mode).toBe('world')
    if (f11.placement.mode === 'world') {
      expect([90, 270]).toContain(f11.placement.rotationDeg ?? 0)
    }

    // 全部 5 件家具旋转后 4 角 OBB 100% 落入所属房间且不穿出外墙 5570mm
    const roomsById = new Map(POLISH_ROOMS.map((r) => [r.id, r]))
    for (const item of fixed) {
      expect(item.placement.mode).toBe('world')
      if (item.placement.mode !== 'world') continue
      const room = roomsById.get(item.roomId!)!
      const def = getDefaultFurnitureFootprint(item.assetId)
      const w = item.size?.width ?? def.width
      const d = item.size?.depth ?? def.depth
      const rot = item.placement.rotationDeg ?? 0
      expect(
        isObbClearInRoom(
          item.placement.position[0],
          item.placement.position[1],
          w,
          d,
          rot,
          room.polygon,
          POLISH_WALLS,
        ),
        `${item.id} must stay strictly inside room ${room.name}`,
      ).toBe(true)
      const corners = computeCenteredObbCorners(
        item.placement.position[0],
        item.placement.position[1],
        w,
        d,
        rot,
      )
      for (const [cx, cy] of corners) {
        expect(cx).toBeGreaterThanOrEqual(150)
        expect(cx).toBeLessThanOrEqual(5570)
        expect(cy).toBeGreaterThanOrEqual(150)
        expect(cy).toBeLessThanOrEqual(8350)
      }
    }
  })

  it('furnishEmptyTwin3dRooms 在窄长卧室支持 0°/90°/180°/270° OBB 靠墙摆放并完整置入床与床头柜', () => {
    const narrowRoom: Twin3dRoomSpec = {
      id: 'narrow_bed',
      name: '窄次卧',
      type: 'bedroom',
      polygon: [
        [150, 150],
        [2450, 150],
        [2450, 3650],
        [150, 3650],
      ],
    }
    const walls: Twin3dWallSpec[] = [
      { id: 'w1', start: [0, 0], end: [2600, 0], type: 'exterior', thickness: 300 },
      { id: 'w2', start: [2600, 0], end: [2600, 3800], type: 'exterior', thickness: 300 },
      { id: 'w3', start: [2600, 3800], end: [0, 3800], type: 'exterior', thickness: 300 },
      { id: 'w4', start: [0, 3800], end: [0, 0], type: 'exterior', thickness: 300 },
    ]
    const openings: Twin3dOpeningSpec[] = [
      { id: 'op1', wallId: 'w3', type: 'interior_door', offsetAlongWall: 1900, width: 800 },
    ]
    const placed = furnishEmptyTwin3dRooms([narrowRoom], walls, openings, [])
    expect(placed.some((f) => f.assetId === 'bed_single')).toBe(true)
    for (const item of placed) {
      if (item.placement.mode !== 'world') continue
      const w = item.size?.width ?? 900
      const d = item.size?.depth ?? 900
      const rot = item.placement.rotationDeg ?? 0
      expect(
        isObbClearInRoom(
          item.placement.position[0],
          item.placement.position[1],
          w,
          d,
          rot,
          narrowRoom.polygon,
          walls,
        ),
      ).toBe(true)
    }
  })

  it('Issue #648：新增 3 款大平层白模与餐岛一体 / 镜柜具备精确默认平面尺寸与物理区间护栏', () => {
    expect(getDefaultFurnitureFootprint('elevator_door')).toMatchObject({
      width: 1360,
      depth: 180,
      wallBacked: true,
    })
    expect(getDefaultFurnitureFootprint('closet_island')).toMatchObject({
      width: 1650,
      depth: 820,
    })
    expect(getDefaultFurnitureFootprint('activity_table')).toMatchObject({
      width: 2200,
      depth: 960,
      minWidth: 1500,
      maxWidth: 3600,
    })
    expect(getDefaultFurnitureFootprint('island_dining_combo')).toMatchObject({
      width: 2800,
      depth: 900,
    })
    expect(getDefaultFurnitureFootprint('mirror_cabinet')).toMatchObject({
      width: 900,
      depth: 160,
      wallBacked: true,
    })
    expect(clampParsedFurnitureSize('activity_table', { width: 2400, depth: 1000 })).toEqual({
      width: 2400,
      depth: 1000,
    })
    expect(clampParsedFurnitureSize('elevator_door', { width: 600, depth: 500 })).toEqual({
      width: 950,
      depth: 320,
    })
  })

  it('Issue #685：新增 5 款 160㎡ 大平层 Blender 精模家具具备精确默认尺寸与区间护栏', () => {
    expect(getDefaultFurnitureFootprint('screen_partition')).toMatchObject({
      width: 1200,
      depth: 140,
    })
    expect(getDefaultFurnitureFootprint('bay_window_seat')).toMatchObject({
      width: 2200,
      depth: 900,
      wallBacked: true,
    })
    expect(getDefaultFurnitureFootprint('shared_long_desk')).toMatchObject({
      width: 2600,
      depth: 720,
      minWidth: 1800,
      maxWidth: 3800,
    })
    expect(getDefaultFurnitureFootprint('glass_display_cabinet')).toMatchObject({
      width: 1200,
      depth: 420,
      wallBacked: true,
    })
    expect(getDefaultFurnitureFootprint('balcony_planter_strip')).toMatchObject({
      width: 3200,
      depth: 450,
      wallBacked: true,
    })
    expect(clampParsedFurnitureSize('shared_long_desk', { width: 2600, depth: 720 })).toEqual({
      width: 2600,
      depth: 720,
    })
    expect(clampParsedFurnitureSize('balcony_planter_strip', { width: 800, depth: 900 })).toEqual({
      width: 1200,
      depth: 750,
    })
  })
})
