import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * #237：`.fab` 的 bottom + height 必须落在 `.page-pad-bottom` 的留白里，
 * 否则滚到底时悬浮按钮会压住最后一行。这里直接读真实 WXSS，把预算当断言。
 * 实测事故值：bottom 140 + height 96 = 236rpx，而留白只有 180rpx，差 56rpx。
 */
const wxss = readFileSync(new URL('../../../miniprogram/app.wxss', import.meta.url), 'utf8')

// 同时接受 `96rpx` 与 `calc(140rpx + env(safe-area-inset-bottom))` 两种写法
const rpxOf = (selector: string, prop: string) => {
  const block = wxss.match(new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`))
  if (!block) throw new Error(`找不到 ${selector}`)
  const value = block[1]!.match(new RegExp(`${prop}\\s*:\\s*(?:calc\\(\\s*)?(\\d+)rpx`))
  if (!value) throw new Error(`${selector} 的 ${prop} 不是 rpx 数值`)
  return Number(value[1])
}

describe('悬浮按钮与底部留白的预算', () => {
  it('留白不小于 fab 的 bottom + height（#237 事故值 180 vs 236）', () => {
    const pad = rpxOf('.page-pad-bottom', 'padding-bottom')
    const bottom = rpxOf('.fab', 'bottom')
    const height = rpxOf('.fab', 'height')
    expect(pad).toBeGreaterThanOrEqual(bottom + height)
    expect(pad).toBeGreaterThanOrEqual(236)
  })

  it('留出安全余量，换行变高也不会立刻压住', () => {
    const pad = rpxOf('.page-pad-bottom', 'padding-bottom')
    const needed = rpxOf('.fab', 'bottom') + rpxOf('.fab', 'height')
    expect(pad - needed).toBeGreaterThanOrEqual(20)
  })

  it('fab 仍在安全区之上，不被 tabBar 覆盖', () => {
    expect(rpxOf('.fab', 'bottom')).toBeGreaterThanOrEqual(100)
  })
})
