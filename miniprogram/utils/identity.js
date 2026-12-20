const IDENTITY_KEY = 'fmkj_mp_identity'
const OWNER = 'owner'
const VENDOR = 'vendor'
const NEED_TOKEN_KEY = 'fmkj_need_token'
const NEED_DRAFT_KEY = 'fmkj_need_draft_v2'

/**
 * 自 Issue #791 起小程序全面转向纯 B2C 业主 5 步一站式体验：
 * - 不再弹出身份二选一拦路页，默认即业主视角，网页端与小程序账号 100% 互通。
 */
const getIdentity = () => OWNER
const setIdentity = () => {
  try {
    wx.setStorageSync(IDENTITY_KEY, OWNER)
  } catch (e) {
    // ignore storage error
  }
}
const isOwner = () => true

const OWNER_TABS = [
  { pagePath: 'pages/plans/index', text: '规划', icon: 'home' },
  { pagePath: 'pages/projects/index', text: '我的方案', icon: 'projects' },
  { pagePath: 'pages/advisor/index', text: '顾问', icon: 'chat' },
  { pagePath: 'pages/mine/index', text: '我的', icon: 'mine' },
]

const tabsFor = () => OWNER_TABS
const homeFor = () => '/pages/plans/index'

/** 历史需求单 token（平滑兼容老用户）。 */
const ownerNeedToken = () => {
  const draft = wx.getStorageSync(NEED_DRAFT_KEY)
  if (draft && typeof draft.token === 'string' && draft.token) return draft.token
  const token = wx.getStorageSync(NEED_TOKEN_KEY)
  return typeof token === 'string' ? token : ''
}

const clearOwnerNeedToken = (token) => {
  if (wx.getStorageSync(NEED_TOKEN_KEY) === token) wx.removeStorageSync(NEED_TOKEN_KEY)
  const draft = wx.getStorageSync(NEED_DRAFT_KEY)
  if (draft?.token === token) {
    wx.setStorageSync(NEED_DRAFT_KEY, { ...draft, token: '', revision: '', pending: null, confirmed: -1 })
  }
}

const ownerShare = (opts) => ({
  title: (opts && opts.title) || '繁梦空间 · 免费生成全屋智能 2D 点位与报价',
  path: (opts && opts.path) || '/pages/plans/index',
})

module.exports = {
  IDENTITY_KEY,
  OWNER,
  VENDOR,
  OWNER_TABS,
  getIdentity,
  setIdentity,
  isOwner,
  tabsFor,
  homeFor,
  ownerNeedToken,
  clearOwnerNeedToken,
  ownerShare,
}
