import { describe, expect, it } from 'vitest'

import { fillDefaultProducts, resolvePoint, type ResolvableProduct } from '@/lib/point-map-items'

import { autoSelectProducts, isMultiUnitBundleProduct, type SelectableProduct } from './auto-select'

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
  name: '苏米空气循环扇灯 Mesh2.0',
  price: 899,
  status: 'active',
  deviceType: 'ceiling-light',
  platforms: ['米家'],
  brand: { name: '苏米' },
  image: { url: '/media/ceiling-single.png' },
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
    const catalog = [BUNDLE_3BED_2LIVING, SINGLE_PENDANT, BUNDLE_WHOLE_HOME, SINGLE_CEILING]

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
