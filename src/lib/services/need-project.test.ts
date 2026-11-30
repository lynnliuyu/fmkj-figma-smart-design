import { describe, expect, it, vi } from 'vitest'

import { stripLegacySummary, syncNeedProject } from './need-project'
import type { NeedBuildResult } from './need-service'

const PREFIX = '【来自业主需求单 · 待销售接管】'
const END = '—— 需求摘要结束 ——'

const built = (total: number) =>
  ({
    structured: { house: { bedrooms: 3 } },
    pricing: { totals: { total } },
  }) as unknown as NeedBuildResult

/** Minimal Payload double that records every write. */
function payload(existing: { id: string; notes: string } | null) {
  return {
    findByID: vi.fn(async () => existing),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'new-project',
      ...data,
    })),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
  }
}

const updateData = (p: ReturnType<typeof payload>) =>
  (p.update.mock.calls[0]![0] as { data: Record<string, unknown> }).data

describe('需求单提交后的项目同步', () => {
  it('首次提交创建项目，摘要进独立字段而不是备注', async () => {
    const p = payload(null)
    const id = await syncNeedProject(p as never, { project: null, phone: null }, built(100), 'A')
    expect(id).toBe('new-project')
    const data = (p.create.mock.calls[0]![0] as { data: Record<string, unknown> }).data
    expect(data).toMatchObject({ budget: 100, needSummary: 'A' })
    expect(data).not.toHaveProperty('notes')
    expect(p.update).not.toHaveBeenCalled()
  })

  it('再次提交更新同一项目，不新建', async () => {
    const p = payload({ id: 'project-1', notes: '' })
    const id = await syncNeedProject(
      p as never,
      { project: 'project-1', phone: null },
      built(100),
      'A',
    )
    expect(id).toBe('project-1')
    expect(p.create).not.toHaveBeenCalled()
    expect(updateData(p)).toMatchObject({ budget: 100, needSummary: 'A' })
  })

  it('销售备注写满 2000 字时，摘要与预算照常更新，备注一个字都不动（#233）', async () => {
    const notes = '客'.repeat(2000)
    const p = payload({ id: 'project-1', notes })
    await syncNeedProject(p as never, { project: 'project-1', phone: null }, built(3708), 'NEW')
    const data = updateData(p)
    expect(data.needSummary).toBe('NEW')
    expect(data.budget).toBe(3708)
    expect(data).not.toHaveProperty('notes')
    expect(notes).toHaveLength(2000)
  })

  it('老项目首次重提时剥离历史摘要块，销售自己写的内容原样保留', async () => {
    const p = payload({
      id: 'project-1',
      notes: `${PREFIX}\n\nOLD\n${END}\n\n销售：客户下周三上门`,
    })
    await syncNeedProject(
      p as never,
      { project: 'project-1', phone: null },
      built(200),
      `${PREFIX}\n\nNEW`,
    )
    expect(updateData(p)).toMatchObject({ needSummary: `${PREFIX}\n\nNEW` })
    expect(updateData(p).notes).toBe('销售：客户下周三上门')
  })

  it('销售已改写备注开头时不删任何内容，只写新摘要', async () => {
    const p = payload({ id: 'project-1', notes: '销售手写：已建报价 QT-1' })
    await syncNeedProject(p as never, { project: 'project-1', phone: null }, built(300), 'NEW')
    expect(updateData(p)).toMatchObject({ needSummary: 'NEW' })
    expect(updateData(p)).not.toHaveProperty('notes')
  })

  it('项目已被删除时重建一个并回写需求单关联', async () => {
    const p = payload(null)
    const id = await syncNeedProject(p as never, { project: 'gone', phone: null }, built(50), 'NEW')
    expect(id).toBe('new-project')
    expect(p.update).not.toHaveBeenCalled()
  })
})

describe('stripLegacySummary', () => {
  it('只剥离旧摘要块，保留销售文字', () => {
    expect(stripLegacySummary(`${PREFIX}\n\nOLD\n${END}\n\n销售备注`)).toBe('销售备注')
    expect(stripLegacySummary(`${PREFIX}\n\nOLD\n${END}`)).toBe('')
  })

  it('没有旧摘要块时原样返回，绝不误删销售备注', () => {
    const plain = '销售手写：客户要双控'
    expect(stripLegacySummary(plain)).toBe(plain)
    expect(stripLegacySummary(`${PREFIX} 但没有结束标记`)).toBe(`${PREFIX} 但没有结束标记`)
    expect(stripLegacySummary('')).toBe('')
  })
})
