const { api, getToken, toast } = require('../../utils/request')
const { syncTabBar, setTabBarHidden } = require('../../utils/tabbar-sync')
const { logout } = require('../../utils/auth')
const { ownerShare } = require('../../utils/identity')
const { captureLaunchTicket, consumePendingWebLogin, scanAndConfirmWebLogin } = require('../../utils/web-login')
const { ADVISOR_WECHAT, copyAdvisorWechat } = require('../../utils/planner-options')
const config = require('../../config')

Page({
  data: {
    me: {},
    loggedIn: false,
    initial: '业',
    version: config.VERSION,
    advisorWechat: ADVISOR_WECHAT,
    editing: false,
    redeeming: false,
    redeemCode: '',
    form: { name: '', phone: '' },
    saving: false,
  },

  updateTabBar() {
    setTabBarHidden(this, this.data.editing || this.data.redeeming)
  },

  onLoad(options) {
    captureLaunchTicket(options)
  },

  onShareAppMessage() {
    return ownerShare()
  },

  onShow() {
    const loggedIn = Boolean(getToken())
    syncTabBar(this)
    this.updateTabBar()
    this.setData({ loggedIn })
    if (!loggedIn) return
    this.load().catch(() => null)
    consumePendingWebLogin()
  },

  async load() {
    const me = await api.get('/me')
    getApp().globalData.me = me
    this.setData({ me, initial: (me.name || '业').slice(0, 1) })
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' })
  },
  openInstallOrders() {
    if (!getToken()) return wx.navigateTo({ url: '/pages/login/index?redirect=' + encodeURIComponent('/pages/install-orders/index') })
    wx.navigateTo({ url: '/pages/install-orders/index' })
  },
  openPlannerHome() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
  copyWechat() {
    copyAdvisorWechat()
  },
  openEdit() {
    this.setData({ editing: true, form: { name: this.data.me.name || '', phone: this.data.me.phone || '' } })
    this.updateTabBar()
  },
  closeEdit() {
    this.setData({ editing: false })
    this.updateTabBar()
  },
  openRedeem() {
    this.setData({ redeeming: true, redeemCode: '' })
    this.updateTabBar()
  },
  closeRedeem() {
    this.setData({ redeeming: false })
    this.updateTabBar()
  },
  onRedeemInput(e) {
    this.setData({ redeemCode: (e.detail.value || '').toUpperCase() })
  },
  async submitRedeem() {
    const code = (this.data.redeemCode || '').trim()
    if (this.data.saving) return
    if (!code) return toast('请输入积分兑换码')
    this.setData({ saving: true })
    try {
      const res = await api.post('/me/redeem', { code })
      toast(res.message || '兑换成功')
      this.setData({ redeeming: false, redeemCode: '' })
      this.updateTabBar()
      await this.load()
    } catch {
      // 请求层已提示
    } finally {
      this.setData({ saving: false })
    }
  },
  async claimTask(e) {
    const taskId = e.currentTarget.dataset.id
    if (!taskId || this.data.saving) return
    this.setData({ saving: true })
    try {
      const res = await api.post('/me/redeem', { taskId })
      toast(res.message || '领取成功')
      this.load()
    } finally {
      this.setData({ saving: false })
    }
  },
  onInput(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value })
  },
  async saveProfile() {
    if (this.data.saving) return
    this.setData({ saving: true })
    try {
      const me = await api.put('/me', this.data.form)
      getApp().globalData.me = me
      this.setData({ me, initial: (me.name || '业').slice(0, 1), editing: false })
      this.updateTabBar()
      toast('已保存')
    } catch {
      // 请求层已提示
    } finally {
      this.setData({ saving: false })
    }
  },
  wechat() {
    if (!this.data.me.wechatBound) return toast('退出后用「微信一键登录」即可绑定')
    wx.showModal({
      title: '解除微信绑定',
      content: '解除后需重新用账号密码绑定，其他微信登录设备会退出登录。',
      confirmColor: '#b91c1c',
      success: async (r) => {
        if (!r.confirm) return
        await api.del('/me/wechat')
        toast('已解除绑定')
        this.load()
      },
    })
  },
  scanWebLogin() {
    if (!getToken()) return this.goLogin()
    scanAndConfirmWebLogin()
  },
  privacy() {
    if (wx.openPrivacyContract) {
      wx.openPrivacyContract({ fail: () => toast('当前微信版本暂不支持打开隐私协议') })
      return
    }
    toast('请在微信公众平台查看《用户隐私保护指引》')
  },
  logout() {
    wx.showModal({ title: '退出登录', content: '确定退出当前账号？', success: (r) => r.confirm && logout() })
  },
})
