// Windows / Linux 快捷键映射测试（#296 / LYN-57）：旧菜单 accelerator 的替代实现。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { isCanvasZoomRoute, matchShortcut } = require('../src/shortcuts.js')

const key = (value, extra = {}) => ({ type: 'keyDown', key: value, ...extra })

test('重新加载：Ctrl+R / Ctrl+Shift+R / F5', () => {
  assert.equal(matchShortcut(key('r', { control: true }), 'win32'), 'reload')
  assert.equal(matchShortcut(key('R', { control: true, shift: true }), 'win32'), 'forceReload')
  assert.equal(matchShortcut(key('F5')), 'reload')
  assert.equal(matchShortcut(key('F5', { shift: true })), 'forceReload')
})

test('导航：Ctrl+1..7 补齐 /ai 与 /smart-home', () => {
  assert.equal(matchShortcut(key('1', { control: true }), 'win32'), 'navigate:/projects')
  assert.equal(matchShortcut(key('2', { control: true }), 'win32'), 'navigate:/products')
  assert.equal(matchShortcut(key('3', { control: true }), 'win32'), 'navigate:/capabilities')
  assert.equal(matchShortcut(key('4', { control: true }), 'win32'), 'navigate:/membership')
  assert.equal(matchShortcut(key('5', { control: true }), 'win32'), 'navigate:/settings')
  assert.equal(matchShortcut(key('6', { control: true }), 'win32'), 'navigate:/ai')
  assert.equal(matchShortcut(key('7', { control: true }), 'win32'), 'navigate:/smart-home')
  assert.equal(matchShortcut(key('9', { control: true }), 'win32'), null)
})

test('常用动作：设置 / 打印 / 新建窗口 / 整窗缩放 / 开发者工具 / 复制深链与分享链接', () => {
  assert.equal(matchShortcut(key(',', { control: true }), 'win32'), 'openSettings')
  assert.equal(matchShortcut(key('p', { control: true }), 'win32'), 'print')
  assert.equal(matchShortcut(key('n', { control: true }), 'win32'), 'newWindow')
  assert.equal(matchShortcut(key('=', { control: true }), 'win32', { url: 'https://fmkj.top/projects' }), 'zoomIn')
  assert.equal(matchShortcut(key('-', { control: true }), 'win32', { url: 'https://fmkj.top/projects' }), 'zoomOut')
  assert.equal(matchShortcut(key('0', { control: true }), 'win32', { url: 'https://fmkj.top/projects' }), 'zoomReset')
  assert.equal(matchShortcut(key('+', { control: true, shift: true }), 'win32'), 'zoomIn')
  assert.equal(matchShortcut(key('_', { control: true, shift: true }), 'win32'), 'zoomOut')
  assert.equal(matchShortcut(key(')', { control: true, shift: true }), 'win32'), 'zoomReset')
  assert.equal(matchShortcut(key('I', { control: true, shift: true }), 'win32'), 'toggleDevTools')
  assert.equal(matchShortcut(key('F12')), 'toggleDevTools')
  assert.equal(matchShortcut(key('O', { control: true, shift: true }), 'win32'), 'copyDeepLink')
  assert.equal(matchShortcut(key('C', { control: true, shift: true }), 'win32'), 'copyLink')
})

test('画布路由 /point-map 与 /twin-3d 放行 Ctrl+0/=/−，整窗缩放改走 Ctrl+Shift+0/=/−', () => {
  assert.equal(isCanvasZoomRoute('https://fmkj.top/projects/p1/point-map'), true)
  assert.equal(isCanvasZoomRoute('https://fmkj.top/projects/p1/twin-3d?tab=view'), true)
  assert.equal(isCanvasZoomRoute('https://fmkj.top/projects/p1/quotes'), false)

  for (const url of ['https://fmkj.top/projects/p1/point-map', 'https://fmkj.top/projects/p1/twin-3d']) {
    assert.equal(matchShortcut(key('=', { control: true }), 'win32', { url }), null)
    assert.equal(matchShortcut(key('-', { control: true }), 'win32', { url }), null)
    assert.equal(matchShortcut(key('0', { control: true }), 'win32', { url }), null)

    assert.equal(matchShortcut(key('+', { control: true, shift: true, code: 'Equal' }), 'win32', { url }), 'zoomIn')
    assert.equal(matchShortcut(key('_', { control: true, shift: true, code: 'Minus' }), 'win32', { url }), 'zoomOut')
    assert.equal(matchShortcut(key(')', { control: true, shift: true, code: 'Digit0' }), 'win32', { url }), 'zoomReset')
  }
})

test('后退 / 前进：Alt+方向键（macOS 交给原生菜单）', () => {
  assert.equal(matchShortcut(key('ArrowLeft', { alt: true }), 'win32'), 'back')
  assert.equal(matchShortcut(key('ArrowRight', { alt: true }), 'win32'), 'forward')
  assert.equal(matchShortcut(key('ArrowLeft', { alt: true }), 'darwin'), null)
})

test('不吞输入：无修饰键的普通字母、keyUp、自动重复都返回 null', () => {
  assert.equal(matchShortcut(key('r'), 'win32'), null)
  assert.equal(matchShortcut(key('1'), 'win32'), null)
  assert.equal(matchShortcut({ type: 'keyUp', key: 'r', control: true }, 'win32'), null)
  assert.equal(matchShortcut(key('r', { control: true, isAutoRepeat: true }), 'win32'), null)
  assert.equal(matchShortcut(null, 'win32'), null)
})
