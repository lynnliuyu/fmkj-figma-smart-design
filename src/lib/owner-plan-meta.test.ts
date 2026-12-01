import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/**
 * #242：业主版「我的方案」卡片
 *  - 有预算时不能把纯人工费写成「预算约」全包价
 *  - community 为空时不能留前导「 · 」
 * 直接执行小程序 utils/format.js（与 need-draft-page.test.ts 同一套 vm 方式）。
 */
function loadFormat() {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(
    readFileSync(new URL('../../miniprogram/utils/format.js', import.meta.url), 'utf8'),
    { module, exports: module.exports },
  )
  return module.exports as { planMetaText: (c: unknown, b: unknown, p: unknown) => string }
}
const meta = (c: unknown, b: unknown, p: unknown) => loadFormat().planMetaText(c, b, p)

describe('我的方案卡片摘要', () => {
  it('有待查价设备时标明只含人工费，不写「预算约」', () => {
    const text = meta('云栖玫瑰园', 3708, 3)
    expect(text).toBe('云栖玫瑰园 · 人工费约 ¥3,708（不含待查价设备）')
    expect(text).not.toContain('预算约')
  })

  it('无待查价设备时保持正常总预算展示', () => {
    const text = meta('云栖玫瑰园', 19208, 0)
    expect(text).toBe('云栖玫瑰园 · 预算约 ¥19,208')
    expect(text).not.toContain('人工费')
  })

  it('community 为空时没有前导分隔符', () => {
    for (const empty of ['', '   ', null, undefined]) {
      const withPending = meta(empty, 3708, 3)
      const withoutPending = meta(empty, 19208, 0)
      expect(withPending.startsWith('·')).toBe(false)
      expect(withPending.startsWith(' ')).toBe(false)
      expect(withoutPending.startsWith('·')).toBe(false)
      expect(withPending).toBe('人工费约 ¥3,708（不含待查价设备）')
      expect(withoutPending).toBe('预算约 ¥19,208')
    }
  })

  it('没有预算时只显示小区，不出现空的分隔符', () => {
    expect(meta('云栖玫瑰园', null, 0)).toBe('云栖玫瑰园')
    expect(meta('云栖玫瑰园', '', 3)).toBe('云栖玫瑰园')
    expect(meta('', null, 0)).toBe('')
  })

  it('模板不再自己拼 community 与预算', () => {
    const wxml = readFileSync(
      new URL('../../miniprogram/pages/plans/index.wxml', import.meta.url),
      'utf8',
    )
    expect(wxml).not.toContain("{{project.community || ''}}")
    expect(wxml).not.toContain("' · 预算约 '")
    expect(wxml).toContain('{{metaText}}')
  })
})
