const { toast } = require('../../utils/request')
const { ownerNeedToken, ownerShare } = require('../../utils/identity')

Page({
  data: { token: '' },
  onLoad() {
    this.open()
  },
  onShow() {
    const bar = this.selectComponent && this.selectComponent('#owner-tabbar')
    if (bar && bar.sync) bar.sync()
    this.setData({ token: ownerNeedToken() })
  },
  onShareAppMessage: ownerShare,
  open() {
    const token = ownerNeedToken()
    if (!token || this._opening) return
    this._opening = true
    wx.navigateTo({
      url: '/pages/need-result/index?token=' + encodeURIComponent(token),
      fail: () => toast('无法打开清单，请重试'),
      complete: () => { this._opening = false },
    })
  },
  startNeed() {
    wx.navigateTo({ url: '/pages/need/index' })
  },
})
