import fs from 'node:fs'
import { cookies, headers } from 'next/headers'
import { cache } from 'react'

import { getPayloadClient } from '@/lib/payload'
import { grantTaskCreditIfEligible, isRealUserEmail } from '@/lib/credit-tasks'
import { resolveUserFromToken, revokeToken, TokenRevocationError } from '@/lib/mp/auth'
import type { User } from '@/payload-types'

const APP_SESSION_COOKIE = 'app-session'
const SIGNED_OUT_SENTINEL = 'signed-out'
/**
 * 微信会话 Cookie：
 * - 桌面/网页微信扫码登录（`mp-qr-web`）：30 天有效 + 超过 24 小时活跃访问自动滑动续期；
 * - 小程序 web-view 打印页（`web-view`）：严格 2 小时固定有效，不滑动续期。
 */
const MP_WEB_COOKIE = 'mp-web-session'
const PREVIEW_SESSION_FILE = '/tmp/fmkj-preview-session.json'

/**
 * 若数据库滑动续期发生在 Next.js Server Component render 阶段（此时 `cookies().set()` 为只读），
 * 记录待同步的 sessionId，在随后首次可写 Cookie 的 Route Handler / Server Action 请求中补写
 * HttpOnly Cookie 的最新 30 天过期时间，避免浏览器侧 Cookie 仍停留在旧过期时间导致提前掉线。
 */
const MAX_PENDING_COOKIE_SYNC = 4096
const pendingMpCookieSync = new Map<string, string>()

function rememberPendingMpCookieSync(sessionId: string, expiresAt: string) {
  if (pendingMpCookieSync.has(sessionId)) pendingMpCookieSync.delete(sessionId)
  else if (pendingMpCookieSync.size >= MAX_PENDING_COOKIE_SYNC) {
    const oldestKey = pendingMpCookieSync.keys().next().value
    if (oldestKey !== undefined) pendingMpCookieSync.delete(oldestKey)
  }
  pendingMpCookieSync.set(sessionId, expiresAt)
}

/** 仅供单测清理进程内待同步 Cookie 状态。 */
export function resetPendingMpCookieSyncForTest() {
  pendingMpCookieSync.clear()
}

/**
 * 从原始 HTTP `Cookie` 请求头解析指定名称的全部同名 Cookie 值（保留出现顺序、去重）。
 * Next.js `RequestCookies` 内部以 Cookie 名为单键 Map，遇到同名多值时会静默丢弃前序值，
 * 因此必须在 `headers().get('cookie')` 上解析全部同名值以防漏撤销。
 */
export function parseRawCookieHeader(
  cookieHeader: string | null | undefined,
  name: string,
): string[] {
  if (!cookieHeader) return []
  const values: string[] = []
  const seen = new Set<string>()
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    if (trimmed.slice(0, eq).trim() !== name) continue
    let raw = trimmed.slice(eq + 1).trim()
    if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
      raw = raw.slice(1, -1)
    }
    let decoded = raw
    if (raw.includes('%')) {
      try {
        decoded = decodeURIComponent(raw)
      } catch {
        decoded = raw
      }
    }
    if (!decoded || seen.has(decoded)) continue
    seen.add(decoded)
    values.push(decoded)
  }
  return values
}

async function readCookieValues(
  jar: Awaited<ReturnType<typeof cookies>>,
  name: string,
): Promise<string[]> {
  const values: string[] = []
  const seen = new Set<string>()
  const add = (v: string | undefined | null) => {
    if (!v || seen.has(v)) return
    seen.add(v)
    values.push(v)
  }

  const h = await headers().catch(() => null)
  for (const v of parseRawCookieHeader(h?.get('cookie'), name)) {
    add(v)
  }

  if (typeof jar.getAll === 'function') {
    for (const c of jar.getAll(name)) {
      add(c.value)
    }
  } else {
    add(jar.get?.(name)?.value)
  }
  return values
}

async function revokeAllMpTokens(tokens: string[]): Promise<void> {
  if (tokens.length === 0) return
  const results = await Promise.allSettled(tokens.map((t) => revokeToken(t)))
  const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failures.length > 0) {
    throw new TokenRevocationError(
      `服务端撤销 ${failures.length}/${tokens.length} 枚会话令牌失败`,
      failures.map((f) => f.reason),
    )
  }
}

type SessionCookieOpts = {
  httpOnly: boolean
  sameSite: 'lax' | 'none'
  secure: boolean
  path: string
  partitioned?: boolean
}

function serializeClearCookie(name: string, opts: SessionCookieOpts): string {
  const parts = [
    `${name}=`,
    `Path=${opts.path}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ]
  if (opts.httpOnly) parts.push('HttpOnly')
  if (opts.secure) parts.push('Secure')
  parts.push(`SameSite=${opts.sameSite === 'none' ? 'None' : 'Lax'}`)
  if (opts.partitioned) parts.push('Partitioned')
  return parts.join('; ')
}

/**
 * 若当前环境使用 Partitioned Cookie，或同一请求中携带了多枚同名 Cookie，
 * 补发对侧属性组合（Partitioned ↔ 非 Partitioned）的清理 Set-Cookie 头，
 * 避免浏览器端因分区键不同而残留旧 Cookie。
 */
function buildExtraClearSetCookies(
  name: string,
  opts: SessionCookieOpts,
  observedCount: number,
): string[] {
  if (opts.partitioned) {
    return [serializeClearCookie(name, { ...opts, sameSite: 'lax', partitioned: false })]
  }
  if (opts.secure && observedCount > 1) {
    return [
      serializeClearCookie(name, { ...opts, sameSite: 'none', secure: true, partitioned: true }),
    ]
  }
  return []
}

type PreviewSessionState = { userId: string | 'signed-out' | null; at: number }

function readPreviewSession(): PreviewSessionState | null {
  if (!previewDemoEnabled()) return null
  try {
    if (!fs.existsSync(PREVIEW_SESSION_FILE)) return null
    return JSON.parse(fs.readFileSync(PREVIEW_SESSION_FILE, 'utf8')) as PreviewSessionState
  } catch {
    return null
  }
}

function writePreviewSession(userId: string | 'signed-out' | null) {
  if (!previewDemoEnabled()) return
  try {
    fs.writeFileSync(PREVIEW_SESSION_FILE, JSON.stringify({ userId, at: Date.now() }))
  } catch {
    /* ignore */
  }
}

/**
 * 只在 Figma Make 沙盒环境（FIGMA=1，含 next dev 与 deploy-preview 预览面板）启用：
 * 跨站 iframe 拦截第三方 Cookie 时自动回退到服务端预览会话或默认演示账号，避免卡在登录页死循环。
 * 自托管 Docker 服务器没有 FIGMA=1，一律严格校验真实 Cookie。
 */
export const previewDemoEnabled = () => process.env.FIGMA === '1'

/**
 * Cookie 策略：
 * - Figma Make 预览运行在跨站 HTTPS iframe 中，使用 SameSite=None + Secure + Partitioned（本地 localhost 调试回退为 Lax）；
 * - 自托管服务器与本地开发根据当前请求的真实协议（x-forwarded-proto / origin）决定 Secure，避免 .env 写了 https:// 但用 HTTP 访问时 Cookie 被浏览器拒收。
 */
async function sessionCookieOptions() {
  const h = await headers().catch(() => null)
  const host = h?.get('x-forwarded-host') || h?.get('host') || ''
  const proto = h?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  const origin = h?.get('origin') || h?.get('referer') || ''
  const isLocalHttp =
    (host.startsWith('localhost') || host.startsWith('127.0.0.1')) &&
    proto !== 'https' &&
    !origin.startsWith('https://')

  if (process.env.FIGMA === '1') {
    if (isLocalHttp) {
      return { httpOnly: true, sameSite: 'lax' as const, secure: false, path: '/' }
    }
    return { httpOnly: true, sameSite: 'none' as const, secure: true, partitioned: true, path: '/' }
  }
  const isHttps = proto
    ? proto === 'https'
    : origin
      ? origin.startsWith('https://')
      : !isLocalHttp && Boolean(process.env.PUBLIC_URL?.startsWith('https://'))
  return { httpOnly: true, sameSite: 'lax' as const, secure: isHttps, path: '/' }
}

/**
 * Figma Make 预览环境兜底：沙箱重启后预览子域名会更换，且部分浏览器在跨站 iframe 中拦截第三方 Cookie。
 * 当预览环境未携带 Cookie（且未主动点击退出登录）时，自动回退到内置演示管理员账号（demo@fmkj.dev），避免卡在登录页死循环。
 */
async function resolvePreviewFallbackUser(): Promise<User | null> {
  if (!previewDemoEnabled()) return null
  const payload = await getPayloadClient()
  const memUserId = readPreviewSession()?.userId
  if (memUserId === SIGNED_OUT_SENTINEL) return null
  if (memUserId) {
    const memUser = await payload
      .findByID({ collection: 'users', id: memUserId, depth: 0, overrideAccess: true })
      .catch(() => null)
    if (memUser && (memUser as User).status === 'active') {
      return { ...(memUser as User), collection: 'users' } as User
    }
  }
  const preferred = await payload
    .find({
      collection: 'users',
      where: { and: [{ email: { equals: 'demo@fmkj.dev' } }, { status: { equals: 'active' } }] },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  if (preferred?.docs[0]) {
    return { ...(preferred.docs[0] as User), collection: 'users' } as User
  }
  const anyActive = await payload
    .find({
      collection: 'users',
      where: { status: { equals: 'active' } },
      sort: 'createdAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  return anyActive?.docs[0]
    ? ({ ...(anyActive.docs[0] as User), collection: 'users' } as User)
    : null
}

/**
 * 员工登录（app-session Cookie），与 Payload 后台的 CMS 登录完全独立。
 * 只读取 app-session，只认 `users` 集合的身份。
 */
export function createAppAuth(appUserCollection: 'users') {
  const getCurrentUser = cache(async (allowPreviewFallback = true): Promise<User | null> => {
    // 必须在第一行调用 cookies()，确保所有鉴权路由在 Next.js 构建中始终保持 Dynamic (ƒ)，绝不被静态缓存
    const jar = await cookies()
    // 浏览器中可能同时存在旧的非 Partitioned Cookie（如 signed-out）与新的 Partitioned JWT Cookie，遍历全部同名值优先取有效 JWT
    const allTokens = await readCookieValues(jar, APP_SESSION_COOKIE)
    const jwtTokens = allTokens.filter((t) => t !== SIGNED_OUT_SENTINEL)
    const hasSignedOutCookie = allTokens.includes(SIGNED_OUT_SENTINEL)

    if (allowPreviewFallback && previewDemoEnabled()) {
      const previewState = readPreviewSession()
      if (previewState?.userId && previewState.userId !== SIGNED_OUT_SENTINEL) {
        const fallback = await resolvePreviewFallbackUser()
        if (fallback) return fallback
      }
      if (previewState?.userId === SIGNED_OUT_SENTINEL && jwtTokens.length === 0) return null
    }

    if (jwtTokens.length > 0) {
      const payload = await getPayloadClient()
      for (const token of jwtTokens.reverse()) {
        const authHeaders = new Headers({ Authorization: `JWT ${token}` })
        const { user } = await payload.auth({ headers: authHeaders }).catch(() => ({ user: null }))
        if (user && user.collection === appUserCollection) {
          const appUser = user as User & { collection: string }
          if (appUser.status === 'active') {
            if (previewDemoEnabled() && readPreviewSession()?.userId === SIGNED_OUT_SENTINEL) {
              writePreviewSession(String(appUser.id))
            }
            return appUser
          }
        }
      }
    }
    const mpTokens = await readCookieValues(jar, MP_WEB_COOKIE)
    if (mpTokens.length > 0) {
      for (const mpToken of [...mpTokens].reverse()) {
        const resolved = await resolveUserFromToken(mpToken, 'web')
        if (!resolved) continue
        if (resolved.sliding && (resolved.renewed || pendingMpCookieSync.has(resolved.sessionId))) {
          const opts = await sessionCookieOptions()
          try {
            jar.set(MP_WEB_COOKIE, mpToken, {
              ...opts,
              expires: new Date(resolved.expiresAt),
            })
            pendingMpCookieSync.delete(resolved.sessionId)
          } catch {
            // Next.js Server Component render 阶段 cookies() 只读；标记待补写，由下一次可写请求同步 Cookie
            rememberPendingMpCookieSync(resolved.sessionId, resolved.expiresAt)
          }
        }
        return resolved.user
      }
    }
    if (hasSignedOutCookie || !allowPreviewFallback) return null
    return resolvePreviewFallbackUser()
  })

  async function login(
    email: string,
    password: string,
  ): Promise<
    { ok: true; extraClearSetCookies: string[] } | { ok: false; error: string; status?: number }
  > {
    const payload = await getPayloadClient()
    try {
      const result = await payload.login({
        collection: appUserCollection,
        data: { email, password },
      })
      if (!result.token || !result.user) return { ok: false, error: '邮箱或密码不正确' }
      if ((result.user as User).status !== 'active')
        return { ok: false, error: '该账号已停用，请联系管理员' }

      // 忽略自动化冒烟测试临时账号，避免覆盖预览面板当前登录的真实/演示账号
      if (!/^preview_\d+@example\.com$/i.test(email)) {
        writePreviewSession(String(result.user.id))
      }
      const opts = await sessionCookieOptions()
      const jar = await cookies()
      // 切换为邮箱密码登录时撤销并清理全部旧的微信会话 Cookie（含同名多值），避免旧 30 天会话残留串号
      const staleMpTokens = await readCookieValues(jar, MP_WEB_COOKIE)
      if (staleMpTokens.length > 0) {
        await revokeAllMpTokens(staleMpTokens)
        jar.set(MP_WEB_COOKIE, '', { ...opts, maxAge: 0, expires: new Date(0) })
      }
      jar.set(APP_SESSION_COOKIE, result.token, {
        ...opts,
        expires: result.exp ? new Date(result.exp * 1000) : undefined,
      })
      const extraClearSetCookies =
        staleMpTokens.length > 0
          ? buildExtraClearSetCookies(MP_WEB_COOKIE, opts, staleMpTokens.length)
          : []
      return { ok: true, extraClearSetCookies }
    } catch (error) {
      if (error instanceof TokenRevocationError) {
        return { ok: false, error: '清理旧登录状态失败，请稍后重试', status: 500 }
      }
      return { ok: false, error: '邮箱或密码不正确' }
    }
  }

  async function logout(): Promise<
    { ok: true; extraClearSetCookies: string[] } | { ok: false; error: string }
  > {
    const jar = await cookies()
    const opts = await sessionCookieOptions()
    const [appTokens, mpTokens] = await Promise.all([
      readCookieValues(jar, APP_SESSION_COOKIE),
      readCookieValues(jar, MP_WEB_COOKIE),
    ])
    try {
      await revokeAllMpTokens(mpTokens)
    } catch {
      return { ok: false, error: '退出登录失败，请稍后重试' }
    }
    if (previewDemoEnabled()) {
      writePreviewSession(SIGNED_OUT_SENTINEL)
      jar.set(APP_SESSION_COOKIE, SIGNED_OUT_SENTINEL, { ...opts, maxAge: 60 * 60 * 12 })
    } else {
      jar.set(APP_SESSION_COOKIE, '', { ...opts, maxAge: 0, expires: new Date(0) })
    }
    jar.set(MP_WEB_COOKIE, '', { ...opts, maxAge: 0, expires: new Date(0) })
    const extraClearSetCookies = [
      ...(!previewDemoEnabled()
        ? buildExtraClearSetCookies(APP_SESSION_COOKIE, opts, appTokens.length)
        : []),
      ...buildExtraClearSetCookies(MP_WEB_COOKIE, opts, mpTokens.length),
    ]
    return { ok: true, extraClearSetCookies }
  }

  /** 写入微信会话 Cookie（桌面扫码 30 天 / 小程序 web-view 2 小时），并撤销清理全部旧会话防止串号。 */
  async function startMpWebSession(
    token: string,
    expiresAt: string,
  ): Promise<{ extraClearSetCookies: string[] }> {
    const opts = await sessionCookieOptions()
    const jar = await cookies()
    const [appTokens, rawMpTokens] = await Promise.all([
      readCookieValues(jar, APP_SESSION_COOKIE),
      readCookieValues(jar, MP_WEB_COOKIE),
    ])
    const staleMpTokens = rawMpTokens.filter((t) => t !== token)
    if (staleMpTokens.length > 0) {
      await revokeAllMpTokens(staleMpTokens)
    }
    if (!previewDemoEnabled()) {
      jar.set(APP_SESSION_COOKIE, '', { ...opts, maxAge: 0, expires: new Date(0) })
    }
    jar.set(MP_WEB_COOKIE, token, { ...opts, expires: new Date(expiresAt) })
    const extraClearSetCookies = [
      ...(!previewDemoEnabled()
        ? buildExtraClearSetCookies(APP_SESSION_COOKIE, opts, appTokens.length)
        : []),
      ...buildExtraClearSetCookies(MP_WEB_COOKIE, opts, staleMpTokens.length > 0 ? 2 : 1),
    ]
    return { extraClearSetCookies }
  }

  async function register(input: {
    name: string
    email: string
    password: string
    phone?: string
  }): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
    const name = input.name.trim().slice(0, 40)
    const email = input.email.trim().toLowerCase()
    const password = input.password
    const phone = input.phone?.trim().slice(0, 30) || undefined

    if (!name) return { ok: false, error: '请输入姓名或团队称呼' }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return { ok: false, error: '请输入有效的邮箱地址' }
    if (!password || password.length < 8) return { ok: false, error: '密码长度至少为 8 位' }

    const payload = await getPayloadClient()
    const existing = await payload
      .find({
        collection: appUserCollection,
        where: { email: { equals: email } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)
    if (existing?.docs.length) {
      return { ok: false, error: '该邮箱已注册，请直接登录' }
    }

    try {
      const created = (await payload.create({
        collection: appUserCollection,
        data: {
          name,
          email,
          password,
          ...(phone ? { phone } : {}),
          status: 'active',
        } as never,
        overrideAccess: true,
        depth: 0,
      })) as User

      // 真实邮箱注册自动发放「绑定电子邮箱」+10 积分奖励
      if (isRealUserEmail(email)) {
        await grantTaskCreditIfEligible(String(created.id), 'bind_email').catch(() => null)
      }

      const loginRes = await login(email, password)
      if (!loginRes.ok) return loginRes
      return { ok: true, user: created }
    } catch {
      return { ok: false, error: '注册失败，请检查输入信息后重试' }
    }
  }

  return { getCurrentUser, login, register, logout, startMpWebSession }
}

export const appAuth = createAppAuth('users')
