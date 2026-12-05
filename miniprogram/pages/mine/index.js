const { api, toast } = require('../../utils/request')
const { syncTabBar, setTabBarHidden } = require('../../utils/tabbar-sync')
const { requireLogin, logout } = require('../../utils/auth')
const { isOwner, ownerShare } = require('../../utils/identity')
const { captureLaunchTicket, consumePendingWebLogin, scanAndConfirmWebLogin } = require('../../utils/web-login')
const { getMeta } = require('../../utils/meta')
const config = require('../../config')

Page({
  data: { me: {}, guest: true, identityLabel: '', initial: '', companyName: '', pluginCount: 0, host: '', version: config.VERSION, editing: false, redeeming: false, redeemCode: '', form: { name: '', phone: '' }, saving: false },

  /** 编辑资料 / 兑换抽屉打开时隐藏悬浮 Dock */
  updateTabBar() {
    setTabBarHidden(this, this.data.editing || this.data.redeeming)
  },

  openNeed() {
    wx.navigateTo({ url: '/pages/need/index' })
  },

  switchIdentity() {
    // 带 switch=1：这是用户主动要换身份，身份页不能按「已存身份」把人送回去。
    wx.navigateTo({ url: '/pages/identity/index?switch=1' })
  },

  onLoad(options) {
    this.setData({ guest: isOwner() })
    captureLaunchTicket(options)
  },

  onShareAppMessage() {
    return isOwner() ? ownerShare() : { title: '繁梦空间', path: '/pages/home/index' }
  },

  onShow() {
    const guest = isOwner()
    syncTabBar(this)
    this.updateTabBar()
    this.setData({ guest, identityLabel: guest ? '业主版' : '集成商版' })
    if (guest) return
    if (!requireLogin()) return
    this.setData({ host: config.BASE_URL.replace(/^https?:\/\//, '') })
    this.load().catch(() => null)
    consumePendingWebLogin()
  },

  async load() {
    const me = await api.get('/me')
    getApp().globalData.me = me
    this.setData({ me, initial: (me.name || '?').slice(0, 1) })
    getMeta()
      .then((m) => {
        this.meta = m
        this.setData({ companyName: m.company.name, pluginCount: m.plugins.length })
      })
      .catch(() => null)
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
    if (!code) return toast('请输入兑换码')
    this.setData({ saving: true })
    try {
      const res = await api.post('/me/redeem', { code })
      toast(res.message || '兑换成功')
      this.setData({ redeeming: false, redeemCode: '' })
      this.updateTabBar()
      await this.load()
    } catch {
      // 请求层已提示失败，保留兑换抽屉供重试。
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
      this.setData({ me, initial: (me.name || '?').slice(0, 1), editing: false })
      this.updateTabBar()
      toast('已保存')
    } catch {
      // 请求层已提示失败，保留表单供重试。
    } finally {
      this.setData({ saving: false })
    }
  },

  wechat() {
    if (!this.data.me.wechatBound) return toast('退出后用「微信一键登录」即可绑定')
    wx.showModal({
      title: '解除微信绑定',
      content: '解除后需要重新用账号密码绑定，其他用微信登录的设备会退出登录。',
      confirmColor: '#a51d24',
      success: async (r) => {
        if (!r.confirm) return
        await api.del('/me/wechat')
        toast('已解除绑定')
        this.load()
      },
    })
  },
  scanWebLogin() {
    if (isOwner()) return
    scanAndConfirmWebLogin()
  },
  company() {
    const c = this.meta && this.meta.company
    if (!c) return
    wx.showModal({
      title: c.name,
      content: [c.slogan, c.phone && '电话：' + c.phone, c.email && '邮箱：' + c.email, c.address && '地址：' + c.address].filter(Boolean).join('\n') || '在网页版「设置」里填写公司抬头和联系方式',
      showCancel: false,
    })
  },
  privacy() {
    if (wx.openPrivacyContract) {
      wx.openPrivacyContract({ fail: () => toast('当前微信版本暂不支持打开隐私协议') })
      return
    }
    toast('请在微信公众平台查看《用户隐私保护指引》')
  },
  plugins() {
    const list = (this.meta && this.meta.plugins) || []
    wx.showModal({ title: '已启用插件', content: list.map((p) => p.name).join('\n') || '没有启用的插件', showCancel: false })
  },
  logout() {
    wx.showModal({ title: '退出登录', content: '确定退出当前账号？', success: (r) => r.confirm && logout() })
  },
})
