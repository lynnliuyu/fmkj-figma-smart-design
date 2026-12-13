import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(),
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn() },
}))

import {
  aggregateAdminOverview,
  parseOverviewRange,
  rangeStartIso,
  type AnalyticsEventDoc,
} from '@/lib/admin-analytics'
import { requireCmsAdminSession } from '@/lib/admin-analytics-auth'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'
import { sharedConfig } from '@/payload.shared'

describe('requireCmsAdminSession 严格管理员鉴权边界', () => {
  const req = new Request('http://localhost:3000/api/admin/analytics/overview')

  it('未登录返回 401', async () => {
    const res = await requireCmsAdminSession(req, {
      authPayload: async () => ({ user: null }),
      getAppUser: async () => null,
    })
    expect(res).toEqual(expect.objectContaining({ ok: false, status: 401 }))
  })

  it('普通工作台成员（Payload users JWT 或 app-session）严格返回 403', async () => {
    const byJwt = await requireCmsAdminSession(req, {
      authPayload: async () => ({
        user: { id: 'u1', collection: 'users', email: 'member@fmkj.top' },
      }),
      getAppUser: async () => null,
    })
    expect(byJwt).toEqual(expect.objectContaining({ ok: false, status: 403 }))

    const byCookie = await requireCmsAdminSession(req, {
      authPayload: async () => ({ user: null }),
      getAppUser: async () => ({ id: 'u2', collection: 'users', email: 'member2@fmkj.top' }),
    })
    expect(byCookie).toEqual(expect.objectContaining({ ok: false, status: 403 }))
  })

  it('仅 admins 集合已登录会话放行 200', async () => {
    const ok = await requireCmsAdminSession(req, {
      authPayload: async () => ({
        user: { id: 'a1', collection: 'admins', email: 'boss@fmkj.top' },
      }),
      getAppUser: async () => null,
    })
    expect(ok).toEqual({ ok: true, adminId: 'a1', email: 'boss@fmkj.top' })
  })
})

describe('aggregateAdminOverview 运营驾驶舱核心指标聚合', () => {
  it('正确聚合 5 分钟实时在线、PV/UV、Win/Mac 下载分拆、6 步漏斗瓶颈、3D 耗时中位数与脱敏排障日志', () => {
    const nowMs = Date.parse('2026-12-12T10:00:00.000Z')
    const iso = (minsAgo: number) => new Date(nowMs - minsAgo * 60_000).toISOString()

    const onlineEvents: AnalyticsEventDoc[] = [
      {
        id: 'o1',
        eventType: 'heartbeat',
        path: '/',
        platform: 'web',
        visitorHash: 'v1_aaaa1111aaaa1111aaaa1111aaaa1111',
        createdAt: iso(1),
      },
      {
        id: 'o2',
        eventType: 'heartbeat',
        path: '/projects/[id]/point-map',
        platform: 'desktop-mac',
        appVersion: '1.5.2',
        visitorHash: 'v1_bbbb2222bbbb2222bbbb2222bbbb2222',
        user: 'u1',
        createdAt: iso(2),
      },
      {
        id: 'o3',
        eventType: 'pageview',
        path: '/download',
        platform: 'desktop-mac',
        visitorHash: 'v1_bbbb2222bbbb2222bbbb2222bbbb2222', // 同访客去重
        createdAt: iso(3),
      },
    ]

    const rangeEvents: AnalyticsEventDoc[] = [
      {
        id: 'e1',
        eventType: 'pageview',
        path: '/',
        platform: 'web',
        visitorHash: 'v1_aaaa1111aaaa1111aaaa1111aaaa1111',
        createdAt: iso(20),
      },
      {
        id: 'e2',
        eventType: 'pageview',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_aaaa1111aaaa1111aaaa1111aaaa1111',
        createdAt: iso(18),
      },
      {
        id: 'e3',
        eventType: 'download',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_aaaa1111aaaa1111aaaa1111aaaa1111',
        meta: { target: 'win-nsis', version: '1.5.2' },
        createdAt: iso(15),
      },
      {
        id: 'e4',
        eventType: 'download',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_cccc3333cccc3333cccc3333cccc3333',
        meta: { target: 'mac-arm64', version: '1.5.2' },
        createdAt: iso(14),
      },
      {
        id: 'e5',
        eventType: 'funnel',
        path: '/asset-lab',
        platform: 'desktop-mac',
        appVersion: '1.5.2',
        visitorHash: 'v1_bbbb2222bbbb2222bbbb2222bbbb2222',
        user: 'u1',
        meta: { step: 'twin3d', durationMs: 1800 },
        createdAt: iso(10),
      },
      {
        id: 'e6',
        eventType: 'funnel',
        path: '/projects/[id]/3d',
        platform: 'web',
        visitorHash: 'v1_aaaa1111aaaa1111aaaa1111aaaa1111',
        meta: { step: 'twin3d', durationMs: 2600 },
        createdAt: iso(8),
      },
      {
        id: 'e7',
        eventType: 'client_error',
        path: '/projects/[id]/point-map',
        platform: 'desktop-mac',
        appVersion: '1.5.2',
        visitorHash: 'v1_bbbb2222bbbb2222bbbb2222bbbb2222',
        user: 'u1',
        meta: { errorSummary: 'Canvas fail for boss@test.com 13800138000' },
        createdAt: iso(5),
      },
    ]

    const report: CustomerUsageReport = {
      generatedAt: iso(0),
      kpis: {
        totalCustomers: 2,
        activeCustomers7d: 2,
        totalProjects: 4,
        totalSheets: 4,
        zeroPointSheets: 1,
        totalQuotes: 1,
        totalContracts: 0,
        totalAiMessages: 10,
        totalCreditsConsumed: 15,
        aiErrorCount: 1,
      },
      customers: [
        {
          userId: 'u1',
          name: '张工',
          email: 'zhang@fmkj.top',
          phone: '13800138000',
          aiCredits: 80,
          creditsConsumed: 15,
          projectCount: 3,
          sheetCount: 3,
          pointCount: 24,
          quoteCount: 1,
          contractCount: 0,
          conversationCount: 2,
          messageCount: 10,
          lastActiveAt: iso(10),
        },
        {
          userId: 'u2',
          name: '李总',
          email: 'wx_001@wx.fmkj.local',
          phone: '',
          aiCredits: 3,
          creditsConsumed: 0,
          projectCount: 1,
          sheetCount: 1,
          pointCount: 0,
          quoteCount: 0,
          contractCount: 0,
          conversationCount: 0,
          messageCount: 0,
          lastActiveAt: iso(60),
        },
      ],
      modelStats: [{ model: 'deepseek-flash', calls: 9, credits: 9, autoRoutedCount: 5 }],
      toolStats: [],
      sheetInspections: [
        {
          id: 'p2-s1',
          projectName: '汤臣一品 500㎡',
          projectId: 'p2',
          ownerName: '李总',
          sheetName: '一层平面',
          url: '/api/media/file/floor.png',
          pointCount: 0,
          switchCount: 0,
          lightCount: 0,
          updatedAt: iso(60),
        },
      ],
      uploadLogs: [],
      errorLogs: [
        {
          id: 'ai1',
          createdAt: iso(30),
          userId: 'u1',
          userName: '张工',
          modelId: 'gemini-4-neon',
          modelName: 'Gemini 4 Neon',
          projectId: 'p1',
          promptPreview: '帮我布点 13911112222',
          errorMessage: '429 rate limit for zhang@fmkj.top',
        },
      ],
      recentConversations: [],
    }

    const overview = aggregateAdminOverview({
      range: '7d',
      nowMs,
      recentOnlineEvents: onlineEvents,
      rangeEvents,
      report,
      users: [
        { id: 'u1', email: 'zhang@fmkj.top', createdAt: iso(120), updatedAt: iso(10) },
        { id: 'u2', email: 'wx_001@wx.fmkj.local', createdAt: iso(180), updatedAt: iso(60) },
      ],
      wechatUserIds: new Set(['u2']),
      projects: [
        {
          id: 'p1',
          name: '金茂府',
          ownerId: 'u1',
          createdAt: iso(100),
          updatedAt: iso(10),
          pointCount: 24,
          hasSheets: true,
          hasStandardized: true,
          hasTwin3d: true,
          hasQuote: true,
          hasShare: true,
          zeroPointSheetCount: 0,
        },
        {
          id: 'p2',
          name: '汤臣一品 500㎡',
          ownerId: 'u2',
          createdAt: iso(90),
          updatedAt: iso(60),
          pointCount: 0,
          hasSheets: true,
          hasStandardized: false,
          hasTwin3d: false,
          hasQuote: false,
          hasShare: false,
          zeroPointSheetCount: 1,
        },
        {
          id: 'p3',
          name: '保利天悦',
          ownerId: 'u1',
          createdAt: iso(80),
          updatedAt: iso(40),
          pointCount: 12,
          hasSheets: true,
          hasStandardized: true,
          hasTwin3d: false,
          hasQuote: false,
          hasShare: false,
          zeroPointSheetCount: 0,
        },
        {
          id: 'p4',
          name: '润府',
          ownerId: 'u1',
          createdAt: iso(70),
          updatedAt: iso(30),
          pointCount: 10,
          hasSheets: true,
          hasStandardized: true,
          hasTwin3d: false,
          hasQuote: false,
          hasShare: false,
          zeroPointSheetCount: 0,
        },
      ],
      sheetOwnerById: new Map([['p2', 'u2']]),
    })

    expect(overview.online.total).toBe(2)
    expect(overview.online.web).toBe(1)
    expect(overview.online.desktop).toBe(1)
    expect(overview.traffic.pv).toBe(2)
    expect(overview.traffic.uv).toBe(1)
    expect(overview.downloads.total).toBe(2)
    expect(overview.downloads.windows).toBe(1)
    expect(overview.downloads.macArm64).toBe(1)
    expect(overview.users.wechatUsers).toBe(1)
    expect(overview.users.emailUsers).toBe(1)
    expect(overview.health.median3dLoadMs).toBe(2200)
    expect(overview.health.aiSuccessRatePct).toBe(90)
    expect(overview.health.errors24h).toBe(2)
    expect(overview.health.zeroPointSheets).toBe(1)
    expect(overview.funnel.stages).toHaveLength(6)
    expect(overview.funnel.biggestDrop).not.toBeNull()

    // 脱敏校验：排障流水与复制日志不含邮箱/手机号
    expect(overview.errorStream).toHaveLength(2)
    for (const item of overview.errorStream) {
      expect(item.copyText).not.toContain('boss@test.com')
      expect(item.copyText).not.toContain('zhang@fmkj.top')
      expect(item.copyText).not.toContain('13800138000')
      expect(item.copyText).not.toContain('13911112222')
    }

    // 客户明细包含客户端版本、登录方式与 0 点位状态
    const zhang = overview.customers.find((c) => c.userId === 'u1')
    const li = overview.customers.find((c) => c.userId === 'u2')
    expect(zhang?.appVersion).toBe('1.5.2')
    expect(zhang?.loginMethod).toBe('邮箱')
    expect(li?.loginMethod).toBe('微信')
    expect(li?.healthStatus).toBe('stuck_zero')
  })

  it('#604 支持 24h 时间窗、高频报错 Top 10 指纹聚合、8 步宣传漏斗、AI 动作中位/P95 耗时与积分不足拦截', () => {
    const nowMs = Date.parse('2026-12-14T02:00:00.000Z')
    const iso = (minsAgo: number) => new Date(nowMs - minsAgo * 60_000).toISOString()

    expect(parseOverviewRange('24h')).toBe('24h')
    expect(rangeStartIso('24h', nowMs)).toBe(new Date(nowMs - 24 * 3600 * 1000).toISOString())

    const rangeEvents: AnalyticsEventDoc[] = [
      // 3 个去重访客访问首页
      {
        id: 'pv1',
        eventType: 'pageview',
        path: '/',
        platform: 'web',
        visitorHash: 'v1_11111111111111111111111111111111',
        createdAt: iso(120),
      },
      {
        id: 'pv2',
        eventType: 'pageview',
        path: '/',
        platform: 'web',
        visitorHash: 'v1_22222222222222222222222222222222',
        createdAt: iso(90),
      },
      {
        id: 'pv3',
        eventType: 'pageview',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_33333333333333333333333333333333',
        createdAt: iso(80),
      },
      // 微信弹窗 + 桌面下载
      {
        id: 'wx1',
        eventType: 'funnel',
        path: '/',
        platform: 'web',
        visitorHash: 'v1_11111111111111111111111111111111',
        meta: { step: 'wechat_qr_open', action: 'wechat_qr_open', source: 'home-cta' },
        createdAt: iso(75),
      },
      {
        id: 'dl1',
        eventType: 'download',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_33333333333333333333333333333333',
        meta: { target: 'mac-arm64', version: '1.5.2' },
        createdAt: iso(70),
      },
      // 积分不足拦截 2 次（2 个会话、1 位登录用户）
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
          reasonCode: '402_insufficient',
        },
        createdAt: iso(50),
      },
      {
        id: 'cr2',
        eventType: 'funnel',
        path: '/projects/[id]/point-map',
        platform: 'desktop-mac',
        visitorHash: 'v1_22222222222222222222222222222222',
        meta: {
          step: 'credits_insufficient',
          action: 'credits_insufficient',
          aiAction: 'standardize',
          reasonCode: '402_insufficient',
        },
        createdAt: iso(45),
      },
      // AI 动作成功与耗时样本（用于验证中位与 P95）
      {
        id: 'ai-ok-1',
        eventType: 'funnel',
        path: '/projects/[id]/3d',
        platform: 'web',
        visitorHash: 'v1_11111111111111111111111111111111',
        user: 'u1',
        meta: { step: 'twin3d', aiAction: 'twin3d', durationMs: 800 },
        createdAt: iso(40),
      },
      {
        id: 'ai-ok-2',
        eventType: 'funnel',
        path: '/projects/[id]/3d',
        platform: 'web',
        visitorHash: 'v1_22222222222222222222222222222222',
        meta: { step: 'twin3d', aiAction: 'twin3d', durationMs: 1200 },
        createdAt: iso(35),
      },
      {
        id: 'ai-ok-3',
        eventType: 'funnel',
        path: '/projects/[id]/3d',
        platform: 'desktop-mac',
        visitorHash: 'v1_33333333333333333333333333333333',
        meta: { step: 'twin3d', aiAction: 'twin3d', durationMs: 4200 },
        createdAt: iso(30),
      },
      // 同指纹 WebGL 报错 3 次（2 会话、1 注册用户）
      {
        id: 'err-w1',
        eventType: 'client_error',
        path: '/projects/[id]/3d',
        platform: 'web',
        visitorHash: 'v1_11111111111111111111111111111111',
        user: 'u1',
        meta: {
          errorName: 'WebGLContextLost',
          errorSummary: 'WebGL context lost for boss@fmkj.top ?token=secret77',
          fingerprint: 'fp_aaaa1111bbbb2222',
          source: 'webgl-context-lost',
          aiAction: 'twin3d',
          reasonCode: 'webgl_context_lost',
        },
        createdAt: iso(25),
      },
      {
        id: 'err-w2',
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
        createdAt: iso(20),
      },
      {
        id: 'err-w3',
        eventType: 'client_error',
        path: '/projects/[id]/3d',
        platform: 'desktop-mac',
        visitorHash: 'v1_22222222222222222222222222222222',
        meta: {
          errorName: 'WebGLContextLost',
          errorSummary: 'WebGL context lost',
          fingerprint: 'fp_aaaa1111bbbb2222',
          source: 'webgl-context-lost',
          aiAction: 'twin3d',
          reasonCode: 'webgl_context_lost',
        },
        createdAt: iso(15),
      },
      // 超过 24h 的历史报错（24h 窗口下必须被排除）
      {
        id: 'err-old',
        eventType: 'client_error',
        path: '/download',
        platform: 'web',
        visitorHash: 'v1_99999999999999999999999999999999',
        meta: {
          errorName: 'OldError',
          errorSummary: 'OldError: should not appear in 24h',
          fingerprint: 'fp_9999888877776666',
        },
        createdAt: iso(26 * 60),
      },
    ]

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
        totalAiMessages: 5,
        totalCreditsConsumed: 10,
        aiErrorCount: 1,
      },
      customers: [
        {
          userId: 'u1',
          name: '张工',
          email: 'zhang@fmkj.top',
          phone: '13800138000',
          aiCredits: 0,
          creditsConsumed: 10,
          projectCount: 1,
          sheetCount: 1,
          pointCount: 12,
          quoteCount: 1,
          contractCount: 0,
          conversationCount: 1,
          messageCount: 5,
          lastActiveAt: iso(10),
        },
      ],
      modelStats: [{ model: 'gemini-4-neon', calls: 5, credits: 10, autoRoutedCount: 2 }],
      toolStats: [],
      sheetInspections: [],
      uploadLogs: [
        {
          id: 'u1',
          createdAt: iso(60),
          fileName: 'villa.png',
          mediaId: 'm1',
          url: '/api/media/file/villa.png',
          method: 'vision-snap',
          totalPoints: 12,
          switches: 4,
          lights: 8,
          areas: 3,
          durationMs: 2100,
        },
      ],
      errorLogs: [
        {
          id: 'ai-402',
          createdAt: iso(10),
          userId: 'u1',
          userName: '张工',
          modelId: 'gemini-4-neon',
          modelName: 'Gemini 4 Neon',
          projectId: 'p1',
          promptPreview: '帮我复刻图纸',
          errorMessage: '402 积分不足，请联系管理员',
        },
      ],
      recentConversations: [],
    }

    const overview = aggregateAdminOverview({
      range: '24h',
      nowMs,
      recentOnlineEvents: [],
      rangeEvents,
      report,
      users: [{ id: 'u1', email: 'zhang@fmkj.top', createdAt: iso(110), updatedAt: iso(10) }],
      wechatUserIds: new Set(),
      projects: [
        {
          id: 'p1',
          name: '示范别墅',
          ownerId: 'u1',
          createdAt: iso(100),
          updatedAt: iso(10),
          pointCount: 12,
          hasSheets: true,
          hasStandardized: true,
          hasTwin3d: true,
          hasQuote: true,
          hasShare: true,
          zeroPointSheetCount: 0,
        },
      ],
      sheetOwnerById: new Map(),
    })

    expect(overview.range).toBe('24h')
    expect(overview.rangeLabel).toBe('今日（24h）')
    // 高频报错 Top 10：WebGLContextLost 聚合成 3 次 / 2 会话 / 1 用户，且 26h 前的历史错误不在 24h 窗口中
    expect(overview.errorFingerprints).toHaveLength(2)
    expect(overview.errorFingerprints[0]?.fingerprint).toBe('fp_aaaa1111bbbb2222')
    expect(overview.errorFingerprints[0]?.count).toBe(3)
    expect(overview.errorFingerprints[0]?.affectedSessions).toBe(2)
    expect(overview.errorFingerprints[0]?.affectedUsers).toBe(1)
    expect(overview.errorFingerprints[0]?.primaryRoute).toBe('/projects/[id]/3d')
    expect(overview.errorFingerprints[0]?.triageMarkdown).toContain('fp_aaaa1111bbbb2222')
    expect(overview.errorFingerprints[0]?.triageMarkdown).not.toContain('boss@fmkj.top')
    expect(overview.errorFingerprints[0]?.triageMarkdown).not.toContain('secret77')

    // 8 步宣传期漏斗
    expect(overview.launchFunnel.stages).toHaveLength(8)
    expect(overview.launchFunnel.stages.map((s) => s.key)).toEqual([
      'visit',
      'download_or_wechat',
      'register',
      'create_project',
      'design_2d',
      'quote',
      'twin3d',
      'share',
    ])
    expect(overview.launchFunnel.stages[0]?.count).toBe(3)
    expect(overview.launchFunnel.stages[1]?.count).toBe(2)
    expect(overview.launchFunnel.wechatQrOpenCount).toBe(1)
    expect(overview.launchFunnel.downloadsCount).toBe(1)

    // AI 核心动作健康（3D：3 成功 + 3 失败 = 50% 成功率，中位 1200ms，P95 4200ms）
    const twin3dRow = overview.aiActionHealth.find((r) => r.action === 'twin3d')
    expect(twin3dRow).toBeDefined()
    expect(twin3dRow?.total).toBe(6)
    expect(twin3dRow?.successRatePct).toBe(50)
    expect(twin3dRow?.medianMs).toBe(1200)
    expect(twin3dRow?.p95Ms).toBe(4200)
    expect(twin3dRow?.topReasonCode).toBe('webgl_context_lost')

    // 积分不足拦截（2 条埋点 + 1 条 402 AI 日志 = 3 次）
    expect(overview.creditsGuard.insufficientCount).toBe(3)
    expect(overview.creditsGuard.affectedUsers).toBe(1)
    expect(overview.health.creditsInsufficientCount).toBe(3)
    expect(overview.health.p953dLoadMs).toBe(4200)
  })
})

describe('Payload /admin 中文化与菜单瘦身（零物理删表）护栏', () => {
  it('默认中文 i18n（保留 en 回退）、挂载新驾驶舱、仅显露 4 组 11 项且 18 张老表全部保留并隐藏', () => {
    expect(sharedConfig.i18n.fallbackLanguage).toBe('zh')
    expect(Object.keys(sharedConfig.i18n.supportedLanguages).sort()).toEqual(['en', 'zh'])
    expect(sharedConfig.admin.components.beforeDashboard).toEqual([
      '@/components/admin/ops-dashboard#AdminOpsDashboard',
    ])

    const allEntities = [
      ...sharedConfig.collections.map((c) => ({ slug: c.slug, admin: c.admin })),
      ...sharedConfig.globals.map((g) => ({ slug: g.slug, admin: g.admin })),
    ]

    const visible = allEntities.filter((e) => e.admin?.hidden !== true)
    const hidden = allEntities.filter((e) => e.admin?.hidden === true)

    const visibleSlugs = visible.map((e) => e.slug).sort()
    expect(visibleSlugs).toEqual(
      [
        'admins',
        'ai-credit-ledger',
        'ai-settings',
        'brands',
        'categories',
        'membership-settings',
        'products',
        'proposal-templates',
        'redemption-codes',
        'site-analytics-events',
        'users',
      ].sort(),
    )

    const groups = [...new Set(visible.map((e) => String(e.admin?.group ?? '')))].sort()
    expect(groups).toEqual(['产品与模板', '系统与 AI', '运营与账号', '运维排查'].sort())

    // 18 张老旧/底层表 100% 仍在配置中保留（绝不删表），仅在 Admin UI 隐藏
    const hiddenSlugs = hidden.map((e) => e.slug).sort()
    expect(hiddenSlugs).toEqual(
      [
        'ai-conversations',
        'ai-messages',
        'client-feedback',
        'company-settings',
        'contracts',
        'folders',
        'mcp-api-keys',
        'media',
        'mp-sessions',
        'need-leads',
        'pricing-plans',
        'pricing-versions',
        'projects',
        'quotes',
        'scenes',
        'service-records',
        'tags',
        'wechat-accounts',
      ].sort(),
    )

    // SiteAnalyticsEvents 必须严格只读：禁止 create / update / delete（即便 admins 也不可删除）
    const analyticsCol = sharedConfig.collections.find((c) => c.slug === 'site-analytics-events')
    expect(analyticsCol).toBeDefined()
    const adminReq = { req: { user: { id: 'a1', collection: 'admins' } } } as never
    const memberReq = {
      req: { user: { id: 'u1', collection: 'users', status: 'active' } },
    } as never
    expect(analyticsCol?.access?.read?.(adminReq)).toBe(true)
    expect(analyticsCol?.access?.read?.(memberReq)).toBe(false)
    expect(analyticsCol?.access?.create?.(adminReq)).toBe(false)
    expect(analyticsCol?.access?.update?.(adminReq)).toBe(false)
    expect(analyticsCol?.access?.delete?.(adminReq)).toBe(false)
    expect(vi.fn).toBeDefined()
  })
})
