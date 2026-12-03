const { request } = require('../../utils/request')
const { ownerNeedToken, ownerShare } = require('../../utils/identity')

Page({
  data: { loading: true, quote: null, error: '' },
  onLoad() {
    this.load()
  },
  onShareAppMessage: ownerShare,
  async load() {
    const token = ownerNeedToken()
    this.setData({ loading: true, error: '', quote: null })
    if (!token) {
      this.setData({ loading: false, error: '找不到这份需求，请返回我的方案。' })
      return
    }
    try {
      const draft = await request('/need-leads/' + encodeURIComponent(token), { auth: false, silent: true })
      if (!draft.projectId) {
        this.setData({ loading: false })
        return
      }
      const { quote } = await request('/owner/project/' + encodeURIComponent(draft.projectId) + '/quote', {
        auth: false, silent: true, headers: { Authorization: 'Bearer ' + token },
      })
      this.setData({ loading: false, quote: quote ? { ...quote, date: quote.updatedAt.slice(0, 10) } : null })
    } catch (error) {
      this.setData({ loading: false, error: error.message || '报价加载失败，请重试。' })
    }
  },
  editNeed() {
    const token = ownerNeedToken()
    if (token) wx.navigateTo({ url: '/pages/need/index?detail=1&token=' + encodeURIComponent(token) })
  },
})
