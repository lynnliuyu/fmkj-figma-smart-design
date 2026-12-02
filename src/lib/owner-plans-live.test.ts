import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/**
 * #242 二轮验收：真实小程序运行时必须带得上业主令牌。
 *
 * 之前只测了 format.js，回放脚本又用自写 fetch 手动加 Authorization，
 * 于是漏掉了 `miniprogram/utils/request.js` 丢弃 `opts.headers` 的问题：
 * plans 页在真实运行时恒 401 → project 为 null → metaText 恒为空。
 *
 * 这里直接执行**真实的** miniprogram/utils/request.js 与 pages/plans/index.js，
 * 只把 wx.request 换成可控桩：既能断言实际发出的请求头，也能模拟后端 401。
 */
type Sent = { url: string; method: string; header: Record<string, string> }
type Reply = { statusCode: number; data: unknown }

const read = (p: string) => readFileSync(new URL(`../../miniprogram/${p}`, import.meta.url), 'utf8')

/** 真实 utils/request.js，只桩掉 config 与 wx。 */
function loadRequest(wx: Record<string, unknown>) {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(read('utils/request.js'), {
    module,
    exports: module.exports,
    require: (id: string) =>
      id.endsWith('/config') ? { BASE_URL: 'http://127.0.0.1:1', API_PREFIX: '/mp/v1' } : {},
    wx,
    console,
    setTimeout,
    clearTimeout,
  })
  return module.exports as {
    request: (path: string, opts?: Record<string, unknown>) => Promise<any>
    getToken: () => string
  }
}

/** 真实 pages/plans/index.js，连带它 require 的 request.js 与 format.js。 */
function loadPlans(wx: Record<string, unknown>, token = 'owner-token-123') {
  const requestModule = loadRequest(wx)
  const formatModule = { exports: {} as Record<string, any> }
  runInNewContext(read('utils/format.js'), { module: formatModule, exports: formatModule.exports })
  let page: Record<string, any> = {}
  runInNewContext(read('pages/plans/index.js'), {
    Page: (config: Record<string, any>) => {
      page = { ...config, data: { ...(config.data ?? {}) } }
      page.setData = (patch: Record<string, unknown>) => Object.assign(page.data, patch)
    },
    require: (id: string) => {
      if (id.endsWith('/request')) return requestModule
      if (id.endsWith('/identity')) {
        return {
          ownerNeedToken: () => token,
          clearOwnerNeedToken: (old: string) =>
            (wx.removeStorageSync as (key: string) => void)(old),
        }
      }
      if (id.endsWith('/format')) return formatModule.exports
      return {}
    },
    wx,
    getApp: () => ({ globalData: {}, touchData: () => {} }),
    console,
    setTimeout,
    clearTimeout,
  })
  return page
}

/** 造一个记录请求并回固定响应的 wx.request。 */
function recorder(reply: (url: string, header: Record<string, string>) => Reply) {
  const sent: Sent[] = []
  const wx = {
    getStorageSync: () => '',
    setStorageSync: () => {},
    removeStorageSync: () => {},
    request: (options: any) => {
      sent.push({ url: options.url, method: options.method, header: options.header })
      const result = reply(options.url, options.header)
      if (result.statusCode >= 200 && result.statusCode < 300) {
        options.success?.(result)
        return
      }
      // 真实 request.js 在非 2xx 时走 success 分支判状态码；这里两种都喂，保持行为一致
      options.success?.(result)
    },
    showToast: () => {},
    reLaunch: () => {},
    navigateTo: () => {},
    navigateBack: () => {},
  }
  return { sent, wx }
}

const OK = (data: unknown): Reply => ({ statusCode: 200, data: { ok: true, data } })
const needPayload = (pending: number, equipment: number, total: number) => ({
  status: 'converted',
  revision: 'rev-1',
  projectId: 'proj-1',
  pricing: {
    totals: { equipment, install: 3708, total },
    pendingPrice: Array.from({ length: pending }, (_, i) => ({ deviceType: `d${i}` })),
  },
})

describe('我的方案页真实运行时', () => {
  it('真实 request.js 会把调用方传入的 Authorization 头发出去', async () => {
    const { sent, wx } = recorder(() => OK({ ok: true }))
    const { request } = loadRequest(wx)
    await request('/owner/project/abc', {
      auth: false,
      silent: true,
      headers: { Authorization: 'Bearer owner-token-123' },
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.header.Authorization).toBe('Bearer owner-token-123')
    expect(sent[0]!.header['Content-Type']).toBe('application/json')
  })

  it('header（单数）同样透传', async () => {
    const { sent, wx } = recorder(() => OK({ ok: true }))
    const { request } = loadRequest(wx)
    await request('/owner/project/abc', {
      auth: false,
      silent: true,
      header: { Authorization: 'Bearer single' },
    })
    expect(sent[0]!.header.Authorization).toBe('Bearer single')
  })

  it('调用方头部优先于自动令牌，不互相覆盖成空', async () => {
    const sent: Sent[] = []
    const wx = {
      getStorageSync: (key: string) => (key === 'fmkj_mp_token' ? 'staff-token' : ''),
      setStorageSync: () => {},
      removeStorageSync: () => {},
      request: (options: any) => {
        sent.push({ url: options.url, method: options.method, header: options.header })
        options.success?.(OK({}))
      },
      showToast: () => {},
      reLaunch: () => {},
    }
    const { request } = loadRequest(wx)
    await request('/owner/project/abc', {
      silent: true,
      headers: { Authorization: 'Bearer owner' },
    })
    expect(sent[0]!.header.Authorization).toBe('Bearer owner')
  })

  it('不带额外头时，登录态令牌照旧生效（无副作用）', async () => {
    const sent: Sent[] = []
    const wx = {
      getStorageSync: (key: string) => (key === 'fmkj_mp_token' ? 'staff-token' : ''),
      setStorageSync: () => {},
      removeStorageSync: () => {},
      request: (options: any) => {
        sent.push({ url: options.url, method: options.method, header: options.header })
        options.success?.(OK({}))
      },
      showToast: () => {},
      reLaunch: () => {},
    }
    const { request } = loadRequest(wx)
    await request('/projects')
    expect(sent[0]!.header.Authorization).toBe('Bearer staff-token')
  })

  it('真实 plans/index.js 驱动出三态 metaText，且业主请求带了令牌', async () => {
    const cases = [
      { pending: 3, equipment: 0, total: 3708, expected: '人工费约 ¥3,708（不含待查价设备）' },
      { pending: 1, equipment: 15000, total: 18708, expected: '合计约 ¥18,708（不含待查价设备）' },
      { pending: 0, equipment: 15500, total: 19208, expected: '预算约 ¥19,208' },
    ]
    for (const c of cases) {
      const { sent, wx } = recorder((url) =>
        url.includes('/need-leads/')
          ? OK(needPayload(c.pending, c.equipment, c.total))
          : OK({
              project: {
                id: 'proj-1',
                name: '需求单 2026-12-01 3室',
                community: '',
                budget: c.total,
              },
            }),
      )
      const page = loadPlans(wx)
      await page.load()
      const ownerCall = sent.find((s) => s.url.includes('/owner/project/'))
      expect(ownerCall, '必须请求业主项目详情').toBeTruthy()
      expect(ownerCall!.header.Authorization).toBe('Bearer owner-token-123')
      expect(page.data.project).not.toBeNull()
      expect(page.data.project.name).toBe('需求单 2026-12-01 3室')
      expect(page.data.metaText).toBe(c.expected)
    }
  })

  it('项目预算被顾问修改后不再使用快照的人工费标签', async () => {
    const { wx } = recorder((url) =>
      url.includes('/need-leads/')
        ? OK(needPayload(3, 0, 3708))
        : OK({ project: { budget: 8000, community: '青禾花园' } }),
    )
    const page = loadPlans(wx)
    await page.load()
    expect(page.data.metaText).toBe('青禾花园 · 预算约 ¥8,000')
  })

  it('草稿显示户型概要，404 清理失效令牌并进入重填状态', async () => {
    const { wx } = recorder(() =>
      OK({
        status: 'draft',
        answers: { house: { type: 'flat', bedrooms: 1, livingRooms: 1, area: 60 } },
      }),
    )
    const page = loadPlans(wx)
    await page.load()
    expect(page.data.houseText).toBe('平层 · 1 室 · 1 厅 · 60㎡')
    const expired = recorder(() => ({ statusCode: 404, data: { ok: false } })).wx
    const removed: string[] = []
    const expiredPage = loadPlans({
      ...expired,
      removeStorageSync: (key: string) => removed.push(key),
    })
    await expiredPage.load()
    expect(removed).toEqual(['owner-token-123'])
    expect(expiredPage.data).toMatchObject({ expired: true, token: '', error: '' })
  })

  it('反向验证：业主详情 401 时 project 为 null、metaText 为空（旧行为）', async () => {
    const { wx } = recorder((url) =>
      url.includes('/need-leads/')
        ? OK(needPayload(1, 15000, 18708))
        : { statusCode: 401, data: { ok: false, error: '需求单凭证无效' } },
    )
    const page = loadPlans(wx)
    await page.load()
    expect(page.data.project).toBeNull()
    expect(page.data.metaText).toBe('')
  })
})
