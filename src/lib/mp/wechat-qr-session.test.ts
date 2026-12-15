import { createRequire } from 'node:module'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createInMemoryAuthCreditEnv,
  extractSetCookieValue,
  mockWithPostgresTransaction,
  type MutableRequestCookies,
} from '@/test-utils/domain-fixtures'

const nodeRequire = createRequire(import.meta.url)
const { MutableRequestCookiesAdapter, appendMutableCookies } = nodeRequire(
  'next/dist/server/web/spec-extension/adapters/request-cookies',
) as {
  MutableRequestCookiesAdapter: { wrap: (cookies: NextRequest['cookies']) => MutableRequestCookies }
  appendMutableCookies: (headers: Headers, mutableCookies: unknown) => boolean
}

const env = createInMemoryAuthCreditEnv({ explicitLoginOnly: true })
const { state, payloadMock, seedUser, seedTicket } = env

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => env.payloadMock }))
vi.mock('@/lib/pg-row-lock', () => ({
  lockRow: async () => [{ id: 'locked' }],
  withPostgresTransaction: (
    payload: Parameters<typeof mockWithPostgresTransaction>[0],
    run: Parameters<typeof mockWithPostgresTransaction>[1],
  ) => mockWithPostgresTransaction(payload, run),
}))
vi.mock('next/headers', () => ({
  headers: async () => env.state.requestHeaders,
  cookies: () => env.cookies(),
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
const BASE_COOKIE_OPTS = { httpOnly: true, sameSite: 'lax', secure: true, path: '/' } as const

const issueQr = (client: string = MP_QR_WEB_CLIENT) => issueToken('web', { userId: 'u-1', client })
const qrGetReq = (ticket: string) =>
  new Request(`https://fmkj.top/auth/wechat/qr?ticket=${encodeURIComponent(ticket)}`)
const wvGetReq = (ticket: string) =>
  new Request(`https://fmkj.top/mp/web-login?ticket=${encodeURIComponent(ticket)}`)

const setLoginResult = (token: string) => {
  state.payloadLoginResult = {
    token,
    user: state.users.get('u-1')!,
    exp: Math.floor((BASE_TIME + 7 * 24 * 3600_000) / 1000),
  }
}

const httpsReq = (
  path: string,
  cookie?: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new NextRequest(`https://fmkj.top${path}`, {
    ...init,
    headers: {
      host: 'fmkj.top',
      'x-forwarded-proto': 'https',
      ...(cookie ? { cookie } : {}),
      ...init.headers,
    },
  })

const attachReq = (req: NextRequest, mutable = false) => {
  state.requestHeaders = req.headers
  if (mutable) state.activeMutableCookies = MutableRequestCookiesAdapter.wrap(req.cookies)
  else
    state.cookieMap.set(
      'mp-web-session',
      req.cookies.getAll('mp-web-session').map((c) => ({ name: c.name, value: c.value })),
    )
  return req
}

const runMutable = async (req: NextRequest, run: (r: NextRequest) => Promise<Response>) => {
  attachReq(req, true)
  const res = await run(req)
  appendMutableCookies(res.headers, state.activeMutableCookies)
  return { res, cookies: res.headers.getSetCookie() }
}

const expectNoStore = (res: Response, status: number) => {
  expect(res.status).toBe(status)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
}

const expectNoWrite = () => {
  expect(payloadMock.update).not.toHaveBeenCalled()
  expect(state.cookieSetCalls).toHaveLength(0)
}

const expectDualClear = (cookies: string[]) => {
  const mp = cookies.filter((h) => h.startsWith('mp-web-session='))
  expect(mp.some((h) => h.includes('Max-Age=0') && !h.includes('Partitioned'))).toBe(true)
  expect(mp.some((h) => h.includes('Max-Age=0') && h.includes('Partitioned'))).toBe(true)
}

describe('微信扫码 30 天滑动续期 + 小程序 web-view 2 小时隔离 + 主动撤销与停用鉴权 (#472)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_TIME)
    env.reset()
    resetPendingMpCookieSyncForTest()
    seedUser('u-1', '林工程师', 'member@fmkj.top')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('电脑/桌面微信扫码登录（auth/wechat/qr）签发 30 天有效 mp-qr-web 会话与 HttpOnly Secure Cookie', async () => {
    const ticket = 'qr-ticket-valid-token-24chars'
    seedTicket('ticket-1', hashToken(ticket), {
      redirect: '/projects/p1/point-map',
      nowMs: BASE_TIME,
    })

    const res = await wechatQrGet(qrGetReq(ticket))
    expectNoStore(res, 200)
    expect(await res.json()).toEqual({
      ok: true,
      status: 'confirmed',
      redirectTo: '/projects/p1/point-map',
    })

    const webSessions = [...state.sessions.values()].filter((s) => s.kind === 'web')
    expect(webSessions).toHaveLength(1)
    expect(webSessions[0]!.client).toBe(MP_QR_WEB_CLIENT)
    expect(Date.parse(webSessions[0]!.expiresAt) - BASE_TIME).toBe(MP_SESSION_TTL_MS)

    expect(state.cookieSetCalls).toHaveLength(0)
    const mpHeader = res.headers
      .getSetCookie()
      .find((h) => h.startsWith('mp-web-session=') && !h.includes('Max-Age=0'))
    expect(mpHeader).toBeDefined()
    for (const part of [
      'HttpOnly',
      'Secure',
      'SameSite=Lax',
      'Path=/',
      `Expires=${new Date(BASE_TIME + MP_SESSION_TTL_MS).toUTCString()}`,
    ]) {
      expect(mpHeader).toContain(part)
    }
  })

  it('超过 24 小时活跃访问自动滑动续期数据库 expiresAt 与 HttpOnly Cookie；24 小时内不重复写库写 Cookie', async () => {
    const { token, expiresAt } = await issueQr()
    await appAuth.startMpWebSession(token, expiresAt)
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS - 60_000)
    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expectNoWrite()

    const renewAt = BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 1000
    vi.setSystemTime(renewAt)
    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expect(payloadMock.update).toHaveBeenCalledTimes(1)

    const session = [...state.sessions.values()][0]!
    expect(Date.parse(session.expiresAt) - renewAt).toBe(MP_SESSION_TTL_MS)
    expect(Date.parse(session.lastUsedAt)).toBe(renewAt)

    const renewedCookie = state.cookieSetCalls.find((c) => c.name === 'mp-web-session')
    expect(renewedCookie).toBeDefined()
    expect(renewedCookie!.value).toBe(token)
    expect(renewedCookie!.options).toMatchObject(BASE_COOKIE_OPTS)
    expect((renewedCookie!.options?.expires as Date).getTime() - renewAt).toBe(MP_SESSION_TTL_MS)

    payloadMock.update.mockClear()
    state.cookieSetCalls = []
    vi.setSystemTime(renewAt + 10_000)
    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expectNoWrite()

    vi.setSystemTime(renewAt + MP_SESSION_TTL_MS + 1)
    expect(await appAuth.getCurrentUser(false)).toBeNull()
    expectNoWrite()
  })

  it('Server Component 渲染期 cookies().set() 只读抛错时不崩且完成数据库续期，随后首个可写请求立刻补写 Cookie', async () => {
    const { token, expiresAt } = await issueQr()
    await appAuth.startMpWebSession(token, expiresAt)
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    const rscTime = BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 5000
    vi.setSystemTime(rscTime)
    state.cookieSetThrows = true
    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expect(payloadMock.update).toHaveBeenCalledTimes(1)
    expect(state.cookieSetCalls).toHaveLength(0)

    payloadMock.update.mockClear()
    state.cookieSetThrows = false
    vi.setSystemTime(rscTime + 5000)
    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expect(payloadMock.update).not.toHaveBeenCalled()
    expect(state.cookieSetCalls).toHaveLength(1)
    expect(state.cookieSetCalls[0]!.options).toMatchObject(BASE_COOKIE_OPTS)
    expect((state.cookieSetCalls[0]!.options?.expires as Date).getTime() - rscTime).toBe(
      MP_SESSION_TTL_MS,
    )

    state.cookieSetCalls = []
    vi.setSystemTime(rscTime + 10_000)
    await expect(appAuth.getCurrentUser(false)).resolves.toMatchObject({ id: 'u-1' })
    expect(state.cookieSetCalls).toHaveLength(0)
  })

  it('小程序临时 web-view（mp/web-login）严格保持 2 小时固定有效且绝不滑动续期', async () => {
    const ticket = 'mp-webview-ticket-token-24ch'
    seedTicket('ticket-wv', hashToken(ticket), {
      redirect: '/print/quotes/q-1',
      client: MP_WEB_VIEW_CLIENT,
      nowMs: BASE_TIME,
    })

    const res = await mpWebLoginGet(wvGetReq(ticket))
    expectNoStore(res, 303)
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

    wvSession.lastUsedAt = new Date(BASE_TIME - 48 * 3600_000).toISOString()
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_WEB_VIEW_TTL_MS - 1000)
    const resolved = await resolveUserFromToken(wvToken, 'web')
    expect(resolved).toMatchObject({ user: { id: 'u-1' }, sliding: false, renewed: false })
    expect(payloadMock.update).not.toHaveBeenCalled()

    expect((await appAuth.getCurrentUser(false))?.id).toBe('u-1')
    expectNoWrite()

    vi.setSystemTime(BASE_TIME + MP_WEB_VIEW_TTL_MS + 1)
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()
    expect(payloadMock.update).not.toHaveBeenCalled()
  })

  it('主动登出（logout）同步撤销数据库 mp_sessions 令牌，重放旧 Cookie 立即失效；停用账号立即 401 且不续期', async () => {
    const { token, expiresAt } = await issueQr()
    await appAuth.startMpWebSession(token, expiresAt)
    expect(state.sessions.size).toBe(1)

    await appAuth.logout()
    expect(state.sessions.size).toBe(0)
    expect(
      state.cookieSetCalls.some((c) => c.name === 'mp-web-session' && c.options?.maxAge === 0),
    ).toBe(true)

    state.cookieMap.set('mp-web-session', [{ name: 'mp-web-session', value: token }])
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()

    const fresh = await issueQr()
    await appAuth.startMpWebSession(fresh.token, fresh.expiresAt)
    state.users.get('u-1')!.status = 'disabled'
    payloadMock.update.mockClear()
    state.cookieSetCalls = []

    vi.setSystemTime(BASE_TIME + MP_SLIDING_RENEW_INTERVAL_MS + 5000)
    await expect(appAuth.getCurrentUser(false)).resolves.toBeNull()
    expectNoWrite()
  })

  it('邮箱密码登录切换账号时撤销并清理旧的微信 30 天会话，杜绝串号残留', async () => {
    const qr = await issueQr()
    await appAuth.startMpWebSession(qr.token, qr.expiresAt)
    expect(state.sessions.size).toBe(1)

    setLoginResult('jwt-email-token')
    expect(await appAuth.login('member@fmkj.top', 'password123')).toMatchObject({ ok: true })
    expect(state.sessions.size).toBe(0)
    expect(
      state.cookieSetCalls.some((c) => c.name === 'mp-web-session' && c.options?.maxAge === 0),
    ).toBe(true)
  })

  it('红线 1：原始 Cookie 头存在多枚同名 mp-web-session（Next.js RequestCookies 仅保留 1 枚）时，logout / login / startMpWebSession 全部逐枚撤销并补发属性清理', async () => {
    expect(
      parseRawCookieHeader(
        'other=1; my-mp-web-session=fake; mp-web-session="tok%3D1"; mp-web-session=tok=2; mp-web-session=tok=2',
        'mp-web-session',
      ),
    ).toEqual(['tok=1', 'tok=2'])

    const bindDup = async (path: string, method?: string) => {
      const [a, b] = await Promise.all([issueQr(), issueQr()])
      return attachReq(
        httpsReq(path, `mp-web-session=${a.token}; mp-web-session=${b.token}`, { method }),
      )
    }

    const realReq = await bindDup('/auth/logout', 'POST')
    expect(realReq.cookies.getAll('mp-web-session')).toHaveLength(1)
    expect(state.sessions.size).toBe(2)

    const logoutRes = await authLogoutPost()
    expectNoStore(logoutRes, 303)
    expect(state.sessions.size).toBe(0)
    expect(
      logoutRes.headers
        .getSetCookie()
        .some((h) => h.includes('mp-web-session=') && h.includes('Partitioned')),
    ).toBe(true)

    const loginReq = await bindDup('/auth/login', 'POST')
    expect(loginReq.cookies.getAll('mp-web-session')).toHaveLength(1)
    setLoginResult('jwt-email-token')
    expect((await appAuth.login('member@fmkj.top', 'password123')).ok).toBe(true)
    expect(state.sessions.size).toBe(0)

    await bindDup('/auth/wechat/qr')
    const fresh = await issueQr()
    expect(state.sessions.size).toBe(3)
    await appAuth.startMpWebSession(fresh.token, fresh.expiresAt)
    expect(state.sessions.size).toBe(1)
    expect([...state.sessions.values()][0]!.tokenHash).toBe(hashToken(fresh.token))
  })

  it('红线 2：revokeToken 遇数据库异常或 Payload 批删 errors 时显式失败，logout / POST /auth/logout 不吞错、不伪装清 Cookie', async () => {
    const { token, expiresAt } = await issueQr()
    await appAuth.startMpWebSession(token, expiresAt)
    state.cookieSetCalls = []

    const batchErr = { docs: [], errors: [{ id: 'sess-1', message: 'row locked' }] }
    payloadMock.delete.mockResolvedValueOnce(batchErr)
    await expect(revokeToken(token)).rejects.toBeInstanceOf(TokenRevocationError)

    payloadMock.delete.mockResolvedValueOnce(batchErr)
    const errRes1 = await authLogoutPost()
    expectNoStore(errRes1, 500)
    expect(await errRes1.json()).toMatchObject({ ok: false })
    expect(state.cookieSetCalls).toHaveLength(0)

    payloadMock.delete.mockRejectedValueOnce(new Error('db connection lost'))
    const errRes2 = await authLogoutPost()
    expectNoStore(errRes2, 500)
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
    expectNoStore(postRes, 200)
    expectNoStore(await mpWebLoginGet(wvGetReq('invalid-short')), 401)
  })

  it('r2 红线 1：真实 Next.js 16.4.6 appendMutableCookies 响应收尾下，多条同名 Set-Cookie（普通+分区清理 / 扫码与小程序新 Cookie）零丢失、零被 Max-Age=0 覆盖', async () => {
    const prevFigma = process.env.FIGMA
    const prevAllowWeb = process.env.EEVEE_ALLOW_WEB_WORKSPACE
    process.env.EEVEE_ALLOW_WEB_WORKSPACE = '1'
    try {
      const [s1, s2] = await Promise.all([issueQr(), issueQr()])
      const logout = await runMutable(
        httpsReq('/auth/logout', `mp-web-session=${s1.token}; mp-web-session=${s2.token}`, {
          method: 'POST',
        }),
        () => authLogoutPost(),
      )
      expectDualClear(logout.cookies)

      const [s3, s4] = await Promise.all([issueQr(), issueQr()])
      setLoginResult('jwt-email-token-r3')
      const login = await runMutable(
        httpsReq('/auth/login', `mp-web-session=${s3.token}; mp-web-session=${s4.token}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.88' },
          body: JSON.stringify({ email: 'member@fmkj.top', password: 'password123' }),
        }),
        (r) => authLoginPost(r),
      )
      expect(login.res.status).toBe(200)
      expectDualClear(login.cookies)
      expect(login.cookies.some((h) => h.startsWith('app-session=jwt-email-token-r3;'))).toBe(true)

      for (const mode of ['selfhost-with-stale', 'figma-partitioned'] as const) {
        process.env.FIGMA = mode === 'figma-partitioned' ? '1' : '0'
        const isPart = mode === 'figma-partitioned'

        const oldSession = await issueQr()
        const qrTicket = `qr-ticket-r3-${mode}-24chars`
        seedTicket(`ticket-${mode}`, hashToken(qrTicket), { nowMs: BASE_TIME })
        const qr = await runMutable(
          httpsReq(
            `/auth/wechat/qr?ticket=${encodeURIComponent(qrTicket)}`,
            `mp-web-session=${oldSession.token}`,
          ),
          (r) => wechatQrGet(r),
        )
        expect(qr.res.status).toBe(200)
        const qrNewToken = extractSetCookieValue(qr.cookies, 'mp-web-session')
        expect(qrNewToken).toBeTruthy()
        expect(qrNewToken).not.toBe(oldSession.token)
        const qrNewHeader = qr.cookies.find((h) => h.startsWith(`mp-web-session=${qrNewToken};`))!
        expect(qrNewHeader).not.toContain('Max-Age=0')
        if (isPart) expect(qrNewHeader).toContain('Partitioned')
        else expect(qrNewHeader).not.toContain('Partitioned')
        expect(
          qr.cookies.some(
            (h) =>
              h.startsWith('mp-web-session=;') &&
              h.includes('Max-Age=0') &&
              h.includes('Partitioned') === !isPart,
          ),
        ).toBe(true)

        const oldWv = await issueQr(MP_WEB_VIEW_CLIENT)
        const wvTicket = `wv-ticket-r3-${mode}-24chars`
        seedTicket(`wv-ticket-${mode}`, hashToken(wvTicket), {
          redirect: '/print/quotes/q-9',
          client: MP_WEB_VIEW_CLIENT,
          nowMs: BASE_TIME,
        })
        const wv = await runMutable(
          httpsReq(
            `/mp/web-login?ticket=${encodeURIComponent(wvTicket)}`,
            `mp-web-session=${oldWv.token}`,
          ),
          (r) => mpWebLoginGet(r),
        )
        expect(wv.res.status).toBe(303)
        const wvNewToken = extractSetCookieValue(wv.cookies, 'mp-web-session')
        expect(wvNewToken).toBeTruthy()
        expect(wvNewToken).not.toBe(oldWv.token)
        expect(
          wv.cookies.find((h) => h.startsWith(`mp-web-session=${wvNewToken};`))!,
        ).not.toContain('Max-Age=0')
      }
    } finally {
      if (prevFigma === undefined) delete process.env.FIGMA
      else process.env.FIGMA = prevFigma
      if (prevAllowWeb === undefined) delete process.env.EEVEE_ALLOW_WEB_WORKSPACE
      else process.env.EEVEE_ALLOW_WEB_WORKSPACE = prevAllowWeb
    }
  })

  it('r2 红线 2：旧会话撤销失败时，密码登录事务回滚（用户会话数 1→1）、直接调用 startMpWebSession 回收新令牌、扫码/小程序路由零新建 DB 会话', async () => {
    state.userSessionRows.push({ id: 'existing-user-sess', tx: null, committed: true })
    const oldQr = await issueQr()
    state.cookieMap.set('mp-web-session', [{ name: 'mp-web-session', value: oldQr.token }])
    setLoginResult('jwt-should-rollback')
    payloadMock.delete.mockRejectedValueOnce(new Error('injected delete failure'))
    expect(
      await appAuth.login('member@fmkj.top', 'password123', { writeToJar: false }),
    ).toMatchObject({ ok: false, status: 500 })
    expect(payloadMock.db.rollbackTransaction).toHaveBeenCalledTimes(1)
    expect(payloadMock.db.commitTransaction).not.toHaveBeenCalled()
    expect(state.userSessionRows).toHaveLength(1)
    expect(state.userSessionRows[0]!.id).toBe('existing-user-sess')

    const newDirect = await issueQr()
    payloadMock.delete.mockRejectedValueOnce(new Error('old token delete failed'))
    await expect(
      appAuth.startMpWebSession(newDirect.token, newDirect.expiresAt),
    ).rejects.toBeInstanceOf(TokenRevocationError)
    await expect(resolveUserFromToken(newDirect.token, 'web')).resolves.toBeNull()

    const wvTicket = 'wv-ticket-all-delete-fail-24ch'
    seedTicket('ticket-wv-fail', hashToken(wvTicket), {
      redirect: '/print/quotes/q-fail',
      client: MP_WEB_VIEW_CLIENT,
      nowMs: BASE_TIME,
    })
    const qrTicket = 'qr-ticket-all-delete-fail-24ch'
    seedTicket('ticket-qr-fail', hashToken(qrTicket), { nowMs: BASE_TIME })
    state.requestHeaders = new Headers({
      host: 'fmkj.top',
      'x-forwarded-proto': 'https',
      cookie: `mp-web-session=${oldQr.token}`,
    })
    const countBeforeAllFail = state.sessions.size
    payloadMock.create.mockClear()
    payloadMock.delete.mockRejectedValue(new Error('all deletes down'))

    for (const res of [
      await mpWebLoginGet(wvGetReq(wvTicket)),
      await wechatQrGet(qrGetReq(qrTicket)),
    ]) {
      expectNoStore(res, 500)
      expect(payloadMock.create).not.toHaveBeenCalled()
      expect(state.sessions.size).toBe(countBeforeAllFail)
    }
  })
})
