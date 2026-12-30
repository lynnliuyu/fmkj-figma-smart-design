import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { stripPreToolEnglishLead, systemPrompt } from './server'

describe('AI 助手纯中文 B2C 业主口径与 pre-tool 英文兜底 (#848)', () => {
  it('systemPrompt 全面切换 B2C 业主自用视角，不含设计师/安装团队/合同/归档表述', () => {
    const prompt = systemPrompt(null, [], [], undefined, [], {
      userName: '林女士',
      credits: 30,
      pageLabel: '我的方案',
    })
    expect(prompt).toContain('业主本人')
    expect(prompt).toContain('户型上传 → 2D 点位规划 → 预算选型 → 3D 空间预览 → 我的智能家方案')
    expect(prompt).toContain('100% 使用简体中文')
    expect(prompt).not.toMatch(/方案设计师|安装团队|合同|归档|集成商|谈单/)
  })

  it('stripPreToolEnglishLead 丢弃调用工具前的纯英文过渡旁白，保留中文与非工具回复', () => {
    expect(
      stripPreToolEnglishLead("I'll start by creating the project and adding your floor plan.", {
        hasToolCalls: true,
      }),
    ).toBe('')
    expect(
      stripPreToolEnglishLead('Let me inspect your rooms first.', { hasToolCalls: true }),
    ).toBe('')
    expect(
      stripPreToolEnglishLead('好的，我先帮你创建方案并导入户型图。', { hasToolCalls: true }),
    ).toBe('好的，我先帮你创建方案并导入户型图。')
    expect(stripPreToolEnglishLead('Hello, here is your summary.', { hasToolCalls: false })).toBe(
      'Hello, here is your summary.',
    )
    expect(stripPreToolEnglishLead('好的<｜DSML｜function_calls>foo', { hasToolCalls: true })).toBe(
      '好的',
    )
    expect(
      stripPreToolEnglishLead("I'll check it now.<｜DSML｜function_calls>bar", {
        hasToolCalls: true,
      }),
    ).toBe('')
  })
})
