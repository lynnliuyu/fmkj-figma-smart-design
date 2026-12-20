import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))
vi.mock('@/lib/app-auth', () => ({ appAuth: { getCurrentUser: vi.fn() } }))

import { aggregateAdminOverview, parseOverviewRange, rangeStartIso } from '@/lib/admin-analytics'
import { requireCmsAdminSession } from '@/lib/admin-analytics-auth'
import { sharedConfig } from '@/payload.shared'
import {
  adminProjectRows,
  analyticsEventRows,
  isoAgo,
  makeUsageCustomer,
  makeUsageReport,
  words,
} from '@/test-utils/domain-fixtures'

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
    const iso = isoAgo(nowMs)

    const onlineEvents = analyticsEventRows(
      nowMs,
      `
      o1 | heartbeat | /                         | a | 1
      o2 | heartbeat | /projects/[id]/point-map  | b | 2 | desktop-mac | 1.5.2 | u1
      o3 | pageview  | /download                 | b | 3 | desktop-mac
      `,
    )
    const rangeEvents = analyticsEventRows(
      nowMs,
      `
      e1 | pageview     | /                        | a | 20
      e2 | pageview     | /download                | a | 18
      e3 | download     | /download                | a | 15 | -           | -     | -  | win
      e4 | download     | /download                | c | 14 | -           | -     | -  | mac
      e5 | funnel       | /asset-lab               | b | 10 | desktop-mac | 1.5.2 | u1 | f1
      e6 | funnel       | /projects/[id]/3d        | a | 8  | -           | -     | -  | f2
      e7 | client_error | /projects/[id]/point-map | b | 5  | desktop-mac | 1.5.2 | u1 | err
      `,
      {
        win: { target: 'win-nsis', version: '1.5.2' },
        mac: { target: 'mac-arm64', version: '1.5.2' },
        f1: { step: 'twin3d', durationMs: 1800 },
        f2: { step: 'twin3d', durationMs: 2600 },
        err: { errorSummary: 'Canvas fail for boss@test.com 13800138000' },
      },
    )

    const report = makeUsageReport(
      iso(0),
      {
        totalCustomers: 2,
        activeCustomers7d: 2,
        totalProjects: 4,
        totalSheets: 4,
        zeroPointSheets: 1,
        totalAiMessages: 10,
        totalCreditsConsumed: 15,
        aiErrorCount: 1,
      },
      {
        customers: [
          makeUsageCustomer('u1', '张工', 'zhang@fmkj.top', iso(10), {
            phone: '13800138000',
            aiCredits: 80,
            creditsConsumed: 15,
            projectCount: 3,
            sheetCount: 3,
            pointCount: 24,
            quoteCount: 1,
            conversationCount: 2,
            messageCount: 10,
          }),
          makeUsageCustomer('u2', '李总', 'wx_001@wx.fmkj.local', iso(60), { aiCredits: 3 }),
        ],
        modelStats: [{ model: 'deepseek-flash', calls: 9, credits: 9, autoRoutedCount: 5 }],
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
      },
    )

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
      projects: adminProjectRows(
        nowMs,
        `
        p1 | 金茂府         | u1 | 100 | 10 | 24 | stqh | 0
        p2 | 汤臣一品 500㎡ | u2 | 90  | 60 | 0  | -    | 1
        p3 | 保利天悦       | u1 | 80  | 40 | 12 | s    | 0
        p4 | 润府           | u1 | 70  | 30 | 10 | s    | 0
        `,
      ),
      sheetOwnerById: new Map([['p2', 'u2']]),
    })

    expect(overview.online).toMatchObject({ total: 2, web: 1, desktop: 1 })
    expect(overview.traffic).toMatchObject({ pv: 2, uv: 1 })
    expect(overview.downloads).toMatchObject({ total: 2, windows: 1, macArm64: 1 })
    expect(overview.users).toMatchObject({ wechatUsers: 1, emailUsers: 1 })
    expect(overview.health).toMatchObject({
      median3dLoadMs: 2200,
      aiSuccessRatePct: 90,
      errors24h: 2,
      zeroPointSheets: 1,
    })
    expect(overview.funnel.stages).toHaveLength(6)
    expect(overview.funnel.biggestDrop).not.toBeNull()

    expect(overview.errorStream).toHaveLength(2)
    for (const item of overview.errorStream) {
      for (const pii of ['boss@test.com', 'zhang@fmkj.top', '13800138000', '13911112222']) {
        expect(item.copyText).not.toContain(pii)
      }
    }

    expect(overview.customers.find((c) => c.userId === 'u1')).toMatchObject({
      appVersion: '1.5.2',
      loginMethod: '邮箱',
    })
    expect(overview.customers.find((c) => c.userId === 'u2')).toMatchObject({
      loginMethod: '微信',
      healthStatus: 'stuck_zero',
    })
  })

  it('#604 支持 24h 时间窗、高频报错 Top 10 指纹聚合、8 步宣传漏斗、AI 动作中位/P95 耗时与积分不足拦截', () => {
    const nowMs = Date.parse('2026-12-14T02:00:00.000Z')
    const iso = isoAgo(nowMs)
    const webgl = (errorSummary = 'WebGL context lost') => ({
      errorName: 'WebGLContextLost',
      errorSummary,
      fingerprint: 'fp_aaaa1111bbbb2222',
      source: 'webgl-context-lost',
      aiAction: 'twin3d' as const,
      reasonCode: 'webgl_context_lost',
    })

    expect(parseOverviewRange('24h')).toBe('24h')
    expect(rangeStartIso('24h', nowMs)).toBe(new Date(nowMs - 24 * 3600 * 1000).toISOString())

    const rangeEvents = analyticsEventRows(
      nowMs,
      `
      pv1     | pageview     | /                        | 1 | 120
      pv2     | pageview     | /                        | 2 | 90
      pv3     | pageview     | /download                | 3 | 80
      wx1     | funnel       | /                        | 1 | 75   | -           | - | -  | wx
      dl1     | download     | /download                | 3 | 70   | -           | - | -  | mac
      cr1     | funnel       | /projects/[id]/point-map | 1 | 50   | -           | - | u1 | cr1
      cr2     | funnel       | /projects/[id]/point-map | 2 | 45   | desktop-mac | - | -  | cr2
      ai-ok-1 | funnel       | /projects/[id]/3d        | 1 | 40   | -           | - | u1 | ok1
      ai-ok-2 | funnel       | /projects/[id]/3d        | 2 | 35   | -           | - | -  | ok2
      ai-ok-3 | funnel       | /projects/[id]/3d        | 3 | 30   | desktop-mac | - | -  | ok3
      err-w1  | client_error | /projects/[id]/3d        | 1 | 25   | -           | - | u1 | w1
      err-w2  | client_error | /projects/[id]/3d        | 1 | 20   | -           | - | u1 | w2
      err-w3  | client_error | /projects/[id]/3d        | 2 | 15   | desktop-mac | - | -  | w2
      err-old | client_error | /download                | 9 | 1560 | -           | - | -  | old
      `,
      {
        wx: { step: 'wechat_qr_open', action: 'wechat_qr_open', source: 'home-cta' },
        mac: { target: 'mac-arm64', version: '1.5.2' },
        cr1: {
          step: 'credits_insufficient',
          action: 'credits_insufficient',
          aiAction: 'smart_points',
          reasonCode: '402_insufficient',
        },
        cr2: {
          step: 'credits_insufficient',
          action: 'credits_insufficient',
          aiAction: 'standardize',
          reasonCode: '402_insufficient',
        },
        ok1: { step: 'twin3d', aiAction: 'twin3d', durationMs: 800 },
        ok2: { step: 'twin3d', aiAction: 'twin3d', durationMs: 1200 },
        ok3: { step: 'twin3d', aiAction: 'twin3d', durationMs: 4200 },
        w1: webgl('WebGL context lost for boss@fmkj.top ?token=secret77'),
        w2: webgl(),
        old: {
          errorName: 'OldError',
          errorSummary: 'OldError: should not appear in 24h',
          fingerprint: 'fp_9999888877776666',
        },
      },
    )

    const report = makeUsageReport(
      iso(0),
      { totalAiMessages: 5, totalCreditsConsumed: 10, aiErrorCount: 1 },
      {
        customers: [
          makeUsageCustomer('u1', '张工', 'zhang@fmkj.top', iso(10), {
            phone: '13800138000',
            creditsConsumed: 10,
            pointCount: 12,
            quoteCount: 1,
            conversationCount: 1,
            messageCount: 5,
          }),
        ],
        modelStats: [{ model: 'gemini-4-neon', calls: 5, credits: 10, autoRoutedCount: 2 }],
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
      },
    )

    const overview = aggregateAdminOverview({
      range: '24h',
      nowMs,
      recentOnlineEvents: [],
      rangeEvents,
      report,
      users: [{ id: 'u1', email: 'zhang@fmkj.top', createdAt: iso(110), updatedAt: iso(10) }],
      wechatUserIds: new Set(),
      projects: adminProjectRows(nowMs, 'p1 | 示范别墅 | u1 | 100 | 10 | 12 | stqh | 0'),
      sheetOwnerById: new Map(),
    })

    expect(overview).toMatchObject({ range: '24h', rangeLabel: '今日（24h）' })
    expect(overview.errorFingerprints).toHaveLength(2)
    expect(overview.errorFingerprints[0]).toMatchObject({
      fingerprint: 'fp_aaaa1111bbbb2222',
      count: 3,
      affectedSessions: 2,
      affectedUsers: 1,
      primaryRoute: '/projects/[id]/3d',
    })
    expect(overview.errorFingerprints[0]?.triageMarkdown).toContain('fp_aaaa1111bbbb2222')
    expect(overview.errorFingerprints[0]?.triageMarkdown).not.toContain('boss@fmkj.top')
    expect(overview.errorFingerprints[0]?.triageMarkdown).not.toContain('secret77')

    expect(overview.launchFunnel.stages).toHaveLength(8)
    expect(overview.launchFunnel.stages.map((s) => s.key)).toEqual(
      words('visit download_or_wechat register create_project design_2d quote twin3d share'),
    )
    expect(overview.launchFunnel.stages[0]?.count).toBe(3)
    expect(overview.launchFunnel.stages[1]?.count).toBe(2)
    expect(overview.launchFunnel).toMatchObject({ wechatQrOpenCount: 1, downloadsCount: 1 })

    const twin3dRow = overview.aiActionHealth.find((r) => r.action === 'twin3d')
    expect(twin3dRow).toMatchObject({
      total: 6,
      successRatePct: 50,
      medianMs: 1200,
      p95Ms: 4200,
      topReasonCode: 'webgl_context_lost',
    })
    expect(overview.creditsGuard).toMatchObject({ insufficientCount: 3, affectedUsers: 1 })
    expect(overview.health).toMatchObject({ creditsInsufficientCount: 3, p953dLoadMs: 4200 })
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

    expect(visible.map((e) => e.slug).sort()).toEqual(
      words(
        'admins ai-credit-ledger ai-settings brands categories install-bids install-orders membership-settings products proposal-templates redemption-codes service-partners site-analytics-events users',
      ).sort(),
    )
    expect([...new Set(visible.map((e) => String(e.admin?.group ?? '')))].sort()).toEqual(
      ['产品与模板', '系统与 AI', '装调撮合', '运营与账号', '运维排查'].sort(),
    )
    expect(hidden.map((e) => e.slug).sort()).toEqual(
      words(
        'ai-conversations ai-messages client-feedback company-settings contracts folders mcp-api-keys media mp-sessions need-leads pricing-plans pricing-versions projects quotes scenes service-records tags wechat-accounts',
      ).sort(),
    )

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
