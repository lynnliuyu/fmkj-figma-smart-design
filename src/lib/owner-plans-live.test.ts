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

/** 真实 pages/plans/index.js（Issue #791 业主 5 步规划首页），连带它 require 的 request.js 与 planner-options.js。 */
function loadPlans(
  wx: Record<string, unknown>,
  opts: { token?: string; legacyToken?: string } = {},
) {
  const token = opts.token ?? 'member-token-123'
  const legacyToken = opts.legacyToken ?? 'owner-token-123'
  const requestModule = loadRequest({
    ...wx,
    getStorageSync: (key: string) =>
      key === 'fmkj_mp_token'
        ? token
        : ((wx.getStorageSync as (k: string) => unknown)?.(key) ?? ''),
  })
  const plannerOptions = { exports: {} as Record<string, any> }
  runInNewContext(read('utils/planner-options.js'), {
    module: plannerOptions,
    exports: plannerOptions.exports,
    wx,
  })
  const formatModule = { exports: {} as Record<string, any> }
  runInNewContext(read('utils/format.js'), { module: formatModule, exports: formatModule.exports })
  const decorateModule = { exports: {} as Record<string, any> }
  runInNewContext(read('utils/decorate.js'), {
    module: decorateModule,
    exports: decorateModule.exports,
    require: () => formatModule.exports,
  })
  let page: Record<string, any> = {}
  runInNewContext(read('pages/plans/index.js'), {
    Page: (config: Record<string, any>) => {
      page = { ...config, data: { ...(config.data ?? {}) } }
      page.setData = (patch: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(patch)) {
          if (k.includes('.')) {
            const [head, tail] = k.split('.')
            page.data[head!] = { ...(page.data[head!] ?? {}), [tail!]: v }
          } else {
            page.data[k] = v
          }
        }
      }
    },
    require: (id: string) => {
      if (id.endsWith('/request')) return requestModule
      if (id.endsWith('/identity')) {
        return {
          ownerNeedToken: () => legacyToken,
          ownerShare: () => ({ title: '繁梦空间', path: '/pages/plans/index' }),
        }
      }
      if (id.endsWith('/tabbar-sync')) return { syncTabBar: () => {} }
      if (id.endsWith('/planner-options')) return plannerOptions.exports
      if (id.endsWith('/decorate')) return decorateModule.exports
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

  it('真实 plans/index.js 拉取云端最近方案并携带登录令牌', async () => {
    const { sent, wx } = recorder(() =>
      OK({
        items: [
          {
            id: 'proj-1',
            name: '观云府 118㎡',
            community: '观云府',
            budget: 19208,
            status: 'active',
          },
        ],
      }),
    )
    const page = loadPlans(wx)
    await page.loadRecentProjects()
    const projCall = sent.find((s) => s.url.includes('/projects'))
    expect(projCall, '必须请求云端项目列表').toBeTruthy()
    expect(projCall!.header.Authorization).toBe('Bearer member-token-123')
    expect(page.data.recentProjects).toHaveLength(1)
    expect(page.data.recentProjects[0].displayName).toBe('观云府 118㎡')
  })

  it('plans/index.js 上传识图后不硬编码 confirmOverwrite，遇 409 弹窗确认后再重试', async () => {
    const putBodies: unknown[] = []
    let putCalls = 0
    const modals: Array<{ title: string }> = []
    const navigated: string[] = []
    const wx = {
      getStorageSync: () => '',
      setStorageSync: () => {},
      removeStorageSync: () => {},
      showLoading: () => {},
      hideLoading: () => {},
      showToast: () => {},
      showModal: (o: any) => {
        modals.push({ title: o.title })
        o.success?.({ confirm: true })
      },
      navigateTo: (o: any) => navigated.push(o.url),
      uploadFile: (o: any) => o.success?.({ statusCode: 200, data: JSON.stringify({ ok: true }) }),
      request: (options: any) => {
        if (options.url.endsWith('/projects') && options.method === 'POST') {
          options.success?.(OK({ id: 'proj-new' }))
          return
        }
        if (options.url.includes('/planner/proj-new') && options.method === 'PUT') {
          putCalls += 1
          putBodies.push(options.data)
          if (putCalls === 1) {
            options.success?.({
              statusCode: 409,
              data: {
                ok: false,
                code: 'CONFIRM_OVERWRITE_POINTS',
                error: '识图已导入点位，请确认是否覆盖',
              },
            })
            return
          }
          options.success?.(OK({ state: { projectId: 'proj-new', quoteId: 'q-1' } }))
          return
        }
        options.success?.(OK({}))
      },
    }
    const page = loadPlans(wx)
    page.setData({ tempImagePath: '/tmp/plan.png', projectName: '观云府' })
    await page.createAndGenerate()
    expect(putCalls).toBe(2)
    expect((putBodies[0] as Record<string, unknown>).confirmOverwrite).toBeUndefined()
    expect((putBodies[1] as Record<string, unknown>).confirmOverwrite).toBe(true)
    expect(modals).toHaveLength(1)
    expect(navigated).toEqual(['/pages/planner/index?projectId=proj-new'])
  })

  it('plans/index.js 保留历史快估清单跳转兼容', () => {
    const navigated: string[] = []
    const page = loadPlans(
      {
        getStorageSync: () => '',
        setStorageSync: () => {},
        removeStorageSync: () => {},
        request: () => {},
        showToast: () => {},
        navigateTo: (o: any) => navigated.push(o.url),
      },
      { legacyToken: 'legacy-tok-9' },
    )
    page.openLegacyList()
    expect(navigated).toEqual(['/pages/need-result/index?token=legacy-tok-9'])
  })

  it('反向验证：loadRecentProjects 失败时安全回落空列表不崩溃', async () => {
    const { wx } = recorder(() => ({
      statusCode: 500,
      data: { ok: false, error: 'server error' },
    }))
    const page = loadPlans(wx)
    await page.loadRecentProjects()
    expect(page.data.recentProjects).toEqual([])
  })
})
