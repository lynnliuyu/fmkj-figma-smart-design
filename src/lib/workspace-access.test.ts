import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CHROME_UA,
  DESKTOP_UA,
  makeLocalJsonReq as jsonReq,
  makeLocalNextReq as nextReq,
  mockNextImageFactory,
  mockNextLinkFactory,
  words,
} from '@/test-utils/domain-fixtures'

import {
  canAccessWorkspace,
  DESKTOP_ONLY_ERROR,
  hasExpressLoginTarget,
  isExpressRoutePath,
  isWorkspacePagePath,
  isWorkspaceProtectedPath,
} from './workspace-access'

function mockGatePageDeps(
  getCurrentUser: ReturnType<typeof vi.fn>,
  redirect?: ReturnType<typeof vi.fn>,
) {
  vi.doMock('next/headers', () => ({
    headers: async () => new Headers({ 'user-agent': CHROME_UA }),
  }))
  if (redirect) vi.doMock('next/navigation', () => ({ redirect }))
  vi.doMock('@payload-config', () => ({ default: {} }))
  vi.doMock('next/link', mockNextLinkFactory)
  vi.doMock('next/image', mockNextImageFactory)
  vi.doMock('@/lib/app-auth', () => ({
    appAuth: { getCurrentUser },
    previewDemoEnabled: () => false,
  }))
}

const expectHtml = (html: string, has: string[], lacks: string[] = []) => {
  for (const s of has) expect(html).toContain(s)
  for (const s of lacks) expect(html).not.toContain(s)
}

describe('canAccessWorkspace', () => {
  it('allows valid Electron FanmengSpaceDesktop/<X.Y.Z> User-Agent strings', () => {
    for (const ua of [
      DESKTOP_UA,
      'FanmengSpaceDesktop/1.5.1',
      'Electron/35.0.0 FanmengSpaceDesktop/1.5.0',
    ]) {
      expect(canAccessWorkspace({ userAgent: ua })).toBe(true)
    }
  })

  it('denies normal browsers and all malformed/spoofed/case-mismatched User-Agents', () => {
    const badUAs: Array<string | null | undefined> = [
      CHROME_UA,
      '',
      null,
      undefined,
      ' FanmengSpaceDesktop/1.5.1',
      'FanmengSpaceDesktop/1.5.1 Evil',
      'Mozilla/5.0 FanmengSpaceDesktop/1.5.1 Safari/537.36',
      'Mozilla/5.0 xFanmengSpaceDesktop/1.5.1',
      ...words(
        'curl/8.7.1 fanmengspacedesktop/1.5.1 FanmengSpaceDesktop/999.999 FanmengSpaceDesktop/0 FanmengSpaceDesktop/1.4 FanmengSpaceDesktop/1.4.2-beta FanmengSpaceDesktop/ FanmengSpaceDesktop FanmengSpaceDesktop/abc FanmengSpaceDesktop-1.5.1',
      ),
    ]
    for (const ua of badUAs) {
      expect(canAccessWorkspace({ userAgent: ua })).toBe(false)
      expect(canAccessWorkspace({ userAgent: ua, allowWebWorkspace: '0' })).toBe(false)
      expect(canAccessWorkspace({ userAgent: ua, allowWebWorkspace: 'true' })).toBe(false)
    }
  })

  it('allows web access only when EEVEE_ALLOW_WEB_WORKSPACE === "1"', () => {
    expect(canAccessWorkspace({ userAgent: CHROME_UA, allowWebWorkspace: '1' })).toBe(true)
    expect(canAccessWorkspace({ userAgent: undefined, allowWebWorkspace: '1' })).toBe(true)
  })
})

describe('isWorkspacePagePath & isWorkspaceProtectedPath', () => {
  it('distinguishes workspace UI pages from workspace route handlers', () => {
    for (const p of words(
      '/projects /projects/new /projects/p1 /projects/p1/point-map /projects/p1/twin-3d /projects/p1/quotes/q1 /products /capabilities /capabilities/templates /settings /settings/reports /ai /ai/image /membership /quotes/q1 /smart-home',
    )) {
      expect(isWorkspacePagePath(p)).toBe(true)
      expect(isWorkspaceProtectedPath(p)).toBe(true)
    }
    for (const apiPath of words(
      '/ai/chat /ai/upload /ai/conversations /ai/conversations/c1 /membership/redeem /settings/company /settings/mcp/keys /projects/p1/share /projects/p1/point-map/data /projects/p1/point-map/sheets /projects/p1/point-map/dwg /projects/p1/point-map/defaults /projects/p1/point-map/auto-defaults /auth/login',
    )) {
      expect(isWorkspacePagePath(apiPath)).toBe(false)
      expect(isWorkspaceProtectedPath(apiPath)).toBe(true)
    }
    expect(isWorkspaceProtectedPath('/login')).toBe(true)
  })

  it('never intercepts public, client share, print, mp, admin, twin-3d, or /api routes', () => {
    for (const p of words(
      '/ /demo /express /download /downloads/desktop/manifest /express/proj-1 /share/demo /showcase /brand /docs /join/abc /templates /templates/modern /catalog /twin-3d/index.html /mp/v1/projects /api/projects/p1/twin-3d/data /api/express/runs /api/express/runs/proj-1 /api/users/login /admin /print/quotes/q1',
    )) {
      expect(isWorkspacePagePath(p)).toBe(false)
      expect(isWorkspaceProtectedPath(p)).toBe(false)
    }
    for (const p of words(
      '/express /express/ /express/proj-1 /express/proj-1?step=2#preview /express/./proj-1',
    )) {
      expect(isExpressRoutePath(p)).toBe(true)
    }
    for (const p of [
      ...words(
        '/express/../projects /express/%2e%2e/projects /express/%2E%2E/projects /express/%252e%252e/projects /express/%2e%2e /express-fake //evil.com/express /projects',
      ),
      '/\\evil.com/express',
    ]) {
      expect(isExpressRoutePath(p)).toBe(false)
    }
    for (const q of ['?from=/express', '?next=/express/p1'])
      expect(hasExpressLoginTarget(q)).toBe(true)
    for (const q of words(
      '?from=/express/../projects ?from=/express/%2e%2e/projects ?next=/express/%252e%252e/projects ?from=/projects ?from=//evil.com',
    )) {
      expect(hasExpressLoginTarget(q)).toBe(false)
    }
    for (const [path, search, expected] of [
      ['/login', '?from=/express', false],
      ['/login', '?from=/express/../projects', true],
      ['/login', '?from=/express/%2e%2e/projects', true],
      ['/login', '?from=/projects', true],
      ['/auth/login', '?from=/express', false],
      ['/auth/login', '?from=/express/../projects', true],
      ['/auth/login', '?from=/express/%2e%2e/projects', true],
      ['/auth/login', '?from=/projects/p1/quotes', true],
    ] as const) {
      expect(isWorkspaceProtectedPath(path, search)).toBe(expected)
    }
  })
})

describe('proxy, /auth/login, Server Actions, WorkspaceLayout, LoginPage deep gating', () => {
  afterEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
    delete process.env.EEVEE_ALLOW_WEB_WORKSPACE
  })

  it('proxy rewrites GET/HEAD UI pages & /login to HTTP 200 gate and returns 403 JSON on POST/PUT/data endpoints', async () => {
    vi.doMock('@/lib/mcp-floor-media', () => ({ mcpFloorFilenameProject: () => null }))
    const { proxy } = await import('@/proxy')

    const pageRes = await proxy(nextReq('/projects'))
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('x-middleware-rewrite')).toContain('/desktop-only')
    expect(pageRes.headers.get('vary')).toBe('User-Agent')

    const loginRes = await proxy(nextReq('/login'))
    expect(loginRes.status).toBe(200)
    expect(loginRes.headers.get('x-middleware-rewrite')).toContain('/desktop-only?variant=login')

    for (const [method, path] of [
      ['POST', '/projects'],
      ['POST', '/products'],
      ['POST', '/auth/login'],
      ['GET', '/auth/login'],
      ['PUT', '/projects/p1/point-map/data'],
      ['GET', '/projects/p1/point-map/data'],
      ['POST', '/ai/chat'],
      ['POST', '/ai/upload'],
    ] as const) {
      const res = await proxy(nextReq(path, { method, cookie: 'app-session=forged-token' }))
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(await res.json()).toEqual({ ok: false, error: DESKTOP_ONLY_ERROR })
    }

    const desktopOk = await proxy(nextReq('/projects', { method: 'POST', ua: DESKTOP_UA }))
    expect(desktopOk.status).toBe(200)
    expect(desktopOk.headers.get('x-middleware-rewrite')).toBeNull()

    for (const traversalFrom of ['/express/../projects', '/express/%2e%2e/projects']) {
      const q = encodeURIComponent(traversalFrom)
      const blockedLogin = await proxy(nextReq(`/login?from=${q}`))
      expect(blockedLogin.status).toBe(200)
      expect(blockedLogin.headers.get('x-middleware-rewrite')).toContain(
        '/desktop-only?variant=login',
      )
      expect((await proxy(nextReq(`/auth/login?from=${q}`, { method: 'POST' }))).status).toBe(403)
    }
  })

  it('/auth/login POST rejects non-desktop UA with HTTP 403 before touching appAuth.login', async () => {
    const login = vi.fn()
    vi.doMock('@/lib/app-auth', () => ({ appAuth: { login } }))
    vi.doMock('@/lib/rate-limit', () => ({ authRateLimit: () => null }))

    const { POST } = await import('@/app/(frontend)/auth/login/route')
    const res = await POST(
      jsonReq('/auth/login', { email: 'demo@fmkj.local', password: 'demo12345' }),
    )
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ ok: false, error: DESKTOP_ONLY_ERROR })
    expect(login).not.toHaveBeenCalled()
  })

  it('deleteProject & assertWorkspaceAccess block non-desktop callers before touching auth/DB', async () => {
    const getCurrentUser = vi.fn()
    vi.doMock('next/headers', () => ({
      headers: async () => new Headers({ 'user-agent': CHROME_UA }),
    }))
    vi.doMock('next/navigation', () => ({ redirect: vi.fn() }))
    vi.doMock('@payload-config', () => ({ default: {} }))
    vi.doMock('@/lib/app-auth', () => ({ appAuth: { getCurrentUser } }))
    vi.doMock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

    const { assertWorkspaceAccess } = await import('@/lib/workspace-access-server')
    await expect(assertWorkspaceAccess()).rejects.toThrow(DESKTOP_ONLY_ERROR)

    const { deleteProject } = await import('@/app/(frontend)/(workspace)/projects/actions')
    expect(await deleteProject('proj-1')).toEqual({ ok: false, error: DESKTOP_ONLY_ERROR })
    expect(getCurrentUser).not.toHaveBeenCalled()
  })

  it('WorkspaceLayout renders DesktopOnlyGate before appAuth.getCurrentUser or redirectToLogin', async () => {
    const getCurrentUser = vi.fn()
    const redirectToLogin = vi.fn()
    vi.doMock('server-only', () => ({}))
    mockGatePageDeps(getCurrentUser)
    vi.doMock('@/components/workspace-shell', () => ({ WorkspaceShell: () => null }))
    vi.doMock('@/lib/cached-data', () => ({ getCompanyInfo: vi.fn() }))
    vi.doMock('@/lib/ai-session', () => ({
      aiSessionPlugins: vi.fn(() => []),
      loadAiProjects: vi.fn(async () => []),
      loadAiProjectsSummary: vi.fn(async () => ({ projects: [], totalCount: 0 })),
    }))
    vi.doMock('@/lib/platform-operator', () => ({ isPlatformOperator: vi.fn(async () => false) }))
    vi.doMock('@/lib/login-redirect', () => ({ redirectToLogin }))
    vi.doMock('@/lib/ai-models-cache', () => ({ getWorkspaceAiModels: vi.fn(async () => []) }))
    vi.doMock('@/plugins/ai-copilot/server', () => ({ aiConfigured: vi.fn(() => false) }))
    vi.doMock('@/plugins/ai-copilot/templates', () => ({ enabledAiModels: vi.fn(() => []) }))

    const { default: WorkspaceLayout } = await import('@/app/(frontend)/(workspace)/layout')
    const html = renderToStaticMarkup(
      await WorkspaceLayout({
        children: React.createElement('div', { 'data-secret-workspace': '1' }, 'secret-project'),
      }),
    )
    expectHtml(
      html,
      ['data-slot="desktop-only-gate"', 'href="/download"'],
      ['data-secret-workspace', 'secret-project'],
    )
    expect(getCurrentUser).not.toHaveBeenCalled()
    expect(redirectToLogin).not.toHaveBeenCalled()
  })

  it('LoginPage renders DesktopOnlyGate instead of redirecting when non-desktop browser visits /login', async () => {
    const getCurrentUser = vi.fn()
    const redirect = vi.fn()
    mockGatePageDeps(getCurrentUser, redirect)

    const { default: LoginPage } = await import('@/app/(frontend)/login/page')
    const html = renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve({}) }))
    expectHtml(html, [
      'data-slot="desktop-only-gate"',
      'href="/download"',
      '工作台仅支持桌面客户端',
    ])
    expect(getCurrentUser).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('web browsers can access /express, /login?from=/express, /auth/login?from=/express, and /auth/register?from=/express while /projects remains blocked (#358)', async () => {
    vi.doMock('@/lib/mcp-floor-media', () => ({ mcpFloorFilenameProject: () => null }))
    const { proxy } = await import('@/proxy')

    for (const [method, path] of [
      ['GET', '/express/proj-1'],
      ['GET', '/login?from=%2Fexpress'],
      ['POST', '/auth/login?from=%2Fexpress'],
    ] as const) {
      const res = await proxy(nextReq(path, { method }))
      expect(res.status).toBe(200)
      expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    }
    expect((await proxy(nextReq('/auth/login?from=%2Fexpress'))).status).toBe(403)
    expect((await proxy(nextReq('/auth/login?from=%2Fprojects', { method: 'POST' }))).status).toBe(
      403,
    )
    expect(
      (await proxy(nextReq('/projects/p1/point-map'))).headers.get('x-middleware-rewrite'),
    ).toContain('/desktop-only')

    vi.resetModules()
    const loginFn = vi.fn(async () => ({ ok: true as const }))
    const registerFn = vi.fn(async () => ({ ok: true as const, user: { id: 'u-web' } }))
    vi.doMock('@/lib/app-auth', () => ({ appAuth: { login: loginFn, register: registerFn } }))
    vi.doMock('@/lib/rate-limit', () => ({ authRateLimit: () => null }))
    vi.doMock('@/lib/email-otp', () => ({ emailOtpConfigured: () => false }))
    vi.doMock('@/lib/services/membership-service', () => ({ redeemCodeForUser: vi.fn() }))

    const { POST: postLogin } = await import('@/app/(frontend)/auth/login/route')
    const okLogin = await postLogin(
      jsonReq('/auth/login?from=%2Fexpress', {
        email: 'owner@example.com',
        password: 'secret-password',
        redirectTo: '/express',
      }),
    )
    expect(okLogin.status).toBe(200)
    expect(loginFn).toHaveBeenCalledWith('owner@example.com', 'secret-password')

    const { POST: postRegister } = await import('@/app/(frontend)/auth/register/route')
    expect(
      (
        await postRegister(
          jsonReq('/auth/register?from=%2Fexpress', {
            name: '新业主',
            email: 'new-owner@example.com',
            password: 'password123',
            redirectTo: '/express',
          }),
        )
      ).status,
    ).toBe(200)
    expect(registerFn).toHaveBeenCalled()
    expect(
      (
        await postRegister(
          jsonReq('/auth/register', {
            name: '越权用户',
            email: 'bad@example.com',
            password: 'password123',
          }),
        )
      ).status,
    ).toBe(403)
  })

  it('LoginPage allows web form rendering when from targets /express while keeping /projects and bare /login gated', async () => {
    mockGatePageDeps(
      vi.fn(async () => null),
      vi.fn(),
    )
    vi.doMock('@/lib/email-otp', () => ({ emailOtpConfigured: () => false }))
    vi.doMock('@/lib/mp/auth', () => ({ qrLoginAvailable: () => false }))

    const { default: LoginPage } = await import('@/app/(frontend)/login/page')
    expectHtml(
      renderToStaticMarkup(
        await LoginPage({ searchParams: Promise.resolve({ from: '/express', mode: 'register' }) }),
      ),
      ['邮箱'],
      ['data-slot="desktop-only-gate"'],
    )
    expectHtml(
      renderToStaticMarkup(
        await LoginPage({ searchParams: Promise.resolve({ from: '/projects/p1/point-map' }) }),
      ),
      ['data-slot="desktop-only-gate"'],
    )
  })
})
