import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { canAccessWorkspace, isWorkspacePagePath } from './workspace-access'

const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 FanmengSpaceDesktop/1.5.1 Safari/537.36'
const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'

describe('canAccessWorkspace', () => {
  it('allows valid FanmengSpaceDesktop User-Agent strings', () => {
    expect(canAccessWorkspace({ userAgent: DESKTOP_UA })).toBe(true)
    expect(canAccessWorkspace({ userAgent: 'FanmengSpaceDesktop/1.5.1' })).toBe(true)
    expect(canAccessWorkspace({ userAgent: 'FanmengSpaceDesktop/0' })).toBe(true)
    expect(canAccessWorkspace({ userAgent: 'fanmengspacedesktop/2.0.0-beta' })).toBe(true)
  })

  it('denies normal browsers and malformed/empty-version User-Agents when debug flag is off', () => {
    for (const ua of [
      CHROME_UA,
      'curl/8.7.1',
      '',
      null,
      undefined,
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

describe('isWorkspacePagePath', () => {
  it('matches workspace UI page routes', () => {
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
    }
  })

  it('does not block backend route handlers mounted under workspace prefixes', () => {
    for (const p of [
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
    ]) {
      expect(isWorkspacePagePath(p)).toBe(false)
    }
  })

  it('never intercepts public, client share, print, mp, admin, twin-3d, or api routes', () => {
    for (const p of [
      '/',
      '/login',
      '/download',
      '/downloads/desktop/manifest',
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
      '/admin',
      '/print/quotes/q1',
    ]) {
      expect(isWorkspacePagePath(p)).toBe(false)
    }
  })
})

describe('WorkspaceLayout & LoginPage pre-auth desktop gate', () => {
  afterEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
    delete process.env.EEVEE_ALLOW_WEB_WORKSPACE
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
      default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
        React.createElement('a', { href, ...rest }, children),
    }))
    vi.doMock('next/image', () => ({
      default: ({ alt, src }: { alt: string; src: string }) =>
        React.createElement('img', { alt, src }),
    }))
    vi.doMock('@/lib/app-auth', () => ({
      appAuth: { getCurrentUser },
      previewDemoEnabled: () => false,
    }))
    vi.doMock('@/lib/login-redirect', () => ({ redirectToLogin }))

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

    vi.doMock('server-only', () => ({}))
    vi.doMock('next/headers', () => ({
      headers: async () => new Headers({ 'user-agent': CHROME_UA }),
    }))
    vi.doMock('next/navigation', () => ({ redirect }))
    vi.doMock('@payload-config', () => ({ default: {} }))
    vi.doMock('next/link', () => ({
      default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
        React.createElement('a', { href, ...rest }, children),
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
})
