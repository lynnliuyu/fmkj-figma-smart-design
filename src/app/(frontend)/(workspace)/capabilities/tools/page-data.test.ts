import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { STYLE_TEMPLATES } from '@/lib/style-templates'
import { FEATURED_TOOL_IDS, filterFeaturedTools, TOOL_CARD_META } from './page-data'

type FakeTool = { id: string; name: string }

const allTools: FakeTool[] = [
  { id: 'ai-chat', name: 'AI 对话' },
  { id: 'ai-image', name: 'AI 生图' },
  { id: 'business-card', name: '名片' },
  { id: 'floor-plan-style', name: '户型图风格化' },
  { id: 'wiring-planner', name: '水电布线图' },
  { id: 'proposal-templates', name: '方案模板库' },
]

describe('filterFeaturedTools 白名单过滤 (#845 选项 A)', () => {
  it('下线名片与水电布线图后仅保留 floor-plan-style', () => {
    const result = filterFeaturedTools(allTools)
    expect(result.map((t) => t.id)).toEqual(['floor-plan-style'])
    expect(FEATURED_TOOL_IDS).toEqual(['floor-plan-style'])
  })

  it('空输入返回空数组，不炸', () => {
    expect(filterFeaturedTools([])).toEqual([])
  })
})

describe('保留工具封面与元数据约束', () => {
  it('户型图风格化封面真实存在且数量与常量一致', () => {
    const meta = TOOL_CARD_META['floor-plan-style']
    const file = join(process.cwd(), 'public', meta.cover.replace(/^\//, ''))
    expect(existsSync(file)).toBe(true)
    expect(meta.coverAlt).toContain('点位')
    const matched = meta.chip.match(/\d+/)
    expect(matched).not.toBeNull()
    expect(Number(matched![0])).toBe(STYLE_TEMPLATES.length)
  })
})
