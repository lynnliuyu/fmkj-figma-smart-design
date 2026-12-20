const { api, setToken, clearToken, getToken } = require('./request')

/**
 * 业主统一登录流程（网页端与小程序账号 100% 互通）：
 * 1. 微信一键登录 / 注册：wx.login → /auth/wechat；
 * 2. 邮箱绑定 / 登录：/auth/bind、/auth/password；
 * 3. 登录成功后直回规划台，不再划分「业主 / 集成商」双端拦路。
 */
function wxCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (r) => (r.code ? resolve(r.code) : reject(new Error('微信登录失败'))),
      fail: () => reject(new Error('微信登录失败')),
    })
  })
}

function saveSession(data) {
  setToken(data.token)
  getApp().globalData.me = data.user
  return data.user
}

async function loginWithWechat() {
  const code = await wxCode()
  const data = await api.post('/auth/wechat', { code }, { auth: false })
  if (data.token) return { user: saveSession(data) }
  return { needBind: true, ticket: data.bindTicket }
}

async function bindAccount(ticket, email, password) {
  return saveSession(await api.post('/auth/bind', { ticket, email, password }, { auth: false }))
}

async function loginWithPassword(email, password) {
  let code = ''
  try {
    code = await wxCode()
  } catch (e) {
    code = ''
  }
  return saveSession(await api.post('/auth/password', { email, password, code }, { auth: false }))
}

async function logout() {
  try {
    await api.post('/auth/logout', {}, { silent: true })
  } catch (e) {
    // 令牌已失效也照常退出
  }
  clearToken()
  getApp().globalData.me = null
  wx.reLaunch({ url: '/pages/plans/index' })
}

function requireLogin() {
  if (getToken()) return true
  wx.reLaunch({ url: '/pages/login/index' })
  return false
}

function guardVendorPage() {
  return requireLogin()
}

module.exports = { loginWithWechat, bindAccount, loginWithPassword, logout, requireLogin, guardVendorPage }
