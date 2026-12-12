/**
 * 管理员专用：产品淘宝商品与淘口令同步/保存核心处理（Issue #388）。
 *
 * 权限与隐私边界（复用 `admin-jd-sync.ts` 鉴权逻辑）：
 * - POST 强制同源 / CSRF 校验（`rejectCrossOrigin`）；
 * - GET / POST 均强制要求 Payload `admins` 会话或 `isPlatformOperator` 桌面管理员；
 *   未登录返回 `401`，普通 `member` / 集成商返回 `403`；
 * - 绝不覆盖产品对外售价 `price`；
 * - 写回的 `product` 对象一律经 `toCatalogProduct` 脱敏，只保留 `hasTaobao: boolean`。
 */
import type { Payload } from 'payload'

import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import {
  authenticateAdminForJdSync,
  updateSyncedProduct,
  uploadSyncedProductImage,
  type AdminJdSyncDeps,
} from '@/lib/admin-jd-sync'
import { getPayloadClient } from '@/lib/payload'
import { resolveTbFields, validateTbTpwd } from '@/lib/product-tb'
import { executeTbProductSync, type FetchLike, type TaobaoUnionConfig } from '@/lib/taobao-union'
import type { Product } from '@/payload-types'

export type AdminTbSyncDeps = Pick<
  AdminJdSyncDeps,
  'authPayload' | 'getAppUser' | 'checkOperator'
> & {
  payload?: Payload
  config?: TaobaoUnionConfig
  env?: Record<string, string | undefined>
  fetchFn?: FetchLike
  gatewayUrl?: string
  timestamp?: string
  now?: () => Date
}

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

async function resolveAuthAndProduct(
  request: Request,
  productId: string,
  deps: AdminTbSyncDeps,
  opts: { checkCsrf: boolean },
): Promise<{ ok: true; payload: Payload; product: Product } | { ok: false; response: Response }> {
  if (opts.checkCsrf) {
    const csrf = rejectCrossOrigin(request)
    if (csrf) return { ok: false, response: csrf }
  }

  const auth = await authenticateAdminForJdSync(request, deps)
  if (!auth.ok) {
    return { ok: false, response: json({ ok: false, error: auth.error }, auth.status) }
  }

  const cleanId = productId.trim()
  if (!cleanId || cleanId.length > 128 || /[\s/\\]/.test(cleanId)) {
    return { ok: false, response: json({ ok: false, error: '产品 ID 无效' }, 400) }
  }

  const payload = deps.payload ?? (await getPayloadClient())
  const existing = (await payload
    .findByID({
      collection: 'products',
      id: cleanId,
      depth: 1,
      overrideAccess: true,
    })
    .catch(() => null)) as Product | null

  if (!existing) {
    return { ok: false, response: json({ ok: false, error: '未找到该产品' }, 404) }
  }

  return { ok: true, payload, product: existing }
}

/** 管理员读取单品私有淘宝推广字段（仅管理员可访问）。 */
export async function handleAdminProductTbGet(
  request: Request,
  productId: string,
  deps: AdminTbSyncDeps = {},
): Promise<Response> {
  const ctx = await resolveAuthAndProduct(request, productId, deps, { checkCsrf: false })
  if (!ctx.ok) return ctx.response

  return json(
    {
      ok: true,
      tbItemId: ctx.product.tbItemId ?? null,
      tbUrl: ctx.product.tbUrl ?? null,
      tbTpwd: ctx.product.tbTpwd ?? null,
      tbSyncedAt: ctx.product.tbSyncedAt ?? null,
    },
    200,
  )
}

/**
 * 管理员单品淘宝推广保存与 TOP 同步：
 * - `mode === 'manual'`（或显式提交 `tbTpwd` / `clear: true`）：校验并手工保存 `tbItemId` / `tbUrl` / `tbTpwd`，无需 TOP 密钥；
 * - 否则触发 `executeTbProductSync`：调用淘宝联盟 `16189` / `12340` / `11655` 同步物料并生成淘口令。
 */
export async function handleAdminProductTbSync(
  request: Request,
  productId: string,
  deps: AdminTbSyncDeps = {},
): Promise<Response> {
  const ctx = await resolveAuthAndProduct(request, productId, deps, { checkCsrf: true })
  if (!ctx.ok) return ctx.response

  let body: {
    input?: unknown
    tbItemId?: unknown
    tbUrl?: unknown
    tbTpwd?: unknown
    mode?: unknown
    clear?: unknown
    overwriteImage?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ ok: false, error: '请求体必须为合法 JSON' }, 400)
  }

  const { payload, product: existing } = ctx
  const nowIso = (deps.now?.() ?? new Date()).toISOString()

  const respondTbUpdate = async (
    data: Record<string, unknown>,
    mode: 'clear' | 'manual' | 'top',
    extra: {
      tbItemId?: string | null
      tbUrl?: string | null
      tbTpwd?: string | null
      tbSyncedAt?: string | null
      imageUpdated?: boolean
      marketPriceHint?: number | null
    } = {},
  ) => {
    const { updated, catalogProduct } = await updateSyncedProduct(payload, existing.id, data)
    const isClear = mode === 'clear'
    return json(
      {
        ok: true,
        product: catalogProduct,
        synced: {
          mode,
          tbItemId: isClear ? null : (updated.tbItemId ?? extra.tbItemId ?? null),
          tbUrl: isClear ? null : (updated.tbUrl ?? extra.tbUrl ?? null),
          tbTpwd: isClear ? null : (updated.tbTpwd ?? extra.tbTpwd ?? null),
          tbSyncedAt: isClear ? null : (updated.tbSyncedAt ?? extra.tbSyncedAt ?? null),
          imageUpdated: extra.imageUpdated ?? false,
          marketPriceHint: extra.marketPriceHint ?? null,
        },
      },
      200,
    )
  }

  // 清空全部淘宝私有字段
  if (body.clear === true) {
    return respondTbUpdate({ tbItemId: null, tbUrl: null, tbTpwd: null, tbSyncedAt: null }, 'clear')
  }

  const manualTpwdStr = typeof body.tbTpwd === 'string' ? body.tbTpwd.trim() : ''
  const isManual = body.mode === 'manual' || (body.mode !== 'top' && manualTpwdStr.length > 0)

  if (isManual) {
    const resolved = resolveTbFields(
      body.tbItemId !== undefined ? body.tbItemId : (body.input ?? existing.tbItemId ?? ''),
      body.tbUrl !== undefined ? body.tbUrl : (existing.tbUrl ?? ''),
    )
    if (!resolved.ok) return json({ ok: false, error: resolved.error }, 400)

    const tpwdCheck = validateTbTpwd(
      body.tbTpwd !== undefined ? body.tbTpwd : (existing.tbTpwd ?? null),
    )
    if (!tpwdCheck.ok) return json({ ok: false, error: tpwdCheck.error }, 400)

    return respondTbUpdate(
      {
        tbItemId: resolved.tbItemId,
        tbUrl: resolved.tbUrl,
        tbTpwd: tpwdCheck.value,
        tbSyncedAt: nowIso,
      },
      'manual',
      { tbSyncedAt: nowIso },
    )
  }

  // 淘宝联盟 TOP 接口同步链路
  const inputRaw =
    typeof body.input === 'string'
      ? body.input.trim()
      : typeof body.tbUrl === 'string' && body.tbUrl.trim()
        ? body.tbUrl.trim()
        : typeof body.tbItemId === 'string' && body.tbItemId.trim()
          ? body.tbItemId.trim()
          : ''

  const syncRes = await executeTbProductSync({
    input: inputRaw,
    productName: existing.name,
    existingItemId: existing.tbItemId ?? null,
    existingUrl: existing.tbUrl ?? null,
    hasExistingImage: Boolean(existing.image),
    overwriteImage: body.overwriteImage === true,
    config: deps.config,
    env: deps.env,
    fetchFn: deps.fetchFn,
    gatewayUrl: deps.gatewayUrl,
    timestamp: deps.timestamp,
  })
  if (!syncRes.ok) return json({ ok: false, error: syncRes.error }, syncRes.status)

  let uploadedMediaId: string | null = null
  if (syncRes.image) {
    try {
      uploadedMediaId = await uploadSyncedProductImage(payload, {
        prefix: 'tb',
        alt: existing.name,
        itemKey: syncRes.tbItemId,
        productId: existing.id,
        image: syncRes.image,
      })
    } catch {
      return json({ ok: false, error: '淘宝主图转存到本地媒体库失败' }, 500)
    }
  }

  const patchData: Record<string, unknown> = {
    tbUrl: syncRes.tbUrl,
    tbTpwd: syncRes.tbTpwd,
    tbSyncedAt: nowIso,
  }
  if (syncRes.tbItemId) patchData.tbItemId = syncRes.tbItemId
  if (uploadedMediaId) patchData.image = uploadedMediaId

  return respondTbUpdate(patchData, 'top', {
    tbItemId: syncRes.tbItemId,
    tbUrl: syncRes.tbUrl,
    tbTpwd: syncRes.tbTpwd,
    tbSyncedAt: nowIso,
    imageUpdated: Boolean(uploadedMediaId),
    marketPriceHint: syncRes.marketPriceHint,
  })
}
