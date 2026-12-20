/**
 * 同域隐蔽跳转核心处理（issue #327）。
 *
 * 独立放在 lib 中（供 `/go/p/[id]` 路由与 Vitest 单测共用，遵守 Next Route 导出规范）：
 * - 仅当产品存在且处于在售状态（`status === 'active'`）时允许跳转；
 * - 目标优先级：`jdAffiliateUrl` > `jdUrl` > `jdUrlFromSku(jdSkuId)`；
 * - 强制经 `resolveSafeJdTargetUrl` 校验（必须 `https://` 且主机为 `jd.com` / `*.jd.com`，
 *   绝不跳转任意外部域名）；
 * - 响应头强制附带 `Referrer-Policy: no-referrer`、`Cache-Control: private, no-store`、
 *   `X-Robots-Tag: noindex, nofollow`。
 */
import { getPayloadClient } from '@/lib/payload'
import { resolveSafeJdTargetUrl } from '@/lib/product-jd'
import {
  handleMpProductTaobaoTpwd,
  resolveSafeTbTargetUrl,
  type TbTpwdLookup,
} from '@/lib/product-tb'

export const JD_REDIRECT_HEADERS: Record<string, string> = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

export type JdRedirectLookup = (id: string) => Promise<{
  status?: string | null
  jdAffiliateUrl?: string | null
  jdUrl?: string | null
  jdSkuId?: string | null
} | null>

const defaultLookup: JdRedirectLookup = async (id: string) => {
  const payload = await getPayloadClient()
  const doc = await payload
    .findByID({
      collection: 'products',
      id,
      depth: 0,
      overrideAccess: true,
      select: {
        status: true,
        jdAffiliateUrl: true,
        jdUrl: true,
        jdSkuId: true,
      },
    })
    .catch(() => null)
  return doc as Awaited<ReturnType<JdRedirectLookup>>
}

export async function handleGoProductRedirect(
  rawId: string,
  lookup: JdRedirectLookup = defaultLookup,
): Promise<Response> {
  const id = rawId.trim()
  if (!id || id.length > 128 || /[\s/\\]/.test(id)) {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  const product = await lookup(id).catch(() => null)
  if (!product || product.status !== 'active') {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  const target = resolveSafeJdTargetUrl(product)
  if (!target) {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      ...JD_REDIRECT_HEADERS,
    },
  })
}

export type TbRedirectLookup = (id: string) => Promise<{
  status?: string | null
  tbUrl?: string | null
  tbItemId?: string | null
} | null>

const defaultTbRedirectLookup: TbRedirectLookup = async (id: string) => {
  const payload = await getPayloadClient()
  const doc = await payload
    .findByID({
      collection: 'products',
      id,
      depth: 0,
      overrideAccess: true,
      select: {
        status: true,
        tbUrl: true,
        tbItemId: true,
      },
    })
    .catch(() => null)
  return doc as Awaited<ReturnType<TbRedirectLookup>>
}

/**
 * 同域隐蔽跳转淘宝/天猫单品（`/go/p/[id]/tb`）：
 * - 仅允许在售商品（`status === 'active'`）；
 * - 强制经 `resolveSafeTbTargetUrl`（`product-tb.ts` 域名白名单）校验，杜绝开放重定向；
 * - 响应头强制附带 `Referrer-Policy: no-referrer`、`Cache-Control: private, no-store`、`X-Robots-Tag: noindex, nofollow`。
 */
export async function handleGoTaobaoRedirect(
  rawId: string,
  lookup: TbRedirectLookup = defaultTbRedirectLookup,
): Promise<Response> {
  const id = rawId.trim()
  if (!id || id.length > 128 || /[\s/\\]/.test(id)) {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  const product = await lookup(id).catch(() => null)
  if (!product || product.status !== 'active') {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  const target = resolveSafeTbTargetUrl(product)
  if (!target) {
    return new Response('Not Found', { status: 404, headers: JD_REDIRECT_HEADERS })
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      ...JD_REDIRECT_HEADERS,
    },
  })
}

const defaultTbTpwdLookup: TbTpwdLookup = async (id: string) => {
  const payload = await getPayloadClient()
  const doc = await payload
    .findByID({
      collection: 'products',
      id,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        status: true,
        tbTpwd: true,
      },
    })
    .catch(() => null)
  return doc as Awaited<ReturnType<TbTpwdLookup>>
}

/** 网页端按需获取单品淘口令（`/go/p/[id]/tb-tpwd`）：复用水密隐私头与在售校验。 */
export async function handleGoTaobaoTpwd(
  rawId: string,
  lookup: TbTpwdLookup = defaultTbTpwdLookup,
): Promise<Response> {
  return handleMpProductTaobaoTpwd(rawId, lookup)
}
