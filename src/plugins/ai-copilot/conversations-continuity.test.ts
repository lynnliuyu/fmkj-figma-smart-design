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
