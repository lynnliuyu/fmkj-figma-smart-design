const { request } = require('../../utils/request')
const { ownerShare } = require('../../utils/identity')
const { syncTabBar } = require('../../utils/tabbar-sync')
const { ADVISOR_WECHAT, ADVISOR_REVIEW_HINT, copyAdvisorWechat } = require('../../utils/planner-options')

Page({
  data: {
    company: null,
    error: '',
    loading: false,
    advisorWechat: ADVISOR_WECHAT,
    advisorReviewHint: ADVISOR_REVIEW_HINT,
  },
  onShow() {
    syncTabBar(this)
    return this.load()
  },
  onShareAppMessage: ownerShare,
  async load() {
    if (this.data.loading) return
    this.setData({ loading: true })
    try {
      const data = await request('/company', { auth: false, silent: true })
      this.setData({ company: data.company || {}, error: '' })
    } catch {
      this.setData({ error: '暂时无法刷新顾问信息' })
    } finally {
      this.setData({ loading: false })
    }
  },
  copyWechat() {
    copyAdvisorWechat()
  },
  call() {
    const phone = this.data.company && this.data.company.phone
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) })
  },
})
