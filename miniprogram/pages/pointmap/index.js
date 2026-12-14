const { api, absUrl, toast } = require('../../utils/request')
const { guardVendorPage } = require('../../utils/auth')
const { scanAndConfirmWebLogin } = require('../../utils/web-login')

/**
 * 2D 点位图只读查看页：
 * 小程序端已全面取消点位编辑交互与写接口调用，保留高清只读看图与设备/房间明细浏览，
 * 并优雅引导前往 Eevee 桌面端进行专业画图与点位调整。
 */
Page({
  data: {
    id: '',
    loading: true,
    projectName: '',
    sheets: [],
    sheetIndex: 0,
    sheetUrl: '',
    legend: [],
    rooms: [],
    summary: { points: 0, rooms: 0, sheets: 0 },
    tab: 'legend',
  },

  onLoad(query) {
    if (!guardVendorPage()) return
    this.setData({ id: query.id || '' })
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  async load() {
    if (!this.data.id) {
      this.setData({ loading: false })
      return
    }
    try {
      const d = await api.get('/projects/' + this.data.id + '/point-map', { scope: 'all' })
      const projectName = (d.project && d.project.name) || '点位图预览'
      wx.setNavigationBarTitle({ title: projectName + ' · 只读' })
      const sheets = (d.sheets || []).map((s) =>
        Object.assign({}, s, { imageUrl: s.url ? absUrl(s.url) : '' }),
      )
      const safeIndex = Math.min(this.data.sheetIndex || 0, Math.max(0, sheets.length - 1))
      this.setData({
        loading: false,
        projectName,
        sheets,
        sheetIndex: safeIndex,
        sheetUrl: sheets[safeIndex] ? sheets[safeIndex].imageUrl : '',
        legend: (d.legend || []).map((l) => Object.assign({}, l, { icon: absUrl(l.marker) })),
        rooms: (d.rooms || []).map((r) =>
          Object.assign({}, r, {
            linesText: (r.lines || []).map((l) => l.type.name + '×' + l.count).join('  '),
          }),
        ),
        summary: d.summary || { points: 0, rooms: 0, sheets: sheets.length },
      })
    } catch {
      this.setData({ loading: false })
    }
  },

  onSheetTab(e) {
    const index = Number(e.currentTarget.dataset.index)
    const sheet = this.data.sheets[index]
    if (!sheet) return
    this.setData({ sheetIndex: index, sheetUrl: sheet.imageUrl || '' })
  },

  onTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab })
  },

  previewImage() {
    const urls = this.data.sheets.map((s) => s.imageUrl).filter(Boolean)
    if (!urls.length) return toast('当前暂无可预览的平面底图')
    wx.previewImage({ current: this.data.sheetUrl || urls[0], urls })
  },

  scanWebLogin() {
    scanAndConfirmWebLogin()
  },
})
