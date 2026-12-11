import { createRequire } from 'node:module'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nodeRequire = createRequire(import.meta.url)
const { MutableRequestCookiesAdapter, appendMutableCookies } = nodeRequire(
  'next/dist/server/web/spec-extension/adapters/request-cookies',
) as {
  MutableRequestCookiesAdapter: {
    wrap: (cookies: NextRequest['cookies']) => NextRequest['cookies'] & {
      set: (name: string, value: string, options?: Record<string, unknown>) => void
    }
  }
  appendMutableCookies: (headers: Headers, mutableCookies: unknown) => boolean
}

type SessionDoc = {
  id: string
  tokenHash: string
  kind: 'session' | 'bind' | 'web-ticket' | 'web'
  user: string | null
  openid?: string | null
  unionid?: string | null
  redirect?: string | null
  client: string | null
  expiresAt: string
  lastUsedAt: string
}

type UserDoc = {
  id: string
  email: string
  name: string
  status: 'active' | 'disabled'
  collection?: 'users'
}

type CookieRecord = {
  name: string
  value: string
  options?: Record<string, unknown>
}

const state = vi.hoisted(() => ({
  sessions: new Map<string, SessionDoc>(),
  users: new Map<string, UserDoc>(),
  seq: 0,
  cookieMap: new Map<string, CookieRecord[]>(),
  cookieSetCalls: [] as CookieRecord[],
  cookieSetThrows: false,
  requestHeaders: new Headers({
    host: 'fmkj.top',
    'x-forwarded-proto': 'https',
  }),
  payloadAuthUser: null as (UserDoc & { collection: 'users' }) | null,
  payloadLoginResult: null as { token: string; user: UserDoc; exp: number } | null,
  activeMutableCookies: null as
    | (NextRequest['cookies'] & {
        set: (name: string, value: string, options?: Record<string, unknown>) => void
      })
    | null,
  userSessionRows: [] as Array<{ id: string; tx: string | null; committed: boolean }>,
  txSeq: 0,
}))

const payloadMock = vi.hoisted(() => ({
  create: vi.fn(),
  find: vi.fn(),
  findByID: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  auth: vi.fn(),
  login: vi.fn(),
  db: {
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  },
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => payloadMock,
}))

vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: async () => [{ id: 'locked' }],
  withPostgresTransaction: async (
    payload: {
      db?: {
        beginTransaction?: () => Promise<string>
        commitTransaction?: (id: string) => Promise<void>
        rollbackTransaction?: (id: string) => Promise<void>
      }
    },
    run: (req: { transactionID: string }) => Promise<unknown>,
  ) => {
    const txId = (await payload.db?.beginTransaction?.()) ?? 'tx-test'
    try {
      const res = await run({ transactionID: txId })
      await payload.db?.commitTransaction?.(txId)
      return res
    } catch (error) {
      await payload.db?.rollbackTransaction?.(txId).catch(() => undefined)
      throw error
    }
  },
}))

vi.mock('next/headers', () => ({
  headers: async () => state.requestHeaders,
  cookies: async () => {
    if (state.activeMutableCookies) return state.activeMutableCookies
    return {
      get(name: string) {
        const list = state.cookieMap.get(name)
        return list && list.length ? { name, value: list[list.length - 1]!.value } : undefined
      },
      getAll(name: string) {
        return (state.cookieMap.get(name) ?? []).map((c) => ({ name: c.name, value: c.value }))
      },
      set(name: string, value: string, options?: Record<string, unknown>) {
        if (state.cookieSetThrows) {
          throw new Error('Cookies can only be modified in a Server Action or Route Handler')
        }
        const record: CookieRecord = { name, value, options }
        state.cookieSetCalls.push(record)
        if (!value || options?.maxAge === 0) {
          state.cookieMap.delete(name)
        } else {
          state.cookieMap.set(name, [record])
        }
      },
    }
  },
}))

import { appAuth, parseRawCookieHeader, resetPendingMpCookieSyncForTest } from '@/lib/app-auth'
import {
  hashToken,
  issueToken,
  MP_QR_WEB_CLIENT,
  MP_SESSION_TTL_MS,
  MP_SLIDING_RENEW_INTERVAL_MS,
  MP_WEB_VIEW_CLIENT,
  MP_WEB_VIEW_TTL_MS,
  resolveUserFromToken,
  revokeToken,
  TokenRevocationError,
} from '@/lib/mp/auth'
import { POST as authLoginPost } from '@/app/(frontend)/auth/login/route'
import { POST as authLogoutPost } from '@/app/(frontend)/auth/logout/route'
import { GET as wechatQrGet, POST as wechatQrPost } from '@/app/(frontend)/auth/wechat/qr/route'
import { GET as mpWebLoginGet } from '@/app/(frontend)/mp/web-login/route'

const BASE_TIME = Date.parse('2026-12-12T00:00:00.000Z')

function setupMocks() {
  state.sessions.clear()
  state.users.clear()
  state.seq = 0
  state.cookieMap.clear()
  state.cookieSetCalls = []
  state.cookieSetThrows = false
  state.payloadAuthUser = null
  state.payloadLoginResult = null
  state.activeMutableCookies = null
  state.userSessionRows = []
  state.txSeq = 0
  state.requestHeaders = new Headers({
    host: 'fmkj.top',
    'x-forwarded-proto': 'https',
  })
  resetPendingMpCookieSyncForTest()

  state.users.set('u-1', {
    id: 'u-1',
    email: 'member@fmkj.top',
    name: '林工程师',
    status: 'active',
  })

  payloadMock.create.mockImplementation(async ({ collection, data }) => {
    if (collection === 'mp-sessions') {
      const id = `sess-${++state.seq}`
      const doc: SessionDoc = { id, ...data }
      state.sessions.set(id, doc)
      return { ...doc }
    }
    throw new Error(`Unexpected create on ${collection}`)
  })

  payloadMock.find.mockImplementation(async ({ collection, where }) => {
    if (collection === 'mp-sessions') {
      const tokenHash = where?.tokenHash?.equals
      const kind = where?.kind?.equals
      const docs = [...state.sessions.values()].filter(
        (d) => (!tokenHash || d.tokenHash === tokenHash) && (!kind || d.kind === kind),
      )
      return { docs: docs.map((d) => ({ ...d })) }
    }
    return { docs: [] }
  })

  payloadMock.findByID.mockImplementation(async ({ collection, id }) => {
    if (collection === 'users') {
      const u = state.users.get(String(id))
      return u ? { ...u } : null
    }
    return null
  })

  payloadMock.update.mockImplementation(async ({ collection, id, data }) => {
    if (collection === 'mp-sessions') {
      const cur = state.sessions.get(String(id))
      if (!cur) throw Object.assign(new Error('Not Found'), { status: 404 })
      const next = { ...cur, ...data }
      state.sessions.set(String(id), next)
      return { ...next }
    }
    return null
  })

  payloadMock.delete.mockImplementation(async ({ collection, id, where }) => {
    if (collection === 'mp-sessions') {
      if (id) {
        state.sessions.delete(String(id))
        return { id }
      }
      const tokenHash = where?.tokenHash?.equals
      const lessThan = where?.expiresAt?.less_than
      for (const [k, v] of state.sessions.entries()) {
        if (tokenHash && v.tokenHash === tokenHash) state.sessions.delete(k)
        else if (lessThan && Date.parse(v.expiresAt) < Date.parse(lessThan))
          state.sessions.delete(k)
      }
    }
    return { docs: [] }
  })

  payloadMock.auth.mockImplementation(async () => ({ user: state.payloadAuthUser }))
  payloadMock.db.beginTransaction.mockImplementation(async () => `tx-${++state.txSeq}`)
  payloadMock.db.commitTransaction.mockImplementation(async (txId: string) => {
    for (const row of state.userSessionRows) {
      if (row.tx === txId) row.committed = true
    }
  })
  payloadMock.db.rollbackTransaction.mockImplementation(async (txId: string) => {
    state.userSessionRows = state.userSessionRows.filter((row) => row.tx !== txId)
  })
  payloadMock.login.mockImplementation(async (opts?: { req?: { transactionID?: string } }) => {
    if (!state.payloadLoginResult) return null
    const txId = opts?.req?.transactionID ?? null
    state.userSessionRows.push({
      id: `user-sess-${state.userSessionRows.length + 1}`,
      tx: txId,
      committed: txId === null,
    })
    return state.payloadLoginResult
  })
}

function extractSetCookieValue(setCookies: string[], name: string): string | null {
  for (let i = setCookies.length - 1; i >= 0; i--) {
    const line = setCookies[i]!
    const firstPart = line.split(';')[0] ?? ''
    if (!firstPart.startsWith(`${name}=`)) continue
    const val = firstPart.slice(name.length + 1)
    if (val) return val
  }
  return null
}

describe('微信扫码 30 天滑动续期 + 小程序 web-view 2 小时隔离 + 主动撤销与停用鉴权 (#472)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TIME)
    vi.clearAllMocks()
    setupMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('电脑/桌面微信扫码登录（auth/wechat/qr）签发 30 天有效 mp-qr-web 会话与 HttpOnly Secure Cookie', async () => {
    const ticket = 'qr-ticket-valid-token-24chars'
    state.sessions.set('ticket-1', {
      id: 'ticket-1',
      tokenHash: hashToken(ticket),
      kind: 'web-ticket',
      user: 'u-1',
      redirect: '/projects/p1/point-map',
      client: 'qr-confirmed',
      expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
      lastUsedAt: new Date(BASE_TIME).toISOString(),
    })

    const res = await wechatQrGet(
      new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket)}`),
    )
    const body = (await res.json()) as { ok: boolean; status: string; redirectTo: string }
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(body).toEqual({
      ok: true,
      status: 'confirmed',
      redirectTo: '/projects/p1/point-map',
    })

    // 票据已消费，且签发了 client='mp-qr-web' 的 30 天会话
    const webSessions = [...state.sessions.values()].filter((s) => s.kind === 'web')
    expect(webSessions).toHaveLength(1)
    expect(webSessions[0]!.client).toBe(MP_QR_WEB_CLIENT)
    expect(Date.parse(webSessions[0]!.expiresAt) - BASE_TIME).toBe(MP_SESSION_TTL_MS)

    // HttpOnly + SameSite=Lax + Secure + 30 天 Expires 直接写入响应 Set-Cookie（零 jar.set 避免 Next.js 合并覆盖）
    expect(state.cookieSetCalls).toHaveLength(0)
    const setCookies = res.headers.getSetCookie()
    const mpHeader = setCookies.find(
      (h) => h.startsWith('mp-web-session=') && !h.includes('Max-Age=0'),
    )
    expect(mpHeader).toBeDefined()
    expect(mpHeader).toContain('HttpOnly')
    expect(mpHeader).toContain('Secure')
    expect(mpHeader).toContain('SameSite=Lax')
    expect(mpHeader).toContain('Path=/')
    expect(mpHeader).toContain(`Expires=${new Date(BASE_TIME + MP_SESSION_TTL_MS).toUTCString()}`)
  })

  it('超过 24 小时活跃访问自动滑动续期数据库 expiresAt 与 HttpOnly Cookie；24 小时内不重复写库写 Cookie', async () => {
    const { token, expiresAt } = await issueToken('web', {
      userId: 'u-1',
      client: MP_QR_WEB_CLIENT,
    })
    await appAuth.startMpWebSession(token, expiresAt)
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    // 23 小时 59 分：不触发续期（0 写库、0 写 Cookie）
    vi.setSystemTime(BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS - 60_000)
    const userBefore = await appAuth.getCurrentUser(false)
    expect(userBefore?.id).toBe('u-1')
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(0)

    // 24 小时 + 1 秒：触发滑动续期（数据库延长 30 天 + HttpOnly Secure Cookie 同步延长 30 天）
    const renewAt = BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 1000
    vi.setSystemTime(renewAt)
    const userRenewed = await appAuth.getCurrentUser(false)
    expect(userRenewed?.id).toBe('u-1')
    expect(payloadMock.update).toHaveBeenCalledTimes(1)

    const session = [...state.sessions.values()][0]!
    expect(Date.parse(session.expiresAt) - renewAt).toBe(MP_SESSION_TTL_MS)
    expect(Date.parse(session.lastUsedAt)).toBe(renewAt)

    const renewedCookie = state.cookieSetCalls.find((c) => c.name === 'mp-web-session')
    expect(renewedCookie).toBeDefined()
    expect(renewedCookie!.value).toBe(token)
    expect(renewedCookie!.options).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    })
    expect((renewedCookie!.options?.expires as Date).getTime() - renewAt).toBe(MP_SESSION_TTL_MS)

    // 续期后 10 秒再次访问：不重复写库、不重复写 Cookie
    payloadMock.update.mockClear()
    state.cookieSetCalls = []
    vi.setSystemTime(renewAt + 10_000)
    const userAfter = await appAuth.getCurrentUser(false)
    expect(userAfter?.id).toBe('u-1')
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(0)

    // 超过 30 天完全无活跃访问后立即失效，绝不续期
    vi.setSystemTime(renewAt + MP_SESSION_TTL_MS + 1)
    const userExpired = await appAuth.getCurrentUser(false)
    expect(userExpired).toBeNull()
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(0)
  })

  it('Server Component 渲染期 cookies().set() 只读抛错时不崩且完成数据库续期，随后首个可写请求立刻补写 Cookie', async () => {
    const { token, expiresAt } = await issueToken('web', {
      userId: 'u-1',
      client: MP_QR_WEB_CLIENT,
    })
    await appAuth.startMpWebSession(token, expiresAt)
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    // 第 2 天访问 RSC 页面（cookies().set() 抛只读错误）
    const rscTime = BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 5000
    vi.setSystemTime(rscTime)
    state.cookieSetThrows = true

    const rscUser = await appAuth.getCurrentUser(false)
    expect(rscUser?.id).toBe('u-1')
    expect(payloadMock.update).toHaveBeenCalledTimes(1)
    expect(state.cookieSetCalls).toHaveLength(0)

    // 5 秒后进入可写 Cookie 的 Route Handler / Server Action：不重复写库，但自动补写 30 天 HttpOnly Cookie
    payloadMock.update.mockClear()
    state.cookieSetThrows = false
    vi.setSystemTime(rscTime + 5000)

    const apiUser = await appAuth.getCurrentUser(false)
    expect(apiUser?.id).toBe('u-1')
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(1)
    expect(state.cookieSetCalls[0]!.options).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    })
    expect((state.cookieSetCalls[0]!.options?.expires as Date).getTime() - rscTime).toBe(
      MP_SESSION_TTL_MS,
    )

    // 补写完成后下一请求不再重复写 Cookie
    state.cookieSetCalls = []
    vi.setSystemTime(rscTime + 10_000)
    await expect(appAuth.getCurrentUser(false)).resolves.toMatchObject({ id: 'u-1' })
    expect(state.cookieSetCalls).toHaveLength(0)
  })

  it('小程序临时 web-view（mp/web-login）严格保持 2 小时固定有效且绝不滑动续期', async () => {
    const ticket = 'mp-webview-ticket-token-24ch'
    state.sessions.set('ticket-wv', {
      id: 'ticket-wv',
      tokenHash: hashToken(ticket),
      kind: 'web-ticket',
      user: 'u-1',
      redirect: '/print/quotes/q-1',
      client: MP_WEB_VIEW_CLIENT,
      expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
      lastUsedAt: new Date(BASE_TIME).toISOString(),
    })

    const res = await mpWebLoginGet(
      new Request(`https://fmkj.top/mp/web-login?ticket=${encodeURIComponent(ticket)}`),
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('location')).toBe('/print/quotes/q-1?mp=1')

    const wvSession = [...state.sessions.values()].find((s) => s.kind === 'web')!
    expect(wvSession.client).toBe(MP_WEB_VIEW_CLIENT)
    expect(Date.parse(wvSession.expiresAt) - BASE_TIME).toBe(MP_WEB_VIEW_TTL_MS)

    expect(state.cookieSetCalls).toHaveLength(0)
    const wvSetCookies = res.headers.getSetCookie()
    const wvHeader = wvSetCookies.find(
      (h) => h.startsWith('mp-web-session=') && !h.includes('Max-Age=0'),
    )!
    expect(wvHeader).toBeDefined()
    expect(wvHeader).toContain(`Expires=${new Date(BASE_TIME + MP_WEB_VIEW_TTL_MS).toUTCString()}`)
    const wvToken = extractSetCookieValue(wvSetCookies, 'mp-web-session')!
    expect(wvToken).toBeTruthy()
    state.cookieMap.set('mp-web-session', [{ name: 'mp-web-session', value: wvToken }])

    // 即使人为把 lastUsedAt 设为 48 小时前，web-view（及未知/空 client）也绝不滑动续期
    wvSession.lastUsedAt = new Date(BASE_TIME - 48 * 3600_000).toISOString()
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_WEB_VIEW_TTL_MS - 1000)
    const resolved = await resolveUserFromToken(wvToken, 'web')
    expect(resolved?.user.id).toBe('u-1')
    expect(resolved?.sliding).toBe(false)
    expect(resolved?.renewed).toBe(false)
    expect(payloadMock.update).not.toHaveBeenCalled()

    const userInWindow = await appAuth.getCurrentUser(false)
    expect(userInWindow?.id).toBe('u-1')
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(0)

    // 满 2 小时 + 1ms 立刻失效
    vi.setSystemTime(BASE_TIME + MP_WEB_VIEW_TTL_MS + 1)
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()
    expect(payloadMock.update).not.toHaveBeenCalled()
  })

  it('主动登出（logout）同步撤销数据库 mp_sessions 令牌，重放旧 Cookie 立即失效；停用账号立即 401 且不续期', async () => {
    const { token, expiresAt } = await issueToken('web', {
      userId: 'u-1',
      client: MP_QR_WEB_CLIENT,
    })
    await appAuth.startMpWebSession(token, expiresAt)
    expect(state.sessions.size).toBe(1)

    // 主动登出：既清浏览器 Cookie，又从 mp-sessions 撤销服务端令牌
    await appAuth.logout()
    expect(state.sessions.size).toBe(0)
    expect(
      state.cookieSetCalls.some((c) => c.name === 'mp-web-session' && c.options?.maxAge === 0),
    ).toBe(true)

    // 攻击者重放已登出的旧 Cookie：立即返回 null
    state.cookieMap.set('mp-web-session', [{ name: 'mp-web-session', value: token }])
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()

    // 重新签发后停用用户：超过 24 小时访问也立即失效且不触发续期
    const fresh = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    await appAuth.startMpWebSession(fresh.token, fresh.expiresAt)
    state.users.get('u-1')!.status = 'disabled'
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 5000)
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(0)
  })

  it('邮箱密码登录切换账号时撤销并清理旧的微信 30 天会话，杜绝串号残留', async () => {
    const qr = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    await appAuth.startMpWebSession(qr.token, qr.expiresAt)
    expect(state.sessions.size).toBe(1)

    state.payloadLoginResult = {
      token: 'jwt-email-token',
      user: state.users.get('u-1')!,
      exp: Math.floor((BASE_TIME + 7 * 24 * 3600_000) / 1000),
    }
    const loginRes = await appAuth.login('member@fmkj.top', 'password123')
    expect(loginRes).toMatchObject({ ok: true })
    expect(state.sessions.size).toBe(0)
    expect(
      state.cookieSetCalls.some((c) => c.name === 'mp-web-session' && c.options?.maxAge === 0),
    ).toBe(true)
  })

  it('红线 1：原始 Cookie 头存在多枚同名 mp-web-session（Next.js RequestCookies 仅保留 1 枚）时，logout / login / startMpWebSession 全部逐枚撤销并补发属性清理', async () => {
    // 验证 parseRawCookieHeader 处理引号、含等号值、URL 编码、同名多值与精确键名匹配
    expect(
      parseRawCookieHeader(
        'other=1; my-mp-web-session=fake; mp-web-session="tok%3D1"; mp-web-session=tok=2; mp-web-session=tok=2',
        'mp-web-session',
      ),
    ).toEqual(['tok=1', 'tok=2'])

    // 1) logout：模拟真实 Next.js RequestCookies 仅返回最后 1 枚，但原始 Cookie 头包含 2 枚令牌
    const s1 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const s2 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const dupCookieHeader = `mp-web-session=${s1.token}; mp-web-session=${s2.token}`
    const realReq = new NextRequest('https://fmkj.top/auth/logout', {
      method: 'POST',
      headers: { host: 'fmkj.top', 'x-forwarded-proto': 'https', cookie: dupCookieHeader },
    })
    // 确认真实 Next.js RequestCookies 确实只保留 1 枚，复现根因前提
    expect(realReq.cookies.getAll('mp-web-session')).toHaveLength(1)

    state.requestHeaders = realReq.headers
    state.cookieMap.set(
      'mp-web-session',
      realReq.cookies.getAll('mp-web-session').map((c) => ({ name: c.name, value: c.value })),
    )
    expect(state.sessions.size).toBe(2)

    const logoutRes = await authLogoutPost()
    expect(logoutRes.status).toBe(303)
    expect(logoutRes.headers.get('cache-control')).toBe('private, no-store')
    // 2 枚数据库会话均已被撤销（零漏撤销）
    expect(state.sessions.size).toBe(0)
    // 同名多值在 HTTPS 下补发对侧 Partitioned 清理头
    const extraSetCookies = logoutRes.headers.getSetCookie()
    expect(
      extraSetCookies.some((h) => h.includes('mp-web-session=') && h.includes('Partitioned')),
    ).toBe(true)

    // 2) login：同样携带 2 枚同名 mp-web-session（RequestCookies 仅返回 1 枚）时，2 枚全部撤销
    const s3 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const s4 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const loginReq = new NextRequest('https://fmkj.top/auth/login', {
      method: 'POST',
      headers: {
        host: 'fmkj.top',
        'x-forwarded-proto': 'https',
        cookie: `mp-web-session=${s3.token}; mp-web-session=${s4.token}`,
      },
    })
    expect(loginReq.cookies.getAll('mp-web-session')).toHaveLength(1)
    state.requestHeaders = loginReq.headers
    state.cookieMap.set(
      'mp-web-session',
      loginReq.cookies.getAll('mp-web-session').map((c) => ({ name: c.name, value: c.value })),
    )
    state.payloadLoginResult = {
      token: 'jwt-email-token',
      user: state.users.get('u-1')!,
      exp: Math.floor((BASE_TIME + 7 * 24 * 3600_000) / 1000),
    }
    const loginRes = await appAuth.login('member@fmkj.top', 'password123')
    expect(loginRes.ok).toBe(true)
    expect(state.sessions.size).toBe(0)

    // 3) startMpWebSession：签发新会话前同样撤销原始 Cookie 头中的 2 枚旧令牌
    const s5 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const s6 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const fresh = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    const switchReq = new NextRequest('https://fmkj.top/auth/wechat/qr', {
      headers: {
        host: 'fmkj.top',
        'x-forwarded-proto': 'https',
        cookie: `mp-web-session=${s5.token}; mp-web-session=${s6.token}`,
      },
    })
    state.requestHeaders = switchReq.headers
    state.cookieMap.set(
      'mp-web-session',
      switchReq.cookies.getAll('mp-web-session').map((c) => ({ name: c.name, value: c.value })),
    )
    expect(state.sessions.size).toBe(3)
    await appAuth.startMpWebSession(fresh.token, fresh.expiresAt)
    expect(state.sessions.size).toBe(1)
    expect([...state.sessions.values()][0]!.tokenHash).toBe(hashToken(fresh.token))
  })

  it('红线 2：revokeToken 遇数据库异常或 Payload 批删 errors 时显式失败，logout / POST /auth/logout 不吞错、不伪装清 Cookie', async () => {
    const { token, expiresAt } = await issueToken('web', {
      userId: 'u-1',
      client: MP_QR_WEB_CLIENT,
    })
    await appAuth.startMpWebSession(token, expiresAt)
    state.cookieSetCalls = []

    // 2a) Payload 批删返回 errors：revokeToken 抛出 TokenRevocationError
    payloadMock.delete.mockResolvedValueOnce({
      docs: [],
      errors: [{ id: 'sess-1', message: 'row locked' }],
    })
    await expect(revokeToken(token)).rejects.toBeInstanceOf(TokenRevocationError)

    // 2b) logout 遇 Payload 批删 errors：返回 ok=false，POST /auth/logout 返回 500 且不清除浏览器 Cookie
    payloadMock.delete.mockResolvedValueOnce({
      docs: [],
      errors: [{ id: 'sess-1', message: 'row locked' }],
    })
    const errRes1 = await authLogoutPost()
    expect(errRes1.status).toBe(500)
    expect(errRes1.headers.get('cache-control')).toBe('private, no-store')
    expect(await errRes1.json()).toMatchObject({ ok: false })
    expect(state.cookieSetCalls).toHaveLength(0)

    // 2c) logout 遇数据库抛异常：同样返回 500 且不清除浏览器 Cookie
    payloadMock.delete.mockRejectedValueOnce(new Error('db connection lost'))
    const errRes2 = await authLogoutPost()
    expect(errRes2.status).toBe(500)
    expect(errRes2.headers.get('cache-control')).toBe('private, no-store')
    expect(state.cookieSetCalls).toHaveLength(0)
    expect(state.sessions.size).toBe(1)
  })

  it('红线 4：POST /auth/wechat/qr (200) 与 GET /mp/web-login 无效票据 (401) 均带 Cache-Control: private, no-store', async () => {
    const postRes = await wechatQrPost(
      new Request('https://fmkj.top/auth/wechat/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.47' },
        body: JSON.stringify({ redirectTo: '/projects', preferMode: 'qrcode' }),
      }),
    )
    expect(postRes.status).toBe(200)
    expect(postRes.headers.get('cache-control')).toBe('private, no-store')

    const invalidWvRes = await mpWebLoginGet(
      new Request('https://fmkj.top/mp/web-login?ticket=invalid-short'),
    )
    expect(invalidWvRes.status).toBe(401)
    expect(invalidWvRes.headers.get('cache-control')).toBe('private, no-store')
  })

  it('r2 红线 1：真实 Next.js 16.4.6 appendMutableCookies 响应收尾下，多条同名 Set-Cookie（普通+分区清理 / 扫码与小程序新 Cookie）零丢失、零被 Max-Age=0 覆盖', async () => {
    const prevFigma = process.env.FIGMA
    const prevAllowWeb = process.env.EEVEE_ALLOW_WEB_WORKSPACE
    process.env.EEVEE_ALLOW_WEB_WORKSPACE = '1'
    try {
      // A) 退出登录（HTTPS 同名双 Cookie）：最终 Set-Cookie 同时包含普通清理 + 分区清理两条 mp-web-session 指令
      const s1 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
      const s2 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
      const logoutReq = new NextRequest('https://fmkj.top/auth/logout', {
        method: 'POST',
        headers: {
          host: 'fmkj.top',
          'x-forwarded-proto': 'https',
          cookie: `mp-web-session=${s1.token}; mp-web-session=${s2.token}`,
        },
      })
      state.requestHeaders = logoutReq.headers
      state.activeMutableCookies = MutableRequestCookiesAdapter.wrap(logoutReq.cookies)
      const logoutRes = await authLogoutPost()
      appendMutableCookies(logoutRes.headers, state.activeMutableCookies)
      const logoutCookies = logoutRes.headers.getSetCookie()
      const logoutMp = logoutCookies.filter((h) => h.startsWith('mp-web-session='))
      expect(logoutMp.some((h) => h.includes('Max-Age=0') && !h.includes('Partitioned'))).toBe(true)
      expect(logoutMp.some((h) => h.includes('Max-Age=0') && h.includes('Partitioned'))).toBe(true)

      // B) 密码登录（HTTPS 存在旧微信 Cookie）：最终 Set-Cookie 同时包含普通清理 + 分区清理 + 新 app-session JWT
      const s3 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
      const s4 = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
      const loginReq = new NextRequest('https://fmkj.top/auth/login', {
        method: 'POST',
        headers: {
          host: 'fmkj.top',
          'x-forwarded-proto': 'https',
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.88',
          cookie: `mp-web-session=${s3.token}; mp-web-session=${s4.token}`,
        },
        body: JSON.stringify({ email: 'member@fmkj.top', password: 'password123' }),
      })
      state.requestHeaders = loginReq.headers
      state.activeMutableCookies = MutableRequestCookiesAdapter.wrap(loginReq.cookies)
      state.payloadLoginResult = {
        token: 'jwt-email-token-r3',
        user: state.users.get('u-1')!,
        exp: Math.floor((BASE_TIME + 7 * 24 * 3600_000) / 1000),
      }
      const loginRes = await authLoginPost(loginReq)
      appendMutableCookies(loginRes.headers, state.activeMutableCookies)
      expect(loginRes.status).toBe(200)
      const loginCookies = loginRes.headers.getSetCookie()
      const loginMp = loginCookies.filter((h) => h.startsWith('mp-web-session='))
      expect(loginMp.some((h) => h.includes('Max-Age=0') && !h.includes('Partitioned'))).toBe(true)
      expect(loginMp.some((h) => h.includes('Max-Age=0') && h.includes('Partitioned'))).toBe(true)
      expect(loginCookies.some((h) => h.startsWith('app-session=jwt-email-token-r3;'))).toBe(true)

      // C) 扫码确认（HTTPS 携带旧 Cookie）与（FIGMA=1 Partitioned 预览）：均真发出新的有效 mp-web-session Cookie
      for (const mode of ['selfhost-with-stale', 'figma-partitioned'] as const) {
        process.env.FIGMA = mode === 'figma-partitioned' ? '1' : '0'
        const oldSession = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
        const qrTicket = `qr-ticket-r3-${mode}-24chars`
        state.sessions.set(`ticket-${mode}`, {
          id: `ticket-${mode}`,
          tokenHash: hashToken(qrTicket),
          kind: 'web-ticket',
          user: 'u-1',
          redirect: '/projects',
          client: 'qr-confirmed',
          expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
          lastUsedAt: new Date(BASE_TIME).toISOString(),
        })
        const qrReq = new NextRequest(
          `https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(qrTicket)}`,
          {
            headers: {
              host: 'fmkj.top',
              'x-forwarded-proto': 'https',
              cookie: `mp-web-session=${oldSession.token}`,
            },
          },
        )
        state.requestHeaders = qrReq.headers
        state.activeMutableCookies = MutableRequestCookiesAdapter.wrap(qrReq.cookies)
        const qrRes = await wechatQrGet(qrReq)
        appendMutableCookies(qrRes.headers, state.activeMutableCookies)
        expect(qrRes.status).toBe(200)
        const qrCookies = qrRes.headers.getSetCookie()
        const qrNewToken = extractSetCookieValue(qrCookies, 'mp-web-session')
        expect(qrNewToken).toBeTruthy()
        expect(qrNewToken).not.toBe(oldSession.token)
        const qrNewHeader = qrCookies.find((h) => h.startsWith(`mp-web-session=${qrNewToken};`))!
        expect(qrNewHeader).not.toContain('Max-Age=0')
        if (mode === 'figma-partitioned') {
          expect(qrNewHeader).toContain('Partitioned')
          expect(
            qrCookies.some(
              (h) =>
                h.startsWith('mp-web-session=;') &&
                h.includes('Max-Age=0') &&
                !h.includes('Partitioned'),
            ),
          ).toBe(true)
        } else {
          expect(qrNewHeader).not.toContain('Partitioned')
          expect(
            qrCookies.some(
              (h) =>
                h.startsWith('mp-web-session=;') &&
                h.includes('Max-Age=0') &&
                h.includes('Partitioned'),
            ),
          ).toBe(true)
        }

        // D) 小程序 web-login 303（携带旧 Cookie + Partitioned 预览）：同样真发出新的有效 mp-web-session Cookie
        const oldWv = await issueToken('web', { userId: 'u-1', client: MP_WEB_VIEW_CLIENT })
        const wvTicket = `wv-ticket-r3-${mode}-24chars`
        state.sessions.set(`wv-ticket-${mode}`, {
          id: `wv-ticket-${mode}`,
          tokenHash: hashToken(wvTicket),
          kind: 'web-ticket',
          user: 'u-1',
          redirect: '/print/quotes/q-9',
          client: MP_WEB_VIEW_CLIENT,
          expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
          lastUsedAt: new Date(BASE_TIME).toISOString(),
        })
        const wvReq = new NextRequest(
          `https://fmkj.top/mp/web-login?ticket=${encodeURIComponent(wvTicket)}`,
          {
            headers: {
              host: 'fmkj.top',
              'x-forwarded-proto': 'https',
              cookie: `mp-web-session=${oldWv.token}`,
            },
          },
        )
        state.requestHeaders = wvReq.headers
        state.activeMutableCookies = MutableRequestCookiesAdapter.wrap(wvReq.cookies)
        const wvRes = await mpWebLoginGet(wvReq)
        appendMutableCookies(wvRes.headers, state.activeMutableCookies)
        expect(wvRes.status).toBe(303)
        const wvCookies = wvRes.headers.getSetCookie()
        const wvNewToken = extractSetCookieValue(wvCookies, 'mp-web-session')
        expect(wvNewToken).toBeTruthy()
        expect(wvNewToken).not.toBe(oldWv.token)
        const wvNewHeader = wvCookies.find((h) => h.startsWith(`mp-web-session=${wvNewToken};`))!
        expect(wvNewHeader).not.toContain('Max-Age=0')
      }
    } finally {
      if (prevFigma === undefined) delete process.env.FIGMA
      else process.env.FIGMA = prevFigma
      if (prevAllowWeb === undefined) delete process.env.EEVEE_ALLOW_WEB_WORKSPACE
      else process.env.EEVEE_ALLOW_WEB_WORKSPACE = prevAllowWeb
    }
  })

  it('r2 红线 2：旧会话撤销失败时，密码登录事务回滚（用户会话数 1→1）、直接调用 startMpWebSession 回收新令牌、扫码/小程序路由零新建 DB 会话', async () => {
    // 1) 密码登录（login）：已有 1 条用户会话 + 1 条旧微信会话；撤销旧微信会话失败时事务整体回滚，用户会话数保持 1→1
    state.userSessionRows.push({ id: 'existing-user-sess', tx: null, committed: true })
    const oldQr = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    state.cookieMap.set('mp-web-session', [{ name: 'mp-web-session', value: oldQr.token }])
    state.payloadLoginResult = {
      token: 'jwt-should-rollback',
      user: state.users.get('u-1')!,
      exp: Math.floor((BASE_TIME + 7 * 24 * 3600_000) / 1000),
    }
    payloadMock.delete.mockRejectedValueOnce(new Error('injected delete failure'))
    const loginFail = await appAuth.login('member@fmkj.top', 'password123', { writeToJar: false })
    expect(loginFail).toMatchObject({ ok: false, status: 500 })
    expect(payloadMock.db.rollbackTransaction).toHaveBeenCalledTimes(1)
    expect(payloadMock.db.commitTransaction).not.toHaveBeenCalled()
    expect(state.userSessionRows).toHaveLength(1)
    expect(state.userSessionRows[0]!.id).toBe('existing-user-sess')

    // 2) 直接调用 startMpWebSession(newToken, expiresAt)：仅旧令牌删除失败时，立即回收传入的新令牌使其立刻失效
    const newDirect = await issueToken('web', { userId: 'u-1', client: MP_QR_WEB_CLIENT })
    payloadMock.delete.mockRejectedValueOnce(new Error('old token delete failed'))
    await expect(
      appAuth.startMpWebSession(newDirect.token, newDirect.expiresAt),
    ).rejects.toBeInstanceOf(TokenRevocationError)
    await expect(resolveUserFromToken(newDirect.token, 'web')).resolves.toBeNull()

    // 3) GET /mp/web-login 与 GET /auth/wechat/qr 在「全部目标删除均失败」时：先撤后签直接返回 500，绝不新建 DB 会话（行数净增 = 0）
    const wvTicket = 'wv-ticket-all-delete-fail-24ch'
    state.sessions.set('ticket-wv-fail', {
      id: 'ticket-wv-fail',
      tokenHash: hashToken(wvTicket),
      kind: 'web-ticket',
      user: 'u-1',
      redirect: '/print/quotes/q-fail',
      client: MP_WEB_VIEW_CLIENT,
      expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
      lastUsedAt: new Date(BASE_TIME).toISOString(),
    })
    const qrTicket = 'qr-ticket-all-delete-fail-24ch'
    state.sessions.set('ticket-qr-fail', {
      id: 'ticket-qr-fail',
      tokenHash: hashToken(qrTicket),
      kind: 'web-ticket',
      user: 'u-1',
      redirect: '/projects',
      client: 'qr-confirmed',
      expiresAt: new Date(BASE_TIME + 120_000).toISOString(),
      lastUsedAt: new Date(BASE_TIME).toISOString(),
    })
    state.requestHeaders = new Headers({
      host: 'fmkj.top',
      'x-forwarded-proto': 'https',
      cookie: `mp-web-session=${oldQr.token}`,
    })
    const countBeforeAllFail = state.sessions.size
    payloadMock.create.mockClear()
    payloadMock.delete.mockRejectedValue(new Error('all deletes down'))

    const wvFailRes = await mpWebLoginGet(
      new Request(`https://fmkj.top/mp/web-login?ticket=${encodeURIComponent(wvTicket)}`),
    )
    expect(wvFailRes.status).toBe(500)
    expect(wvFailRes.headers.get('cache-control')).toBe('private, no-store')
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(state.sessions.size).toBe(countBeforeAllFail)

    const qrFailRes = await wechatQrGet(
      new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(qrTicket)}`),
    )
    expect(qrFailRes.status).toBe(500)
    expect(qrFailRes.headers.get('cache-control')).toBe('private, no-store')
    expect(payloadMock.create).not.toHaveBeenCalled()
    expect(state.sessions.size).toBe(countBeforeAllFail)
  })
})
