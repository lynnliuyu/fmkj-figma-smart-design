import { randomBytes } from 'node:crypto'

import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import { grantWelcomeBonusIfEligible } from '@/lib/credit-tasks'
import {
  hashToken,
  issueToken,
  loadActiveUser,
  MP_QR_WEB_CLIENT,
  readToken,
  revokeToken,
  wechatConfigured,
} from '@/lib/mp/auth'
import { getPayloadClient } from '@/lib/payload'
import { consumeRateLimit, requestIp } from '@/lib/rate-limit'
import { renderQrSvgDataUrl } from '@/lib/qr-svg'
import { safeRedirectPath } from '@/lib/safe-redirect'

const QR_TTL_MS = 3 * 60 * 1000
const FRESH_WELCOME_FALLBACK_WINDOW_MS = 15 * 60 * 1000
const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' } as const

/**
 * 仅对刚刚创建的新账号（createdAt 在 15 分钟内且余额 <= 10）执行扫码欢迎礼兜底，
 * 防止极少数无历史流水的老账号在扫码登录时被意外按新用户规则缩水成 +20 积分。
 */
function isFreshAccountForQrWelcomeFallback(user: {
  createdAt?: string | null
  aiCredits?: number | null
}): boolean {
  if (Number(user.aiCredits ?? 0) > 10) return false
  if (typeof user.createdAt === 'string' && user.createdAt.trim()) {
    const createdMs = Date.parse(user.createdAt)
    if (!Number.isFinite(createdMs)) return false
    const ageMs = Date.now() - createdMs
    if (ageMs < 0 || ageMs > FRESH_WELCOME_FALLBACK_WINDOW_MS) return false
  }
  return true
}

const QR_RATE_WINDOW_MS = 60 * 1000
const QR_RATE_MAX = 20
let accessToken: { value: string; expiresAt: number } | undefined
let accessTokenRequest: Promise<string | null> | undefined

async function getWechatAccessToken(): Promise<string | null> {
  if (accessToken && accessToken.expiresAt > Date.now()) return accessToken.value
  return (accessTokenRequest ??= (async () => {
    const params = new URLSearchParams({
      grant_type: 'client_credential',
      appid: process.env.WECHAT_MP_APPID!,
      secret: process.env.WECHAT_MP_SECRET!,
    })
    const res = await fetch('https://api.weixin.qq.com/cgi-bin/token?' + params, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    const json = (await res.json()) as { access_token?: string; expires_in?: number }
    if (!res.ok || !json.access_token) return null
    const ttl = Math.max(0, Math.min(7000, (json.expires_in ?? 7200) - 60))
    accessToken = { value: json.access_token, expiresAt: Date.now() + ttl * 1000 }
    return accessToken.value
  })().finally(() => {
    accessTokenRequest = undefined
  }))
}

/** 尝试调用微信官方 getwxacodeunlimit 生成小程序码；若未配置或小程序尚未发布正式版则返回 null，自动降级为标准 QR 码。 */
async function tryCreateWxacodeDataUrl(
  scene: string,
  requestedEnv?: string,
): Promise<string | null> {
  if (!wechatConfigured()) return null
  try {
    const token = await getWechatAccessToken()
    if (!token) return null

    const rawEnv = (requestedEnv || process.env.WECHAT_MP_ENV_VERSION || '').trim()
    const envVersion = rawEnv === 'trial' || rawEnv === 'develop' ? rawEnv : 'release'
    const codeRes = await fetch(
      `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene,
          page: 'pages/mine/index',
          check_path: false,
          env_version: envVersion,
          width: 280,
        }),
        signal: AbortSignal.timeout(6000),
      },
    )
    const contentType = codeRes.headers.get('content-type') ?? ''
    if (!codeRes.ok || contentType.includes('application/json')) return null
    const buf = Buffer.from(await codeRes.arrayBuffer())
    if (buf.length < 200) return null
    return `data:${contentType || 'image/png'};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

/**
 * 生成电脑网页端扫码登录二维码票据（3 分钟有效）。
 * ticket 固定 24 位（满足微信 getwxacodeunlimit scene <= 32 位的限制）。
 */
export async function POST(request: Request) {
  if (!consumeRateLimit('wechat-qr:' + requestIp(request), QR_RATE_MAX, QR_RATE_WINDOW_MS).ok) {
    return Response.json(
      { ok: false, error: '生成二维码太频繁，请稍后再试' },
      { status: 429, headers: NO_STORE_HEADERS },
    )
  }

  const body = (await request.json().catch(() => ({}))) as {
    redirectTo?: string
    preferMode?: 'wxacode' | 'qrcode' | 'trial'
  }
  const redirectTo = safeRedirectPath(body.redirectTo, '/projects')

  const ticket = randomBytes(18).toString('base64url') // 24 chars
  const expiresAt = new Date(Date.now() + QR_TTL_MS).toISOString()
  const payload = await getPayloadClient()

  await payload.create({
    collection: 'mp-sessions',
    data: {
      tokenHash: hashToken(ticket),
      kind: 'web-ticket',
      redirect: redirectTo,
      client: 'qr-pending',
      expiresAt,
      lastUsedAt: new Date().toISOString(),
    },
    overrideAccess: true,
    depth: 0,
  })
  void payload
    .delete({
      collection: 'mp-sessions',
      where: { expiresAt: { less_than: new Date().toISOString() } },
      overrideAccess: true,
      depth: 0,
    })
    .catch(() => null)

  const wxacode =
    body.preferMode === 'qrcode'
      ? null
      : await tryCreateWxacodeDataUrl(ticket, body.preferMode === 'trial' ? 'trial' : undefined)
  const qrImage = wxacode ?? renderQrSvgDataUrl(`fmkj-login:${ticket}`)

  return Response.json(
    {
      ok: true,
      ticket,
      qrImage,
      mode: wxacode ? (body.preferMode === 'trial' ? 'trial' : 'wxacode') : 'qrcode',
      expiresAt,
    },
    { headers: NO_STORE_HEADERS },
  )
}

/**
 * 电脑端轮询二维码扫码状态：
 * - pending：等待手机端扫码确认；
 * - confirmed：手机小程序已确认授权 → 消费票据并写入 mp-web-session Cookie，返回跳转地址；
 * - expired：票据不存在或已过期。
 */
export async function GET(request: Request) {
  const noStore = { headers: NO_STORE_HEADERS }
  const ticket = new URL(request.url).searchParams.get('ticket')?.trim() ?? ''
  if (ticket.length < 20 || ticket.length > 60) {
    return Response.json({ ok: true, status: 'expired' }, noStore)
  }

  const doc = await readToken(ticket, 'web-ticket')
  if (doc?.client === 'qr-pending') return Response.json({ ok: true, status: 'pending' }, noStore)
  if (doc?.client !== 'qr-confirmed') return Response.json({ ok: true, status: 'expired' }, noStore)

  const preUser = await loadActiveUser(relId(doc.user))
  if (!preUser)
    return Response.json({ ok: false, status: 'expired', error: '该账号已停用' }, noStore)

  // 先彻底撤销请求携带的全部旧微信会话，失败则直接中止，绝不消费票据或新建/泄漏新会话
  let staleMpCount = 0
  try {
    const stale = await appAuth.revokeStaleMpWebSessions()
    staleMpCount = stale.staleMpCount
  } catch {
    return Response.json(
      { ok: false, error: '清理旧登录状态失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }

  let consumed: Awaited<ReturnType<typeof readToken>>
  try {
    consumed = await readToken(ticket, 'web-ticket', { client: 'qr-confirmed', consume: true })
  } catch {
    return Response.json(
      { ok: false, error: '确认扫码票据失败，请重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
  if (!consumed) return Response.json({ ok: true, status: 'expired' }, noStore)
  const user = await loadActiveUser(relId(consumed.user))
  if (!user) return Response.json({ ok: false, status: 'expired', error: '该账号已停用' }, noStore)

  const { token: webToken, expiresAt } = await issueToken('web', {
    userId: String(user.id),
    client: MP_QR_WEB_CLIENT,
  })
  let setCookies: string[] = []
  try {
    const started = await appAuth.startMpWebSession(webToken, expiresAt, {
      writeToJar: false,
      skipRevoke: true,
      hadStaleMp: staleMpCount > 0,
    })
    setCookies = started?.setCookies ?? []
  } catch {
    await revokeToken(webToken).catch(() => null)
    return Response.json(
      { ok: false, error: '清理旧登录状态失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
  // 仅对刚注册的新账号执行欢迎礼兜底（+20 欢迎礼，叠加微信绑定 +10 = 30 积分；幂等且绝不触碰存量老账号）
  if (isFreshAccountForQrWelcomeFallback(user)) {
    await grantWelcomeBonusIfEligible(String(user.id)).catch(() => null)
  }

  const resHeaders = new Headers(NO_STORE_HEADERS)
  for (const setCookie of setCookies) {
    resHeaders.append('Set-Cookie', setCookie)
  }
  return Response.json(
    {
      ok: true,
      status: 'confirmed',
      redirectTo: safeRedirectPath(consumed.redirect, '/projects'),
    },
    { headers: resHeaders },
  )
}
