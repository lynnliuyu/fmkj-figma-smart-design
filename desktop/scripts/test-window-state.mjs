// 默认首开窗口尺寸计算测试（#333）：验证按屏幕 workArea ~90% 限幅 [1280x820, 1680x1040] 并居中，无 Electron 进程依赖。
import assert from 'node:assert/strict'
import Module from 'node:module'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)

// window-state.js 只在运行时调用 screen / store，这里 stubs 最小 electron 导出验证纯计算函数。
const origLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      screen: {
        getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1055 }, workAreaSize: { width: 1920, height: 1055 } }),
        getAllDisplays: () => [],
      },
      app: { getPath: () => '/tmp' },
    }
  }
  return origLoad.call(this, request, parent, isMain)
}

const { defaultWindowBounds } = require('../src/window-state.js')
Module._load = origLoad

test('2560×1440 大屏取上限 1680×1040 并居中', () => {
  const b = defaultWindowBounds({ x: 0, y: 25, width: 2560, height: 1415 })
  assert.equal(b.width, 1680)
  assert.equal(b.height, 1040)
  assert.equal(b.x, Math.round((2560 - 1680) / 2))
  assert.equal(b.y, 25 + Math.round((1415 - 1040) / 2))
})

test('1920×1055 标准桌面屏取 ~90% 并限制到 1680×950', () => {
  const b = defaultWindowBounds({ x: 0, y: 25, width: 1920, height: 1055 })
  assert.equal(b.width, 1680)
  assert.equal(b.height, Math.round(1055 * 0.9))
})

test('1440×875 笔记本屏宽高不低于 1280×820 下限', () => {
  const b = defaultWindowBounds({ x: 0, y: 25, width: 1440, height: 875 })
  assert.equal(b.width, Math.round(1440 * 0.9))
  assert.equal(b.height, 820)
})

test('极小屏 1100×720 时夹紧至屏幕工作区不溢出', () => {
  const b = defaultWindowBounds({ x: 0, y: 0, width: 1100, height: 720 })
  assert.equal(b.width, 1100)
  assert.equal(b.height, 720)
  assert.equal(b.x, 0)
  assert.equal(b.y, 0)
})
