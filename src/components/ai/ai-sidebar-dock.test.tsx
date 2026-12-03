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

describe('AiSidebarDock 空态（常用任务）', () => {
  it('渲染「常用任务」分组行，点选后把模板填进输入框', async () => {
    await mount(<AiSidebarDock {...baseProps} />)

    expect(container.textContent).toContain('常用任务')

    const first = DEFAULT_AI_TEMPLATES[0]
    const row = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes(first.name),
    ) as HTMLButtonElement
    expect(row).toBeTruthy()

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('')

    await act(async () => {
      row.click()
      await Promise.resolve()
    })
    expect(textarea.value.length).toBeGreaterThan(0)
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
})
