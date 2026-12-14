const { api, toast, absUrl } = require('../../utils/request')
const { dateTime, yuan, quoteBadge } = require('../../utils/format')
const { openDocument } = require('../../utils/route')
const { scanAndConfirmWebLogin } = require('../../utils/web-login')
const decorate = require('../../utils/decorate')
const { guardVendorPage } = require('../../utils/auth')

Page({
  data: {
    id: '',
    loading: true,
    p: null,
    unassigned: null,
    claiming: false,
    owner: null,
    summary: null,
    preview: { hasTwin3d: false, twin3dFloorCount: 0, sheets: [] },
    previewSheets: [],
    sheetIndex: 0,
    activeSheetUrl: '',
    share: { enabled: false, token: null, path: null, hasPassword: false, expiresAt: null, expired: false, canManage: false, fullUrl: '' },
    sharing: false,
    quotes: [],
    proposal: null,
    proposalDoc: null,
    plansDoc: null,
    metaSummary: '',
  },
  version: -1,

  onLoad(query) {
    this.poolView = query.view === 'unassigned'
    this.setData({ id: query.id })
  },
  onShow() {
    if (!guardVendorPage()) return
    const v = getApp().globalData.dataVersion
    if (v !== this.version) {
      this.version = v
      this.load()
    }
  },
  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  onShareAppMessage() {
    const p = this.data.p
    const share = this.data.share
    const titleBase = (p && p.displayName) || '全屋智能方案'
    if (share && share.enabled && share.path && !share.expired) {
      const card = {
        title: titleBase + ' · 方案与 3D 预览',
        path:
          '/pages/webview/index?title=' +
          encodeURIComponent(titleBase + ' · 方案预览') +
          '&path=' +
          encodeURIComponent(share.path),
      }
      if (this.data.activeSheetUrl) card.imageUrl = this.data.activeSheetUrl
      return card
    }
    return { title: titleBase + ' · 繁梦空间', path: '/pages/need/index' }
  },

  async load() {
    try {
      const d = await api.get('/projects/' + this.data.id, this.poolView ? { view: 'unassigned' } : undefined)
      if (d.unassigned) {
        const entry = d.unassigned
        wx.setNavigationBarTitle({ title: '待领取需求' })
        this.setData({
          loading: false,
          p: null,
          unassigned: {
            ...entry,
            budgetText: entry.budget == null ? '待估算' : yuan(entry.budget),
            date: dateTime(entry.submittedAt),
            pendingPriceNames: (entry.pendingPriceCategories || []).join('、'),
          },
        })
        return
      }
      const p = decorate.project(d.project)
      wx.setNavigationBarTitle({ title: p.displayName })
      const preview = d.preview || { hasTwin3d: false, twin3dFloorCount: 0, sheets: [] }
      const previewSheets = (preview.sheets || []).map((s) =>
        Object.assign({}, s, { imageUrl: s.url ? absUrl(s.url) : '' }),
      )
      const safeIndex = Math.min(this.data.sheetIndex || 0, Math.max(0, previewSheets.length - 1))
      const activeSheetUrl = previewSheets[safeIndex] ? previewSheets[safeIndex].imageUrl : ''
      const rawShare = d.share || {}
      const share = {
        enabled: Boolean(rawShare.enabled),
        token: rawShare.token || null,
        path: rawShare.path || null,
        hasPassword: Boolean(rawShare.hasPassword),
        expiresAt: rawShare.expiresAt || null,
        expired: Boolean(rawShare.expired),
        canManage: Boolean(rawShare.canManage),
        fullUrl: rawShare.path ? absUrl(rawShare.path) : '',
      }
      const docs = d.documents || []
      const quotes = (d.quotes || []).map((q) => {
        const totalDisplay = q.totalDisplay || (q.allPending ? '待定价' : yuan(q.total))
        const isPending = Boolean(q.allPending) || totalDisplay === '待定价'
        return Object.assign({}, q, {
          totalDisplay,
          isPending,
          pendingHint: !isPending && q.pendingItems > 0 ? '含 ' + q.pendingItems + ' 项待定价' : '',
          badge: quoteBadge(q.status),
          printPath: '/print/quotes/' + q.id,
        })
      })
      const metaParts = [p.place, p.platform, p.customerName].filter(Boolean)
      this.setData({
        loading: false,
        unassigned: null,
        p,
        owner: d.owner || null,
        summary: d.summary || { points: 0, rooms: 0, sheets: 0 },
        preview,
        previewSheets,
        sheetIndex: safeIndex,
        activeSheetUrl,
        share,
        quotes,
        proposal: d.proposal || null,
        proposalDoc: docs.find((x) => x.key === 'proposal') || null,
        plansDoc: docs.find((x) => x.key === 'plans') || null,
        metaSummary: metaParts.join(' · ') || '基础信息可在桌面端补充',
      })
    } catch (e) {
      this.setData({ loading: false, ...(e.status === 404 ? { unassigned: null, p: null } : {}) })
    }
  },

  async claim() {
    const entry = this.data.unassigned
    if (!entry || this.data.claiming) return
    this.setData({ claiming: true })
    try {
      await api.post('/projects/' + this.data.id + '/claim', { ticket: entry.claimTicket })
      this.poolView = false
      getApp().touchData()
      toast('已领取')
      await this.load()
    } catch (error) {
      if (error.code === 'PROJECT_CLAIMED') {
        getApp().touchData()
        wx.navigateBack()
      } else if (error.status === 404) {
        await this.load()
      }
    } finally {
      this.setData({ claiming: false })
    }
  },

  selectSheet(e) {
    const index = Number(e.currentTarget.dataset.index)
    const sheet = this.data.previewSheets[index]
    if (!sheet) return
    this.setData({ sheetIndex: index, activeSheetUrl: sheet.imageUrl || '' })
  },

  previewSheetImage() {
    const urls = this.data.previewSheets.map((s) => s.imageUrl).filter(Boolean)
    if (!urls.length) return toast('当前图纸暂无底图')
    wx.previewImage({ current: this.data.activeSheetUrl || urls[0], urls })
  },

  openPointMapReadOnly() {
    wx.navigateTo({ url: '/pages/pointmap/index?id=' + this.data.id })
  },

  openQuotePreview(e) {
    const path = e.currentTarget.dataset.path
    const title = e.currentTarget.dataset.title || '报价单预览'
    if (path) openDocument(path, title)
  },

  openDoc(e) {
    const path = e.currentTarget.dataset.path
    const title = e.currentTarget.dataset.title || '方案预览'
    if (path) openDocument(path, title)
  },

  async ensureShareLink() {
    if (this.data.sharing) return null
    this.setData({ sharing: true })
    try {
      const res = await api.post('/projects/' + this.data.id + '/share', {})
      const raw = (res && res.share) || {}
      const share = {
        enabled: Boolean(raw.enabled),
        token: raw.token || null,
        path: raw.path || null,
        hasPassword: Boolean(raw.hasPassword),
        expiresAt: raw.expiresAt || null,
        expired: Boolean(raw.expired),
        canManage: Boolean(raw.canManage),
        fullUrl: raw.path ? absUrl(raw.path) : '',
      }
      this.setData({ share })
      return share
    } catch {
      return null
    } finally {
      this.setData({ sharing: false })
    }
  },

  async enableAndCopyShare() {
    const current = this.data.share
    if (current && current.enabled && current.fullUrl && !current.expired) {
      wx.setClipboardData({
        data: current.fullUrl,
        success: () => toast('已复制业主免登录链接'),
      })
      return
    }
    if (!current.canManage) return toast('仅项目负责人可开启分享链接')
    const created = await this.ensureShareLink()
    if (created && created.fullUrl) {
      wx.setClipboardData({
        data: created.fullUrl,
        success: () => toast('已开启并复制业主分享链接'),
      })
    }
  },

  async open3dPreview() {
    if (!this.data.preview.hasTwin3d) return
    const current = this.data.share
    if (current && current.enabled && current.path && !current.expired) {
      openDocument(current.path, (this.data.p ? this.data.p.displayName : '项目') + ' · 3D 预览')
      return
    }
    if (!current.canManage) return toast('请由项目负责人开启分享后浏览 3D')
    const created = await this.ensureShareLink()
    if (created && created.path) {
      openDocument(created.path, (this.data.p ? this.data.p.displayName : '项目') + ' · 3D 预览')
    }
  },

  previewOwnerShare() {
    const share = this.data.share
    if (!share || !share.enabled || !share.path || share.expired) return
    openDocument(share.path, (this.data.p ? this.data.p.displayName : '方案') + ' · 业主预览')
  },

  call() {
    if (this.data.p && this.data.p.customerPhone) {
      wx.makePhoneCall({ phoneNumber: this.data.p.customerPhone })
    }
  },

  openAiWithProject() {
    if (!this.data.p) return
    getApp().globalData.pending = {
      action: 'bind-project',
      project: { id: this.data.id, name: this.data.p.displayName || this.data.p.name },
    }
    wx.switchTab({ url: '/pages/ai/index' })
  },

  scanWebLogin() {
    scanAndConfirmWebLogin()
  },
})
