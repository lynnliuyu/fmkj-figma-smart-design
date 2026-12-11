import * as React from 'react'
import { NextRequest } from 'next/server'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  canAccessWorkspace,
  DESKTOP_ONLY_ERROR,
  hasExpressLoginTarget,
  isExpressRoutePath,
  isWorkspacePagePath,
  isWorkspaceProtectedPath,
} from './workspace-access'

const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 FanmengSpaceDesktop/1.5.1'
const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'

describe('canAccessWorkspace', () => {
  it('allows valid Electron FanmengSpaceDesktop/<X.Y.Z> User-Agent strings', () => {
    expect(canAccessWorkspace({ userAgent: DESKTOP_UA })).toBe(true)
    expect(canAccessWorkspace({ userAgent: 'FanmengSpaceDesktop/1.5.1' })).toBe(true)
    expect(canAccessWorkspace({ userAgent: 'Electron/35.0.0 FanmengSpaceDesktop/1.5.0' })).toBe(
      true,
    )
  })

  it('denies normal browsers and all malformed/spoofed/case-mismatched User-Agents', () => {
    for (const ua of [
      CHROME_UA,
      'curl/8.7.1',
      '',
      null,
      undefined,
      'fanmengspacedesktop/1.5.1',
      ' FanmengSpaceDesktop/1.5.1',
      'FanmengSpaceDesktop/1.5.1 Evil',
      'Mozilla/5.0 FanmengSpaceDesktop/1.5.1 Safari/537.36',
      'FanmengSpaceDesktop/999.999',
      'FanmengSpaceDesktop/0',
      'FanmengSpaceDesktop/1.4',
      'FanmengSpaceDesktop/1.4.2-beta',
      'FanmengSpaceDesktop/',
      'FanmengSpaceDesktop',
      'FanmengSpaceDesktop/abc',
      'Mozilla/5.0 xFanmengSpaceDesktop/1.5.1',
      'FanmengSpaceDesktop-1.5.1',
    ]) {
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
    for (const p of [
      '/projects',
      '/projects/new',
      '/projects/p1',
      '/projects/p1/point-map',
      '/projects/p1/twin-3d',
      '/projects/p1/quotes/q1',
      '/products',
      '/capabilities',
      '/capabilities/templates',
      '/settings',
      '/settings/reports',
      '/ai',
      '/ai/image',
      '/membership',
      '/quotes/q1',
      '/smart-home',
    ]) {
      expect(isWorkspacePagePath(p)).toBe(true)
      expect(isWorkspaceProtectedPath(p)).toBe(true)
    }

    for (const apiPath of [
      '/ai/chat',
      '/ai/upload',
      '/ai/conversations',
      '/ai/conversations/c1',
      '/membership/redeem',
      '/settings/company',
      '/settings/mcp/keys',
      '/projects/p1/share',
      '/projects/p1/point-map/data',
      '/projects/p1/point-map/sheets',
      '/projects/p1/point-map/dwg',
      '/projects/p1/point-map/defaults',
      '/projects/p1/point-map/auto-defaults',
      '/auth/login',
    ]) {
      expect(isWorkspacePagePath(apiPath)).toBe(false)
      expect(isWorkspaceProtectedPath(apiPath)).toBe(true)
    }
    expect(isWorkspaceProtectedPath('/login')).toBe(true)
  })

  it('never intercepts public, client share, print, mp, admin, twin-3d, or /api routes', () => {
    for (const p of [
      '/',
      '/demo',
      '/express',
      '/download',
      '/downloads/desktop/manifest',
      '/express',
      '/express/proj-1',
      '/share/demo',
      '/showcase',
      '/brand',
      '/docs',
      '/join/abc',
      '/templates',
      '/templates/modern',
      '/catalog',
      '/twin-3d/index.html',
      '/mp/v1/projects',
      '/api/projects/p1/twin-3d/data',
      '/api/express/runs',
      '/api/express/runs/proj-1',
      '/api/users/login',
      '/admin',
      '/print/quotes/q1',
    ]) {
      expect(isWorkspacePagePath(p)).toBe(false)
      expect(isWorkspaceProtectedPath(p)).toBe(false)
    }

    expect(isExpressRoutePath('/express')).toBe(true)
    expect(isExpressRoutePath('/express/')).toBe(true)
    expect(isExpressRoutePath('/express/proj-1')).toBe(true)
    expect(isExpressRoutePath('/express/proj-1?step=2#preview')).toBe(true)
    expect(isExpressRoutePath('/express/./proj-1')).toBe(true)
    expect(isExpressRoutePath('/express/../projects')).toBe(false)
    expect(isExpressRoutePath('/express/%2e%2e/projects')).toBe(false)
    expect(isExpressRoutePath('/express/%2E%2E/projects')).toBe(false)
    expect(isExpressRoutePath('/express/%252e%252e/projects')).toBe(false)
    expect(isExpressRoutePath('/express/%2e%2e')).toBe(false)
    expect(isExpressRoutePath('/express-fake')).toBe(false)
    expect(isExpressRoutePath('//evil.com/express')).toBe(false)
    expect(isExpressRoutePath('/\\evil.com/express')).toBe(false)
    expect(isExpressRoutePath('/projects')).toBe(false)
    expect(hasExpressLoginTarget('?from=/express')).toBe(true)
    expect(hasExpressLoginTarget('?next=/express/p1')).toBe(true)
    expect(hasExpressLoginTarget('?from=/express/../projects')).toBe(false)
    expect(hasExpressLoginTarget('?from=/express/%2e%2e/projects')).toBe(false)
    expect(hasExpressLoginTarget('?next=/express/%252e%252e/projects')).toBe(false)
    expect(hasExpressLoginTarget('?from=/projects')).toBe(false)
    expect(hasExpressLoginTarget('?from=//evil.com')).toBe(false)
    expect(isWorkspaceProtectedPath('/login', '?from=/express')).toBe(false)
    expect(isWorkspaceProtectedPath('/login', '?from=/express/../projects')).toBe(true)
    expect(isWorkspaceProtectedPath('/login', '?from=/express/%2e%2e/projects')).toBe(true)
    expect(isWorkspaceProtectedPath('/login', '?from=/projects')).toBe(true)
    expect(isWorkspaceProtectedPath('/auth/login', '?from=/express')).toBe(false)
    expect(isWorkspaceProtectedPath('/auth/login', '?from=/express/../projects')).toBe(true)
    expect(isWorkspaceProtectedPath('/auth/login', '?from=/express/%2e%2e/projects')).toBe(true)
    expect(isWorkspaceProtectedPath('/auth/login', '?from=/projects/p1/quotes')).toBe(true)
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

    const pageRes = await proxy(
      new NextRequest('http://127.0.0.1:3000/projects', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('x-middleware-rewrite')).toContain('/desktop-only')
    expect(pageRes.headers.get('vary')).toBe('User-Agent')

    const loginRes = await proxy(
      new NextRequest('http://127.0.0.1:3000/login', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(loginRes.status).toBe(200)
    expect(loginRes.headers.get('x-middleware-rewrite')).toContain('/desktop-only?variant=login')

    for (const [method, url] of [
      ['POST', 'http://127.0.0.1:3000/projects'],
      ['POST', 'http://127.0.0.1:3000/products'],
      ['POST', 'http://127.0.0.1:3000/auth/login'],
      ['GET', 'http://127.0.0.1:3000/auth/login'],
      ['PUT', 'http://127.0.0.1:3000/projects/p1/point-map/data'],
      ['GET', 'http://127.0.0.1:3000/projects/p1/point-map/data'],
      ['POST', 'http://127.0.0.1:3000/ai/chat'],
      ['POST', 'http://127.0.0.1:3000/ai/upload'],
    ] as const) {
      const res = await proxy(
        new NextRequest(url, {
          method,
          headers: { 'user-agent': CHROME_UA, cookie: 'app-session=forged-token' },
        }),
      )
      expect(res.status, `${method} ${url}`).toBe(403)
      const json = (await res.json()) as { ok: boolean; error: string }
      expect(json).toEqual({ ok: false, error: DESKTOP_ONLY_ERROR })
    }

    const desktopOk = await proxy(
      new NextRequest('http://127.0.0.1:3000/projects', {
        method: 'POST',
        headers: { 'user-agent': DESKTOP_UA },
      }),
    )
    expect(desktopOk.status).toBe(200)
    expect(desktopOk.headers.get('x-middleware-rewrite')).toBeNull()

    for (const traversalFrom of ['/express/../projects', '/express/%2e%2e/projects']) {
      const blockedLogin = await proxy(
        new NextRequest(`http://127.0.0.1:3000/login?from=${encodeURIComponent(traversalFrom)}`, {
          method: 'GET',
          headers: { 'user-agent': CHROME_UA },
        }),
      )
      expect(blockedLogin.status).toBe(200)
      expect(blockedLogin.headers.get('x-middleware-rewrite')).toContain(
        '/desktop-only?variant=login',
      )

      const blockedAuthPost = await proxy(
        new NextRequest(
          `http://127.0.0.1:3000/auth/login?from=${encodeURIComponent(traversalFrom)}`,
          {
            method: 'POST',
            headers: { 'user-agent': CHROME_UA },
          },
        ),
      )
      expect(blockedAuthPost.status).toBe(403)
    }
  })

  it('/auth/login POST rejects non-desktop UA with HTTP 403 before touching appAuth.login', async () => {
    const login = vi.fn()
    vi.doMock('@/lib/app-auth', () => ({ appAuth: { login } }))
    vi.doMock('@/lib/rate-limit', () => ({ authRateLimit: () => null }))

    const { POST } = await import('@/app/(frontend)/auth/login/route')
    const res = await POST(
      new Request('http://127.0.0.1:3000/auth/login', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'demo@fmkj.local', password: 'demo12345' }),
      }),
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
    const res = await deleteProject('proj-1')
    expect(res).toEqual({ ok: false, error: DESKTOP_ONLY_ERROR })
    expect(getCurrentUser).not.toHaveBeenCalled()
  })

  it('WorkspaceLayout renders DesktopOnlyGate before appAuth.getCurrentUser or redirectToLogin', async () => {
    const getCurrentUser = vi.fn()
    const redirectToLogin = vi.fn()

    vi.doMock('server-only', () => ({}))
    vi.doMock('next/headers', () => ({
      headers: async () => new Headers({ 'user-agent': CHROME_UA }),
    }))
    vi.doMock('@payload-config', () => ({ default: {} }))
    vi.doMock('next/link', () => ({
      default: ({
        href,
        children,
        prefetch: _prefetch,
        ...rest
      }: {
        href: string
        children: React.ReactNode
        prefetch?: boolean
      }) => React.createElement('a', { href, ...rest }, children),
    }))
    vi.doMock('next/image', () => ({
      default: ({ alt, src }: { alt: string; src: string }) =>
        React.createElement('img', { alt, src }),
    }))
    // 非桌面端在入口即返回 DesktopOnlyGate，mock 无关的重型客户端外壳与已登录服务端查询，避免冷编译整棵 UI 依赖树
    vi.doMock('@/components/workspace-shell', () => ({ WorkspaceShell: () => null }))
    vi.doMock('@/lib/cached-data', () => ({ getCompanyInfo: vi.fn() }))
    vi.doMock('@/lib/ai-session', () => ({
      aiSessionPlugins: vi.fn(() => []),
      loadAiProjects: vi.fn(async () => []),
      loadAiProjectsSummary: vi.fn(async () => ({ projects: [], totalCount: 0 })),
    }))
    vi.doMock('@/lib/platform-operator', () => ({ isPlatformOperator: vi.fn(async () => false) }))
    vi.doMock('@/lib/app-auth', () => ({
      appAuth: { getCurrentUser },
      previewDemoEnabled: () => false,
    }))
    vi.doMock('@/lib/login-redirect', () => ({ redirectToLogin }))
    vi.doMock('@/lib/ai-models-cache', () => ({ getWorkspaceAiModels: vi.fn(async () => []) }))
    vi.doMock('@/plugins/ai-copilot/server', () => ({ aiConfigured: vi.fn(() => false) }))
    vi.doMock('@/plugins/ai-copilot/templates', () => ({ enabledAiModels: vi.fn(() => []) }))

    const { default: WorkspaceLayout } = await import('@/app/(frontend)/(workspace)/layout')
    const element = await WorkspaceLayout({
      children: React.createElement('div', { 'data-secret-workspace': '1' }, 'secret-project'),
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain('data-slot="desktop-only-gate"')
    expect(html).toContain('href="/download"')
    expect(html).not.toContain('data-secret-workspace')
    expect(html).not.toContain('secret-project')
    expect(getCurrentUser).not.toHaveBeenCalled()
    expect(redirectToLogin).not.toHaveBeenCalled()
  })

  it('LoginPage renders DesktopOnlyGate instead of redirecting when non-desktop browser visits /login', async () => {
    const getCurrentUser = vi.fn()
    const redirect = vi.fn()

    vi.doMock('next/headers', () => ({
      headers: async () => new Headers({ 'user-agent': CHROME_UA }),
    }))
    vi.doMock('next/navigation', () => ({ redirect }))
    vi.doMock('@payload-config', () => ({ default: {} }))
    vi.doMock('next/link', () => ({
      default: ({
        href,
        children,
        prefetch: _prefetch,
        ...rest
      }: {
        href: string
        children: React.ReactNode
        prefetch?: boolean
      }) => React.createElement('a', { href, ...rest }, children),
    }))
    vi.doMock('next/image', () => ({
      default: ({ alt, src }: { alt: string; src: string }) =>
        React.createElement('img', { alt, src }),
    }))
    vi.doMock('@/lib/app-auth', () => ({
      appAuth: { getCurrentUser },
      previewDemoEnabled: () => false,
    }))

    const { default: LoginPage } = await import('@/app/(frontend)/login/page')
    const element = await LoginPage({
      searchParams: Promise.resolve({}),
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain('data-slot="desktop-only-gate"')
    expect(html).toContain('href="/download"')
    expect(html).toContain('工作台仅支持桌面客户端')
    expect(getCurrentUser).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('web browsers can access /express, /login?from=/express, /auth/login?from=/express, and /auth/register?from=/express while /projects remains blocked (#358)', async () => {
    vi.doMock('@/lib/mcp-floor-media', () => ({ mcpFloorFilenameProject: () => null }))
    const { proxy } = await import('@/proxy')

    const expressRes = await proxy(
      new NextRequest('http://127.0.0.1:3000/express/proj-1', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(expressRes.status).toBe(200)
    expect(expressRes.headers.get('x-middleware-rewrite')).toBeNull()

    const loginExpressRes = await proxy(
      new NextRequest('http://127.0.0.1:3000/login?from=%2Fexpress', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(loginExpressRes.status).toBe(200)
    expect(loginExpressRes.headers.get('x-middleware-rewrite')).toBeNull()

    const getAuthWithFrom = await proxy(
      new NextRequest('http://127.0.0.1:3000/auth/login?from=%2Fexpress', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(getAuthWithFrom.status).toBe(403)

    const postAuthProjects = await proxy(
      new NextRequest('http://127.0.0.1:3000/auth/login?from=%2Fprojects', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(postAuthProjects.status).toBe(403)

    const loginExpressPost = await proxy(
      new NextRequest('http://127.0.0.1:3000/auth/login?from=%2Fexpress', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(loginExpressPost.status).toBe(200)
    expect(loginExpressPost.headers.get('x-middleware-rewrite')).toBeNull()

    // Heavy editors remain strictly gated on non-desktop browser
    const pointMapRes = await proxy(
      new NextRequest('http://127.0.0.1:3000/projects/p1/point-map', {
        method: 'GET',
        headers: { 'user-agent': CHROME_UA },
      }),
    )
    expect(pointMapRes.headers.get('x-middleware-rewrite')).toContain('/desktop-only')

    vi.resetModules()
    const loginFn = vi.fn(async () => ({ ok: true as const }))
    const registerFn = vi.fn(async () => ({ ok: true as const, user: { id: 'u-web' } }))
    vi.doMock('@/lib/app-auth', () => ({ appAuth: { login: loginFn, register: registerFn } }))
    vi.doMock('@/lib/rate-limit', () => ({ authRateLimit: () => null }))
    vi.doMock('@/lib/email-otp', () => ({ emailOtpConfigured: () => false }))
    vi.doMock('@/lib/services/membership-service', () => ({ redeemCodeForUser: vi.fn() }))

    const { POST: postLogin } = await import('@/app/(frontend)/auth/login/route')
    const okLogin = await postLogin(
      new Request('http://127.0.0.1:3000/auth/login?from=%2Fexpress', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@example.com',
          password: 'secret-password',
          redirectTo: '/express',
        }),
      }),
    )
    expect(okLogin.status).toBe(200)
    expect(loginFn).toHaveBeenCalledWith('owner@example.com', 'secret-password')

    const { POST: postRegister } = await import('@/app/(frontend)/auth/register/route')
    const okRegister = await postRegister(
      new Request('http://127.0.0.1:3000/auth/register?from=%2Fexpress', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '新业主',
          email: 'new-owner@example.com',
          password: 'password123',
          redirectTo: '/express',
        }),
      }),
    )
    expect(okRegister.status).toBe(200)
    expect(registerFn).toHaveBeenCalled()

    const blockedReg = await postRegister(
      new Request('http://127.0.0.1:3000/auth/register', {
        method: 'POST',
        headers: { 'user-agent': CHROME_UA, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '越权用户',
          email: 'bad@example.com',
          password: 'password123',
        }),
      }),
    )
    expect(blockedReg.status).toBe(403)
  })

  it('LoginPage allows web form rendering when from targets /express while keeping /projects and bare /login gated', async () => {
    const getCurrentUser = vi.fn(async () => null)
    const redirect = vi.fn()

    vi.doMock('next/headers', () => ({
      headers: async () => new Headers({ 'user-agent': CHROME_UA }),
    }))
    vi.doMock('next/navigation', () => ({ redirect }))
    vi.doMock('@payload-config', () => ({ default: {} }))
    vi.doMock('next/link', () => ({
      default: ({
        href,
        children,
        prefetch: _prefetch,
        ...rest
      }: {
        href: string
        children: React.ReactNode
        prefetch?: boolean
      }) => React.createElement('a', { href, ...rest }, children),
    }))
    vi.doMock('next/image', () => ({
      default: ({ alt, src }: { alt: string; src: string }) =>
        React.createElement('img', { alt, src }),
    }))
    vi.doMock('@/lib/app-auth', () => ({
      appAuth: { getCurrentUser },
      previewDemoEnabled: () => false,
    }))
    vi.doMock('@/lib/email-otp', () => ({ emailOtpConfigured: () => false }))
    vi.doMock('@/lib/mp/auth', () => ({ qrLoginAvailable: () => false }))

    const { default: LoginPage } = await import('@/app/(frontend)/login/page')
    const okElement = await LoginPage({
      searchParams: Promise.resolve({ from: '/express', mode: 'register' }),
    })
    const okHtml = renderToStaticMarkup(okElement)
    expect(okHtml).not.toContain('data-slot="desktop-only-gate"')
    expect(okHtml).toContain('邮箱')

    const blockedElement = await LoginPage({
      searchParams: Promise.resolve({ from: '/projects/p1/point-map' }),
    })
    const blockedHtml = renderToStaticMarkup(blockedElement)
    expect(blockedHtml).toContain('data-slot="desktop-only-gate"')
  })
})
