import type { CatalogProduct } from '@/lib/cached-data'
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { hasCatalogPositivePrice } from '@/lib/quotes'

import { GUIDE_CATEGORY_GUIDES, type GuideCategoryId } from '../_data/guide-content'

/**
 * `/guide` 公开手册页严格最小白名单商品投影 DTO（Issue #802）：
 * - 仅允许下发公开展示字段与同域跳转布尔标记（`hasJdLink` / `hasTaobaoUrl` / `hasTaobaoTpwd`）；
 * - 绝对不包含内部成本/底价、库存、原始联盟链接或淘口令明文；
 * - 无在售商品时如实返回空列表，严禁硬编码假型号或假价格。
 */
export type GuidePublicProduct = {
  id: string
  name: string
  brandName: string | null
  deviceTypeName: string
  price: number | null
  unit: string
  platforms: string[]
  imageUrl: string | null
  hasJdLink: boolean
  hasTaobaoUrl: boolean
  hasTaobaoTpwd: boolean
}

export type GuideCategoryProducts = {
  totalCount: number
  items: GuidePublicProduct[]
}

const APPLIANCE_KEYWORDS = /电视|扫地|洗地|窗帘|空调|新风|地暖|冰箱|洗衣|净水|加湿|除湿|空气净化/i

function resolveGuideCategoryId(p: CatalogProduct): GuideCategoryId {
  const dt = p.deviceType ?? ''
  const catSlug = p.categorySlug ?? categoryOfType(dt)?.slug ?? ''

  if (catSlug === 'switch' || dt === 'touch-panel') return 'switches'
  if (catSlug === 'lighting') return 'lighting'
  if (catSlug === 'curtain' || catSlug === 'vrf') return 'appliances'
  if (catSlug === 'sensor') return 'sensors'
  if (catSlug === 'lock' || catSlug === 'security') return 'security'
  if (catSlug === 'network' || catSlug === 'gateway') return 'network'
  if (catSlug === 'other' && APPLIANCE_KEYWORDS.test(p.name)) return 'appliances'
  return 'extension'
}

function toGuidePublicProduct(p: CatalogProduct): GuidePublicProduct {
  const positivePrice = hasCatalogPositivePrice(p) ? p.price : null
  return {
    id: p.id,
    name: p.name,
    brandName: p.brand?.name ?? null,
    deviceTypeName: deviceTypeOf(p.deviceType)?.name ?? p.category?.name ?? '智能设备',
    price: positivePrice,
    unit: p.unit || '个',
    platforms: Array.isArray(p.platforms) ? p.platforms.slice(0, 3) : [],
    imageUrl: p.image?.url ?? null,
    hasJdLink: Boolean(p.hasJdLink),
    hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
    hasTaobaoTpwd: Boolean(p.hasTaobao),
  }
}

function productDisplayPriority(p: GuidePublicProduct): number {
  let score = 0
  if (p.hasJdLink) score += 4
  if (p.hasTaobaoUrl || p.hasTaobaoTpwd) score += 4
  if (p.price !== null) score += 2
  if (p.imageUrl) score += 1
  return score
}

/**
 * 将真实 `Products` 目录按手册 7 大品类安全分组：
 * - 严格过滤 `status === 'active'`；
 * - 优先展示已配置京东/淘宝购买入口、有正价与产品图的代表型号（每类最多展示 `maxPerCategory` 款，默认 6 款）；
 * - 若数据库该品类暂无在售 SKU，返回空数组（0 假数据、0 假链）。
 */
export function projectGuideCatalogProducts(
  catalog: readonly CatalogProduct[],
  maxPerCategory = 6,
): {
  activeTotal: number
  buyableTotal: number
  byCategory: Record<GuideCategoryId, GuideCategoryProducts>
} {
  const buckets = Object.fromEntries(
    GUIDE_CATEGORY_GUIDES.map((g) => [g.id, [] as GuidePublicProduct[]]),
  ) as Record<GuideCategoryId, GuidePublicProduct[]>

  let activeTotal = 0
  let buyableTotal = 0

  for (const raw of catalog) {
    if (!raw || raw.status !== 'active') continue
    activeTotal += 1
    const dto = toGuidePublicProduct(raw)
    if (dto.hasJdLink || dto.hasTaobaoUrl || dto.hasTaobaoTpwd) {
      buyableTotal += 1
    }
    const categoryId = resolveGuideCategoryId(raw)
    buckets[categoryId].push(dto)
  }

  const byCategory = {} as Record<GuideCategoryId, GuideCategoryProducts>
  for (const guide of GUIDE_CATEGORY_GUIDES) {
    const list = buckets[guide.id]
    list.sort((a, b) => {
      const diff = productDisplayPriority(b) - productDisplayPriority(a)
      if (diff !== 0) return diff
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    byCategory[guide.id] = {
      totalCount: list.length,
      items: list.slice(0, maxPerCategory),
    }
  }

  return { activeTotal, buyableTotal, byCategory }
}
