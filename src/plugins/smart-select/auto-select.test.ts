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
  autoSelectProducts,
  isAutoSelectMismatchedProduct,
  isHighPowerLivingCeilingLight,
  isMultiUnitBundleProduct,
  isSmallOrUtilityRoom,
  type SelectableProduct,
} from './auto-select'

const SINGLE_PENDANT: SelectableProduct = {
  id: 'prod-pendant-single',
  name: 'Yeelight 歆盈餐吊灯 L900',
  price: 599,
  status: 'active',
  deviceType: 'pendant-light',
  platforms: ['米家'],
  brand: { name: '易来/yeelight' },
  image: { url: '/media/pendant-single.png' },
}

const BUNDLE_3BED_2LIVING: SelectableProduct = {
  id: 'prod-pendant-bundle',
  name: 'Yeelight YLXDD-0304 超薄无缝贴顶 3室2厅 客厅灯*1+主卧*2+次卧*1+歆盈餐吊灯L900',
  price: 3499,
  status: 'active',
  deviceType: 'pendant-light',
  platforms: ['米家'],
  brand: { name: '易来/yeelight' },
  image: { url: '/media/pendant-bundle.png' },
}

const BUNDLE_WHOLE_HOME: SelectableProduct = {
  id: 'prod-ceiling-bundle',
  name: 'Yeelight 全屋灯具套装（含客厅吸顶灯+主卧+次卧）',
  price: 2999,
  status: 'active',
  deviceType: 'ceiling-light',
  platforms: ['米家'],
  brand: { name: '易来/yeelight' },
  image: { url: '/media/ceiling-bundle.png' },
}

const SINGLE_CEILING: SelectableProduct = {
  id: 'prod-ceiling-single',
  name: 'Yeelight 纤玉智能吸顶灯 36W',
  price: 399,
  status: 'active',
  deviceType: 'ceiling-light',
  platforms: ['米家'],
  brand: { name: '易来/yeelight' },
  image: { url: '/media/ceiling-single.png' },
}

const FAN_CEILING_LIGHT: SelectableProduct = {
  id: 'prod-ceiling-fan',
  name: '苏米空气循环扇灯Mesh2.0',
  price: 899,
  status: 'active',
  deviceType: 'ceiling-light',
  platforms: ['米家'],
  brand: { name: '苏米' },
  image: { url: '/media/ceiling-fan.png' },
}

const LINEAR_POWER_SUPPLY: SelectableProduct = {
  id: 'prod-strip-power',
  name: '苏米线性灯一体电源Mesh2.0',
  price: 299,
  status: 'active',
  deviceType: 'light-strip',
  platforms: ['米家'],
  brand: { name: '苏米' },
  image: { url: '/media/strip-power.png' },
}

const REAL_LIGHT_STRIP: SelectableProduct = {
  id: 'prod-strip-body',
  name: 'Yeelight A1 低压智能灯带 2米',
  price: 199,
  status: 'active',
  deviceType: 'light-strip',
  platforms: ['米家'],
  brand: { name: '易来/yeelight' },
  image: { url: '/media/strip-body.png' },
}

describe('P0-2 点位自动选型过滤多空间/多灯全屋组合套装 SKU (#475)', () => {
  it('isMultiUnitBundleProduct 精准识别多室多灯全屋套装与 N 只/盏装及全角加号跨房套餐，同时不误伤正当单品', () => {
    expect(isMultiUnitBundleProduct(BUNDLE_3BED_2LIVING)).toBe(true)
    expect(isMultiUnitBundleProduct(BUNDLE_WHOLE_HOME)).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '三室两厅智能照明套餐' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '客厅灯×1+主卧灯×2+餐吊灯' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '智能开关 5件套' })).toBe(true)
    // r1 复审边界：2 只/两盏装、全角加号跨房套装、多灯加号组合、英文多件装
    expect(isMultiUnitBundleProduct({ name: '筒灯2只装' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '客厅＋卧室套装' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '两盏装客厅吊灯' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '二盏装射灯' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '双只装防眩筒灯' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '射灯 2个装' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '筒灯 4只/盒' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '防眩筒灯×2只' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '客厅与卧室灯具套装' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: '客厅吸顶灯+餐吊灯' })).toBe(true)
    expect(isMultiUnitBundleProduct({ name: 'Smart Downlight 2-pack' })).toBe(true)

    // 单点位单件商品或单点位配套件必须保留（绝不误杀）
    expect(isMultiUnitBundleProduct(SINGLE_PENDANT)).toBe(false)
    expect(isMultiUnitBundleProduct(SINGLE_CEILING)).toBe(false)
    expect(isMultiUnitBundleProduct(FAN_CEILING_LIGHT)).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '双开零火开关' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '三开面板' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '单火双键' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '人体传感器' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '双头格栅射灯' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '米家智能筒灯2 蓝牙Mesh版' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '客厅/卧室吸顶灯 36W' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '杜亚电动窗帘轨道套装 DT82' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '8 路弱电箱理线配线套装' })).toBe(false)
    expect(isMultiUnitBundleProduct({ name: '鹿客 R1 智能门锁' })).toBe(false)
  })

  it.each(['筒灯2只装', '客厅＋卧室套装', '两盏装客厅吊灯'])(
    '「%s」作为唯一在售筒灯候选时必须被过滤，autoSelectProducts 不得选入',
    (bundleName) => {
      const onlyBundle: SelectableProduct = {
        id: `bundle-${bundleName}`,
        name: bundleName,
        price: 1299,
        status: 'active',
        deviceType: 'downlight',
        platforms: ['米家'],
        brand: { name: '易来/yeelight' },
        image: { url: '/media/bundle.png' },
      }
      expect(isMultiUnitBundleProduct(onlyBundle)).toBe(true)
      const { chosen, missing } = autoSelectProducts([onlyBundle], ['downlight'], {
        platform: '米家',
        tier: 'standard',
      })
      expect(chosen).toEqual([])
      expect(missing).toEqual(['downlight'])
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

    const { chosen } = autoSelectProducts(catalog, ['pendant-light', 'ceiling-light'], {
      platform: '米家',
      tier: 'premium',
    })
    const pendant = chosen.find((c) => c.deviceType === 'pendant-light')
    const ceiling = chosen.find((c) => c.deviceType === 'ceiling-light')
    expect(pendant?.product.id).toBe('prod-pendant-single')
    expect(ceiling?.product.id).toBe('prod-ceiling-single')

    const defaults = fillDefaultProducts({}, catalog, '米家', 'standard')
    expect(defaults['pendant-light']).toBe('prod-pendant-single')
    expect(defaults['ceiling-light']).toBe('prod-ceiling-single')
  })

  it('resolvePoint 未配置默认型号兜底时同样跳过全屋套装 SKU；若仅剩全屋套装则留作待选型不误报翻倍价', () => {
    const onlyBundle = new Map<string, ResolvableProduct>([
      [
        BUNDLE_3BED_2LIVING.id,
        {
          id: BUNDLE_3BED_2LIVING.id,
          deviceType: 'pendant-light',
          name: BUNDLE_3BED_2LIVING.name,
          status: 'active',
          price: BUNDLE_3BED_2LIVING.price,
          image: BUNDLE_3BED_2LIVING.image,
        },
      ],
    ])
    expect(resolvePoint({ deviceType: 'pendant-light' }, onlyBundle, {})).toEqual({
      deviceType: 'pendant-light',
      productId: null,
      source: 'pending',
    })
  })
})

describe('SKU 自动选型防错配：拦截灯带纯配件与吸顶灯风扇灯 (#492)', () => {
  it.each([
    '苏米线性灯一体电源Mesh2.0',
    '灯带恒压驱动 100W',
    '24V LED 灯带变压器',
    '米家灯带控制器 Mesh2.0',
    '线性灯电源控制盒',
    'Zigbee 灯带调光模块',
    '嵌入式无边框线性灯铝槽 2米',
  ])('灯带点位（light-strip）显式排除纯配件词：「%s」', (accessoryName) => {
    expect(isAutoSelectMismatchedProduct({ name: accessoryName, deviceType: 'light-strip' })).toBe(
      true,
    )
    expect(isAutoSelectMismatchedProduct({ name: accessoryName }, 'light-strip')).toBe(true)
  })

  it.each([
    'Yeelight A1 低压智能灯带 2米',
    'Aqara 流光溢彩灯带 T1',
    '米家追光氛围灯带',
    '雷士 COB 高显指柔性灯带 5米',
    '欧普嵌入式线性灯 24W',
  ])('灯带本体不误杀：「%s」', (stripName) => {
    expect(isAutoSelectMismatchedProduct({ name: stripName, deviceType: 'light-strip' })).toBe(
      false,
    )
  })

  it.each([
    '苏米空气循环扇灯Mesh2.0',
    '雷士隐形风扇灯 42寸',
    '米家智能吊扇灯',
    '客厅变频循环扇吸顶灯',
  ])('普通吸顶灯（ceiling-light）显式排除风扇/扇灯词：「%s」', (fanLampName) => {
    expect(isAutoSelectMismatchedProduct({ name: fanLampName, deviceType: 'ceiling-light' })).toBe(
      true,
    )
    expect(isAutoSelectMismatchedProduct({ name: fanLampName }, 'ceiling-light')).toBe(true)
  })

  it.each([
    'Yeelight 纤玉智能吸顶灯 36W',
    '米家智能吸顶灯卧室版',
    'Aqara 吸顶灯 L1-350',
    '客厅/卧室超薄智能吸顶灯',
  ])('普通智能吸顶灯不误杀：「%s」', (ceilingName) => {
    expect(isAutoSelectMismatchedProduct({ name: ceilingName, deviceType: 'ceiling-light' })).toBe(
      false,
    )
  })

  it('库内灯带仅有「苏米线性灯一体电源Mesh2.0 (¥299)」时：autoSelectProducts / fillDefaultProducts / resolvePoint 宁可留「待选型」绝不硬塞电源', () => {
    const onlyPowerSupply = [LINEAR_POWER_SUPPLY]

    for (const tier of ['economy', 'standard', 'premium'] as const) {
      const { chosen, missing } = autoSelectProducts(onlyPowerSupply, ['light-strip'], {
        platform: '米家',
        tier,
      })
      expect(chosen).toEqual([])
      expect(missing).toEqual(['light-strip'])
    }

    const defaults = fillDefaultProducts({}, onlyPowerSupply, '米家', 'standard')
    expect(defaults['light-strip']).toBeUndefined()

    const byId = new Map<string, ResolvableProduct>([
      [
        LINEAR_POWER_SUPPLY.id,
        {
          id: LINEAR_POWER_SUPPLY.id,
          deviceType: 'light-strip',
          name: LINEAR_POWER_SUPPLY.name,
          status: 'active',
          price: LINEAR_POWER_SUPPLY.price,
          image: LINEAR_POWER_SUPPLY.image,
        },
      ],
    ])
    expect(resolvePoint({ deviceType: 'light-strip' }, byId, {})).toEqual({
      deviceType: 'light-strip',
      productId: null,
      source: 'pending',
    })

    const summary = summarizePoints([{ deviceType: 'light-strip' }], byId, defaults)
    expect(summary.products.size).toBe(0)
    expect(summary.pending.get('light-strip')).toBe(1)
    expect(summary.pendingTotal).toBe(1)
  })

  it('库内普通吸顶灯仅有「苏米空气循环扇灯Mesh2.0 (¥899)」时同样不硬塞风扇灯，留作待选型', () => {
    const onlyFanLamp = [FAN_CEILING_LIGHT]

    const { chosen, missing } = autoSelectProducts(onlyFanLamp, ['ceiling-light'], {
      platform: '米家',
      tier: 'standard',
    })
    expect(chosen).toEqual([])
    expect(missing).toEqual(['ceiling-light'])

    const defaults = fillDefaultProducts({}, onlyFanLamp, '米家', 'standard')
    expect(defaults['ceiling-light']).toBeUndefined()

    const byId = new Map<string, ResolvableProduct>([
      [
        FAN_CEILING_LIGHT.id,
        {
          id: FAN_CEILING_LIGHT.id,
          deviceType: 'ceiling-light',
          name: FAN_CEILING_LIGHT.name,
          status: 'active',
          price: FAN_CEILING_LIGHT.price,
          image: FAN_CEILING_LIGHT.image,
        },
      ],
    ])
    expect(resolvePoint({ deviceType: 'ceiling-light' }, byId, {})).toEqual({
      deviceType: 'ceiling-light',
      productId: null,
      source: 'pending',
    })
  })

  it('即使照明主品牌为「苏米」且档次为高端，品牌统一与档位选型也绝不回退选中线性灯电源或空气循环扇灯', () => {
    const sumiDownlight: SelectableProduct = {
      id: 'prod-sumi-downlight',
      name: '苏米深防眩智能筒灯 Mesh2.0',
      price: 129,
      status: 'active',
      deviceType: 'downlight',
      platforms: ['米家'],
      brand: { name: '苏米' },
      image: { url: '/media/sumi-dl.png' },
    }
    const sumiSpotlight: SelectableProduct = {
      id: 'prod-sumi-spotlight',
      name: '苏米深度调光射灯 Ultra',
      price: 169,
      status: 'active',
      deviceType: 'spotlight',
      platforms: ['米家'],
      brand: { name: '苏米' },
      image: { url: '/media/sumi-sp.png' },
    }
    const catalog = [
      sumiDownlight,
      sumiSpotlight,
      LINEAR_POWER_SUPPLY,
      REAL_LIGHT_STRIP,
      FAN_CEILING_LIGHT,
      SINGLE_CEILING,
    ]

    for (const tier of ['economy', 'standard', 'premium'] as const) {
      const { chosen, missing } = autoSelectProducts(
        catalog,
        ['downlight', 'spotlight', 'light-strip', 'ceiling-light'],
        { platform: '米家', tier },
      )
      expect(missing).toEqual([])
      expect(chosen.find((c) => c.deviceType === 'light-strip')?.product.id).toBe('prod-strip-body')
      expect(chosen.find((c) => c.deviceType === 'ceiling-light')?.product.id).toBe(
        'prod-ceiling-single',
      )
    }

    const defaults = fillDefaultProducts({}, catalog, '米家', 'premium')
    expect(defaults['light-strip']).toBe('prod-strip-body')
    expect(defaults['ceiling-light']).toBe('prod-ceiling-single')
  })

  it('设计师手动指定的单点产品或显式项目默认型号仍被尊重，不被自动选型护栏误拦', () => {
    const byId = new Map<string, ResolvableProduct>([
      [
        FAN_CEILING_LIGHT.id,
        {
          id: FAN_CEILING_LIGHT.id,
          deviceType: 'ceiling-light',
          name: FAN_CEILING_LIGHT.name,
          status: 'active',
          price: FAN_CEILING_LIGHT.price,
          image: FAN_CEILING_LIGHT.image,
        },
      ],
    ])
    expect(
      resolvePoint({ deviceType: 'ceiling-light', productId: FAN_CEILING_LIGHT.id }, byId, {}),
    ).toEqual({
      deviceType: 'ceiling-light',
      productId: FAN_CEILING_LIGHT.id,
      source: 'point',
    })
  })

  it('有价的线性灯电源绝不抢占待查价的真实灯带本体，同时兼容 #445 待查价语义', () => {
    const pendingPriceStrip: SelectableProduct = {
      id: 'prod-strip-pending-price',
      name: 'Aqara 流光溢彩灯带 T1 2米',
      price: 0,
      status: 'active',
      deviceType: 'light-strip',
      platforms: ['米家'],
      brand: { name: 'Aqara' },
      image: { url: '/media/strip-t1.png' },
    }
    const { chosen, missing } = autoSelectProducts(
      [LINEAR_POWER_SUPPLY, pendingPriceStrip],
      ['light-strip'],
      { platform: '米家', tier: 'standard' },
    )
    expect(missing).toEqual([])
    expect(chosen[0]?.product.id).toBe('prod-strip-pending-price')
  })

  it('历史项目已保存的失效默认型号（灯带→一体电源、吸顶灯→循环扇灯、吊灯→全屋套装）在 fillDefaultProducts / resolvePoint / mergeAutoSelectedDefaults 中绝不沿用 (#492 r2)', () => {
    const downlight: SelectableProduct = {
      id: 'prod-downlight-real',
      name: '真智能筒灯 7W',
      price: 159,
      status: 'active',
      deviceType: 'downlight',
      platforms: ['米家'],
      brand: { name: '易来/yeelight' },
      image: { url: '/media/dl.png' },
    }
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

    // 1. fillDefaultProducts：自动剔除失效旧默认值，普通吸顶灯换为真吸顶灯，无灯带本体时留空待选型
    const filled = fillDefaultProducts(legacyDefaults, catalog, '米家', 'standard')
    expect(filled.downlight).toBe(downlight.id)
    expect(filled['ceiling-light']).toBe(SINGLE_CEILING.id)
    expect(filled['light-strip']).toBeUndefined()
    expect(filled['pendant-light']).toBeUndefined()

    // 2. 直接把未经清洗的 legacyDefaults 传入 resolvePoint / summarizePoints：依然拦截并回落合规型号或待选型
    const byId = new Map<string, ResolvableProduct>(
      catalog.map((p) => [
        p.id,
        {
          id: p.id,
          deviceType: p.deviceType,
          name: p.name,
          status: p.status,
          price: p.price,
          image: p.image,
        },
      ]),
    )
    expect(isValidAutoDefaultProduct(byId.get(FAN_CEILING_LIGHT.id), 'ceiling-light')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get(LINEAR_POWER_SUPPLY.id), 'light-strip')).toBe(false)
    expect(isValidAutoDefaultProduct(byId.get(SINGLE_CEILING.id), 'ceiling-light')).toBe(true)

    expect(resolvePoint({ deviceType: 'light-strip' }, byId, legacyDefaults)).toEqual({
      deviceType: 'light-strip',
      productId: null,
      source: 'pending',
    })
    expect(resolvePoint({ deviceType: 'ceiling-light' }, byId, legacyDefaults)).toEqual({
      deviceType: 'ceiling-light',
      productId: SINGLE_CEILING.id,
      source: 'default',
    })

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

    // 3. mergeAutoSelectedDefaults：把落入 missing 的历史失效默认项显式置 null 以便持久化清理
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
  const LIVING_160W_CEILING: SelectableProduct = {
    id: 'prod-yeelight-160w-living',
    name: 'Yeelight YLXDD-0292 160W 客厅灯',
    price: 899,
    status: 'active',
    deviceType: 'ceiling-light',
    platforms: ['米家'],
    brand: { name: '易来/yeelight' },
    image: { url: '/media/ylxdd-0292.png' },
  }

  const SMALL_24W_CEILING: SelectableProduct = {
    id: 'prod-yeelight-24w-small',
    name: 'Yeelight 纤玉智能吸顶灯 24W',
    price: 229,
    status: 'active',
    deviceType: 'ceiling-light',
    platforms: ['米家'],
    brand: { name: '易来/yeelight' },
    image: { url: '/media/ylxdd-24w.png' },
  }

  it('准确识别大功率客厅主灯与小空间/功能间，不误杀常规中小功率通用吸顶灯', () => {
    expect(isHighPowerLivingCeilingLight(LIVING_160W_CEILING)).toBe(true)
    expect(isHighPowerLivingCeilingLight({ name: '米家智能吸顶灯 96W' })).toBe(true)
    expect(isHighPowerLivingCeilingLight({ name: 'Aqara 客厅主吸顶灯 60W' })).toBe(true)
    expect(isHighPowerLivingCeilingLight(SMALL_24W_CEILING)).toBe(false)
    expect(isHighPowerLivingCeilingLight(SINGLE_CEILING)).toBe(false)
    expect(isHighPowerLivingCeilingLight({ name: '客厅/卧室吸顶灯 36W' })).toBe(false)

    for (const room of [
      { areaType: 'laundry', name: '洗衣房' },
      { areaType: 'utility', name: '储藏间' },
      { areaType: 'other', name: '家政间' },
      { areaType: 'bathroom', name: '主卫' },
      { areaType: 'balcony', name: '阳台' },
      { areaType: 'corridor', name: '过道' },
      { areaType: 'entrance', name: '玄关' },
      { areaType: 'closet', name: '衣帽间' },
      { areaType: 'other', name: 'Despensa' },
      { areaType: 'other', name: 'Lavadero' },
    ]) {
      expect(isSmallOrUtilityRoom(room), JSON.stringify(room)).toBe(true)
      expect(
        isAutoSelectMismatchedProduct(LIVING_160W_CEILING, 'ceiling-light', { room }),
        room.name,
      ).toBe(true)
      expect(
        isAutoSelectMismatchedProduct(SMALL_24W_CEILING, 'ceiling-light', { room }),
        room.name,
      ).toBe(false)
    }

    expect(isSmallOrUtilityRoom({ areaType: 'living', name: '客厅' })).toBe(false)
    expect(
      isAutoSelectMismatchedProduct(LIVING_160W_CEILING, 'ceiling-light', {
        room: { areaType: 'living', name: '客厅' },
      }),
    ).toBe(false)
  })

  it('洗衣房/储藏间自动选型绝不匹配 160W ¥899 客厅灯；仅有大客厅灯时留待选型', () => {
    // 1) 库内同时有 24W 与 160W 客厅灯：即便选 premium 档次，小空间也只能命中 24W/36W 吸顶灯
    const { chosen } = autoSelectProducts(
      [SMALL_24W_CEILING, SINGLE_CEILING, LIVING_160W_CEILING],
      ['ceiling-light'],
      {
        platform: '米家',
        tier: 'premium',
        roomContextsByType: {
          'ceiling-light': [
            { areaType: 'laundry', name: '洗衣房' },
            { areaType: 'utility', name: '储藏间' },
          ],
        },
      },
    )
    expect(chosen).toHaveLength(1)
    expect(chosen[0]!.product.id).not.toBe(LIVING_160W_CEILING.id)

    // 2) 库内仅有 160W 客厅灯时：小空间宁可留作待选型也不硬塞 ¥899 客厅灯
    const onlyBig = autoSelectProducts([LIVING_160W_CEILING], ['ceiling-light'], {
      platform: '米家',
      tier: 'standard',
      roomContextsByType: {
        'ceiling-light': [{ areaType: 'laundry', name: '洗衣房' }],
      },
    })
    expect(onlyBig.chosen).toEqual([])
    expect(onlyBig.missing).toEqual(['ceiling-light'])

    // 3) 仅客厅有吸顶灯时：客厅正常可选 160W 客厅灯
    const livingOnly = autoSelectProducts(
      [SMALL_24W_CEILING, LIVING_160W_CEILING],
      ['ceiling-light'],
      {
        platform: '米家',
        tier: 'premium',
        roomContextsByType: {
          'ceiling-light': [{ areaType: 'living', name: '客厅' }],
        },
      },
    )
    expect(livingOnly.chosen[0]!.product.id).toBe(LIVING_160W_CEILING.id)
  })

  it('resolvePoint 与 fillDefaultProducts 在项目默认已设为 160W 客厅灯时仍保护洗衣房/储藏间不误配', () => {
    const byId = new Map<string, ResolvableProduct>(
      [LIVING_160W_CEILING, SMALL_24W_CEILING].map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          deviceType: p.deviceType,
          status: p.status,
          price: p.price,
          image: p.image,
        },
      ]),
    )
    const defaultsWithLivingLamp = { 'ceiling-light': LIVING_160W_CEILING.id }

    // 客厅点位正常沿用客厅主灯
    expect(
      resolvePoint(
        { deviceType: 'ceiling-light', room: { areaType: 'living', name: '客厅' } },
        byId,
        defaultsWithLivingLamp,
      ),
    ).toEqual({
      deviceType: 'ceiling-light',
      productId: LIVING_160W_CEILING.id,
      source: 'default',
    })

    // 洗衣房/储藏间自动拒绝 160W 客厅灯，自动改选 24W 吸顶灯
    expect(
      resolvePoint(
        { deviceType: 'ceiling-light', room: { areaType: 'laundry', name: '洗衣房' } },
        byId,
        defaultsWithLivingLamp,
      ),
    ).toEqual({
      deviceType: 'ceiling-light',
      productId: SMALL_24W_CEILING.id,
      source: 'default',
    })

    // 设计师手工在点位上指定型号时仍完全尊重
    expect(
      resolvePoint(
        {
          deviceType: 'ceiling-light',
          productId: LIVING_160W_CEILING.id,
          room: { areaType: 'laundry', name: '洗衣房' },
        },
        byId,
        defaultsWithLivingLamp,
      ),
    ).toEqual({
      deviceType: 'ceiling-light',
      productId: LIVING_160W_CEILING.id,
      source: 'point',
    })

    // fillDefaultProducts 对全小空间项目自动覆盖陈旧的 160W 客厅灯默认值
    const filled = fillDefaultProducts(
      defaultsWithLivingLamp,
      [LIVING_160W_CEILING, SMALL_24W_CEILING],
      '米家',
      'standard',
      {
        roomContextsByType: {
          'ceiling-light': [{ areaType: 'utility', name: '储藏间' }],
        },
      },
    )
    expect(filled['ceiling-light']).toBe(SMALL_24W_CEILING.id)
  })
})

describe('Issue #691 P2: 室内监控自动选型排除室外/户外/枪机并优先室内云台/画屏/看护款', () => {
  const OUTDOOR_TRIPLE_CAM: SelectableProduct = {
    id: 'prod-cam-outdoor-4pro',
    name: '小米智能室外摄像机 4 Pro 三摄变焦版',
    sku: 'XIAOMI-CAMERA-4PRO-3LENS-ZOOM',
    price: 449,
    status: 'active',
    deviceType: 'camera',
    platforms: ['米家'],
    brand: { name: '小米' },
    image: { url: '/media/cam-outdoor.png' },
  }
  const OUTDOOR_BULLET_CAM: SelectableProduct = {
    id: 'prod-cam-bullet',
    name: '萤石 H3 户外高清枪机',
    sku: 'EZVIZ-H3-BULLET',
    price: 299,
    status: 'active',
    deviceType: 'camera',
    platforms: ['通用'],
    brand: { name: '萤石' },
    image: { url: '/media/cam-bullet.png' },
  }
  const INDOOR_PLAIN_CAM: SelectableProduct = {
    id: 'prod-cam-plain',
    name: '小米智能摄像机 C700',
    sku: 'XIAOMI-C700',
    price: 349,
    status: 'active',
    deviceType: 'camera',
    platforms: ['米家'],
    brand: { name: '小米' },
    image: { url: '/media/cam-c700.png' },
  }
  const INDOOR_PTZ_CAM: SelectableProduct = {
    id: 'prod-cam-ptz',
    name: '小米智能摄像机 3 云台版',
    sku: 'XIAOMI-CAM3-PTZ',
    price: 249,
    status: 'active',
    deviceType: 'camera',
    platforms: ['米家'],
    brand: { name: '小米' },
    image: { url: '/media/cam-ptz.png' },
  }
  const INDOOR_SCREEN_CAM: SelectableProduct = {
    id: 'prod-cam-screen',
    name: '小米智能画屏看护摄像机',
    sku: 'XIAOMI-CAM-SCREEN',
    price: 399,
    status: 'active',
    deviceType: 'camera',
    platforms: ['米家'],
    brand: { name: '小米' },
    image: { url: '/media/cam-screen.png' },
  }

  it('客厅/玄关等室内区域排除室外三摄与枪机，优先选中云台/画屏/看护摄像机', () => {
    const catalog = [
      OUTDOOR_TRIPLE_CAM,
      OUTDOOR_BULLET_CAM,
      INDOOR_PLAIN_CAM,
      INDOOR_PTZ_CAM,
      INDOOR_SCREEN_CAM,
    ]

    // 室内单点防错配断言
    expect(
      isAutoSelectMismatchedProduct(OUTDOOR_TRIPLE_CAM, 'camera', {
        room: { areaType: 'living', name: '客厅' },
      }),
    ).toBe(true)
    expect(
      isAutoSelectMismatchedProduct(OUTDOOR_BULLET_CAM, 'camera', {
        room: { areaType: 'entrance', name: '玄关' },
      }),
    ).toBe(true)
    expect(
      isAutoSelectMismatchedProduct(INDOOR_PTZ_CAM, 'camera', {
        room: { areaType: 'living', name: '客厅' },
      }),
    ).toBe(false)

    // 无论经济/标准/高端档次，客厅与玄关绝不选室外三摄变焦版，且优先云台/画屏款
    for (const tier of ['economy', 'standard', 'premium'] as const) {
      const { chosen } = autoSelectProducts(catalog, ['camera'], {
        platform: '米家',
        tier,
        roomContextsByType: {
          camera: [
            { areaType: 'entrance', name: '玄关' },
            { areaType: 'living', name: '客厅' },
          ],
        },
      })
      expect(chosen).toHaveLength(1)
      expect([INDOOR_PTZ_CAM.id, INDOOR_SCREEN_CAM.id]).toContain(chosen[0]!.product.id)
      expect(chosen[0]!.product.id).not.toBe(OUTDOOR_TRIPLE_CAM.id)
    }

    // 仅有室外监控时，室内场景宁可留待选型也不硬塞室外三摄
    const outdoorOnly = autoSelectProducts([OUTDOOR_TRIPLE_CAM], ['camera'], {
      platform: '米家',
      tier: 'standard',
      roomContextsByType: { camera: [{ areaType: 'living', name: '客厅' }] },
    })
    expect(outdoorOnly.chosen).toEqual([])
    expect(outdoorOnly.missing).toEqual(['camera'])
  })

  it('庭院/露台/门外/室外/车库外等纯室外区域允许并优先选择室外监控', () => {
    const catalog = [OUTDOOR_TRIPLE_CAM, INDOOR_PTZ_CAM]
    for (const room of [
      { areaType: 'courtyard', name: '庭院' },
      { areaType: 'terrace', name: '露台' },
      { name: '门外' },
      { name: '室外走廊' },
      { name: '车库外' },
    ]) {
      expect(isAutoSelectMismatchedProduct(OUTDOOR_TRIPLE_CAM, 'camera', { room })).toBe(false)
      const { chosen } = autoSelectProducts(catalog, ['camera'], {
        platform: '米家',
        tier: 'standard',
        roomContextsByType: { camera: [room] },
      })
      expect(chosen[0]?.product.id).toBe(OUTDOOR_TRIPLE_CAM.id)
    }
  })

  it('resolvePoint 与 fillDefaultProducts 自动替换历史误存的室外监控默认项，同时保留设计师手工指定', () => {
    const catalog = [OUTDOOR_TRIPLE_CAM, INDOOR_PTZ_CAM]
    const byId = new Map<string, ResolvableProduct>(
      catalog.map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          sku: p.sku,
          deviceType: p.deviceType,
          status: p.status,
          price: p.price,
          image: p.image,
        },
      ]),
    )
    const staleDefaults = { camera: OUTDOOR_TRIPLE_CAM.id }

    expect(
      resolvePoint(
        { deviceType: 'camera', room: { areaType: 'living', name: '客厅' } },
        byId,
        staleDefaults,
      ),
    ).toEqual({
      deviceType: 'camera',
      productId: INDOOR_PTZ_CAM.id,
      source: 'default',
    })

    // 设计师手工单点指定室外监控仍完全尊重
    expect(
      resolvePoint(
        {
          deviceType: 'camera',
          productId: OUTDOOR_TRIPLE_CAM.id,
          room: { areaType: 'living', name: '客厅' },
        },
        byId,
        staleDefaults,
      ),
    ).toEqual({
      deviceType: 'camera',
      productId: OUTDOOR_TRIPLE_CAM.id,
      source: 'point',
    })

    const filled = fillDefaultProducts(staleDefaults, catalog, '米家', 'standard', {
      roomContextsByType: { camera: [{ areaType: 'entrance', name: '玄关' }] },
    })
    expect(filled.camera).toBe(INDOOR_PTZ_CAM.id)
  })
})
