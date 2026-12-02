const { request } = require('../../utils/request')
const { ownerShare } = require('../../utils/identity')

Page({
  data: { company: null, error: '', loading: false },
  onShow() {
    const bar = this.selectComponent && this.selectComponent('#owner-tabbar')
    if (bar && bar.sync) bar.sync()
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
  call() {
    const phone = this.data.company && this.data.company.phone
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) })
  },
})
