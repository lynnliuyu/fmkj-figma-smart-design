/**
 * 历史身份选择页（Issue #791）：
 * 已取消 B 端二选一拦路页，平滑重定向至业主 5 步规划首页。
 */
Page({
  onLoad() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
  onShow() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
})
