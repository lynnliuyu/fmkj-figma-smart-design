// @vitest-environment happy-dom
/**
 * 线上 `/download` 真实路由与桌面发布挑选逻辑行为门禁：
 *
 * 直接挂载真实 `DownloadPage`（`src/app/(frontend)/download/page.tsx`）、
 * 真实 `GET /downloads/desktop/latest/[target]/route.ts` 与 `pickDesktopAsset`：
 *   1. 只发布 Windows 安装包（mac === null）时，Mac 访客访问真实 `/download` 页面仍看得到
 *      Windows 安装包原生 `<a>` 下载直链（无 `next/link` 预取）、`/downloads/desktop/latest/windows`
 *      302 到对应 `.exe`、`/downloads/desktop/latest/mac-arm64` 302 回到 `/download`，且页面与路由
 *      绝不出现退化跳转到 `/projects`；同时校验页面页脚真实渲染工信部 ICP 备案链接；
 *   2. 双端均有发布时，Apple 芯片 / Intel Mac 访客访问真实 `/download` 首屏即获得对应架构原生 `<a>`；
 *   3. 清单拉取失败或双端皆空时，真实 `/download` 页面所有平台显示禁用态「即将上线」，不挂死链也不跳 `/projects`。
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  getDesktopReleases: vi.fn(),
}))

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized: _unoptimized,
    ...rest
  }: {
    src?: string
    alt?: string
    unoptimized?: boolean
  }) => <span role="img" aria-label={alt ?? ''} data-image-src={src ?? ''} {...rest} />,
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/download',
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    prefetch?: boolean
  }) => (
    <a data-next-link="" href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/desktop-releases', () => ({
  getDesktopReleases: mocks.getDesktopReleases,
}))

import { GET as latestTargetGet } from '@/app/(frontend)/downloads/desktop/latest/[target]/route'
import { pickDesktopAsset, type DesktopReleaseManifest } from '@/lib/desktop-release-shared'

const WINDOWS_EXE = '/downloads/desktop/FanmengSpace-Setup-1.5.2.exe'
const MAC_ARM64_DMG = '/downloads/desktop/FanmengSpace-1.5.2-arm64.dmg'
const MAC_X64_DMG = '/downloads/desktop/FanmengSpace-1.5.2-x64.dmg'

const WINDOWS_ONLY_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: {
    version: '1.5.2',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'FanmengSpace-Setup-1.5.2.exe',
        url: WINDOWS_EXE,
        size: 123_456_789,
        arch: 'x64',
        format: 'exe',
      },
    ],
  },
  mac: null,
}

const DUAL_PLATFORM_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: WINDOWS_ONLY_MANIFEST.windows,
  mac: {
    version: '1.5.2',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'FanmengSpace-1.5.2-arm64.dmg',
        url: MAC_ARM64_DMG,
        size: 110_000_000,
        arch: 'arm64',
        format: 'dmg',
      },
      {
        file: 'FanmengSpace-1.5.2-x64.dmg',
        url: MAC_X64_DMG,
        size: 115_000_000,
        arch: 'x64',
        format: 'dmg',
      },
    ],
  },
}

function setNavigatorEnv({
  platform,
  userAgent,
  arch,
}: {
  platform: string
  userAgent: string
  arch?: 'arm' | 'x86'
}) {
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true })
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true })
  Object.defineProperty(navigator, 'userAgentData', {
    configurable: true,
    value: arch
      ? {
          platform: platform.includes('Mac') ? 'macOS' : 'Windows',
          getHighEntropyValues: async () => ({ architecture: arch }),
        }
      : undefined,
  })
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25))
  })
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  delete window.fanmengDesktop
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('线上 /download 页面与桌面发布路由真实行为门禁', () => {
  it('只发布 Windows 版时，真实 /download 页面对 Mac 访客给出 Windows 直链与即将上线，绝不退化跳 /projects', async () => {
    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      arch: 'arm',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => WINDOWS_ONLY_MANIFEST,
      })),
    )

    const { default: DownloadPage } = await import('@/app/(frontend)/download/page')
    await act(async () => {
      root.render(<DownloadPage />)
    })
    await flush()

    // Hero 区域为未发 Mac 引导至 #platforms（绝不是 /projects）
    expect(container.querySelector('a[href="#platforms"]')).not.toBeNull()
    expect(container.querySelector('a[href="/projects"]')).toBeNull()

    // #platforms 区域 Windows 卡片提供真实原生 <a> 直链（禁止 next/link 预取），Mac 卡片显示「即将上线」
    const platforms = container.querySelector('#platforms')
    expect(platforms).not.toBeNull()
    const winLink = platforms?.querySelector(`a[href="${WINDOWS_EXE}"]`)
    expect(winLink).not.toBeNull()
    expect(winLink?.hasAttribute('data-next-link')).toBe(false)
    expect(platforms?.textContent).toContain('即将上线')

    // 同时核验页面页脚的 ICP 备案字面链接真实存在
    expect(container.textContent).toContain('湘ICP备2026019710号-1')
    expect(container.querySelector('a[href="https://beian.miit.gov.cn/"]')).not.toBeNull()

    // 验证同源路由 /downloads/desktop/latest/[target] 与 pickDesktopAsset 行为
    expect(pickDesktopAsset(WINDOWS_ONLY_MANIFEST.windows, 'x64')?.url).toBe(WINDOWS_EXE)
    mocks.getDesktopReleases.mockResolvedValue(WINDOWS_ONLY_MANIFEST)
    const winRes = await latestTargetGet(
      new Request('http://localhost/downloads/desktop/latest/windows'),
      {
        params: Promise.resolve({ target: 'windows' }),
      },
    )
    expect(winRes.status).toBe(302)
    expect(winRes.headers.get('Location')).toBe(WINDOWS_EXE)

    const macRes = await latestTargetGet(
      new Request('http://localhost/downloads/desktop/latest/mac-arm64'),
      {
        params: Promise.resolve({ target: 'mac-arm64' }),
      },
    )
    expect(macRes.status).toBe(302)
    expect(macRes.headers.get('Location')).toBe('/download')
  })

  it('双端均有发布时，真实 /download 页面按 Mac 芯片架构在首屏推荐对应原生 <a> 安装包', async () => {
    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      arch: 'x86',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => DUAL_PLATFORM_MANIFEST,
      })),
    )

    const { default: DownloadPage } = await import('@/app/(frontend)/download/page')
    await act(async () => {
      root.render(<DownloadPage />)
    })
    await flush()

    const intelLinks = [...container.querySelectorAll(`a[href="${MAC_X64_DMG}"]`)]
    expect(intelLinks.length).toBeGreaterThanOrEqual(2)
    for (const anchor of intelLinks) {
      expect(anchor.hasAttribute('data-next-link')).toBe(false)
    }
    expect(container.querySelector('a[href="/projects"]')).toBeNull()
  })

  it('清单请求失败或双端无包时，真实 /download 页面所有平台展示禁用态「即将上线」，无安装包死链也不跳 /projects', async () => {
    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => null })),
    )

    const { default: DownloadPage } = await import('@/app/(frontend)/download/page')
    await act(async () => {
      root.render(<DownloadPage />)
    })
    await flush()

    expect(container.querySelector('a[href="/projects"]')).toBeNull()
    expect(container.querySelector('a[href*="/downloads/desktop/"]')).toBeNull()
    const platforms = container.querySelector('#platforms')
    expect(platforms?.querySelectorAll('button[disabled]').length).toBe(3)
    expect(platforms?.textContent).toContain('即将上线')
  })
})
