import type { Payload } from 'payload'

import { categoryOfType, type DeviceTypeValue } from '@/lib/device-types'
import type { ProductPlatform } from '@/lib/product-platforms'
import type { SelectableProduct } from '@/plugins/smart-select/auto-select'

/**
 * 5 类高频缺失品类参考型号单源清单（Issue #591）：
 * 1) 智能吊灯（`pendant-light`）
 * 2) 智能壁灯（`wall-light`，室内 + 户外防雨双款）
 * 3) 86 型千兆网络/AP 面板（`network-panel`）
 * 4) 电动汽车智能充电桩（`ev-charger`）
 * 5) 智能车库门控制器（`garage-door-ctrl`）
 *
 * 铁律：每条商品均配真实正市场参考零售价（严禁 ¥0 错价）、标准生态参数与在售状态，
 * 仅在按 SKU 查无存量记录时幂等补齐，绝不覆盖运营人工维护过的既有商品价格。
 */
export type ReferenceProductSeed = {
  sku: string
  name: string
  shortName: string
  deviceType: DeviceTypeValue
  brandName: string
  brandSlug: string
  brandMatchPattern: string
  categorySlug: 'lighting' | 'network' | 'other'
  platforms: readonly ProductPlatform[]
  price: number
  marketPrice: number
  unit: string
  stock: number
  description: string
}

export const HIGH_FREQ_REFERENCE_PRODUCTS: readonly ReferenceProductSeed[] = [
  {
    sku: 'YL-PENDANT-L900-M2',
    name: 'Yeelight 易来歆盈智能餐吊灯 L900（蓝牙Mesh 2.0）',
    shortName: '易来 L900 智能吊灯',
    deviceType: 'pendant-light',
    brandName: '易来/yeelight',
    brandSlug: 'yeelight',
    brandMatchPattern: '%yeelight%',
    categorySlug: 'lighting',
    platforms: ['米家', '通用'],
    price: 599,
    marketPrice: 599,
    unit: '盏',
    stock: 100,
    description:
      '餐厅/岛台长条智能吊灯，Ra97 高显指防眩配光，2700K–6500K 无级调光调色，支持米家蓝牙 Mesh 2.0 极速本地联动。',
  },
  {
    sku: 'FM-WALL-LIGHT-INDOOR-M2',
    name: 'Yeelight 易来极简上下发光智能壁灯（12W / Mesh 2.0）',
    shortName: '易来室内智能壁灯',
    deviceType: 'wall-light',
    brandName: '易来/yeelight',
    brandSlug: 'yeelight',
    brandMatchPattern: '%yeelight%',
    categorySlug: 'lighting',
    platforms: ['米家', '通用'],
    price: 189,
    marketPrice: 189,
    unit: '盏',
    stock: 100,
    description:
      '卧室床头、过道与楼梯间智能壁灯，防眩上下洗墙配光，2700K–6500K 调光调色，支持米家 App 与智能开关本地联动。',
  },
  {
    sku: 'FM-WALL-LIGHT-OUTDOOR-IP65',
    name: '雷士户外防雨智能壁灯（IP65 防水 / 18W 庭院露台款）',
    shortName: '户外防雨智能壁灯',
    deviceType: 'wall-light',
    brandName: '雷士',
    brandSlug: 'nvc',
    brandMatchPattern: '%雷士%',
    categorySlug: 'lighting',
    platforms: ['米家', '通用'],
    price: 268,
    marketPrice: 268,
    unit: '盏',
    stock: 100,
    description:
      'IP65 户外防雨压铸铝机身，适配露台、门廊、泳池周边与庭院外墙照明，支持日落自动亮灯与安防联动。',
  },
  {
    sku: 'H3C-86-CAT6-LAN-PANEL',
    name: 'H3C 86型超六类千兆网络面板（PoE兼容）',
    shortName: 'H3C 86网络面板',
    deviceType: 'network-panel',
    brandName: 'H3C',
    brandSlug: 'h3c',
    brandMatchPattern: '%h3c%',
    categorySlug: 'network',
    platforms: ['通用', '米家', '华为', 'Apple Home'],
    price: 89,
    marketPrice: 89,
    unit: '个',
    stock: 200,
    description:
      '标准 86 盒入墙千兆网络信息面板，兼容超五类/六类（Cat6）纯铜网线与 PoE 供电，适配电视墙、书房书桌与弱电终端接入。',
  },
  {
    sku: 'MIJIA-EV-CHARGER-7KW',
    name: '小米家充桩 7kW 智能交流充电桩（国标通用 / App 预约）',
    shortName: '7kW 智能充电桩',
    deviceType: 'ev-charger',
    brandName: '小米',
    brandSlug: 'xiaomi',
    brandMatchPattern: '%小米%',
    categorySlug: 'other',
    platforms: ['米家', '通用'],
    price: 2199,
    marketPrice: 2199,
    unit: '台',
    stock: 50,
    description:
      '220V/7kW 国标通用家用交流充电桩，IP55 防尘防水，支持刷卡/蓝牙无感/米家 App 谷电预约充电及回家入库场景联动。',
  },
  {
    sku: 'LINPTECH-GARAGE-CTRL-M2',
    name: '领普智能车库门控制器（干接点 / 含门磁反馈 / 米家通用）',
    shortName: '智能车库门控制器',
    deviceType: 'garage-door-ctrl',
    brandName: '领普',
    brandSlug: 'linptech',
    brandMatchPattern: '%领普%',
    categorySlug: 'other',
    platforms: ['米家', '通用', 'Apple Home', 'Matter'],
    price: 249,
    marketPrice: 249,
    unit: '套',
    stock: 100,
    description:
      '通用干接点车库卷帘门/翻板门智能改装控制器，标配门位磁感应状态检测，支持远程开关门、回家自动开门与离家忘关提醒。',
  },
] as const

/** 将内置参考商品转换为 `SelectableProduct` 供单测与离线模拟复用（严格保证全量正售价）。 */
export function toSelectableReferenceProducts(): SelectableProduct[] {
  return HIGH_FREQ_REFERENCE_PRODUCTS.map((item) => ({
    id: `ref-${item.sku.toLowerCase()}`,
    sku: item.sku,
    name: item.name,
    price: item.price,
    status: 'active',
    deviceType: item.deviceType,
    platforms: [...item.platforms],
    brand: { name: item.brandName },
    image: null,
  }))
}

/**
 * 幂等补齐 5 类高频缺失参考商品到 Payload 产品库：
 * - 仅按 `sku` 判重，已存在则原样跳过，绝不覆盖人工维护过的商品售价；
 * - 强制断言每条参考商品 `price > 0`（严禁写入 ¥0 错价）。
 */
export async function seedMissingReferenceProducts(payload: Payload): Promise<{
  created: string[]
  skipped: string[]
}> {
  const created: string[] = []
  const skipped: string[] = []

  const brandIdCache = new Map<string, string>()
  const categoryIdCache = new Map<string, string>()

  const ensureCategory = async (slug: ReferenceProductSeed['categorySlug'], deviceType: string) => {
    const cached = categoryIdCache.get(slug)
    if (cached) return cached
    const existing = await payload.find({
      collection: 'categories',
      where: { slug: { equals: slug } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (existing.docs[0]) {
      const id = String(existing.docs[0].id)
      categoryIdCache.set(slug, id)
      return id
    }
    const meta = categoryOfType(deviceType)
    const doc = await payload.create({
      collection: 'categories',
      data: {
        name: meta?.name ?? slug,
        slug,
        sortOrder: meta?.sortOrder ?? 100,
      },
      overrideAccess: true,
      depth: 0,
    })
    const id = String(doc.id)
    categoryIdCache.set(slug, id)
    return id
  }

  const ensureBrand = async (brandSlug: string, brandName: string) => {
    const cached = brandIdCache.get(brandSlug)
    if (cached) return cached
    const existing = await payload.find({
      collection: 'brands',
      where: {
        or: [{ slug: { equals: brandSlug } }, { name: { equals: brandName } }],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (existing.docs[0]) {
      const id = String(existing.docs[0].id)
      brandIdCache.set(brandSlug, id)
      return id
    }
    const doc = await payload.create({
      collection: 'brands',
      data: { name: brandName, slug: brandSlug },
      overrideAccess: true,
      depth: 0,
    })
    const id = String(doc.id)
    brandIdCache.set(brandSlug, id)
    return id
  }

  for (const item of HIGH_FREQ_REFERENCE_PRODUCTS) {
    if (!(item.price > 0) || !(item.marketPrice > 0)) {
      throw new Error(`参考商品 ${item.sku} 必须设置有效正售价，禁止写入 ¥0`)
    }
    const existing = await payload.find({
      collection: 'products',
      where: { sku: { equals: item.sku } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (existing.docs.length > 0) {
      skipped.push(item.sku)
      continue
    }
    const [brandId, categoryId] = await Promise.all([
      ensureBrand(item.brandSlug, item.brandName),
      ensureCategory(item.categorySlug, item.deviceType),
    ])
    await payload.create({
      collection: 'products',
      data: {
        name: item.name,
        shortName: item.shortName,
        sku: item.sku,
        deviceType: item.deviceType,
        brand: brandId,
        category: categoryId,
        platforms: [...item.platforms],
        price: item.price,
        marketPrice: item.marketPrice,
        unit: item.unit,
        stock: item.stock,
        status: 'active',
        description: item.description,
      },
      overrideAccess: true,
      depth: 0,
    })
    created.push(item.sku)
  }

  return { created, skipped }
}
