import { wechatConfigured } from '@/lib/mp/auth'

export const WECHAT_TOKEN_TIMEOUT_MS = 1_800
export const WECHAT_WXACODE_TIMEOUT_MS = 2_200
export const WECHAT_CIRCUIT_OPEN_MS = 60_000
export const WECHAT_TOKEN_PROACTIVE_REFRESH_MS = 5 * 60 * 1000

const TOKEN_INVALID_ERRCODES = new Set([40001, 40014, 42001])

let accessToken: { value: string; expiresAt: number; ttlMs: number } | undefined
let accessTokenRequest: Promise<string | null> | undefined
let circuitOpenUntil = 0

function isCircuitOpen(now = Date.now()): boolean {
  return circuitOpenUntil > now
}

function tripCircuit(now = Date.now()): void {
  circuitOpenUntil = now + WECHAT_CIRCUIT_OPEN_MS
}

function resetCircuit(): void {
  circuitOpenUntil = 0
}

async function fetchWechatAccessToken(): Promise<string | null> {
  return (accessTokenRequest ??= (async () => {
    try {
      const params = new URLSearchParams({
        grant_type: 'client_credential',
        appid: process.env.WECHAT_MP_APPID!,
        secret: process.env.WECHAT_MP_SECRET!,
      })
      const res = await fetch('https://api.weixin.qq.com/cgi-bin/token?' + params, {
        cache: 'no-store',
        signal: AbortSignal.timeout(WECHAT_TOKEN_TIMEOUT_MS),
      })
      const json = (await res.json().catch(() => ({}))) as {
        access_token?: string
        expires_in?: number
      }
      if (!res.ok || !json.access_token) {
        tripCircuit()
        return null
      }
      const ttlSec = Math.max(60, Math.min(7000, (json.expires_in ?? 7200) - 60))
      const ttlMs = ttlSec * 1000
      accessToken = { value: json.access_token, expiresAt: Date.now() + ttlMs, ttlMs }
      resetCircuit()
      return accessToken.value
    } catch {
      tripCircuit()
      return null
    }
  })().finally(() => {
    accessTokenRequest = undefined
  }))
}

async function getWechatAccessToken(): Promise<string | null> {
  const now = Date.now()
  if (accessToken && accessToken.expiresAt > now) {
    // 距离过期不足 5 分钟时在后台静默预刷新（仅针对 TTL > 5 分钟的令牌，避免 expires_in <= 360 无限续期）
    if (
      accessToken.ttlMs > WECHAT_TOKEN_PROACTIVE_REFRESH_MS &&
      accessToken.expiresAt - now <= WECHAT_TOKEN_PROACTIVE_REFRESH_MS &&
      !accessTokenRequest &&
      !isCircuitOpen(now)
    ) {
      void fetchWechatAccessToken()
    }
    return accessToken.value
  }
  if (isCircuitOpen(now)) return null
  return fetchWechatAccessToken()
}

/**
 * 尝试调用微信官方 getwxacodeunlimit 生成小程序码：
 * - 上游 token 超时 1800ms、wxacode 超时 2200ms；
 * - 任一上游故障立即熔断 60s，熔断窗口内直接返回 null 秒级降级到本地 SVG QR；
 * - 令牌距过期不足 5 分钟时后台主动续期。
 */
export async function tryCreateWxacodeDataUrl(
  scene: string,
  requestedEnv?: string,
): Promise<string | null> {
  if (!wechatConfigured()) return null
  if (isCircuitOpen()) return null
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
        signal: AbortSignal.timeout(WECHAT_WXACODE_TIMEOUT_MS),
      },
    )
    const contentType = codeRes.headers.get('content-type') ?? ''
    if (!codeRes.ok || contentType.includes('application/json')) {
      if (contentType.includes('application/json')) {
        const errJson = (await codeRes.json().catch(() => null)) as { errcode?: number } | null
        if (errJson?.errcode && TOKEN_INVALID_ERRCODES.has(errJson.errcode)) {
          accessToken = undefined
          return null
        }
      }
      tripCircuit()
      return null
    }
    const buf = Buffer.from(await codeRes.arrayBuffer())
    if (buf.length < 200) {
      tripCircuit()
      return null
    }
    resetCircuit()
    return `data:${contentType || 'image/png'};base64,${buf.toString('base64')}`
  } catch {
    tripCircuit()
    return null
  }
}

/** 仅供单元测试重置微信令牌与 60s 熔断器状态。 */
export function resetWxacodeStateForTest(): void {
  accessToken = undefined
  accessTokenRequest = undefined
  circuitOpenUntil = 0
}

/** 仅供单元测试观测当前令牌过期时间与熔断截止时间。 */
export function getWxacodeStateForTest(): {
  hasToken: boolean
  tokenExpiresAt: number | null
  circuitOpenUntil: number
} {
  return {
    hasToken: Boolean(accessToken),
    tokenExpiresAt: accessToken?.expiresAt ?? null,
    circuitOpenUntil,
  }
}
