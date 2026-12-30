import { describe, expect, it } from 'vitest'

import { isDeckTheme } from './deck/themes'
import {
  BUILTIN_PROPOSAL_TEMPLATES,
  DEFAULT_PROPOSAL_TEMPLATE,
  resolveProposalTemplate,
  showcasePreset,
} from './templates'

describe('单模板收口与历史兼容 (#861)', () => {
  it('内置模板收口为唯一默认素白极简模板 mono', () => {
    expect(BUILTIN_PROPOSAL_TEMPLATES).toHaveLength(1)
    expect(BUILTIN_PROPOSAL_TEMPLATES[0]?.value).toBe('mono')
    expect(DEFAULT_PROPOSAL_TEMPLATE).toBe('mono')
    expect(isDeckTheme(BUILTIN_PROPOSAL_TEMPLATES[0]?.theme)).toBe(true)
  })

  it.each([
    'mono',
    'qixu',
    'noir',
    'grove',
    'quick',
    'azure',
    'dawn',
    'jade',
    'terra',
    'linen',
    'slate',
    'modern',
    'premium',
  ])('历史模板标识 %s 静默映射回 mono 默认模板（零报错零 404）', (slug) => {
    expect(resolveProposalTemplate(slug)?.value).toBe('mono')
    expect(showcasePreset(slug)).toEqual({ theme: 'mono', framework: 'full' })
  })

  it('construction 在 resolveProposalTemplate 兼容映射到 mono，在 showcasePreset 返回 null 不对业主暴露施工交底', () => {
    expect(resolveProposalTemplate('construction')?.value).toBe('mono')
    expect(showcasePreset('construction')).toBeNull()
  })

  it('非法 / 空 / 不存在的模板标识返回 null，由调用方回退到 DEFAULT_PROPOSAL_TEMPLATE', () => {
    for (const v of [null, undefined, '', '   ', 'not-a-template', 42]) {
      expect(resolveProposalTemplate(v)).toBeNull()
      expect(showcasePreset(v)).toBeNull()
    }
  })

  it('只返回主题与结构，不把模板名/描述带出去（业主可见页面不渲染内部模板信息）', () => {
    const preset = showcasePreset('noir')
    expect(Object.keys(preset ?? {}).sort()).toEqual(['framework', 'theme'])
    const tpl = BUILTIN_PROPOSAL_TEMPLATES[0]!
    const serialized = JSON.stringify(preset)
    expect(serialized).not.toContain(tpl.label)
    expect(serialized).not.toContain(tpl.description)
  })
})
