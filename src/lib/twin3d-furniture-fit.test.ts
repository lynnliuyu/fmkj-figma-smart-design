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

import {
  makeInspectedSheet,
  openingRows,
  rectRoomRows,
  rectRoomSpec,
  rectWalls,
  wallRows,
  worldFurnRows,
  worldFurnSpec,
} from '@/test-utils/twin3d-fixtures'

const POLISH_WALLS: Twin3dWallSpec[] = wallRows(`
  W_1 0 0 5720 0 exterior 300 2800
  W_2 5720 0 5720 8500 exterior 300 2800
  W_3 0 8500 5720 8500 exterior 300 2800
  W_4 0 0 0 8500 exterior 300 2800
  W_5 0 2965 5720 2965 interior 130 2800
  W_6 0 4480 2000 4480 partition 120 2800
  W_7 0 5420 2000 5420 partition 120 2800
  W_8 2000 4480 2000 6170 partition 120 2800
  W_9 2000 6170 2955 6170 partition 120 2800
  W_10 2955 2965 2955 8500 interior 150 2800
  W_11 2955 5120 5720 5120 partition 120 2800
  W_12 5205 2965 5205 5120 partition 120 2800
`)

const POLISH_OPENINGS = openingRows(`
  OP_1 W_1 standard_window 2630 1500
  OP_3 W_3 standard_window 1575 850
  OP_4 W_3 standard_window 4040 1000
  OP_5 W_5 interior_door 2490 800
  OP_9 W_10 interior_door 2705 800
`) as Twin3dOpeningSpec[]

const POLISH_ROOMS = rectRoomRows(`
  r_master|主卧|master_bedroom|150 150 2710 2900
  r_living|起居室|living|2710 150 5570 2900
  r_bath|卫生间|bathroom|3030 3030 5145 5060
  r_bed2|次卧2|bedroom|3030 5180 5570 8350
`) as Twin3dRoomSpec[]

describe('Issue #533 Layer 1 & Layer 2 · AI 尺寸提示、护栏校验与 OBB 靠墙防穿墙', () => {
  it('Prompt 明确要求每件家具输出实测 size 及 0/90/180/270 背靠实墙朝向', () => {
    const prompt = buildTwin3dVisionPrompt({
      sheet: makeInspectedSheet({
        id: 'sh1',
        name: '波兰二层',
        fileId: null,
        width: 848,
        height: 1200,
        sourceWidth: 1696,
        sourceHeight: 2400,
      }),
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
        worldFurnSpec('F_20', 'bed_single', 5000, 7070, {
          label: '次卧2单人床',
          roomId: 'r_bed2',
          rotationDeg: 180,
          size: { width: 960, depth: 1950 },
        }),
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
    const rawItems: Twin3dFurnitureSpec[] = worldFurnRows(`
      F_1|bed_master_king|r_master||950 1450|90
      F_6|wardrobe|r_living||4750 410|0
      F_11|bathtub|r_bath||4810 3670|0
      F_19|wardrobe|r_bed2||4730 5430|0
      F_20|bed_guest_minimal|r_bed2||5150 7070|180
    `)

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
    const narrowRoom: Twin3dRoomSpec = rectRoomSpec(
      'narrow_bed',
      '窄次卧',
      'bedroom',
      150,
      150,
      2450,
      3650,
    )
    const walls = rectWalls(2600, 3800, { prefix: 'w', thickness: 300 })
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
