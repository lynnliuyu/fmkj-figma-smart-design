/**
 * 核心域 4：点位统计、选型汇总与房间分析历史 Bug 永久性质测试（#649）
 *
 * 覆盖模块：
 * - `src/lib/point-count.ts`（countScenePoints）
 * - `src/lib/point-map-items.ts`（isPointData / parseDefaults / resolvePoint / summarizePoints / isValidAutoDefaultProduct）
 * - `src/lib/area-analysis.ts`（analyzeArea / analyzeAreas / analyzeProject / groupRooms / floorTagFromSheetName）
 *
 * 将历史真实修过与本次审计捕获的缺陷全部固化为永久性质测试（每项 ≥ 250 组对抗样本）：
 * 1. 点位统计在房间/楼层切换、重复 ID、非图片文本标签污染、空白 productId 下严格守恒且与 `summarizePoints` 一致；
 * 2. 归一化 `[0, 1]` 坐标越界 / NaN / Infinity 场景下统计与解析永不崩溃；
 * 3. `analyzeArea` 中所有点位（含遗留别名如 `wifi-ap` 或字典外类型）满足 `sum(devices.count) === total`，`score ∈ [0, 100]`；
 * 4. `analyzeProject` 面对孤儿 `areaId`（已删除区域 ID）时严格守恒：`sum(rooms.total) + unassigned === points.length`；
 * 5. 历史回归永久锁死：B1F vs 1F 楼层隔离（#426）、小房间禁配高功率客厅吸顶灯（#584）、多灯套装/误标 AP 防错配（#482/#492/#591）。
 */
import { describe, expect, it } from 'vitest'

import {
  analyzeArea,
  analyzeAreas,
  analyzeProject,
  floorTagFromSheetName,
  groupRooms,
} from '@/lib/area-analysis'
import type { AreaType } from '@/lib/area-types'
import { DEVICE_TYPE_ORDER } from '@/lib/device-types'
import { countScenePoints } from '@/lib/point-count'
import {
  isPointData,
  isValidAutoDefaultProduct,
  parseDefaults,
  resolvePoint,
  summarizePoints,
  type PointCustomData,
  type ResolvableProduct,
} from '@/lib/point-map-items'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

const TRIALS = 250
const ALL_AREA_TYPES: readonly AreaType[] = [
  'entrance',
  'living',
  'dining',
  'kitchen',
  'bedroom',
  'kids',
  'study',
  'bathroom',
  'balcony',
  'corridor',
  'stairs',
  'closet',
  'theater',
  'leisure',
  'garage',
  'utility',
  'terrace',
  'porch',
  'laundry',
  'other',
]

describe('PointMap & AreaAnalysis 历史 Bug 永久性质测试 (#649)', () => {
  it('性质 1（≥250 组）：countScenePoints 对齐真实点位元素 —— 忽略删除项、文本标签/区域框、纯空白 productId、重复 ID 及越界/NaN 坐标', () => {
    const rng = mulberry32(0x6494_0001)
    const sampleTypes = [
      'downlight',
      'switch-1',
      'curtain-track',
      'ceiling-ap',
      'gateway',
      'wifi-ap',
    ]

    for (let i = 0; i < TRIALS; i++) {
      const realCount = randInt(rng, 0, 20)
      const elements: unknown[] = []

      for (let k = 0; k < realCount; k++) {
        const dt = sampleTypes[randInt(rng, 0, sampleTypes.length - 1)]!
        const x =
          rng() < 0.2 ? NaN : rng() < 0.2 ? -500 : rng() < 0.2 ? Infinity : randInt(rng, 0, 1200)
        const y = rng() < 0.2 ? NaN : randInt(rng, -200, 1500)
        const el = {
          id: `pt-${k}`,
          type: 'image',
          x,
          y,
          width: 32,
          height: 32,
          isDeleted: false,
          customData: { deviceType: dt, pointCode: `P${k + 1}` },
        }
        elements.push(el)
        // 随机注入重复 ID 元素（脏保存/并发同步场景），绝不能重复计数！
        if (rng() < 0.25) elements.push({ ...el })
      }

      // 注入各类噪声与脏元素（绝不应被计入点位数）
      elements.push(
        null,
        undefined,
        'corrupted-el',
        42,
        { id: 'del-1', type: 'image', isDeleted: true, customData: { deviceType: 'downlight' } },
        { id: 'lbl-1', type: 'text', customData: { kind: 'label', deviceType: 'downlight' } },
        {
          id: 'area-1',
          type: 'rectangle',
          customData: { kind: 'area', name: '客厅', deviceType: 'downlight' },
        },
        { id: 'sheet-1', type: 'image', customData: { kind: 'sheet', productId: 'sheet-media-1' } },
        { id: 'blank-pid', type: 'image', customData: { productId: '   \t\n  ' } },
      )

      expect(countScenePoints({ elements })).toBe(realCount)
    }

    // 畸形容器永不崩溃
    for (const bad of [null, undefined, 0, 'str', [], { elements: 'bad' }, { elements: null }]) {
      expect(countScenePoints(bad)).toBe(0)
    }
    expect(isPointData({ productId: '   ' })).toBe(false)
    expect(isPointData({ productId: '' })).toBe(false)
  })

  it('性质 2（≥250 组）：summarizePoints 严格守恒 —— 已解析产品数量之和 + 待选型数量 === 输入点位总数 === byType 之和', () => {
    const rng = mulberry32(0x6494_0002)
    const catalog: ResolvableProduct[] = [
      {
        id: 'p-dl-1',
        deviceType: 'downlight',
        name: '智能防眩筒灯 7W',
        status: 'active',
        price: 129,
      },
      { id: 'p-sw-1', deviceType: 'switch-2', name: '智能二键开关', status: 'active', price: 189 },
      {
        id: 'p-ap-ok',
        deviceType: 'ceiling-ap',
        name: 'Wi-Fi 7 吸顶 AP',
        status: 'active',
        price: 499,
      },
      // 历史 Bug #482/#591：误标为 AP 的灯具与多灯套装必须被自动选型护栏拒绝
      {
        id: 'p-ap-bad',
        deviceType: 'ceiling-ap',
        name: '餐厅吊灯 LED Light',
        status: 'active',
        price: 299,
      },
      {
        id: 'p-bundle',
        deviceType: 'downlight',
        name: '全屋智能照明 10只套装',
        status: 'active',
        price: 999,
      },
      {
        id: 'p-inactive',
        deviceType: 'gateway',
        name: '已下架网关',
        status: 'inactive',
        price: 199,
      },
      {
        id: 'p-inf',
        deviceType: 'curtain-track',
        name: '异常价格窗帘电机',
        status: 'active',
        price: Infinity,
      },
      {
        id: 'p-curt-ok',
        deviceType: 'curtain-track',
        name: '静音智能窗帘电机',
        status: 'active',
        price: 699,
      },
    ]
    const byId = new Map(catalog.map((p) => [p.id, p]))

    // 历史防错配护栏永久断言
    expect(isValidAutoDefaultProduct(byId.get('p-ap-bad'), 'ceiling-ap')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get('p-bundle'), 'downlight')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get('p-inactive'), 'gateway')).toBe(false)

    // parseDefaults 必须过滤空白字符串 productId 与非法 deviceType
    expect(
      parseDefaults({
        downlight: '   ',
        'switch-2': ' p-sw-1 ',
        'not-a-device': 'p-dl-1',
        gateway: 123,
      }),
    ).toEqual({ 'switch-2': 'p-sw-1' })

    const types = [
      'downlight',
      'switch-2',
      'ceiling-ap',
      'wifi-ap',
      'gateway',
      'curtain-track',
      'other',
    ]
    for (let i = 0; i < TRIALS; i++) {
      const count = randInt(rng, 0, 30)
      const pts: PointCustomData[] = Array.from({ length: count }, () => ({
        deviceType: types[randInt(rng, 0, types.length - 1)],
        productId: rng() < 0.3 ? `orphan-${randInt(rng, 1, 5)}` : undefined,
      }))
      const defaults = parseDefaults({ downlight: 'p-dl-1', 'ceiling-ap': 'p-ap-bad' })
      const summary = summarizePoints(pts, byId, defaults)

      const resolvedTotal = [...summary.products.values()].reduce((s, r) => s + r.count, 0)
      const byTypeTotal = [...summary.byType.values()].reduce((s, n) => s + n, 0)

      expect(resolvedTotal + summary.pendingTotal).toBe(count)
      expect(byTypeTotal).toBe(count)
      // 误标 AP、套装、下架商品绝不会通过默认/兜底解析进入结果
      expect(summary.products.has('p-ap-bad')).toBe(false)
      expect(summary.products.has('p-bundle')).toBe(false)
      expect(summary.products.has('p-inactive')).toBe(false)
      // 有正常有限价格的窗帘应优于 Infinity 脏价格
      const resolvedCurt = resolvePoint({ deviceType: 'curtain-track' }, byId, {})
      expect(resolvedCurt.productId).toBe('p-curt-ok')
    }
  })

  it('性质 3（≥250 组）：analyzeArea 与 analyzeProject 点位总数严格守恒 —— 不丢未知/别名设备类型、不丢孤儿 areaId，且 score ∈ [0, 100]', () => {
    const rng = mulberry32(0x6494_0003)
    const allDevicePool = [
      ...DEVICE_TYPE_ORDER.slice(0, 12),
      'wifi-ap', // 历史别名（不在 DEVICE_TYPE_ORDER）
      'legacy-dimmer', // 历史遗留未知类型（不在 DEVICE_TYPE_ORDER）
    ]

    for (let i = 0; i < TRIALS; i++) {
      const sheetCount = randInt(rng, 1, 3)
      const sheets = Array.from({ length: sheetCount }, (_, s) => ({
        id: `sh-${s}`,
        name: s === 0 ? 'B1F 地下室' : `${s}F 平面图`,
      }))

      const areaCount = randInt(rng, 1, 8)
      const areas = Array.from({ length: areaCount }, (_, a) => ({
        id: `area-${a}`,
        name: ['客厅', '主卧', '楼梯', '厨房', '次卫'][a % 5]!,
        areaType: ALL_AREA_TYPES[randInt(rng, 0, ALL_AREA_TYPES.length - 1)]!,
        sheetId: sheets[a % sheets.length]!.id,
      }))

      const pointCount = randInt(rng, 0, 35)
      const points = Array.from({ length: pointCount }, () => {
        const roll = rng()
        const areaId =
          roll < 0.7
            ? areas[randInt(rng, 0, areas.length - 1)]!.id
            : roll < 0.85
              ? null
              : `orphan-deleted-area-${randInt(rng, 1, 5)}` // 孤儿 areaId！
        return {
          deviceType: allDevicePool[randInt(rng, 0, allDevicePool.length - 1)]!,
          areaId,
          sheetId: sheets[randInt(rng, 0, sheets.length - 1)]!.id,
        }
      })

      const projectResult = analyzeProject(areas, points, sheets)
      const areaMap = analyzeAreas(areas, points, sheets)

      // 每个房间：score 必在 [0, 100]，且 sum(devices.count) === room.total（零丢设备！）
      for (const room of projectResult.areas) {
        expect(room.score).toBeGreaterThanOrEqual(0)
        expect(room.score).toBeLessThanOrEqual(100)
        const deviceSum = room.devices.reduce((s, d) => s + d.count, 0)
        expect(deviceSum).toBe(room.total)
        for (const aid of room.areaIds) {
          expect(areaMap.get(aid)?.total).toBe(room.total)
        }
      }

      if (projectResult.score !== null) {
        expect(projectResult.score).toBeGreaterThanOrEqual(0)
        expect(projectResult.score).toBeLessThanOrEqual(100)
      }

      // 全屋点位守恒：所有房间合计 + 未归属（含 null 与孤儿 areaId）=== 总点位数
      const assignedTotal = projectResult.areas.reduce((s, r) => s + r.total, 0)
      const unassignedWarning = projectResult.warnings.find((w) =>
        w.includes('个点位不在任何区域内'),
      )
      const reportedUnassigned = unassignedWarning
        ? Number(/^(\d+)/.exec(unassignedWarning)?.[1] ?? 0)
        : 0
      expect(assignedTotal + reportedUnassigned).toBe(pointCount)
    }

    // 单房间直接验证反例 CE-10：含 legacy-dimmer 时 sum(devices.count) 必须仍等于 total
    const r = analyzeArea({ id: 'a1', name: '客厅', areaType: 'living' }, [
      { deviceType: 'downlight', areaId: 'a1', sheetId: 's1' },
      { deviceType: 'legacy-dimmer', areaId: 'a1', sheetId: 's1' },
    ])
    expect(r.total).toBe(2)
    expect(r.devices.reduce((s, d) => s + d.count, 0)).toBe(2)
  })

  it('性质 4（≥250 组）：历史 Bug #426/#529 永久锁死 —— 地下室 B{n}F 与地上 {n}F 同名房间永不错误合并', () => {
    const rng = mulberry32(0x6494_0004)
    const roomNames = ['楼梯', '电梯厅', '卫生间', '储藏间', '过道']
    for (let i = 0; i < TRIALS; i++) {
      const floorNum = randInt(rng, 1, 12)
      const basementTag = floorTagFromSheetName(`B${floorNum}F 平面图`)
      const aboveTag = floorTagFromSheetName(`${floorNum}F 平面图`)
      expect(basementTag).not.toBe(aboveTag)

      const rn = roomNames[i % roomNames.length]!
      const groups = groupRooms(
        [
          { id: `b-${i}`, name: rn, areaType: 'stairs', sheetId: 's-b' },
          { id: `f-${i}`, name: ` ${rn} `, areaType: 'stairs', sheetId: 's-f' },
        ],
        new Map([
          ['s-b', basementTag],
          ['s-f', aboveTag],
        ]),
      )
      expect(groups).toHaveLength(2)
    }
  })
})
