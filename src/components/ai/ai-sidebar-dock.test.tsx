// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// React 19 的 act() 需要显式声明测试环境，否则每个副作用都会刷一条警告。
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// 面板在浏览器里依赖 App Router 的当前路径与路由对象；组件测试只关心 DOM 行为。
vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

import { AiSidebarDock } from './ai-sidebar-dock'
import { DEFAULT_AI_TEMPLATES } from '@/plugins/ai-copilot/templates'

const baseProps = {
  plugins: [],
  projects: [],
  credits: 1234,
  configured: true,
  userId: 'user-1',
}

let container: HTMLDivElement
let root: Root

async function mount(ui: React.ReactElement) {
  await act(async () => {
    root.render(ui)
    // 让挂载 effect（会话列表请求 / 滚动定位）跑完，避免 act 警告。
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  sessionStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ conversations: [] }), { status: 200 })),
  )
  // happy-dom 不实现元素的滚动方法；dock 挂载后会滚到底部。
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
  vi.unstubAllGlobals()
})

describe('AiSidebarDock 浮层模式', () => {
  it('只渲染一条 header：右侧是关闭按钮，点击触发 onClose', async () => {
    const onClose = vi.fn()
    await mount(<AiSidebarDock {...baseProps} onClose={onClose} />)

    const header = container.querySelector('[data-slot="ai-panel-header"]')
    expect(header).toBeTruthy()

    const closeButton = header?.querySelector('[aria-label="关闭 AI 会话"]') as HTMLButtonElement
    expect(closeButton).toBeTruthy()
    await act(async () => {
      closeButton.click()
      await Promise.resolve()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('悬浮气泡卡片模式（floating=true）标记 data-floating 并接入横杠刻度滚动区', async () => {
    const onClose = vi.fn()
    await mount(<AiSidebarDock {...baseProps} floating pageContext="/quotes" onClose={onClose} />)

    const rootEl = container.querySelector('[data-slot="ai-sidebar-dock"]')
    expect(rootEl?.getAttribute('data-floating')).toBe('true')

    const viewport = container.querySelector<HTMLElement>(
      '[data-slot="ai-messages-scroller"] [data-slot="tick-scroll-viewport"]',
    )!
    expect(viewport).toBeTruthy()
    expect(viewport.className).toContain('tick-scroll-native-hidden')

    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1200 })
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 420 })
    await act(async () => {
      viewport.dispatchEvent(new Event('scroll'))
    })

    const bar = container.querySelector('[data-slot="tick-scrollbar"]')
    expect(bar).not.toBeNull()
    expect(bar?.querySelectorAll('[data-slot="tick-scrollbar-mark"]').length).toBe(18)
  })
})

it('对话工具栏不提供模型选择，使用模板发送也固定 Auto', async () => {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/ai/chat'
      ? new Response(JSON.stringify({ type: 'done', cost: 1, balance: 10 }) + '\n')
      : Response.json({ conversations: [] }),
  )
  vi.stubGlobal('fetch', fetch)
  await mount(
    <AiSidebarDock
      {...baseProps}
      models={[
        { id: 'gemini-4-neon', name: 'Neon', provider: 'test', tag: '', description: '', cost: 9 },
      ]}
    />,
  )
  expect(container.querySelector('textarea')).not.toBeNull()
  expect(container.querySelector('[aria-label*="选择 AI 模型"]')).toBeNull()
  expect(container.textContent).not.toContain('Neon')
  const task = Array.from(container.querySelectorAll('button')).find((button) =>
    button.textContent?.includes(DEFAULT_AI_TEMPLATES[0].name),
  )
  await act(async () => task?.click())
  const send = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')
  await act(async () => send?.click())
  const chat = fetch.mock.calls.find(([url]) => url === '/ai/chat')
  expect(chat).toBeDefined()
  expect(JSON.parse(String(chat?.[1]?.body))).toMatchObject({ modelId: 'auto' })
})

describe('AiSidebarDock 极简欢迎页与浮层空态 (#617)', () => {
  it('欢迎页去掉冗余徽章/副标题/常用任务大卡，仅留简短标题 + 输入框 + 单行快捷胶囊并可填入输入框', async () => {
    await mount(<AiSidebarDock {...baseProps} />)

    expect(container.textContent).not.toContain('繁梦空间 · AI 原生全屋智能设计台')
    expect(container.textContent).not.toContain('常用任务')
    expect(container.textContent).not.toContain('自动完成点位规划')
    expect(container.querySelector('h1')?.textContent).toBe('丢一张户型图，开始设计')

    const first = DEFAULT_AI_TEMPLATES[0]
    const chips = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-slot="ai-starter-chip"]'),
    )
    expect(chips).toHaveLength(4)
    expect(chips[0]?.textContent?.trim()).toBe(first.name)
    expect(chips[0]?.textContent).not.toContain(first.description)

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('')

    await act(async () => {
      chips[0]!.click()
      await Promise.resolve()
    })
    expect(textarea.value.length).toBeGreaterThan(0)
  })

  it('悬浮 AI 副驾空态同步精简，去掉大段宣传说明框', async () => {
    await mount(<AiSidebarDock {...baseProps} floating pageContext="/products" />)
    expect(container.textContent).not.toContain('繁梦 AI 副驾')
    expect(container.textContent).not.toContain('可实时联动当前页面的点位')
    expect(container.textContent).toContain('有什么可以帮你？')
  })

  it('会话接口请求失败（无桥接 / 离线）也能渲染', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )

    await mount(<AiSidebarDock {...baseProps} />)
    expect(container.querySelector('[data-slot="ai-panel-header"]')).toBeTruthy()
  })

  it('独立空会话渲染极简欢迎页（微点阵、居中输入框与 4 枚单行快捷胶囊）', async () => {
    await mount(<AiSidebarDock {...baseProps} />)
    expect(container.querySelector('[data-slot="ai-welcome-screen"]')).toBeTruthy()
    expect(container.querySelector('.openui-welcome-dither')).toBeTruthy()
    expect(container.querySelector('[data-slot="ai-composer"]')).toBeTruthy()
    expect(container.querySelectorAll('[data-slot="ai-starter-chip"]').length).toBe(4)
  })

  it('流式回复返回工具调用时渲染 OpenUI Sunk 圆角工具卡与 FollowUp 追问胶囊', async () => {
    const ndjson = [
      JSON.stringify({ type: 'meta', conversationId: 'conv-1', modelName: 'Auto · DeepSeek' }),
      JSON.stringify({
        type: 'tool',
        pluginId: 'quotes',
        pluginName: '智能报价单',
        summary: '已同步 58 处点位并匹配产品库',
        details: ['全屋设备总计 ¥35,636'],
        href: '/projects/p1/quotes/q1',
        hrefLabel: '查看实时报价单',
      }),
      JSON.stringify({ type: 'delta', text: '已完成全屋智能选型与报价汇总。' }),
      JSON.stringify({ type: 'done', messageId: 'msg-1', cost: 2, balance: 1232 }),
    ].join('\n')

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/ai/chat'
          ? new Response(`${ndjson}\n`, { status: 200 })
          : Response.json({ conversations: [] }),
      ),
    )

    await mount(<AiSidebarDock {...baseProps} />)
    const starter = container.querySelector<HTMLButtonElement>('[data-slot="ai-starter-chip"]')!
    await act(async () => starter.click())
    const sendBtn = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')!
    await act(async () => {
      sendBtn.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    const sunkCard = container.querySelector('[data-slot="openui-sunk-card"]')
    expect(sunkCard).toBeTruthy()
    expect(sunkCard?.textContent).toContain('智能报价单')
    expect(sunkCard?.textContent).toContain('查看实时报价单')
    const followUpGroup = container.querySelector('[data-slot="ai-followup-group"]')
    expect(followUpGroup).toBeTruthy()
    expect(followUpGroup?.querySelectorAll('button').length).toBeGreaterThanOrEqual(2)
  })
})
