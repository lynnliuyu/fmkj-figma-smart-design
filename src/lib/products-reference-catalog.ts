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

const REFERENCE_PRODUCT_ROWS = `
YL-PENDANT-L900-M2|Yeelight 易来歆盈智能餐吊灯 L900（蓝牙Mesh 2.0）|易来 L900 智能吊灯|pendant-light|易来/yeelight|yeelight|%yeelight%|lighting|米家,通用|599|盏|100|餐厅/岛台长条智能吊灯，Ra97 高显指防眩配光，2700K–6500K 无级调光调色，支持米家蓝牙 Mesh 2.0 极速本地联动。
FM-WALL-LIGHT-INDOOR-M2|Yeelight 易来极简上下发光智能壁灯（12W / Mesh 2.0）|易来室内智能壁灯|wall-light|易来/yeelight|yeelight|%yeelight%|lighting|米家,通用|189|盏|100|卧室床头、过道与楼梯间智能壁灯，防眩上下洗墙配光，2700K–6500K 调光调色，支持米家 App 与智能开关本地联动。
FM-WALL-LIGHT-OUTDOOR-IP65|雷士户外防雨智能壁灯（IP65 防水 / 18W 庭院露台款）|户外防雨智能壁灯|wall-light|雷士|nvc|%雷士%|lighting|米家,通用|268|盏|100|IP65 户外防雨压铸铝机身，适配露台、门廊、泳池周边与庭院外墙照明，支持日落自动亮灯与安防联动。
H3C-86-CAT6-LAN-PANEL|H3C 86型超六类千兆网络面板（PoE兼容）|H3C 86网络面板|network-panel|H3C|h3c|%h3c%|network|通用,米家,华为,Apple Home|89|个|200|标准 86 盒入墙千兆网络信息面板，兼容超五类/六类（Cat6）纯铜网线与 PoE 供电，适配电视墙、书房书桌与弱电终端接入。
MIJIA-EV-CHARGER-7KW|小米家充桩 7kW 智能交流充电桩（国标通用 / App 预约）|7kW 智能充电桩|ev-charger|小米|xiaomi|%小米%|other|米家,通用|2199|台|50|220V/7kW 国标通用家用交流充电桩，IP55 防尘防水，支持刷卡/蓝牙无感/米家 App 谷电预约充电及回家入库场景联动。
LINPTECH-GARAGE-CTRL-M2|领普智能车库门控制器（干接点 / 含门磁反馈 / 米家通用）|智能车库门控制器|garage-door-ctrl|领普|linptech|%领普%|other|米家,通用,Apple Home,Matter|249|套|100|通用干接点车库卷帘门/翻板门智能改装控制器，标配门位磁感应状态检测，支持远程开关门、回家自动开门与离家忘关提醒。
`

export const HIGH_FREQ_REFERENCE_PRODUCTS: readonly ReferenceProductSeed[] =
  REFERENCE_PRODUCT_ROWS.trim()
    .split('\n')
    .map((row) => {
      const [
        sku,
        name,
        shortName,
        deviceType,
        brandName,
        brandSlug,
        brandMatchPattern,
        categorySlug,
        platforms,
        price,
        unit,
        stock,
        description,
      ] = row.split('|')
      const p = Number(price)
      return {
        sku,
        name,
        shortName,
        deviceType: deviceType as DeviceTypeValue,
        brandName,
        brandSlug,
        brandMatchPattern,
        categorySlug: categorySlug as ReferenceProductSeed['categorySlug'],
        platforms: platforms.split(',') as ProductPlatform[],
        price: p,
        marketPrice: p,
        unit,
        stock: Number(stock),
        description,
      }
    })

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

  const ensureRecord = async (
    cache: Map<string, string>,
    key: string,
    collection: 'categories' | 'brands',
    where: Record<string, unknown>,
    createData: () => Record<string, unknown>,
  ) => {
    const cached = cache.get(key)
    if (cached) return cached
    const existing = await payload.find({
      collection,
      where: where as never,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const doc =
      existing.docs[0] ??
      (await payload.create({
        collection,
        data: createData() as never,
        overrideAccess: true,
        depth: 0,
      }))
    const id = String(doc.id)
    cache.set(key, id)
    return id
  }

  const ensureCategory = (slug: ReferenceProductSeed['categorySlug'], deviceType: string) =>
    ensureRecord(categoryIdCache, slug, 'categories', { slug: { equals: slug } }, () => {
      const meta = categoryOfType(deviceType)
      return { name: meta?.name ?? slug, slug, sortOrder: meta?.sortOrder ?? 100 }
    })

  const ensureBrand = (brandSlug: string, brandName: string) =>
    ensureRecord(
      brandIdCache,
      brandSlug,
      'brands',
      { or: [{ slug: { equals: brandSlug } }, { name: { equals: brandName } }] },
      () => ({ name: brandName, slug: brandSlug }),
    )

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
