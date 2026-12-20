const { getToken } = require('./utils/request')
const { captureLaunchTicket, consumePendingWebLogin } = require('./utils/web-login')
const { setTabBarHidden } = require('./utils/tabbar-sync')

App({
  globalData: {
    me: null,
    /** 方案或安装单修改后加一，列表页 onShow 据此刷新 */
    dataVersion: 0,
    pending: null,
    /** 微信扫一扫电脑网页登录二维码携带的待确认票据 */
    pendingLoginTicket: '',
    /** 首页暂存的模块化方案选择（新建项目后立即落库） */
    pendingModules: null,
  },
  onLaunch(options) {
    captureLaunchTicket(options, this)
    this.setupPrivacyAuthorization()
    if (!options?.path || options.path === 'pages/home/index' || options.path === 'pages/identity/index') {
      wx.reLaunch({ url: '/pages/plans/index' })
    }
    const update = wx.getUpdateManager && wx.getUpdateManager()
    if (update) {
      update.onUpdateReady(() => {
        wx.showModal({
          title: '发现新版本',
          content: '新版本已准备好，是否重启使用？',
          success: (r) => r.confirm && update.applyUpdate(),
        })
      })
    }
  },
  onShow(options) {
    const ticket = captureLaunchTicket(options, this)
    if (ticket && getToken()) {
      setTimeout(() => consumePendingWebLogin(), 300)
    }
  },
  setupPrivacyAuthorization() {
    if (!wx.onNeedPrivacyAuthorization) return
    wx.onNeedPrivacyAuthorization((resolve) => {
      const pages = getCurrentPages()
      const page = pages[pages.length - 1]
      const popup = page && page.selectComponent && page.selectComponent('#privacy-popup')
      if (popup && popup.request) {
        setTabBarHidden(page, true)
        popup.request((result) => {
          setTabBarHidden(page, false)
          resolve(result)
        })
        return
      }
      if (wx.requirePrivacyAuthorize) {
        wx.requirePrivacyAuthorize({
          success: () => resolve({ event: 'agree' }),
          fail: () => resolve({ event: 'disagree' }),
        })
        return
      }
      resolve({ event: 'disagree' })
    })
  },
  touchData() {
    this.globalData.dataVersion += 1
  },
})
