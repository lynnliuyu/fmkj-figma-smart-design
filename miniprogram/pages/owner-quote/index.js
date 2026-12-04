const { request } = require('../../utils/request')
const { ownerNeedToken, ownerShare } = require('../../utils/identity')
const { date, yuan } = require('../../utils/format')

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
      this.setData({
        loading: false,
        quote: quote ? {
          ...quote,
          date: quote.updatedAt ? date(quote.updatedAt) : '',
          totalText: yuan(quote.total),
          discountText: yuan(-quote.discount),
          items: (quote.items || []).map((item) => ({ ...item, priceText: yuan(item.price) })),
          fees: (quote.fees || []).map((item) => ({ ...item, amountText: yuan(item.amount) })),
        } : null,
      })
    } catch (error) {
      this.setData({ loading: false, error: error.message || '报价加载失败，请重试。' })
    }
  },
  openList() {
    const token = ownerNeedToken()
    if (token) wx.navigateTo({ url: '/pages/need-result/index?token=' + encodeURIComponent(token) })
  },
  editNeed() {
    const token = ownerNeedToken()
    if (token) wx.navigateTo({ url: '/pages/need/index?detail=1&token=' + encodeURIComponent(token) })
  },
})
