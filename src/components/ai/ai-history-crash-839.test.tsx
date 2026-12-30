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

import { readAiPanelOpen, writeActiveConvId, writeAiPanelOpen } from './ai-conversation-store'
import {
  normalizeStoredToolCalls,
  sanitizeSafeAiHref,
  sanitizeSafeAiImageUrl,
  toChat,
} from './ai-dock-helpers'
import { AiMessageBubble, followUpSuggestions } from './ai-elements'
import { AiSidebarDock } from './ai-sidebar-dock'
import { WorkspaceChromeProvider } from '@/components/workspace-chrome'

const CONV_ID = '81026911-dbd0-4737-8af8-54b539e04656'
const PROJ_ID = '3bb7b233-78db-4e25-adfe-42fdb64f8e31'

/** 完全还原线上 81026911 历史落库结构：toolCalls 不含 details/action 字段 */
const REAL_81026911_TOOL_CALLS = [
  {
    pluginId: 'core',
    pluginName: '新建项目',
    summary: '已创建项目「A户型 94㎡ 三室两厅 全屋智能方案」',
    href: `/projects/${PROJ_ID}`,
    hrefLabel: '打开新项目',
  },
  {
    pluginId: 'core',
    pluginName: '添加户型图纸',
    summary: '已添加一层平面图并规划点位',
    href: `/projects/${PROJ_ID}/point-map`,
    hrefLabel: '打开点位图',
  },
]

describe('Issue #839 历史会话 toolCalls 缺省 details 崩溃修复与全链路容错', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    window.history.replaceState(null, '', '/ai')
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
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('AiMessageBubble 直接渲染无 details 的历史 toolCalls 与畸形空值时零崩溃', async () => {
    await act(async () => {
      root.render(
        <div>
          <AiMessageBubble
            isLast
            onQuickAction={() => {}}
            message={{
              id: 'm-81026911',
              role: 'assistant',
              content: '已创建项目并添加图纸。',
              createdAt: '2026-12-30T06:42:59Z',
              toolCalls: REAL_81026911_TOOL_CALLS,
            }}
          />
          <AiMessageBubble
            isLast
            onQuickAction={() => {}}
            message={{
              id: 'm-corrupt',
              role: 'assistant',
              content: undefined as unknown as string,
              createdAt: '',
              toolCalls: [
                null as unknown as never,
                { pluginId: 'vision', pluginName: '视觉识图' } as never,
              ],
            }}
          />
        </div>,
      )
    })

    expect(container.textContent).toContain('新建项目')
    expect(container.textContent).toContain('打开新项目')
    expect(container.textContent).toContain('打开点位图')
    expect(container.querySelector(`a[href="/projects/${PROJ_ID}/point-map"]`)).toBeTruthy()
    expect(
      container.querySelectorAll('[data-slot="ai-followup-group"]').length,
    ).toBeGreaterThanOrEqual(1)
  })

  it('normalizeStoredToolCalls / toChat / followUpSuggestions 完整防御缺省与畸形字段', () => {
    expect(normalizeStoredToolCalls(null)).toBeUndefined()
    expect(normalizeStoredToolCalls([null, 'bad', 123])).toBeUndefined()

    const normalized = normalizeStoredToolCalls(REAL_81026911_TOOL_CALLS)
    expect(normalized?.[0]).toMatchObject({
      pluginId: 'core',
      pluginName: '新建项目',
      details: [],
      href: `/projects/${PROJ_ID}`,
    })

    const chat = toChat(
      {
        id: 'm1',
        role: 'assistant',
        content: null,
        toolCalls: REAL_81026911_TOOL_CALLS,
      },
      [],
    )
    expect(chat.content).toBe('')
    expect(chat.toolCalls?.[0]?.details).toEqual([])
    expect(followUpSuggestions(chat).some((s) => s.label.includes('3D'))).toBe(true)
    expect(
      followUpSuggestions({
        id: 'm-vision',
        role: 'assistant',
        content: '',
        createdAt: '',
        toolCalls: [{ pluginId: 'vision', pluginName: '视觉识图' }],
      }),
    ).toHaveLength(1)
  })

  it('AiSidebarDock 点开真实 81026911 形状历史会话正常渲染且零崩溃', async () => {
    writeActiveConvId(sessionStorage, 'u-boss', CONV_ID)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/ai/conversations') {
          return Response.json({
            ok: true,
            conversations: [
              {
                id: CONV_ID,
                title: 'A户型94㎡ 建项目对话',
                updatedAt: '2026-12-30T06:42:59Z',
                projectId: PROJ_ID,
                projectName: 'A户型 94㎡ 三室两厅 全屋智能方案',
              },
            ],
          })
        }
        if (url === `/ai/conversations/${CONV_ID}`) {
          return Response.json({
            ok: true,
            projectId: PROJ_ID,
            messages: [
              {
                id: 'u1',
                role: 'user',
                content: '请基于上传的户型图创建新项目，并规划全屋智能点位。',
                createdAt: '2026-12-30T06:40:41Z',
              },
              {
                id: 'a1',
                role: 'assistant',
                content: '已完成项目创建与点位图导入。',
                model: 'auto:deepseek',
                cost: 2,
                toolCalls: REAL_81026911_TOOL_CALLS,
                createdAt: '2026-12-30T06:42:59Z',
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
          <AiSidebarDock
            plugins={[]}
            projects={[
              {
                id: PROJ_ID,
                name: 'A户型 94㎡ 三室两厅 全屋智能方案',
                customerName: null,
                platform: '米家',
                pointCount: 18,
              },
            ]}
            credits={100}
            configured
            userId="u-boss"
          />
        </WorkspaceChromeProvider>,
      )
      await new Promise((r) => setTimeout(r, 25))
    })

    expect(container.textContent).toContain('已完成项目创建与点位图导入。')
    expect(container.querySelectorAll('[data-slot="openui-sunk-card"]')).toHaveLength(2)
    expect(container.querySelector(`a[href="/projects/${PROJ_ID}"]`)).toBeTruthy()
  })

  it('readAiPanelOpen / writeAiPanelOpen 按 userId 隔离持久化', () => {
    expect(readAiPanelOpen(sessionStorage, 'u1')).toBe(false)
    writeAiPanelOpen(sessionStorage, 'u1', true)
    expect(readAiPanelOpen(sessionStorage, 'u1')).toBe(true)
    expect(readAiPanelOpen(sessionStorage, 'u2')).toBe(false)
    writeAiPanelOpen(sessionStorage, 'u1', false)
    expect(readAiPanelOpen(sessionStorage, 'u1')).toBe(false)
  })

  it('Issue #842: 拦截危险 href/imageUrl 协议，仅放行站内相对路径与安全图片地址', async () => {
    expect(sanitizeSafeAiHref('/projects/123?tab=quote')).toBe('/projects/123?tab=quote')
    expect(sanitizeSafeAiHref('javascript:alert(1)')).toBeUndefined()
    expect(sanitizeSafeAiHref('data:text/html,<script>alert(1)</script>')).toBeUndefined()
    expect(sanitizeSafeAiHref('vbscript:msgbox(1)')).toBeUndefined()
    expect(sanitizeSafeAiHref('//evil.example/phish')).toBeUndefined()
    expect(sanitizeSafeAiHref('/\\evil.example')).toBeUndefined()
    expect(sanitizeSafeAiHref('/projects/123\nfoo')).toBeUndefined()
    expect(sanitizeSafeAiHref('https://evil.example/x')).toBeUndefined()

    expect(sanitizeSafeAiImageUrl('/api/media/file/plan.png')).toBe('/api/media/file/plan.png')
    expect(sanitizeSafeAiImageUrl('https://cdn.example.com/out.png')).toBe(
      'https://cdn.example.com/out.png',
    )
    expect(sanitizeSafeAiImageUrl('https:example.com/a.png')).toBe('https://example.com/a.png')
    expect(sanitizeSafeAiImageUrl('http://cdn.example.com/out.png')).toBeUndefined()
    expect(sanitizeSafeAiImageUrl('javascript:alert(1)')).toBeUndefined()
    expect(sanitizeSafeAiImageUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBeUndefined()
    expect(sanitizeSafeAiImageUrl('//evil.example/a.png')).toBeUndefined()
    expect(sanitizeSafeAiImageUrl('/api/media/file/a\\b.png')).toBeUndefined()

    const normalized = normalizeStoredToolCalls([
      {
        pluginId: 'core',
        pluginName: '恶意卡片',
        href: 'javascript:alert(1)',
        imageUrl: 'data:image/svg+xml,<svg/>',
      },
      {
        pluginId: 'core',
        pluginName: '安全卡片',
        href: `/projects/${PROJ_ID}`,
        imageUrl: '/api/media/file/ok.png',
      },
    ])
    expect(normalized?.[0]?.href).toBeUndefined()
    expect(normalized?.[0]?.imageUrl).toBeUndefined()
    expect(normalized?.[1]?.href).toBe(`/projects/${PROJ_ID}`)
    expect(normalized?.[1]?.imageUrl).toBe('/api/media/file/ok.png')

    // 直接绕过 normalizeStoredToolCalls 的实时 SSE 卡片同样会被 OpenUiToolCallCard 过滤
    await act(async () => {
      root.render(
        <AiMessageBubble
          message={{
            id: 'm-xss',
            role: 'assistant',
            content: '测试',
            createdAt: '',
            toolCalls: [
              {
                pluginId: 'core',
                pluginName: '实时危险卡片',
                href: 'javascript:alert(1)',
                imageUrl: 'javascript:alert(2)',
              },
            ],
          }}
        />,
      )
    })
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(container.querySelector('img[src^="javascript:"]')).toBeNull()
  })
})
