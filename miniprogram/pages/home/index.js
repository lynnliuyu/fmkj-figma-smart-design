const { getIdentity, isOwner } = require('../../utils/identity')
const { guardVendorPage } = require('../../utils/auth')
const { captureLaunchTicket } = require('../../utils/web-login')

/**
 * 轻量入口分流页（兼容旧微信码与默认启动路径）：
 * - 未选身份 → 身份选择页
 * - 业主 → 我的方案页
 * - 集成商（已登录）→ 平滑 switchTab 至「AI 助手」主入口
 */
Page({
  onLoad(options) {
    captureLaunchTicket(options)
  },
  onShow() {
    if (!getIdentity()) {
      wx.reLaunch({ url: '/pages/identity/index' })
      return
    }
    if (isOwner()) {
      wx.reLaunch({ url: '/pages/plans/index' })
      return
    }
    if (!guardVendorPage()) return
    wx.switchTab({ url: '/pages/ai/index' })
  },
})
