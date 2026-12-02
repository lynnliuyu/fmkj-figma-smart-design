import { describe, expect, it, vi } from 'vitest'

import { decideNeedSubmit } from './need-submit-decision'
import { stripLegacySummary, syncNeedProject } from './need-project'
import type { NeedBuildResult } from './need-service'

const PREFIX = '【来自业主需求单 · 待销售接管】'
const END = '—— 需求摘要结束 ——'

const built = (total: number, bedrooms = 3, platform?: NeedBuildResult['platform']) =>
  ({
    platform,
    structured: { house: { bedrooms } },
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
    const id = await syncNeedProject(
      p as never,
      { project: null, phone: null },
      built(100, 3, 'Apple Home'),
      'A',
      undefined,
      '13812345678',
      '松风花园',
    )
    expect(id).toBe('new-project')
    const data = (p.create.mock.calls[0]![0] as { data: Record<string, unknown> }).data
    expect(data).toMatchObject({
      budget: 100,
      needSummary: 'A',
      platform: 'Apple Home',
      community: '松风花园',
      customerPhone: '13812345678',
    })
    expect(data).not.toHaveProperty('notes')
    expect(p.update).not.toHaveBeenCalled()
  })

  it('再次提交更新同一项目，不新建', async () => {
    const p = payload({ id: 'project-1', notes: '' })
    const id = await syncNeedProject(
      p as never,
      { project: 'project-1', phone: null },
      built(100, 3, '华为鸿蒙智家'),
      'A',
      undefined,
      '13912345678',
      '青禾花园',
    )
    expect(id).toBe('project-1')
    expect(p.create).not.toHaveBeenCalled()
    expect(updateData(p)).toMatchObject({
      budget: 100,
      needSummary: 'A',
      platform: '华为鸿蒙智家',
      community: '青禾花园',
      customerPhone: '13912345678',
    })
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

describe('converted 需求单的两种请求（#233 回归）', () => {
  it('改答案后重提：revision 匹配 → 真的更新项目（新答案进 needSummary 与预算）', async () => {
    const action = decideNeedSubmit({
      status: 'converted',
      revisionMatches: true,
      projectExists: true,
    })
    expect(action).toBe('submit')

    // 走真实同步函数：4 室、新预算必须落到项目上
    const p = payload({ id: 'project-1', notes: '销售：已约周三' })
    await syncNeedProject(
      p as never,
      { project: 'project-1', phone: null },
      built(5200, 4),
      '【业主需求单】平层 4室2厅',
    )
    const data = updateData(p)
    expect(data.needSummary).toBe('【业主需求单】平层 4室2厅')
    expect(data.budget).toBe(5200)
    expect(data.notes).toBeUndefined() // 销售备注不被动
  })

  it('响应丢失后重试：旧 revision → 幂等返回，不重算也不写项目', () => {
    const action = decideNeedSubmit({
      status: 'converted',
      revisionMatches: false,
      projectExists: true,
    })
    expect(action).toBe('already-submitted')
  })

  it('两者判定必须相反，不能都短路', () => {
    const retry = decideNeedSubmit({
      status: 'converted',
      revisionMatches: false,
      projectExists: true,
    })
    const resubmit = decideNeedSubmit({
      status: 'converted',
      revisionMatches: true,
      projectExists: true,
    })
    expect(retry).toBe('already-submitted')
    expect(resubmit).toBe('submit')
    expect(retry).not.toBe(resubmit)
  })

  it('converted 但项目已被删：回落重建，而不是假装成功', () => {
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: false, projectExists: false }),
    ).toBe('submit')
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: true, projectExists: false }),
    ).toBe('submit')
  })
})
