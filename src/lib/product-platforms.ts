/**
 * 产品「适用生态」字典（原 `Products.ts` 里的 `PRODUCT_PLATFORMS`）。
 *
 * 放在 lib 里是为了让服务端校验、集合定义和单测共用同一份列表，
 * 不在 UI 里另抄一份枚举。
 */
export const PRODUCT_PLATFORMS = [
  'Apple Home',
  '米家',
  '华为',
  '涂鸦',
  'Matter',
  'KNX',
  '通用',
] as const

export type ProductPlatform = (typeof PRODUCT_PLATFORMS)[number]

const PLATFORM_SET = new Set<string>(PRODUCT_PLATFORMS)

export const isProductPlatform = (value: unknown): value is ProductPlatform =>
  typeof value === 'string' && PLATFORM_SET.has(value)
