import { describe, expect, it } from 'vitest'

import { computePhysicalScaleCorrection } from '@/board/core/scale'
import { buildEeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import {
  calibrateTwin3dGeometryByPhysicalAnchors,
  calibrateTwin3dShellOnRead,
} from '@/lib/twin3d-scale-guard'
import type {
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dShell,
  Twin3dVec2Mm,
} from '@/lib/twin3d-types'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'
import { openingRows, rectPoly, rectWalls, worldFurnRows } from '@/test-utils/twin3d-fixtures'

function polyAreaM2(polygon: readonly Twin3dVec2Mm[]): number {
  let sum = 0
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i]!
    const [x2, y2] = polygon[(i + 1) % polygon.length]!
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2 / 1_000_000
}

function shellTotalRoomAreaM2(shell: Twin3dShell): number {
  return (shell.rooms ?? []).reduce((sum, r) => sum + polyAreaM2(r.polygon), 0)
}

function roomSpanMm(room: Twin3dRoomSpec): { widthMm: number; heightMm: number } {
  const xs = room.polygon.map(([x]) => x)
  const ys = room.polygon.map(([, y]) => y)
  return {
    widthMm: Math.max(...xs) - Math.min(...xs),
    heightMm: Math.max(...ys) - Math.min(...ys),
  }
}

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

/** 构造历史已落盘的 15 房双车库独栋缩水 3D 壳（总面积 ~56㎡，公卫 0.42㎡） */
function makeStoredShrunk15RoomVilla56m2(): Twin3dShell {
  const rooms: Twin3dRoomSpec[] = [
    makeRectRoom('r-garage', '双车库', 'garage', 0, 5200, 3620, 3630), // 13.14㎡
    makeRectRoom('r-living', '客厅', 'living', 3680, 2140, 3220, 2680), // 8.63㎡
    makeRectRoom('r-dining', '餐厅', 'dining', 6960, 2140, 2370, 1990), // 4.72㎡
    makeRectRoom('r-kitchen', '厨房', 'kitchen', 6960, 4210, 2370, 1840), // 4.36㎡
    makeRectRoom('r-master', '主卧', 'master_bedroom', 0, 920, 1920, 2170), // 4.17㎡
    makeRectRoom('r-bed2', '次卧一', 'bedroom', 1990, 920, 1650, 2020), // 3.33㎡
    makeRectRoom('r-bed3', '次卧二', 'bedroom', 9420, 920, 1650, 1960), // 3.23㎡
    makeRectRoom('r-study', '书房', 'study', 9420, 2980, 1590, 1810), // 2.88㎡
    makeRectRoom('r-mbath', '主卫', 'bathroom', 0, 3180, 1410, 1260), // 1.78㎡
    makeRectRoom('r-pbath', '公卫', 'bathroom', 3680, 4900, 640, 660), // 0.42㎡
    makeRectRoom('r-bath3', '客卫', 'bathroom', 9420, 4900, 1010, 1100), // 1.11㎡
    makeRectRoom('r-closet', '衣帽间', 'closet', 1500, 3180, 1320, 1260), // 1.66㎡
    makeRectRoom('r-laundry', '洗衣房', 'laundry', 3680, 5660, 1470, 1320), // 1.94㎡
    makeRectRoom('r-pantry', '储藏间', 'utility', 5240, 5660, 1350, 1260), // 1.70㎡
    makeRectRoom('r-entry', '玄关', 'entry', 3680, 7070, 2450, 1150), // 2.82㎡
  ]
  return {
    walls: rectWalls(11_600, 9_360, { thickness: 240 }),
    openings: openingRows(`
      OP_G W3 garage_door 1800 2900
      OP_D1 W1 interior_door 3000 440
      OP_D2 W2 interior_door 4000 450
    `) as Twin3dOpeningSpec[],
    rooms,
    furniture: worldFurnRows(`
      F_BED|bed_master_king|r-master|主卧大床|900 1800|0
      F_CAR1|car_sedan|r-garage||1200 6200|0
      F_CAR2|car_sedan|r-garage||2600 6200|0
    `),
    backdrop2d: {
      imageUrl: '/api/media/file/villa-15.png',
      sourceWidth: 956,
      sourceHeight: 1200,
      wallBoundsPx: { west: 96, east: 851, north: 252, south: 864 },
      wallBoundsMm: { minX: 0, maxX: 11_600, minY: 0, maxY: 9_360 },
    },
  }
}

/** 构造历史已落盘的 12 房独栋缩水 3D 壳（总面积 ~66㎡，无车库） */
function makeStoredShrunk12RoomVilla66m2(): Twin3dShell {
  const rooms: Twin3dRoomSpec[] = [
    makeRectRoom('r1', '客厅', 'living', 0, 0, 3800, 3200), // 12.16㎡
    makeRectRoom('r2', '餐厅', 'dining', 3800, 0, 2600, 2400), // 6.24㎡
    makeRectRoom('r3', '厨房', 'kitchen', 6400, 0, 2400, 2100), // 5.04㎡
    makeRectRoom('r4', '主卧', 'master_bedroom', 0, 3200, 2500, 3100), // 7.75㎡
    makeRectRoom('r5', '次卧一', 'bedroom', 2500, 3200, 2100, 2700), // 5.67㎡
    makeRectRoom('r6', '次卧二', 'bedroom', 4600, 3200, 2050, 2600), // 5.33㎡
    makeRectRoom('r7', '儿童房', 'bedroom', 6650, 3200, 2000, 2500), // 5.00㎡
    makeRectRoom('r8', '书房', 'study', 0, 6300, 2100, 2400), // 5.04㎡
    makeRectRoom('r9', '主卫', 'bathroom', 2100, 6300, 1200, 2000), // 2.40㎡
    makeRectRoom('r10', '公卫', 'bathroom', 3300, 6300, 1100, 1600), // 1.76㎡
    makeRectRoom('r11', '衣帽间', 'closet', 4400, 6300, 2200, 2100), // 4.62㎡
    makeRectRoom('r12', '玄关走廊', 'hallway', 6600, 6300, 2200, 2270), // 4.99㎡
  ]
  return {
    walls: rectWalls(8_800, 8_600, { thickness: 240 }),
    openings: openingRows(`
      OP_D1 W1 interior_door 2000 540
      OP_D2 W2 interior_door 4200 560
    `) as Twin3dOpeningSpec[],
    rooms,
    backdrop2d: {
      imageUrl: '/api/media/file/villa-12.png',
      sourceWidth: 1200,
      sourceHeight: 900,
      wallBoundsPx: { west: 120, east: 1080, north: 90, south: 810 },
      wallBoundsMm: { minX: 0, maxX: 8_800, minY: 0, maxY: 8_600 },
    },
  }
}

/** 构造 18 房 350㎡ 大平层被缩水识别为 ~249㎡（单间仍大于常规公寓底线但整体缩水 ~29%） */
function makeStoredShrunk18RoomMegaFlat249m2(): Twin3dShell {
  const rooms: Twin3dRoomSpec[] = [
    makeRectRoom('f1', '客厅', 'living', 0, 0, 5900, 5600), // 33.04㎡
    makeRectRoom('f2', '餐厅', 'dining', 5900, 0, 4400, 4600), // 20.24㎡
    makeRectRoom('f3', '中厨', 'kitchen', 10300, 0, 3200, 3400), // 10.88㎡
    makeRectRoom('f4', '西厨', 'kitchen', 13500, 0, 3100, 3200), // 9.92㎡
    makeRectRoom('f5', '主卧', 'master_bedroom', 0, 5600, 4000, 5200), // 20.80㎡
    makeRectRoom('f6', '次卧一', 'bedroom', 4000, 5600, 3600, 4500), // 16.20㎡
    makeRectRoom('f7', '次卧二', 'bedroom', 7600, 5600, 3500, 4400), // 15.40㎡
    makeRectRoom('f8', '儿童房', 'bedroom', 11100, 5600, 3400, 4200), // 14.28㎡
    makeRectRoom('f9', '老人房', 'bedroom', 14500, 5600, 3400, 4000), // 13.60㎡
    makeRectRoom('f10', '书房', 'study', 0, 10800, 3400, 4000), // 13.60㎡
    makeRectRoom('f11', '主卫', 'bathroom', 3400, 10800, 2600, 3600), // 9.36㎡
    makeRectRoom('f12', '次卫一', 'bathroom', 6000, 10800, 2200, 3200), // 7.04㎡
    makeRectRoom('f13', '次卫二', 'bathroom', 8200, 10800, 2100, 3000), // 6.30㎡
    makeRectRoom('f14', '公卫', 'bathroom', 10300, 10800, 2000, 2700), // 5.40㎡
    makeRectRoom('f15', '主卧衣帽间', 'closet', 12300, 10800, 3000, 4000), // 12.00㎡
    makeRectRoom('f16', '玄关', 'entry', 15300, 10800, 3600, 3600), // 12.96㎡
    makeRectRoom('f17', '走廊', 'hallway', 0, 14800, 9000, 2200), // 19.80㎡
    makeRectRoom('f18', '洗衣家政间', 'laundry', 9000, 14800, 3000, 2730), // 8.19㎡
  ]
  return {
    walls: rectWalls(18_900, 17_530, { thickness: 240 }),
    openings: openingRows(`
      OP_D1 W1 interior_door 3000 720
      OP_D2 W2 interior_door 6000 730
    `) as Twin3dOpeningSpec[],
    rooms,
    backdrop2d: {
      imageUrl: '/api/media/file/mega-18.png',
      sourceWidth: 1600,
      sourceHeight: 1500,
      wallBoundsPx: { west: 80, east: 1520, north: 75, south: 1425 },
      wallBoundsMm: { minX: 0, maxX: 18_900, minY: 0, maxY: 17_530 },
    },
  }
}

function makeProjectScene(scaleSource?: 'auto' | 'manual' | null) {
  return {
    elements: [
      {
        id: 'sheet-el-1',
        type: 'image',
        x: 0,
        y: 0,
        width: 956,
        height: 1200,
        fileId: 'file-sheet-1',
        customData: {
          kind: 'sheet',
          sheetId: 'sheet-1',
          name: '一层平面图',
          mmPerUnit: 15.32,
          ...(scaleSource ? { scaleSource } : {}),
        },
      },
    ],
    files: {
      'file-sheet-1': { mimeType: 'image/png', dataURL: '/api/media/file/villa-15.png' },
    },
  }
}

describe('Issue #754 · 3D 读时物理尺度兜底纠偏与严格幂等性', () => {
  it('历史已存 15 房双车库独栋（56㎡ / 公卫 0.42㎡）在读时自动纠偏、锁定 wallBoundsPx 且二次调用严格幂等', () => {
    const stored = makeStoredShrunk15RoomVilla56m2()
    expect(shellTotalRoomAreaM2(stored)).toBeGreaterThan(54)
    expect(shellTotalRoomAreaM2(stored)).toBeLessThan(58)

    // 1. 直接读时纠偏
    const pass1 = calibrateTwin3dShellOnRead(stored, { scaleSource: 'auto' })
    expect(pass1.adjusted).toBe(true)
    expect(pass1.multiplier).toBeGreaterThan(1.7)
    const area1 = shellTotalRoomAreaM2(pass1.shell)
    expect(area1).toBeGreaterThanOrEqual(180)
    expect(area1).toBeLessThanOrEqual(280)

    const garage = pass1.shell.rooms!.find((r) => r.id === 'r-garage')!
    const gSpan = roomSpanMm(garage)
    expect(gSpan.widthMm).toBeGreaterThanOrEqual(5500)
    expect(gSpan.heightMm).toBeGreaterThanOrEqual(5500)

    const pbath = pass1.shell.rooms!.find((r) => r.id === 'r-pbath')!
    expect(polyAreaM2(pbath.polygon)).toBeGreaterThanOrEqual(1.3)

    // wallBoundsPx 100% 锁定不变，wallBoundsMm 等比放大
    expect(pass1.shell.backdrop2d!.wallBoundsPx).toEqual(stored.backdrop2d!.wallBoundsPx)
    expect(pass1.shell.backdrop2d!.wallBoundsMm!.maxX).toBeGreaterThan(19_000)

    // 2. 二次调用严格幂等
    const pass2 = calibrateTwin3dShellOnRead(pass1.shell, { scaleSource: 'auto' })
    expect(pass2.adjusted).toBe(false)
    expect(pass2.multiplier).toBe(1)
    expect(shellTotalRoomAreaM2(pass2.shell)).toBeCloseTo(area1, 6)

    // 3. 经 buildEeveeProjectTwinPayload 下发给工作区与分享端均自动生效且不重复放大
    const payload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-villa-56',
        name: '15 房泳池双车库独栋',
        pointMap: makeProjectScene('auto'),
        twin3d: stored,
      },
      products: [],
      redactForShare: false,
    })
    expect(payload).not.toBeNull()
    const servedArea = shellTotalRoomAreaM2(payload!.shell)
    expect(servedArea).toBeCloseTo(area1, 2)
    expect(payload!.shell.backdrop2d!.wallBoundsPx).toEqual(stored.backdrop2d!.wallBoundsPx)

    const sharePayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-villa-56',
        name: '15 房泳池双车库独栋',
        pointMap: makeProjectScene(null), // 历史未标记 scaleSource 的老项目同样自动纠偏
        twin3d: payload!.shell,
      },
      products: [],
      redactForShare: true,
    })
    expect(shellTotalRoomAreaM2(sharePayload!.shell)).toBeCloseTo(servedArea, 4)
  })

  it('历史已存 12 房独栋（66㎡）读时纠偏恢复合理区间且二次调用严格幂等', () => {
    const stored = makeStoredShrunk12RoomVilla66m2()
    expect(shellTotalRoomAreaM2(stored)).toBeCloseTo(66, 0)

    const pass1 = calibrateTwin3dShellOnRead(stored, { scaleSource: 'auto' })
    expect(pass1.adjusted).toBe(true)
    const area1 = shellTotalRoomAreaM2(pass1.shell)
    expect(area1).toBeGreaterThanOrEqual(145)
    expect(area1).toBeLessThanOrEqual(250)
    expect(pass1.shell.backdrop2d!.wallBoundsPx).toEqual(stored.backdrop2d!.wallBoundsPx)

    const pass2 = calibrateTwin3dShellOnRead(pass1.shell, { scaleSource: 'auto' })
    expect(pass2.adjusted).toBe(false)
    expect(pass2.multiplier).toBe(1)
    expect(shellTotalRoomAreaM2(pass2.shell)).toBeCloseTo(area1, 6)
  })

  it('18 房大平层（350㎡ 被识别成 249㎡）触发多房大宅底线纠偏，恢复合理区间且二次调用严格幂等', () => {
    const stored = makeStoredShrunk18RoomMegaFlat249m2()
    expect(shellTotalRoomAreaM2(stored)).toBeCloseTo(249, 0)

    const pass1 = calibrateTwin3dShellOnRead(stored, { scaleSource: 'auto' })
    expect(pass1.adjusted).toBe(true)
    const area1 = shellTotalRoomAreaM2(pass1.shell)
    expect(area1).toBeGreaterThanOrEqual(290)
    expect(area1).toBeLessThanOrEqual(380)
    expect(pass1.shell.backdrop2d!.wallBoundsPx).toEqual(stored.backdrop2d!.wallBoundsPx)

    const pass2 = calibrateTwin3dShellOnRead(pass1.shell, { scaleSource: 'auto' })
    expect(pass2.adjusted).toBe(false)
    expect(pass2.multiplier).toBe(1)
    expect(shellTotalRoomAreaM2(pass2.shell)).toBeCloseTo(area1, 6)
  })

  it('scaleSource === manual 时 100% 保持原样，绝不改写手动标定项目的 3D 尺寸', () => {
    for (const stored of [
      makeStoredShrunk15RoomVilla56m2(),
      makeStoredShrunk18RoomMegaFlat249m2(),
    ]) {
      const beforeArea = shellTotalRoomAreaM2(stored)
      const direct = calibrateTwin3dShellOnRead(stored, { scaleSource: 'manual' })
      expect(direct.adjusted).toBe(false)
      expect(direct.multiplier).toBe(1)
      expect(shellTotalRoomAreaM2(direct.shell)).toBeCloseTo(beforeArea, 6)

      const payload = buildEeveeProjectTwinPayload({
        project: {
          id: 'proj-manual',
          name: '手动标定项目',
          pointMap: makeProjectScene('manual'),
          twin3d: stored,
        },
        products: [],
        redactForShare: false,
      })
      expect(shellTotalRoomAreaM2(payload!.shell)).toBeCloseTo(beforeArea, 6)
      expect(payload!.shell.backdrop2d!.wallBoundsMm).toEqual(stored.backdrop2d!.wallBoundsMm)
    }
  })

  it('极端单间极窄公卫（520×770mm）与面积上限边界不产生二次漂移，常规示范壳与 110㎡ 公寓零误伤', () => {
    // 1. 单间极窄公卫在一次放大后若仍略窄，不应让已恢复正常的 15 房独栋发生二次放大
    const outlierVilla = makeStoredShrunk15RoomVilla56m2()
    outlierVilla.rooms = outlierVilla.rooms!.map((r) =>
      r.id === 'r-pbath'
        ? makeRectRoom('r-pbath', '公卫', 'bathroom', 3680, 4900, 520, 770)
        : r.id === 'r-mbath' || r.id === 'r-bath3'
          ? makeRectRoom(r.id, r.name, 'closet', 0, 3180, 1410, 1260)
          : r,
    )
    const p1 = calibrateTwin3dShellOnRead(outlierVilla, { scaleSource: 'auto' })
    expect(p1.adjusted).toBe(true)
    const p2 = calibrateTwin3dShellOnRead(p1.shell, { scaleSource: 'auto' })
    expect(p2.adjusted).toBe(false)
    expect(p2.multiplier).toBe(1)

    // 2. 已达 maxSaneAreaM2 上限时绝不强行返回 1.05 倍
    const alreadyHuge = computePhysicalScaleCorrection({
      rooms: [
        { name: '大厅', areaType: 'living', widthMm: 22_000, heightMm: 20_000, areaMm2: 440e6 },
        { name: '主卧', areaType: 'master_bedroom', widthMm: 5000, heightMm: 5000, areaMm2: 25e6 },
        { name: '次卧', areaType: 'bedroom', widthMm: 1800, heightMm: 3000, areaMm2: 5.4e6 },
        { name: '公卫', areaType: 'bathroom', widthMm: 900, heightMm: 1200, areaMm2: 1.08e6 },
      ],
    })
    expect(alreadyHuge.triggered).toBe(false)
    expect(alreadyHuge.multiplier).toBe(1)

    // 3. 缺少 backdrop2d 的老壳同样可安全纠偏且受 78m 跨度护栏保护
    const noBackdrop = { ...makeStoredShrunk12RoomVilla66m2(), backdrop2d: undefined }
    const nb1 = calibrateTwin3dGeometryByPhysicalAnchors({
      walls: noBackdrop.walls,
      openings: noBackdrop.openings,
      rooms: noBackdrop.rooms!,
      furniture: [],
      backdrop2d: undefined,
      scaleSource: 'auto',
    })
    expect(nb1.adjusted).toBe(true)
    const nb2 = calibrateTwin3dGeometryByPhysicalAnchors({
      walls: nb1.walls,
      openings: nb1.openings,
      rooms: nb1.rooms,
      furniture: nb1.furniture,
      backdrop2d: nb1.backdrop2d,
      scaleSource: 'auto',
    })
    expect(nb2.adjusted).toBe(false)
    expect(nb2.multiplier).toBe(1)

    // 4. 示范 3D 壳零误伤
    const demo = createDemoTwin3dShell()
    const demoRes = calibrateTwin3dShellOnRead(demo, { scaleSource: 'auto' })
    expect(demoRes.adjusted).toBe(false)
    expect(demoRes.multiplier).toBe(1)
  })

  it('极小尺度壳体（1000×1000mm 明确双车库 / 触及 78m 跨度上限）二次读时严格幂等，且无 wallBoundsPx 老壳同步缩放 mmPerUnit', () => {
    // 1. Codex 审计反例：仅含 1000×1000mm 明确双车库（首轮直达 6000×6000mm，二次必 multiplier:1, adjusted:false）
    const tinyGarageShell: Twin3dShell = {
      walls: rectWalls(1000, 1000, { thickness: 200 }),
      openings: [],
      rooms: [makeRectRoom('r-g', '双车库', 'garage', 0, 0, 1000, 1000)],
      furniture: [],
    }
    const g1 = calibrateTwin3dShellOnRead(tinyGarageShell, { scaleSource: 'auto' })
    expect(g1.adjusted).toBe(true)
    expect(g1.multiplier).toBe(6)
    const g1Span = roomSpanMm(g1.shell.rooms![0]!)
    expect(g1Span.widthMm).toBe(6000)
    expect(g1Span.heightMm).toBe(6000)

    const g2 = calibrateTwin3dShellOnRead(g1.shell, { scaleSource: 'auto' })
    expect(g2.adjusted).toBe(false)
    expect(g2.multiplier).toBe(1)
    expect(roomSpanMm(g2.shell.rooms![0]!)).toEqual(g1Span)

    // 2. 极窄双车库与外墙触及 78m 跨度护栏上限时，首轮触顶、二次仍严格幂等
    const cappedOuterShell: Twin3dShell = {
      walls: rectWalls(40_000, 40_000, { thickness: 240 }),
      openings: [],
      rooms: [makeRectRoom('r-g2', '双车库', 'garage', 0, 0, 1000, 1000)],
      furniture: [],
    }
    const c1 = calibrateTwin3dShellOnRead(cappedOuterShell, { scaleSource: 'auto' })
    expect(c1.adjusted).toBe(true)
    expect(c1.multiplier).toBeCloseTo(1.95, 2)
    const c2 = calibrateTwin3dShellOnRead(c1.shell, { scaleSource: 'auto' })
    expect(c2.adjusted).toBe(false)
    expect(c2.multiplier).toBe(1)

    const skinnyGarageShell: Twin3dShell = {
      walls: rectWalls(100, 10_000, { thickness: 200 }),
      openings: [],
      rooms: [makeRectRoom('r-g3', '双车库', 'garage', 0, 0, 100, 10_000)],
      furniture: [],
    }
    const s1 = calibrateTwin3dShellOnRead(skinnyGarageShell, { scaleSource: 'auto' })
    expect(s1.adjusted).toBe(true)
    const s2 = calibrateTwin3dShellOnRead(s1.shell, { scaleSource: 'auto' })
    expect(s2.adjusted).toBe(false)
    expect(s2.multiplier).toBe(1)

    // 3. 无 backdrop2d.wallBoundsPx 的早期老壳经读时放大时，sheet.mmPerUnit 同步按 multiplier 缩放保持 2D→3D 对齐
    const legacyNoWallBounds = { ...makeStoredShrunk12RoomVilla66m2(), backdrop2d: undefined }
    const legacyPayload = buildEeveeProjectTwinPayload({
      project: {
        id: 'proj-legacy-mm',
        name: '无 wallBoundsPx 老壳',
        pointMap: makeProjectScene('auto'),
        twin3d: legacyNoWallBounds,
      },
      products: [],
      redactForShare: false,
    })
    expect(legacyPayload?.sheet?.mmPerUnit).toBeGreaterThan(20)
  })
})
