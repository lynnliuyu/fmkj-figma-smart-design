import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
}))

const payloadMock = vi.hoisted(() => ({
  create: vi.fn(),
  find: vi.fn(),
  findByID: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  auth: vi.fn(),
  login: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: async () => payloadMock,
}))

vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: async () => [{ id: 'locked' }],
  withPostgresTransaction: (_payload: unknown, run: (req: object) => Promise<unknown>) =>
    run({ transactionID: 'tx-test' }),
}))

vi.mock('next/headers', () => ({
  headers: async () => state.requestHeaders,
  cookies: async () => ({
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
  }),
}))

import { appAuth, resetPendingMpCookieSyncForTest } from '@/lib/app-auth'
import {
  hashToken,
  issueToken,
  MP_QR_WEB_CLIENT,
  MP_SESSION_TTL_MS,
  MP_SLIDING_RENEW_INTERVAL_MS,
  MP_WEB_VIEW_CLIENT,
  MP_WEB_VIEW_TTL_MS,
  resolveUserFromToken,
} from '@/lib/mp/auth'
import { GET as wechatQrGet } from '@/app/(frontend)/auth/wechat/qr/route'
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
  payloadMock.login.mockImplementation(async () => state.payloadLoginResult)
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

    // HttpOnly + SameSite=Lax + Secure=true + 30 天 expires
    const mpCookie = state.cookieSetCalls.find((c) => c.name === 'mp-web-session' && c.value)
    expect(mpCookie).toBeDefined()
    expect(mpCookie!.options).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    })
    expect((mpCookie!.options?.expires as Date).getTime() - BASE_TIME).toBe(MP_SESSION_TTL_MS)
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

    const wvCookie = state.cookieSetCalls.find((c) => c.name === 'mp-web-session' && c.value)!
    expect((wvCookie.options?.expires as Date).getTime() - BASE_TIME).toBe(MP_WEB_VIEW_TTL_MS)

    // 即使人为把 lastUsedAt 设为 48 小时前，web-view（及未知/空 client）也绝不滑动续期
    wvSession.lastUsedAt = new Date(BASE_TIME - 48 * 3600_000).toISOString()
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_WEB_VIEW_TTL_MS - 1000)
    const resolved = await resolveUserFromToken(wvCookie.value, 'web')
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
    expect(loginRes).toEqual({ ok: true })
    expect(state.sessions.size).toBe(0)
    expect(
      state.cookieSetCalls.some((c) => c.name === 'mp-web-session' && c.options?.maxAge === 0),
    ).toBe(true)
  })
})
