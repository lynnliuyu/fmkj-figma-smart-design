// 无边框窗口壳配置测试（#296 / LYN-57 + #303 Linear 双主题）：不启动 Electron，纯函数断言。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {
  TITLE_BAR_HEIGHT,
  WINDOW_BACKGROUNDS,
  chromeOptionsFor,
  normalizeTheme,
  resolveInitialTheme,
  shouldUseNativeTitleBarForChildUrl,
  titleBarOverlayFor,
  windowBackgroundFor,
} = require('../src/window-chrome.js')

test('Windows 使用 hidden 标题栏 + OpenUI 覆盖层，并隐藏老式菜单栏', () => {
  const options = chromeOptionsFor('win32')
  assert.equal(options.titleBarStyle, 'hidden')
  assert.equal(options.autoHideMenuBar, true)
  assert.equal(options.titleBarOverlay.height, TITLE_BAR_HEIGHT)
  assert.ok(TITLE_BAR_HEIGHT >= 38 && TITLE_BAR_HEIGHT <= 40, '覆盖层高度应在 38–40px')
  assert.equal(options.titleBarOverlay.color, '#f2f3f6', '默认 OpenUI 浅色外框槽底')
  assert.equal(options.titleBarOverlay.symbolColor, '#14151a', '默认 OpenUI 墨色图标')
})

test('macOS 使用 hiddenInset，红黄绿三点落在顶栏内', () => {
  const options = chromeOptionsFor('darwin')
  assert.equal(options.titleBarStyle, 'hiddenInset')
  assert.deepEqual(options.trafficLightPosition, { x: 14, y: 12 })
  assert.equal(options.titleBarOverlay, undefined, 'macOS 没有覆盖层')
  assert.notEqual(options.autoHideMenuBar, true, 'macOS 保留系统原生菜单栏')
})

test('其它平台只隐藏菜单栏，不介入标题栏', () => {
  const options = chromeOptionsFor('linux')
  assert.equal(options.autoHideMenuBar, true)
  assert.equal(options.titleBarStyle, undefined)
})

test('覆盖层配色与窗口底色跟随 OpenUI 浅色 / 深色双主题', () => {
  const light = titleBarOverlayFor('light')
  const dark = titleBarOverlayFor('dark')
  assert.equal(light.height, TITLE_BAR_HEIGHT)
  assert.equal(dark.height, TITLE_BAR_HEIGHT)
  assert.equal(light.color, '#f2f3f6', 'OpenUI 浅色外框槽底')
  assert.equal(dark.color, '#0a0b0e', 'OpenUI 深色外框槽底')
  assert.equal(dark.symbolColor, '#f4f5f7', 'OpenUI 深色亮字')
  assert.equal(windowBackgroundFor('light'), WINDOW_BACKGROUNDS.light)
  assert.equal(windowBackgroundFor('dark'), WINDOW_BACKGROUNDS.dark)
  assert.equal(WINDOW_BACKGROUNDS.light, '#f2f3f6')
  assert.equal(WINDOW_BACKGROUNDS.dark, '#0a0b0e')
  assert.notEqual(light.color, dark.color, '深色模式不能沿用浅色底')
  assert.notEqual(light.symbolColor, dark.symbolColor)
  // 深色底必须够暗、图标必须够亮，否则右上角窗口按钮会发白 / 刺眼。
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }
  assert.ok(luminance(dark.color) < 0.2, `深色底 ${dark.color} 太亮`)
  assert.ok(luminance(dark.symbolColor) > 0.7, `深色图标 ${dark.symbolColor} 太暗`)
  assert.ok(luminance(light.symbolColor) < 0.1, '浅色图标应为墨色')
})

test('主题取值只接受 light / dark', () => {
  assert.equal(normalizeTheme('dark'), 'dark')
  assert.equal(normalizeTheme('light'), 'light')
  assert.equal(normalizeTheme('system'), null)
  assert.equal(normalizeTheme(''), null)
  assert.equal(normalizeTheme(null), null)
  assert.equal(normalizeTheme({ theme: 'dark' }), null)
  assert.equal(titleBarOverlayFor('javascript:alert(1)'), null)
})

test('冷启动初始主题与 Windows 暗色 titleBarOverlay 持久化一致（消除暗色闪白屏）', () => {
  assert.equal(resolveInitialTheme({ savedTheme: 'dark', savedSource: 'dark', systemShouldUseDarkColors: false }), 'dark')
  assert.equal(resolveInitialTheme({ savedTheme: 'light', savedSource: 'light', systemShouldUseDarkColors: true }), 'light')
  assert.equal(resolveInitialTheme({ savedTheme: 'light', savedSource: 'system', systemShouldUseDarkColors: true }), 'dark')
  assert.equal(resolveInitialTheme({ savedTheme: 'dark', savedSource: 'system', systemShouldUseDarkColors: false }), 'light')

  const darkWin = chromeOptionsFor('win32', 'dark')
  assert.equal(darkWin.titleBarOverlay.color, '#0a0b0e')
  assert.equal(darkWin.titleBarOverlay.symbolColor, '#f4f5f7')
})

test('无专用顶栏子窗（PDF/原图/blob）降级用原生系统标题栏，打印页保持无边框壳', () => {
  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/print/export-file?id=1&name=a.pdf'), true)
  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/api/media/file/floor.png'), true)
  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/media/plan.jpg'), true)
  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/docs/guide.pdf'), true)
  assert.equal(shouldUseNativeTitleBarForChildUrl('blob:https://fmkj.top/uuid-123'), true)

  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/print/quotes/42'), false)
  assert.equal(shouldUseNativeTitleBarForChildUrl('https://fmkj.top/projects/42/point-map'), false)
})
