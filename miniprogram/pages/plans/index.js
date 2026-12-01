const { request, toast } = require('../../utils/request')
const { ownerNeedToken, ownerNeedRevision } = require('../../utils/identity')
const { planMetaText } = require('../../utils/format')

Page({
  data: { loading: true, error: '', token: '', status: '', answers: null, project: null, metaText: '' },
  onShow() {
    // 自定义组件内的 pageLifetimes 不可靠，切页后由页面主动重算高亮。
    const bar = this.selectComponent && this.selectComponent('owner-tabbar')
    if (bar && bar.sync) bar.sync()
    this.load()
  },
  async load() {
    const token = ownerNeedToken()
    if (!token) {
      this.setData({ loading: false, error: '', token: '', answers: null, project: null, metaText: '' })
      return
    }
    this.setData({ loading: true, error: '' })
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
      const metaText = project
        ? planMetaText(project.community, project.budget, pendingCount, equipment)
        : ''
      this.setData({ loading: false, token, status: data.status || '', answers: data.structured || data.answers || null, project, metaText })
    } catch (error) {
      this.setData({ loading: false, error: error.message || '方案加载失败，请重试' })
    }
  },
  startNeed() {
    wx.navigateTo({ url: '/pages/need/index' })
  },
  async openList() {
    const token = ownerNeedToken()
    if (!token) return toast('先填写一次需求')
    // tabBar 传不了参数：token/revision 从这里读本机草稿再带进去。
    let revision = ownerNeedRevision()
    if (!revision) {
      const data = await request('/need-leads/' + encodeURIComponent(token), { auth: false, silent: true }).catch(() => null)
      revision = (data && data.revision) || ''
    }
    if (!revision) return toast('清单还没同步，请稍后重试')
    wx.navigateTo({
      url: '/pages/need-result/index?token=' + encodeURIComponent(token) + '&revision=' + encodeURIComponent(revision),
    })
  },
  retry() {
    this.load()
  },
})
