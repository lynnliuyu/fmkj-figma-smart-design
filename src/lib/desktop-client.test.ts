import { describe, expect, it } from 'vitest'

import { desktopClientVersion, isDesktopClient } from './desktop-client'

describe('isDesktopClient', () => {
  it('识别客户端在 UA 末尾追加的标准三段版本号标记', () => {
    expect(
      isDesktopClient(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 FanmengSpaceDesktop/1.5.1',
      ),
    ).toBe(true)
    expect(isDesktopClient('FanmengSpaceDesktop/1.5.1')).toBe(true)
    expect(isDesktopClient('Electron/35.0.0 FanmengSpaceDesktop/2.10.3')).toBe(true)
  })

  it('精确提取三段版本号', () => {
    expect(
      desktopClientVersion(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 FanmengSpaceDesktop/1.5.1',
      ),
    ).toBe('1.5.1')
    expect(desktopClientVersion('FanmengSpaceDesktop/2.10.3')).toBe('2.10.3')
  })

  it('普通浏览器与非字符串 UA 判为否', () => {
    for (const ua of [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 MicroMessenger/8.0',
      'curl/8.7.1',
      '',
      null,
      undefined,
    ]) {
      expect(isDesktopClient(ua)).toBe(false)
      expect(desktopClientVersion(ua)).toBeNull()
    }
  })

  it('畸形、大小写错误、非末尾或拼凑标记全部拒绝', () => {
    for (const ua of [
      'fanmengspacedesktop/1.5.1',
      ' FanmengSpaceDesktop/1.5.1',
      'Mozilla/5.0   FanmengSpaceDesktop/1.5.1',
      'FanmengSpaceDesktop/1.5.1 Evil',
      'Mozilla/5.0 (Macintosh) FanmengSpaceDesktop/1.4.2 Safari/537.36',
      'FanmengSpaceDesktop/999.999',
      'FanmengSpaceDesktop/0',
      'FanmengSpaceDesktop/1.4',
      'FanmengSpaceDesktop/1.4.2-beta',
      'FanmengSpaceDesktop/1.5.1.0',
      'FanmengSpaceDesktop/',
      'FanmengSpaceDesktop',
      'FanmengSpaceDesktop/abc',
      'Mozilla/5.0 (X11) xFanmengSpaceDesktop/1.5.1',
      'FanmengSpaceDesktop/1.5.1x',
      'FanmengSpaceDesktop-1.5.1',
    ]) {
      expect(isDesktopClient(ua)).toBe(false)
      expect(desktopClientVersion(ua)).toBeNull()
    }
  })
})
