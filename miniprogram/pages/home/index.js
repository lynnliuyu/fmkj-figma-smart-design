const { captureLaunchTicket } = require('../../utils/web-login')

/**
 * 兼容旧入口路径：直接平滑进入业主 5 步全屋智能规划台。
 */
Page({
  onLoad(options) {
    captureLaunchTicket(options)
  },
  onShow() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
})
