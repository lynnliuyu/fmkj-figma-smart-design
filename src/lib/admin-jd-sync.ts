/**
 * 管理员专用：京东联盟主图同步、私有返佣链接生成与参考价写入。
 *
 * 权限铁律：
 * - 强制同源 / CSRF 校验（`rejectCrossOrigin`）；
 * - 必须为 Payload `admins` 会话，或通过 `isPlatformOperator` 校验的桌面端管理员会话；
 * - 未登录返回 `401`，普通 `member` / 集成商返回 `403`；
 * - 绝不覆盖产品对外售价 `price`；
 * - 下载主图先经 `*.360buyimg.com` 白名单转存至 Payload `media`，再写回产品；
 * - 返回给前端的 `product` 对象经 `toCatalogProduct` 剥离敏感字段，只保留 `hasJdLink`。
 */
import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { CACHE_TAGS, expireTag } from '@/lib/cache-tags'
import { toCatalogProduct, type CatalogProduct } from '@/lib/cached-data'
import { executeJdProductSync, type FetchLike, type JdUnionConfig } from '@/lib/jd-union'
import { getPayloadClient } from '@/lib/payload'
import { isPlatformOperator } from '@/lib/platform-operator'
import type { Media, Product } from '@/payload-types'

const MAX_MARKET_PRICE = 10_000_000

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

function parseOptionalMarketPrice(
  value: unknown,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null }
  }
  const num = typeof value === 'string' ? Number(value.trim()) : value
  if (typeof num !== 'number' || !Number.isFinite(num)) {
    return { ok: false, error: '参考价必须是有效数字' }
  }
  if (num < 0 || num > MAX_MARKET_PRICE) {
    return { ok: false, error: '参考价超出合理范围（0 ~ 10000000）' }
  }
  return { ok: true, value: Math.round(num * 100) / 100 }
}

export async function uploadSyncedProductImage(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  opts: {
    prefix: 'jd' | 'tb'
    alt: string
    itemKey: string | null
    productId: string | number
    image: { data: Buffer; mimetype: string; extension: string }
  },
): Promise<string> {
  const base =
    (opts.itemKey || String(opts.productId)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) ||
    'product'
  const media = (await payload.create({
    collection: 'media',
    data: { alt: opts.alt },
    file: {
      data: opts.image.data,
      mimetype: opts.image.mimetype,
      name: `${opts.prefix}-${base}-${Date.now().toString(36)}.${opts.image.extension}`,
      size: opts.image.data.length,
    },
    overrideAccess: true,
    depth: 0,
  })) as Media
  return String(media.id)
}

export async function updateSyncedProduct(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  productId: string | number,
  data: Record<string, unknown>,
): Promise<{ updated: Product; catalogProduct: CatalogProduct }> {
  const updated = (await payload.update({
    collection: 'products',
    id: productId,
    data: data as never,
    depth: 2,
    overrideAccess: true,
  })) as Product
  expireTag(CACHE_TAGS.catalog)
  expireTag(CACHE_TAGS.showcase)
  return { updated, catalogProduct: toCatalogProduct(updated) }
}

export type AdminAuthCheckResult = { ok: true } | { ok: false; status: 401 | 403; error: string }

/**
 * 严格判定系统管理员身份：
 * 1. Payload 后台 `admins` 会话（`payload-token` / `Authorization: JWT`）；
 * 2. 或桌面端 `app-session` 登录用户且满足 `isPlatformOperator(user)`（`PLATFORM_ADMIN_EMAILS` / 同邮箱在 `admins` 集合）；
 * 3. 普通 `member`（启用中的 `users`）返回 403；完全未登录返回 401。
 */
export async function authenticateAdminForJdSync(
  request: Request,
  deps: {
    authPayload?: (
      headers: Headers,
    ) => Promise<{ user: { collection?: string; email?: string | null } | null }>
    getAppUser?: () => Promise<{
      collection?: string
      email?: string | null
      status?: string
    } | null>
    checkOperator?: (user: { email?: string | null }) => Promise<boolean>
  } = {},
): Promise<AdminAuthCheckResult> {
  const payload = deps.authPayload ? null : await getPayloadClient()
  const authRes = deps.authPayload
    ? await deps.authPayload(request.headers).catch(() => ({ user: null }))
    : await payload!.auth({ headers: request.headers }).catch(() => ({ user: null }))

  const headerUser = authRes?.user as {
    collection?: string
    email?: string | null
    status?: string
  } | null
  if (headerUser?.collection === 'admins') {
    return { ok: true }
  }

  const checkOp = deps.checkOperator ?? isPlatformOperator

  const appUser = deps.getAppUser
    ? await deps.getAppUser().catch(() => null)
    : await appAuth.getCurrentUser(false).catch(() => null)

  const user = appUser ?? headerUser
  if (!user) {
    return { ok: false, status: 401, error: '请先登录后再执行同步' }
  }

  if (user.collection === 'users' && user.status && user.status !== 'active') {
    return { ok: false, status: 403, error: '当前账号已停用' }
  }

  if (await checkOp(user)) {
    return { ok: true }
  }

  return { ok: false, status: 403, error: '仅系统管理员可操作京东同步配置' }
}

export type AdminJdSyncDeps = {
  config?: JdUnionConfig
  fetchFn?: FetchLike
  gatewayUrl?: string
  timestamp?: string
  authPayload?: Parameters<typeof authenticateAdminForJdSync>[1] extends infer D
    ? D extends { authPayload?: infer A }
      ? A
      : never
    : never
  getAppUser?: () => Promise<{ collection?: string; email?: string | null; status?: string } | null>
  checkOperator?: (user: { email?: string | null }) => Promise<boolean>
  payload?: Awaited<ReturnType<typeof getPayloadClient>>
}

export async function handleAdminProductJdSync(
  request: Request,
  rawProductId: string,
  deps: AdminJdSyncDeps = {},
): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const productId = rawProductId.trim()
  if (!productId || productId.length > 128 || /\s|\//.test(productId)) {
    return json({ ok: false, error: '产品 ID 无效' }, 404)
  }

  const auth = await authenticateAdminForJdSync(request, {
    authPayload: deps.authPayload,
    getAppUser: deps.getAppUser,
    checkOperator: deps.checkOperator,
  })
  if (!auth.ok) {
    return json({ ok: false, error: auth.error }, auth.status)
  }

  let bodyRaw: unknown
  try {
    bodyRaw = await request.json()
  } catch {
    return json({ ok: false, error: '请求体必须是有效的 JSON' }, 400)
  }
  if (!bodyRaw || typeof bodyRaw !== 'object' || Array.isArray(bodyRaw)) {
    return json({ ok: false, error: '请求体格式错误' }, 400)
  }
  const body = bodyRaw as Record<string, unknown>

  const parsedPrice = parseOptionalMarketPrice(body.marketPrice)
  if (!parsedPrice.ok) {
    return json({ ok: false, error: parsedPrice.error }, 400)
  }
  const overwriteImage = body.overwriteImage === true

  const payload = deps.payload ?? (await getPayloadClient())
  const existing = (await payload
    .findByID({
      collection: 'products',
      id: productId,
      depth: 1,
      overrideAccess: true,
    })
    .catch(() => null)) as Product | null

  if (!existing) {
    return json({ ok: false, error: '产品不存在或已被删除' }, 404)
  }

  const inputValue =
    typeof body.input === 'string' && body.input.trim()
      ? body.input.trim()
      : existing.jdItemId || existing.jdUrl || existing.jdSkuId || ''

  const syncRes = await executeJdProductSync({
    input: inputValue,
    existingItemId: existing.jdItemId ?? null,
    existingSkuId: existing.jdSkuId ?? null,
    hasExistingImage: Boolean(existing.image),
    overwriteImage,
    config: deps.config,
    fetchFn: deps.fetchFn,
    gatewayUrl: deps.gatewayUrl,
    timestamp: deps.timestamp,
  })

  if (!syncRes.ok) {
    return json({ ok: false, error: syncRes.error }, syncRes.status)
  }

  let uploadedMediaId: string | null = null
  if (syncRes.image) {
    try {
      uploadedMediaId = await uploadSyncedProductImage(payload, {
        prefix: 'jd',
        alt: existing.name,
        itemKey: syncRes.jdSkuId ?? syncRes.jdItemId,
        productId: existing.id,
        image: syncRes.image,
      })
    } catch {
      return json({ ok: false, error: '主图转存到本地媒体库失败' }, 500)
    }
  }

  const nowIso = new Date().toISOString()
  // 绝不写入 `price`（对外售价）：只更新关联图片、私有跳转字段与参考价。
  const patchData: Record<string, unknown> = { jdAffiliateUrl: syncRes.jdAffiliateUrl }
  if (syncRes.jdItemId) patchData.jdItemId = syncRes.jdItemId
  if (syncRes.jdSkuId) patchData.jdSkuId = syncRes.jdSkuId
  if (uploadedMediaId) patchData.image = uploadedMediaId

  if (syncRes.priceSynced && syncRes.marketPrice !== null) {
    patchData.marketPrice = syncRes.marketPrice
    patchData.jdPriceSyncedAt = nowIso
    patchData.priceCheckedAt = nowIso
  } else if (parsedPrice.value !== null) {
    patchData.marketPrice = parsedPrice.value
    patchData.priceCheckedAt = nowIso
  }

  const { catalogProduct } = await updateSyncedProduct(payload, existing.id, patchData)

  return json(
    {
      ok: true,
      product: catalogProduct,
      synced: {
        jdItemId: syncRes.jdItemId,
        imageUpdated: Boolean(uploadedMediaId),
        affiliateUrlSaved: true,
        priceSynced: syncRes.priceSynced,
        priceHint: syncRes.priceHint,
      },
    },
    200,
  )
}
