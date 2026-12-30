import type { CatalogProduct } from '@/lib/cached-data'
import { deviceTypeOf } from '@/lib/device-types'
import { hasCatalogPositivePrice } from '@/lib/quotes'

import type { EcosystemSlug } from './ecosystems-data'

/**
 * 生态专题页公开商品最小白名单 DTO（Issue #814）：
 * - 严格只下发公开展示字段与同域跳转布尔标记（`hasJdLink` / `hasTaobaoUrl` / `hasTaobaoTpwd`）；
 * - 零内部底价、零库存、零原始外链、零淘口令原文；
 * - 无匹配在售商品时如实返回空数组，严禁编造假商品或假价格。
 */
export type EcosystemPublicProduct = {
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

const MIJIA_BRAND_RE = /小米|米家|yeelight|领普|杜亚|易来|绿米|aqara/i
const MIJIA_PREFERRED_BRAND_RE = /小米|米家|yeelight|领普|杜亚|易来/i
const AQARA_BRAND_RE = /aqara|绿米/i
const HARMONY_BRAND_RE = /华为|鸿蒙|huawei/i
const KNX_BRAND_RE = /knx|home\s*assistant|西门子|施耐德|abb|jung|gira/i

function toPublicProduct(p: CatalogProduct): EcosystemPublicProduct {
  return {
    id: p.id,
    name: p.shortName || p.name,
    brandName: p.brand?.name ?? null,
    deviceTypeName: deviceTypeOf(p.deviceType)?.name ?? p.category?.name ?? '智能设备',
    price: hasCatalogPositivePrice(p) ? Math.round(p.price) : null,
    unit: p.unit || '个',
    platforms: Array.isArray(p.platforms) ? p.platforms.slice(0, 3) : [],
    imageUrl: p.image?.url ?? null,
    hasJdLink: Boolean(p.hasJdLink),
    hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
    hasTaobaoTpwd: Boolean(p.hasTaobao),
  }
}

export function matchesEcosystemProduct(slug: EcosystemSlug, p: CatalogProduct): boolean {
  if (!p || p.status !== 'active') return false
  const platforms = Array.isArray(p.platforms) ? p.platforms : []
  const brandName = p.brand?.name ?? ''
  const combined = `${brandName} ${p.name}`

  switch (slug) {
    case 'mijia':
      return platforms.includes('米家') || MIJIA_BRAND_RE.test(brandName)
    case 'aqara':
      return AQARA_BRAND_RE.test(combined)
    case 'apple-home':
      return platforms.includes('Apple Home') || platforms.includes('Matter')
    case 'harmony':
      return platforms.includes('华为') || HARMONY_BRAND_RE.test(combined)
    case 'knx':
      return platforms.includes('KNX') || KNX_BRAND_RE.test(combined)
  }
}

function rankProduct(slug: EcosystemSlug, dto: EcosystemPublicProduct): number {
  let score = 0
  if (dto.price !== null && dto.price > 0) score += 16
  if (dto.imageUrl) score += 8
  if (dto.hasJdLink) score += 4
  if (dto.hasTaobaoUrl || dto.hasTaobaoTpwd) score += 2
  if (slug === 'mijia' && dto.brandName && MIJIA_PREFERRED_BRAND_RE.test(dto.brandName)) {
    score += 3
  }
  return score
}

/** 从真实 `CatalogProduct` 列表中按生态筛选并投影代表性在售单品。 */
export function selectEcosystemProducts(
  slug: EcosystemSlug,
  catalog: readonly CatalogProduct[],
  limit = 8,
): { totalMatched: number; items: EcosystemPublicProduct[] } {
  const matched: EcosystemPublicProduct[] = []
  for (const raw of catalog) {
    if (!matchesEcosystemProduct(slug, raw)) continue
    matched.push(toPublicProduct(raw))
  }
  matched.sort((a, b) => {
    const diff = rankProduct(slug, b) - rankProduct(slug, a)
    if (diff !== 0) return diff
    return a.name.localeCompare(b.name, 'zh-CN')
  })
  return {
    totalMatched: matched.length,
    items: matched.slice(0, limit),
  }
}

/** 一次性计算全部 5 大生态真实匹配在售商品数与库内总在售数。 */
export function countEcosystemProducts(catalog: readonly CatalogProduct[]): {
  activeTotal: number
  counts: Record<EcosystemSlug, number>
} {
  const counts: Record<EcosystemSlug, number> = {
    mijia: 0,
    aqara: 0,
    'apple-home': 0,
    harmony: 0,
    knx: 0,
  }
  let activeTotal = 0
  const slugs: EcosystemSlug[] = ['mijia', 'aqara', 'apple-home', 'harmony', 'knx']

  for (const raw of catalog) {
    if (!raw || raw.status !== 'active') continue
    activeTotal += 1
    for (const slug of slugs) {
      if (matchesEcosystemProduct(slug, raw)) counts[slug] += 1
    }
  }
  return { activeTotal, counts }
}

/** 服务端安全读取公开商品库快照（断库或空库时诚实返回空数组）。 */
export async function loadPublicRawCatalog(): Promise<CatalogProduct[]> {
  try {
    const { getCatalog } = await import('@/lib/cached-data')
    return await getCatalog()
  } catch {
    return []
  }
}
