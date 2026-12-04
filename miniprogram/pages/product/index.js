const { api, absUrl } = require('../../utils/request')
const { guardVendorPage } = require('../../utils/auth')
const { yuan } = require('../../utils/format')

Page({
  data: { id: '', p: null, loading: true, loadError: '' },
  onLoad(query) {
    this.setData({ id: query.id })
    return this.load()
  },
  async load() {
    if (!guardVendorPage()) return
    this.setData({ loading: true, loadError: '' })
    try {
      const p = await api.get('/products/' + this.data.id, null, { silent: true })
      this.setData({ p: { ...p, imageUrl: absUrl(p.image), priceText: yuan(p.price), costText: p.cost == null ? '' : yuan(p.cost) } })
    } catch (error) {
      this.setData({ loadError: error.message || '产品加载失败，请重试' })
    } finally {
      this.setData({ loading: false })
    }
  },
})
