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

import {
  extractProjectIdFromToolCalls,
  getConversationDetail,
  listConversations,
} from './conversations'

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

it('Issue #839: project_id 为 NULL 的历史会话（如 81026911）从 toolCalls[].href 兜底关联且过滤无权项目', async () => {
  expect(
    extractProjectIdFromToolCalls([
      { pluginId: 'core', href: '/projects/new' },
      { pluginId: 'core', href: '/projects/3bb7b233-78db-4e25-adfe-42fdb64f8e31/point-map' },
    ]),
  ).toBe('3bb7b233-78db-4e25-adfe-42fdb64f8e31')
  expect(extractProjectIdFromToolCalls([{ href: '/projects/new' }])).toBeNull()
  expect(extractProjectIdFromToolCalls(null)).toBeNull()

  const PROJ_ID = '3bb7b233-78db-4e25-adfe-42fdb64f8e31'
  payloadMocks.find.mockImplementation(async (args: { collection: string }) => {
    if (args.collection === 'ai-conversations') {
      return {
        docs: [
          {
            id: '81026911-dbd0-4737-8af8-54b539e04656',
            title: 'A户型94㎡ 建项目对话',
            updatedAt: '2026-12-30T06:42:59Z',
            project: null,
          },
          {
            id: 'conv-forbidden',
            title: '已删项目对话',
            updatedAt: '2026-12-30T05:00:00Z',
            project: null,
          },
        ],
      }
    }
    if (args.collection === 'ai-messages') {
      return {
        docs: [
          {
            conversation: '81026911-dbd0-4737-8af8-54b539e04656',
            toolCalls: [{ pluginId: 'core', href: `/projects/${PROJ_ID}/point-map` }],
          },
          {
            conversation: 'conv-forbidden',
            toolCalls: [{ pluginId: 'core', href: '/projects/deleted-proj-id' }],
          },
        ],
      }
    }
    if (args.collection === 'projects') {
      return { docs: [{ id: PROJ_ID, name: 'A户型 94㎡ 三室两厅 全屋智能方案' }] }
    }
    return { docs: [] }
  })

  const list = await listConversations({ id: 'u1' } as never)
  expect(list).toEqual([
    {
      id: '81026911-dbd0-4737-8af8-54b539e04656',
      title: 'A户型94㎡ 建项目对话',
      updatedAt: '2026-12-30T06:42:59Z',
      projectId: PROJ_ID,
      projectName: 'A户型 94㎡ 三室两厅 全屋智能方案',
    },
    {
      id: 'conv-forbidden',
      title: '已删项目对话',
      updatedAt: '2026-12-30T05:00:00Z',
      projectId: null,
      projectName: null,
    },
  ])

  // getConversationDetail 同步兜底
  payloadMocks.findByID.mockImplementation(async (args: { collection: string; id: string }) => {
    if (args.collection === 'ai-conversations') return { id: args.id, project: null }
    if (args.collection === 'projects' && args.id === PROJ_ID) {
      return { id: PROJ_ID, name: 'A户型 94㎡ 三室两厅 全屋智能方案' }
    }
    return null
  })
  payloadMocks.find.mockResolvedValueOnce({
    docs: [
      {
        id: 'm1',
        role: 'assistant',
        content: null,
        toolCalls: [{ pluginId: 'core', href: `/projects/${PROJ_ID}` }],
        createdAt: '2026-12-30T06:42:59Z',
      },
    ],
  })
  const detail = await getConversationDetail(
    { id: 'u1' } as never,
    '81026911-dbd0-4737-8af8-54b539e04656',
  )
  expect(detail?.projectId).toBe(PROJ_ID)
  expect(detail?.messages[0]?.content).toBe('')
})

it('Issue #842: 异常推断 href 查询失败不影响直接关联项目名，且 detail 仅查 assistant 并去重', async () => {
  const DIRECT_PROJ = '11111111-1111-4111-8111-111111111111'
  payloadMocks.find.mockImplementation(
    async (args: { collection: string; where?: { id?: { in?: string[] } } }) => {
      if (args.collection === 'ai-conversations') {
        return {
          docs: [
            { id: 'c-direct', title: '正常项目会话', updatedAt: 't1', project: DIRECT_PROJ },
            { id: 'c-orphan', title: '畸形引用会话', updatedAt: 't2', project: null },
          ],
        }
      }
      if (args.collection === 'ai-messages') {
        return {
          docs: [{ conversation: 'c-orphan', toolCalls: [{ href: '/projects/not-a-valid-uuid' }] }],
        }
      }
      if (args.collection === 'projects') {
        const ids = args.where?.id?.in ?? []
        if (ids.includes('not-a-valid-uuid')) {
          throw new Error('invalid input syntax for type uuid')
        }
        return { docs: [{ id: DIRECT_PROJ, name: '直接关联项目名' }] }
      }
      return { docs: [] }
    },
  )

  const list = await listConversations({ id: 'u1' } as never)
  expect(list[0]).toMatchObject({
    id: 'c-direct',
    projectId: DIRECT_PROJ,
    projectName: '直接关联项目名',
  })
  expect(list[1]).toMatchObject({
    id: 'c-orphan',
    projectId: null,
    projectName: null,
  })

  payloadMocks.findByID.mockImplementation(async (args: { collection: string; id: string }) => {
    if (args.collection === 'ai-conversations') return { id: args.id, project: null }
    return null
  })
  payloadMocks.find.mockResolvedValueOnce({
    docs: [
      {
        id: 'm1',
        role: 'assistant',
        content: 'a1',
        toolCalls: [{ href: '/projects/missing-proj' }],
        createdAt: 't1',
      },
      {
        id: 'm2',
        role: 'assistant',
        content: 'a2',
        toolCalls: [{ href: '/projects/missing-proj' }],
        createdAt: 't2',
      },
      {
        id: 'm3',
        role: 'user',
        content: 'u3',
        toolCalls: [{ href: '/projects/user-role-ignored' }],
        createdAt: 't3',
      },
    ],
  })
  const detail = await getConversationDetail({ id: 'u1' } as never, 'c-orphan')
  expect(detail?.projectId).toBeNull()
  const queriedProjectIds = payloadMocks.findByID.mock.calls
    .filter(([arg]) => (arg as { collection: string }).collection === 'projects')
    .map(([arg]) => (arg as { id: string }).id)
  expect(queriedProjectIds).toEqual(['missing-proj'])
})
