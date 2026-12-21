const { api, absUrl, toast } = require('../../utils/request')
const { requireLogin } = require('../../utils/auth')
const {
  ADVISOR_WECHAT,
  ADVISOR_REVIEW_HINT,
  TWIN3D_HINT,
  LIGHTING_OPTIONS,
  MODULE_TOGGLES,
  ECOSYSTEM_OPTIONS,
  LAYER_LABELS,
  MODULE_COLORS,
  formatYuan,
  copyAdvisorWechat,
} = require('../../utils/planner-options')
const config = require('../../config')

function matchCandidates(deviceType, catalog, ecosystem) {
  const aliases = {
    'switch-3': ['switch-3'],
    'switch-2': ['switch-2'],
    'ap-node': ['ap-node', 'ceiling-ap'],
    'ceiling-ap': ['ceiling-ap', 'ap-node'],
    gateway: ['gateway', 'touch-panel'],
  }
  const allowed = aliases[deviceType] || [deviceType]
  const matches = (catalog || []).filter((item) => {
    const dt = String(item.deviceType || '').toLowerCase()
    return allowed.some((a) => dt === a || dt.includes(a))
  })
  const ecoRe =
    ecosystem === 'mijia'
      ? /米家|小米|xiaomi|mijia/i
      : ecosystem === 'aqara'
        ? /aqara|绿米/i
        : ecosystem === 'apple'
          ? /apple|homekit|aqara/i
          : /华为|鸿蒙|hilink/i
  return matches.slice().sort((a, b) => {
    const am = ecoRe.test((a.brand || '') + ' ' + (a.name || '')) ? 1 : 0
    const bm = ecoRe.test((b.brand || '') + ' ' + (b.name || '')) ? 1 : 0
    if (am !== bm) return bm - am
    return (a.priceYuan || 0) - (b.priceYuan || 0)
  })
}

Page({
  data: {
    projectId: '',
    loading: true,
    saving: false,
    error: '',
    state: null,
    catalog: [],
    sheetUrl: '',
    roomNodes: [],
    pointNodes: [],
    visiblePointCount: 0,
    categoryChips: [],
    enabledCategories: [],
    quoteLines: [],
    totalDisplay: '待选型',
    lightingOptions: LIGHTING_OPTIONS,
    moduleToggles: MODULE_TOGGLES,
    ecosystemOptions: ECOSYSTEM_OPTIONS,
    advisorWechat: ADVISOR_WECHAT,
    advisorReviewHint: ADVISOR_REVIEW_HINT,
    twin3dHint: TWIN3D_HINT,
    sharePath: '',
    swapLine: null,
    swapCandidates: [],
    copyingTpwd: false,
  },

  onLoad(query) {
    const projectId = (query && query.projectId) || ''
    this.setData({ projectId })
  },

  onShow() {
    if (!requireLogin()) return
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  onShareAppMessage() {
    const st = this.data.state
    const title = st ? st.projectName + ' · 智能家居 2D 点位与报价' : '繁梦空间全屋智能方案'
    if (this.data.sharePath) {
      return {
        title,
        path:
          '/pages/webview/index?title=' +
          encodeURIComponent(title) +
          '&path=' +
          encodeURIComponent(this.data.sharePath),
      }
    }
    return {
      title,
      path: '/pages/planner/index?projectId=' + encodeURIComponent(this.data.projectId),
    }
  },

  applyPlannerData(state, catalog) {
    const w = state.sheetWidth || 1000
    const h = state.sheetHeight || 680
    const roomNodes = (state.rooms || []).map((r) => ({
      id: r.id,
      name: r.name,
      style:
        'left:' +
        Math.max(0, (r.x / w) * 100).toFixed(2) +
        '%;top:' +
        Math.max(0, (r.y / h) * 100).toFixed(2) +
        '%;width:' +
        Math.min(100, (r.width / w) * 100).toFixed(2) +
        '%;height:' +
        Math.min(100, (r.height / h) * 100).toFixed(2) +
        '%;',
    }))

    const allPoints = state.points || []
    const allCounts = {}
    allPoints.forEach((p) => {
      allCounts[p.moduleKey] = (allCounts[p.moduleKey] || 0) + 1
    })
    const presentCategories = Array.isArray(state.presentCategories) && state.presentCategories.length
      ? state.presentCategories
      : Object.keys(allCounts).filter((k) => allCounts[k] > 0)
    const enabledCategories = Array.isArray(state.enabledCategories)
      ? state.enabledCategories
      : presentCategories.slice()
    const enabledSet = {}
    enabledCategories.forEach((k) => {
      enabledSet[k] = true
    })

    const categoryChips = presentCategories.map((k) => ({
      key: k,
      label: LAYER_LABELS[k] || k,
      color: MODULE_COLORS[k] || '#2563eb',
      count: allCounts[k] || 0,
      checked: Boolean(enabledSet[k]),
    }))

    const visiblePoints = allPoints.filter((p) => Boolean(enabledSet[p.moduleKey]))
    const pointNodes = visiblePoints.map((p) => ({
      id: p.id,
      code: p.code,
      moduleKey: p.moduleKey,
      style:
        'left:' +
        (p.rx * 100).toFixed(2) +
        '%;top:' +
        (p.ry * 100).toFixed(2) +
        '%;background:' +
        (MODULE_COLORS[p.moduleKey] || '#2563eb') +
        ';',
    }))

    const quoteLines = ((state.quote && state.quote.lines) || []).map((l) => ({
      ...l,
      color: MODULE_COLORS[l.moduleKey] || '#2563eb',
      imageAbs: l.imageUrl ? absUrl(l.imageUrl) : '',
      unitDisplay: l.unitPriceYuan != null ? formatYuan(l.unitPriceYuan) : '待选型',
      subtotalDisplay: l.subtotalYuan != null ? formatYuan(l.subtotalYuan) : '待选型',
    }))

    wx.setNavigationBarTitle({ title: state.projectName || '2D 点位与报价' })
    this.setData({
      loading: false,
      error: '',
      state,
      catalog: catalog || this.data.catalog,
      roomNodes,
      pointNodes,
      visiblePointCount: visiblePoints.length,
      categoryChips,
      enabledCategories,
      quoteLines,
      totalDisplay: state.quoteTotal > 0 ? formatYuan(state.quoteTotal) : '待选型',
    })
  },

  async load() {
    if (!this.data.projectId) {
      this.setData({ loading: false, error: '缺少方案 ID' })
      return
    }
    try {
      const [plannerRes, mapRes] = await Promise.all([
        api.get('/planner/' + encodeURIComponent(this.data.projectId), null, { silent: true }),
        api.get('/projects/' + encodeURIComponent(this.data.projectId) + '/point-map', { scope: 'all' }, { silent: true }).catch(() => null),
      ])
      const sheetUrl = mapRes && mapRes.sheets && mapRes.sheets[0] && mapRes.sheets[0].url ? absUrl(mapRes.sheets[0].url) : ''
      this.setData({ sheetUrl })
      this.applyPlannerData(plannerRes.state, plannerRes.catalog)
    } catch (err) {
      this.setData({ loading: false, error: (err && err.message) || '方案加载失败' })
    }
  },

  selectLayer(e) {
    const key = e.currentTarget.dataset.key || 'all'
    this.setData({ activeLayer: key })
    if (this.data.state) this.applyPlannerData(this.data.state, this.data.catalog)
  },

  previewSheet() {
    if (!this.data.sheetUrl) return toast('当前暂无底图，可在上方切换方案生成点位')
    wx.previewImage({ current: this.data.sheetUrl, urls: [this.data.sheetUrl] })
  },

  async sendPlannerUpdate(payload, successMsg) {
    if (this.data.saving || !this.data.state) return
    this.setData({ saving: true })
    try {
      const res = await api.put('/planner/' + encodeURIComponent(this.data.projectId), payload, { silent: true })
      this.applyPlannerData(res.state, res.catalog)
      getApp().touchData()
      toast(successMsg)
    } catch (err) {
      if (err && err.status === 409 && err.code === 'CONFIRM_OVERWRITE_POINTS' && !payload.confirmOverwrite) {
        wx.showModal({
          title: '确认覆盖现有图纸点位',
          content: err.message || '当前图纸包含手工或 AI 点位，确认按新配置重新布设吗？',
          confirmText: '确认覆盖',
          success: (r) => {
            if (r.confirm) {
              this.sendPlannerUpdate(Object.assign({}, payload, { confirmOverwrite: true }), successMsg)
            }
          },
        })
        return
      }
      toast((err && err.message) || '保存失败，请稍后重试')
    } finally {
      this.setData({ saving: false })
    }
  },

  onToggleCategory(e) {
    const key = e.currentTarget.dataset.key
    if (!this.data.state || !key || this.data.saving) return
    const prev = this.data.enabledCategories || []
    const exists = prev.indexOf(key) !== -1
    const next = exists ? prev.filter((k) => k !== key) : prev.concat([key])
    this.sendPlannerUpdate(
      { enabledCategories: next },
      exists ? '已隐藏该类别并同步报价' : '已恢复显示该类别并同步报价',
    )
  },

  onSwitchLighting(e) {
    const key = e.currentTarget.dataset.key
    if (!this.data.state || (key !== 'no_main_light' && key !== 'main_light')) return
    this.sendPlannerUpdate(
      { modules: Object.assign({}, this.data.state.modules, { lightingMode: key }) },
      '已切换并同步至云端报价',
    )
  },

  onToggleModule(e) {
    const key = e.currentTarget.dataset.key
    if (!this.data.state || !key) return
    const next = Object.assign({}, this.data.state.modules, { [key]: !this.data.state.modules[key] })
    this.sendPlannerUpdate({ modules: next }, '已更新模块并同步写库')
  },

  onSwitchEcosystem(e) {
    const key = e.currentTarget.dataset.key
    if (!this.data.state || !key) return
    this.sendPlannerUpdate(
      { modules: Object.assign({}, this.data.state.modules, { ecosystem: key }) },
      '已切换生态并同步点位选型',
    )
  },

  openSwap(e) {
    const deviceType = e.currentTarget.dataset.type
    const line = this.data.quoteLines.find((l) => l.deviceType === deviceType)
    if (!line || !this.data.state) return
    const cands = matchCandidates(deviceType, this.data.catalog, this.data.state.modules.ecosystem).map((c) => ({
      ...c,
      imageAbs: c.imageUrl ? absUrl(c.imageUrl) : '',
      priceDisplay: c.priceYuan > 0 ? formatYuan(c.priceYuan) : '待定价',
      selected: c.id === line.productId,
    }))
    this.setData({ swapLine: line, swapCandidates: cands })
  },

  closeSwap() {
    this.setData({ swapLine: null, swapCandidates: [] })
  },

  selectSwapProduct(e) {
    const pid = e.currentTarget.dataset.id
    const line = this.data.swapLine
    if (!pid || !line) return
    this.closeSwap()
    this.sendPlannerUpdate(
      { swap: { deviceType: line.deviceType, productId: pid } },
      '已更换商品并同步点位与报价',
    )
  },

  async copyTaobaoTpwd(e) {
    const pid = e.currentTarget.dataset.id
    if (!pid || this.data.copyingTpwd) return
    this.setData({ copyingTpwd: true })
    try {
      const res = await api.get('/products/' + encodeURIComponent(pid) + '/tb-tpwd', null, { silent: true })
      const code = (res && (res.tpwd || res.text)) || ''
      if (!code) return toast('当前商品暂无可用口令')
      wx.setClipboardData({
        data: code,
        success: () => toast('已复制淘宝口令，打开淘宝即可查看'),
      })
    } catch {
      toast('暂时无法获取淘宝口令')
    } finally {
      this.setData({ copyingTpwd: false })
    }
  },

  hintJdWeb() {
    toast('京东参考链接请在网页版方案详情中点击查看')
  },

  copySummary() {
    const st = this.data.state
    if (!st) return
    const q = st.quote
    const lines = [
      st.projectName + '（' + q.lightingLabel + ' · ' + q.ecosystemLabel + '）',
      '共 ' + (st.rooms || []).length + ' 个空间 · ' + q.totalPoints + ' 个点位 · ' + q.totalDevices + ' 件设备',
      '已定价参考总额：' + (st.quoteTotal > 0 ? formatYuan(st.quoteTotal) : '待选型') + (q.pendingLineCount > 0 ? '（另有 ' + q.pendingLineCount + ' 项待选型）' : ''),
    ]
    ;(q.lines || []).forEach((l) => {
      lines.push('- ' + l.deviceLabel + '：' + l.productName + ' × ' + l.quantity + '（' + (l.subtotalYuan != null ? formatYuan(l.subtotalYuan) : '待选型') + '）')
    })
    wx.setClipboardData({
      data: lines.join('\n'),
      success: () => toast('已复制方案摘要，可直接粘贴转发'),
    })
  },

  async copyShareLink() {
    try {
      const res = await api.post('/projects/' + encodeURIComponent(this.data.projectId) + '/share', {})
      const path = res && res.share && res.share.path
      if (!path) return toast('分享链接暂不可用')
      this.setData({ sharePath: path })
      wx.setClipboardData({
        data: config.BASE_URL + path,
        success: () => toast('已复制只读方案链接'),
      })
    } catch {
      // 错误已提示
    }
  },

  copyWechat() {
    copyAdvisorWechat()
  },

  goInstallOrder() {
    wx.navigateTo({ url: '/pages/install-order/index?projectId=' + encodeURIComponent(this.data.projectId) })
  },
})
