import { describe, expect, it } from 'vitest'

import {
  fillDefaultProducts,
  isValidAutoDefaultProduct,
  mergeAutoSelectedDefaults,
  resolvePoint,
  summarizePoints,
  type ResolvableProduct,
} from '@/lib/point-map-items'
import {
  makeSelectableProduct as prod,
  pipes,
  productRows,
  toResolvableMap,
} from '@/test-utils/domain-fixtures'

import {
  autoSelectProducts,
  isAutoSelectMismatchedProduct,
  isHighPowerLivingCeilingLight,
  isMultiUnitBundleProduct,
  isSmallOrUtilityRoom,
  type SelectableProduct,
} from './auto-select'

const [
  SINGLE_PENDANT,
  BUNDLE_3BED_2LIVING,
  BUNDLE_WHOLE_HOME,
  SINGLE_CEILING,
  FAN_CEILING_LIGHT,
  LINEAR_POWER_SUPPLY,
  REAL_LIGHT_STRIP,
] = productRows(`
  prod-pendant-single | pendant-light | Yeelight 歆盈餐吊灯 L900 | 599
  prod-pendant-bundle | pendant-light | Yeelight YLXDD-0304 超薄无缝贴顶 3室2厅 客厅灯*1+主卧*2+次卧*1+歆盈餐吊灯L900 | 3499
  prod-ceiling-bundle | ceiling-light | Yeelight 全屋灯具套装（含客厅吸顶灯+主卧+次卧） | 2999
  prod-ceiling-single | ceiling-light | Yeelight 纤玉智能吸顶灯 36W | 399
  prod-ceiling-fan    | ceiling-light | 苏米空气循环扇灯Mesh2.0 | 899 | 苏米
  prod-strip-power    | light-strip   | 苏米线性灯一体电源Mesh2.0 | 299 | 苏米
  prod-strip-body     | light-strip   | Yeelight A1 低压智能灯带 2米 | 199
`)

const TIERS = ['economy', 'standard', 'premium'] as const
type RoomCtx = { areaType?: string; name?: string }
const rm = (areaType: string, name: string): RoomCtx => ({ areaType, name })
const LIVING = rm('living', '客厅')
const LAUNDRY = rm('laundry', '洗衣房')
const ENTRANCE = rm('entrance', '玄关')

const selectFor = (
  catalog: SelectableProduct[],
  types: string[],
  tier: (typeof TIERS)[number] = 'standard',
  roomContextsByType?: Record<string, RoomCtx[]>,
) =>
  autoSelectProducts(catalog, types, {
    platform: '米家',
    tier,
    ...(roomContextsByType ? { roomContextsByType } : {}),
  })

const fillFor = (
  defaults: Record<string, string>,
  catalog: SelectableProduct[],
  tier: (typeof TIERS)[number] = 'standard',
  roomContextsByType?: Record<string, RoomCtx[]>,
) =>
  fillDefaultProducts(
    defaults,
    catalog,
    '米家',
    tier,
    roomContextsByType ? { roomContextsByType } : undefined,
  )

const expectResolve = (
  pt: { deviceType: string; productId?: string | null; room?: RoomCtx },
  byId: Map<string, ResolvableProduct>,
  defaults: Record<string, string>,
  productId: string | null,
  source: 'point' | 'default' | 'pending',
) =>
  expect(resolvePoint(pt, byId, defaults)).toEqual({ deviceType: pt.deviceType, productId, source })

describe('P0-2 点位自动选型过滤多空间/多灯全屋组合套装 SKU (#475)', () => {
  it('isMultiUnitBundleProduct 精准识别多室多灯全屋套装与 N 只/盏装及全角加号跨房套餐，同时不误伤正当单品', () => {
    const bundleNames = pipes(
      '三室两厅智能照明套餐 | 客厅灯×1+主卧灯×2+餐吊灯 | 智能开关 5件套 | 筒灯2只装 | 客厅＋卧室套装 | 两盏装客厅吊灯 | 二盏装射灯 | 双只装防眩筒灯 | 射灯 2个装 | 筒灯 4只/盒 | 防眩筒灯×2只 | 客厅与卧室灯具套装 | 客厅吸顶灯+餐吊灯 | Smart Downlight 2-pack',
    )
    const singleNames = pipes(
      '双开零火开关 | 三开面板 | 单火双键 | 人体传感器 | 双头格栅射灯 | 米家智能筒灯2 蓝牙Mesh版 | 客厅/卧室吸顶灯 36W | 杜亚电动窗帘轨道套装 DT82 | 8 路弱电箱理线配线套装 | 鹿客 R1 智能门锁',
    )
    for (const item of [
      BUNDLE_3BED_2LIVING,
      BUNDLE_WHOLE_HOME,
      ...bundleNames.map((name) => ({ name })),
    ]) {
      expect(isMultiUnitBundleProduct(item)).toBe(true)
    }
    for (const item of [
      SINGLE_PENDANT,
      SINGLE_CEILING,
      FAN_CEILING_LIGHT,
      ...singleNames.map((name) => ({ name })),
    ]) {
      expect(isMultiUnitBundleProduct(item)).toBe(false)
    }
  })

  it.each(['筒灯2只装', '客厅＋卧室套装', '两盏装客厅吊灯'])(
    '「%s」作为唯一在售筒灯候选时必须被过滤，autoSelectProducts 不得选入',
    (bundleName) => {
      const onlyBundle = prod(`bundle-${bundleName}`, 'downlight', bundleName, 1299)
      expect(isMultiUnitBundleProduct(onlyBundle)).toBe(true)
      expect(selectFor([onlyBundle], ['downlight'])).toEqual({ chosen: [], missing: ['downlight'] })
    },
  )

  it('autoSelectProducts 与 fillDefaultProducts 绝不把 ¥3,499 全屋套装匹配给单盏吊灯点位', () => {
    const catalog = [
      BUNDLE_3BED_2LIVING,
      SINGLE_PENDANT,
      BUNDLE_WHOLE_HOME,
      FAN_CEILING_LIGHT,
      SINGLE_CEILING,
    ]
    const { chosen } = selectFor(catalog, ['pendant-light', 'ceiling-light'], 'premium')
    expect(chosen.find((c) => c.deviceType === 'pendant-light')?.product.id).toBe(
      'prod-pendant-single',
    )
    expect(chosen.find((c) => c.deviceType === 'ceiling-light')?.product.id).toBe(
      'prod-ceiling-single',
    )
    expect(fillFor({}, catalog)).toMatchObject({
      'pendant-light': 'prod-pendant-single',
      'ceiling-light': 'prod-ceiling-single',
    })
  })

  it('resolvePoint 未配置默认型号兜底时同样跳过全屋套装 SKU；若仅剩全屋套装则留作待选型不误报翻倍价', () => {
    expectResolve(
      { deviceType: 'pendant-light' },
      toResolvableMap([BUNDLE_3BED_2LIVING]),
      {},
      null,
      'pending',
    )
  })
})

describe('SKU 自动选型防错配：拦截灯带纯配件与吸顶灯风扇灯 (#492)', () => {
  it.each(
    pipes(
      '苏米线性灯一体电源Mesh2.0 | 灯带恒压驱动 100W | 24V LED 灯带变压器 | 米家灯带控制器 Mesh2.0 | 线性灯电源控制盒 | Zigbee 灯带调光模块 | 嵌入式无边框线性灯铝槽 2米',
    ),
  )('灯带点位（light-strip）显式排除纯配件词：「%s」', (name) => {
    expect(isAutoSelectMismatchedProduct({ name, deviceType: 'light-strip' })).toBe(true)
    expect(isAutoSelectMismatchedProduct({ name }, 'light-strip')).toBe(true)
  })

  it.each(
    pipes(
      'Yeelight A1 低压智能灯带 2米 | Aqara 流光溢彩灯带 T1 | 米家追光氛围灯带 | 雷士 COB 高显指柔性灯带 5米 | 欧普嵌入式线性灯 24W',
    ),
  )('灯带本体不误杀：「%s」', (name) => {
    expect(isAutoSelectMismatchedProduct({ name, deviceType: 'light-strip' })).toBe(false)
  })

  it.each(
    pipes('苏米空气循环扇灯Mesh2.0 | 雷士隐形风扇灯 42寸 | 米家智能吊扇灯 | 客厅变频循环扇吸顶灯'),
  )('普通吸顶灯（ceiling-light）显式排除风扇/扇灯词：「%s」', (name) => {
    expect(isAutoSelectMismatchedProduct({ name, deviceType: 'ceiling-light' })).toBe(true)
    expect(isAutoSelectMismatchedProduct({ name }, 'ceiling-light')).toBe(true)
  })

  it.each(
    pipes(
      'Yeelight 纤玉智能吸顶灯 36W | 米家智能吸顶灯卧室版 | Aqara 吸顶灯 L1-350 | 客厅/卧室超薄智能吸顶灯',
    ),
  )('普通智能吸顶灯不误杀：「%s」', (name) => {
    expect(isAutoSelectMismatchedProduct({ name, deviceType: 'ceiling-light' })).toBe(false)
  })

  it('库内灯带仅有「苏米线性灯一体电源Mesh2.0 (¥299)」时：autoSelectProducts / fillDefaultProducts / resolvePoint 宁可留「待选型」绝不硬塞电源', () => {
    const only = [LINEAR_POWER_SUPPLY]
    for (const tier of TIERS) {
      expect(selectFor(only, ['light-strip'], tier)).toEqual({
        chosen: [],
        missing: ['light-strip'],
      })
    }
    const defaults = fillFor({}, only)
    expect(defaults['light-strip']).toBeUndefined()

    const byId = toResolvableMap(only)
    expectResolve({ deviceType: 'light-strip' }, byId, {}, null, 'pending')

    const summary = summarizePoints([{ deviceType: 'light-strip' }], byId, defaults)
    expect(summary.products.size).toBe(0)
    expect(summary.pending.get('light-strip')).toBe(1)
    expect(summary.pendingTotal).toBe(1)
  })

  it('库内普通吸顶灯仅有「苏米空气循环扇灯Mesh2.0 (¥899)」时同样不硬塞风扇灯，留作待选型', () => {
    const only = [FAN_CEILING_LIGHT]
    expect(selectFor(only, ['ceiling-light'])).toEqual({ chosen: [], missing: ['ceiling-light'] })
    expect(fillFor({}, only)['ceiling-light']).toBeUndefined()
    expectResolve({ deviceType: 'ceiling-light' }, toResolvableMap(only), {}, null, 'pending')
  })

  it('即使照明主品牌为「苏米」且档次为高端，品牌统一与档位选型也绝不回退选中线性灯电源或空气循环扇灯', () => {
    const catalog = [
      ...productRows(`
        prod-sumi-downlight | downlight | 苏米深防眩智能筒灯 Mesh2.0 | 129 | 苏米
        prod-sumi-spotlight | spotlight | 苏米深度调光射灯 Ultra    | 169 | 苏米
      `),
      LINEAR_POWER_SUPPLY,
      REAL_LIGHT_STRIP,
      FAN_CEILING_LIGHT,
      SINGLE_CEILING,
    ]
    for (const tier of TIERS) {
      const { chosen, missing } = selectFor(
        catalog,
        ['downlight', 'spotlight', 'light-strip', 'ceiling-light'],
        tier,
      )
      expect(missing).toEqual([])
      expect(chosen.find((c) => c.deviceType === 'light-strip')?.product.id).toBe('prod-strip-body')
      expect(chosen.find((c) => c.deviceType === 'ceiling-light')?.product.id).toBe(
        'prod-ceiling-single',
      )
    }
    expect(fillFor({}, catalog, 'premium')).toMatchObject({
      'light-strip': 'prod-strip-body',
      'ceiling-light': 'prod-ceiling-single',
    })
  })

  it('设计师手动指定的单点产品或显式项目默认型号仍被尊重，不被自动选型护栏误拦', () => {
    expectResolve(
      { deviceType: 'ceiling-light', productId: FAN_CEILING_LIGHT.id },
      toResolvableMap([FAN_CEILING_LIGHT]),
      {},
      FAN_CEILING_LIGHT.id,
      'point',
    )
  })

  it('有价的线性灯电源绝不抢占待查价的真实灯带本体，同时兼容 #445 待查价语义', () => {
    const pendingPriceStrip = prod(
      'prod-strip-pending-price',
      'light-strip',
      'Aqara 流光溢彩灯带 T1 2米',
      0,
      { brand: 'Aqara' },
    )
    const { chosen, missing } = selectFor([LINEAR_POWER_SUPPLY, pendingPriceStrip], ['light-strip'])
    expect(missing).toEqual([])
    expect(chosen[0]?.product.id).toBe('prod-strip-pending-price')
  })

  it('历史项目已保存的失效默认型号（灯带→一体电源、吸顶灯→循环扇灯、吊灯→全屋套装）在 fillDefaultProducts / resolvePoint / mergeAutoSelectedDefaults 中绝不沿用 (#492 r2)', () => {
    const downlight = prod('prod-downlight-real', 'downlight', '真智能筒灯 7W', 159)
    const catalog = [
      downlight,
      SINGLE_CEILING,
      FAN_CEILING_LIGHT,
      LINEAR_POWER_SUPPLY,
      BUNDLE_3BED_2LIVING,
    ]
    const legacyDefaults = {
      downlight: downlight.id,
      'ceiling-light': FAN_CEILING_LIGHT.id,
      'light-strip': LINEAR_POWER_SUPPLY.id,
      'pendant-light': BUNDLE_3BED_2LIVING.id,
    }

    const filled = fillFor(legacyDefaults, catalog)
    expect(filled).toMatchObject({ downlight: downlight.id, 'ceiling-light': SINGLE_CEILING.id })
    expect(filled['light-strip']).toBeUndefined()
    expect(filled['pendant-light']).toBeUndefined()

    const byId = toResolvableMap(catalog)
    expect(isValidAutoDefaultProduct(byId.get(FAN_CEILING_LIGHT.id), 'ceiling-light')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get(LINEAR_POWER_SUPPLY.id), 'light-strip')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get(SINGLE_CEILING.id), 'ceiling-light')).toBe(true)

    expectResolve({ deviceType: 'light-strip' }, byId, legacyDefaults, null, 'pending')
    expectResolve(
      { deviceType: 'ceiling-light' },
      byId,
      legacyDefaults,
      SINGLE_CEILING.id,
      'default',
    )

    const summary = summarizePoints(
      [{ deviceType: 'downlight' }, { deviceType: 'ceiling-light' }, { deviceType: 'light-strip' }],
      byId,
      legacyDefaults,
    )
    const totalPrice = [...summary.products.entries()].reduce(
      (sum, [pid, row]) => sum + (byId.get(pid)?.price ?? 0) * row.count,
      0,
    )
    expect(totalPrice).toBe(159 + 399)
    expect(summary.pending.get('light-strip')).toBe(1)
    expect(summary.pendingTotal).toBe(1)

    const merged = mergeAutoSelectedDefaults(
      legacyDefaults,
      byId,
      [{ deviceType: 'ceiling-light', product: SINGLE_CEILING }],
      ['light-strip'],
    )
    expect(merged.defaults['ceiling-light']).toBe(SINGLE_CEILING.id)
    expect(merged.defaults['light-strip']).toBeUndefined()
    expect(merged.cleared).toEqual(['light-strip'])
    expect(merged.persisted['light-strip']).toBeNull()
  })
})

describe('Issue #584：小空间/功能间禁止默认匹配大功率客厅主吸顶灯（>=80W / 客厅灯）', () => {
  const [LIVING_160W_CEILING, SMALL_24W_CEILING] = productRows(`
    prod-yeelight-160w-living | ceiling-light | Yeelight YLXDD-0292 160W 客厅灯 | 899
    prod-yeelight-24w-small   | ceiling-light | Yeelight 纤玉智能吸顶灯 24W      | 229
  `)

  it('准确识别大功率客厅主灯与小空间/功能间，不误杀常规中小功率通用吸顶灯', () => {
    for (const item of [
      LIVING_160W_CEILING,
      { name: '米家智能吸顶灯 96W' },
      { name: 'Aqara 客厅主吸顶灯 60W' },
    ]) {
      expect(isHighPowerLivingCeilingLight(item)).toBe(true)
    }
    for (const item of [SMALL_24W_CEILING, SINGLE_CEILING, { name: '客厅/卧室吸顶灯 36W' }]) {
      expect(isHighPowerLivingCeilingLight(item)).toBe(false)
    }

    for (const entry of pipes(
      'laundry:洗衣房 | utility:储藏间 | other:家政间 | bathroom:主卫 | balcony:阳台 | corridor:过道 | entrance:玄关 | closet:衣帽间 | other:Despensa | other:Lavadero',
    )) {
      const [areaType, name] = entry.split(':')
      const room = rm(areaType, name)
      expect(isSmallOrUtilityRoom(room), JSON.stringify(room)).toBe(true)
      expect(
        isAutoSelectMismatchedProduct(LIVING_160W_CEILING, 'ceiling-light', { room }),
        name,
      ).toBe(true)
      expect(
        isAutoSelectMismatchedProduct(SMALL_24W_CEILING, 'ceiling-light', { room }),
        name,
      ).toBe(false)
    }

    expect(isSmallOrUtilityRoom(LIVING)).toBe(false)
    expect(
      isAutoSelectMismatchedProduct(LIVING_160W_CEILING, 'ceiling-light', { room: LIVING }),
    ).toBe(false)
  })

  it('洗衣房/储藏间自动选型绝不匹配 160W ¥899 客厅灯；仅有大客厅灯时留待选型', () => {
    const { chosen } = selectFor(
      [SMALL_24W_CEILING, SINGLE_CEILING, LIVING_160W_CEILING],
      ['ceiling-light'],
      'premium',
      {
        'ceiling-light': [LAUNDRY, rm('utility', '储藏间')],
      },
    )
    expect(chosen).toHaveLength(1)
    expect(chosen[0]!.product.id).not.toBe(LIVING_160W_CEILING.id)

    expect(
      selectFor([LIVING_160W_CEILING], ['ceiling-light'], 'standard', {
        'ceiling-light': [LAUNDRY],
      }),
    ).toEqual({
      chosen: [],
      missing: ['ceiling-light'],
    })

    const livingOnly = selectFor(
      [SMALL_24W_CEILING, LIVING_160W_CEILING],
      ['ceiling-light'],
      'premium',
      { 'ceiling-light': [LIVING] },
    )
    expect(livingOnly.chosen[0]!.product.id).toBe(LIVING_160W_CEILING.id)
  })

  it('resolvePoint 与 fillDefaultProducts 在项目默认已设为 160W 客厅灯时仍保护洗衣房/储藏间不误配', () => {
    const pair = [LIVING_160W_CEILING, SMALL_24W_CEILING]
    const byId = toResolvableMap(pair)
    const defaultsWithLivingLamp = { 'ceiling-light': LIVING_160W_CEILING.id }

    expectResolve(
      { deviceType: 'ceiling-light', room: LIVING },
      byId,
      defaultsWithLivingLamp,
      LIVING_160W_CEILING.id,
      'default',
    )
    expectResolve(
      { deviceType: 'ceiling-light', room: LAUNDRY },
      byId,
      defaultsWithLivingLamp,
      SMALL_24W_CEILING.id,
      'default',
    )
    expectResolve(
      { deviceType: 'ceiling-light', productId: LIVING_160W_CEILING.id, room: LAUNDRY },
      byId,
      defaultsWithLivingLamp,
      LIVING_160W_CEILING.id,
      'point',
    )
    expect(
      fillFor(defaultsWithLivingLamp, pair, 'standard', {
        'ceiling-light': [rm('utility', '储藏间')],
      })['ceiling-light'],
    ).toBe(SMALL_24W_CEILING.id)
  })
})

describe('Issue #691 P2: 室内监控自动选型排除室外/户外/枪机并优先室内云台/画屏/看护款', () => {
  const [
    OUTDOOR_TRIPLE_CAM,
    OUTDOOR_BULLET_CAM,
    INDOOR_PLAIN_CAM,
    INDOOR_PTZ_CAM,
    INDOOR_SCREEN_CAM,
  ] = productRows(`
      prod-cam-outdoor-4pro | camera | 小米智能室外摄像机 4 Pro 三摄变焦版 | 449 | 小米 | 米家 | XIAOMI-CAMERA-4PRO-3LENS-ZOOM
      prod-cam-bullet       | camera | 萤石 H3 户外高清枪机                 | 299 | 萤石 | 通用 | EZVIZ-H3-BULLET
      prod-cam-plain        | camera | 小米智能摄像机 C700                  | 349 | 小米 | 米家 | XIAOMI-C700
      prod-cam-ptz          | camera | 小米智能摄像机 3 云台版              | 249 | 小米 | 米家 | XIAOMI-CAM3-PTZ
      prod-cam-screen       | camera | 小米智能画屏看护摄像机               | 399 | 小米 | 米家 | XIAOMI-CAM-SCREEN
    `)

  it('客厅/玄关等室内区域排除室外三摄与枪机，优先选中云台/画屏/看护摄像机', () => {
    const catalog = [
      OUTDOOR_TRIPLE_CAM,
      OUTDOOR_BULLET_CAM,
      INDOOR_PLAIN_CAM,
      INDOOR_PTZ_CAM,
      INDOOR_SCREEN_CAM,
    ]
    expect(isAutoSelectMismatchedProduct(OUTDOOR_TRIPLE_CAM, 'camera', { room: LIVING })).toBe(true)
    expect(isAutoSelectMismatchedProduct(OUTDOOR_BULLET_CAM, 'camera', { room: ENTRANCE })).toBe(
      true,
    )
    expect(isAutoSelectMismatchedProduct(INDOOR_PTZ_CAM, 'camera', { room: LIVING })).toBe(false)

    for (const tier of TIERS) {
      const { chosen } = selectFor(catalog, ['camera'], tier, { camera: [ENTRANCE, LIVING] })
      expect(chosen).toHaveLength(1)
      expect([INDOOR_PTZ_CAM.id, INDOOR_SCREEN_CAM.id]).toContain(chosen[0]!.product.id)
      expect(chosen[0]!.product.id).not.toBe(OUTDOOR_TRIPLE_CAM.id)
    }

    expect(selectFor([OUTDOOR_TRIPLE_CAM], ['camera'], 'standard', { camera: [LIVING] })).toEqual({
      chosen: [],
      missing: ['camera'],
    })
  })

  it('庭院/露台/门外/室外/车库外等纯室外区域允许并优先选择室外监控', () => {
    const catalog = [OUTDOOR_TRIPLE_CAM, INDOOR_PTZ_CAM]
    for (const room of [
      rm('courtyard', '庭院'),
      rm('terrace', '露台'),
      { name: '门外' },
      { name: '室外走廊' },
      { name: '车库外' },
    ]) {
      expect(isAutoSelectMismatchedProduct(OUTDOOR_TRIPLE_CAM, 'camera', { room })).toBe(false)
      expect(
        selectFor(catalog, ['camera'], 'standard', { camera: [room] }).chosen[0]?.product.id,
      ).toBe(OUTDOOR_TRIPLE_CAM.id)
    }
  })

  it('resolvePoint 与 fillDefaultProducts 自动替换历史误存的室外监控默认项，同时保留设计师手工指定', () => {
    const catalog = [OUTDOOR_TRIPLE_CAM, INDOOR_PTZ_CAM]
    const byId = toResolvableMap(catalog)
    const staleDefaults = { camera: OUTDOOR_TRIPLE_CAM.id }

    expectResolve(
      { deviceType: 'camera', room: LIVING },
      byId,
      staleDefaults,
      INDOOR_PTZ_CAM.id,
      'default',
    )
    expectResolve(
      { deviceType: 'camera', productId: OUTDOOR_TRIPLE_CAM.id, room: LIVING },
      byId,
      staleDefaults,
      OUTDOOR_TRIPLE_CAM.id,
      'point',
    )
    expect(fillFor(staleDefaults, catalog, 'standard', { camera: [ENTRANCE] }).camera).toBe(
      INDOOR_PTZ_CAM.id,
    )
  })
})
