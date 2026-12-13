import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

import { aggregateAdminOverview } from '@/lib/admin-analytics'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'

import {
  buildMarkdownDigest,
  buildTopErrorsMarkdownDigest,
  formatLatencyMs,
} from './reports-export'

describe('reports-export 宣传期巡检日报与 Top 10 排查单格式化', () => {
  it('formatLatencyMs 正确格式化毫秒与秒', () => {
    expect(formatLatencyMs(null)).toBe('—')
    expect(formatLatencyMs(420)).toBe('420 ms')
    expect(formatLatencyMs(1850)).toBe('1.85 s')
  })

  it('buildMarkdownDigest 与 buildTopErrorsMarkdownDigest 包含宣传期漏斗、AI 健康、Top 报错指纹且严格脱敏', () => {
    const nowMs = Date.parse('2026-12-14T02:00:00.000Z')
    const iso = (m: number) => new Date(nowMs - m * 60_000).toISOString()

    const report: CustomerUsageReport = {
      generatedAt: iso(0),
      kpis: {
        totalCustomers: 1,
        activeCustomers7d: 1,
        totalProjects: 1,
        totalSheets: 1,
        zeroPointSheets: 0,
        totalQuotes: 1,
        totalContracts: 0,
        totalAiMessages: 3,
        totalCreditsConsumed: 6,
        aiErrorCount: 0,
      },
      customers: [
        {
          userId: 'u1',
          name: '林设计师',
          email: 'lin@fmkj.top',
          phone: '13800138000',
          aiCredits: 94,
          creditsConsumed: 6,
          projectCount: 1,
          sheetCount: 1,
          pointCount: 18,
          quoteCount: 1,
          contractCount: 0,
          conversationCount: 1,
          messageCount: 3,
          lastActiveAt: iso(5),
        },
      ],
      modelStats: [{ model: 'gemini-4-neon', calls: 3, credits: 6, autoRoutedCount: 1 }],
      toolStats: [],
      sheetInspections: [],
      uploadLogs: [],
      errorLogs: [],
      recentConversations: [],
    }

    const overview = aggregateAdminOverview({
      range: '24h',
      nowMs,
      recentOnlineEvents: [],
      rangeEvents: [
        {
          id: 'ce1',
          eventType: 'client_error',
          path: '/projects/[id]/3d',
          platform: 'web',
          visitorHash: 'v1_11111111111111111111111111111111',
          user: 'u1',
          meta: {
            errorName: 'WebGLContextLost',
            errorSummary: 'WebGL context lost ?token=supersecret99 email=secret@test.com',
            fingerprint: 'fp_1234567890abcdef',
            source: 'webgl-context-lost',
          },
          createdAt: iso(10),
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
          createdAt: iso(8),
        },
      ],
      report,
      users: [{ id: 'u1', email: 'lin@fmkj.top', createdAt: iso(30), updatedAt: iso(5) }],
      wechatUserIds: new Set(),
      projects: [],
      sheetOwnerById: new Map(),
    })

    const digest = buildMarkdownDigest(report, overview)
    expect(digest).toContain('今日（24h）')
    expect(digest).toContain('宣传期全链路转化漏斗')
    expect(digest).toContain('高频报错 Top 1')
    expect(digest).toContain('fp_1234567890abcdef')
    expect(digest).toContain('积分不足触发 1 次')
    expect(digest).not.toContain('supersecret99')
    expect(digest).not.toContain('secret@test.com')

    const topPack = buildTopErrorsMarkdownDigest(overview.errorFingerprints, overview.rangeLabel)
    expect(topPack).toContain('fp_1234567890abcdef')
    expect(topPack).not.toContain('supersecret99')
    expect(topPack).not.toContain('secret@test.com')
  })
})
