import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { CARD_LAYOUTS } from '@/lib/business-card'
import { STYLE_TEMPLATES } from '@/lib/style-templates'
import { WIRING_ROUTE_MODES } from '@/lib/wiring-planner'
import { FEATURED_TOOL_IDS, filterFeaturedTools, TOOL_CARD_META } from './page-data'

type FakeTool = { id: string; name: string }

const allSix: FakeTool[] = [
  { id: 'ai-chat', name: 'AI 对话' },
  { id: 'ai-image', name: 'AI 生图' },
  { id: 'business-card', name: '名片' },
  { id: 'floor-plan-style', name: '户型图风格化' },
  { id: 'wiring-planner', name: '水电布线图' },
  { id: 'proposal-templates', name: '方案模板库' },
]

describe('filterFeaturedTools 白名单过滤', () => {
  it('喂 6 类工具，只剩白名单里的 3 类，其它全被删掉', () => {
    const result = filterFeaturedTools(allSix)
    expect(result.map((t) => t.id)).toEqual(['business-card', 'floor-plan-style', 'wiring-planner'])
    expect(result).toHaveLength(3)
  })

  it('被删工具（AI 对话 / AI 生图 / 方案模板）无一进入结果', () => {
    const result = filterFeaturedTools(allSix)
    const ids = new Set(result.map((t) => t.id))
    expect(ids.has('ai-chat')).toBe(false)
    expect(ids.has('ai-image')).toBe(false)
    expect(ids.has('proposal-templates')).toBe(false)
  })

  it('顺序始终是白名单顺序 business-card → floor-plan-style → wiring-planner，不随输入顺序变化', () => {
    const shuffled: FakeTool[] = [
      { id: 'wiring-planner', name: '水电布线图' },
      { id: 'floor-plan-style', name: '户型图风格化' },
      { id: 'business-card', name: '名片' },
    ]
    expect(filterFeaturedTools(shuffled).map((t) => t.id)).toEqual([
      'business-card',
      'floor-plan-style',
      'wiring-planner',
    ])
  })

  it('输入里缺白名单 id 时，缺了就跳过，不 favor 假绿', () => {
    expect(filterFeaturedTools([allSix[2]!]).map((t) => t.id)).toEqual(['business-card'])
  })

  it('空输入返回空数组，不炸', () => {
    expect(filterFeaturedTools([])).toEqual([])
  })
})

describe('展示范围静态约束', () => {
  it('本页固定展示 business-card、floor-plan-style 和 wiring-planner 三项（填满 3 列网格）', () => {
    expect(FEATURED_TOOL_IDS).toEqual(['business-card', 'floor-plan-style', 'wiring-planner'])
  })

  it('三张 featured 工具都指向 public 下的真实封面图', () => {
    for (const id of FEATURED_TOOL_IDS) {
      expect(TOOL_CARD_META[id].cover.startsWith('/tool-covers/')).toBe(true)
    }
  })

  it('封面文件在磁盘上真实存在', () => {
    for (const id of FEATURED_TOOL_IDS) {
      const file = join(process.cwd(), 'public', TOOL_CARD_META[id].cover.replace(/^\//, ''))
      expect(existsSync(file)).toBe(true)
    }
  })

  it('封面 alt 非空且用中文描述画面', () => {
    const expectedAltKeyword = {
      'business-card': '名片',
      'floor-plan-style': '点位',
      'wiring-planner': '布线',
    } as const

    for (const id of FEATURED_TOOL_IDS) {
      const { coverAlt } = TOOL_CARD_META[id]
      expect(coverAlt.trim().length).toBeGreaterThan(0)
      expect(coverAlt).toContain(expectedAltKeyword[id])
    }
  })

  it('封面 chip 的数量与对应 lib 常量一致', () => {
    const chipNumber = (chip: string) => {
      const matched = chip.match(/\d+/)
      expect(matched).not.toBeNull()
      return Number(matched![0])
    }

    expect(chipNumber(TOOL_CARD_META['business-card'].chip)).toBe(CARD_LAYOUTS.length)
    expect(chipNumber(TOOL_CARD_META['floor-plan-style'].chip)).toBe(STYLE_TEMPLATES.length)
    expect(chipNumber(TOOL_CARD_META['wiring-planner'].chip)).toBe(WIRING_ROUTE_MODES.length)
  })

  // #295：名片改成「版面 × 色系」两条轴，卡片文案必须说清是版面而不是模板配色
  it('名片卡片说的是版面数量，底部同时标注 dpi 与色系套数', () => {
    const meta = TOOL_CARD_META['business-card']
    expect(meta.chip).toContain('版面')
    expect(meta.chip).not.toContain('模板')
    expect(meta.footer).toMatch(/dpi/)
    expect(meta.footer).toMatch(/色系/)
  })

  it('每张卡的封面标签和底部规格都非空', () => {
    for (const id of FEATURED_TOOL_IDS) {
      expect(TOOL_CARD_META[id].chip.trim().length).toBeGreaterThan(0)
      expect(TOOL_CARD_META[id].footer.trim().length).toBeGreaterThan(0)
    }
  })
})
