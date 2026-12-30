// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerMock = { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }
let currentPathname = '/ai'
vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
  useRouter: () => routerMock,
}))

import {
  formatConversationTime,
  readActiveConvId,
  resolveInitialConversationId,
  writeActiveConvId,
} from './ai-conversation-store'
import { AiSidebarDock } from './ai-sidebar-dock'
import { useAiConversations } from './use-ai-conversations'
import {
  mergeSidebarProjects,
  WorkspaceChromeProvider,
  useWorkspaceChrome,
} from '@/components/workspace-chrome'

function SidebarProbe() {
  const { liveProjects } = useWorkspaceChrome()
  return (
    <div data-slot="sidebar-probe">{liveProjects.map((p) => `${p.id}:${p.name}`).join(',')}</div>
  )
}

describe('Issue #836 AI 建项目侧栏即时同步、跨页会话续接与欢迎页最近对话', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    currentPathname = '/ai'
    window.history.replaceState(null, '', '/ai')
    sessionStorage.clear()
    routerMock.push.mockClear()
    routerMock.refresh.mockClear()
    routerMock.replace.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    if (!Element.prototype.scrollTo) {
      Object.defineProperty(Element.prototype, 'scrollTo', { value: () => {}, writable: true })
    }
    if (!globalThis.ResizeObserver) {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      )
    }
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('mergeSidebarProjects 将 AI 新建项目置顶去重、同步计数且优先服务端最新改名（#838）', () => {
    const server = [
      { id: 'p-old', name: '服务端新名称', customerName: null, platform: '米家', pointCount: 12 },
    ]
    const live = [
      { id: 'p-new', name: 'A户型 94㎡', customerName: null, platform: '米家', pointCount: 0 },
      { id: 'p-old', name: '旧项目', customerName: null, platform: '米家', pointCount: 18 },
    ]
    const merged = mergeSidebarProjects(server, 1, live)
    expect(merged.totalCount).toBe(2)
    expect(merged.projects.map((p) => `${p.id}:${p.name}:${p.pointCount}`)).toEqual([
      'p-new:A户型 94㎡:0',
      'p-old:服务端新名称:18',
    ])
  })

  it('resolveInitialConversationId 与 formatConversationTime 按优先级准确解析', () => {
    const list = [
      { id: 'c-other', title: '其他项目', projectId: 'p-other' },
      { id: 'c-proj', title: 'A户型设计', projectId: 'p-a' },
      { id: 'c-free', title: '自由问答', projectId: null },
    ]
    expect(
      resolveInitialConversationId({
        urlConvId: 'c-url',
        storedConvId: 'c-other',
        routeProjectId: 'p-a',
        conversations: list,
      }),
    ).toBe('c-url')
    expect(
      resolveInitialConversationId({
        urlConvId: null,
        storedConvId: 'c-other',
        routeProjectId: 'p-a',
        conversations: list,
      }),
    ).toBe('c-proj')
    expect(
      resolveInitialConversationId({
        urlConvId: null,
        storedConvId: 'c-deleted',
        routeProjectId: null,
        conversations: list,
      }),
    ).toBeNull()
    expect(
      resolveInitialConversationId({
        urlConvId: null,
        storedConvId: 'c-free',
        routeProjectId: 'p-empty',
        conversations: list,
      }),
    ).toBe('c-free')

    const now = Date.parse('2026-12-30T15:00:00+08:00')
    expect(formatConversationTime('2026-12-30T14:59:30+08:00', now)).toBe('刚刚')
    expect(formatConversationTime('2026-12-30T14:40:00+08:00', now)).toBe('20 分钟前')
    expect(formatConversationTime('2026-12-30T09:05:00+08:00', now)).toBe('今天 09:05')
    expect(formatConversationTime('2026-12-29T20:15:00+08:00', now)).toBe('昨天 20:15')
    expect(formatConversationTime('2026-12-25T10:00:00+08:00', now)).toBe('12/25')
  })

  it('建项目跳点位图时同步调用 router.refresh() + router.push() 并实时更新侧栏项目与活跃会话', async () => {
    const ndjson = [
      JSON.stringify({ type: 'meta', conversationId: 'conv-836', modelName: 'Auto · DeepSeek' }),
      JSON.stringify({
        type: 'project',
        project: {
          id: 'proj-836',
          name: 'A户型 94㎡ 全屋智能方案',
          customerName: null,
          platform: '米家',
          pointCount: 0,
        },
      }),
      JSON.stringify({
        type: 'tool',
        pluginId: 'core',
        pluginName: '添加户型图纸',
        summary: '已添加一层平面图',
        href: '/projects/proj-836/point-map',
        hrefLabel: '打开点位图',
      }),
      JSON.stringify({ type: 'delta', text: '已创建项目并添加点位图' }),
      JSON.stringify({
        type: 'done',
        messageId: 'm-836',
        cost: 2,
        balance: 98,
        mutated: true,
        projectId: 'proj-836',
      }),
    ].join('\n')

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/ai/chat') return new Response(`${ndjson}\n`, { status: 200 })
        return Response.json({ conversations: [] })
      }),
    )

    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <SidebarProbe />
          <AiSidebarDock plugins={[]} projects={[]} credits={100} configured userId="u-836" />
        </WorkspaceChromeProvider>,
      )
      await new Promise((r) => setTimeout(r, 15))
    })

    const textarea = container.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        textarea,
        '帮我创建项目并导入户型图',
      )
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const sendBtn = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')!
    await act(async () => {
      sendBtn.click()
      await new Promise((r) => setTimeout(r, 25))
    })

    expect(routerMock.refresh).toHaveBeenCalledTimes(1)
    expect(routerMock.push).toHaveBeenCalledWith('/projects/proj-836/point-map')
    expect(container.querySelector('[data-slot="sidebar-probe"]')?.textContent).toContain(
      'proj-836:A户型 94㎡ 全屋智能方案',
    )
    expect(readActiveConvId(sessionStorage, 'u-836')).toBe('conv-836')
    expect(window.location.search).toBe('?c=conv-836')
  })

  it('切回 /ai 自动续聊；显式点「新对话」后展示「最近对话」直露卡片与清晰下拉标题', async () => {
    const convs = [
      {
        id: 'conv-836',
        title: '上传户型图建项目',
        updatedAt: new Date(Date.now() - 120_000).toISOString(),
        projectId: 'proj-836',
        projectName: 'A户型 94㎡ 全屋智能方案',
      },
      {
        id: 'conv-old',
        title: '咨询报价方案',
        updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
        projectId: null,
        projectName: null,
      },
    ]
    writeActiveConvId(sessionStorage, 'u-836', 'conv-836')

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/ai/conversations') return Response.json({ conversations: convs })
        if (url === '/ai/conversations/conv-836') {
          return Response.json({
            ok: true,
            projectId: 'proj-836',
            messages: [
              {
                id: 'm1',
                role: 'assistant',
                content: '已为您创建「A户型 94㎡ 全屋智能方案」',
                model: 'auto:deepseek',
                cost: 2,
                toolCalls: null,
                createdAt: new Date().toISOString(),
              },
            ],
          })
        }
        return Response.json({})
      }),
    )

    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <AiSidebarDock plugins={[]} projects={[]} credits={100} configured userId="u-836" />
        </WorkspaceChromeProvider>,
      )
      await new Promise((r) => setTimeout(r, 25))
    })

    // 1) 自动恢复上次活跃会话，无需用户再翻菜单
    expect(container.textContent).toContain('已为您创建「A户型 94㎡ 全屋智能方案」')
    expect(window.location.search).toBe('?c=conv-836')

    // 2) 显式点「新对话」清空记忆 → 欢迎页直露「最近对话」卡片 + 顶栏清楚标示「最近对话」
    const newBtn = container.querySelector<HTMLButtonElement>('[aria-label="新对话"]')!
    await act(async () => {
      newBtn.click()
      await new Promise((r) => setTimeout(r, 15))
    })

    expect(readActiveConvId(sessionStorage, 'u-836')).toBeNull()
    expect(window.location.search).toBe('')
    expect(container.querySelector('[data-slot="ai-history-trigger"]')?.textContent).toContain(
      '最近对话',
    )
    const cards = container.querySelectorAll('[data-slot="ai-recent-conversation-item"]')
    expect(cards).toHaveLength(2)
    expect(cards[0]?.textContent).toContain('上传户型图建项目')
    expect(cards[0]?.textContent).toContain('A户型 94㎡ 全屋智能方案')

    // 3) 在项目页打开悬浮 AI，自动带出关联该项目的最近会话
    await act(async () => root.unmount())
    root = createRoot(container)
    currentPathname = '/projects/proj-836/point-map'
    await act(async () => {
      root.render(
        <WorkspaceChromeProvider>
          <AiSidebarDock
            floating
            plugins={[]}
            projects={[]}
            credits={100}
            configured
            userId="u-836"
          />
        </WorkspaceChromeProvider>,
      )
      await new Promise((r) => setTimeout(r, 25))
    })
    expect(container.textContent).toContain('已为您创建「A户型 94㎡ 全屋智能方案」')
  })

  it('Issue #838: openConversation 并发切会话丢弃过期慢响应，且仅在接口确认存在后写 sessionStorage 与 URL', async () => {
    const resolvers = new Map<string, (res: Response) => void>()
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/ai/conversations') {
          return Promise.resolve(Response.json({ conversations: [] }))
        }
        return new Promise<Response>((resolve) => {
          resolvers.set(url, resolve)
        })
      }),
    )

    let latestHook!: ReturnType<typeof useAiConversations>
    function Probe() {
      latestHook = useAiConversations({
        userId: 'u-seq',
        pathname: '/ai',
        floating: false,
        routeProjectId: null,
        availableModels: [],
        streaming: false,
        onSelectProjectId: () => {},
        onClearAttachments: () => {},
        onError: () => {},
      })
      return <div data-slot="seq-probe">{latestHook.messages.map((m) => m.content).join('|')}</div>
    }

    await act(async () => {
      root.render(<Probe />)
      await Promise.resolve()
    })

    // 先点慢会话 A，再快速切到快会话 B：请求未返回前绝不写入 sessionStorage/URL
    let pA!: Promise<void>
    let pB!: Promise<void>
    await act(async () => {
      pA = latestHook.openConversation('conv-a')
      pB = latestHook.openConversation('conv-b')
    })
    expect(readActiveConvId(sessionStorage, 'u-seq')).toBeNull()
    expect(window.location.search).toBe('')

    await act(async () => {
      resolvers.get('/ai/conversations/conv-b')?.(
        Response.json({
          messages: [{ id: 'mb', role: 'assistant', content: '来自B的新消息' }],
        }),
      )
      await pB
    })
    expect(readActiveConvId(sessionStorage, 'u-seq')).toBe('conv-b')
    expect(window.location.search).toBe('?c=conv-b')
    expect(container.querySelector('[data-slot="seq-probe"]')?.textContent).toBe('来自B的新消息')

    // 慢响应 A 晚到：必须被丢弃，不能覆写 B 的消息/持久化键/URL
    await act(async () => {
      resolvers.get('/ai/conversations/conv-a')?.(
        Response.json({
          messages: [{ id: 'ma', role: 'assistant', content: '过期A消息' }],
        }),
      )
      await pA
    })
    expect(readActiveConvId(sessionStorage, 'u-seq')).toBe('conv-b')
    expect(window.location.search).toBe('?c=conv-b')
    expect(container.querySelector('[data-slot="seq-probe"]')?.textContent).toBe('来自B的新消息')

    // r2 回归：慢会话加载期间点「新对话」或收到新会话 meta，必须立即清除 loadingHistory 且旧 fetch 结束不翻回 true
    let pSlow1!: Promise<void>
    await act(async () => {
      pSlow1 = latestHook.openConversation('conv-slow-1')
    })
    expect(latestHook.loadingHistory).toBe(true)
    await act(async () => {
      latestHook.startNew()
    })
    expect(latestHook.loadingHistory).toBe(false)
    await act(async () => {
      resolvers.get('/ai/conversations/conv-slow-1')?.(
        Response.json({
          messages: [{ id: 'ms1', role: 'assistant', content: '过期慢消息1' }],
        }),
      )
      await pSlow1
    })
    expect(latestHook.loadingHistory).toBe(false)
    expect(latestHook.messages).toEqual([])

    let pSlow2!: Promise<void>
    await act(async () => {
      pSlow2 = latestHook.openConversation('conv-slow-2')
    })
    expect(latestHook.loadingHistory).toBe(true)
    await act(async () => {
      latestHook.recordMetaConversation('conv-meta', '新会话', null, null)
    })
    expect(latestHook.loadingHistory).toBe(false)
    await act(async () => {
      resolvers.get('/ai/conversations/conv-slow-2')?.(
        Response.json({
          messages: [{ id: 'ms2', role: 'assistant', content: '过期慢消息2' }],
        }),
      )
      await pSlow2
    })
    expect(latestHook.loadingHistory).toBe(false)
    expect(latestHook.messages).toEqual([])
    expect(readActiveConvId(sessionStorage, 'u-seq')).toBe('conv-meta')
    expect(window.location.search).toBe('?c=conv-meta')
  })
})
