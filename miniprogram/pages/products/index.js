const { guardVendorPage } = require('../../utils/auth')
const { syncTabBar } = require('../../utils/tabbar-sync')

Page({
  data: { authorized: false },
  onShow() {
    this.setData({ authorized: guardVendorPage() })
    if (this.data.authorized) syncTabBar(this)
  },
  onReachBottom() {
    this.selectComponent('#list')?.loadMore()
  },
  onPullDownRefresh() {
    const list = this.selectComponent('#list')
    if (!list) return wx.stopPullDownRefresh()
    list.reload().finally(() => wx.stopPullDownRefresh())
  },
  open(e) {
    wx.navigateTo({ url: '/pages/product/index?id=' + e.detail.id })
  },
})
