import { describe, expect, it } from 'vitest'

import { desktopPlatformOf, readDesktopBridge } from './desktop-bridge'

const noop = () => Promise.resolve()

function fullBridge(overrides: Record<string, unknown> = {}) {
  return {
    isDesktop: true,
    version: '1.3.0',
    platform: 'win32',
    checkForUpdates: noop,
    openSettings: noop,
    openExternal: noop,
    retry: noop,
    setTheme: noop,
    newWindow: noop,
    clearCache: noop,
    showAbout: noop,
    openInBrowser: noop,
    copyLink: noop,
    ...overrides,
  }
}

describe('desktopPlatformOf', () => {
  it('只识别需要安全边距的三个平台', () => {
    expect(desktopPlatformOf('win32')).toBe('win32')
    expect(desktopPlatformOf('darwin')).toBe('darwin')
    expect(desktopPlatformOf('linux')).toBe('linux')
  })

  it('其它值返回 null', () => {
    expect(desktopPlatformOf('freebsd')).toBeNull()
    expect(desktopPlatformOf('')).toBeNull()
    expect(desktopPlatformOf(null)).toBeNull()
    expect(desktopPlatformOf({ platform: 'win32' })).toBeNull()
  })
})

describe('readDesktopBridge', () => {
  it('完整桥通过校验并按存在性透出 #528 可选原生能力', () => {
    const bridge = readDesktopBridge(
      fullBridge({
        copyDeepLink: noop,
        navigate: noop,
        onNavigate: () => noop,
        onGoBack: () => noop,
        printToPdf: noop,
        saveBatchDirectory: noop,
      }),
    )
    expect(bridge?.platform).toBe('win32')
    expect(bridge?.version).toBe('1.3.0')
    expect(typeof bridge?.setTheme).toBe('function')
    expect(typeof bridge?.copyDeepLink).toBe('function')
    expect(typeof bridge?.navigate).toBe('function')
    expect(typeof bridge?.onNavigate).toBe('function')
    expect(typeof bridge?.onGoBack).toBe('function')
    expect(typeof bridge?.printToPdf).toBe('function')
    expect(typeof bridge?.saveBatchDirectory).toBe('function')
  })

  it('缺版本号时给空串，不影响菜单渲染', () => {
    expect(readDesktopBridge(fullBridge({ version: undefined }))?.version).toBe('')
  })

  it('浏览器 / 伪造对象一律拒绝', () => {
    expect(readDesktopBridge(undefined)).toBeNull()
    expect(readDesktopBridge(null)).toBeNull()
    expect(readDesktopBridge('desktop')).toBeNull()
    expect(readDesktopBridge({})).toBeNull()
    expect(readDesktopBridge({ isDesktop: false })).toBeNull()
    expect(readDesktopBridge(fullBridge({ isDesktop: 'true' }))).toBeNull()
    expect(readDesktopBridge(fullBridge({ platform: 'browser' }))).toBeNull()
  })

  it('缺少任一约定方法就不认这座桥（旧版客户端降级为普通网页）', () => {
    for (const method of [
      'checkForUpdates',
      'openSettings',
      'setTheme',
      'newWindow',
      'clearCache',
      'showAbout',
      'openInBrowser',
      'copyLink',
    ]) {
      expect(readDesktopBridge(fullBridge({ [method]: undefined }))).toBeNull()
    }
  })
})
