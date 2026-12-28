// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({
  usePathname: () => '/ai',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

import { buildSendPayload } from './ai-dock-helpers'
import { followUpSuggestions } from './ai-elements'
import { AiSidebarDock } from './ai-sidebar-dock'

describe('Issue #831 AI 拖图暂存不抢跑识别 + 默认创建项目去冗余选项', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    sessionStorage.clear()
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
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-floorplan-preview')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('拖入户型图后仅显示缩略图待发送（零 /ai/upload 抢跑调用、无「仅导入开关」选项），发送后才上传并默认创建项目', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/ai/conversations') {
        return Response.json({ conversations: [] })
      }
      if (url === '/ai/upload') {
        return Response.json({
          ok: true,
          mediaId: 'm-831',
          url: '/api/media/file/plan-831.png',
          imageKind: 'floor-plan',
          visionStatus: 'pending',
          detectedPointCount: 0,
        })
      }
      if (url === '/ai/chat') {
        return new Response(
          `${JSON.stringify({ type: 'meta', conversationId: 'c-831' })}\n${JSON.stringify({ type: 'delta', text: '正在创建新项目' })}\n${JSON.stringify({ type: 'done', messageId: 'msg-831', cost: 1, balance: 99 })}\n`,
          { status: 200 },
        )
      }
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const file = new File(
      [new Uint8Array([137, 80, 78, 71])],
      'c519c063a71f9da651ca2e68bf99b150.png',
      {
        type: 'image/png',
      },
    )

    await act(async () => {
      root.render(
        <AiSidebarDock
          plugins={[]}
          projects={[]}
          credits={100}
          configured
          userId="u-831"
          droppedFiles={[file]}
        />,
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    // 1) 拖入瞬间绝不能调用 /ai/upload 或 /ai/chat
    expect(fetchMock.mock.calls.filter(([u]) => u === '/ai/upload')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(([u]) => u === '/ai/chat')).toHaveLength(0)

    // 2) 秒出缩略图待发送卡片，且绝无「仅导入开关 / 仅添加干净底图 / 一键导入」冗余选项
    const chip = container.querySelector('[data-slot="ai-staged-attachment"]')
    expect(chip).toBeTruthy()
    expect(chip?.getAttribute('data-staged')).toBe('true')
    expect(chip?.querySelector('img')?.getAttribute('src')).toBe('blob:mock-floorplan-preview')
    expect(chip?.textContent).toContain('待发送')
    expect(container.textContent).not.toContain('仅导入开关')
    expect(container.textContent).not.toContain('仅添加干净底图')
    expect(container.textContent).not.toContain('一键导入')

    // 3) 点击发送按钮后，才依次触发 /ai/upload → /ai/chat，且默认指令包含「创建新项目」与可读图纸名
    const sendBtn = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')!
    expect(sendBtn.disabled).toBe(false)
    await act(async () => {
      sendBtn.click()
      await new Promise((r) => setTimeout(r, 20))
    })

    const urls = fetchMock.mock.calls.map(([u]) => u)
    expect(urls.indexOf('/ai/upload')).toBeGreaterThan(-1)
    expect(urls.indexOf('/ai/chat')).toBeGreaterThan(urls.indexOf('/ai/upload'))

    const chatCall = fetchMock.mock.calls.find(([u]) => u === '/ai/chat')
    const chatBody = JSON.parse(String(chatCall?.[1]?.body)) as { message: string }
    expect(chatBody.message).toContain('创建新项目')
    expect(chatBody.message).toContain('create_project')
    expect(chatBody.message).toContain('建议图纸名: 一层平面图')
    expect(chatBody.message).not.toContain('建议图纸名: c519c063a71f9da651ca2e68bf99b150')
  })

  it('buildSendPayload 与 followUpSuggestions 不再提供「仅导入开关」', () => {
    const out = buildSendPayload('', [
      {
        id: 'a1',
        name: 'house.png',
        kind: 'image',
        size: 1024,
        status: 'ready',
        mediaId: 'm1',
        url: '/api/media/file/house.png',
        imageKind: 'floor-plan',
      },
    ])
    expect(out.displayPrompt).toContain('创建新项目')
    expect(out.displayPrompt).not.toContain('仅导入开关')

    const followUps = followUpSuggestions({
      id: 'r1',
      role: 'assistant',
      content: 'ok',
      createdAt: '',
      toolCalls: [
        {
          pluginId: 'pm',
          pluginName: '点位图',
          action: '',
          summary: '',
          details: [],
          href: '/projects/p1/point-map',
        },
      ],
    })
    expect(followUps.some((s) => s.label.includes('仅导入开关'))).toBe(false)
    expect(followUps.some((s) => s.label.includes('3D'))).toBe(true)
  })
})
