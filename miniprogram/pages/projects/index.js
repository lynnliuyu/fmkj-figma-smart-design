const { api, getToken } = require('../../utils/request')
const { syncTabBar } = require('../../utils/tabbar-sync')
const { ownerShare } = require('../../utils/identity')
const decorate = require('../../utils/decorate')

Page({
  data: {
    loggedIn: false,
    q: '',
    items: [],
    page: 1,
    hasMore: false,
    total: 0,
    loading: true,
  },
  version: -1,

  onShareAppMessage: ownerShare,

  onShow() {
    syncTabBar(this)
    const loggedIn = Boolean(getToken())
    this.setData({ loggedIn })
    if (!loggedIn) {
      this.setData({ loading: false, items: [], total: 0 })
      return
    }
    const v = getApp().globalData.dataVersion
    if (v !== this.version || !this.data.items.length) {
      this.version = v
      this.reload()
    }
  },
  onPullDownRefresh() {
    if (!getToken()) return wx.stopPullDownRefresh()
    this.reload().finally(() => wx.stopPullDownRefresh())
  },
  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) this.load(this.data.page + 1)
  },
  reload() {
    return this.load(1)
  },
  async load(page) {
    const { q } = this.data
    const requestId = (this.requestId || 0) + 1
    this.requestId = requestId
    this.setData({ loading: true })
    try {
      const d = await api.get('/projects', { q, status: 'all', page, limit: 20 })
      if (this.requestId !== requestId) return
      const items = (d.items || []).map(decorate.project)
      this.setData({
        items: page === 1 ? items : this.data.items.concat(items),
        page,
        hasMore: Boolean(d.hasMore),
        total: d.total || items.length,
      })
    } finally {
      if (this.requestId === requestId) this.setData({ loading: false })
    }
  },
  onQuery(e) {
    this.setData({ q: e.detail.value })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.reload(), 350)
  },
  clearQuery() {
    this.setData({ q: '' })
    this.reload()
  },
  open(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/planner/index?projectId=' + encodeURIComponent(id) })
  },
  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' })
  },
  startNew() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
})
