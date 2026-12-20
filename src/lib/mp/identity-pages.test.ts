import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

/**
 * 纯 B2C 业主导航与兼容重定向（Issue #791）：
 * 已取消旧「我是业主 / 我是集成商」双身份二选一拦路页，
 * 全面默认业主视角并守住自定义导航可达性、登录态保护与安全边界。
 */
const IDENTITY_KEY = 'fmkj_mp_identity'

function harness(storage = new Map<string, unknown>(), route = '') {
  const guardVendorPage = vi.fn(() => Boolean(storage.get('fmkj_mp_token')))
  const scanAndConfirmWebLogin = vi.fn()
  const loginWithWechat = vi.fn()
  const toast = vi.fn()
  const request = vi.fn()
  const wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    reLaunch: vi.fn(),
    switchTab: vi.fn(),
    navigateTo: vi.fn(),
  }
  const load = (path: string) => {
    let config: Record<string, any> = {}
    const mod = { exports: {} as Record<string, any> }
    const code = readFileSync(new URL(`../../../miniprogram/${path}`, import.meta.url), 'utf8')
    const component = { setData: (patch: object) => Object.assign(config.data, patch) }
    runInNewContext(code, {
      Page: (c: typeof config) => {
        config = { ...c, data: { ...(c.data ?? {}) }, setData: component.setData }
      },
      Component: (c: typeof config) => {
        config = {
          ...(c.methods ?? {}),
          data: { ...(c.data ?? {}) },
          setData: component.setData,
        }
      },
      App: (c: typeof config) => {
        config = { ...c, data: { ...(c.data ?? {}) } }
      },
      require: (id: string) => {
        if (id.endsWith('utils/identity')) {
          const identity = { exports: {} }
          runInNewContext(
            readFileSync(
              new URL('../../../miniprogram/utils/identity.js', import.meta.url),
              'utf8',
            ),
            { wx, module: identity },
          )
          return identity.exports
        }
        return {
          getToken: () => String(storage.get('fmkj_mp_token') ?? ''),
          request,
          guardVendorPage,
          loginWithWechat,
          syncTabBar: vi.fn(),
          setTabBarHidden: vi.fn(),
          toast,
          captureLaunchTicket: vi.fn(),
          consumePendingWebLogin: vi.fn(),
          scanAndConfirmWebLogin,
          ADVISOR_WECHAT: '智能玩家-L宇',
          ADVISOR_REVIEW_HINT: '建议花 ¥20 请专属顾问 1 对 1 审方案、改报价',
          copyAdvisorWechat: vi.fn(),
          VERSION: '1.0.0',
          BASE_URL: 'http://127.0.0.1:3000',
        }
      },
      wx: { ...wx, showToast: toast },
      getCurrentPages: () => (route ? [{ route }] : []),
      console,
      module: mod,
      exports: mod.exports,
    })
    return Object.keys(mod.exports).length ? mod.exports : config
  }
  return { wx, storage, load, guardVendorPage, scanAndConfirmWebLogin, loginWithWechat, request }
}

describe('小程序纯 B2C 业主导航与兼容层 (#791)', () => {
  it('默认即业主身份，无需二选一拦路', () => {
    const { storage, load } = harness()
    const identity = load('utils/identity.js')
    expect(identity.getIdentity()).toBe('owner')
    expect(identity.isOwner()).toBe(true)
    identity.setIdentity('owner')
    expect(storage.get(IDENTITY_KEY)).toBe('owner')
    expect(identity.homeFor()).toBe('/pages/plans/index')
  })

  it('底部导航统一为业主 4 项：规划 / 我的方案 / 顾问 / 我的', () => {
    const { load } = harness()
    const identity = load('utils/identity.js')
    expect(identity.tabsFor().map((t: { text: string }) => t.text)).toEqual([
      '规划',
      '我的方案',
      '顾问',
      '我的',
    ])
  })

  it('冷启动直达业主规划首页，历史 home / identity 入口平滑重定向不拦路', () => {
    const first = harness()
    first.load('app.js').onLaunch({})
    expect(first.wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/plans/index' })

    const oldHome = harness()
    oldHome.load('pages/home/index.js').onShow()
    expect(oldHome.wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/plans/index' })

    const oldIdentity = harness()
    oldIdentity.load('pages/identity/index.js').onLoad({})
    expect(oldIdentity.wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/plans/index' })
  })

  it('自定义 tabBar 对原生 Tab 调 switchTab，对非原生页调 reLaunch', () => {
    const { load, wx } = harness(new Map(), 'pages/plans/index')
    const bar = load('custom-tab-bar/index.js')
    bar.render()
    expect(bar.data.hidden).toBe(false)
    expect(bar.data.selected).toBe(0)

    bar.switchTab({ currentTarget: { dataset: { path: 'pages/projects/index' } } })
    expect(wx.switchTab).toHaveBeenLastCalledWith({ url: '/pages/projects/index' })

    bar.switchTab({ currentTarget: { dataset: { path: 'pages/advisor/index' } } })
    expect(wx.reLaunch).toHaveBeenLastCalledWith({ url: '/pages/advisor/index' })
  })

  it('顾问信息刷新失败时保留已加载电话，并可重试', async () => {
    const { load, request } = harness()
    request
      .mockResolvedValueOnce({ company: { phone: '4008001234' } })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ company: {} })
    const page = load('pages/advisor/index.js')
    await page.onShow()
    await page.onShow()
    expect(page.data.company).toEqual({ phone: '4008001234' })
    expect(page.data.error).toBeTruthy()
    await page.load()
    expect(page.data.company).toEqual({})
    expect(page.data.error).toBe('')
  })

  it('业主 4 项导航全部可达（非原生 tabBar 页均挂有 owner-tabbar 组件）', () => {
    const read = (path: string) =>
      readFileSync(new URL(`../../../miniprogram/${path}`, import.meta.url), 'utf8')
    const app = JSON.parse(read('app.json'))
    const nativeList = new Set<string>(app.tabBar.list.map((t: { pagePath: string }) => t.pagePath))
    const ownerTabs: { pagePath: string }[] = harness().load('utils/identity.js').tabsFor()
    expect(ownerTabs).toHaveLength(4)

    for (const tab of ownerTabs) {
      if (nativeList.has(tab.pagePath)) continue
      const wxml = read(`${tab.pagePath}.wxml`)
      expect(wxml, `${tab.pagePath} 缺少页面内导航`).toMatch(/<owner-tabbar[^>]*id="owner-tabbar"/)
      const json = JSON.parse(read(`${tab.pagePath}.json`))
      expect(json.usingComponents?.['owner-tabbar']).toBe('/custom-tab-bar/index')
    }
  })

  it('登录页失败和等待绑定时停留在登录页，成功后回到规划台', async () => {
    const { load, wx, loginWithWechat } = harness()
    const login = load('pages/login/index.js')
    loginWithWechat
      .mockRejectedValueOnce(new Error('登录失败'))
      .mockResolvedValueOnce({ needBind: true, ticket: 'tk' })
      .mockResolvedValueOnce({ user: {} })
    await login.onWechat()
    await login.onWechat()
    expect(login.data.mode).toBe('bind')
    expect(wx.reLaunch).not.toHaveBeenCalled()
    await login.onWechat()
    expect(wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/plans/index' })
  })

  it('未登录我的页拦截扫码并引导登录', () => {
    const { load, wx, scanAndConfirmWebLogin } = harness()
    const mine = load('pages/mine/index.js')
    mine.onShow()
    expect(mine.data.loggedIn).toBe(false)
    mine.scanWebLogin()
    expect(scanAndConfirmWebLogin).not.toHaveBeenCalled()
    expect(wx.navigateTo).toHaveBeenCalledWith({ url: '/pages/login/index' })
  })

  it('重复点击当前 Tab 保持原地，切换高亮与 hidden 状态正常', () => {
    const { load, wx } = harness(new Map(), 'pages/mine/index')
    const bar = load('custom-tab-bar/index.js')
    bar.sync('pages/mine/index')
    expect(bar.data.selected).toBe(3)
    bar.switchTab({ currentTarget: { dataset: { path: 'pages/mine/index' } } })
    expect(wx.switchTab).not.toHaveBeenCalled()
    expect(wx.reLaunch).not.toHaveBeenCalled()
    bar.setCovered(true)
    expect(bar.data.covered).toBe(true)
    bar.setCovered(false)
    expect(bar.data.covered).toBe(false)
  })
})
