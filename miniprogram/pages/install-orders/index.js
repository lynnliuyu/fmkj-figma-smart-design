const { api, toast } = require('../../utils/request')
const { requireLogin } = require('../../utils/auth')
const { ORDER_STATUS_LABELS, formatYuan } = require('../../utils/planner-options')

const STATUS_BADGES = {
  open: 'badge-brand',
  matched: 'badge-success',
  in_progress: 'badge-warning',
  completed: 'badge-success',
  closed: '',
}

Page({
  data: {
    loading: true,
    orders: [],
  },

  onShow() {
    if (!requireLogin()) return
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  async load() {
    this.setData({ loading: true })
    try {
      const res = await api.get('/install-orders', null, { silent: true })
      const orders = ((res && res.orders) || []).map((o) => ({
        ...o,
        statusLabel: ORDER_STATUS_LABELS[o.status] || o.status,
        statusBadge: STATUS_BADGES[o.status] || '',
        modeLabel: o.procurementMode === 'full_managed' ? '全托管代买' : '设备自购',
        budgetDisplay: o.budgetYuan ? formatYuan(o.budgetYuan) : '面议',
        canClose: o.status === 'open',
        bids: (o.bids || []).map((b) => ({
          ...b,
          priceDisplay: b.proposedPriceYuan ? formatYuan(b.proposedPriceYuan) : '待报价',
        })),
      }))
      this.setData({ orders, loading: false })
    } catch (err) {
      this.setData({ loading: false })
      toast((err && err.message) || '加载安装单失败')
    }
  },

  closeOrder(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.showModal({
      title: '关闭安装需求单',
      content: '关闭后服务商将不再看到该需求，确定关闭吗？',
      confirmColor: '#b91c1c',
      success: async (r) => {
        if (!r.confirm) return
        try {
          await api.put('/install-orders/' + encodeURIComponent(id), { status: 'closed' })
          toast('需求单已关闭')
          this.load()
        } catch {
          // 错误已提示
        }
      },
    })
  },

  openPlanner(e) {
    const pid = e.currentTarget.dataset.projectId
    if (!pid) return
    wx.navigateTo({ url: '/pages/planner/index?projectId=' + encodeURIComponent(pid) })
  },

  goHome() {
    wx.reLaunch({ url: '/pages/plans/index' })
  },
})
