import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/**
 * #242：业主版「我的方案」卡片
 *  - 预算文案必须和清单页 feeView 同源（budget = totals.total，含已定价设备费）
 *  - community 为空时不能留前导「 · 」
 * 直接执行小程序 utils/format.js（与 need-draft-page.test.ts 同一套 vm 方式）。
 */
function loadFormat() {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(
    readFileSync(new URL('../../miniprogram/utils/format.js', import.meta.url), 'utf8'),
    { module, exports: module.exports },
  )
  return module.exports as {
    planMetaText: (c: unknown, b: unknown, p: unknown, e?: unknown) => string
    feeView: (pricing?: unknown) => Record<string, any>
    feeKind: (equipment: unknown, pendingCount: unknown) => string
  }
}
const fmt = () => loadFormat()
const meta = (c: unknown, b: unknown, p: unknown, e?: unknown) => fmt().planMetaText(c, b, p, e)

describe('我的方案卡片摘要', () => {
  it('全部设备待查价（equipment 0）：只能叫「人工费约」', () => {
    const text = meta('云栖玫瑰园', 3708, 3, 0)
    expect(text).toBe('云栖玫瑰园 · 人工费约 ¥3,708（不含待查价设备）')
    expect(text).not.toContain('预算约')
  })

  it('部分设备有价 + 另有待查价（mixed）：必须叫「合计约」，不能出现「人工费约」', () => {
    // 2026-12-01 独立验收实测：设备费 ¥15,000 + 人工 ¥3,708 = ¥18,708
    const text = meta('云栖玫瑰园', 18708, 1, 15000)
    expect(text).toContain('合计约')
    expect(text).toContain('不含待查价设备')
    expect(text).not.toContain('人工费约')
    expect(text).not.toContain('预算约')
    expect(text).toBe('云栖玫瑰园 · 合计约 ¥18,708（不含待查价设备）')
  })

  it('无待查价设备：保持正常总预算展示', () => {
    const text = meta('云栖玫瑰园', 19208, 0, 15500)
    expect(text).toBe('云栖玫瑰园 · 预算约 ¥19,208')
    expect(text).not.toContain('人工费')
    expect(text).not.toContain('合计约')
  })

  it('community 为空时没有前导分隔符', () => {
    for (const empty of ['', '   ', null, undefined]) {
      for (const text of [
        meta(empty, 3708, 3, 0),
        meta(empty, 18708, 1, 15000),
        meta(empty, 19208, 0, 15500),
      ]) {
        expect(text.startsWith('·')).toBe(false)
        expect(text.startsWith(' ')).toBe(false)
      }
    }
  })

  it('没有预算时只显示小区，不出现空的分隔符', () => {
    expect(meta('云栖玫瑰园', null, 0, 0)).toBe('云栖玫瑰园')
    expect(meta('云栖玫瑰园', '', 3, 0)).toBe('云栖玫瑰园')
    expect(meta('', null, 0, 0)).toBe('')
  })

  it('三种状态的判定与 feeView 完全同源，页面不自相矛盾', () => {
    const cases = [
      {
        equipment: 0,
        install: 3708,
        total: 3708,
        pending: 3,
        expectLabel: '人工费合计',
        expectWord: '人工费约',
      },
      {
        equipment: 15000,
        install: 3708,
        total: 18708,
        pending: 1,
        expectLabel: '合计（不含待查价设备）',
        expectWord: '合计约',
      },
      {
        equipment: 15500,
        install: 3708,
        total: 19208,
        pending: 0,
        expectLabel: '合计',
        expectWord: '预算约',
      },
    ]
    for (const c of cases) {
      const view = fmt().feeView({
        totals: { equipment: c.equipment, install: c.install, total: c.total },
        pendingPrice: Array.from({ length: c.pending }, (_, i) => ({ deviceType: `d${i}` })),
      })
      expect(view.totalLabel).toBe(c.expectLabel)
      expect(fmt().feeKind(c.equipment, c.pending)).toBe(view.kind)
      // 卡片与清单页必须落在同一状态上
      const text = meta('小区', c.total, c.pending, c.equipment)
      expect(text).toContain(c.expectWord)
      expect(text).toContain(view.totalText)
    }
  })

  it('模板不再自己拼 community 与预算', () => {
    const wxml = readFileSync(
      new URL('../../miniprogram/pages/plans/index.wxml', import.meta.url),
      'utf8',
    )
    expect(wxml).not.toContain("{{project.community || ''}}")
    expect(wxml).not.toContain("' · 预算约 '")
    // Issue #791 起 plans 首页升级为 B2C 5 步规划入口，使用装饰后的 metaLine 展示云端方案摘要
    expect(wxml).toContain('{{item.metaLine}}')
  })
})
