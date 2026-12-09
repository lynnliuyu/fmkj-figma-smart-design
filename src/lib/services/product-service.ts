/**
 * 产品库的服务端写操作（网页 Server Action 使用）。
 *
 * 边界：
 *   - 权限：只有启用中的成员与后台 CMS 管理员能改（与集合 `cmsAdminOrMember` 一致）；
 *   - 字段：抽屉只允许改短名 / 售价 / 适用生态 / 说明 / 京东信息（allowlist 见 product-quick-edit）；
 *   - 写法：`overrideAccess: false` + 真实用户，集合级校验与 hook 仍然生效；
 *   - 缓存：products 的 afterChange hook 会清 `CACHE_TAGS.catalog`，这里不再重复清。
 */
import { APIError, ValidationError } from 'payload'

import type { CatalogProduct } from '@/lib/cached-data'
import { toCatalogProduct } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { deriveHasJdLink } from '@/lib/product-jd'
import { deriveHasTaobao, TB_CATALOG_SELECT_FIELDS } from '@/lib/product-tb'
import {
  canQuickEditProduct,
  validateQuickEdit,
  type QuickEditInput,
  type QuickEditResult,
} from '@/lib/product-quick-edit'
import type { Product, User } from '@/payload-types'

/** 把保存失败翻译成成员能看懂的说明，不把 500 的原始报错丢到界面上。 */
export function productFailure(error: unknown, fallback = '保存失败，请稍后重试'): string {
  if (error instanceof ValidationError) {
    const fieldError = error.data?.errors?.find((e) => e.message)?.message
    return fieldError ?? '有字段未通过校验，请检查后重试'
  }
  if (error instanceof APIError && error.status < 500) return error.message
  const status = (error as { status?: number })?.status
  if (status === 403) return '没有权限修改该产品'
  if (status === 404) return '产品不存在或已被删除'
  console.error('[products]', fallback, error)
  return fallback
}

/**
 * 抽屉内快捷更新一个产品。
 * 返回可序列化结果，由客户端 `router.refresh()` 刷新列表（server action 里不做 revalidate）。
 */
export async function updateProductQuick(
  user: User | null,
  raw: QuickEditInput,
): Promise<QuickEditResult<CatalogProduct>> {
  if (!canQuickEditProduct(user)) return { ok: false, error: '没有权限修改产品，请重新登录' }
  const parsed = validateQuickEdit(raw)
  if (!parsed.ok) return parsed

  const payload = await getPayloadClient()
  try {
    const updated = await payload.update({
      collection: 'products',
      id: parsed.id,
      data: parsed.data,
      depth: 2,
      user: user as User,
      overrideAccess: false,
      select: {
        name: true,
        shortName: true,
        sku: true,
        price: true,
        marketPrice: true,
        priceCheckedAt: true,
        unit: true,
        stock: true,
        description: true,
        platforms: true,
        status: true,
        deviceType: true,
        jdPriceSyncedAt: true,
        tags: true,
        updatedAt: true,
        brand: true,
        category: true,
        image: true,
      },
      populate: {
        brands: { name: true, slug: true, logo: true },
        categories: { name: true, slug: true },
        media: { url: true, filename: true, alt: true },
      },
    })
    const catalogProduct = toCatalogProduct(updated as Product)
    // 成员调用时 overrideAccess: false 会隐藏 jdAffiliateUrl 与 tb*；这里仅派生纯布尔 hasJdLink / hasTaobao，绝不回传私密字段
    const linkDoc = await payload
      .findByID({
        collection: 'products',
        id: parsed.id,
        depth: 0,
        overrideAccess: true,
        select: {
          jdAffiliateUrl: true,
          jdUrl: true,
          jdSkuId: true,
          ...TB_CATALOG_SELECT_FIELDS,
        },
      })
      .catch(() => null)
    if (linkDoc) {
      catalogProduct.hasJdLink = deriveHasJdLink(linkDoc)
      catalogProduct.hasTaobao = deriveHasTaobao(linkDoc)
    }
    return { ok: true, product: catalogProduct }
  } catch (error) {
    return { ok: false, error: productFailure(error) }
  }
}
