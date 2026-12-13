// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routerReplaceMock = vi.fn()
const routerRefreshMock = vi.fn()
const showToastMock = vi.fn()

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: routerReplaceMock,
    refresh: routerRefreshMock,
    push: vi.fn(),
  }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => showToastMock,
}))

import { aggregateAdminOverview } from '@/lib/admin-analytics'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'

import { UsageReportsClient } from './reports-client'

describe('UsageReportsClient 宣传期作战诊断台交互与渲染', () => {
  let container: HTMLDivElement
  let root: Root
  let writeTextMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    })
    // happy-dom Animation.cancel() 卸载时会触发 unhandled AbortError，单测使用无副作用 animate stub
    vi.spyOn(Element.prototype, 'animate').mockImplementation(
      () =>
        ({
          cancel: vi.fn(),
          finish: vi.fn(),
          pause: vi.fn(),
          play: vi.fn(),
          reverse: vi.fn(),
          commitStyles: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          finished: Promise.resolve(),
          currentTime: 0,
          playState: 'finished',
        }) as unknown as Animation,
    )
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('展示高频报错 Top 10、8 步宣传漏斗、AI 健康与积分拦截，并支持复制排查单与切换 24h 时间窗', () => {
    const nowMs = Date.parse('2026-12-14T02:00:00.000Z')
    const iso = (m: number) => new Date(nowMs - m * 60_000).toISOString()

    const report: CustomerUsageReport = {
      generatedAt: iso(0),
      kpis: {
        totalCustomers: 2,
        activeCustomers7d: 2,
        totalProjects: 3,
        totalSheets: 3,
        zeroPointSheets: 1,
        totalQuotes: 2,
        totalContracts: 1,
        totalAiMessages: 12,
        totalCreditsConsumed: 24,
        aiErrorCount: 0,
      },
      customers: [],
      modelStats: [{ model: 'gemini-4-neon', calls: 12, credits: 24, autoRoutedCount: 4 }],
      toolStats: [],
      sheetInspections: [],
      uploadLogs: [],
      errorLogs: [],
      recentConversations: [],
    }

    const overview = aggregateAdminOverview({
      range: '7d',
      nowMs,
      recentOnlineEvents: [
        {
          id: 'hb1',
          eventType: 'heartbeat',
          path: '/',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          createdAt: iso(1),
        },
      ],
      rangeEvents: [
        {
          id: 'pv1',
          eventType: 'pageview',
          path: '/',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          createdAt: iso(15),
        },
        {
          id: 'wx1',
          eventType: 'funnel',
          path: '/',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          meta: { step: 'wechat_qr_open', action: 'wechat_qr_open' },
          createdAt: iso(12),
        },
        {
          id: 'cr1',
          eventType: 'funnel',
          path: '/projects/[id]/point-map',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          user: 'u1',
          meta: {
            step: 'credits_insufficient',
            action: 'credits_insufficient',
            aiAction: 'smart_points',
          },
          createdAt: iso(9),
        },
        {
          id: 'ce1',
          eventType: 'client_error',
          path: '/projects/[id]/3d',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          user: 'u1',
          meta: {
            errorName: 'WebGLContextLost',
            errorSummary: 'WebGL context lost',
            fingerprint: 'fp_aaaa1111bbbb2222',
            source: 'webgl-context-lost',
            aiAction: 'twin3d',
            reasonCode: 'webgl_context_lost',
          },
          createdAt: iso(5),
        },
      ],
      report,
      users: [{ id: 'u1', email: 'designer@fmkj.top', createdAt: iso(60), updatedAt: iso(5) }],
      wechatUserIds: new Set(),
      projects: [],
      sheetOwnerById: new Map(),
    })

    act(() => {
      root.render(<UsageReportsClient report={report} overview={overview} />)
    })

    expect(container.textContent).toContain('高频报错 Top 10')
    expect(container.textContent).toContain('fp_aaaa1111bbbb2222')
    expect(container.textContent).toContain('宣传期全链路转化漏斗')
    expect(container.textContent).toContain('AI 各核心动作成功率与中位 / P95 耗时')
    expect(container.querySelector('[data-testid="credits-insufficient-count"]')?.textContent).toBe(
      '1',
    )
    expect(container.querySelectorAll('[data-testid^="funnel-stage-"]')).toHaveLength(8)

    // 点击「复制排查单」按钮，写入 Markdown 排查单到剪贴板
    const copyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('复制排查单'),
    )
    expect(copyBtn).toBeDefined()
    act(() => {
      copyBtn?.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(String(writeTextMock.mock.calls[0]?.[0])).toContain('fp_aaaa1111bbbb2222')
    expect(showToastMock).toHaveBeenCalled()

    // 切换时间窗到「今日（24h）」触发 router.replace
    const range24hBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('今日（24h）'),
    )
    expect(range24hBtn).toBeDefined()
    act(() => {
      range24hBtn?.click()
    })
    expect(routerReplaceMock).toHaveBeenCalledWith('/settings/reports?range=24h', { scroll: false })
  })
})
