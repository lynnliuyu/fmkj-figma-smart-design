import { describe, expect, it } from 'vitest'
import { buildTwin3dVisionPrompt } from '@/lib/twin3d-vision-core'
import {
  clampOpeningOffsetToWall,
  deduplicateWallOpenings,
  pruneBayWindowOuterDuplicates,
} from '@/lib/twin3d-vision-openings'
import { parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-parse'
import type { Twin3dOpeningSpec, Twin3dRoomSpec, Twin3dWallSpec } from '@/lib/twin3d-payload'

describe('twin3d-vision-openings · AI 门洞越界收敛、同墙重叠去重与飘窗套娃护栏 (#828 / #840)', () => {
  it('clamps opening offsets strictly inside wall span with corner margin', () => {
    // 980mm 入户门放在 3000mm 墙的 120mm 处 -> 必须收回至 >= 490 + 20 = 510mm
    expect(clampOpeningOffsetToWall(120, 3000, 'entry_door', 980)).toBe(510)
    // 860mm 室内门放在 3000mm 墙的 2950mm 处 -> 必须收回至 <= 3000 - 430 - 20 = 2550mm
    expect(clampOpeningOffsetToWall(2950, 3000, 'interior_door', 860)).toBe(2550)
    // 窄墙（墙长 920mm 仅略大于洞宽 900mm）直接居中
    expect(clampOpeningOffsetToWall(100, 920, 'interior_door', 900)).toBe(460)
  })

  it('deduplicates overlapping openings on the same wall by architectural priority while preserving distinct openings', () => {
    const wallLengths = new Map([['W1', 6000]])
    const out = deduplicateWallOpenings(
      [
        { id: 'OP_ARCH', wallId: 'W1', type: 'archway', offsetAlongWall: 1200, width: 920 },
        { id: 'OP_ENTRY', wallId: 'W1', type: 'entry_door', offsetAlongWall: 1280, width: 980 },
        { id: 'OP_WIN', wallId: 'W1', type: 'standard_window', offsetAlongWall: 4200, width: 1600 },
      ],
      wallLengths,
    )

    expect(out.map((o) => o.id)).toEqual(['OP_ENTRY', 'OP_WIN'])
  })

  it('sanitizes duplicate overlapping doors and corner-overflow openings in parseAndAlignTwin3dVisionResult', () => {
    const rawVision = JSON.stringify({
      unit: 'mm',
      walls: [
        { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 240 },
        { id: 'W2', start: [6000, 0], end: [6000, 4500], type: 'exterior', thickness: 240 },
        { id: 'W3', start: [6000, 4500], end: [0, 4500], type: 'exterior', thickness: 240 },
        { id: 'W4', start: [0, 4500], end: [0, 0], type: 'exterior', thickness: 240 },
      ],
      openings: [
        { id: 'O_ENTRY', wallId: 'W1', type: 'entry_door', offsetAlongWall: 120, width: 980 },
        { id: 'O_DUP', wallId: 'W1', type: 'interior_door', offsetAlongWall: 520, width: 860 },
        { id: 'O_WIN', wallId: 'W1', type: 'standard_window', offsetAlongWall: 4200, width: 1600 },
      ],
      rooms: [
        {
          id: 'R1',
          name: '客厅',
          type: 'living',
          polygon: [
            [0, 0],
            [6000, 0],
            [6000, 4500],
            [0, 4500],
          ],
        },
      ],
      furniture: [],
    })

    const shell = parseAndAlignTwin3dVisionResult(rawVision, {
      imageUrl: '/media/test.png',
      sourceWidth: 1200,
      sourceHeight: 900,
      areas: [],
    })

    const w1Openings = shell.openings.filter((o) => o.wallId === 'W1')
    // 重复门 O_DUP 与收回后的 O_ENTRY 重叠而被去重，保留 O_ENTRY + O_WIN
    expect(w1Openings.map((o) => o.type)).toEqual(['entry_door', 'standard_window'])
    const entry = w1Openings.find((o) => o.type === 'entry_door')!
    expect(entry.offsetAlongWall).toBeGreaterThanOrEqual(510)
  })

  it('Issue #840: 彻底清理 94㎡ 实测南向双飘窗外层 2800mm 套娃外墙与 3 处空调板实墙盒，同时将贴靠露台侧壁降级为 1100mm half 栏板并保持 1:1 像素配准', () => {
    const rawBoss94Payload = {
      outerBoundsNorm: {
        west: 443 / 2184,
        east: 1804 / 2184,
        north: 373 / 2400,
        south: 1955 / 2400,
      },
      walls: [
        {
          id: 'W_1',
          start: [55, 631],
          end: [55, 9047],
          type: 'exterior',
          height: 2800,
          thickness: 230,
        },
        {
          id: 'W_2',
          start: [55, 631],
          end: [1646, 631],
          type: 'exterior',
          height: 2800,
          thickness: 200,
        },
        {
          id: 'W_3',
          start: [1646, 25],
          end: [1646, 631],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_4',
          start: [1646, 25],
          end: [3410, 25],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_5',
          start: [3302, 0],
          end: [6463, 0],
          type: 'exterior',
          height: 2800,
          thickness: 238,
        },
        {
          id: 'W_6',
          start: [6350, 0],
          end: [6350, 1221],
          type: 'exterior',
          height: 2800,
          thickness: 144,
        },
        {
          id: 'W_7',
          start: [6380, 1221],
          end: [9624, 1221],
          type: 'exterior',
          height: 2800,
          thickness: 210,
        },
        {
          id: 'W_8',
          start: [9624, 1221],
          end: [9624, 9047],
          type: 'exterior',
          height: 2800,
          thickness: 230,
        },
        {
          id: 'W_9',
          start: [55, 9047],
          end: [3680, 9047],
          type: 'exterior',
          height: 2800,
          thickness: 202,
        },
        {
          id: 'W_10',
          start: [3680, 9047],
          end: [6350, 9047],
          type: 'exterior',
          height: 2800,
          thickness: 202,
        },
        {
          id: 'W_11',
          start: [6350, 9047],
          end: [9624, 9047],
          type: 'exterior',
          height: 2800,
          thickness: 202,
        },
        {
          id: 'W_26',
          start: [3680, 5536],
          end: [3680, 9047],
          type: 'interior',
          height: 2800,
          thickness: 220,
        },
        {
          id: 'W_27',
          start: [6350, 5536],
          end: [6350, 9047],
          type: 'partition',
          height: 2800,
          thickness: 130,
        },
        {
          id: 'W_28',
          start: [40, 9148],
          end: [40, 9687],
          type: 'half',
          height: 1100,
          thickness: 200,
        },
        {
          id: 'W_29',
          start: [0, 9687],
          end: [0, 11207],
          type: 'half',
          height: 1100,
          thickness: 120,
        },
        {
          id: 'W_30',
          start: [0, 11207],
          end: [3720, 11207],
          type: 'half',
          height: 1100,
          thickness: 120,
        },
        {
          id: 'W_31',
          start: [3720, 9687],
          end: [3720, 11207],
          type: 'half',
          height: 1100,
          thickness: 120,
        },
        // 实测线上复现：W_32..W_41（双飘窗外凸 640mm 实墙 + 3 个空调板小方框）
        {
          id: 'W_32',
          start: [3680, 9047],
          end: [3680, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 200,
        },
        {
          id: 'W_33',
          start: [3680, 9687],
          end: [4426, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 216,
        },
        {
          id: 'W_34',
          start: [4426, 9047],
          end: [4426, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_35',
          start: [4426, 9687],
          end: [6024, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 216,
        },
        {
          id: 'W_36',
          start: [6024, 9047],
          end: [6024, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_37',
          start: [6024, 9687],
          end: [6765, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 216,
        },
        {
          id: 'W_38',
          start: [6765, 9047],
          end: [6765, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_39',
          start: [6765, 9687],
          end: [8962, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 216,
        },
        {
          id: 'W_40',
          start: [8962, 9047],
          end: [8962, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 160,
        },
        {
          id: 'W_41',
          start: [8962, 9687],
          end: [9732, 9687],
          type: 'exterior',
          height: 2800,
          thickness: 216,
        },
      ],
      openings: [
        { id: 'OP_2', type: 'entry_door', width: 1000, wallId: 'W_4', offsetAlongWall: 1077 },
        { id: 'OP_5', type: 'sliding_door', width: 2460, wallId: 'W_9', offsetAlongWall: 1740 },
        { id: 'OP_6', type: 'bay_window', width: 1440, wallId: 'W_10', offsetAlongWall: 1545 },
        { id: 'OP_7', type: 'bay_window', width: 2030, wallId: 'W_11', offsetAlongWall: 1514 },
        { id: 'OP_14', type: 'standard_window', width: 1430, wallId: 'W_35', offsetAlongWall: 799 },
        {
          id: 'OP_15',
          type: 'standard_window',
          width: 2020,
          wallId: 'W_39',
          offsetAlongWall: 1098,
        },
      ],
      rooms: [
        {
          id: 'R_LIV',
          name: '客厅',
          type: 'living',
          polygon: [
            [170, 4331],
            [3570, 4331],
            [3570, 8946],
            [170, 8946],
          ],
        },
        {
          id: 'R_BED',
          name: '卧室',
          type: 'bedroom',
          polygon: [
            [3790, 5601],
            [6285, 5601],
            [6285, 8946],
            [3790, 8946],
          ],
        },
        {
          id: 'R_MASTER',
          name: '主卧室',
          type: 'master_bedroom',
          polygon: [
            [6415, 5601],
            [9509, 5601],
            [9509, 8946],
            [6415, 8946],
          ],
        },
        {
          id: 'R_TERRACE',
          name: '露台',
          type: 'terrace',
          polygon: [
            [140, 9148],
            [3580, 9148],
            [3580, 9795],
            [3660, 9795],
            [3660, 11147],
            [60, 11147],
            [60, 9687],
            [140, 9687],
          ],
        },
      ],
      furniture: [],
    }

    const shell = parseAndAlignTwin3dVisionResult(JSON.stringify(rawBoss94Payload), {
      imageUrl: '/api/media/file/std-sheet-my9rnzu6-original.png',
      sourceWidth: 2184,
      sourceHeight: 2400,
      areas: [],
    })

    const wallIds = new Set(shell.walls.map((w) => w.id))
    // W_33..W_41 全部被清理，零 2800mm 空调板实墙盒与外层飘窗套娃墙
    for (const removedId of [
      'W_33',
      'W_34',
      'W_35',
      'W_36',
      'W_37',
      'W_38',
      'W_39',
      'W_40',
      'W_41',
    ]) {
      expect(wallIds.has(removedId), `${removedId} should be pruned`).toBe(false)
    }
    // W_32 紧贴露台西侧，安全降级为 1100mm half 栏板而非 2800mm 实心墙盒
    const w32 = shell.walls.find((w) => w.id === 'W_32')
    expect(w32).toBeDefined()
    expect(w32?.type).toBe('half')
    expect(w32?.height).toBe(1100)

    // OP_14 / OP_15 冗余外窗被清理，保留主外墙上的 OP_6 / OP_7 飘窗
    const opIds = shell.openings.map((o) => o.id)
    expect(opIds).toContain('OP_6')
    expect(opIds).toContain('OP_7')
    expect(opIds).not.toContain('OP_14')
    expect(opIds).not.toContain('OP_15')

    // backdrop2d 按原始仿射比例收敛（maxX: 9732 -> 9624, east: 1804 -> 1789），零像素拉伸漂移
    expect(shell.backdrop2d?.wallBoundsMm?.maxX).toBe(9624)
    expect(shell.backdrop2d?.wallBoundsPx?.east).toBe(1789)
  })

  it('Issue #840: 兼容反向套娃（外凸平行墙放 bay_window、内墙放 archway/standard_window）并零误伤真实阳台/相邻房间', () => {
    const walls: Twin3dWallSpec[] = [
      { id: 'W_N', start: [0, 0], end: [5000, 0], type: 'exterior', height: 2800, thickness: 240 },
      {
        id: 'W_E',
        start: [5000, 0],
        end: [5000, 4000],
        type: 'exterior',
        height: 2800,
        thickness: 240,
      },
      {
        id: 'W_S',
        start: [5000, 4000],
        end: [0, 4000],
        type: 'exterior',
        height: 2800,
        thickness: 240,
      },
      { id: 'W_W', start: [0, 4000], end: [0, 0], type: 'exterior', height: 2800, thickness: 240 },
      // 北侧反向套娃：W_OUT_N 距离 W_N 外凸 600mm 且带 bay_window，而内墙 W_N 带 standard_window
      {
        id: 'W_BAY_L',
        start: [1400, 0],
        end: [1400, -600],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
      {
        id: 'W_OUT_N',
        start: [1400, -600],
        end: [3400, -600],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
      {
        id: 'W_BAY_R',
        start: [3400, -600],
        end: [3400, 0],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
      // 东侧紧邻的真实房间（绝不能被误删）
      {
        id: 'W_BAL_N',
        start: [5000, 0],
        end: [5700, 0],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
      {
        id: 'W_BAL_E',
        start: [5700, 0],
        end: [5700, 3800],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
      {
        id: 'W_BAL_S',
        start: [5700, 3800],
        end: [5000, 3800],
        type: 'exterior',
        height: 2800,
        thickness: 200,
      },
    ]
    const openings: Twin3dOpeningSpec[] = [
      {
        id: 'OP_INNER',
        wallId: 'W_N',
        type: 'standard_window',
        offsetAlongWall: 2400,
        width: 1800,
      },
      {
        id: 'OP_OUTER_BAY',
        wallId: 'W_OUT_N',
        type: 'bay_window',
        offsetAlongWall: 1000,
        width: 1800,
      },
    ]
    const rooms: Twin3dRoomSpec[] = [
      {
        id: 'R_BED',
        name: '卧室',
        type: 'bedroom',
        polygon: [
          [120, 120],
          [4880, 120],
          [4880, 3880],
          [120, 3880],
        ],
      },
      {
        id: 'R_UTIL',
        name: '设备间',
        type: 'utility',
        polygon: [
          [5100, 120],
          [5600, 120],
          [5600, 3700],
          [5100, 3700],
        ],
      },
    ]

    const cleaned = pruneBayWindowOuterDuplicates({ walls, openings, rooms })
    expect(cleaned.prunedWallIds.sort()).toEqual(['W_BAY_L', 'W_BAY_R', 'W_OUT_N'])
    expect(cleaned.prunedOpeningIds).toEqual(['OP_OUTER_BAY'])
    // 内墙原 standard_window 已自动升级为单层 bay_window
    expect(cleaned.openings).toEqual([
      { id: 'OP_INNER', wallId: 'W_N', type: 'bay_window', offsetAlongWall: 2400, width: 1800 },
    ])
    // 东侧真实设备间 3 面墙毫发无损
    expect(cleaned.walls.map((w) => w.id)).toEqual(
      expect.arrayContaining(['W_BAL_N', 'W_BAL_E', 'W_BAL_S']),
    )
  })

  it('Issue #840: 视觉提示词明确约束飘窗单层、空调板禁建实墙盒、厨房内部隔墙必保且去除重复资产清单冗余', () => {
    const prompt = buildTwin3dVisionPrompt({
      sheet: {
        id: 'sh-840',
        name: '94㎡ A户型',
        imageUrl: '/api/media/file/std-sheet-my9rnzu6-original.png',
        fileId: null,
        mediaId: null,
        width: 1200,
        height: 1320,
        x: 0,
        y: 0,
        mmPerUnit: null,
        sourceWidth: 2184,
        sourceHeight: 2400,
        contentBox: null,
      },
      areas: [],
      sourceWidth: 2184,
      sourceHeight: 2400,
    })

    expect(prompt).toContain('飘窗单层与空调板禁建实墙盒')
    expect(prompt).toContain('空调机位/设备平台小方框')
    expect(prompt).toContain('内部局部隔墙必保')
    expect(prompt).toContain('type="partition"')
    // 去除第 5 条中整份 87 资产重复罗列后，单个基础资产 ID 仅在清单中出现 1 次（不再双倍膨胀）
    expect(prompt.split('sofa_curved').length).toBe(2)
    expect(prompt.split('coffee_table_round_set').length).toBe(2)
  })

  it('Issue #840: 完整保留厨房右侧 2200|800 竖向非承重隔墙（上下双短墙或整墙+archway）不被几何解析或去重护栏误删', () => {
    const rawWithKitchenDivider = {
      outerBoundsNorm: { west: 0.2, east: 0.83, north: 0.15, south: 0.82 },
      walls: [
        {
          id: 'W_5',
          start: [3302, 0],
          end: [6463, 0],
          type: 'exterior',
          height: 2800,
          thickness: 238,
        },
        {
          id: 'W_6',
          start: [6350, 0],
          end: [6350, 2588],
          type: 'exterior',
          height: 2800,
          thickness: 144,
        },
        {
          id: 'W_13',
          start: [3410, 0],
          end: [3410, 2588],
          type: 'partition',
          height: 2800,
          thickness: 100,
        },
        {
          id: 'W_17',
          start: [3410, 2588],
          end: [6350, 2588],
          type: 'partition',
          height: 2800,
          thickness: 130,
        },
        // 厨房右侧 2200|800 交界处的上下两段竖向非承重分隔短墙（实测中心线 x=5560，厚 180mm，中间 1000..1830 留 830mm 通行口）
        {
          id: 'W_KIT_TOP',
          start: [5560, 0],
          end: [5560, 1000],
          type: 'partition',
          height: 2800,
          thickness: 180,
        },
        {
          id: 'W_KIT_BOT',
          start: [5560, 1830],
          end: [5560, 2588],
          type: 'partition',
          height: 2800,
          thickness: 180,
        },
      ],
      openings: [
        { id: 'OP_3', wallId: 'W_6', type: 'standard_window', offsetAlongWall: 620, width: 990 },
        { id: 'OP_8', wallId: 'W_13', type: 'sliding_door', offsetAlongWall: 1200, width: 1500 },
      ],
      rooms: [
        {
          id: 'R_KIT',
          name: '厨房',
          type: 'kitchen',
          polygon: [
            [3520, 119],
            [6278, 119],
            [6278, 2523],
            [3520, 2523],
          ],
          isWetArea: true,
        },
      ],
      furniture: [],
    }

    const shell = parseAndAlignTwin3dVisionResult(JSON.stringify(rawWithKitchenDivider), {
      imageUrl: '/api/media/file/std-sheet-my9rnzu6-original.png',
      sourceWidth: 2184,
      sourceHeight: 2400,
      areas: [],
    })

    const wIds = shell.walls.map((w) => w.id)
    expect(wIds).toContain('W_KIT_TOP')
    expect(wIds).toContain('W_KIT_BOT')
    expect(shell.walls.find((w) => w.id === 'W_KIT_TOP')?.type).toBe('partition')
    expect(shell.walls.find((w) => w.id === 'W_KIT_BOT')?.type).toBe('partition')
  })
})
