const { api, absUrl } = require('../../utils/request')
const { guardVendorPage } = require('../../utils/auth')
const { BASE_URL } = require('../../config')

const WEBVIEW_TIMEOUT = 20000

Page({
  data: { src: '', path: '', failed: false, loading: false, host: BASE_URL },

  onLoad(query) {
    if (!guardVendorPage()) return
    if (query.title) wx.setNavigationBarTitle({ title: decodeURIComponent(query.title) })
    const path = decodeURIComponent(query.path || '')
    if (!path) return
    this.setData({ path })
    return this.retry()
  },

  onUnload() {
    this.closed = true
    this.clearTimer()
  },

  onWebLoad() {
    this.clearTimer()
    this.setData({ loading: false })
  },

  onWebError() {
    this.clearTimer()
    this.setData({ src: '', loading: false, failed: true })
  },

  clearTimer() {
    clearTimeout(this.timer)
  },

  async retry() {
    if (!this.data.path || this.data.loading) return
    this.clearTimer()
    this.setData({ src: '', loading: true, failed: false })
    try {
      const { url } = await api.post('/web-ticket', { path: this.data.path }, { silent: true })
      if (this.closed) return
      if (!url) return this.onWebError()
      this.setData({ src: absUrl(url) })
      this.timer = setTimeout(() => this.onWebError(), WEBVIEW_TIMEOUT)
    } catch {
      if (!this.closed) this.onWebError()
    }
  },

  copyLink() {
    if (this.data.path) wx.setClipboardData({ data: absUrl(this.data.path) })
  },
})
