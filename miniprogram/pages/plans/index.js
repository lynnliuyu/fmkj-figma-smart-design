const { request, toast } = require('../../utils/request')
const { ownerNeedToken, clearOwnerNeedToken, ownerShare } = require('../../utils/identity')
const { planMetaText } = require('../../utils/format')

Page({
  data: { loading: true, error: '', expired: false, token: '', status: '', houseText: '', project: null, metaText: '' },
  onShow() {
    // 自定义组件内的 pageLifetimes 不可靠，切页后由页面主动重算高亮。
    const bar = this.selectComponent && this.selectComponent('#owner-tabbar')
    if (bar && bar.sync) bar.sync()
    this.load()
  },
  onShareAppMessage: ownerShare,
  async load() {
    const token = ownerNeedToken()
    if (!token) {
      this.setData({ loading: false, error: '', token: '', status: '', houseText: '', project: null, metaText: '' })
      return
    }
    this.setData({ loading: true, error: '', expired: false })
    try {
      const data = await request('/need-leads/' + encodeURIComponent(token), { auth: false, silent: true })
      const projectId = data.projectId || ''
      const project = projectId
        ? await request('/owner/project/' + encodeURIComponent(projectId), {
            auth: false,
            silent: true,
            headers: { Authorization: 'Bearer ' + token },
          }).then((r) => r.project).catch(() => null)
        : null
      // 费用构成取需求单的计价快照：budget 是 totals.total（设备小计 + 安装合计），
      // 只有 equipment 为 0 且有待查价时才是「人工费」（#242）。
      const pricing = (data && data.pricing) || {}
      const pendingCount = Array.isArray(pricing.pendingPrice) ? pricing.pendingPrice.length : 0
      const equipment = Number(pricing.totals && pricing.totals.equipment) || 0
      const matchesEstimate = pricing.totals?.total != null && Number(project?.budget) === Number(pricing.totals.total)
      const metaText = project
        ? planMetaText(project.community, project.budget, matchesEstimate ? pendingCount : 0, equipment)
        : ''
      const house = data.answers?.house || data.structured?.house
      const houseText = house ? [
        house.type === 'villa' ? '别墅' : house.type === 'duplex' ? '复式' : house.type === 'flat' ? '平层' : '',
        house.bedrooms > 0 ? house.bedrooms + ' 室' : '',
        house.livingRooms > 0 ? house.livingRooms + ' 厅' : '',
        house.area > 0 ? house.area + '㎡' : '',
      ].filter(Boolean).join(' · ') : ''
      this.setData({ loading: false, token, status: data.status || '', houseText, project, metaText })
    } catch (error) {
      if (error.status === 404) {
        clearOwnerNeedToken(token)
        this.setData({ loading: false, expired: true, token: '', project: null, houseText: '', metaText: '' })
      } else {
        this.setData({ loading: false, error: error.message || '方案加载失败，请重试' })
      }
    }
  },
  startNeed() {
    wx.navigateTo({ url: '/pages/need/index' })
  },
  editNeed() {
    const token = ownerNeedToken()
    if (token) wx.navigateTo({ url: '/pages/need/index?detail=1&token=' + encodeURIComponent(token) })
  },
  openQuote() {
    wx.navigateTo({ url: '/pages/owner-quote/index' })
  },
  openList() {
    const token = ownerNeedToken()
    if (!token) return toast('先填写一次需求')
    wx.navigateTo({ url: '/pages/need-result/index?token=' + encodeURIComponent(token) })
  },
  retry() {
    this.load()
  },
})
