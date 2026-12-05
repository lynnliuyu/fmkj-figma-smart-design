const { api, absUrl, upload, toast } = require('../../utils/request')
const { yuan } = require('../../utils/format')
const { getMeta, typeGroups } = require('../../utils/meta')
const { pickImage } = require('../../utils/pick')
const { guardVendorPage } = require('../../utils/auth')

const MIN_SCALE = 1
const MAX_SCALE = 5
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

Page({
  data: {
    id: '',
    loading: true,
    readOnly: false,
    smartSelect: false,
    isLandscape: false,
    fullscreen: false,
    sheets: [],
    sheetIndex: 0,
    sheetUrl: '',
    imageReady: false,
    imageError: false,
    areasOnSheet: [],
    pointsOnSheet: [],
    legend: [],
    rooms: [],
    summary: null,
    totalText: '',
    quoteTitle: '',
    scope: 'all',
    scopes: [],
    scopeIndex: 0,
    scale: 1,
    scaleText: '100%',
    panX: 0,
    panY: 0,
    sheetW: 360,
    sheetH: 240,
    viewH: 520,
    markerSize: 20,
    showLabels: false,
    tab: 'legend',
    mode: 'view',
    placeType: null,
    selectedId: '',
    typeSheet: false,
    typeSheetFor: 'place',
    groups: [],
  },
  map: null,
  ratio: 1,
  gesture: null,
  justDragged: false,

  onLoad(query) {
    if (!guardVendorPage()) return
    this.setData({ id: query.id })
    this.computeViewport(false)
    getMeta()
      .then((m) =>
        this.setData({
          scopes: m.pointScopes,
          groups: typeGroups(m).map((g) => Object.assign({}, g, { types: g.types.map((t) => Object.assign({}, t, { icon: absUrl(t.marker) })) })),
        }),
      )
      .catch(() => null)
    this.load()
  },

  onResize(res) {
    const size = (res && res.size) || null
    this.computeViewport(this.data.fullscreen, size ? size.windowWidth : undefined, size ? size.windowHeight : undefined)
  },

  computeViewport(fullscreen, customW, customH) {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const winW = customW || win.windowWidth || 390
    const winH = customH || win.windowHeight || 780
    const isLandscape = false
    const availW = fullscreen ? winW : Math.max(1, winW - 26)
    // 竖版下大幅拉高画布工作区上下高度（约占可视高度 68%，至少 480px；全屏时占满 100% 屏幕高度）
    const availH = fullscreen ? winH : Math.max(480, Math.round(winH * 0.68))
    const sheetW = Math.min(availW, availH * this.ratio)
    const sheetH = sheetW / this.ratio
    this.setData({
      isLandscape,
      fullscreen,
      viewH: availH,
      sheetW,
      sheetH,
      scale: 1,
      scaleText: '100%',
      panX: 0,
      panY: 0,
      markerSize: 20,
    })
  },

  async load() {
    try {
      const d = await api.get('/projects/' + this.data.id + '/point-map', { scope: this.data.scope })
      this.map = d
      wx.setNavigationBarTitle({ title: d.project.name })
      this.setData({
        loading: false,
        readOnly: d.readOnly,
        smartSelect: d.smartSelect,
        sheets: d.sheets,
        legend: d.legend.map((l) => Object.assign({}, l, { icon: absUrl(l.marker), subtotalText: yuan(l.subtotal) })),
        rooms: d.rooms.map((r) => Object.assign({}, r, { subtotalText: yuan(r.subtotal), linesText: r.lines.map((l) => l.type.name + '×' + l.count).join('  ') })),
        summary: d.summary,
        totalText: yuan(d.summary.total),
        quoteTitle: d.quote ? d.quote.title : '',
      })
      this.showSheet(Math.min(this.data.sheetIndex, Math.max(0, d.sheets.length - 1)))
    } catch (e) {
      this.setData({ loading: false })
    }
  },

  showSheet(i) {
    const s = this.map && this.map.sheets[i]
    if (!s) {
      this.sheetId = ''
      this.setData({ sheetIndex: 0, sheetUrl: '', imageReady: false, imageError: false, areasOnSheet: [], pointsOnSheet: [] })
      return
    }
    const sheetUrl = absUrl(s.url)
    const changedSheet = s.id !== this.sheetId
    const changedImage = sheetUrl !== this.data.sheetUrl
    this.sheetId = s.id
    if ((changedSheet || changedImage) && !sheetUrl) {
      this.ratio = 3 / 2
      this.computeViewport(this.data.fullscreen)
    }
    this.setData({
      sheetIndex: i,
      sheetUrl,
      ...(changedImage || !sheetUrl ? { imageReady: !sheetUrl, imageError: false } : {}),
      ...(changedSheet ? { selectedId: '', placeType: null, mode: 'view' } : {}),
      areasOnSheet: this.map.areas
        .filter((a) => a.sheetId === s.id)
        .map((a) => ({ id: a.id, name: a.name, left: a.x0 * 100, top: a.y0 * 100, width: (a.x1 - a.x0) * 100, height: (a.y1 - a.y0) * 100 })),
      pointsOnSheet: this.map.points
        .filter((p) => p.sheetId === s.id && p.rx !== null && p.ry !== null)
        .map((p) => ({ id: p.id, left: p.rx * 100, top: p.ry * 100, color: p.type.color, name: p.type.name, icon: absUrl(p.type.marker) })),
    })
  },

  onImageLoad(e) {
    if (e.currentTarget.dataset.url !== this.data.sheetUrl) return
    const { width, height } = e.detail
    if (!(width > 0 && height > 0)) return this.onImageError(e)
    this.ratio = width / height
    this.computeViewport(this.data.fullscreen)
    this.setData({ imageReady: true, imageError: false })
  },

  onImageError(e) {
    if (e.currentTarget.dataset.url !== this.data.sheetUrl) return
    this.setData({ imageReady: false, imageError: true })
  },

  applyScale(nextScale, nextPanX, nextPanY) {
    const s = Math.round(clamp(nextScale, MIN_SCALE, MAX_SCALE) * 100) / 100
    const maxPanX = Math.max(80, Math.abs((this.data.sheetW * s) - this.data.sheetW) / 2 + 120)
    const maxPanY = Math.max(140, Math.abs((this.data.sheetH * s) - this.data.viewH) / 2 + 160)
    const panX = Math.round(clamp(nextPanX !== undefined ? nextPanX : this.data.panX, -maxPanX, maxPanX))
    const panY = Math.round(clamp(nextPanY !== undefined ? nextPanY : this.data.panY, -maxPanY, maxPanY))
    // 缩放时稍微反向收敛点位图标尺寸，避免放大 3–4 倍时图标过大遮挡户型图
    const markerSize = Math.round(clamp(20 / Math.pow(s, 0.35), 12, 22))
    this.setData({
      scale: s,
      scaleText: Math.round(s * 100) + '%',
      panX,
      panY,
      markerSize,
    })
  },
  zoomIn() {
    this.applyScale(this.data.scale + 0.5)
  },
  zoomOut() {
    this.applyScale(this.data.scale - 0.5)
  },
  zoomFit() {
    this.applyScale(1, 0, 0)
  },
  toggleFullscreen() {
    this.computeViewport(!this.data.fullscreen)
  },
  toggleLabels() {
    this.setData({ showLabels: !this.data.showLabels })
  },

  /* ---------- 双指捏合缩放与单指拖拽平移 ---------- */

  onTouchStart(e) {
    const touches = e.touches || []
    if (touches.length >= 2) {
      const dx = touches[1].clientX - touches[0].clientX
      const dy = touches[1].clientY - touches[0].clientY
      this.gesture = {
        type: 'pinch',
        startDist: Math.max(10, Math.hypot(dx, dy)),
        startScale: this.data.scale,
        startPanX: this.data.panX,
        startPanY: this.data.panY,
        startMidX: (touches[0].clientX + touches[1].clientX) / 2,
        startMidY: (touches[0].clientY + touches[1].clientY) / 2,
      }
      this.justDragged = true
    } else if (touches.length === 1) {
      this.gesture = {
        type: 'pan',
        startX: touches[0].clientX,
        startY: touches[0].clientY,
        startPanX: this.data.panX,
        startPanY: this.data.panY,
        moved: false,
      }
    }
  },

  onTouchMove(e) {
    const g = this.gesture
    const touches = e.touches || []
    if (!g) return
    if (touches.length >= 2) {
      const dx = touches[1].clientX - touches[0].clientX
      const dy = touches[1].clientY - touches[0].clientY
      const dist = Math.max(10, Math.hypot(dx, dy))
      const midX = (touches[0].clientX + touches[1].clientX) / 2
      const midY = (touches[0].clientY + touches[1].clientY) / 2
      const baseScale = g.type === 'pinch' ? g.startScale : this.data.scale
      const baseDist = g.type === 'pinch' ? g.startDist : dist
      const nextScale = clamp(baseScale * (dist / baseDist), MIN_SCALE, MAX_SCALE)
      const panX = (g.startPanX || 0) + (midX - (g.startMidX || midX))
      const panY = (g.startPanY || 0) + (midY - (g.startMidY || midY))
      this.justDragged = true
      this.applyScale(nextScale, panX, panY)
      return
    }
    if (g.type === 'pan' && touches.length === 1) {
      const dx = touches[0].clientX - g.startX
      const dy = touches[0].clientY - g.startY
      if (!g.moved && Math.hypot(dx, dy) > 5) {
        g.moved = true
        this.justDragged = true
      }
      if (g.moved) {
        this.applyScale(this.data.scale, g.startPanX + dx, g.startPanY + dy)
      }
    }
  },

  onTouchEnd(e) {
    const touches = e.touches || []
    if (touches.length === 0) {
      this.gesture = null
      setTimeout(() => {
        this.justDragged = false
      }, 60)
    }
  },
  onSheetTab(e) {
    this.showSheet(Number(e.currentTarget.dataset.index))
  },
  onScope(e) {
    const i = Number(e.detail.value)
    this.setData({ scopeIndex: i, scope: this.data.scopes[i].value })
    this.load()
  },
  onTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab })
  },

  /* ---------- 放置 / 移动 ---------- */

  openTypeSheet() {
    if (!this.data.sheets.length) return toast('请先上传户型图')
    this.setData({ typeSheet: true, typeSheetFor: 'place' })
  },
  closeTypeSheet() {
    this.setData({ typeSheet: false })
  },
  onPickType(e) {
    const t = e.currentTarget.dataset.type
    if (this.data.typeSheetFor === 'place') this.setData({ typeSheet: false, mode: 'place', placeType: t, selectedId: '' })
    else this.changeType(t)
  },
  exitMode() {
    this.setData({ mode: 'view', placeType: null, selectedId: '' })
  },

  onCanvasTap(e) {
    if (this.justDragged || !this.data.imageReady || this._writingPoint) return
    if (this.data.mode === 'view') {
      if (this.data.selectedId) this.setData({ selectedId: '' })
      return
    }
    const t = (e.changedTouches && e.changedTouches[0]) || {}
    const x = t.clientX !== undefined ? t.clientX : e.detail.x
    const y = t.clientY !== undefined ? t.clientY : e.detail.y
    wx.createSelectorQuery()
      .in(this)
      .select('#plan-sheet')
      .boundingClientRect((rect) => {
        if (!rect || !rect.width || !rect.height || !this.data.imageReady || this._writingPoint || this.data.mode === 'view') return
        const rx = (x - rect.left) / rect.width
        const ry = (y - rect.top) / rect.height
        if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return
        if (this.data.mode === 'place') this.placeAt(rx, ry)
        else this.moveTo(rx, ry)
      })
      .exec()
  },

  async writePoint(write) {
    if (this._writingPoint) return false
    this._writingPoint = true
    try {
      await write()
      getApp().touchData()
      return true
    } catch (error) {
      if (error.status === 409) {
        this.exitMode()
        toast('图纸已更新，刷新后请重新操作')
        await this.load()
      } else toast(error.message)
      return false
    } finally {
      this._writingPoint = false
    }
  },

  onUnload() {
    clearTimeout(this.reloadTimer)
  },

  async placeAt(rx, ry) {
    const t = this.data.placeType
    const sheet = this.map.sheets[this.data.sheetIndex]
    const temp = { id: 'tmp-' + Date.now(), left: rx * 100, top: ry * 100, color: t.color, name: t.name, icon: t.icon || absUrl(t.marker), pending: true }
    this.setData({ pointsOnSheet: this.data.pointsOnSheet.concat(temp) })
    const saved = await this.writePoint(() => api.post('/projects/' + this.data.id + '/points', { sheetId: sheet.id, rx, ry, deviceType: t.value }, { silent: true }))
    if (saved) this.reloadSoon()
    else this.setData({ pointsOnSheet: this.data.pointsOnSheet.filter((p) => p.id !== temp.id) })
  },
  async moveTo(rx, ry) {
    const id = this.data.selectedId
    this.setData({ mode: 'view', pointsOnSheet: this.data.pointsOnSheet.map((p) => (p.id === id ? Object.assign({}, p, { left: rx * 100, top: ry * 100 }) : p)) })
    const saved = await this.writePoint(() => api.put('/projects/' + this.data.id + '/points/' + id, { rx, ry }, { silent: true }))
    if (saved) await this.load()
    else this.showSheet(this.data.sheetIndex)
  },
  /** 连续放置时合并刷新 */
  reloadSoon() {
    clearTimeout(this.reloadTimer)
    this.reloadTimer = setTimeout(() => this.load(), 700)
  },

  /* ---------- 点位操作 ---------- */

  onMarkerTap(e) {
    if (this._writingPoint) return
    const id = e.currentTarget.dataset.id
    if (id.indexOf('tmp-') === 0 || this.data.mode !== 'view') return
    const p = this.map.points.find((x) => x.id === id)
    if (!p) return
    this.setData({ selectedId: id })
    const title = (p.code ? p.code + ' ' : '') + p.type.name
    if (this.data.readOnly) {
      wx.showModal({ title, content: p.type.categoryName || p.type.name, showCancel: false })
      return
    }
    wx.showActionSheet({
      alertText: title,
      itemList: ['指定产品型号', '更换设备类型', '移动位置', '删除点位'],
      success: (r) => {
        if (r.tapIndex === 0) this.pickProductForPoint(p)
        else if (r.tapIndex === 1) this.setData({ typeSheet: true, typeSheetFor: 'change' })
        else if (r.tapIndex === 2) {
          this.setData({ mode: 'move' })
          toast('点击图纸上的新位置')
        }
        else this.deletePoint(p)
      },
      fail: () => this.setData({ selectedId: '' }),
    })
  },
  async changeType(t) {
    this.setData({ typeSheet: false })
    if (!(await this.writePoint(() => api.put('/projects/' + this.data.id + '/points/' + this.data.selectedId, { deviceType: t.value }, { silent: true })))) return
    toast('已更换为' + t.name)
    this.setData({ selectedId: '' })
    this.load()
  },
  pickProductForPoint(p) {
    wx.navigateTo({
      url: '/pages/picker/index?deviceType=' + p.type.value + '&title=' + encodeURIComponent('为 ' + (p.code || p.type.name) + ' 选择型号'),
      events: {
        picked: async (prod) => {
          if (!(await this.writePoint(() => api.put('/projects/' + this.data.id + '/points/' + p.id, { productId: prod.id }, { silent: true })))) return
          toast('已指定型号')
          this.load()
        },
      },
    })
  },
  deletePoint(p) {
    wx.showModal({
      title: '删除点位',
      content: '删除「' + (p.code ? p.code + ' ' : '') + p.type.name + '」？',
      confirmColor: '#a51d24',
      success: async (r) => {
        if (!r.confirm) return this.setData({ selectedId: '' })
        if (!(await this.writePoint(() => api.del('/projects/' + this.data.id + '/points/' + p.id, null, { silent: true })))) return
        this.setData({ selectedId: '' })
        this.load()
      },
    })
  },

  /** 图例：点击直接开始在图纸上放置这类设备 */
  onLegendTap(e) {
    if (this.data.readOnly || !this.data.imageReady) return
    const item = this.data.legend[Number(e.currentTarget.dataset.index)]
    if (!item) return
    this.setData({ mode: 'place', placeType: item })
    toast('点击图纸放置' + item.name)
  },

  /* ---------- 图纸、选型、报价 ---------- */

  async onUpload() {
    const img = await pickImage()
    if (!img) return
    const name = await new Promise((resolve) =>
      wx.showModal({ title: '图纸名称', editable: true, placeholderText: '例如：一层开关布置图', success: (r) => resolve(r.confirm ? (r.content || '').trim() : null), fail: () => resolve(null) }),
    )
    if (name === null) return
    const mode = await new Promise((resolve) =>
      wx.showActionSheet({
        alertText: '选择图纸点位导入方式',
        itemList: ['仅导入开关点位（推荐）', '导入全部符号（开关 + 筒灯/射灯）', '不导入点位（手动调整）'],
        success: (r) => resolve(r.tapIndex === 0 ? 'switches' : r.tapIndex === 1 ? 'all' : 'none'),
        fail: () => resolve(null),
      }),
    )
    if (!mode) return
    wx.showLoading({ title: '正在处理图纸', mask: true })
    try {
      const r = await upload('/projects/' + this.data.id + '/sheets?mode=' + mode, img.path, { name })
      wx.hideLoading()
      toast(
        '已添加「' +
          r.sheetName +
          '」' +
          (r.recognizedPoints ? '，导入 ' + r.recognizedPoints + ' 个点位' : '') +
          (r.recognizedAreas ? ' · ' + r.recognizedAreas + ' 个房间' : ''),
      )
      getApp().touchData()
      this.setData({ sheetIndex: 999 })
      this.load()
    } catch (e) {
      wx.hideLoading()
      if (e.status === 409) {
        toast('图纸已更新，刷新后可重新上传')
        this.load()
      }
    }
  },

  async onSmartSelect() {
    const m = await getMeta()
    wx.showActionSheet({
      itemList: m.selectionTiers.map((t) => t.label + '档'),
      success: async (r) => {
        wx.showLoading({ title: '正在选型', mask: true })
        try {
          const d = await api.post('/projects/' + this.data.id + '/smart-select', { tier: m.selectionTiers[r.tapIndex].value })
          wx.hideLoading()
          wx.showModal({
            title: '智能选型完成',
            content: '已为 ' + d.applied + ' 类设备设置默认型号' + (d.noCandidate.length ? '；' + d.noCandidate.join('、') + ' 没有合适的产品' : ''),
            showCancel: false,
          })
          getApp().touchData()
          this.load()
        } catch (e) {
          wx.hideLoading()
        }
      },
    })
  },

  async generateQuote() {
    wx.showLoading({ title: '正在生成', mask: true })
    try {
      const d = await api.post('/projects/' + this.data.id + '/quotes', { scope: this.data.scope })
      wx.hideLoading()
      getApp().touchData()
      wx.navigateTo({ url: '/pages/quote/index?id=' + d.quoteId })
      if (d.pending) toast(d.pending + ' 个点位待选型，未计入报价')
    } catch (e) {
      wx.hideLoading()
    }
  },
})
