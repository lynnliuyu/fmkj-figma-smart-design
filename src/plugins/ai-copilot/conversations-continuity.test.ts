import { beforeEach, expect, it, vi } from 'vitest'

import { refreshContextProject, type ToolContext } from './tools/context'

const payloadMocks = vi.hoisted(() => ({
  find: vi.fn(),
  findByID: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => payloadMocks }))
vi.mock('@/lib/project-docs', () => ({
  loadProjectDocs: vi.fn(async () => null),
}))

import { getConversationDetail, listConversations } from './conversations'

beforeEach(() => {
  vi.clearAllMocks()
})

it('refreshContextProject 在 loadProjectDocs 返回 null 时仍通过 fallback 触发 onProjectChange', async () => {
  const onProjectChange = vi.fn()
  const ctx: ToolContext = {
    user: { id: 'u1' } as ToolContext['user'],
    projectId: null,
    project: null,
    onProjectChange,
  }
  await refreshContextProject(ctx, 'proj-836', {
    id: 'proj-836',
    name: 'A户型 94㎡',
    customerName: null,
    platform: '米家',
    pointCount: 0,
  })
  expect(ctx.projectId).toBe('proj-836')
  expect(onProjectChange).toHaveBeenCalledExactlyOnceWith({
    id: 'proj-836',
    name: 'A户型 94㎡',
    customerName: null,
    platform: '米家',
    pointCount: 0,
  })
})

it('listConversations 与 getConversationDetail 返回关联的 projectId 与 projectName', async () => {
  payloadMocks.find.mockImplementation(async (args: { collection: string }) => {
    if (args.collection === 'ai-conversations') {
      return {
        docs: [
          { id: 'c1', title: '建项目对话', updatedAt: '2026-12-30T06:42:59Z', project: 'proj-836' },
          { id: 'c2', title: '普通对话', updatedAt: '2026-12-30T05:00:00Z', project: null },
        ],
      }
    }
    if (args.collection === 'projects') {
      return {
        docs: [{ id: 'proj-836', name: 'A户型 94㎡ 全屋智能方案' }],
      }
    }
    return {
      docs: [
        {
          id: 'm1',
          role: 'assistant',
          content: 'ok',
          model: 'auto:deepseek',
          cost: 1,
          toolCalls: null,
          createdAt: '2026-12-30T06:42:59Z',
        },
      ],
    }
  })
  payloadMocks.findByID.mockResolvedValue({
    id: 'c1',
    project: { id: 'proj-836' },
  })

  const list = await listConversations({ id: 'u1' } as never)
  expect(list).toEqual([
    {
      id: 'c1',
      title: '建项目对话',
      updatedAt: '2026-12-30T06:42:59Z',
      projectId: 'proj-836',
      projectName: 'A户型 94㎡ 全屋智能方案',
    },
    {
      id: 'c2',
      title: '普通对话',
      updatedAt: '2026-12-30T05:00:00Z',
      projectId: null,
      projectName: null,
    },
  ])

  const detail = await getConversationDetail({ id: 'u1' } as never, 'c1')
  expect(detail?.projectId).toBe('proj-836')
  expect(detail?.messages).toHaveLength(1)
})
