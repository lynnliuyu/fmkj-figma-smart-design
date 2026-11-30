import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/**
 * #228：设备缺参考价时，清单页不能把「设备费 ¥0」摆出来，也不能把纯人工费叫「合计」。
 * 直接执行小程序 utils/format.js（与 need-draft-page.test.ts 同一套 vm 方式），
 * 断言的是业主真正看到的文案，不是计价公式。
 */
function loadFormat() {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(
    readFileSync(new URL('../../miniprogram/utils/format.js', import.meta.url), 'utf8'),
    { module, exports: module.exports },
  )
  return module.exports as { feeView: (pricing?: unknown) => Record<string, any> }
}

const page = (pricing: unknown) => loadFormat().feeView(pricing)

describe('need result fee display', () => {
  it('缺设备价时不显示 ¥0，并把合计标成人工费', () => {
    const view = page({
      totals: { equipment: 0, install: 3708, total: 3708 },
      pendingPrice: [
        { deviceType: 'gateway' },
        { deviceType: 'switch-2' },
        { deviceType: 'curtain-track' },
      ],
    })
    expect(view.equipmentText).toBe('待报价（3 类设备需现场核价）')
    expect(view.equipmentText).not.toContain('¥')
    expect(view.notice).toBe('以上为安装调试费，设备费需现场核价后补齐。')
    expect(view.totalLabel).toBe('人工费合计')
    expect(view.totalLabel).not.toBe('合计')
    expect(view.totalText).toBe('¥3,708')
    expect(view.hasPending).toBe(true)
  })

  it('部分设备有价时，合计明确不含待查价设备', () => {
    const view = page({
      totals: { equipment: 1200, install: 800, total: 2000 },
      pendingPrice: [{ deviceType: 'curtain-track' }],
    })
    expect(view.equipmentText).toBe('¥1,200（另有 1 类待报价）')
    expect(view.totalLabel).toBe('合计（不含待查价设备）')
    expect(view.totalText).toBe('¥2,000')
    expect(view.notice).toBe('合计不含待查价设备，补齐参考价后自动更新。')
  })

  it('三类设备补齐参考价后，合计自动恢复为真实全包价', () => {
    const view = page({
      totals: { equipment: 102370, install: 3708, total: 106078 },
      pendingPrice: [],
    })
    expect(view.hasPending).toBe(false)
    expect(view.equipmentText).toBe('¥102,370')
    expect(view.totalLabel).toBe('合计')
    expect(view.totalText).toBe('¥106,078')
    expect(view.notice).toBe('')
  })

  it('缺字段时按「无缺价」渲染，不抛错（老快照兼容）', () => {
    expect(page(undefined)).toMatchObject({ hasPending: false, totalLabel: '合计', notice: '' })
    expect(page({ totals: {} })).toMatchObject({ equipmentText: '¥0', totalLabel: '合计' })
  })

  it('清单页模板不再直接输出 pricing.totals，改用 fee 视图', () => {
    const wxml = readFileSync(
      new URL('../../miniprogram/pages/need-result/index.wxml', import.meta.url),
      'utf8',
    )
    expect(wxml).not.toContain('¥{{pricing.totals.equipment}}')
    expect(wxml).not.toContain('¥{{pricing.totals.total}}')
    expect(wxml).toContain('{{fee.equipmentText}}')
    expect(wxml).toContain('{{fee.totalLabel}}')
    expect(wxml).toContain('{{fee.totalText}}')
  })
})
