const { api, toast } = require('../../utils/request')
const { guardVendorPage } = require('../../utils/auth')
const { getMeta } = require('../../utils/meta')

Page({
  data: {
    id: '',
    form: { name: '', customerName: '', customerPhone: '', community: '', address: '', platform: '米家', budget: '', notes: '' },
    platforms: ['米家', 'Aqara Home', 'Apple Home', '华为鸿蒙智家', 'KNX', 'Control4', '网络/弱电', '待定'],
    platformIndex: 0,
    errors: {},
    saving: false,
    notesLeft: 2000,
    ready: false,
    loading: false,
    loadError: '',
  },

  onLoad(query) {
    if (!guardVendorPage()) return
    this.setData({ ready: true })
    getMeta()
      .then((m) => this.setData({ platforms: m.platforms, platformIndex: Math.max(0, m.platforms.indexOf(this.data.form.platform)) }))
      .catch(() => null)
    if (!query.id) return
    wx.setNavigationBarTitle({ title: '编辑项目' })
    this.setData({ id: query.id })
    return this.load()
  },

  async load() {
    this.setData({ loading: true, loadError: '' })
    try {
      const d = await api.get('/projects/' + this.data.id, null, { silent: true })
      const p = d.project
      this.setData({
        form: {
          name: p.name || '',
          customerName: p.customerName || '',
          customerPhone: p.customerPhone || '',
          community: p.community || '',
          address: p.address || '',
          platform: p.platform || '待定',
          budget: p.budget === null || p.budget === undefined ? '' : String(p.budget),
          notes: p.notes || '',
        },
        platformIndex: Math.max(0, this.data.platforms.indexOf(p.platform)),
        notesLeft: 2000 - String(p.notes || '').length,
      })
    } catch (error) {
      this.setData({ loadError: error.message || '项目资料加载失败，请重试' })
    } finally {
      this.setData({ loading: false })
    }
  },

  onInput(e) {
    const key = e.currentTarget.dataset.key
    const value = e.detail.value
    const patch = { ['form.' + key]: value }
    // 备注有独立上限：提前显示还能写多少，别等保存或业主提交时才炸（#233）
    if (key === 'notes') patch.notesLeft = 2000 - value.length
    this.setData(patch)
  },
  onPlatform(e) {
    const i = Number(e.detail.value)
    this.setData({ platformIndex: i, 'form.platform': this.data.platforms[i] })
  },

  async save() {
    if (this.data.form.notes.length > 2000) {
      this.setData({ saving: false, errors: { notes: '备注最多 2000 字，请精简后再保存' } })
      toast('备注最多 2000 字')
      return
    }
    this.setData({ saving: true, errors: {} })
    try {
      const res = this.data.id ? await api.put('/projects/' + this.data.id, this.data.form) : await api.post('/projects', this.data.form)
      getApp().touchData()
      wx.showToast({ title: '已保存', icon: 'success' })
      setTimeout(() => {
        if (this.data.id) wx.navigateBack()
        else wx.redirectTo({ url: '/pages/project/index?id=' + res.id })
      }, 500)
    } catch (e) {
      if (e.fieldErrors) this.setData({ errors: e.fieldErrors })
      else if (!e.status) toast(e.message)
    } finally {
      this.setData({ saving: false })
    }
  },
})
