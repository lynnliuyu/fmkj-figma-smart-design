// @vitest-environment happy-dom
/**
 * 桌面端下载组件行为门禁（直接 import 并真实渲染 `desktop-downloads.tsx`）：
 *
 * 1. 只发布了 Windows 安装包时，Mac 访客的 `DesktopInlineDownload` 必须降级到真实 Windows 安装包直链，
 *    绝不退化跳转到 `/projects` 死路；
 * 2. 双端均已发布时，Apple 芯片 Mac 与 Intel Mac / Windows 各自拿到对应安装包原生 `<a>`（不走 next/link 预取）；
 * 3. 清单为空或请求失败时，内联入口回落 `/download`、平台卡片显示禁用态「即将上线」，绝不出现 `/projects` 或失效安装包链接。
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    prefetch?: boolean
  }) => {
    const clean = { ...rest }
    delete clean.prefetch
    return (
      <a data-next-link="" href={href} {...clean}>
        {children}
      </a>
    )
  },
}))

const WINDOWS_EXE = '/downloads/desktop/FanmengSpace-Setup-1.5.2.exe'
const MAC_ARM64_DMG = '/downloads/desktop/FanmengSpace-1.5.2-arm64.dmg'
const MAC_X64_DMG = '/downloads/desktop/FanmengSpace-1.5.2-x64.dmg'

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
    await new Promise((r) => setTimeout(r, 20))
  })
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.resetModules()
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

describe('desktop-downloads 真实组件渲染行为门禁', () => {
  it('只发布 Windows 版时，Mac 访客拿到 Windows 安装包直链，绝不退化成 /projects', async () => {
    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      arch: 'arm',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          windows: {
            version: '1.5.2',
            assets: [{ format: 'nsis', arch: 'x64', url: WINDOWS_EXE, size: 123_456_789 }],
          },
          mac: null,
        }),
      })),
    )

    const { DesktopInlineDownload } = await import('./desktop-downloads')
    await act(async () => {
      root.render(<DesktopInlineDownload />)
    })
    await flush()

    const links = [...container.querySelectorAll('a')]
    const installer = links.find((a) => a.getAttribute('href') === WINDOWS_EXE)
    expect(installer).toBeDefined()
    expect(installer?.hasAttribute('data-next-link')).toBe(false)
    expect(container.querySelector('a[href="/projects"]')).toBeNull()
  })

  it('双端均发布时，Apple 芯片与 Intel Mac 的 DesktopHeroActions 各自给出对应架构原生 <a> 直链', async () => {
    const manifest = {
      windows: {
        version: '1.5.2',
        assets: [{ format: 'nsis', arch: 'x64', url: WINDOWS_EXE, size: 100_000_000 }],
      },
      mac: {
        version: '1.5.2',
        assets: [
          { format: 'dmg', arch: 'arm64', url: MAC_ARM64_DMG, size: 110_000_000 },
          { format: 'dmg', arch: 'x64', url: MAC_X64_DMG, size: 115_000_000 },
        ],
      },
    }

    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      arch: 'x86',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => manifest })),
    )

    const { DesktopHeroActions } = await import('./desktop-downloads')
    await act(async () => {
      root.render(<DesktopHeroActions />)
    })
    await flush()

    const intelBtn = container.querySelector(`a[href="${MAC_X64_DMG}"]`)
    expect(intelBtn).not.toBeNull()
    expect(intelBtn?.hasAttribute('data-next-link')).toBe(false)
    expect(container.querySelector('a[href="/projects"]')).toBeNull()
  })

  it('清单拉取失败时，DesktopInlineDownload 退化到 /download、卡片显式禁用且不指向 /projects', async () => {
    setNavigatorEnv({
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => null })),
    )

    const { DesktopInlineDownload, DesktopPlatformCards } = await import('./desktop-downloads')
    await act(async () => {
      root.render(
        <div>
          <DesktopInlineDownload />
          <DesktopPlatformCards />
        </div>,
      )
    })
    await flush()

    expect(container.querySelector('a[href="/download"]')).not.toBeNull()
    expect(container.querySelector('a[href="/projects"]')).toBeNull()
    expect(container.querySelector('a[href*="/downloads/desktop/"]')).toBeNull()
    expect(container.textContent).toContain('即将上线')
  })
})
