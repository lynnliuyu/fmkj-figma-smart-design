import type { CatalogProduct } from '@/lib/cached-data'

export const PRODUCT_SORTS = [
  { value: 'price-asc', label: '价格从低到高' },
  { value: 'price-desc', label: '价格从高到低' },
] as const

export type ProductSort = (typeof PRODUCT_SORTS)[number]['value']

/** 默认按价格从低到高；历史遗留的 name/updated/空值等非降序参数一律回落到 price-asc。 */
export const productSortOf = (value: string | undefined | null): ProductSort =>
  value === 'price-desc' ? 'price-desc' : 'price-asc'

const positivePriceOf = (product: Pick<CatalogProduct, 'price'>): number | null =>
  typeof product.price === 'number' && Number.isFinite(product.price) && product.price > 0
    ? product.price
    : null

/**
 * 产品库唯一排序：按对外售价升序或降序。
 * 无价格 / 待查价（price <= 0 或非有限数）在升序和降序下都稳定排在末尾，
 * 同价或均无价格时按名称（zh-CN）与 id 稳定排序，避免列表乱序。
 */
export function compareProductsByPrice(
  a: Pick<CatalogProduct, 'id' | 'name' | 'price'>,
  b: Pick<CatalogProduct, 'id' | 'name' | 'price'>,
  sort: ProductSort,
): number {
  const pa = positivePriceOf(a)
  const pb = positivePriceOf(b)
  if (pa !== null && pb !== null) {
    if (pa !== pb) return sort === 'price-desc' ? pb - pa : pa - pb
    return a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id)
  }
  if (pa === null && pb === null) {
    return a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id)
  }
  return pa === null ? 1 : -1
}
